import { knownMetrics } from '@apart/domain'
import type { EvaluatedListing } from '@apart/contracts'
import type { SummaryListing } from '@apart/domain'

/** Ce que la synthèse de `@apart/domain` lit d'une annonce vue. */
export function toSummaryListing(item: EvaluatedListing): SummaryListing {
  const metrics = knownMetrics(item.evaluation.metrics)
  return {
    id: item.listing.id,
    title: item.listing.title,
    status: item.listing.status,
    verdict: metrics.verdict,
    rentalVerdict: item.evaluation.rental.verdict,
    grossYield: metrics.grossYield,
    effort: metrics.effort,
    pricePerM2: metrics.pricePerM2,
    score: metrics.score,
    isNewForMe: item.isNewForMe,
    createdAt: item.listing.createdAt,
    tasks: item.tasks.map(task => ({
      done: task.done,
      createdAt: task.createdAt,
    })),
  }
}
