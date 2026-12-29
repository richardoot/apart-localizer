<script setup lang="ts">
  import { computed, ref, watch } from 'vue'
  import { EXPLORATION_PORTAL_LABELS } from '@apart/contracts'
  import type { EvaluatedListing } from '@apart/contracts'
  import { explorationHeading, shortDay } from '@apart/domain'
  import UiAlert from '@/components/ui/UiAlert.vue'
  import UiButton from '@/components/ui/UiButton.vue'
  import UiCard from '@/components/ui/UiCard.vue'
  import UiIcon from '@/components/ui/UiIcon.vue'
  import { useExplorationList } from '@/composables/useExplorations'
  import {
    useAttachedLinks,
    useKeepInCriteria,
  } from '@/composables/useFoundListings'
  import { errorMessage } from '@/lib/errors'
  import { plural } from '@/lib/format'
  import { useFeedbackStore } from '@/stores/feedback'
  import AttachedLinks from './AttachedLinks.vue'

  /**
   * Lot 34 (ADR 0052) : ce que l'étape « À valider » a en plus des autres :
   * la dernière exploration de Claude (résumé, compte rendu, « Garder celles
   * « dans les critères » ») et les liens rattachés d'office (lot 18). Les
   * annonces elles-mêmes sont dans les vues de toutes les étapes. Une seule
   * ligne, repliée : la liste commence tout de suite dessous.
   */
  const props = withDefaults(
    defineProps<{
      /** Les annonces à valider affichées. */
      items: readonly EvaluatedListing[]
      /** L'espace décide à plusieurs : garder propose. */
      agreement?: boolean
    }>(),
    { agreement: false }
  )

  const feedback = useFeedbackStore()
  const { data: explorations } = useExplorationList(1)
  const latest = computed(() => explorations.value?.[0] ?? null)
  const { data: links } = useAttachedLinks()
  const attached = computed(
    () => (links.value ?? []).filter(draft => draft.attachment).length
  )
  /** Le dernier lien détaché garde la ligne : son message est dedans. */
  const hasLinks = ref(false)
  watch(attached, count => (hasLinks.value ||= count > 0), { immediate: true })
  const line = computed(() =>
    [
      latest.value
        ? `Exploration le ${shortDay(latest.value.finishedAt)}`
        : null,
      attached.value
        ? plural(
            attached.value,
            'lien rattaché d’office',
            'liens rattachés d’office'
          )
        : null,
    ]
      .filter(Boolean)
      .join(' · ')
  )
  const keepAll = useKeepInCriteria()
  const message = ref<string | null>(null)
  const failure = ref<string | null>(null)

  const duplicates = computed(
    () => props.items.filter(item => item.duplicateQuestions.length > 0).length
  )
  const portals = computed(() =>
    (latest.value?.portals ?? [])
      .filter(p => p.status === 'read')
      .map(p => EXPLORATION_PORTAL_LABELS[p.portal])
      .join(', ')
  )

  async function keepInCriteria(): Promise<void> {
    message.value = null
    failure.value = null
    try {
      const result = await keepAll.mutateAsync(
        latest.value ? { explorationId: latest.value.id } : {}
      )
      if (result.proposed) {
        feedback.success(
          `${plural(result.proposed, 'proposition envoyée', 'propositions envoyées')} : l’annonce passe À étudier à l’accord complet.`
        )
      } else if (result.kept.length) {
        feedback.success(
          `${plural(result.kept.length, 'annonce gardée', 'annonces gardées')} : à étudier.`
        )
      } else {
        message.value =
          'Aucune annonce « dans les critères » sans doublon à trancher.'
      }
    } catch (error) {
      failure.value = errorMessage(error, 'Les annonces n’ont pas été gardées.')
    }
  }
</script>

<template>
  <details v-if="latest || hasLinks" class="text-sm" data-testid="found-panel">
    <summary
      class="flex min-h-11 w-fit cursor-pointer items-center gap-1.5 font-medium text-accent"
    >
      <UiIcon name="chevron-down" class="size-4" />
      {{ line || 'Liens rattachés d’office' }}
    </summary>
    <div class="grid gap-3.5 pt-1">
      <UiCard
        v-if="latest"
        aria-labelledby="run-title"
        class="flex flex-wrap items-center justify-between gap-x-6 gap-y-3"
        data-testid="exploration-banner"
      >
        <div class="grid min-w-0 flex-[1_1_26rem] gap-1">
          <h3 id="run-title" class="text-base font-semibold">
            {{ explorationHeading(latest) }}
          </h3>
          <p class="text-sm leading-normal text-muted">
            <template v-if="latest.criteria.length"
              >{{ plural(latest.criteria.length, 'critère') }} ·
            </template>
            <template v-if="portals">{{ portals }} · </template>
            {{ latest.summary }}.
            <RouterLink
              :to="{ name: 'exploration', params: { id: latest.id } }"
              class="text-accent underline underline-offset-2 hover:text-fg"
              >Voir le compte rendu</RouterLink
            >
          </p>
        </div>
        <div class="grid justify-items-stretch gap-1 sm:justify-items-end">
          <UiButton
            :loading="keepAll.isPending.value"
            :disabled="items.length === 0"
            data-action="keep-in-criteria"
            @click="keepInCriteria"
          >
            {{
              agreement
                ? 'Proposer celles « dans les critères »'
                : 'Garder celles « dans les critères »'
            }}
          </UiButton>
          <RouterLink
            v-if="duplicates"
            :to="{ name: 'duplicates' }"
            class="text-sm text-accent underline underline-offset-2 hover:text-fg"
            data-testid="waiting-duplicates"
            >{{
              duplicates > 1
                ? `${duplicates} doublons probables attendent toujours ton choix.`
                : 'Un doublon probable attend toujours ton choix.'
            }}</RouterLink
          >
          <span
            v-if="message"
            class="text-sm text-muted"
            role="status"
            data-testid="batch-message"
            >{{ message }}</span
          >
          <UiAlert v-if="failure" data-testid="batch-message">{{
            failure
          }}</UiAlert>
        </div>
      </UiCard>
      <AttachedLinks />
    </div>
  </details>
</template>
