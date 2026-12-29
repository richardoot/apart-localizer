/**
 * La règle des doublons d'avant le lot 35 (ADR 0041), figée ici pour comparer
 * l'avant et l'après sur le corpus (`duplicate-corpus.spec.ts`). Jamais
 * importée par le code de l'application ; ne pas corriger.
 */
import { normalizeCommune, withinPercent } from '@apart/contracts'
import type {
  DpeClass,
  DuplicateProbe,
  DuplicateReason,
  LocationPrecision,
} from '@apart/contracts'
import {
  addressKey,
  cleanReference,
  formatEuros,
  isCertainMatch,
  linkIdentity,
  referenceKey,
  referenceReason,
  rowLinkKeys,
  sameAgency,
} from '../../src/index.js'
import type { DuplicateRow } from '../../src/index.js'

const DUPLICATE_TOLERANCES = {
  surface: 0.03,
  price: 0.05,
  nearbyMeters: 50,
  nearbySurface: 0.05,
  contradictionSurface: 0.05,
  contradictionDpeClasses: 2,
  contradictionYears: 3,
  contradictionZoneGapMeters: 500,
} as const
const DUPLICATE_SCORES = { minimum: 0.5, blocking: 0.7 } as const

const m2 = (value: number | null): string =>
  value === null ? 'surface inconnue' : `${value} m²`

/** Les faits de la sonde qu'un motif probable doit respecter. */
type ProbeFacts = Partial<DuplicateProbe>

const DPE_ORDER: readonly DpeClass[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G']

function known<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined
}

function relativeGap(a: number, b: number): number {
  const max = Math.max(Math.abs(a), Math.abs(b))
  return max === 0 ? 0 : Math.abs(a - b) / max
}

function floorText(floor: number): string {
  if (floor === 0) return 'rez-de-chaussée'
  return floor === 1 ? '1er étage' : `${floor}e étage`
}

const rooms = (value: number): string => `${value} pièce${value > 1 ? 's' : ''}`

/** Un repère approché (rue, centre du quartier, centre de la commune) ne dit pas qui est voisin. */
function approximate(precision: LocationPrecision | null | undefined): boolean {
  return (
    precision === 'street' ||
    precision === 'district' ||
    precision === 'commune'
  )
}

/** « 700 m », « 2,4 km » (au mètre près ne voudrait rien dire entre deux contours). */
function gapText(meters: number): string {
  if (meters < 1000) return `${Math.round(meters / 10) * 10} m`
  return `${String(Math.round(meters / 100) / 10).replace('.', ',')} km`
}

/**
 * Même agence, autre référence : deux mandats de la même agence, donc deux
 * biens (les trois lots d'un même immeuble chez la même agence). Null si une
 * agence de la fiche a la même référence, ou si rien n'est comparable.
 */
function otherReferenceSameAgency(
  probe: ProbeFacts,
  row: DuplicateRow
): string | null {
  if (probe.sellerType === 'private') return null
  const probeKey = referenceKey(probe.reference)
  if (!probeKey || !probe.sellerName) return null
  let contradiction: string | null = null
  for (const seller of [row, ...(row.otherSellers ?? [])]) {
    if (seller.sellerType === 'private') continue
    if (!sameAgency(probe.sellerName, seller.sellerName)) continue
    const rowKey =
      seller.sellerReferenceKey ?? referenceKey(seller.sellerReference)
    if (!rowKey) continue
    if (rowKey === probeKey) return null
    contradiction ??= `Même agence (« ${seller.sellerName} »), autre référence : ${cleanReference(seller.sellerReference) ?? rowKey} contre ${cleanReference(probe.reference) ?? probeKey}`
  }
  return contradiction
}

/**
 * Ce qui contredit le doublon, fait par fait, connu des deux côtés : un autre
 * nombre de pièces, un autre étage, une surface à plus de 5 %, un DPE à deux
 * classes ou plus, une construction à plus de trois ans, la même agence avec
 * une autre référence, deux lieux à plus de 500 m (`zoneGapMeters`, mesuré
 * par PostGIS entre les contours ou les points, `measurableZone` des deux
 * côtés). Chaque phrase est écrite du point de vue de l'annonce
 * suivie (« 4 pièces contre 3 » : elle en a 4).
 */
function duplicateContradictions(
  probe: ProbeFacts,
  row: DuplicateRow,
  zoneGapMeters?: number
): string[] {
  const t = DUPLICATE_TOLERANCES
  const found: string[] = []
  if (known(probe.rooms) && known(row.rooms) && probe.rooms !== row.rooms) {
    found.push(`${rooms(row.rooms)} contre ${probe.rooms}`)
  }
  if (known(probe.floor) && known(row.floor) && probe.floor !== row.floor) {
    found.push(`Au ${floorText(row.floor)}, pas au ${floorText(probe.floor)}`)
  }
  if (
    known(probe.surface) &&
    known(row.surface) &&
    probe.surface > 0 &&
    row.surface > 0 &&
    relativeGap(probe.surface, row.surface) > t.contradictionSurface
  ) {
    found.push(`${m2(row.surface)} contre ${m2(probe.surface)}`)
  }
  if (known(probe.dpeClass) && known(row.dpeClass)) {
    const gap = Math.abs(
      DPE_ORDER.indexOf(probe.dpeClass) - DPE_ORDER.indexOf(row.dpeClass)
    )
    if (gap >= t.contradictionDpeClasses) {
      found.push(`DPE ${row.dpeClass} contre ${probe.dpeClass}`)
    }
  }
  if (
    known(probe.constructionYear) &&
    known(row.constructionYear) &&
    Math.abs(probe.constructionYear - row.constructionYear) >
      t.contradictionYears
  ) {
    found.push(
      `Construit en ${row.constructionYear}, pas en ${probe.constructionYear}`
    )
  }
  const reference = otherReferenceSameAgency(probe, row)
  if (reference) found.push(reference)
  if (
    zoneGapMeters !== undefined &&
    zoneGapMeters > t.contradictionZoneGapMeters
  ) {
    found.push(`Au moins ${gapText(zoneGapMeters)} entre les deux lieux`)
  }
  return found
}

/**
 * Les petites différences qui rendent un doublon moins probable, chacune avec
 * ce qu'elle retire au score : un DPE à une classe (0,15), un prix à plus de
 * 5 % (0,15).
 */
function duplicateDifferences(
  probe: ProbeFacts,
  row: DuplicateRow
): { text: string; penalty: number }[] {
  const found: { text: string; penalty: number }[] = []
  if (known(probe.dpeClass) && known(row.dpeClass)) {
    const gap = Math.abs(
      DPE_ORDER.indexOf(probe.dpeClass) - DPE_ORDER.indexOf(row.dpeClass)
    )
    if (gap === 1) {
      found.push({
        text: `DPE ${row.dpeClass} contre ${probe.dpeClass}`,
        penalty: 0.15,
      })
    }
  }
  if (
    known(probe.price) &&
    probe.price > 0 &&
    row.price > 0 &&
    relativeGap(probe.price, row.price) > DUPLICATE_TOLERANCES.price
  ) {
    found.push({
      text: `${formatEuros(row.price)} contre ${formatEuros(probe.price)}`,
      penalty: 0.15,
    })
  }
  return found
}

/**
 * Les motifs bruts, avant les contradictions, dans l'ordre de force : même
 * lien (1), même agence et même référence (1), même référence autre agence
 * (0,85), même adresse au numéro (0,9), même commune avec surface à ±3 % et
 * prix à ±5 % (0,8, moins selon l'écart), deux repères à l'adresse à moins
 * de 50 m avec surface à ±5 % (0,7).
 */
function rawDuplicateReasons(
  probe: DuplicateProbe,
  row: DuplicateRow,
  distanceMeters: number | undefined
): DuplicateReason[] {
  const reasons: DuplicateReason[] = []

  const probeUrl = linkIdentity(probe.url)
  if (probeUrl && rowLinkKeys(row).has(probeUrl)) {
    reasons.push({
      kind: 'same_url',
      score: 1,
      detail: `Même lien : ${probeUrl}`,
    })
  }

  const reference = referenceReason(probe, row)
  if (reference) reasons.push(reference)

  const probeCommune = normalizeCommune(probe.commune)
  const rowCommune = normalizeCommune(row.commune)
  const communesDiffer =
    probeCommune !== null && rowCommune !== null && probeCommune !== rowCommune

  // Une rue sans numéro n'est pas une adresse : tout un immeuble, toute une rue.
  const probeAddress = addressKey(probe.address, probe.commune ?? row.commune)
  if (probeAddress && hasNumber(probeAddress) && !communesDiffer) {
    const rowAddresses = [row.addressRaw, row.addressNormalized]
      .map(address => addressKey(address, row.commune))
      .filter((a): a is string => a !== null)
    if (rowAddresses.includes(probeAddress)) {
      reasons.push({
        kind: 'same_address',
        score: 0.9,
        detail: `Même adresse : ${row.addressRaw ?? row.addressNormalized ?? probe.address}`,
      })
    }
  }

  if (
    probeCommune !== null &&
    probeCommune === rowCommune &&
    withinPercent(probe.surface, row.surface, DUPLICATE_TOLERANCES.surface) &&
    withinPercent(probe.price, row.price, DUPLICATE_TOLERANCES.price)
  ) {
    // Au bord des tolérances, la ressemblance est moins forte (0,6 au pire).
    const surfaceGap =
      relativeGap(probe.surface ?? 0, row.surface ?? 0) /
      DUPLICATE_TOLERANCES.surface
    const priceGap =
      relativeGap(probe.price ?? 0, row.price) / DUPLICATE_TOLERANCES.price
    reasons.push({
      kind: 'same_commune_price_surface',
      score: round2(0.8 - 0.1 * surfaceGap - 0.1 * priceGap),
      detail: `${row.commune} : ${m2(row.surface)} contre ${m2(probe.surface ?? null)}, ${formatEuros(row.price)} contre ${formatEuros(probe.price ?? 0)}`,
    })
  }

  if (
    distanceMeters !== undefined &&
    distanceMeters <= DUPLICATE_TOLERANCES.nearbyMeters &&
    !approximate(probe.precision) &&
    !approximate(row.locationPrecision) &&
    withinPercent(
      probe.surface,
      row.surface,
      DUPLICATE_TOLERANCES.nearbySurface
    )
  ) {
    reasons.push({
      kind: 'nearby_similar',
      score: 0.7,
      detail: `À ${Math.round(distanceMeters)} m, ${m2(row.surface)} contre ${m2(probe.surface ?? null)}`,
    })
  }
  return reasons
}

const round2 = (value: number): number => Math.round(value * 100) / 100

/** Une clé d'adresse qui porte un numéro (« 12 forum rue »). */
function hasNumber(key: string): boolean {
  return key.split(' ').some(word => /^\d+[a-z]?$/.test(word))
}

/** Les motifs, les contradictions et les différences d'une annonce face à la sonde. */
interface DuplicateAssessment {
  reasons: DuplicateReason[]
  /** Les faits qui disent que ce n'est pas le même bien. */
  contradictions: string[]
  /** Ce qui diffère encore (petites différences, contradictions d'un doublon certain). */
  differences: string[]
}

/**
 * Le jugement complet (ADR 0041) : un motif certain (même lien, même agence
 * et même référence) le reste, ses contradictions sont dites ; sans motif
 * certain, une contradiction écarte tout, et les petites différences
 * baissent le score de chaque motif, gardé à partir de
 * `DUPLICATE_SCORES.minimum`.
 */
export function legacyAssessDuplicate(
  probe: DuplicateProbe,
  row: DuplicateRow,
  distanceMeters: number | undefined,
  zoneGapMeters?: number
): DuplicateAssessment {
  const raw = rawDuplicateReasons(probe, row, distanceMeters)
  if (raw.length === 0)
    return { reasons: [], contradictions: [], differences: [] }
  const contradictions = duplicateContradictions(probe, row, zoneGapMeters)
  if (isCertainMatch(raw)) {
    return {
      reasons: raw,
      contradictions,
      differences: [
        ...contradictions,
        ...duplicateDifferences(probe, row).map(d => d.text),
      ],
    }
  }
  if (contradictions.length > 0) {
    return { reasons: [], contradictions, differences: [] }
  }
  const differences = duplicateDifferences(probe, row)
  const penalty = differences.reduce((sum, d) => sum + d.penalty, 0)
  const reasons = raw
    .map(reason => ({ ...reason, score: round2(reason.score - penalty) }))
    .filter(reason => reason.score >= DUPLICATE_SCORES.minimum)
  return {
    reasons,
    contradictions,
    differences: reasons.length ? differences.map(d => d.text) : [],
  }
}
