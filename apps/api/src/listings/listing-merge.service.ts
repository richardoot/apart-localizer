import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { z } from 'zod'
import {
  EMPTY_MERGE_COUNTS,
  MERGE_LOCATION_CHOICE,
  MERGE_PRICE_CHOICE,
  SellerTypeSchema,
} from '@apart/contracts'
import type {
  ActivityChannel,
  DuplicateDistinctPair,
  DuplicatesDistinctResult,
  EvaluatedListing,
  Listing as ListingDto,
  ListingMergeCounts,
  ListingMergeGroupInput,
  ListingMergeGroupResult,
  ListingMergeInput,
  ListingMergePreview,
  ListingMergeResult,
  ListingMergeSide,
  ListingMergesUndoResult,
  Provenance,
} from '@apart/contracts'
import {
  MERGE_FILL_FIELDS,
  MERGE_LOCATION_TEXTS,
  fichePriceDecision,
  isEmptySeller,
  effectiveOpinionCriteria,
  mergeContactPlan,
  mergeFieldPlan,
  mergeFilledFields,
  mergeLocationPlan,
  mergeTargetRentFill,
  mergeLeftBehindLines,
  mergeMoveLines,
  mergePriceDecision,
  mergePriceText,
  mergeRefusal,
  mergeSellersPlan,
  mergeSummaryText,
  mergeUndoOrderRefusal,
  mergeUndoRefusal,
  distinctPairsText,
  duplicatePairOf,
  mergedDiscardReason,
  mergedGroupText,
  mergedFieldSources,
  mergedNotes,
  mergedOpinionText,
  mergedRenovation,
  mergedRentalPlan,
  mergedSellerLines,
  normalizeSeller,
  priceTrigger,
  suggestKeep,
  tasksToMove,
  withoutMergedNotes,
  enrichmentNeeds,
} from '@apart/domain'
import type {
  FichePriceDecision,
  MergeContact,
  MergeFieldValues,
  MergeListingFacts,
  MergedDetails,
} from '@apart/domain'
import { ActivityService } from '../activity/activity.service'
import { closeOpenDecisionsAsStale } from '../decisions/decision-context'
import { GeoService, ListingPlaceSchema } from '../geo/geo.service'
import { Prisma } from '../generated/prisma'
import type { Member } from '../generated/prisma'
import { PrismaService } from '../prisma/prisma.service'
import { ListingEnrichmentService, TARGET_RENT_KEY } from './enrichment.service'
import {
  createListingSeller,
  priceEventData,
  sellerData,
  syncPrimaryLink,
  withListingProvenance,
} from './link-writes'
import type { Tx } from './link-writes'
import { linkStatesOf } from './listing-checks.service'
import { toMergeRecord } from './listing.mapper'
import { sellersOf } from './listing-sellers.service'
import { ListingsService } from './listings.service'
import type { ListingReadContext } from './listings.service'
import { mergedListingConflict } from './merged-guard'
import { purgeExpiredMerges } from './merge-purge'

const ids = z.array(z.string()).default([])
const texts = z.record(z.string(), z.string().nullable()).default({})
/** Des colonnes de la gardée, avant et après la fusion. */
const changesSchema = z
  .record(z.string(), z.object({ before: z.unknown(), after: z.unknown() }))
  .default({})

/** Une question « même bien ? » telle qu'elle était, pour la remettre. */
const MovedPairSchema = z.object({
  verdict: z.enum(['pending', 'distinct']),
  askedById: z.string().nullable(),
  askedChannel: z.enum(['web', 'mcp', 'import', 'system']),
  decidedById: z.string().nullable(),
  decidedAt: z.string().nullable(),
  createdAt: z.string(),
})

/**
 * Ce qu'une fusion a fait passer de la fiche absorbée à la fiche gardée,
 * gardé dans `listing_merges.moved` pour l'annuler.
 */
const MergeMovedSchema = z.object({
  linkIds: ids,
  checkIds: ids,
  /** Les autres agences créées sur la fiche gardée. */
  sellerIds: ids,
  /** L'agence principale donnée à la fiche gardée, ou complétée. */
  principalSeller: z
    .object({
      sellerType: z.string(),
      sellerName: z.string().nullable(),
      sellerReference: z.string().nullable(),
    })
    .nullable()
    .default(null),
  /** Ce qu'elle était avant d'être complétée ; null : la gardée n'en avait pas. */
  principalBefore: z
    .object({
      sellerType: SellerTypeSchema,
      sellerName: z.string().nullable(),
      sellerReference: z.string().nullable(),
    })
    .nullable()
    .default(null),
  visitIds: ids,
  offerIds: ids,
  opinionIds: ids,
  taskIds: ids,
  agencyRequestIds: ids,
  contact: z.boolean().default(false),
  renovation: z.boolean().default(false),
  rentalPlan: z.boolean().default(false),
  /** ADR 0046 : le loyer visé de l'absorbée posé sur la phase 2 de la gardée. */
  targetRent: z.number().nullable().default(null),
  draftIds: ids,
  explorationLineIds: ids,
  /** Les champs vides de la fiche gardée, avec la valeur reçue. */
  fields: z.record(z.string(), z.unknown()).default({}),
  notesAppended: z.string().nullable().default(null),
  // Lot 36 (ADR 0054) : ce qui se perdait jusque-là.
  /** Les changements de prix ; `stamped` = ceux qui étaient les siens propres. */
  priceEventIds: ids,
  stampedPriceEventIds: ids,
  scenarioIds: ids,
  comparableIds: ids,
  /** Champs de la gardée remplacés (photos réunies, valeur choisie). */
  replaced: changesSchema,
  /** La provenance qu'avaient ces champs, et ceux du lieu repris. */
  sourcesBefore: z.record(z.string(), z.unknown()).default({}),
  location: z
    .object({
      take: z.boolean(),
      before: texts,
      after: texts,
      placement: z.unknown().default(null),
      /** Le repère reçu (`placeMark`). */
      mark: z.string().nullable().default(null),
      /** Le repère de la gardée, si celui de l'absorbée l'a remplacé. */
      place: ListingPlaceSchema.nullable().default(null),
    })
    .nullable()
    .default(null),
  /**
   * Le prix de la gardée avant et après la fusion (le même s'il n'a pas
   * changé), sa provenance d'avant et le changement écrit à l'historique.
   */
  price: z
    .object({
      before: z.number(),
      after: z.number(),
      source: z.unknown().default(null),
      eventId: z.string().nullable().default(null),
    })
    .nullable()
    .default(null),
  /** Les champs du contact complétés : leurs noms, jamais leur valeur. */
  contactFields: ids,
  /** Les avis recopiés dans celui que leur auteur a sur la gardée. */
  opinionNotes: z
    .array(z.object({ id: z.string(), appended: z.string() }))
    .default([]),
  /** Travaux et phase 2 des deux fiches : colonnes complétées, notes recopiées. */
  renovationChanges: changesSchema,
  renovationNotes: z.string().nullable().default(null),
  renovationItemIds: ids,
  rentalPlanChanges: changesSchema,
  rentalPlanNotes: z.string().nullable().default(null),
  /** La question entre les deux fiches, et celles reprises avec d'autres. */
  ownPair: MovedPairSchema.nullable().default(null),
  pairsCreated: z
    .array(z.object({ id: z.string(), verdict: z.string() }))
    .default([]),
  pairsDecided: ids,
  absorbedBefore: z
    .object({
      status: z.string(),
      discardReason: z.string().nullable(),
      discardedAt: z.string().nullable(),
    })
    .nullable()
    .default(null),
  /** Lot 34 : la trace de découverte de l'absorbée, avant d'être reconnue. */
  absorbedTrace: z
    .object({
      status: z.enum(['pending', 'accepted', 'dismissed', 'merged']),
      decidedAt: z.string().nullable(),
      decidedById: z.string().nullable(),
    })
    .nullable()
    .default(null),
})
type MergeMoved = z.infer<typeof MergeMovedSchema>
type PairMoves = Pick<MergeMoved, 'ownPair' | 'pairsCreated' | 'pairsDecided'>

/** Les provenances qui vont avec l'adresse et le repère. */
const LOCATION_SOURCE_KEYS = [
  'location',
  'addressRaw',
  'commune',
  'district',
] as const

/** Une fusion de dix fiches tient largement dans ces délais. */
const MERGE_TRANSACTION = { maxWait: 10_000, timeout: 30_000 } as const

/** Ce qu'une fusion, ou son annulation, vient d'écrire. */
interface MergeStep {
  mergeId: string
  keptId: string
  keptTitle: string
  absorbedId: string
  absorbedTitle: string
  price: FichePriceDecision
  priceText: string | null
  /** Les champs de la fiche gardée qui ont changé (recalculs). */
  changed: string[]
  locationChanged: boolean
  summary: string
}

/** Les choix du membre pour une fiche absorbée. */
interface MergeChoice {
  fields: ReadonlySet<string>
  /** Vrai : prendre son lieu ; faux : garder l'autre ; absent : la règle. */
  location?: boolean
  /** Vrai : prendre son prix ; faux : garder l'autre ; absent : la règle. */
  price?: boolean
}

const MERGE_INCLUDE = {
  kept: { select: { title: true } },
  absorbed: { select: { title: true } },
} as const

/** Ce que la fusion ferait : les deux fiches, ce qui passe de l'une à l'autre, ce qui reste. */
interface MergePlan {
  keep: EvaluatedListing
  absorb: EvaluatedListing
  refusal: string | null
  facts: { keep: MergeListingFacts; absorb: MergeListingFacts }
  fieldPlan: ReturnType<typeof mergeFieldPlan>
  rentFill: ReturnType<typeof mergeTargetRentFill>
  sellersPlan: ReturnType<typeof mergeSellersPlan>
  notes: ReturnType<typeof mergedNotes>
  location: ReturnType<typeof mergeLocationPlan>
  moved: Omit<
    MergeMoved,
    | 'sellerIds'
    | 'absorbedBefore'
    | 'absorbedTrace'
    | 'location'
    | 'price'
    | 'renovationItemIds'
    | keyof PairMoves
  >
  counts: ListingMergeCounts
  /** L'agence dont vient le contact repris entier, si ce n'est pas la gardée. */
  contactAgency: string | null
  opinionTexts: { id: string; text: string }[]
  renovation: ReturnType<typeof mergedRenovation>
  rentalPlan: ReturnType<typeof mergedRentalPlan>
  left: {
    opinionsCopied: number
    opinionsDropped: number
    contactLeft: boolean
    tasksKept: number
  }
}

/** Le prix après la fusion, et la phrase qui le dit. */
function priceOf(
  { keep, absorb }: Pick<MergePlan, 'keep' | 'absorb'>,
  take?: boolean
): { decision: FichePriceDecision; text: string | null } {
  const side = (item: EvaluatedListing) => ({
    id: item.listing.id,
    price: item.listing.price,
    priceSource: item.listing.fieldSources.price?.source ?? null,
    links: linkStatesOf(item),
  })
  const decision = mergePriceDecision(side(keep), side(absorb), take)
  return {
    decision,
    text: mergePriceText(
      keep.listing.price,
      decision.kind === 'apply' ? decision.to : keep.listing.price,
      [absorb.listing.price]
    ),
  }
}

/**
 * Lot 27 (ADR 0037) : fusionner deux fiches du même bien. La fiche gardée
 * reçoit les liens (avec leurs vérifications), les agences et leurs
 * références, les visites, offres, avis, tâches et questions aux agences de
 * la fiche absorbée ; ses champs vides sont complétés ; son prix suit ses
 * liens (lot 18). La fiche absorbée est écartée comme doublon, liée à la
 * fiche gardée, cachée des listes, puis supprimée après sept jours (lot 30,
 * `purgeExpiredMerges`). Tout est écrit dans une transaction, journalisé des
 * deux côtés, et s'annule pendant ces sept jours (`undo`) : ce qui était
 * venu repart, la fiche absorbée retrouve son statut. Par un membre dans
 * l'application, ou par Claude après son accord ; l'annulation, dans
 * l'application seulement.
 */
@Injectable()
export class ListingMergeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
    private readonly listings: ListingsService,
    private readonly enrichment: ListingEnrichmentService,
    private readonly geo: GeoService
  ) {}

  /** L'aperçu : ce que la fusion ferait, sans rien écrire. */
  async preview(
    member: Member,
    keepId: string,
    absorbId: string
  ): Promise<ListingMergePreview> {
    const plan = await this.plan(
      this.prisma,
      member,
      await this.listings.readContext(member),
      keepId,
      absorbId
    )
    const suggestion = suggestKeep(plan.facts.keep, plan.facts.absorb)
    const price = priceOf(plan)
    const { principal, others } = sellersOf(plan.keep)
    return {
      keep: sideOf(plan.keep, plan.facts.keep),
      absorb: sideOf(plan.absorb, plan.facts.absorb),
      suggestedKeepId: suggestion.id,
      suggestionReason: suggestion.reason,
      moves: mergeMoveLines(plan.counts),
      fills: plan.rentFill
        ? [...plan.fieldPlan.fills, plan.rentFill.line]
        : plan.fieldPlan.fills,
      differences: [
        ...plan.fieldPlan.differences,
        ...(plan.rentalPlan?.differences ?? []),
      ],
      sellers: mergedSellerLines({
        keep: principal,
        keepOthers: others,
        plan: plan.sellersPlan,
      }),
      location: plan.location.text,
      price:
        price.text === null
          ? null
          : {
              kept: plan.keep.listing.price,
              other: plan.absorb.listing.price,
              takeOther: price.decision.kind === 'apply',
              text: price.text,
            },
      leftBehind: mergeLeftBehindLines({
        ...plan.left,
        sellersDropped: plan.sellersPlan.dropped,
        photosDropped: plan.fieldPlan.photos.dropped,
      }),
      refusal: plan.refusal,
    }
  }

  /** Fusionne la fiche `input.absorbedId` dans la fiche `keepId`. */
  async merge(
    member: Member,
    keepId: string,
    input: ListingMergeInput,
    channel: ActivityChannel = 'web'
  ): Promise<ListingMergeResult> {
    // Lot 30 : les fiches absorbées depuis plus de sept jours partent d'abord.
    await purgeExpiredMerges(this.prisma, member.workspaceId)
    const context = await this.listings.readContext(member)
    const step = await this.prisma.$transaction(async tx => {
      await this.lock(tx, member, [keepId, input.absorbedId])
      return this.mergeOne(tx, member, context, keepId, input.absorbedId, {
        channel,
        now: new Date(),
        choice: {
          fields: new Set(),
          ...(input.takePrice === undefined ? {} : { price: input.takePrice }),
        },
        expectedKeep: input.expectedUpdatedAt,
        expectedAbsorbed: input.expectedAbsorbedUpdatedAt,
      })
    }, MERGE_TRANSACTION)
    const listing = await this.afterMerge(member, [step], channel)
    const [merge] = await this.records([step.mergeId])
    return {
      merge: merge as ListingMergeResult['merge'],
      listing,
      summary: step.summary,
      priceText: step.priceText,
    }
  }

  /**
   * Lot 36 (ADR 0054) : toutes les fiches d'un groupe absorbées par `keepId`,
   * l'une après l'autre dans une seule transaction : tout passe ou rien.
   * Idempotent : une fiche déjà fusionnée dans la gardée est laissée telle
   * quelle, sa fusion est rendue avec les autres.
   */
  async mergeGroup(
    member: Member,
    keepId: string,
    input: ListingMergeGroupInput,
    channel: ActivityChannel = 'web'
  ): Promise<ListingMergeGroupResult> {
    const absorbedIds = [...new Set(input.absorbedIds)]
    const inside = new Set([keepId, ...absorbedIds])
    if (absorbedIds.includes(keepId)) {
      throw new BadRequestException(
        'Une fiche ne se fusionne pas avec elle-même.'
      )
    }
    if (Object.values(input.choices).some(id => !inside.has(id))) {
      throw new BadRequestException(
        'Une valeur choisie vient d’une fiche qui n’est pas dans le groupe.'
      )
    }
    await purgeExpiredMerges(this.prisma, member.workspaceId)
    const context = await this.listings.readContext(member)
    const started = Date.now()
    const { steps, already } = await this.prisma.$transaction(async tx => {
      const rows = await this.lock(tx, member, [...inside])
      const done = new Set(
        rows.filter(row => row.mergedIntoId === keepId).map(row => row.id)
      )
      const written: MergeStep[] = []
      for (const absorbedId of absorbedIds.filter(id => !done.has(id))) {
        const chosen = Object.entries(input.choices)
        const location = input.choices[MERGE_LOCATION_CHOICE]
        const priced = input.choices[MERGE_PRICE_CHOICE]
        written.push(
          await this.mergeOne(tx, member, context, keepId, absorbedId, {
            channel,
            // Une milliseconde d'écart : l'annulation défait dans l'ordre inverse.
            now: new Date(started + written.length),
            choice: {
              fields: new Set(
                chosen.filter(([, id]) => id === absorbedId).map(([f]) => f)
              ),
              ...(location === undefined
                ? {}
                : { location: location === absorbedId }),
              ...(priced === undefined ? {} : { price: priced === absorbedId }),
            },
            // La fiche gardée change à chaque pas : son garde-fou ne vaut
            // que pour le premier.
            expectedKeep:
              written.length === 0 && done.size === 0
                ? input.expected[keepId]
                : undefined,
            expectedAbsorbed: input.expected[absorbedId],
          })
        )
      }
      return { steps: written, already: done }
    }, MERGE_TRANSACTION)
    const listing = steps.length
      ? await this.afterMerge(member, steps, channel)
      : await this.listings.get(member, keepId)
    const previous = listing.absorbed
      .filter(merge => already.has(merge.absorbedId))
      .map(merge => merge.id)
    return {
      merges: await this.records([
        ...previous,
        ...steps.map(step => step.mergeId),
      ]),
      listing,
      summary: mergedGroupText(listing.listing.title, absorbedIds.length),
    }
  }

  /** Réserve les fiches le temps de la transaction : deux fusions ne se croisent pas. */
  private async lock(
    tx: Tx,
    member: Member,
    listingIds: readonly string[]
  ): Promise<{ id: string; mergedIntoId: string | null }[]> {
    const wanted = [...new Set(listingIds)]
    await tx.$queryRaw`
      SELECT "id" FROM "app"."listings"
      WHERE "id" = ANY(${wanted}) AND "workspace_id" = ${member.workspaceId}
      ORDER BY "id" FOR UPDATE`
    const rows = await tx.listing.findMany({
      where: { id: { in: wanted }, workspaceId: member.workspaceId },
      select: { id: true, mergedIntoId: true },
    })
    if (rows.length < wanted.length) {
      throw new NotFoundException('Annonce introuvable')
    }
    return rows
  }

  /** Une fiche absorbée par une autre, dans la transaction en cours. */
  private async mergeOne(
    tx: Tx,
    member: Member,
    context: ListingReadContext,
    keepId: string,
    absorbedId: string,
    options: {
      channel: ActivityChannel
      now: Date
      choice: MergeChoice
      expectedKeep: string | undefined
      expectedAbsorbed: string | undefined
    }
  ): Promise<MergeStep> {
    const { channel, now } = options
    const plan = await this.plan(
      tx,
      member,
      context,
      keepId,
      absorbedId,
      options.choice
    )
    if (plan.refusal) throw new ConflictException(plan.refusal)
    if (options.expectedKeep !== undefined) {
      this.listings.checkGuards(plan.keep.listing, {
        expectedUpdatedAt: options.expectedKeep,
      })
    }
    if (options.expectedAbsorbed !== undefined) {
      this.listings.checkGuards(plan.absorb.listing, {
        expectedUpdatedAt: options.expectedAbsorbed,
      })
    }
    const keep = plan.keep.listing
    const absorb = plan.absorb.listing
    const { decision: price, text: priceText } = priceOf(
      plan,
      options.choice.price
    )
    const filled = Object.keys(plan.fieldPlan.values)
    const taken = plan.fieldPlan.taken.map(line => line.field)
    const summary = mergeSummaryText(absorb.title, plan.counts)

    // La fiche absorbée est réservée d'abord : deux fusions ne se croisent pas.
    const claimed = await tx.listing.updateMany({
      where: { id: absorb.id, mergedIntoId: null },
      data: {
        mergedIntoId: keep.id,
        mergedAt: now,
        status: 'discarded',
        discardReason: mergedDiscardReason(keep.title),
        discardedAt: now,
      },
    })
    if (claimed.count === 0) {
      throw new ConflictException(
        `« ${absorb.title} » vient d’être fusionnée dans une autre fiche.`
      )
    }
    const trace = await tx.listingDraft.findFirst({
      where: { id: absorb.id, listingId: absorb.id },
      select: { status: true, decidedAt: true, decidedById: true },
    })
    const { sellerIds, renovationItemIds } = await this.moveIn(tx, member, plan)
    await this.stampLinkSellers(tx, plan.keep)
    await this.stampLinkSellers(tx, plan.absorb)
    const pairs = await this.movePairs(tx, member, keep.id, absorb.id)
    const place = await this.moveLocation(tx, plan)
    const source = await tx.listing.findUniqueOrThrow({
      where: { id: absorb.id },
    })
    const values: Prisma.ListingUncheckedUpdateInput = {}
    for (const field of [...filled, ...taken]) {
      Object.assign(values, {
        [field]: (source as unknown as Record<string, unknown>)[field],
      })
    }
    const photos = plan.fieldPlan.replaced.portalPhotos
    if (photos) values.portalPhotos = photos.after as Prisma.InputJsonValue
    const { principal } = sellersOf(plan.keep)
    const sellerKeys = plan.sellersPlan.principal
      ? changedSellerKeys(
          plan.moved.principalBefore,
          plan.sellersPlan.principal
        )
      : []
    let fieldSources = mergedFieldSources(
      keep.fieldSources,
      absorb.fieldSources,
      [
        ...filled,
        ...taken,
        ...sellerKeys,
        ...(plan.location.take ? LOCATION_SOURCE_KEYS : []),
      ]
    )
    if (plan.rentFill) {
      await tx.rentalPlan.update({
        where: { listingId: keep.id },
        data: { targetRent: new Prisma.Decimal(plan.rentFill.targetRent) },
      })
      fieldSources = {
        ...fieldSources,
        [TARGET_RENT_KEY]: absorb.fieldSources[TARGET_RENT_KEY] ??
          absorb.fieldSources.rentalPlan ?? {
            source: 'user',
            recordedAt: now.toISOString(),
          },
      }
    }
    if (price.kind === 'apply') {
      // Le prix de l'absorbée vient avec sa provenance ; suivre un lien, c'est
      // l'avoir lu dans l'annonce.
      const taken =
        price.to === absorb.price ? absorb.fieldSources.price : undefined
      fieldSources = taken
        ? { ...fieldSources, price: taken }
        : withListingProvenance(fieldSources, ['price'], now)
    }
    await tx.listing.update({
      where: { id: keep.id },
      data: {
        ...values,
        ...(plan.sellersPlan.principal
          ? sellerData(principal, plan.sellersPlan.principal)
          : {}),
        ...(plan.notes ? { notes: plan.notes.notes } : {}),
        ...(price.kind === 'apply'
          ? { price: new Prisma.Decimal(price.to) }
          : {}),
        fieldSources: fieldSources as Prisma.InputJsonValue,
        updatedAt: now,
      },
    })
    const priceEvent =
      price.kind === 'apply'
        ? await tx.priceEvent.create({
            data: priceEventData(keep.id, price.from, price.to, 'listing', now),
            select: { id: true },
          })
        : null
    await syncPrimaryLink(tx, keep.id)
    await syncPrimaryLink(tx, absorb.id)
    // Une proposition en cours sur le doublon n'a plus d'objet.
    await closeOpenDecisionsAsStale(tx, this.activity, {
      workspaceId: member.workspaceId,
      target: { listingId: absorb.id },
      actorMemberId: member.id,
      channel,
      why: `l’annonce a été fusionnée dans « ${keep.title} »`,
    })
    const moved: MergeMoved = {
      ...plan.moved,
      ...pairs,
      location: place,
      sellerIds,
      renovationItemIds,
      price: {
        before: keep.price,
        after: price.kind === 'apply' ? price.to : keep.price,
        source: keep.fieldSources.price ?? null,
        eventId: priceEvent?.id ?? null,
      },
      absorbedBefore: {
        status: absorb.status,
        discardReason: absorb.discardReason,
        discardedAt: absorb.discardedAt,
      },
      absorbedTrace: trace && {
        status: trace.status,
        decidedAt: trace.decidedAt?.toISOString() ?? null,
        decidedById: trace.decidedById,
      },
    }
    const merge = await tx.listingMerge.create({
      data: {
        workspaceId: member.workspaceId,
        keptId: keep.id,
        absorbedId: absorb.id,
        mergedById: member.id,
        channel,
        mergedAt: now,
        summary,
        counts: plan.counts as unknown as Prisma.InputJsonValue,
        moved: moved as unknown as Prisma.InputJsonValue,
      },
      select: { id: true },
    })
    const changedFacts = taken.filter(field => field !== 'description')
    const factsOfSide = (side: ListingDto, amount: number | null) => ({
      ...Object.fromEntries(
        changedFacts.map(field => [
          field,
          (side as unknown as Record<string, unknown>)[field],
        ])
      ),
      ...(amount === null ? {} : { price: amount }),
    })
    const hasFacts = price.kind === 'apply' || changedFacts.length > 0
    const factsBefore = hasFacts
      ? { facts: factsOfSide(keep, price.kind === 'apply' ? price.from : null) }
      : null
    const factsAfter = hasFacts
      ? factsOfSide(absorb, price.kind === 'apply' ? price.to : null)
      : null
    await this.activity.record(
      {
        workspaceId: member.workspaceId,
        listingId: keep.id,
        actorMemberId: member.id,
        channel,
        action: 'listing.merged',
        before: factsBefore,
        after: {
          mergeId: merge.id,
          absorbedId: absorb.id,
          absorbedTitle: absorb.title,
          summary,
          counts: plan.counts,
          // Lot 36 : ce que l'autre fiche disait et qui n'est pas retenu.
          notRetained: notRetainedLines(plan),
          ...(factsAfter ? { facts: factsAfter } : {}),
        },
      },
      tx
    )
    await this.activity.record(
      {
        workspaceId: member.workspaceId,
        listingId: absorb.id,
        actorMemberId: member.id,
        channel,
        action: 'listing.absorbed',
        before: { status: absorb.status },
        after: { mergeId: merge.id, keptId: keep.id, keptTitle: keep.title },
      },
      tx
    )
    return {
      mergeId: merge.id,
      keptId: keep.id,
      keptTitle: keep.title,
      absorbedId: absorb.id,
      absorbedTitle: absorb.title,
      price,
      priceText,
      changed: [
        ...filled,
        ...taken,
        ...(plan.moved.rentalPlan || plan.rentFill || plan.rentalPlan
          ? ['rentalPlan']
          : []),
      ],
      locationChanged: plan.location.take,
      summary,
    }
  }

  /**
   * Annule une fusion : ce qui était venu de la fiche absorbée y retourne
   * (ce qui a été ajouté depuis sur la fiche gardée y reste), les champs
   * complétés qui n'ont pas été retouchés se vident, la fiche absorbée
   * retrouve son statut et sa place dans les listes.
   */
  async undo(member: Member, mergeId: string): Promise<ListingMergeResult> {
    const context = await this.listings.readContext(member)
    const step = await this.prisma.$transaction(async tx => {
      const [merge] = await this.lockMerges(tx, member, [mergeId])
      if (merge?.undoneAt) {
        throw new ConflictException('Cette fusion a déjà été annulée.')
      }
      return this.undoOne(tx, member, context, mergeId, new Date())
    }, MERGE_TRANSACTION)
    const listing = await this.afterMerge(member, [step], 'web')
    const [merge] = await this.records([mergeId])
    return {
      merge: merge as ListingMergeResult['merge'],
      listing,
      summary: step.summary,
      priceText: null,
    }
  }

  /**
   * Lot 36 : « Annuler » après la fusion d'un groupe : ses fusions défaites
   * dans l'ordre inverse, en une transaction. Une fusion déjà annulée est
   * laissée telle quelle : deux envois ensemble n'en font qu'un.
   */
  async undoGroup(
    member: Member,
    mergeIds: readonly string[]
  ): Promise<ListingMergesUndoResult> {
    const wanted = [...new Set(mergeIds)]
    const context = await this.listings.readContext(member)
    const now = new Date()
    const steps = await this.prisma.$transaction(async tx => {
      const merges = await this.lockMerges(tx, member, wanted)
      const written: MergeStep[] = []
      for (const merge of merges.filter(m => m.undoneAt === null)) {
        written.push(await this.undoOne(tx, member, context, merge.id, now))
      }
      return written
    }, MERGE_TRANSACTION)
    for (const keptId of new Set(steps.map(step => step.keptId))) {
      await this.afterMerge(
        member,
        steps.filter(step => step.keptId === keptId),
        'web'
      )
    }
    const [only] = steps
    return {
      merges: await this.records(wanted),
      summary:
        steps.length === 0
          ? 'Ces fusions étaient déjà annulées'
          : steps.length === 1 && only
            ? only.summary
            : `Fusion annulée : ${steps.length} fiches redeviennent des fiches à part`,
    }
  }

  /**
   * Les fusions à annuler, de la dernière à la première, leurs fiches
   * réservées d'un coup (toujours dans le même ordre) puis relues : ce qui a
   * été annulé pendant l'attente se voit.
   */
  private async lockMerges(
    tx: Tx,
    member: Member,
    mergeIds: readonly string[]
  ): Promise<{ id: string; undoneAt: Date | null }[]> {
    const read = () =>
      tx.listingMerge.findMany({
        where: { id: { in: [...mergeIds] }, workspaceId: member.workspaceId },
        orderBy: { mergedAt: 'desc' },
        select: { id: true, undoneAt: true, keptId: true, absorbedId: true },
      })
    const found = await read()
    if (found.length < mergeIds.length) {
      throw new NotFoundException('Fusion introuvable')
    }
    await this.lock(
      tx,
      member,
      found.flatMap(merge => [merge.keptId, merge.absorbedId])
    )
    return read()
  }

  /** Une fusion annulée, dans la transaction en cours, ses fiches réservées. */
  private async undoOne(
    tx: Tx,
    member: Member,
    context: ListingReadContext,
    mergeId: string,
    now: Date
  ): Promise<MergeStep> {
    const merge = await tx.listingMerge.findFirst({
      where: { id: mergeId, workspaceId: member.workspaceId },
      include: {
        ...MERGE_INCLUDE,
        kept: { select: { title: true, mergedIntoId: true } },
        absorbed: { select: { title: true, mergedIntoId: true } },
      },
    })
    if (!merge) throw new NotFoundException('Fusion introuvable')
    if (merge.absorbed.mergedIntoId !== merge.keptId) {
      throw new ConflictException('Cette fusion a déjà été annulée.')
    }
    const tooOld = mergeUndoRefusal(merge.mergedAt, now)
    if (tooOld) throw new ConflictException(tooOld)
    if (merge.kept.mergedIntoId) {
      throw new ConflictException(
        `« ${merge.kept.title} » a elle-même été fusionnée dans une autre fiche : annule d’abord cette fusion-là.`
      )
    }
    // L'état d'avant d'une fusion est celui que la précédente a laissé : les
    // défaire dans le désordre rendrait à la gardée un lieu, un prix ou des
    // photos qui n'étaient pas les siens.
    const newer = await tx.listingMerge.findFirst({
      where: {
        keptId: merge.keptId,
        undoneAt: null,
        mergedAt: { gt: merge.mergedAt },
      },
      orderBy: { mergedAt: 'desc' },
      select: { absorbed: { select: { title: true } } },
    })
    if (newer) {
      throw new ConflictException(mergeUndoOrderRefusal(newer.absorbed.title))
    }
    const moved = MergeMovedSchema.parse(merge.moved)
    const keptId = merge.keptId
    const absorbedId = merge.absorbedId
    const item = await this.listings.getWith(member, keptId, context, tx)
    const keep = item.listing
    // Le prix n'a pas bougé depuis la fusion : la gardée retrouve le sien et
    // sa provenance, et le changement écrit par la fusion disparaît, comme si
    // elle n'avait pas eu lieu. Changé depuis, il suit les liens restants.
    const own = moved.price
    const untouched =
      own !== null &&
      keep.price === own.after &&
      (await tx.priceEvent.count({
        where: {
          listingId: keptId,
          mergedFrom: null,
          occurredAt: { gt: merge.mergedAt },
          ...(own.eventId ? { id: { not: own.eventId } } : {}),
        },
      })) === 0
    const priceBack = untouched && own.before !== own.after ? own : null
    const links = linkStatesOf(item)
    const price: FichePriceDecision = untouched
      ? { kind: 'none' }
      : fichePriceDecision({
          fichePrice: keep.price,
          priceSource: keep.fieldSources.price?.source ?? null,
          before: links,
          after: links.filter(link => !moved.linkIds.includes(link.id)),
        })
    // Un champ complété se vide s'il porte encore la valeur reçue.
    const current = keep as unknown as Record<string, unknown>
    const emptied = Object.entries(moved.fields)
      .filter(
        ([field, value]) =>
          JSON.stringify(current[field] ?? null) === JSON.stringify(value)
      )
      .map(([field]) => field)
    // Lot 36 : un champ remplacé (photos réunies, valeur choisie) reprend sa
    // valeur s'il porte encore celle de la fusion.
    const restored = Object.entries(moved.replaced).filter(
      ([field, { after }]) =>
        JSON.stringify(current[field] ?? null) === JSON.stringify(after ?? null)
    )
    const placeBack = locationBack(moved.location, keep)
    const principalStillThere =
      moved.principalSeller !== null &&
      keep.sellerType === moved.principalSeller.sellerType &&
      keep.sellerName === moved.principalSeller.sellerName &&
      keep.sellerReference === moved.principalSeller.sellerReference
    const sellerKeys =
      principalStillThere && moved.principalSeller
        ? changedSellerKeys(moved.principalBefore, moved.principalSeller)
        : []
    const notes = moved.notesAppended
      ? withoutMergedNotes(keep.notes, moved.notesAppended)
      : keep.notes
    // ADR 0046 : le loyer visé venu de l'absorbée repart s'il n'a pas été
    // retouché ; le recalcul qui suit pose de nouveau l'estimation.
    const rentBack =
      moved.targetRent !== null &&
      (keep.rentalPlan?.targetRent ?? null) === moved.targetRent
    const fieldSources = { ...keep.fieldSources }
    for (const field of [...emptied, ...sellerKeys]) delete fieldSources[field]
    if (rentBack) delete fieldSources[TARGET_RENT_KEY]
    for (const field of [
      ...restored.map(([name]) => name),
      ...(placeBack?.take ? LOCATION_SOURCE_KEYS : []),
    ]) {
      const previous = moved.sourcesBefore[field]
      if (previous) fieldSources[field] = previous as Provenance
      else delete fieldSources[field]
    }
    const provenance =
      price.kind === 'apply'
        ? withListingProvenance(fieldSources, ['price'], now)
        : fieldSources
    if (priceBack) {
      if (priceBack.source) provenance.price = priceBack.source as Provenance
      else delete provenance.price
      if (priceBack.eventId) {
        await tx.priceEvent.deleteMany({ where: { id: priceBack.eventId } })
      }
    }
    const priceAfter =
      priceBack?.before ?? (price.kind === 'apply' ? price.to : null)

    const claimed = await tx.listingMerge.updateMany({
      where: { id: mergeId, undoneAt: null },
      data: { undoneAt: now, undoneById: member.id },
    })
    if (claimed.count === 0) {
      throw new ConflictException('Cette fusion a déjà été annulée.')
    }
    await this.moveBack(tx, item, absorbedId, moved)
    if (rentBack) {
      await tx.rentalPlan.updateMany({
        where: { listingId: keptId },
        data: { targetRent: null },
      })
    }
    await tx.listing.update({
      where: { id: keptId },
      data: {
        ...Object.fromEntries(
          emptied.map(field => [field, field === 'portalPhotos' ? [] : null])
        ),
        ...Object.fromEntries(
          restored.map(([field, { before: value }]) => [
            field,
            storedValue(field, value),
          ])
        ),
        ...(placeBack?.texts ?? {}),
        ...(placeBack?.take
          ? {
              locationPlacement: (placeBack.placement ??
                Prisma.DbNull) as Prisma.InputJsonValue,
            }
          : {}),
        ...(principalStillThere
          ? {
              ...normalizeSeller(
                moved.principalBefore ?? { sellerType: 'unknown' }
              ),
            }
          : {}),
        notes,
        ...(priceAfter === null
          ? {}
          : { price: new Prisma.Decimal(priceAfter) }),
        fieldSources: provenance as Prisma.InputJsonValue,
        updatedAt: now,
      },
    })
    if (price.kind === 'apply') {
      await tx.priceEvent.create({
        data: priceEventData(keptId, price.from, price.to, 'listing', now),
      })
    }
    const previous = moved.absorbedBefore
    await tx.listing.update({
      where: { id: absorbedId },
      data: {
        mergedIntoId: null,
        mergedAt: null,
        status: (previous?.status ??
          'to_study') as Prisma.ListingUncheckedUpdateInput['status'],
        discardReason: previous?.discardReason ?? null,
        discardedAt: previous?.discardedAt
          ? new Date(previous.discardedAt)
          : null,
      },
    })
    if (placeBack?.take && placeBack.place) {
      await this.geo.restoreListingPlace(keptId, placeBack.place, tx)
    }
    await this.restorePairs(tx, member, keptId, absorbedId, moved)
    await syncPrimaryLink(tx, keptId)
    await syncPrimaryLink(tx, absorbedId)
    await this.activity.record(
      {
        workspaceId: member.workspaceId,
        listingId: keptId,
        actorMemberId: member.id,
        channel: 'web',
        action: 'listing.unmerged',
        before: priceAfter === null ? null : { facts: { price: keep.price } },
        after: {
          mergeId,
          absorbedId,
          absorbedTitle: merge.absorbed.title,
          ...(priceAfter === null ? {} : { facts: { price: priceAfter } }),
        },
      },
      tx
    )
    await this.activity.record(
      {
        workspaceId: member.workspaceId,
        listingId: absorbedId,
        actorMemberId: member.id,
        channel: 'web',
        action: 'listing.unabsorbed',
        after: { mergeId, keptId, keptTitle: merge.kept.title },
      },
      tx
    )
    return {
      mergeId,
      keptId,
      keptTitle: merge.kept.title,
      absorbedId,
      absorbedTitle: merge.absorbed.title,
      price,
      priceText: null,
      changed: [
        ...emptied,
        ...restored.map(([field]) => field),
        ...(rentBack ||
        moved.rentalPlan ||
        Object.keys(moved.rentalPlanChanges).length
          ? ['rentalPlan']
          : []),
      ],
      locationChanged: placeBack?.take ?? false,
      summary: `Fusion annulée : « ${merge.absorbed.title} » redevient une fiche à part`,
    }
  }

  /**
   * Lot 30 (ADR 0043) : un membre dit que deux fiches qui se ressemblent sont
   * deux biens différents. La question en attente est tranchée (ou la paire
   * créée) ; la paire ne revient plus dans les doublons ni dans les
   * suggestions de fusion. Journalisé des deux côtés. Rend la fiche `:id`.
   */
  async declareDistinct(
    member: Member,
    listingId: string,
    otherId: string
  ): Promise<EvaluatedListing> {
    if (listingId === otherId) {
      throw new BadRequestException(
        'Une fiche ne se compare pas avec elle-même.'
      )
    }
    await this.declareDistinctPairs(member, [{ listingId, otherId }])
    return this.listings.get(member, listingId)
  }

  /**
   * Lot 36 : la même réponse pour plusieurs paires (un groupe entier, ou une
   * fiche à part des autres), en une transaction. Une paire déjà tranchée
   * n'est ni réécrite ni journalisée de nouveau : elle n'est pas rendue.
   */
  async declareDistinctPairs(
    member: Member,
    pairs: readonly { listingId: string; otherId: string }[]
  ): Promise<DuplicatesDistinctResult> {
    const now = new Date()
    const written = await this.prisma.$transaction(async tx => {
      const { titles, wanted, existing } = await this.pairsOf(tx, member, pairs)
      const done: DuplicateDistinctPair[] = []
      for (const [key, pair] of wanted) {
        const before = existing.get(key)
        if (before?.verdict === 'distinct') continue
        const verdict = {
          verdict: 'distinct' as const,
          decidedById: member.id,
          decidedAt: now,
        }
        await tx.duplicatePair.upsert({
          where: { listingAId_listingBId: pair },
          create: {
            workspaceId: member.workspaceId,
            ...pair,
            ...verdict,
            askedById: member.id,
            askedChannel: 'web',
          },
          update: verdict,
        })
        for (const [self, that] of [
          [pair.listingAId, pair.listingBId],
          [pair.listingBId, pair.listingAId],
        ] as const) {
          await this.activity.record(
            {
              workspaceId: member.workspaceId,
              listingId: self,
              actorMemberId: member.id,
              channel: 'web',
              action: 'listing.duplicate_denied',
              after: { otherId: that, otherTitle: titles.get(that) },
            },
            tx
          )
        }
        done.push({
          listingId: pair.listingAId,
          otherId: pair.listingBId,
          asked: before !== undefined,
        })
      }
      return done
    }, MERGE_TRANSACTION)
    return { pairs: written, summary: distinctPairsText(pairs.length) }
  }

  /**
   * Lot 36 : « Annuler » après « deux biens différents ». La question revient
   * si elle était posée ; sinon la paire redevient inconnue. Journalisé ; une
   * paire qui n'est plus tranchée ainsi est laissée telle quelle.
   */
  async reopenPairs(
    member: Member,
    pairs: readonly DuplicateDistinctPair[]
  ): Promise<DuplicatesDistinctResult> {
    const asked = new Map(
      pairs.map(pair => [
        pairKey(duplicatePairOf(pair.listingId, pair.otherId)),
        pair.asked,
      ])
    )
    const written = await this.prisma.$transaction(async tx => {
      const { titles, wanted, existing } = await this.pairsOf(tx, member, pairs)
      const done: DuplicateDistinctPair[] = []
      for (const [key, pair] of wanted) {
        const before = existing.get(key)
        if (before?.verdict !== 'distinct') continue
        const ask = asked.get(key) ?? false
        if (ask) {
          await tx.duplicatePair.update({
            where: { id: before.id },
            data: { verdict: 'pending', decidedById: null, decidedAt: null },
          })
        } else {
          await tx.duplicatePair.delete({ where: { id: before.id } })
        }
        for (const [self, that] of [
          [pair.listingAId, pair.listingBId],
          [pair.listingBId, pair.listingAId],
        ] as const) {
          await this.activity.record(
            {
              workspaceId: member.workspaceId,
              listingId: self,
              actorMemberId: member.id,
              channel: 'web',
              action: 'listing.duplicate_reopened',
              after: { otherId: that, otherTitle: titles.get(that) },
            },
            tx
          )
        }
        done.push({
          listingId: pair.listingAId,
          otherId: pair.listingBId,
          asked: ask,
        })
      }
      return done
    }, MERGE_TRANSACTION)
    return { pairs: written, summary: 'Réponse annulée' }
  }

  /** Les paires demandées, leurs titres et ce qui en est déjà enregistré. */
  private async pairsOf(
    tx: Tx,
    member: Member,
    pairs: readonly { listingId: string; otherId: string }[]
  ) {
    const wanted = new Map(
      pairs.map(({ listingId, otherId }) => {
        const pair = duplicatePairOf(listingId, otherId)
        return [pairKey(pair), pair] as const
      })
    )
    const listingIds = [
      ...new Set(pairs.flatMap(pair => [pair.listingId, pair.otherId])),
    ]
    const locked = await this.lock(tx, member, listingIds)
    const gone = locked.find(row => row.mergedIntoId !== null)
    if (gone) {
      const kept = await tx.listing.findUnique({
        where: { id: gone.mergedIntoId as string },
        select: { title: true },
      })
      throw mergedListingConflict({
        id: gone.mergedIntoId as string,
        title: kept?.title ?? 'une autre fiche',
      })
    }
    const [listings, rows] = await Promise.all([
      tx.listing.findMany({
        where: { id: { in: listingIds } },
        select: { id: true, title: true },
      }),
      tx.duplicatePair.findMany({
        where: { workspaceId: member.workspaceId, OR: [...wanted.values()] },
        select: { id: true, listingAId: true, listingBId: true, verdict: true },
      }),
    ])
    return {
      wanted,
      titles: new Map(listings.map(row => [row.id, row.title])),
      existing: new Map(rows.map(row => [pairKey(row), row])),
    }
  }

  /**
   * Après la transaction : les données ouvertes de la fiche gardée si un fait
   * ou le lieu a changé (une seule fois pour tout un groupe), puis
   * l'adéquation aux critères et les questions de doublon. Rend la gardée.
   */
  private async afterMerge(
    member: Member,
    steps: readonly MergeStep[],
    channel: ActivityChannel
  ): Promise<EvaluatedListing> {
    const { keptId } = steps[0] as MergeStep
    const locationChanged = steps.some(step => step.locationChanged)
    const needs = enrichmentNeeds(
      steps.flatMap(step => step.changed),
      { locationChanged }
    )
    if (needs.enrich) {
      await this.enrichment.enrich(member, keptId, { dpe: needs.dpe, channel })
    }
    for (const { absorbedId } of steps) {
      await this.listings.afterWrite(member, absorbedId, channel, 'status', {
        quiet: true,
        duplicates: 'add',
      })
    }
    const prices = steps.flatMap(({ price }) =>
      price.kind === 'apply' ? [price] : []
    )
    const [first] = prices
    const last = prices.at(-1)
    return this.listings.afterWrite(
      member,
      keptId,
      channel,
      first && last
        ? priceTrigger(first.from, last.to)
        : locationChanged
          ? 'location'
          : 'updated'
    )
  }

  /** Les fusions enregistrées, dans l'ordre demandé. */
  private async records(mergeIds: readonly string[]) {
    const rows = await this.prisma.listingMerge.findMany({
      where: { id: { in: [...mergeIds] } },
      include: MERGE_INCLUDE,
    })
    const byId = new Map(rows.map(row => [row.id, toMergeRecord(row)]))
    return mergeIds.flatMap(id => {
      const record = byId.get(id)
      return record ? [record] : []
    })
  }

  /**
   * Lot 36 : un lien dont l'agence n'a pas été lue prend celle de sa fiche
   * tant qu'il est seul et qu'elle n'a qu'un vendeur : après la fusion, on ne
   * saurait plus qui vend sur quel portail.
   */
  private async stampLinkSellers(
    tx: Tx,
    item: EvaluatedListing
  ): Promise<void> {
    const { principal, others } = sellersOf(item)
    const [link] = item.links
    if (
      !link ||
      item.links.length > 1 ||
      others.length > 0 ||
      isEmptySeller(principal) ||
      link.readSellerName ||
      link.readReference ||
      (!principal.sellerName && !principal.sellerReference)
    ) {
      return
    }
    await tx.listingLink.update({
      where: { id: link.id },
      data: {
        readSellerName: principal.sellerName,
        readReference: principal.sellerReference,
      },
    })
  }

  /** Lot 36 : l'adresse et le repère de l'absorbée, si le plan les reprend. */
  private async moveLocation(
    tx: Tx,
    plan: MergePlan
  ): Promise<MergeMoved['location']> {
    const { take, texts: taken } = plan.location
    const keep = plan.keep.listing
    const from = plan.absorb.listing.location
    const after: Record<string, string | null> = { ...taken }
    if (take) {
      // Les sorties du géocodeur vont avec le repère, même vides.
      after.addressNormalized = from.addressNormalized
      after.banId = from.banId
      after.inseeCode = from.inseeCode ?? keep.location.inseeCode
    }
    if (!take && Object.keys(after).length === 0) return null
    const place = take ? await this.geo.listingPlace(keep.id, tx) : null
    if (take) {
      await this.geo.copyListingPlace(plan.absorb.listing.id, keep.id, tx)
    }
    await tx.listing.update({
      where: { id: keep.id },
      data: {
        ...after,
        ...(take
          ? {
              locationPlacement: (from.placement ??
                Prisma.DbNull) as Prisma.InputJsonValue,
            }
          : {}),
      },
    })
    const own = keep.location as unknown as Record<string, string | null>
    return {
      take,
      before: Object.fromEntries(
        Object.keys(after).map(field => [field, own[field] ?? null])
      ),
      after,
      placement: keep.location.placement,
      mark: take ? placeMark(from) : null,
      place,
    }
  }

  /**
   * Les questions « même bien ? » (lots 30 et 36) : celle des deux fiches est
   * tranchée ; celles que l'absorbée avait avec d'autres fiches passent à la
   * gardée, une réponse « distinct » l'emportant sur une question en attente.
   */
  private async movePairs(
    tx: Tx,
    member: Member,
    keepId: string,
    absorbId: string
  ): Promise<PairMoves> {
    const involving = (id: string): Prisma.DuplicatePairWhereInput => ({
      workspaceId: member.workspaceId,
      OR: [
        { listingAId: id, listingB: { mergedIntoId: null } },
        { listingBId: id, listingA: { mergedIntoId: null } },
        // La fiche absorbée est déjà réservée : sa paire avec la gardée.
        duplicatePairOf(keepId, absorbId),
      ],
    })
    const [ofAbsorbed, ofKept] = await Promise.all([
      tx.duplicatePair.findMany({ where: involving(absorbId) }),
      tx.duplicatePair.findMany({ where: involving(keepId) }),
    ])
    const moves: PairMoves = {
      ownPair: null,
      pairsCreated: [],
      pairsDecided: [],
    }
    const otherOf = (
      pair: { listingAId: string; listingBId: string },
      id: string
    ): string => (pair.listingAId === id ? pair.listingBId : pair.listingAId)
    const known = new Map(ofKept.map(pair => [otherOf(pair, keepId), pair]))
    for (const pair of ofAbsorbed) {
      const third = otherOf(pair, absorbId)
      if (third === keepId) {
        await tx.duplicatePair.delete({ where: { id: pair.id } })
        moves.ownPair = {
          verdict: pair.verdict,
          askedById: pair.askedById,
          askedChannel: pair.askedChannel,
          decidedById: pair.decidedById,
          decidedAt: pair.decidedAt?.toISOString() ?? null,
          createdAt: pair.createdAt.toISOString(),
        }
        continue
      }
      const own = known.get(third)
      if (!own) {
        const created = await tx.duplicatePair.create({
          data: {
            workspaceId: member.workspaceId,
            ...duplicatePairOf(keepId, third),
            verdict: pair.verdict,
            askedById: pair.askedById,
            askedChannel: pair.askedChannel,
            decidedById: pair.decidedById,
            decidedAt: pair.decidedAt,
            createdAt: pair.createdAt,
          },
          select: { id: true, verdict: true },
        })
        moves.pairsCreated.push(created)
      } else if (own.verdict === 'pending' && pair.verdict === 'distinct') {
        await tx.duplicatePair.update({
          where: { id: own.id },
          data: {
            verdict: 'distinct',
            decidedById: pair.decidedById,
            decidedAt: pair.decidedAt,
          },
        })
        moves.pairsDecided.push(own.id)
      }
    }
    return moves
  }

  /** Remet les questions telles qu'elles étaient avant la fusion. */
  private async restorePairs(
    tx: Tx,
    member: Member,
    keptId: string,
    absorbedId: string,
    moved: MergeMoved
  ): Promise<void> {
    for (const { id, verdict } of moved.pairsCreated) {
      // Une réponse donnée depuis reste.
      await tx.duplicatePair.deleteMany({
        where: { id, verdict: verdict as 'pending' | 'distinct' },
      })
    }
    await tx.duplicatePair.updateMany({
      where: { id: { in: moved.pairsDecided }, verdict: 'distinct' },
      data: { verdict: 'pending', decidedById: null, decidedAt: null },
    })
    const { ownPair } = moved
    if (!ownPair) return
    await tx.duplicatePair.createMany({
      data: [
        {
          workspaceId: member.workspaceId,
          ...duplicatePairOf(keptId, absorbedId),
          ...ownPair,
        },
      ],
      skipDuplicates: true,
    })
  }

  /** Charge les deux fiches et calcule ce qui passerait de l'une à l'autre. */
  private async plan(
    db: Tx,
    member: Member,
    context: ListingReadContext,
    keepId: string,
    absorbId: string,
    choice: MergeChoice = { fields: new Set() }
  ): Promise<MergePlan> {
    if (keepId === absorbId) {
      throw new BadRequestException(
        'Une fiche ne se fusionne pas avec elle-même.'
      )
    }
    const [keep, absorb] = await Promise.all([
      this.listings.getWith(member, keepId, context, db),
      this.listings.getWith(member, absorbId, context, db),
    ])
    const where = { listingId: { in: [keepId, absorbId] } }
    const [visits, offers, opinions, tasks, requests, checks, contacts, more] =
      await Promise.all([
        db.visit.findMany({
          where,
          select: { id: true, listingId: true, prepTaskId: true },
        }),
        db.offer.findMany({
          where,
          select: { id: true, listingId: true },
        }),
        db.opinion.findMany({
          where,
          include: {
            scores: { select: { criterionKey: true, score: true, word: true } },
          },
        }),
        db.task.findMany({
          where,
          orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
          select: { id: true, listingId: true, label: true, requestId: true },
        }),
        db.agencyRequest.findMany({
          where,
          select: { id: true, listingId: true },
        }),
        db.listingCheck.findMany({
          where: { listingId: absorbId, linkId: { not: null } },
          select: { id: true },
        }),
        db.listingContact.findMany({ where }),
        Promise.all([
          db.listingDraft.findMany({
            where: { listingId: absorbId },
            select: { id: true },
          }),
          db.explorationCandidate.findMany({
            where: { listingId: absorbId },
            select: { id: true },
          }),
          db.scenario.findMany({
            where: { listingId: absorbId },
            select: { id: true },
          }),
          db.rentComparable.findMany({
            where: { listingId: absorbId },
            select: { id: true },
          }),
        ]),
      ])
    const [drafts, lines, scenarios, comparables] = more
    const of = <T extends { listingId: string }>(rows: T[], id: string): T[] =>
      rows.filter(row => row.listingId === id)

    // Un avis par membre et par fiche : celui de la fiche gardée reste.
    const keptAuthors = new Set(of(opinions, keepId).map(o => o.memberId))
    const movedOpinions = of(opinions, absorbId).filter(
      opinion => !keptAuthors.has(opinion.memberId)
    )
    // Les autres y sont recopiés : même auteur, mêmes règles de lecture.
    const twice = of(opinions, absorbId).flatMap(opinion => {
      const own = of(opinions, keepId).find(
        o => o.memberId === opinion.memberId
      )
      return own ? [{ own, opinion }] : []
    })
    const labels = new Map(
      twice.length
        ? effectiveOpinionCriteria(
            await db.opinionCriterion.findMany({
              where: { workspaceId: member.workspaceId },
            })
          ).map(({ key, label }) => [key, label] as const)
        : []
    )
    const opinionFacts = (row: (typeof opinions)[number]) => ({
      rating: row.rating,
      text: row.text,
      scores: row.scores.map(s => ({
        key: s.criterionKey,
        score: s.score,
        word: s.word,
      })),
    })
    const copies = twice.map(({ own, opinion }) => ({
      id: own.id,
      merged: mergedOpinionText(
        opinionFacts(own),
        opinionFacts(opinion),
        absorb.listing.title,
        labels
      ),
    }))
    const copied = copies.flatMap(({ id, merged }) =>
      merged !== null && merged !== 'tooLong' ? [{ id, ...merged }] : []
    )
    // Les tâches que la fiche gardée n'a pas déjà ; celles d'une question à
    // l'agence ou d'une visite suivent toujours leur demande ou leur visite.
    const absorbTasks = of(tasks, absorbId)
    const movedVisits = of(visits, absorbId)
    const bound = new Set(
      movedVisits.map(v => v.prepTaskId).filter((id): id is string => !!id)
    )
    const byLabel = new Set(
      tasksToMove(of(tasks, keepId), absorbTasks).map(task => task.id)
    )
    const movedTasks = absorbTasks.filter(
      task =>
        byLabel.has(task.id) || task.requestId !== null || bound.has(task.id)
    )
    const contactOf = (id: string) => of(contacts, id)[0]
    const [ownContact, otherContact] = [contactOf(keepId), contactOf(absorbId)]
    // Un contact repris d'une autre agence garde le nom de celle-ci.
    const contactSide = (row: typeof ownContact, item: EvaluatedListing) => ({
      contact: (row ?? {}) as MergeContact,
      seller: row?.agencyName
        ? {
            sellerType: 'agency' as const,
            sellerName: row.agencyName,
            sellerReference: null,
          }
        : sellersOf(item).principal,
    })
    const contactPlan =
      ownContact && otherContact
        ? mergeContactPlan(
            contactSide(ownContact, keep),
            contactSide(otherContact, absorb)
          )
        : { fill: [], left: false }
    const renovation =
      keep.listing.renovation && absorb.listing.renovation
        ? mergedRenovation(
            keep.listing.renovation,
            absorb.listing.renovation,
            absorb.listing.title
          )
        : null
    const rentalPlan =
      keep.listing.rentalPlan && absorb.listing.rentalPlan
        ? mergedRentalPlan(
            keep.listing.rentalPlan,
            absorb.listing.rentalPlan,
            absorb.listing.title
          )
        : null

    const facts = {
      keep: factsOf(
        keep,
        of(visits, keepId).length,
        of(opinions, keepId).length,
        of(requests, keepId).length
      ),
      absorb: factsOf(
        absorb,
        movedVisits.length,
        of(opinions, absorbId).length,
        of(requests, absorbId).length
      ),
    }
    const fieldPlan = mergeFieldPlan(
      mergeFieldValues(keep.listing),
      mergeFieldValues(absorb.listing),
      choice.fields
    )
    const location = mergeLocationPlan(
      keep.listing.location,
      absorb.listing.location,
      choice.location
    )
    const rentFill = mergeTargetRentFill(keep.listing, absorb.listing)
    const keepSellers = sellersOf(keep)
    const absorbSellers = sellersOf(absorb)
    const sellersPlan = mergeSellersPlan({
      keep: keepSellers.principal,
      keepOthers: keepSellers.others,
      absorb: absorbSellers.principal,
      absorbOthers: absorbSellers.others,
    })
    const notes = mergedNotes(
      keep.listing.notes,
      absorb.listing.notes,
      absorb.listing.title,
      absorb.listing.status === 'discarded'
        ? absorb.listing.discardReason
        : null
    )
    const priceHistory = [...absorb.priceEvents, ...absorb.sourcePriceEvents]
    const sourceKeys = [
      ...Object.keys(fieldPlan.replaced),
      ...(location.take ? LOCATION_SOURCE_KEYS : []),
    ]
    const moved: MergePlan['moved'] = {
      linkIds: absorb.links.map(link => link.id),
      checkIds: checks.map(check => check.id),
      principalSeller: sellersPlan.principal
        ? {
            sellerType: sellersPlan.principal.sellerType,
            sellerName: sellersPlan.principal.sellerName,
            sellerReference: sellersPlan.principal.sellerReference,
          }
        : null,
      principalBefore: sellersPlan.completed
        ? {
            sellerType: keepSellers.principal.sellerType,
            sellerName: keepSellers.principal.sellerName ?? null,
            sellerReference: keepSellers.principal.sellerReference ?? null,
          }
        : null,
      visitIds: movedVisits.map(visit => visit.id),
      offerIds: of(offers, absorbId).map(offer => offer.id),
      opinionIds: movedOpinions.map(opinion => opinion.id),
      taskIds: movedTasks.map(task => task.id),
      agencyRequestIds: of(requests, absorbId).map(request => request.id),
      contact: otherContact !== undefined && ownContact === undefined,
      contactFields: contactPlan.fill,
      opinionNotes: copied.map(({ id, appended }) => ({ id, appended })),
      renovationChanges: renovation?.changes ?? {},
      renovationNotes: renovation?.notesAppended ?? null,
      rentalPlanChanges: rentalPlan?.changes ?? {},
      rentalPlanNotes: rentalPlan?.notesAppended ?? null,
      renovation:
        absorb.listing.renovation !== null && keep.listing.renovation === null,
      rentalPlan:
        absorb.listing.rentalPlan !== null && keep.listing.rentalPlan === null,
      targetRent: rentFill?.targetRent ?? null,
      draftIds: drafts.map(draft => draft.id),
      explorationLineIds: lines.map(line => line.id),
      fields: fieldPlan.values,
      notesAppended: notes?.appended ?? null,
      priceEventIds: priceHistory.map(event => event.id),
      stampedPriceEventIds: absorb.priceEvents.map(event => event.id),
      scenarioIds: scenarios.map(row => row.id),
      comparableIds: comparables.map(row => row.id),
      replaced: fieldPlan.replaced as MergeMoved['replaced'],
      sourcesBefore: Object.fromEntries(
        sourceKeys.map(key => [key, keep.listing.fieldSources[key] ?? null])
      ),
    }
    const counts: ListingMergeCounts = {
      ...EMPTY_MERGE_COUNTS,
      links: moved.linkIds.length,
      sellers:
        sellersPlan.add.length +
        (sellersPlan.principal && !sellersPlan.completed ? 1 : 0),
      visits: moved.visitIds.length,
      offers: moved.offerIds.length,
      opinions: moved.opinionIds.length,
      tasks: moved.taskIds.length,
      agencyRequests: moved.agencyRequestIds.length,
      fields:
        fieldPlan.fills.length +
        (rentFill ? 1 : 0) +
        (sellersPlan.completed ? 1 : 0),
      notes: notes !== null,
      photos: fieldPlan.photos.added,
      prices: priceHistory.filter(event => event.oldPrice !== null).length,
      studies: moved.scenarioIds.length + moved.comparableIds.length,
      location: location.take,
    }
    return {
      keep,
      absorb,
      refusal: mergeRefusal(facts.keep, facts.absorb),
      facts,
      fieldPlan,
      rentFill,
      sellersPlan,
      notes,
      location,
      moved,
      counts,
      contactAgency:
        otherContact?.agencyName ??
        (keepSellers.principal.sellerName ? absorb.listing.sellerName : null),
      opinionTexts: copied.map(({ id, text }) => ({ id, text })),
      renovation,
      rentalPlan,
      left: {
        opinionsCopied: copied.length,
        opinionsDropped: copies.filter(c => c.merged === 'tooLong').length,
        contactLeft: contactPlan.left,
        tasksKept: absorbTasks.length - movedTasks.length,
      },
    }
  }

  /** Fait passer à la fiche gardée ce que le plan désigne ; rend les agences créées. */
  private async moveIn(
    tx: Tx,
    member: Member,
    plan: MergePlan
  ): Promise<{ sellerIds: string[]; renovationItemIds: string[] }> {
    const keepId = plan.keep.listing.id
    const absorbId = plan.absorb.listing.id
    const { moved } = plan
    const to = { listingId: keepId }
    const from = (list: readonly string[]) => ({
      id: { in: [...list] },
      listingId: absorbId,
    })
    await tx.listingLink.updateMany({ where: from(moved.linkIds), data: to })
    // Lot 36 : les prix gardent leur source ; ceux que l'absorbée tenait
    // déjà d'une autre fusion gardent la leur.
    await tx.priceEvent.updateMany({
      where: from(moved.stampedPriceEventIds),
      data: {
        mergedFrom: plan.absorb.listing.title,
        linkId: moved.linkIds.length === 1 ? (moved.linkIds[0] ?? null) : null,
      },
    })
    await tx.priceEvent.updateMany({
      where: from(moved.priceEventIds),
      data: to,
    })
    await tx.scenario.updateMany({ where: from(moved.scenarioIds), data: to })
    await tx.rentComparable.updateMany({
      where: from(moved.comparableIds),
      data: to,
    })
    await tx.listingCheck.updateMany({ where: from(moved.checkIds), data: to })
    await this.moveDated(tx, moved, absorbId, keepId)
    await tx.offer.updateMany({ where: from(moved.offerIds), data: to })
    for (const { id, text } of plan.opinionTexts) {
      await tx.opinion.update({ where: { id }, data: { text } })
    }
    await tx.agencyRequest.updateMany({
      where: from(moved.agencyRequestIds),
      data: to,
    })
    // Les tâches reprises se rangent à la suite de celles de la fiche gardée.
    const last = await tx.task.aggregate({
      where: { listingId: keepId },
      _max: { position: true },
    })
    let position = (last._max.position ?? -1) + 1
    for (const id of moved.taskIds) {
      await tx.task.updateMany({
        where: { id, listingId: absorbId },
        data: { listingId: keepId, position },
      })
      position += 1
    }
    if (moved.contact) {
      await tx.listingContact.update({
        where: { listingId: absorbId },
        data: { ...to, agencyName: plan.contactAgency },
      })
    }
    if (moved.contactFields.length) {
      const source = await tx.listingContact.findUniqueOrThrow({
        where: { listingId: absorbId },
      })
      await tx.listingContact.update({
        where: { listingId: keepId },
        data: pickFields(source, moved.contactFields),
      })
    }
    const renovationItemIds: string[] = []
    if (plan.renovation) {
      const row = await tx.renovation.update({
        where: { listingId: keepId },
        data: columnsAfter(plan.renovation.changes),
        select: { id: true },
      })
      const items = plan.renovation.takeItems
        ? (plan.absorb.listing.renovation?.items ?? [])
        : []
      for (const { label, amount, position } of items) {
        const item = await tx.renovationItem.create({
          data: { renovationId: row.id, label, amount, position },
          select: { id: true },
        })
        renovationItemIds.push(item.id)
      }
    }
    if (Object.keys(moved.rentalPlanChanges).length) {
      await tx.rentalPlan.update({
        where: { listingId: keepId },
        data: columnsAfter(moved.rentalPlanChanges),
      })
    }
    if (moved.renovation) {
      await tx.renovation.update({ where: { listingId: absorbId }, data: to })
    }
    if (moved.rentalPlan) {
      await tx.rentalPlan.update({ where: { listingId: absorbId }, data: to })
    }
    await tx.listingDraft.updateMany({ where: from(moved.draftIds), data: to })
    // Lot 34 : la trace de l'annonce absorbée est reconnue, liée à la gardée :
    // l'exploration ne la reproposera pas, même la fiche supprimée.
    await tx.listingDraft.updateMany({
      where: { id: absorbId, listingId: keepId },
      data: {
        status: 'merged',
        decidedAt: new Date(),
        decidedById: member.id,
      },
    })
    await tx.explorationCandidate.updateMany({
      where: from(moved.explorationLineIds),
      data: to,
    })
    const sellerIds: string[] = []
    for (const seller of plan.sellersPlan.add) {
      const created = await createListingSeller(tx, {
        workspaceId: member.workspaceId,
        listingId: keepId,
        seller,
        origin: 'merge',
        addedById: member.id,
      })
      sellerIds.push(created.id)
    }
    return { sellerIds, renovationItemIds }
  }

  /**
   * Les visites et les avis changent de fiche sans changer de date : une
   * écriture gardée hors ligne (mode visite) porte la date lue.
   */
  private async moveDated(
    tx: Tx,
    moved: Pick<MergeMoved, 'visitIds' | 'opinionIds'>,
    fromId: string,
    toId: string
  ): Promise<void> {
    await tx.$executeRaw`
      UPDATE "app"."visits" SET "listing_id" = ${toId}
      WHERE "id" = ANY(${moved.visitIds}) AND "listing_id" = ${fromId}`
    await tx.$executeRaw`
      UPDATE "app"."opinions" SET "listing_id" = ${toId}
      WHERE "id" = ANY(${moved.opinionIds}) AND "listing_id" = ${fromId}`
  }

  /** Rend à la fiche absorbée ce qui en était venu et qui est encore sur la fiche gardée. */
  private async moveBack(
    tx: Tx,
    kept: EvaluatedListing,
    absorbedId: string,
    moved: MergeMoved
  ): Promise<void> {
    const keptId = kept.listing.id
    const to = { listingId: absorbedId }
    const trace = moved.absorbedTrace
    const from = (list: readonly string[]) => ({
      id: { in: [...list] },
      listingId: keptId,
    })
    await tx.listingLink.updateMany({ where: from(moved.linkIds), data: to })
    await tx.priceEvent.updateMany({
      where: from(moved.stampedPriceEventIds),
      data: { mergedFrom: null, linkId: null },
    })
    await tx.priceEvent.updateMany({
      where: from(moved.priceEventIds),
      data: to,
    })
    await tx.scenario.updateMany({ where: from(moved.scenarioIds), data: to })
    await tx.rentComparable.updateMany({
      where: from(moved.comparableIds),
      data: to,
    })
    await tx.listingCheck.updateMany({ where: from(moved.checkIds), data: to })
    await this.moveDated(tx, moved, keptId, absorbedId)
    await tx.offer.updateMany({ where: from(moved.offerIds), data: to })
    for (const { id, appended } of moved.opinionNotes) {
      const opinion = await tx.opinion.findUnique({ where: { id } })
      if (!opinion) continue
      const text = withoutMergedNotes(opinion.text, appended) ?? ''
      if (text !== opinion.text) {
        await tx.opinion.update({ where: { id }, data: { text } })
      }
    }
    await tx.agencyRequest.updateMany({
      where: from(moved.agencyRequestIds),
      data: to,
    })
    await tx.task.updateMany({ where: from(moved.taskIds), data: to })
    await tx.listingDraft.updateMany({ where: from(moved.draftIds), data: to })
    await tx.listingDraft.updateMany({
      where: { id: absorbedId, listingId: absorbedId },
      data: {
        status: trace?.status ?? 'accepted',
        decidedAt: trace?.decidedAt ? new Date(trace.decidedAt) : null,
        decidedById: trace?.decidedById ?? null,
      },
    })
    await tx.explorationCandidate.updateMany({
      where: from(moved.explorationLineIds),
      data: to,
    })
    await tx.listingSeller.deleteMany({ where: from(moved.sellerIds) })
    // Un contact, des travaux ou une phase 2 ne retournent que si la fiche
    // absorbée n'en a pas reçu d'autres entre-temps (elle était cachée).
    if (moved.contact) {
      await tx.listingContact.updateMany({
        where: { listingId: keptId },
        data: { ...to, agencyName: null },
      })
    }
    if (moved.contactFields.length) {
      const [own, other] = await Promise.all([
        tx.listingContact.findUnique({ where: { listingId: keptId } }),
        tx.listingContact.findUnique({ where: { listingId: absorbedId } }),
      ])
      const back = moved.contactFields.filter(
        field =>
          own &&
          other &&
          own[field as keyof typeof own] === other[field as keyof typeof other]
      )
      if (back.length) {
        await tx.listingContact.update({
          where: { listingId: keptId },
          data: Object.fromEntries(back.map(field => [field, null])),
        })
      }
    }
    const { renovation, rentalPlan } = kept.listing
    if (renovation) {
      const data = columnsBack(
        renovation,
        moved.renovationChanges,
        moved.renovationNotes
      )
      if (Object.keys(data).length) {
        await tx.renovation.update({ where: { listingId: keptId }, data })
      }
      await tx.renovationItem.deleteMany({
        where: {
          id: { in: moved.renovationItemIds },
          renovation: { listingId: keptId },
        },
      })
    }
    if (rentalPlan) {
      const data = columnsBack(
        rentalPlan,
        moved.rentalPlanChanges,
        moved.rentalPlanNotes
      )
      if (Object.keys(data).length) {
        await tx.rentalPlan.update({ where: { listingId: keptId }, data })
      }
    }
    if (moved.renovation) {
      await tx.renovation.updateMany({ where: { listingId: keptId }, data: to })
    }
    if (moved.rentalPlan) {
      await tx.rentalPlan.updateMany({ where: { listingId: keptId }, data: to })
    }
  }
}

/** Les champs du bien qu'une fusion peut compléter, lus sur une annonce. */
export function mergeFieldValues(listing: ListingDto): MergeFieldValues {
  const values = listing as unknown as Record<string, unknown>
  return Object.fromEntries(
    MERGE_FILL_FIELDS.map(field => [field, values[field]])
  )
}

const SELLER_KEYS = ['sellerType', 'sellerName', 'sellerReference'] as const

/** Les champs du vendeur que la fusion a écrits : tous, ou ceux qui manquaient. */
function changedSellerKeys(
  before: MergeMoved['principalBefore'],
  after: Record<(typeof SELLER_KEYS)[number], string | null>
): string[] {
  return SELLER_KEYS.filter(key => !before || before[key] !== after[key])
}

const pickFields = (row: object, fields: readonly string[]) =>
  Object.fromEntries(
    fields.map(field => [field, (row as Record<string, unknown>)[field]])
  )

/** Les colonnes complétées par une fusion, telles qu'elles deviennent. */
const columnsAfter = (changes: MergedDetails['changes']) =>
  Object.fromEntries(
    Object.entries(changes).map(([field, { after }]) => [field, after])
  )

/** Les mêmes à l'annulation : celles qui n'ont pas été retouchées depuis. */
function columnsBack(
  current: object,
  changes: MergeMoved['replaced'],
  notesAppended: string | null
): Record<string, unknown> {
  const now = current as Record<string, unknown>
  const back: Record<string, unknown> = {}
  for (const [field, { before, after }] of Object.entries(changes)) {
    if (field === 'notes') {
      const notes = now.notes as string | null
      back.notes = notesAppended
        ? withoutMergedNotes(notes, notesAppended)
        : notes
    } else if (JSON.stringify(now[field]) === JSON.stringify(after)) {
      back[field] = before
    }
  }
  return back
}

const DATE_COLUMNS = new Set(['publishedAt', 'dpeDate'])

/** Une valeur du contrat, telle que la colonne la reçoit. */
function storedValue(field: string, value: unknown): unknown {
  return DATE_COLUMNS.has(field) && typeof value === 'string'
    ? new Date(value)
    : value
}

const pairKey = (pair: { listingAId: string; listingBId: string }): string =>
  `${pair.listingAId}_${pair.listingBId}`

/** Un repère et sa précision, pour savoir s'il a bougé depuis la fusion. */
const placeMark = (
  location: Pick<ListingDto['location'], 'point' | 'precision'>
): string => JSON.stringify([location.point?.coordinates, location.precision])

/** Ce que l'annulation remet du lieu de la fiche gardée, s'il n'a pas été corrigé depuis. */
function locationBack(moved: MergeMoved['location'], keep: ListingDto) {
  if (!moved) return null
  const now = keep.location as unknown as Record<string, unknown>
  const same = (field: string): boolean =>
    (now[field] ?? null) === (moved.after[field] ?? null)
  const fields = MERGE_LOCATION_TEXTS.filter(field => field in moved.after)
  if (moved.take) {
    // Un repère replacé depuis (autre adresse, point posé) reste.
    if (!fields.every(same) || placeMark(keep.location) !== moved.mark) {
      return null
    }
    return {
      take: true,
      texts: moved.before,
      placement: moved.placement,
      place: moved.place,
    }
  }
  return {
    take: false,
    texts: Object.fromEntries(
      fields.filter(same).map(field => [field, moved.before[field] ?? null])
    ),
    placement: null,
    place: null,
  }
}

/** Ce que la fiche absorbée disait et que la fusion ne retient pas (journal). */
function notRetainedLines(plan: MergePlan) {
  const keep = plan.keep.listing.location.addressRaw
  const other = plan.absorb.listing.location.addressRaw
  return [
    ...plan.fieldPlan.differences,
    ...(plan.rentalPlan?.differences ?? []),
    ...(plan.left.contactLeft
      ? [
          {
            field: 'contact',
            label: 'Contact de l’annonceur',
            kept: 'celui de cette fiche',
            other: 'non repris',
          },
        ]
      : []),
    ...(keep && other && keep !== other
      ? [
          plan.location.take
            ? {
                field: 'addressRaw',
                label: 'Adresse',
                kept: other,
                other: keep,
              }
            : { field: 'addressRaw', label: 'Adresse', kept: keep, other },
        ]
      : []),
  ]
}

function factsOf(
  item: EvaluatedListing,
  visits: number,
  opinions: number,
  agencyRequests: number
): MergeListingFacts {
  return {
    id: item.listing.id,
    title: item.listing.title,
    status: item.listing.status,
    neverKept: item.neverKept,
    createdAt: item.listing.createdAt,
    mergedIntoId: item.mergedInto?.id ?? null,
    locationPrecision: item.listing.location.precision,
    counts: {
      links: item.links.length,
      visits,
      offers: item.offers.length,
      opinions,
      tasks: item.tasks.length,
      agencyRequests,
    },
    filledFields: mergeFilledFields(mergeFieldValues(item.listing)),
  }
}

function sideOf(
  item: EvaluatedListing,
  facts: MergeListingFacts
): ListingMergeSide {
  return {
    id: item.listing.id,
    title: item.listing.title,
    status: item.listing.status,
    neverKept: item.neverKept,
    price: item.listing.price,
    surface: item.listing.surface,
    commune: item.listing.location.commune,
    createdAt: item.listing.createdAt,
    updatedAt: item.listing.updatedAt,
    ...facts.counts,
  }
}
