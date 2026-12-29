import { DpeClassSchema, ListingUpdateSchema } from '@apart/contracts'
import type { Listing, ListingUpdate } from '@apart/contracts'
import { annualAmount } from '@apart/domain'
import type { AmountPeriod } from '@apart/domain'
import { numberInputError, parseNumberInput } from './format'

/**
 * Lot 37 (ADR 0055) : la saisie rapide du tri. Un membre qui lit une donnée
 * sur le portail la pose ici sans ouvrir la fiche : quelques champs, chacun
 * seul, une mise à jour qui n'envoie que ce qui a changé (la provenance
 * « saisi » vient du serveur). Pur, testé.
 */
export type QuickFieldKey =
  | 'price'
  | 'addressRaw'
  | 'commune'
  | 'district'
  | 'surface'
  | 'rooms'
  | 'bedrooms'
  | 'floor'
  | 'floorsTotal'
  | 'elevator'
  | 'outdoor'
  | 'parking'
  | 'cellar'
  | 'constructionYear'
  | 'condition'
  | 'dpeClass'
  | 'gesClass'
  | 'heatingType'
  | 'annualCharges'
  | 'propertyTax'
  | 'lotsCount'
  | 'votedWorks'
  | 'proceedings'
  | 'feesAmount'

type QuickKind = 'number' | 'text' | 'boolean' | 'class'

export interface QuickField {
  label: string
  kind: QuickKind
  unit?: string
  hint?: string
  /** Un montant qu'une annonce donne au mois, au trimestre ou à l'année. */
  periodic?: boolean
}

export const QUICK_FIELDS: Readonly<Record<QuickFieldKey, QuickField>> = {
  price: { label: 'Prix affiché', kind: 'number', unit: '€' },
  addressRaw: {
    label: 'Adresse',
    kind: 'text',
    hint: 'Le repère et le quartier sont recalculés.',
  },
  commune: { label: 'Commune', kind: 'text' },
  district: { label: 'Quartier', kind: 'text' },
  surface: { label: 'Surface Carrez', kind: 'number', unit: 'm²' },
  rooms: { label: 'Pièces', kind: 'number' },
  bedrooms: { label: 'Chambres', kind: 'number' },
  floor: { label: 'Étage', kind: 'number', hint: '0 = rez-de-chaussée' },
  floorsTotal: { label: 'Étages de l’immeuble', kind: 'number' },
  elevator: { label: 'Ascenseur', kind: 'boolean' },
  outdoor: { label: 'Extérieur', kind: 'text', hint: 'Balcon 6 m², jardin…' },
  parking: { label: 'Stationnement', kind: 'text' },
  cellar: { label: 'Cave', kind: 'boolean' },
  constructionYear: { label: 'Année de construction', kind: 'number' },
  condition: { label: 'État', kind: 'text' },
  dpeClass: { label: 'DPE', kind: 'class' },
  gesClass: { label: 'GES', kind: 'class' },
  heatingType: { label: 'Chauffage', kind: 'text' },
  annualCharges: {
    label: 'Charges de copropriété',
    kind: 'number',
    unit: '€',
    periodic: true,
  },
  propertyTax: { label: 'Taxe foncière', kind: 'number', unit: '€/an' },
  lotsCount: { label: 'Lots de la copropriété', kind: 'number' },
  votedWorks: { label: 'Travaux votés', kind: 'text' },
  proceedings: { label: 'Procédures en cours', kind: 'text' },
  feesAmount: { label: 'Honoraires', kind: 'number', unit: '€' },
}

const LOCATION_KEYS: readonly QuickFieldKey[] = [
  'addressRaw',
  'commune',
  'district',
]

export const PERIOD_OPTIONS: readonly { value: AmountPeriod; label: string }[] =
  [
    { value: 'year', label: 'par an' },
    { value: 'quarter', label: 'par trimestre' },
    { value: 'month', label: 'par mois' },
  ]

export const BOOLEAN_OPTIONS = [
  { value: '', label: 'Non indiqué' },
  { value: 'true', label: 'Oui' },
  { value: 'false', label: 'Non' },
] as const

export const CLASS_OPTIONS = [
  { value: '', label: 'Non indiqué' },
  ...DpeClassSchema.options.map(value => ({ value, label: value })),
] as const

/** La saisie : une chaîne par champ, et la période des charges. */
export interface QuickDraft {
  values: Partial<Record<QuickFieldKey, string>>
  period: AmountPeriod
}

/** La valeur enregistrée d'un champ. */
export function quickValue(
  listing: Pick<Listing, 'location'> & Partial<Listing>,
  key: QuickFieldKey
): string | number | boolean | null {
  switch (key) {
    case 'addressRaw':
    case 'commune':
    case 'district':
      return listing.location[key]
    // Une alerte sans prix lu est enregistrée à zéro : ce n'est pas un prix.
    case 'price':
      return listing.price ? listing.price : null
    default:
      return listing[key] ?? null
  }
}

const asText = (value: string | number | boolean | null): string =>
  value === null ? '' : String(value)

export function quickDraft(
  listing: Listing,
  keys: readonly QuickFieldKey[]
): QuickDraft {
  return {
    values: Object.fromEntries(
      keys.map(key => [key, asText(quickValue(listing, key))])
    ),
    period: 'year',
  }
}

/** Ce qui a changé depuis l'ouverture de la saisie. */
export function quickChanges(
  before: QuickDraft,
  draft: QuickDraft
): QuickFieldKey[] {
  return (Object.keys(draft.values) as QuickFieldKey[]).filter(
    key =>
      (draft.values[key] ?? '').trim() !== (before.values[key] ?? '').trim() ||
      (QUICK_FIELDS[key].periodic === true &&
        draft.period !== before.period &&
        (draft.values[key] ?? '').trim() !== '')
  )
}

function parsed(
  key: QuickFieldKey,
  raw: string,
  period: AmountPeriod
): string | number | boolean | null {
  const text = raw.trim()
  if (text === '') return null
  switch (QUICK_FIELDS[key].kind) {
    case 'number': {
      const value = parseNumberInput(text)
      return value !== null && QUICK_FIELDS[key].periodic
        ? annualAmount(value, period)
        : value
    }
    case 'boolean':
      return text === 'true'
    default:
      return text
  }
}

export interface QuickPatch {
  /** Ce qu'il faut envoyer ; null si une erreur bloque ou si rien n'a changé. */
  patch: ListingUpdate | null
  errors: Partial<Record<QuickFieldKey, string>>
}

/**
 * La mise à jour d'une saisie : seulement les champs changés. La localisation
 * part entière, comme depuis la fiche : le serveur la remplace, et replace le
 * repère quand l'adresse a changé.
 */
export function quickPatch(
  listing: Pick<Listing, 'location'>,
  before: QuickDraft,
  draft: QuickDraft
): QuickPatch {
  const errors: QuickPatch['errors'] = {}
  const patch: Record<string, unknown> = {}
  const location: Record<string, unknown> = {}
  for (const key of quickChanges(before, draft)) {
    const raw = draft.values[key] ?? ''
    if (QUICK_FIELDS[key].kind === 'number') {
      const unreadable = numberInputError(raw)
      if (unreadable) {
        errors[key] = unreadable
        continue
      }
    }
    const value = parsed(key, raw, draft.period)
    if (key === 'price' && !value) {
      errors.price = 'Le prix ne se vide pas : écris le prix affiché.'
      continue
    }
    const check = LOCATION_KEYS.includes(key)
      ? { location: { [key]: value } }
      : { [key]: value }
    if (!ListingUpdateSchema.safeParse(check).success) {
      errors[key] =
        QUICK_FIELDS[key].kind === 'number'
          ? 'Cette valeur n’est pas possible ici.'
          : 'Ce texte est trop long.'
      continue
    }
    if (LOCATION_KEYS.includes(key)) location[key] = value
    else patch[key] = value
    // « 3e sur 5 » lu sur la page ne vaut plus quand l'étage est corrigé.
    if (key === 'floor') patch.floorLabel = null
  }
  if (Object.keys(location).length) {
    const { addressRaw, commune, district, point, precision } = listing.location
    patch.location = {
      addressRaw,
      commune,
      district,
      point,
      precision: point ? precision : null,
      ...location,
    }
  }
  return Object.keys(errors).length || Object.keys(patch).length === 0
    ? { patch: null, errors }
    : { patch: patch as ListingUpdate, errors }
}
