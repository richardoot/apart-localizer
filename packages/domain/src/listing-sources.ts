import { LISTING_PORTAL_LABELS } from '@apart/contracts'
import type { ListingPortal } from '@apart/contracts'
import { formatEuros } from './format.js'
import { linkPriceGap, linkStateText, priceGapText } from './listing-links.js'
import type { LinkState } from './listing-links.js'
import { isEmptySeller, otherSellerText } from './seller.js'
import type { SellerFacts } from './seller.js'

/**
 * Lot 36 (ADR 0054) : les sources d'une annonce, dites partout de la même
 * façon (lignes, cartes, fiche, comparaison) : le portail, le prix affiché,
 * l'agence et sa référence, quand elle a été vue, si elle est encore en
 * ligne. Pur.
 */

export interface ListingSourceLine {
  id: string
  portal: ListingPortal
  portalLabel: string
  url: string
  online: boolean
  /** « 214 000 € », ou « prix à relever ». */
  priceText: string
  /** « +5 000 € : frais inclus ? » quand un autre portail affiche moins cher. */
  gapText: string | null
  /** L'agence et sa référence, si elles sont connues pour ce lien. */
  sellerText: string | null
  /** « vue hier », « Plus en ligne · le 4 nov. ». */
  stateText: string
}

/** « 3 sources », « 1 source », « Aucune source ». */
export function sourceCountText(count: number): string {
  if (count === 0) return 'Aucune source'
  return `${count} source${count > 1 ? 's' : ''}`
}

/** « 3 sources, dont 1 plus en ligne » (lecteurs d'écran, infobulle). */
export function sourcesText(
  links: readonly Pick<LinkState, 'online'>[]
): string {
  const offline = links.filter(link => !link.online).length
  const head = sourceCountText(links.length)
  if (offline === 0) return head
  if (offline === links.length) return `${head}, plus en ligne`
  return `${head}, dont ${offline} plus en ligne`
}

/**
 * Une ligne par lien, dans l'ordre reçu. L'agence d'un lien est celle lue sur
 * sa page ; à défaut, celle de la fiche quand elle n'a qu'un lien et qu'un
 * vendeur connu (sinon on ne sait pas laquelle : rien n'est dit).
 */
export function listingSources(
  links: readonly LinkState[],
  sellers: { principal: SellerFacts; others: readonly SellerFacts[] },
  now: Date
): ListingSourceLine[] {
  const only =
    links.length === 1 &&
    sellers.others.length === 0 &&
    !isEmptySeller(sellers.principal)
      ? sellers.principal
      : null
  return links.map(link => {
    const read: SellerFacts | null =
      link.readSellerName || link.readReference
        ? {
            sellerType: 'agency',
            sellerName: link.readSellerName ?? null,
            sellerReference: link.readReference ?? null,
          }
        : only
    const gap = linkPriceGap(link, links)
    return {
      id: link.id,
      portal: link.portal,
      portalLabel: LISTING_PORTAL_LABELS[link.portal],
      url: link.url,
      online: link.online,
      priceText:
        link.price === null ? 'prix à relever' : formatEuros(link.price),
      gapText: gap === null ? null : priceGapText(gap),
      sellerText: read ? otherSellerText(read) : null,
      stateText: linkStateText(link, now),
    }
  })
}
