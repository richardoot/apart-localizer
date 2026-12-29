/**
 * Lot 16 : exploration par les critères dans le web. Page « Ce que Claude
 * cherche » (brief, portails cochés, demande à copier), compte rendu (bilan,
 * filtre dans l'URL), store (étape dans l'URL). API simulée, données fictives.
 */
import { CLAUDE_REQUESTS } from '@apart/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { Component } from 'vue'
import {
  CRITERIA_ID,
  EXPLORATION_ID,
  fakeBrief,
  fakeExplorationDetail,
  fakeExplorationSummary,
} from '@/test/exploration-fixtures'
import { fakeCriteria } from '@/test/criteria-fixtures'

const apiMock = vi.hoisted(() => ({
  explorations: { list: vi.fn(), get: vi.fn(), brief: vi.fn() },
  searchCriteria: { list: vi.fn(), update: vi.fn() },
}))
vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api')
  return { ...actual, api: apiMock }
})

import CriteriaBriefPage from './CriteriaBriefPage.vue'
import ExplorationPage from './ExplorationPage.vue'
import {
  criteriaHeadline,
  explorationCountsText,
  explorationDuration,
  explorationTitle,
  explorationWhen,
  lineFilterFromQuery,
  portalLastRunText,
} from '@/lib/exploration'
import {
  stageFromQuery,
  queryFromFilters,
  filtersFromQuery,
  useFiltersStore,
} from '@/stores/filters'
import { ApiError } from '@/lib/api'

const n = (value: string) =>
  value.replace(/[\u202f\u00a0]/g, ' ').replace(/\s+/g, ' ')

function makeRouter() {
  const Empty = { render: () => null }
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/annonces', name: 'listings', component: Empty },
      { path: '/annonces/nouvelle', name: 'listing-new', component: Empty },
      { path: '/annonces/:id', name: 'listing', component: Empty },
      { path: '/criteres', name: 'criteria', component: Empty },
      {
        path: '/criteres/explorations/:id',
        name: 'exploration',
        component: ExplorationPage,
      },
      {
        path: '/criteres/:id',
        name: 'criteria-brief',
        component: CriteriaBriefPage,
      },
    ],
  })
}

async function mountWith(component: Component, path = '/annonces', props = {}) {
  const router = makeRouter()
  await router.push(path)
  await router.isReady()
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const wrapper = mount(component, {
    props,
    global: {
      plugins: [router, [VueQueryPlugin, { queryClient: client }]],
      stubs: { RouterLink: { props: ['to'], template: '<a><slot /></a>' } },
    },
  })
  await flushPromises()
  return { wrapper, router }
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
})

describe('les textes de l’exploration', () => {
  it('les textes du brief et du compte rendu', () => {
    const now = new Date('2026-11-05T19:00:00.000Z')
    expect(explorationWhen('2026-11-05T17:40:00.000Z', now)).toBe(
      'Aujourd’hui, 18:40'
    )
    expect(explorationWhen('2026-10-30T20:10:00.000Z', now)).toBe(
      '30 octobre, 21:10'
    )
    expect(explorationTitle('2026-11-05T17:40:00.000Z')).toBe(
      'Exploration du 5 novembre, 18:40'
    )
    expect(
      explorationDuration(
        '2026-11-05T17:34:00.000Z',
        '2026-11-05T17:40:00.000Z'
      )
    ).toBe('durée 6 min')
    expect(
      explorationDuration(
        '2026-11-05T17:40:00.000Z',
        '2026-11-05T17:40:10.000Z'
      )
    ).toBe('durée moins d’une minute')
    expect(explorationCountsText(fakeExplorationSummary().counts)).toBe(
      '4 vues · 2 à valider'
    )
    expect(
      explorationCountsText({
        ...fakeExplorationSummary().counts,
        seen: 1,
        toValidate: 0,
      })
    ).toBe('1 vue · aucune à valider')
    expect(portalLastRunText(null)).toBeNull()
    expect(
      portalLastRunText(
        { status: 'read', at: '2026-11-05T17:40:00.000Z', note: null },
        now
      )
    ).toBe('lu aujourd’hui')
    expect(
      portalLastRunText(
        { status: 'blocked', at: '2026-10-30T20:10:00.000Z', note: 'captcha' },
        now
      )
    ).toBe('bloqué le 30 octobre (captcha)')
    expect(
      n(
        criteriaHeadline(
          fakeCriteria({
            filters: {
              ...fakeCriteria().filters,
              priceMin: 100_000,
              surfaceMin: 60,
              roomsMin: 1,
              dpeMax: 'D',
              maxTramDistanceMeters: 500,
              communes: ['Bordeaux'],
            },
          }),
          'Polygone dessiné'
        )
      )
    ).toBe(
      'Polygone dessiné · ≤ 200 000 € · ≥ 100 000 € · ≥ 60 m² · 1 pièce et plus · DPE ≤ D · tram ≤ 500 m · Bordeaux'
    )
    expect(lineFilterFromQuery('out')).toBe('out')
    expect(lineFilterFromQuery(['todo'])).toBe('todo')
    expect(lineFilterFromQuery('nimporte')).toBe('all')
  })
})

describe('le store : « À valider » dans l’URL (lot 21 : une étape)', () => {
  it('lu, écrit et basculé', () => {
    expect(stageFromQuery({ etape: 'a-valider' })).toBe('a-valider')
    expect(stageFromQuery({})).toBeNull()
    expect(
      queryFromFilters(filtersFromQuery({}), 'cards', 'a-valider')
    ).toEqual({
      view: 'cards',
      etape: 'a-valider',
    })
    const store = useFiltersStore()
    store.loadFromQuery({ etape: 'a-valider' })
    expect(store.stage).toBe('a-valider')
    store.setStage('a-etudier')
    expect(store.routeQuery).toEqual({ etape: 'a-etudier' })
  })
})

describe('CriteriaBriefPage', () => {
  it('le brief, les portails cochés et leurs liens, la demande, les dernières explorations', async () => {
    apiMock.explorations.brief.mockResolvedValue(fakeBrief())
    apiMock.searchCriteria.list.mockResolvedValue([
      fakeCriteria({ id: CRITERIA_ID }),
    ])
    apiMock.searchCriteria.update.mockResolvedValue(
      fakeCriteria({ id: CRITERIA_ID })
    )
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
    const { wrapper } = await mountWith(
      CriteriaBriefPage,
      `/criteres/${CRITERIA_ID}`
    )
    expect(apiMock.explorations.brief).toHaveBeenCalledWith(CRITERIA_ID)
    const text = n(wrapper.text())
    expect(text).toContain('[Exemple] Caudéran et Le Bouscat, T3')
    expect(n(wrapper.get('[data-testid="brief-headline"]').text())).toBe(
      'Polygone dessiné · ≤ 220 000 € · ≥ 60 m² · 3 pièces et plus · DPE ≤ D · 7 annonces gardées'
    )
    expect(text).toContain('jusqu’à 231 000 € (220 000 € + 5 %)')
    expect(text).toContain('29 annonces suivies et 4 écartées')
    expect(
      wrapper.findAll('[data-testid="manual-filters"]').length
    ).toBeGreaterThan(0)
    expect(
      wrapper
        .get('[data-portal="logicimmo"] [data-testid="portal-last-run"]')
        .text()
    ).toContain('bloqué')
    expect(
      wrapper
        .get('[data-portal="leboncoin"] [data-action="open-search"]')
        .attributes('href')
    ).toContain('leboncoin.fr/recherche')
    // Cocher Logic-Immo : la liste des portails cochés est enregistrée.
    const logic = wrapper.get('[data-portal="logicimmo"] input')
    ;(logic.element as HTMLInputElement).checked = true
    await logic.trigger('change')
    await flushPromises()
    expect(apiMock.searchCriteria.update).toHaveBeenCalledWith(CRITERIA_ID, {
      portals: ['leboncoin', 'seloger', 'bienici', 'pap', 'logicimmo'],
    })
    await wrapper.get('[data-action="copy"]').trigger('click')
    await flushPromises()
    // Lot 26 : la même demande que la page « Claude » (une seule source).
    expect(writeText).toHaveBeenCalledWith(
      CLAUDE_REQUESTS.find(r => r.prompt === 'explore_listings')?.request
    )
    expect(wrapper.get('[data-action="copy"]').text()).toBe('Copié')
    expect(text).toContain('4 vues · 2 à valider')
  })

  it('« Copié » redevient « Copier la demande » au bout de deux secondes (lot 26)', async () => {
    apiMock.explorations.brief.mockResolvedValue(fakeBrief())
    apiMock.searchCriteria.list.mockResolvedValue([])
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn(() => Promise.resolve()) },
      configurable: true,
    })
    const { wrapper } = await mountWith(
      CriteriaBriefPage,
      `/criteres/${CRITERIA_ID}`
    )
    vi.useFakeTimers()
    try {
      await wrapper.get('[data-action="copy"]').trigger('click')
      await flushPromises()
      expect(wrapper.get('[data-action="copy"]').text()).toBe('Copié')
      vi.advanceTimersByTime(1900)
      await flushPromises()
      expect(wrapper.get('[data-action="copy"]').text()).toBe('Copié')
      vi.advanceTimersByTime(200)
      await flushPromises()
      expect(wrapper.get('[data-action="copy"]').text()).toBe(
        'Copier la demande'
      )
      // Un départ de la page pendant « Copié » ne laisse aucun minuteur.
      const clear = vi.spyOn(globalThis, 'clearTimeout')
      await wrapper.get('[data-action="copy"]').trigger('click')
      await flushPromises()
      const before = clear.mock.calls.length
      wrapper.unmount()
      expect(clear.mock.calls.length).toBeGreaterThan(before)
      clear.mockRestore()
    } finally {
      vi.useRealTimers()
    }
  })

  it('garde au moins un portail ; une erreur se lit', async () => {
    const brief = fakeBrief()
    const only = brief.criteria[0]
    if (!only) throw new Error('brief')
    only.portals = only.portals.map(p => ({
      ...p,
      enabled: p.portal === 'pap',
    }))
    apiMock.explorations.brief.mockResolvedValue({
      ...brief,
      recentExplorations: [],
    })
    apiMock.searchCriteria.list.mockResolvedValue([])
    apiMock.searchCriteria.update.mockRejectedValue(
      new ApiError(409, 'Le critère a changé')
    )
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn(() => Promise.reject(new Error('non'))) },
      configurable: true,
    })
    const { wrapper } = await mountWith(
      CriteriaBriefPage,
      `/criteres/${CRITERIA_ID}`
    )
    expect(wrapper.text()).toContain('Aucune pour l’instant.')
    const pap = wrapper.get('[data-portal="pap"] input')
    ;(pap.element as HTMLInputElement).checked = false
    await pap.trigger('change')
    await flushPromises()
    expect(apiMock.searchCriteria.update).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Garde au moins un portail coché.')
    const lbc = wrapper.get('[data-portal="leboncoin"] input')
    ;(lbc.element as HTMLInputElement).checked = true
    await lbc.trigger('change')
    await flushPromises()
    expect(wrapper.text()).toContain('Le critère a changé')
    await wrapper.get('[data-action="copy"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Copie impossible')
  })
})

describe('ExplorationPage', () => {
  it('bilan par portail, filtre par résultat dans l’URL, une ligne par annonce lue', async () => {
    apiMock.explorations.get.mockResolvedValue(fakeExplorationDetail())
    const { wrapper, router } = await mountWith(
      ExplorationPage,
      `/criteres/explorations/${EXPLORATION_ID}`
    )
    expect(apiMock.explorations.get).toHaveBeenCalledWith(EXPLORATION_ID)
    expect(wrapper.text()).toContain('Exploration du 5 novembre, 18:40')
    expect(n(wrapper.get('[data-testid="exploration-subtitle"]').text())).toBe(
      'Par Claude pour Richard · connecteur, navigateur de Richard · 1 critère : « [Exemple] Caudéran et Le Bouscat, T3 » · durée 6 min'
    )
    expect(wrapper.get('[data-portal="logicimmo"]').classes()).toContain(
      'border-bad'
    )
    expect(wrapper.findAll('[data-filter]').map(b => n(b.text()))).toEqual([
      'Toutes · 4',
      'À valider · 2',
      'Déjà suivies · 1',
      'Déjà écartées · 0',
      'Hors critères · 1',
    ])
    expect(
      wrapper.findAll('[data-testid="lines-table"] tbody tr')
    ).toHaveLength(4)
    expect(wrapper.get('[data-testid="out-digest"]').text()).toContain(
      'prix au-delà de la marge (1)'
    )
    // Lot 26 : au téléphone, chaque carte d'une annonce suivie ouvre sa fiche, comme le tableau.
    const tableOpen = wrapper
      .findAll('[data-testid="lines-table"] a')
      .filter(a => a.text() === 'Ouvrir la fiche').length
    const cardOpen = wrapper.findAll(
      '[data-testid="lines-cards"] [data-testid="line-open"]'
    )
    expect(tableOpen).toBeGreaterThan(0)
    expect(cardOpen).toHaveLength(tableOpen)
    expect(cardOpen[0]?.text()).toBe('Ouvrir la fiche')
    await wrapper.get('[data-filter="todo"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ resultat: 'todo' })
    expect(
      wrapper.findAll('[data-testid="lines-table"] tbody tr')
    ).toHaveLength(2)
    expect(wrapper.find('[data-testid="out-digest"]').exists()).toBe(false)
    await wrapper.get('[data-filter="dismissed"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Aucune annonce pour ce résultat.')
    await wrapper.get('[data-filter="all"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({})
  })

  it('une exploration de l’application, sans auteur ni critère', async () => {
    apiMock.explorations.get.mockResolvedValue(
      fakeExplorationDetail({
        channel: 'web',
        author: null,
        criteria: [],
        notes: 'deux pages',
      })
    )
    const { wrapper } = await mountWith(
      ExplorationPage,
      `/criteres/explorations/${EXPLORATION_ID}`
    )
    expect(
      wrapper.get('[data-testid="exploration-subtitle"]').text()
    ).toContain('Exploration · aucun critère actif')
    expect(wrapper.text()).toContain('Note de Claude : deux pages')
  })
})
