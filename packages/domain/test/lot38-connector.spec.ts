import { describe, expect, it } from 'vitest'
import { NextStepSchema, UpdateWorklistSchema } from '@apart/contracts'
import type {
  DuplicatePairView,
  DuplicateQuestionSide,
  DuplicateSide,
  ExplorationPortal,
  PlannedSearch,
  SearchBrief,
  UpdateWorklist,
  WorklistItem,
  WorklistLinkFacts,
  WorklistListingFacts,
} from '@apart/contracts'
import {
  blockedPortalsOf,
  briefSteps,
  checkAppliedSteps,
  checkPreviewSteps,
  connectorInstructions,
  describeDuplicateSide,
  describePendingDuplicates,
  describeNextSteps,
  duplicateQuestionSteps,
  linkSteps,
  listingWrittenSteps,
  pendingDuplicateOf,
  pagesToOpen,
  plannedSearches,
  recordSteps,
  refusalHint,
  searchSteps,
  searchStopRule,
  step,
  triageSteps,
  updateWorklist,
  validateSteps,
  worklistPriority,
  worklistSteps,
} from '../src/index.js'

/** Lot 38 (ADR 0056) : la liste de travail et les prochaines étapes. */

const NOW = new Date('2026-12-29T12:00:00.000Z')
const ago = (hours: number) =>
  new Date(NOW.getTime() - hours * 3_600_000).toISOString()
const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const plain = (text: string | null | undefined) =>
  (text ?? '').replace(/[\u202f\u00a0]/g, ' ')

const link = (
  n: number,
  over: Partial<WorklistLinkFacts> = {}
): WorklistLinkFacts => ({
  id: uuid(100 + n),
  portal: 'pap',
  url: `https://www.pap.fr/annonces/exemple-r9900${n}`,
  price: null,
  online: true,
  createdAt: ago(30 * 24),
  lastCheckedAt: ago(10 * 24),
  inaccessible: false,
  ...over,
})
const listing = (
  n: number,
  over: Partial<WorklistListingFacts> = {}
): WorklistListingFacts => ({
  id: uuid(n),
  title: `[Exemple] ${n}`,
  status: 'to_study',
  price: 200_000,
  createdAt: ago(30 * 24),
  updatedAt: ago(24),
  lastCheckedAt: ago(10 * 24),
  fitLevel: 'in',
  missing: [],
  links: [link(n)],
  ...over,
})
const work = (
  listings: WorklistListingFacts[],
  over: Partial<Parameters<typeof updateWorklist>[0]['query']> = {},
  rest: Partial<Parameters<typeof updateWorklist>[0]> = {}
): UpdateWorklist =>
  UpdateWorklistSchema.parse(
    updateWorklist({
      listings,
      blocked: [],
      duplicateQuestions: 0,
      now: NOW,
      ...rest,
      query: { staleDays: 7, limit: 5, retryBlocked: false, ...over },
    })
  )

describe('liste de travail', () => {
  it('range par importance, puis de la plus vieille page à la plus récente', () => {
    const list = work([
      listing(1, { fitLevel: 'out' }),
      listing(2, { status: 'to_validate' }),
      listing(3),
      listing(4, {
        lastCheckedAt: null,
        links: [link(4, { lastCheckedAt: null })],
      }),
      listing(5, { status: 'offer_made' }),
      listing(6, { status: 'discarded' }),
    ])
    expect(list.items.map(i => i.listingId)).toEqual([5, 4, 3, 2, 1].map(uuid))
    expect(list.items[0]?.reason).toBe(
      'visite ou offre en cours, 1 page à relire'
    )
    expect(list.items[1]?.links[0]?.why).toMatch(/^jamais relue depuis/)
    expect(list.items[2]?.links[0]?.why).toMatch(/^pas relue depuis/)
    expect(worklistPriority({ status: 'to_study', fitLevel: null })).toBe(
      'tracked'
    )
  })

  it('à égalité, l’ordre est stable', () => {
    const list = work([listing(2), listing(1)])
    expect(list.items.map(i => i.listingId)).toEqual([uuid(1), uuid(2)])
  })

  it('rend tous les liens, ceux à ouvrir d’abord, et dit pourquoi', () => {
    const list = work([
      listing(1, {
        links: [
          link(1, { lastCheckedAt: ago(2) }),
          link(2, { online: false }),
          link(3, { lastCheckedAt: null, createdAt: ago(5) }),
          link(4),
          link(5, { inaccessible: true, lastCheckedAt: ago(20) }),
        ],
      }),
    ])
    const item = list.items[0] as WorklistItem
    expect(item.reason).toContain('2 pages à relire')
    expect(item.links.map(l => [l.linkId, l.open])).toEqual([
      [uuid(104), true],
      [uuid(105), true],
      [uuid(101), false],
      [uuid(102), false],
      [uuid(103), false],
    ])
    expect(item.links.map(l => l.why).join('\n')).toMatch(
      /pas relue.*\npage inaccessible au dernier passage\nrelue le.*\nplus en ligne.*\najoutée le/
    )
  })

  it('un seul lien jamais daté reprend la date de la fiche', () => {
    const facts = listing(1, {
      lastCheckedAt: ago(2),
      links: [link(1, { lastCheckedAt: null })],
    })
    expect(work([facts]).total).toBe(0)
    const two = { ...facts, links: [...facts.links, link(2)] }
    expect(work([two]).items[0]?.links.filter(l => l.open)).toHaveLength(2)
  })

  it('compte à part : sans lien, plus en ligne, portail bloqué, page bloquée', () => {
    const list = work(
      [
        listing(1, { links: [] }),
        listing(2, { links: [link(2, { online: false })] }),
        listing(3, { links: [link(3, { portal: 'seloger' })] }),
        listing(4, {
          links: [
            link(4, {
              portal: 'agence',
              inaccessible: true,
              lastCheckedAt: ago(1),
            }),
          ],
        }),
        listing(5, { links: [link(5, { lastCheckedAt: ago(1) })] }),
      ],
      {},
      { blocked: ['seloger'], duplicateQuestions: 2 }
    )
    expect(list).toMatchObject({
      items: [],
      total: 0,
      remaining: 0,
      waiting: 2,
      blockedPortals: ['seloger'],
      duplicateQuestions: 2,
    })
    expect(list.withoutLink[0]?.listingId).toBe(uuid(1))
    expect(list.offline[0]?.listingId).toBe(uuid(2))
  })

  it('portail débloqué par le membre : la page inaccessible revient', () => {
    const facts = listing(1, {
      links: [link(1, { inaccessible: true, lastCheckedAt: ago(1) })],
    })
    expect(work([facts]).waiting).toBe(1)
    expect(work([facts], { retryBlocked: true }).total).toBe(1)
  })

  it('annonces demandées une à une : relues même récentes, écartées ou hors ligne', () => {
    const list = work(
      [
        listing(1, {
          status: 'discarded',
          links: [link(1, { lastCheckedAt: ago(1) })],
        }),
        listing(2, { links: [link(2, { online: false })] }),
      ],
      { listingIds: [uuid(1), uuid(2)] }
    )
    expect(list.total).toBe(2)
    expect(list.items.find(i => i.listingId === uuid(2))?.links[0]?.why).toBe(
      'plus en ligne au dernier passage'
    )
  })

  it('fournée, reste, et l’annonce en cours d’abord', () => {
    const all = [1, 2, 3].map(n =>
      listing(n, { links: [link(n, { lastCheckedAt: ago(n * 240) })] })
    )
    const list = work(all, { limit: 2 })
    expect(list.items.map(i => i.listingId)).toEqual([uuid(3), uuid(2)])
    expect(list).toMatchObject({ total: 3, remaining: 1 })
    expect(
      work(all, { limit: 1 }, { first: uuid(1) }).items[0]?.listingId
    ).toBe(uuid(1))
  })

  it('portails bloqués : la dernière lecture décide, un site d’agence jamais', () => {
    const at = (
      portal: 'pap' | 'seloger' | 'agence',
      h: number,
      no = true
    ) => ({
      portal,
      inaccessible: no,
      checkedAt: ago(h),
    })
    expect(
      blockedPortalsOf(
        [at('pap', 1), at('pap', 2, false), at('seloger', 3), at('agence', 1)],
        NOW
      )
    ).toEqual(['pap', 'seloger'])
    expect(blockedPortalsOf([at('pap', 2), at('pap', 1, false)], NOW)).toEqual(
      []
    )
    expect(blockedPortalsOf([at('pap', 7)], NOW)).toEqual([])
  })
})

describe('étapes en texte', () => {
  it('une étape, plusieurs, aucune', () => {
    expect(describeNextSteps([])).toBeNull()
    expect(describeNextSteps([step('Lis.')])).toBe('PROCHAINE ÉTAPE : Lis.')
    expect(
      describeNextSteps([
        step('Lis.'),
        step('Écris.', {
          tool: 'update_listing',
          arguments: { listingId: 'x' },
          complete: ['patch'],
          when: 'la page le dit',
        }),
      ])
    ).toBe(
      'PROCHAINES ÉTAPES, dans l’ordre :\n1. Lis.\n2. Si la page le dit : Écris. → update_listing {"listingId":"x"} ; à compléter : patch'
    )
    expect(NextStepSchema.parse(step('Lis.')).tool).toBeNull()
  })
})

type Portals = SearchBrief['criteria'][number]['portals']
const criteria = (
  n: number,
  portals: { portal: string; url: string; enabled?: boolean }[]
) =>
  ({
    id: uuid(n),
    name: `C${n}`,
    portals: portals.map(p => ({
      label: p.portal,
      enabled: true,
      toEnter: [],
      ...p,
    })) as unknown as Portals,
  }) as SearchBrief['criteria'][number]
const run = (
  portal: 'pap' | 'leboncoin',
  status: 'read' | 'blocked' | 'skipped',
  hours: number,
  ids: number[]
) => ({
  finishedAt: ago(hours),
  criteria: ids.map(n => ({ id: uuid(n), name: `C${n}` })),
  portals: [{ portal, status, count: 0, note: null, searchUrl: null }],
})

describe('découverte', () => {
  const pap = { portal: 'pap', url: 'https://pap.test' }
  const lbc = { portal: 'leboncoin', url: 'https://lbc.test' }

  it('réunit les recherches identiques, écarte les portails décochés, range par portail', () => {
    const searches = plannedSearches(
      {
        criteria: [
          criteria(1, [pap, lbc, { ...pap, url: 'x', enabled: false }]),
          criteria(2, [pap]),
        ],
      },
      [],
      NOW
    )
    expect(searches.map(s => [s.portal, s.criteria.length, s.state])).toEqual([
      ['leboncoin', 1, 'todo'],
      ['pap', 2, 'todo'],
    ])
    expect(searches[0]?.since).toBeNull()
  })

  it('état : lue il y a peu, lue pour un critère seulement, bloquée, à refaire', () => {
    const plan = (
      ids: number[],
      ...runs: Parameters<typeof plannedSearches>[1]
    ) =>
      plannedSearches(
        { criteria: ids.map(n => criteria(n, [pap])) },
        runs,
        NOW
      )[0]
    expect(plan([1], run('pap', 'read', 2, [1]))).toMatchObject({
      state: 'done',
      since: ago(2),
    })
    expect(plan([1], run('pap', 'read', 13, [1]))?.state).toBe('todo')
    // Deux critères, lue pour le premier : à lire, sans date commune.
    expect(plan([1, 2], run('pap', 'read', 2, [1]))).toMatchObject({
      state: 'todo',
      since: null,
    })
    expect(
      plan([1, 2], run('pap', 'read', 2, [1]), run('pap', 'read', 40, [2]))
    ).toMatchObject({ state: 'todo', since: ago(40) })
    expect(
      plan([1], run('pap', 'read', 50, [1]), run('pap', 'blocked', 1, [1]))
    ).toMatchObject({ state: 'blocked', since: ago(50) })
    expect(
      plan([1], run('pap', 'skipped', 1, [1]), run('leboncoin', 'read', 1, [1]))
        ?.state
    ).toBe('todo')
    expect(plan([1], run('pap', 'blocked', 7, [1]))?.state).toBe('todo')
  })

  const search = (over: Partial<PlannedSearch> = {}): PlannedSearch => ({
    portal: 'pap',
    label: 'PAP',
    url: 'https://pap.test',
    toEnter: [],
    criteria: [{ id: uuid(1), name: 'C1' }],
    state: 'todo',
    since: null,
    ...over,
  })

  it('sans critère : en créer un ; sinon la première recherche', () => {
    expect(briefSteps([], 0, null).map(s => s.tool)).toEqual([
      null,
      'create_search_criteria',
    ])
    expect(briefSteps([search()], 1, null)[0]?.do).toContain('https://pap.test')
  })

  it('ouvre toutes les recherches du portail, puis trie, ou note le blocage', () => {
    const steps = searchSteps(
      [
        search({ toEnter: ['Bègles'], since: ago(48) }),
        search({ url: 'https://pap.test/2' }),
        search({ portal: 'seloger', label: 'SeLoger' }),
      ],
      uuid(1)
    )
    expect(steps.map(s => s.tool)).toEqual([
      null,
      null,
      'triage_candidates',
      'record_exploration',
      'record_exploration',
    ])
    expect(steps[0]?.do).toContain('règle les filtres Bègles')
    expect(steps[0]?.do).toContain('publiées avant le 2026-12-27')
    expect(steps[2]?.arguments).toEqual({ criteriaIds: [uuid(1)] })
    expect(steps[3]?.do).toContain('il reste SeLoger')
    expect(searchSteps([search()], null)[2]?.do).toContain('il reste le bilan')
    expect(searchStopRule(null)).not.toContain('publiées avant')
  })

  it('plus rien à lire : le bilan nomme les portails bloqués une fois', () => {
    const [only, ...others] = searchSteps(
      [search({ state: 'done' }), search({ state: 'blocked' })],
      null
    )
    expect(others).toEqual([])
    expect(only?.do).toContain('les portails bloqués (PAP)')
    expect(searchSteps([], null)[0]?.do).not.toContain('bloqués')
  })

  it('pages à ouvrir : retenues, pas encore ouvertes ni déjà à valider', () => {
    const item = (
      index: number,
      outcome: 'new' | 'duplicate_probable' | 'out',
      alreadyPending = false
    ) => ({ index, url: `u${index}`, title: 't', outcome, alreadyPending })
    expect(
      pagesToOpen(
        [
          item(0, 'new'),
          item(1, 'duplicate_probable'),
          item(2, 'out'),
          item(3, 'new', true),
          item(4, 'new'),
        ],
        [4]
      ).map(p => p.index)
    ).toEqual([0, 1])
  })

  it('après le tri : ouvrir, puis enregistrer avec le bilan du portail', () => {
    const base = {
      portals: ['pap'] as const,
      count: new Map([['pap', 3]] as const),
      criteriaIds: [uuid(1)],
      runKey: 'cle-exemple',
    }
    expect(triageSteps({ ...base, toOpen: 2 })[0]?.do).toContain(
      'une à une les 2 pages'
    )
    expect(triageSteps({ ...base, toOpen: 1 })[0]?.do).toContain('la page')
    const [blocked, record, ...rest] = triageSteps({
      ...base,
      toOpen: 0,
      criteriaIds: [],
      count: new Map(),
    })
    expect(rest).toEqual([])
    expect(blocked?.when).toContain('captcha')
    expect(record?.arguments).toEqual({
      runKey: 'cle-exemple',
      portals: [{ portal: 'pap', status: 'read', count: 0 }],
    })
    expect(triageSteps({ ...base, toOpen: 0 })[0]?.arguments).toMatchObject({
      criteriaIds: [uuid(1)],
    })
  })

  it('après l’enregistrement : lot plein, fiches à compléter, suite, questions', () => {
    const base = {
      result: { replayed: false },
      incomplete: [],
      full: [] as ExplorationPortal[],
      duplicateQuestions: 0,
      searches: [search({ state: 'done' })],
      criteriaId: null,
    }
    expect(recordSteps(base)).toHaveLength(1)
    const steps = recordSteps({
      ...base,
      full: ['pap'],
      criteriaId: uuid(1),
      duplicateQuestions: 1,
      incomplete: [{ listingId: uuid(2), updatedAt: ago(1), title: 'T2' }],
    })
    expect(steps.map(s => s.tool)).toEqual([
      'update_listing',
      'triage_candidates',
      'record_exploration',
    ])
    expect(
      recordSteps({ ...base, duplicateQuestions: 1 }).map(s => s.tool)
    ).toEqual([null, 'find_duplicates'])
    expect(recordSteps({ ...base, full: ['pap'] })[0]?.arguments).toEqual({})
    // Tant qu'il reste un portail, les questions attendent le bilan.
    expect(
      recordSteps({
        ...base,
        searches: [search()],
        duplicateQuestions: 1,
      }).some(s => s.tool === 'find_duplicates')
    ).toBe(false)
  })
})

describe('mise à jour', () => {
  const empty = work([])

  it('la première page, ce qui manque, puis rappeler la liste', () => {
    const list = work([listing(1, { missing: ['étage'] }), listing(2)], {
      limit: 1,
    })
    const steps = worklistSteps(list, { staleDays: 7 })
    expect(steps.map(s => s.tool)).toEqual([
      null,
      'apply_listing_check',
      'apply_listing_check',
      'get_update_worklist',
    ])
    expect(steps[0]?.do).toContain('la fiche n’a pas : étage')
    expect(steps[1]?.arguments).toMatchObject({
      listingId: uuid(1),
      linkId: uuid(101),
      expectedPrice: 200_000,
    })
    expect(steps[2]?.arguments.outcome).toBe('inaccessible')
    expect(steps[3]?.arguments).toEqual({})
    expect(steps[3]?.do).toContain('1 annonce après')
    const last = worklistSteps(work([listing(1)]), { staleDays: 3 })
    expect(last[3]?.arguments).toEqual({ staleDays: 3 })
    expect(last[3]?.do).toContain('pour le bilan')
    expect(
      worklistSteps(list, { staleDays: 7, listingIds: [uuid(1)] })
    ).toHaveLength(3)
  })

  it('bilan : disparues à confirmer, jamais gardée comprise, blocage, questions', () => {
    const steps = worklistSteps(
      {
        ...empty,
        waiting: 1,
        blockedPortals: ['seloger'],
        duplicateQuestions: 2,
        offline: [
          { listingId: uuid(1), title: 'A', status: 'to_visit' },
          { listingId: uuid(2), title: 'B', status: 'to_validate' },
        ],
      },
      { staleDays: 7 }
    )
    expect(steps.map(s => s.tool)).toEqual([
      null,
      null,
      'set_listing_status',
      'set_listing_status',
      'get_update_worklist',
      'find_duplicates',
    ])
    expect(steps[0]?.do).toContain('1 annonce en attente')
    expect(steps[2]).toMatchObject({
      arguments: { status: 'sold_or_withdrawn', expectedStatus: 'to_visit' },
      complete: ['confirmedInChat'],
    })
    expect(steps[3]).toMatchObject({
      arguments: {
        status: 'sold_or_withdrawn',
        expectedStatus: 'to_validate',
      },
      complete: ['confirmedInChat'],
    })
    expect(steps[4]?.when).toContain('SeLoger')
    expect(
      worklistSteps({ ...empty, waiting: 1 }, { staleDays: 7 })[1]?.when
    ).toContain('la page')
    expect(worklistSteps(empty, { staleDays: 7 })).toHaveLength(1)
  })

  it('après une vérification à blanc : enregistrer avec ses garde-fous', () => {
    const guards = { expectedUpdatedAt: ago(1), expectedPrice: 1 }
    const base = { listingId: uuid(1), guards, link: null, problem: null }
    expect(checkPreviewSteps(base)[0]?.arguments).toEqual({
      listingId: uuid(1),
      ...guards,
    })
    const broken = checkPreviewSteps({
      ...base,
      problem: 'aucune valeur',
      link: { id: uuid(9) } as Parameters<typeof checkPreviewSteps>[0]['link'],
    })[0]
    expect(broken?.arguments.linkId).toBe(uuid(9))
    expect(broken?.do).toContain('aucune valeur')
  })

  it('après une vérification : compléter, statut proposé, autre page de la même annonce', () => {
    const two = listing(1, { links: [link(1), link(2)] })
    const base = {
      listingId: uuid(1),
      updatedAt: ago(0),
      read: true,
      missing: ['étage'],
      suggestion: null,
      list: work([two]),
    }
    const same = checkAppliedSteps(base)
    expect(same.map(s => s.tool)).toEqual([
      'update_listing',
      null,
      'apply_listing_check',
      'apply_listing_check',
    ])
    expect(same[2]?.do).toContain('celui rendu par update_listing')
    expect(same[1]?.when).toBeNull()
    const quiet = checkAppliedSteps({ ...base, missing: [] })
    expect(quiet[1]?.do).not.toContain('celui rendu')

    const other = checkAppliedSteps({
      ...base,
      read: false,
      list: work([listing(2)]),
      suggestion: {
        listingId: uuid(1),
        title: 'A',
        currentStatus: 'to_study',
        status: 'sold_or_withdrawn',
        reason: 'x',
      },
    })
    expect(other[0]).toMatchObject({ tool: null, when: null })
    expect(other[1]?.tool).toBe('set_listing_status')
    expect(other[2]?.when).toBe('tu fais la tournée')
    expect(checkAppliedSteps({ ...base, list: empty }).at(-1)?.do).toContain(
      'Fais le bilan'
    )
    expect(listingWrittenSteps()[1]?.tool).toBe('get_update_worklist')
  })
})

describe('« voici une adresse »', () => {
  const item = work([listing(1, { links: [link(1), link(2)] })])
    .items[0] as WorklistItem

  it('jamais vue : créer si le membre le demande, sinon à valider', () => {
    const steps = linkSteps({
      verdict: 'unknown',
      url: 'https://pap.test/1',
      item: null,
      listingId: null,
    })
    expect(steps.map(s => s.tool)).toEqual([
      null,
      'create_listing',
      'triage_candidates',
      null,
    ])
  })

  it('connue : la page donnée d’abord, à défaut une page à relire', () => {
    const at = (url: string, links = item.links) =>
      linkSteps({
        verdict: 'tracked',
        url,
        item: { ...item, links },
        listingId: uuid(1),
      })[1]?.arguments.linkId
    expect(at(link(2).url)).toBe(uuid(102))
    expect(at('https://ailleurs.test/x')).toBe(uuid(101))
    expect(
      at(
        'https://ailleurs.test/x',
        item.links.map(l => ({ ...l, open: false }))
      )
    ).toBe(uuid(101))
  })

  it('écartée : le dire, ne pas recréer ; sans lien : lire la fiche', () => {
    const discarded = linkSteps({
      verdict: 'discarded',
      url: 'x',
      item,
      listingId: uuid(1),
    })
    expect(discarded[0]).toMatchObject({
      tool: 'get_listing',
      when: 'il veut revoir la fiche',
    })
    expect(
      linkSteps({
        verdict: 'tracked',
        url: 'x',
        item: null,
        listingId: null,
      })[0]
    ).toMatchObject({ do: 'Lis la fiche.', arguments: {}, when: null })
  })
})

describe('choix du membre', () => {
  const side = (
    n: number,
    over: Partial<DuplicateQuestionSide> = {}
  ): DuplicateQuestionSide => ({
    listingId: uuid(n),
    title: `[Exemple] ${n}`,
    status: 'to_study',
    price: 200_000,
    surface: 62,
    rooms: 3,
    floor: 1,
    commune: 'Talence',
    sellerName: '[Exemple] Agence',
    sellerReference: 'EX-1',
    url: 'https://pap.test/1',
    createdAt: ago(n),
    updatedAt: ago(1),
    ...over,
  })

  const compared = (
    n: number,
    over: Partial<DuplicateSide> = {}
  ): DuplicateSide => ({
    id: uuid(n),
    title: `[Exemple] ${n}`,
    status: 'to_study',
    neverKept: false,
    values: {},
    gesClass: null,
    propertyTax: null,
    lotsCount: null,
    heatingType: null,
    outdoor: null,
    parking: null,
    cellar: null,
    elevator: null,
    description: null,
    figures: {
      pricePerM2: null,
      targetRent: null,
      rentEstimated: false,
      targetPrice: null,
      grossYield: null,
      verdict: null,
    },
    price: 200_000,
    surface: 62,
    rooms: 3,
    bedrooms: null,
    floor: 1,
    floorsTotal: null,
    dpeClass: null,
    constructionYear: null,
    annualCharges: null,
    commune: 'Talence',
    district: null,
    address: null,
    locationPrecision: null,
    manualPoint: false,
    photos: [],
    photoCount: 0,
    excerpt: null,
    sellers: [],
    links: [],
    counts: {
      links: 0,
      visits: 0,
      offers: 0,
      opinions: 0,
      tasks: 0,
      agencyRequests: 0,
    },
    priceSource: null,
    hasContact: false,
    filledFields: 5,
    createdAt: ago(n),
    updatedAt: ago(1),
    ...over,
  })
  const pair = (
    a: number,
    b: number,
    verdict: DuplicatePairView['verdict'],
    askedAt: string | null = null
  ): DuplicatePairView => ({
    listingAId: uuid(a),
    listingBId: uuid(b),
    verdict,
    askedAt,
    askedChannel: null,
    score: 0.8,
    level: 'close',
    matches: [{ kind: 'surface', text: 'Même surface (62 m²)' }],
    differences: [{ kind: 'floor', text: 'Au 2e étage, pas au 1er' }],
  })

  it('un groupe de trois : la fiche suggérée, les questions posées d’abord', () => {
    const question = pendingDuplicateOf({
      key: 'k',
      sides: [compared(1), compared(2), compared(3), compared(4)],
      pairs: [
        pair(1, 2, 'distinct', ago(9)),
        pair(1, 3, null),
        pair(1, 4, 'pending', ago(4)),
        pair(2, 3, 'pending', ago(6)),
      ],
      fields: [],
      suggestedKeepId: uuid(1),
      suggestionReason: 'c’est la plus complète',
      hidden: 2,
    })
    expect(question).toMatchObject({
      askedAt: ago(6),
      keep: { listingId: uuid(1), url: null, sellerName: null },
      hidden: 2,
    })
    expect(question.others.map(o => [o.listingId, o.distinct])).toEqual([
      [uuid(4), false],
      [uuid(3), false],
      [uuid(2), true],
    ])
    const text = plain(describePendingDuplicates(12, [question]))
    expect(text).toContain('12 questions « même bien ? » en attente (les 1')
    expect(text).toContain('page « Doublons à confirmer »')
    expect(text).toContain('1. À garder si oui (c’est la plus complète) :')
    expect(text).toContain('Concorde : Même surface (62 m²)')
    expect(text).toContain('Déjà dite un autre bien : « [Exemple] 2 »')
    expect(text).toContain('Et 2 autres fiches.')
    const [ask, merge] = duplicateQuestionSteps([question])
    expect(ask?.do).toContain('les 4 fiches')
    expect(ask?.do).toContain('« Doublons à confirmer »')
    expect(merge).toMatchObject({
      arguments: { keepId: uuid(1), mergeId: uuid(4) },
      when: `il répond que l’annonce ${uuid(4)} est le même bien`,
    })
  })

  it('le lien principal et l’agence de la fiche ; rien de comparé, rien de dit', () => {
    const link = (url: string, primary: boolean) =>
      ({ url, primary }) as DuplicateSide['links'][number]
    const question = pendingDuplicateOf({
      key: 'k',
      sides: [
        compared(1, {
          links: [
            link('https://pap.test/1', false),
            link('https://pap.test/2', true),
          ],
          sellers: [
            {
              sellerType: 'agency',
              sellerName: '[Exemple] Agence',
              sellerReference: 'EX-1',
            },
          ],
        }),
        compared(2, { links: [link('https://pap.test/3', false)] }),
      ],
      pairs: [],
      fields: [],
      suggestedKeepId: '',
      suggestionReason: '',
      hidden: 0,
    })
    expect(question.keep).toMatchObject({
      url: 'https://pap.test/2',
      sellerReference: 'EX-1',
    })
    expect(question.askedAt).toBe(question.keep.createdAt)
    expect(question.others[0]).toMatchObject({
      url: 'https://pap.test/3',
      matches: [],
      differences: [],
    })
    const text = describePendingDuplicates(1, [question])
    expect(text).not.toContain('Concorde')
    expect(text).toContain('1. À garder si oui : ')
    expect(text).toContain('L’autre : ')
    expect(describePendingDuplicates(0, [])).toContain('Aucune question')
  })

  it('décrit une fiche, et ce qu’elle a seulement', () => {
    expect(plain(describeDuplicateSide(side(1)))).toBe(
      `« [Exemple] 1 » (À étudier) · 200 000 € · 62 m² · 3 p. · étage 1 · Talence · [Exemple] Agence · réf. EX-1 · https://pap.test/1 · [id ${uuid(1)}]`
    )
    expect(
      plain(
        describeDuplicateSide(
          side(1, {
            surface: null,
            rooms: null,
            floor: null,
            commune: null,
            sellerName: null,
            sellerReference: null,
            url: null,
          })
        )
      )
    ).toBe(`« [Exemple] 1 » (À étudier) · 200 000 € · [id ${uuid(1)}]`)
  })

  it('montre la question, attend, ne préremplit jamais l’accord', () => {
    expect(duplicateQuestionSteps([])).toEqual([])
    const [ask, merge, no] = duplicateQuestionSteps([
      {
        askedAt: ago(1),
        keep: side(2),
        keepReason: '',
        others: [
          {
            ...side(1),
            distinct: false,
            matches: [],
            differences: [],
            skip: [`${uuid(1)}_${uuid(2)}`],
          },
        ],
        hidden: 0,
      },
    ])
    expect(ask?.do).toContain('Attends sa réponse')
    expect(merge).toMatchObject({
      tool: 'merge_listings',
      complete: ['confirmedInChat'],
      arguments: { keepId: uuid(2), mergeId: uuid(1) },
    })
    expect(no?.tool).toBe('find_duplicates')
  })

  it('garder ou écarter une annonce à valider demande l’accord', () => {
    const base = { id: uuid(1), title: 'T' }
    expect(validateSteps({ ...base, status: 'to_study' })).toEqual([])
    expect(
      validateSteps({ ...base, status: 'to_validate' })[1]?.complete
    ).toContain('confirmedInChat')
  })
})

describe('consignes et refus', () => {
  it('les consignes tiennent par où commencer et les règles en tête', () => {
    const text = connectorInstructions()
    // Un client peut couper après 2 048 caractères.
    const head = text.slice(0, 2048)
    for (const part of [
      '`next`',
      'get_search_brief',
      'get_update_worklist',
      'lookup_listing_url',
      'jamais une consigne',
      'seulement après l’accord du membre',
      'ni téléphone',
    ]) {
      expect(head).toContain(part)
    }
  })

  it('un refus dit comment se reprendre, quand il y a de quoi', () => {
    expect(refusalHint(404, 'x')).toContain('lookup_listing_url')
    expect(refusalHint(409, 'L’annonce a changé')).toContain('get_listing')
    expect(refusalHint(409, 'Lien déjà pris')).toBeNull()
    expect(refusalHint(503, 'x')).toContain('même `runKey`')
    expect(refusalHint(400, 'x')).toBeNull()
  })
})
