import {
  DUPLICATE_GROUP_MAX,
  LISTING_PORTAL_LABELS,
  LISTING_QUESTION_FIELD_LABELS,
  REQUIRED_LISTING_FIELDS,
} from '@apart/contracts'
import type {
  EvaluatedListing,
  Listing,
  ListingContext,
  ListingQuestionField,
  Provenance,
} from '@apart/contracts'
import { orderLinks } from '@apart/domain'
import {
  formatDate,
  formatEuros,
  formatEurosPerM2,
  formatEurosPerMonth,
  formatRateCompact,
  formatDistance,
  formatSignedRate,
  formatSurface,
} from './format'
import { neighbourhoodTiles } from './neighbourhood-tiles'
import type { NeighbourhoodTile } from './neighbourhood-tiles'
import { quickValue } from './quick-edit'
import type { QuickFieldKey } from './quick-edit'

/**
 * Lot 37 (ADR 0055) : ce que le tri montre pour décider sans retourner sur le
 * portail. Des mots et des mises en forme, aucun calcul : les montants et les
 * jugements viennent de `domain`, les distances du contexte. Ce qui manque
 * est dit « non indiqué ». Pur, testé.
 */

/** Une donnée du bien, dite même quand elle manque. */
export interface TriageFact {
  key: string
  label: string
  /** null : non indiqué. */
  value: string | null
  /** Une précision sous la valeur (« estimée dans le calcul : 70 €/mois »). */
  note: string | null
  provenance: Provenance | null
  /** Les champs que « Corriger » ou « Compléter » ouvre ; vide : lecture seule. */
  edit: QuickFieldKey[]
  /** La question à poser à l'agence si la donnée manque. */
  question: ListingQuestionField | null
}

export interface TriageFactGroup {
  title: string
  facts: TriageFact[]
}

const yesNo = (value: boolean | null): string | null =>
  value === null ? null : value ? 'Oui' : 'Non'
const money = (value: number | null): string | null =>
  value === null ? null : formatEuros(value)

/** « Rez-de-chaussée sur 4 étages », « 3 sur 5 », ou le texte lu sur la page. */
export function floorText(
  l: Pick<Listing, 'floor' | 'floorsTotal' | 'floorLabel'>
): string | null {
  if (l.floorLabel) return l.floorLabel
  if (l.floor === null) return null
  const floor = l.floor === 0 ? 'Rez-de-chaussée' : String(l.floor)
  if (l.floorsTotal === null) return floor
  return l.floor === 0
    ? `${floor} (immeuble de ${l.floorsTotal} étages)`
    : `${floor} sur ${l.floorsTotal}`
}

function feesText(l: Listing): string | null {
  const amount =
    l.feesAmount !== null
      ? formatEuros(l.feesAmount)
      : l.feesPercent !== null
        ? formatRateCompact(l.feesPercent)
        : null
  const payer =
    l.feesPayer === 'buyer'
      ? 'à la charge de l’acquéreur'
      : l.feesPayer === 'seller'
        ? 'à la charge du vendeur'
        : null
  return [amount, payer].filter(Boolean).join(', ') || null
}

/** Les données du bien par thème : l'essentiel toujours dit, le reste s'il est connu. */
export function triageFacts(item: EvaluatedListing): TriageFactGroup[] {
  const l = item.listing
  const m = item.evaluation.metrics
  const sources = l.fieldSources
  const fact = (
    key: QuickFieldKey,
    label: string,
    value: string | number | null,
    options: Partial<Pick<TriageFact, 'note' | 'edit' | 'question'>> = {}
  ): TriageFact => ({
    key,
    label,
    value: value === null || value === '' ? null : String(value),
    note: options.note ?? null,
    provenance: sources[key] ?? null,
    edit: options.edit ?? [key],
    question: options.question ?? null,
  })
  /** Une ligne secondaire n'est montrée que si elle est connue. */
  const known = (facts: TriageFact[]): TriageFact[] =>
    facts.filter(f => f.value !== null)
  const readOnly = (key: string, label: string, value: string | null) => ({
    key,
    label,
    value,
    note: null,
    provenance: sources[key] ?? null,
    edit: [],
    question: null,
  })
  const rent = l.rentalPlan?.targetRent ?? null

  return [
    {
      title: 'Le bien',
      facts: [
        fact(
          'addressRaw',
          'Adresse',
          l.location.addressRaw ?? l.location.addressNormalized,
          {
            edit: ['addressRaw', 'commune', 'district'],
            question: 'addressRaw',
          }
        ),
        fact('surface', 'Surface Carrez', surfaceText(l.surface), {
          question: 'surface',
        }),
        ...known([
          readOnly(
            'surfaceTotal',
            'Surface au sol',
            l.surfaceTotal === null ? null : formatSurface(l.surfaceTotal)
          ),
        ]),
        fact('rooms', 'Pièces', l.rooms),
        fact('bedrooms', 'Chambres', l.bedrooms),
        fact('floor', 'Étage', floorText(l), {
          edit: ['floor', 'floorsTotal'],
          question: 'floor',
        }),
        fact('elevator', 'Ascenseur', yesNo(l.elevator)),
        fact('outdoor', 'Extérieur', l.outdoor),
        fact('parking', 'Stationnement', l.parking),
        fact('cellar', 'Cave', yesNo(l.cellar)),
        fact(
          'constructionYear',
          'Construction',
          l.constructionYear ?? l.constructionPeriod,
          { question: 'constructionYear' }
        ),
        fact('condition', 'État', l.condition),
        ...known([readOnly('orientation', 'Orientation', l.orientation)]),
      ],
    },
    {
      title: 'Énergie',
      facts: [
        fact('dpeClass', 'DPE', l.dpeClass, {
          note:
            [
              l.dpeConsumption === null
                ? null
                : `${l.dpeConsumption} kWh/m²/an`,
              l.dpeDate ? `du ${formatDate(l.dpeDate)}` : null,
            ]
              .filter(Boolean)
              .join(' · ') || null,
          question: 'dpeClass',
        }),
        fact('gesClass', 'GES', l.gesClass),
        fact(
          'heatingType',
          'Chauffage',
          l.heatingType
            ? `${l.heatingType}${l.heatingCollective === null ? '' : l.heatingCollective ? ', collectif' : ', individuel'}`
            : null,
          { question: 'heatingType' }
        ),
      ],
    },
    {
      title: 'Copropriété et charges',
      facts: [
        fact(
          'annualCharges',
          'Charges de copropriété',
          l.annualCharges === null
            ? null
            : `${formatEuros(l.annualCharges)}/an`,
          { question: 'annualCharges' }
        ),
        fact(
          'propertyTax',
          'Taxe foncière',
          l.propertyTax === null ? null : `${formatEuros(l.propertyTax)}/an`,
          {
            note:
              m.propertyTaxEstimated && m.propertyTax > 0
                ? `estimée à ${formatEuros(m.propertyTax)} dans le calcul`
                : null,
            question: 'propertyTax',
          }
        ),
        fact('lotsCount', 'Lots', l.lotsCount, { question: 'lotsCount' }),
        ...known([readOnly('syndic', 'Syndic', l.syndic)]),
        fact('votedWorks', 'Travaux votés', l.votedWorks, {
          question: 'votedWorks',
        }),
        fact('proceedings', 'Procédures', l.proceedings, {
          question: 'proceedings',
        }),
      ],
    },
    {
      title: 'Prix, travaux et location',
      facts: [
        fact('price', 'Prix affiché', l.price ? formatEuros(l.price) : null),
        fact('feesAmount', 'Honoraires', feesText(l)),
        readOnly(
          'renovation',
          'Travaux avant d’emménager',
          m.renovationTotal > 0 ? money(m.renovationTotal) : null
        ),
        {
          ...readOnly(
            'targetRent',
            'Loyer visé',
            rent ? formatEurosPerMonth(rent) : null
          ),
          provenance: sources['rentalPlan.targetRent'] ?? null,
        },
      ],
    },
  ]
}

function surfaceText(surface: number | null): string | null {
  return surface === null ? null : formatSurface(surface)
}

/** Ce qu'on complète d'abord au retour du portail, dans l'ordre d'une page d'annonce. */
const ESSENTIAL: readonly QuickFieldKey[] = [
  'price',
  'addressRaw',
  'commune',
  'surface',
  'rooms',
  'floor',
  'elevator',
  'outdoor',
  'parking',
  'dpeClass',
  'annualCharges',
  'propertyTax',
  'lotsCount',
  'constructionYear',
]

/** Les champs utiles à la décision que la fiche n'a pas. */
export function missingQuickFields(listing: Listing): QuickFieldKey[] {
  return ESSENTIAL.filter(key => {
    if (key === 'floor') return floorText(listing) === null
    if (key === 'constructionYear')
      return !listing.constructionYear && !listing.constructionPeriod
    const value = quickValue(listing, key)
    return value === null || value === ''
  })
}

/** Le texte de la question d'un champ : celui de la checklist s'il existe. */
export function questionLabel(field: ListingQuestionField): string {
  const required = REQUIRED_LISTING_FIELDS.find(r => r.provenanceKey === field)
  return (
    required?.taskLabel ??
    `Demander : ${LISTING_QUESTION_FIELD_LABELS[field].toLowerCase()}`
  )
}

/** Une question déjà posée dans les tâches de l'annonce. */
export function isAsked(
  item: Pick<EvaluatedListing, 'tasks'>,
  field: ListingQuestionField
): boolean {
  return item.tasks.some(t => !t.done && t.field === field)
}

/** Un portail où ouvrir l'annonce. */
export interface TriageSource {
  id: string
  url: string
  label: string
  online: boolean
  price: string | null
}

/** Les sources de l'annonce, la principale d'abord ; à défaut de lien rattaché, son URL. */
export function triageSources(item: EvaluatedListing): TriageSource[] {
  if (item.links.length) {
    return orderLinks(item.links).map(link => ({
      id: link.id,
      url: link.url,
      label: LISTING_PORTAL_LABELS[link.portal],
      online: link.online,
      price:
        link.price !== null && link.price !== item.listing.price
          ? formatEuros(link.price)
          : null,
    }))
  }
  const { url, sourceLabel } = item.listing
  return url
    ? [
        {
          id: 'url',
          url,
          label: sourceLabel ?? 'le site de l’annonce',
          online: true,
          price: null,
        },
      ]
    : []
}

/** « [Exemple] Cabinet Bastide, réf. CB-77 » : l'agence principale et les autres. */
export function sellerLines(item: EvaluatedListing): string[] {
  const line = (name: string | null, reference: string | null) =>
    [name, reference ? `réf. ${reference}` : null].filter(Boolean).join(', ')
  return [
    line(item.listing.sellerName, item.listing.sellerReference),
    ...item.sellers.map(s => line(s.sellerName, s.sellerReference)),
  ].filter(Boolean)
}

/** Les ventes comparables, en une tuile. */
function marketTile(context: ListingContext): {
  id: 'market'
  kicker: string
  value: string
  sub: string
  tone: NeighbourhoodTile['tone']
} {
  const { stats, radiusMeters, gapToMarket, reasons } = context.market
  const base = { id: 'market' as const, kicker: 'Ventes du quartier' }
  if (!stats || stats.count === 0) {
    return {
      ...base,
      value: 'inconnues',
      sub: reasons[0] ?? 'pas assez de ventes comparables',
      tone: 'warn',
    }
  }
  return {
    ...base,
    value: formatEurosPerM2(stats.medianPricePerM2),
    sub: [
      gapToMarket === null
        ? null
        : `cette annonce : ${formatSignedRate(Math.round(gapToMarket * 100) / 100)}`,
      `${stats.count} vente${stats.count > 1 ? 's' : ''} à moins de ${formatDistance(radiusMeters)}`,
    ]
      .filter(Boolean)
      .join(' · '),
    tone: 'default',
  }
}

/**
 * Le quartier en cinq tuiles : celles de la fiche, sans les risques (le
 * rapport Géorisques demande un appel externe, il reste dans la fiche), avec
 * les ventes comparables.
 */
export function areaTiles(
  context: ListingContext,
  location: Listing['location']
): Array<Omit<NeighbourhoodTile, 'id'> & { id: string }> {
  return [
    ...neighbourhoodTiles(context, null, location).filter(
      tile => tile.id !== 'risks' && tile.id !== 'placement'
    ),
    marketTile(context),
  ]
}

/** La carte et les fiches qui sont peut-être le même bien, à comparer ensemble. */
export function duplicateIds(
  item: Pick<EvaluatedListing, 'duplicateQuestions'> & {
    listing: { id: string }
  }
): string[] {
  return [
    item.listing.id,
    ...item.duplicateQuestions.map(question => question.otherId),
  ].slice(0, DUPLICATE_GROUP_MAX)
}

/** Les raccourcis affichés sous les boutons ; E, P et A sont écrits dessus. */
export const TRIAGE_SHORTCUTS: readonly { keys: string; label: string }[] = [
  { keys: '1 à 5', label: 'raison, après E' },
  { keys: 'U', label: 'annuler' },
  { keys: '← →', label: 'photos' },
  { keys: 'F', label: 'plein écran' },
  { keys: 'C', label: 'compléter' },
  { keys: 'O', label: 'ouvrir le portail' },
  { keys: 'D', label: 'déjà vue' },
]
