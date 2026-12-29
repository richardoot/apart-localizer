/** Lot 37 : la place d'une barre d'actions collée en bas. */
import { describe, expect, it } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import type { Ref } from 'vue'
import { usePageBar } from './usePageBar'

const height = () =>
  document.documentElement.style.getPropertyValue('--page-bar')

describe('usePageBar', () => {
  it('donne la hauteur de la barre, puis la retire avec elle', async () => {
    const element = document.createElement('div')
    Object.defineProperty(element, 'offsetHeight', { value: 120 })
    const bar = ref(null) as Ref<HTMLElement | null>
    const scope = effectScope()
    scope.run(() => usePageBar(bar))
    expect(height()).toBe('')
    bar.value = element
    await nextTick()
    expect(height()).toBe('120px')
    bar.value = null
    await nextTick()
    expect(height()).toBe('')
    bar.value = element
    await nextTick()
    scope.stop()
    expect(height()).toBe('')
  })
})
