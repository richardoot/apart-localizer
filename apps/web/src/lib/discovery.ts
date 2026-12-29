import { EXPLORATION_PORTAL_LABELS } from '@apart/contracts'
import type { EvaluatedListing, ListingDiscovery } from '@apart/contracts'
import { formatRelativeDays } from './format'

/**
 * Lot 34 (ADR 0052) : d'où vient une annonce trouvée par Claude ou reçue par
 * e-mail, en mots. Pur, testé.
 */

/** « Claude · SeLoger », « Alerte e-mail » ; null pour une annonce ajoutée à la main. */
export function discoverySource(
  discovery: ListingDiscovery | null
): string | null {
  if (!discovery) return null
  if (discovery.origin === 'email') return 'Alerte e-mail'
  return discovery.portal
    ? `Claude · ${EXPLORATION_PORTAL_LABELS[discovery.portal]}`
    : 'Claude'
}

/** « Claude · SeLoger · il y a 2 j ». */
export function discoveryMeta(
  item: Pick<EvaluatedListing, 'discovery'>,
  now: Date = new Date()
): string | null {
  const source = discoverySource(item.discovery)
  return source && item.discovery
    ? `${source} · ${formatRelativeDays(item.discovery.receivedAt, now)}`
    : null
}

/** Qui a lu la fiche, donc ce qu'il faut en vérifier. */
export function discoveryReadText(discovery: ListingDiscovery): string {
  if (discovery.extractedBy === 'claude') return 'Lue sur la page par Claude'
  return discovery.extractedBy === 'ai'
    ? 'Lue dans l’e-mail par l’IA'
    : 'Lue dans l’e-mail (analyseur simple)'
}
