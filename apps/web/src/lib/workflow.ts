import {
  LISTING_PORTAL_LABELS,
  LISTING_STATUS_LABELS,
  WORKFLOW_STAGE_LABELS,
} from '@apart/contracts'
import type {
  DecisionChoice,
  DecisionProposal,
  EvaluatedListing,
  ListingStatus,
  OpinionSummary,
  Member,
  WorkflowStage,
} from '@apart/contracts'
import {
  decisionDetail,
  fitReasonsText,
  formatOpinionAverage,
  isAskableTask,
  judgementsOfListing,
  knownMetrics,
  listingHighlights,
  listingRowKind,
  locationApproximation,
  orderStageRows,
  priceKnown,
  rentKnown,
  stageOfStatus,
  stageRowAction,
  stageRowPill,
} from '@apart/domain'
import type { Judgement, StageRowAction, StageRowKind } from '@apart/domain'
import type { LocationQuery, LocationQueryRaw } from 'vue-router'
import { discoveryMeta, discoverySource } from './discovery'
import {
  formatEuros,
  formatEurosPerM2,
  formatEurosPerMonth,
  formatRelativeDays,
  formatSurface,
} from './format'
import type { ListingTab } from './listing-tabs'
import { sourcesOf } from './sources'
import type { SourcesView } from './sources'
import type { Tone } from './ui'
import { commonScoreText, disagreementsText } from './opinions'
import { fitLine } from './synthesis'
import { floorText } from './triage'

/**
 * Lot 21 (ADR 0031) : les lignes de la page Annonces par étapes, sans calcul :
 * l'état de chaque ligne et son ordre viennent de `domain` (`workflow.ts`),
 * ici leur mise en mots et en teintes, comme dans la maquette. Pur, testé.
 */

/** Une ligne d'étape, prête à afficher. */
export interface StageRowView {
  id: string
  title: string
  meta: string
  stats: Array<{ label: string; value: string }>
  rowKind: StageRowKind
  pill: string
  pillTone: Tone
  /** Lot 25 : les trois jugements étiquetés (rentabilité, recherche, location). */
  judgements: Judgement[]
  detail: string
  action: StageRowAction
  decision: DecisionProposal | null
  /** Pour l'ordre de l'étape. */
  nextVisitAt: string | null
  archivedAt: string | null
  /** Lot 36 : où l'annonce est publiée (portails, prix, agences). */
  sources?: SourcesView
}

/** La teinte d'une pastille d'état (`UiBadge`), en jetons du thème (clair et sombre, 4,5:1). */
export function rowPillTone(kind: StageRowKind): Tone {
  switch (kind) {
    case 'waiting':
    case 'ready':
    case 'offer_pending':
      return 'info'
    case 'to_confirm':
    case 'no_date':
    case 'to_rate':
      return 'warn'
    case 'to_settle':
    case 'to_discuss':
    case 'offer_counter':
      return 'ai'
    case 'visit_planned':
    case 'opinions_complete':
    case 'offer_accepted':
      return 'accent'
    case 'archived_refused':
      return 'bad'
    default:
      return 'neutral'
  }
}

const PARIS_SHORT = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  day: 'numeric',
  month: 'short',
})
const PARIS_VISIT = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
})

/** « 6 nov. ». */
export function shortDay(iso: string): string {
  return PARIS_SHORT.format(new Date(iso))
}

/** « mar. 17 nov., 18 h 30 ». */
export function shortVisit(iso: string): string {
  const parts = Object.fromEntries(
    PARIS_VISIT.formatToParts(new Date(iso)).map(p => [p.type, p.value])
  ) as Record<string, string>
  const minute = parts.minute === '00' ? '' : ` ${parts.minute}`
  return `${parts.weekday} ${parts.day} ${parts.month}, ${Number(parts.hour)} h${minute}`
}

function placeOf(item: EvaluatedListing): string {
  const location = item.listing.location
  return [
    location.commune,
    item.listing.surface ? formatSurface(item.listing.surface) : null,
    `DPE ${item.listing.dpeClass ?? '?'}`,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** « 3 questions », « Rien » : ce qu'il reste à demander à l'annonceur. */
export function questionsText(item: Pick<EvaluatedListing, 'tasks'>): string {
  const count = item.tasks.filter(t => !t.done && isAskableTask(t)).length
  if (count === 0) return 'Rien'
  return `${count} question${count > 1 ? 's' : ''}`
}

/** La note d'un membre sur une ligne : « 4/5 », « a noté » (à l'aveugle), « — ». */
export function memberRating(
  summary: OpinionSummary | null,
  memberId: string
): string {
  const member = summary?.members.find(m => m.memberId === memberId)
  if (!member || member.state === 'missing') return '—'
  if (member.state === 'masked') return 'a noté'
  if (member.rating) return `${member.rating}/5`
  return member.average === null
    ? 'a noté'
    : formatOpinionAverage(member.average)
}

function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}`
}

function visitedDetail(
  item: EvaluatedListing,
  kind: StageRowKind,
  meId: string | null
): string {
  const summary = item.opinionSummary
  if (kind === 'to_rate') {
    const others = (summary?.members ?? []).filter(m => m.state === 'masked')
    return others.length
      ? `L’avis de ${joinNames(others.map(m => m.displayName))} reste masqué`
      : 'À toi de noter'
  }
  if (kind === 'to_discuss') {
    const hasTask = item.tasks.some(t => t.origin === 'opinion' && !t.done)
    return hasTask
      ? 'Une contre-visite proposée'
      : disagreementsText(summary, meId)
  }
  if (kind === 'opinions_waiting') return disagreementsText(summary, meId)
  return 'Prête pour une décision'
}

function offerDetail(item: EvaluatedListing, now: Date): string {
  const offer = item.offers[0]
  if (!offer) return 'Offre à enregistrer'
  if (offer.response === 'counter_offer' && offer.counterAmount !== null) {
    return `Contre-proposition à ${formatEuros(offer.counterAmount)}`
  }
  if (offer.response === 'accepted') return 'Offre acceptée'
  return `Sans réponse depuis ${formatRelativeDays(offer.madeAt, now).replace('il y a ', '')}`
}

function archiveDetail(item: EvaluatedListing): string {
  const { status, discardReason } = item.listing
  if (status === 'discarded') {
    return discardReason ? `Raison : ${discardReason}` : 'Écartée'
  }
  if (status === 'offer_refused') {
    const offer = item.offers[0]
    return offer ? `Offre à ${formatEuros(offer.amount)}` : 'Offre refusée'
  }
  return LISTING_STATUS_LABELS[status]
}

function stageStats(
  stage: WorkflowStage,
  item: EvaluatedListing,
  members: readonly Pick<Member, 'id' | 'displayName'>[],
  meId: string | null
): Array<{ label: string; value: string }> {
  const m = knownMetrics(item.evaluation.metrics)
  const price = formatEuros(m.price)
  switch (stage) {
    case 'a-visiter':
      return [
        {
          label: 'Prochaine visite',
          value: item.stage?.nextVisitAt
            ? shortVisit(item.stage.nextVisitAt)
            : '—',
        },
        { label: 'Prix', value: price },
        { label: 'À demander avant', value: questionsText(item) },
      ]
    case 'visitees':
      return [
        {
          label: members.map(p => p.displayName).join(' · ') || 'Avis',
          value:
            members
              .map(p => memberRating(item.opinionSummary, p.id))
              .join(' · ') || '—',
        },
        { label: 'Note commune', value: commonScoreText(item.opinionSummary) },
        {
          label: 'Désaccords',
          value: disagreementsText(item.opinionSummary, meId),
        },
      ]
    case 'offres':
      return [
        {
          label: 'Notre offre',
          value: item.offers[0] ? formatEuros(item.offers[0].amount) : '—',
        },
        { label: 'Prix affiché', value: price },
        {
          label: 'Faite le',
          value: item.offers[0] ? shortDay(item.offers[0].madeAt) : '—',
        },
      ]
    case 'archives':
      return [
        { label: 'Prix', value: price },
        {
          label: 'Quand',
          value: item.stage?.archivedAt ? shortDay(item.stage.archivedAt) : '—',
        },
        { label: 'Par', value: item.stage?.archivedBy ?? '—' },
      ]
    default:
      // Lot 25 : la rentabilité est dans les jugements étiquetés de la ligne.
      // Lot 33 : le prix cible à côté du prix affiché, pour juger l'écart sans ouvrir la fiche.
      return [
        { label: 'Prix', value: price },
        {
          label: 'Prix cible',
          value:
            item.evaluation.targetPrice.targetPrice === null
              ? '—'
              : formatEuros(item.evaluation.targetPrice.targetPrice),
        },
        { label: 'Coût tout compris', value: formatEuros(m.totalCost) },
      ]
  }
}

function listingMeta(stage: WorkflowStage, item: EvaluatedListing): string {
  if (stage === 'visitees') {
    return item.stage?.lastVisitAt
      ? `Visitée le ${shortDay(item.stage.lastVisitAt)}`
      : 'Visite à enregistrer'
  }
  // Lot 34 : d'où vient l'annonce, avant tout ce qu'on n'en sait pas encore.
  const found = stage === 'a-valider' ? discoveryMeta(item) : null
  return [placeOf(item), found].filter(Boolean).join(' · ')
}

function listingDetail(
  stage: WorkflowStage,
  item: EvaluatedListing,
  kind: StageRowKind,
  meId: string | null,
  now: Date
): string {
  if (item.decision) return decisionDetail(item.decision, meId)
  switch (stage) {
    case 'a-valider':
      return item.duplicateQuestions.length
        ? 'Doublon probable à trancher'
        : 'Personne n’a encore trié'
    case 'a-etudier':
      return 'Personne n’a encore trié'
    case 'a-visiter':
      return (
        joinNames(item.stage?.nextVisitNames ?? []) || 'Aucune visite prévue'
      )
    case 'visitees':
      return visitedDetail(item, kind, meId)
    case 'offres':
      return offerDetail(item, now)
    default:
      return archiveDetail(item)
  }
}

/** La ligne d'une annonce à son étape. */
export function listingRow(
  stage: WorkflowStage,
  item: EvaluatedListing,
  context: {
    members: readonly Pick<Member, 'id' | 'displayName'>[]
    meId: string | null
    now?: Date
  }
): StageRowView {
  const rowKind = listingRowKind({
    status: item.listing.status,
    decision: item.decision,
    stage: item.stage,
    offers: item.offers,
    opinionSummary: item.opinionSummary,
  })
  return {
    id: item.listing.id,
    title: item.listing.title,
    meta: listingMeta(stage, item),
    stats: stageStats(stage, item, context.members, context.meId),
    rowKind,
    pill: stageRowPill(rowKind, item.decision),
    pillTone: rowPillTone(rowKind),
    judgements: judgementsOfListing(item),
    detail: listingDetail(
      stage,
      item,
      rowKind,
      context.meId,
      context.now ?? new Date()
    ),
    action:
      stage === 'a-valider' && (rowKind === 'waiting' || rowKind === 'ready')
        ? { kind: 'open', label: 'Voir' }
        : stageRowAction(rowKind),
    decision: item.decision,
    nextVisitAt: item.stage?.nextVisitAt ?? null,
    archivedAt: item.stage?.archivedAt ?? null,
    sources: sourcesOf(item),
  }
}

/** Les lignes d'une étape, dans son ordre. */
export function orderedRows(
  stage: WorkflowStage,
  rows: readonly StageRowView[]
): StageRowView[] {
  return orderStageRows(
    stage,
    rows.map(row => ({ ...row, kind: row.rowKind, source: row }))
  ).map(entry => entry.source)
}

/** L'onglet de la fiche ouvert par le bouton d'une ligne. */
export function tabOfAction(action: StageRowAction['kind']): ListingTab | null {
  switch (action) {
    case 'plan':
    case 'prepare':
      return 'a-faire'
    case 'follow':
      return 'negocier'
    case 'rate':
    case 'opinions':
      return 'synthese'
    default:
      return null
  }
}

/** Les raisons d'une ligne hors critères, en une phrase. */
export function outReasonOfListing(item: EvaluatedListing): string {
  return item.criteriaFit.reasons.length
    ? fitReasonsText(item.criteriaFit.reasons)
    : 'Hors critères'
}

/** « Voir 2 annonces hors critères ». */
export function outLabel(count: number): string {
  return `Voir ${count} annonce${count > 1 ? 's' : ''} hors critères`
}

/**
 * Les anciens liens de la page : `?vue=a-valider`, `?fit=…`, `?status=…`
 * mènent à leur étape et l'URL se réécrit ; null si rien à faire.
 */
export function legacyStageRedirect(
  query: LocationQuery
): LocationQueryRaw | null {
  const hasLegacy = 'vue' in query || 'fit' in query || 'status' in query
  if (!hasLegacy) return null
  const { vue, fit, status, ...rest } = query as Record<string, unknown>
  const next: LocationQueryRaw = { ...(rest as LocationQueryRaw) }
  if (!next.etape) {
    const first = (value: unknown): string | null =>
      typeof value === 'string'
        ? value
        : Array.isArray(value) && typeof value[0] === 'string'
          ? value[0]
          : null
    const fitValue = first(fit)
    const statusValue = first(status)?.split(',')[0] ?? null
    if (vue === 'a-valider') {
      next.etape = 'a-valider'
    } else if (fitValue?.split(',').includes('out')) {
      next.etape = 'a-etudier'
      next.hors = '1'
    } else if (statusValue && statusValue in LISTING_STATUS_LABELS) {
      next.etape = stageOfStatus(statusValue as ListingStatus)
    }
  }
  return next
}

/** Ce qu'une étape vide dit. */
export const STAGE_EMPTY_TEXT: Record<WorkflowStage, string> = {
  'a-valider': 'Rien à valider pour l’instant.',
  'a-etudier': 'Aucune annonce à étudier.',
  'a-visiter': 'Aucune annonce à visiter.',
  visitees: 'Aucune annonce visitée pour l’instant.',
  offres: 'Aucune offre en cours.',
  archives: 'Rien aux archives.',
}

/** Le texte du bouton d'appel à l'action de l'étape. */
export function stageCta(
  stage: WorkflowStage,
  toSort: number,
  noDate: number,
  toRate: number
): string | null {
  if (stage === 'a-valider' || stage === 'a-etudier') {
    if (toSort === 0) return null
    return toSort > 1 ? `Trier les ${toSort} annonces` : 'Trier l’annonce'
  }
  if (stage === 'a-visiter') {
    if (noDate === 0) return null
    return noDate > 1
      ? 'Planifier les visites sans date'
      : 'Planifier la visite sans date'
  }
  if (stage === 'visitees') return toRate > 0 ? 'Donner mon avis' : null
  return null
}

/** « Confirmer 2 propositions ». */
export function confirmLabel(count: number): string {
  return `Confirmer ${count} proposition${count > 1 ? 's' : ''}`
}

// ---------------------------------------------------------------------------
// Le tri, une carte à la fois
// ---------------------------------------------------------------------------

/** Une carte du tri : les chiffres et ce qu'il faut savoir pour décider. */
export interface TriageCardView {
  id: string
  title: string
  where: string
  size: string
  rooms: string
  source: string
  /** Lot 25 : les trois jugements étiquetés, dans leur ordre. */
  judgements: Judgement[]
  dpe: string
  figures: Array<{ label: string; value: string; note: string }>
  /** Pourquoi une annonce trouvée est là ; vide pour une annonce suivie. */
  whyTitle: string
  why: string[]
  /** Lot 14 : l'adéquation et ses raisons, en une ligne ; null sans critère actif. */
  fit: string | null
  /** Lot 37 : ce qui plaît et ce qui est à surveiller (`domain`). */
  good: string[]
  watch: string[]
  /** Ce que la lecture de l'annonce a laissé à vérifier. */
  warnings: string[]
  description: string | null
}

function figuresOf(
  evaluation: EvaluatedListing['evaluation']
): TriageCardView['figures'] {
  const m = knownMetrics(evaluation.metrics)
  const hasPrice = priceKnown(m)
  const hasRent = rentKnown(m)
  const target = evaluation.targetPrice
  const discount = target.discount
  return [
    {
      label: 'Prix',
      value: hasPrice ? formatEuros(m.price) : 'prix ?',
      note: Number.isFinite(m.pricePerM2) ? formatEurosPerM2(m.pricePerM2) : '',
    },
    {
      label: 'Coût tout compris',
      value: formatEuros(m.totalCost),
      note: hasPrice ? `notaire ≈ ${formatEuros(m.notaryFees)}` : '',
    },
    {
      label: 'Mensualité',
      value: formatEurosPerMonth(m.monthlyPayment),
      note: '',
    },
    {
      label: 'Prix cible',
      value:
        target.targetPrice === null ? '—' : formatEuros(target.targetPrice),
      note: !hasRent
        ? 'loyer visé inconnu'
        : discount === null
          ? ''
          : discount <= 0
            ? 'au prix affiché, dans la cible'
            : `décote de ${Math.round(discount * 100)} %`,
    },
  ]
}

function roomsText(rooms: number | null, floor: string | null): string {
  const r =
    rooms === null ? 'pièces ?' : `${rooms} pièce${rooms > 1 ? 's' : ''}`
  if (!floor) return r
  return `${r}, ${/^\d+( sur \d+)?$/.test(floor) ? `étage ${floor}` : floor.toLocaleLowerCase('fr')}`
}

/** Le nom du site, jamais son code (« Bien'ici », pas « bienici »). */
function sourceText(
  listing: Pick<EvaluatedListing['listing'], 'source' | 'sourceLabel'>
): string {
  return listing.sourceLabel ?? LISTING_PORTAL_LABELS[listing.source]
}

/** Ce qu'on sait de la découverte d'une annonce à valider : pourquoi elle est là. */
function foundCard(
  item: EvaluatedListing
): Pick<TriageCardView, 'source' | 'whyTitle' | 'why' | 'warnings'> {
  const { discovery } = item
  return {
    source: discoverySource(discovery) ?? sourceText(item.listing),
    whyTitle:
      discovery?.origin === 'email'
        ? 'Ce que dit l’alerte'
        : 'Pourquoi Claude l’a proposée',
    why: [
      ...(discovery?.excerpt ? [discovery.excerpt] : []),
      ...(discovery?.emailSubject ? [`« ${discovery.emailSubject} »`] : []),
    ],
    warnings: discovery?.warnings ?? [],
  }
}

/** La carte d'une annonce à trier. */
export function listingTriageCard(item: EvaluatedListing): TriageCardView {
  const l = item.listing
  const highlights = listingHighlights({
    metrics: item.evaluation.metrics,
    rental: item.evaluation.rental,
    targetPrice: item.evaluation.targetPrice,
    dpeClass: l.dpeClass,
    openData: l.openDataContext ?? null,
    votedWorks: l.votedWorks,
    proceedings: l.proceedings,
    askedFields: item.tasks.flatMap(t => (t.done || !t.field ? [] : [t.field])),
    approximate: locationApproximation(l.location).approximate,
    opinions: item.opinionSummary,
  })
  return {
    id: l.id,
    title: l.title,
    where: [l.location.commune, l.location.district]
      .filter(Boolean)
      .join(' · '),
    size: formatSurface(l.surface),
    rooms: roomsText(l.rooms, floorText(l)),
    source: sourceText(l),
    judgements: judgementsOfListing(item),
    dpe: l.dpeClass ? `DPE ${l.dpeClass}` : 'DPE inconnu',
    description: l.description,
    figures: figuresOf(item.evaluation),
    whyTitle: '',
    why: [],
    warnings: [],
    fit: item.criteriaFit.activeCriteria > 0 ? fitLine(item.criteriaFit) : null,
    good: highlights.good.map(h => h.text),
    watch: highlights.watch.map(h => h.text),
    ...(l.status === 'to_validate' ? foundCard(item) : {}),
  }
}

/** Le choix du bouton principal du tri à cette étape. */
export function primaryChoice(stage: WorkflowStage): DecisionChoice {
  return stage === 'a-valider' ? 'keep' : 'to_visit'
}

/** Le libellé du bouton principal : « À étudier », « À visiter ». */
export function primaryLabel(stage: WorkflowStage): string {
  return stage === 'a-valider' ? 'À étudier' : 'À visiter'
}

/** « À valider · 2 sur 4 ». */
export function progressText(
  stage: WorkflowStage | null,
  position: number,
  total: number
): string {
  const head = stage ? `${WORKFLOW_STAGE_LABELS[stage]} · ` : ''
  return `${head}${Math.min(position, total)} sur ${total}`
}
