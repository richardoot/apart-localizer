import type { EvaluatedListing, ListingStatus, Verdict } from '@apart/contracts'
import { knownVerdict, precisionBadge, verdictLabel } from '@apart/domain'
import type { PrecisionTone } from '@apart/domain'
import { LISTING_STATUS_LABELS, VERDICT_COLORS } from './labels'

/** Les repères de la carte des annonces (ADR 0050) : couleurs, légende, groupes. */

export type MarkerColorBy = 'verdict' | 'status'

/** Pâle mais visible sur un plan clair (`--line` s'y confondait). */
const OUT_COLOR = 'color-mix(in srgb, var(--muted) 50%, var(--line))'

/** Une couleur par sens : « à visiter » et « visitée » se distinguent. */
export const STATUS_COLORS: Record<ListingStatus, string> = {
  to_validate: 'var(--ai)',
  to_study: 'var(--muted)',
  to_visit: 'var(--info)',
  visited: 'var(--accent)',
  offer_made: 'var(--warn)',
  offer_accepted: 'var(--good)',
  offer_refused: 'var(--bad)',
  discarded: OUT_COLOR,
  sold_or_withdrawn: OUT_COLOR,
}

/** Sans prix ou sans loyer : ni bon ni mauvais, « À confirmer ». */
const verdictColor = (verdict: Verdict | null): string =>
  verdict === null ? 'var(--info)' : VERDICT_COLORS[verdict]

export function markerColor(
  item: EvaluatedListing,
  colorBy: MarkerColorBy
): string {
  return colorBy === 'status'
    ? STATUS_COLORS[item.listing.status]
    : verdictColor(knownVerdict(item.evaluation.metrics))
}

export interface MarkerLegendEntry {
  color: string
  label: string
  count: number
}

/** La légende des couleurs : seulement celles qui sont sur la carte, avec leur nombre. */
export function markerLegend(
  items: readonly EvaluatedListing[],
  colorBy: MarkerColorBy
): MarkerLegendEntry[] {
  const order =
    colorBy === 'status'
      ? Object.keys(STATUS_COLORS)
      : [...Object.keys(VERDICT_COLORS), 'unknown']
  const entries = new Map<string, MarkerLegendEntry>()
  for (const item of items) {
    if (!item.listing.location.point) continue
    const status = item.listing.status
    const verdict = knownVerdict(item.evaluation.metrics)
    const key = colorBy === 'status' ? status : (verdict ?? 'unknown')
    const entry = entries.get(key) ?? {
      color: markerColor(item, colorBy),
      label:
        colorBy === 'status'
          ? LISTING_STATUS_LABELS[status]
          : verdictLabel(verdict),
      count: 0,
    }
    entry.count++
    entries.set(key, entry)
  }
  return [...entries.entries()]
    .sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
    .map(([, entry]) => entry)
}

export interface MarkerGroup {
  coordinates: [number, number]
  tone: PrecisionTone
  items: EvaluatedListing[]
}

/**
 * Les annonces placées au même endroit partagent un repère : deux annonces
 * du même quartier tombent sur son centre, et seule celle du dessus était
 * visible et cliquable.
 */
export function groupByPoint(
  items: readonly EvaluatedListing[]
): MarkerGroup[] {
  const groups = new Map<string, MarkerGroup>()
  for (const item of items) {
    const point = item.listing.location.point
    if (!point) continue
    const [lng, lat] = point.coordinates
    const tone = precisionBadge(item.listing.location).tone
    const key = `${tone}|${lng.toFixed(5)}|${lat.toFixed(5)}`
    const group = groups.get(key)
    if (group) group.items.push(item)
    else groups.set(key, { coordinates: [lng, lat], tone, items: [item] })
  }
  return [...groups.values()]
}
