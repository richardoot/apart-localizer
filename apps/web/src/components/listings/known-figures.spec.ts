/**
 * Sans loyer ou sans prix, à tout statut : « — » et « À confirmer », jamais
 * un prix cible identique partout, un coût de 0 € ni un « Hors cible »
 * (règle `knownMetrics` de `domain`). Annonces fictives.
 */
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { DEFAULT_ASSUMPTIONS } from '@apart/contracts'
import type { CompareResult, EvaluatedListing } from '@apart/contracts'
import { fakeEvaluated, fakeListing } from '@/test/fixtures'
import { toSummaryListing } from '@/lib/dashboard'
import { markerLegend } from '@/lib/map-markers'
import { keyFigures } from '@/lib/synthesis'
import { listingRow, listingTriageCard } from '@/lib/workflow'
import { cellOf } from '@/test/table'
import CompareTable from './CompareTable.vue'
import CostSummary from './CostSummary.vue'
import ListingCards from './ListingCards.vue'
import ListingHeader from './ListingHeader.vue'
import ListingIdentity from './ListingIdentity.vue'
import ListingsTable from './ListingsTable.vue'
import MetricsPreview from './MetricsPreview.vue'
import ProfitabilitySummary from './ProfitabilitySummary.vue'
import { profitabilityChecks, knownMetrics } from '@apart/domain'

const plan = fakeListing().rentalPlan
const noRent = fakeEvaluated({
  id: '33333333-3333-4333-8333-333333333333',
  title: 'Sans loyer',
  rentalPlan: plan && { ...plan, targetRent: null },
})
const noPrice = fakeEvaluated({
  id: '44444444-4444-4444-8444-444444444444',
  title: 'Sans prix',
  price: 0,
})
const whole = fakeEvaluated({ title: 'Complète', price: 260_000 })
const plain = (text: string): string => text.replace(/[\u202f\u00a0]/g, ' ')
const WRONG =
  /Hors cible|Dans la cible|déjà dans la cible|(^|[^\d ]) ?0 €|0,0 %/
const stubs = { RouterLink: { template: '<a><slot /></a>' } }

describe('sans loyer ou sans prix', () => {
  it('le tableau : « — », « À confirmer » et aucun rang', () => {
    const wrapper = mount(ListingsTable, {
      props: { items: [noRent, noPrice, whole] },
      global: { stubs },
    })
    const cell = (title: string, column: string): string =>
      plain(cellOf(wrapper, title, column))
    for (const title of ['Sans loyer', 'Sans prix']) {
      expect(cell(title, 'Rentabilité'), title).toBe('À confirmer')
      for (const column of ['Brut', 'Net', 'Effort/mois', 'Décote']) {
        expect(cell(title, column), `${title} ${column}`).toBe('—')
      }
      expect(cell(title, 'Classement')).toBe('—')
    }
    expect(cell('Sans loyer', 'Loyer HC')).toBe('—')
    expect(cell('Sans loyer', 'Prix cible')).toBe('—')
    expect(cell('Sans prix', 'Prix')).toBe('—')
    expect(cell('Sans prix', '€/m²')).toBe('—')
    expect(cell('Sans prix', 'Coût tout compris')).toBe('—')
    expect(cell('Complète', 'Rentabilité')).toBe('Hors cible')
  })

  it('les cartes et la comparaison, sans étoile', () => {
    const cards = mount(ListingCards, {
      props: { items: [noRent, noPrice] },
      global: { stubs },
    })
    expect(plain(cards.text())).not.toMatch(WRONG)
    const ranks = {
      score: null,
      grossYield: null,
      netYield: null,
      effort: null,
      pricePerM2: null,
      discount: null,
    }
    const result: CompareResult = {
      items: [
        { ...noRent, ranks },
        { ...noPrice, ranks },
      ],
      best: { ...ranks },
    }
    const table = mount(CompareTable, { props: { result }, global: { stubs } })
    const texts = (row: string): string[] =>
      table.findAll(`[data-row="${row}"] td`).map(td => plain(td.text()))
    for (const row of ['grossYield', 'netYield', 'effort', 'discount']) {
      expect(texts(row), row).toEqual(['—', '—'])
    }
    expect(texts('verdict')).toEqual(['À confirmer', 'À confirmer'])
    expect(texts('price')[1]).toBe('—')
    expect(texts('totalCost')[1]).toBe('—')
    expect(texts('monthlyPayment')[1]).toBe('—')
  })

  it('l’en-tête de la fiche', () => {
    const of = (item: EvaluatedListing) => ({
      item,
      evaluation: item.evaluation,
      layout: 'page' as const,
    })
    const identity = mount(ListingIdentity, {
      props: { ...of(noPrice) } as never,
      global: { stubs },
      shallow: false,
    })
    expect(plain(identity.text())).not.toMatch(/(^|\D)0 €/)
    const header = mount(ListingHeader, {
      props: { ...of(noPrice) } as never,
      global: { stubs },
    })
    expect(plain(header.text())).not.toContain('0 €/m²')
  })

  it('la Synthèse, le budget et l’aperçu en direct', () => {
    const figures = (item: EvaluatedListing) =>
      Object.fromEntries(
        keyFigures({
          metrics: item.evaluation.metrics,
          targetPrice: item.evaluation.targetPrice,
          assumptions: DEFAULT_ASSUMPTIONS,
          medianPricePerM2: 4_000,
        }).map(f => [f.key, `${plain(f.value)} | ${plain(f.sub ?? '')}`])
      )
    const missing = figures(noPrice)
    expect(missing.price).toBe('— | à renseigner')
    expect(missing.total_cost).toBe('— | sans le prix affiché')
    expect(missing.payment).toBe('— | sans le prix affiché')
    expect(missing.target_price).toMatch(
      /^\d.* € \| « Cible » jusqu’à ce prix$/
    )
    expect(figures(noRent).target_price).toBe(
      '— | non calculable : loyer visé à renseigner'
    )
    const cost = mount(CostSummary, {
      props: {
        metrics: noPrice.evaluation.metrics,
        assumptions: DEFAULT_ASSUMPTIONS,
        payment: null,
      },
    })
    expect(cost.get('[data-testid="total-cost"]').text()).toBe('—')
    expect(cost.get('[data-testid="monthly-payment"]').text()).toBe('—')
    expect(cost.find('[data-testid="cost-bar"]').exists()).toBe(false)
    const preview = mount(MetricsPreview, {
      props: { evaluation: noRent.evaluation },
    })
    expect(preview.text()).toContain('À confirmer')
    expect(preview.get('[data-testid="gross-yield"]').text()).toBe('—')
  })

  it('rendement : ni seuil en échec ni verdict', () => {
    const wrapper = mount(ProfitabilitySummary, {
      props: {
        metrics: noRent.evaluation.metrics,
        checks: profitabilityChecks(
          knownMetrics(noRent.evaluation.metrics),
          DEFAULT_ASSUMPTIONS
        ),
        irr: null,
      } as never,
    })
    expect(wrapper.get('[data-testid="summary-verdict"]').text()).toContain(
      'À confirmer'
    )
    expect(wrapper.get('[data-indicator="effort"]').attributes()).toMatchObject(
      { 'data-status': 'unknown' }
    )
    expect(wrapper.text()).toContain('Loyer visé non renseigné')
  })

  it('les lignes d’étape, la carte du tri, la carte et l’accueil', () => {
    const row = listingRow('a-etudier', noPrice, { members: [], meId: null })
    expect(
      row.stats.map(s => plain(s.value)).filter(v => v === '—').length
    ).toBe(2)
    // Suivie, sans loyer : la même règle qu'à valider.
    const card = listingTriageCard(noRent)
    expect(card.figures.at(-1)).toMatchObject({
      value: '—',
      note: 'loyer visé inconnu',
    })
    expect(listingTriageCard(noPrice).figures[1]).toMatchObject({
      value: '—',
      note: '',
    })
    expect(
      markerLegend([noRent, noPrice, whole], 'verdict').map(
        e => `${e.label} ${e.count}`
      )
    ).toEqual(['Hors cible 1', 'À confirmer 2'])
    expect(toSummaryListing(noRent)).toMatchObject({ verdict: null })
  })
})
