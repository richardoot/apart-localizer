import { randomUUID } from 'node:crypto'
import { Injectable, Logger } from '@nestjs/common'
import { isExternalUrl } from '@apart/contracts'
import type {
  ActivityChannel,
  DraftExtractor,
  DuplicateCandidate,
  ExplorationPortal,
  ListingDraftOrigin,
  ListingInput,
  ListingPlacement,
} from '@apart/contracts'
import { duplicatesToAsk, linkKey } from '@apart/domain'
import { ActivityService } from '../activity/activity.service'
import { mapLimit } from '../common/map-limit'
import { Prisma } from '../generated/prisma'
import type { Member } from '../generated/prisma'
import { GeoService } from '../geo/geo.service'
import type { ListingAreaRef } from '../geo/geo.service'
import { PrismaService } from '../prisma/prisma.service'
import { CriteriaMatchService } from './criteria-match.service'
import { DuplicatesService } from './duplicates.service'
import { ListingEnrichmentService } from './enrichment.service'
import type { Tx } from './link-writes'
import { insertListing } from './listing-writes'
import { offlineLocation } from './offline-location'
import { withProvenance } from './provenance'

/** Qui enregistre : un membre (exploration), ou le système (alerte, `id` null). */
export type FoundActor = Pick<Member, 'workspaceId'> & { id: string | null }

/** Une annonce trouvée : sa fiche, et d'où elle vient. */
export interface FoundListing {
  /** L'identifiant de la trace, donc de l'annonce ; tiré au sort par défaut. */
  id?: string
  input: ListingInput
  placement: ListingPlacement | null
  duplicates: readonly DuplicateCandidate[]
  warnings: readonly string[]
  url: string | null
  origin: ListingDraftOrigin
  extractedBy: DraftExtractor
  receivedAt: Date
  explorationId?: string | null
  portal?: ExplorationPortal | null
  excerpt?: string | null
  emailSubject?: string | null
  emailFrom?: string | null
}

/** Une annonce trouvée, avec son repère hors ligne et sa zone : prête à écrire. */
export interface PreparedFound extends FoundListing {
  area: ListingAreaRef | null
}

/** Écartée d'emblée : un brouillon écarté avant le lot 34. */
export interface FoundDiscard {
  reason: string | null
  at: Date
}

export interface FoundOptions {
  channel: ActivityChannel
  /** La trace existe déjà (brouillon converti, lien détaché) : elle est reliée. */
  existingTrace?: boolean
  discarded?: FoundDiscard | null
  /** Un membre a dit que ce n'est pas la même : aucune question posée. */
  distinct?: boolean
  createdAt?: Date
}

/** Vrai pour une adresse que la fiche sait relire (http ou https). */
export function isLinkUrl(url: string): boolean {
  return isExternalUrl(url)
}

/** Enrichissements menés de front, sans réseau (données importées en base). */
const ENRICH_CONCURRENCY = 4
/**
 * Au-delà, le reste attend l'ouverture de la fiche (ADR 0052) : enregistrer
 * trente annonces ne retient pas la fonction plus longtemps.
 */
export const FOUND_ENRICH_BUDGET_MS = 8000
/** Au-delà, la recherche des doublons du reste attend la reprise (`resume`). */
const FOUND_DUPLICATES_BUDGET_MS = 5000
/** Reprise d'annonces restées sans adéquation : bornée, une fois par minute. */
const RESUME_DELAY_MS = 60_000
const RESUME_BATCH = 20
const RESUME_BUDGET_MS = 3000

/** Les questions « même bien ? » d'une annonce trouvée (lot 30). */
export function foundQuestions(
  duplicates: readonly DuplicateCandidate[]
): DuplicateCandidate[] {
  const open = duplicates.filter(d => d.status !== 'discarded')
  const strong = duplicatesToAsk(open)
  // Un doublon probable plus faible reste une question : l'annonce ne se
  // garde pas « avec les autres » sans qu'un membre ait regardé.
  return strong.length > 0 ? strong : open.slice(0, 1)
}

/**
 * Lot 34 (ADR 0052) : une annonce trouvée par Claude ou reçue par e-mail est
 * une vraie annonce, au statut « À valider » : la même ligne, le même lien,
 * le même vendeur, le même historique de prix et le même repère qu'une
 * annonce ajoutée à la main (`insertListing`). Sa découverte (origine,
 * exploration, extrait, sujet de l'alerte) reste dans `listing_drafts`,
 * devenue sa trace, sous le même identifiant. Aucun appel réseau ici : ni
 * géocodeur ni ADEME, qui attendent qu'un membre la garde ou l'ouvre.
 */
@Injectable()
export class FoundListingsService {
  private readonly logger = new Logger(FoundListingsService.name)
  /** Prochaine reprise possible en lecture, par espace. */
  private readonly resumeAfter = new Map<string, number>()

  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
    private readonly geo: GeoService,
    private readonly enrichment: ListingEnrichmentService,
    private readonly criteria: CriteriaMatchService,
    private readonly duplicates: DuplicatesService
  ) {}

  /**
   * Le repère hors ligne (centre de la commune) d'une fiche qui n'en a pas,
   * et la zone. Avant la transaction : ces lectures ont leur connexion.
   */
  async prepare(found: FoundListing): Promise<PreparedFound> {
    const { listing, area } = await offlineLocation(
      this.geo,
      found.input,
      found.placement
    )
    return { ...found, input: listing, area }
  }

  /** Écrit l'annonce et sa trace, dans la transaction de l'appelant. */
  async create(
    tx: Tx,
    actor: FoundActor,
    found: PreparedFound,
    options: FoundOptions
  ): Promise<{ id: string; title: string }> {
    const id = found.id ?? randomUUID()
    const provenance = found.extractedBy === 'ai' ? 'ai' : 'listing'
    const warnings = [...found.warnings]
    const ask = options.distinct ? [] : foundQuestions(found.duplicates)
    const questions = await this.stillThere(tx, actor.workspaceId, ask)

    // Un lien n'est que sur une fiche : s'il est déjà pris, l'annonce est
    // gardée sans lien et la question est posée sur l'autre fiche.
    let url = found.url ?? found.input.url
    if (url && !isLinkUrl(url)) {
      // Une adresse illisible sur la fiche empêcherait de la relire.
      warnings.push(`Lien illisible : « ${url.slice(0, 200)} ».`)
      url = null
    }
    const key = linkKey(url)
    if (!key) url = null
    const taken = key
      ? await tx.listingLink.findUnique({
          where: {
            workspaceId_normalizedUrl: {
              workspaceId: actor.workspaceId,
              normalizedUrl: key,
            },
          },
          select: { listing: { select: { id: true, title: true } } },
        })
      : null
    if (taken) {
      url = null
      warnings.push(`Lien déjà sur la fiche « ${taken.listing.title} ».`)
      if (!options.distinct && !questions.includes(taken.listing.id)) {
        questions.push(taken.listing.id)
      }
    }

    const { price, ...values } = found.input
    const listing: ListingInput = {
      ...found.input,
      url,
      status: options.discarded ? 'discarded' : 'to_validate',
      discardReason: options.discarded?.reason ?? null,
      fieldSources: withProvenance(
        found.input.fieldSources,
        {
          ...values,
          ...found.input.location,
          ...(price > 0 ? { price } : {}),
        },
        provenance,
        found.receivedAt
      ),
    }
    await insertListing(tx, {
      id,
      workspaceId: actor.workspaceId,
      memberId: actor.id,
      listing,
      placement: found.placement,
      provenance,
      channel: options.channel,
      linkOrigin: found.origin === 'exploration' ? 'exploration' : 'email',
      tasks: [],
      neverKept: true,
      ask: questions.map(listingId => ({ listingId })),
      ...(options.createdAt ? { createdAt: options.createdAt } : {}),
    })
    if (options.discarded) {
      await tx.listing.update({
        where: { id },
        data: { discardedAt: options.discarded.at },
      })
    }
    if (listing.location.point) {
      await this.geo.setListingPoint(
        id,
        listing.location.point,
        listing.location.precision,
        found.area,
        tx
      )
    }
    const trace = {
      status: 'accepted' as const,
      listingId: id,
      warnings,
    }
    if (options.existingTrace) {
      await tx.listingDraft.update({ where: { id }, data: trace })
    } else {
      await tx.listingDraft.create({
        data: {
          ...trace,
          ...traceData(found),
          id,
          workspaceId: actor.workspaceId,
        },
      })
    }
    await this.activity.record(
      {
        workspaceId: actor.workspaceId,
        listingId: id,
        actorMemberId: actor.id,
        channel: options.channel,
        action: 'listing.found',
        after: {
          title: listing.title,
          price: price > 0 ? price : null,
          origin: found.origin,
          portal: found.portal ?? null,
          explorationId: found.explorationId ?? null,
          ...(options.existingTrace ? { fromDraft: true } : {}),
        },
      },
      tx
    )
    return { id, title: listing.title }
  }

  /**
   * Après l'enregistrement : tram, quartier, plafond, marché et loyer estimé
   * depuis les données importées, dans la limite de temps ; puis, de toutes,
   * les questions « même bien ? » (lot 35 : la base trie d'abord, et deux
   * annonces du même enregistrement sont aussi comparées) et l'adéquation aux
   * critères, sans notification. Ne lance jamais.
   */
  async complete(
    actor: FoundActor,
    ids: readonly string[],
    channel: ActivityChannel,
    budgetMs: number = FOUND_ENRICH_BUDGET_MS,
    duplicatesMs: number = FOUND_DUPLICATES_BUDGET_MS
  ): Promise<void> {
    if (ids.length === 0) return
    const until = Date.now() + budgetMs
    // Les lectures d'enrichissement ne lisent que l'espace et l'identifiant.
    const member = actor as Member
    await mapLimit(ids, ENRICH_CONCURRENCY, async id => {
      if (Date.now() > until) return
      await this.enrichment
        .enrich(member, id, { dpe: false, channel, journal: false })
        .catch(() => null)
    })
    const searched = await this.duplicates
      .refreshQuestionsFor(actor, ids, channel, Date.now() + duplicatesMs)
      .catch((error: unknown) => {
        this.logger.warn(
          `Doublons de ${ids.length} annonces non cherchés : ${error instanceof Error ? error.message : String(error)}`
        )
        return ids
      })
    // Une annonce sans adéquation est reprise (`resume`) : celles que la
    // limite de temps a laissées gardent cette marque.
    await this.refreshFit(actor, searched, channel)
  }

  /**
   * Ce qui suit l'enregistrement, selon l'étape : les écartées ne se lisent
   * qu'aux archives, l'adéquation leur suffit.
   */
  async settle(
    actor: FoundActor,
    ids: readonly string[],
    channel: ActivityChannel,
    budgetMs?: number,
    duplicatesMs?: number
  ): Promise<void> {
    const rows = await this.prisma.listing.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, status: true },
    })
    const of = (open: boolean): string[] =>
      rows.filter(r => (r.status === 'to_validate') === open).map(r => r.id)
    await this.complete(actor, of(true), channel, budgetMs, duplicatesMs)
    await this.refreshFit(actor, of(false), channel)
  }

  /**
   * Reprend les annonces jamais gardées dont l'adéquation n'a pas été
   * calculée : la fonction a été coupée après leur enregistrement. En
   * lecture, une fois par minute au plus et jamais celles qui viennent d'être
   * écrites (leur enregistrement se termine peut-être) ; `force` avant une
   * décision qui lit l'adéquation. Ne lance jamais.
   */
  async resume(
    workspaceId: string,
    options: { force?: boolean } = {}
  ): Promise<void> {
    const now = Date.now()
    if (!options.force) {
      if (now < (this.resumeAfter.get(workspaceId) ?? 0)) return
      this.resumeAfter.set(workspaceId, now + RESUME_DELAY_MS)
    }
    try {
      const rows = await this.prisma.listing.findMany({
        where: {
          workspaceId,
          neverKept: true,
          mergedIntoId: null,
          criteriaFitLevel: null,
          ...(options.force
            ? {}
            : { updatedAt: { lt: new Date(now - RESUME_DELAY_MS) } }),
        },
        select: { id: true },
        orderBy: { createdAt: 'desc' },
        ...(options.force ? {} : { take: RESUME_BATCH }),
      })
      await this.settle(
        { workspaceId, id: null },
        rows.map(row => row.id),
        'system',
        RESUME_BUDGET_MS,
        // Avant une décision, toutes sont comparées.
        options.force ? Infinity : RESUME_BUDGET_MS
      )
    } catch (error) {
      this.logger.warn(
        `Reprise des annonces à valider remise à plus tard : ${error instanceof Error ? error.message : String(error)}`
      )
    }
  }

  /** L'adéquation aux critères, sans notification ni erreur. */
  async refreshFit(
    actor: FoundActor,
    ids: readonly string[],
    channel: ActivityChannel
  ): Promise<void> {
    if (ids.length === 0) return
    try {
      await this.criteria.refresh(actor.workspaceId, {
        listingIds: ids,
        origin: { cause: 'listing', trigger: 'created' },
        actorMemberId: actor.id,
        channel,
        quiet: true,
      })
    } catch (error) {
      // Une seule illisible ne doit pas laisser les autres sans adéquation.
      if (ids.length > 1) {
        for (const id of ids) await this.refreshFit(actor, [id], channel)
        return
      }
      this.logger.warn(
        `Adéquation de ${ids.length} annonces à valider non calculée : ${error instanceof Error ? error.message : String(error)}`
      )
    }
  }

  /** Les fiches encore là ; une fiche fusionnée cède la place à celle qui l'a absorbée. */
  private async stillThere(
    tx: Tx,
    workspaceId: string,
    duplicates: readonly DuplicateCandidate[]
  ): Promise<string[]> {
    if (duplicates.length === 0) return []
    const rows = await tx.listing.findMany({
      where: { workspaceId, id: { in: duplicates.map(d => d.listingId) } },
      select: { id: true, mergedIntoId: true },
    })
    return [...new Set(rows.map(row => row.mergedIntoId ?? row.id))]
  }
}

/** Les colonnes de la trace d'une annonce trouvée. */
export function traceData(
  found: FoundListing
): Omit<Prisma.ListingDraftUncheckedCreateInput, 'workspaceId' | 'warnings'> {
  return {
    origin: found.origin,
    extractedBy: found.extractedBy,
    input: found.input as unknown as Prisma.InputJsonValue,
    duplicates: found.duplicates as unknown as Prisma.InputJsonValue,
    url: found.url,
    emailSubject: found.emailSubject ?? null,
    emailFrom: found.emailFrom ?? null,
    receivedAt: found.receivedAt,
    explorationId: found.explorationId ?? null,
    portal: found.portal ?? null,
    excerpt: found.excerpt ?? null,
    locationPlacement: found.placement
      ? (found.placement as unknown as Prisma.InputJsonValue)
      : Prisma.DbNull,
  }
}
