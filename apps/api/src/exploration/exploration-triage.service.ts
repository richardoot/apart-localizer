import { Injectable } from '@nestjs/common'
import { ListingCheckPreviewRequestSchema } from '@apart/contracts'
import type {
  CandidateTriage,
  DuplicateCandidate,
  ExplorationCandidate,
  ExplorationCheck,
  ExplorationDismissal,
  ListingInput,
  ListingObserved,
  ListingPlacement,
} from '@apart/contracts'
import {
  candidateObserved,
  candidateTriage,
  dedupeCandidates,
  draftInputFromCandidate,
  isAddressPrecision,
  matchDuplicates,
  normalizeListingUrl,
  referenceMatchOf,
} from '@apart/domain'
import type { DuplicateRow, SameUrlListing, TriageFacts } from '@apart/domain'
import { mapLimit } from '../common/map-limit'
import { GeoService } from '../geo/geo.service'
import type { ListingAreaRef } from '../geo/geo.service'
import {
  DUPLICATE_ROW_SELECT,
  duplicateRowOf,
  probeFromInput,
} from '../listings/duplicates.service'
import { LegacyDraftsService } from '../listings/legacy-drafts.service'
import { ListingChecksService } from '../listings/listing-checks.service'
import { applyLocated, withOpenDataProvenance } from '../listings/location'
import { GeocodingService } from '../opendata/geocoding.service'
import { PrismaService } from '../prisma/prisma.service'
import { mergedLinksOf } from '../inbound/draft-merged-links'
import type { Member } from '../generated/prisma'
import { CandidateFitService } from './candidate-fit.service'
import type { CandidateFitContext } from './candidate-fit.service'
import { DUPLICATE_TOLERANCES } from '@apart/contracts'

/** Au-delà de ce score, un doublon probable d'une annonce écartée la fait reconnaître comme écartée. */
export const DISMISSED_LOOKALIKE_MIN_SCORE = 0.8

/** Géocodages menés de front (cache en base ; le réseau seulement pour une adresse nouvelle). */
const LOCATE_CONCURRENCY = 5

/** Une annonce lue, triée, avec ce qu'il faut pour l'enregistrer. */
export interface TriagedCandidate {
  candidate: ExplorationCandidate
  triage: CandidateTriage
  /** La fiche d'une annonce à valider (nouvelle ou doublon probable), localisée. */
  draft: {
    input: ListingInput
    warnings: string[]
    placement: ListingPlacement | null
  } | null
  /** La vérification à appliquer à l'annonce suivie au même lien. */
  observed: ListingObserved | null
  /** Le garde-fou de cette vérification (`updatedAt` lu au tri). */
  expectedUpdatedAt: string | null
  /** Lot 18 : le lien de l'annonce suivie revu (même lien). */
  linkId: string | null
  /**
   * Lot 18 : le lien à rattacher d'office à l'annonce suivie (même agence,
   * même référence), avec la fiche lue (le brouillon qui le portera).
   */
  attach: {
    listingId: string
    updatedAt: string
    input: ListingInput
    warnings: string[]
    placement: ListingPlacement | null
    /** Les doublons probables, gardés si le rattachement est refusé. */
    duplicates: DuplicateCandidate[]
  } | null
}

export interface TriageRun {
  items: TriagedCandidate[]
  /** Liens envoyés deux fois, comptés une seule. */
  dropped: number
  activeCriteria: { id: string; name: string }[]
}

/**
 * Le tri des annonces lues par Claude sur les portails (lot 16, ADR 0026) :
 * les faits viennent de la base (annonces au même lien, à valider comprises,
 * doublons probables, adéquation aux critères, vérification à blanc d'une
 * annonce suivie), la décision de `domain` (`candidateTriage`). Rien n'est
 * écrit ; le géocodage passe par le cache existant (lot 12) ; aucune page
 * n'est téléchargée.
 */
@Injectable()
export class ExplorationTriageService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly geo: GeoService,
    private readonly geocoding: GeocodingService,
    private readonly fit: CandidateFitService,
    private readonly checks: ListingChecksService,
    private readonly legacy: LegacyDraftsService
  ) {}

  async triage(
    member: Member,
    candidates: readonly ExplorationCandidate[],
    now: Date = new Date()
  ): Promise<TriageRun> {
    const workspaceId = member.workspaceId
    const { kept, dropped } = dedupeCandidates(candidates)
    // Lot 34 : les écartés d'avant le lot doivent être reconnus aussi.
    await this.legacy.ensure(workspaceId, { complete: true })
    const [listings, traces, members, context] = await Promise.all([
      this.prisma.listing.findMany({
        // Lot 27 : sans les doublons fusionnés dans une autre fiche.
        where: { workspaceId, mergedIntoId: null },
        select: {
          ...DUPLICATE_ROW_SELECT,
          discardReason: true,
          discardedAt: true,
          updatedAt: true,
          links: { select: { id: true, normalizedUrl: true } },
        },
      }),
      // Lot 34 : les traces des annonces trouvées : un lien retiré ou absorbé
      // par une fusion reste reconnu, et qui a écarté l'annonce.
      this.prisma.listingDraft.findMany({
        where: { workspaceId, listingId: { not: null } },
        select: {
          id: true,
          url: true,
          listingId: true,
          decidedById: true,
          mergedLinks: true,
        },
      }),
      this.prisma.member.findMany({
        where: { workspaceId },
        select: { id: true, displayName: true },
      }),
      this.fit.context(workspaceId),
    ])
    const names = new Map(members.map(m => [m.id, m.displayName]))
    const byId = new Map(listings.map(l => [l.id, l]))
    // Une annonce écartée depuis « À valider » : par qui.
    const discardedBy = new Map(
      traces.map(t => [
        t.id,
        t.decidedById ? (names.get(t.decidedById) ?? null) : null,
      ])
    )
    const sameUrl = new Map<string, SameUrlListing>()
    const listingRef = (l: (typeof listings)[number]): SameUrlListing => ({
      id: l.id,
      title: l.title,
      status: l.status,
      discardReason: l.discardReason,
      discardedAt: l.discardedAt?.toISOString() ?? null,
      discardedBy: discardedBy.get(l.id) ?? null,
    })
    // Lot 18 : une annonce suivie se reconnaît à n'importe lequel de ses liens.
    const linkAt = new Map<string, string>()
    for (const l of listings) {
      for (const link of l.links) {
        if (!sameUrl.has(link.normalizedUrl)) {
          sameUrl.set(link.normalizedUrl, listingRef(l))
          linkAt.set(link.normalizedUrl, link.id)
        }
      }
      const key = normalizeListingUrl(l.url)
      if (key && !sameUrl.has(key)) sameUrl.set(key, listingRef(l))
    }
    for (const trace of traces) {
      const linked = trace.listingId ? byId.get(trace.listingId) : undefined
      if (!linked) continue
      const urls = [trace.url, ...mergedLinksOf(trace).map(link => link.url)]
      for (const url of urls) {
        const key = normalizeListingUrl(url)
        if (key && !sameUrl.has(key)) sameUrl.set(key, listingRef(linked))
      }
    }
    const listingRows: DuplicateRow[] = listings.map(duplicateRowOf)

    const prepared = await mapLimit(kept, LOCATE_CONCURRENCY, async entry => {
      const same = entry.normalizedUrl
        ? (sameUrl.get(entry.normalizedUrl) ?? null)
        : null
      const decidedByUrl = same !== null && same.status !== 'to_validate'
      const base = draftInputFromCandidate(entry.candidate, now)
      if (decidedByUrl) {
        return {
          entry,
          same,
          input: base.input,
          warnings: base.warnings,
          area: null,
          placement: null,
        }
      }
      const located = await this.geocoding.locate(base.input.location, {
        at: now,
      })
      if (!located) {
        return {
          entry,
          same,
          input: base.input,
          warnings: base.warnings,
          area: null as ListingAreaRef | null,
          placement: null as ListingPlacement | null,
        }
      }
      const applied = applyLocated(base.input.location, located)
      const input: ListingInput = {
        ...base.input,
        location: applied.location,
        fieldSources: withOpenDataProvenance(
          base.input.fieldSources,
          applied.keys,
          now
        ),
      }
      return {
        entry,
        same,
        input,
        warnings: base.warnings,
        area: applied.area,
        placement: applied.placement,
      }
    })

    const fits = await this.fit.fits(
      workspaceId,
      prepared.map(p => ({
        key: String(p.entry.index),
        listing: p.input,
        area: p.area,
      })),
      context
    )

    const items: TriagedCandidate[] = []
    for (const p of prepared) {
      const { candidate, index, normalizedUrl } = p.entry
      let check: ExplorationCheck | null = null
      let observed: ListingObserved | null = null
      let expectedUpdatedAt: string | null = null
      let duplicates: DuplicateCandidate[] = []
      let attachTo: TriageFacts['attachTo'] = null
      const lookalikes: ExplorationDismissal[] = []
      const sameLinkId = normalizedUrl
        ? (linkAt.get(normalizedUrl) ?? null)
        : null
      const pending = p.same?.status === 'to_validate' ? p.same.id : null
      if (p.same && !pending && p.same.status !== 'discarded') {
        observed = candidateObserved(candidate)
        const preview = await this.checks.preview(
          member,
          p.same.id,
          ListingCheckPreviewRequestSchema.parse({
            observed,
            ...(sameLinkId ? { linkId: sameLinkId } : {}),
          }),
          'mcp',
          { holdContradictions: true }
        )
        expectedUpdatedAt = preview.guards.expectedUpdatedAt
        check = {
          outcome: preview.outcome,
          summary: preview.summary,
          changes: preview.changes,
          problem: preview.problem,
          checkId: null,
        }
      } else if (p.same === null || pending) {
        const probe = probeFromInput(p.input)
        const distances = new Map<string, number>()
        const point = p.input.location.point
        if (point && isAddressPrecision(p.input.location.precision)) {
          const [longitude, latitude] = point.coordinates
          const nearby = await this.geo.listingsWithinRadius(workspaceId, {
            longitude,
            latitude,
            radiusMeters: DUPLICATE_TOLERANCES.nearbyMeters,
          })
          for (const row of nearby) distances.set(row.id, row.distance_meters)
        }
        const found = matchDuplicates(probe, listingRows, distances).filter(
          d =>
            d.listingId !== pending &&
            !d.reasons.every(r => r.kind === 'same_url')
        )
        duplicates = found.filter(d => d.status !== 'discarded')
        // Lot 18 : même agence et même référence qu'une annonce suivie : le
        // lien rejoint sa fiche (sauf un brouillon déjà à valider à ce lien).
        const byReference = referenceMatchOf(duplicates)
        if (byReference && p.same === null) {
          attachTo = {
            id: byReference.listingId,
            title: byReference.title,
            status: byReference.status,
          }
        }
        for (const d of found) {
          if (
            d.status !== 'discarded' ||
            d.score < DISMISSED_LOOKALIKE_MIN_SCORE
          )
            continue
          const row = byId.get(d.listingId)
          lookalikes.push({
            kind: 'listing',
            id: d.listingId,
            title: d.title,
            match: 'duplicate',
            reason: row?.discardReason ?? null,
            at: row?.discardedAt?.toISOString() ?? null,
            by: discardedBy.get(d.listingId) ?? null,
          })
        }
      }
      const facts: TriageFacts = {
        index,
        candidate,
        normalizedUrl,
        sameUrl: p.same,
        check,
        duplicates,
        lookalikes,
        fit: fits.get(String(index)) as TriageFacts['fit'],
        attachTo,
      }
      const triage = candidateTriage(facts)
      const makesDraft =
        (triage.outcome === 'new' || triage.outcome === 'duplicate_probable') &&
        !triage.alreadyPending
      const target =
        triage.outcome === 'attached' && triage.listing
          ? byId.get(triage.listing.id)
          : undefined
      items.push({
        candidate,
        triage,
        draft: makesDraft
          ? { input: p.input, warnings: p.warnings, placement: p.placement }
          : null,
        observed,
        expectedUpdatedAt,
        linkId: triage.outcome === 'known' ? sameLinkId : null,
        attach: target
          ? {
              listingId: target.id,
              updatedAt: target.updatedAt.toISOString(),
              input: p.input,
              warnings: p.warnings,
              placement: p.placement,
              duplicates,
            }
          : null,
      })
    }
    return {
      items,
      dropped,
      activeCriteria: context.rules.map(r => ({ id: r.id, name: r.name })),
    }
  }

  /** Les règles et hypothèses lues pour le tri (réutilisées par l'appelant). */
  context(workspaceId: string): Promise<CandidateFitContext> {
    return this.fit.context(workspaceId)
  }
}
