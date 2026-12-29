import { onScopeDispose, watch } from 'vue'
import type { Ref } from 'vue'

/**
 * Lot 37 (ADR 0055) : la hauteur d'une barre d'actions collée en bas d'une
 * page, donnée à `--page-bar` : les messages (`FeedbackHost`) se posent
 * au-dessus et ne cachent jamais un bouton.
 */
export function usePageBar(bar: Readonly<Ref<HTMLElement | null>>): void {
  const root = document.documentElement
  let observer: ResizeObserver | null = null
  const clear = (): void => {
    observer?.disconnect()
    observer = null
    root.style.removeProperty('--page-bar')
  }
  watch(bar, element => {
    clear()
    if (!element) return
    const measure = (): void =>
      root.style.setProperty('--page-bar', `${element.offsetHeight}px`)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    observer = new ResizeObserver(measure)
    observer.observe(element)
  })
  onScopeDispose(clear)
}
