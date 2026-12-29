<script setup lang="ts">
  import { DialogContent, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
  import { useSwipe } from '@/composables/useSwipe'
  import UiButton from '@/components/ui/UiButton.vue'
  import UiIcon from '@/components/ui/UiIcon.vue'

  /**
   * Lot 37 (ADR 0055) : une photo en plein écran. Flèches du clavier, boutons
   * ou balayage ; Échap ou « Fermer » ramène où l'on était, focus compris.
   */
  defineProps<{ src: string; position: number; count: number }>()
  const emit = defineEmits<{ go: [step: 1 | -1]; close: []; error: [] }>()
  const swipe = useSwipe(step => emit('go', step))

  function onKey(event: KeyboardEvent): void {
    if (event.key === 'ArrowRight') emit('go', 1)
    else if (event.key === 'ArrowLeft') emit('go', -1)
    else if (event.key.toLowerCase() === 'f') emit('close')
    else return
    event.preventDefault()
    event.stopPropagation()
  }
</script>

<template>
  <DialogRoot :open="true" @update:open="open => !open && emit('close')">
    <DialogPortal>
      <DialogContent
        class="fixed inset-0 z-40 flex flex-col bg-black text-white outline-none"
        :aria-describedby="undefined"
        data-testid="photo-viewer"
        @keydown="onKey"
      >
        <header
          class="flex items-center justify-between gap-3 px-4 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2"
        >
          <DialogTitle class="text-base font-semibold" aria-live="polite">
            Photo {{ position }} sur {{ count }}
          </DialogTitle>
          <UiButton
            size="icon"
            aria-label="Fermer le plein écran"
            data-action="close-viewer"
            @click="emit('close')"
          >
            <UiIcon name="close" class="size-5" />
          </UiButton>
        </header>
        <div
          class="relative min-h-0 flex-1 touch-pan-y"
          @touchstart.passive="swipe.touchstart"
          @touchend.passive="swipe.touchend"
        >
          <img
            :key="src"
            :src="src"
            :alt="`Photo ${position} sur ${count}`"
            decoding="async"
            referrerpolicy="no-referrer"
            class="absolute inset-0 size-full object-contain"
            @error="emit('error')"
          />
          <template v-if="count > 1">
            <UiButton
              size="icon"
              class="absolute top-1/2 left-3 -translate-y-1/2"
              aria-label="Photo précédente"
              @click="emit('go', -1)"
            >
              <UiIcon name="chevron-left" class="size-5" />
            </UiButton>
            <UiButton
              size="icon"
              class="absolute top-1/2 right-3 -translate-y-1/2"
              aria-label="Photo suivante"
              @click="emit('go', 1)"
            >
              <UiIcon name="chevron-right" class="size-5" />
            </UiButton>
          </template>
        </div>
        <div class="h-[max(0.5rem,env(safe-area-inset-bottom))]" />
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
