import {
  SIMILARITY_THRESHOLDS,
  SIMILAR_LISTINGS_DEFAULT,
} from '@apart/contracts'
import type {
  DuplicateReason,
  DpeClass,
  ListingStatus,
  LocationPrecision,
  SellerType,
  SimilarListing,
  SimilarReason,
  SimilarityLevel,
} from '@apart/contracts'
import { rowLinkKeys } from './duplicate-facts.js'
import type {
  DuplicateRow,
  DuplicateRowSeller,
  ProbeFacts,
} from './duplicate-facts.js'
import { foldSentence } from './listing-text.js'
import { assessDuplicate } from './same-listing.js'
import { referenceKey } from './seller.js'

/**
 * Lot 27 (ADR 0037) : « Déjà vue ». Classer les annonces suivies par
 * ressemblance avec celle qu'on regarde (un brouillon, une annonce à trier,
 * des caractéristiques lues sur une page), pour retrouver en tête celle qui
 * est le même bien. Lot 35 (ADR 0053) : la note est celle des doublons
 * (`assessDuplicate`) ; seuls changent le seuil, plus bas, et le texte cherché
 * qui filtre. Pur : la distance vient du module geo.
 */

type Nullable<T> = { [K in keyof T]?: T[K] | null | undefined }

/** Ce qu'on compare : une annonce, un brouillon, ou des caractéristiques lues. */
export type SimilarProbe = Nullable<
  Omit<ProbeFacts, 'listingId' | 'links' | 'otherSellers' | 'sellerType'>
> & {
  /** Annonce enregistrée : exclue des résultats. */
  listingId?: string | undefined
  /** Les clés des autres liens de l'annonce comparée. */
  links?: readonly string[] | undefined
  sellerType?: SellerType | undefined
  /** Les autres agences de l'annonce comparée. */
  otherSellers?: readonly DuplicateRowSeller[] | undefined
  dpeClass?: DpeClass | null | undefined
  precision?: LocationPrecision | null | undefined
}

/** Ce qu'une annonce enregistrée offre à la comparaison. */
export interface SimilarRow extends DuplicateRow {
  rooms: number | null
  floor: number | null
  dpeClass: DpeClass | null
  constructionYear: number | null
  district: string | null
  updatedAt: string
}

/** La sonde des doublons : les valeurs vides sont des faits inconnus. */
export function probeFactsOf(probe: SimilarProbe): ProbeFacts {
  const facts = Object.fromEntries(
    Object.entries(probe).filter(
      ([key, value]) =>
        value !== null &&
        value !== undefined &&
        value !== '' &&
        !(key === 'sellerType' && value === 'unknown')
    )
  )
  return facts as ProbeFacts
}

/** Le niveau lisible d'une note. */
export function similarityLevel(
  score: number,
  certain: boolean
): SimilarityLevel {
  if (certain) return 'certain'
  if (score >= SIMILARITY_THRESHOLDS.veryClose) return 'very_close'
  if (score >= SIMILARITY_THRESHOLDS.close) return 'close'
  return 'far'
}

/** Les motifs qui ne se lisent pas déjà dans un fait comparé. */
const REASON_ONLY: readonly DuplicateReason['kind'][] = [
  'same_url',
  'same_reference',
]

/**
 * La ressemblance d'une annonce suivie avec la sonde : la note du doublon, ce
 * qui concorde et ce qui diffère, le plus pesant d'abord.
 */
export function similarityOf(
  probe: SimilarProbe,
  row: SimilarRow,
  distanceMeters?: number,
  zoneGapMeters?: number
): Pick<SimilarListing, 'score' | 'level' | 'matches' | 'differences'> {
  const { reasons, facts, score, certain } = assessDuplicate(
    probeFactsOf(probe),
    row,
    distanceMeters,
    zoneGapMeters
  )
  const told = (agrees: boolean): SimilarReason[] =>
    facts
      .filter(f => f.agrees === agrees && !f.missing)
      .map(f => ({ kind: f.kind, text: f.text.slice(0, 300) }))
  return {
    score,
    level: similarityLevel(score, certain),
    matches: [
      ...reasons
        .filter(r => REASON_ONLY.includes(r.kind))
        .map(r => ({ kind: r.kind as SimilarReason['kind'], text: r.detail })),
      ...told(true),
    ],
    differences: told(false),
  }
}

/** Les mots d'un texte cherché, sans accents ni ponctuation. */
export function searchTokens(query: string | null | undefined): string[] {
  return foldSentence(query).split(' ').filter(Boolean)
}

/**
 * Le texte cherché désigne-t-il cette annonce ? Chaque mot doit se trouver
 * dans son titre, sa commune, son quartier, son adresse, une de ses agences,
 * une de ses références (espaces et tirets ignorés), son prix ou sa surface.
 */
export function matchesSearch(
  row: SimilarRow,
  tokens: readonly string[]
): boolean {
  if (tokens.length === 0) return true
  const sellers = [row, ...(row.otherSellers ?? [])]
  const words = foldSentence(
    [
      row.title,
      row.commune,
      row.district,
      row.addressRaw,
      row.addressNormalized,
      ...sellers.map(s => s.sellerName),
      ...sellers.map(s => s.sellerReference),
    ]
      .filter(Boolean)
      .join(' ')
  )
  const compact = [
    words.replace(/ /g, ''),
    ...sellers.map(
      s => s.sellerReferenceKey ?? referenceKey(s.sellerReference) ?? ''
    ),
    String(Math.round(row.price)),
    row.surface !== null ? String(row.surface) : '',
  ]
    .join(' ')
    .toLowerCase()
  return tokens.every(token => words.includes(token) || compact.includes(token))
}

/** L'ordre des étapes pour départager deux annonces de même note : les suivies avant les archivées. */
const STATUS_RANK: Record<ListingStatus, number> = {
  offer_accepted: 0,
  offer_made: 1,
  visited: 2,
  to_visit: 3,
  to_study: 4,
  to_validate: 5,
  offer_refused: 6,
  discarded: 7,
  sold_or_withdrawn: 8,
}

/**
 * Les annonces suivies, de la plus ressemblante à la moins ressemblante. Sans
 * texte cherché, celles dont la note passe le plancher (ou qui ont un motif
 * de doublon) ; avec un texte, celles qu'il désigne, toujours classées par
 * ressemblance. L'annonce comparée est exclue.
 */
export function rankSimilarListings(
  probe: SimilarProbe,
  rows: readonly SimilarRow[],
  distances: ReadonlyMap<string, number> = new Map(),
  options: { q?: string | null | undefined; limit?: number } = {}
): { items: SimilarListing[]; compared: number } {
  const tokens = searchTokens(options.q)
  const limit = options.limit ?? SIMILAR_LISTINGS_DEFAULT
  const candidates = rows.filter(row => row.id !== probe.listingId)
  const items: SimilarListing[] = []
  for (const row of candidates) {
    if (!matchesSearch(row, tokens)) continue
    const similarity = similarityOf(probe, row, distances.get(row.id))
    if (
      tokens.length === 0 &&
      similarity.level === 'far' &&
      similarity.score < SIMILARITY_THRESHOLDS.floor
    ) {
      continue
    }
    items.push({
      listingId: row.id,
      title: row.title,
      status: row.status,
      price: row.price,
      surface: row.surface,
      rooms: row.rooms,
      commune: row.commune,
      district: row.district,
      url: row.url,
      sellerName: row.sellerName ?? null,
      sellerReference: row.sellerReference ?? null,
      linkCount: rowLinkKeys(row).size,
      updatedAt: row.updatedAt,
      ...similarity,
    })
  }
  items.sort(
    (a, b) =>
      Number(b.level === 'certain') - Number(a.level === 'certain') ||
      b.score - a.score ||
      STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
      a.title.localeCompare(b.title)
  )
  return { items: items.slice(0, limit), compared: candidates.length }
}

/** « 3 annonces ressemblantes, dont 1 très proche », « Aucune annonce ressemblante ». */
export function similarSummaryText(
  items: readonly Pick<SimilarListing, 'level'>[],
  query?: string | null
): string {
  if (items.length === 0) {
    return query
      ? `Aucune annonce suivie ne correspond à « ${query} »`
      : 'Aucune annonce suivie ne lui ressemble'
  }
  const head = `${items.length} annonce${items.length > 1 ? 's' : ''} ${items.length > 1 ? 'ressemblantes' : 'ressemblante'}`
  const certain = items.filter(i => i.level === 'certain').length
  const veryClose = items.filter(i => i.level === 'very_close').length
  if (certain > 0) {
    return `${head}, dont ${certain === 1 ? 'la même annonce' : `${certain} fois la même annonce`}`
  }
  return veryClose > 0
    ? `${head}, dont ${veryClose} très proche${veryClose > 1 ? 's' : ''}`
    : head
}

/** La note en clair : « 87 % ». */
export function similarityPercent(score: number): string {
  return `${Math.round(score * 100)} %`
}
