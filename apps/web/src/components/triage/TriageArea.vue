<script setup lang="ts">
  import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
  import { useQuery } from '@tanstack/vue-query'
  import type { EvaluatedListing } from '@apart/contracts'
  import { TRIAGE_CONTEXT_STALE_MS } from '@/composables/useTriageDetails'
  import { contextKeys } from '@/composables/useListingContext'
  import { api } from '@/lib/api'
  import { areaTiles } from '@/lib/triage'
  import ContextMap from '@/components/listings/ContextMap.vue'
  import PrecisionBadge from '@/components/listings/PrecisionBadge.vue'
  import QueryState from '@/components/ui/QueryState.vue'
  import UiCard from '@/components/ui/UiCard.vue'

  /**
   * Lot 37 (ADR 0055) : où est le bien. Tram, courses, sport, quartier et
   * ventes comparables, puis la carte avec le repère et sa précision. Le
   * contexte est celui de la fiche, lu d'avance pour l'annonce suivante. La
   * carte se dessine quand on en approche, puis reste : la carte suivante la
   * recentre au lieu d'en créer une autre.
   */
  const props = defineProps<{
    item: EvaluatedListing
    /** L'annonce est complétée : son quartier peut être lu. */
    ready: boolean
  }>()

  const id = computed(() => props.item.listing.id)
  const context = useQuery({
    queryKey: computed(() => contextKeys.detail(id.value)),
    queryFn: () => api.listings.context(id.value),
    enabled: computed(() => props.ready),
    staleTime: TRIAGE_CONTEXT_STALE_MS,
  })
  const tiles = computed(() =>
    context.data.value
      ? areaTiles(context.data.value, props.item.listing.location)
      : []
  )

  const holder = ref<HTMLElement | null>(null)
  const near = ref(false)
  let observer: IntersectionObserver | null = null
  onMounted(() => {
    if (typeof IntersectionObserver === 'undefined' || !holder.value) {
      near.value = true
      return
    }
    observer = new IntersectionObserver(
      entries => {
        if (!entries.some(e => e.isIntersecting)) return
        near.value = true
        observer?.disconnect()
      },
      { rootMargin: '400px' }
    )
    observer.observe(holder.value)
  })
  onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <UiCard aria-labelledby="triage-area-title" data-testid="triage-area">
    <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 id="triage-area-title" class="text-base font-semibold">
        Où est le bien
      </h2>
      <PrecisionBadge :location="item.listing.location" />
    </div>
    <div ref="holder" class="min-h-96">
      <QueryState
        :query="context"
        :pending="!context.data.value && !context.isError.value"
        skeleton="cards"
        :skeleton-count="2"
        loading-label="du quartier"
        error-fallback="La lecture du quartier a échoué."
      >
        <template v-if="context.data.value">
          <dl
            class="mb-3 grid gap-x-6 gap-y-2.5 sm:grid-cols-2"
            data-testid="triage-area-tiles"
          >
            <div v-for="tile in tiles" :key="tile.id" :data-tile="tile.id">
              <dt class="text-xs text-muted">{{ tile.kicker }}</dt>
              <dd>
                <span
                  class="font-semibold"
                  :class="tile.tone === 'warn' ? 'text-warn' : ''"
                  >{{ tile.value }}</span
                >
                <span class="block text-xs leading-snug text-muted">{{
                  tile.sub
                }}</span>
              </dd>
            </div>
          </dl>
          <ContextMap
            v-if="near && context.data.value.point"
            :context="context.data.value"
          />
          <p
            v-else-if="!context.data.value.point"
            class="text-sm text-warn"
            data-testid="triage-no-point"
          >
            Pas de repère : complète l’adresse ou le quartier pour voir la carte
            et les distances.
          </p>
        </template>
      </QueryState>
    </div>
  </UiCard>
</template>
