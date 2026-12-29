import type { CriteriaFitLevel, Verdict } from '@apart/contracts'

/**
 * Lot 37 (ADR 0055) : les règles du tri. L'ordre de la file, la fiche gardée
 * quand un doublon est tranché sur place, et une charge lue au mois ou au
 * trimestre ramenée à l'année. Pur.
 */

const FIT_ORDER: Record<CriteriaFitLevel, number> = {
  in: 0,
  to_confirm: 1,
  margin: 2,
  out: 3,
}
const VERDICT_ORDER: Record<Verdict, number> = {
  target: 0,
  to_dig: 1,
  off_target: 2,
}

/** Ce que l'ordre de la file regarde. */
export interface TriageOrder {
  fit: CriteriaFitLevel
  /** Le verdict ; null sans loyer visé : ni bon ni mauvais, entre les deux. */
  verdict: Verdict | null
}

/**
 * L'ordre de la file : dans les critères d'abord, puis à confirmer, à la
 * marge, hors critères ; à adéquation égale, les plus rentables d'abord ;
 * sinon l'ordre reçu (les plus récentes).
 */
export function orderTriageQueue<T>(
  items: readonly T[],
  read: (item: T) => TriageOrder
): T[] {
  const rank = (item: T): number => {
    const { fit, verdict } = read(item)
    return (
      FIT_ORDER[fit] * 10 +
      (verdict === null ? VERDICT_ORDER.to_dig : VERDICT_ORDER[verdict])
    )
  }
  return items
    .map((item, index) => ({ item, index, rank: rank(item) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(entry => entry.item)
}

/** La période d'un montant lu sur une annonce. */
export type AmountPeriod = 'year' | 'quarter' | 'month'

const PER_YEAR: Record<AmountPeriod, number> = {
  year: 1,
  quarter: 4,
  month: 12,
}

/** Un montant lu au mois ou au trimestre, en euros par an (au centime). */
export function annualAmount(amount: number, period: AmountPeriod): number {
  return Math.round(amount * PER_YEAR[period] * 100) / 100
}
