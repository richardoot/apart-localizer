/**
 * Lot 36 (ADR 0054) : regrouper les questions de doublon par bien, choisir la
 * fiche à garder et les valeurs retenues, réunir photos et lieux, dire les
 * sources. Données fictives.
 */
import { describe, expect, it } from 'vitest'
import { PORTAL_PHOTOS_MAX } from '@apart/contracts'
import type {
  DuplicateFieldConflict,
  DuplicatePairView,
  DuplicateSide,
  FieldSource,
} from '@apart/contracts'
import {
  agendaActionLabel,
  defaultAbsorbed,
  defaultMergeRequest,
  descriptionExcerpt,
  describeMergeActivity,
  distinctPairs,
  distinctPairsText,
  duplicateFactRows,
  duplicateFieldConflicts,
  duplicateFigureRows,
  duplicateGroupKey,
  duplicateGroupShown,
  duplicateGroupsOf,
  duplicateGroupsSummary,
  duplicateMergeCheck,
  duplicatePairView,
  duplicatePlaceText,
  isEmptyMergeValue,
  keepChoiceRefusal,
  listingSources,
  mergeChoices,
  mergeFieldPlan,
  mergeFilledFields,
  mergeGroupFillLines,
  mergeGroupRefusal,
  mergeLocationPlan,
  mergeMoveLines,
  mergeSummaryText,
  mergedGroupText,
  mergedNotes,
  mergedPortalPhotos,
  preferredFieldOwners,
  preferredLocationOwner,
  sourceCountText,
  sourcesText,
  suggestKeepAmong,
  workflowOverview,
} from '../src/index.js'
import type {
  LinkState,
  MergeListingFacts,
  MergeLocation,
} from '../src/index.js'

const n = (value: string | null | undefined): string =>
  (value ?? '').replace(/[\u202f\u00a0]/g, ' ')

const link = (a: string, b: string, day: number) => ({
  listingAId: a,
  listingBId: b,
  askedAt: `2026-12-${String(day).padStart(2, '0')}T10:00:00.000Z`,
})

const facts = (over: Partial<MergeListingFacts> = {}): MergeListingFacts => ({
  id: 'a',
  title: 'A',
  status: 'to_study',
  neverKept: false,
  createdAt: '2026-11-01T10:00:00.000Z',
  mergedIntoId: null,
  locationPrecision: 'district',
  counts: { links: 1, visits: 0, offers: 0, opinions: 0, tasks: 0 },
  filledFields: 10,
  ...over,
})

const side = (over: Partial<DuplicateSide> = {}): DuplicateSide => ({
  id: 'a',
  title: '[Exemple] A',
  status: 'to_study',
  neverKept: false,
  price: 214_000,
  surface: 61,
  rooms: 3,
  bedrooms: 2,
  floor: 2,
  floorsTotal: 4,
  dpeClass: 'D',
  constructionYear: 1975,
  annualCharges: 1440,
  commune: 'Bordeaux',
  district: 'Caudéran',
  address: null,
  locationPrecision: 'district',
  manualPoint: false,
  photos: [],
  photoCount: 0,
  excerpt: null,
  description: null,
  gesClass: null,
  propertyTax: null,
  lotsCount: null,
  heatingType: null,
  outdoor: null,
  parking: null,
  cellar: null,
  elevator: null,
  figures: {
    pricePerM2: null,
    targetRent: null,
    rentEstimated: false,
    targetPrice: null,
    grossYield: null,
    verdict: null,
  },
  sellers: [],
  links: [],
  counts: {
    links: 1,
    visits: 0,
    offers: 0,
    opinions: 0,
    tasks: 0,
    agencyRequests: 0,
  },
  priceSource: null,
  values: {},
  hasContact: false,
  filledFields: 10,
  createdAt: '2026-11-01T10:00:00.000Z',
  updatedAt: '2026-11-01T10:00:00.000Z',
  ...over,
})

const pair = (
  a: string,
  b: string,
  verdict: DuplicatePairView['verdict'] = 'pending'
): DuplicatePairView => ({
  listingAId: a,
  listingBId: b,
  verdict,
  askedAt: null,
  askedChannel: null,
  score: 0.8,
  level: 'very_close',
  matches: [],
  differences: [],
})

describe('lot 36 : les questions regroupées par bien', () => {
  it('A~B et B~C font un groupe de trois, la question la plus ancienne d’abord', () => {
    expect(
      duplicateGroupsOf([
        link('d', 'e', 5),
        link('b', 'c', 9),
        link('a', 'b', 2),
      ])
    ).toEqual([
      { ids: ['a', 'b', 'c'], askedAt: link('', '', 2).askedAt },
      { ids: ['d', 'e'], askedAt: link('', '', 5).askedAt },
    ])
    expect(duplicateGroupsOf([])).toEqual([])
  })

  it('une question qui relie deux groupes les réunit', () => {
    expect(
      duplicateGroupsOf([
        link('a', 'b', 1),
        link('c', 'd', 2),
        link('b', 'c', 3),
        link('a', 'd', 3),
      ])
    ).toEqual([{ ids: ['a', 'b', 'c', 'd'], askedAt: link('', '', 1).askedAt }])
  })

  it('un groupe garde son identité quel que soit l’ordre, et se montre par dix', () => {
    expect(duplicateGroupKey(['b', 'a'])).toBe(duplicateGroupKey(['a', 'b']))
    const many = Array.from({ length: 12 }, (_, i) => `f${i}`)
    expect(duplicateGroupShown(many)).toEqual({
      ids: many.slice(0, 10),
      hidden: 2,
    })
  })

  it('le résumé compte les biens et les fiches', () => {
    expect(duplicateGroupsSummary([])).toBe('Aucun doublon à confirmer')
    expect(duplicateGroupsSummary([3])).toBe(
      '1 bien en double à confirmer, 3 fiches'
    )
    expect(duplicateGroupsSummary([3, 2])).toBe(
      '2 biens en double à confirmer, 5 fiches'
    )
  })

  it('« Ce qui t’attend » les compte avant le tri', () => {
    const agenda = workflowOverview({
      viewerId: 'm',
      decideTogether: false,
      activeMembers: [{ id: 'm', displayName: 'Richard' }],
      listings: [
        {
          id: 'a',
          status: 'to_validate',
          fit: { level: 'in', kept: null },
          plannedVisits: 0,
          viewerRated: false,
          lastOffer: null,
          decision: null,
        },
      ],
      proposals: [],
      duplicateGroups: 2,
    }).agenda
    expect(agenda.map(i => i.key)).toEqual(['duplicates', 'to_sort'])
    expect(agenda[0]).toMatchObject({
      count: 2,
      label: 'biens en double à confirmer',
      stage: null,
    })
    expect(agendaActionLabel('duplicates')).toBe('Comparer')
  })
})

describe('lot 36 : la fiche à garder', () => {
  it('la plus avancée, sinon la plus suivie, sinon la plus complète', () => {
    expect(
      suggestKeepAmong([
        facts(),
        facts({ id: 'b', status: 'visited' }),
        facts({ id: 'c', status: 'to_visit' }),
      ])
    ).toEqual({ id: 'b', reason: 'c’est la plus avancée dans le parcours' })
    expect(
      suggestKeepAmong([
        facts(),
        facts({
          id: 'b',
          counts: { ...facts().counts, agencyRequests: 1 },
        }),
      ]).id
    ).toBe('b')
    expect(
      suggestKeepAmong([
        facts(),
        facts({ id: 'b', filledFields: 14 }),
        facts({ id: 'c', locationPrecision: 'exact' }),
      ])
    ).toEqual({ id: 'b', reason: 'c’est la plus complète' })
  })

  it('jamais une fiche qui ne peut pas absorber les autres', () => {
    const waiting = facts({
      id: 'v',
      title: 'V',
      status: 'to_validate',
      neverKept: true,
    })
    const sold = facts({ id: 's', title: 'S', status: 'sold_or_withdrawn' })
    expect(mergeGroupRefusal(waiting, [waiting, sold])).toContain(
      'garde plutôt la fiche suivie'
    )
    expect(suggestKeepAmong([waiting, sold])).toEqual({
      id: 's',
      reason: 'c’est la seule qui peut absorber les autres',
    })
    expect(suggestKeepAmong([])).toEqual({ id: '', reason: '' })
    expect(suggestKeepAmong([waiting])).toEqual({ id: 'v', reason: '' })
  })

  it('les liens s’additionnent sur tout le groupe', () => {
    const heavy = (id: string) =>
      facts({ id, counts: { ...facts().counts, links: 8 } })
    expect(mergeGroupRefusal(heavy('a'), [heavy('a'), heavy('b')])).toBeNull()
    expect(mergeGroupRefusal(heavy('a'), [heavy('b'), heavy('c')])).toContain(
      'Retire des liens'
    )
    // Personne ne peut : la règle ordinaire, l'interface dira le refus.
    expect(suggestKeepAmong([heavy('a'), heavy('b'), heavy('c')]).id).toBe('a')
  })

  it('compte les caractéristiques renseignées', () => {
    expect(mergeFilledFields({ surface: 60, syndic: '', rooms: null })).toBe(1)
    expect(isEmptyMergeValue([])).toBe(true)
    expect(isEmptyMergeValue(0)).toBe(false)
  })
})

describe('lot 36 : les valeurs retenues', () => {
  const conflict = (
    field: string,
    values: [string, string, FieldSource | null, number?][]
  ): DuplicateFieldConflict => ({
    field,
    label: field,
    values: values.map(([listingId, text, source, size]) => ({
      listingId,
      text,
      source,
      size: size ?? 0,
    })),
  })

  it('relève les champs qui diffèrent, avec leur provenance', () => {
    const conflicts = duplicateFieldConflicts([
      {
        id: 'a',
        values: {
          surface: 61,
          rooms: 3,
          description: 'x'.repeat(400),
          portalPhotos: ['https://exemple.invalid/1.jpg'],
        },
        fieldSources: { surface: { source: 'user' } },
      },
      {
        id: 'b',
        values: {
          surface: 60,
          rooms: 3,
          dpeClass: 'D',
          description: `${'x'.repeat(400)}y`,
          portalPhotos: ['https://exemple.invalid/2.jpg'],
        },
        fieldSources: {},
      },
    ])
    expect(conflicts.map(c => c.field)).toEqual(['description', 'surface'])
    expect(conflicts[1]?.values).toEqual([
      { listingId: 'a', text: '61 m²', size: 0, source: 'user' },
      { listingId: 'b', text: '60 m²', size: 0, source: null },
    ])
  })

  it('la source la plus sûre l’emporte, sinon la fiche gardée', () => {
    const fields = [
      conflict('surface', [
        ['a', '61 m²', 'ai'],
        ['b', '60 m²', 'user'],
      ]),
      conflict('rooms', [
        ['b', '3', null],
        ['a', '4', 'listing'],
      ]),
      conflict('description', [
        ['a', 'court', 'user', 40],
        ['b', 'long', 'ai', 900],
      ]),
    ]
    expect(preferredFieldOwners(fields, 'a')).toEqual({
      surface: 'b',
      rooms: 'a',
      description: 'b',
    })
    expect(preferredFieldOwners(fields, 'b').rooms).toBe('b')
  })

  it('un DPE vient d’une seule fiche', () => {
    const fields = [
      conflict('dpeClass', [
        ['a', 'D', 'ai'],
        ['b', 'C', 'open_data'],
      ]),
      conflict('dpeConsumption', [
        ['a', '180', 'user'],
        ['b', '150', 'ai'],
      ]),
      conflict('dpeDate', [
        ['a', '2024', 'ai'],
        ['c', '2023', 'ai'],
      ]),
    ]
    expect(preferredFieldOwners(fields, 'a')).toEqual({
      dpeClass: 'b',
      dpeConsumption: 'b',
      dpeDate: 'b',
    })
  })

  it('les choix ne gardent que les fiches fusionnées, et ceux du membre', () => {
    const sides = [
      side(),
      side({ id: 'b', locationPrecision: 'exact' }),
      side({ id: 'c', locationPrecision: 'exact', manualPoint: true }),
    ]
    const fields = [
      conflict('surface', [
        ['a', '61 m²', 'ai'],
        ['b', '60 m²', 'user'],
        ['c', '59 m²', 'user'],
      ]),
      conflict('rooms', [
        ['b', '3', null],
        ['c', '4', null],
      ]),
    ]
    expect(
      mergeChoices({ fields, sides, keepId: 'a', included: ['a', 'b'] })
    ).toEqual({ surface: 'b', rooms: 'b', location: 'b' })
    expect(
      mergeChoices({
        fields,
        sides,
        keepId: 'a',
        included: ['a', 'b', 'c'],
        overrides: { surface: 'a', location: 'a', rooms: 'x' },
      })
    ).toEqual({ surface: 'a', rooms: 'b', location: 'a' })
  })

  it('un champ choisi remplace, l’ancienne valeur reste pour annuler', () => {
    const plan = mergeFieldPlan(
      { surface: 61, rooms: 3 },
      { surface: 60, rooms: 4 },
      new Set(['surface'])
    )
    expect(plan.replaced).toEqual({ surface: { before: 61, after: 60 } })
    expect(plan.taken.map(l => l.field)).toEqual(['surface'])
    expect(plan.differences.map(l => l.field)).toEqual(['rooms'])
    expect(plan.values).toEqual({})
  })

  it('deux longs textes au même début restent un choix possible', () => {
    const long = 'Bel appartement lumineux. '.repeat(30)
    const values = [{ description: long }, { description: `${long}Cave.` }]
    expect(mergeFieldPlan(values[0]!, values[1]!).differences).toEqual([])
    expect(
      mergeFieldPlan(values[0]!, values[1]!, new Set(['description'])).replaced
    ).toHaveProperty('description')
  })
})

describe('lot 36 : photos, lieu et notes', () => {
  const url = (name: string) => `https://exemple.invalid/photos/${name}.jpg`

  it('réunit les photos sans doublon, dans la limite', () => {
    expect(
      mergedPortalPhotos(
        [url('1'), url('2')],
        [`${url('2')}?w=1200`, url('3'), url('3')]
      )
    ).toEqual({ photos: [url('1'), url('2'), url('3')], added: 1, dropped: 0 })
    expect(mergedPortalPhotos([url('1')], [url('1')])).toBeNull()
    expect(mergedPortalPhotos(['pas un lien'], ['pas un lien'])).toBeNull()
    const full = Array.from({ length: PORTAL_PHOTOS_MAX }, (_, i) =>
      url(`f${i}`)
    )
    expect(mergedPortalPhotos(full, [url('x')])).toMatchObject({
      added: 0,
      dropped: 1,
    })
    const none = mergeFieldPlan(
      { portalPhotos: full },
      { portalPhotos: [url('x')] }
    )
    expect(none.photos).toEqual({ added: 0, dropped: 1 })
    expect(none.replaced).toEqual({})
    expect(
      mergeFieldPlan({ portalPhotos: [url('1')] }, { portalPhotos: [url('1')] })
        .photos
    ).toEqual({ added: 0, dropped: 0 })
  })

  const place = (over: Partial<MergeLocation> = {}): MergeLocation => ({
    addressRaw: null,
    addressNormalized: null,
    banId: null,
    commune: 'Bordeaux',
    inseeCode: '33063',
    district: null,
    point: { type: 'Point', coordinates: [-0.6, 44.85] },
    precision: 'district',
    placement: null,
    ...over,
  })
  const manual = { method: 'manual' } as unknown as MergeLocation['placement']

  it('reprend un repère mieux placé, avec son adresse', () => {
    const plan = mergeLocationPlan(
      place({ district: 'Caudéran' }),
      place({ precision: 'exact', addressRaw: '1 rue Exemple', banId: 'x' })
    )
    expect(plan.take).toBe(true)
    expect(plan.texts).toEqual({ addressRaw: '1 rue Exemple', banId: 'x' })
    expect(plan.text).toBe(
      'L’adresse et le repère viennent de l’autre fiche, mieux placée : 1 rue Exemple (adresse exacte), au lieu de Caudéran, Bordeaux (au quartier).'
    )
  })

  it('reprend un repère quand la gardée n’en a pas', () => {
    const plan = mergeLocationPlan(
      place({ point: null, precision: null, commune: null }),
      place({ commune: null, precision: null })
    )
    expect(plan.take).toBe(true)
    expect(plan.text).toContain('repère sans adresse')
  })

  it('ne touche pas à un repère posé à la main, ni à un aussi précis', () => {
    expect(
      mergeLocationPlan(
        place({ placement: manual }),
        place({ precision: 'exact', addressRaw: '1 rue Exemple', banId: 'x' })
      )
    ).toEqual({
      take: false,
      texts: { addressRaw: '1 rue Exemple' },
      text: null,
    })
    expect(mergeLocationPlan(place(), place()).take).toBe(false)
    expect(mergeLocationPlan(place(), place({ placement: manual })).take).toBe(
      true
    )
  })

  it('suit le choix du membre, jamais vers une fiche sans repère', () => {
    const chosen = mergeLocationPlan(
      place({ precision: 'exact', commune: null }),
      place({ district: 'Caudéran' }),
      true
    )
    expect(chosen.take).toBe(true)
    expect(chosen.text).toContain('choisie')
    expect(
      mergeLocationPlan(place(), place({ precision: 'exact' }), false).take
    ).toBe(false)
    expect(mergeLocationPlan(place(), place({ point: null }), true).take).toBe(
      false
    )
  })

  it('le lieu retenu d’un groupe suit la même règle', () => {
    const a = side()
    expect(
      preferredLocationOwner(
        [a, side({ id: 'b', locationPrecision: 'street' }), side({ id: 'c' })],
        'a'
      )
    ).toBe('b')
    expect(
      preferredLocationOwner(
        [
          side({ manualPoint: true }),
          side({ id: 'b', locationPrecision: 'exact' }),
        ],
        'a'
      )
    ).toBe('a')
    expect(
      preferredLocationOwner(
        [
          side({ locationPrecision: null }),
          side({ id: 'b', locationPrecision: null }),
        ],
        'a'
      )
    ).toBe('a')
    expect(preferredLocationOwner([], 'a')).toBe('a')
  })

  it('recopie la raison d’écart avec les notes', () => {
    expect(mergedNotes(null, null, 'B', ' Trop bruyant ')?.notes).toContain(
      'Écartée avant la fusion : Trop bruyant'
    )
    expect(mergedNotes(null, null, 'B', ' ')).toBeNull()
  })

  it('dit ce qui a rejoint la fiche', () => {
    const counts = {
      links: 0,
      sellers: 0,
      visits: 0,
      offers: 0,
      opinions: 0,
      tasks: 0,
      agencyRequests: 0,
      fields: 0,
      notes: false,
      photos: 3,
      prices: 2,
      studies: 1,
      location: true,
    }
    expect(mergeMoveLines(counts)).toEqual([
      '3 photos du portail',
      '2 changements de prix, avec leur source',
      '1 scénario ou loyer comparable',
      'son adresse et son repère',
    ])
    expect(mergeMoveLines({ ...counts, prices: 1 })[1]).toBe(
      '1 changement de prix, avec sa source'
    )
    expect(mergeSummaryText('B', counts)).toBe(
      'Fusionnée avec « B » : 3 photos, adresse et repère repris'
    )
  })

  it('le journal garde les valeurs non retenues', () => {
    const line = describeMergeActivity(
      'listing.merged',
      null,
      {
        absorbedTitle: 'B',
        summary: 'Fusionnée avec « B » : 1 lien',
        notRetained: [
          { field: 'surface', label: 'Surface', kept: '61 m²', other: '60 m²' },
          { field: 3 },
          'x',
        ],
      },
      () => []
    )
    expect(line?.changes[0]).toEqual({
      field: 'surface',
      label: 'Surface (autre fiche)',
      before: '60 m²',
      after: '61 m²',
    })
    expect(line?.changes).toHaveLength(2)
  })
})

describe('lot 36 : comparer sans ouvrir de portail', () => {
  it('met les faits côte à côte et dit ceux qui diffèrent', () => {
    const rows = duplicateFactRows([
      side({
        sellers: [
          {
            sellerType: 'agency',
            sellerName: '[Exemple] Bastide',
            sellerReference: 'EX-1',
          },
        ],
      }),
      side({
        id: 'b',
        price: 219_000,
        floor: 0,
        floorsTotal: null,
        bedrooms: 1,
        annualCharges: null,
        constructionYear: null,
        surface: null,
        address: '1 rue Exemple',
        locationPrecision: 'exact',
      }),
      side({ id: 'c', rooms: 2, bedrooms: null, floor: null }),
      side({ id: 'd', rooms: null }),
    ])
    const get = (key: string) => rows.find(r => r.key === key)
    expect(get('price')?.values.map(n)).toEqual([
      '214 000 €',
      '219 000 €',
      '214 000 €',
      '214 000 €',
    ])
    expect(get('price')?.differs).toBe(true)
    expect(get('surface')).toMatchObject({ differs: false })
    expect(get('rooms')?.values).toEqual([
      '3, dont 2 chambres',
      '3, dont 1 chambre',
      '2',
      null,
    ])
    expect(get('floor')?.values).toEqual(['2 sur 4', 'RDC', null, '2 sur 4'])
    expect(get('place')?.values[1]).toBe(
      '1 rue Exemple, Bordeaux (adresse exacte)'
    )
    expect(get('seller')?.values).toEqual([
      '« [Exemple] Bastide », réf. EX-1',
      null,
      null,
      null,
    ])
    expect(
      duplicateFactRows([side({ dpeClass: null })]).some(r => r.key === 'dpe')
    ).toBe(false)
    expect(
      duplicatePlaceText(side({ commune: null, district: null }))
    ).toBeNull()
    expect(duplicatePlaceText(side({ locationPrecision: null }))).toBe(
      'Caudéran, Bordeaux'
    )
  })

  it('l’extrait se coupe à un mot', () => {
    expect(descriptionExcerpt(null)).toBeNull()
    expect(descriptionExcerpt('  Bel   appartement ')).toBe('Bel appartement')
    expect(descriptionExcerpt('Bel appartement lumineux', 18)).toBe(
      'Bel appartement…'
    )
    expect(descriptionExcerpt('x'.repeat(30), 10)).toBe(`${'x'.repeat(9)}…`)
  })

  it('laisse de côté la fiche déjà dite distincte', () => {
    const sides = [side(), side({ id: 'b' }), side({ id: 'c' })]
    const pairs = [pair('a', 'b'), pair('c', 'a', 'distinct')]
    expect(defaultAbsorbed(sides, pairs, 'a')).toEqual(['b'])
    // « c » a été dite distincte de « a », déjà prise.
    expect(defaultAbsorbed(sides, pairs, 'b')).toEqual(['a'])
    expect(duplicatePairView(pairs, 'a', 'c')?.verdict).toBe('distinct')
    expect(duplicatePairView(pairs, 'b', 'c')).toBeNull()
  })

  it('« C’est la même » sans réglage : la fiche suggérée, sans la distincte', () => {
    const sides = [
      side(),
      side({ id: 'b', locationPrecision: 'exact' }),
      side({ id: 'c' }),
    ]
    expect(
      defaultMergeRequest({
        sides,
        pairs: [pair('a', 'b'), pair('a', 'c', 'distinct')],
        fields: [],
        suggestedKeepId: 'a',
      })
    ).toEqual({ keepId: 'a', absorbedIds: ['b'], choices: { location: 'b' } })
  })

  it('« des biens différents » : tout le groupe, ou une seule fiche à part', () => {
    expect(distinctPairs(['a', 'b', 'c'])).toHaveLength(3)
    expect(distinctPairs(['a', 'b', 'c'], 'b')).toEqual([
      { listingId: 'b', otherId: 'a' },
      { listingId: 'b', otherId: 'c' },
    ])
    expect(distinctPairsText(1)).toContain('Deux biens différents')
    expect(distinctPairsText(3)).toContain('Des biens différents')
    expect(mergedGroupText('A', 1)).toBe(
      'Les deux fiches sont réunies dans « A »'
    )
    expect(mergedGroupText('A', 2)).toBe('3 fiches réunies dans « A »')
  })

  it('refuse ou prévient avant de fusionner', () => {
    const sides = [
      side(),
      side({ id: 'b', title: 'B', status: 'discarded' }),
      side({ id: 'v', title: 'V', status: 'to_validate', neverKept: true }),
    ]
    expect(duplicateMergeCheck(sides, 'x', ['a']).refusal).toContain('garder')
    expect(duplicateMergeCheck(sides, 'a', []).refusal).toContain('au moins')
    expect(duplicateMergeCheck(sides, 'a', ['b'])).toEqual({
      refusal: null,
      warning: null,
    })
    expect(duplicateMergeCheck(sides, 'v', ['a']).refusal).toContain(
      'jamais été gardée'
    )
    expect(duplicateMergeCheck(sides, 'b', ['a']).warning).toContain(
      'encore suivie'
    )
  })
})

describe('lot 36 : les sources', () => {
  const now = new Date('2026-12-20T12:00:00.000Z')
  const source = (over: Partial<LinkState> = {}): LinkState => ({
    id: 'l1',
    portal: 'leboncoin',
    url: 'https://www.leboncoin.fr/ad/ventes_immobilieres/0000000101',
    normalizedUrl: 'leboncoin.fr/ad/ventes_immobilieres/0000000101',
    price: 214_000,
    priceAt: null,
    online: true,
    offlineSince: null,
    lastSeenOnlineAt: '2026-12-19T12:00:00.000Z',
    lastCheckedAt: null,
    createdAt: '2026-12-01T12:00:00.000Z',
    origin: 'original',
    ...over,
  })
  const seller = {
    sellerType: 'agency' as const,
    sellerName: '[Exemple] Bastide',
    sellerReference: 'EX-1',
  }

  it('compte et dit celles qui ne sont plus en ligne', () => {
    expect(sourceCountText(0)).toBe('Aucune source')
    expect(sourceCountText(1)).toBe('1 source')
    expect(sourcesText([source(), source()])).toBe('2 sources')
    expect(sourcesText([source(), source({ online: false })])).toBe(
      '2 sources, dont 1 plus en ligne'
    )
    expect(sourcesText([source({ online: false })])).toBe(
      '1 source, plus en ligne'
    )
  })

  it('donne le portail, le prix, l’agence, la date et l’état', () => {
    const lines = listingSources(
      [
        source(),
        source({
          id: 'l2',
          portal: 'seloger',
          price: 219_000,
          readSellerName: '[Exemple] Chartrons',
        }),
        source({
          id: 'l3',
          price: null,
          online: false,
          offlineSince: '2026-12-04T12:00:00.000Z',
          readReference: 'EX-9',
        }),
      ],
      { principal: seller, others: [] },
      now
    )
    expect(n(lines[0]?.priceText)).toBe('214 000 €')
    // Plusieurs liens, agence non lue sur celui-ci : rien n'est inventé.
    expect(lines[0]).toMatchObject({ sellerText: null, stateText: 'vue hier' })
    expect(n(lines[1]?.gapText)).toBe('+5 000 € : frais inclus ?')
    expect(lines[1]?.sellerText).toBe('« [Exemple] Chartrons »')
    expect(lines[2]).toMatchObject({
      priceText: 'prix à relever',
      online: false,
      sellerText: 'Agence à préciser, réf. EX-9',
    })
  })

  it('un seul lien et un seul vendeur : c’est le sien', () => {
    const one = (principal = seller, others: (typeof seller)[] = []) =>
      listingSources([source()], { principal, others }, now)[0]?.sellerText
    expect(one()).toBe('« [Exemple] Bastide », réf. EX-1')
    expect(one(seller, [seller])).toBeNull()
    expect(
      listingSources(
        [source()],
        {
          principal: {
            sellerType: 'unknown',
            sellerName: null,
            sellerReference: null,
          },
          others: [],
        },
        now
      )[0]?.sellerText
    ).toBeNull()
  })
})

describe('ADR 0057 : la comparaison complète', () => {
  const figures = {
    pricePerM2: 3508,
    targetRent: 800,
    rentEstimated: true,
    targetPrice: 165_000,
    grossYield: 0.045,
    verdict: 'to_dig' as const,
  }
  const unknown = {
    pricePerM2: null,
    targetRent: null,
    rentEstimated: false,
    targetPrice: null,
    grossYield: null,
    verdict: null,
  }

  it('dit les calculs de chaque fiche, sans rien inventer ni marquer d’écart', () => {
    const rows = duplicateFigureRows([
      side({ figures }),
      side({ id: 'b', figures: unknown }),
      side({ id: 'c', figures: { ...figures, rentEstimated: false } }),
    ])
    const values = (key: string) =>
      rows.find(row => row.key === key)?.values.map(v => v && n(v))
    expect(values('pricePerM2')).toEqual(['3 508 €/m²', null, '3 508 €/m²'])
    expect(values('targetRent')).toEqual([
      '800 €/mois (estimé)',
      null,
      '800 €/mois',
    ])
    expect(values('targetPrice')?.[0]).toBe('165 000 €')
    expect(values('grossYield')?.[0]).toBe('4,5 %')
    expect(values('verdict')).toEqual(['À creuser', 'À confirmer', 'À creuser'])
    expect(rows.every(row => !row.differs)).toBe(true)
  })

  it('compare les faits, montre les textes libres sans les dire différents', () => {
    const rows = duplicateFactRows([
      side({
        heatingType: 'gaz',
        cellar: true,
        propertyTax: 1200,
        lotsCount: 40,
      }),
      side({ heatingType: 'gaz individuel', cellar: false, lotsCount: 40 }),
    ])
    const row = (key: string) => rows.find(r => r.key === key)
    expect(row('heating')).toMatchObject({
      values: ['gaz', 'gaz individuel'],
      differs: false,
    })
    expect(row('cellar')).toMatchObject({
      values: ['Oui', 'Non'],
      differs: true,
    })
    expect(row('lots')?.differs).toBe(false)
    expect(row('tax')?.values[1]).toBeNull()
    expect(row('parking')).toBeUndefined()
  })
})

describe('ADR 0059 : la fiche gardée se choisit sans impasse, et se complète', () => {
  const card = (id: string, over: Partial<DuplicateSide> = {}) =>
    side({ id, neverKept: false, ...over })

  it('une jamais gardée ne se choisit pas à la place d’une suivie', () => {
    const kept = card('a')
    const found = card('b', { neverKept: true })
    const other = card('c', { neverKept: true })
    expect(keepChoiceRefusal(kept, [kept, found])).toBeNull()
    expect(keepChoiceRefusal(found, [kept, found])).toContain('Jamais gardée')
    expect(keepChoiceRefusal(found, [found, other])).toBeNull()
    expect(keepChoiceRefusal(found, [found])).toBeNull()
    // À trois, deux jamais gardées se réunissent sans la suivie.
    expect(keepChoiceRefusal(found, [kept, found, other])).toBeNull()
    expect(defaultAbsorbed([kept, found, other], [], 'b')).toEqual(['c'])
    expect(defaultAbsorbed([kept, found, other], [], 'a')).toEqual(['b', 'c'])
  })

  it('dit ce qui manque à la gardée et quelle fiche l’apporte', () => {
    const agency = {
      sellerType: 'agency' as const,
      sellerName: '[Exemple] Agence du Parc',
      sellerReference: null,
    }
    const { figures } = card('a')
    const keep = card('a', {
      district: null,
      commune: null,
      locationPrecision: null,
      values: { dpeClass: 'D', rooms: 3 },
      sellers: [agency],
    })
    const second = card('b', {
      values: { dpeConsumption: 210, rooms: 4, propertyTax: 1_100 },
      description: 'Texte fictif. '.repeat(20),
      photos: ['https://exemple.invalid/b/1.jpg'],
      sellers: [{ ...agency, sellerReference: 'EX-1' }],
      figures: { ...figures, targetRent: 900 },
    })
    const third = card('c', {
      values: { propertyTax: 1_300, cellar: true },
      figures: { ...figures, targetRent: 950 },
    })
    const lines = mergeGroupFillLines([keep, second, third], 'a', ['b', 'c'])
    expect(lines.map(line => [line.field, line.listingId])).toEqual([
      ['description', 'b'],
      ['dpeConsumption', 'b'],
      ['propertyTax', 'b'],
      ['portalPhotos', 'b'],
      ['location', 'b'],
      ['rentalPlan.targetRent', 'b'],
      ['seller', 'b'],
      ['cellar', 'c'],
    ])
    const text = (field: string) =>
      lines.find(line => line.field === field)?.text ?? ''
    expect(text('description').length).toBeLessThan(100)
    expect(text('portalPhotos')).toBe('1')
    expect(text('seller')).toContain('EX-1')
  })

  it('ne dit rien quand rien ne manque, et suit les valeurs choisies', () => {
    const keep = card('a', { values: { dpeClass: 'E' } })
    const other = card('b', { values: { dpeClass: 'D', dpeConsumption: 210 } })
    expect(mergeGroupFillLines([keep, other], 'a', ['b'])).toEqual([])
    expect(
      mergeGroupFillLines([keep, other], 'a', ['b'], { dpeClass: 'b' }).map(
        line => line.field
      )
    ).toEqual(['dpeConsumption'])
    expect(mergeGroupFillLines([keep], 'z', ['a'])).toEqual([])
    expect(mergeGroupFillLines([keep], 'a', ['z'])).toEqual([])
  })
})
