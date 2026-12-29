import type {
  CandidateTriage,
  EvaluatedListing,
  ExplorationRecordResult,
  ListingDraft,
  SearchBrief,
} from '@apart/contracts'
import { knownMetrics, readingGaps } from '@apart/domain'

/**
 * Lot 38 (ADR 0056) : ce que les réponses de liste et d'écriture gardent
 * d'une annonce. Une page de quinze fiches complètes dépassait ce qu'un
 * client garde d'une réponse. Les chemins restent ceux de la fiche entière
 * (`listing.id`, `links[].id`, `evaluation.metrics.verdict`…), que
 * get_listing rend toujours.
 */

/** Les champs lourds ou internes d'une fiche, absents des réponses courtes. */
const HEAVY_FIELDS = new Set([
  'workspaceId',
  'createdById',
  'fieldSources',
  'openDataContext',
  'views',
  'portalPhotos',
  'description',
  'notes',
  'renovation',
  'contact',
])

/** Les derniers prix rendus après une écriture. */
const PRICE_EVENTS_MAX = 5

const isEmpty = (value: unknown): boolean =>
  value === null ||
  value === undefined ||
  (Array.isArray(value) && value.length === 0)

/** Sans les clés vides : un champ absent est un champ inconnu. */
function known<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => !isEmpty(v))
  ) as Partial<T>
}

/** Sans prix ou sans loyer, un indicateur est null : jamais 0 ni « Hors cible ». */
function shownMetrics(item: EvaluatedListing) {
  const metrics = knownMetrics(item.evaluation.metrics)
  return Object.fromEntries(
    Object.entries(metrics).map(([key, value]) => [
      key,
      Number.isNaN(value) ? null : value,
    ])
  ) as { [K in keyof typeof metrics]: (typeof metrics)[K] | null }
}

function compactFacts(
  listing: EvaluatedListing['listing'] | ListingDraft['listing']
): Record<string, unknown> {
  const { location, rentalPlan, ...rest } = listing
  return known({
    ...Object.fromEntries(
      Object.entries(rest).filter(([key]) => !HEAVY_FIELDS.has(key))
    ),
    location: known({
      addressRaw: location.addressRaw,
      district: location.district,
      commune: location.commune,
      precision: 'precision' in location ? location.precision : null,
    }),
    rentalPlan: rentalPlan
      ? known({ targetRent: rentalPlan.targetRent })
      : null,
  })
}

/** Une annonce en réponse courte ; la fiche entière : get_listing. */
export function compactListing(
  item: EvaluatedListing
): Record<string, unknown> {
  const { rental, targetPrice } = item.evaluation
  const metrics = shownMetrics(item)
  const fit = item.criteriaFit
  return {
    listing: compactFacts(item.listing),
    links: item.links.map(link =>
      known({
        id: link.id,
        portal: link.portal,
        url: link.url,
        price: link.price,
        online: link.online,
        primary: link.primary,
        lastCheckedAt: link.lastCheckedAt,
      })
    ),
    missing: readingGaps(item.listing).map(gap => gap.label),
    evaluation: {
      metrics: known({
        totalCost: metrics.totalCost,
        monthlyPayment: metrics.monthlyPayment,
        grossYield: metrics.grossYield,
        netYield: metrics.netYield,
        effort: metrics.effort,
        verdict: metrics.verdict,
      }),
      rental: { verdict: rental.verdict },
      targetPrice: { targetPrice: targetPrice.targetPrice },
    },
    criteriaFit: { level: fit.level, reasons: fit.reasons },
    ...known({
      lastCheck: item.lastCheck,
      decision: item.decision,
      duplicateQuestions: item.duplicateQuestions,
      criteriaChanges: item.criteriaChanges,
      sellers: item.sellers,
      mergedInto: item.mergedInto,
      distanceMeters: item.distanceMeters,
    }),
    ...(item.neverKept ? { neverKept: true } : {}),
    ...(item.isNewForMe ? { isNewForMe: true } : {}),
  }
}

/**
 * Une annonce qui vient d'être écrite : ses champs avec ceux que le serveur a
 * calculés (repère, plafond, loyer estimé), vides compris, et leur provenance,
 * sans les longs textes ; puis ses derniers prix.
 */
export function writtenListing(
  item: EvaluatedListing
): Record<string, unknown> {
  const compact = compactListing(item)
  return {
    ...compact,
    evaluation: {
      ...(compact.evaluation as object),
      metrics: shownMetrics(item),
    },
    listing: Object.fromEntries(
      Object.entries(item.listing).filter(
        ([key]) => key === 'fieldSources' || !HEAVY_FIELDS.has(key)
      )
    ),
    priceEvents: item.priceEvents.slice(0, PRICE_EVENTS_MAX),
  }
}

/**
 * La fiche entière (get_listing). Les prix des fiches fusionnées, utiles pour
 * négocier (« baissée deux fois ailleurs »), y sont en court et les derniers
 * seulement ; absents quand il n'y en a pas.
 */
export function listingDetail(item: EvaluatedListing): Record<string, unknown> {
  const { sourcePriceEvents, ...rest } = item
  return {
    ...rest,
    evaluation: { ...rest.evaluation, metrics: shownMetrics(item) },
    ...known({
      mergedPrices: sourcePriceEvents
        .filter(event => event.oldPrice !== null)
        .slice(0, PRICE_EVENTS_MAX)
        .map(({ mergedFrom, oldPrice, newPrice, occurredAt }) => ({
          mergedFrom,
          oldPrice,
          newPrice,
          occurredAt,
        })),
    }),
  }
}

/** Une annonce à valider sous l'ancien nom « brouillon », en réponse courte. */
export function compactDraft(draft: ListingDraft): Record<string, unknown> {
  return {
    id: draft.id,
    status: draft.status,
    updatedAt: draft.updatedAt,
    listing: compactFacts(draft.listing),
    missing: readingGaps(draft.listing).map(gap => gap.label),
    ...known({
      origin: draft.origin,
      portal: draft.portal,
      url: draft.url,
      dismissReason: draft.dismissReason,
      explorationId: draft.explorationId,
      decision: draft.decision,
      duplicates: draft.duplicates.map(d => ({
        listingId: d.listingId,
        title: d.title,
        score: d.score,
      })),
    }),
  }
}

/** Une annonce triée : la décision, pourquoi, et la fiche concernée. */
export function compactTriage(item: CandidateTriage): Record<string, unknown> {
  return known({
    index: item.index,
    url: item.url,
    title: item.title,
    outcome: item.outcome,
    why: item.why,
    fit: item.fit ? { level: item.fit.level } : null,
    listing: item.listing,
    draftId: item.draftId,
    alreadyPending: item.alreadyPending || null,
    duplicates: item.duplicates.map(d => ({
      listingId: d.listingId,
      title: d.title,
      score: d.score,
      certain: d.certain,
      reasons: d.reasons,
      differences: d.differences,
    })),
    warnings: item.warnings,
  })
}

/** Un enregistrement : le bilan, sans le compte rendu ligne à ligne. */
export function compactRecord(
  result: ExplorationRecordResult
): Record<string, unknown> {
  const e = result.exploration
  return {
    exploration: {
      id: e.id,
      finishedAt: e.finishedAt,
      summary: e.summary,
      counts: e.counts,
      portals: e.portals,
      bilan: e.bilan,
      outDigest: e.outDigest,
    },
    replayed: result.replayed,
    drafts: result.drafts,
    checks: result.checks,
    attached: result.attached,
    persisted: result.persisted,
  }
}

/** Le brief sans les recherches par critère : `searches` les donne, réunies. */
export function compactBrief(brief: SearchBrief): Record<string, unknown> {
  const { recentExplorations: _recent, criteria, ...rest } = brief
  return {
    ...rest,
    criteria: criteria.map(({ portals, ...c }) => ({
      ...c,
      portals: portals.map(p => ({
        portal: p.portal,
        enabled: p.enabled,
        lastRun: p.lastRun,
      })),
    })),
  }
}
