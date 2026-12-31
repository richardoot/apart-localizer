<script setup lang="ts">
  import { computed, ref, watch } from 'vue'
  import type { DuplicateGroup, EvaluatedListing } from '@apart/contracts'
  import {
    defaultMergeRequest,
    mergeGroupFillLines,
    mergeGroupLeftLines,
    mergeGroupPriceText,
    distinctPairs,
    duplicateFactRows,
    duplicatePairView,
  } from '@apart/domain'
  import DuplicateComparison from '@/components/merge/DuplicateComparison.vue'
  import QueryState from '@/components/ui/QueryState.vue'
  import UiAlert from '@/components/ui/UiAlert.vue'
  import UiButton from '@/components/ui/UiButton.vue'
  import UiCard from '@/components/ui/UiCard.vue'
  import { useDuplicateCompare } from '@/composables/useDuplicates'
  import type {
    DistinctRequest,
    MergeRequest,
  } from '@/composables/useDuplicates'
  import { similarLevelText } from '@/lib/merge'
  import { duplicateIds } from '@/lib/triage'

  /**
   * Lot 37 (ADR 0055) : « même bien ? » dans le tri, avec les règles et les
   * appels du lot 36 (ADR 0054). Deux fiches : une vue courte, lisible au
   * téléphone, et la réponse sur place ; « Comparer en détail » ouvre la
   * comparaison complète au même endroit (ADR 0057). Trois fiches ou plus : la comparaison
   * complète, où l'une peut rester à part. Le composant n'écrit rien : la
   * page exécute `merge` et `distinct`.
   */
  const props = withDefaults(
    defineProps<{
      item: EvaluatedListing
      busy?: boolean
      error?: string | null
    }>(),
    { busy: false, error: null }
  )
  const emit = defineEmits<{
    merge: [group: DuplicateGroup, request: MergeRequest]
    distinct: [request: DistinctRequest]
  }>()

  const currentId = computed(() => props.item.listing.id)
  const ids = computed(() => duplicateIds(props.item))
  const question = computed(() => props.item.duplicateQuestions[0] ?? null)
  const query = useDuplicateCompare(ids)
  const group = computed(() => query.data.value ?? null)
  const several = computed(() => ids.value.length > 2)
  const detailed = ref(false)
  watch(currentId, () => (detailed.value = false))

  const rows = computed(() =>
    group.value ? duplicateFactRows(group.value.sides) : []
  )
  const pair = computed(() =>
    group.value && question.value
      ? duplicatePairView(
          group.value.pairs,
          currentId.value,
          question.value.otherId
        )
      : null
  )
  const keptText = computed(() => {
    const value = group.value
    if (!value) return ''
    const which =
      value.suggestedKeepId === currentId.value
        ? 'celle-ci est gardée, l’autre la complète'
        : 'l’autre est gardée, celle-ci la complète'
    return value.suggestionReason
      ? `${which} (${value.suggestionReason})`
      : which
  })

  /** Ce qui se recopie, et ce qui ne sera pas repris. */
  const leftText = computed(() => {
    if (!group.value) return ''
    const { sides } = group.value
    const { keepId, absorbedIds, choices } = defaultMergeRequest(group.value)
    const fills = mergeGroupFillLines(sides, keepId, absorbedIds, choices)
    return [
      mergeGroupPriceText(sides, keepId, absorbedIds, choices.price),
      fills.length
        ? `Complété sur la fiche gardée : ${fills.map(line => line.label).join(', ')}.`
        : null,
      ...mergeGroupLeftLines(sides, keepId, absorbedIds),
    ]
      .filter(Boolean)
      .join(' ')
  })

  function same(): void {
    if (group.value) {
      emit('merge', group.value, defaultMergeRequest(group.value))
    }
  }
</script>

<template>
  <UiCard
    v-if="question"
    tone="warn"
    aria-labelledby="triage-duplicate-title"
    data-testid="triage-duplicate"
  >
    <h2 id="triage-duplicate-title" class="text-base font-semibold text-warn">
      <template v-if="several"
        >Peut-être le même bien que {{ ids.length - 1 }} autres fiches</template
      >
      <template v-else
        >Peut-être le même bien que « {{ question.otherTitle }} »</template
      >
    </h2>
    <QueryState
      :query="query"
      skeleton="cards"
      :skeleton-count="1"
      loading-label="la comparaison des fiches"
      error-fallback="Les fiches n’ont pas pu être comparées."
    >
      <DuplicateComparison
        v-if="group && (several || detailed)"
        class="mt-2"
        embedded
        :group="group"
        :busy="busy"
        :error="error"
        @merge="request => group && emit('merge', group, request)"
        @distinct="request => emit('distinct', request)"
      />
      <template v-else-if="group">
        <p v-if="pair" class="mt-1 text-sm" data-testid="duplicate-likeness">
          {{ similarLevelText(pair) }}
        </p>
        <table
          class="mt-2 w-full table-fixed text-sm"
          data-testid="duplicate-compare"
        >
          <caption class="sr-only">
            Les deux fiches côte à côte
          </caption>
          <colgroup>
            <col class="w-24 sm:w-32" />
            <col />
            <col />
          </colgroup>
          <thead>
            <tr class="align-bottom">
              <td />
              <th
                v-for="side in group.sides"
                :key="side.id"
                scope="col"
                class="px-1.5 pb-1.5 text-left font-semibold"
              >
                <img
                  v-if="side.photos[0]"
                  :src="side.photos[0]"
                  alt=""
                  decoding="async"
                  referrerpolicy="no-referrer"
                  class="mb-1 h-24 w-full rounded-lg bg-surface-2 object-cover sm:h-32"
                />
                {{ side.id === currentId ? 'Cette annonce' : 'L’autre fiche' }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in rows"
              :key="row.key"
              class="border-t border-warn/30 align-top"
              :data-fact="row.key"
              :data-differs="row.differs"
            >
              <th scope="row" class="py-1.5 pr-1.5 text-left font-normal">
                {{ row.label }}
                <span
                  v-if="row.differs"
                  class="block text-xs font-semibold text-warn"
                  >diffère</span
                >
              </th>
              <td
                v-for="(value, index) in row.values"
                :key="index"
                class="px-1.5 py-1.5 break-words"
                :class="row.differs ? 'font-bold' : ''"
              >
                {{ value ?? 'Non relevé' }}
              </td>
            </tr>
          </tbody>
        </table>
        <UiAlert v-if="error" class="mt-2" data-testid="duplicate-error">{{
          error
        }}</UiAlert>
        <div class="mt-3 flex flex-wrap items-center gap-2">
          <UiButton
            class="border-warn! font-semibold"
            :disabled="busy"
            data-action="same"
            @click="same"
            >C’est la même</UiButton
          >
          <UiButton
            :disabled="busy"
            data-action="distinct"
            @click="emit('distinct', { pairs: distinctPairs(ids) })"
            >Deux biens différents</UiButton
          >
          <UiButton data-action="compare-detail" @click="detailed = true"
            >Comparer en détail</UiButton
          >
          <UiButton
            variant="ghost"
            :to="{ name: 'listing', params: { id: question.otherId } }"
            >Voir l’autre fiche</UiButton
          >
        </div>
        <p class="mt-1.5 text-xs text-muted" data-testid="keep-text">
          « C’est la même » réunit les deux fiches : {{ keptText }}.
          {{ leftText }}
        </p>
      </template>
    </QueryState>
  </UiCard>
</template>
