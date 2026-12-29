<script setup lang="ts">
  import { computed } from 'vue'
  import type { EvaluatedListing } from '@apart/contracts'
  import { sellerLines, triageSources } from '@/lib/triage'
  import UiButton from '@/components/ui/UiButton.vue'

  /**
   * Lot 37 (ADR 0055) : un bouton par portail où l'annonce est publiée, dans
   * un nouvel onglet : le tri reste où il est. `open` prévient la page, qui
   * ouvre la saisie rapide pour le retour. Qui la vend, dessous.
   */
  const props = defineProps<{ item: EvaluatedListing }>()
  const emit = defineEmits<{ open: [] }>()
  const sources = computed(() => triageSources(props.item))
  const sellers = computed(() => sellerLines(props.item))
</script>

<template>
  <div class="grid gap-1.5" data-testid="triage-sources">
    <div v-if="sources.length" class="flex flex-wrap gap-2">
      <UiButton
        v-for="source in sources"
        :key="source.id"
        :href="source.url"
        :variant="source.online ? 'outline' : 'secondary'"
        icon-right="external"
        target="_blank"
        rel="noopener noreferrer"
        data-testid="triage-link"
        @click="emit('open')"
        >Voir sur {{ source.label
        }}<template v-if="source.price"> · {{ source.price }}</template
        ><template v-if="!source.online"> · plus en ligne</template>
        <span class="sr-only">(nouvel onglet)</span></UiButton
      >
    </div>
    <p v-else class="text-sm text-muted">Aucun lien vers un portail.</p>
    <p class="text-sm text-muted" data-testid="triage-sellers">
      {{
        sellers.length
          ? `Vendue par ${sellers.join(' ; ')}`
          : 'Vendeur non indiqué'
      }}
    </p>
  </div>
</template>
