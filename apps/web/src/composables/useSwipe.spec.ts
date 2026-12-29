/** Lot 37 : balayer une photo au doigt. */
import { describe, expect, it, vi } from 'vitest'
import { useSwipe } from './useSwipe'

const touch = (x: number, y: number) => ({ clientX: x, clientY: y })
function gesture(from: [number, number], to: [number, number], fingers = 1) {
  const onSwipe = vi.fn()
  const swipe = useSwipe(onSwipe)
  swipe.touchstart({
    touches: Array.from({ length: fingers }, () => touch(...from)),
  } as unknown as TouchEvent)
  swipe.touchend({ changedTouches: [touch(...to)] } as unknown as TouchEvent)
  return onSwipe
}

describe('useSwipe', () => {
  it('vers la gauche : la suivante ; vers la droite : la précédente', () => {
    expect(gesture([200, 100], [80, 110])).toHaveBeenCalledWith(1)
    expect(gesture([80, 100], [200, 90])).toHaveBeenCalledWith(-1)
  })
  it('un défilement, un geste court ou un zoom à deux doigts ne changent rien', () => {
    expect(gesture([100, 100], [50, 300])).not.toHaveBeenCalled()
    expect(gesture([100, 100], [80, 100])).not.toHaveBeenCalled()
    expect(gesture([200, 100], [80, 100], 2)).not.toHaveBeenCalled()
  })
})
