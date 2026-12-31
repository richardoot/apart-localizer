import {
  LISTING_FIELD_LABELS,
  LISTING_LINKS_MAX,
  LISTING_SELLERS_MAX,
  LOCATION_PRECISION_LABELS,
  MERGED_LISTING_RETENTION_DAYS,
  PORTAL_PHOTOS_MAX,
} from '@apart/contracts'
import type {
  FieldProvenanceMap,
  ListingLocation,
  ListingMergeCounts,
  ListingMergeField,
  ListingStatus,
  LocationPrecision,
} from '@apart/contracts'
import { formatActivityValue } from './activity.js'
import { formatEuros } from './format.js'
import { MERGE_CONTACT_LEFT_TEXT } from './listing-merge-details.js'
import { photoIdentity } from './listing-text.js'
import { TARGET_RENT_KEY, targetRentIsEstimated } from './rent-observatory.js'
import {
  isEmptySeller,
  knownSellers,
  normalizeSeller,
  otherSellerText,
  sameSeller,
} from './seller.js'
import type { NormalizedSeller, SellerFacts } from './seller.js'

/**
 * Lot 27 (ADR 0037) : fusionner deux fiches du même bien. Une fiche est
 * gardée, l'autre absorbée : ses liens, ses agences et leurs références, ses
 * visites, offres, avis, tâches et questions aux agences rejoignent la fiche
 * gardée ; ses champs complètent ceux qui étaient vides (jamais un champ déjà
 * rempli : la fiche gardée l'emporte) ; ses notes sont recopiées à la suite.
 * La fiche absorbée est écartée comme doublon, cachée des listes, et la
 * fusion s'annule pendant sept jours, puis la fiche est supprimée (lot 30).
 * Ici les règles pures ; l'API écrit.
 */

/**
 * Les champs du bien qu'une fusion complète quand la fiche gardée ne les
 * connaît pas. Ni le prix (il suit les liens, lot 18), ni l'adresse et le
 * repère (ils ont leur règle, `mergeLocationPlan`), ni le statut.
 */
export const MERGE_FILL_FIELDS = [
  'description',
  'publishedAt',
  'feesAmount',
  'feesPercent',
  'feesPayer',
  'surface',
  'surfaceTotal',
  'rooms',
  'bedrooms',
  'floor',
  'floorsTotal',
  'floorLabel',
  'elevator',
  'constructionYear',
  'constructionPeriod',
  'dpeClass',
  'dpeConsumption',
  'gesClass',
  'dpeDate',
  'dpeNumber',
  'heatingType',
  'heatingCollective',
  'outdoor',
  'parking',
  'cellar',
  'orientation',
  'condition',
  'annualCharges',
  'nonRecoverableChargesMonthly',
  'lotsCount',
  'proceedings',
  'votedWorks',
  'syndic',
  'propertyTax',
  'furnitureValue',
  // Lot 36 : les photos des deux fiches se réunissent, sans doublon.
  'portalPhotos',
] as const
export type MergeFillField = (typeof MERGE_FILL_FIELDS)[number]

/**
 * Les champs qui se lisent ensemble : un DPE, des honoraires ou un étage ne
 * se composent pas de deux fiches.
 */
const FIELDS_TOGETHER: readonly (readonly MergeFillField[])[] = [
  ['dpeClass', 'dpeConsumption', 'gesClass', 'dpeDate', 'dpeNumber'],
  ['feesAmount', 'feesPercent', 'feesPayer'],
  ['floor', 'floorLabel'],
  ['constructionYear', 'constructionPeriod'],
]

/** Les champs lus avec celui-ci, lui compris. */
export function fieldsReadTogether(field: string): readonly string[] {
  return (
    FIELDS_TOGETHER.find(group =>
      (group as readonly string[]).includes(field)
    ) ?? [field]
  )
}

/** Les valeurs de ces champs pour une fiche (clé absente ou null = vide). */
export type MergeFieldValues = Partial<Record<MergeFillField, unknown>>

/** Ce que la fusion lit d'une des deux fiches. */
export interface MergeListingFacts {
  id: string
  title: string
  status: ListingStatus
  /** Lot 34 : trouvée, jamais gardée par un membre (à valider, ou écartée à cette étape). */
  neverKept: boolean
  createdAt: string
  /** La fiche qui a déjà absorbé celle-ci ; null sinon. */
  mergedIntoId: string | null
  locationPrecision: LocationPrecision | null
  counts: {
    links: number
    visits: number
    offers: number
    opinions: number
    tasks: number
    agencyRequests?: number
  }
  /** Lot 36 : le nombre de caractéristiques renseignées. */
  filledFields?: number
}

/** Une valeur absente d'une fiche. */
export function isEmptyMergeValue(value: unknown): boolean {
  return isEmpty(value)
}

/** Combien de caractéristiques du bien une fiche renseigne (complétude). */
export function mergeFilledFields(values: MergeFieldValues): number {
  return MERGE_FILL_FIELDS.filter(field => !isEmpty(values[field])).length
}

function isEmpty(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    value === '' ||
    (Array.isArray(value) && value.length === 0)
  )
}

function label(field: string): string {
  return LISTING_FIELD_LABELS[field] ?? field
}

type MergeSideFacts = Pick<
  MergeListingFacts,
  'id' | 'title' | 'neverKept' | 'mergedIntoId' | 'counts'
>

/**
 * Lot 34 : une fiche jamais gardée ne peut pas en absorber une suivie. Le
 * suivi (visites, offres, décisions) reste sur une fiche suivie : une jamais
 * gardée ne compte nulle part, écartée comprise.
 */
export function neverKeptOverKept(
  keep: { neverKept: boolean },
  absorb: { neverKept: boolean }
): boolean {
  return keep.neverKept && !absorb.neverKept
}

/** Dit à la place du choix, quand une fiche ne peut pas être celle qu'on garde. */
export const NEVER_KEPT_CHOICE_TEXT =
  'Jamais gardée : sera fusionnée dans la fiche suivie.'

/**
 * Pourquoi cette fiche ne peut pas être choisie comme fiche gardée ; null si
 * elle peut en absorber au moins une autre.
 */
export function keepChoiceRefusal(
  side: { id: string; neverKept: boolean },
  sides: readonly { id: string; neverKept: boolean }[]
): string | null {
  const others = sides.filter(other => other.id !== side.id)
  return others.length > 0 &&
    others.every(other => neverKeptOverKept(side, other))
    ? NEVER_KEPT_CHOICE_TEXT
    : null
}

/** Pourquoi ces deux fiches ne peuvent pas être fusionnées ; null si elles le peuvent. */
export function mergeRefusal(
  keep: MergeSideFacts,
  absorb: MergeSideFacts
): string | null {
  if (keep.id === absorb.id) {
    return 'Une fiche ne se fusionne pas avec elle-même.'
  }
  if (keep.mergedIntoId) {
    return `« ${keep.title} » a déjà été fusionnée dans une autre fiche : garde plutôt cette autre fiche, ou annule d’abord cette fusion.`
  }
  if (absorb.mergedIntoId) {
    return `« ${absorb.title} » a déjà été fusionnée dans une autre fiche.`
  }
  if (neverKeptOverKept(keep, absorb)) {
    return `« ${absorb.title} » est déjà suivie et « ${keep.title} » n’a jamais été gardée : garde plutôt la fiche suivie.`
  }
  const links = keep.counts.links + absorb.counts.links
  if (links > LISTING_LINKS_MAX) {
    return `Les deux fiches ont ${links} liens à elles deux : une annonce en a au plus ${LISTING_LINKS_MAX}. Retire des liens avant de fusionner.`
  }
  return null
}

/**
 * Lot 36 : les photos des deux fiches, celles de la fiche gardée d'abord,
 * sans la même photo deux fois, `PORTAL_PHOTOS_MAX` au plus. Null si l'autre
 * fiche n'en apporte aucune ; `dropped` compte celles qui dépassent.
 */
export function mergedPortalPhotos(
  keep: readonly string[],
  absorb: readonly string[]
): { photos: string[]; added: number; dropped: number } | null {
  const identityOf = (url: string): string => photoIdentity(url) ?? url
  const seen = new Set(keep.map(identityOf))
  const fresh: string[] = []
  for (const url of absorb) {
    const identity = identityOf(url)
    if (seen.has(identity)) continue
    seen.add(identity)
    fresh.push(url)
  }
  if (fresh.length === 0) return null
  const room = Math.max(0, PORTAL_PHOTOS_MAX - keep.length)
  const added = fresh.slice(0, room)
  return {
    photos: [...keep, ...added],
    added: added.length,
    dropped: fresh.length - added.length,
  }
}

const photosOf = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((url): url is string => typeof url === 'string')
    : []

/**
 * La consommation la plus haute de chaque classe, en kWh/m²/an (arrêté du
 * 31 mars 2021). Une petite surface a des seuils plus larges : dans le doute,
 * les deux valeurs ne se mêlent pas.
 */
const DPE_CLASS_MAX: Readonly<Record<string, number>> = {
  A: 70,
  B: 110,
  C: 180,
  D: 250,
  E: 330,
  F: 420,
}

/** L'étage écrit dans un libellé (« RDC surélevé », « 2e étage ») ; null s'il n'y est pas. */
function floorOfLabel(text: string): number | null {
  if (/\brdc\b|\brez\b/i.test(text)) return 0
  const read = /\d+/.exec(text)
  return read ? Number(read[0]) : null
}

/** Une année tient-elle dans une époque (« 1960-1975 », « avant 1948 ») ? */
function yearInPeriod(year: number, period: string): boolean {
  const years = [...period.matchAll(/\b1[5-9]\d\d\b|\b20\d\d\b/g)].map(Number)
  if (years.length === 0) return true
  if (years.length === 1) {
    const [bound] = years as [number]
    if (/avant/i.test(period)) return year <= bound
    if (/après|depuis/i.test(period)) return year >= bound
    return Math.abs(year - bound) <= 10
  }
  return year >= Math.min(...years) && year <= Math.max(...years)
}

/**
 * Deux moitiés d'un même fait, venues de deux fiches, tiennent-elles
 * ensemble ? Un montant et un pourcentage d'honoraires disent la même chose :
 * l'un connu, l'autre ne manque pas.
 */
function halvesHold(values: MergeFieldValues): boolean {
  const has = (field: MergeFillField) => !isEmpty(values[field])
  if (has('feesAmount') && has('feesPercent')) return false
  if (has('dpeClass') && has('dpeConsumption')) {
    const max = DPE_CLASS_MAX[String(values.dpeClass)]
    if (max !== undefined && Number(values.dpeConsumption) > max) return false
  }
  if (has('floor') && has('floorLabel')) {
    const read = floorOfLabel(String(values.floorLabel))
    if (read !== null && read !== Number(values.floor)) return false
  }
  if (has('constructionYear') && has('constructionPeriod')) {
    return yearInPeriod(
      Number(values.constructionYear),
      String(values.constructionPeriod)
    )
  }
  return true
}

/**
 * Un vide de la fiche gardée peut-il se compléter, vu les champs qui se lisent
 * avec lui ? Oui si elle n'en connaît aucun, ou si les deux fiches disent la
 * même chose des champs connus des deux côtés ; sans champ commun, si la
 * valeur tient avec ce que la fiche gardée dit déjà.
 */
function groupAgrees(
  field: MergeFillField,
  group: readonly MergeFillField[],
  keep: MergeFieldValues,
  absorb: MergeFieldValues
): boolean {
  const known = group.filter(name => !isEmpty(keep[name]))
  if (known.length === 0) return true
  const shared = known.filter(name => !isEmpty(absorb[name]))
  if (shared.length === 0) {
    return halvesHold({
      ...Object.fromEntries(known.map(name => [name, keep[name]])),
      [field]: absorb[field],
    })
  }
  return shared.every(
    name => JSON.stringify(keep[name]) === JSON.stringify(absorb[name])
  )
}

/** Une valeur de la fiche gardée remplacée, avec ce qu'elle était. */
export interface MergeReplacement {
  before: unknown
  after: unknown
}

/**
 * Champ par champ : ceux que la fiche gardée ne connaît pas et que l'autre
 * complète (`fills`), ceux qui diffèrent (`differences` : la fiche gardée
 * l'emporte), et, lot 36, ceux dont le membre a retenu l'autre valeur
 * (`chosen` → `taken`, l'ancienne valeur gardée dans `replaced` pour
 * l'annulation). Les photos du portail se réunissent. Les champs qui se
 * lisent ensemble ne se contredisent pas : un vide ne se complète que si le
 * reste du groupe s'y accorde (`groupAgrees`), et le groupe choisi sur
 * l'autre fiche est repris entier, ses vides compris.
 */
export function mergeFieldPlan(
  keep: MergeFieldValues,
  absorb: MergeFieldValues,
  chosen: ReadonlySet<string> = new Set()
): {
  fills: ListingMergeField[]
  differences: ListingMergeField[]
  values: MergeFieldValues
  taken: ListingMergeField[]
  replaced: Partial<Record<MergeFillField, MergeReplacement>>
  photos: { added: number; dropped: number }
} {
  const fills: ListingMergeField[] = []
  const differences: ListingMergeField[] = []
  const taken: ListingMergeField[] = []
  const values: MergeFieldValues = {}
  const replaced: Partial<Record<MergeFillField, MergeReplacement>> = {}
  let photos = { added: 0, dropped: 0 }
  for (const field of MERGE_FILL_FIELDS) {
    const kept = keep[field]
    const other = absorb[field]
    const group = fieldsReadTogether(field) as readonly MergeFillField[]
    const wholeGroup =
      group.length > 1 && group.some(f => chosen.has(f) && !isEmpty(absorb[f]))
    if (isEmpty(other)) {
      if (wholeGroup && !isEmpty(kept)) {
        taken.push({
          field,
          label: label(field),
          kept: formatActivityValue(field, kept),
          other: null,
        })
        replaced[field] = { before: kept, after: null }
      }
      continue
    }
    const line = {
      field,
      label: label(field),
      kept: formatActivityValue(field, kept),
      other: formatActivityValue(field, other),
    }
    if (isEmpty(kept)) {
      if (wholeGroup || groupAgrees(field, group, keep, absorb)) {
        fills.push(line)
        values[field] = other
      } else {
        differences.push(line)
      }
    } else if (field === 'portalPhotos') {
      const merged = mergedPortalPhotos(photosOf(kept), photosOf(other))
      if (!merged) continue
      photos = { added: merged.added, dropped: merged.dropped }
      if (merged.added) replaced[field] = { before: kept, after: merged.photos }
    } else if (
      JSON.stringify(kept) !== JSON.stringify(other) &&
      (line.kept !== line.other || typeof kept === 'string')
    ) {
      if (wholeGroup || chosen.has(field)) {
        taken.push(line)
        replaced[field] = { before: kept, after: other }
      } else if (line.kept !== line.other) {
        differences.push(line)
      }
    }
  }
  return { fills, differences, values, taken, replaced, photos }
}

/** Le lieu d'une fiche, tel que la fusion le compare. */
export type MergeLocation = Pick<
  ListingLocation,
  | 'addressRaw'
  | 'addressNormalized'
  | 'banId'
  | 'commune'
  | 'inseeCode'
  | 'district'
  | 'point'
  | 'precision'
  | 'placement'
>

/** Les colonnes de lieu en texte, à côté du repère. */
export const MERGE_LOCATION_TEXTS = [
  'addressRaw',
  'addressNormalized',
  'banId',
  'commune',
  'inseeCode',
  'district',
] as const
export type MergeLocationText = (typeof MERGE_LOCATION_TEXTS)[number]

const locationRank = (location: MergeLocation): number =>
  location.point && location.precision
    ? PRECISION_RANK[location.precision]
    : location.point
      ? 0
      : -1

const byHand = (location: MergeLocation): boolean =>
  location.point !== null && location.placement?.method === 'manual'

function placeText(location: MergeLocation): string {
  const where =
    location.addressRaw ??
    [location.district, location.commune].filter(Boolean).join(', ')
  const precision = location.precision
    ? LOCATION_PRECISION_LABELS[location.precision].toLowerCase()
    : null
  if (!where) return precision ?? 'repère sans adresse'
  return precision ? `${where} (${precision})` : where
}

/**
 * Lot 36 : le lieu après la fusion. L'adresse et le repère de la fiche
 * absorbée sont repris si la gardée n'a pas de repère ou en a un moins précis
 * (rue contre quartier) ; un repère posé à la main reste, et celui de
 * l'absorbée posé à la main l'emporte à précision égale. `chosen` impose le
 * lieu de l'absorbée (vrai) ou de la gardée (faux). Sans reprise, seuls les
 * textes vides (adresse, quartier, commune) se complètent.
 */
export function mergeLocationPlan(
  keep: MergeLocation,
  absorb: MergeLocation,
  chosen?: boolean
): {
  take: boolean
  texts: Partial<Record<MergeLocationText, string>>
  text: string | null
} {
  const own = locationRank(keep)
  const other = locationRank(absorb)
  const better =
    !byHand(keep) && (other > own || (other === own && byHand(absorb)))
  const take = other >= 0 && (chosen ?? better)
  const texts: Partial<Record<MergeLocationText, string>> = {}
  for (const field of MERGE_LOCATION_TEXTS) {
    const value = absorb[field]
    if (!value) continue
    if (take ? value !== keep[field] : !keep[field] && fillsAlone(field)) {
      texts[field] = value
    }
  }
  return {
    take,
    texts,
    text: take
      ? own < 0
        ? `L’adresse et le repère viennent de l’autre fiche : ${placeText(absorb)}.`
        : `L’adresse et le repère viennent de l’autre fiche, ${other > own ? 'mieux placée' : 'choisie'} : ${placeText(absorb)}, au lieu de ${placeText(keep)}.`
      : null,
  }
}

/** Sans le repère, les sorties du géocodeur ne se complètent pas à moitié. */
const fillsAlone = (field: MergeLocationText): boolean =>
  field === 'addressRaw' || field === 'district' || field === 'commune'

/** Ce qu'une fusion lit du loyer visé d'une fiche (ADR 0046). */
export interface MergeRentSide {
  rentalPlan: { targetRent: number | null } | null
  fieldSources: FieldProvenanceMap
}

/**
 * ADR 0046 : un loyer visé donné sur la fiche absorbée (par un membre, par
 * Claude, lu dans l'annonce) remplace le loyer vide ou estimé de la fiche
 * gardée ; un loyer estimé de l'absorbée n'apporte rien. Sans phase 2 sur la
 * fiche gardée, c'est la phase 2 entière qui passe : null ici.
 */
export function mergeTargetRentFill(
  keep: MergeRentSide,
  absorb: MergeRentSide
): { targetRent: number; line: ListingMergeField } | null {
  if (!keep.rentalPlan) return null
  const other = absorb.rentalPlan?.targetRent ?? null
  if (other === null || !(other > 0)) return null
  if (targetRentIsEstimated(absorb.fieldSources)) return null
  const kept = keep.rentalPlan.targetRent
  if (kept !== null && !targetRentIsEstimated(keep.fieldSources)) return null
  return {
    targetRent: other,
    line: {
      field: TARGET_RENT_KEY,
      label: 'Loyer visé',
      kept: kept === null ? null : `${formatEuros(kept)} (estimé)`,
      other: formatEuros(other),
    },
  }
}

/** La provenance des champs complétés : celle de la fiche absorbée, gardée telle quelle. */
export function mergedFieldSources(
  keep: FieldProvenanceMap,
  absorb: FieldProvenanceMap,
  fields: readonly string[]
): FieldProvenanceMap {
  const result: FieldProvenanceMap = { ...keep }
  for (const field of fields) {
    const provenance = absorb[field]
    if (provenance) result[field] = provenance
    else delete result[field]
  }
  return result
}

/**
 * Les agences après la fusion : si la fiche gardée ne sait rien de son
 * vendeur, l'agence principale de l'autre devient la sienne (`principal`) ;
 * si c'est la même agence, le nom, la référence ou le type qui lui manquent se
 * complètent (`principal`, `completed` vrai) ;
 * chaque autre agence inconnue de la fiche gardée s'y ajoute (`add`), sans
 * doublon, dans la limite de `LISTING_SELLERS_MAX` (`dropped` compte le
 * reste).
 */
export function mergeSellersPlan(input: {
  keep: SellerFacts
  keepOthers: readonly SellerFacts[]
  absorb: SellerFacts
  absorbOthers: readonly SellerFacts[]
}): {
  principal: NormalizedSeller | null
  completed: boolean
  add: NormalizedSeller[]
  dropped: number
} {
  const incoming = knownSellers(input.absorb, input.absorbOthers)
  let principal: NormalizedSeller | null = null
  const known = knownSellers(input.keep, input.keepOthers)
  const add: NormalizedSeller[] = []
  let dropped = 0
  const completed = isEmptySeller(input.keep)
    ? null
    : completedSeller(input.keep, incoming)
  if (completed) {
    principal = completed
    known[0] = completed
  }
  for (const seller of incoming) {
    if (known.some(existing => sameSeller(existing, seller))) continue
    const normalized = normalizeSeller(seller)
    if (isEmptySeller(input.keep) && principal === null) {
      principal = normalized
    } else if (input.keepOthers.length + add.length >= LISTING_SELLERS_MAX) {
      dropped += 1
      continue
    } else {
      add.push(normalized)
    }
    known.push(normalized)
  }
  return { principal, completed: completed !== null, add, dropped }
}

/** Le vendeur de la fiche gardée, complété par le même vendeur sur l'autre ; null si rien n'y manque. */
function completedSeller(
  own: SellerFacts,
  incoming: readonly SellerFacts[]
): NormalizedSeller | null {
  const before = normalizeSeller(own)
  const same = incoming.find(
    seller =>
      sameSeller(own, seller) &&
      ((!own.sellerName && seller.sellerName) ||
        (!own.sellerReference && seller.sellerReference) ||
        (own.sellerType === 'unknown' && seller.sellerType !== 'unknown'))
  )
  if (!same) return null
  return normalizeSeller({
    sellerType:
      before.sellerType === 'unknown' ? same.sellerType : before.sellerType,
    sellerName: before.sellerName ?? same.sellerName,
    sellerReference: before.sellerReference ?? same.sellerReference,
  })
}

/** Les agences de la fiche gardée après la fusion, une ligne chacune, la principale d'abord. */
export function mergedSellerLines(input: {
  keep: SellerFacts
  keepOthers: readonly SellerFacts[]
  plan: Pick<ReturnType<typeof mergeSellersPlan>, 'principal' | 'add'>
}): string[] {
  const principal = input.plan.principal ?? input.keep
  const lines: string[] = []
  if (!isEmptySeller(principal)) {
    lines.push(
      `${otherSellerText(principal)}${input.plan.principal ? (isEmptySeller(input.keep) ? ' (reprise de l’autre fiche)' : ' (complétée par l’autre fiche)') : ''}`
    )
  }
  for (const seller of input.keepOthers) lines.push(otherSellerText(seller))
  for (const seller of input.plan.add) {
    lines.push(`${otherSellerText(seller)} (reprise de l’autre fiche)`)
  }
  return lines
}

/** L'en-tête sous lequel les notes de la fiche absorbée sont recopiées. */
export function mergedNotesHeading(absorbedTitle: string): string {
  return `— Notes de « ${absorbedTitle} » (fiche fusionnée) —`
}

/**
 * Les notes après la fusion : celles de la fiche absorbée recopiées à la
 * suite, sous leur en-tête. Null si elle n'en a pas ; `appended` est le bloc
 * ajouté, gardé pour l'annulation. Lot 36 : la raison d'écart de la fiche
 * absorbée y est recopiée aussi.
 */
export function mergedNotes(
  keepNotes: string | null,
  absorbNotes: string | null,
  absorbedTitle: string,
  discardReason: string | null = null
): { notes: string; appended: string } | null {
  const other = [
    absorbNotes?.trim(),
    discardReason?.trim()
      ? `Écartée avant la fusion : ${discardReason.trim()}`
      : null,
  ]
    .filter(Boolean)
    .join('\n')
  if (!other) return null
  const block = `${mergedNotesHeading(absorbedTitle)}\n${other}`
  const own = keepNotes?.trim()
  return own
    ? { notes: `${own}\n\n${block}`, appended: `\n\n${block}` }
    : { notes: block, appended: block }
}

/** Les notes sans le bloc recopié par une fusion (annulation) ; inchangées s'il a été retouché. */
export function withoutMergedNotes(
  notes: string | null,
  appended: string
): string | null {
  if (!notes || !appended || !notes.includes(appended)) return notes
  const rest = notes.replace(appended, '').trim()
  return rest || null
}

/** Une tâche se reconnaît à son libellé, casse, accents et espaces ignorés. */
export function taskLabelKey(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** Les tâches de la fiche absorbée que la fiche gardée n'a pas déjà (même libellé). */
export function tasksToMove<T extends { id: string; label: string }>(
  keepTasks: readonly { label: string }[],
  absorbTasks: readonly T[]
): T[] {
  const seen = new Set(keepTasks.map(task => taskLabelKey(task.label)))
  const moved: T[] = []
  for (const task of absorbTasks) {
    const key = taskLabelKey(task.label)
    if (seen.has(key)) continue
    seen.add(key)
    moved.push(task)
  }
  return moved
}

/** L'avancement d'une fiche : plus elle est loin dans le parcours, plus elle vaut d'être gardée. */
const STATUS_PROGRESS: Record<ListingStatus, number> = {
  offer_accepted: 7,
  offer_made: 6,
  visited: 5,
  to_visit: 4,
  to_study: 3,
  to_validate: 2,
  offer_refused: 1,
  sold_or_withdrawn: 0,
  discarded: 0,
}

/** La précision d'un repère, de la commune à l'adresse. */
const PRECISION_RANK: Record<LocationPrecision, number> = {
  exact: 3,
  street: 2,
  district: 1,
  commune: 0,
}

/** Le travail des membres sur une fiche. */
const workOf = (facts: MergeListingFacts): number =>
  facts.counts.visits +
  facts.counts.offers +
  facts.counts.opinions +
  (facts.counts.agencyRequests ?? 0)

/** Les critères du choix, du plus fort au plus faible, avec la raison dite. */
const KEEP_CRITERIA: readonly {
  value: (facts: MergeListingFacts) => number
  reason: string
}[] = [
  // Lot 34 : jamais une fiche jamais gardée à la place d'une fiche suivie.
  {
    value: facts => (facts.neverKept ? 0 : 1),
    reason: 'c’est la fiche déjà suivie',
  },
  {
    value: facts => STATUS_PROGRESS[facts.status],
    reason: 'c’est la plus avancée dans le parcours',
  },
  {
    value: workOf,
    reason: 'c’est elle qui porte le plus de suivi (visites, offres, avis)',
  },
  {
    value: facts => facts.filledFields ?? 0,
    reason: 'c’est la plus complète',
  },
  {
    value: facts =>
      facts.locationPrecision ? PRECISION_RANK[facts.locationPrecision] : -1,
    reason: 'c’est la mieux placée sur la carte',
  },
  {
    value: facts => -Date.parse(facts.createdAt),
    reason: 'c’est la plus ancienne',
  },
]

/**
 * Laquelle garder ? Une fiche déjà suivie, puis la plus avancée dans le parcours, puis celle qui a le
 * plus de suivi (visites, offres, avis, questions), puis la plus complète
 * (lot 36), puis la mieux placée sur la carte, puis la plus ancienne.
 */
export function suggestKeep(
  a: MergeListingFacts,
  b: MergeListingFacts
): { id: string; reason: string } {
  for (const { value, reason } of KEEP_CRITERIA) {
    const gap = value(a) - value(b)
    if (gap !== 0) return { id: gap > 0 ? a.id : b.id, reason }
  }
  return { id: a.id, reason: 'c’est la plus ancienne' }
}

/**
 * Lot 36 : laquelle garder parmi trois fiches ou plus ? La même règle, parmi
 * celles qui peuvent absorber toutes les autres (`mergeRefusal`) ; la raison
 * est ce qui la distingue de la suivante.
 */
export function suggestKeepAmong(sides: readonly MergeListingFacts[]): {
  id: string
  reason: string
} {
  const able = sides.filter(side => mergeGroupRefusal(side, sides) === null)
  const candidates = able.length ? able : sides
  const ranked = [...candidates].sort(
    (a, b) =>
      KEEP_CRITERIA.map(({ value }) => value(b) - value(a)).find(
        gap => gap !== 0
      ) ?? 0
  )
  const [first, second] = ranked
  if (!first) return { id: '', reason: '' }
  if (second) return { id: first.id, reason: suggestKeep(first, second).reason }
  return {
    id: first.id,
    reason:
      sides.length > 1 ? 'c’est la seule qui peut absorber les autres' : '',
  }
}

/** Lot 36 : pourquoi cette fiche ne peut pas absorber toutes les autres ; null si elle le peut. */
export function mergeGroupRefusal(
  keep: MergeSideFacts,
  sides: readonly MergeSideFacts[]
): string | null {
  let links = keep.counts.links
  for (const absorb of sides) {
    if (absorb.id === keep.id) continue
    const refusal = mergeRefusal(
      { ...keep, counts: { ...keep.counts, links } },
      absorb
    )
    if (refusal) return refusal
    links += absorb.counts.links
  }
  return null
}

const plural = (count: number, one: string, many: string): string =>
  `${count} ${count > 1 ? many : one}`

/** Ce qui rejoint la fiche gardée, une ligne par sorte (aperçu). */
export function mergeMoveLines(counts: ListingMergeCounts): string[] {
  const lines: string[] = []
  if (counts.links) {
    lines.push(
      `${plural(counts.links, 'lien', 'liens')} de portail, avec ${counts.links > 1 ? 'leurs prix et leurs' : 'son prix et ses'} vérifications`
    )
  }
  if (counts.sellers) {
    lines.push(
      `${plural(counts.sellers, 'agence', 'agences')} avec ${counts.sellers > 1 ? 'leurs références' : 'sa référence'}`
    )
  }
  if (counts.visits) {
    lines.push(`${plural(counts.visits, 'visite', 'visites')} et leurs photos`)
  }
  if (counts.offers) lines.push(plural(counts.offers, 'offre', 'offres'))
  if (counts.opinions) lines.push(plural(counts.opinions, 'avis', 'avis'))
  if (counts.tasks) lines.push(plural(counts.tasks, 'tâche', 'tâches'))
  if (counts.agencyRequests) {
    lines.push(
      plural(
        counts.agencyRequests,
        'question à l’agence',
        'questions aux agences'
      )
    )
  }
  if (counts.fields) {
    lines.push(
      plural(counts.fields, 'champ vide complété', 'champs vides complétés')
    )
  }
  if (counts.photos) {
    lines.push(plural(counts.photos, 'photo du portail', 'photos du portail'))
  }
  if (counts.prices) {
    lines.push(
      `${plural(counts.prices, 'changement de prix', 'changements de prix')}, avec ${counts.prices > 1 ? 'leur' : 'sa'} source`
    )
  }
  if (counts.studies) {
    lines.push(
      plural(
        counts.studies,
        'scénario ou loyer comparable',
        'scénarios et loyers comparables'
      )
    )
  }
  if (counts.location) lines.push('son adresse et son repère')
  if (counts.notes) lines.push('ses notes, recopiées à la suite des tiennes')
  return lines
}

/** « Fusionnée avec « B » : 2 liens, 1 agence, 1 visite, 3 champs complétés ». */
export function mergeSummaryText(
  absorbedTitle: string,
  counts: ListingMergeCounts
): string {
  const parts = [
    counts.links ? plural(counts.links, 'lien', 'liens') : null,
    counts.sellers ? plural(counts.sellers, 'agence', 'agences') : null,
    counts.visits ? plural(counts.visits, 'visite', 'visites') : null,
    counts.offers ? plural(counts.offers, 'offre', 'offres') : null,
    counts.opinions ? plural(counts.opinions, 'avis', 'avis') : null,
    counts.tasks ? plural(counts.tasks, 'tâche', 'tâches') : null,
    counts.agencyRequests
      ? plural(counts.agencyRequests, 'question', 'questions')
      : null,
    counts.fields
      ? plural(counts.fields, 'champ complété', 'champs complétés')
      : null,
    counts.photos ? plural(counts.photos, 'photo', 'photos') : null,
    counts.location ? 'adresse et repère repris' : null,
    counts.notes ? 'notes recopiées' : null,
  ].filter(Boolean)
  const head = `Fusionnée avec « ${absorbedTitle} »`
  return parts.length
    ? `${head} : ${parts.join(', ')}`
    : `${head} (rien à reprendre)`
}

/** La raison d'écart portée par la fiche absorbée (elle n'est plus suivie). */
export function mergedDiscardReason(keptTitle: string): string {
  return `Doublon de « ${keptTitle} » (fiches fusionnées)`
}

/** Le refus d'une écriture sur une fiche fusionnée. */
export function mergedListingRefusal(keptTitle: string): string {
  return `Cette fiche a été fusionnée dans « ${keptTitle} » : c’est elle qui est suivie. Annule la fusion (dans la fiche gardée) pour reprendre celle-ci.`
}

/** Le bandeau d'une fiche fusionnée. */
export function mergedBannerText(keptTitle: string): string {
  return `Doublon fusionné dans « ${keptTitle} » : cette fiche n’est plus suivie, son suivi a rejoint l’autre.`
}

/** Ce qui reste sur la fiche absorbée, dit avant de fusionner. */
export function mergeLeftBehindLines(input: {
  /** Les avis recopiés dans celui que leur auteur a sur la fiche gardée. */
  opinionsCopied: number
  /** Ceux qui n'y tiennent pas. */
  opinionsDropped: number
  contactLeft: boolean
  tasksKept: number
  sellersDropped: number
  photosDropped: number
}): string[] {
  const lines = [
    `La fiche fusionnée est supprimée ${MERGED_LISTING_RETENTION_DAYS} jours après la fusion, avec son journal ; d’ici là, la fusion s’annule.`,
  ]
  if (input.opinionsCopied) {
    lines.push(
      `${plural(input.opinionsCopied, 'avis est recopié', 'avis sont recopiés')} dans celui que son auteur a déjà sur la fiche gardée.`
    )
  }
  if (input.opinionsDropped) {
    lines.push(
      `${plural(input.opinionsDropped, 'avis n’est pas repris', 'avis ne sont pas repris')} : le texte de son auteur sur la fiche gardée est déjà au plus long.`
    )
  }
  if (input.contactLeft) lines.push(MERGE_CONTACT_LEFT_TEXT)
  if (input.tasksKept) {
    lines.push(
      `${plural(input.tasksKept, 'tâche n’est pas reprise', 'tâches ne sont pas reprises')} : la fiche gardée a déjà la même.`
    )
  }
  if (input.sellersDropped) {
    lines.push(
      `${plural(input.sellersDropped, 'agence n’est pas reprise', 'agences ne sont pas reprises')} : une annonce a au plus ${LISTING_SELLERS_MAX} autres agences.`
    )
  }
  if (input.photosDropped) {
    lines.push(
      `${plural(input.photosDropped, 'photo n’est pas reprise', 'photos ne sont pas reprises')} : une annonce en a au plus ${PORTAL_PHOTOS_MAX}.`
    )
  }
  return lines
}

const DAY_MS = 86_400_000

/** Une fusion de la même fiche gardée, plus récente et pas annulée. */
export function mergeUndoOrderRefusal(newerAbsorbedTitle: string): string {
  return `Annule d’abord la fusion de « ${newerAbsorbedTitle} », plus récente : les fusions d’une même fiche s’annulent de la dernière à la première.`
}

/**
 * Lot 30 (ADR 0043) : la date jusqu'à laquelle une fusion s'annule ; ensuite
 * la fiche absorbée est supprimée.
 */
export function mergeUndoUntil(
  mergedAt: string | Date,
  days: number = MERGED_LISTING_RETENTION_DAYS
): string {
  return new Date(new Date(mergedAt).getTime() + days * DAY_MS).toISOString()
}

/** La date avant laquelle une fusion ne s'annule plus (fiches absorbées à supprimer). */
export function mergePurgeBefore(
  now: Date,
  days: number = MERGED_LISTING_RETENTION_DAYS
): Date {
  return new Date(now.getTime() - days * DAY_MS)
}

/** Le refus d'annuler une fusion trop ancienne, ou null. */
export function mergeUndoRefusal(
  mergedAt: string | Date,
  now: Date,
  days: number = MERGED_LISTING_RETENTION_DAYS
): string | null {
  return now.getTime() >= Date.parse(mergeUndoUntil(mergedAt, days))
    ? `Cette fusion date de plus de ${days} jours : elle ne s’annule plus, la fiche fusionnée est supprimée.`
    : null
}

/** « Annulable jusqu'au 19 novembre », dit sous une fusion. */
export function mergeUndoText(undoUntil: string): string {
  const day = new Date(undoUntil).toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'long',
    timeZone: 'Europe/Paris',
  })
  return `Annulable jusqu’au ${day} ; ensuite la fiche fusionnée est supprimée.`
}
