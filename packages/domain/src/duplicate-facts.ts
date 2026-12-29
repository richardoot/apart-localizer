import {
  DUPLICATE_TOLERANCES,
  normalizeAddress,
  normalizeCommune,
} from '@apart/contracts'
import type {
  DpeClass,
  DuplicateProbe,
  DuplicateReason,
  ListingInput,
  ListingStatus,
  LocationPrecision,
  SellerType,
} from '@apart/contracts'
import { linkIdentity } from './listing-urls.js'
import {
  cleanReference,
  isNetworkName,
  referenceKey,
  sameAgency,
} from './seller.js'

/**
 * Ce que deux annonces offrent à la comparaison (lots 2, 18, 35) : la ligne
 * enregistrée, la sonde, leurs liens, leurs agences, leurs adresses. Le poids
 * de chaque fait est dans `duplicate-evidence.ts`, le verdict dans
 * `same-listing.ts`.
 */

/** Ce qu'une annonce enregistrée (ou un brouillon) offre à la comparaison. */
export interface DuplicateRow {
  id: string
  title: string
  status: ListingStatus
  price: number
  surface: number | null
  commune: string | null
  url: string | null
  addressRaw: string | null
  addressNormalized: string | null
  /** Lot 18 : les clés des liens de l'annonce (`listing_links.normalized_url`). */
  links?: readonly string[]
  sellerType?: SellerType
  sellerName?: string | null
  sellerReference?: string | null
  /** La clé de la référence, si elle est déjà calculée. */
  sellerReferenceKey?: string | null
  /** Lot 27 : les autres agences qui vendent le même bien, chacune avec sa référence. */
  otherSellers?: readonly DuplicateRowSeller[]
  /** ADR 0041 : les faits qui confirment ou contredisent un motif probable. */
  rooms?: number | null
  floor?: number | null
  dpeClass?: DpeClass | null
  constructionYear?: number | null
  /** La précision du repère : le voisinage à 50 m ne vaut qu'à l'adresse. */
  locationPrecision?: LocationPrecision | null
  /** Lot 35 (ADR 0053) : les faits qui départagent deux annonces proches. */
  district?: string | null
  surfaceTotal?: number | null
  floorsTotal?: number | null
  dpeConsumption?: number | null
  dpeDate?: string | null
  dpeNumber?: string | null
  lotsCount?: number | null
  annualCharges?: number | null
  propertyTax?: number | null
  feesAmount?: number | null
  feesPercent?: number | null
  /** Les prix déjà affichés (historique, prix par portail). */
  previousPrices?: readonly number[]
  description?: string | null
  portalPhotos?: readonly string[]
}

/** Un vendeur d'une annonce enregistrée, tel que la comparaison le lit. */
export interface DuplicateRowSeller {
  sellerType?: SellerType | undefined
  sellerName?: string | null | undefined
  sellerReference?: string | null | undefined
  sellerReferenceKey?: string | null | undefined
}

/**
 * La sonde telle que `domain` la compare : celle du contrat, avec les autres
 * liens et les autres agences d'une annonce enregistrée.
 */
export type ProbeFacts = Partial<DuplicateProbe> & {
  links?: readonly string[] | undefined
  otherSellers?: readonly DuplicateRowSeller[] | undefined
}

type SellerProbe = Pick<ProbeFacts, 'reference' | 'sellerName' | 'sellerType'>

/** Les vendeurs de la sonde : le principal, puis les autres agences. */
export function probeSellers(
  probe: SellerProbe & Pick<ProbeFacts, 'otherSellers'>
): SellerProbe[] {
  return [
    probe,
    ...(probe.otherSellers ?? []).map(seller => ({
      ...(seller.sellerType && seller.sellerType !== 'unknown'
        ? { sellerType: seller.sellerType }
        : {}),
      ...(seller.sellerName ? { sellerName: seller.sellerName } : {}),
      ...(seller.sellerReference ? { reference: seller.sellerReference } : {}),
    })),
  ]
}

/**
 * Une adresse comparable, débarrassée des mots de la commune : « 12 rue du
 * Forum, 33400 Talence » et « 12 rue du Forum » (commune Talence à côté)
 * donnent la même clé.
 */
export function addressKey(
  address: string | null | undefined,
  commune: string | null | undefined
): string | null {
  const normalized = normalizeAddress(address)
  if (!normalized) return null
  const communeWords = new Set(
    (normalizeCommune(commune) ?? '').split(' ').filter(Boolean)
  )
  const words = normalized.split(' ').filter(word => !communeWords.has(word))
  return words.length > 0 ? words.join(' ') : null
}

/**
 * Les identités de tous les liens d'une annonce, lien principal compris
 * (`linkIdentity` : les deux formes d'une page Bien'ici n'en font qu'une).
 */
export function rowLinkKeys(
  row: Pick<DuplicateRow, 'url' | 'links'>
): Set<string> {
  const keys = new Set<string>()
  for (const link of [row.url, ...(row.links ?? [])]) {
    const key = linkIdentity(link)
    if (key) keys.add(key)
  }
  return keys
}

/**
 * Le motif « référence » : même référence (clé sans espaces ni tirets) des
 * deux côtés, aucun particulier ; même agence (après normalisation) = la même
 * annonce, sinon probable. Null sans référence commune. Lot 27 : la sonde
 * est comparée à chaque agence de la fiche (la principale et les autres) ;
 * le motif le plus fort l'emporte.
 */
export function referenceReason(
  probe: Pick<
    ProbeFacts,
    'reference' | 'sellerName' | 'sellerType' | 'otherSellers'
  >,
  row: Pick<
    DuplicateRow,
    | 'sellerType'
    | 'sellerName'
    | 'sellerReference'
    | 'sellerReferenceKey'
    | 'otherSellers'
  >
): DuplicateReason | null {
  let best: DuplicateReason | null = null
  for (const own of probeSellers(probe)) {
    for (const seller of [row, ...(row.otherSellers ?? [])]) {
      const reason = sellerReferenceReason(own, seller)
      if (reason && (best === null || reason.score > best.score)) best = reason
    }
  }
  return best
}

function sellerReferenceReason(
  probe: SellerProbe,
  row: DuplicateRowSeller
): DuplicateReason | null {
  if (probe.sellerType === 'private' || row.sellerType === 'private') {
    return null
  }
  const probeKey = referenceKey(probe.reference)
  const rowKey = row.sellerReferenceKey ?? referenceKey(row.sellerReference)
  if (!probeKey || !rowKey || probeKey !== rowKey) return null
  const reference = cleanReference(probe.reference) ?? probeKey
  const typesDiffer =
    probe.sellerType !== undefined &&
    row.sellerType !== undefined &&
    row.sellerType !== 'unknown' &&
    probe.sellerType !== row.sellerType
  if (!typesDiffer && sameAgency(probe.sellerName, row.sellerName)) {
    // Le nom d'un réseau, seul, ne dit pas laquelle de ses agences.
    if (isNetworkName(probe.sellerName) || isNetworkName(row.sellerName)) {
      return {
        kind: 'same_reference_to_confirm',
        score: 0.9,
        detail: `Même référence ${reference}, même réseau (« ${row.sellerName} »), agence à préciser`,
      }
    }
    return {
      kind: 'same_reference',
      score: 1,
      detail: `Même agence et même référence : ${reference} (« ${row.sellerName} »)`,
    }
  }
  // ADR 0041 : une référence courte chez une autre agence est une coïncidence.
  if (probeKey.length < DUPLICATE_TOLERANCES.otherAgencyReferenceMinLength) {
    return null
  }
  const agencies =
    probe.sellerName && row.sellerName
      ? `« ${probe.sellerName} » contre « ${row.sellerName} »`
      : 'agence inconnue d’un côté'
  return {
    kind: 'same_reference_other_agency',
    score: 0.85,
    detail: `Même référence ${reference}, autre agence (${typesDiffer ? 'autre vendeur' : agencies}) : deux agences ont parfois le même mandat, à trancher`,
  }
}

/**
 * Vrai si l'écart entre deux lieux se mesure de ce côté (ADR 0041) : une
 * adresse ou une rue par son point, un quartier ou une commune par son
 * contour seulement (un centre de quartier ne dit pas où est le bien).
 */
export function measurableZone(
  precision: LocationPrecision | null | undefined,
  hasArea: boolean
): boolean {
  if (precision === 'exact' || precision === 'street') return true
  return (precision === 'district' || precision === 'commune') && hasArea
}

/**
 * Les faits comparables d'une annonce à créer ou d'un brouillon, dans la
 * forme d'une ligne enregistrée (lot 35) : un brouillon et une annonce se
 * comparent avec les mêmes faits.
 */
export function duplicateFactsOfInput(
  input: ListingInput
): Omit<DuplicateRow, 'id' | 'status'> {
  return {
    title: input.title,
    price: input.price,
    surface: input.surface,
    commune: input.location.commune,
    district: input.location.district,
    url: input.url,
    addressRaw: input.location.addressRaw,
    addressNormalized: input.location.addressNormalized,
    locationPrecision: input.location.precision,
    sellerType: input.sellerType,
    sellerName: input.sellerName,
    sellerReference: input.sellerReference,
    rooms: input.rooms,
    floor: input.floor,
    floorsTotal: input.floorsTotal,
    dpeClass: input.dpeClass,
    dpeConsumption: input.dpeConsumption,
    dpeDate: input.dpeDate,
    dpeNumber: input.dpeNumber,
    constructionYear: input.constructionYear,
    surfaceTotal: input.surfaceTotal,
    lotsCount: input.lotsCount,
    annualCharges: input.annualCharges,
    propertyTax: input.propertyTax,
    feesAmount: input.feesAmount,
    feesPercent: input.feesPercent,
    description: input.description,
    portalPhotos: input.portalPhotos,
  }
}

/** La sonde d'une annonce : ses propres faits, prêts à être comparés aux autres. */
export function probeOfRow(
  row: Partial<Omit<DuplicateRow, 'id' | 'title' | 'status'>>
): ProbeFacts {
  const {
    addressRaw,
    addressNormalized,
    sellerReference,
    sellerReferenceKey: _key,
    locationPrecision,
    sellerType,
    ...rest
  } = row
  const facts = {
    ...rest,
    address: addressRaw ?? addressNormalized,
    reference: sellerReference,
    precision: locationPrecision,
    sellerType: sellerType === 'unknown' ? null : sellerType,
  }
  return Object.fromEntries(
    Object.entries(facts).filter(
      ([key, value]) =>
        value !== null &&
        value !== undefined &&
        value !== '' &&
        !['title', 'id', 'status'].includes(key)
    )
  ) as ProbeFacts
}

/**
 * Le même tri que celui de la base (`duplicateCandidatesWhere` dans l'API),
 * sur des lignes déjà lues : une recherche sur un lot d'annonces ne relit pas
 * l'espace pour chacune.
 */
export function passesPrefilter(
  filter: DuplicatePrefilter | null,
  row: DuplicateRow
): boolean {
  if (!filter) return true
  const within = (
    value: number | null,
    range: { min: number; max: number } | null
  ): boolean => !range || !value || (value >= range.min && value <= range.max)
  if (within(row.surface, filter.surface) && within(row.price, filter.price)) {
    return true
  }
  const links = [row.url, ...(row.links ?? [])]
  if (
    filter.linkEndings.some(ending =>
      links.some(link => linkIdentity(link)?.endsWith(ending))
    )
  ) {
    return true
  }
  return [row, ...(row.otherSellers ?? [])].some(seller => {
    const key =
      seller.sellerReferenceKey ?? referenceKey(seller.sellerReference)
    return key !== null && filter.referenceKeys.includes(key)
  })
}

/** Ce qu'une annonce doit avoir pour pouvoir être le même bien que la sonde. */
export interface DuplicatePrefilter {
  surface: { min: number; max: number } | null
  price: { min: number; max: number } | null
  /** Fins de lien (`linkIdentity`) : la page, quelle que soit la forme du lien. */
  linkEndings: string[]
  referenceKeys: string[]
}

/**
 * Lot 35 : le tri grossier que la base fait avant la comparaison. Large
 * exprès : bien au-delà d'une contradiction forte, sur la surface comme sur
 * le prix ; un lien ou une référence en commun passe toujours.
 * Null si la sonde ne donne ni surface ni prix : tout se compare.
 */
export function duplicatePrefilter(
  probe: ProbeFacts
): DuplicatePrefilter | null {
  const range = (
    values: readonly (number | undefined)[],
    margin: number
  ): { min: number; max: number } | null => {
    const known = values.filter(
      (value): value is number => value !== undefined && value > 0
    )
    if (known.length === 0) return null
    return {
      min: Math.min(...known) * (1 - margin),
      max: Math.max(...known) / (1 - margin),
    }
  }
  const surface = range(
    [probe.surface, probe.surfaceTotal],
    DUPLICATE_TOLERANCES.prefilterSurface
  )
  const price = range(
    [probe.price, ...(probe.previousPrices ?? [])],
    DUPLICATE_TOLERANCES.prefilterPrice
  )
  if (!surface && !price) return null
  const linkEndings = [probe.url, ...(probe.links ?? [])]
    .map(url => linkIdentity(url))
    .filter((key): key is string => key !== null)
    .map(key => {
      const last = key.slice(key.lastIndexOf('/') + 1)
      return last.length >= 4 ? last : key
    })
  const referenceKeys = probeSellers(probe)
    .map(seller => referenceKey(seller.reference))
    .filter((key): key is string => key !== null)
  return {
    surface,
    price,
    linkEndings: [...new Set(linkEndings)],
    referenceKeys: [...new Set(referenceKeys)],
  }
}

/** Les champs d'une annonce que la comparaison lit : les changer relance la recherche. */
export const DUPLICATE_FIELDS: readonly string[] = [
  'url',
  'location',
  'price',
  'surface',
  'surfaceTotal',
  'rooms',
  'floor',
  'floorsTotal',
  'dpeClass',
  'dpeConsumption',
  'dpeDate',
  'dpeNumber',
  'constructionYear',
  'lotsCount',
  'annualCharges',
  'propertyTax',
  'feesAmount',
  'feesPercent',
  'description',
  'portalPhotos',
  'sellerType',
  'sellerName',
  'sellerReference',
]

/** Vrai si une modification touche un fait que la comparaison lit. */
export function touchesDuplicateFacts(changed: Iterable<string>): boolean {
  return [...changed].some(key => DUPLICATE_FIELDS.includes(key))
}
