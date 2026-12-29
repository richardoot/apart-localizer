import { DUPLICATE_TOLERANCES, normalizeCommune } from '@apart/contracts'
import type {
  DpeClass,
  DuplicateReason,
  LocationPrecision,
  SimilarReasonKind,
} from '@apart/contracts'
import { formatEuros } from './format.js'
import { linkIdentity } from './listing-urls.js'
import {
  addressKey,
  probeSellers,
  referenceReason,
  rowLinkKeys,
} from './duplicate-facts.js'
import type { DuplicateRow, ProbeFacts } from './duplicate-facts.js'
import {
  fingerprintSimilarity,
  foldSentence,
  sharedPhotos,
  textFingerprint,
} from './listing-text.js'
import {
  cleanReference,
  isNetworkName,
  referenceKey,
  sameAgency,
} from './seller.js'

/**
 * Lot 35 (ADR 0053) : le poids de chaque fait connu des deux côtés. Un fait
 * rare qui concorde pèse lourd (234 567 €, 1 234 € de charges, la même date
 * de DPE) ; un fait commun pèse peu (3 pièces, DPE D, 200 000 €). Un fait qui
 * diffère est une contradiction forte (`strong`) ou une différence
 * explicable. Un fait inconnu d'un côté ne pèse rien, sauf la commune. Les
 * poids sont calés sur le corpus synthétique
 * (`test/fixtures/duplicate-corpus.ts`), qui verrouille précision et rappel.
 */

export interface DuplicateFact {
  kind: SimilarReasonKind
  /** Positif : concorde ; négatif : diffère ; 0 : dit sans peser. */
  points: number
  /** En français, du point de vue de l'annonce suivie. */
  text: string
  /** Vrai si le fait concorde (une surface à 2 % près concorde). */
  agrees: boolean
  /** Une contradiction forte : seule une preuve l'atténue. */
  strong?: boolean
  /** Une preuve : elle ne se partage guère entre deux biens différents. */
  proof?: boolean
  /** Un fait manquant, pas une différence. */
  missing?: boolean
}

export interface DuplicateEvidence {
  facts: DuplicateFact[]
  /** Les motifs, du plus fort au plus faible ; leur note vient du verdict. */
  reasons: DuplicateReason[]
}

const DPE_ORDER: readonly DpeClass[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G']
const DAY = 10

function known<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined
}

function positive(value: number | null | undefined): value is number {
  return known(value) && value > 0
}

function relativeGap(a: number, b: number): number {
  return Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b), 1)
}

const m2 = (value: number): string => `${String(value).replace('.', ',')} m²`
const roomsText = (value: number): string =>
  `${value} pièce${value > 1 ? 's' : ''}`

function floorText(floor: number): string {
  if (floor === 0) return 'rez-de-chaussée'
  return floor === 1 ? '1er étage' : `${floor}e étage`
}

/** « 40 m », « 1,2 km ». */
export function distanceText(meters: number): string {
  if (meters < 1000) return `${Math.round(meters / 10) * 10 || 10} m`
  return `${String(Math.round(meters / 100) / 10).replace('.', ',')} km`
}

/** Un repère approché (rue, centre du quartier ou de la commune) ne dit pas qui est voisin. */
function approximate(precision: LocationPrecision | null | undefined): boolean {
  return (
    precision === 'street' ||
    precision === 'district' ||
    precision === 'commune'
  )
}

/** Plus un montant est rond, moins il distingue. */
function roundness(value: number): 'exact' | 'hundreds' | 'thousands' {
  if (value % 1000 === 0) return 'thousands'
  return value % 100 === 0 ? 'hundreds' : 'exact'
}

// --- Le bien ---------------------------------------------------------------

function surfaceFact(probe: ProbeFacts, row: DuplicateRow): DuplicateFact[] {
  if (!positive(probe.surface) || !positive(row.surface)) return []
  const a = probe.surface
  const b = row.surface
  const gap = relativeGap(a, b)
  const fact = (points: number, text: string): DuplicateFact => ({
    kind: 'surface',
    points,
    text,
    agrees: points > 0,
  })
  const versus = `${m2(b)} contre ${m2(a)}`
  if (a === b) {
    return [fact(Number.isInteger(a) ? 1.5 : 2.8, `Même surface (${m2(b)})`)]
  }
  const rounds = (x: number, y: number) =>
    Number.isInteger(x) && [Math.floor(y), Math.ceil(y)].includes(x)
  if (rounds(a, b) || rounds(b, a)) {
    return [fact(1.3, `${versus}, à l’arrondi près`)]
  }
  if (gap <= 0.01) return [fact(0.9, versus)]
  if (gap <= DUPLICATE_TOLERANCES.surface) return [fact(0.4, versus)]
  // La surface au sol d'un côté, la surface Carrez de l'autre.
  const floorArea = (total: number | null | undefined, surface: number) =>
    positive(total) && relativeGap(total, surface) <= 0.01
  if (floorArea(probe.surfaceTotal, b) || floorArea(row.surfaceTotal, a)) {
    return [fact(1, `${versus} : surface au sol d’un côté, Carrez de l’autre`)]
  }
  if (gap <= DUPLICATE_TOLERANCES.nearbySurface) return [fact(-0.5, versus)]
  if (gap <= DUPLICATE_TOLERANCES.contradictionSurface) {
    return [fact(-2, versus)]
  }
  return [{ ...fact(-4.5, versus), strong: true }]
}

/** Les prix d'une annonce hors honoraires, quand ils sont connus. */
function netPrices(
  price: number,
  fees: {
    feesAmount?: number | null | undefined
    feesPercent?: number | null | undefined
  }
): number[] {
  const nets: number[] = []
  if (positive(fees.feesAmount) && fees.feesAmount < price * 0.2) {
    nets.push(price - fees.feesAmount)
  }
  if (positive(fees.feesPercent) && fees.feesPercent < 0.2) {
    nets.push(price / (1 + fees.feesPercent))
  }
  return nets
}

function priceFact(probe: ProbeFacts, row: DuplicateRow): DuplicateFact[] {
  if (!positive(probe.price) || !positive(row.price)) return []
  const a = probe.price
  const b = row.price
  const gap = relativeGap(a, b)
  const fact = (points: number, text: string): DuplicateFact => ({
    kind: 'price',
    points,
    text,
    agrees: points > 0,
  })
  if (Math.abs(a - b) < 1) {
    const points = { exact: 3.2, hundreds: 2.4, thousands: 1.8 }[roundness(b)]
    return [fact(points, `Même prix (${formatEuros(b)})`)]
  }
  const versus = `${formatEuros(b)} contre ${formatEuros(a)}`
  const close = (x: number, y: number) => relativeGap(x, y) < 0.002
  if (
    (probe.previousPrices ?? []).some(p => close(p, b)) ||
    (row.previousPrices ?? []).some(p => close(p, a))
  ) {
    return [fact(1.8, `${versus} : un prix déjà affiché pour ce bien`)]
  }
  const netA = netPrices(a, probe)
  const netB = netPrices(b, row)
  if (
    netA.some(p => close(p, b)) ||
    netB.some(p => close(p, a)) ||
    netA.some(x => netB.some(y => close(x, y)))
  ) {
    return [fact(1.8, `${versus} : le même prix hors honoraires`)]
  }
  if (gap <= 0.01) return [fact(0.8, versus)]
  if (gap <= DUPLICATE_TOLERANCES.price) return [fact(0.3, versus)]
  if (gap <= 0.15) return [fact(-1, versus)]
  if (gap <= DUPLICATE_TOLERANCES.contradictionPrice)
    return [fact(-2.5, versus)]
  return [{ ...fact(-4, versus), strong: true }]
}

function roomsFact(probe: ProbeFacts, row: DuplicateRow): DuplicateFact[] {
  if (!known(probe.rooms) || !known(row.rooms)) return []
  const gap = Math.abs(probe.rooms - row.rooms)
  if (gap === 0) {
    return [
      {
        kind: 'rooms',
        points: row.rooms >= 5 ? 0.7 : 0.3,
        text: `Même nombre de pièces (${row.rooms})`,
        agrees: true,
      },
    ]
  }
  const strong = gap >= DUPLICATE_TOLERANCES.contradictionRooms
  return [
    {
      kind: 'rooms',
      // Un T4 dont une cloison est tombée s'annonce en trois ou quatre pièces.
      points: strong ? -4 : -1.3,
      text: `${roomsText(row.rooms)} contre ${probe.rooms}`,
      agrees: false,
      ...(strong ? { strong } : {}),
    },
  ]
}

function floorFacts(probe: ProbeFacts, row: DuplicateRow): DuplicateFact[] {
  const facts: DuplicateFact[] = []
  if (known(probe.floor) && known(row.floor)) {
    const gap = Math.abs(probe.floor - row.floor)
    if (gap === 0) {
      facts.push({
        kind: 'floor',
        points: row.floor >= 5 ? 1.2 : 0.6,
        text: `Même étage (${floorText(row.floor)})`,
        agrees: true,
      })
    } else {
      const strong = gap >= DUPLICATE_TOLERANCES.contradictionFloors
      // Rez-de-jardin, entresol, « premier niveau » : 0 ou 1 selon l'agence.
      const ground = Math.min(probe.floor, row.floor) <= 0
      facts.push({
        kind: 'floor',
        points: strong ? -4 : ground ? -0.8 : -2.2,
        text: `Au ${floorText(row.floor)}, pas au ${floorText(probe.floor)}`,
        agrees: false,
        ...(strong ? { strong } : {}),
      })
    }
  }
  if (positive(probe.floorsTotal) && positive(row.floorsTotal)) {
    const gap = Math.abs(probe.floorsTotal - row.floorsTotal)
    if (gap === 0) {
      facts.push({
        kind: 'floors_total',
        points: row.floorsTotal >= 6 ? 0.6 : 0.3,
        text: `Même immeuble de ${row.floorsTotal} étage${row.floorsTotal > 1 ? 's' : ''}`,
        agrees: true,
      })
    } else if (gap >= 3) {
      facts.push({
        kind: 'floors_total',
        points: -1.2,
        text: `Immeuble de ${row.floorsTotal} étages, pas de ${probe.floorsTotal}`,
        agrees: false,
      })
    }
  }
  return facts
}

const dayOf = (iso: string | null | undefined): string | null =>
  iso ? iso.slice(0, DAY) : null

function dpeFacts(probe: ProbeFacts, row: DuplicateRow): DuplicateFact[] {
  const facts: DuplicateFact[] = []
  const probeNumber = referenceKey(probe.dpeNumber)
  const rowNumber = referenceKey(row.dpeNumber)
  const sameNumber = probeNumber !== null && probeNumber === rowNumber
  const probeDay = dayOf(probe.dpeDate)
  const rowDay = dayOf(row.dpeDate)
  const sameDay = probeDay !== null && probeDay === rowDay
  const redone = probeDay !== null && rowDay !== null && probeDay !== rowDay
  const sameMeasure =
    positive(probe.dpeConsumption) &&
    positive(row.dpeConsumption) &&
    Math.round(probe.dpeConsumption) === Math.round(row.dpeConsumption)

  if (known(probe.dpeClass) && known(row.dpeClass)) {
    const gap = Math.abs(
      DPE_ORDER.indexOf(probe.dpeClass) - DPE_ORDER.indexOf(row.dpeClass)
    )
    if (gap === 0) {
      facts.push({
        kind: 'dpe',
        points: ['C', 'D'].includes(row.dpeClass) ? 0.4 : 0.7,
        text: `Même DPE (${row.dpeClass})`,
        agrees: true,
      })
    } else {
      const strong =
        gap >= DUPLICATE_TOLERANCES.contradictionDpeClasses && !redone
      const points = gap === 1 ? -0.8 : gap === 2 ? -2.2 : -4
      facts.push({
        kind: 'dpe',
        points: redone ? points / 2 : points,
        text: `DPE ${row.dpeClass} contre ${probe.dpeClass}${redone ? ', refait entre-temps' : ''}`,
        agrees: false,
        ...(strong ? { strong } : {}),
      })
    }
  }
  if (sameNumber) {
    facts.push({
      kind: 'dpe_measure',
      points: 6,
      text: `Même numéro de DPE (${row.dpeNumber})`,
      agrees: true,
      proof: true,
    })
  } else if (sameDay || sameMeasure) {
    const parts = [
      sameDay ? `du ${rowDay?.split('-').reverse().join('/')}` : null,
      sameMeasure ? `à ${Math.round(row.dpeConsumption ?? 0)} kWh/m²` : null,
    ].filter(Boolean)
    facts.push({
      kind: 'dpe_measure',
      // Une même consommation seule arrive entre deux biens ; une même date, rarement.
      points: sameDay && sameMeasure ? 4 : sameDay ? 2 : 1.2,
      text: `Même diagnostic DPE ${parts.join(', ')}`,
      agrees: true,
      ...(sameDay && sameMeasure ? { proof: true } : {}),
    })
  }
  return facts
}

function buildingFacts(probe: ProbeFacts, row: DuplicateRow): DuplicateFact[] {
  const facts: DuplicateFact[] = []
  if (known(probe.constructionYear) && known(row.constructionYear)) {
    const gap = Math.abs(probe.constructionYear - row.constructionYear)
    facts.push(
      gap <= 2
        ? {
            kind: 'year',
            points: gap === 0 ? 0.8 : 0.2,
            text:
              gap === 0
                ? `Même année de construction (${row.constructionYear})`
                : `Construit en ${row.constructionYear} ou ${probe.constructionYear}`,
            agrees: true,
          }
        : {
            kind: 'year',
            points: gap <= 20 ? -0.6 : -1.5,
            text: `Construit en ${row.constructionYear}, pas en ${probe.constructionYear}`,
            agrees: false,
          }
    )
  }
  if (positive(probe.lotsCount) && positive(row.lotsCount)) {
    const same = probe.lotsCount === row.lotsCount
    if (same || relativeGap(probe.lotsCount, row.lotsCount) > 0.2) {
      facts.push({
        kind: 'lots',
        points: same ? (row.lotsCount >= 10 ? 1.4 : 0.6) : -0.4,
        text: same
          ? `Même copropriété de ${row.lotsCount} lots`
          : `${row.lotsCount} lots contre ${probe.lotsCount}`,
        agrees: same,
      })
    }
  }
  return facts
}

/** Un montant annuel : exact, il distingue ; voisin, à peine. */
function amountFact(
  kind: 'charges' | 'property_tax',
  label: string,
  a: number | null | undefined,
  b: number | null | undefined
): DuplicateFact[] {
  if (!positive(a) || !positive(b)) return []
  const gap = relativeGap(a, b)
  if (gap < 0.003) {
    return [
      {
        kind,
        points: roundness(b) === 'exact' ? 2 : 1.1,
        text: `${label} identiques (${formatEuros(b)} par an)`,
        agrees: true,
      },
    ]
  }
  if (gap > 0.1 && gap <= 0.4) return []
  return [
    {
      kind,
      points: gap <= 0.1 ? 0.3 : -0.4,
      text: `${label} : ${formatEuros(b)} contre ${formatEuros(a)} par an`,
      agrees: gap <= 0.1,
    },
  ]
}

// --- Le lieu ---------------------------------------------------------------

/** Une clé d'adresse qui porte un numéro (« 12 forum rue »). */
function numbersOf(key: string): string[] {
  return key.split(' ').filter(word => /^\d+[a-z]?$/.test(word))
}

const STREET_TYPES = new Set([
  'rue',
  'avenue',
  'boulevard',
  'place',
  'allee',
  'chemin',
  'cours',
  'impasse',
  'quai',
  'route',
  'square',
  'residence',
])

function compareAddresses(
  probe: ProbeFacts,
  row: DuplicateRow
): 'same' | 'same_street' | 'other' | null {
  const a = addressKey(probe.address, probe.commune ?? row.commune)
  const keys = [row.addressRaw, row.addressNormalized]
    .map(address => addressKey(address, row.commune ?? probe.commune))
    .filter((key): key is string => key !== null)
  if (!a || keys.length === 0) return null
  const numbers = numbersOf(a)
  const names = (key: string) =>
    key.split(' ').filter(word => !/^\d/.test(word) && !STREET_TYPES.has(word))
  let result: 'same_street' | 'other' | null = null
  for (const b of keys) {
    const other = numbersOf(b)
    const [small, large] =
      names(a).length <= names(b).length
        ? [names(a), names(b)]
        : [names(b), names(a)]
    const sameStreet =
      small.length > 0 && small.every(word => large.includes(word))
    if (sameStreet && numbers.length > 0 && other.length > 0) {
      if (numbers.some(n => other.includes(n))) return 'same'
      result = 'other'
    } else if (sameStreet) {
      result ??= 'same_street'
    } else if (numbers.length > 0 && other.length > 0) {
      result ??= 'other'
    }
  }
  return result
}

function placeFacts(
  probe: ProbeFacts,
  row: DuplicateRow,
  distanceMeters: number | undefined,
  zoneGapMeters: number | undefined
): { facts: DuplicateFact[]; address: boolean; nearby: boolean } {
  const facts: DuplicateFact[] = []
  const a = normalizeCommune(probe.commune)
  const b = normalizeCommune(row.commune)
  const differ = a !== null && b !== null && a !== b
  if (a === null || b === null) {
    if (a !== b) {
      facts.push({
        kind: 'commune',
        points: -0.3,
        text: 'Commune inconnue d’un côté',
        agrees: false,
        missing: true,
      })
    }
  } else {
    facts.push({
      kind: 'commune',
      // En limite de commune, un portail met parfois le bien chez la voisine.
      points: differ ? -2 : 0,
      text: differ
        ? `Autre commune : ${row.commune}`
        : `Même commune (${row.commune})`,
      agrees: !differ,
    })
  }

  const probeDistrict = foldSentence(probe.district)
  const rowDistrict = foldSentence(row.district)
  if (probeDistrict && rowDistrict) {
    const same =
      probeDistrict.includes(rowDistrict) || rowDistrict.includes(probeDistrict)
    facts.push({
      kind: 'district',
      // Les portails ne nomment pas le même quartier : un autre nom ne dit rien.
      points: same ? 0.5 : 0,
      text: same
        ? `Même quartier (${row.district})`
        : `Autre quartier : ${row.district}`,
      agrees: same,
    })
  }

  const address = differ ? null : compareAddresses(probe, row)
  if (address === 'same') {
    facts.push({
      kind: 'same_address',
      points: 3.2,
      text: `Même adresse : ${row.addressRaw ?? row.addressNormalized}`,
      agrees: true,
    })
  } else if (address === 'same_street') {
    facts.push({
      kind: 'same_address',
      points: 1.2,
      text: `Même rue : ${row.addressRaw ?? row.addressNormalized}`,
      agrees: true,
    })
  } else if (address === 'other') {
    facts.push({
      kind: 'same_address',
      points: -2.5,
      text: `Autre adresse : ${row.addressRaw ?? row.addressNormalized}`,
      agrees: false,
    })
  }

  let nearby = false
  if (distanceMeters !== undefined) {
    const precise =
      !approximate(probe.precision) && !approximate(row.locationPrecision)
    nearby = precise && distanceMeters <= DUPLICATE_TOLERANCES.nearbyMeters
    facts.push({
      kind: 'distance',
      // L'adresse déjà reconnue dit la même chose que le voisinage.
      points: nearby ? (address === 'same' ? 0 : 2.4) : 0,
      text: nearby
        ? `Au même endroit (à ${distanceText(distanceMeters)})`
        : `À ${distanceText(distanceMeters)}`,
      agrees: distanceMeters <= 500,
    })
  }
  if (
    zoneGapMeters !== undefined &&
    zoneGapMeters > DUPLICATE_TOLERANCES.contradictionZoneGapMeters
  ) {
    facts.push({
      kind: 'distance',
      points: -4,
      text: `Au moins ${distanceText(zoneGapMeters)} entre les deux lieux`,
      agrees: false,
      strong: true,
    })
  }
  return { facts, address: address === 'same', nearby }
}

// --- Qui vend, et ce qui est publié ----------------------------------------

/** Le numéro commun à deux références d'une même agence (« AA1-70707 », « BB1-70707 »). */
function referenceCore(key: string): string | null {
  const digits = (key.match(/\d{4,}/g) ?? []).sort(
    (a, b) => b.length - a.length
  )[0]
  return digits ?? null
}

function sellerFacts(
  probe: ProbeFacts,
  row: DuplicateRow
): { facts: DuplicateFact[]; sameAgency: boolean; otherReference: boolean } {
  let shared: string | null = null
  let other: string | null = null
  let network = false
  let core: string | null = null
  for (const own of probeSellers(probe)) {
    if (own.sellerType === 'private') continue
    for (const seller of [row, ...(row.otherSellers ?? [])]) {
      if (seller.sellerType === 'private') continue
      if (!sameAgency(own.sellerName, seller.sellerName)) continue
      shared ??= seller.sellerName ?? null
      const a = referenceKey(own.reference)
      const b =
        seller.sellerReferenceKey ?? referenceKey(seller.sellerReference)
      if (!a || !b) continue
      if (a === b) return { facts: [], sameAgency: true, otherReference: false }
      const pair = `${cleanReference(seller.sellerReference) ?? b} contre ${cleanReference(own.reference) ?? a}`
      const number = referenceCore(a)
      if (number && number === referenceCore(b)) core ??= pair
      other ??= pair
      network ||= [own.sellerName, seller.sellerName].some(name =>
        isNetworkName(name)
      )
    }
  }
  if (!shared) return { facts: [], sameAgency: false, otherReference: false }
  if (core) {
    return {
      facts: [
        {
          kind: 'same_agency',
          points: 4,
          text: `Même agence (« ${shared} »), même numéro de référence : ${core}`,
          agrees: true,
        },
      ],
      sameAgency: true,
      otherReference: false,
    }
  }
  if (other) {
    return {
      facts: [
        {
          kind: 'same_agency',
          points: network ? -1 : -3,
          text: `Même ${network ? 'réseau' : 'agence'} (« ${shared} »), autre référence : ${other}`,
          agrees: false,
        },
      ],
      sameAgency: !network,
      otherReference: true,
    }
  }
  return {
    facts: [
      {
        kind: 'same_agency',
        points: 0.4,
        text: `Même agence (« ${shared} »)`,
        agrees: true,
      },
    ],
    sameAgency: true,
    otherReference: false,
  }
}

/** Une référence assez longue, avec un chiffre, écrite dans la description de l'autre. */
function citedReference(
  references: readonly (string | null | undefined)[],
  description: string | null | undefined
): string | null {
  if (!description) return null
  const words = foldSentence(description).toUpperCase().split(' ')
  for (const reference of references) {
    const key = referenceKey(reference)
    if (!key || key.length < 5 || !/\d/.test(key)) continue
    // Un nombre seul peut être un prix, un code postal ou une année.
    if (/^\d+$/.test(key) && key.length < 7) continue
    for (let i = 0; i < words.length; i += 1) {
      let joined = ''
      for (let j = i; j < words.length && joined.length < key.length; j += 1) {
        joined += words[j]
        if (joined === key) return cleanReference(reference) ?? key
      }
    }
  }
  return null
}

const fingerprints = new WeakMap<object, ReadonlySet<string>>()

/** L'empreinte d'une description, calculée une fois par annonce comparée. */
function fingerprintOf(source: {
  description?: string | null | undefined
}): ReadonlySet<string> {
  const cached = fingerprints.get(source)
  if (cached) return cached
  const computed = textFingerprint(source.description)
  fingerprints.set(source, computed)
  return computed
}

/** Deux annonces de la même agence partagent des phrases sans être le même bien. */
function publishedFacts(
  probe: ProbeFacts,
  row: DuplicateRow,
  seller: { sameAgency: boolean; otherReference: boolean }
): DuplicateFact[] {
  const facts: DuplicateFact[] = []
  const trust = !seller.sameAgency ? 1 : seller.otherReference ? 0.3 : 0.6
  const similarity =
    probe.description && row.description
      ? fingerprintSimilarity(fingerprintOf(probe), fingerprintOf(row))
      : null
  if (similarity !== null && similarity >= 0.15) {
    const points = similarity >= 0.6 ? 4.5 : similarity >= 0.35 ? 3 : 1.5
    facts.push({
      kind: 'description',
      points: points * trust,
      text: `Descriptions semblables (${Math.round(similarity * 100)} % du texte en commun)`,
      agrees: true,
      ...(similarity >= 0.6 && trust === 1 ? { proof: true } : {}),
    })
  }
  const photos = sharedPhotos(probe.portalPhotos, row.portalPhotos)
  if (photos > 0) {
    // Une seule image commune est peut-être un bandeau ou un plan de résidence.
    facts.push({
      kind: 'photos',
      points: (photos === 1 ? 2 : 5) * trust,
      text: `${photos} photo${photos > 1 ? 's' : ''} commune${photos > 1 ? 's' : ''}`,
      agrees: true,
      ...(photos > 1 && trust === 1 ? { proof: true } : {}),
    })
  }
  return facts
}

// --- L'ensemble ------------------------------------------------------------

/** Vrai si une preuve (photos, texte d'une autre agence, diagnostic) appuie le doublon. */
export function hasProof(evidence: DuplicateEvidence): boolean {
  return evidence.facts.some(fact => fact.proof)
}

const FACT_REASONS: Partial<
  Record<SimilarReasonKind, DuplicateReason['kind']>
> = {
  same_address: 'same_address',
  description: 'same_description',
  photos: 'same_photos',
  dpe_measure: 'same_dpe',
}

/**
 * Ce qui empêche une même agence et une même référence d'être certaines : une
 * contradiction forte, une autre commune, ou deux écarts sur ce qui ne change
 * pas d'un portail à l'autre (surface, pièces, étage, adresse). Null sinon.
 */
function referenceDoubt(facts: readonly DuplicateFact[]): string | null {
  const strong = facts.find(f => f.strong)
  if (strong) return strong.text
  const lasting = facts.filter(
    f =>
      f.points < 0 &&
      ['surface', 'rooms', 'floor', 'same_address'].includes(f.kind)
  )
  const commune = facts.find(f => f.kind === 'commune' && f.points <= -2)
  if (commune) return commune.text
  return lasting.length >= 2 ? lasting.map(f => f.text).join(', ') : null
}

/** Tous les faits comparés d'une paire, avec les motifs qui en découlent. */
export function duplicateEvidence(
  probe: ProbeFacts,
  row: DuplicateRow,
  distanceMeters?: number,
  zoneGapMeters?: number
): DuplicateEvidence {
  const reasons: DuplicateReason[] = []
  const reason = (kind: DuplicateReason['kind'], detail: string): void => {
    reasons.push({ kind, score: 0, detail: detail.slice(0, 300) })
  }

  const rowKeys = rowLinkKeys(row)
  const link = [probe.url, ...(probe.links ?? [])]
    .map(url => linkIdentity(url))
    .find(key => key !== null && rowKeys.has(key))
  if (link) reason('same_url', `Même lien : ${link}`)

  const place = placeFacts(probe, row, distanceMeters, zoneGapMeters)
  const seller = sellerFacts(probe, row)
  const facts: DuplicateFact[] = [
    ...surfaceFact(probe, row),
    ...priceFact(probe, row),
    ...roomsFact(probe, row),
    ...floorFacts(probe, row),
    ...dpeFacts(probe, row),
    ...buildingFacts(probe, row),
    ...amountFact('charges', 'Charges', probe.annualCharges, row.annualCharges),
    ...amountFact(
      'property_tax',
      'Taxes foncières',
      probe.propertyTax,
      row.propertyTax
    ),
    ...place.facts,
    ...seller.facts,
    ...publishedFacts(probe, row, seller),
  ]

  // Deux mandats de la même agence et une contradiction forte : deux lots d'un
  // même immeuble, aux images, au texte ou au DPE collectif partagés.
  if (seller.sameAgency && seller.otherReference && facts.some(f => f.strong)) {
    for (const fact of facts) delete fact.proof
  }

  const reference = referenceReason(probe, row)
  if (reference) {
    // Un programme neuf, ou un réseau, donne la même référence à plusieurs
    // biens : certain seulement si rien ne se contredit.
    const doubt =
      reference.kind === 'same_reference' ? referenceDoubt(facts) : null
    const kept: DuplicateReason = doubt
      ? {
          kind: 'same_reference_to_confirm',
          score: 0,
          detail: `${reference.detail}, mais ${doubt}`.slice(0, 300),
        }
      : reference
    reasons.push(kept)
    if (kept.kind !== 'same_reference') {
      facts.push({
        kind: 'same_reference_other_agency',
        points: 5,
        text: kept.detail,
        agrees: true,
      })
    }
  } else {
    const cited =
      citedReference(
        probeSellers(probe).map(s => s.reference),
        row.description
      ) ??
      citedReference(
        [row, ...(row.otherSellers ?? [])].map(s => s.sellerReference),
        probe.description
      )
    if (cited) {
      const text = `Référence ${cited} citée dans la description`
      facts.push({ kind: 'reference_cited', points: 4.5, text, agrees: true })
      reason('reference_cited', text)
    }
  }

  for (const kind of [
    'photos',
    'dpe_measure',
    'same_address',
    'description',
  ] as const) {
    const fact = facts.find(f => f.kind === kind && f.points >= 1.5)
    const mapped = FACT_REASONS[kind]
    if (fact && mapped) reason(mapped, fact.text)
  }
  const points = (kind: SimilarReasonKind): number =>
    facts.find(f => f.kind === kind)?.points ?? 0
  const sameCommune = facts.some(f => f.kind === 'commune' && f.agrees)
  if (sameCommune && points('surface') > 0 && points('price') > 0) {
    reason(
      'same_commune_price_surface',
      `${row.commune} : ${m2(row.surface ?? 0)} contre ${m2(probe.surface ?? 0)}, ${formatEuros(row.price)} contre ${formatEuros(probe.price ?? 0)}`
    )
  }
  if (place.nearby && points('surface') > -1 && points('surface') !== 0) {
    reason(
      'nearby_similar',
      `À ${Math.round(distanceMeters ?? 0)} m, ${m2(row.surface ?? 0)} contre ${m2(probe.surface ?? 0)}`
    )
  }
  if (reasons.length === 0) {
    const agreeing = facts
      .filter(f => f.points > 0)
      .sort((a, b) => b.points - a.points)
      .slice(0, 4)
      .map(f => f.text)
    if (agreeing.length > 0) reason('same_facts', agreeing.join(', '))
  }
  return { facts, reasons }
}
