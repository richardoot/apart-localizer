import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import {
  EXPLORATION_PORTAL_LABELS,
  McpSetDraftStatusInputSchema,
  McpFindSimilarDraftsInputSchema,
  McpGetDraftInputSchema,
  McpListDraftsInputSchema,
  McpMergeDraftIntoListingInputSchema,
  McpMergeDraftsInputSchema,
  McpUpdateDraftInputSchema,
  SIMILARITY_LEVEL_LABELS,
} from '@apart/contracts'
import type {
  ListingDraft,
  ListingDraftStatus,
  ListingMergeField,
  SimilarDraft,
} from '@apart/contracts'
import {
  describeReadingGaps,
  formatEuros,
  plural,
  readingGaps,
  similarityPercent,
  validateSteps,
  shown,
  externalText,
  composedText,
} from '@apart/domain'
import type { McpToolContext } from './mcp-tools'
import { compactDraft } from './mcp-compact'
import { toolConfig } from './mcp-catalog'
import { answer, dataResult, refusal, writeRefusal } from './tool-results'

/**
 * Lot 31 (ADR 0044) au connecteur : les annonces à valider, écartées,
 * reconnues ou gardées, sous leurs anciens noms (« brouillons »), se lisent, se corrigent, se comparent entre eux et aux
 * annonces suivies ; lot 34 : ce sont des annonces au statut « À valider »,
 * ces outils n'en sont qu'une lecture ; Claude peut les garder, les
 * écarter, les repêcher, dire qu'ils sont une annonce suivie (« C'est la
 * même ») ou fusionner deux brouillons du même bien. Chaque décision et
 * chaque fusion demandent l'accord du membre dans la conversation
 * (`confirmedInChat`) ; garder ou écarter suit la décision à plusieurs du
 * lot 21 (une proposition en son nom). Le connecteur ne supprime rien : un
 * brouillon absorbé est supprimé par l'application sept jours après la
 * fusion (ADR 0045). L'adresse e-mail de l'expéditeur d'une alerte n'est
 * jamais rendue. Aucune logique métier ici : les services écrivent,
 * `domain` décide.
 */

const CHANNEL = 'mcp' as const

const STATUS_LABELS: Record<ListingDraftStatus, string> = {
  pending: 'À valider',
  dismissed: 'Écartée',
  merged: 'Reconnue comme une annonce suivie',
  accepted: 'Gardée',
}

/** Un brouillon sans l'e-mail de l'expéditeur de l'alerte (donnée d'un tiers). */
function withoutSender(draft: ListingDraft): Omit<ListingDraft, 'emailFrom'> {
  const { emailFrom: _from, ...rest } = draft
  return rest
}

/**
 * Lot 32 : ce que la page de l'annonce donnerait et que le brouillon n'a
 * pas, pour un brouillon encore à décider (un brouillon validé ou reconnu ne
 * se corrige plus).
 */
export function draftReadingGaps(draft: ListingDraft): string | null {
  if (draft.status !== 'pending' && draft.status !== 'dismissed') return null
  return describeReadingGaps(readingGaps(draft.listing), 'update_draft')
}

/** Le texte cherché dans ce qu'un brouillon affiche, casse et accents ignorés. */
export function matchesSearch(
  draft: Pick<ListingDraft, 'listing' | 'url' | 'dismissReason'>,
  search: string | null | undefined
): boolean {
  const fold = (text: string): string =>
    text
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
  const { listing } = draft
  const text = fold(
    [
      listing.title,
      listing.location.commune,
      listing.location.district,
      listing.location.addressRaw,
      listing.sellerName,
      listing.sellerReference,
      draft.url,
      draft.dismissReason,
    ]
      .filter(Boolean)
      .join(' ')
  )
  return fold(search ?? '')
    .split(/\s+/)
    .every(word => text.includes(word))
}

/** Un brouillon en une ligne : statut, faits, origine, identifiant. */
export function describeDraft(draft: ListingDraft): string {
  const { listing } = draft
  const facts = [
    listing.price > 0 ? formatEuros(listing.price) : 'prix non lu',
    listing.surface !== null ? `${listing.surface} m²` : null,
    listing.rooms !== null ? `${listing.rooms} p.` : null,
    listing.floor !== null ? `étage ${listing.floor}` : null,
    listing.dpeClass ? `DPE ${listing.dpeClass}` : null,
    [listing.location.commune, listing.location.district]
      .filter(Boolean)
      .join(', ') || null,
    listing.sellerName
      ? `${listing.sellerName}${listing.sellerReference ? ` réf. ${listing.sellerReference}` : ''}`
      : null,
  ]
    .filter(Boolean)
    .join(', ')
  const origin =
    draft.origin === 'exploration'
      ? `trouvée par Claude${draft.portal ? ` sur ${EXPLORATION_PORTAL_LABELS[draft.portal]}` : ''}`
      : 'reçue par e-mail'
  const tail = [
    draft.dismissReason ? `écartée : « ${draft.dismissReason} »` : null,
    draft.mergedIntoDraftId
      ? `fusionnée dans la fiche [id ${draft.mergedIntoDraftId}]`
      : null,
    draft.duplicates.length && !draft.distinct
      ? `${draft.duplicates.length} doublon(s) probable(s) parmi les annonces suivies`
      : null,
    draft.decision ? `proposition en cours` : null,
  ]
    .filter(Boolean)
    .join(' ; ')
  return `« ${listing.title} » (${STATUS_LABELS[draft.status]}) : ${facts} — ${origin}${draft.url ? ` — ${draft.url}` : ''}${tail ? ` — ${tail}` : ''} [id ${draft.id}]`
}

/** Un brouillon ressemblant en une ligne. */
export function describeSimilarDraft(item: SimilarDraft): string {
  const facts = [
    item.price > 0 ? formatEuros(item.price) : null,
    item.surface !== null ? `${item.surface} m²` : null,
    item.commune,
    STATUS_LABELS[item.status],
  ]
    .filter(Boolean)
    .join(', ')
  const matches = item.matches.map(m => m.text).join(' ; ')
  const differences = item.differences.map(d => d.text).join(' ; ')
  return `- ${SIMILARITY_LEVEL_LABELS[item.level]} (${similarityPercent(item.score)}) : « ${item.title} » (${facts})${matches ? ` ; concorde : ${matches}` : ''}${differences ? ` ; diffère : ${differences}` : ''}${item.dismissReason ? ` ; écartée : « ${item.dismissReason} »` : ''} [id ${item.draftId}]`
}

const fieldLines = (fields: ListingMergeField[]): string =>
  fields.map(f => `${f.label} : ${f.other ?? '—'}`).join(' ; ')

export function registerDraftTools(
  server: McpServer,
  ctx: McpToolContext
): void {
  server.registerTool(
    'list_drafts',
    toolConfig('list_drafts', McpListDraftsInputSchema),
    async ({ status, explorationId, search, limit }) =>
      answer(async () => {
        const all = await ctx.drafts.list(ctx.member, status, explorationId)
        const found = all.filter(draft => matchesSearch(draft, search))
        const items = found.slice(0, limit)
        const head = `${plural(found.length, 'annonce')} « ${STATUS_LABELS[status]} »${search ? ` pour « ${externalText(search)} »` : ''}${found.length > items.length ? ` (les ${items.length} plus récentes)` : ''}.`
        return dataResult(
          [
            head,
            ...shown(items).map(draft => `- ${describeDraft(draft)}`),
          ].join('\n'),
          { total: found.length, items: items.map(compactDraft) },
          items[0]?.status === 'pending'
            ? validateSteps({
                id: items[0].id,
                title: items[0].listing.title,
                status: 'to_validate',
              })
            : []
        )
      })
  )

  server.registerTool(
    'get_draft',
    toolConfig('get_draft', McpGetDraftInputSchema),
    async ({ draftId }) =>
      answer(async () => {
        const draft = await ctx.drafts.get(ctx.member, draftId)
        return dataResult(
          [describeDraft(shown(draft)), draftReadingGaps(draft)]
            .filter(Boolean)
            .join('\n'),
          withoutSender(draft)
        )
      })
  )

  server.registerTool(
    'find_similar_drafts',
    toolConfig('find_similar_drafts', McpFindSimilarDraftsInputSchema),
    async ({ draftId, statuses, limit }) =>
      answer(async () => {
        const result = await ctx.drafts.similar(
          ctx.member,
          draftId,
          statuses,
          limit
        )
        const head = result.items.length
          ? `${plural(result.items.length, 'annonce ressemblante', 'annonces ressemblantes')} sur ${result.compared} :`
          : `Aucune annonce à valider ou écartée ne lui ressemble (${result.compared} comparées).`
        return dataResult(
          [head, ...shown(result.items).map(describeSimilarDraft)].join('\n'),
          result
        )
      })
  )

  server.registerTool(
    'update_draft',
    toolConfig('update_draft', McpUpdateDraftInputSchema),
    async ({ draftId, patch, expectedUpdatedAt, provenance }) =>
      answer(async () => {
        const denied = writeRefusal(ctx.scopes)
        if (denied) return denied
        const draft = await ctx.drafts.update(
          ctx.member,
          draftId,
          { patch, expectedUpdatedAt },
          { channel: CHANNEL, provenance }
        )
        return dataResult(
          [
            `Annonce corrigée : ${describeDraft(shown(draft))}`,
            draftReadingGaps(draft),
          ]
            .filter(Boolean)
            .join('\n'),
          withoutSender(draft)
        )
      })
  )

  server.registerTool(
    'set_draft_status',
    toolConfig('set_draft_status', McpSetDraftStatusInputSchema),
    async ({ draftId, decision, reason, confirmedInChat }) =>
      answer(async () => {
        const denied = writeRefusal(ctx.scopes)
        if (denied) return denied
        if (!confirmedInChat) {
          return refusal(
            'Refusé : garder, écarter ou reprendre une annonce demande l’accord du membre. Montre-lui l’annonce (get_listing), attends son choix, puis rappelle set_draft_status avec confirmedInChat: true. Rien n’a été modifié.'
          )
        }
        if (decision === 'restore') {
          const draft = await ctx.drafts.restore(ctx.member, draftId, CHANNEL)
          return dataResult(
            `Annonce remise « À valider » : ${describeDraft(shown(draft))}`,
            withoutSender(draft)
          )
        }
        const result = await ctx.decisions.decide(
          ctx.member,
          {
            target: { kind: 'draft', id: draftId },
            choice: decision,
            reason: reason ?? null,
          },
          CHANNEL
        )
        const draft = await ctx.drafts.get(ctx.member, draftId)
        const created =
          result.outcome === 'applied' && decision === 'keep'
            ? ` Annonce suivie [id ${result.listingId}].`
            : ''
        return dataResult(
          `${composedText(result.message)}.${created} ${describeDraft(shown(draft))}`,
          {
            result,
            draft: withoutSender(draft),
          }
        )
      })
  )

  server.registerTool(
    'merge_draft_into_listing',
    toolConfig('merge_draft_into_listing', McpMergeDraftIntoListingInputSchema),
    async ({ draftId, listingId, confirmedInChat, expectedListingUpdatedAt }) =>
      answer(async () => {
        const denied = writeRefusal(ctx.scopes)
        if (denied) return denied
        if (!confirmedInChat) {
          return refusal(
            'Refusé : dire que c’est une annonce suivie demande l’accord du membre. Montre-lui les deux (get_listing), attends qu’il confirme que c’est le même bien, puis rappelle merge_draft_into_listing avec confirmedInChat: true. Rien n’a été modifié.'
          )
        }
        const { draft, summary } = await ctx.drafts.merge(
          ctx.member,
          draftId,
          { listingId, expectedUpdatedAt: expectedListingUpdatedAt },
          { channel: CHANNEL }
        )
        return dataResult(
          `C’est la même : ${composedText(summary)} — ${describeDraft(shown(draft))}`,
          withoutSender(draft)
        )
      })
  )

  server.registerTool(
    'merge_drafts',
    toolConfig('merge_drafts', McpMergeDraftsInputSchema),
    async input =>
      answer(async () => {
        const denied = writeRefusal(ctx.scopes)
        if (denied) return denied
        if (!input.confirmedInChat) {
          return refusal(
            'Refusé : fusionner deux annonces demande l’accord du membre. Montre-lui les deux (get_listing), attends qu’il confirme que c’est le même bien, puis rappelle merge_drafts avec confirmedInChat: true. Rien n’a été modifié.'
          )
        }
        const result = await ctx.drafts.mergeDrafts(
          ctx.member,
          input.keepDraftId,
          input.mergeDraftId,
          {
            keepUpdatedAt: input.expectedKeepUpdatedAt,
            absorbUpdatedAt: input.expectedMergeUpdatedAt,
          },
          CHANNEL
        )
        return dataResult(
          [
            `Annonces fusionnées : « ${externalText(result.absorbed.listing.title)} » est écartée comme doublon de « ${externalText(result.kept.listing.title)} ».`,
            result.fills.length
              ? `Complété : ${fieldLines(shown(result.fills))}.`
              : 'Rien à compléter.',
            result.differences.length
              ? `Diffère (l’annonce gardée l’emporte) : ${shown(
                  result.differences
                )
                  .map(
                    d =>
                      `${d.label} : ${d.kept ?? '—'} contre ${d.other ?? '—'}`
                  )
                  .join(' ; ')}.`
              : null,
            `Gardée : ${describeDraft(shown(result.kept))}`,
          ]
            .filter(Boolean)
            .join('\n'),
          {
            kept: withoutSender(result.kept),
            absorbed: withoutSender(result.absorbed),
            fills: result.fills,
            differences: result.differences,
          }
        )
      })
  )
}
