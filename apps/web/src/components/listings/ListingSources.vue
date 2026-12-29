<script setup lang="ts">
  import { computed } from 'vue'
  import { listingSources, sourceCountText, sourcesText } from '@apart/domain'
  import UiButton from '@/components/ui/UiButton.vue'
  import UiPopover from '@/components/ui/UiPopover.vue'
  import type { SourcesView } from '@/lib/sources'
  import PortalChips from './PortalChips.vue'
  import SourceLines from './SourceLines.vue'

  /**
   * Lot 36 (ADR 0054) : « 3 sources », dans les lignes, les cartes, le
   * tableau et l'en-tête de la fiche. Un clic montre chaque source (portail,
   * prix, agence et référence, vue en ligne) et l'ouvre ; « Ajouter une
   * source » mène à « Où la trouver » de la fiche, qui prend un lien collé.
   */
  const props = withDefaults(
    defineProps<{
      sources: SourcesView
      /** Les portails en pastilles devant le compte. */
      chips?: boolean
      withAdd?: boolean
      now?: Date | undefined
    }>(),
    { chips: true, withAdd: false, now: undefined }
  )

  const count = computed(() => sourceCountText(props.sources.links.length))
  const spoken = computed(
    () => `${sourcesText(props.sources.links)} : « ${props.sources.title} »`
  )
  const lines = computed(() =>
    listingSources(
      props.sources.links,
      { principal: props.sources.principal, others: props.sources.others },
      props.now ?? new Date()
    )
  )
</script>

<template>
  <!-- Au-dessus du lien étiré des cartes : le clic ouvre les sources, pas la fiche. -->
  <span
    v-if="sources.links.length"
    class="relative z-10 inline-flex flex-wrap items-center gap-x-1.5"
    data-testid="listing-sources"
    @click.stop
  >
    <PortalChips v-if="chips" :links="sources.links" short />
    <UiPopover label="Où la trouver" align="start">
      <template #trigger>
        <UiButton
          variant="link"
          size="sm"
          icon-right="chevron-down"
          :aria-label="spoken"
          data-testid="sources-open"
          >{{ count }}</UiButton
        >
      </template>
      <div class="grid gap-2 p-1.5">
        <p class="font-semibold">Où la trouver</p>
        <SourceLines :lines="lines" />
        <UiButton
          v-if="withAdd"
          :to="{ name: 'listing', params: { id: sources.listingId } }"
          size="sm"
          icon="plus"
          data-testid="sources-add"
          >Ajouter une source</UiButton
        >
      </div>
    </UiPopover>
  </span>
</template>
