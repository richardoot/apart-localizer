/**
 * Lot 9 : l'onglet de la fiche vit dans l'URL (`?onglet=`), à côté des
 * filtres, sans que l'un efface l'autre. Les vues lourdes sont remplacées par
 * des doublures ; la fiche doublée rend l'onglet reçu et le change.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'

/** Lot 14 : l'adéquation renvoyée par la liste, réglée par test  ; lot 21 : les compteurs. */
const listState = vi.hoisted(() => ({
  fit: null as unknown,
  items: [] as unknown[],
  overview: null as unknown,
  listCalls: [] as unknown[],
  setStatus: vi.fn(),
  listError: null as Error | null,
  overviewError: null as Error | null,
  refetch: vi.fn(),
}))

vi.mock('@/composables/useListings', () => ({
  useListingAreas: () => ({ data: ref(null) }),
  useListingMutations: () => ({
    setStatus: { mutateAsync: listState.setStatus },
  }),
  useListingList: (filters: unknown) => {
    listState.listCalls.push(filters)
    return {
      data: ref(
        listState.listError
          ? undefined
          : {
              items: listState.items,
              total: listState.items.length,
              ...(listState.fit ? { fit: listState.fit } : {}),
            }
      ),
      isPending: ref(false),
      isFetching: ref(false),
      isError: ref(listState.listError !== null),
      error: ref(listState.listError),
      refetch: listState.refetch,
    }
  },
}))
vi.mock('@/composables/useWorkflow', () => ({
  useWorkflowOverview: () => ({
    data: ref(listState.overviewError ? undefined : listState.overview),
    isSuccess: ref(listState.overviewError === null),
    isError: ref(listState.overviewError !== null),
    isFetching: ref(false),
    refetch: listState.refetch,
  }),
}))
// Lot 25 : les couvertures (une lecture pour la liste), sans réseau.
vi.mock('@/composables/useCovers', () => ({
  useListingCovers: () => ({ byId: ref(new Map()), refresh: vi.fn() }),
  useListingCover: () => ({ cover: ref(null), refresh: vi.fn() }),
}))
vi.mock('@/composables/useSearchCriteria', () => ({
  useSearchCriteriaList: () => ({ data: ref([]) }),
}))
vi.mock('@/composables/useMapLayers', () => ({
  DEFAULT_LAYER_TOGGLES: {},
  useMapLayers: () => ({ data: ref({}), status: ref({}), retry: vi.fn() }),
}))
// Lot 20 : la liste lit les membres (une colonne d'avis chacun).
vi.mock('@/composables/useWorkspace', () => ({
  useWorkspace: () => ({ me: ref(null), activeMembers: ref([]) }),
}))

import ListingsPage from './ListingsPage.vue'
import { NO_CRITERIA_FIT } from '@apart/contracts'
import { fakeEvaluated } from '@/test/fixtures'
import { useFiltersStore } from '@/stores/filters'
import { useFeedbackStore } from '@/stores/feedback'

const ID = '11111111-1111-4111-8111-111111111111'

/** Lot 21 : la réponse de `/decisions/overview`. */
function overviewOf(
  stages: Array<{ stage: string; count: number; sub: string; toSort: number }>
) {
  return {
    decideTogether: true,
    agreementRequired: true,
    others: [],
    stages: stages.map(s => ({ outOfCriteria: 0, ...s })),
    agenda: [],
    proposals: [],
  }
}

const PanelStub = defineComponent({
  name: 'ListingPanel',
  props: {
    id: { type: String, default: '' },
    tab: { type: String, default: 'synthese' },
    notice: { type: String, default: null },
  },
  emits: ['update:tab', 'close'],
  setup(props) {
    return () => h('div', { 'data-testid': 'panel', 'data-tab': props.tab })
  },
})
const Empty = { render: () => null }

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: '/annonces',
        component: ListingsPage,
        children: [
          { path: '', name: 'listings', component: Empty },
          { path: 'nouvelle', name: 'listing-new', component: Empty },
          { path: ':id', name: 'listing', component: Empty },
        ],
      },
      { path: '/comparer', name: 'compare', component: Empty },
      { path: '/annonces/doublons', name: 'duplicates', component: Empty },
      { path: '/criteres', name: 'criteria', component: Empty },
    ],
  })
}

async function mountAt(path: string, attach = false) {
  const router = makeRouter()
  await router.push(path)
  await router.isReady()
  const wrapper = mount(ListingsPage, {
    ...(attach ? { attachTo: document.body } : {}),
    global: {
      plugins: [router],
      stubs: {
        // Lot 26 : les titres des lignes sont de vrais liens ; leur texte se lit.
        RouterLink: RouterLinkStub,
        ListingPanel: PanelStub,
        ListingsTable: Empty,
        ListingCards: Empty,
        ListingsMap: Empty,
        FiltersBar: Empty,
        ExportMenu: Empty,
        ListingCreatePanel: Empty,
        ViewSwitch: Empty,
        FoundPanel: {
          render: () => h('div', { 'data-testid': 'found-panel-stub' }),
        },
      },
    },
  })
  await flushPromises()
  return { router, wrapper }
}

describe('ListingsPage : onglet de la fiche dans l’URL', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    listState.fit = null
    listState.items = []
    listState.overview = overviewOf([])
    listState.listCalls = []
    listState.setStatus.mockReset()
    listState.listError = null
    listState.overviewError = null
    listState.refetch.mockReset()
  })

  it('lot 34 : une annonce jamais gardée, écartée, se repêche À valider ; Annuler la remet aux archives', async () => {
    listState.items = [
      fakeEvaluated(
        { id: ID, status: 'discarded', discardReason: 'Trop cher' },
        { neverKept: true }
      ),
    ]
    listState.setStatus.mockResolvedValue({
      decision: null,
      listing: { status: 'discarded' },
    })
    const { wrapper } = await mountAt('/annonces?etape=archives')
    const row = wrapper.get('[data-testid="stage-rows"]')
    expect(row.text()).toContain('Écartée')
    expect(row.text()).toContain('Trop cher')
    await wrapper.get('[data-action="rescue"]').trigger('click')
    await flushPromises()
    expect(listState.setStatus).toHaveBeenCalledWith({
      id: ID,
      change: { status: 'to_validate', reason: null },
    })
    // Lot 22 : le retour part dans la zone commune, avec « Annuler » qui la
    // remet aux archives comme elle était (même raison).
    const feedback = useFeedbackStore()
    const message = feedback.messages.at(-1)
    expect(message?.text).toContain('revient À valider')
    expect(message?.action?.label).toBe('Annuler')
    await feedback.act(message?.id ?? 0)
    expect(listState.setStatus).toHaveBeenLastCalledWith({
      id: ID,
      change: {
        status: 'discarded',
        reason: 'Trop cher',
        expectedStatus: 'to_validate',
      },
    })
  })

  it('lot 34 : À valider a les vues des autres étapes, chaque ligne ouvre sa fiche', async () => {
    listState.items = [
      fakeEvaluated({
        id: ID,
        title: '[Exemple] À valider',
        status: 'to_validate',
      }),
    ]
    const { wrapper } = await mountAt('/annonces?etape=a-valider')
    const row = wrapper.get(`[data-row="${ID}"]`)
    expect(row.text()).toContain('Trier')
    expect(row.find('[data-testid="row-compare"]').exists()).toBe(true)
    const link = wrapper
      .findAllComponents(RouterLinkStub)
      .find(l => l.attributes('data-testid') === 'row-title')
    expect(link?.props('to')).toMatchObject({
      name: 'listing',
      params: { id: ID },
    })
    expect(
      (listState.listCalls.at(-1) as { value: { status: string[] } }).value
        .status
    ).toEqual(['to_validate'])
  })

  it('lot 22 : une liste qui échoue dit l’erreur et « Réessayer » ; des compteurs illisibles aussi', async () => {
    const { ApiError } = await import('@/lib/api')
    listState.listError = new ApiError(500, 'Le serveur ne répond pas.')
    listState.overviewError = new Error('réseau')
    const { wrapper } = await mountAt('/annonces?etape=a-etudier')
    expect(wrapper.get('[data-testid="overview-error"]').text()).toContain(
      'compteurs des étapes'
    )
    const alert = wrapper.get('[data-state="error"]')
    expect(alert.text()).toContain('Le serveur ne répond pas.')
    expect(wrapper.find('[data-testid="stage-empty"]').exists()).toBe(false)
    await alert.get('[data-testid="retry"]').trigger('click')
    expect(listState.refetch).toHaveBeenCalled()
  })

  it('lot 22 : une étape vide nomme les filtres actifs et propose de les effacer', async () => {
    const { wrapper } = await mountAt(
      '/annonces?etape=a-etudier&commune=Talence'
    )
    const store = useFiltersStore()
    expect(store.activeCount).toBe(1)
    expect(wrapper.get('[data-testid="stage-empty-filters"]').text()).toContain(
      'Des filtres sont actifs (1)'
    )
    await wrapper.get('[data-testid="clear-filters"]').trigger('click')
    expect(store.activeCount).toBe(0)
  })

  it('lot 21 : la barre d’étapes vit dans l’URL ; le filtre garde sa place', async () => {
    listState.overview = overviewOf([
      { stage: 'a-valider', count: 2, sub: '2 à trier', toSort: 2 },
      { stage: 'a-etudier', count: 3, sub: '1 à trier', toSort: 1 },
    ])
    const { router, wrapper } = await mountAt('/annonces?dpe=C&etape=a-valider')
    const buttons = wrapper.findAll('[data-testid="stage-bar"] button')
    expect(buttons).toHaveLength(6)
    expect(buttons[0]?.attributes('aria-current')).toBe('step')
    expect(wrapper.find('[data-testid="found-panel-stub"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="stage-question"]').text()).toBe(
      'On la garde ?'
    )
    await buttons[1]?.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({
      dpe: 'C',
      etape: 'a-etudier',
    })
    expect(wrapper.find('[data-testid="found-panel-stub"]').exists()).toBe(
      false
    )
    expect(wrapper.get('[data-testid="stage-question"]').text()).toBe(
      'Ça vaut une visite ?'
    )
    expect(buttons[1]?.attributes('aria-current')).toBe('step')
    expect(buttons[0]?.attributes('aria-current')).toBeUndefined()
  })

  it('lot 21 : sans adresse, la première étape qui a quelque chose s’ouvre', async () => {
    listState.overview = overviewOf([
      { stage: 'a-valider', count: 0, sub: 'Rien à trier', toSort: 0 },
      { stage: 'a-etudier', count: 4, sub: '4 à trier', toSort: 4 },
    ])
    const { wrapper } = await mountAt('/annonces')
    expect(wrapper.get('[data-testid="stage-question"]').text()).toBe(
      'Ça vaut une visite ?'
    )
    expect(wrapper.get('[data-testid="stage-cta"]').text()).toBe(
      'Trier les 4 annonces'
    )
  })

  it('lot 21 : les anciens liens ?vue=, ?fit= et ?status= mènent à leur étape', async () => {
    const first = await mountAt('/annonces?vue=a-valider')
    expect(first.router.currentRoute.value.query).toEqual({
      etape: 'a-valider',
    })
    expect(
      first.wrapper.find('[data-testid="found-panel-stub"]').exists()
    ).toBe(true)
    const second = await mountAt('/annonces?fit=out')
    expect(second.router.currentRoute.value.query).toEqual({
      etape: 'a-etudier',
      hors: '1',
    })
    const third = await mountAt('/annonces?status=to_visit')
    expect(third.router.currentRoute.value.query).toEqual({
      etape: 'a-visiter',
    })
    const fourth = await mountAt('/annonces?fit=in,margin')
    expect(fourth.router.currentRoute.value.query).toEqual({})
  })

  it('lot 21 : les filtres sont derrière « Filtres » ; les hors critères repliés', async () => {
    listState.overview = overviewOf([
      { stage: 'a-etudier', count: 1, sub: '1 à trier', toSort: 1 },
    ])
    listState.fit = {
      activeCriteria: [
        { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', name: 'Caudéran fictif' },
        { id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', name: 'Mérignac fictif' },
      ],
      counts: { in: 1, to_confirm: 0, margin: 0, out: 1 },
      kept: 0,
      criteriaId: null,
    }
    listState.items = [
      fakeEvaluated(
        { id: ID, title: '[Exemple] Dans les critères' },
        {
          criteriaFit: {
            ...NO_CRITERIA_FIT,
            activeCriteria: 2,
            level: 'in',
          },
        }
      ),
      fakeEvaluated(
        {
          id: '22222222-2222-4222-8222-222222222222',
          title: '[Exemple] Hors critères',
        },
        {
          criteriaFit: {
            ...NO_CRITERIA_FIT,
            activeCriteria: 2,
            level: 'out',
            reasons: ['À 4,2 km du périmètre'],
          },
        }
      ),
    ]
    const { wrapper } = await mountAt('/annonces?etape=a-etudier')
    expect(wrapper.find('[data-testid="filters-panel"]').exists()).toBe(false)
    await wrapper.get('[data-testid="filters-toggle"]').trigger('click')
    expect(wrapper.get('[data-testid="fit-criteria"]').text()).toContain(
      'aux 2 critères actifs'
    )
    expect(wrapper.find('[data-testid="stage-rows"]').text()).toContain(
      '[Exemple] Dans les critères'
    )
    expect(wrapper.find('[data-testid="stage-rows"]').text()).not.toContain(
      '[Exemple] Hors critères'
    )
    expect(wrapper.find('[data-testid="out-row"]').exists()).toBe(false)
    const toggle = wrapper.get('[data-testid="out-toggle"]')
    expect(toggle.text()).toBe('Voir 1 annonce hors critères')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    await toggle.trigger('click')
    expect(wrapper.get('[data-testid="out-row"]').text()).toContain(
      'À 4,2 km du périmètre'
    )
  })

  it('lot 26 : le tableau est une vue comme les autres (plus de lien caché dans les filtres)', async () => {
    const { router, wrapper } = await mountAt(
      '/annonces?etape=a-etudier&view=table'
    )
    await wrapper.get('[data-testid="filters-toggle"]').trigger('click')
    expect(wrapper.find('[data-testid="full-table"]').exists()).toBe(false)
    expect(router.currentRoute.value.query.view).toBe('table')
  })

  it('lot 21 : le temps du chargement, les annonces d’une autre étape s’effacent', async () => {
    listState.overview = overviewOf([
      { stage: 'a-etudier', count: 1, sub: '', toSort: 0 },
      { stage: 'a-visiter', count: 1, sub: '', toSort: 0 },
    ])
    listState.items = [
      fakeEvaluated({
        id: ID,
        title: '[Exemple] À étudier',
        status: 'to_study',
      }),
      fakeEvaluated({
        id: '22222222-2222-4222-8222-222222222222',
        title: '[Exemple] Déjà ailleurs',
        status: 'to_visit',
      }),
    ]
    const { wrapper } = await mountAt('/annonces?etape=a-etudier')
    expect(wrapper.text()).toContain('[Exemple] À étudier')
    expect(wrapper.text()).not.toContain('[Exemple] Déjà ailleurs')
  })

  it('lot 21 : l’API reçoit les statuts de l’étape', async () => {
    await mountAt('/annonces?etape=offres')
    const filters = listState.listCalls.at(-1) as {
      value: Record<string, unknown>
    }
    expect(filters.value.status).toEqual(['offer_made', 'offer_accepted'])
  })

  it('ouvre la fiche sur l’onglet de l’URL, filtres compris, sans effacer l’onglet', async () => {
    const { router, wrapper } = await mountAt(
      `/annonces/${ID}?dpe=C&onglet=negocier`
    )
    expect(wrapper.get('[data-testid="panel"]').attributes('data-tab')).toBe(
      'negocier'
    )
    expect(useFiltersStore().filters.dpe).toEqual(['C'])
    expect(router.currentRoute.value.query).toEqual({
      dpe: 'C',
      onglet: 'negocier',
    })
  })

  it('changer d’onglet réécrit l’URL ; la synthèse n’y figure pas', async () => {
    const { router, wrapper } = await mountAt(`/annonces/${ID}?dpe=C`)
    expect(wrapper.get('[data-testid="panel"]').attributes('data-tab')).toBe(
      'synthese'
    )
    wrapper.getComponent(PanelStub).vm.$emit('update:tab', 'quartier')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({
      dpe: 'C',
      onglet: 'quartier',
    })
    expect(wrapper.get('[data-testid="panel"]').attributes('data-tab')).toBe(
      'quartier'
    )
    wrapper.getComponent(PanelStub).vm.$emit('update:tab', 'synthese')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ dpe: 'C' })
  })

  it('un filtre changé garde l’onglet ; fermer la fiche l’oublie', async () => {
    const { router, wrapper } = await mountAt(`/annonces/${ID}?onglet=a-faire`)
    useFiltersStore().patch({ dpe: ['B'] })
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({
      dpe: 'B',
      onglet: 'a-faire',
    })
    wrapper.getComponent(PanelStub).vm.$emit('close')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('listings')
    expect(router.currentRoute.value.query).toEqual({ dpe: 'B' })
  })

  it('lot 19 : un ancien identifiant d’onglet (lien partagé, notification, e-mail) mène au nouvel onglet et réécrit l’URL', async () => {
    for (const [legacy, next] of [
      ['suivi', 'a-faire'],
      ['echanges', 'a-faire'],
      ['financer', 'budget'],
    ] as const) {
      const { router, wrapper } = await mountAt(
        `/annonces/${ID}?dpe=C&onglet=${legacy}`
      )
      expect(wrapper.get('[data-testid="panel"]').attributes('data-tab')).toBe(
        next
      )
      expect(router.currentRoute.value.query).toEqual({
        dpe: 'C',
        onglet: next,
      })
      expect(router.currentRoute.value.params.id).toBe(ID)
      wrapper.unmount()
    }
  })

  it('un onglet inconnu donne la synthèse ; la légende explique les deux bases', async () => {
    const { wrapper } = await mountAt(
      `/annonces/${ID}?onglet=nimporte&view=table&etape=a-etudier`
    )
    expect(wrapper.get('[data-testid="panel"]').attributes('data-tab')).toBe(
      'synthese'
    )
    expect(wrapper.get('[data-testid="legend-price"]').text()).toContain(
      'sur le prix'
    )
    expect(wrapper.get('[data-testid="legend-all-in"]').text()).toContain(
      'coût tout compris'
    )
  })

  it('lot 23 : « Ce qui t’attend » change l’étape et donne le focus à sa question', async () => {
    listState.overview = {
      ...overviewOf([
        { stage: 'a-valider', count: 2, sub: '2 à trier', toSort: 2 },
        { stage: 'a-visiter', count: 1, sub: '1 sans date', toSort: 0 },
      ]),
      agenda: [
        {
          key: 'visits_to_plan',
          count: 1,
          label: 'visite à planifier',
          stage: 'a-visiter',
          detail: null,
          listingId: null,
        },
        // Une ligne de l'accueil : pas sur la page Annonces.
        {
          key: 'overdue_tasks',
          count: 4,
          label: 'tâches en retard',
          stage: null,
          detail: null,
          listingId: null,
        },
      ],
    }
    const { router, wrapper } = await mountAt('/annonces?etape=a-valider', true)
    const agenda = wrapper.get('[data-testid="workflow-agenda"]')
    expect(agenda.find('[data-agenda="overdue_tasks"]').exists()).toBe(false)
    await agenda.get('[data-agenda="visits_to_plan"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.etape).toBe('a-visiter')
    expect(document.activeElement?.getAttribute('data-testid')).toBe(
      'stage-question'
    )
    wrapper.unmount()
  })

  it('lot 23 : au téléphone, le choix de la vue et l’export sont rangés dans « Filtres »', async () => {
    const { wrapper } = await mountAt('/annonces?etape=a-etudier')
    expect(wrapper.find('[data-testid="filters-panel"]').exists()).toBe(false)
    await wrapper.get('[data-testid="filters-toggle"]').trigger('click')
    const panel = wrapper.get('[data-testid="filters-panel"]')
    expect(panel.find('.sm\\:hidden').exists()).toBe(true)
  })

  it('lot 23 : une fiche ouverte depuis l’accueil y revient à la fermeture', async () => {
    const { router, wrapper } = await mountAt(`/annonces/${ID}`)
    router.addRoute({ path: '/', name: 'home', component: Empty })
    const back = vi.spyOn(router, 'back')
    const state = window.history.state
    // La mémoire du routeur de test n'écrit pas `history.state` : on y pose la page d'avant.
    window.history.replaceState({ ...(state ?? {}), back: '/' }, '')
    wrapper.findComponent(PanelStub).vm.$emit('close')
    await flushPromises()
    expect(back).toHaveBeenCalled()
    // Lot 25 : ouverte depuis la liste, elle y revient aussi par l'historique
    // (même étape, mêmes filtres, même position).
    window.history.replaceState({ ...(state ?? {}), back: '/annonces' }, '')
    back.mockClear()
    wrapper.findComponent(PanelStub).vm.$emit('close')
    await flushPromises()
    expect(back).toHaveBeenCalled()
    // Un lien direct (rien avant) : la liste.
    window.history.replaceState({ ...(state ?? {}), back: null }, '')
    back.mockClear()
    const push = vi.spyOn(router, 'push')
    wrapper.findComponent(PanelStub).vm.$emit('close')
    await flushPromises()
    expect(back).not.toHaveBeenCalled()
    expect(push).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'listings' })
    )
    window.history.replaceState(state, '')
  })
})

describe('ListingsPage : lot 26, filtres visibles, comparer, vrais liens', () => {
  const VISIT = '22222222-2222-4222-8222-222222222222'
  beforeEach(() => {
    setActivePinia(createPinia())
    listState.fit = null
    listState.listCalls = []
    listState.listError = null
    listState.overviewError = null
    listState.overview = overviewOf([
      { stage: 'a-etudier', count: 1, sub: '', toSort: 1 },
      { stage: 'a-visiter', count: 2, sub: '2 sans date', toSort: 0 },
    ])
    listState.items = [
      fakeEvaluated({
        id: ID,
        title: '[Exemple] À Talence',
        status: 'to_study',
      }),
    ]
  })

  it('une puce par filtre, des compteurs qui suivent, une étape vide expliquée', async () => {
    const { router, wrapper } = await mountAt(
      '/annonces?etape=a-visiter&commune=Talence'
    )
    // Sous des filtres, une lecture de tous les statuts pour toutes les étapes.
    const call = listState.listCalls.at(-1) as {
      value: { status: string[] }
    }
    expect(call.value.status).toContain('to_study')
    expect(call.value.status).toContain('discarded')
    const chips = wrapper.get('[data-testid="filter-chips"]')
    expect(chips.text()).toContain('Commune : Talence')
    expect(
      wrapper
        .get(
          '[data-stage="a-visiter"] [data-testid="stage-count"] [aria-hidden="true"]'
        )
        .text()
    ).toBe('0/2')
    expect(
      wrapper
        .get(
          '[data-stage="a-etudier"] [data-testid="stage-count"] [aria-hidden="true"]'
        )
        .text()
    ).toBe('1/1')
    expect(wrapper.get('[data-testid="stage-empty-filters"]').text()).toBe(
      'Les filtres cachent les 2 annonces de l’étape À visiter : Commune : Talence.'
    )
    // Retirer la puce retire le filtre, dans l'URL.
    await chips.get('[data-chip="commune"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.commune).toBeUndefined()
    expect(wrapper.find('[data-testid="filter-chips"]').exists()).toBe(false)
  })

  it('cocher depuis la liste : « Comparer (n) » emporte l’étape et revient', async () => {
    listState.items = [
      fakeEvaluated({ id: ID, title: '[Exemple] Un', status: 'to_visit' }),
      fakeEvaluated({ id: VISIT, title: '[Exemple] Deux', status: 'to_visit' }),
    ]
    const { router, wrapper } = await mountAt('/annonces?etape=a-visiter')
    expect(wrapper.find('[data-testid="compare-bar"]').exists()).toBe(false)
    const boxes = wrapper.findAll('[data-testid="row-compare"]')
    expect(boxes).toHaveLength(2)
    await boxes[0]!.setValue(true)
    await flushPromises()
    expect(router.currentRoute.value.query.comparer).toBe(ID)
    const bar = wrapper.get('[data-testid="compare-bar"]')
    expect(
      bar.get('[data-testid="compare-go"]').attributes('disabled')
    ).toBeDefined()
    await wrapper.findAll('[data-testid="row-compare"]')[1]!.setValue(true)
    await flushPromises()
    await wrapper.get('[data-testid="compare-go"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('compare')
    expect(router.currentRoute.value.query).toMatchObject({
      ids: `${ID},${VISIT}`,
      etape: 'a-visiter',
    })
  })

  it('lot 36 : « Fusionner » emporte les annonces cochées et l’étape', async () => {
    listState.items = [
      fakeEvaluated({ id: ID, title: '[Exemple] Un', status: 'to_visit' }),
      fakeEvaluated({ id: VISIT, title: '[Exemple] Deux', status: 'to_visit' }),
    ]
    const { router, wrapper } = await mountAt(
      `/annonces?etape=a-visiter&comparer=${ID},${VISIT}`
    )
    await wrapper.get('[data-testid="compare-merge"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('duplicates')
    expect(router.currentRoute.value.query).toEqual({
      fiches: `${ID},${VISIT}`,
      etape: 'a-visiter',
    })
  })

  it('le titre d’une ligne est un vrai lien qui garde l’étape et les filtres', async () => {
    const { wrapper } = await mountAt('/annonces?etape=a-etudier&dpe=D')
    const link = wrapper
      .findAllComponents(RouterLinkStub)
      .find(l => l.attributes('data-testid') === 'row-title')!
    expect(link.props('to')).toMatchObject({
      name: 'listing',
      params: { id: ID },
      query: { etape: 'a-etudier', dpe: 'D' },
    })
  })
})
