import {
  DUPLICATE_EXCERPT_MAX,
  DUPLICATE_GROUP_MAX,
  LISTING_FIELD_LABELS,
  LISTING_STATUS_LABELS,
  LOCATION_PRECISION_LABELS,
  MERGE_LOCATION_CHOICE,
  MERGE_PRICE_CHOICE,
} from '@apart/contracts'
import type {
  DuplicateFieldConflict,
  DuplicateFieldValue,
  DuplicateGroup,
  DuplicatePairView,
  DuplicateSide,
  FieldProvenanceMap,
  FieldSource,
  ListingStatus,
} from '@apart/contracts'
import { formatActivityValue } from './activity.js'
import { formatEuros, formatPercent } from './format.js'
import { verdictLabel } from './known-figures.js'
import {
  MERGE_FILL_FIELDS,
  fieldsReadTogether,
  isEmptyMergeValue,
  mergeFieldPlan,
  mergeGroupRefusal,
  mergeSellersPlan,
  neverKeptOverKept,
} from './listing-merge.js'
import type { MergeFieldValues } from './listing-merge.js'
import {
  mergePricesDiffer,
  preferredPriceOwner,
} from './listing-merge-price.js'
import type { MergePriceSide } from './listing-merge-price.js'
import { otherSellerText } from './seller.js'

/**
 * Lot 36 (ADR 0054) : « Doublons à confirmer », sans E/S. Regrouper les
 * questions « même bien ? » par bien, comparer les fiches fait par fait,
 * présélectionner la valeur retenue de chaque champ en conflit, dire ce qui
 * empêche ou déconseille une fusion.
 */

/** La longueur d'une valeur dans « ce qui sera complété ». */
const FILL_TEXT_MAX = 90
const NO_SELLER: DuplicateSide['sellers'][number] = {
  sellerType: 'unknown',
  sellerName: null,
  sellerReference: null,
}

/** Une question en attente entre deux fiches. */
export interface DuplicateLink {
  listingAId: string
  listingBId: string
  askedAt: string
}

/**
 * Les questions regroupées par bien : A ressemble à B et B à C, c'est un seul
 * groupe de trois. La question la plus ancienne d'abord, dans un groupe comme
 * entre les groupes.
 */
export function duplicateGroupsOf(
  links: readonly DuplicateLink[]
): { ids: string[]; askedAt: string }[] {
  const sorted = [...links].sort(
    (a, b) =>
      a.askedAt.localeCompare(b.askedAt) ||
      a.listingAId.localeCompare(b.listingAId) ||
      a.listingBId.localeCompare(b.listingBId)
  )
  let groups: { ids: string[]; askedAt: string }[] = []
  for (const { listingAId, listingBId, askedAt } of sorted) {
    const touched = groups.filter(
      g => g.ids.includes(listingAId) || g.ids.includes(listingBId)
    )
    const [first, ...others] = touched
    if (!first) {
      groups.push({ ids: [listingAId, listingBId], askedAt })
      continue
    }
    const ids = new Set([
      ...touched.flatMap(g => g.ids),
      listingAId,
      listingBId,
    ])
    first.ids = [...ids]
    groups = groups.filter(g => !others.includes(g))
  }
  return groups
}

/** L'identité d'un groupe : ses fiches, quel que soit leur ordre. */
export function duplicateGroupKey(ids: readonly string[]): string {
  return [...ids].sort().join('_')
}

/** Les fiches montrées d'un groupe trop grand, et combien restent. */
export function duplicateGroupShown(ids: readonly string[]): {
  ids: string[]
  hidden: number
} {
  const shown = ids.slice(0, DUPLICATE_GROUP_MAX)
  return { ids: shown, hidden: ids.length - shown.length }
}

/** « 2 biens en double à confirmer, 5 fiches ». */
export function duplicateGroupsSummary(sizes: readonly number[]): string {
  if (sizes.length === 0) return 'Aucun doublon à confirmer'
  const listings = sizes.reduce((sum, size) => sum + size, 0)
  return `${sizes.length} ${sizes.length > 1 ? 'biens' : 'bien'} en double à confirmer, ${listings} fiches`
}

/** Le début d'une description, coupé à un mot. */
export function descriptionExcerpt(
  description: string | null | undefined,
  max: number = DUPLICATE_EXCERPT_MAX
): string | null {
  const text = (description ?? '').replace(/\s+/g, ' ').trim()
  if (!text) return null
  if (text.length <= max) return text
  const cut = text.slice(0, max - 1)
  const space = cut.lastIndexOf(' ')
  return `${cut.slice(0, space > max / 2 ? space : cut.length).trimEnd()}…`
}

// ---------------------------------------------------------------------------
// Les valeurs en conflit
// ---------------------------------------------------------------------------

/** À qui se fier : un membre, l'agence, une source ouverte, la page, l'IA, une estimation. */
const SOURCE_RANK: Record<FieldSource, number> = {
  user: 5,
  agency: 4,
  open_data: 3,
  listing: 2,
  ai: 1,
  estimated: 0,
}
const rankOf = (value: DuplicateFieldValue): number =>
  SOURCE_RANK[value.source ?? 'listing']

/**
 * Les champs remplis avec des valeurs différentes d'une fiche à l'autre. Les
 * photos se réunissent, le lieu a sa règle : ils n'y sont pas.
 */
export function duplicateFieldConflicts(
  sides: readonly {
    id: string
    values: MergeFieldValues
    fieldSources: FieldProvenanceMap
  }[]
): DuplicateFieldConflict[] {
  const conflicts: DuplicateFieldConflict[] = []
  for (const field of MERGE_FILL_FIELDS) {
    if (field === 'portalPhotos') continue
    const filled = sides.filter(side => !isEmptyMergeValue(side.values[field]))
    const values = filled.map(side => {
      const value = side.values[field]
      return {
        listingId: side.id,
        text: formatActivityValue(field, value) ?? '',
        size: typeof value === 'string' ? value.length : 0,
        source: side.fieldSources[field]?.source ?? null,
      }
    })
    const distinct = new Set(
      filled.map(side => JSON.stringify(side.values[field]))
    )
    const texts = new Set(values.map(value => value.text))
    if (distinct.size < 2 || (texts.size < 2 && field !== 'description')) {
      continue
    }
    conflicts.push({
      field,
      label: LISTING_FIELD_LABELS[field] ?? field,
      values,
    })
  }
  return conflicts
}

/**
 * La fiche dont la valeur est retenue, champ par champ : la source la plus
 * sûre, la description la plus longue, sinon la fiche gardée. Les champs qui
 * se lisent ensemble (DPE, honoraires, étage) viennent de la même fiche.
 */
export function preferredFieldOwners(
  fields: readonly DuplicateFieldConflict[],
  keepId: string
): Record<string, string> {
  const owners: Record<string, string> = {}
  const pick = (conflict: DuplicateFieldConflict): string => {
    const score = (value: DuplicateFieldValue): number =>
      conflict.field === 'description' ? value.size : rankOf(value)
    const best = [...conflict.values].sort(
      (a, b) =>
        score(b) - score(a) ||
        Number(b.listingId === keepId) - Number(a.listingId === keepId)
    )[0] as DuplicateFieldValue
    return best.listingId
  }
  for (const conflict of fields) {
    // Le premier champ d'un groupe en décide pour les autres.
    const leader = fieldsReadTogether(conflict.field).find(
      field => owners[field] !== undefined
    )
    owners[conflict.field] = leader
      ? (owners[leader] as string)
      : pick(conflict)
  }
  return owners
}

type PlacedSide = Pick<
  DuplicateSide,
  | 'id'
  | 'locationPrecision'
  | 'manualPoint'
  | 'address'
  | 'district'
  | 'commune'
>

const PLACE_RANK = { exact: 3, street: 2, district: 1, commune: 0 } as const

/**
 * La fiche dont l'adresse et le repère seront gardés : même règle que
 * `mergeLocationPlan`, appliquée aux fiches l'une après l'autre.
 */
export function preferredLocationOwner(
  sides: readonly PlacedSide[],
  keepId: string
): string {
  const rank = (side: PlacedSide): number =>
    side.locationPrecision ? PLACE_RANK[side.locationPrecision] : -1
  let owner = sides.find(side => side.id === keepId)
  if (!owner) return keepId
  for (const side of sides) {
    if (side.id === owner.id || rank(side) < 0) continue
    const better =
      !owner.manualPoint &&
      (rank(side) > rank(owner) ||
        (rank(side) === rank(owner) && side.manualPoint))
    if (better) owner = side
  }
  return owner.id
}

/**
 * Les choix à envoyer pour fusionner : seulement ceux où une autre fiche que
 * la gardée l'emporte, parmi les fiches fusionnées, le lieu, et le prix s'il
 * diffère.
 */
export function mergeChoices(input: {
  fields: readonly DuplicateFieldConflict[]
  sides: readonly (PlacedSide & MergePriceSide)[]
  keepId: string
  /** Les fiches qui participent à la fusion (la gardée comprise). */
  included: readonly string[]
  /** Les valeurs que le membre a retenues lui-même. */
  overrides?: Readonly<Record<string, string>>
}): Record<string, string> {
  const inside = new Set(input.included)
  const fields = input.fields
    .map(conflict => ({
      ...conflict,
      values: conflict.values.filter(v => inside.has(v.listingId)),
    }))
    .filter(conflict => conflict.values.length > 0)
  const sides = input.sides.filter(side => inside.has(side.id))
  const owners: Record<string, string> = {
    ...preferredFieldOwners(fields, input.keepId),
    [MERGE_LOCATION_CHOICE]: preferredLocationOwner(sides, input.keepId),
    ...(mergePricesDiffer(sides)
      ? { [MERGE_PRICE_CHOICE]: preferredPriceOwner(sides, input.keepId) }
      : {}),
  }
  for (const [field, id] of Object.entries(input.overrides ?? {})) {
    if (!inside.has(id)) continue
    owners[field] = id
    for (const together of fieldsReadTogether(field)) {
      if (together in owners) owners[together] = id
    }
  }
  return owners
}

// ---------------------------------------------------------------------------
// La comparaison, ligne par ligne
// ---------------------------------------------------------------------------

/** Un fait comparé : une valeur par fiche, dans l'ordre des fiches. */
export interface DuplicateFactRow {
  key: string
  label: string
  values: (string | null)[]
  /** Vrai si deux fiches au moins ne disent pas la même chose. */
  differs: boolean
}

const area = (value: number | null): string | null =>
  value === null
    ? null
    : `${value.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} m²`

const yesNo = (value: boolean | null): string | null =>
  value === null ? null : value ? 'Oui' : 'Non'

function floorText(side: DuplicateSide): string | null {
  if (side.floor === null) return null
  const floor = side.floor === 0 ? 'RDC' : String(side.floor)
  return side.floorsTotal ? `${floor} sur ${side.floorsTotal}` : floor
}

/** Le lieu d'une fiche : adresse ou quartier, commune, et la précision du repère. */
export function duplicatePlaceText(side: PlacedSide): string | null {
  const where = [side.address ?? side.district, side.commune]
    .filter(Boolean)
    .join(', ')
  if (!where) return null
  return side.locationPrecision
    ? `${where} (${LOCATION_PRECISION_LABELS[side.locationPrecision].toLowerCase()})`
    : where
}

/** Ce qui permet de reconnaître un bien, comparé fiche par fiche. */
export function duplicateFactRows(
  sides: readonly DuplicateSide[]
): DuplicateFactRow[] {
  const row = (
    key: string,
    label: string,
    read: (side: DuplicateSide) => string | null,
    /** Texte libre (« gaz », « gaz individuel ») : montré, jamais dit différent. */
    free = false
  ): DuplicateFactRow => {
    const values = sides.map(read)
    const known = values.filter((v): v is string => v !== null)
    return { key, label, values, differs: !free && new Set(known).size > 1 }
  }
  const rows = [
    row('price', 'Prix', side => formatEuros(side.price)),
    row('surface', 'Surface', side => area(side.surface)),
    row('rooms', 'Pièces', side =>
      side.rooms === null
        ? null
        : side.bedrooms
          ? `${side.rooms}, dont ${side.bedrooms} chambre${side.bedrooms > 1 ? 's' : ''}`
          : String(side.rooms)
    ),
    row('floor', 'Étage', floorText),
    row('dpe', 'DPE', side => side.dpeClass),
    row('ges', 'GES', side => side.gesClass),
    row('year', 'Construction', side =>
      side.constructionYear === null ? null : String(side.constructionYear)
    ),
    row('charges', 'Charges par an', side =>
      side.annualCharges === null ? null : formatEuros(side.annualCharges)
    ),
    row('tax', 'Taxe foncière', side =>
      side.propertyTax === null ? null : formatEuros(side.propertyTax)
    ),
    row('lots', 'Lots', side =>
      side.lotsCount === null ? null : String(side.lotsCount)
    ),
    row('elevator', 'Ascenseur', side => yesNo(side.elevator)),
    row('heating', 'Chauffage', side => side.heatingType, true),
    row('outdoor', 'Extérieur', side => side.outdoor, true),
    row('parking', 'Stationnement', side => side.parking, true),
    row('cellar', 'Cave', side => yesNo(side.cellar)),
    row('place', 'Lieu', duplicatePlaceText),
    row('seller', 'Vendeur', side =>
      side.sellers.length ? side.sellers.map(otherSellerText).join(' ; ') : null
    ),
    row('status', 'Étape', side => LISTING_STATUS_LABELS[side.status]),
  ]
  return rows.filter(r => r.values.some(value => value !== null))
}

/**
 * ADR 0057 : ce que l'application calcule pour chaque fiche. Un écart ne dit
 * rien du bien (il vient du prix ou du lieu) : jamais marqué « diffère ». Un
 * chiffre inconnu se lit « À confirmer ».
 */
export function duplicateFigureRows(
  sides: readonly Pick<DuplicateSide, 'figures'>[]
): DuplicateFactRow[] {
  const row = (
    key: string,
    label: string,
    read: (figures: DuplicateSide['figures']) => string | null
  ): DuplicateFactRow => ({
    key,
    label,
    values: sides.map(side => read(side.figures)),
    differs: false,
  })
  const euros = (value: number | null, unit = ''): string | null =>
    value === null ? null : `${formatEuros(value)}${unit}`
  return [
    row('pricePerM2', 'Prix au m²', f => euros(f.pricePerM2, '/m²')),
    row('targetRent', 'Loyer visé', f =>
      f.targetRent === null
        ? null
        : `${euros(f.targetRent, '/mois')}${f.rentEstimated ? ' (estimé)' : ''}`
    ),
    row('targetPrice', 'Prix cible', f => euros(f.targetPrice)),
    row('grossYield', 'Rendement brut', f =>
      f.grossYield === null ? null : formatPercent(f.grossYield)
    ),
    row('verdict', 'Rentabilité', f => verdictLabel(f.verdict)),
  ]
}

const pairOf = (
  pairs: readonly DuplicatePairView[],
  a: string,
  b: string
): DuplicatePairView | undefined =>
  pairs.find(
    pair =>
      (pair.listingAId === a && pair.listingBId === b) ||
      (pair.listingAId === b && pair.listingBId === a)
  )

/** La comparaison de deux fiches du groupe. */
export function duplicatePairView(
  pairs: readonly DuplicatePairView[],
  a: string,
  b: string
): DuplicatePairView | null {
  return pairOf(pairs, a, b) ?? null
}

/**
 * Les fiches à fusionner d'office avec la gardée : toutes, sauf celles qu'un
 * membre a déjà dites distinctes d'elle ou d'une autre déjà prise, et celles
 * qu'elle ne peut pas absorber (une suivie dans une jamais gardée).
 */
export function defaultAbsorbed(
  sides: readonly Pick<DuplicateSide, 'id' | 'neverKept'>[],
  pairs: readonly DuplicatePairView[],
  keepId: string
): string[] {
  const together = [keepId]
  const keep = sides.find(side => side.id === keepId)
  for (const side of sides) {
    const { id } = side
    if (id === keepId || (keep && neverKeptOverKept(keep, side))) continue
    const apart = together.some(
      other => pairOf(pairs, other, id)?.verdict === 'distinct'
    )
    if (!apart) together.push(id)
  }
  return together.slice(1)
}

/** Une information qui manque à la fiche gardée, et la fiche qui l'apporte. */
export interface MergeFillLine {
  field: string
  label: string
  text: string
  listingId: string
}

/**
 * Ce que la fusion d'un groupe complétera sur la fiche gardée, dit avant de
 * confirmer : la règle est celle de la fusion elle-même (`mergeFieldPlan`,
 * `mergeSellersPlan`), une fiche absorbée après l'autre.
 */
export function mergeGroupFillLines(
  sides: readonly DuplicateSide[],
  keepId: string,
  absorbedIds: readonly string[],
  choices: Readonly<Record<string, string>> = {}
): MergeFillLine[] {
  const keep = sides.find(side => side.id === keepId)
  if (!keep) return []
  const lines: MergeFillLine[] = []
  const valuesOf = (side: DuplicateSide): MergeFieldValues => ({
    ...side.values,
    description: side.description,
    portalPhotos: side.photos,
  })
  let values = valuesOf(keep)
  let place = duplicatePlaceText(keep)
  let rent = keep.figures
  let [seller = NO_SELLER, ...others] = keep.sellers
  for (const id of absorbedIds) {
    const side = sides.find(other => other.id === id)
    if (!side) continue
    const add = (field: string, label: string, text: string): void => {
      lines.push({ field, label, text, listingId: id })
    }
    const chosen = Object.entries(choices)
      .filter(([, owner]) => owner === id)
      .map(([field]) => field)
    const plan = mergeFieldPlan(values, valuesOf(side), new Set(chosen))
    for (const fill of plan.fills) {
      const text = fill.other ?? ''
      add(
        fill.field,
        fill.label,
        fill.field === 'portalPhotos'
          ? String(side.photos.length)
          : (descriptionExcerpt(text, FILL_TEXT_MAX) ?? '')
      )
    }
    values = { ...values, ...plan.values }
    for (const [field, change] of Object.entries(plan.replaced)) {
      values = { ...values, [field]: change.after }
    }
    const otherPlace = duplicatePlaceText(side)
    if (place === null && otherPlace !== null) {
      add(MERGE_LOCATION_CHOICE, 'Adresse et repère', otherPlace)
      place = otherPlace
    }
    const { targetRent, rentEstimated } = side.figures
    if (
      targetRent !== null &&
      !rentEstimated &&
      (rent.targetRent === null || rent.rentEstimated)
    ) {
      add('rentalPlan.targetRent', 'Loyer visé', formatEuros(targetRent))
      rent = side.figures
    }
    const [otherSeller = NO_SELLER, ...rest] = side.sellers
    const sellers = mergeSellersPlan({
      keep: seller,
      keepOthers: others,
      absorb: otherSeller,
      absorbOthers: rest,
    })
    if (sellers.principal) {
      add('seller', 'Vendeur', otherSellerText(sellers.principal))
      seller = sellers.principal
    }
    others = [...others, ...sellers.add]
  }
  return lines
}

/** Ce que « C'est la même » envoie quand le membre ne règle rien lui-même. */
export function defaultMergeRequest(
  group: Pick<DuplicateGroup, 'sides' | 'pairs' | 'fields' | 'suggestedKeepId'>
): { keepId: string; absorbedIds: string[]; choices: Record<string, string> } {
  const { sides, pairs, fields, suggestedKeepId: keepId } = group
  const absorbedIds = defaultAbsorbed(sides, pairs, keepId)
  return {
    keepId,
    absorbedIds,
    choices: mergeChoices({
      fields,
      sides,
      keepId,
      included: [keepId, ...absorbedIds],
    }),
  }
}

/**
 * Les paires tranchées par « des biens différents » : toutes celles du
 * groupe, ou, si une seule fiche est à part, celle-ci avec les autres.
 */
export function distinctPairs(
  ids: readonly string[],
  apart?: string
): { listingId: string; otherId: string }[] {
  if (apart !== undefined) {
    return ids
      .filter(id => id !== apart)
      .map(otherId => ({ listingId: apart, otherId }))
  }
  return ids.flatMap((listingId, index) =>
    ids.slice(index + 1).map(otherId => ({ listingId, otherId }))
  )
}

const ARCHIVED: readonly ListingStatus[] = [
  'discarded',
  'offer_refused',
  'sold_or_withdrawn',
]

/**
 * Avant de fusionner : ce qui l'empêche (`refusal`), ou ce qu'il faut savoir
 * (`warning` : garder une fiche archivée range aux archives une annonce
 * encore suivie ; deux des fiches réunies ont été dites distinctes).
 */
export function duplicateMergeCheck(
  sides: readonly DuplicateSide[],
  keepId: string,
  absorbedIds: readonly string[],
  pairs: readonly DuplicatePairView[] = []
): { refusal: string | null; warning: string | null } {
  const keep = sides.find(side => side.id === keepId)
  if (!keep) return { refusal: 'Choisis la fiche à garder.', warning: null }
  const absorbed = sides.filter(side => absorbedIds.includes(side.id))
  if (absorbed.length === 0) {
    return {
      refusal: 'Choisis au moins une fiche à fusionner.',
      warning: null,
    }
  }
  const facts = (side: DuplicateSide) => ({ ...side, mergedIntoId: null })
  const refusal = mergeGroupRefusal(facts(keep), absorbed.map(facts))
  const active = absorbed.find(side => !ARCHIVED.includes(side.status))
  const together = [keep, ...absorbed]
  const denied = together
    .flatMap((a, index) => together.slice(index + 1).map(b => [a, b] as const))
    .filter(([a, b]) => pairOf(pairs, a.id, b.id)?.verdict === 'distinct')
  const warnings = [
    ...denied.map(
      ([a, b]) =>
        `« ${a.title} » et « ${b.title} » ont été dites deux biens différents : ne les réunis que si c’était une erreur.`
    ),
    ...(ARCHIVED.includes(keep.status) && active
      ? [
          `« ${keep.title} » est « ${LISTING_STATUS_LABELS[keep.status].toLowerCase()} » : l’annonce fusionnée le sera aussi, alors que « ${active.title} » est encore suivie.`,
        ]
      : []),
  ]
  return {
    refusal,
    warning: !refusal && warnings.length ? warnings.join(' ') : null,
  }
}

/** « 3 fiches fusionnées dans « A » », dit après la fusion d'un groupe. */
export function mergedGroupText(keptTitle: string, absorbed: number): string {
  return absorbed > 1
    ? `${absorbed + 1} fiches réunies dans « ${keptTitle} »`
    : `Les deux fiches sont réunies dans « ${keptTitle} »`
}

/** « Deux biens différents : la question ne sera plus posée ». */
export function distinctPairsText(count: number): string {
  return count > 1
    ? 'Des biens différents : ces questions ne seront plus posées'
    : 'Deux biens différents : la question ne sera plus posée'
}
