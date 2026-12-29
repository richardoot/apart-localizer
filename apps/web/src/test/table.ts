import type { VueWrapper } from '@vue/test-utils'

/** Le texte d'une cellule du tableau des annonces : ligne au titre, colonne à l'en-tête. */
export function cellOf(
  wrapper: VueWrapper,
  title: string,
  column: string
): string {
  const index = wrapper
    .findAll('thead th')
    .findIndex(th => th.text().trim().startsWith(column))
  const row = wrapper.findAll('tbody tr').find(tr => tr.text().includes(title))
  if (index < 0 || !row) throw new Error(`${title} / ${column} introuvable`)
  return row.findAll('th, td')[index]?.text().trim() ?? ''
}
