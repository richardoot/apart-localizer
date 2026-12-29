<script setup lang="ts">
  import { computed, nextTick, ref, watch } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import type { DuplicateGroup } from '@apart/contracts'
  import { DUPLICATE_GROUP_MAX } from '@apart/contracts'
  import DuplicateComparison from '@/components/merge/DuplicateComparison.vue'
  import QueryState from '@/components/ui/QueryState.vue'
  import UiButton from '@/components/ui/UiButton.vue'
  import UiCard from '@/components/ui/UiCard.vue'
  import { useListingCovers } from '@/composables/useCovers'
  import {
    useDuplicateCompare,
    useDuplicateGroups,
    useDuplicateResolution,
  } from '@/composables/useDuplicates'
  import type {
    DistinctRequest,
    MergeRequest,
  } from '@/composables/useDuplicates'
  import { plural } from '@/lib/format'
  import { useFiltersStore } from '@/stores/filters'

  /**
   * Lot 36 (ADR 0054) : « Doublons à confirmer » (`/annonces/doublons`) :
   * toutes les questions « même bien ? » de l'espace, un bien à la fois. Une
   * réponse montre le bien suivant sans revenir à la liste ; « Annuler »
   * ramène celui qu'on vient de traiter. `?avec=<id>` commence par le bien
   * d'une fiche ; `?fiches=a,b,c` compare des annonces cochées dans la
   * liste, avec le reste de la requête pour y revenir.
   */
  const route = useRoute()
  const router = useRouter()
  const filters = useFiltersStore()

  const text = (value: unknown): string =>
    typeof value === 'string' ? value : ''
  const picked = computed(() =>
    [...new Set(text(route.query.fiches).split(',').filter(Boolean))].slice(
      0,
      DUPLICATE_GROUP_MAX
    )
  )
  const manual = computed(() => route.query.fiches !== undefined)
  const origin = computed(() => {
    const { fiches: _fiches, avec: _avec, ...rest } = route.query
    return rest
  })
  const backQuery = computed(() =>
    manual.value && picked.value.length
      ? { ...origin.value, comparer: picked.value.join(',') }
      : origin.value
  )

  const groupsQuery = useDuplicateGroups(computed(() => !manual.value))
  const compareQuery = useDuplicateCompare(picked)
  const query = computed(() => (manual.value ? compareQuery : groupsQuery))

  /** Les biens déjà traités à l'instant, avant la relecture ; les passés vont en dernier. */
  const done = ref<string[]>([])
  const skipped = ref<string[]>([])
  const queue = computed<DuplicateGroup[]>(() => {
    if (manual.value) {
      const group = compareQuery.data.value
      return group ? [group] : []
    }
    const first = text(route.query.avec)
    const rank = (group: DuplicateGroup): number => {
      const at = skipped.value.indexOf(group.key)
      if (at >= 0) return at + 1
      return group.sides.some(side => side.id === first) ? -1 : 0
    }
    return (groupsQuery.data.value?.groups ?? [])
      .filter(group => !done.value.includes(group.key))
      .sort((a, b) => rank(a) - rank(b))
  })
  const current = computed(() => queue.value[0] ?? null)
  const countText = computed(() => {
    if (manual.value) return 'Compare les annonces choisies, puis réponds.'
    const left = queue.value.length
    return left ? `${plural(left, 'bien')} à confirmer.` : ''
  })
  const covers = useListingCovers(
    computed(() => current.value?.sides.map(side => side.id) ?? [])
  )

  // Le bien suivant : son titre reçoit le focus (lecteur d'écran compris).
  const heading = ref<HTMLElement | null>(null)
  watch(
    () => current.value?.key,
    (key, before) => {
      if (!before || !key) return
      void nextTick(() => {
        heading.value?.scrollIntoView?.({ block: 'start' })
        heading.value?.focus({ preventScroll: true })
      })
    }
  )

  const lastDone = ref<string | null>(null)
  const resolution = useDuplicateResolution({
    onUndo: () => {
      done.value = done.value.filter(key => key !== lastDone.value)
    },
  })
  // Un groupe revenu après une relecture (question reposée) se montre de nouveau.
  watch(
    () => groupsQuery.data.value?.groups,
    groups => {
      const keys = new Set((groups ?? []).map(group => group.key))
      done.value = done.value.filter(key => keys.has(key))
    }
  )

  function finish(key: string): void {
    lastDone.value = key
    done.value = [...done.value, key]
  }

  async function merge(request: MergeRequest): Promise<void> {
    const group = current.value
    if (!group) return
    const result = await resolution.merge(group, request)
    if (!result) return
    if (manual.value) {
      filters.clearCompare()
      const { comparer: _comparer, ...rest } = origin.value
      await router.push({
        name: 'listing',
        params: { id: result.listing.listing.id },
        query: rest,
      })
      return
    }
    finish(group.key)
  }

  async function distinct(request: DistinctRequest): Promise<void> {
    const group = current.value
    if (!group) return
    const result = await resolution.distinct(request)
    if (!result) return
    const all = (group.sides.length * (group.sides.length - 1)) / 2
    // Une seule fiche à part : le groupe se relit avec les autres.
    if (request.pairs.length < all) return
    if (manual.value) {
      await router.push({ name: 'listings', query: backQuery.value })
      return
    }
    finish(group.key)
  }

  function skip(): void {
    const key = current.value?.key
    if (!key) return
    resolution.clear()
    skipped.value = [...skipped.value.filter(k => k !== key), key]
  }
</script>

<template>
  <section
    class="mx-auto grid min-w-0 gap-4 px-4 py-5"
    :class="(current?.sides.length ?? 0) > 3 ? 'max-w-7xl' : 'max-w-6xl'"
  >
    <UiButton
      :to="{ name: 'listings', query: backQuery }"
      variant="ghost"
      icon="arrow-left"
      class="-ml-2 w-fit text-accent"
      data-testid="duplicates-back"
      >Retour aux annonces</UiButton
    >
    <div class="grid gap-1">
      <h1 class="font-display text-2xl font-bold sm:text-3xl">
        {{ manual ? 'Fusionner des annonces' : 'Doublons à confirmer' }}
      </h1>
      <p class="text-muted" aria-live="polite" data-testid="duplicates-count">
        {{ countText }}
      </p>
    </div>

    <UiCard v-if="manual && picked.length < 2" data-testid="duplicates-too-few">
      <p class="text-sm">
        Coche au moins deux annonces dans la liste, puis « Fusionner ».
      </p>
    </UiCard>
    <QueryState
      v-else
      :query="query"
      :empty="!current"
      skeleton="cards"
      :skeleton-count="2"
      loading-label="les doublons à confirmer"
      error-fallback="Impossible de lire les doublons à confirmer."
    >
      <template #empty>
        <UiCard data-testid="duplicates-empty">
          <p class="font-semibold">Aucun doublon à confirmer.</p>
          <p class="mt-1 text-sm text-muted">
            Quand deux annonces semblent être le même bien, la question arrive
            ici. Pour en réunir toi-même, coche-les dans la liste, puis «
            Fusionner ».
          </p>
        </UiCard>
      </template>
      <div v-if="current" class="grid min-w-0 gap-3" :data-group="current.key">
        <h2
          ref="heading"
          tabindex="-1"
          class="font-display text-lg font-bold focus:outline-none"
        >
          {{ current.sides.length }} fiches, le même bien ?
        </h2>
        <p v-if="current.hidden" class="text-sm text-muted">
          {{ plural(current.hidden, 'autre fiche', 'autres fiches') }} de ce
          groupe : la suite vient après ta réponse.
        </p>
        <DuplicateComparison
          :group="current"
          :covers="covers.byId.value"
          :busy="resolution.pending.value"
          :error="resolution.error.value"
          @merge="merge"
          @distinct="distinct"
        >
          <template v-if="queue.length > 1" #actions>
            <UiButton
              variant="ghost"
              :disabled="resolution.pending.value"
              data-action="skip-group"
              @click="skip"
              >Plus tard</UiButton
            >
          </template>
        </DuplicateComparison>
      </div>
    </QueryState>
  </section>
</template>
