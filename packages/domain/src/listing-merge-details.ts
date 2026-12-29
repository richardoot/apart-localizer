import {
  MERGED_LISTING_RETENTION_DAYS,
  PORTAL_PHOTOS_MAX,
  RENOVATION_LEVEL_LABELS,
} from '@apart/contracts'
import type {
  DuplicateSide,
  ListingMergeField,
  Renovation,
  RentalPlan,
} from '@apart/contracts'
import { formatActivityValue } from './activity.js'
import { formatEuros } from './format.js'
import type { MergeReplacement } from './listing-merge.js'
import { isEmptySeller, sameAgency } from './seller.js'
import type { SellerFacts } from './seller.js'

/**
 * Lot 36 (ADR 0054) : ce que deux fiches du même bien portent chacune une
 * seule fois, avis d'un membre, contact, travaux et phase 2. La fiche gardée
 * l'emporte ; ses vides se complètent ; le reste est recopié à la suite, sous
 * un en-tête, ou annoncé avant de fusionner. La fiche absorbée est supprimée
 * au bout de sept jours : rien ne doit y rester sans avoir été dit.
 */

/** Au-delà, un avis ne pourrait plus s'enregistrer. */
const OPINION_TEXT_MAX = 5000

const headingOf = (title: string): string =>
  `— Repris de « ${title} » (fiche fusionnée) —`

/** Un texte recopié à la suite d'un autre ; `appended` sert à l'annulation. */
function appended(
  own: string | null | undefined,
  title: string,
  lines: readonly (string | null | undefined)[]
): { text: string; appended: string } | null {
  const body = lines.map(line => line?.trim()).filter(Boolean)
  if (body.length === 0) return null
  const block = `${headingOf(title)}\n${body.join('\n')}`
  const start = own?.trim()
  return start
    ? { text: `${start}\n\n${block}`, appended: `\n\n${block}` }
    : { text: block, appended: block }
}

/** Ce que la fusion lit d'un avis. */
export interface MergeOpinion {
  rating: number
  text: string
  scores: readonly { key: string; score: number | null; word: string | null }[]
}

/**
 * Un membre a donné son avis sur les deux fiches : celui de la gardée reste,
 * l'autre (note, critères, phrase) est recopié à la suite de son texte. Il
 * suit donc les mêmes règles que lui : masqué, il le reste. Null si l'autre
 * n'ajoute rien ; `tooLong` s'il ne tient plus.
 */
export function mergedOpinionText(
  keep: MergeOpinion,
  absorb: MergeOpinion,
  absorbedTitle: string,
  criterionLabels: ReadonlyMap<string, string>
): { text: string; appended: string } | 'tooLong' | null {
  const facts = (opinion: MergeOpinion): string =>
    JSON.stringify([
      opinion.rating,
      opinion.text.trim(),
      opinion.scores.map(s => [s.key, s.score, s.word]).sort(),
    ])
  if (facts(keep) === facts(absorb)) return null
  const marks = [
    absorb.rating > 0 ? `Note ${absorb.rating}/5` : null,
    ...absorb.scores.map(({ key, score, word }) =>
      [
        criterionLabels.get(key) ?? key,
        score === null ? null : `${score}/5`,
        word ? `(${word})` : null,
      ]
        .filter(Boolean)
        .join(' ')
    ),
  ].filter(Boolean)
  const merged = appended(keep.text, absorbedTitle, [
    marks.join(' ; '),
    absorb.text,
  ])
  return merged && merged.text.length > OPINION_TEXT_MAX ? 'tooLong' : merged
}

/** Les champs du contact de l'annonceur qu'une fusion peut compléter. */
export const MERGE_CONTACT_FIELDS = [
  'contactName',
  'email',
  'phone',
  'portalMessageUrl',
  'preferredChannel',
] as const
export type MergeContactField = (typeof MERGE_CONTACT_FIELDS)[number]
export type MergeContact = Partial<Record<MergeContactField, string | null>>

/**
 * Le contact de l'annonceur quand les deux fiches en ont un : ses vides se
 * complètent si c'est la même agence, jamais le nom de l'une avec le
 * téléphone de l'autre. `left` : une partie de l'autre contact n'est pas
 * reprise. Des noms de champs seulement : le contact n'entre ni au journal
 * ni dans la trace de la fusion.
 */
export function mergeContactPlan(
  keep: { contact: MergeContact; seller: SellerFacts },
  absorb: { contact: MergeContact; seller: SellerFacts }
): { fill: MergeContactField[]; left: boolean } {
  const same =
    sameAgency(keep.seller.sellerName, absorb.seller.sellerName) ||
    (keep.seller.sellerType === 'private' &&
      absorb.seller.sellerType === 'private') ||
    (isEmptySeller(keep.seller) && isEmptySeller(absorb.seller))
  const brought = MERGE_CONTACT_FIELDS.filter(
    field =>
      absorb.contact[field] && absorb.contact[field] !== keep.contact[field]
  )
  const fill = same ? brought.filter(field => !keep.contact[field]) : []
  // Le canal préféré n'est qu'un réglage : seul, il ne se perd pas.
  const left = brought.some(
    field => field !== 'preferredChannel' && !fill.includes(field)
  )
  return { fill, left }
}

type RenovationFacts = Omit<Renovation, 'items'> & {
  items: readonly { label: string; amount: number | null }[]
}

const itemText = (item: { label: string; amount: number | null }): string =>
  item.amount === null
    ? item.label
    : `${item.label} : ${formatEuros(item.amount)}`

/** Les colonnes complétées, avec leur valeur d'avant, et le texte recopié. */
export interface MergedDetails {
  changes: Record<string, MergeReplacement>
  notesAppended: string | null
  differences: ListingMergeField[]
}

/**
 * Les travaux quand les deux fiches en ont : niveau et durée manquants se
 * complètent, les postes ne passent que si la gardée n'a rien chiffré (les
 * ajouter aux siens compterait deux fois les mêmes travaux) ; sinon ils sont
 * recopiés dans ses notes, comme le reste. Null si l'autre n'ajoute rien.
 */
export function mergedRenovation(
  keep: RenovationFacts,
  absorb: RenovationFacts,
  absorbedTitle: string
): (MergedDetails & { takeItems: boolean }) | null {
  const changes: MergedDetails['changes'] = {}
  const own = keep.items.map(itemText)
  const others = absorb.items.map(itemText)
  const blank = own.length === 0 && keep.level === null && !keep.notes?.trim()
  const takeItems = own.length === 0 && others.length > 0
  if (blank && absorb.active && !keep.active) {
    changes.active = { before: false, after: true }
  }
  if (keep.level === null && absorb.level !== null) {
    changes.level = { before: null, after: absorb.level }
  }
  if (keep.durationMonths === null && absorb.durationMonths !== null) {
    changes.durationMonths = { before: null, after: absorb.durationMonths }
  }
  const missing = others.filter(text => !own.includes(text))
  const notes = appended(keep.notes, absorbedTitle, [
    absorb.notes?.trim() === keep.notes?.trim() ? null : absorb.notes,
    absorb.level !== null && keep.level !== null && absorb.level !== keep.level
      ? `Niveau : ${RENOVATION_LEVEL_LABELS[absorb.level]}`
      : null,
    absorb.durationMonths !== null &&
    keep.durationMonths !== null &&
    absorb.durationMonths !== keep.durationMonths
      ? `Durée : ${absorb.durationMonths} mois`
      : null,
    !takeItems && missing.length ? `Postes : ${missing.join(' ; ')}` : null,
  ])
  if (notes) changes.notes = { before: keep.notes, after: notes.text }
  if (!takeItems && Object.keys(changes).length === 0) return null
  return {
    changes,
    takeItems,
    notesAppended: notes?.appended ?? null,
    differences: [],
  }
}

/** Les réponses de la phase 2 et la valeur qui veut dire « pas encore dit ». */
const RENTAL_PLAN_FIELDS = [
  ['rentControl', 'Encadrement des loyers', 'auto'],
  ['marketRent', 'Loyer de marché', null],
  ['demand', 'Demande locative', null],
  ['coOwnershipAllowsRental', 'Location permise par le règlement', 'unknown'],
  ['decencyCompliant', 'Logement décent', 'unknown'],
  ['rentalPermitRequired', 'Permis de louer', 'unknown'],
] as const satisfies readonly (readonly [
  keyof RentalPlan,
  string,
  string | null,
])[]

/**
 * La phase 2 quand les deux fiches en ont une : les réponses manquantes se
 * complètent, les notes sont recopiées, une réponse contraire est rendue
 * dans `differences`. Le loyer visé a sa règle (`mergeTargetRentFill`), le
 * plafond suit l'arrêté. Null si l'autre n'apporte rien.
 */
export function mergedRentalPlan(
  keep: RentalPlan,
  absorb: RentalPlan,
  absorbedTitle: string
): MergedDetails | null {
  const changes: MergedDetails['changes'] = {}
  const differences: ListingMergeField[] = []
  for (const [field, label, empty] of RENTAL_PLAN_FIELDS) {
    const kept = keep[field]
    const other = absorb[field]
    if (other === empty || other === kept) continue
    if (kept === empty) changes[field] = { before: kept, after: other }
    else {
      differences.push({
        field,
        label,
        kept: formatActivityValue(field, kept),
        other: formatActivityValue(field, other),
      })
    }
  }
  const notes = appended(keep.notes, absorbedTitle, [
    absorb.notes?.trim() === keep.notes?.trim() ? null : absorb.notes,
  ])
  if (notes) changes.notes = { before: keep.notes, after: notes.text }
  if (Object.keys(changes).length + differences.length === 0) return null
  return { changes, differences, notesAppended: notes?.appended ?? null }
}

/** « Le contact … n'est pas repris », dit avant de fusionner. */
export const MERGE_CONTACT_LEFT_TEXT =
  'Le contact de l’annonceur n’est pas repris en entier : la fiche gardée a déjà le sien. Note-le avant si tu en as besoin.'

/**
 * Ce que la fusion d'un groupe fait de ce qui se contredit, et ce qui ne sera
 * pas repris, dit avant de confirmer.
 */
export function mergeGroupLeftLines(
  sides: readonly Pick<
    DuplicateSide,
    'id' | 'title' | 'hasContact' | 'photoCount' | 'sellers' | 'counts'
  >[],
  keepId: string,
  absorbedIds: readonly string[]
): string[] {
  const keep = sides.find(side => side.id === keepId)
  const absorbed = sides.filter(side => absorbedIds.includes(side.id))
  if (!keep || absorbed.length === 0) return []
  const lines = [
    `Les visites, offres, liens, prix et notes rejoignent la fiche gardée. ${absorbed.length > 1 ? 'Les autres fiches sont supprimées' : 'L’autre fiche est supprimée'} après ${MERGED_LISTING_RETENTION_DAYS} jours, avec ${absorbed.length > 1 ? 'leur' : 'son'} journal ; d’ici là, la fusion s’annule.`,
  ]
  const reviewed = [keep, ...absorbed].filter(side => side.counts.opinions > 0)
  if (reviewed.length > 1) {
    lines.push(
      'Si un membre a donné son avis sur plusieurs fiches, celui de la fiche gardée reste et les autres y sont recopiés.'
    )
  }
  const contacts = [keep, ...absorbed].filter(side => side.hasContact)
  if (contacts.length > 1) {
    const [owner, ...others] = contacts
    const [seller] = owner?.sellers ?? []
    const apart = others.filter(
      side =>
        !sameAgency(seller?.sellerName, side.sellers[0]?.sellerName ?? null)
    )
    lines.push(
      apart.length
        ? `Le contact de l’annonceur de ${apart.map(side => `« ${side.title} »`).join(' et ')} n’est pas repris : ce n’est pas la même agence. Note-le avant si tu en as besoin.`
        : 'Même agence : son contact sur la fiche gardée reste, complété par les autres.'
    )
  }
  const photos = [keep, ...absorbed].reduce((sum, s) => sum + s.photoCount, 0)
  if (photos > PORTAL_PHOTOS_MAX) {
    lines.push(
      `Une annonce garde ${PORTAL_PHOTOS_MAX} photos du portail au plus : celles de la fiche gardée d’abord.`
    )
  }
  return lines
}
