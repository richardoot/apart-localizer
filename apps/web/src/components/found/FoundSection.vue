<script setup lang="ts">
  import { computed, nextTick, ref } from 'vue'
  import { useRouter } from 'vue-router'
  import type { EvaluatedListing, ListingMergeResult } from '@apart/contracts'
  import MergeDialog from '@/components/merge/MergeDialog.vue'
  import UiButton from '@/components/ui/UiButton.vue'
  import UiCard from '@/components/ui/UiCard.vue'
  import DiscardReasons from '@/components/workflow/DiscardReasons.vue'
  import { useListingMerge } from '@/composables/useListingMerge'
  import { discoveryMeta, discoveryReadText } from '@/lib/discovery'
  import { useFeedbackStore } from '@/stores/feedback'

  /**
   * Lot 34 (ADR 0052) : en tête de la fiche d'une annonce « À valider », d'où
   * elle vient (exploration de Claude ou alerte e-mail), ce qui manquait à la
   * lecture, et les trois choix : la garder, l'écarter avec une raison, ou
   * dire que c'est la même qu'une autre annonce (la fusion habituelle).
   */
  const props = withDefaults(
    defineProps<{
      item: EvaluatedListing
      /** L'espace décide à plusieurs : garder et écarter proposent. */
      agreement?: boolean
      busy?: boolean
    }>(),
    { agreement: false, busy: false }
  )
  const emit = defineEmits<{ keep: []; discard: [reason: string] }>()

  const router = useRouter()
  const feedback = useFeedbackStore()
  const merges = useListingMerge()

  const discovery = computed(() => props.item.discovery)
  const source = computed(() => discoveryMeta(props.item))
  const asking = ref(false)
  const merging = ref(false)

  /** « Revenir » : le focus retourne au bouton qui a posé la question. */
  function cancelReasons(): void {
    asking.value = false
    void nextTick(() => {
      document.getElementById('found-discard')?.focus({ preventScroll: true })
    })
  }

  function pick(reason: string): void {
    asking.value = false
    emit('discard', reason)
  }

  function onMerged(result: ListingMergeResult): void {
    merging.value = false
    const mergeId = result.merge.id
    feedback.success(`${result.summary}.`, {
      undo: () => merges.undo.mutateAsync(mergeId),
    })
    if (result.merge.keptId !== props.item.listing.id) {
      void router.push({ name: 'listing', params: { id: result.merge.keptId } })
    }
  }
</script>

<template>
  <UiCard
    class="grid gap-3"
    aria-labelledby="found-title"
    data-testid="found-section"
  >
    <div class="grid gap-1">
      <h2 id="found-title" class="font-display text-base font-bold">
        À valider : la garder ?
      </h2>
      <p v-if="source" class="text-sm text-muted" data-testid="found-source">
        {{ source
        }}<template v-if="discovery?.emailSubject">
          · « {{ discovery.emailSubject }} »</template
        >
        <template v-if="discovery?.explorationId">
          ·
          <RouterLink
            :to="{
              name: 'exploration',
              params: { id: discovery.explorationId },
            }"
            class="text-accent underline underline-offset-2 hover:text-fg"
            >Voir le compte rendu</RouterLink
          ></template
        >
      </p>
    </div>
    <blockquote
      v-if="discovery?.excerpt"
      class="border-l-2 border-line pl-3 text-sm leading-normal"
      data-testid="found-excerpt"
    >
      {{ discovery.excerpt }}
    </blockquote>
    <div
      v-if="discovery?.warnings.length"
      class="text-sm text-warn"
      data-testid="found-warnings"
    >
      <p class="font-semibold">
        {{ discoveryReadText(discovery) }}, à vérifier :
      </p>
      <ul class="list-disc pl-5">
        <li v-for="warning in discovery.warnings" :key="warning">
          {{ warning }}
        </li>
      </ul>
    </div>
    <!-- Une proposition en cours : on y répond dans son bandeau. -->
    <template v-if="!item.decision">
      <DiscardReasons
        v-if="asking"
        :busy="busy"
        @pick="pick"
        @cancel="cancelReasons"
      />
      <div v-else class="flex flex-wrap gap-2">
        <UiButton
          variant="primary"
          :disabled="busy"
          data-action="keep"
          @click="emit('keep')"
          >{{ agreement ? 'Proposer de la garder' : 'Garder' }}</UiButton
        >
        <UiButton
          id="found-discard"
          variant="danger-soft"
          :disabled="busy"
          data-action="discard"
          @click="asking = true"
          >{{ agreement ? 'Proposer de l’écarter' : 'Écarter' }}</UiButton
        >
        <UiButton
          icon="search"
          :disabled="busy"
          data-action="same"
          @click="merging = true"
          >C’est la même qu’une autre</UiButton
        >
      </div>
    </template>
    <MergeDialog
      v-if="merging"
      :item="item"
      @close="merging = false"
      @merged="onMerged"
    />
  </UiCard>
</template>
