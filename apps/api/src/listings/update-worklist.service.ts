import { Injectable, NotFoundException } from '@nestjs/common'
import {
  ACTIVE_LISTING_STATUSES,
  PORTAL_BLOCK_HOURS,
  UpdateWorklistQuerySchema,
} from '@apart/contracts'
import type {
  ListingPortal,
  UpdateWorklist,
  UpdateWorklistQuery,
  WorklistListingFacts,
} from '@apart/contracts'
import {
  blockedPortalsOf,
  duplicateGroupsOf,
  readingGaps,
  updateWorklist,
} from '@apart/domain'
import type { ReadingFacts } from '@apart/domain'
import type { Member } from '../generated/prisma'
import { PrismaService } from '../prisma/prisma.service'
import { pendingPairsWhere } from './duplicate-groups.service'
import { LegacyDraftsService } from './legacy-drafts.service'

const WORKLIST_SELECT = {
  id: true,
  title: true,
  status: true,
  price: true,
  createdAt: true,
  updatedAt: true,
  lastCheckedAt: true,
  criteriaFitLevel: true,
  // Ce que « non relevé » regarde (`readingGaps`).
  surface: true,
  rooms: true,
  floor: true,
  floorLabel: true,
  dpeClass: true,
  annualCharges: true,
  propertyTax: true,
  lotsCount: true,
  heatingType: true,
  constructionYear: true,
  constructionPeriod: true,
  feesAmount: true,
  feesPercent: true,
  feesPayer: true,
  description: true,
  portalPhotos: true,
  addressRaw: true,
  district: true,
  links: {
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      portal: true,
      url: true,
      price: true,
      offlineSince: true,
      createdAt: true,
      lastCheckedAt: true,
      checks: {
        orderBy: { checkedAt: 'desc' },
        take: 1,
        select: { outcome: true },
      },
    },
  },
} as const

/**
 * Lot 38 (ADR 0056) : la liste de travail d'une mise à jour. Une lecture
 * légère (aucun indicateur calculé) des annonces de l'espace, de leurs liens
 * et de leurs dernières vérifications ; l'ordre, les pages à ouvrir et les
 * portails qui attendent sont décidés par `domain` (`updateWorklist`).
 */
@Injectable()
export class UpdateWorklistService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly legacy: LegacyDraftsService
  ) {}

  async list(
    member: Member,
    input: Partial<UpdateWorklistQuery> = {},
    options: { now?: Date; first?: string } = {}
  ): Promise<UpdateWorklist> {
    const now = options.now ?? new Date()
    const query = UpdateWorklistQuerySchema.parse(input)
    const { workspaceId } = member
    // Au début d'une tournée seulement : `first` = une page vient d'être lue.
    if (!options.first) await this.legacy.ensure(workspaceId)
    const [rows, checks, duplicateQuestions] = await Promise.all([
      this.prisma.listing.findMany({
        where: {
          workspaceId,
          mergedIntoId: null,
          ...(query.listingIds
            ? { id: { in: query.listingIds } }
            : { status: { in: [...ACTIVE_LISTING_STATUSES, 'to_validate'] } }),
        },
        select: WORKLIST_SELECT,
      }),
      query.retryBlocked
        ? []
        : this.prisma.listingCheck.findMany({
            where: {
              workspaceId,
              linkId: { not: null },
              checkedAt: {
                gte: new Date(now.getTime() - PORTAL_BLOCK_HOURS * 3_600_000),
              },
            },
            select: {
              outcome: true,
              checkedAt: true,
              link: { select: { portal: true } },
            },
          }),
      this.pendingQuestions(workspaceId),
    ])
    if (query.listingIds && rows.length === 0) {
      throw new NotFoundException('Annonce introuvable')
    }
    const blocked: ListingPortal[] = blockedPortalsOf(
      checks.flatMap(check =>
        check.link
          ? [
              {
                portal: check.link.portal,
                inaccessible: check.outcome === 'inaccessible',
                checkedAt: check.checkedAt.toISOString(),
              },
            ]
          : []
      ),
      now
    )
    const listings = rows.map((row): WorklistListingFacts => {
      const facts: ReadingFacts = {
        surface: row.surface === null ? null : Number(row.surface),
        rooms: row.rooms,
        floor: row.floor,
        floorLabel: row.floorLabel,
        dpeClass: row.dpeClass,
        annualCharges:
          row.annualCharges === null ? null : Number(row.annualCharges),
        propertyTax: row.propertyTax === null ? null : Number(row.propertyTax),
        lotsCount: row.lotsCount,
        heatingType: row.heatingType,
        constructionYear: row.constructionYear,
        constructionPeriod: row.constructionPeriod,
        feesAmount: row.feesAmount === null ? null : Number(row.feesAmount),
        feesPercent: row.feesPercent,
        feesPayer: row.feesPayer,
        description: row.description,
        portalPhotos: Array.isArray(row.portalPhotos)
          ? (row.portalPhotos as string[])
          : [],
        location: { addressRaw: row.addressRaw, district: row.district },
      }
      return {
        id: row.id,
        title: row.title,
        status: row.status,
        price: Number(row.price),
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        lastCheckedAt: row.lastCheckedAt?.toISOString() ?? null,
        fitLevel: row.criteriaFitLevel,
        missing: readingGaps(facts).map(gap => gap.label),
        links: row.links.map(link => ({
          id: link.id,
          portal: link.portal,
          url: link.url,
          price: link.price === null ? null : Number(link.price),
          online: link.offlineSince === null,
          createdAt: link.createdAt.toISOString(),
          lastCheckedAt: link.lastCheckedAt?.toISOString() ?? null,
          inaccessible: link.checks[0]?.outcome === 'inaccessible',
        })),
      }
    })
    return updateWorklist({
      listings,
      blocked,
      duplicateQuestions,
      query,
      now,
      first: options.first,
    })
  }

  /** Les questions « même bien ? » qui attendent une réponse d'un membre, une par bien. */
  async pendingQuestions(workspaceId: string): Promise<number> {
    const pairs = await this.prisma.duplicatePair.findMany({
      where: pendingPairsWhere(workspaceId),
      select: { listingAId: true, listingBId: true, createdAt: true },
    })
    return duplicateGroupsOf(
      pairs.map(pair => ({ ...pair, askedAt: pair.createdAt.toISOString() }))
    ).length
  }
}
