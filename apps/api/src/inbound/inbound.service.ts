import { Injectable, Logger, NotFoundException } from '@nestjs/common'
import {
  INBOUND_EMAIL_MAX_LISTINGS,
  ListingCheckInputSchema,
  ListingInputSchema,
  normalizeUrl,
  parseAlertEmail,
} from '@apart/contracts'
import type {
  AlertCandidate,
  DraftExtractor,
  DuplicateCandidate,
  InboundEmail,
  InboundEmailResult,
  ListingInput,
} from '@apart/contracts'
import {
  detectLinkPortal,
  linkKey,
  referenceMatchOf,
  sameUrlMatchOf,
} from '@apart/domain'
import { ActivityService } from '../activity/activity.service'
import { AiService } from '../ai/ai.service'
import { DuplicatesService } from '../listings/duplicates.service'
import { ExtractionService } from '../listings/extraction.service'
import {
  FoundListingsService,
  traceData,
} from '../listings/found-listings.service'
import type { FoundListing } from '../listings/found-listings.service'
import { LegacyDraftsService } from '../listings/legacy-drafts.service'
import { ListingChecksService } from '../listings/listing-checks.service'
import { ListingLinksService } from '../listings/listing-links.service'
import { ListingsService } from '../listings/listings.service'
import type { Member } from '../generated/prisma'
import { PrismaService } from '../prisma/prisma.service'
import { mergedLinksOf } from './draft-merged-links'

/** Une alerte porte au plus quelques dizaines d'annonces. */
const RECEIVE_TX_OPTIONS = { maxWait: 10_000, timeout: 25_000 } as const

interface DraftCandidate {
  input: ListingInput
  duplicates: DuplicateCandidate[]
  warnings: string[]
  extractedBy: DraftExtractor
  url: string
}

/**
 * La fiche que l'analyseur simple tire d'une annonce de l'alerte, sans IA :
 * lien, portail, titre, et ce que le texte dit explicitement (prix, surface,
 * pièces, commune), en provenance « annonce » avec l'extrait.
 */
export function parserDraft(
  candidate: AlertCandidate,
  subject: string
): { input: ListingInput; warnings: string[] } {
  const evidence = candidate.snippet.slice(0, 300)
  const provenance = { source: 'listing' as const, confidence: 0.6, evidence }
  const fieldSources: Record<string, typeof provenance> = {}
  if (candidate.price !== null) fieldSources.price = provenance
  if (candidate.surface !== null) fieldSources.surface = provenance
  if (candidate.rooms !== null) fieldSources.rooms = provenance
  if (candidate.commune !== null) fieldSources.commune = provenance
  const warnings = [
    'Lu par l’analyseur simple (IA non configurée ou indisponible) : vérifie chaque champ.',
    ...(candidate.price === null ? ['Prix à compléter.'] : []),
  ]
  const input = ListingInputSchema.parse({
    title: candidate.title ?? (subject.trim() || `Annonce ${candidate.source}`),
    source: candidate.source,
    url: candidate.url,
    price: candidate.price ?? 0,
    surface: candidate.surface,
    rooms: candidate.rooms,
    location: { commune: candidate.commune },
    sourceText: candidate.snippet,
    fieldSources,
  })
  return { input, warnings }
}

/**
 * Les alertes e-mail transférées (besoin C9) : les annonces repérées dans
 * l'e-mail deviennent des annonces « à valider » (lot 34), lues par l'IA si elle
 * est configurée (modèle économique, une extraction par annonce), sinon par
 * l'analyseur simple ; doublons signalés ; une annonce par lien (une alerte
 * reçue deux fois n'en crée pas deux) ; les membres sont prévenus. Rien
 * n'est téléchargé : seul le contenu de l'e-mail est lu.
 */
@Injectable()
export class InboundEmailService {
  private readonly logger = new Logger(InboundEmailService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
    private readonly ai: AiService,
    private readonly extraction: ExtractionService,
    private readonly duplicates: DuplicatesService,
    private readonly links: ListingLinksService,
    private readonly found: FoundListingsService,
    private readonly legacy: LegacyDraftsService,
    private readonly listings: ListingsService,
    private readonly checks: ListingChecksService
  ) {}

  async receive(
    workspaceId: string,
    email: InboundEmail
  ): Promise<InboundEmailResult> {
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
      select: { id: true },
    })
    if (!workspace) throw new NotFoundException('Espace introuvable')
    const candidates = parseAlertEmail(email, INBOUND_EMAIL_MAX_LISTINGS)
    // Un lien reconnu (rattaché d'office, absorbé par une fusion, retiré
    // d'une fiche) ne revient pas.
    await this.legacy.ensure(workspaceId, { complete: true })
    const keys = candidates.flatMap(c => linkKey(c.url) ?? [])
    const [links, traces] = await Promise.all([
      this.prisma.listingLink.findMany({
        where: { workspaceId, normalizedUrl: { in: keys } },
        select: {
          id: true,
          normalizedUrl: true,
          listing: { select: { id: true, status: true } },
        },
      }),
      this.prisma.listingDraft.findMany({
        where: {
          workspaceId,
          OR: [{ status: 'merged' }, { listing: { neverKept: true } }],
        },
        select: { url: true, mergedLinks: true },
      }),
    ])
    const byKey = new Map(links.map(link => [link.normalizedUrl, link]))
    const known = new Set(
      traces.flatMap(d => [
        normalizeUrl(d.url),
        ...mergedLinksOf(d).map(link => normalizeUrl(link.url)),
      ])
    )
    const fresh: AlertCandidate[] = []
    for (const candidate of candidates) {
      const link = byKey.get(linkKey(candidate.url) ?? '')
      if (link) {
        // Lot 34 : l'alerte d'une annonce suivie (souvent une baisse) relève
        // son prix ; une annonce à valider ou écartée ne bouge pas.
        if (
          link.listing.status !== 'to_validate' &&
          link.listing.status !== 'discarded'
        ) {
          await this.checkTracked(
            workspaceId,
            link.listing.id,
            link.id,
            candidate
          )
        }
      } else if (!known.has(normalizeUrl(candidate.url))) {
        fresh.push(candidate)
      }
    }
    const extractedBy: DraftExtractor = this.ai.enabled ? 'ai' : 'parser'
    const drafts: DraftCandidate[] = []
    for (const candidate of fresh) {
      drafts.push(await this.read(workspaceId, candidate, email.subject))
    }
    const receivedAt = email.receivedAt
      ? new Date(email.receivedAt)
      : new Date()
    // Lot 18 : même agence et même référence qu'une annonce suivie (sous un
    // autre lien) : le lien est rattaché d'office à sa fiche, comme à
    // l'exploration ; « Ce n'est pas la même » le détache.
    const attachTo = (draft: DraftCandidate) =>
      sameUrlMatchOf(draft.duplicates)
        ? null
        : referenceMatchOf(
            draft.duplicates.filter(
              d => d.status !== 'discarded' && d.status !== 'sold_or_withdrawn'
            )
          )
    const now = new Date()
    const foundOf = (draft: DraftCandidate): FoundListing => ({
      input: draft.input,
      placement: null,
      duplicates: draft.duplicates,
      warnings: draft.warnings,
      url: draft.url,
      origin: 'email',
      extractedBy: draft.extractedBy,
      receivedAt,
      emailSubject: email.subject.slice(0, 300) || null,
      emailFrom: email.from?.slice(0, 320) ?? null,
    })
    const system = { workspaceId, id: null }
    const prepared = await Promise.all(
      drafts.map(async draft => ({
        draft,
        target: attachTo(draft),
        found: await this.found.prepare(foundOf(draft)),
      }))
    )
    const { ids, attached } = await this.prisma.$transaction(async tx => {
      const created: string[] = []
      const attached: {
        draftId: string
        listingId: string
        draft: DraftCandidate
      }[] = []
      for (const { draft, target, found } of prepared) {
        if (!target) {
          const row = await this.found.create(tx, system, found, {
            channel: 'system',
          })
          created.push(row.id)
          continue
        }
        const trace = await tx.listingDraft.create({
          data: {
            ...traceData(found),
            workspaceId,
            warnings: draft.warnings,
            status: 'merged',
            listingId: target.listingId,
            attachedAt: now,
            decidedAt: now,
          },
          select: { id: true },
        })
        attached.push({ draftId: trace.id, listingId: target.listingId, draft })
      }
      await this.activity.record(
        {
          workspaceId,
          channel: 'system',
          action: 'draft.received',
          after: {
            subject: email.subject.slice(0, 300),
            candidates: candidates.length,
            created: created.length,
            skipped: candidates.length - fresh.length,
            extractedBy,
            draftIds: created,
            attached: attached.length,
          },
        },
        tx
      )
      return { ids: created, attached }
    }, RECEIVE_TX_OPTIONS)
    // Chaque rattachement dans sa transaction (lien, vérification, journal) ;
    // refusé (vendeur qui contredit, lien pris), l'annonce reste à valider.
    let attachedCount = 0
    for (const a of attached) {
      const input = a.draft.input
      try {
        const result = await this.links.add(
          { workspaceId, id: null },
          a.listingId,
          {
            url: a.draft.url,
            portal: detectLinkPortal(a.draft.url),
            online: true,
            ...(input.price > 0 ? { price: input.price } : {}),
            ...(input.sellerType !== 'unknown'
              ? { sellerType: input.sellerType }
              : {}),
            ...(input.sellerName ? { sellerName: input.sellerName } : {}),
            ...(input.sellerReference
              ? { reference: input.sellerReference }
              : {}),
            evidence: `Vue dans une alerte e-mail${email.subject ? ` (« ${email.subject.slice(0, 120)} »)` : ''}`,
          },
          {
            channel: 'system',
            origin: 'email',
            auto: true,
            draftId: a.draftId,
            strictSeller: true,
          }
        )
        await this.prisma.listingDraft.update({
          where: { id: a.draftId },
          data: {
            attachedLinkId: result.link?.id ?? null,
            mergedCheckId: result.check?.id ?? null,
          },
        })
        attachedCount += 1
      } catch (error) {
        this.logger.warn(
          `Rattachement d'une alerte refusé, annonce à valider : ${error instanceof Error ? error.message : 'inconnu'}`
        )
        const found = await this.found.prepare(foundOf(a.draft))
        await this.prisma.$transaction(async tx => {
          await tx.listingDraft.update({
            where: { id: a.draftId },
            data: { attachedAt: null, decidedAt: null },
          })
          await this.found.create(
            tx,
            system,
            { ...found, id: a.draftId },
            { channel: 'system', existingTrace: true }
          )
        })
        ids.push(a.draftId)
      }
    }
    await this.found.complete(system, ids, 'system')
    return {
      candidates: candidates.length,
      created: ids.length,
      skipped: candidates.length - fresh.length,
      draftIds: ids,
      extractedBy,
      attached: attachedCount,
    }
  }

  /** Le prix lu dans l'alerte d'une annonce déjà suivie : une vérification de son lien. */
  private async checkTracked(
    workspaceId: string,
    listingId: string,
    linkId: string,
    candidate: AlertCandidate
  ): Promise<void> {
    if (candidate.price === null) return
    // Le système n'a pas d'identifiant de membre.
    const system = { workspaceId, id: null } as unknown as Member
    try {
      const { listing } = await this.listings.get(system, listingId)
      await this.checks.apply(
        system,
        listingId,
        ListingCheckInputSchema.parse({
          observed: { price: candidate.price, online: true },
          evidence: 'Vue dans une alerte e-mail',
          linkId,
          checkedUrl: candidate.url,
          expectedUpdatedAt: listing.updatedAt,
        }),
        'system',
        { holdContradictions: true }
      )
    } catch (error) {
      this.logger.warn(
        `Alerte d'une annonce suivie non relevée : ${error instanceof Error ? error.message : 'inconnu'}`
      )
    }
  }

  private async read(
    workspaceId: string,
    candidate: AlertCandidate,
    subject: string
  ): Promise<DraftCandidate> {
    if (this.ai.enabled) {
      try {
        const result = await this.extraction.extract(
          { workspaceId, id: null },
          {
            text: [subject, candidate.snippet].filter(Boolean).join('\n'),
            url: candidate.url,
            images: [],
            quality: 'fast',
          },
          'system'
        )
        return {
          input: result.listing,
          duplicates: result.duplicates,
          warnings: result.warnings,
          extractedBy: 'ai',
          url: candidate.url,
        }
      } catch (error) {
        this.logger.warn(
          `Extraction IA d'une alerte en échec, repli sur l'analyseur simple : ${error instanceof Error ? error.message : 'inconnu'}`
        )
      }
    }
    const { input, warnings } = parserDraft(candidate, subject)
    const duplicates = await this.duplicates.findForInput(
      { workspaceId },
      input
    )
    return {
      input,
      duplicates,
      warnings,
      extractedBy: 'parser',
      url: candidate.url,
    }
  }
}
