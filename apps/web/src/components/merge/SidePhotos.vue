<script setup lang="ts">
  import { computed, ref, watch } from 'vue'
  import type { ListingCover as Cover } from '@apart/contracts'
  import ListingCover from '@/components/listings/ListingCover.vue'
  import UiButton from '@/components/ui/UiButton.vue'
  import UiIcon from '@/components/ui/UiIcon.vue'

  /**
   * Lot 36 (ADR 0054) : les photos d'une fiche comparée, une à la fois, pour
   * reconnaître la même pièce d'une annonce à l'autre. Des liens du portail
   * (lot 32), sans référent ; à défaut, la couverture (photo de visite).
   */
  const props = defineProps<{
    photos: readonly string[]
    title: string
    cover?: Cover | null
  }>()

  const failed = ref<ReadonlySet<string>>(new Set())
  const index = ref(0)
  watch(
    () => props.photos.join('|'),
    () => {
      failed.value = new Set()
      index.value = 0
    }
  )
  const shown = computed(() => props.photos.filter(p => !failed.value.has(p)))
  const position = computed(() =>
    shown.value.length ? index.value % shown.value.length : 0
  )
  const current = computed(() => shown.value[position.value] ?? null)
  function onError(url: string): void {
    failed.value = new Set([...failed.value, url])
  }
</script>

<template>
  <div class="grid gap-1">
    <img
      v-if="current"
      :key="current"
      :src="current"
      :alt="`Photo ${position + 1} de « ${title} »`"
      decoding="async"
      referrerpolicy="no-referrer"
      class="h-28 w-full rounded-lg bg-surface-2 object-cover sm:h-44"
      data-testid="side-photo"
      @error="onError(current)"
    />
    <ListingCover v-else-if="cover?.thumbnailUrl" :cover="cover" size="card" />
    <span
      v-else
      class="flex h-28 items-center justify-center rounded-lg bg-surface-2 text-xs text-muted sm:h-44"
      data-testid="side-no-photo"
      >Pas de photo</span
    >
    <!-- Hauteur réservée : les titres restent alignés d’une fiche à l’autre. -->
    <div class="flex min-h-11 items-center sm:min-h-8">
      <UiButton
        v-if="shown.length > 1"
        size="sm"
        variant="ghost"
        class="justify-self-start"
        :aria-label="`Photo suivante de « ${title} » (${position + 1} sur ${shown.length})`"
        data-action="next-side-photo"
        @click="index = position + 1"
      >
        Photo {{ position + 1 }}/{{ shown.length }}
        <UiIcon name="chevron-right" class="size-4" />
      </UiButton>
    </div>
  </div>
</template>
