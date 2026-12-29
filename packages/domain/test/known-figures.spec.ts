/**
 * Sans prix ou sans loyer, rien ne se juge : une règle pour l'affichage, les
 * filtres, les tris, les rangs et les étoiles, à tout statut.
 */
import { describe, expect, it } from 'vitest'
import {
  CriteriaFiltersSchema,
  DEFAULT_CRITERIA_TOLERANCE,
} from '@apart/contracts'
import {
  NO_MEASURES,
  compareRankings,
  compute,
  formatMoment,
  criteriaFit,
  knownMetrics,
  knownVerdict,
  listingHighlights,
  profitabilityChecks,
  rentalChecks,
  rentalChecksInputFromListing,
  summarizeListings,
  targetPrice,
  verdictLabel,
} from '../src/index.js'
import type { HighlightsInput, SummaryListing } from '../src/index.js'
import { ARTIFACT_ASSUMPTIONS as A, financials } from './helpers.js'

const at = (price: number, targetRent: number) =>
  knownMetrics(compute(financials({ price, targetRent }), A))

describe('ce qui se calcule d’une annonce', () => {
  it('avec un prix et un loyer : tout, inchangé', () => {
    const metrics = compute(financials(), A)
    expect(knownMetrics(metrics)).toEqual(metrics)
    expect(verdictLabel(knownVerdict(metrics))).toBe('Hors cible')
  })

  it('sans loyer : le coût reste, ni rendement ni effort ni verdict', () => {
    const m = at(200_000, 0)
    expect(m.totalCost).toBeGreaterThan(200_000)
    expect(m.monthlyPayment).toBeGreaterThan(0)
    for (const key of [
      'rent',
      'grossYield',
      'netYield',
      'effort',
      'score',
      'propertyTax',
      'maxCostRule220',
    ] as const) {
      expect(m[key], key).toBeNaN()
    }
    expect(m).toMatchObject({ verdict: null, failures: [], nearMisses: [] })
    expect(verdictLabel(m.verdict)).toBe('À confirmer')
    // Une taxe foncière lue n'est pas une estimation : elle reste.
    expect(
      knownMetrics(compute(financials({ targetRent: 0, propertyTax: 900 }), A))
        .propertyTax
    ).toBe(900)
  })

  it('l’effort une fois loué reste à calculer sans prix ou sans loyer', () => {
    const effortCheck = (price: number, targetRent: number) =>
      rentalChecks(
        rentalChecksInputFromListing({
          price,
          surface: 40,
        } as Parameters<typeof rentalChecksInputFromListing>[0]),
        compute(financials({ price, targetRent }), A),
        A
      ).checks.find(c => c.key === 'effort')
    expect(effortCheck(200_000, 0)?.level).toBe('unknown')
    expect(effortCheck(0, 800)?.level).toBe('unknown')
    expect(effortCheck(200_000, 800)?.level).not.toBe('unknown')
  })

  it('un moment se lit en français, à l’heure de Paris', () => {
    expect(formatMoment('2026-12-29T11:40:27.045Z')).toBe('29/12/2026 à 12:40')
  })

  it('sans prix : ni coût, ni mensualité, ni verdict, même avec des travaux', () => {
    const raw = compute(financials({ price: 0, renovationTotal: 10_000 }), A)
    // Le calcul brut dirait « Cible » à 60 % de rendement.
    expect(raw.verdict).toBe('target')
    const m = knownMetrics(raw)
    for (const key of [
      'price',
      'pricePerM2',
      'totalCost',
      'monthlyPayment',
      'grossYield',
      'effort',
    ] as const) {
      expect(m[key], key).toBeNaN()
    }
    expect(m.verdict).toBeNull()
    expect(m.rent).toBe(750)
    expect(knownMetrics(m)).toEqual(m)
    expect(
      listingHighlights({
        metrics: raw,
        rental: null,
        targetPrice: null,
        dpeClass: null,
        openData: null,
        votedWorks: null,
        proceedings: null,
        approximate: false,
        opinions: null,
      } as HighlightsInput).good.map(h => h.key)
    ).not.toContain('target')
  })

  it('pas de prix cible sans loyer, même quand l’effort ou le marché en donne un', () => {
    const withMarket = { ...A, targetCriteria: ['effort', 'market'] as const }
    const t = targetPrice(
      financials({ targetRent: 0, marketPricePerM2: 4_000 }),
      { ...A, targetCriteria: [...withMarket.targetCriteria] }
    )
    expect(t).toMatchObject({
      targetPrice: null,
      bindingCriterion: null,
      discount: null,
      discountClass: null,
      atTarget: null,
    })
    // Sans prix affiché, il vient du loyer : connu, sans décote.
    const noPrice = targetPrice(financials({ price: 0 }), A)
    expect(noPrice.targetPrice).toBeGreaterThan(0)
    expect(noPrice.discount).toBeNull()
  })

  it('les contrôles de rentabilité sont inconnus, jamais atteints', () => {
    const checks = profitabilityChecks(at(200_000, 0), {
      ...A,
      netYieldThreshold: 0.03,
      targetCriteria: ['net_yield'],
    })
    expect(checks.map(c => c.status)).toEqual(['unknown', 'unknown', 'unknown'])
  })

  it('un prix pas lu reste à confirmer face au budget d’un critère', () => {
    const { level, reasons } = criteriaFit(
      {
        perimeterType: null,
        filters: CriteriaFiltersSchema.parse({
          priceMax: 250_000,
          priceMin: 90_000,
        }),
        tolerance: DEFAULT_CRITERIA_TOLERANCE,
      },
      {
        price: 0,
        surface: 45,
        rooms: 2,
        dpeClass: null,
        commune: null,
        verdict: null,
      },
      NO_MEASURES
    )
    expect(level).toBe('to_confirm')
    expect(reasons.join()).toContain('prix inconnu')
  })

  it('ni rang ni étoile, ni « meilleure annonce »', () => {
    const row = (id: string, rent: number) => {
      const m = at(200_000, rent)
      return { ...m, id, discount: null }
    }
    const { ranks, best } = compareRankings([row('a', 0), row('b', 700)])
    expect(ranks.get('a')).toMatchObject({ score: null, grossYield: null })
    expect(best.grossYield).toBe('b')
    expect(compareRankings([row('a', 0)]).best.grossYield).toBeNull()

    const summary = summarizeListings(
      [0, 700].map(rent => {
        const m = at(200_000, rent)
        return {
          ...m,
          id: String(rent),
          title: 'A',
          status: 'to_study',
          rentalVerdict: 'compatible',
          isNewForMe: false,
          createdAt: '2026-11-01T00:00:00Z',
          tasks: [],
        } satisfies SummaryListing
      })
    )
    expect(summary.best.map(l => l.id)).toEqual(['700'])
    expect(summary.byVerdict.off_target).toBe(1)
    expect(summary.activeCount).toBe(2)
  })
})
