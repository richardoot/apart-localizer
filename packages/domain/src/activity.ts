import {
  ACTIVITY_CHANNEL_LABELS,
  CRITERIA_FIT_LEVEL_LABELS,
  LEASE_TYPE_LABELS,
  LISTING_PORTAL_LABELS,
  LISTING_STATUS_LABELS,
  MEMBER_ROLE_LABELS,
  OFFER_CHANNEL_LABELS,
  OFFER_RESPONSE_LABELS,
  RENOVATION_LEVEL_LABELS,
  SELLER_TYPE_LABELS,
  VISIT_STATUS_LABELS,
  activityKindOf,
  listingFieldLabel,
} from '@apart/contracts'
import type {
  ActivityActor,
  ActivityChange,
  ActivityChannel,
  ActivityKind,
} from '@apart/contracts'
import { formatEuros, plural, pluralWord } from './format.js'
import { describeAgencyActivity } from './agency-activity.js'
import { describeLinkActivity, portalWhere } from './link-activity.js'
import { describeMergeActivity } from './merge-activity.js'
import {
  describeDecisionActivity,
  draftDecisionSummary,
  statusChangeSummary,
  validationStep,
} from './decision-activity.js'
import { describeOpinionActivity } from './opinion-activity.js'

/**
 * Le journal d'activité en français (besoin S6) : à partir d'une ligne
 * brute (action, avant, après), une phrase (« a changé le statut ») et le
 * détail des champs modifiés, valeurs mises en forme (euros, m², dates,
 * libellés). Pur : l'API, le web et le MCP disent la même chose.
 */

/** Une ligne du journal telle que la base la garde. */
export interface ActivityRecord {
  action: string
  channel: ActivityChannel
  actorMemberId: string | null
  before: unknown
  after: unknown
}

export interface ActivityDescription {
  kind: ActivityKind
  /** La phrase, sans le nom de l'acteur (« a changé le statut »). */
  summary: string
  changes: ActivityChange[]
}

/** Ce que la description lit des membres : leur nom, par identifiant. */
export type MemberNames = ReadonlyMap<
  string,
  Pick<ActivityActor, 'displayName'>
>

const EURO_FIELDS = new Set([
  'price',
  'feesAmount',
  'annualCharges',
  'nonRecoverableChargesMonthly',
  'propertyTax',
  'furnitureValue',
  'targetRent',
  'marketRent',
  'amount',
  'counterAmount',
  'rent',
  'newPrice',
  'oldPrice',
  'linkPrice',
])
const AREA_FIELDS = new Set(['surface', 'surfaceTotal'])
const DATE_FIELDS = new Set([
  'publishedAt',
  'sourceUpdatedAt',
  'dpeDate',
  'visitedAt',
  'observedAt',
  'madeAt',
  'respondedAt',
  'effectiveFrom',
])
/** Champs techniques qui ne disent rien à un lecteur. */
const HIDDEN_FIELDS = new Set([
  'provenance',
  'fieldSources',
  'id',
  'taskId',
  'offerId',
  'visitId',
  'photoId',
  'memberId',
  'impact',
  'expectedUpdatedAt',
  'expectedPrice',
  'expectedStatus',
  'expectedResponse',
])

const TRI_STATE: Record<string, string> = {
  yes: 'oui',
  no: 'non',
  unknown: 'à vérifier',
}
const ENUM_LABELS: Record<string, Record<string, string>> = {
  status: LISTING_STATUS_LABELS,
  response: OFFER_RESPONSE_LABELS,
  leaseType: LEASE_TYPE_LABELS,
  level: RENOVATION_LEVEL_LABELS,
  feesPayer: { buyer: 'acquéreur', seller: 'vendeur' },
  role: MEMBER_ROLE_LABELS,
  rentControl: { auto: 'automatique', yes: 'oui', no: 'non' },
  demand: { strong: 'forte', medium: 'moyenne', weak: 'faible' },
  coOwnershipAllowsRental: TRI_STATE,
  decencyCompliant: TRI_STATE,
  rentalPermitRequired: TRI_STATE,
  precision: {
    exact: 'adresse exacte',
    street: 'rue',
    district: 'quartier',
    commune: 'commune',
  },
  // Lot 18 : vendeur et portail d'un lien.
  sellerType: SELLER_TYPE_LABELS,
  portal: LISTING_PORTAL_LABELS,
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function truncate(text: string, max = 140): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

/** Une date ISO en date française (fuseau de Paris), heure comprise si elle compte. */
export function formatActivityDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(iso)
  return date.toLocaleString('fr-FR', {
    timeZone: 'Europe/Paris',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    ...(dateOnly ? {} : { hour: '2-digit', minute: '2-digit' }),
  })
}

/** Une valeur du journal en texte lisible ; null pour « vide ». */
export function formatActivityValue(
  field: string,
  value: unknown,
  members: MemberNames = new Map()
): string | null {
  if (value === null || value === undefined || value === '') return null
  if (field === 'assigneeId' && typeof value === 'string') {
    return members.get(value)?.displayName ?? 'un membre'
  }
  if (field === 'participantIds' && Array.isArray(value)) {
    if (value.length === 0) return null
    return value
      .map(id =>
        typeof id === 'string'
          ? (members.get(id)?.displayName ?? 'un membre')
          : '?'
      )
      .join(', ')
  }
  if (field === 'rating' && typeof value === 'number') {
    return value > 0 ? `${value}/5` : 'sans note'
  }
  if (field === 'status' && typeof value === 'string') {
    return (
      LISTING_STATUS_LABELS[value as keyof typeof LISTING_STATUS_LABELS] ??
      (VISIT_STATUS_LABELS as Record<string, string>)[value] ??
      value
    )
  }
  if (field === 'channel' && typeof value === 'string') {
    return (OFFER_CHANNEL_LABELS as Record<string, string>)[value] ?? value
  }
  const labels = ENUM_LABELS[field]
  if (labels && typeof value === 'string') return labels[value] ?? value
  if (typeof value === 'boolean') return value ? 'oui' : 'non'
  if (typeof value === 'number') {
    if (EURO_FIELDS.has(field)) return formatEuros(value)
    if (AREA_FIELDS.has(field))
      return `${value.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} m²`
    if (field === 'referenceRentPerM2')
      return `${value.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} €/m²`
    if (field === 'feesPercent')
      return `${(value * 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} %`
    return value.toLocaleString('fr-FR', { maximumFractionDigits: 4 })
  }
  if (typeof value === 'string') {
    return DATE_FIELDS.has(field) ? formatActivityDate(value) : truncate(value)
  }
  if (Array.isArray(value)) {
    // Lot 32 : des liens d'images, comptés à l'affichage (jamais listés).
    if (field === 'portalPhotos') {
      return value.length === 0 ? null : plural(value.length, 'photo')
    }
    if (field === 'items') {
      const total = value.reduce<number>(
        (sum, item) =>
          sum +
          (isRecord(item) && typeof item.amount === 'number' ? item.amount : 0),
        0
      )
      return `${plural(value.length, 'poste')}${total > 0 ? `, ${formatEuros(total)}` : ''}`
    }
    return value.length === 0 ? null : plural(value.length, 'élément')
  }
  if (isRecord(value)) {
    if (value.type === 'Point' && Array.isArray(value.coordinates)) {
      const [lng, lat] = value.coordinates as number[]
      return `${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)}`
    }
    if (
      typeof value.addressRaw === 'string' ||
      typeof value.commune === 'string'
    )
      return (
        [value.addressRaw, value.commune].filter(Boolean).join(', ') || null
      )
    return 'modifié'
  }
  return truncate(String(value))
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
}

/**
 * Les champs qui changent entre `before` et `after` : les clés de `after`
 * (un patch ne porte que ce qu'il change), en descendant d'un niveau dans
 * les sous-objets (localisation, phase 2, travaux).
 */
export function activityChanges(
  before: unknown,
  after: unknown,
  members: MemberNames = new Map(),
  prefix = ''
): ActivityChange[] {
  if (!isRecord(after)) return []
  const previous = isRecord(before) ? before : {}
  const changes: ActivityChange[] = []
  for (const [key, next] of Object.entries(after)) {
    if (HIDDEN_FIELDS.has(key)) continue
    const old = previous[key]
    if (sameValue(old, next)) continue
    const field = prefix ? `${prefix}.${key}` : key
    const nested =
      !prefix &&
      (isRecord(next) || isRecord(old)) &&
      !(isRecord(next) && next.type === 'Point')
    if (nested) {
      const inner = activityChanges(
        isRecord(old) ? old : {},
        isRecord(next)
          ? next
          : Object.fromEntries(
              Object.keys(isRecord(old) ? old : {}).map(k => [k, null])
            ),
        members,
        key
      )
      if (inner.length > 0) {
        changes.push(
          ...inner.map(change => ({
            ...change,
            label: `${listingFieldLabel(key)} · ${change.label}`,
          }))
        )
        continue
      }
    }
    changes.push({
      field,
      label: listingFieldLabel(key),
      before: formatActivityValue(key, old, members),
      after: formatActivityValue(key, next, members),
    })
  }
  return changes
}

function text(record: unknown, key: string): string | null {
  return isRecord(record) && typeof record[key] === 'string'
    ? (record[key] as string)
    : null
}
function num(record: unknown, key: string): number | null {
  return isRecord(record) && typeof record[key] === 'number'
    ? (record[key] as number)
    : null
}
/** Lot 34 : garder, écarter ou repêcher une annonce à valider, sans décision à plusieurs. */
const VALIDATION_SUMMARIES = {
  kept: 'a gardé une annonce à valider',
  dismissed: 'a écarté une annonce à valider',
  restored: 'a remis l’annonce « à valider »',
  other: 'a changé le statut',
} as const

/** « trouvée par Claude », « reçue par e-mail ». */
function draftOrigin(after: unknown): string {
  return text(after, 'origin') === 'exploration'
    ? 'trouvée par Claude'
    : 'reçue par e-mail'
}

function quoted(value: string | null): string {
  return value ? ` « ${truncate(value, 80)} »` : ''
}
/** « (lea@exemple.fr) » quand l'e-mail est connu. */
function emailOf(record: unknown): string {
  const email = text(record, 'email')
  return email ? ` (${email})` : ''
}
function criteriaNames(record: unknown): string {
  const list =
    isRecord(record) && Array.isArray(record.criteria) ? record.criteria : []
  const names = list
    .map(c =>
      isRecord(c) && typeof c.name === 'string' ? `« ${c.name} »` : null
    )
    .filter(Boolean)
  return names.join(', ')
}

const FIT_LABELS: Record<string, string> = CRITERIA_FIT_LEVEL_LABELS

/** « (à confirmer) » quand les critères d'une entrée ne sont pas tous « dans ». */
function fitLevelsNote(record: unknown): string {
  const list =
    isRecord(record) && Array.isArray(record.criteria) ? record.criteria : []
  const levels = [
    ...new Set(
      list
        .map(c => (isRecord(c) && typeof c.level === 'string' ? c.level : null))
        .filter((l): l is string => l !== null && l !== 'in' && l in FIT_LABELS)
    ),
  ]
  return levels.length
    ? ` (${levels.map(l => (FIT_LABELS[l] as string).toLowerCase()).join(', ')})`
    : ''
}

/** « « Talence » à la marge → dans les critères ». */
function criteriaLevelChanges(record: unknown): string {
  const list =
    isRecord(record) && Array.isArray(record.criteria) ? record.criteria : []
  const label = (value: unknown): string =>
    typeof value === 'string' && value in FIT_LABELS
      ? (FIT_LABELS[value] as string).toLowerCase()
      : '?'
  const parts = list
    .filter(isRecord)
    .map(
      c =>
        `« ${typeof c.name === 'string' ? c.name : 'critère'} » ${label(c.before)} → ${label(c.level)}`
    )
  return parts.join(', ') || 'niveau recalculé'
}

/** La phrase et le détail d'une ligne du journal. */
export function describeActivity(
  record: ActivityRecord,
  members: MemberNames = new Map()
): ActivityDescription {
  const { action, before, after } = record
  const kind = activityKindOf(action)
  const change = (
    field: string,
    from: unknown,
    to: unknown
  ): ActivityChange => ({
    field,
    label: listingFieldLabel(field),
    before: formatActivityValue(field, from, members),
    after: formatActivityValue(field, to, members),
  })
  const describe = (summary: string, changes: ActivityChange[] = []) => ({
    kind,
    summary,
    changes,
  })
  switch (action) {
    case 'listing.created': {
      const how =
        text(after, 'provenance') === 'ai' ? ' (fiche lue par l’IA)' : ''
      return describe(
        `a ajouté l'annonce${how}`,
        [change('price', null, num(after, 'price'))].filter(
          c => c.after !== null
        )
      )
    }
    // Lot 34 : trouvée par Claude ou reçue par e-mail, à valider.
    case 'listing.found':
      return describe(
        text(after, 'origin') === 'email'
          ? 'a reçu cette annonce par e-mail : à valider'
          : 'a trouvé cette annonce en explorant les portails : à valider',
        [change('price', null, num(after, 'price'))].filter(
          c => c.after !== null
        )
      )
    case 'listing.updated':
      return describe(
        "a modifié l'annonce",
        activityChanges(before, after, members)
      )
    case 'listing.status_changed': {
      const changes = [
        change('status', text(before, 'status'), text(after, 'status')),
      ]
      const reason = text(after, 'reason')
      if (reason) changes.push(change('discardReason', null, reason))
      // Lot 21 : une décision appliquée cite son auteur et qui confirme.
      return describe(
        statusChangeSummary(before, after) ??
          VALIDATION_SUMMARIES[validationStep(before, after) ?? 'other'],
        changes
      )
    }
    case 'listing.price_changed':
      return describe('a enregistré un nouveau prix', [
        change('price', num(before, 'price'), num(after, 'price')),
      ])
    case 'listing.geocoded':
      return describe(
        "a relancé le géocodage de l'adresse",
        [
          change(
            'precision',
            text(before, 'precision'),
            text(after, 'precision')
          ),
        ].filter(c => c.before !== c.after)
      )
    case 'listing.relocated': {
      const area = text(after, 'area')
      return describe(
        area
          ? `repère replacé au quartier « ${area} »`
          : 'repère de l’annonce replacé',
        [
          change(
            'precision',
            text(before, 'precision'),
            text(after, 'precision')
          ),
        ].filter(c => c.before !== c.after)
      )
    }
    case 'listing.checked': {
      // Lot 15 : une vérification sur le portail ; les faits appliqués
      // sont dans `facts`, avant et après.
      const outcome = text(after, 'outcome')
      // Lot 18 : la vérification porte sur un lien (« sur SeLoger »).
      const where = portalWhere(isRecord(after) ? after.portal : null)
      const heads: Record<string, string> = {
        unchanged: `a vérifié l'annonce ${where} : inchangée`,
        changed: `a vérifié l'annonce ${where} : mise à jour`,
        offline: `a vérifié l'annonce ${where} : plus en ligne`,
        republished: `a vérifié l'annonce ${where} : republiée`,
        inaccessible:
          "n'a pas pu vérifier l'annonce : page inaccessible (rien n'est vérifié)",
      }
      const suggested = text(after, 'suggestedStatus')
      const head =
        (outcome ? heads[outcome] : undefined) ?? `a vérifié l'annonce ${where}`
      return describe(
        suggested
          ? `${head} ; statut proposé « ${formatActivityValue('status', suggested, members) ?? suggested} » (non appliqué)`
          : head,
        activityChanges(
          isRecord(before) ? before.facts : null,
          isRecord(after) ? after.facts : null,
          members
        )
      )
    }
    case 'listing.enriched': {
      // ADR 0046 : le loyer visé estimé d'après l'observatoire des loyers.
      const estimated = isRecord(after) ? after.targetRentEstimated : null
      const head =
        'données ouvertes mises à jour (tram, plafond, marché, quartier, équipements)'
      return describe(
        typeof estimated === 'number'
          ? `${head} ; loyer visé estimé à ${formatEuros(estimated)} par mois (observatoire des loyers, à confirmer)`
          : estimated === null &&
              isRecord(after) &&
              'targetRentEstimated' in after
            ? `${head} ; loyer visé estimé retiré (plus d’estimation sûre)`
            : head
      )
    }
    case 'listing.dpe_verified':
      return describe(
        'a retenu le DPE vérifié auprès de l’ADEME',
        activityChanges(before, after, members)
      )
    case 'task.created': {
      const assignee = text(after, 'assigneeId')
      return describe(
        `a ajouté la tâche${quoted(text(after, 'label'))}${assignee ? `, assignée à ${formatActivityValue('assigneeId', assignee, members)}` : ''}`
      )
    }
    case 'task.completed':
      return describe(`a coché la tâche${quoted(text(before, 'label'))}`)
    case 'task.reopened':
      return describe(`a décoché la tâche${quoted(text(before, 'label'))}`)
    case 'task.updated':
      return describe(
        `a modifié la tâche${quoted(text(before, 'label'))}`,
        activityChanges(before, after, members)
      )
    case 'task.deleted':
      return describe(`a supprimé la tâche${quoted(text(before, 'label'))}`)
    case 'offer.created':
      return describe(
        `a enregistré une offre de ${formatEuros(num(after, 'amount') ?? 0)}`,
        activityChanges(null, after, members).filter(c => c.field !== 'amount')
      )
    case 'offer.updated': {
      const response = text(after, 'response')
      const label = response
        ? (OFFER_RESPONSE_LABELS as Record<string, string>)[response]
        : null
      return describe(
        text(before, 'response') !== response && label
          ? `a enregistré la réponse du vendeur : ${label.toLowerCase()}`
          : "a modifié l'offre",
        activityChanges(before, after, members)
      )
    }
    case 'criteria.matched':
      return describe(
        `l'annonce entre dans le critère ${criteriaNames(after)}${fitLevelsNote(after)}`
      )
    case 'criteria.unmatched':
      return describe(
        `l'annonce sort du critère ${criteriaNames(before)} (hors critères)`
      )
    case 'criteria.fit_changed':
      return describe(`adéquation : ${criteriaLevelChanges(after)}`)
    case 'criteria.created':
      return describe(`a créé le critère${quoted(text(after, 'name'))}`)
    case 'criteria.updated':
      return describe(
        `a modifié le critère${quoted(text(before, 'name'))}`,
        activityChanges(before, after, members).filter(
          c => !c.field.startsWith('filters.')
        )
      )
    case 'criteria.deleted':
      return describe(`a supprimé le critère${quoted(text(before, 'name'))}`)
    case 'ai.extraction': {
      const cost = num(after, 'estimatedCostUsd')
      return describe(
        `a lancé une extraction par IA${cost !== null ? ` (≈ ${cost.toLocaleString('fr-FR', { maximumFractionDigits: 4 })} $)` : ''}`
      )
    }
    case 'assumptions.updated':
      return describe(
        'a modifié les hypothèses',
        activityChanges(before, after, members)
      )
    case 'scenario.created':
      return describe(`a enregistré le scénario${quoted(text(after, 'name'))}`)
    case 'scenario.updated':
      return describe(`a modifié le scénario${quoted(text(before, 'name'))}`)
    case 'scenario.deleted':
      return describe(`a supprimé le scénario${quoted(text(before, 'name'))}`)
    case 'rent_comparable.created':
      return describe(
        `a ajouté un loyer comparable (${formatEuros(num(after, 'rent') ?? 0)}/mois, ${num(after, 'surface') ?? '?'} m²)`
      )
    case 'rent_comparable.updated':
      return describe(
        'a modifié un loyer comparable',
        activityChanges(before, after, members)
      )
    case 'rent_comparable.deleted':
      return describe('a supprimé un loyer comparable')
    case 'visit.created': {
      const at = text(after, 'visitedAt')
      const planned = text(after, 'status') === 'planned'
      return describe(
        `${planned ? 'a planifié une visite' : 'a ajouté le compte rendu d’une visite'}${at ? ` le ${formatActivityDate(at)}` : ''}`,
        activityChanges(null, after, members).filter(
          c =>
            c.field !== 'visitedAt' &&
            c.field !== 'status' &&
            c.field !== 'createPrepTask'
        )
      )
    }
    case 'visit.updated': {
      // Lot 24 : une remarque rapide du mode visite se lit en entier.
      const remark = text(after, 'remark')
      const rest = isRecord(after)
        ? Object.fromEntries(
            Object.entries(after).filter(([key]) => key !== 'remark')
          )
        : after
      const changes = activityChanges(before, rest, members)
      if (remark && changes.length === 0) {
        return describe(`a ajouté une remarque à une visite : « ${remark} »`)
      }
      return describe(
        remark
          ? `a modifié une visite et ajouté une remarque : « ${remark} »`
          : 'a modifié une visite',
        changes
      )
    }
    case 'visit.deleted':
      return describe('a supprimé une visite')
    case 'visit.photo_added':
      return describe('a ajouté une photo de visite')
    case 'visit.photo_deleted':
      return describe('a supprimé une photo de visite')
    case 'visit.cover_chosen':
      return describe(
        text(after, 'photoId')
          ? 'a choisi la photo de couverture'
          : 'a remis la première photo de visite en couverture'
      )
    case 'draft.received': {
      const count = num(after, 'created') ?? 0
      return describe(
        `${plural(count, 'annonce')} ${pluralWord(count, 'reçue')} par e-mail${quoted(text(after, 'subject'))}`
      )
    }
    case 'draft.accepted':
      return describe(
        draftDecisionSummary(action, after) ??
          `a ajouté à la liste une annonce ${draftOrigin(after)}`
      )
    case 'draft.dismissed': {
      const reason = text(after, 'reason')
      const decided = draftDecisionSummary(action, after)
      return describe(
        `${decided ?? `a écarté une annonce ${draftOrigin(after)}`}${reason ? ` : « ${reason} »` : ''}`
      )
    }
    // Lot 16 : brouillons nés d'une exploration des portails par Claude.
    case 'draft.restored':
      return describe(`a remis « à valider » une annonce ${draftOrigin(after)}`)
    case 'draft.merged':
      return describe(
        `a reconnu une annonce déjà suivie dans une annonce ${draftOrigin(after)}${quoted(text(after, 'listingTitle'))}${text(after, 'summary') ? ` : ${text(after, 'summary')}` : ''}`
      )
    // Lot 31 : brouillons corrigés et fusionnés par Claude ou un membre.
    case 'draft.updated': {
      const fields =
        isRecord(after) && Array.isArray(after.fields)
          ? after.fields.filter((f): f is string => typeof f === 'string')
          : []
      const labels = fields.map(f => listingFieldLabel(f))
      return describe(
        `a corrigé une annonce ${draftOrigin(after)}${quoted(text(after, 'title'))}${labels.length ? ` : ${labels.join(', ')}` : ''}`
      )
    }
    case 'draft.absorbed':
      return describe(
        `a fusionné une annonce ${draftOrigin(after)}${quoted(text(after, 'absorbedTitle'))} dans le brouillon${quoted(text(after, 'keptTitle'))} (même bien)`
      )
    case 'draft.distinct':
      return describe(
        `a jugé distincte une annonce ${draftOrigin(after)} (ce n’est pas un doublon)`
      )
    case 'exploration.recorded': {
      const portals =
        isRecord(after) && Array.isArray(after.portals)
          ? after.portals.filter((p): p is string => typeof p === 'string')
          : []
      const summary = text(after, 'summary')
      return describe(
        `a exploré les portails${portals.length ? ` (${portals.join(', ')})` : ''}${summary ? ` : ${summary}` : ''}`
      )
    }
    case 'member.invited': {
      const expires = text(after, 'expiresAt')
      const renewed = isRecord(after) && after.renewed === true
      return describe(
        `a invité${quoted(text(after, 'displayName'))}${emailOf(after)}${renewed ? ' (invitation renouvelée)' : ''}${expires ? `, invitation valable jusqu'au ${formatActivityDate(expires)}` : ''}`
      )
    }
    case 'member.invitation_canceled':
      return describe(
        `a annulé l'invitation de${quoted(text(before, 'displayName'))}${emailOf(before)}`
      )
    case 'member.invitation_declined':
      return describe("a refusé l'invitation à rejoindre l'espace")
    case 'member.joined':
      return describe(
        text(after, 'via') === 'invitation'
          ? "a rejoint l'espace (invitation acceptée)"
          : "a rejoint l'espace (première connexion)"
      )
    case 'member.left': {
      const canceled = num(after, 'canceledInvitations') ?? 0
      return describe(
        `a quitté l'espace${canceled > 0 ? ` ; ${plural(canceled, 'invitation')} en attente ${pluralWord(canceled, 'annulée')}` : ''}`
      )
    }
    case 'member.removed':
      return describe(
        `a retiré${quoted(text(before, 'displayName'))} de l'espace`
      )
    case 'member.role_changed':
      return describe(
        `a changé le rôle de${quoted(text(before, 'displayName'))}`,
        [change('role', text(before, 'role'), text(after, 'role'))]
      )
    case 'workspace.renamed':
      return describe("a renommé l'espace", [
        change('name', text(before, 'name'), text(after, 'name')),
      ])
    default: {
      // Lot 21 : propositions, réponses, sessions de tri.
      const decision = describeDecisionActivity(action, after)
      if (decision) return describe(decision.summary, decision.changes)
      // Lot 20 : avis par critère, « Voir quand même », réglages des critères.
      const opinion = describeOpinionActivity(
        action,
        before,
        after,
        members,
        (b, a) => activityChanges(b, a, members)
      )
      if (opinion) return describe(opinion.summary, opinion.changes)
      // Lot 17 : échanges avec l'annonceur (contact, demandes, réponses).
      const agency = describeAgencyActivity(action, before, after, (b, a) =>
        activityChanges(b, a, members)
      )
      if (agency) return describe(agency.summary, agency.changes)
      // Lot 18 : liens de l'annonce sur les portails.
      const link = describeLinkActivity(action, before, after, (b, a) =>
        activityChanges(b, a, members)
      )
      if (link) return describe(link.summary, link.changes)
      // Lot 27 : fiches fusionnées, autres agences.
      const merge = describeMergeActivity(action, before, after, (b, a) =>
        activityChanges(b, a, members)
      )
      if (merge) return describe(merge.summary, merge.changes)
      return describe(action, activityChanges(before, after, members))
    }
  }
}

/** « Chloé », « Claude (MCP, pour Richard) », « Import », « Système ». */
export function activityActorName(
  record: Pick<ActivityRecord, 'channel' | 'actorMemberId'>,
  members: MemberNames = new Map()
): string {
  const name = record.actorMemberId
    ? (members.get(record.actorMemberId)?.displayName ?? 'Un membre')
    : null
  if (record.channel === 'mcp')
    return name ? `Claude (MCP, pour ${name})` : 'Claude (MCP)'
  if (name) return name
  return ACTIVITY_CHANNEL_LABELS[record.channel]
}

/**
 * Lot 34 : les lignes d'une annonce que personne n'a gardée qui restent sur
 * sa fiche : le journal de l'espace a déjà la ligne de l'exploration ou de
 * l'alerte, pas trente de plus.
 */
export const NEVER_KEPT_QUIET_ACTIONS: readonly string[] = [
  'listing.found',
  'listing.enriched',
  'criteria.matched',
  'criteria.unmatched',
  'criteria.fit_changed',
]
