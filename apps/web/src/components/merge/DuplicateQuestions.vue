<script setup lang="ts">
  import { computed, ref } from 'vue'
  import type { EvaluatedListing } from '@apart/contracts'
  import { duplicateQuestionText, duplicateQuestionsText } from '@apart/domain'
  import UiAlert from '@/components/ui/UiAlert.vue'
  import UiButton from '@/components/ui/UiButton.vue'
  import { useDuplicateResolution } from '@/composables/useDuplicates'

  /**
   * Lot 30 (ADR 0043) : en haut de la fiche, la question « même bien ? »
   * posée quand Claude a enregistré l'annonce malgré un doublon probable. Les
   * deux fiches la portent. Lot 36 : « Oui, comparer et fusionner » ouvre le
   * bien dans « Doublons à confirmer », toutes ses fiches ensemble ; « Non,
   * deux biens différents » tranche ici, avec « Annuler ». Une fiche
   * fusionnée ne pose plus de question. Une seule bannière, quel que soit le
   * nombre de fiches qui lui ressemblent ; `compact` (hors Synthèse) : une
   * ligne et un lien.
   */
  const props = withDefaults(
    defineProps<{ item: EvaluatedListing; compact?: boolean }>(),
    { compact: false }
  )

  const { error, distinct: separate } = useDuplicateResolution()

  const listingId = computed(() => props.item.listing.id)
  const questions = computed(() =>
    props.item.mergedInto ? [] : props.item.duplicateQuestions
  )
  const answering = ref(false)
  /** Une seule fiche en face : la réponse se donne ici. */
  const only = computed(() =>
    questions.value.length === 1 ? (questions.value[0] ?? null) : null
  )
  const text = computed(() =>
    only.value && !props.compact
      ? duplicateQuestionText(only.value.otherTitle, only.value.askedChannel)
      : duplicateQuestionsText(questions.value.map(q => q.otherTitle))
  )

  async function distinct(otherId: string): Promise<void> {
    answering.value = true
    await separate({ pairs: [{ listingId: listingId.value, otherId }] })
    answering.value = false
  }
</script>

<template>
  <div
    v-if="questions.length"
    class="mb-3 grid gap-2"
    data-testid="duplicate-questions"
  >
    <div
      v-if="compact"
      class="flex flex-wrap items-center justify-between gap-x-3 rounded-xl bg-warn-soft px-3.5 py-1.5 text-sm text-warn"
      data-testid="duplicate-questions-compact"
    >
      <span class="min-w-0 font-medium">{{ text }}</span>
      <UiButton
        size="sm"
        variant="link"
        :to="{ name: 'duplicates', query: { avec: listingId } }"
        data-action="duplicate-compare"
        >Comparer</UiButton
      >
    </div>
    <UiAlert v-else tone="warn" :data-question="only?.otherId">
      {{ text }}
      <template #actions>
        <UiButton
          size="sm"
          variant="primary"
          :to="{ name: 'duplicates', query: { avec: listingId } }"
          data-action="duplicate-compare"
          >{{
            only ? 'Oui, comparer et fusionner' : 'Comparer les fiches'
          }}</UiButton
        >
        <template v-if="only">
          <UiButton
            size="sm"
            data-action="duplicate-distinct"
            :loading="answering"
            @click="distinct(only.otherId)"
            >Non, deux biens différents</UiButton
          >
          <UiButton
            size="sm"
            variant="ghost"
            :to="{ name: 'listing', params: { id: only.otherId } }"
            data-action="duplicate-open"
            >Voir l’autre fiche</UiButton
          >
        </template>
      </template>
    </UiAlert>
    <UiAlert v-if="error">{{ error }}</UiAlert>
  </div>
</template>
