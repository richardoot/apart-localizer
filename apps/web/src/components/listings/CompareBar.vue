<script setup lang="ts">
  import { COMPARE_MAX } from '@apart/contracts'
  import { plural } from '@/lib/format'
  import UiButton from '@/components/ui/UiButton.vue'

  /**
   * Lot 26 (ADR 0036) : la barre « Comparer (n) », collée en bas de la liste
   * (au-dessus de la barre de navigation au téléphone) dès qu'une annonce est
   * cochée, depuis la liste, les cartes ou le tableau. Six au plus : la page
   * Comparer et le serveur s'arrêtent là (`COMPARE_MAX`). Lot 36 :
   * « Fusionner » compare les mêmes annonces pour n'en faire qu'une fiche.
   */
  defineProps<{ count: number }>()
  const emit = defineEmits<{ compare: []; merge: []; clear: [] }>()
</script>

<template>
  <div
    v-if="count > 0"
    class="sticky bottom-[calc(var(--bottom-nav,0px)+0.5rem)] z-10 mb-[var(--bottom-safe,0px)] flex items-center justify-between gap-2 rounded-2xl border border-accent bg-surface px-2 py-1.5 shadow-lg sm:gap-3 sm:px-3 sm:py-2"
    role="region"
    aria-label="Comparaison"
    data-testid="compare-bar"
  >
    <span class="text-sm" aria-live="polite"
      ><span class="sr-only sm:not-sr-only">{{
        plural(count, 'annonce cochée', 'annonces cochées')
      }}</span>
      <span class="hidden text-muted sm:inline"
        >({{ COMPARE_MAX }} au plus)</span
      ></span
    >
    <span class="flex min-w-0 flex-1 justify-end gap-1.5 sm:flex-none sm:gap-2">
      <UiButton
        size="sm"
        variant="ghost"
        class="mr-auto sm:mr-0"
        data-testid="compare-clear"
        @click="emit('clear')"
      >
        Décocher
      </UiButton>
      <UiButton
        size="sm"
        :disabled="count < 2"
        data-testid="compare-merge"
        @click="emit('merge')"
      >
        Fusionner
      </UiButton>
      <UiButton
        variant="primary"
        size="sm"
        :disabled="count < 2"
        data-testid="compare-go"
        @click="emit('compare')"
      >
        Comparer ({{ count }})
      </UiButton>
    </span>
  </div>
</template>
