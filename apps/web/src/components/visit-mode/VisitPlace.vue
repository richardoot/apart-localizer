<script setup lang="ts">
  import { computed } from 'vue'
  import type { ListingContact } from '@apart/contracts'
  import UiButton from '@/components/ui/UiButton.vue'
  import { cardClasses } from '@/lib/ui'
  import { directionsUrl, phoneHref } from '@/lib/visit-mode'
  import type { VisitAddress } from '@/lib/visit-mode'

  /**
   * Lot 33 : y aller et prévenir, en tête du mode visite. L'adresse, l'itinéraire
   * (seulement si elle est connue à la rue ou au numéro : un centre de quartier
   * enverrait au mauvais endroit) et l'appel à l'interlocuteur. Rien ne part
   * vers le service de cartes avant le clic.
   */
  const props = defineProps<{
    address: VisitAddress | null
    contact: Pick<ListingContact, 'agencyName' | 'contactName' | 'phone'> | null
  }>()
  const directions = computed(() => directionsUrl(props.address))
  const call = computed(() => phoneHref(props.contact?.phone ?? null))
  const who = computed(() =>
    [props.contact?.contactName, props.contact?.agencyName]
      .filter(Boolean)
      .join(', ')
  )
</script>

<template>
  <section
    v-if="address?.text || who || call"
    :class="cardClasses('default', 'sm')"
    class="grid gap-2"
    aria-labelledby="vm-place"
    data-testid="visit-place"
  >
    <h2 id="vm-place" class="font-display text-base font-bold">Y aller</h2>
    <p v-if="address?.text" data-testid="visit-address">
      {{ address.text }}
      <span v-if="!directions" class="block text-sm text-muted"
        >Adresse exacte inconnue : demande-la à l’annonceur avant de
        partir.</span
      >
    </p>
    <p v-if="who" class="text-sm text-muted" data-testid="visit-contact">
      {{ who }}
    </p>
    <div v-if="directions || call" class="flex gap-2 *:flex-1">
      <UiButton
        v-if="directions"
        :href="directions"
        variant="outline"
        icon="map-pin"
        target="_blank"
        rel="noopener noreferrer"
        data-testid="visit-directions"
        >Itinéraire<span class="sr-only"> (nouvel onglet)</span></UiButton
      >
      <UiButton v-if="call" :href="call" data-testid="visit-call"
        >Appeler {{ contact?.phone }}</UiButton
      >
    </div>
  </section>
</template>
