import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common'
import {
  DuplicateCandidateSchema,
  EXPLORATION_LINK_PORTAL,
  ListingInputSchema,
  ListingPlacementSchema,
  withReadableUrl,
} from '@apart/contracts'
import type { ListingInput, ListingPlacement } from '@apart/contracts'
import {
  detectLinkPortal,
  duplicatePairOf,
  isEmptySeller,
  linkKey,
  normalizeSeller,
  sameSeller,
} from '@apart/domain'
import { z } from 'zod'
import { isDataError } from '../common/data-error'
import { mapLimit } from '../common/map-limit'
import { Prisma } from '../generated/prisma'
import type { ListingDraft } from '../generated/prisma'
import { mergedLinksOf } from '../inbound/draft-merged-links'
import { PrismaService } from '../prisma/prisma.service'
import { FoundListingsService, isLinkUrl } from './found-listings.service'
import type { FoundListing } from './found-listings.service'
import { createListingSeller, syncPrimaryLink } from './link-writes'
import type { Tx } from './link-writes'

/** Brouillons convertis par transaction, avant un tri ou un enregistrement. */
const CHUNK = 20
/** En lecture : des transactions courtes, qui ne retiennent pas la page. */
const READ_CHUNK = 5
/** Au-delà, une lecture rend la main ; la suivante continue. */
const READ_BUDGET_MS = 6000
/** Tours sans avancer (brouillons modifiés entre-temps) avant de s'arrêter. */
const IDLE_ROUNDS = 3
const READ_TX = { maxWait: 2000, timeout: 5000 } as const
const COMPLETE_TX = { maxWait: 10_000, timeout: 30_000 } as const

type ConversionMode = 'read' | 'complete'

export interface ConversionReport {
  converted: number
  /** Brouillons que même la fiche minimale n'a pas pu enregistrer. */
  failed: string[]
  /** Faux s'il en reste à convertir : temps écoulé, autre conversion, panne. */
  finished: boolean
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/**
 * Une fiche pré-remplie d'avant le lot 34, lue champ par champ : un JSON
 * incomplet, une valeur hors énumération ou hors bornes ne coûte que ce
 * champ, jamais l'annonce. Pur.
 */
export function salvageListingInput(raw: unknown): ListingInput {
  const whole = ListingInputSchema.safeParse(withReadableUrl(raw))
  if (whole.success) return whole.data
  const base = { title: 'Annonce reçue', price: 0 }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return ListingInputSchema.parse(base)
  }
  let kept: Record<string, unknown> = { ...base }
  const attempt = (next: Record<string, unknown>): boolean => {
    if (!ListingInputSchema.safeParse(next).success) return false
    kept = next
    return true
  }
  for (const [key, value] of Object.entries(raw)) {
    if (attempt({ ...kept, [key]: value })) continue
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      continue
    }
    // Un sous-objet (localisation, phase 2, provenances) abîmé : ses champs un à un.
    let part: Record<string, unknown> = {}
    for (const [sub, subValue] of Object.entries(value)) {
      const next = { ...part, [sub]: subValue }
      if (attempt({ ...kept, [key]: next })) part = next
    }
  }
  return ListingInputSchema.parse(kept)
}

/** La fiche réduite à ce que la base accepte toujours : titre, prix, lien. */
export function minimalListingInput(input: ListingInput): ListingInput {
  return ListingInputSchema.parse({
    title: input.title.slice(0, 300) || 'Annonce reçue',
    price: input.price > 0 && input.price < 1e9 ? input.price : 0,
    source: input.source,
    location: { commune: input.location.commune },
  })
}

const Warnings = z.array(z.string()).catch([])
const Duplicates = z.array(z.unknown()).catch([])

function placementFrom(value: unknown): ListingPlacement | null {
  const parsed = ListingPlacementSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}

/**
 * Lot 34 (ADR 0052) : les brouillons d'avant le lot, à valider ou écartés,
 * deviennent des annonces du même identifiant. Fait ici plutôt qu'en SQL : la
 * version précédente, qui sert encore pendant la migration, ne sait pas lire
 * une annonce `to_validate` ; et un brouillon qu'elle enregistre jusqu'au
 * basculement est converti à la lecture suivante. Un brouillon à convertir
 * se reconnaît à ce qu'il n'a pas d'annonce (`listing_id` nul) : rejouée, la
 * conversion ne trouve rien. Un verrou par espace empêche deux conversions
 * de se croiser ; un brouillon dont la base refuse une valeur est repris
 * seul, puis réduit à l'essentiel ; une panne passagère laisse tout à
 * convertir.
 */
@Injectable()
export class LegacyDraftsService {
  private readonly logger = new Logger(LegacyDraftsService.name)
  /** Brouillons que même la fiche minimale n'a pas pu enregistrer : pas retentés à chaque lecture. */
  private readonly unreadable = new Set<string>()

  constructor(
    private readonly prisma: PrismaService,
    private readonly found: FoundListingsService
  ) {}

  /**
   * Convertit ce qui reste à convertir dans l'espace. En lecture, dans une
   * limite de temps, sans attendre une autre conversion et sans jamais
   * lancer : au pire, la lecture suivante continue. `complete` avant un tri
   * ou un enregistrement, qui doivent reconnaître tous les écartés : attend
   * son tour, et refuse s'il en reste (à renvoyer) plutôt que de reproposer
   * une annonce déjà écartée.
   */
  async ensure(
    workspaceId: string,
    options: { complete?: boolean } = {}
  ): Promise<ConversionReport> {
    if (options.complete) {
      const report = await this.convert(workspaceId)
      if (!report.finished) {
        throw new ServiceUnavailableException(
          'Les annonces d’avant sont en cours de reprise : réessaie dans un instant.'
        )
      }
      return report
    }
    try {
      const report = await this.convert(workspaceId, 'read')
      await this.found.resume(workspaceId)
      return report
    } catch (error) {
      this.logger.error(
        `Conversion des brouillons interrompue : ${messageOf(error)}`
      )
      return { converted: 0, failed: [], finished: false }
    }
  }

  async convert(
    workspaceId: string,
    mode: ConversionMode = 'complete'
  ): Promise<ConversionReport> {
    const until = mode === 'read' ? Date.now() + READ_BUDGET_MS : Infinity
    const converted: string[] = []
    const failed: string[] = []
    let finished = false
    let idle = 0
    while (!finished && Date.now() < until) {
      const chunk = await this.pending(workspaceId, mode)
      if (chunk.length === 0) {
        finished = true
        break
      }
      const ids = chunk.map(d => d.id)
      const before = converted.length + failed.length
      try {
        const done = await this.convertChunk(workspaceId, ids, mode)
        // Une autre lecture convertit déjà cet espace.
        if (done === null) break
        converted.push(...done)
      } catch (error) {
        if (!isDataError(error)) {
          this.logger.warn(
            `Conversion remise à plus tard : ${messageOf(error)}`
          )
          break
        }
        const alone = await this.convertEach(workspaceId, ids, mode, until)
        converted.push(...alone.converted)
        failed.push(...alone.failed)
        if (alone.stopped) break
      }
      if (converted.length + failed.length > before) idle = 0
      else if (++idle >= (mode === 'read' ? 1 : IDLE_ROUNDS)) break
    }
    if (converted.length > 0) {
      await this.found.settle(
        { workspaceId, id: null },
        converted,
        'system',
        mode === 'read' ? Math.max(0, until - Date.now()) : undefined
      )
      this.logger.log(
        `${converted.length} brouillon(s) devenus des annonces${failed.length ? `, ${failed.length} en échec` : ''}`
      )
    }
    return { converted: converted.length, failed, finished }
  }

  /**
   * Les brouillons sans annonce, à valider d'abord : par l'index de l'espace
   * et du statut, presque vide une fois la conversion faite.
   */
  private pending(
    workspaceId: string,
    mode: ConversionMode
  ): Promise<{ id: string }[]> {
    return this.prisma.listingDraft.findMany({
      where: {
        workspaceId,
        listingId: null,
        mergedIntoDraftId: null,
        status: { in: ['pending', 'dismissed'] },
        ...(this.unreadable.size
          ? { id: { notIn: [...this.unreadable] } }
          : {}),
      },
      select: { id: true },
      orderBy: [{ status: 'asc' }, { receivedAt: 'desc' }],
      take: mode === 'read' ? READ_CHUNK : CHUNK,
    })
  }

  /** Rend ce qui est converti ; null si une autre conversion est en cours (lecture). */
  private async convertChunk(
    workspaceId: string,
    ids: readonly string[],
    mode: ConversionMode,
    minimal = false
  ): Promise<string[] | null> {
    // Les repères hors ligne d'abord : ces lectures ont leur connexion.
    const drafts = await this.prisma.listingDraft.findMany({
      where: { id: { in: [...ids] } },
    })
    const prepared = await mapLimit(drafts, 4, async draft => ({
      readAt: draft.updatedAt.getTime(),
      item: await this.found.prepare(foundOf(draft, minimal)),
    }))
    return this.prisma.$transaction(
      async tx => {
        const key = `legacy_drafts:${workspaceId}`
        if (mode === 'read') {
          const [lock] = await tx.$queryRaw<{ got: boolean }[]>`
            SELECT pg_try_advisory_xact_lock(hashtext(${key})) AS got`
          if (!lock?.got) return null
        } else {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`
        }
        // Relus sous le verrou : une autre instance a pu les convertir, ou la
        // version précédente les traiter ou les corriger. Un brouillon corrigé
        // depuis sa lecture est repris au tour suivant.
        await tx.$queryRaw`
          SELECT "id" FROM "app"."listing_drafts"
          WHERE "id" = ANY(${[...ids]}) FOR UPDATE`
        const still = await tx.listingDraft.findMany({
          where: {
            id: { in: [...ids] },
            listingId: null,
            mergedIntoDraftId: null,
            status: { in: ['pending', 'dismissed'] },
          },
        })
        const byId = new Map(still.map(d => [d.id, d]))
        const done: string[] = []
        for (const { item, readAt } of prepared) {
          const draft = item.id ? byId.get(item.id) : undefined
          if (!draft || draft.updatedAt.getTime() !== readAt) continue
          await this.convertOne(tx, draft, item)
          done.push(draft.id)
        }
        return done
      },
      mode === 'read' ? READ_TX : COMPLETE_TX
    )
  }

  /**
   * Un par un, après une donnée refusée dans le lot : la fiche entière, puis
   * réduite à l'essentiel si c'est bien elle que la base refuse. Une panne
   * passagère arrête tout : le brouillon reste entier, à convertir.
   */
  private async convertEach(
    workspaceId: string,
    ids: readonly string[],
    mode: ConversionMode,
    until: number
  ): Promise<{ converted: string[]; failed: string[]; stopped: boolean }> {
    const converted: string[] = []
    const failed: string[] = []
    for (const id of ids) {
      for (const minimal of [false, true]) {
        if (Date.now() >= until) return { converted, failed, stopped: true }
        try {
          const done = await this.convertChunk(workspaceId, [id], mode, minimal)
          if (done === null) return { converted, failed, stopped: true }
          converted.push(...done)
          break
        } catch (error) {
          const data = isDataError(error)
          this.logger.warn(
            `Brouillon ${id} ${!data ? 'remis à plus tard' : minimal ? 'non converti' : 'réduit à l’essentiel'} : ${messageOf(error)}`
          )
          if (!data) return { converted, failed, stopped: true }
          if (minimal) {
            failed.push(id)
            this.unreadable.add(id)
          }
        }
      }
    }
    return { converted, failed, stopped: false }
  }

  private async convertOne(
    tx: Tx,
    draft: ListingDraft,
    item: Awaited<ReturnType<FoundListingsService['prepare']>>
  ): Promise<void> {
    const { workspaceId, id } = draft
    const author = draft.explorationId
      ? await tx.exploration.findUnique({
          where: { id: draft.explorationId },
          select: { authorId: true },
        })
      : null
    await this.found.create(
      tx,
      { workspaceId, id: author?.authorId ?? null },
      item,
      {
        // La reprise est le fait de l'application, pas une écriture de Claude.
        channel: 'system',
        existingTrace: true,
        distinct: draft.distinctAt !== null || draft.status === 'dismissed',
        discarded:
          draft.status === 'dismissed'
            ? {
                reason: draft.dismissReason,
                at: draft.decidedAt ?? draft.receivedAt,
              }
            : null,
        createdAt: draft.createdAt,
      }
    )
    if (draft.distinctAt) await this.keepDistinct(tx, draft, item)
    await this.absorbedLinks(tx, draft, item)
    // Les propositions (closes comprises), les lignes d'exploration et le
    // journal suivent l'annonce ; les brouillons absorbés y mènent.
    await tx.$executeRaw`
      UPDATE "app"."decision_proposals"
      SET "listing_id" = "draft_id", "draft_id" = NULL,
          "from_status" = COALESCE("from_status", 'to_validate'::"app"."ListingStatus")
      WHERE "draft_id" = ${id}`
    await tx.explorationCandidate.updateMany({
      where: { draftId: id, listingId: null },
      data: { listingId: id },
    })
    await tx.$executeRaw`
      UPDATE "app"."activity_logs"
      SET "listing_id" = ${id}
      WHERE "workspace_id" = ${workspaceId} AND "listing_id" IS NULL
        AND "action" LIKE 'draft.%' AND "after"->>'draftId' = ${id}`
    await tx.listingDraft.updateMany({
      where: { mergedIntoDraftId: id },
      data: { listingId: id },
    })
  }

  /** « C'en est une autre », dit avant le lot 34 : la paire est distincte. */
  private async keepDistinct(
    tx: Tx,
    draft: ListingDraft,
    item: FoundListing
  ): Promise<void> {
    const rows = await tx.listing.findMany({
      where: {
        workspaceId: draft.workspaceId,
        id: { in: item.duplicates.map(d => d.listingId) },
      },
      select: { id: true },
    })
    await tx.duplicatePair.createMany({
      data: rows
        .filter(row => row.id !== draft.id)
        .map(row => ({
          workspaceId: draft.workspaceId,
          ...duplicatePairOf(draft.id, row.id),
          verdict: 'distinct' as const,
          askedChannel: 'system' as const,
          decidedAt: draft.distinctAt,
        })),
      skipDuplicates: true,
    })
  }

  /** Les liens et les agences des brouillons qu'il avait absorbés (ADR 0045). */
  private async absorbedLinks(
    tx: Tx,
    draft: ListingDraft,
    item: FoundListing
  ): Promise<void> {
    const sellers = [normalizeSeller(item.input)]
    const links = mergedLinksOf(draft)
    for (const link of links) {
      const normalizedUrl = linkKey(link.url)
      if (!normalizedUrl || !isLinkUrl(link.url)) continue
      const at = new Date(link.mergedAt)
      await tx.listingLink.createMany({
        data: [
          {
            workspaceId: draft.workspaceId,
            listingId: draft.id,
            portal: link.portal
              ? EXPLORATION_LINK_PORTAL[link.portal]
              : detectLinkPortal(link.url),
            url: link.url.trim(),
            normalizedUrl,
            price: link.price > 0 ? new Prisma.Decimal(link.price) : null,
            priceAt: link.price > 0 ? at : null,
            firstSeenAt: at,
            origin: link.origin,
            readSellerName: link.sellerName,
            readReference: link.sellerReference,
            evidence: `Même bien : brouillon fusionné${link.reason ? `, écarté : « ${link.reason} »` : ''}`,
          },
        ],
        skipDuplicates: true,
      })
      const seller = normalizeSeller({
        sellerType: link.sellerType,
        sellerName: link.sellerName,
        sellerReference: link.sellerReference,
      })
      if (isEmptySeller(seller) || sellers.some(s => sameSeller(s, seller))) {
        continue
      }
      sellers.push(seller)
      await createListingSeller(tx, {
        workspaceId: draft.workspaceId,
        listingId: draft.id,
        seller,
        origin: 'merge',
        addedById: null,
      })
    }
    if (links.length > 0) await syncPrimaryLink(tx, draft.id)
  }
}

/** Le brouillon tel que l'enregistrement d'une annonce trouvée le lit. */
function foundOf(draft: ListingDraft, minimal: boolean): FoundListing {
  const input = salvageListingInput(draft.input)
  return {
    id: draft.id,
    input: minimal ? minimalListingInput(input) : input,
    placement: minimal ? null : placementFrom(draft.locationPlacement),
    duplicates: Duplicates.parse(draft.duplicates).flatMap(d => {
      const parsed = DuplicateCandidateSchema.safeParse(d)
      return parsed.success ? [parsed.data] : []
    }),
    warnings: [
      ...Warnings.parse(draft.warnings),
      ...(minimal
        ? ['Fiche d’origine illisible : seuls le titre et le prix sont repris.']
        : []),
    ],
    url: draft.url,
    origin: draft.origin,
    extractedBy: draft.extractedBy,
    receivedAt: draft.receivedAt,
    explorationId: draft.explorationId,
    portal: draft.portal,
    excerpt: draft.excerpt,
    emailSubject: draft.emailSubject,
    emailFrom: draft.emailFrom,
  }
}
