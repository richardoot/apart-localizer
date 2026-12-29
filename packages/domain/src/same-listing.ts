import { CERTAIN_DUPLICATE_REASONS, DUPLICATE_SCORES } from '@apart/contracts'
import type {
  DuplicateCandidate,
  DuplicateReason,
  ListingStatus,
} from '@apart/contracts'
import { duplicateEvidence, hasProof } from './duplicate-evidence.js'
import type { DuplicateEvidence, DuplicateFact } from './duplicate-evidence.js'
import { rowLinkKeys } from './duplicate-facts.js'
import type { DuplicateRow, ProbeFacts } from './duplicate-facts.js'

/**
 * Reconnaître le même bien (lots 2, 18 et 35 ; ADR 0028, 0041, 0053). Un seul
 * jugement, partagé par la création, l'exploration, « Déjà vue », la fusion
 * et le connecteur :
 *
 * 1. **certain** : même lien, ou même agence identifiée et même référence sans
 *    rien qui se contredise. Rien d'autre ne l'est, c'est lui qui rattache
 *    d'office ; avec un doute, la référence reste une question ;
 * 2. sinon chaque fait connu des deux côtés pèse, pour ou contre, selon ce
 *    qu'il distingue (`duplicate-evidence.ts`), et la somme donne la note ;
 * 3. une contradiction forte (deux étages ou deux pièces d'écart, deux lieux
 *    éloignés…) écarte le doublon ; seule contre une preuve (photos communes,
 *    même texte chez deux agences, même DPE), elle le ramène à un signal,
 *    sous le seuil de la question.
 *
 * Pur : distances et écarts entre les lieux viennent du module geo.
 */

/** La somme des poids qui vaut une note de 0,5, et la pente autour. */
const EVEN_POINTS = 2.4
const POINTS_SLOPE = 1.3
/** Un doublon probable n'est jamais certain. */
const PROBABLE_MAX = 0.97
/** Avec une contradiction forte contre une preuve : un signal, pas une question. */
const CONTESTED_MAX = 0.69
/** Avec une contradiction forte sans preuve : jamais un doublon. */
const CONTRADICTED_MAX = 0.45

const round2 = (value: number): number => Math.round(value * 100) / 100

/** Les motifs, les contradictions et les différences d'une annonce face à la sonde. */
export interface DuplicateAssessment {
  reasons: DuplicateReason[]
  /** Les faits qui disent que ce n'est pas le même bien. */
  contradictions: string[]
  /** Ce qui diffère encore (petites différences, contradictions d'un doublon retenu). */
  differences: string[]
  /** Lot 35 : la vraisemblance, de 0 à 1, même sous le seuil. */
  score: number
  certain: boolean
  /** Lot 35 : chaque fait comparé et son poids, du plus fort au plus faible. */
  facts: DuplicateFact[]
}

/** La note de 0 à 1 d'une somme de poids. */
export function duplicateScore(evidence: DuplicateEvidence): number {
  if (evidence.facts.length === 0) return 0
  const points = evidence.facts.reduce((sum, fact) => sum + fact.points, 0)
  const raw = 1 / (1 + Math.exp((EVEN_POINTS - points) / POINTS_SLOPE))
  const strong = evidence.facts.filter(fact => fact.strong).length
  const cap =
    strong === 0
      ? PROBABLE_MAX
      : strong === 1 && hasProof(evidence)
        ? CONTESTED_MAX
        : CONTRADICTED_MAX
  return round2(Math.min(raw, cap))
}

/**
 * Le jugement complet d'une paire. `reasons` n'est rempli que pour un doublon
 * certain ou probable (à partir de `DUPLICATE_SCORES.minimum`), et chaque
 * motif probable porte la note de la paire : c'est l'ensemble qui convainc.
 */
export function assessDuplicate(
  probe: ProbeFacts,
  row: DuplicateRow,
  distanceMeters: number | undefined,
  zoneGapMeters?: number
): DuplicateAssessment {
  const evidence = duplicateEvidence(probe, row, distanceMeters, zoneGapMeters)
  const certain = isCertainMatch(evidence.reasons)
  const doubted = evidence.reasons.some(
    r => r.kind === 'same_reference_to_confirm'
  )
  // Une référence partagée malgré un doute se demande toujours au membre.
  const score = certain
    ? 1
    : Math.max(duplicateScore(evidence), doubted ? DUPLICATE_SCORES.minimum : 0)
  const facts = [...evidence.facts].sort(
    (a, b) => Math.abs(b.points) - Math.abs(a.points)
  )
  const contradictions = evidence.facts.filter(f => f.strong).map(f => f.text)
  const kept = certain || score >= DUPLICATE_SCORES.minimum
  return {
    reasons: kept
      ? evidence.reasons.map(reason =>
          CERTAIN_DUPLICATE_REASONS.includes(reason.kind)
            ? { ...reason, score: 1 }
            : {
                ...reason,
                score: certain ? Math.max(duplicateScore(evidence), 0) : score,
              }
        )
      : [],
    contradictions,
    differences: kept
      ? [
          ...contradictions,
          ...evidence.facts
            .filter(f => f.points < 0 && !f.strong && !f.missing)
            .map(f => f.text),
        ]
      : [],
    score,
    certain,
    facts,
  }
}

/** Les contradictions fortes entre deux annonces, en français. */
export function duplicateContradictions(
  probe: ProbeFacts,
  row: DuplicateRow,
  zoneGapMeters?: number
): string[] {
  return assessDuplicate(probe, row, undefined, zoneGapMeters).contradictions
}

/** Les différences explicables, chacune avec ce qu'elle retire à la somme des poids. */
export function duplicateDifferences(
  probe: ProbeFacts,
  row: DuplicateRow
): { text: string; penalty: number }[] {
  return duplicateEvidence(probe, row, undefined)
    .facts.filter(f => f.points < 0 && !f.strong && !f.missing)
    .map(f => ({ text: f.text, penalty: round2(-f.points) }))
}

/** Les motifs pour lesquels une annonce existante ressemble à la sonde (`assessDuplicate`). */
export function duplicateReasons(
  probe: ProbeFacts,
  row: DuplicateRow,
  distanceMeters: number | undefined,
  zoneGapMeters?: number
): DuplicateReason[] {
  return assessDuplicate(probe, row, distanceMeters, zoneGapMeters).reasons
}

/** Vrai si les motifs suffisent à dire que c'est la même annonce (même lien, ou même agence et même référence). */
export function isCertainMatch(
  reasons: readonly Pick<DuplicateReason, 'kind'>[]
): boolean {
  return reasons.some(r => CERTAIN_DUPLICATE_REASONS.includes(r.kind))
}

/**
 * Les candidats, du plus vraisemblable au moins, un par annonce avec tous ses
 * motifs ; les certains d'abord. `distances` : les annonces à 50 m ;
 * `zoneGaps` : l'écart entre les lieux, pour les annonces où il se mesure.
 */
export function matchDuplicates(
  probe: ProbeFacts,
  rows: readonly DuplicateRow[],
  distances: ReadonlyMap<string, number> = new Map(),
  zoneGaps: ReadonlyMap<string, number> = new Map()
): DuplicateCandidate[] {
  const candidates: DuplicateCandidate[] = []
  for (const row of rows) {
    if (probe.listingId && row.id === probe.listingId) continue
    const { reasons, differences, score, certain } = assessDuplicate(
      probe,
      row,
      distances.get(row.id),
      zoneGaps.get(row.id)
    )
    if (reasons.length === 0) continue
    candidates.push({
      listingId: row.id,
      title: row.title,
      status: row.status,
      price: row.price,
      surface: row.surface,
      commune: row.commune,
      url: row.url,
      score,
      reasons,
      certain,
      sellerType: row.sellerType ?? 'unknown',
      sellerName: row.sellerName ?? null,
      sellerReference: row.sellerReference ?? null,
      linkCount: rowLinkKeys(row).size,
      differences,
    })
  }
  return candidates.sort(
    (a, b) =>
      Number(b.certain) - Number(a.certain) ||
      b.score - a.score ||
      a.title.localeCompare(b.title)
  )
}

/** La première annonce certaine par agence et référence (même agence, même référence), ou null. */
export function referenceMatchOf<T extends Pick<DuplicateCandidate, 'reasons'>>(
  candidates: readonly T[]
): T | null {
  return (
    candidates.find(c => c.reasons.some(r => r.kind === 'same_reference')) ??
    null
  )
}

/**
 * ADR 0041 : le premier doublon probable qui bloque la création (score à
 * partir de `DUPLICATE_SCORES.blocking`, sans motif certain), ou null.
 */
export function blockingDuplicateOf<
  T extends Pick<DuplicateCandidate, 'certain' | 'score'>,
>(candidates: readonly T[]): T | null {
  return (
    candidates.find(c => !c.certain && c.score >= DUPLICATE_SCORES.blocking) ??
    null
  )
}

/**
 * Lot 30 (ADR 0043) : les doublons probables forts sur lesquels l'application
 * interroge le membre quand Claude crée l'annonce quand même (ceux qui
 * bloqueraient la création, `blockingDuplicateOf`).
 */
export function duplicatesToAsk<
  T extends Pick<DuplicateCandidate, 'certain' | 'score'> &
    Partial<Pick<DuplicateCandidate, 'reasons'>>,
>(candidates: readonly T[]): T[] {
  return candidates.filter(c => !c.certain && worthAsking(c))
}

/** Assez ressemblant, ou la même référence malgré un doute : un membre tranche. */
function worthAsking(
  c: Pick<DuplicateCandidate, 'score'> &
    Partial<Pick<DuplicateCandidate, 'reasons'>>
): boolean {
  return (
    c.score >= DUPLICATE_SCORES.blocking ||
    (c.reasons ?? []).some(r => r.kind === 'same_reference_to_confirm')
  )
}

/** Les étapes où une annonce est rangée aux archives. */
const ARCHIVED_STATUSES: readonly ListingStatus[] = [
  'discarded',
  'offer_refused',
  'sold_or_withdrawn',
]

/**
 * Lot 35 (ADR 0053) : après une création, une correction ou un
 * enrichissement, ce qu'il faut demander et ce qu'il ne faut plus demander.
 * Deux fiches déjà enregistrées ne se rattachent pas d'office : même un
 * doublon certain devient une question. Entre deux fiches archivées, rien. Une
 * question en attente que les faits ne soutiennent plus est retirée.
 */
export function duplicateQuestionsPlan(input: {
  status: ListingStatus
  candidates: readonly (Pick<
    DuplicateCandidate,
    'listingId' | 'status' | 'score'
  > &
    Partial<Pick<DuplicateCandidate, 'reasons'>>)[]
  /** Les autres fiches des questions déjà en attente. */
  pending: readonly string[]
}): { ask: string[]; withdraw: string[] } {
  const archived = ARCHIVED_STATUSES.includes(input.status)
  const pending = new Set(input.pending)
  const alive = new Set(input.candidates.map(c => c.listingId))
  return {
    ask: input.candidates
      .filter(
        c =>
          worthAsking(c) &&
          !pending.has(c.listingId) &&
          !(archived && ARCHIVED_STATUSES.includes(c.status))
      )
      .map(c => c.listingId),
    withdraw: input.pending.filter(id => !alive.has(id)),
  }
}

/** Une paire de fiches, dans l'ordre des identifiants (une ligne par paire). */
export function duplicatePairOf(
  first: string,
  second: string
): { listingAId: string; listingBId: string } {
  return first < second
    ? { listingAId: first, listingBId: second }
    : { listingAId: second, listingBId: first }
}

/** La question posée sur les deux fiches d'un doublon probable (à la création, ou après coup : lot 35). */
export function duplicateQuestionText(
  otherTitle: string,
  askedChannel: 'web' | 'mcp' | 'import' | 'system'
): string {
  const who =
    askedChannel === 'mcp'
      ? 'Claude a enregistré cette annonce alors qu’elle'
      : 'Cette annonce'
  return `${who} ressemble beaucoup à « ${otherTitle} ». Est-ce le même bien ?`
}

/** « Peut-être le même bien que 3 fiches » : une seule bannière par annonce. */
export function duplicateQuestionsText(otherTitles: readonly string[]): string {
  return otherTitles.length > 1
    ? `Peut-être le même bien que ${otherTitles.length} fiches`
    : `Peut-être le même bien que « ${otherTitles[0] ?? 'une autre fiche'} »`
}

/** La première annonce au même lien, ou null. */
export function sameUrlMatchOf<T extends Pick<DuplicateCandidate, 'reasons'>>(
  candidates: readonly T[]
): T | null {
  return (
    candidates.find(c => c.reasons.some(r => r.kind === 'same_url')) ?? null
  )
}
