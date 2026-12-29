/** Lot 37 (ADR 0055) : ce que le tri montre. Données fictives. */
import { describe, expect, it } from 'vitest'
import type { Listing } from '@apart/contracts'
import { fakeEvaluated } from '@/test/fixtures'
import {
  duplicateIds,
  floorText,
  isAsked,
  missingQuickFields,
  questionLabel,
  sellerLines,
  triageFacts,
  triageSources,
} from './triage'

const item = (over: Partial<Listing> = {}) => fakeEvaluated(over)
const facts = (over: Partial<Listing> = {}) =>
  Object.fromEntries(
    triageFacts(item(over))
      .flatMap(g => g.facts)
      .map(f => [f.key, f])
  )

describe('les données du bien dans le tri', () => {
  it('ce qui manque est dit, pas omis', () => {
    const f = facts({
      annualCharges: null,
      lotsCount: null,
      elevator: null,
      orientation: null,
    })
    expect(f.annualCharges).toMatchObject({
      value: null,
      question: 'annualCharges',
      edit: ['annualCharges'],
    })
    expect(f.elevator?.value).toBeNull()
    // Le secondaire inconnu ne fait pas de bruit.
    expect(f).not.toHaveProperty('orientation')
  })

  it('les valeurs connues, avec unité et provenance', () => {
    const f = facts({
      floor: 2,
      floorsTotal: 5,
      floorLabel: null,
      elevator: false,
      dpeClass: 'C',
      dpeConsumption: 120,
      annualCharges: 1200,
      feesPercent: 0.05,
      feesAmount: null,
      feesPayer: 'buyer',
      fieldSources: { elevator: 'user' } as unknown as Listing['fieldSources'],
    })
    expect(f.floor?.value).toBe('2 sur 5')
    expect(f.elevator).toMatchObject({ value: 'Non', provenance: 'user' })
    expect(f.dpeClass?.note).toContain('120 kWh/m²/an')
    expect(f.annualCharges?.value).toMatch(/\/an$/)
    expect(f.feesAmount?.value).toContain('à la charge de l’acquéreur')
  })

  it('une taxe foncière estimée dans le calcul se dit', () => {
    const base = item({ propertyTax: null })
    base.evaluation = {
      ...base.evaluation,
      metrics: {
        ...base.evaluation.metrics,
        propertyTax: 850,
        propertyTaxEstimated: true,
      },
    }
    const tax = triageFacts(base)
      .flatMap(g => g.facts)
      .find(f => f.key === 'propertyTax')
    expect(tax?.value).toBeNull()
    expect(tax?.note).toContain('estimée')
  })

  it('l’étage en mots', () => {
    const floor = (f: number | null, total: number | null, label = null) =>
      floorText({ floor: f, floorsTotal: total, floorLabel: label })
    expect(floor(null, 5)).toBeNull()
    expect(floor(0, null)).toBe('Rez-de-chaussée')
    expect(floor(0, 4)).toBe('Rez-de-chaussée (immeuble de 4 étages)')
    expect(floor(3, null)).toBe('3')
    expect(
      floorText({ floor: 3, floorsTotal: 5, floorLabel: 'Dernier étage' })
    ).toBe('Dernier étage')
  })

  it('ce qu’on complète au retour du portail', () => {
    const missing = missingQuickFields(
      item({
        annualCharges: null,
        propertyTax: null,
        floor: null,
        floorLabel: 'Dernier',
        constructionYear: null,
        constructionPeriod: 'Années 1970',
      }).listing
    )
    expect(missing).toEqual(
      expect.arrayContaining(['annualCharges', 'propertyTax'])
    )
    expect(missing).not.toContain('floor')
    expect(missing).not.toContain('constructionYear')
  })

  it('une question déjà prévue ne se repose pas', () => {
    const task = { field: 'propertyTax', done: false } as never
    expect(isAsked({ tasks: [task] }, 'propertyTax')).toBe(true)
    expect(isAsked({ tasks: [] }, 'propertyTax')).toBe(false)
    expect(questionLabel('propertyTax').length).toBeGreaterThan(5)
  })
})

describe('sources, vendeurs, doublon', () => {
  it('l’URL de la fiche sert de source à défaut de lien ; sans rien, aucune', () => {
    const bare = {
      ...item({ url: 'https://a.example.test/1', sourceLabel: 'PAP' }),
      links: [],
    }
    expect(triageSources(bare)).toMatchObject([
      { url: 'https://a.example.test/1', label: 'PAP', online: true },
    ])
    expect(triageSources({ ...item({ url: null }), links: [] })).toEqual([])
  })

  it('l’agence et sa référence', () => {
    expect(
      sellerLines({
        ...item({
          sellerName: '[Exemple] Agence',
          sellerReference: 'EX-1',
        }),
        sellers: [],
      })
    ).toEqual(['[Exemple] Agence, réf. EX-1'])
  })

  it('les fiches à comparer : la carte d’abord, dix au plus', () => {
    const ask = (n: number) => ({
      id: `q${n}`,
      otherId: `o${n}`,
      otherTitle: `[Exemple] ${n}`,
      askedAt: '2026-11-10T10:00:00.000Z',
      askedChannel: 'mcp' as const,
    })
    const card = item({ id: 'carte' })
    expect(duplicateIds({ ...card, duplicateQuestions: [] })).toEqual(['carte'])
    expect(
      duplicateIds({
        ...card,
        duplicateQuestions: Array.from({ length: 12 }, (_, i) => ask(i)),
      })
    ).toHaveLength(10)
  })
})
