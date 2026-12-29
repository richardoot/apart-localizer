import { Injectable, NotFoundException } from '@nestjs/common'
import { PointSchema } from '@apart/contracts'
import type {
  LocationPrecision,
  Point,
  SimilarListingsResult,
  SimilarProbeFields,
} from '@apart/contracts'
import {
  probeFactsOf,
  probeOfRow,
  rankSimilarListings,
  similarSummaryText,
} from '@apart/domain'
import type { SimilarProbe, SimilarRow } from '@apart/domain'
import { GeoService } from '../geo/geo.service'
import type { Prisma } from '../generated/prisma'
import { PrismaService } from '../prisma/prisma.service'
import {
  DUPLICATE_ROW_SELECT,
  duplicateCandidatesWhere,
  duplicateRowOf,
  notDistinctFrom,
} from './duplicates.service'
import type { WorkspaceScope } from './duplicates.service'
import { LegacyDraftsService } from './legacy-drafts.service'

/** Ce que la recherche lit en plus des doublons. */
const SIMILAR_ROW_SELECT = { ...DUPLICATE_ROW_SELECT, updatedAt: true } as const

/**
 * Jusqu'où une distance compte dans la ressemblance : au-delà, deux annonces
 * ne sont plus « proches » (la note de distance est déjà nulle à 1 km).
 */
const DISTANCE_RADIUS_METERS = 3000

/** Un repère « à la commune » est son centre : sa distance ne dit rien du bien. */
function isPrecise(precision: LocationPrecision | null | undefined): boolean {
  return (
    precision !== null && precision !== undefined && precision !== 'commune'
  )
}

export interface SimilarRequest {
  listingId?: string | undefined
  draftId?: string | undefined
  /** Des caractéristiques lues sur une page (MCP) ; elles complètent l'annonce désignée. */
  fields?: SimilarProbeFields | undefined
  q?: string | undefined
  limit?: number | undefined
  /** Lot 34 : seulement ces annonces (l'une ou l'autre condition) ; absent = toutes. */
  only?: Prisma.ListingWhereInput[] | undefined
}

/**
 * Lot 27 (ADR 0037) : « Déjà vue ». Les annonces de l'espace, écartées
 * comprises (une annonce déjà vue a souvent été écartée), classées par
 * ressemblance avec une annonce enregistrée (à valider comprise) ou
 * des caractéristiques lues. Les doublons déjà fusionnés ne sont pas
 * proposés. Quelques centaines d'annonces au plus : la comparaison se fait en
 * mémoire, par `domain` (`rankSimilarListings`) ; seule la distance vient de
 * PostGIS (module geo).
 */
@Injectable()
export class SimilarListingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly geo: GeoService,
    private readonly legacy: LegacyDraftsService
  ) {}

  async find(
    member: WorkspaceScope,
    request: SimilarRequest
  ): Promise<SimilarListingsResult> {
    // Lot 34 : un brouillon est l'annonce du même identifiant ; un lien
    // rattaché ou un brouillon d'avant, l'annonce de sa trace.
    if (request.draftId && !request.listingId) {
      await this.legacy.ensure(member.workspaceId)
      request = {
        ...request,
        listingId: await this.listingOfDraft(member, request.draftId),
      }
    }
    const { probe, point } = await this.probe(member, request)
    // Lot 30 : sans recherche, une fiche qu'un membre a dite distincte de
    // celle-ci n'est plus suggérée (elle se retrouve en la cherchant).
    const distinctOf =
      request.listingId && !request.q?.trim() ? request.listingId : null
    const followed = {
      workspaceId: member.workspaceId,
      mergedIntoId: null,
      ...(request.listingId ? { id: { not: request.listingId } } : {}),
      ...(request.only ? { OR: request.only } : {}),
    }
    // Lot 35 : sans texte cherché, la base écarte d'abord ce qui ne peut pas
    // ressembler ; `compared` reste le nombre d'annonces comparables.
    const [rows, compared] = await Promise.all([
      this.prisma.listing.findMany({
        where: {
          ...followed,
          ...(distinctOf ? notDistinctFrom(distinctOf) : {}),
          ...(request.q?.trim()
            ? {}
            : { AND: [duplicateCandidatesWhere(probeFactsOf(probe))] }),
        },
        select: SIMILAR_ROW_SELECT,
      }),
      this.prisma.listing.count({ where: followed }),
    ])
    const precise = new Set(
      rows.filter(row => isPrecise(row.locationPrecision)).map(row => row.id)
    )
    const distances = new Map<string, number>()
    if (point) {
      const [longitude, latitude] = point.coordinates
      const nearby = await this.geo.listingsWithinRadius(member.workspaceId, {
        longitude,
        latitude,
        radiusMeters: DISTANCE_RADIUS_METERS,
      })
      for (const row of nearby) {
        if (precise.has(row.id)) distances.set(row.id, row.distance_meters)
      }
    }
    const similarRows: SimilarRow[] = rows.map(row => ({
      ...duplicateRowOf(row),
      rooms: row.rooms,
      floor: row.floor,
      dpeClass: row.dpeClass,
      constructionYear: row.constructionYear,
      district: row.district,
      updatedAt: row.updatedAt.toISOString(),
    }))
    const ranked = rankSimilarListings(probe, similarRows, distances, {
      q: request.q,
      ...(request.limit !== undefined ? { limit: request.limit } : {}),
    })
    return {
      items: ranked.items,
      compared,
      summary: similarSummaryText(ranked.items, request.q),
    }
  }

  /** Ce qu'on compare, et son repère s'il est assez précis pour mesurer une distance. */
  private async probe(
    member: WorkspaceScope,
    request: SimilarRequest
  ): Promise<{ probe: SimilarProbe; point: Point | null }> {
    const fields = request.fields ?? {}
    if (request.listingId) {
      const row = await this.prisma.listing.findFirst({
        where: { id: request.listingId, workspaceId: member.workspaceId },
        select: { ...SIMILAR_ROW_SELECT, locationGeoJson: true },
      })
      if (!row) throw new NotFoundException('Annonce introuvable')
      const point = PointSchema.safeParse(row.locationGeoJson)
      const own = duplicateRowOf(row)
      return {
        probe: {
          ...probeOfRow(own),
          ...probeFactsOf(fields),
          listingId: row.id,
          links: own.links,
        },
        point:
          point.success && isPrecise(row.locationPrecision) ? point.data : null,
      }
    }
    return { probe: fields, point: null }
  }

  private async listingOfDraft(
    member: WorkspaceScope,
    id: string
  ): Promise<string> {
    const where = { id, workspaceId: member.workspaceId }
    const own = await this.prisma.listing.findFirst({
      where,
      select: { id: true },
    })
    if (own) return own.id
    const trace = await this.prisma.listingDraft.findFirst({
      where,
      select: { listingId: true },
    })
    if (!trace?.listingId) {
      throw new NotFoundException('Annonce à valider introuvable')
    }
    return trace.listingId
  }
}
