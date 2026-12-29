import type { ListingMetrics, Verdict } from '@apart/contracts'
import { VERDICT_LABELS } from '@apart/contracts'

/**
 * La règle unique de ce qui se calcule d'une annonce, quel que soit son
 * statut (ADR 0055). `compute` rend toujours des nombres : sans prix, un coût
 * de 0 € ; sans loyer, un rendement de 0,0 % et un verdict « Hors cible ». Ce
 * ne sont pas des résultats. Tout ce qui montre, filtre, trie ou classe une
 * annonce lit donc `knownMetrics` ou `knownVerdict`. Le prix cible, lui, est
 * null sans loyer dès son calcul (`targetPrice`).
 */

/** Ce que la règle regarde : le prix affiché et le loyer retenu. */
export type FiguresBasis = Pick<ListingMetrics, 'price' | 'rent'>

/** Le prix est connu ; avec lui, les frais, le coût et la mensualité. */
export function priceKnown(basis: Pick<FiguresBasis, 'price'>): boolean {
  return basis.price > 0
}

/** Un loyer est retenu : sans lui, ni rendement ni prix cible. */
export function rentKnown(basis: Pick<FiguresBasis, 'rent'>): boolean {
  return basis.rent > 0
}

/** La rentabilité se calcule : un prix et un loyer. */
export function profitabilityKnown(basis: FiguresBasis): boolean {
  return priceKnown(basis) && rentKnown(basis)
}

/** Le verdict, ou null s'il reste à confirmer. */
export function knownVerdict(
  metrics: FiguresBasis & { verdict: Verdict | null }
): Verdict | null {
  return profitabilityKnown(metrics) ? metrics.verdict : null
}

/** Ce qui se dit d'un verdict inconnu, partout. */
export const VERDICT_UNKNOWN_LABEL = 'À confirmer'

/** « Cible », « À creuser », « Hors cible », ou « À confirmer ». */
export function verdictLabel(verdict: Verdict | null): string {
  return verdict === null ? VERDICT_UNKNOWN_LABEL : VERDICT_LABELS[verdict]
}

/** Des indicateurs dont les inconnus sont NaN (« — » à l'affichage). */
export type KnownMetrics = Omit<ListingMetrics, 'verdict'> & {
  verdict: Verdict | null
}

/**
 * Les indicateurs d'une annonce sans les chiffres qui ne veulent rien dire :
 * NaN se montre « — », passe en fin de tri et n'a pas de rang. Idempotente.
 */
export function knownMetrics(
  metrics: ListingMetrics | KnownMetrics
): KnownMetrics {
  const withPrice = (value: number): number =>
    priceKnown(metrics) ? value : Number.NaN
  const withRent = (value: number): number =>
    rentKnown(metrics) ? value : Number.NaN
  const withBoth = (value: number): number =>
    profitabilityKnown(metrics) ? value : Number.NaN
  const known = profitabilityKnown(metrics)
  return {
    ...metrics,
    price: withPrice(metrics.price),
    pricePerM2: withPrice(metrics.pricePerM2),
    notaryFees: withPrice(metrics.notaryFees),
    totalCost: withPrice(metrics.totalCost),
    loanAmount: withPrice(metrics.loanAmount),
    monthlyPayment: withPrice(metrics.monthlyPayment),
    rent: withRent(metrics.rent),
    rentPerM2: withRent(metrics.rentPerM2),
    maxCostRule220: withRent(metrics.maxCostRule220),
    // Sans loyer, la taxe estimée (un mois de loyer) vaudrait 0 €.
    propertyTax: metrics.propertyTaxEstimated
      ? withRent(metrics.propertyTax)
      : metrics.propertyTax,
    netOperating: withRent(metrics.netOperating),
    grossYield: withBoth(metrics.grossYield),
    netYield: withBoth(metrics.netYield),
    effort: withBoth(metrics.effort),
    score: withBoth(metrics.score),
    verdict: knownVerdict(metrics),
    failures: known ? metrics.failures : [],
    nearMisses: known ? metrics.nearMisses : [],
  }
}
