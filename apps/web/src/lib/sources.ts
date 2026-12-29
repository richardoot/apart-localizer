import type { EvaluatedListing, ListingLink } from '@apart/contracts'
import { orderLinks } from '@apart/domain'
import type { SellerFacts } from '@apart/domain'

/**
 * Lot 36 (ADR 0054) : ce que « 3 sources » lit d'une annonce, le lien
 * principal d'abord. Les textes sont dans `domain` (`listing-sources.ts`).
 */
export interface SourcesView {
  listingId: string
  title: string
  links: readonly ListingLink[]
  principal: SellerFacts
  others: readonly SellerFacts[]
}

export function sourcesOf(
  item: Pick<EvaluatedListing, 'listing' | 'links' | 'sellers'>
): SourcesView {
  const { id, title, sellerType, sellerName, sellerReference } = item.listing
  return {
    listingId: id,
    title,
    links: orderLinks(item.links),
    principal: { sellerType, sellerName, sellerReference },
    others: item.sellers,
  }
}
