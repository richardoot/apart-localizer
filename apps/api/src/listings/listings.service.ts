import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common'
import {
  ACTIVE_LISTING_STATUSES,
  LISTING_PAGE_MAX,
  DUPLICATE_REASON_LABELS,
  EvaluatedListingSchema,
  HypotheticalListingSchema,
  LISTING_STATUS_LABELS,
} from '@apart/contracts'
import type {
  ActivityChannel,
  Assumptions,
  CriteriaFilters,
  EvaluateRequest,
  EvaluateResult,
  EvaluatedListing,
  FieldProvenanceMap,
  FieldSource,
  HypotheticalListing,
  LayerFeatureCollection,
  Listing as ListingDto,
  ListingCreateResult,
  ListingFilters,
  ListingInput,
  ListingLinkOrigin,
  ListingList,
  ListingStageFacts,
  ListingLocationInput,
  ListingPlacement,
  ListingStatus,
  ListingStatusChange,
  LocationPrecision,
  ListingUpdate,
  ListingUpdateGuards,
  PriceEventInput,
} from '@apart/contracts'
import {
  addressFieldsForManualPoint,
  addressOverridesManualPoint,
  archivedByLabel,
  changedKeys,
  enrichmentNeeds,
  checkReference,
  CONNECTOR_IGNORED_LOCATION_KEYS,
  connectorListingCreate,
  connectorListingUpdate,
  countFits,
  describeUnsupportedEstimates,
  detectLinkPortal,
  fitForCriteria,
  formatMoment,
  isStale,
  completionReplaces,
  externalLookupDue,
  lessPrecisePlacement,
  needsAddressLookup,
  knownMetrics,
  knownVerdict,
  linkKey,
  matchesFitFilter,
  mergeAssumptions,
  normalizeSeller,
  portalOfListingSource,
  priceTrigger,
  primaryLink,
  referenceKey,
  blockingDuplicateOf,
  duplicatesToAsk,
  referenceMatchOf,
  restoreKeptProvenance,
  sameUrlMatchOf,
  statusChangeRefusal,
  withdrawalRefusal,
  touchesDuplicateFacts,
} from '@apart/domain'
import type {
  CriteriaFitTrigger,
  DecisionJournal,
  LinkState,
} from '@apart/domain'
import { PrismaService } from '../prisma/prisma.service'
import { ActivityService } from '../activity/activity.service'
import { AssumptionsService } from '../assumptions/assumptions.service'
import { GeoService } from '../geo/geo.service'
import type { ListingAreaRef } from '../geo/geo.service'
import { GeocodingService } from '../opendata/geocoding.service'
import { Prisma } from '../generated/prisma'
import type { Member } from '../generated/prisma'
import {
  CriteriaMatchService,
  criteriaFiltersOf,
} from './criteria-match.service'
import { DuplicatesService } from './duplicates.service'
import { LegacyDraftsService } from './legacy-drafts.service'
import {
  ListingEnrichmentService,
  REFERENCE_RENT_KEY,
  TARGET_RENT_KEY,
} from './enrichment.service'
import { evaluateListing } from './evaluate'
import { assertLinkFree, priceEventData, syncPrimaryLink } from './link-writes'
import { purgeExpiredMerges } from './merge-purge'
import {
  closeOpenDecisionsAsStale,
  decisionViewOf,
} from '../decisions/decision-context'
import {
  linkStateOf,
  listingInclude,
  notComparedYet,
  plannedVisitCount,
  toCriteriaMatchDtos,
  toDiscovery,
  toLastCheck,
  toListingCriteriaFit,
  toListingDto,
  ownPriceEvents,
  sourcePriceEvents,
  toOfferDto,
  toRepublication,
  toListingLinkDtos,
  toListingSellerDto,
  toDuplicateQuestions,
  toMergeRecord,
  toMergedInto,
  toStageFacts,
  toTaskDto,
} from './listing.mapper'
import type { ListingRow } from './listing.mapper'
import {
  applyLocated,
  inseeCodeForLocate,
  manualLocationPlacement,
  needsGeocoding,
  relocationNeeded,
  withOpenDataProvenance,
} from './location'
import {
  checklistOf,
  dec,
  insertListing,
  locationData,
  missingTaskLabelsOf,
  placementDigest,
  placementJson,
  renovationData,
  rentalPlanData,
  scalarData,
} from './listing-writes'
import { loadOpinionContext, opinionViewOf } from '../opinions/opinion-context'
import type { OpinionWorkspaceContext } from '../opinions/opinion-context'
import { provenanceAfterPatch, withProvenance } from './provenance'
import { assertListingOpen, mergedListingConflict } from './merged-guard'

export interface WriteOptions {
  channel?: ActivityChannel
  /** Provenance attribuée aux champs écrits (web : `user`, MCP : `ai` ou `user`). */
  provenance?: FieldSource
  /**
   * L'écriture vient du connecteur (MCP) : plafond, loyer de marché et
   * sorties du géocodeur ne sont pas pris de l'entrée (ADR 0040,
   * `connectorListingCreate`, `connectorListingUpdate`).
   */
  connector?: boolean
}

export interface CreateOptions extends WriteOptions {
  /** Le membre a vu les doublons probables et crée quand même (journalisé). */
  ignoreDuplicates?: boolean
  /**
   * Lot 30 (ADR 0043) : un doublon probable fort ne bloque pas la création ;
   * l'annonce est créée et l'application demande au membre s'il s'agit du
   * même bien (le connecteur). Un doublon certain bloque toujours.
   */
  askDuplicates?: boolean
  /** Lot 18 : l'origine du lien de l'annonce (« original » par défaut). */
  linkOrigin?: ListingLinkOrigin
}

/** Lot 21 : une écriture de statut née d'une décision à plusieurs. */
export interface StatusWriteOptions {
  decision?: DecisionJournal
  /** Lot 34 : « Annuler » après avoir gardé : l'annonce redevient à valider. */
  undoKeep?: boolean
}

/** Les statuts rangés aux archives (quand, par qui : lignes de l'étape). */
const ARCHIVE_STATUSES: readonly ListingStatus[] = [
  'discarded',
  'offer_refused',
  'sold_or_withdrawn',
]

/** Lot 18 : l'origine d'un lien saisi par une écriture d'annonce, selon le canal. */
function linkOriginOf(channel: ActivityChannel): ListingLinkOrigin {
  return channel === 'mcp' ? 'claude' : 'manual'
}

/** Les hypothèses de l'espace et la règle de lecture des avis. */
export interface ListingReadContext {
  base: Assumptions
  opinions: OpinionWorkspaceContext
}

/**
 * Les annonces : lecture filtrée, calculée et paginée ; création avec
 * checklist par défaut ; mise à jour partielle avec garde-fous optimistes ;
 * changement de statut ; « vu par » ; historique des prix ; évaluation d'une
 * annonce hypothétique. Chaque écriture passe par le journal d'activité ; le
 * point géographique passe par le module geo ; tout calcul passe par `domain`.
 */
@Injectable()
export class ListingsService {
  private readonly logger = new Logger(ListingsService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
    private readonly assumptions: AssumptionsService,
    private readonly geo: GeoService,
    private readonly geocoding: GeocodingService,
    private readonly duplicates: DuplicatesService,
    private readonly criteriaMatches: CriteriaMatchService,
    private readonly enrichment: ListingEnrichmentService,
    private readonly legacy: LegacyDraftsService
  ) {}

  /**
   * Liste filtrée. Les filtres SQL (statut, commune, DPE, prix, surface,
   * pièces, texte, rayon PostGIS) réduisent les lignes ; le verdict,
   * l'adéquation aux critères (lot 14 : enregistrée, l'onglet principal par
   * défaut), le tri et la pagination s'appliquent ensuite sur les annonces
   * évaluées, puisque le verdict dépend des hypothèses. Les compteurs par
   * niveau (onglets) suivent tous les filtres sauf l'adéquation.
   */
  async list(member: Member, filters: ListingFilters): Promise<ListingList> {
    const { finished } = await this.legacy.ensure(member.workspaceId)
    const where: Prisma.ListingWhereInput = {
      workspaceId: member.workspaceId,
      status: { in: filters.status ?? [...ACTIVE_LISTING_STATUSES] },
      // Lot 27 : un doublon fusionné n'est dans aucune liste, archives
      // comprises ; il se retrouve depuis la fiche qui l'a absorbé.
      mergedIntoId: null,
    }
    if (filters.commune?.length) {
      where.commune = { in: filters.commune, mode: 'insensitive' }
    }
    if (filters.dpe?.length) where.dpeClass = { in: filters.dpe }
    if (filters.precision?.length) {
      // Lot 12 : par précision du repère ; « none » = sans repère.
      const precisions = filters.precision.filter(
        (p): p is LocationPrecision => p !== 'none'
      )
      const clauses: Prisma.ListingWhereInput[] = []
      if (precisions.length) {
        clauses.push({
          locationPrecision: { in: precisions },
          latitude: { not: null },
        })
      }
      if (filters.precision.includes('none')) {
        clauses.push({
          OR: [{ latitude: null }, { locationPrecision: null }],
        })
      }
      where.AND = [{ OR: clauses }]
    }
    if (filters.priceMin !== undefined || filters.priceMax !== undefined) {
      where.price = {
        ...(filters.priceMin !== undefined ? { gte: filters.priceMin } : {}),
        ...(filters.priceMax !== undefined ? { lte: filters.priceMax } : {}),
      }
    }
    if (filters.surfaceMin !== undefined || filters.surfaceMax !== undefined) {
      where.surface = {
        ...(filters.surfaceMin !== undefined
          ? { gte: filters.surfaceMin }
          : {}),
        ...(filters.surfaceMax !== undefined
          ? { lte: filters.surfaceMax }
          : {}),
      }
    }
    if (filters.roomsMin !== undefined) where.rooms = { gte: filters.roomsMin }
    if (filters.tracked) where.neverKept = false
    if (filters.newForMe) where.views = { none: { memberId: member.id } }
    if (filters.sellerType?.length) {
      // Lot 18 : le vendeur (« à relever » = inconnu).
      where.sellerType = { in: filters.sellerType }
    }
    if (filters.reference !== undefined) {
      // Lot 18 : la référence, sans espaces, tirets ni points.
      // Une référence trop courte ne trouve rien (« # » n'est dans aucune clé).
      where.sellerReferenceKey = referenceKey(filters.reference) ?? '#'
    }
    if (filters.search) {
      const contains = {
        contains: filters.search,
        mode: 'insensitive' as const,
      }
      const reference = referenceKey(filters.search)
      where.OR = [
        { title: contains },
        { commune: contains },
        { district: contains },
        { notes: contains },
        { addressRaw: contains },
        // Lot 18 : l'agence, et la référence espaces et tirets ignorés.
        { sellerName: contains },
        ...(reference ? [{ sellerReferenceKey: { contains: reference } }] : []),
      ]
    }

    const distances = new Map<string, number>()
    if (filters.near) {
      const nearby = await this.geo.listingsWithinRadius(
        member.workspaceId,
        filters.near
      )
      for (const row of nearby) distances.set(row.id, row.distance_meters)
      where.id = { in: nearby.map(r => r.id) }
    }
    if (filters.criteriaId) {
      // Le critère choisi : ses statuts quand la liste n'en fixe pas ;
      // l'adéquation lue est alors la sienne.
      const statuses = await this.criteriaStatuses(
        member.workspaceId,
        filters.criteriaId
      )
      if (filters.status === undefined && statuses.length) {
        where.status = { in: statuses }
      }
    }

    const [rows, active] = await Promise.all([
      this.prisma.listing.findMany({
        where,
        include: listingInclude,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.searchCriteria.findMany({
        where: { workspaceId: member.workspaceId, active: true },
        orderBy: { createdAt: 'asc' },
        select: { id: true, name: true },
      }),
    ])
    const [base, opinions] = await Promise.all([
      this.assumptions.currentValues(member.workspaceId),
      this.opinionContext(member),
    ])
    const criteriaId = filters.criteriaId
    let items = rows.map(row => {
      const item = this.evaluateRow(
        row,
        member,
        base,
        opinions,
        distances.get(row.id)
      )
      return criteriaId
        ? {
            ...item,
            criteriaFit: fitForCriteria(
              item.criteriaFit,
              criteriaId,
              row.status,
              plannedVisitCount(row)
            ),
          }
        : item
    })
    if (filters.verdict?.length) {
      // Un verdict à confirmer (sans prix ou sans loyer) n'est d'aucun filtre.
      const wanted = filters.verdict
      items = items.filter(item => {
        const verdict = knownVerdict(item.evaluation.metrics)
        return verdict !== null && wanted.includes(verdict)
      })
    }
    if (filters.staleDays !== undefined) {
      // Lot 15 : la file « à revérifier » (règle de `domain`).
      const now = new Date()
      const days = filters.staleDays
      items = items.filter(item => isStale(item.listing, now, days))
    }
    if (filters.multiPortal) {
      // Lot 18 : publiées sur plusieurs portails (deux liens ou plus).
      items = items.filter(item => item.links.length >= 2)
    }
    if (filters.opinions) {
      // Lot 20 : « À rediscuter » (un désaccord) ou « Avis en attente »
      // (un avis manque ou est masqué), selon ce que le membre voit.
      items = items.filter(item =>
        filters.opinions === 'to_discuss'
          ? (item.opinionSummary?.disagreementKeys.length ?? 0) > 0
          : item.opinionSummary?.status === 'pending'
      )
    }
    // Lot 14 : sans critère actif, rien n'est filtré (tout est « dans »).
    const { counts, kept } = countFits(items.map(item => item.criteriaFit))
    if (active.length > 0) {
      items = items.filter(item =>
        matchesFitFilter(item.criteriaFit, filters.fit)
      )
    }
    items.sort(comparator(filters))
    // Lot 21 : quand et par qui une annonce est entrée aux archives.
    if (
      filters.status?.length &&
      filters.status.every(s => ARCHIVE_STATUSES.includes(s))
    ) {
      items = await this.withArchiveFacts(member, items, opinions.names)
    }
    const total = items.length
    const start = (filters.page - 1) * filters.limit
    return {
      items: items.slice(start, start + filters.limit),
      total,
      page: filters.page,
      limit: filters.limit,
      pageCount: Math.ceil(total / filters.limit),
      fit: {
        activeCriteria: active,
        counts,
        kept,
        criteriaId: criteriaId ?? null,
      },
      ...(finished && !rows.some(notComparedYet) ? {} : { catchingUp: true }),
    }
  }

  /** Lot 21 : l'entrée aux archives, lue dans le journal des changements de statut. */
  private async withArchiveFacts(
    member: Member,
    items: EvaluatedListing[],
    names: ReadonlyMap<string, string>
  ): Promise<EvaluatedListing[]> {
    const logs = await this.prisma.activityLog.findMany({
      where: {
        workspaceId: member.workspaceId,
        listingId: { in: items.map(i => i.listing.id) },
        // Lot 34 : un brouillon écarté avant d'être une annonce.
        action: { in: ['listing.status_changed', 'draft.dismissed'] },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        listingId: true,
        createdAt: true,
        channel: true,
        actorMemberId: true,
        after: true,
      },
    })
    const latest = new Map<string, (typeof logs)[number]>()
    for (const log of logs) {
      if (log.listingId && !latest.has(log.listingId)) {
        latest.set(log.listingId, log)
      }
    }
    return items.map(item => {
      const log = latest.get(item.listing.id)
      const stage: ListingStageFacts = item.stage ?? {
        nextVisitAt: null,
        nextVisitNames: [],
        lastVisitAt: null,
        archivedAt: null,
        archivedBy: null,
      }
      return {
        ...item,
        stage: {
          ...stage,
          archivedAt:
            log?.createdAt.toISOString() ??
            item.listing.discardedAt ??
            item.listing.updatedAt,
          archivedBy: archivedByLabel({
            status: item.listing.status,
            channel: log?.channel ?? null,
            actorName: log?.actorMemberId
              ? (names.get(log.actorMemberId) ?? null)
              : null,
            after: log?.after ?? null,
          }),
        },
      }
    })
  }

  /** Toutes les pages d'une liste (export, annonces à valider). */
  async listAll(
    member: Member,
    filters: ListingFilters
  ): Promise<EvaluatedListing[]> {
    const items: EvaluatedListing[] = []
    for (let page = 1; ; page += 1) {
      const result = await this.list(member, {
        ...filters,
        page,
        limit: LISTING_PAGE_MAX,
      })
      items.push(...result.items)
      if (page >= result.pageCount) return items
    }
  }

  /** Lot 12 : les contours des annonces de l'espace placées au quartier (carte). */
  areas(member: Member): Promise<LayerFeatureCollection> {
    return this.geo.listingAreasGeoJson(member.workspaceId)
  }

  /**
   * Lot 34 : la fiche qu'un lien ouvre. L'identifiant d'un brouillon d'avant
   * le lot (notification, favori) mène à son annonce : la même une fois
   * converti, sinon celle qu'il est devenu.
   */
  async open(member: Member, id: string): Promise<EvaluatedListing> {
    const where = { id, workspaceId: member.workspaceId }
    const found = await this.prisma.listing.count({ where })
    if (found === 0) {
      await this.legacy.ensure(member.workspaceId)
      const trace = await this.prisma.listingDraft.findFirst({
        where,
        select: {
          listingId: true,
          mergedIntoDraft: { select: { listingId: true } },
        },
      })
      const listingId = trace?.listingId ?? trace?.mergedIntoDraft?.listingId
      if (listingId) return this.get(member, listingId)
    }
    return this.get(member, id)
  }

  async get(member: Member, id: string): Promise<EvaluatedListing> {
    return this.getWith(member, id, await this.readContext(member))
  }

  /** Ce que la lecture d'une annonce prend à l'espace, lu une fois pour plusieurs annonces. */
  async readContext(member: Member): Promise<ListingReadContext> {
    const [base, opinions] = await Promise.all([
      this.assumptions.currentValues(member.workspaceId),
      this.opinionContext(member),
    ])
    return { base, opinions }
  }

  /** Lot 36 : une annonce lue dans la transaction en cours (fusion d'un groupe). */
  async getWith(
    member: Member,
    id: string,
    context: ListingReadContext,
    db: Pick<Prisma.TransactionClient, 'listing'> = this.prisma
  ): Promise<EvaluatedListing> {
    const row = await this.findRow(member, id, db)
    return this.evaluateRow(row, member, context.base, context.opinions)
  }

  /** Lot 20 : les critères des avis, l'avis à l'aveugle et les membres de l'espace. */
  opinionContext(member: Member): Promise<OpinionWorkspaceContext> {
    return loadOpinionContext(this.prisma, member.workspaceId)
  }

  /**
   * Création : géocode l'adresse si aucun point n'est donné, cherche les
   * doublons probables (sans bloquer), pose la checklist par défaut et, pour
   * une fiche issue de l'IA, une tâche par champ indispensable manquant.
   */
  async create(
    member: Member,
    received: ListingInput,
    options: CreateOptions = {}
  ): Promise<ListingCreateResult> {
    const input = options.connector
      ? connectorListingCreate(received, options.provenance ?? 'user')
      : received
    const channel = options.channel ?? 'web'
    const provenance = options.provenance ?? 'user'
    let fieldSources = withProvenance(
      input.fieldSources,
      {
        ...input,
        ...input.location,
        ...(input.rentalPlan ? { rentalPlan: input.rentalPlan } : {}),
        ...(input.renovation ? { renovation: input.renovation } : {}),
      },
      provenance
    )
    let location = input.location
    // Lot 12 : un point saisi prime ; sinon adresse, quartier, commune. Un
    // point déjà géocodé (fiche extraite par l'IA, provenance `open_data`)
    // n'est pas une saisie : il est replacé pour retrouver son placement et
    // sa zone (géocodeur en cache), ou gardé tel quel, sans placement.
    const geocodedPoint =
      location.point !== null &&
      input.fieldSources.point?.source === 'open_data'
    let placement = geocodedPoint ? null : manualLocationPlacement(location)
    let area: ListingAreaRef | null = null
    let geocoderDown = false
    if (needsGeocoding(location) || geocodedPoint) {
      const { located, unavailable } =
        await this.geocoding.locateOrTell(location)
      geocoderDown = unavailable
      if (located && !lessPrecisePlacement(location, located)) {
        const applied = applyLocated(location, located)
        location = applied.location
        placement = applied.placement
        area = applied.area
        fieldSources = withOpenDataProvenance(fieldSources, applied.keys)
      }
    } else {
      const filled = await this.addressForManualPoint(location)
      if (filled) {
        location = { ...location, ...filled.fields }
        fieldSources = withManualPointProvenance(fieldSources, filled.keys)
      }
    }
    const listing: ListingInput = { ...input, location, fieldSources }
    const duplicates = await this.duplicates.findForInput(member, listing, area)
    // Lot 18 : un lien n'est que sur une fiche ; même agence et même
    // référence, c'est la même annonce : on propose d'y ajouter le lien.
    const sameUrl = sameUrlMatchOf(duplicates)
    if (sameUrl) {
      throw new ConflictException(
        `Ce lien est déjà celui de l’annonce « ${sameUrl.title} » [id ${sameUrl.listingId}] : une même URL ne peut pas être sur deux fiches. Ouvre cette annonce plutôt que d’en créer une autre.`
      )
    }
    const sameReference = referenceMatchOf(duplicates)
    if (sameReference && !options.ignoreDuplicates) {
      throw new ConflictException(
        `Même agence et même référence que « ${sameReference.title} » [id ${sameReference.listingId}] : c’est la même annonce, publiée sur un autre portail. Ajoute ce lien à sa fiche (add_listing_link, ou « C’est la même : ajouter ce lien à la fiche »), ou confirmez qu’il s’agit d’une autre annonce (ignoreDuplicates).`
      )
    }
    // ADR 0041 : un doublon probable fort, sans rien qui le contredise,
    // attend la confirmation du membre comme un doublon certain.
    const probable = blockingDuplicateOf(duplicates)
    if (probable && !options.ignoreDuplicates && !options.askDuplicates) {
      const why = probable.reasons
        .map(r => DUPLICATE_REASON_LABELS[r.kind].toLowerCase())
        .join(', ')
      throw new ConflictException(
        `Doublon probable de « ${probable.title} » [id ${probable.listingId}] (${why}, ${Math.round(probable.score * 100)} %) : c’est sans doute le même bien. Ajoute ce lien à sa fiche (add_listing_link, ou « C’est la même : ajouter ce lien à la fiche »), ou confirmez qu’il s’agit d’une autre annonce (ignoreDuplicates).`
      )
    }
    // Lot 30 : au connecteur, les doublons probables forts deviennent des
    // questions posées dans l'application. « Créer quand même » ne tranche
    // rien : seul le « Non » d'un membre déclare deux fiches distinctes.
    const asked =
      options.askDuplicates && !options.ignoreDuplicates
        ? duplicatesToAsk(duplicates)
        : []

    // Lot 34 : enregistrée directement « À valider », elle n'est pas suivie.
    const neverKept = input.status === 'to_validate'
    const missingTaskLabels = neverKept
      ? []
      : missingTaskLabelsOf(listing, fieldSources, provenance)

    const id = await this.prisma.$transaction(async tx => {
      await purgeExpiredMerges(tx, member.workspaceId)
      const created = await insertListing(tx, {
        workspaceId: member.workspaceId,
        memberId: member.id,
        listing,
        placement,
        provenance,
        channel,
        linkOrigin: options.linkOrigin ?? 'original',
        tasks: neverKept ? [] : checklistOf(missingTaskLabels),
        neverKept,
        ask: asked,
      })
      await this.activity.record(
        {
          workspaceId: member.workspaceId,
          listingId: created,
          actorMemberId: member.id,
          channel,
          action: 'listing.created',
          after: {
            title: input.title,
            price: input.price,
            status: input.status,
            provenance,
            geocoded: location.point !== null && input.location.point === null,
            placement: placementDigest(placement),
            duplicates: duplicates.map(d => d.listingId),
            ignoreDuplicates: options.ignoreDuplicates ?? false,
            ...(asked.length
              ? { duplicateQuestions: asked.map(d => d.listingId) }
              : {}),
            missingFieldTasks: missingTaskLabels,
          },
        },
        tx
      )
      return created
    })
    if (location.point) {
      await this.geo.setListingPoint(
        id,
        location.point,
        location.precision,
        area
      )
    }
    // Données ouvertes (arrêt, plafond, marché, DPE vérifié), puis alertes.
    await this.enrichment.enrich(member, id, {
      dpe: true,
      channel,
      geocoderDown,
    })
    const item = await this.afterWrite(member, id, channel, 'created', {
      // « Créer quand même » : le membre a vu les ressemblances (lot 30).
      duplicates: !options.ignoreDuplicates,
    })
    return {
      ...item,
      duplicates,
      createdTasks: item.tasks.filter(task => task.origin === 'missing_field'),
    }
  }

  async update(
    member: Member,
    id: string,
    received: ListingUpdate,
    guards: ListingUpdateGuards = {},
    options: WriteOptions = {}
  ): Promise<EvaluatedListing> {
    const channel = options.channel ?? 'web'
    const provenance = options.provenance ?? 'user'
    const row = await this.findRow(member, id)
    this.assertNotMerged(row)
    const before = toListingDto(row)
    this.checkGuards(before, guards)
    // ADR 0040 : le connecteur n'écrit ni le plafond, ni le loyer de marché,
    // ni les sorties du géocodeur ; la fiche garde les siens.
    const { patch, keptKeys, ignoredEstimates } = options.connector
      ? connectorListingUpdate(received, before, provenance)
      : { patch: received, keptKeys: [], ignoredEstimates: [] }
    if (Object.keys(patch).length === 0) {
      throw new BadRequestException(
        describeUnsupportedEstimates(ignoredEstimates) ??
          'Aucun champ à modifier'
      )
    }
    // Lot 21 : le statut suit ses règles (décisions à plusieurs).
    if (patch.status !== undefined && patch.status !== before.status) {
      throw new BadRequestException(
        'Le statut ne se change pas ici : utilisez le changement de statut (POST /listings/:id/status, set_listing_status)'
      )
    }
    let fieldSources = provenanceAfterPatch(
      before.fieldSources,
      {
        ...patch,
        ...(patch.location ?? {}),
      },
      provenance
    )
    // Un loyer de référence saisi à la main l'emporte sur le plafond automatique.
    if (patch.rentalPlan !== undefined) {
      const next = patch.rentalPlan?.referenceRentPerM2 ?? null
      const previous = before.rentalPlan?.referenceRentPerM2 ?? null
      if (next !== previous) {
        if (next === null) {
          const { [REFERENCE_RENT_KEY]: _dropped, ...rest } = fieldSources
          fieldSources = rest
        } else {
          fieldSources = {
            ...fieldSources,
            [REFERENCE_RENT_KEY]: {
              source: provenance,
              recordedAt: new Date().toISOString(),
            },
          }
        }
      }
    }
    // ADR 0046 : un loyer visé changé n'est plus l'estimation ; renvoyé tel
    // quel (formulaire de la phase 2, connecteur), il le reste.
    if (patch.rentalPlan !== undefined) {
      const next = patch.rentalPlan?.targetRent ?? null
      const previous = before.rentalPlan?.targetRent ?? null
      if (next !== previous) {
        const { [TARGET_RENT_KEY]: _dropped, ...rest } = fieldSources
        fieldSources =
          next === null
            ? rest
            : {
                ...rest,
                [TARGET_RENT_KEY]: {
                  source: provenance,
                  recordedAt: new Date().toISOString(),
                },
              }
      }
    }
    fieldSources = restoreKeptProvenance(
      fieldSources,
      before.fieldSources,
      keptKeys
    )
    let location = patch.location
    const locationChanged =
      location !== undefined &&
      ('point' in location || addressChanged(before.location, location))
    // Lot 12 : le placement suit la localisation écrite. Un point nouveau
    // saisi prime ; une adresse, une commune ou (repère pas à l'adresse) un
    // quartier changés replacent le repère, même si le formulaire renvoie
    // l'ancien point. Un point saisi renvoyé tel quel cède à une adresse
    // trouvée au numéro ou à la rue (`addressOverridesManualPoint`).
    let placement: ListingPlacement | null | undefined
    let area: ListingAreaRef | null = null
    /** Le point renvoyé tel quel : ni le point, ni le placement, ni la zone ne bougent. */
    let pointUnchanged = false
    const target = location
      ? { ...before.location, ...location }
      : before.location
    const need = location ? relocationNeeded(before, location) : 'none'
    const lookup =
      location && need !== 'none'
        ? await this.geocoding.locateOrTell({
            addressRaw: target.addressRaw,
            commune: target.commune,
            district: target.district,
            inseeCode: inseeCodeForLocate(before.location, location),
          })
        : null
    const geocoded = lookup?.located ?? null
    const located =
      geocoded &&
      (need === 'relocate' ||
        addressOverridesManualPoint(before.location, geocoded))
        ? geocoded
        : null
    if (location && located) {
      const merged: ListingLocationInput = {
        ...before.location,
        ...location,
      }
      const applied = applyLocated(merged, located)
      location = applied.location
      placement = applied.placement
      area = applied.area
      fieldSources = withOpenDataProvenance(fieldSources, applied.keys)
    } else if (location && 'point' in location) {
      // Pas replacé (ou géocodeur muet) : le point du patch, tel quel.
      pointUnchanged =
        location.point !== null &&
        location.point !== undefined &&
        before.location.point !== null &&
        location.point.coordinates.join(',') ===
          before.location.point.coordinates.join(',') &&
        (location.precision ?? null) === before.location.precision
      if (pointUnchanged && addressChanged(before.location, location)) {
        // Le point saisi reste, mais l'adresse a changé : l'identifiant BAN,
        // l'adresse normalisée et le code INSEE suivent la nouvelle (ADR
        // 0040), sans second appel quand le géocodeur vient de répondre.
        // Géocodeur muet : rien de l'ancienne adresse n'est gardé.
        const filled =
          need === 'none'
            ? await this.addressForManualPoint({
                ...target,
                point: location.point ?? null,
              })
            : addressFieldsForManualPoint(
                { point: location.point ?? null, commune: target.commune },
                geocoded
              )
        if (filled) {
          location = { ...location, ...filled.fields }
          fieldSources = withManualPointProvenance(fieldSources, filled.keys)
        }
      }
      if (!pointUnchanged) {
        placement = manualLocationPlacement({
          point: location.point ?? null,
          precision: location.precision ?? null,
        })
        // ADR 0040 : une nouvelle adresse avec un point saisi ne garde pas
        // l'identifiant BAN ni le code INSEE de l'ancienne.
        const filled = addressChanged(before.location, location)
          ? await this.addressForManualPoint(location)
          : null
        if (filled) {
          location = { ...location, ...filled.fields }
          fieldSources = withManualPointProvenance(fieldSources, filled.keys)
        }
      }
    }
    // Lot 18 : le vendeur, nettoyé (un particulier n'a ni agence ni référence).
    const sellerTouched =
      patch.sellerType !== undefined ||
      patch.sellerName !== undefined ||
      patch.sellerReference !== undefined
    const seller = sellerTouched
      ? normalizeSeller({
          sellerType: patch.sellerType ?? before.sellerType,
          sellerName:
            patch.sellerName !== undefined
              ? patch.sellerName
              : before.sellerName,
          sellerReference:
            patch.sellerReference !== undefined
              ? patch.sellerReference
              : before.sellerReference,
        })
      : null
    // Lot 18 : le lien principal suit `url`, `source` et `externalId`.
    const links = row.links.map(linkStateOf)
    const primary = primaryLink(links)
    if (patch.url === null && links.length > 0) {
      throw new BadRequestException(
        'Le lien principal ne s’efface pas : retire un lien dans « Où la trouver » (le dernier lien d’une annonce reste)'
      )
    }
    await this.prisma.$transaction(async tx => {
      const { renovation, rentalPlan, ...rest } = patch
      await tx.listing.update({
        where: { id },
        data: {
          ...scalarData({ ...rest, fieldSources }),
          ...(seller
            ? {
                sellerType: seller.sellerType,
                sellerName: seller.sellerName,
                sellerReference: seller.sellerReference,
                sellerReferenceKey: seller.sellerReferenceKey,
              }
            : {}),
          ...(location ? locationData(location) : {}),
          ...(placement !== undefined
            ? { locationPlacement: placementJson(placement) }
            : {}),
          renovation:
            renovation === undefined
              ? undefined
              : renovation === null
                ? { delete: before.renovation ? true : undefined }
                : {
                    upsert: {
                      create: renovationData(renovation),
                      update: {
                        ...renovationData(renovation),
                        items: {
                          deleteMany: {},
                          create: renovationData(renovation).items.create,
                        },
                      },
                    },
                  },
          rentalPlan:
            rentalPlan === undefined
              ? undefined
              : rentalPlan === null
                ? { delete: before.rentalPlan ? true : undefined }
                : {
                    upsert: {
                      create: rentalPlanData(rentalPlan),
                      update: rentalPlanData(rentalPlan),
                    },
                  },
        },
      })
      if (patch.price !== undefined && patch.price !== before.price) {
        await tx.priceEvent.create({
          data: {
            listingId: id,
            oldPrice: dec(before.price),
            newPrice: new Prisma.Decimal(patch.price),
            source: provenance,
          },
        })
      }
      await this.syncMainLink(tx, {
        listingId: id,
        workspaceId: member.workspaceId,
        primary,
        patch,
        provenance,
        origin: linkOriginOf(channel),
        memberId: member.id,
      })
      await this.activity.record(
        {
          workspaceId: member.workspaceId,
          listingId: id,
          actorMemberId: member.id,
          channel,
          action: 'listing.updated',
          before: pick(before, Object.keys(patch)),
          after: { ...patch, provenance },
        },
        tx
      )
    })
    if (location && 'point' in location && !pointUnchanged) {
      await this.geo.setListingPoint(
        id,
        location.point ?? null,
        location.precision ?? null,
        area
      )
    }
    // Une seule règle pour toutes les écritures (`domain`) : ce qui change
    // le repère, le plafond, le marché ou le DPE les recalcule.
    const changed = changedKeys(before, patch)
    const needs = enrichmentNeeds(changed, { locationChanged })
    if (needs.enrich) {
      await this.enrichment.enrich(member, id, {
        dpe: needs.dpe,
        channel,
        geocoderDown: lookup?.unavailable ?? false,
      })
    }
    const trigger: CriteriaFitTrigger =
      patch.price !== undefined && patch.price !== before.price
        ? priceTrigger(before.price, patch.price)
        : locationChanged
          ? 'location'
          : 'updated'
    return this.afterWrite(member, id, channel, trigger, {
      duplicates: locationChanged || touchesDuplicateFacts(changed),
    })
  }

  async setStatus(
    member: Member,
    id: string,
    change: ListingStatusChange,
    channel: ActivityChannel = 'web',
    options: StatusWriteOptions = {}
  ): Promise<EvaluatedListing> {
    const current = await this.findRow(member, id)
    this.assertNotMerged(current)
    if (change.expectedStatus && change.expectedStatus !== current.status) {
      throw new ConflictException(
        `Le statut attendu était « ${change.expectedStatus} », l'annonce est « ${current.status} »`
      )
    }
    // Lot 34 : une annonce à valider se garde ou s'écarte ; jamais gardée,
    // elle se repêche À valider.
    const refused = options.undoKeep
      ? null
      : statusChangeRefusal({
          current: current.status,
          next: change.status,
          neverKept: current.neverKept,
        })
    if (refused) throw new ConflictException(refused)
    // Le connecteur ne range une annonce que si plus aucun lien n'est en ligne.
    const stillOnline =
      channel === 'mcp'
        ? withdrawalRefusal(
            change.status,
            current.links.map(link => ({
              portal: link.portal,
              online: link.offlineSince === null,
            }))
          )
        : null
    if (stillOnline) throw new ConflictException(stillOnline)
    if (change.status === 'discarded' && !change.reason) {
      throw new BadRequestException('Écarter une annonce demande une raison')
    }
    const kept =
      current.status === 'to_validate' && change.status === 'to_study'
    const discarded = change.status === 'discarded'
    await this.prisma.$transaction(async tx => {
      const written = await tx.listing.updateMany({
        // Deux décisions simultanées : la seconde ne s'applique pas.
        where: { id, status: current.status },
        data: {
          status: change.status,
          discardReason: discarded ? change.reason : null,
          discardedAt: discarded ? new Date() : null,
          neverKept: kept
            ? false
            : change.status === 'to_validate' || current.neverKept,
        },
      })
      if (written.count === 0) {
        throw new ConflictException(
          'L’annonce vient de changer d’étape : relis-la avant de décider. Rien n’a été modifié.'
        )
      }
      // Lot 34 : la trace d'une annonce trouvée dit qui l'a tranchée.
      if (current.neverKept) {
        const open = change.status === 'to_validate'
        await tx.listingDraft.updateMany({
          where: { id, workspaceId: member.workspaceId },
          data: {
            decidedAt: open ? null : new Date(),
            decidedById: open ? null : member.id,
          },
        })
      }
      if (kept) await this.addChecklist(tx, current)
      if (options.undoKeep) {
        // La checklist posée en gardant repart, sauf ce qui a été touché.
        await tx.task.deleteMany({
          where: {
            listingId: id,
            origin: { in: ['default', 'missing_field'] },
            done: false,
            assigneeId: null,
            requestId: null,
            requestedAt: null,
            answeredAt: null,
            details: null,
          },
        })
      }
      await this.activity.record(
        {
          workspaceId: member.workspaceId,
          listingId: id,
          actorMemberId: member.id,
          channel,
          action: 'listing.status_changed',
          before: { status: current.status },
          after: {
            status: change.status,
            reason: change.reason,
            // La notification d'une annonce gardée dit son prix.
            ...(kept ? { price: Number(current.price) } : {}),
            ...(options.decision ? { decision: options.decision } : {}),
          },
        },
        tx
      )
      // Lot 21 : un fait appliqué directement rend caduque la proposition
      // ouverte de l'annonce.
      if (!options.decision) {
        await closeOpenDecisionsAsStale(tx, this.activity, {
          workspaceId: member.workspaceId,
          target: { listingId: id },
          actorMemberId: member.id,
          channel,
          why: `l’annonce est passée « ${LISTING_STATUS_LABELS[change.status]} »`,
        })
      }
    })
    // Gardée sans avoir été ouverte : son repère vient peut-être d'être
    // précisé ; une question déjà tranchée ne revient pas.
    const completed =
      kept &&
      (await this.completeFound(member, id, channel, { firstTime: true }))
    return this.afterWrite(member, id, channel, 'status', {
      quiet: options.decision !== undefined,
      duplicates: completed,
    })
  }

  /** Lot 34 : la checklist d'une annonce qu'un membre vient de garder. */
  private async addChecklist(
    tx: Prisma.TransactionClient,
    row: ListingRow
  ): Promise<void> {
    if (row.tasks.some(task => task.origin === 'default')) return
    const listing = toListingDto(row)
    const tasks = checklistOf(
      missingTaskLabelsOf(
        listing as unknown as ListingInput,
        listing.fieldSources
      )
    )
    const first = row.tasks.reduce((max, t) => Math.max(max, t.position + 1), 0)
    await tx.task.createMany({
      data: tasks.map(task => ({
        ...task,
        position: first + task.position,
        listingId: row.id,
      })),
    })
  }

  /**
   * Lot 34 (ADR 0052) : ce qu'une exploration ou une alerte n'a pas demandé
   * aux services externes pour ne pas les appeler trente fois de suite : le
   * géocodage d'une annonce sans repère placé, la recherche du DPE à l'ADEME.
   * Une seule fois, quand un membre la garde ou ouvre sa fiche ; un service
   * qui n'a pas répondu est rappelé plus tard (`externalLookupDue`), aussi
   * pour une annonce suivie. Un repère n'est jamais remplacé par un moins
   * précis. Ne lance jamais. Rend vrai si quelque chose a été recalculé.
   */
  private async completeFound(
    member: Member,
    id: string,
    channel: ActivityChannel,
    options: { firstTime: boolean }
  ): Promise<boolean> {
    try {
      const listing = toListingDto(await this.findRow(member, id))
      if (
        !externalLookupDue(listing.openDataContext?.dpe, new Date(), {
          firstTime: options.firstTime,
        })
      ) {
        return false
      }
      const geocoderDown =
        needsAddressLookup(listing.location) &&
        (await this.relocate(member, listing, channel, { fresh: false }))
      await this.enrichment.enrich(member, id, {
        dpe: true,
        channel,
        geocoderDown,
      })
      return true
    } catch (error) {
      this.logger.warn(
        `Annonce ${id} non complétée : ${error instanceof Error ? error.message : String(error)}`
      )
      return false
    }
  }

  /**
   * Marque l'annonce comme vue par le membre (le drapeau « nouveau »
   * s'éteint pour lui seul, « ce qui a changé » repart de maintenant pour
   * cette fiche) ; ses notifications sur l'annonce passent lues.
   */
  async markSeen(member: Member, id: string): Promise<EvaluatedListing> {
    const row = await this.findRow(member, id)
    const now = new Date()
    await this.prisma.$transaction([
      this.prisma.listingView.upsert({
        where: { listingId_memberId: { listingId: id, memberId: member.id } },
        create: { listingId: id, memberId: member.id, seenAt: now },
        update: { seenAt: now },
      }),
      this.prisma.notification.updateMany({
        where: { recipientId: member.id, listingId: id, readAt: null },
        data: { readAt: now },
      }),
    ])
    // Lot 34 : la première ouverture d'une annonce à valider la complète.
    return this.completeRow(member, row)
  }

  /**
   * Lot 37 (ADR 0055) : le tri complète l'annonce affichée et la suivante
   * avant que le membre y arrive, sans dire qu'il les a vues.
   */
  async complete(member: Member, id: string): Promise<EvaluatedListing> {
    return this.completeRow(member, await this.findRow(member, id))
  }

  private async completeRow(
    member: Member,
    row: Pick<ListingRow, 'id' | 'status' | 'mergedIntoId'>
  ): Promise<EvaluatedListing> {
    if (!row.mergedIntoId) {
      const completed = await this.completeFound(member, row.id, 'web', {
        firstTime: row.status === 'to_validate',
      })
      if (completed) {
        return this.afterWrite(member, row.id, 'web', 'location', {
          quiet: true,
        })
      }
    }
    return this.get(member, row.id)
  }

  /** Baisse ou hausse constatée : nouveau prix affiché, ligne d'historique, journal. */
  async recordPriceChange(
    member: Member,
    id: string,
    input: PriceEventInput,
    channel: ActivityChannel = 'web'
  ): Promise<EvaluatedListing> {
    await assertListingOpen(this.prisma, member, id)
    const row = await this.findRow(member, id)
    const currentPrice = Number(row.price)
    if (
      input.expectedPrice !== undefined &&
      Math.abs(input.expectedPrice - currentPrice) > 0.005
    ) {
      throw new ConflictException(
        `Le prix attendu était ${input.expectedPrice} €, l'annonce est à ${currentPrice} €`
      )
    }
    if (Math.abs(input.newPrice - currentPrice) <= 0.005) {
      throw new BadRequestException(
        `Le prix est déjà de ${currentPrice} € : rien à enregistrer`
      )
    }
    const primary = primaryLink(row.links.map(linkStateOf))
    await this.prisma.$transaction(async tx => {
      await tx.listing.update({
        where: { id },
        data: {
          price: new Prisma.Decimal(input.newPrice),
          // Lot 18 : la provenance du prix suit l'écriture (un prix saisi à
          // la main n'est plus remplacé par le plus bas en ligne sans
          // proposition ; un prix lu sur le portail suit de nouveau les liens).
          fieldSources: {
            ...(toListingDto(row).fieldSources ?? {}),
            price: {
              source: input.source,
              recordedAt: new Date().toISOString(),
            },
          } as Prisma.InputJsonValue,
        },
      })
      if (primary && input.source !== 'user') {
        // Lu sur le portail : c'est le prix affiché du lien principal.
        await tx.listingLink.update({
          where: { id: primary.id },
          data: {
            price: new Prisma.Decimal(input.newPrice),
            priceAt: input.occurredAt ? new Date(input.occurredAt) : new Date(),
          },
        })
      }
      await tx.priceEvent.create({
        data: priceEventData(
          id,
          currentPrice,
          input.newPrice,
          input.source,
          input.occurredAt ? new Date(input.occurredAt) : undefined
        ),
      })
      await this.activity.record(
        {
          workspaceId: member.workspaceId,
          listingId: id,
          actorMemberId: member.id,
          channel,
          action: 'listing.price_changed',
          before: { price: currentPrice },
          after: { price: input.newPrice, source: input.source },
        },
        tx
      )
    })
    return this.afterWrite(
      member,
      id,
      channel,
      priceTrigger(currentPrice, input.newPrice)
    )
  }

  /**
   * Évalue sans rien enregistrer : une annonce enregistrée avec des champs
   * surchargés, ou une annonce hypothétique ; dans les deux cas avec un
   * scénario d'hypothèses facultatif.
   */
  async evaluate(
    member: Member,
    request: EvaluateRequest
  ): Promise<EvaluateResult> {
    let listing: HypotheticalListing
    if (request.listingId) {
      const row = await this.findRow(member, request.listingId)
      const stored = toListingDto(row)
      const overrides = request.overrides ?? request.listing ?? {}
      listing = HypotheticalListingSchema.parse({
        ...stripStored(stored),
        ...overrides,
        location: { ...stored.location, ...(overrides.location ?? {}) },
      })
    } else {
      listing = request.listing as HypotheticalListing
    }
    // Lot 19 : les hypothèses de l'espace, sans surcharge par annonce ; le
    // scénario éventuel (`assumptions`) les remplace champ par champ.
    const base = await this.assumptions.currentValues(member.workspaceId)
    const assumptions = mergeAssumptions(base, request.assumptions ?? null)
    return {
      listing,
      assumptions,
      evaluation: evaluateListing(listing, assumptions),
      persisted: false,
    }
  }

  /** Les garde-fous optimistes d'une écriture (mise à jour, vérification du lot 15). */
  checkGuards(before: ListingDto, guards: ListingUpdateGuards): void {
    if (
      guards.expectedUpdatedAt !== undefined &&
      Date.parse(guards.expectedUpdatedAt) !== Date.parse(before.updatedAt)
    ) {
      throw new ConflictException(
        `L'annonce a changé depuis ta lecture (modifiée le ${formatMoment(before.updatedAt)}) : relis-la avant de la modifier`
      )
    }
    if (
      guards.expectedPrice !== undefined &&
      Math.abs(guards.expectedPrice - before.price) > 0.005
    ) {
      throw new ConflictException(
        `Le prix attendu était ${guards.expectedPrice} €, l'annonce est à ${before.price} €`
      )
    }
  }

  /**
   * Lot 27 : une fiche fusionnée dans une autre n'est plus suivie ; elle ne
   * se modifie plus tant que la fusion n'est pas annulée.
   */
  assertNotMerged(row: {
    mergedIntoId: string | null
    mergedInto?: { title: string } | null
  }): void {
    if (row.mergedIntoId) {
      throw mergedListingConflict({
        id: row.mergedIntoId,
        title: row.mergedInto?.title ?? 'une autre fiche',
      })
    }
  }

  private async findRow(
    member: Member,
    id: string,
    db: Pick<Prisma.TransactionClient, 'listing'> = this.prisma
  ): Promise<ListingRow> {
    const row = await db.listing.findFirst({
      where: { id, workspaceId: member.workspaceId },
      include: listingInclude,
    })
    if (!row) throw new NotFoundException('Annonce introuvable')
    return row
  }

  /**
   * La forme « vue » d'une ligne : contrat, calculs, drapeaux pour le
   * membre, avis, tâches, prix. Lot 20 : seulement les avis que ce membre
   * peut voir (avis à l'aveugle), et leur confrontation.
   */
  evaluateRow(
    row: ListingRow,
    member: Member,
    base: Assumptions,
    opinions: OpinionWorkspaceContext,
    distanceMeters?: number
  ): EvaluatedListing {
    const listing = toListingDto(row)
    const view = opinionViewOf(row, member, opinions)
    return EvaluatedListingSchema.parse({
      listing,
      evaluation: evaluateListing(listing, base),
      distanceMeters: distanceMeters ?? null,
      isNewForMe: !listing.views.some(view => view.memberId === member.id),
      opinions: view.opinions,
      opinionSummary: view.summary,
      tasks: row.tasks.map(toTaskDto),
      priceEvents: ownPriceEvents(row.priceEvents),
      sourcePriceEvents: sourcePriceEvents(row.priceEvents),
      offers: row.offers.map(toOfferDto),
      criteriaMatches: toCriteriaMatchDtos(row),
      lastCheck: toLastCheck(row),
      republication: toRepublication(row),
      criteriaFit: toListingCriteriaFit(row),
      links: toListingLinkDtos(row.links),
      // Lot 27 : les autres agences, et les fusions des deux côtés.
      sellers: row.sellers.map(toListingSellerDto),
      mergedInto: toMergedInto(row),
      absorbed: row.mergesAsKept.map(toMergeRecord),
      duplicateQuestions: toDuplicateQuestions(row),
      // Lot 21 : la proposition en cours et les faits des lignes de l'étape.
      decision: row.decisionProposals[0]
        ? decisionViewOf(row.decisionProposals[0], member, {
            active: opinions.members,
            names: opinions.names,
          })
        : null,
      stage: toStageFacts(row, opinions.names),
      // Lot 34 : d'où vient une annonce trouvée, et si quelqu'un l'a gardée.
      neverKept: row.neverKept,
      discovery: toDiscovery(row),
    })
  }

  /**
   * Lot 18 : le lien principal suit une modification de l'annonce. Une URL
   * nouvelle remplace celle du lien principal (ou crée le premier lien),
   * refusée si elle est déjà sur une autre fiche ; une URL qui est déjà un
   * des liens de l'annonce ne crée rien. `source` et `externalId` modifiés
   * vont au lien principal. Un prix lu sur le portail (provenance autre que
   * « user ») devient le prix affiché du lien principal. Puis l'annonce
   * recopie son lien principal.
   */
  private async syncMainLink(
    tx: Prisma.TransactionClient,
    input: {
      listingId: string
      workspaceId: string
      primary: LinkState | null
      patch: ListingUpdate
      provenance: FieldSource
      origin: ListingLinkOrigin
      memberId: string
    }
  ): Promise<void> {
    const { patch, primary } = input
    const now = new Date()
    let touched = false
    if (patch.url !== undefined && patch.url !== null) {
      const normalizedUrl = linkKey(patch.url) as string
      const own = await assertLinkFree(
        tx,
        input.workspaceId,
        normalizedUrl,
        input.listingId
      )
      if (!own) {
        const portal = detectLinkPortal(
          patch.url,
          patch.source !== undefined
            ? portalOfListingSource(
                patch.source,
                patch.sourceLabel ?? null,
                null
              )
            : (primary?.portal ?? null)
        )
        if (primary) {
          await tx.listingLink.update({
            where: { id: primary.id },
            data: { url: patch.url.trim(), normalizedUrl, portal },
          })
        } else {
          await tx.listingLink.create({
            data: {
              workspaceId: input.workspaceId,
              listingId: input.listingId,
              portal,
              url: patch.url.trim(),
              normalizedUrl,
              externalId: patch.externalId ?? null,
              firstSeenAt: now,
              origin: input.origin,
              addedById: input.memberId,
            },
          })
        }
        touched = true
      }
    } else if (patch.source !== undefined && primary) {
      await tx.listingLink.update({
        where: { id: primary.id },
        data: {
          portal: portalOfListingSource(
            patch.source,
            patch.sourceLabel ?? null,
            primary.url
          ),
        },
      })
      touched = true
    }
    if (patch.externalId !== undefined && primary) {
      await tx.listingLink.update({
        where: { id: primary.id },
        data: { externalId: patch.externalId },
      })
      touched = true
    }
    if (patch.price !== undefined && input.provenance !== 'user' && primary) {
      await tx.listingLink.update({
        where: { id: primary.id },
        data: { price: new Prisma.Decimal(patch.price), priceAt: now },
      })
    }
    if (touched) await syncPrimaryLink(tx, input.listingId)
  }

  /** Les statuts d'un critère de l'espace (404 s'il n'en est pas). */
  private async criteriaStatuses(
    workspaceId: string,
    criteriaId: string
  ): Promise<CriteriaFilters['statuses']> {
    const criteria = await this.prisma.searchCriteria.findFirst({
      where: { id: criteriaId, workspaceId },
      select: { filters: true },
    })
    if (!criteria) {
      throw new NotFoundException('Critère de recherche introuvable')
    }
    return criteriaFiltersOf(criteria.filters).statuses
  }

  /**
   * L'annonce vue après une écriture, avec son adéquation aux critères
   * recalculée (lot 14) : les critères dans lesquels elle entre, dont elle
   * sort ou dont le niveau change (enregistrés, journalisés, une entrée
   * alerte). Public pour les écritures faites hors de ce service (DPE retenu
   * ou appliqué par l'enrichissement).
   */
  /**
   * ADR 0040 : à côté d'un point saisi, l'adresse de l'annonce est géocodée
   * pour ce que seul le géocodeur rend, sans bouger le repère. Null sans point
   * ni adresse ni commune.
   */
  private async addressForManualPoint(
    location: ListingLocationInput
  ): Promise<ReturnType<typeof addressFieldsForManualPoint> | null> {
    const hasAddress =
      Boolean(location.addressRaw?.trim()) || Boolean(location.commune?.trim())
    if (!location.point || !hasAddress) return null
    const located = await this.geocoding.locate({
      addressRaw: location.addressRaw,
      commune: location.commune,
      district: location.district,
    })
    return addressFieldsForManualPoint(location, located)
  }

  async afterWrite(
    member: Member,
    id: string,
    channel: ActivityChannel,
    trigger: CriteriaFitTrigger = 'updated',
    options: { quiet?: boolean; duplicates?: boolean | 'add' } = {}
  ): Promise<EvaluatedListing> {
    // Lot 35 (ADR 0053) : les faits ont changé, les doublons aussi peut-être.
    if (options.duplicates ?? trigger !== 'status') {
      await this.duplicates.refreshQuestions(
        member,
        id,
        trigger === 'created' ? channel : 'system',
        { addOnly: options.duplicates === 'add' }
      )
    }
    const criteriaChanges = await this.criteriaMatches.refreshForListing(
      member,
      id,
      channel,
      trigger,
      options
    )
    const item = await this.get(member, id)
    return { ...item, criteriaChanges }
  }

  /**
   * Relance le géocodage d'une annonce (sans le cache : le géocodeur était
   * peut-être en panne, ou l'adresse n'avait donné que la commune), puis les
   * enrichissements. Refus si l'annonce n'a ni adresse ni commune.
   */
  async regeocode(
    member: Member,
    id: string,
    channel: ActivityChannel = 'web'
  ): Promise<EvaluatedListing> {
    await assertListingOpen(this.prisma, member, id)
    const row = await this.findRow(member, id)
    const before = toListingDto(row)
    if (
      !before.location.addressRaw?.trim() &&
      !before.location.commune?.trim()
    ) {
      throw new BadRequestException(
        "L'annonce n'a ni adresse ni commune à géocoder"
      )
    }
    const unavailable = await this.relocate(member, before, channel, {
      fresh: true,
    })
    const known = before.openDataContext?.dpe
    await this.enrichment.enrich(member, id, {
      dpe: true,
      channel,
      // Rien n'a bougé : la dernière réponse de l'ADEME vaut toujours.
      geocoderDown: unavailable && (!known || known.status === 'unavailable'),
    })
    return this.afterWrite(member, id, channel, 'location')
  }

  /**
   * Géocode de nouveau l'annonce et enregistre son repère, s'il est trouvé et
   * pas moins précis que l'actuel. Vrai si le géocodeur n'a pas répondu.
   */
  private async relocate(
    member: Member,
    before: ListingDto,
    channel: ActivityChannel,
    options: { fresh: boolean }
  ): Promise<boolean> {
    const id = before.id
    const { located, unavailable } = await this.geocoding.locateOrTell(
      before.location,
      { fresh: options.fresh }
    )
    if (
      located &&
      (options.fresh
        ? !lessPrecisePlacement(before.location, located)
        : completionReplaces(before.location, located))
    ) {
      const applied = applyLocated(before.location, located)
      const fieldSources = withOpenDataProvenance(
        before.fieldSources,
        applied.keys
      )
      await this.prisma.$transaction(async tx => {
        await tx.listing.update({
          where: { id },
          data: {
            ...locationData(applied.location),
            locationPlacement: placementJson(applied.placement),
            fieldSources: fieldSources as Prisma.InputJsonValue,
          },
        })
        await this.activity.record(
          {
            workspaceId: member.workspaceId,
            listingId: id,
            actorMemberId: member.id,
            channel,
            action: 'listing.geocoded',
            before: {
              point: before.location.point,
              precision: before.location.precision,
            },
            after: {
              point: located.point,
              precision: located.precision,
              addressNormalized: located.addressNormalized,
              banId: located.banId,
              placement: placementDigest(located.placement),
            },
          },
          tx
        )
      })
      await this.geo.setListingPoint(
        id,
        located.point,
        located.precision,
        applied.area
      )
    }
    return unavailable
  }
}

/** Vrai si le patch change l'adresse ou la commune (ce qui relance le géocodage). */
/**
 * La provenance des sorties du géocodeur à côté d'un point saisi : `open_data`
 * pour celles qu'il a rendues, aucune pour celles restées vides.
 */
function withManualPointProvenance(
  fieldSources: FieldProvenanceMap,
  keys: readonly string[]
): FieldProvenanceMap {
  const result = withOpenDataProvenance(fieldSources, keys)
  for (const key of CONNECTOR_IGNORED_LOCATION_KEYS) {
    if (!keys.includes(key)) delete result[key]
  }
  return result
}

function addressChanged(
  before: ListingLocationInput,
  patch: Partial<ListingLocationInput>
): boolean {
  const changed = (key: 'addressRaw' | 'commune'): boolean =>
    patch[key] !== undefined &&
    (patch[key] ?? '').trim().toLowerCase() !==
      (before[key] ?? '').trim().toLowerCase()
  return changed('addressRaw') || changed('commune')
}

/** Une annonce enregistrée réduite aux champs d'une annonce hypothétique. */
function stripStored(listing: ListingDto): Record<string, unknown> {
  const {
    id: _id,
    workspaceId: _workspaceId,
    createdById: _createdById,
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    views: _views,
    status: _status,
    discardReason: _discardReason,
    discardedAt: _discardedAt,
    fieldSources: _fieldSources,
    ...rest
  } = listing
  return rest
}

function pick(source: ListingDto, keys: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const key of keys) {
    if (key in source)
      out[key] = (source as unknown as Record<string, unknown>)[key]
  }
  return out
}

/** Note moyenne des avis notés (0 = pas de note) ; NaN sans avis noté. */
export function averageRating(item: EvaluatedListing): number {
  const rated = item.opinions.filter(o => o.rating > 0)
  if (rated.length === 0) return Number.NaN
  return rated.reduce((sum, o) => sum + o.rating, 0) / rated.length
}

/** Ce qui se calcule (`domain`) : un chiffre inconnu est NaN, en fin de liste. */
const known = (item: EvaluatedListing) => knownMetrics(item.evaluation.metrics)

const SORT_KEYS = {
  score: (item: EvaluatedListing) => known(item).score,
  grossYield: (item: EvaluatedListing) => known(item).grossYield,
  netYield: (item: EvaluatedListing) => known(item).netYield,
  effort: (item: EvaluatedListing) => known(item).effort,
  pricePerM2: (item: EvaluatedListing) => known(item).pricePerM2,
  price: (item: EvaluatedListing) => known(item).price,
  surface: (item: EvaluatedListing) => item.listing.surface ?? Number.NaN,
  rentalRank: (item: EvaluatedListing) => item.evaluation.rental.rank,
  opinion: averageRating,
  createdAt: (item: EvaluatedListing) => Date.parse(item.listing.createdAt),
  discount: (item: EvaluatedListing) =>
    item.evaluation.targetPrice.discount ?? Number.NaN,
  // Lot 15 : dernière vérification, à défaut date d'ajout (croissant = la plus ancienne d'abord).
  lastCheckedAt: (item: EvaluatedListing) =>
    Date.parse(checkReference(item.listing)),
  // Lot 20 : note commune et plus gros désaccord ; en attente en fin de liste.
  commonScore: (item: EvaluatedListing) =>
    item.opinionSummary?.commonScore ?? Number.NaN,
  disagreement: (item: EvaluatedListing) =>
    item.opinionSummary?.maxGap ?? Number.NaN,
} as const

export function comparator(
  filters: Pick<ListingFilters, 'sort' | 'order'>
): (a: EvaluatedListing, b: EvaluatedListing) => number {
  const key = SORT_KEYS[filters.sort]
  const direction = filters.order === 'asc' ? 1 : -1
  return (a, b) => {
    const va = key(a)
    const vb = key(b)
    // NaN (surface ou coût nul, pas d'avis) va toujours en fin de liste.
    if (Number.isNaN(va) && Number.isNaN(vb)) return 0
    if (Number.isNaN(va)) return 1
    if (Number.isNaN(vb)) return -1
    return (va - vb) * direction
  }
}
