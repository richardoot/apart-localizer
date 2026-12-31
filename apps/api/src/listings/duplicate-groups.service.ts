import { Injectable, NotFoundException } from '@nestjs/common'
import { DUPLICATE_GROUP_MAX, DUPLICATE_SIDE_PHOTOS } from '@apart/contracts'
import type {
  Assumptions,
  DuplicateGroup,
  DuplicateGroupsResult,
  DuplicatePairView,
  DuplicateSide,
  DuplicateSideFigures,
  Listing,
} from '@apart/contracts'
import {
  descriptionExcerpt,
  duplicateFieldConflicts,
  duplicateGroupKey,
  duplicateGroupShown,
  duplicateGroupsOf,
  duplicateGroupsSummary,
  duplicatePairOf,
  isEmptyMergeValue,
  isEmptySeller,
  knownMetrics,
  measurableZone,
  mergeFilledFields,
  probeOfRow,
  similarityOf,
  suggestKeepAmong,
  targetRentIsEstimated,
} from '@apart/domain'
import type { MergeFieldValues, SimilarRow } from '@apart/domain'
import { AssumptionsService } from '../assumptions/assumptions.service'
import { GeoService } from '../geo/geo.service'
import type { ListingPairGap } from '../geo/geo.service'
import { Prisma } from '../generated/prisma'
import type { Member } from '../generated/prisma'
import { PrismaService } from '../prisma/prisma.service'
import { duplicateRowOf } from './duplicates.service'
import { evaluateListing } from './evaluate'
import { mergeFieldValues } from './listing-merge.service'
import {
  listingInclude,
  toListingDto,
  toListingLinkDtos,
} from './listing.mapper'

/** Les questions en attente entre deux fiches encore suivies ou archivées, jamais fusionnées. */
export function pendingPairsWhere(
  workspaceId: string
): Prisma.DuplicatePairWhereInput {
  return {
    workspaceId,
    verdict: 'pending',
    listingA: { mergedIntoId: null },
    listingB: { mergedIntoId: null },
  }
}

const GROUP_INCLUDE = {
  ...listingInclude,
  drafts: { select: { ...listingInclude.drafts.select, url: true } },
  contact: { select: { listingId: true } },
  _count: {
    select: {
      visits: true,
      offers: true,
      opinions: true,
      tasks: true,
      agencyRequests: true,
    },
  },
} satisfies Prisma.ListingInclude

type GroupRow = Prisma.ListingGetPayload<{ include: typeof GROUP_INCLUDE }>
interface StoredPair {
  listingAId: string
  listingBId: string
  verdict: 'pending' | 'distinct'
  askedChannel: NonNullable<DuplicatePairView['askedChannel']>
  createdAt: Date
}

/**
 * Lot 36 (ADR 0054) : « Doublons à confirmer ». Toutes les questions « même
 * bien ? » de l'espace, regroupées par bien, avec de quoi décider sans ouvrir
 * de portail ; ou la même comparaison pour des annonces choisies à la main.
 * Lecture seule, un nombre constant de requêtes quel que soit le nombre de
 * groupes : les paires, les fiches, leurs distances. `domain` regroupe, juge
 * et propose ; la fusion est dans `ListingMergeService`.
 */
@Injectable()
export class DuplicateGroupsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly geo: GeoService,
    private readonly assumptions: AssumptionsService
  ) {}

  /** Les groupes à confirmer, la question la plus ancienne d'abord. */
  async groups(member: Member): Promise<DuplicateGroupsResult> {
    const { shown, groups } = await this.pending(member)
    return {
      groups,
      summary: duplicateGroupsSummary(
        shown.map(group => group.ids.length + group.hidden)
      ),
    }
  }

  /**
   * Les `limit` plus anciens groupes décrits, et combien il y en a en tout,
   * sans les paires mises de côté (`skip`, lot 38) : une fiche arrivée depuis
   * apporte sa propre paire et se montre.
   */
  async pending(
    member: Member,
    limit?: number,
    skip: readonly string[] = []
  ): Promise<{
    total: number
    shown: { ids: string[]; hidden: number }[]
    groups: DuplicateGroup[]
  }> {
    const pending = await this.prisma.duplicatePair.findMany({
      where: pendingPairsWhere(member.workspaceId),
      select: { listingAId: true, listingBId: true, createdAt: true },
    })
    const aside = new Set(skip)
    const asked = pending.filter(
      pair => !aside.has(duplicateGroupKey([pair.listingAId, pair.listingBId]))
    )
    const shown = duplicateGroupsOf(
      asked.map(pair => ({
        listingAId: pair.listingAId,
        listingBId: pair.listingBId,
        askedAt: pair.createdAt.toISOString(),
      }))
    ).map(group => duplicateGroupShown(group.ids))
    return {
      total: shown.length,
      shown,
      groups: await this.describe(member, shown.slice(0, limit)),
    }
  }

  /** La même comparaison pour des annonces choisies (sélection de la liste). */
  async compare(
    member: Member,
    listingIds: readonly string[]
  ): Promise<DuplicateGroup> {
    const ids = [...new Set(listingIds)].slice(0, DUPLICATE_GROUP_MAX)
    const [group] = await this.describe(member, [{ ids, hidden: 0 }])
    if (!group || group.sides.length < ids.length || ids.length < 2) {
      throw new NotFoundException(
        'Une de ces annonces n’existe plus, ou a déjà été fusionnée.'
      )
    }
    return group
  }

  private async describe(
    member: Member,
    groups: readonly { ids: string[]; hidden: number }[]
  ): Promise<DuplicateGroup[]> {
    const ids = groups.flatMap(group => group.ids)
    if (ids.length === 0) return []
    const { workspaceId } = member
    const wanted = groups.flatMap(group => pairsAmong(group.ids))
    const [rows, stored, gaps, assumptions] = await Promise.all([
      this.prisma.listing.findMany({
        where: { id: { in: ids }, workspaceId, mergedIntoId: null },
        include: GROUP_INCLUDE,
      }),
      this.prisma.duplicatePair.findMany({
        where: {
          workspaceId,
          listingAId: { in: ids },
          listingBId: { in: ids },
        },
        select: {
          listingAId: true,
          listingBId: true,
          verdict: true,
          askedChannel: true,
          createdAt: true,
        },
      }),
      this.geo.listingPairGaps(
        workspaceId,
        wanted.map(pair => ({ a: pair.listingAId, b: pair.listingBId }))
      ),
      this.assumptions.currentValues(workspaceId),
    ])
    const byId = new Map(rows.map(row => [row.id, row]))
    const verdicts = new Map(stored.map(pair => [keyOf(pair), pair]))
    const distances = new Map(
      gaps.map(gap => [keyOf({ listingAId: gap.a, listingBId: gap.b }), gap])
    )
    return groups.flatMap(group => {
      const members = group.ids.flatMap(id => byId.get(id) ?? [])
      return members.length < 2
        ? []
        : [groupOf(members, group.hidden, verdicts, distances, assumptions)]
    })
  }
}

const keyOf = (pair: { listingAId: string; listingBId: string }): string =>
  `${pair.listingAId}_${pair.listingBId}`

function pairsAmong(
  ids: readonly string[]
): { listingAId: string; listingBId: string }[] {
  return ids.flatMap((id, index) =>
    ids.slice(index + 1).map(other => duplicatePairOf(id, other))
  )
}

/** La description et les photos sont déjà sur la fiche comparée. */
function comparedValues(values: MergeFieldValues): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(values).filter(
      ([field, value]) =>
        field !== 'description' &&
        field !== 'portalPhotos' &&
        !isEmptyMergeValue(value)
    )
  )
}

function groupOf(
  rows: readonly GroupRow[],
  hidden: number,
  verdicts: ReadonlyMap<string, StoredPair>,
  distances: ReadonlyMap<string, ListingPairGap>,
  assumptions: Assumptions
): DuplicateGroup {
  const listings = rows.map(row => ({ row, listing: toListingDto(row) }))
  const fields = listings.map(({ listing }) => ({
    id: listing.id,
    values: mergeFieldValues(listing),
    fieldSources: listing.fieldSources,
  }))
  const sides = listings.map(({ row, listing }, index): DuplicateSide => {
    const { location } = listing
    const links = toListingLinkDtos(row.links)
    const { _count: counts } = row
    return {
      id: row.id,
      title: listing.title,
      status: listing.status,
      neverKept: row.neverKept,
      price: listing.price,
      priceSource: listing.fieldSources.price?.source ?? null,
      surface: listing.surface,
      rooms: listing.rooms,
      bedrooms: listing.bedrooms,
      floor: listing.floor,
      floorsTotal: listing.floorsTotal,
      dpeClass: listing.dpeClass,
      constructionYear: listing.constructionYear,
      annualCharges: listing.annualCharges,
      gesClass: listing.gesClass,
      propertyTax: listing.propertyTax,
      lotsCount: listing.lotsCount,
      heatingType: listing.heatingType,
      outdoor: listing.outdoor,
      parking: listing.parking,
      cellar: listing.cellar,
      elevator: listing.elevator,
      figures: figuresOf(listing, assumptions),
      commune: location.commune,
      district: location.district,
      address: location.addressRaw,
      locationPrecision: location.point ? location.precision : null,
      manualPoint: location.placement?.method === 'manual',
      photos: listing.portalPhotos.slice(0, DUPLICATE_SIDE_PHOTOS),
      photoCount: listing.portalPhotos.length,
      excerpt: descriptionExcerpt(listing.description),
      description: listing.description,
      sellers: [listing, ...row.sellers]
        .map(({ sellerType, sellerName, sellerReference }) => ({
          sellerType,
          sellerName,
          sellerReference,
        }))
        .filter(seller => !isEmptySeller(seller)),
      links,
      counts: { links: links.length, ...counts },
      values: comparedValues(fields[index]?.values ?? {}),
      hasContact: row.contact !== null,
      filledFields: mergeFilledFields(fields[index]?.values ?? {}),
      createdAt: listing.createdAt,
      updatedAt: listing.updatedAt,
    }
  })
  const compared = new Map(rows.map(row => [row.id, similarRowOf(row)]))
  const pairs = pairsAmong(rows.map(row => row.id)).map(pair => {
    const a = compared.get(pair.listingAId) as SimilarRow
    const b = compared.get(pair.listingBId) as SimilarRow
    const gap = distances.get(keyOf(pair))
    const asked = verdicts.get(keyOf(pair))
    // Le voisinage ne compte qu'entre deux adresses, l'écart entre les lieux
    // que s'il se mesure des deux côtés (mêmes règles que la détection).
    const exact = gap?.a_precision === 'exact' && gap.b_precision === 'exact'
    const measurable =
      gap !== undefined &&
      measurableZone(gap.a_precision, gap.a_has_area) &&
      measurableZone(gap.b_precision, gap.b_has_area)
    return {
      ...pair,
      verdict: asked?.verdict ?? null,
      askedAt: asked?.createdAt.toISOString() ?? null,
      askedChannel: asked?.askedChannel ?? null,
      ...similarityOf(
        { ...probeOfRow(a), listingId: a.id, links: a.links },
        b,
        exact ? gap.distance_meters : undefined,
        measurable ? gap.gap_meters : undefined
      ),
    }
  })
  const suggestion = suggestKeepAmong(
    sides.map(side => ({ ...side, mergedIntoId: null }))
  )
  return {
    key: duplicateGroupKey(rows.map(row => row.id)),
    sides,
    pairs,
    fields: duplicateFieldConflicts(fields),
    suggestedKeepId: suggestion.id,
    suggestionReason: suggestion.reason,
    hidden,
  }
}

/** Les calculs de la fiche, sans rien d'inventé quand le prix ou le loyer manque. */
function figuresOf(
  listing: Listing,
  assumptions: Assumptions
): DuplicateSideFigures {
  const { metrics, targetPrice } = evaluateListing(listing, assumptions)
  const known = knownMetrics(metrics)
  const finite = (value: number): number | null =>
    Number.isFinite(value) ? value : null
  return {
    pricePerM2: listing.surface ? finite(known.pricePerM2) : null,
    targetRent: listing.rentalPlan?.targetRent ?? null,
    rentEstimated: targetRentIsEstimated(listing.fieldSources),
    targetPrice: targetPrice?.targetPrice ?? null,
    grossYield: finite(known.grossYield),
    verdict: known.verdict,
  }
}

function similarRowOf(row: GroupRow): SimilarRow {
  return {
    ...duplicateRowOf(row),
    rooms: row.rooms,
    floor: row.floor,
    dpeClass: row.dpeClass,
    constructionYear: row.constructionYear,
    district: row.district,
    updatedAt: row.updatedAt.toISOString(),
  }
}
