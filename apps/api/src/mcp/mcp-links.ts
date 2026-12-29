import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import {
  LISTING_LINK_ORIGIN_LABELS,
  LISTING_PORTAL_LABELS,
  McpAddListingLinkInputSchema,
} from '@apart/contracts'
import type {
  EvaluatedListing,
  ListingLink,
  ListingLinkWriteResult,
} from '@apart/contracts'
import {
  formatEuros,
  linkCountText,
  linkPriceGap,
  linkStateText,
  priceGapText,
  sellerText,
  shown,
} from '@apart/domain'
import type { McpToolContext } from './mcp-tools'
import { describeCriteriaChanges, describeListing } from './mcp-tools'
import { writtenListing } from './mcp-compact'
import { toolConfig } from './mcp-catalog'
import { answer, dataResult, writeRefusal } from './tool-results'

/**
 * Lot 18 : une annonce, plusieurs portails, au connecteur. Claude lit la même
 * annonce sur un autre portail dans le navigateur de l'utilisateur (jamais
 * le serveur) et la rattache à la fiche avec `add_listing_link` — seulement
 * si l'agence ET la référence sont les mêmes ; sinon il la dépose dans « À
 * valider » (`record_exploration`). Aucune logique métier ici : `domain`
 * décide, le service écrit.
 */

const CHANNEL = 'mcp' as const

/** Un lien en une ligne : portail, prix, écart, état, origine, identifiant. */
export function describeLink(
  link: ListingLink,
  links: readonly ListingLink[],
  now: Date = new Date()
): string {
  const gap = linkPriceGap(link, links)
  return [
    `- ${LISTING_PORTAL_LABELS[link.portal]}${link.primary ? ' (lien principal)' : ''}`,
    link.price !== null ? formatEuros(link.price) : 'prix à relever',
    gap !== null ? priceGapText(gap) : null,
    link.online
      ? linkStateText(link, now)
      : linkStateText(link, now).toLowerCase(),
    LISTING_LINK_ORIGIN_LABELS[link.origin],
    link.readReference ? `réf. lue ${link.readReference}` : null,
    `${link.url} [lien ${link.id}]`,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** « Où la trouver » et « Qui la vend » en quelques lignes (get_listing). */
export function describeLinksAndSeller(
  item: EvaluatedListing,
  now: Date = new Date()
): string {
  const l = item.listing
  return [
    `Vendeur : ${sellerText(l)}${l.sellerType === 'unknown' ? ' (à relever sur la page, jamais deviné)' : ''}.`,
    item.links.length
      ? `Liens (${linkCountText(item.links)}) :`
      : 'Aucun lien : ajoute celui de la page avec add_listing_link.',
    ...item.links.map(link => describeLink(link, item.links, now)),
  ].join('\n')
}

/** Le lien ajouté : résumé, proposition de prix, annonce à jour. */
export function describeLinkWrite(result: ListingLinkWriteResult): string {
  return [
    `${result.summary}${result.link ? ` [lien ${result.link.id}]` : ''}.`,
    result.priceProposal
      ? `${result.priceProposal.text} Non appliqué : le prix de la fiche a été saisi à la main ; propose-le au membre (update_listing ou record_price_change après son accord).`
      : null,
    `Annonce : ${describeListing(result.listing)}`,
    describeCriteriaChanges(result.listing.criteriaChanges),
  ]
    .filter(Boolean)
    .join('\n')
}

/** L'outil du lot 18. */
export function registerLinkTools(
  server: McpServer,
  ctx: McpToolContext
): void {
  server.registerTool(
    'add_listing_link',
    toolConfig('add_listing_link', McpAddListingLinkInputSchema),
    async ({ listingId, ...input }) =>
      answer(async () => {
        const denied = writeRefusal(ctx.scopes)
        if (denied) return denied
        const result = await ctx.links.add(ctx.member, listingId, input, {
          channel: CHANNEL,
          origin: 'claude',
          strictSeller: true,
        })
        return dataResult(describeLinkWrite(shown(result)), {
          ...result,
          listing: writtenListing(result.listing),
        })
      })
  )
}
