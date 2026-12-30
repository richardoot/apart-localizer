import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import {
  AUTO_ATTACH_REVIEW_DAYS,
  DuplicateCandidateSchema,
  EXPLORATION_LINK_PORTAL,
  ListingDraftSchema,
  ListingFiltersSchema,
  ListingInputSchema,
  withReadableUrl,
} from '@apart/contracts'
import type {
  ActivityChannel,
  DraftUpdate,
  EvaluatedListing,
  FieldSource,
  ListingDraft,
  ListingDraftStatus,
  ListingInput,
  ListingMergeField,
  ListingPortal,
  SimilarDraftsResult,
} from '@apart/contracts'
import { detectLinkPortal, duplicatePairOf } from '@apart/domain'
import { z } from 'zod'
import type { ListingDraft as DraftRow, Member } from '../generated/prisma'
import {
  DuplicatesService,
  probeFromInput,
} from '../listings/duplicates.service'
import { FoundListingsService } from '../listings/found-listings.service'
import { LegacyDraftsService } from '../listings/legacy-drafts.service'
import { ListingLinksService } from '../listings/listing-links.service'
import { ListingMergeService } from '../listings/listing-merge.service'
import { placementOf } from '../listings/listing.mapper'
import { ListingsService } from '../listings/listings.service'
import { SimilarListingsService } from '../listings/similar-listings.service'
import { PrismaService } from '../prisma/prisma.service'

/** Ce qu'une trace charge : la vérification, l'annonce et le lien rattaché d'office. */
const traceInclude = {
  mergedCheck: { select: { id: true, summary: true } },
  listing: {
    select: {
      id: true,
      title: true,
      price: true,
      sellerName: true,
      sellerReference: true,
    },
  },
  attachedLink: { select: { id: true, portal: true } },
} as const

/** Lot 31 : une correction de la fiche. */
export interface DraftUpdateOptions {
  channel?: ActivityChannel
  /** Provenance des champs écrits (`ai` : Claude a lu ; `user` : dicté). */
  provenance?: FieldSource
}

/** Lot 31 : deux annonces à valider fusionnées. */
export interface DraftsMergeResult {
  kept: ListingDraft
  absorbed: ListingDraft
  fills: ListingMergeField[]
  differences: ListingMergeField[]
}

const ALL_FITS = ['in', 'to_confirm', 'margin', 'out'] as const

/** La fiche lue à la découverte ; illisible : une fiche vide. */
function draftInput(row: Pick<DraftRow, 'input'>): ListingInput {
  const listing = ListingInputSchema.safeParse(withReadableUrl(row.input))
  return listing.success
    ? listing.data
    : ListingInputSchema.parse({ title: 'Annonce reçue', price: 0 })
}

const duplicatesOf = (row: Pick<DraftRow, 'duplicates'>) =>
  z.array(DuplicateCandidateSchema).catch([]).parse(row.duplicates)

type DraftListingRef = {
  id: string
  title: string
  price: { toString(): string } | number
  sellerName: string | null
  sellerReference: string | null
}

/** Une trace telle qu'elle a été enregistrée (rattachée d'office, reconnue, gardée). */
export function toDraftDto(
  row: DraftRow & {
    mergedCheck?: { id: string; summary: string } | null
    listing?: DraftListingRef | null
    attachedLink?: { id: string; portal: ListingPortal } | null
  }
): ListingDraft {
  return ListingDraftSchema.parse({
    id: row.id,
    workspaceId: row.workspaceId,
    origin: row.origin,
    status: row.status,
    extractedBy: row.extractedBy,
    listing: draftInput(row),
    duplicates: z
      .array(DuplicateCandidateSchema)
      .catch([])
      .parse(row.duplicates),
    warnings: z.array(z.string()).catch([]).parse(row.warnings),
    url: row.url,
    emailSubject: row.emailSubject,
    emailFrom: row.emailFrom,
    receivedAt: row.receivedAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
    decidedById: row.decidedById,
    listingId: row.listingId,
    createdAt: row.createdAt.toISOString(),
    explorationId: row.explorationId,
    portal: row.portal,
    excerpt: row.excerpt,
    dismissReason: row.dismissReason,
    distinct: row.distinctAt !== null,
    merge:
      row.status === 'merged'
        ? {
            checkId: row.mergedCheck?.id ?? row.mergedCheckId,
            summary: row.mergedCheck?.summary ?? 'Fiche mise à jour',
          }
        : null,
    // Lot 18 : le lien rattaché d'office (même agence, même référence).
    attachment:
      row.status === 'merged' && row.attachedAt && row.listing
        ? {
            listingId: row.listing.id,
            listingTitle: row.listing.title,
            linkId: row.attachedLink?.id ?? row.attachedLinkId,
            portal:
              row.attachedLink?.portal ??
              (row.portal
                ? EXPLORATION_LINK_PORTAL[row.portal]
                : detectLinkPortal(row.url)),
            attachedAt: row.attachedAt.toISOString(),
            fichePrice: Number(row.listing.price),
            sellerName: row.listing.sellerName,
            sellerReference: row.listing.sellerReference,
            summary: row.mergedCheck?.summary ?? 'Lien rattaché à la fiche',
          }
        : null,
    detachedAt: row.detachedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
    mergedIntoDraftId: row.mergedIntoDraftId,
  })
}

/** Une annonce qu'on n'a pas gardée est encore un « brouillon » ; gardée, elle est validée. */
function draftStatusOf(item: EvaluatedListing): ListingDraftStatus {
  if (item.mergedInto) return 'merged'
  if (item.listing.status === 'to_validate') return 'pending'
  return item.neverKept ? 'dismissed' : 'accepted'
}

/**
 * Lot 34 (ADR 0052) : une annonce lue sous le nom de « brouillon ». La fiche,
 * l'adéquation, les chiffres et la proposition sont ceux de l'annonce ; la
 * trace donne l'origine et les doublons probables de la découverte.
 */
export function draftOfListing(
  item: EvaluatedListing,
  trace: DraftRow | null
): ListingDraft {
  const { listing } = item
  const status = draftStatusOf(item)
  const asked = new Set(item.duplicateQuestions.map(q => q.otherId))
  const candidates = trace ? duplicatesOf(trace) : []
  const duplicates = candidates.filter(d => asked.has(d.listingId))
  return ListingDraftSchema.parse({
    id: listing.id,
    workspaceId: listing.workspaceId,
    origin: trace?.origin ?? 'exploration',
    status,
    extractedBy: trace?.extractedBy ?? 'claude',
    listing: ListingInputSchema.parse(withReadableUrl(listing)),
    duplicates,
    warnings: item.discovery?.warnings ?? [],
    // Lien déjà pris par une autre fiche : celui de la découverte se lit encore.
    url: listing.url ?? trace?.url ?? null,
    emailSubject: trace?.emailSubject ?? null,
    emailFrom: null,
    receivedAt: trace?.receivedAt.toISOString() ?? listing.createdAt,
    decidedAt: listing.discardedAt ?? trace?.decidedAt?.toISOString() ?? null,
    decidedById: trace?.decidedById ?? null,
    listingId: item.mergedInto?.id ?? listing.id,
    createdAt: listing.createdAt,
    explorationId: trace?.explorationId ?? null,
    portal: trace?.portal ?? null,
    excerpt: trace?.excerpt ?? null,
    dismissReason: status === 'dismissed' ? listing.discardReason : null,
    distinct: candidates.length > 0 && duplicates.length === 0,
    merge: item.mergedInto
      ? {
          checkId: null,
          summary: `Fusionnée dans « ${item.mergedInto.title} »`,
        }
      : null,
    fit: item.criteriaFit,
    detachedAt: trace?.detachedAt?.toISOString() ?? null,
    decision: item.decision,
    evaluation: item.evaluation,
    located: {
      point: listing.location.point,
      precision: listing.location.precision,
    },
    updatedAt: listing.updatedAt,
    mergedIntoDraftId: item.mergedInto?.id ?? null,
  })
}

/**
 * Lot 34 (ADR 0052) : les « brouillons » du connecteur, et les liens
 * rattachés d'office, au-dessus des annonces. Une annonce à valider est une
 * annonce : ici, seulement des adaptateurs vers `ListingsService`,
 * `ListingMergeService` et `SimilarListingsService`, sous les noms et les
 * identifiants que le connecteur connaît déjà (l'identifiant d'un brouillon
 * est celui de son annonce).
 */
@Injectable()
export class DraftsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly listings: ListingsService,
    private readonly merges: ListingMergeService,
    private readonly similarListings: SimilarListingsService,
    private readonly duplicates: DuplicatesService,
    private readonly links: ListingLinksService,
    private readonly found: FoundListingsService,
    private readonly legacy: LegacyDraftsService
  ) {}

  async list(
    member: Member,
    status: ListingDraftStatus,
    explorationId?: string,
    attached = false
  ): Promise<ListingDraft[]> {
    const { workspaceId } = member
    if (!attached && (status === 'pending' || status === 'dismissed')) {
      const items = await this.listings.listAll(
        member,
        ListingFiltersSchema.parse({
          status:
            status === 'pending'
              ? ['to_validate']
              : ['discarded', 'sold_or_withdrawn'],
          fit: [...ALL_FITS],
        })
      )
      const never = items.filter(
        item =>
          item.neverKept &&
          (!explorationId || item.discovery?.explorationId === explorationId)
      )
      const traces = await this.traces(never.map(item => item.listing.id))
      return never
        .map(item => draftOfListing(item, traces.get(item.listing.id) ?? null))
        .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
    }
    await this.legacy.ensure(workspaceId)
    const since = new Date(Date.now() - AUTO_ATTACH_REVIEW_DAYS * 86_400_000)
    const rows = await this.prisma.listingDraft.findMany({
      where: {
        workspaceId,
        ...(explorationId ? { explorationId } : {}),
        ...(attached
          ? // Lot 18 : les liens rattachés d'office des derniers jours.
            { status: 'merged', attachedAt: { gte: since } }
          : status === 'accepted'
            ? { status, listing: { neverKept: false } }
            : { status }),
      },
      include: traceInclude,
      orderBy: { receivedAt: 'desc' },
      take: 100,
    })
    return rows.map(toDraftDto)
  }

  async get(member: Member, id: string): Promise<ListingDraft> {
    await this.legacy.ensure(member.workspaceId)
    const trace = await this.prisma.listingDraft.findFirst({
      where: { id, workspaceId: member.workspaceId },
      include: traceInclude,
    })
    // Son annonce porte le même identifiant ; sinon, un lien rattaché, ou un
    // brouillon validé avant le lot 34.
    const own = await this.prisma.listing.findFirst({
      where: { id, workspaceId: member.workspaceId },
      select: { id: true },
    })
    if (own) return draftOfListing(await this.listings.get(member, id), trace)
    if (!trace) throw new NotFoundException('Annonce à valider introuvable')
    return toDraftDto(trace)
  }

  /** Repêcher une annonce écartée sans avoir été gardée : elle revient à valider. */
  async restore(
    member: Member,
    id: string,
    channel: ActivityChannel = 'web'
  ): Promise<ListingDraft> {
    const draft = await this.get(member, id)
    if (draft.status !== 'dismissed') {
      throw new ConflictException(
        draft.mergedIntoDraftId
          ? 'Cette annonce a été fusionnée : la fusion s’annule dans l’application, sur la fiche gardée.'
          : 'Seule une annonce écartée peut revenir « à valider ».'
      )
    }
    await this.listings.setStatus(
      member,
      id,
      { status: 'to_validate', reason: null },
      channel
    )
    return this.get(member, id)
  }

  /** « C'est la même » : l'annonce à valider rejoint une annonce suivie (fusion). */
  async merge(
    member: Member,
    id: string,
    request: { listingId: string; expectedUpdatedAt?: string },
    options: { channel?: ActivityChannel } = {}
  ): Promise<{ draft: ListingDraft; summary: string }> {
    this.assertOpen(await this.get(member, id), ['pending'])
    const { summary } = await this.merges.merge(
      member,
      request.listingId,
      {
        absorbedId: id,
        ...(request.expectedUpdatedAt
          ? { expectedUpdatedAt: request.expectedUpdatedAt }
          : {}),
      },
      options.channel
    )
    return { draft: await this.get(member, id), summary }
  }

  /** Lot 31 : deux annonces jamais gardées, du même bien, n'en font plus qu'une. */
  async mergeDrafts(
    member: Member,
    keepId: string,
    absorbId: string,
    guards: { keepUpdatedAt: string; absorbUpdatedAt: string },
    channel: ActivityChannel = 'web'
  ): Promise<DraftsMergeResult> {
    if (keepId === absorbId) {
      throw new BadRequestException(
        'Une annonce ne se fusionne pas avec elle-même.'
      )
    }
    this.assertOpen(await this.get(member, keepId))
    this.assertOpen(await this.get(member, absorbId))
    const { fills, differences } = await this.merges.preview(
      member,
      keepId,
      absorbId
    )
    await this.merges.merge(
      member,
      keepId,
      {
        absorbedId: absorbId,
        expectedUpdatedAt: guards.keepUpdatedAt,
        expectedAbsorbedUpdatedAt: guards.absorbUpdatedAt,
      },
      channel
    )
    const [kept, absorbed] = await Promise.all([
      this.get(member, keepId),
      this.get(member, absorbId),
    ])
    return { kept, absorbed, fills, differences }
  }

  /**
   * Corrige la fiche d'une annonce jamais gardée, par les règles d'une
   * annonce (géocodage, provenances, ADR 0040, doublons), et garde dans sa
   * trace les doublons de la fiche corrigée.
   */
  async update(
    member: Member,
    id: string,
    input: DraftUpdate,
    options: DraftUpdateOptions = {}
  ): Promise<ListingDraft> {
    const channel = options.channel ?? 'web'
    this.assertOpen(await this.get(member, id))
    const { status: _status, ...patch } = input.patch as typeof input.patch & {
      status?: unknown
    }
    const item = await this.listings.update(
      member,
      id,
      patch,
      { expectedUpdatedAt: input.expectedUpdatedAt },
      {
        channel,
        provenance: options.provenance ?? 'user',
        connector: channel === 'mcp',
      }
    )
    const duplicates = (
      await this.duplicates.find(member, {
        ...probeFromInput(
          ListingInputSchema.parse(withReadableUrl(item.listing))
        ),
        listingId: id,
      })
    ).filter(d => d.listingId !== id)
    // Les questions « même bien ? » ont été revues par l'écriture (lot 35).
    await this.prisma.listingDraft.updateMany({
      where: { id, workspaceId: member.workspaceId },
      data: { duplicates: duplicates as unknown as object[] },
    })
    return this.get(member, id)
  }

  /** Les annonces jamais gardées qui ressemblent à celle-ci (« Déjà vue »). */
  async similar(
    member: Member,
    id: string,
    statuses: readonly ListingDraftStatus[],
    limit: number
  ): Promise<SimilarDraftsResult> {
    await this.get(member, id)
    const result = await this.similarListings.find(member, {
      draftId: id,
      limit,
      only: [
        ...(statuses.includes('pending')
          ? [{ status: 'to_validate' as const }]
          : []),
        ...(statuses.includes('dismissed')
          ? [
              {
                status: {
                  in: ['discarded' as const, 'sold_or_withdrawn' as const],
                },
                neverKept: true,
              },
            ]
          : []),
        ...(statuses.includes('accepted')
          ? [
              {
                neverKept: false,
                drafts: { some: { status: 'accepted' as const } },
              },
            ]
          : []),
      ],
    })
    const rows = await this.prisma.listing.findMany({
      where: { id: { in: result.items.map(item => item.listingId) } },
      select: { id: true, status: true, neverKept: true, discardReason: true },
    })
    const byId = new Map(rows.map(row => [row.id, row]))
    return {
      compared: result.compared,
      items: result.items.map(item => {
        const row = byId.get(item.listingId)
        const { listingId, status: _status, linkCount: _links, ...rest } = item
        return {
          ...rest,
          draftId: listingId,
          status: !row?.neverKept
            ? ('accepted' as const)
            : row.status === 'to_validate'
              ? ('pending' as const)
              : ('dismissed' as const),
          dismissReason: row?.discardReason ?? null,
        }
      }),
    }
  }

  /**
   * Lot 18 : « Ce n'est pas la même » sur un lien rattaché d'office : le lien
   * est retiré de la fiche (journalisé, le prix de la fiche suit ses liens
   * restants) et l'annonce lue est enregistrée à valider, distincte de cette
   * fiche (la question n'est pas reposée).
   */
  async detach(member: Member, id: string): Promise<ListingDraft> {
    await this.legacy.ensure(member.workspaceId)
    const row = await this.prisma.listingDraft.findFirst({
      where: { id, workspaceId: member.workspaceId },
    })
    if (!row) throw new NotFoundException('Annonce à valider introuvable')
    if (row.status !== 'merged' || !row.attachedAt || !row.listingId) {
      throw new ConflictException(
        'Cette annonce n’a pas de lien rattaché d’office à détacher.'
      )
    }
    const from = row.listingId
    const now = new Date()
    const found = await this.found.prepare({
      id,
      input: draftInput(row),
      placement: placementOf(row.locationPlacement),
      duplicates: duplicatesOf(row),
      warnings: z.array(z.string()).catch([]).parse(row.warnings),
      url: row.url,
      origin: row.origin,
      extractedBy: row.extractedBy,
      receivedAt: row.receivedAt,
      explorationId: row.explorationId,
      portal: row.portal,
      excerpt: row.excerpt,
      emailSubject: row.emailSubject,
      emailFrom: row.emailFrom,
    })
    const reopen = async (
      tx: Parameters<FoundListingsService['create']>[0]
    ): Promise<void> => {
      const written = await tx.listingDraft.updateMany({
        where: { id, status: 'merged' },
        data: {
          listingId: null,
          attachedLinkId: null,
          attachedAt: null,
          mergedCheckId: null,
          decidedAt: null,
          decidedById: null,
          detachedAt: now,
          distinctAt: now,
        },
      })
      if (written.count === 0) {
        throw new ConflictException('Ce lien vient d’être détaché.')
      }
      await this.found.create(tx, member, found, {
        channel: 'web',
        existingTrace: true,
        distinct: true,
      })
      await tx.duplicatePair.create({
        data: {
          workspaceId: member.workspaceId,
          ...duplicatePairOf(id, from),
          verdict: 'distinct',
          askedById: member.id,
          askedChannel: 'web',
          decidedById: member.id,
          decidedAt: now,
        },
      })
      await tx.explorationCandidate.updateMany({
        where: { draftId: id },
        data: { listingId: id },
      })
    }
    if (row.attachedLinkId) {
      await this.links.detach(member, from, row.attachedLinkId, id, reopen)
    } else {
      await this.prisma.$transaction(tx => reopen(tx))
    }
    await this.found.complete(member, [id], 'web')
    return this.get(member, id)
  }

  private async traces(ids: readonly string[]): Promise<Map<string, DraftRow>> {
    const rows = await this.prisma.listingDraft.findMany({
      where: { id: { in: [...ids] } },
    })
    return new Map(rows.map(row => [row.id, row]))
  }

  /** Lot 31 : un brouillon validé ou reconnu ne se corrige ni ne se fusionne plus. */
  private assertOpen(
    draft: ListingDraft,
    statuses: readonly ListingDraftStatus[] = ['pending', 'dismissed']
  ): void {
    if (statuses.includes(draft.status)) return
    const label =
      draft.status === 'accepted'
        ? 'gardée'
        : draft.status === 'dismissed'
          ? 'écartée'
          : draft.mergedIntoDraftId
            ? 'fusionnée dans une autre fiche'
            : 'reconnue comme une annonce suivie'
    throw new ConflictException(`Cette annonce est déjà ${label}.`)
  }
}
