<script setup lang="ts">
  import type { ListingSourceLine } from '@apart/domain'
  import UiBadge from '@/components/ui/UiBadge.vue'
  import UiButton from '@/components/ui/UiButton.vue'

  /**
   * Lot 36 (ADR 0054) : une ligne par source d'une annonce : le portail (un
   * lien vers sa page), le prix qu'il affiche, l'agence et sa référence,
   * quand elle a été vue. « Plus en ligne » est écrit, jamais seulement
   * barré.
   */
  defineProps<{ lines: readonly ListingSourceLine[] }>()
</script>

<template>
  <ul class="m-0 grid list-none gap-2 p-0" data-testid="source-lines">
    <li
      v-for="line in lines"
      :key="line.id"
      class="grid min-w-0 gap-0.5 text-sm"
      :data-source="line.id"
      :data-online="line.online"
    >
      <span class="flex flex-wrap items-center gap-x-2">
        <UiButton
          :href="line.url"
          variant="link"
          size="sm"
          target="_blank"
          rel="noopener noreferrer"
          icon-right="external"
          :class="line.online ? '' : 'text-muted line-through'"
          >{{ line.portalLabel
          }}<span class="sr-only"> (nouvel onglet)</span></UiButton
        >
        <span class="font-medium tabular-nums">{{ line.priceText }}</span>
        <UiBadge v-if="line.gapText" tone="warn">{{ line.gapText }}</UiBadge>
      </span>
      <span v-if="line.sellerText" class="break-words">{{
        line.sellerText
      }}</span>
      <span class="text-xs text-muted">{{ line.stateText }}</span>
    </li>
  </ul>
</template>
