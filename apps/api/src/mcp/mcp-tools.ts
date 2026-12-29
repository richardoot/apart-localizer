import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { ServiceUnavailableException } from '@nestjs/common'
import { z } from 'zod'
import {
  MCP_PROMPT_TITLES,
  AssumptionsSchema,
  CRITERIA_FIT_LEVEL_LABELS,
  DISCOUNT_CLASS_LABELS,
  DUPLICATE_REASON_LABELS,
  INDICATOR_GLOSSARY,
  LISTING_STATUS_LABELS,
  ListingCreateSchema,
  McpAddOpinionInputSchema,
  McpAddTaskInputSchema,
  McpAnalyzeListingPromptArgsSchema,
  McpCompareListingsInputSchema,
  McpCompleteTaskInputSchema,
  McpCreateListingInputSchema,
  McpCreateSearchCriteriaInputSchema,
  McpGetMarketContextInputSchema,
  McpListSearchCriteriaInputSchema,
  McpUpdateSearchCriteriaInputSchema,
  ISOCHRONE_MODE_LABELS,
  OPEN_DATA_STATUS_LABELS,
  DRIVE_STATUS_LABELS,
  NEIGHBOURHOOD_KIND_LABELS,
  PREFERRED_SUPERMARKET_BRANDS,
  SUPERMARKET_BRAND_LABELS,
  PERIMETER_TYPE_LABELS,
  RENT_EPOCH_LABELS,
  McpEvaluateListingInputSchema,
  McpExtractListingInputSchema,
  McpFindDuplicatesInputSchema,
  McpGetListingInputSchema,
  McpGetTargetPriceInputSchema,
  McpListListingsInputSchema,
  McpRecordOfferInputSchema,
  McpRecordPriceChangeInputSchema,
  McpSetAssumptionsInputSchema,
  McpSetListingStatusInputSchema,
  McpUpdateListingInputSchema,
  McpEvaluateScenarioInputSchema,
  McpGetProjectionInputSchema,
  McpGetComplianceInputSchema,
  McpAddRentComparableInputSchema,
  McpAddVisitInputSchema,
  McpListVisitsInputSchema,
  McpWhatsNewInputSchema,
  McpListMembersInputSchema,
  LISTING_CHECK_OUTCOME_LABELS,
  MEMBER_ROLE_LABELS,
  VISIT_STATUS_LABELS,
  WHATS_NEW_KIND_LABELS,
  COMPLIANCE_CATEGORY_LABELS,
  TAX_REGIME_LABELS,
  OFFER_RESPONSE_LABELS,
  OfferInputSchema,
  OfferUpdateSchema,
  RENTAL_VERDICT_LABELS,
  TARGET_CRITERION_LABELS,
  VERDICT_LABELS,
  splitListingCreate,
} from '@apart/contracts'
import type {
  AssumptionsImpact,
  CompareResult,
  CriteriaFitRefreshSummary,
  CriteriaMatchChanges,
  ListingList,
  ListingContext,
  MarketContext,
  MarketContextReport,
  NearbyAmenity,
  RentControlLookup,
  SearchCriteriaSummary,
  Surroundings,
  TransitContext,
  DuplicateCandidate,
  EvaluatedListing,
  ListingEvaluation,
  McpScope,
  MissingField,
  OfferWriteResult,
  TargetPriceReport,
  ComplianceReport,
  ProjectionReport,
  RentMarketReport,
  ScenarioComparison,
  ScenarioDelta,
  Visit,
  WhatsNewReport,
  WorkspaceMe,
} from '@apart/contracts'
import {
  checkFreshness,
  describeReadingGaps,
  describeUnsupportedEstimates,
  knownMetrics,
  readingGaps,
  verdictLabel,
  sellerText,
  formatCheckDay,
  describeListingFit,
  describePendingDuplicates,
  duplicateQuestionSteps,
  listingWrittenSteps,
  readLinkSteps,
  step,
  validateSteps,
  fitReasonsText,
  formatEuros,
  formatPercent,
  keptLabel,
  marketTrendLine,
  mcpDecisionLine,
  mergeAssumptions,
  precisionBadge,
  rentObservatoryLine,
  targetRentIsEstimated,
  toleranceSummary,
  unsupportedEstimates,
  shown,
  composedText,
  externalText,
  describeIgnoredStatus,
} from '@apart/domain'
import type { Member } from '../generated/prisma'
import type { DuplicatesService } from '../listings/duplicates.service'
import type { ExtractionService } from '../listings/extraction.service'
import type { ListingChecksService } from '../listings/listing-checks.service'
import type { AgencyRequestsService } from '../agency-requests/agency-requests.service'
import type { ListingsService } from '../listings/listings.service'
import type { TargetPriceService } from '../listings/target-price.service'
import type { ListingEnrichmentService } from '../listings/enrichment.service'
import type { SearchCriteriaService } from '../search-criteria/search-criteria.service'
import type { AssumptionsService } from '../assumptions/assumptions.service'
import type { OffersService } from '../offers/offers.service'
import type { OpinionsService } from '../opinions/opinions.service'
import type { TasksService } from '../tasks/tasks.service'
import type { WorkspaceService } from '../workspace/workspace.service'
import type { StudyService } from '../study/study.service'
import type { ScenariosService } from '../study/scenarios.service'
import type { RentComparablesService } from '../study/rent-comparables.service'
import type { ComplianceService } from '../study/compliance.service'
import type { VisitsService } from '../visits/visits.service'
import type { WhatsNewService } from '../whats-new/whats-new.service'
import type { ExplorationsService } from '../exploration/explorations.service'
import type { ListingLinksService } from '../listings/listing-links.service'
import type { DecisionsService } from '../decisions/decisions.service'
import type { DraftsService } from '../inbound/drafts.service'
import type { ListingLookupService } from '../listings/listing-lookup.service'
import type { UpdateWorklistService } from '../listings/update-worklist.service'
import type { ListingMergeService } from '../listings/listing-merge.service'
import type { ListingSellersService } from '../listings/listing-sellers.service'
import type { SimilarListingsService } from '../listings/similar-listings.service'
import { describeLinksAndSeller } from './mcp-links'
import { describeSellersAndMerges } from './mcp-merge'
import {
  addOpinion,
  describeOpinions,
  describeOpinionsShort,
} from './mcp-opinions'
import { toolConfig } from './mcp-catalog'
import { compactListing, writtenListing, listingDetail } from './mcp-compact'
import { answer, dataResult, refusal, writeRefusal } from './tool-results'

/** Ce dont les outils ont besoin : le membre, ses portées, les services métier. */
export interface McpToolContext {
  member: Member
  scopes: McpScope[]
  listings: ListingsService
  extraction: ExtractionService
  duplicates: DuplicatesService
  assumptions: AssumptionsService
  opinions: OpinionsService
  tasks: TasksService
  workspace: WorkspaceService
  offers: OffersService
  targetPrice: TargetPriceService
  criteria: SearchCriteriaService
  enrichment: ListingEnrichmentService
  study: StudyService
  scenarios: ScenariosService
  comparables: RentComparablesService
  compliance: ComplianceService
  visits: VisitsService
  whatsNew: WhatsNewService
  /** Lot 15 : vérifications des annonces sur le portail. */
  checks: ListingChecksService
  /** Lot 16 : exploration des portails par les critères. */
  exploration: ExplorationsService
  /** Lot 17 : questions aux agences (contact, demandes, réponses). */
  agency: AgencyRequestsService
  /** Lot 18 : les liens d'une annonce sur les portails. */
  links: ListingLinksService
  /** Lot 21 : les décisions à plusieurs. */
  decisions: DecisionsService
  /** Lot 27 : annonces ressemblantes, autres agences, fusion des doublons. */
  similar: SimilarListingsService
  sellers: ListingSellersService
  merges: ListingMergeService
  /** Lot 31 : les annonces à valider sous leurs anciens noms. */
  drafts: DraftsService
  /** Lot 38 : la liste de travail d'une mise à jour, une adresse de page, les questions en attente. */
  worklist: UpdateWorklistService
  lookup: ListingLookupService
}

const CHANNEL = 'mcp' as const

/** Questions « même bien ? » rendues par appel. */
const PENDING_QUESTIONS_MAX = 10

/**
 * Les noms des outils, dans l'ordre de la feuille de route : lot 1, lot 2
 * (extraction et doublons), lot 3 (prix cible, offres, prix, comparaison,
 * hypothèses), lot 4 (critères de recherche, contexte de marché), lot 5
 * (scénarios, projection, conformité, comparables de loyer), lot 6
 * (visites, « ce qui a changé »), lot 8 (membres, en lecture seule), lot 15
 * (vérification des annonces sur le portail, `mcp-checks.ts`), lot 16
 * (exploration des portails par les critères, `mcp-exploration.ts`), lot 17
 * (questions aux agences, `mcp-agency.ts`), lot 18 (une annonce, plusieurs
 * portails, `mcp-links.ts`), lot 27 (annonces ressemblantes, fusion des
 * doublons, autres agences, `mcp-merge.ts`), lot 31 (les annonces à valider
 * sous leurs anciens noms, `mcp-drafts.ts`), lot 38 (la liste de travail et
 * « voici une adresse », `mcp-checks.ts`). Leurs textes : `mcp-catalog.ts`.
 */
export const MCP_TOOL_NAMES = [
  'list_listings',
  'get_listing',
  'get_assumptions',
  'evaluate_listing',
  'extract_listing',
  'find_duplicates',
  'get_target_price',
  'compare_listings',
  'create_listing',
  'update_listing',
  'set_listing_status',
  'add_opinion',
  'add_task',
  'complete_task',
  'record_price_change',
  'record_offer',
  'set_assumptions',
  'list_search_criteria',
  'get_market_context',
  'create_search_criteria',
  'update_search_criteria',
  'evaluate_scenario',
  'get_projection',
  'get_compliance',
  'add_rent_comparable',
  'add_visit',
  'list_visits',
  'whats_new',
  'list_members',
  'get_update_worklist',
  'lookup_listing_url',
  'check_listing',
  'apply_listing_check',
  'get_search_brief',
  'triage_candidates',
  'record_exploration',
  'list_open_questions',
  'prepare_agency_requests',
  'record_request_sent',
  'record_agency_answer',
  'add_listing_link',
  'find_similar_listings',
  'merge_listings',
  'add_listing_seller',
  'list_drafts',
  'get_draft',
  'find_similar_drafts',
  'update_draft',
  'set_draft_status',
  'merge_draft_into_listing',
  'merge_drafts',
] as const

/**
 * Les prompts du connecteur ; `review_listings` (lot 15) est dans
 * `mcp-checks.ts`, `explore_listings` (lot 16) dans `mcp-exploration.ts`,
 * `ask_agencies` et `check_agency_answers` (lot 17) dans `mcp-agency.ts`.
 */
export const MCP_PROMPT_NAMES = [
  'analyze_listing',
  'review_listings',
  'explore_listings',
  'ask_agencies',
  'check_agency_answers',
] as const

/** Les ressources du connecteur : schéma d'annonce et glossaire. */
export const MCP_RESOURCE_URIS = [
  'apart://schema/listing',
  'apart://glossaire',
] as const

/** Une ligne lisible par annonce : titre, prix, surface, brut, effort, verdict. */
export function describeListing(item: EvaluatedListing): string {
  const m = knownMetrics(item.evaluation.metrics)
  const surface = item.listing.surface
    ? `${item.listing.surface} m²`
    : 'surface inconnue'
  const effort = Number.isNaN(m.effort)
    ? 'effort inconnu'
    : m.effort < 0
      ? `effort ${formatEuros(-m.effort)}/mois`
      : 'aucun effort'
  // ADR 0046 : le loyer visé, dit « estimé » quand l'application l'a posé.
  const targetRent = item.listing.rentalPlan?.targetRent ?? null
  const rent =
    targetRent === null
      ? 'loyer visé à renseigner'
      : `loyer visé ${formatEuros(targetRent)}/mois${targetRentIsEstimated(item.listing.fieldSources) ? ' (estimé d’après l’observatoire des loyers, à confirmer avec le membre)' : ''}`
  const parts = [
    `${item.listing.title} (${LISTING_STATUS_LABELS[item.listing.status]})`,
    item.listing.price > 0 ? formatEuros(item.listing.price) : 'prix inconnu',
    surface,
    rent,
    `brut ${formatPercent(m.grossYield)}`,
    effort,
    `verdict ${verdictLabel(m.verdict)}`,
    `location ${RENTAL_VERDICT_LABELS[item.evaluation.rental.verdict]}`,
  ]
  parts.push(`repère : ${precisionBadge(item.listing.location).label}`)
  // Lot 21 : la proposition en cours.
  if (item.decision) parts.push(mcpDecisionLine(item.decision))
  // Lot 18 : les portails et le vendeur.
  if (item.links.length > 1) {
    const offline = item.links.filter(l => !l.online).length
    parts.push(
      `sur ${item.links.length} portails${offline ? ` (${offline} plus en ligne)` : ''}`
    )
  }
  if (item.listing.sellerType !== 'unknown' || item.listing.sellerReference) {
    parts.push(`vendeur : ${sellerText(item.listing)}`)
  }
  // Lot 14 : l'adéquation aux critères actifs, avec la raison.
  const fit = item.criteriaFit
  if (fit.activeCriteria > 0) {
    parts.push(
      `adéquation : ${CRITERIA_FIT_LEVEL_LABELS[fit.level]}${fit.reasons.length ? ` (${fitReasonsText(fit.reasons)})` : ''}${fit.kept ? ` — ${keptLabel(fit.kept).toLowerCase()}` : ''}`
    )
  }
  // Lot 20 : nos avis (ce que le membre voit, avis à l'aveugle compris).
  const opinions = describeOpinionsShort(item.opinionSummary)
  if (opinions) parts.push(opinions)
  if (item.isNewForMe) parts.push('nouvelle pour le membre')
  if (item.distanceMeters !== null)
    parts.push(`à ${Math.round(item.distanceMeters)} m`)
  return parts.join(' · ')
}

/** Lot 15 : « dernière vérification le 2 novembre 2026 : Inchangée », « à revérifier (jamais vérifiée) ». */
export function describeCheckState(
  item: EvaluatedListing,
  now: Date = new Date()
): string {
  const freshness = checkFreshness(item.listing, now)
  const last = item.lastCheck
    ? `dernière vérification le ${formatCheckDay(item.lastCheck.checkedAt)} : ${LISTING_CHECK_OUTCOME_LABELS[item.lastCheck.outcome]}`
    : 'jamais vérifiée'
  return freshness.stale ? `à revérifier (${last})` : last
}

/**
 * Lot 12 : d'où vient le repère d'une annonce (adresse, quartier reconnu,
 * lieu-dit, commune), la méthode et les réserves, en une ligne.
 */
export function describePlacement(item: EvaluatedListing): string {
  const location = item.listing.location
  const badge = precisionBadge(location)
  const placement = location.placement
  const method = placement
    ? ` [méthode ${placement.method}${placement.area ? `, zone « ${placement.area.name} »` : ''}${placement.toVerify ? ', à vérifier' : ''}]`
    : ''
  return `Repère : ${badge.label}${method} — ${badge.title}`
}

export function describeEvaluation(evaluation: ListingEvaluation): string {
  const m = knownMetrics(evaluation.metrics)
  const target = evaluation.targetPrice.targetPrice
  return [
    `coût tout compris ${formatEuros(m.totalCost)}`,
    `mensualité ${formatEuros(m.monthlyPayment)}`,
    `brut ${formatPercent(m.grossYield)}`,
    `net ${formatPercent(m.netYield)}`,
    `effort ${Number.isNaN(m.effort) ? 'inconnu' : m.effort < 0 ? formatEuros(-m.effort) + '/mois' : 'aucun'}`,
    `verdict ${verdictLabel(m.verdict)}`,
    `location ${RENTAL_VERDICT_LABELS[evaluation.rental.verdict]}`,
    target !== null
      ? `prix cible ${formatEuros(target)}`
      : 'prix cible non calculable',
  ].join(' · ')
}

/** Une ligne par doublon probable : titre, statut, motifs. */
export function describeDuplicates(duplicates: DuplicateCandidate[]): string {
  if (duplicates.length === 0) return 'Aucun doublon probable.'
  return [
    `${duplicates.length} doublon(s) probable(s) :`,
    ...duplicates.map(
      d =>
        `- ${d.title} (${LISTING_STATUS_LABELS[d.status]}, ${formatEuros(d.price)}) [id ${d.listingId}] : ${d.reasons
          .map(r => DUPLICATE_REASON_LABELS[r.kind])
          .join(
            ', '
          )} (score ${d.score})${d.differences.length ? ` ; diffère : ${d.differences.join(', ')}` : ''}${d.certain ? ' — certain : c’est la même annonce, ne la recrée pas' : ''}`
    ),
  ].join('\n')
}

/**
 * Lot 30 : les questions « même bien ? » que l'application posera au membre
 * sur la fiche créée malgré un doublon probable ; null sans question.
 */
export function describeDuplicateQuestions(
  item: Pick<EvaluatedListing, 'duplicateQuestions'>
): string | null {
  if (item.duplicateQuestions.length === 0) return null
  const titles = item.duplicateQuestions
    .map(question => `« ${question.otherTitle} » [id ${question.otherId}]`)
    .join(', ')
  return `Peut-être le même bien que ${titles} : l’application demandera au membre, sur les deux fiches, si c’est le cas. Dis-le-lui.`
}

/** Les champs indispensables manquants ou douteux, en une ligne. */
export function describeMissing(missing: MissingField[]): string {
  if (missing.length === 0) return 'Aucun champ indispensable manquant.'
  return `Champs manquants ou douteux : ${missing
    .map(m =>
      m.reason === 'doubtful'
        ? `${m.label} (confiance ${Math.round((m.confidence ?? 0) * 100)} %)`
        : m.label
    )
    .join(', ')}.`
}

/** Le rapport « à partir de quel prix ? » en quelques lignes lisibles. */
export function describeTargetPrice(report: TargetPriceReport): string {
  const t = report.targetPrice
  const n = report.negotiation
  const head = [
    `${report.title} : prix affiché ${formatEuros(report.price)}`,
    t.targetPrice !== null
      ? `prix cible ${formatEuros(t.targetPrice)} (critère liant : ${t.bindingCriterion ? TARGET_CRITERION_LABELS[t.bindingCriterion] : '—'})`
      : 'prix cible non calculable (loyer visé manquant ?)',
    t.discount !== null && t.discountClass
      ? `décote nécessaire ${formatPercent(t.discount)} (${DISCOUNT_CLASS_LABELS[t.discountClass]})`
      : null,
    n.suggestedOffer !== null
      ? `offre suggérée ${formatEuros(n.suggestedOffer)} (marge ${formatEuros(n.marginToTarget ?? 0)} sous le prix cible)`
      : null,
    report.rank
      ? `rang ${report.rank.position}/${report.rank.total} des annonces actives par décote`
      : null,
    `frais de notaire ≈ ${formatEuros(report.notaryFees.total)} (${report.notaryFees.mode === 'scale' ? 'barème' : 'taux forfaitaire'})`,
  ]
    .filter(Boolean)
    .join(' · ')
  const criteria = t.criteria
    .filter(c => c.maxPrice !== null)
    .map(
      c =>
        `- ${TARGET_CRITERION_LABELS[c.criterion]}${c.active ? '' : ' (non retenu)'} : prix maximal ${formatEuros(c.maxPrice as number)}${c.discount !== null ? `, décote ${formatPercent(c.discount)}` : ''}`
    )
  const args = n.arguments.map(a => `- ${a.text}`)
  return [
    head,
    criteria.length ? `Par critère :\n${criteria.join('\n')}` : null,
    args.length ? `Arguments de négociation :\n${args.join('\n')}` : null,
    report.sensitivity
      ? `Tableau de sensibilité ${report.sensitivity.rows.length} × ${report.sensitivity.cols.length} joint dans les données.`
      : null,
  ]
    .filter(Boolean)
    .join('\n')
}

/** Une offre écrite : montant, réponse, statut actuel et statut proposé (jamais appliqué d'office). */
export function describeOffer(result: OfferWriteResult): string {
  const o = result.offer
  const parts = [
    `Offre de ${formatEuros(o.amount)} : ${OFFER_RESPONSE_LABELS[o.response]}${o.counterAmount !== null ? ` à ${formatEuros(o.counterAmount)}` : ''} [id ${o.id}]`,
    `statut de l'annonce : ${LISTING_STATUS_LABELS[result.currentStatus]}`,
  ]
  if (result.suggestedStatus) {
    parts.push(
      `statut proposé : « ${LISTING_STATUS_LABELS[result.suggestedStatus]} » (non appliqué : demande au membre, puis set_listing_status avec confirmedInChat: true et expectedStatus « ${result.currentStatus} »)`
    )
  }
  return parts.join(' · ')
}

/** La comparaison en une ligne par annonce, puis la meilleure par indicateur. */
export function describeCompare(result: CompareResult): string {
  const lines = result.items.map(item => {
    const m = item.evaluation.metrics
    const t = item.evaluation.targetPrice
    return `- ${describeListing(item)} · prix cible ${t.targetPrice !== null ? formatEuros(t.targetPrice) : '—'} · décote ${t.discount !== null ? formatPercent(t.discount) : '—'} · €/m² ${Number.isFinite(m.pricePerM2) ? formatEuros(m.pricePerM2) : '—'} · rangs : score ${item.ranks.score ?? '—'}, brut ${item.ranks.grossYield ?? '—'}, effort ${item.ranks.effort ?? '—'}, décote ${item.ranks.discount ?? '—'} [id ${item.listing.id}]`
  })
  const title = (id: string | null): string =>
    result.items.find(i => i.listing.id === id)?.listing.title ?? '—'
  return [
    `${result.items.length} annonces comparées :`,
    ...lines,
    `Meilleure par indicateur : score ${title(result.best.score)} · brut ${title(result.best.grossYield)} · net ${title(result.best.netYield)} · effort ${title(result.best.effort)} · €/m² ${title(result.best.pricePerM2)} · décote ${title(result.best.discount)}`,
  ].join('\n')
}

/** L'impact d'un changement d'hypothèses : verdicts qui changent. */
export function describeImpact(impact: AssumptionsImpact): string {
  if (impact.changedVerdicts === 0) {
    return `Impact : aucun changement de verdict sur ${impact.total} annonce(s) active(s).`
  }
  return [
    `Impact : ${impact.changedVerdicts} annonce(s) sur ${impact.total} changent de verdict (cible ${impact.byVerdictBefore.target} → ${impact.byVerdictAfter.target}, à creuser ${impact.byVerdictBefore.to_dig} → ${impact.byVerdictAfter.to_dig}, hors cible ${impact.byVerdictBefore.off_target} → ${impact.byVerdictAfter.off_target}) :`,
    ...impact.changes.map(
      c =>
        `- ${c.title} : ${VERDICT_LABELS[c.before]} → ${VERDICT_LABELS[c.after]}${c.targetPriceAfter !== null ? `, prix cible ${formatEuros(c.targetPriceAfter)}` : ''}`
    ),
  ].join('\n')
}

/**
 * Ce qu'une écriture change à l'adéquation d'une annonce (lot 14), en une
 * ligne : critères dans lesquels elle entre (et à quel niveau), dont elle
 * sort (hors critères, avec la raison), dont le niveau change.
 */
export function describeCriteriaChanges(
  changes: CriteriaMatchChanges | null
): string | null {
  if (!changes) return null
  const parts: string[] = []
  const why = (reasons: readonly string[]): string =>
    reasons.length ? ` : ${fitReasonsText(reasons)}` : ''
  for (const m of changes.entered) {
    parts.push(
      `Entre dans le critère « ${m.name} »${m.level === 'in' ? '' : ` (${CRITERIA_FIT_LEVEL_LABELS[m.level].toLowerCase()}${why(m.reasons)})`}.`
    )
  }
  for (const m of changes.left) {
    parts.push(
      `Sort du critère « ${m.name} » (hors critères${why(m.reasons)}).`
    )
  }
  for (const m of changes.changed) {
    parts.push(
      `Critère « ${m.name} » : ${CRITERIA_FIT_LEVEL_LABELS[m.before].toLowerCase()} → ${CRITERIA_FIT_LEVEL_LABELS[m.after].toLowerCase()}${why(m.reasons)}.`
    )
  }
  return parts.length ? parts.join(' ') : null
}

/** L'adéquation d'une annonce, critère par critère (get_listing). */
export function describeFitDetail(item: EvaluatedListing): string {
  const fit = item.criteriaFit
  if (fit.activeCriteria === 0) {
    return 'Adéquation : aucun critère actif, l’annonce est « dans les critères » par défaut.'
  }
  return [
    `Adéquation : ${describeListingFit(fit)}`,
    ...fit.criteria.map(
      c =>
        `  - « ${c.name} » : ${CRITERIA_FIT_LEVEL_LABELS[c.level]}${c.reasons.length ? ` — ${fitReasonsText(c.reasons)}` : ''}${c.locationPending ? ' (préciser l’adresse tranchera)' : ''}`
    ),
  ].join('\n')
}

/** Les compteurs de la page de liste par niveau d'adéquation (list_listings). */
export function describeListFit(fit: ListingList['fit']): string {
  if (fit.activeCriteria.length === 0) {
    return 'Aucun critère actif : toutes les annonces sont « dans les critères ».'
  }
  const c = fit.counts
  return `Adéquation (${fit.criteriaId ? 'critère choisi' : `${fit.activeCriteria.length} critère(s) actif(s)`}) : ${c.in} dans les critères, ${c.to_confirm} à confirmer, ${c.margin} à la marge, ${c.out} hors critères${fit.kept ? ` (dont ${fit.kept} gardée(s) dans la liste : offre en cours ou visite prévue)` : ''}.`
}

/** Ce qu'une écriture de critère ou d'hypothèses change à l'adéquation des annonces. */
export function describeFitRefresh(
  summary: CriteriaFitRefreshSummary | null
): string | null {
  if (!summary) return null
  if (summary.entered + summary.left + summary.changed === 0) {
    return `Adéquation : aucun changement sur ${summary.listings} annonce(s).`
  }
  return `Adéquation sur ${summary.listings} annonce(s) : ${summary.entered} entrée(s), ${summary.left} sortie(s) vers « hors critères », ${summary.changed} autre(s) changement(s) de niveau.`
}

/** La desserte en une ligne. */
export function describeTransit(transit: TransitContext): string {
  const tram = transit.nearestTram
  const approx = transit.approximate ? '≈ ' : ''
  return tram
    ? `Tram le plus proche : ${tram.name}${tram.lines.length ? ` (ligne ${tram.lines.join(', ')})` : ''} à ${approx}${tram.distanceMeters} m${transit.reasons.length ? ` — ${transit.reasons.join(' ')}` : ''}`
    : 'Aucun arrêt de tram à moins de 2 km (ou arrêts TBM non importés)'
}

/** Le plafond d'encadrement en une ligne. */
export function describeRentControl(rent: RentControlLookup): string {
  if (rent.status === 'not_applicable')
    return 'Encadrement des loyers : sans objet (hors Bordeaux)'
  if (rent.status === 'unavailable') {
    return `Encadrement des loyers : ${rent.reasons.join(' ')}`
  }
  const value =
    rent.referenceRentPerM2 !== null
      ? `loyer de référence majoré ${rent.referenceRentPerM2} €/m²${rent.monthlyCap !== null ? `, plafond ${formatEuros(rent.monthlyCap)}/mois HC` : ''} (zone ${rent.zone?.zone ?? '?'}, ${rent.rooms === 4 ? '4 pièces et plus' : `${rent.rooms ?? '?'} pièce(s)`}, ${rent.epoch ? RENT_EPOCH_LABELS[rent.epoch].toLowerCase() : 'époque ?'}, ${rent.furnished ? 'meublé' : 'vide'}, arrêté du ${rent.decree?.decreeDate ?? '?'})`
      : 'plafond non déterminé'
  return `Encadrement des loyers (${OPEN_DATA_STATUS_LABELS[rent.status]}) : ${value}${rent.reasons.length ? ` — ${rent.reasons.join(' ')}` : ''}`
}

/** Les comparables DVF en une ligne. */
export function describeMarket(market: MarketContext): string {
  if (!market.stats) {
    return `Marché DVF (${OPEN_DATA_STATUS_LABELS[market.status]}) : ${market.reasons.join(' ') || 'aucune vente comparable'}`
  }
  const s = market.stats
  return [
    `Marché DVF (${OPEN_DATA_STATUS_LABELS[market.status]}) : médiane ${formatEuros(s.medianPricePerM2)}/m² sur ${s.count} vente(s) d'appartements à ${market.radiusMeters} m (${market.period.from} → ${market.period.to}${market.surfaceRange ? `, ${Math.round(market.surfaceRange[0])} à ${Math.round(market.surfaceRange[1])} m²` : ''}), quartiles ${formatEuros(s.p25PricePerM2)} à ${formatEuros(s.p75PricePerM2)}/m²`,
    market.marketPrice !== null
      ? `prix de marché estimé ≈ ${formatEuros(market.marketPrice)}`
      : null,
    market.gapToMarket !== null
      ? `prix affiché ${market.gapToMarket >= 0 ? '+' : '−'}${formatPercent(Math.abs(market.gapToMarket))} par rapport à la médiane`
      : null,
    market.reasons.length ? market.reasons.join(' ') : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Une distance à vol d'oiseau, en mètres ou en kilomètres. */
function crowFlies(meters: number): string {
  return meters < 1000
    ? `${Math.round(meters)} m`
    : `${(meters / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} km`
}

/** Un équipement proche en quelques mots : nom, nature, drive, distance. */
function describeAmenity(amenity: NearbyAmenity, approximate = false): string {
  const d = amenity.details
  const nature = [
    d.facilityType,
    d.covered === true ? 'couverte' : d.covered === false ? 'découverte' : null,
    d.lengthMeters ? `${d.lengthMeters} m` : null,
    amenity.drive ? DRIVE_STATUS_LABELS[amenity.drive].toLowerCase() : null,
  ].filter(Boolean)
  return `${amenity.name}${nature.length ? ` (${nature.join(', ')})` : ''}${amenity.commune ? `, ${amenity.commune}` : ''} à ${approximate ? '≈ ' : ''}${crowFlies(amenity.distanceMeters)} à vol d’oiseau`
}

/** Une valeur absente : « non disponible » sans import, sinon la raison. */
function missing(lookup: { status: string; reasons: string[] }): string {
  return lookup.status === 'unavailable'
    ? 'non disponible (source non importée)'
    : lookup.reasons.join(' ') || 'non disponible'
}

/** Quartier et équipements proches (lot 11) en quelques lignes. */
export function describeSurroundings(s: Surroundings): string[] {
  const n = s.neighbourhood
  const lines = [
    n.value
      ? `Quartier (${OPEN_DATA_STATUS_LABELS[n.status]}) : ${n.value.name}, ${n.value.commune} (${NEIGHBOURHOOD_KIND_LABELS[n.value.kind].toLowerCase()} ; source : ${n.value.source})${n.reasons.length ? ` — ${n.reasons.join(' ')}` : ''}`
      : `Quartier : ${missing(n)}`,
  ]
  const one = (label: string, lookup: Surroundings['athleticsTrack']) =>
    lookup.nearest
      ? `${label} : ${describeAmenity(lookup.nearest, lookup.approximate)}`
      : `${label} : ${missing(lookup)}`
  lines.push(one('Piste d’athlétisme la plus proche', s.athleticsTrack))
  const drives = s.supermarkets
  if (drives.status === 'ok') {
    const parts = PREFERRED_SUPERMARKET_BRANDS.map(brand => {
      const found = drives.preferred[brand]
      return `${SUPERMARKET_BRAND_LABELS[brand]} : ${found ? describeAmenity(found, drives.approximate) : 'aucun dans le rayon'}`
    })
    lines.push(`Drives des enseignes préférées : ${parts.join(' ; ')}`)
    lines.push(
      drives.nearest
        ? `Drive le plus proche toutes enseignes : ${describeAmenity(drives.nearest, drives.approximate)}`
        : `Drive le plus proche : aucun à moins de ${crowFlies(s.searchRadiusMeters)}`
    )
  } else {
    lines.push(`Drives : ${missing(drives)}`)
  }
  lines.push(one('Salle Fitness Park la plus proche', s.fitnessPark))
  return lines
}

/** Le bloc « Contexte » d'une fiche en quelques lignes. */
export function describeContext(context: ListingContext): string {
  return [
    `Contexte (données ouvertes) :`,
    ...(context.approximation.note
      ? [`  - ${context.approximation.note}`]
      : []),
    `  - ${describeTransit(context.transit)}`,
    `  - ${describeRentControl(context.rentControl)}`,
    `  - ${rentObservatoryLine(context.rentObservatory)}`,
    `  - DPE ${context.dpe.verified ? 'vérifié auprès de l’ADEME' : 'non vérifié'} : ${context.dpe.validity.messages.join(' ')}${context.dpe.search && !context.dpe.verified && context.dpe.search.candidates.length ? ` (${context.dpe.search.candidates.length} DPE candidat(s) à l'ADEME, à valider dans l'application)` : ''}`,
    `  - ${describeMarket(context.market)}`,
    `  - ${marketTrendLine(context.market.trend)}`,
    ...describeSurroundings(context.surroundings).map(line => `  - ${line}`),
  ].join('\n')
}

/** Le contexte de marché d'une adresse ou d'un point. */
export function describeMarketReport(report: MarketContextReport): string {
  const where =
    report.location.label ??
    (report.location.point
      ? report.location.point.coordinates.join(', ')
      : 'lieu inconnu')
  return [
    `Contexte de marché pour ${where}${report.location.commune ? ` (${report.location.commune})` : ''} :`,
    `  - ${describeMarket(report.market)}`,
    `  - ${marketTrendLine(report.market.trend)}`,
    `  - ${describeRentControl(report.rentControl)}`,
    `  - ${rentObservatoryLine(report.rentObservatory)}`,
    `  - ${describeTransit(report.transit)}`,
  ].join('\n')
}

/** Un critère en une ligne : périmètre, filtres, compteurs. */
export function describeCriteria(c: SearchCriteriaSummary): string {
  const f = c.filters
  const perimeter = c.perimeter
    ? c.perimeter.type === 'point_radius'
      ? `${PERIMETER_TYPE_LABELS.point_radius} ${c.perimeter.radiusMeters} m`
      : c.perimeter.type === 'isochrone'
        ? `isochrone ${c.perimeter.params.durationMinutes} min ${ISOCHRONE_MODE_LABELS[c.perimeter.params.mode].toLowerCase()}`
        : PERIMETER_TYPE_LABELS.polygon
    : 'sans périmètre'
  const filters = [
    f.priceMax !== null ? `≤ ${formatEuros(f.priceMax)}` : null,
    f.priceMin !== null ? `≥ ${formatEuros(f.priceMin)}` : null,
    f.surfaceMin !== null ? `≥ ${f.surfaceMin} m²` : null,
    f.roomsMin !== null ? `${f.roomsMin} pièce(s) ou plus` : null,
    f.dpeMax !== null ? `DPE ${f.dpeMax} au plus` : null,
    f.maxTramDistanceMeters !== null
      ? `tram à ${f.maxTramDistanceMeters} m au plus`
      : null,
    f.communes.length ? f.communes.join(', ') : null,
    f.verdicts.length
      ? f.verdicts.map(v => VERDICT_LABELS[v]).join(', ')
      : null,
    f.statuses.length
      ? f.statuses.map(st => LISTING_STATUS_LABELS[st]).join(', ')
      : null,
  ].filter(Boolean)
  const counts = c.fitCounts
  const margins = toleranceSummary({
    perimeterType: c.perimeterType,
    filters: c.filters,
    tolerance: c.tolerance,
  })
  return `« ${c.name} »${c.active ? '' : ' (archivé)'} : ${perimeter}${filters.length ? `, ${filters.join(', ')}` : ''} — ${c.listingCount} annonce(s) (${counts.in} dans les critères, ${counts.to_confirm} à confirmer, ${counts.margin} à la marge), ${counts.out} hors critères, ${c.newCount} nouvelle(s) pour vous${c.approximateCount ? `, ${c.approximateCount} à confirmer faute d’adresse` : ''} ; ${margins} [id ${c.id}, modifié ${c.updatedAt}]`
}

/** Un service open data en panne (isochrones) : refus lisible plutôt qu'erreur de transport. */
async function openDataAnswer(
  body: () => Promise<ReturnType<typeof dataResult>>
): Promise<ReturnType<typeof dataResult>> {
  try {
    return await body()
  } catch (error) {
    if (error instanceof ServiceUnavailableException) {
      return refusal(`Refusé : ${error.message}`)
    }
    throw error
  }
}

const pct = (value: number | null): string =>
  value === null ? '—' : formatPercent(value)
const eur = (value: number | null): string =>
  value === null ? '—' : formatEuros(value)

/** Une valeur d'écart selon son unité. */
function formatDeltaValue(
  unit: ScenarioDelta['unit'],
  value: number | null
): string {
  if (value === null) return '—'
  if (unit === 'fraction') return formatPercent(value)
  return unit === 'eur_month'
    ? `${formatEuros(value)}/mois`
    : formatEuros(value)
}

/** Un scénario comparé à la base, en quelques lignes. */
export function describeScenario(comparison: ScenarioComparison): string {
  const name = comparison.scenario.name
    ? ` « ${comparison.scenario.name} »`
    : ''
  // Sans prix ou sans loyer, l'effort est inconnu et le verdict aussi.
  const effort = comparison.deltas.find(d => d.key === 'effort')
  const verdictOf = (side: 'base' | 'result'): string => {
    const value = side === 'base' ? effort?.base : effort?.scenario
    return verdictLabel(value === null ? null : comparison[side].verdict)
  }
  const changed = comparison.deltas.filter(
    d => d.delta !== null && Math.abs(d.delta) > 1e-9
  )
  return [
    `Scénario${name} sur ${comparison.title} (non enregistré) : verdict ${verdictOf('base')} → ${verdictOf('result')}, location ${RENTAL_VERDICT_LABELS[comparison.base.rentalVerdict]} → ${RENTAL_VERDICT_LABELS[comparison.result.rentalVerdict]}.`,
    changed.length
      ? `Écarts :\n${changed
          .map(
            d =>
              `- ${d.label} : ${formatDeltaValue(d.unit, d.base)} → ${formatDeltaValue(d.unit, d.scenario)}${d.better === null ? '' : d.better ? ' (mieux)' : ' (moins bien)'}`
          )
          .join('\n')}`
      : 'Aucun indicateur ne change.',
    comparison.disclaimer,
  ].join('\n')
}

/** La projection : TRI, VAN, enrichissement, revente, régimes, avertissements. */
export function describeProjection(report: ProjectionReport): string {
  const s = report.summary
  const cg = report.sale.capitalGains
  return [
    `Projection de ${report.title} sur ${s.horizonYears} ans (${TAX_REGIME_LABELS[s.regime]}, mise en location le ${report.parameters.rentalStartDate}) : TRI avant impôt ${pct(s.irrBeforeTax)}, après impôt ${pct(s.irrAfterTax)} ; VAN après impôt ${eur(s.npvAfterTax)} au taux de ${formatPercent(s.discountRate)} ; enrichissement net ${eur(s.netWealthAfterTax)} après impôt (${eur(s.netWealthBeforeTax)} avant).`,
    s.firstRentalYear !== null
      ? `Première année entièrement louée (année ${s.firstRentalYear}) : cash-flow net d'impôt ${s.firstRentalYearMonthlyAfterTax === null ? '— (TMI à renseigner)' : `${formatEuros(s.firstRentalYearMonthlyAfterTax)}/mois`}.`
      : null,
    `Revente le ${report.sale.date} à ${formatEuros(report.sale.salePrice)} (frais ${formatEuros(report.sale.saleCosts)}, capital restant dû ${formatEuros(report.sale.remainingPrincipal)}) : ${cg.exempt ? 'plus-value exonérée (résidence principale)' : `plus-value brute ${formatEuros(cg.grossGain)}, impôt ${formatEuros(cg.total)}`} ; produit net ${formatEuros(report.sale.netProceeds)}.`,
    `Régimes comparés : ${report.regimes
      .map(
        r =>
          `${TAX_REGIME_LABELS[r.regime]}${r.eligible ? '' : ' (plafond dépassé)'} : impôt sur les loyers ${eur(r.totalRentalTax)}, enrichissement ${eur(r.netWealthAfterTax)}`
      )
      .join(
        ' ; '
      )}${report.bestRegime ? ` — le plus favorable : ${TAX_REGIME_LABELS[report.bestRegime]}` : ''}.`,
    report.warnings.length ? `À noter : ${report.warnings.join(' ')}` : null,
    report.disclaimer,
  ]
    .filter(Boolean)
    .join('\n')
}

/** La checklist : verdict, puis les points non conformes ou à vérifier, datés et sourcés. */
export function describeCompliance(report: ComplianceReport): string {
  const tag = {
    bad: 'bloquant',
    warn: 'attention',
    unknown: 'à vérifier',
    ok: 'ok',
  } as const
  const notable = report.items.filter(i => i.level !== 'ok')
  return [
    `Conformité de ${report.title} pour une mise en location le ${report.rentalStartDate} : ${RENTAL_VERDICT_LABELS[report.verdict]} (${report.counts.bad} bloquant(s), ${report.counts.warn} point(s) d'attention, ${report.counts.unknown} à vérifier, ${report.counts.ok} conforme(s)) ; règles du ${report.rules.asOf}.`,
    ...notable.map(
      i =>
        `- [${tag[i.level]}] ${COMPLIANCE_CATEGORY_LABELS[i.category]} — ${i.title} : ${i.message}${i.date ? ` (date : ${i.date})` : ''}${i.source ? ` [source : ${i.source.label}${i.source.url ? `, ${i.source.url}` : ''}]` : ''}`
    ),
    report.georisques?.status === 'ok'
      ? `Géorisques (${report.georisques.address ?? 'adresse'}, relevé ${report.georisques.fetchedAt?.slice(0, 10) ?? '—'}) : ${report.georisques.hazards.filter(h => h.present).length} aléa(s) recensé(s) dans la commune.`
      : `Géorisques : ${report.georisques?.message ?? 'non consulté'}`,
    report.disclaimer,
  ].join('\n')
}

/** Le loyer de marché d'après les comparables. */
export function describeRentMarket(market: RentMarketReport): string {
  const s = market.stats
  return [
    `Loyer de marché (${market.comparables.length} comparable(s), ${market.comparables.filter(c => c.included).length} retenu(s)) : ${s ? `médiane ${s.medianRentPerM2.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} €/m², quartiles ${s.p25RentPerM2.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} à ${s.p75RentPerM2.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} €/m²` : 'aucun comparable retenu'}${market.estimatedRent !== null ? `, loyer estimé ≈ ${formatEuros(market.estimatedRent)}/mois` : ''}.`,
    ...market.messages,
  ].join(' ')
}

/** Une ligne par visite : date, état, note, participants, compte rendu. */
export function describeVisits(
  visits: Visit[],
  names: ReadonlyMap<string, string>
): string {
  if (visits.length === 0) return 'Aucune visite enregistrée.'
  return visits
    .map(v => {
      const who = v.participantIds.map(id => names.get(id) ?? 'un membre')
      return [
        `- ${VISIT_STATUS_LABELS[v.status]} le ${new Date(v.visitedAt).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'long', timeStyle: 'short' })}`,
        v.rating > 0 ? `${v.rating}/5` : null,
        who.length ? `avec ${who.join(', ')}` : null,
        v.photoCount ? `${v.photoCount} photo(s) dans l'application` : null,
        v.report ? `compte rendu : ${v.report.slice(0, 300)}` : null,
        v.pros ? `+ ${v.pros.slice(0, 200)}` : null,
        v.cons ? `− ${v.cons.slice(0, 200)}` : null,
        `[id ${v.id}]`,
      ]
        .filter(Boolean)
        .join(' · ')
    })
    .join('\n')
}

/** Les membres de l'espace pour le MCP : identifiant court, nom, rôle ; sans e-mail. */
export function membersPayload(me: WorkspaceMe): {
  workspace: { id: string; name: string }
  members: {
    id: string
    handle: string
    displayName: string
    role: string
    connected: boolean
    you: boolean
  }[]
  formerMembers: { id: string; handle: string; displayName: string }[]
  pendingInvitations: number
} {
  const active = me.workspace.members.filter(m => m.status === 'active')
  return {
    workspace: { id: me.workspace.id, name: me.workspace.name },
    members: active.map(m => ({
      id: m.id,
      handle: m.handle,
      displayName: m.displayName,
      role: m.role,
      connected: m.authUserId !== null,
      you: m.id === me.me.id,
    })),
    formerMembers: me.workspace.members
      .filter(m => m.status === 'removed')
      .map(m => ({ id: m.id, handle: m.handle, displayName: m.displayName })),
    pendingInvitations: me.workspace.invitations.filter(
      i => i.state === 'pending'
    ).length,
  }
}

/** Une ligne par membre actif, puis les anciens membres et les invitations en attente. */
export function describeMembers(me: WorkspaceMe): string {
  const data = membersPayload(me)
  return [
    `Espace « ${data.workspace.name} » : ${data.members.length} membre(s).`,
    ...data.members.map(
      m =>
        `- ${m.displayName} (« ${m.handle} », ${MEMBER_ROLE_LABELS[m.role as keyof typeof MEMBER_ROLE_LABELS].toLowerCase()}${m.connected ? '' : ', pas encore connecté'})${m.you ? ' — membre connecté' : ''}`
    ),
    data.formerMembers.length
      ? `Anciens membres (historique conservé) : ${data.formerMembers.map(m => m.displayName).join(', ')}.`
      : null,
    data.pendingInvitations
      ? `Invitations en attente : ${data.pendingInvitations} (gérées dans l'application, page Espace).`
      : null,
  ]
    .filter(Boolean)
    .join('\n')
}

/** Le rapport « ce qui a changé » : comptes par sorte, puis une ligne par nouveauté. */
export function describeWhatsNew(report: WhatsNewReport): string {
  if (report.total === 0) {
    return `Rien de nouveau depuis le ${new Date(report.since).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'long', timeStyle: 'short' })}.`
  }
  const counts = Object.entries(report.counts)
    .filter(([, n]) => n > 0)
    .map(
      ([kind, n]) =>
        `${WHATS_NEW_KIND_LABELS[kind as keyof typeof WHATS_NEW_KIND_LABELS]} : ${n}`
    )
    .join(', ')
  return [
    `Depuis le ${new Date(report.since).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'long', timeStyle: 'short' })} : ${report.total} nouveauté(s) (${counts}).`,
    ...report.items.map(
      i => `- ${i.listingTitle} — ${i.summary} [id ${i.listingId}]`
    ),
  ].join('\n')
}

/** Le schéma JSON d'une annonce à créer, descriptions comprises (ressource `apart://schema/listing`). */
export function listingJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(ListingCreateSchema, {
    io: 'input',
    unrepresentable: 'any',
  }) as Record<string, unknown>
}

/** Le glossaire des indicateurs en Markdown (ressource `apart://glossaire`). */
export function glossaryMarkdown(): string {
  return [
    '# Glossaire des indicateurs',
    '',
    "Définitions du modèle de calcul d'apart-localizer. Les taux sont des fractions dans les données (0,055 = 5,5 %), les montants en euros.",
    '',
    ...INDICATOR_GLOSSARY.map(e => `## ${e.term}\n\n${e.definition}\n`),
  ].join('\n')
}

/**
 * Déclare les outils du lot 1 sur un serveur MCP, pour un membre donné. Les
 * schémas d'entrée viennent de `contracts` ; les calculs de `domain` à
 * travers les services ; chaque écriture est journalisée avec le canal `mcp`.
 * Aucun outil de suppression.
 */
/** Les filtres vraiment demandés, sans les valeurs par défaut vides. */
function given(filters: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(filters).filter(
      ([, value]) =>
        value !== undefined &&
        value !== null &&
        !(Array.isArray(value) && value.length === 0)
    )
  )
}

export function registerTools(server: McpServer, ctx: McpToolContext): void {
  server.registerTool(
    'list_listings',
    toolConfig('list_listings', McpListListingsInputSchema),
    async filters =>
      answer(async () => {
        const page = await ctx.listings.list(ctx.member, filters)
        const lines = shown(page.items).map(
          item =>
            `- ${describeListing(item)} · ${describeCheckState(item)} [id ${item.listing.id}]`
        )
        const summary =
          `${page.total} annonce(s), page ${page.page}/${Math.max(page.pageCount, 1)}\n${describeListFit(shown(page.fit))}` +
          (lines.length ? `\n${lines.join('\n')}` : '')
        return dataResult(
          summary,
          { ...page, items: page.items.map(compactListing) },
          page.page < page.pageCount
            ? [
                step(`Page suivante (${page.page + 1}/${page.pageCount}).`, {
                  tool: 'list_listings',
                  arguments: { ...given(filters), page: page.page + 1 },
                  when: 'il faut les autres annonces',
                }),
              ]
            : []
        )
      })
  )

  server.registerTool(
    'get_listing',
    toolConfig('get_listing', McpGetListingInputSchema),
    async ({ listingId }) =>
      answer(async () => {
        const item = await ctx.listings.get(ctx.member, listingId)
        const context = await ctx.enrichment.context(ctx.member, listingId)
        const safe = shown(item)
        const checks = safe.evaluation.rental.checks
          .map(c => `  - [${c.level}] ${c.message}`)
          .join('\n')
        return dataResult(
          `${describeListing(safe)}\n${describeLinksAndSeller(safe)}\n${[
            describeSellersAndMerges(safe),
            // Lot 32 : ce que la page donnerait et que la fiche n'a pas.
            describeReadingGaps(readingGaps(item.listing)),
          ]
            .filter(Boolean)
            .map(text => `${text}\n`)
            .join(
              ''
            )}${describeFitDetail(safe)}\n${describeOpinions(safe)}\n${describePlacement(safe)}\nContrôles de louabilité :\n${checks}\n${describeContext(shown(context))}`,
          { ...listingDetail(item), context },
          validateSteps(item.listing)
        )
      })
  )

  server.registerTool(
    'get_assumptions',
    toolConfig('get_assumptions', undefined),
    async () =>
      answer(async () => {
        const version = await ctx.assumptions.current(ctx.member.workspaceId)
        const v = version.values
        return dataResult(
          `Hypothèses « ${externalText(version.label ?? 'sans libellé')} » : apport ${formatEuros(v.downPayment)}, taux ${formatPercent(v.interestRate)}, ${v.durationYears} ans, seuil brut ${formatPercent(v.grossYieldThreshold)}, effort max ${formatEuros(v.maxMonthlyEffort)}/mois`,
          version
        )
      })
  )

  server.registerTool(
    'evaluate_listing',
    toolConfig('evaluate_listing', McpEvaluateListingInputSchema),
    async request =>
      answer(async () => {
        const result = await ctx.listings.evaluate(ctx.member, request)
        return dataResult(
          `Évaluation (non enregistrée) : ${describeEvaluation(shown(result.evaluation))}`,
          result
        )
      })
  )

  server.registerTool(
    'extract_listing',
    toolConfig('extract_listing', McpExtractListingInputSchema),
    async request =>
      answer(async () => {
        const result = await ctx.extraction.extract(
          ctx.member,
          request,
          CHANNEL
        )
        const l = shown(result.listing)
        const summary = [
          `Fiche extraite (non enregistrée) : ${l.title}, ${formatEuros(l.price)}, ${l.surface ? `${l.surface} m²` : 'surface inconnue'}, ${l.location.commune ?? 'commune inconnue'}${result.geocoded ? ', adresse géocodée' : ''}.`,
          describeMissing(shown(result.missingFields)),
          describeDuplicates(shown(result.duplicates)),
          result.warnings.length
            ? `Remarques : ${shown(result.warnings).join(' ')}`
            : null,
          `Coût : ${result.usage.model}, ${result.usage.inputTokens} jetons en entrée, ${result.usage.outputTokens} en sortie${result.usage.estimatedCostUsd !== null ? `, ≈ ${result.usage.estimatedCostUsd} $` : ''}.`,
        ]
          .filter(Boolean)
          .join('\n')
        return dataResult(summary, result)
      })
  )

  server.registerTool(
    'find_duplicates',
    toolConfig('find_duplicates', McpFindDuplicatesInputSchema),
    async ({ pending, skip, ...probe }) =>
      answer(async () => {
        if (pending) {
          const { total, questions } = await ctx.lookup.pendingDuplicates(
            ctx.member,
            PENDING_QUESTIONS_MAX,
            skip
          )
          return dataResult(
            describePendingDuplicates(total, shown(questions), skip.length),
            { total, questions },
            duplicateQuestionSteps(questions, skip)
          )
        }
        const duplicates = await ctx.duplicates.find(ctx.member, probe)
        const same = duplicates.find(d => d.certain)
        return dataResult(
          describeDuplicates(shown(duplicates)),
          { duplicates },
          same
            ? (
                await ctx.worklist.list(ctx.member, {
                  listingIds: [same.listingId],
                  retryBlocked: true,
                })
              ).items.flatMap(item => {
                const link = item.links.find(l => l.open)
                return link ? readLinkSteps(item, link) : []
              })
            : []
        )
      })
  )

  server.registerTool(
    'create_listing',
    toolConfig('create_listing', McpCreateListingInputSchema),
    async ({ listing, provenance }) =>
      answer(async () => {
        const denied = writeRefusal(ctx.scopes)
        if (denied) return denied
        const { input, ignoreDuplicates } = splitListingCreate(listing)
        // ADR 0040 : la même règle que le service, pour le dire à Claude.
        const ignored = unsupportedEstimates(
          input,
          input.fieldSources,
          provenance
        )
        const item = await ctx.listings.create(ctx.member, input, {
          channel: CHANNEL,
          provenance,
          ignoreDuplicates,
          // Lot 30 : un doublon probable devient une question dans l'application.
          askDuplicates: true,
          connector: true,
        })
        const lines = [
          `Annonce créée : ${describeListing(shown(item))} [id ${item.listing.id}]`,
          describeIgnoredStatus(input.status),
          describeCriteriaChanges(shown(item.criteriaChanges)),
          describeDuplicates(shown(item.duplicates)),
          describeDuplicateQuestions(shown(item)),
          describeUnsupportedEstimates(shown(ignored)),
          // Lot 32 : ce qui n'a pas été relevé sur la page.
          describeReadingGaps(readingGaps(item.listing)),
          item.createdTasks.length
            ? `Tâches créées pour les champs manquants : ${shown(
                item.createdTasks
              )
                .map(t => t.label)
                .join(' ; ')}.`
            : null,
        ].filter(Boolean)
        return dataResult(
          lines.join('\n'),
          {
            ...writtenListing(item),
            duplicates: item.duplicates,
            createdTasks: item.createdTasks,
          },
          [
            ...(readingGaps(item.listing).length
              ? [
                  step('Complète la fiche.', {
                    tool: 'update_listing',
                    arguments: {
                      listingId: item.listing.id,
                      expectedUpdatedAt: item.listing.updatedAt,
                    },
                    complete: ['patch'],
                    when: 'la page affiche un champ « non relevé »',
                  }),
                ]
              : []),
            step(
              'Dis au membre ce qui est enregistré, ce qui manque et les doublons probables. Rien d’autre à appeler.'
            ),
          ]
        )
      })
  )

  server.registerTool(
    'update_listing',
    toolConfig('update_listing', McpUpdateListingInputSchema),
    async ({
      listingId,
      patch,
      expectedUpdatedAt,
      expectedPrice,
      provenance,
    }) =>
      answer(async () => {
        const denied = writeRefusal(ctx.scopes)
        if (denied) return denied
        const guards = {
          ...(expectedUpdatedAt !== undefined ? { expectedUpdatedAt } : {}),
          ...(expectedPrice !== undefined ? { expectedPrice } : {}),
        }
        const item = await ctx.listings.update(
          ctx.member,
          listingId,
          patch,
          guards,
          {
            channel: CHANNEL,
            provenance,
            connector: true,
          }
        )
        // ADR 0040 : la même règle que le service, pour le dire à Claude.
        const ignored = unsupportedEstimates(
          patch,
          patch.fieldSources,
          provenance
        )
        const written = Object.keys(patch).filter(
          key => !(ignored as string[]).includes(key)
        )
        return dataResult(
          [
            `Annonce modifiée (${written.join(', ')}) : ${describeListing(shown(item))}`,
            describeUnsupportedEstimates(shown(ignored)),
            describeReadingGaps(readingGaps(item.listing)),
            describeCriteriaChanges(shown(item.criteriaChanges)),
          ]
            .filter(Boolean)
            .join('\n'),
          writtenListing(item),
          listingWrittenSteps()
        )
      })
  )

  server.registerTool(
    'set_listing_status',
    toolConfig('set_listing_status', McpSetListingStatusInputSchema),
    async ({ listingId, status, reason, expectedStatus, confirmedInChat }) =>
      answer(async () => {
        const denied = writeRefusal(ctx.scopes)
        if (denied) return denied
        // Lot 38 : l'étape d'une annonce est une décision du membre, toujours.
        if (!confirmedInChat) {
          return refusal(
            'Refusé : changer le statut d’une annonce demande l’accord du membre. Demande-lui, attends sa réponse, puis rappelle set_listing_status avec confirmedInChat: true. Rien n’a été modifié.'
          )
        }
        const { item, proposal, outcome, message } =
          await ctx.decisions.changeStatus(
            ctx.member,
            listingId,
            { status, reason, ...(expectedStatus ? { expectedStatus } : {}) },
            CHANNEL
          )
        // Lot 21 : une décision à deux devient une proposition en son nom.
        if (outcome === 'proposed') {
          return dataResult(
            `${composedText(message)} — ${describeListing(shown(item))}`,
            {
              ...writtenListing(item),
              proposal,
            }
          )
        }
        return dataResult(
          [
            `Statut : ${LISTING_STATUS_LABELS[item.listing.status]}${reason ? ` (${externalText(reason)})` : ''} — ${describeListing(shown(item))}`,
            describeCriteriaChanges(shown(item.criteriaChanges)),
          ]
            .filter(Boolean)
            .join('\n'),
          writtenListing(item)
        )
      })
  )

  server.registerTool(
    'add_opinion',
    toolConfig('add_opinion', McpAddOpinionInputSchema),
    async input =>
      answer(async () => {
        const denied = writeRefusal(ctx.scopes)
        if (denied) return denied
        return addOpinion(ctx, input)
      })
  )

  server.registerTool(
    'add_task',
    toolConfig('add_task', McpAddTaskInputSchema),
    async ({ listingId, label, assigneeHandle }) =>
      answer(async () => {
        const denied = writeRefusal(ctx.scopes)
        if (denied) return denied
        let assigneeId: string | null = null
        if (assigneeHandle) {
          const members = await ctx.workspace.members(ctx.member.workspaceId)
          const assignee = members.find(
            m => m.handle.toLowerCase() === assigneeHandle.toLowerCase()
          )
          if (!assignee) {
            return refusal(
              `Refusé : aucun membre « ${assigneeHandle} » dans l'espace (membres : ${members.map(m => m.handle).join(', ')}).`
            )
          }
          assigneeId = assignee.id
        }
        const task = await ctx.tasks.create(
          ctx.member,
          listingId,
          { label, assigneeId, origin: 'manual', field: null, details: null },
          CHANNEL
        )
        return dataResult(
          `Tâche ajoutée : ${externalText(task.label)} [id ${task.id}]`,
          {
            task,
          }
        )
      })
  )

  server.registerTool(
    'complete_task',
    toolConfig('complete_task', McpCompleteTaskInputSchema),
    async ({ listingId, taskId, done }) =>
      answer(async () => {
        const denied = writeRefusal(ctx.scopes)
        if (denied) return denied
        const task = await ctx.tasks.update(
          ctx.member,
          listingId,
          taskId,
          { done },
          CHANNEL
        )
        return dataResult(
          `Tâche ${done ? 'cochée' : 'décochée'} : ${externalText(task.label)}`,
          { task }
        )
      })
  )

  server.registerTool(
    'get_target_price',
    toolConfig('get_target_price', McpGetTargetPriceInputSchema),
    async ({ listingId, listing, assumptions, sensitivity }) =>
      answer(async () => {
        const report = listingId
          ? await ctx.targetPrice.report(ctx.member, listingId, {
              ...(sensitivity ? { sensitivity } : {}),
              ...(assumptions ? { scenario: assumptions } : {}),
            })
          : await ctx.targetPrice.reportForHypothetical(
              ctx.member,
              listing as NonNullable<typeof listing>,
              assumptions,
              sensitivity
            )
        return dataResult(describeTargetPrice(shown(report)), report)
      })
  )

  server.registerTool(
    'compare_listings',
    toolConfig('compare_listings', McpCompareListingsInputSchema),
    async ({ listingIds }) =>
      answer(async () => {
        const result = await ctx.targetPrice.compare(ctx.member, listingIds)
        return dataResult(describeCompare(shown(result)), result)
      })
  )

  server.registerTool(
    'record_price_change',
    toolConfig('record_price_change', McpRecordPriceChangeInputSchema),
    async ({ listingId, newPrice, occurredAt, source, expectedPrice }) =>
      answer(async () => {
        const denied = writeRefusal(ctx.scopes)
        if (denied) return denied
        const item = await ctx.listings.recordPriceChange(
          ctx.member,
          listingId,
          {
            newPrice,
            source,
            ...(occurredAt ? { occurredAt } : {}),
            ...(expectedPrice !== undefined ? { expectedPrice } : {}),
          },
          CHANNEL
        )
        const previous = item.priceEvents[0]?.oldPrice ?? null
        const delta =
          previous !== null && previous > 0
            ? ` (${newPrice < previous ? '−' : '+'}${formatEuros(Math.abs(newPrice - previous))}, ${formatPercent(Math.abs(newPrice - previous) / previous)})`
            : ''
        return dataResult(
          [
            `Prix ${previous !== null ? `${formatEuros(previous)} → ` : ''}${formatEuros(newPrice)}${delta} enregistré · ${describeListing(shown(item))}`,
            describeCriteriaChanges(shown(item.criteriaChanges)),
          ]
            .filter(Boolean)
            .join('\n'),
          writtenListing(item)
        )
      })
  )

  server.registerTool(
    'record_offer',
    toolConfig('record_offer', McpRecordOfferInputSchema),
    async ({
      listingId,
      offerId,
      amount,
      madeAt,
      channel,
      response,
      counterAmount,
      notes,
      expectedResponse,
    }) =>
      answer(async () => {
        const denied = writeRefusal(ctx.scopes)
        if (denied) return denied
        let result: OfferWriteResult
        if (offerId) {
          if (amount !== undefined) {
            return refusal(
              "Refusé : le montant d'une offre existante ne se modifie pas ; enregistre une nouvelle offre (sans offerId)."
            )
          }
          result = await ctx.offers.update(
            ctx.member,
            listingId,
            offerId,
            OfferUpdateSchema.parse({
              response,
              counterAmount,
              notes,
              expectedResponse,
            }),
            CHANNEL
          )
        } else {
          result = await ctx.offers.create(
            ctx.member,
            listingId,
            OfferInputSchema.parse({
              amount,
              madeAt,
              channel,
              response,
              counterAmount,
              notes,
            }),
            CHANNEL
          )
        }
        return dataResult(
          `${offerId ? 'Réponse enregistrée' : 'Offre enregistrée'} · ${describeOffer(shown(result))}`,
          result
        )
      })
  )

  server.registerTool(
    'set_assumptions',
    toolConfig('set_assumptions', McpSetAssumptionsInputSchema),
    async ({ values, label, expectedVersion }) =>
      answer(async () => {
        const denied = writeRefusal(ctx.scopes)
        if (denied) return denied
        const changed = Object.entries(values)
          .filter(([, value]) => value !== undefined)
          .map(([key]) => key)
        if (changed.length === 0) {
          return refusal(
            'Refusé : aucun champ à modifier dans `values` (exemples : interestRate, downPayment, grossYieldThreshold, notaryMode).'
          )
        }
        const current = await ctx.assumptions.current(ctx.member.workspaceId)
        const merged = AssumptionsSchema.parse(
          mergeAssumptions(current.values, values)
        )
        const result = await ctx.assumptions.update(
          ctx.member,
          {
            values: merged,
            ...(label !== undefined ? { label } : {}),
            ...(expectedVersion !== undefined ? { expectedVersion } : {}),
          },
          CHANNEL
        )
        return dataResult(
          [
            `Hypothèses enregistrées (version ${result.id}${result.label ? `, « ${externalText(result.label)} »` : ''}) : ${changed.join(', ')}.`,
            describeImpact(shown(result.impact)),
            describeFitRefresh(shown(result.criteriaFit)),
          ]
            .filter(Boolean)
            .join('\n'),
          result
        )
      })
  )
  server.registerTool(
    'list_search_criteria',
    toolConfig('list_search_criteria', McpListSearchCriteriaInputSchema),
    async ({ includeArchived }) =>
      answer(async () => {
        const criteria = await ctx.criteria.list(ctx.member, {
          includeArchived,
        })
        const summary = criteria.length
          ? `${criteria.length} critère(s) :\n${shown(criteria)
              .map(c => `- ${describeCriteria(c)}`)
              .join('\n')}`
          : 'Aucun critère de recherche enregistré.'
        return dataResult(summary, { criteria })
      })
  )

  server.registerTool(
    'get_market_context',
    toolConfig('get_market_context', McpGetMarketContextInputSchema),
    async request =>
      answer(async () => {
        const report = await ctx.enrichment.marketReport(ctx.member, request)
        return dataResult(describeMarketReport(shown(report)), report)
      })
  )

  server.registerTool(
    'create_search_criteria',
    toolConfig('create_search_criteria', McpCreateSearchCriteriaInputSchema),
    async input =>
      answer(() =>
        openDataAnswer(async () => {
          const denied = writeRefusal(ctx.scopes)
          if (denied) return denied
          const created = await ctx.criteria.create(ctx.member, input, CHANNEL)
          return dataResult(
            [
              `Critère créé : ${describeCriteria(shown(created))}`,
              describeFitRefresh(shown(created.fitChanges)),
            ]
              .filter(Boolean)
              .join('\n'),
            { criteria: created }
          )
        })
      )
  )

  server.registerTool(
    'update_search_criteria',
    toolConfig('update_search_criteria', McpUpdateSearchCriteriaInputSchema),
    async ({ criteriaId, ...patch }) =>
      answer(() =>
        openDataAnswer(async () => {
          const denied = writeRefusal(ctx.scopes)
          if (denied) return denied
          const updated = await ctx.criteria.update(
            ctx.member,
            criteriaId,
            patch,
            CHANNEL
          )
          return dataResult(
            [
              `Critère modifié : ${describeCriteria(shown(updated))}`,
              describeFitRefresh(shown(updated.fitChanges)),
            ]
              .filter(Boolean)
              .join('\n'),
            { criteria: updated }
          )
        })
      )
  )

  server.registerTool(
    'evaluate_scenario',
    toolConfig('evaluate_scenario', McpEvaluateScenarioInputSchema),
    async ({ listingId, scenarioId, overrides, saveAs }) =>
      answer(async () => {
        let savedId: string | undefined
        let savedLine: string | null = null
        if (saveAs) {
          const denied = writeRefusal(ctx.scopes)
          if (denied) return denied
          const saved = await ctx.scenarios.create(
            ctx.member,
            {
              name: saveAs.name,
              listingId: saveAs.scope === 'workspace' ? null : listingId,
              overrides: overrides ?? {},
              notes: saveAs.notes ?? null,
            },
            CHANNEL
          )
          savedId = saved.id
          savedLine = `Scénario « ${externalText(saved.name)} » enregistré${saved.listingId ? '' : ' pour tout l’espace'} [id ${saved.id}].`
        }
        const comparison = await ctx.scenarios.evaluate(ctx.member, listingId, {
          ...(savedId
            ? { scenarioId: savedId }
            : scenarioId
              ? { scenarioId }
              : {}),
          ...(savedId ? {} : overrides ? { overrides } : {}),
        })
        return dataResult(
          [savedLine, describeScenario(shown(comparison))]
            .filter(Boolean)
            .join('\n'),
          { ...comparison, savedScenarioId: savedId ?? null }
        )
      })
  )

  server.registerTool(
    'get_projection',
    toolConfig('get_projection', McpGetProjectionInputSchema),
    async ({ listingId, horizonYears, regime, assumptions }) =>
      answer(async () => {
        const report = await ctx.study.projection(ctx.member, listingId, {
          ...(horizonYears !== undefined ? { horizonYears } : {}),
          ...(regime ? { regime } : {}),
          ...(assumptions ? { assumptions } : {}),
        })
        return dataResult(describeProjection(shown(report)), report)
      })
  )

  server.registerTool(
    'get_compliance',
    toolConfig('get_compliance', McpGetComplianceInputSchema),
    async ({ listingId }) =>
      answer(async () => {
        const report = await ctx.compliance.compliance(ctx.member, listingId)
        return dataResult(describeCompliance(shown(report)), report)
      })
  )

  server.registerTool(
    'add_rent_comparable',
    toolConfig('add_rent_comparable', McpAddRentComparableInputSchema),
    async ({ listingId, ...input }) =>
      answer(async () => {
        const denied = writeRefusal(ctx.scopes)
        if (denied) return denied
        const result = await ctx.comparables.create(
          ctx.member,
          listingId,
          input,
          CHANNEL
        )
        return dataResult(
          `Comparable ajouté : ${formatEuros(result.comparable.rent)}/mois pour ${result.comparable.surface} m²${result.comparable.furnished ? ', meublé' : ''} [id ${result.comparable.id}].\n${describeRentMarket(shown(result.market))}`,
          result
        )
      })
  )

  server.registerTool(
    'add_visit',
    toolConfig('add_visit', McpAddVisitInputSchema),
    async ({ listingId, participantHandles, ...input }) =>
      answer(async () => {
        const denied = writeRefusal(ctx.scopes)
        if (denied) return denied
        const members = await ctx.workspace.members(ctx.member.workspaceId)
        const participantIds: string[] = []
        for (const handle of participantHandles) {
          const found = members.find(
            m => m.handle.toLowerCase() === handle.toLowerCase()
          )
          if (!found) {
            return refusal(
              `Refusé : aucun membre « ${handle} » dans l'espace (membres : ${members.map(m => m.handle).join(', ')}).`
            )
          }
          participantIds.push(found.id)
        }
        const result = await ctx.visits.create(
          ctx.member,
          listingId,
          { ...input, participantIds },
          CHANNEL
        )
        const names = new Map(members.map(m => [m.id, m.displayName]))
        return dataResult(
          [
            `Visite enregistrée :\n${describeVisits(shown([result.visit]), shown(names))}`,
            result.createdTask
              ? `Tâche ajoutée : ${externalText(result.createdTask.label)} [id ${result.createdTask.id}]`
              : null,
            result.suggestedStatus
              ? `Statut proposé : « ${LISTING_STATUS_LABELS[result.suggestedStatus]} » (actuel : « ${LISTING_STATUS_LABELS[result.currentStatus]} ») ; demande au membre, puis set_listing_status avec confirmedInChat: true.`
              : null,
          ]
            .filter(Boolean)
            .join('\n'),
          result
        )
      })
  )

  server.registerTool(
    'list_visits',
    toolConfig('list_visits', McpListVisitsInputSchema),
    async ({ listingId }) =>
      answer(async () => {
        const [visits, members] = await Promise.all([
          ctx.visits.list(ctx.member, listingId, { photos: false }),
          ctx.workspace.roster(ctx.member.workspaceId),
        ])
        const names = new Map(members.map(m => [m.id, m.displayName]))
        return dataResult(describeVisits(shown(visits), shown(names)), {
          visits,
        })
      })
  )

  server.registerTool(
    'whats_new',
    toolConfig('whats_new', McpWhatsNewInputSchema),
    async query =>
      answer(async () => {
        const report = await ctx.whatsNew.report(ctx.member, query)
        return dataResult(describeWhatsNew(shown(report)), report)
      })
  )

  server.registerTool(
    'list_members',
    toolConfig('list_members', McpListMembersInputSchema),
    async () =>
      answer(async () => {
        const me = await ctx.workspace.me(ctx.member)
        return dataResult(describeMembers(shown(me)), membersPayload(me))
      })
  )
}

/**
 * Les ressources du connecteur : le schéma JSON d'une annonce (ce que
 * create_listing accepte, descriptions et unités comprises) et le glossaire
 * des indicateurs. Lecture seule, sans accès à la base.
 */
export function registerResources(server: McpServer): void {
  server.registerResource(
    'listing_schema',
    'apart://schema/listing',
    {
      title: "Schéma d'une annonce",
      description:
        "Schéma JSON de la fiche d'annonce normalisée acceptée par create_listing : champs, unités, énumérations et descriptions en français.",
      mimeType: 'application/schema+json',
    },
    uri => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/schema+json',
          text: JSON.stringify(listingJsonSchema(), null, 2),
        },
      ],
    })
  )
  server.registerResource(
    'glossary',
    'apart://glossaire',
    {
      title: 'Glossaire des indicateurs',
      description:
        'Définitions : deux bases de calcul (sur le prix, tout compris), coût tout compris, frais de notaire, mensualité, rendements brut et net, effort, repère 220 × loyer, verdict, prix cible, critère liant, décote et ses classes, offre suggérée, louabilité, provenance, coût d’occupation, scénario, régimes fiscaux, cash-flow net d’impôt, TRI, VAN, enrichissement net, plus-value, loyer de marché, checklist réglementaire.',
      mimeType: 'text/markdown',
    },
    uri => ({
      contents: [
        { uri: uri.href, mimeType: 'text/markdown', text: glossaryMarkdown() },
      ],
    })
  )
}

/**
 * Le prompt « analyser cette annonce » : guide Claude de la lecture de la
 * page à la création, en passant par extract_listing, la présentation de la
 * fiche au membre et sa confirmation explicite avant toute écriture.
 */
export function registerPrompts(server: McpServer): void {
  server.registerPrompt(
    'analyze_listing',
    {
      title: MCP_PROMPT_TITLES.analyze_listing,
      description:
        "À partir du texte d'une page d'annonce (et de captures jointes), extrait la fiche normalisée par l'IA, montre provenance, confiance, champs manquants et doublons, demande confirmation, puis crée l'annonce et l'évalue.",
      argsSchema: McpAnalyzeListingPromptArgsSchema.shape,
    },
    ({ pageText, url, notes }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: analyzeListingPrompt({ pageText, url, notes }),
          },
        },
      ],
    })
  )
}

/** Le texte du prompt, pur, pour les tests. */
export function analyzeListingPrompt(args: {
  pageText: string
  url?: string | undefined
  notes?: string | undefined
}): string {
  return [
    'Analyse cette annonce immobilière pour l’espace apart-localizer, dans cet ordre :',
    '',
    ...(args.url
      ? [
          `1. Appelle lookup_listing_url avec \`${args.url}\`. Si l’annonce est déjà connue, suis sa réponse et ne crée rien.`,
        ]
      : ['1. Aucune adresse n’est donnée : passe à la suite.']),
    `2. Appelle extract_listing avec le texte ci-dessous dans \`text\`${args.url ? `, l’adresse dans \`url\`` : ''} et les captures jointes dans \`images\` (base64). N’invente aucune valeur : c’est le modèle du serveur qui lit.`,
    '3. Présente la fiche au membre : prix, surface, pièces, étage, DPE, charges, taxe foncière, adresse, travaux, vendeur et référence ; pour chaque valeur sa confiance et son extrait ; les champs manquants ou douteux ; les doublons probables avec leur motif.',
    '4. Doublon `certain` (même lien, ou même agence et même référence) : ne crée rien, propose d’ajouter ce lien à la fiche avec add_listing_link. Doublon probable : demande au membre. C’est le même bien : complète la fiche existante (add_listing_link ; une autre agence passe d’abord par add_listing_seller, après son accord). C’en est un autre : `ignoreDuplicates: true`. Il ne sait pas : crée-la, l’application lui posera la question. S’il pense l’avoir déjà vue sans doublon trouvé : find_similar_listings.',
    '5. Attends sa confirmation explicite avant d’écrire ; un champ qu’il corrige porte la provenance « user » dans `fieldSources`.',
    '6. Appelle create_listing avec `listing` = la fiche rendue (corrections, `fieldSources` et `sourceText` conservés) et `provenance: "ai"`, puis suis sa réponse. Rapporte les indicateurs (coût tout compris, mensualité, rendement brut, effort, verdict), la louabilité et ce qui manque.',
    '',
    args.notes ? `Consignes du membre : ${args.notes}\n` : null,
    '<annonce_source>',
    args.pageText,
    '</annonce_source>',
  ]
    .filter(line => line !== null)
    .join('\n')
}
