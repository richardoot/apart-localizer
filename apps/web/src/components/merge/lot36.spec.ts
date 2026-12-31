/**
 * Lot 36 : les fiches d'un même bien côte à côte, fusionnées ou séparées en
 * un geste, le bien suivant sans retour à la liste, et les sources d'une
 * annonce. Données fictives ; aucun appel réseau.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { DuplicateGroup, DuplicateSide } from '@apart/contracts'
import { fakeEvaluated, fakeLink } from '@/test/fixtures'

const apiMock = vi.hoisted(() => ({
  duplicates: {
    groups: vi.fn(),
    compare: vi.fn(),
    mergeGroup: vi.fn(),
    undoMerges: vi.fn(),
    distinct: vi.fn(),
    reopen: vi.fn(),
  },
  covers: { list: vi.fn(() => Promise.resolve({ covers: [] })) },
}))
vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api')
  return { ...actual, api: apiMock }
})

import { ApiError } from '@/lib/api'
import { sourcesOf } from '@/lib/sources'
import { listingTimeline } from '@/lib/listing-timeline'
import { useFeedbackStore } from '@/stores/feedback'
import DuplicatesPage from '@/views/DuplicatesPage.vue'
import ListingSources from '@/components/listings/ListingSources.vue'
import DuplicateComparison from './DuplicateComparison.vue'

enableAutoUnmount(afterEach)

const uuid = (n: number) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`
const [A, B, C, D, E] = [1, 2, 3, 4, 5].map(uuid) as [
  string,
  string,
  string,
  string,
  string,
]
const NOW = '2026-11-12T10:00:00.000Z'

const side = (
  id: string,
  over: Partial<DuplicateSide> = {}
): DuplicateSide => ({
  id,
  title: `[Exemple] T3 ${id[0]}`,
  status: 'to_study',
  neverKept: false,
  price: 214_000,
  surface: 61,
  rooms: 3,
  bedrooms: 2,
  floor: 2,
  floorsTotal: 4,
  dpeClass: 'D',
  constructionYear: null,
  annualCharges: null,
  commune: 'Bordeaux',
  district: 'Caudéran',
  address: null,
  locationPrecision: 'district',
  manualPoint: false,
  photos: [`https://exemple.invalid/${id[0]}/1.jpg`],
  photoCount: 1,
  excerpt: `Description fictive ${id[0]}.`,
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
  filledFields: 8,
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
})

const group = (
  ids: string[],
  over: Partial<DuplicateGroup> = {}
): DuplicateGroup => ({
  key: ids.join('_'),
  sides: ids.map(id => side(id)),
  pairs: ids.slice(1).map(id => ({
    listingAId: ids[0] as string,
    listingBId: id,
    verdict: 'pending' as const,
    askedAt: NOW,
    askedChannel: 'mcp' as const,
    score: 0.92,
    level: 'very_close' as const,
    matches: [{ kind: 'surface' as const, text: 'Même surface' }],
    differences: [
      { kind: 'price' as const, text: '214 000 € contre 209 000 €' },
    ],
  })),
  fields: [],
  suggestedKeepId: ids[0] as string,
  suggestionReason: 'c’est la plus ancienne',
  hidden: 0,
  ...over,
})

const mergeResult = (keepId: string, count = 1) => ({
  merges: Array.from({ length: count }, (_, i) => ({ id: uuid(8 + (i % 2)) })),
  listing: fakeEvaluated({ id: keepId }),
  summary: 'Les fiches sont réunies',
})

const Empty = { render: () => null }
async function setup(path = '/annonces/doublons') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/annonces/doublons', name: 'duplicates', component: Empty },
      { path: '/annonces', name: 'listings', component: Empty },
      { path: '/annonces/:id', name: 'listing', component: Empty },
    ],
  })
  await router.push(path)
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return {
    router,
    plugins: [router, [VueQueryPlugin, { queryClient: client }]] as never,
  }
}
async function mountPage(path?: string) {
  const { router, plugins } = await setup(path)
  const wrapper = mount(DuplicatesPage, {
    attachTo: document.body,
    global: { plugins },
  })
  await flushPromises()
  return { router, wrapper }
}
async function mountComparison(value: DuplicateGroup, props = {}) {
  const { plugins } = await setup()
  return mount(DuplicateComparison, {
    props: { group: value, ...props },
    global: { plugins },
  })
}
const serve = (...groups: DuplicateGroup[]) =>
  apiMock.duplicates.groups.mockResolvedValue({ groups, summary: '' })

beforeEach(() => {
  vi.clearAllMocks()
  setActivePinia(createPinia())
})

describe('lot 36 : les fiches côte à côte', () => {
  it('montre de quoi décider, et ce qui diffère en toutes lettres', async () => {
    const value = group([A, B])
    value.sides[1] = side(B, { price: 209_000, dpeClass: null })
    const wrapper = await mountComparison(value)
    expect(wrapper.findAll('[data-testid="side-photo"]')).toHaveLength(2)
    const price = wrapper.get('[data-fact="price"]')
    expect(price.text()).toContain('diffère')
    expect(price.text().replace(/\s/g, ' ')).toContain('209 000 €')
    expect(wrapper.get('[data-fact="dpe"]').text()).toContain('Non relevé')
    expect(wrapper.get('[data-fact="dpe"]').attributes('data-differs')).toBe(
      'false'
    )
    expect(wrapper.get('[data-testid="pair-matches"]').text()).toContain(
      'Même surface'
    )
    expect(wrapper.text()).toContain('Description fictive 2.')
  })

  it('ADR 0057 : toutes les photos, tout le texte et les calculs, des deux fiches à la fois', async () => {
    const value = group([A, B])
    value.sides[0] = side(A, {
      photos: [1, 2, 3].map(i => `https://exemple.invalid/a/${i}.jpg`),
      excerpt: 'Début fictif…',
      description: 'Début fictif, puis la suite.',
      figures: {
        pricePerM2: 3508,
        targetRent: 800,
        rentEstimated: true,
        targetPrice: 165_000,
        grossYield: 0.045,
        verdict: 'to_dig',
      },
    })
    const wrapper = await mountComparison(value)
    const rent = wrapper.get('[data-figure="targetRent"]').text()
    expect(rent).toContain('(estimé)')
    expect(rent).toContain('À confirmer')
    expect(
      wrapper.get('[data-figure="targetPrice"]').text().replace(/\s/g, ' ')
    ).toContain('165 000 €')
    expect(wrapper.text()).not.toContain('puis la suite')
    await wrapper.get('[data-action="toggle-text"]').trigger('click')
    expect(wrapper.text()).toContain('puis la suite')
    await wrapper.get('[data-action="toggle-photos"]').trigger('click')
    const grids = wrapper.findAll('[data-testid="side-all-photos"]')
    expect(grids.map(grid => grid.findAll('img').length)).toEqual([3, 1])
    // Un autre bien : retour à la vue courte.
    await wrapper.setProps({ group: group([C, D]) })
    expect(wrapper.find('[data-testid="side-all-photos"]').exists()).toBe(false)
  })

  it('dit ce qui ne sera pas repris, et avertit de fiches dites distinctes', async () => {
    const value = group([A, B, C])
    value.sides = value.sides.map((s, i) => ({
      ...s,
      hasContact: i < 2,
      sellers: [
        {
          sellerType: 'agency',
          sellerName: `[Exemple] Agence ${['Port', 'Lac', 'Parc'][i]}`,
          sellerReference: null,
        },
      ],
    }))
    value.pairs = value.pairs.map(p =>
      [p.listingAId, p.listingBId].includes(A)
        ? p
        : { ...p, listingAId: B, listingBId: C, verdict: 'distinct' as const }
    )
    if (!value.pairs.some(p => p.verdict === 'distinct')) {
      value.pairs.push({
        ...(value.pairs[0] as (typeof value.pairs)[number]),
        listingAId: B,
        listingBId: C,
        verdict: 'distinct',
      })
    }
    const wrapper = await mountComparison(value)
    expect(wrapper.text()).not.toContain('Rien n’est perdu')
    expect(wrapper.get('[data-testid="merge-left"]').text()).toContain(
      'n’est pas repris'
    )
    // B et C ne sont pas présélectionnées ensemble.
    expect(wrapper.find('[data-testid="merge-warning"]').exists()).toBe(false)
    await wrapper.get(`[data-include="${C}"]`).setValue(true)
    expect(wrapper.get('[data-testid="merge-warning"]').text()).toContain(
      'deux biens différents'
    )
  })

  it('annonce le prix retenu, en vue, et le laisse choisir', async () => {
    const value = group([A, B])
    value.sides[1] = side(B, {
      price: 209_000,
      links: [fakeLink({ id: B, price: 209_000 })],
    })
    const wrapper = await mountComparison(value)
    const price = wrapper.get('[data-testid="merge-price"]')
    expect(price.text().replace(/\s/g, ' ')).toContain(
      'Prix retenu : 209 000 €, au lieu de 214 000 €'
    )
    await wrapper.get('[data-choice="price"]').setValue(A)
    expect(price.text().replace(/\s/g, ' ')).toContain('Prix gardé : 214 000 €')
    await wrapper.get('[data-action="merge-group"]').trigger('click')
    expect(wrapper.emitted('merge')?.[0]?.[0]).toMatchObject({
      choices: { price: A },
    })
  })

  it('le tableau retient ses colonnes hors cadre et passe sous l’en-tête', async () => {
    const wrapper = await mountComparison(group([A, B, C]))
    const frame = wrapper.get('[data-scroll-table]')
    expect(frame.classes()).toEqual(
      expect.arrayContaining(['relative', 'isolate', 'overflow-x-auto'])
    )
  })

  it('une photo retirée par le portail laisse la place, sans référent', async () => {
    const wrapper = await mountComparison(group([A, B]))
    const photo = wrapper.get('[data-testid="side-photo"]')
    expect(photo.attributes('referrerpolicy')).toBe('no-referrer')
    await photo.trigger('error')
    expect(wrapper.find('[data-testid="side-no-photo"]').exists()).toBe(true)
  })

  it('fusionne en un geste avec les valeurs présélectionnées, repliées', async () => {
    const value = group([A, B], {
      fields: [
        {
          field: 'surface',
          label: 'Surface Carrez',
          values: [
            { listingId: A, text: '61 m²', size: 0, source: 'ai' },
            { listingId: B, text: '60,5 m²', size: 0, source: 'user' },
          ],
        },
      ],
    })
    const wrapper = await mountComparison(value)
    expect(wrapper.find('[data-testid="merge-values"]').exists()).toBe(false)
    await wrapper.get('[data-action="merge-group"]').trigger('click')
    expect(wrapper.emitted('merge')?.[0]).toEqual([
      { keepId: A, absorbedIds: [B], choices: { surface: B, location: A } },
    ])
    await wrapper.get('[data-action="toggle-values"]').trigger('click')
    await wrapper.get('[data-choice="surface"]').setValue(A)
    await wrapper.get('[data-action="merge-group"]').trigger('click')
    expect(wrapper.emitted('merge')?.[1]).toEqual([
      { keepId: A, absorbedIds: [B], choices: { surface: A, location: A } },
    ])
  })

  it('une jamais gardée ne se choisit pas à la place d’une suivie, et c’est dit', async () => {
    const value = group([A, B])
    value.sides[1] = side(B, { status: 'to_validate', neverKept: true })
    const wrapper = await mountComparison(value)
    const radio = wrapper.get(`input[data-keep="${B}"]`)
    expect(radio.attributes('disabled')).toBeDefined()
    expect(
      wrapper.get(`[id="${radio.attributes('aria-describedby')}"]`).text()
    ).toBe('Jamais gardée : sera fusionnée dans la fiche suivie.')
    expect(
      wrapper.get(`input[data-keep="${A}"]`).attributes('disabled')
    ).toBeUndefined()
    expect(wrapper.find('[data-testid="merge-refusal"]').exists()).toBe(false)
    await wrapper.get('[data-action="merge-group"]').trigger('click')
    expect(wrapper.emitted('merge')?.[0]).toMatchObject([
      { keepId: A, absorbedIds: [B] },
    ])
  })

  it('à trois, garder une jamais gardée laisse la suivie en dehors', async () => {
    const value = group([A, B, C])
    value.sides[1] = side(B, { neverKept: true })
    value.sides[2] = side(C, { neverKept: true })
    const wrapper = await mountComparison(value)
    await wrapper.get(`input[data-keep="${B}"]`).setValue()
    const followed = wrapper.get(`input[data-include="${A}"]`)
    expect((followed.element as HTMLInputElement).checked).toBe(false)
    expect(followed.attributes('disabled')).toBeDefined()
    await wrapper.get('[data-action="merge-group"]').trigger('click')
    expect(wrapper.emitted('merge')?.[0]).toMatchObject([
      { keepId: B, absorbedIds: [C] },
    ])
  })

  it('un refus reste dit dans la barre du bouton grisé', async () => {
    const value = group([A, B, C])
    const wrapper = await mountComparison(value)
    await wrapper.get(`input[data-include="${B}"]`).setValue(false)
    await wrapper.get(`input[data-include="${C}"]`).setValue(false)
    const refusal = wrapper.get('[data-testid="merge-refusal"]')
    expect(refusal.text()).toContain('au moins une fiche')
    expect(wrapper.find('[data-testid="keep-text"]').exists()).toBe(false)
    const button = wrapper.get('[data-action="merge-group"]')
    expect(button.attributes('aria-describedby')).toBe(refusal.attributes('id'))
    expect(refusal.element.parentElement?.contains(button.element)).toBe(true)
    await button.trigger('click')
    expect(wrapper.emitted('merge')).toBeUndefined()
  })

  it('dit ce qui manque à la fiche gardée et sera complété', async () => {
    const value = group([A, B])
    value.sides[0] = side(A, { photos: [] })
    value.sides[1] = side(B, { photos: [], values: { cellar: true } })
    const wrapper = await mountComparison(value)
    const fills = wrapper.get('[data-testid="merge-fills"]')
    expect(fills.text()).toContain('sera complété (1)')
    expect(fills.findAll('li').map(li => li.attributes('data-fill'))).toEqual([
      'cellar',
    ])
    // L'autre fiche gardée : elle a déjà tout.
    await wrapper.get(`input[data-keep="${B}"]`).setValue()
    expect(wrapper.find('[data-testid="merge-fills"]').exists()).toBe(false)
  })

  it('à trois : une fiche reste dehors, ou est dite un autre bien', async () => {
    const wrapper = await mountComparison(group([A, B, C]))
    const button = wrapper.get('[data-action="merge-group"]')
    expect(button.text()).toBe('Fusionner les 3 fiches')
    await wrapper.get(`[data-apart="${C}"]`).trigger('click')
    expect(wrapper.emitted('distinct')?.[0]).toEqual([
      {
        pairs: [
          { listingId: C, otherId: A },
          { listingId: C, otherId: B },
        ],
      },
    ])
    await wrapper.get(`input[data-include="${C}"]`).setValue(false)
    await button.trigger('click')
    expect(wrapper.emitted('merge')?.[0]?.[0]).toMatchObject({
      keepId: A,
      absorbedIds: [B],
    })
  })
})

describe('lot 36 : « Doublons à confirmer »', () => {
  it('fusionne puis montre le bien suivant ; « Annuler » défait tout le groupe', async () => {
    serve(group([A, B, C]), group([D, E]))
    apiMock.duplicates.mergeGroup.mockResolvedValue(mergeResult(A, 2))
    const { wrapper, router } = await mountPage()
    expect(wrapper.get('[data-testid="duplicates-count"]').text()).toBe(
      '2 biens à confirmer.'
    )
    serve(group([D, E]))
    await wrapper.get('[data-action="merge-group"]').trigger('click')
    await flushPromises()
    expect(apiMock.duplicates.mergeGroup).toHaveBeenCalledWith(A, {
      absorbedIds: [B, C],
      choices: { location: A },
      expected: { [A]: NOW, [B]: NOW, [C]: NOW },
    })
    expect(router.currentRoute.value.name).toBe('duplicates')
    expect(wrapper.find(`[data-group="${D}_${E}"]`).exists()).toBe(true)
    expect(document.activeElement?.tagName).toBe('H2')

    const feedback = useFeedbackStore()
    serve(group([A, B, C]), group([D, E]))
    await feedback.act(feedback.messages.at(-1)!.id)
    await flushPromises()
    expect(apiMock.duplicates.undoMerges).toHaveBeenCalledWith({
      mergeIds: [uuid(8), uuid(9)],
    })
    expect(wrapper.find(`[data-group="${A}_${B}_${C}"]`).exists()).toBe(true)
  })

  it('« Deux biens différents » passe au suivant ; plus rien, il le dit', async () => {
    serve(group([A, B]))
    apiMock.duplicates.distinct.mockResolvedValue({
      pairs: [{ listingId: A, otherId: B, asked: true }],
      summary: 'Deux biens différents',
    })
    const { wrapper } = await mountPage()
    expect(wrapper.find('[data-action="skip-group"]').exists()).toBe(false)
    serve()
    await wrapper.get('[data-action="distinct-group"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="duplicates-empty"]').exists()).toBe(true)
  })

  it('« Plus tard » met le bien en dernier ; `?avec=` commence par le sien', async () => {
    serve(group([A, B]), group([D, E]))
    const { wrapper } = await mountPage(`/annonces/doublons?avec=${E}`)
    expect(wrapper.find(`[data-group="${D}_${E}"]`).exists()).toBe(true)
    await wrapper.get('[data-action="skip-group"]').trigger('click')
    expect(wrapper.find(`[data-group="${A}_${B}"]`).exists()).toBe(true)
  })

  it('un refus reste près des boutons et relit la comparaison', async () => {
    serve(group([A, B]))
    apiMock.duplicates.mergeGroup.mockRejectedValue(
      new ApiError(409, 'La fiche a changé entre-temps')
    )
    const { wrapper } = await mountPage()
    await wrapper.get('[data-action="merge-group"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="duplicate-error"]').text()).toContain(
      'La fiche a changé'
    )
    expect(apiMock.duplicates.groups).toHaveBeenCalledTimes(2)
  })

  it('`?fiches=` compare des annonces cochées, puis ouvre la fiche gardée', async () => {
    apiMock.duplicates.compare.mockResolvedValue(group([A, B]))
    apiMock.duplicates.mergeGroup.mockResolvedValue(mergeResult(A))
    const { wrapper, router } = await mountPage(
      `/annonces/doublons?fiches=${A},${B}&etape=a-visiter`
    )
    expect(apiMock.duplicates.compare).toHaveBeenCalledWith([A, B])
    expect(apiMock.duplicates.groups).not.toHaveBeenCalled()
    await wrapper.get('[data-action="merge-group"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('listing')
    expect(router.currentRoute.value.params.id).toBe(A)
    expect(router.currentRoute.value.query).toEqual({ etape: 'a-visiter' })
    // L'absorbée ne se compare plus : la comparaison n'est pas relue (404).
    expect(apiMock.duplicates.compare).toHaveBeenCalledTimes(1)
  })
})

describe('lot 36 : les sources', () => {
  const item = fakeEvaluated(
    { id: A, title: '[Exemple] T3' },
    {
      links: [
        fakeLink({
          readSellerName: '[Exemple] Agence du Parc',
          readReference: 'EX-2041',
        }),
        fakeLink({
          id: B,
          portal: 'seloger',
          primary: false,
          online: false,
          offlineSince: NOW,
          url: 'https://exemple.invalid/seloger/0000000102',
          price: 209_000,
        }),
      ],
    }
  )

  it('dit le compte, puis chaque source : prix, agence, référence, en ligne ou non', async () => {
    const { plugins } = await setup()
    const wrapper = mount(ListingSources, {
      props: { sources: sourcesOf(item), withAdd: true, now: new Date(NOW) },
      attachTo: document.body,
      global: { plugins },
    })
    const open = wrapper.get('[data-testid="sources-open"]')
    expect(open.text()).toBe('2 sources')
    expect(open.attributes('aria-label')).toContain('dont 1 plus en ligne')
    await open.trigger('click')
    await flushPromises()
    const lines = document.querySelectorAll('[data-testid="source-lines"] li')
    expect(lines).toHaveLength(2)
    expect(lines[0]?.textContent).toContain('[Exemple] Agence du Parc')
    expect(lines[0]?.textContent).toContain('EX-2041')
    expect(lines[1]?.textContent).toContain('Plus en ligne')
    expect(lines[1]?.querySelector('a')?.getAttribute('href')).toBe(
      'https://exemple.invalid/seloger/0000000102'
    )
  })

  it('l’historique garde les prix de la fiche fusionnée, avec leur source', () => {
    const [entry] = listingTimeline({
      journal: [],
      checks: [],
      priceEvents: [],
      fitHistory: [],
      sourcePriceEvents: [
        {
          id: C,
          listingId: A,
          occurredAt: NOW,
          oldPrice: 220_000,
          newPrice: 209_000,
          source: 'listing',
          mergedFrom: '[Exemple] Double',
          linkId: B,
        },
      ],
    })
    expect(entry?.kind).toBe('price')
    expect(entry?.text).toContain('Baisse de prix')
    expect(entry?.who).toContain('« [Exemple] Double »')
  })
})
