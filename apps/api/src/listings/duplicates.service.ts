import { Injectable, NotFoundException } from '@nestjs/common'
import { DUPLICATE_TOLERANCES, PointSchema } from '@apart/contracts'
import type {
  ActivityChannel,
  DuplicateCandidate,
  ListingInput,
} from '@apart/contracts'
import {
  duplicateFactsOfInput,
  duplicatePairOf,
  duplicatePrefilter,
  duplicateQuestionsPlan,
  matchDuplicates,
  linkKey,
  measurableZone,
  passesPrefilter,
  probeOfRow,
} from '@apart/domain'
import type { DuplicateRow, ProbeFacts } from '@apart/domain'
import { PrismaService } from '../prisma/prisma.service'
import { GeoService } from '../geo/geo.service'
import type { ListingAreaRef, ListingPairGap } from '../geo/geo.service'
import { Prisma } from '../generated/prisma'
import type { Member } from '../generated/prisma'
import { num } from './listing.mapper'

/** Ce que la recherche de doublons lit de l'appelant : son espace (un membre, ou le système). */
export type WorkspaceScope = Pick<Member, 'workspaceId'>

/** Ce qu'une ligne d'annonce donne à la comparaison (lots 18, 27, 35). */
export const DUPLICATE_ROW_SELECT = {
  id: true,
  title: true,
  status: true,
  price: true,
  surface: true,
  commune: true,
  district: true,
  url: true,
  addressRaw: true,
  addressNormalized: true,
  sellerType: true,
  sellerName: true,
  sellerReference: true,
  sellerReferenceKey: true,
  // ADR 0041 et 0053 : les faits qui confirment ou contredisent.
  rooms: true,
  floor: true,
  floorsTotal: true,
  dpeClass: true,
  dpeConsumption: true,
  dpeDate: true,
  dpeNumber: true,
  constructionYear: true,
  locationPrecision: true,
  surfaceTotal: true,
  lotsCount: true,
  annualCharges: true,
  propertyTax: true,
  feesAmount: true,
  feesPercent: true,
  description: true,
  portalPhotos: true,
  links: { select: { normalizedUrl: true, price: true } },
  priceEvents: { select: { oldPrice: true, newPrice: true } },
  // Lot 34 : le lien lu à la découverte, même quand une autre fiche le portait
  // déjà et que celle-ci a été enregistrée sans lui.
  drafts: { select: { id: true, url: true } },
  // Lot 27 : les autres agences qui vendent le même bien.
  sellers: {
    select: {
      sellerType: true,
      sellerName: true,
      sellerReference: true,
      sellerReferenceKey: true,
    },
  },
} as const satisfies Prisma.ListingSelect

const {
  description: _description,
  portalPhotos: _portalPhotos,
  ...LIGHT_ROW_SELECT
} = DUPLICATE_ROW_SELECT

/** Annonces d'un lot comparées ensemble, entre deux regards à l'heure. */
const QUESTIONS_BATCH = 10

export interface QuestionOptions {
  /** Rend les questions à poser sans rien écrire. */
  dryRun?: boolean
  /** Pose sans retirer : une fusion annulée rend ses questions telles quelles. */
  addOnly?: boolean
}

/** Une distance en mètres par annonce comparée, rangée par annonce cherchée. */
type PairDistances = Map<string, Map<string, number>>

const photoUrls = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((url): url is string => typeof url === 'string')
    : []

type Decimalish = Parameters<typeof num>[0]

/** Une ligne Prisma (`DUPLICATE_ROW_SELECT`) vers la forme comparée par `domain`. */
export function duplicateRowOf(row: {
  id: string
  title: string
  status: DuplicateRow['status']
  price: { toString(): string } | number
  surface: Decimalish
  commune: string | null
  district?: string | null
  url: string | null
  addressRaw: string | null
  addressNormalized: string | null
  sellerType: NonNullable<DuplicateRow['sellerType']>
  sellerName: string | null
  sellerReference: string | null
  sellerReferenceKey: string | null
  links: { normalizedUrl: string; price?: Decimalish }[]
  priceEvents?: { oldPrice: Decimalish; newPrice: Decimalish }[]
  drafts?: { id: string; url: string | null }[]
  sellers?: NonNullable<DuplicateRow['otherSellers']>[number][]
  rooms?: number | null
  floor?: number | null
  floorsTotal?: number | null
  dpeClass?: DuplicateRow['dpeClass']
  dpeConsumption?: number | null
  dpeDate?: Date | null
  dpeNumber?: string | null
  constructionYear?: number | null
  locationPrecision?: DuplicateRow['locationPrecision']
  surfaceTotal?: Decimalish
  lotsCount?: number | null
  annualCharges?: Decimalish
  propertyTax?: Decimalish
  feesAmount?: Decimalish
  feesPercent?: number | null
  description?: string | null
  portalPhotos?: unknown
}): DuplicateRow {
  const price = Number(row.price)
  const foundLink = linkKey(row.drafts?.find(d => d.id === row.id)?.url ?? null)
  const seen = [
    ...row.links.map(link => num(link.price ?? null)),
    ...(row.priceEvents ?? []).flatMap(event => [
      num(event.oldPrice),
      num(event.newPrice),
    ]),
  ].filter((value): value is number => value !== null && value !== price)
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    price,
    surface: num(row.surface),
    commune: row.commune,
    district: row.district ?? null,
    url: row.url,
    addressRaw: row.addressRaw,
    addressNormalized: row.addressNormalized,
    links: [
      ...new Set([
        ...row.links.map(l => l.normalizedUrl),
        ...(foundLink ? [foundLink] : []),
      ]),
    ],
    sellerType: row.sellerType,
    sellerName: row.sellerName,
    sellerReference: row.sellerReference,
    sellerReferenceKey: row.sellerReferenceKey,
    otherSellers: row.sellers ?? [],
    rooms: row.rooms ?? null,
    floor: row.floor ?? null,
    floorsTotal: row.floorsTotal ?? null,
    dpeClass: row.dpeClass ?? null,
    dpeConsumption: row.dpeConsumption ?? null,
    dpeDate: row.dpeDate?.toISOString() ?? null,
    dpeNumber: row.dpeNumber ?? null,
    constructionYear: row.constructionYear ?? null,
    locationPrecision: row.locationPrecision ?? null,
    surfaceTotal: num(row.surfaceTotal ?? null),
    lotsCount: row.lotsCount ?? null,
    annualCharges: num(row.annualCharges ?? null),
    propertyTax: num(row.propertyTax ?? null),
    feesAmount: num(row.feesAmount ?? null),
    feesPercent: row.feesPercent ?? null,
    previousPrices: [...new Set(seen)],
    description: row.description ?? null,
    portalPhotos: photoUrls(row.portalPhotos),
  }
}

/**
 * Lot 35 (ADR 0053) : les annonces que la base laisse passer avant la
 * comparaison (surface et prix dans une fourchette large, ou un lien ou une
 * référence en commun). `{}` quand la sonde ne permet aucun tri.
 */
export function duplicateCandidatesWhere(
  probe: ProbeFacts
): Prisma.ListingWhereInput {
  const filter = duplicatePrefilter(probe)
  if (!filter) return {}
  const inRange: Prisma.ListingWhereInput[] = []
  if (filter.surface) {
    const { min, max } = filter.surface
    inRange.push({
      OR: [{ surface: null }, { surface: { gte: min, lte: max } }],
    })
  }
  if (filter.price) {
    const { min, max } = filter.price
    inRange.push({ OR: [{ price: 0 }, { price: { gte: min, lte: max } }] })
  }
  return {
    OR: [
      { AND: inRange },
      ...filter.linkEndings.flatMap((ending): Prisma.ListingWhereInput[] => [
        { links: { some: { normalizedUrl: { endsWith: ending } } } },
        { url: { contains: ending } },
        { drafts: { some: { url: { contains: ending } } } },
      ]),
      ...(filter.referenceKeys.length
        ? [
            { sellerReferenceKey: { in: filter.referenceKeys } },
            {
              sellers: {
                some: { sellerReferenceKey: { in: filter.referenceKeys } },
              },
            },
          ]
        : []),
    ],
  }
}

/** Sans les fiches qu'un membre a dites distinctes de celle-ci (lot 30). */
export function notDistinctFrom(listingId: string): Prisma.ListingWhereInput {
  return {
    duplicatePairsA: { none: { verdict: 'distinct', listingBId: listingId } },
    duplicatePairsB: { none: { verdict: 'distinct', listingAId: listingId } },
  }
}

/**
 * Cherche, dans l'espace du membre, les annonces qui sont peut-être le même
 * bien qu'une sonde, et tient à jour les questions à confirmer. La base trie
 * large, `domain` juge (`matchDuplicates`), PostGIS ne mesure que ce qui peut
 * changer le verdict : le voisinage à 50 m d'une adresse, l'écart entre les
 * lieux des seuls candidats retenus.
 */
@Injectable()
export class DuplicatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly geo: GeoService
  ) {}

  /** `area` : la zone retenue de l'annonce à créer, quand le placement l'a trouvée. */
  async find(
    member: WorkspaceScope,
    probe: ProbeFacts,
    area: ListingAreaRef | null = null
  ): Promise<DuplicateCandidate[]> {
    const effective = probe.listingId
      ? await this.completeFromListing(member, probe)
      : probe
    const [rows, distances] = await Promise.all([
      this.prisma.listing.findMany({
        // Lot 27 : un doublon fusionné ne se propose plus (ses liens et ses
        // agences sont sur la fiche qui l'a absorbé).
        where: {
          workspaceId: member.workspaceId,
          mergedIntoId: null,
          ...(probe.listingId
            ? {
                id: { not: probe.listingId },
                ...notDistinctFrom(probe.listingId),
              }
            : {}),
          AND: [duplicateCandidatesWhere(effective)],
        },
        select: DUPLICATE_ROW_SELECT,
      }),
      this.nearby(member, effective),
    ])
    const compared = rows.map(duplicateRowOf)
    const found = matchDuplicates(effective, compared, distances)
    if (found.length === 0) return []
    const ids = new Set(found.map(candidate => candidate.listingId))
    const zoneGaps = await this.zoneGaps(member, probe, effective, area, [
      ...ids,
    ])
    if (zoneGaps.size === 0) return found
    return matchDuplicates(
      effective,
      compared.filter(row => ids.has(row.id)),
      distances,
      zoneGaps
    )
  }

  /** Les doublons d'une annonce à créer : la sonde se lit dans l'entrée. */
  findForInput(
    member: WorkspaceScope,
    input: ListingInput,
    area: ListingAreaRef | null = null
  ): Promise<DuplicateCandidate[]> {
    return this.find(member, probeFromInput(input), area)
  }

  /**
   * Lot 35 (ADR 0053) : après une création, une correction ou un
   * enrichissement, pose les questions « même bien ? » que les faits
   * appellent et retire celles qu'ils ne soutiennent plus. Une paire
   * déclarée distincte ne revient jamais ; une ressemblance que le membre a
   * vue en choisissant « Créer quand même » n'est pas redemandée. Rend les
   * fiches sur lesquelles une question vient d'être posée.
   */
  async refreshQuestions(
    member: WorkspaceScope & { id: string | null },
    listingId: string,
    channel: ActivityChannel,
    options: QuestionOptions = {}
  ): Promise<string[]> {
    const candidates = await this.find(member, { listingId })
    const asked = await this.settleQuestions(
      member,
      new Map([[listingId, candidates]]),
      channel,
      options
    )
    return asked.get(listingId) ?? []
  }

  /**
   * La même recherche pour un lot d'annonces (une exploration en rend
   * trente) : l'espace n'est lu qu'une fois, sans les textes ; descriptions et
   * photos viennent pour les seules fiches que le tri laisse passer. Passé
   * `until`, le reste n'est pas cherché : rend les annonces traitées, l'appelant
   * reprend les autres. Un premier paquet passe toujours.
   */
  async refreshQuestionsFor(
    member: WorkspaceScope & { id: string | null },
    listingIds: readonly string[],
    channel: ActivityChannel,
    until = Infinity
  ): Promise<string[]> {
    const { workspaceId } = member
    if (listingIds.length === 0) return []
    const [light, distinct] = await Promise.all([
      this.prisma.listing.findMany({
        where: { workspaceId, mergedIntoId: null },
        select: LIGHT_ROW_SELECT,
      }),
      this.prisma.duplicatePair.findMany({
        where: {
          workspaceId,
          verdict: 'distinct',
          OR: [
            { listingAId: { in: [...listingIds] } },
            { listingBId: { in: [...listingIds] } },
          ],
        },
        select: { listingAId: true, listingBId: true },
      }),
    ])
    const rows = new Map(light.map(row => [row.id, duplicateRowOf(row)]))
    const apart = new Set(distinct.map(p => `${p.listingAId}_${p.listingBId}`))
    const read = new Set<string>()
    const done: string[] = []
    for (let at = 0; at < listingIds.length; at += QUESTIONS_BATCH) {
      if (at > 0 && Date.now() > until) break
      const batch = listingIds.slice(at, at + QUESTIONS_BATCH)
      const finalists = new Map<string, string[]>()
      for (const id of batch) {
        const self = rows.get(id)
        if (!self) continue
        const filter = duplicatePrefilter(probeOfRow(self))
        const kept = [...rows.values()].filter(row => {
          if (row.id === id || !passesPrefilter(filter, row)) return false
          const pair = duplicatePairOf(id, row.id)
          return !apart.has(`${pair.listingAId}_${pair.listingBId}`)
        })
        finalists.set(
          id,
          kept.map(row => row.id)
        )
      }
      await this.readTexts(rows, read, finalists)
      const candidates = await this.compareAll(workspaceId, rows, finalists)
      await this.settleQuestions(member, candidates, channel)
      done.push(...batch)
    }
    return done
  }

  /** Les descriptions et les photos qui manquent encore aux fiches à comparer. */
  private async readTexts(
    rows: Map<string, DuplicateRow>,
    read: Set<string>,
    finalists: ReadonlyMap<string, readonly string[]>
  ): Promise<void> {
    const wanted = new Set<string>()
    for (const [id, others] of finalists) {
      if (others.length === 0) continue
      for (const one of [id, ...others]) if (!read.has(one)) wanted.add(one)
    }
    if (wanted.size === 0) return
    const texts = await this.prisma.listing.findMany({
      where: { id: { in: [...wanted] } },
      select: { id: true, description: true, portalPhotos: true },
    })
    for (const { id, description, portalPhotos } of texts) {
      const row = rows.get(id)
      if (row) {
        rows.set(id, {
          ...row,
          description,
          portalPhotos: photoUrls(portalPhotos),
        })
      }
      read.add(id)
    }
  }

  /** `find` pour plusieurs annonces : les distances en une lecture par étape. */
  private async compareAll(
    workspaceId: string,
    rows: ReadonlyMap<string, DuplicateRow>,
    finalists: ReadonlyMap<string, readonly string[]>
  ): Promise<Map<string, DuplicateCandidate[]>> {
    const probes = [...finalists].flatMap(([id, others]) => {
      const self = rows.get(id)
      return self ? [{ id, others, probe: probeOfRow(self) }] : []
    })
    const compare = (
      { id, probe }: (typeof probes)[number],
      others: readonly string[],
      near: PairDistances,
      gaps: PairDistances
    ): DuplicateCandidate[] =>
      matchDuplicates(
        { ...probe, listingId: id },
        others.flatMap(other => rows.get(other) ?? []),
        near.get(id),
        gaps.get(id)
      )
    // Le voisinage à 50 m ne compte qu'autour d'une adresse.
    const near = await this.pairDistances(
      workspaceId,
      probes
        .filter(p => !p.probe.precision || p.probe.precision === 'exact')
        .flatMap(p => p.others.map(b => ({ a: p.id, b }))),
      gap =>
        gap.distance_meters <= DUPLICATE_TOLERANCES.nearbyMeters
          ? gap.distance_meters
          : null
    )
    const found = new Map(
      probes.map(p => [p.id, compare(p, p.others, near, new Map())])
    )
    const gaps = await this.pairDistances(
      workspaceId,
      [...found].flatMap(([a, list]) =>
        list.map(candidate => ({ a, b: candidate.listingId }))
      ),
      gap =>
        measurableZone(gap.a_precision, gap.a_has_area) &&
        measurableZone(gap.b_precision, gap.b_has_area)
          ? gap.gap_meters
          : null
    )
    return new Map(
      probes.map(p => {
        const first = found.get(p.id) ?? []
        return [
          p.id,
          gaps.has(p.id)
            ? compare(
                p,
                first.map(candidate => candidate.listingId),
                near,
                gaps
              )
            : first,
        ]
      })
    )
  }

  /** Une mesure par paire d'annonces, rangée par annonce ; null : elle ne compte pas. */
  private async pairDistances(
    workspaceId: string,
    pairs: readonly { a: string; b: string }[],
    measure: (gap: ListingPairGap) => number | null
  ): Promise<PairDistances> {
    const result: PairDistances = new Map()
    for (const gap of await this.geo.listingPairGaps(workspaceId, pairs)) {
      const meters = measure(gap)
      if (meters === null) continue
      const own = result.get(gap.a) ?? new Map<string, number>()
      result.set(gap.a, own.set(gap.b, meters))
    }
    return result
  }

  /** Pose et retire les questions de chaque annonce selon ses doublons ; rend celles posées. */
  private async settleQuestions(
    member: WorkspaceScope & { id: string | null },
    found: ReadonlyMap<string, readonly DuplicateCandidate[]>,
    channel: ActivityChannel,
    options: QuestionOptions = {}
  ): Promise<Map<string, string[]>> {
    const { workspaceId } = member
    // Une question vers une fiche fusionnée n'est pas cherchée par `find` :
    // elle se retrouve telle quelle si la fusion s'annule.
    const selves = await this.prisma.listing.findMany({
      where: { id: { in: [...found.keys()] }, workspaceId, mergedIntoId: null },
      select: {
        id: true,
        status: true,
        republishedFromId: true,
        republishedAs: { select: { id: true } },
        duplicatePairsA: {
          where: { verdict: 'pending', listingB: { mergedIntoId: null } },
          select: { listingBId: true },
        },
        duplicatePairsB: {
          where: { verdict: 'pending', listingA: { mergedIntoId: null } },
          select: { listingAId: true },
        },
      },
    })
    const wanted = new Map<string, string[]>()
    const withdraw: ReturnType<typeof duplicatePairOf>[] = []
    for (const self of selves) {
      const plan = duplicateQuestionsPlan({
        status: self.status,
        candidates: found.get(self.id) ?? [],
        pending: [
          ...self.duplicatePairsA.map(pair => pair.listingBId),
          ...self.duplicatePairsB.map(pair => pair.listingAId),
        ],
      })
      // Une republication est déjà reliée à l'annonce qu'elle remplace (lot 15).
      const linked = [self.republishedFromId, self.republishedAs?.id]
      const ask = plan.ask.filter(id => !linked.includes(id))
      if (ask.length) wanted.set(self.id, ask)
      withdraw.push(...plan.withdraw.map(id => duplicatePairOf(self.id, id)))
    }
    const asked = await this.withoutSeen(workspaceId, wanted)
    if (options.dryRun) return asked
    if (withdraw.length && !options.addOnly) {
      await this.prisma.duplicatePair.deleteMany({
        where: { workspaceId, verdict: 'pending', OR: withdraw },
      })
    }
    const pairs = [...asked].flatMap(([id, others]) =>
      others.map(other => duplicatePairOf(id, other))
    )
    if (pairs.length) {
      await this.prisma.duplicatePair.createMany({
        data: pairs.map(pair => ({
          workspaceId,
          ...pair,
          verdict: 'pending' as const,
          askedById: member.id,
          askedChannel: channel,
        })),
        // La paire tranchée ou posée entre-temps reste ce qu'elle est.
        skipDuplicates: true,
      })
    }
    return asked
  }

  /** Sans les fiches montrées au membre quand il a choisi « Créer quand même » (journal). */
  private async withoutSeen(
    workspaceId: string,
    wanted: ReadonlyMap<string, string[]>
  ): Promise<Map<string, string[]>> {
    if (wanted.size === 0) return new Map()
    const created = await this.prisma.activityLog.findMany({
      where: {
        workspaceId,
        action: 'listing.created',
        listingId: {
          in: [...new Set([...wanted.keys(), ...[...wanted.values()].flat()])],
        },
      },
      select: { listingId: true, after: true },
    })
    const seen = new Set<string>()
    for (const log of created) {
      const after = log.after as {
        ignoreDuplicates?: boolean
        duplicates?: string[]
      } | null
      if (!after?.ignoreDuplicates) continue
      for (const other of after.duplicates ?? []) {
        seen.add(`${log.listingId}_${other}`)
        seen.add(`${other}_${log.listingId}`)
      }
    }
    return new Map(
      [...wanted].map(([id, others]) => [
        id,
        others.filter(other => !seen.has(`${id}_${other}`)),
      ])
    )
  }

  /** Les annonces à 50 m, mesurées seulement autour d'une adresse. */
  private async nearby(
    member: WorkspaceScope,
    probe: ProbeFacts
  ): Promise<Map<string, number>> {
    const precise = !probe.precision || probe.precision === 'exact'
    if (!probe.point || !precise) return new Map()
    const [longitude, latitude] = probe.point.coordinates
    const rows = await this.geo.listingsWithinRadius(member.workspaceId, {
      longitude,
      latitude,
      radiusMeters: DUPLICATE_TOLERANCES.nearbyMeters,
    })
    return new Map(rows.map(row => [row.id, row.distance_meters]))
  }

  /**
   * ADR 0041 : l'écart entre le lieu de la sonde et celui de chaque annonce
   * retenue, gardé seulement quand il se mesure des deux côtés
   * (`measurableZone`).
   */
  private async zoneGaps(
    member: WorkspaceScope,
    probe: ProbeFacts,
    effective: ProbeFacts,
    area: ListingAreaRef | null,
    ids: readonly string[]
  ): Promise<Map<string, number>> {
    const gaps = new Map<string, number>()
    const from =
      probe.listingId && !probe.point
        ? { listingId: probe.listingId }
        : effective.point
          ? { point: effective.point, area }
          : null
    if (!from) return gaps
    const { originHasArea, rows } = await this.geo.listingZoneGaps(
      member.workspaceId,
      from,
      ids
    )
    if (!measurableZone(effective.precision, originHasArea)) return gaps
    for (const row of rows) {
      if (measurableZone(row.precision, row.has_area)) {
        gaps.set(row.id, row.gap_meters)
      }
    }
    return gaps
  }

  /** Les champs manquants de la sonde se lisent dans l'annonce désignée, exclue des résultats. */
  private async completeFromListing(
    member: WorkspaceScope,
    probe: ProbeFacts
  ): Promise<ProbeFacts> {
    const row = await this.prisma.listing.findFirst({
      where: { id: probe.listingId, workspaceId: member.workspaceId },
      select: { ...DUPLICATE_ROW_SELECT, locationGeoJson: true },
    })
    if (!row) throw new NotFoundException('Annonce introuvable')
    const own = probeOfRow(duplicateRowOf(row))
    const point = PointSchema.safeParse(row.locationGeoJson)
    return {
      ...own,
      ...(point.success ? { point: point.data } : {}),
      ...probe,
      // Un lien donné s'ajoute à ceux de la fiche.
      links: [...(own.links ?? []), ...(own.url ? [own.url] : [])],
      // ADR 0041 : la précision vient avec le point.
      ...(probe.point ? { precision: probe.precision } : {}),
    }
  }
}

/** La sonde d'une annonce à créer : tous les faits qu'elle donne. */
export function probeFromInput(input: ListingInput): ProbeFacts {
  return {
    ...probeOfRow(duplicateFactsOfInput(input)),
    ...(input.location.point ? { point: input.location.point } : {}),
  }
}
