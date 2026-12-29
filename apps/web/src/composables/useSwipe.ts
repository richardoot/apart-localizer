/**
 * Lot 37 : balayer une photo au doigt. Un geste plus vertical qu'horizontal
 * reste un défilement ; un second doigt (zoom) annule. Rien n'est capturé :
 * l'élément garde `touch-action: pan-y`.
 */
export const SWIPE_MIN_PX = 40

export function useSwipe(onSwipe: (step: 1 | -1) => void): {
  touchstart: (event: TouchEvent) => void
  touchend: (event: TouchEvent) => void
} {
  let start: { x: number; y: number } | null = null
  return {
    touchstart(event) {
      const touch = event.touches[0]
      start =
        event.touches.length === 1 && touch
          ? { x: touch.clientX, y: touch.clientY }
          : null
    },
    touchend(event) {
      const touch = event.changedTouches[0]
      if (!start || !touch) return
      const dx = touch.clientX - start.x
      const dy = touch.clientY - start.y
      start = null
      if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 1.5)
        return
      onSwipe(dx < 0 ? 1 : -1)
    },
  }
}
