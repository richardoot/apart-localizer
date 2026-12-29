/**
 * Rend le focus à `target` s'il s'est perdu : le bouton cliqué a disparu
 * avec son bloc, le focus est retombé sur la page (ou sur le dialogue qui
 * porte le bloc, sous un panneau). Un focus posé ailleurs n'est pas repris.
 */
export function catchLostFocus(
  target: HTMLElement | null | undefined,
  within: HTMLElement | null | undefined = target
): void {
  if (!target || !within) return
  const active = document.activeElement
  if (active && (active === within || !active.contains(within))) return
  target.focus({ preventScroll: true })
}
