import { describe, expect, it } from 'vitest'
import type {
  DuplicatePairView,
  DuplicateSide,
  RentalPlan,
} from '@apart/contracts'
import {
  defaultAbsorbed,
  duplicateMergeCheck,
  mergeChoices,
  mergeContactPlan,
  mergeFieldPlan,
  mergeGroupLeftLines,
  mergeUndoOrderRefusal,
  mergedOpinionText,
  mergedRenovation,
  mergedRentalPlan,
} from '../src/index.js'

describe('Lot 36 : les champs qui se lisent ensemble ne se composent pas', () => {
  const dpe = { dpeClass: 'D', dpeConsumption: 180, dpeDate: '2024-03-01' }

  it('complète un DPE absent, ou un DPE qui dit la même chose', () => {
    expect(mergeFieldPlan({ rooms: 3 }, dpe).values).toEqual(dpe)
    expect(mergeFieldPlan({ dpeClass: 'D' }, dpe).values).toEqual({
      dpeConsumption: 180,
      dpeDate: '2024-03-01',
    })
  })

  it('ne complète pas un DPE ou des honoraires contredits, et le dit', () => {
    const plan = mergeFieldPlan({ dpeClass: 'E' }, dpe)
    expect(plan.values).toEqual({})
    expect(plan.differences.map(d => [d.field, d.kept])).toEqual([
      ['dpeClass', 'E'],
      ['dpeConsumption', null],
      ['dpeDate', null],
    ])
  })

  it('ADR 0059 : sans champ commun, ce qui manque se complète si rien ne se contredit', () => {
    const filled = (keep: object, absorb: object) =>
      mergeFieldPlan(keep, absorb).values
    expect(filled({ feesPayer: 'buyer' }, { feesPercent: 0.05 })).toEqual({
      feesPercent: 0.05,
    })
    // Un montant et un pourcentage disent la même chose : rien ne manque.
    expect(filled({ feesPercent: 0.05 }, { feesAmount: 9_000 })).toEqual({})
    expect(filled({ dpeClass: 'D' }, { dpeConsumption: 210 })).toEqual({
      dpeConsumption: 210,
    })
    expect(filled({ dpeClass: 'D' }, { dpeConsumption: 400 })).toEqual({})
    expect(filled({ dpeClass: 'G' }, { dpeConsumption: 500 })).toEqual({
      dpeConsumption: 500,
    })
    expect(filled({ floorLabel: 'RDC surélevé' }, { floor: 0 })).toEqual({
      floor: 0,
    })
    expect(filled({ floorLabel: 'RDC surélevé' }, { floor: 2 })).toEqual({})
    expect(filled({ floor: 2 }, { floorLabel: '2e étage' })).toEqual({
      floorLabel: '2e étage',
    })
    expect(filled({ floor: 5 }, { floorLabel: 'dernier étage' })).toEqual({
      floorLabel: 'dernier étage',
    })
    const year = (constructionPeriod: string) =>
      filled({ constructionPeriod }, { constructionYear: 1965 })
    for (const period of [
      '1960-1975',
      'avant 1970',
      'après 1950',
      'années 1960',
      'récent',
    ]) {
      expect(year(period)).toEqual({ constructionYear: 1965 })
    }
    for (const period of ['1900-1930', 'avant 1948', 'après 1990', '1930']) {
      expect(year(period)).toEqual({})
    }
  })

  it('reprend le groupe entier quand le membre choisit l’autre fiche', () => {
    const plan = mergeFieldPlan(
      { dpeClass: 'E', dpeNumber: '0000E0000000X', gesClass: 'B' },
      { ...dpe, gesClass: 'B' },
      new Set(['dpeClass'])
    )
    expect(plan.values).toEqual({
      dpeConsumption: 180,
      dpeDate: '2024-03-01',
    })
    expect(plan.replaced).toEqual({
      dpeClass: { before: 'E', after: 'D' },
      dpeNumber: { before: '0000E0000000X', after: null },
    })
    expect(plan.taken.map(t => t.field)).toEqual(['dpeClass', 'dpeNumber'])
  })

  it('une valeur choisie entraîne les autres du même groupe', () => {
    const value = (listingId: string, text: string) => ({
      listingId,
      text,
      size: 0,
      source: null,
    })
    const place = {
      locationPrecision: null,
      manualPoint: false,
      address: null,
      district: null,
      commune: null,
      price: 214_000,
      priceSource: null,
      links: [],
    }
    const choices = mergeChoices({
      fields: [
        {
          field: 'dpeClass',
          label: 'DPE',
          values: [value('a', 'E'), value('b', 'D')],
        },
        {
          field: 'dpeConsumption',
          label: 'Consommation',
          values: [value('a', '260'), value('b', '180')],
        },
      ],
      sides: [
        { id: 'a', ...place },
        { id: 'b', ...place },
      ],
      keepId: 'a',
      included: ['a', 'b'],
      overrides: { dpeConsumption: 'b' },
    })
    expect(choices).toMatchObject({ dpeClass: 'b', dpeConsumption: 'b' })
  })
})

describe('Lot 36 : des fiches dites distinctes entre elles', () => {
  const pair = (listingAId: string, listingBId: string) =>
    ({ listingAId, listingBId, verdict: 'distinct' }) as DuplicatePairView
  const side = (id: string) =>
    ({
      id,
      title: id.toUpperCase(),
      status: 'to_study',
      neverKept: false,
      counts: { links: 1, visits: 0, offers: 0, opinions: 0, tasks: 0 },
    }) as unknown as DuplicateSide
  const sides = [side('a'), side('b'), side('c')]

  it('ne les présélectionne pas ensemble', () => {
    expect(defaultAbsorbed(sides, [pair('b', 'c')], 'a')).toEqual(['b'])
  })

  it('avertit si le membre les réunit quand même', () => {
    const pairs = [pair('b', 'c')]
    const check = duplicateMergeCheck(sides, 'a', ['b', 'c'], pairs)
    expect(check.refusal).toBeNull()
    expect(check.warning).toContain('« B » et « C »')
    expect(duplicateMergeCheck(sides, 'a', ['b'], pairs).warning).toBeNull()
    expect(
      duplicateMergeCheck(sides, 'a', ['b'], [pair('a', 'b')]).warning
    ).toContain('« A » et « B »')
  })
})

describe('Lot 36 : ce que deux fiches portent chacune une fois', () => {
  const labels = new Map([['quiet', 'Calme']])
  const opinion = (text: string, over: object = {}) => ({
    rating: 0,
    text,
    scores: [],
    ...over,
  })

  it('recopie l’autre avis du même membre à la suite du sien', () => {
    const merged = mergedOpinionText(
      opinion('Bien', { rating: 4 }),
      opinion('Cave humide', {
        rating: 3,
        scores: [
          { key: 'quiet', score: 2, word: 'bus' },
          { key: 'autre', score: null, word: 'à revoir' },
        ],
      }),
      'B',
      labels
    )
    expect(merged).toEqual({
      text: 'Bien\n\n— Repris de « B » (fiche fusionnée) —\nNote 3/5 ; Calme 2/5 (bus) ; autre (à revoir)\nCave humide',
      appended:
        '\n\n— Repris de « B » (fiche fusionnée) —\nNote 3/5 ; Calme 2/5 (bus) ; autre (à revoir)\nCave humide',
    })
    expect(
      mergedOpinionText(opinion('x'), opinion('x '), 'B', labels)
    ).toBeNull()
    expect(mergedOpinionText(opinion('x'), opinion(''), 'B', labels)).toBeNull()
    expect(
      mergedOpinionText(opinion('x'.repeat(4990)), opinion('y'), 'B', labels)
    ).toBe('tooLong')
  })

  it('complète le contact de la même agence, jamais avec celui d’une autre', () => {
    const agency = (sellerName: string | null) => ({
      sellerType: 'agency' as const,
      sellerName,
      sellerReference: null,
    })
    const mine = { contact: { phone: '1' }, seller: agency('Port') }
    const more = { phone: '2', email: 'e' }
    expect(
      mergeContactPlan(mine, { contact: more, seller: agency('Agence Port') })
    ).toEqual({ fill: ['email'], left: true })
    expect(
      mergeContactPlan(mine, {
        contact: { phone: '1', email: 'e' },
        seller: agency('Port'),
      })
    ).toEqual({ fill: ['email'], left: false })
    expect(
      mergeContactPlan(mine, { contact: more, seller: agency('Lac') })
    ).toEqual({ fill: [], left: true })
    expect(
      mergeContactPlan(mine, {
        contact: { phone: '1', preferredChannel: 'email' },
        seller: agency('Lac'),
      })
    ).toEqual({ fill: [], left: false })
    const person = {
      sellerType: 'private' as const,
      sellerName: null,
      sellerReference: null,
    }
    expect(
      mergeContactPlan(
        { contact: {}, seller: person },
        { contact: { email: 'e' }, seller: person }
      ).fill
    ).toEqual(['email'])
  })

  const works = (over: object = {}) => ({
    active: false,
    level: null,
    durationMonths: null,
    notes: null,
    items: [],
    ...over,
  })

  it('complète des travaux vides, recopie en notes ceux qui compteraient deux fois', () => {
    const cuisine = { label: 'Cuisine', amount: 5000 }
    const other = works({
      active: true,
      level: 'full',
      durationMonths: 4,
      notes: 'À refaire',
      items: [cuisine, { label: 'Sols', amount: null }],
    }) as Parameters<typeof mergedRenovation>[1]
    const filled = mergedRenovation(works(), other, 'B')
    expect(filled?.takeItems).toBe(true)
    expect(filled?.changes).toMatchObject({
      active: { before: false, after: true },
      level: { before: null, after: 'full' },
      durationMonths: { before: null, after: 4 },
      notes: { before: null },
    })
    const kept = works({
      active: true,
      level: 'light',
      durationMonths: 1,
      notes: 'Peinture',
      items: [{ label: 'Sols', amount: null }],
    }) as Parameters<typeof mergedRenovation>[0]
    const copied = mergedRenovation(kept, other, 'B')
    expect(copied?.takeItems).toBe(false)
    expect(Object.keys(copied?.changes ?? {})).toEqual(['notes'])
    expect(copied?.notesAppended).toMatch(
      /À refaire\nNiveau : .+\nDurée : 4 mois\nPostes : Cuisine : 5\s000\s€$/
    )
    expect(mergedRenovation(kept, kept, 'B')).toBeNull()
  })

  it('complète la phase 2 et rend les réponses contraires', () => {
    const plan = (over: Partial<RentalPlan> = {}): RentalPlan => ({
      rentControl: 'auto',
      referenceRentPerM2: null,
      targetRent: null,
      marketRent: null,
      demand: null,
      coOwnershipAllowsRental: 'unknown',
      decencyCompliant: 'unknown',
      rentalPermitRequired: 'unknown',
      notes: null,
      ...over,
    })
    const merged = mergedRentalPlan(
      plan({ demand: 'weak', notes: 'Bail court' }),
      plan({ demand: 'strong', marketRent: 900, notes: 'Règlement lu' }),
      'B'
    )
    expect(merged?.changes).toEqual({
      marketRent: { before: null, after: 900 },
      notes: {
        before: 'Bail court',
        after:
          'Bail court\n\n— Repris de « B » (fiche fusionnée) —\nRèglement lu',
      },
    })
    expect(merged?.differences).toEqual([
      {
        field: 'demand',
        label: 'Demande locative',
        kept: 'faible',
        other: 'forte',
      },
    ])
    expect(mergedRentalPlan(plan(), plan(), 'B')).toBeNull()
  })

  it('dit avant de confirmer ce qui ne sera pas repris', () => {
    const side = (id: string, name: string, over: object = {}) =>
      ({
        id,
        title: id.toUpperCase(),
        hasContact: true,
        photoCount: 20,
        sellers: [
          { sellerType: 'agency', sellerName: name, sellerReference: null },
        ],
        counts: { opinions: 1 },
        ...over,
      }) as Parameters<typeof mergeGroupLeftLines>[0][number]
    const all = [side('a', 'Port'), side('b', 'Port'), side('c', 'Lac')]
    const lines = mergeGroupLeftLines(all, 'a', ['b', 'c'])
    expect(lines).toHaveLength(4)
    expect(lines[0]).toContain('Les autres fiches sont supprimées')
    expect(lines[1]).toContain('les autres y sont recopiés')
    expect(lines[2]).toContain('« C »')
    expect(lines[2]).not.toContain('« B »')
    expect(lines[3]).toContain('30 photos')
    expect(mergeGroupLeftLines(all, 'a', ['b'])[2]).toContain('Même agence')
    const quiet = { hasContact: false, photoCount: 1, counts: { opinions: 0 } }
    expect(
      mergeGroupLeftLines(
        [side('a', 'Port', quiet), side('b', 'Port', quiet)],
        'a',
        ['b']
      )
    ).toEqual([expect.stringContaining('L’autre fiche est supprimée')])
    expect(mergeGroupLeftLines(all, 'x', ['b'])).toEqual([])
    expect(mergeUndoOrderRefusal('B')).toContain('« B »')
  })
})
