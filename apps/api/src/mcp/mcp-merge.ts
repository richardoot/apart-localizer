import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import {
  LISTING_SELLER_ORIGIN_LABELS,
  LISTING_STATUS_LABELS,
  McpAddListingSellerInputSchema,
  McpFindSimilarListingsInputSchema,
  McpMergeListingsInputSchema,
  SIMILARITY_LEVEL_LABELS,
} from '@apart/contracts'
import type {
  EvaluatedListing,
  ListingMergeResult,
  ListingSellerWriteResult,
  SimilarListing,
  SimilarListingsResult,
} from '@apart/contracts'
import {
  formatEuros,
  formatParisDay,
  otherSellerText,
  sellersCountText,
  similarityPercent,
  step,
  shown,
} from '@apart/domain'
import type { McpToolContext } from './mcp-tools'
import { describeCriteriaChanges, describeListing } from './mcp-tools'
import { writtenListing } from './mcp-compact'
import { toolConfig } from './mcp-catalog'
import { answer, dataResult, refusal, writeRefusal } from './tool-results'

/**
 * Lot 27 (ADR 0037) au connecteur : retrouver les annonces qui se
 * ressemblent, fusionner deux fiches du même bien, enregistrer une autre
 * agence et sa référence. Le doublon fusionné est caché des listes, la fusion
 * s'annule dans l'application pendant sept jours, puis le doublon est
 * supprimé (lot 30) ; elle demande l'accord du membre, donné dans la
 * conversation. Aucune logique métier ici :
 * `domain` décide, les services écrivent.
 */

const CHANNEL = 'mcp' as const

/** Les autres agences d'une fiche et ses fusions, en quelques lignes (get_listing). */
export function describeSellersAndMerges(
  item: EvaluatedListing
): string | null {
  const lines: string[] = []
  if (item.mergedInto) {
    lines.push(
      `FICHE FUSIONNÉE : doublon de « ${item.mergedInto.title} » [id ${item.mergedInto.id}]. Elle n’est plus suivie : lis et modifie plutôt cette autre fiche.`
    )
  }
  if (item.sellers.length) {
    const count = sellersCountText(item.listing, item.sellers)
    lines.push(
      `${count ?? 'Autres agences'} ; autres agences du même bien, chacune avec sa référence :`,
      ...item.sellers.map(
        seller =>
          `- ${otherSellerText(seller)} (${LISTING_SELLER_ORIGIN_LABELS[seller.origin]})`
      )
    )
  }
  if (item.absorbed.length) {
    lines.push(
      'Doublons fusionnés dans cette fiche (annulables dans l’application, puis supprimés) :',
      ...item.absorbed.map(
        merge =>
          `- « ${merge.absorbedTitle} » [id ${merge.absorbedId}], annulable jusqu’au ${formatParisDay(merge.undoUntil)}`
      )
    )
  }
  if (item.duplicateQuestions.length) {
    lines.push(
      'Peut-être le même bien (l’application demande au membre de confirmer, ou de dire que ce sont deux biens différents) :',
      ...item.duplicateQuestions.map(
        question => `- « ${question.otherTitle} » [id ${question.otherId}]`
      )
    )
  }
  return lines.length ? lines.join('\n') : null
}

/** Une annonce ressemblante en une ligne : niveau, note, faits, ce qui concorde, ce qui diffère. */
export function describeSimilar(item: SimilarListing): string {
  const facts = [
    formatEuros(item.price),
    item.surface !== null ? `${item.surface} m²` : null,
    item.commune,
    LISTING_STATUS_LABELS[item.status],
  ]
    .filter(Boolean)
    .join(', ')
  const matches = item.matches.map(m => m.text).join(' ; ')
  const differences = item.differences.map(d => d.text).join(' ; ')
  return [
    `- ${SIMILARITY_LEVEL_LABELS[item.level]} (${similarityPercent(item.score)}) : « ${item.title} » (${facts}) [id ${item.listingId}]`,
    matches ? `  Concorde : ${matches}` : null,
    differences ? `  Diffère : ${differences}` : null,
  ]
    .filter(Boolean)
    .join('\n')
}

export function describeSimilarResult(result: SimilarListingsResult): string {
  return [
    `${result.summary} (${result.compared} comparée${result.compared > 1 ? 's' : ''}).`,
    ...result.items.map(describeSimilar),
    result.items.length
      ? 'Une ressemblance n’est pas une preuve : montre les deux fiches au membre avant toute fusion (merge_listings).'
      : null,
  ]
    .filter(Boolean)
    .join('\n')
}

export function describeMerge(result: ListingMergeResult): string {
  return [
    `${result.summary}.`,
    result.priceText,
    `« ${result.merge.absorbedTitle} » [id ${result.merge.absorbedId}] est gardée mais cachée des listes ; la fusion s’annule dans l’application (fiche « ${result.merge.keptTitle} », « Fiches fusionnées »).`,
    `Fiche gardée : ${describeListing(result.listing)}`,
    describeSellersAndMerges(result.listing),
    describeCriteriaChanges(result.listing.criteriaChanges),
  ]
    .filter(Boolean)
    .join('\n')
}

export function describeSellerWrite(result: ListingSellerWriteResult): string {
  return [
    `${result.summary}.`,
    describeSellersAndMerges(result.listing),
    'Une annonce lue avec cette agence et cette référence sera reconnue comme la même (doublons, rattachement d’office, add_listing_link).',
  ]
    .filter(Boolean)
    .join('\n')
}

/** Les outils du lot 27. */
export function registerMergeTools(
  server: McpServer,
  ctx: McpToolContext
): void {
  server.registerTool(
    'find_similar_listings',
    toolConfig('find_similar_listings', McpFindSimilarListingsInputSchema),
    async ({ listingId, draftId, q, limit, ...fields }) =>
      answer(async () => {
        const result = await ctx.similar.find(ctx.member, {
          listingId,
          draftId,
          q,
          limit,
          fields,
        })
        return dataResult(describeSimilarResult(shown(result)), result)
      })
  )

  server.registerTool(
    'merge_listings',
    toolConfig('merge_listings', McpMergeListingsInputSchema),
    async input =>
      answer(async () => {
        const denied = writeRefusal(ctx.scopes)
        if (denied) return denied
        if (!input.confirmedInChat) {
          return refusal(
            'Refusé : une fusion demande l’accord du membre. Montre-lui les deux fiches (get_listing), attends qu’il confirme que c’est le même bien, puis rappelle merge_listings avec confirmedInChat: true. Rien n’a été modifié.'
          )
        }
        const result = await ctx.merges.merge(
          ctx.member,
          input.keepId,
          {
            absorbedId: input.mergeId,
            expectedUpdatedAt: input.expectedKeepUpdatedAt,
            expectedAbsorbedUpdatedAt: input.expectedMergeUpdatedAt,
          },
          CHANNEL
        )
        return dataResult(
          describeMerge(shown(result)),
          { ...result, listing: writtenListing(result.listing) },
          [
            step('Question suivante, avec le même `skip` si tu en as un.', {
              tool: 'find_duplicates',
              arguments: { pending: true },
              when: 'tu passes en revue les questions « même bien ? »',
            }),
          ]
        )
      })
  )

  server.registerTool(
    'add_listing_seller',
    toolConfig('add_listing_seller', McpAddListingSellerInputSchema),
    async input =>
      answer(async () => {
        const denied = writeRefusal(ctx.scopes)
        if (denied) return denied
        if (!input.confirmedInChat) {
          return refusal(
            'Refusé : enregistrer une autre agence revient à dire que c’est le même bien. Demande au membre de le confirmer, puis rappelle add_listing_seller avec confirmedInChat: true ; au moindre doute, dépose l’annonce dans « À valider » (record_exploration). Rien n’a été modifié.'
          )
        }
        const result = await ctx.sellers.add(
          ctx.member,
          input.listingId,
          {
            sellerType: input.sellerType,
            sellerName: input.sellerName,
            sellerReference: input.reference,
            expectedUpdatedAt: input.expectedUpdatedAt,
          },
          { channel: CHANNEL, origin: 'claude' }
        )
        return dataResult(describeSellerWrite(shown(result)), {
          ...result,
          listing: writtenListing(result.listing),
        })
      })
  )
}
