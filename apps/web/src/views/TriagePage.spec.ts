/**
 * Lot 21 : le mode tri, au clavier, Annuler, bilan, notification à la fin,
 * reprise après rechargement, et le passage du second membre. Les données
 * sont fictives ; aucun appel réseau.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import type {
  DecisionProposal,
  DuplicateSide,
  EvaluatedListing,
  SimilarListing,
} from '@apart/contracts'
import { useFeedbackStore } from '@/stores/feedback'
import { fakeEvaluated } from '@/test/fixtures'

const state = vi.hoisted(() => ({
  listings: [] as unknown[],
  /** Une liste qui change pendant le test ; null : `listings`. */
  listData: null as unknown,
  similar: [] as unknown[],
  cards: [] as unknown[],
  overview: null as unknown,
  listError: null as Error | null,
  refetch: vi.fn(),
}))

const actions = vi.hoisted(() => ({
  decide: vi.fn(),
  respond: vi.fn(),
  undo: vi.fn(),
  finishSession: vi.fn(),
  decideSessionNow: vi.fn(),
  refreshAll: vi.fn(),
}))

/** Lot 27 : « Déjà vue » (fusionner deux fiches). */
const mergeMock = vi.hoisted(() => ({
  targets: [] as unknown[],
}))

const apiMock = vi.hoisted(() => ({
  listings: {
    setStatus: vi.fn(),
    complete: vi.fn(),
    context: vi.fn(),
    update: vi.fn(),
    get: vi.fn(),
  },
  tasks: { create: vi.fn() },
  duplicates: {
    compare: vi.fn(),
    mergeGroup: vi.fn(),
    undoMerges: vi.fn(),
    distinct: vi.fn(),
    reopen: vi.fn(),
  },
}))

vi.mock('@/composables/useListings', () => ({
  useListingList: () => ({
    data:
      state.listData ??
      ref(state.listError ? undefined : { items: state.listings }),
    isPlaceholderData: ref(false),
    isPending: ref(false),
    isError: ref(state.listError !== null),
    error: ref(state.listError),
    isFetching: ref(false),
    refetch: state.refetch,
  }),
  listingKeys: {
    all: ['listings'],
    detail: (id: string) => ['listings', 'detail', id],
  },
}))
vi.mock('@/composables/useListingMerge', () => ({
  useSimilarListings: (target: { value: unknown }) => {
    mergeMock.targets.push(target.value)
    return {
      data: ref({ items: state.similar, compared: 3, summary: 'Trouvées' }),
      isPending: ref(false),
      isError: ref(false),
      error: ref(null),
      isFetching: ref(false),
    }
  },
}))
vi.mock('@/composables/useWorkspace', () => ({
  useWorkspace: () => ({
    me: ref({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }),
    activeMembers: ref([]),
  }),
}))
vi.mock('@/composables/useWorkflow', () => ({
  useWorkflowOverview: () => ({ data: ref(state.overview) }),
  useDecisionCards: () => ({ data: ref(state.cards) }),
  useDecisionActions: () => ({
    decide: { mutateAsync: actions.decide },
    respond: { mutateAsync: actions.respond },
    undo: { mutateAsync: actions.undo },
    finishSession: { mutateAsync: actions.finishSession },
    decideSessionNow: { mutateAsync: actions.decideSessionNow },
    refreshAll: actions.refreshAll,
  }),
}))
vi.mock('@/lib/api', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: apiMock,
}))

import TriagePage from './TriagePage.vue'

// La page prépare ses annonces après un court délai (`TRIAGE_SETTLE_MS`), qu'un
// test lent peut dépasser : l'API factice a toujours une réponse.
beforeEach(() => {
  apiMock.listings.complete.mockRejectedValue(new Error('hors ligne'))
})

const FOUND_ID = '77777777-7777-4777-8777-777777777777'
const SESSION = '99999999-9999-4999-8999-999999999999'
const CHLOE = {
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  displayName: 'Chloé',
}

/** L'API des doublons : les fiches demandées, comparées ; la carte n'est jamais préférée. */
const compareSide = (
  id: string,
  over: Partial<DuplicateSide> = {}
): DuplicateSide => ({
  id,
  title: id === FOUND_ID ? '[Exemple] T3 déjà suivie' : `[Exemple] ${id[0]}`,
  status: id === FOUND_ID ? 'to_study' : 'to_validate',
  neverKept: id !== FOUND_ID,
  price: id === FOUND_ID ? 209_000 : 214_000,
  surface: 68,
  rooms: 3,
  bedrooms: null,
  floor: 2,
  floorsTotal: null,
  dpeClass: null,
  constructionYear: null,
  annualCharges: null,
  commune: 'Bordeaux',
  district: null,
  address: null,
  locationPrecision: null,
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
  filledFields: 5,
  createdAt: '2026-11-01T10:00:00.000Z',
  updatedAt:
    id === FOUND_ID ? '2026-11-10T10:00:00.000Z' : '2026-11-11T09:00:00.000Z',
  ...over,
})
function serveDuplicates(keepId = FOUND_ID): void {
  for (const fn of Object.values(apiMock.duplicates)) fn.mockReset()
  apiMock.duplicates.compare.mockImplementation((ids: string[]) =>
    Promise.resolve({
      key: ids.join('_'),
      // La fiche gardée n'est jamais une jamais gardée à la place d'une suivie.
      sides: ids.map(id =>
        compareSide(id, keepId === FOUND_ID ? {} : { neverKept: true })
      ),
      pairs: ids.slice(1).map(id => ({
        listingAId: ids[0],
        listingBId: id,
        verdict: 'pending',
        askedAt: null,
        askedChannel: null,
        score: 0.92,
        level: 'very_close',
        matches: [],
        differences: [],
      })),
      fields: [],
      suggestedKeepId: keepId,
      suggestionReason: 'c’est la fiche déjà suivie',
      hidden: 0,
    })
  )
  apiMock.duplicates.mergeGroup.mockImplementation(
    (id: string, input: { absorbedIds: string[] }) =>
      Promise.resolve({
        merges: input.absorbedIds.map((_, i) => ({ id: `merge-${i + 1}` })),
        listing: toValidate(1, {}, id),
        summary: 'Fusionnée',
      })
  )
  apiMock.duplicates.undoMerges.mockResolvedValue({
    merges: [],
    summary: 'Fusion annulée',
  })
  apiMock.duplicates.distinct.mockImplementation(
    (input: { pairs: { listingId: string; otherId: string }[] }) =>
      Promise.resolve({
        pairs: input.pairs.map(pair => ({ ...pair, asked: true })),
        summary: 'C’est noté',
      })
  )
  apiMock.duplicates.reopen.mockResolvedValue({ pairs: [], summary: '' })
}
/** La fusion attendue : la fiche connue gardée, la carte absorbée. */
const mergedInto = (keepId: string, absorbedId: string, choices = {}) =>
  [
    keepId,
    {
      absorbedIds: [absorbedId],
      choices: { location: keepId, price: keepId, ...choices },
      expected: {
        [keepId]: compareSide(keepId).updatedAt,
        [absorbedId]: compareSide(absorbedId).updatedAt,
      },
    },
  ] as const

const toValidate = (
  index: number,
  over: Partial<EvaluatedListing> = {},
  id = idAt(index)
) =>
  fakeEvaluated(
    {
      id,
      title: `[Exemple] Annonce ${index}`,
      status: 'to_validate',
      updatedAt: '2026-11-11T09:00:00.000Z',
    },
    over
  )
const idAt = (index: number) => `dddddddd-dddd-4ddd-8ddd-dddddddddd0${index}`

const proposed = {
  outcome: 'proposed',
  message: 'C’est proposé. En attente de Chloé.',
  proposal: { id: 'proposal-1' },
  listingId: null,
  undoable: true,
}

function overview(agreementRequired = true) {
  return {
    decideTogether: agreementRequired,
    agreementRequired,
    others: agreementRequired ? [CHLOE] : [],
    stages: [],
    agenda: [],
    proposals: [],
  }
}

async function mountPage(query: Record<string, string>) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/annonces/tri', name: 'triage', component: TriagePage },
      {
        path: '/annonces',
        name: 'listings',
        component: { render: () => null },
      },
      {
        path: '/annonces/a-trancher',
        name: 'settle',
        component: { render: () => null },
      },
      {
        path: '/annonces/:id',
        name: 'listing',
        component: { render: () => null },
      },
    ],
  })
  await router.push({ name: 'triage', query })
  await router.isReady()
  const wrapper = mount(TriagePage, {
    attachTo: document.body,
    global: {
      plugins: [
        router,
        [
          VueQueryPlugin,
          {
            queryClient: new QueryClient({
              defaultOptions: { queries: { retry: false } },
            }),
          },
        ],
      ],
      // Lot 27 : le panneau « Déjà vue » rendu sur place (sans portail).
      stubs: {
        ContextMap: true,
        SidePanel: {
          props: ['title'],
          emits: ['close'],
          template:
            '<section data-side-panel><h2>{{ title }}</h2><button data-close-panel @click="$emit(\'close\')" /><slot /></section>',
        },
      },
    },
  })
  await flushPromises()
  return { router, wrapper }
}

const press = async (key: string, target: EventTarget = window) => {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  await flushPromises()
}

describe('le mode tri', () => {
  beforeEach(() => {
    localStorage.clear()
    serveDuplicates()
    state.similar = []
    mergeMock.targets.length = 0
    state.listError = null
    state.listings = [toValidate(1), toValidate(2)]
    state.cards = []
    state.overview = overview()
    for (const fn of Object.values(actions)) fn.mockReset()
    actions.decide.mockResolvedValue(proposed)
    actions.finishSession.mockResolvedValue({
      notified: true,
      applied: 0,
      stale: 0,
      message: 'Chloé a reçu une seule notification.',
    })
  })

  it('une annonce à la fois, position dans l’URL', async () => {
    const { router, wrapper } = await mountPage({
      etape: 'a-valider',
      session: SESSION,
    })
    expect(wrapper.get('h1').text()).toBe('[Exemple] Annonce 1')
    expect(wrapper.get('[data-testid="progress"]').text()).toBe(
      'À valider · 1 sur 2'
    )
    expect(wrapper.get('[data-testid="triage-intro"]').text()).toContain(
      'Chloé les verra'
    )
    expect(router.currentRoute.value.query).toMatchObject({
      session: SESSION,
      pos: '0',
    })
    wrapper.unmount()
  })

  it('A propose ; P passe ; E demande une raison', async () => {
    const { wrapper, router } = await mountPage({
      etape: 'a-valider',
      session: SESSION,
    })
    await press('a')
    expect(actions.decide).toHaveBeenCalledWith(
      expect.objectContaining({
        target: { kind: 'listing', id: idAt(1) },
        choice: 'keep',
        expectedStatus: 'to_validate',
        sessionId: SESSION,
      })
    )
    expect(wrapper.get('h1').text()).toBe('[Exemple] Annonce 2')
    expect(router.currentRoute.value.query.pos).toBe('1')
    expect(wrapper.get('[data-testid="triage-live"]').text()).toContain(
      'En attente de Chloé'
    )
    await press('p')
    expect(actions.decide).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-testid="triage-summary"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('E : les raisons, jamais d’écart sans raison', async () => {
    const { wrapper } = await mountPage({
      etape: 'a-valider',
      session: SESSION,
    })
    await press('e')
    expect(wrapper.find('[data-testid="discard-reasons"]').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('sans raison')
    expect(actions.decide).not.toHaveBeenCalled()
    await wrapper.get('[data-action="reason"]').trigger('click')
    await flushPromises()
    expect(actions.decide).toHaveBeenCalledWith(
      expect.objectContaining({ choice: 'discard', reason: 'Trop cher' })
    )
    wrapper.unmount()
  })

  it('les raccourcis sont inactifs dans un champ de saisie', async () => {
    const { wrapper } = await mountPage({
      etape: 'a-valider',
      session: SESSION,
    })
    await press('e')
    await wrapper.get('[data-action="reason-other"]').trigger('click')
    const input = wrapper.get('[data-testid="reason-text"]').element
    await press('a', input)
    await press('p', input)
    expect(actions.decide).not.toHaveBeenCalled()
    expect(wrapper.get('h1').text()).toBe('[Exemple] Annonce 1')
    wrapper.unmount()
  })

  it('Annuler retire la dernière proposition', async () => {
    actions.undo.mockResolvedValue({ outcome: 'withdrawn' })
    const { wrapper } = await mountPage({
      etape: 'a-valider',
      session: SESSION,
    })
    expect(wrapper.find('[data-testid="triage-undo"]').exists()).toBe(false)
    await press('a')
    expect(wrapper.get('[data-testid="triage-undo"]').text()).toContain(
      'Annuler'
    )
    await wrapper.get('[data-testid="triage-undo"]').trigger('click')
    await flushPromises()
    expect(actions.undo).toHaveBeenCalledWith('proposal-1')
    expect(wrapper.get('h1').text()).toBe('[Exemple] Annonce 1')
    wrapper.unmount()
  })

  it('lot 34 : garder ou écarter tout de suite s’annule, l’annonce est de nouveau à valider', async () => {
    state.overview = overview(false)
    actions.decide.mockResolvedValue({
      outcome: 'applied',
      message: 'C’est appliqué.',
      proposal: null,
      listingId: null,
      undoable: true,
    })
    apiMock.listings.setStatus.mockResolvedValue({})
    const { wrapper } = await mountPage({
      etape: 'a-valider',
      session: SESSION,
    })
    await press('e')
    await wrapper.get('[data-action="reason"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="triage-undo"]').trigger('click')
    await flushPromises()
    expect(apiMock.listings.setStatus).toHaveBeenCalledWith(idAt(1), {
      status: 'to_validate',
      reason: null,
    })
    wrapper.unmount()
  })

  it('le bilan : totaux, « Terminer et prévenir », une notification', async () => {
    const { wrapper } = await mountPage({
      etape: 'a-valider',
      session: SESSION,
    })
    await press('a')
    await press('p')
    const summary = wrapper.get('[data-testid="triage-summary"]')
    expect(summary.text()).toContain('Ton tri est fini')
    expect(summary.get('[data-testid="summary-totals"]').text()).toContain(
      '1 à étudier'
    )
    expect(summary.get('[data-testid="summary-list"]').text()).toContain(
      'Passée'
    )
    const finish = summary.get('[data-action="finish"]')
    expect(finish.text()).toBe('Terminer et prévenir Chloé')
    await finish.trigger('click')
    await flushPromises()
    expect(actions.finishSession).toHaveBeenCalledWith(SESSION)
    expect(wrapper.get('[data-testid="triage-outcome"]').text()).toContain(
      'une seule notification'
    )
    wrapper.unmount()
  })

  it('décider sans attendre depuis le bilan', async () => {
    actions.decideSessionNow.mockResolvedValue({
      notified: true,
      applied: 1,
      stale: 0,
      message:
        'C’est appliqué. Le journal indique que tu as décidé sans attendre Chloé.',
    })
    const { wrapper } = await mountPage({
      etape: 'a-valider',
      session: SESSION,
    })
    await press('a')
    await press('p')
    await wrapper.get('[data-action="decide-now"]').trigger('click')
    await flushPromises()
    expect(actions.decideSessionNow).toHaveBeenCalledWith(SESSION)
    expect(wrapper.get('[data-testid="triage-outcome"]').text()).toContain(
      'sans attendre Chloé'
    )
    wrapper.unmount()
  })

  it('quitter avec au moins une proposition prévient l’autre une fois', async () => {
    const { wrapper, router } = await mountPage({
      etape: 'a-valider',
      session: SESSION,
    })
    await press('a')
    await wrapper.get('[data-testid="triage-quit"]').trigger('click')
    await flushPromises()
    expect(actions.finishSession).toHaveBeenCalledWith(SESSION)
    expect(router.currentRoute.value.name).toBe('listings')
    wrapper.unmount()
  })

  it('quitter sans rien proposer ne prévient personne', async () => {
    const { wrapper } = await mountPage({
      etape: 'a-valider',
      session: SESSION,
    })
    await wrapper.get('[data-testid="triage-quit"]').trigger('click')
    await flushPromises()
    expect(actions.finishSession).not.toHaveBeenCalled()
    expect(actions.refreshAll).toHaveBeenCalled()
    wrapper.unmount()
  })

  it('recharger garde la position, et « Annuler »', async () => {
    const first = await mountPage({ etape: 'a-valider', session: SESSION })
    await press('a')
    first.wrapper.unmount()
    const second = await mountPage({ etape: 'a-valider', session: SESSION })
    expect(second.wrapper.get('h1').text()).toBe('[Exemple] Annonce 2')
    expect(second.wrapper.find('[data-testid="triage-undo"]').exists()).toBe(
      true
    )
    second.wrapper.unmount()
  })

  it('lot 22 : réseau coupé pendant le tri, l’erreur et « Réessayer », jamais « Chargement… »', async () => {
    state.listError = new TypeError('Failed to fetch')
    state.refetch.mockReset()
    const { wrapper } = await mountPage({
      etape: 'a-valider',
      session: SESSION,
    })
    const alert = wrapper.get('[data-state="error"] [role="alert"]')
    expect(alert.text()).toContain('Pas de connexion au serveur')
    expect(wrapper.text()).not.toContain('Chargement')
    expect(wrapper.find('[data-testid="triage-empty"]').exists()).toBe(false)
    await wrapper.get('[data-testid="retry"]').trigger('click')
    expect(state.refetch).toHaveBeenCalled()
    wrapper.unmount()
  })

  it('rien à trier', async () => {
    state.listings = []
    const { wrapper } = await mountPage({
      etape: 'a-valider',
      session: SESSION,
    })
    expect(wrapper.get('h1').text()).toBe('Rien à trier ici.')
    expect(wrapper.find('[data-testid="triage-empty"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('lot 24 : un refus du serveur remet la carte, avec l’erreur', async () => {
    const { ApiError } = await import('@/lib/api')
    actions.decide.mockRejectedValue(new ApiError(409, 'Déjà proposé'))
    const { wrapper } = await mountPage({
      etape: 'a-valider',
      session: SESSION,
    })
    await press('a')
    expect(wrapper.get('[role="alert"]').text()).toBe(
      '« [Exemple] Annonce 1 » : Déjà proposé La carte est revenue.'
    )
    expect(wrapper.get('h1').text()).toBe('[Exemple] Annonce 1')
    expect(wrapper.get('[data-testid="progress"]').text()).toBe(
      'À valider · 1 sur 2'
    )
    wrapper.unmount()
  })

  it('lot 24 : le choix s’applique tout de suite, avant la réponse ; Annuler attend la réponse', async () => {
    let answer: (value: unknown) => void = () => undefined
    actions.decide.mockReturnValue(
      new Promise(resolve => {
        answer = resolve
      })
    )
    const { wrapper } = await mountPage({
      etape: 'a-valider',
      session: SESSION,
    })
    await press('a')
    // La carte suivante est là alors que le serveur n'a pas répondu.
    expect(wrapper.get('h1').text()).toBe('[Exemple] Annonce 2')
    expect(wrapper.find('[data-testid="triage-undo"]').exists()).toBe(false)
    answer(proposed)
    await flushPromises()
    expect(wrapper.find('[data-testid="triage-undo"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="triage-live"]').text()).toContain(
      'En attente de Chloé'
    )
    wrapper.unmount()
  })

  it('lot 24 : une carte refusée revient même après un autre choix', async () => {
    const { ApiError } = await import('@/lib/api')
    let refuse: (error: unknown) => void = () => undefined
    actions.decide.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        refuse = reject
      })
    )
    const { wrapper } = await mountPage({
      etape: 'a-valider',
      session: SESSION,
    })
    await press('a')
    expect(wrapper.get('h1').text()).toBe('[Exemple] Annonce 2')
    refuse(new ApiError(400, 'Annonce déjà traitée'))
    await flushPromises()
    expect(wrapper.get('h1').text()).toBe('[Exemple] Annonce 1')
    expect(wrapper.get('[data-testid="triage-failure"]').text()).toContain(
      'Annonce déjà traitée'
    )
    wrapper.unmount()
  })
})

describe('le passage du second membre', () => {
  const proposal = (
    over: Partial<DecisionProposal> = {}
  ): DecisionProposal => ({
    id: '77777777-7777-4777-8777-777777777777',
    target: 'listing',
    listingId: idAt(1),
    draftId: null,
    title: '[Exemple] Annonce 1',
    choice: 'keep',
    choiceLabel: 'À étudier',
    reason: null,
    state: 'open',
    resolution: null,
    appliedChoice: null,
    fromStatus: 'to_validate',
    fromStage: 'a-valider',
    author: {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      displayName: 'Richard',
    },
    channel: 'web',
    sessionId: null,
    createdAt: '2026-11-08T10:00:00.000Z',
    closedAt: null,
    closedBy: null,
    responses: [],
    waitingFor: [CHLOE],
    settleOptions: [],
    viewer: {
      isAuthor: false,
      hasResponded: false,
      canRespond: true,
      canWithdraw: false,
      canDecideNow: false,
      canSettle: false,
      nobodyLeft: false,
    },
    ...over,
  })

  beforeEach(() => {
    localStorage.clear()
    serveDuplicates()
    state.overview = overview()
    state.cards = [
      { proposal: proposal(), listing: toValidate(1) },
      {
        proposal: proposal({
          id: '88888888-8888-4888-8888-888888888888',
          listingId: idAt(2),
          title: '[Exemple] Annonce 2',
          choice: 'discard',
          choiceLabel: 'Écarter',
          reason: 'trop de travaux',
        }),
        listing: toValidate(2),
      },
    ]
    for (const fn of Object.values(actions)) fn.mockReset()
    actions.respond.mockResolvedValue({
      outcome: 'applied',
      message: 'C’est appliqué.',
      proposal: null,
      listingId: null,
      undoable: true,
    })
    actions.finishSession.mockResolvedValue({
      notified: true,
      applied: 0,
      stale: 0,
      message: 'C’est envoyé.',
    })
  })

  it('voit le choix de l’autre et sa raison ; d’accord', async () => {
    const { wrapper } = await mountPage({ mode: 'confirmer', session: SESSION })
    expect(wrapper.get('[data-testid="confirm-banner"]').text()).toContain(
      'Richard propose : À étudier'
    )
    expect(wrapper.get('[data-testid="confirm-banner"]').text()).toContain(
      'Aucune raison donnée.'
    )
    expect(wrapper.get('[data-action="agree"]').text()).toBe(
      'D’accord : À étudier'
    )
    expect(wrapper.get('[data-action="refuse"]').text()).toBe('Non, à écarter')
    await wrapper.get('[data-action="agree"]').trigger('click')
    await flushPromises()
    expect(actions.respond).toHaveBeenCalledWith({
      id: '77777777-7777-4777-8777-777777777777',
      input: { agree: true, sessionId: SESSION },
    })
    expect(wrapper.get('[data-testid="confirm-banner"]').text()).toContain(
      'Richard propose de l’écarter'
    )
    expect(wrapper.get('[data-testid="confirm-banner"]').text()).toContain(
      'Raison : trop de travaux.'
    )
    wrapper.unmount()
  })

  it('non, à écarter : demande une raison, part à trancher', async () => {
    const { wrapper } = await mountPage({ mode: 'confirmer', session: SESSION })
    await wrapper.get('[data-action="refuse"]').trigger('click')
    await wrapper.get('[data-action="reason"]').trigger('click')
    await flushPromises()
    expect(actions.respond).toHaveBeenCalledWith({
      id: '77777777-7777-4777-8777-777777777777',
      input: {
        agree: false,
        choice: 'discard',
        reason: 'Trop cher',
        sessionId: SESSION,
      },
    })
    wrapper.unmount()
  })

  it('non, je la garde : pas de raison à donner', async () => {
    state.cards = [state.cards[1]]
    const { wrapper } = await mountPage({ mode: 'confirmer', session: SESSION })
    expect(wrapper.get('[data-action="refuse"]').text()).toBe(
      'Non, je la garde'
    )
    await wrapper.get('[data-action="refuse"]').trigger('click')
    await flushPromises()
    expect(actions.respond).toHaveBeenCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({ agree: false, choice: 'keep' }),
      })
    )
    wrapper.unmount()
  })

  it('plus tard n’écrit rien ; à la fin, le retour part une fois', async () => {
    const { wrapper } = await mountPage({ mode: 'confirmer', session: SESSION })
    await wrapper.get('[data-action="later"]').trigger('click')
    await wrapper.get('[data-action="agree"]').trigger('click')
    await flushPromises()
    expect(actions.respond).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[data-testid="triage-summary"]').text()).toContain(
      'C’est fait'
    )
    expect(wrapper.get('[data-testid="summary-list"]').text()).toContain(
      'Plus tard'
    )
    expect(wrapper.get('[data-testid="summary-list"]').text()).toContain(
      'Écartée'
    )
    expect(actions.finishSession).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('un désaccord propose d’aller trancher à la fin', async () => {
    state.cards = [state.cards[0]]
    actions.respond.mockResolvedValue({
      outcome: 'to_settle',
      message: 'C’est noté.',
      proposal: null,
      listingId: null,
      undoable: true,
    })
    const { wrapper } = await mountPage({ mode: 'confirmer', session: SESSION })
    await wrapper.get('[data-action="refuse"]').trigger('click')
    await wrapper.get('[data-action="reason"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-action="go-settle"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('Annuler retire la réponse', async () => {
    actions.undo.mockResolvedValue({ outcome: 'waiting' })
    const { wrapper } = await mountPage({ mode: 'confirmer', session: SESSION })
    await wrapper.get('[data-action="agree"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="triage-undo"]').trigger('click')
    await flushPromises()
    expect(actions.undo).toHaveBeenCalledWith(
      '77777777-7777-4777-8777-777777777777'
    )
    wrapper.unmount()
  })

  it('rien à confirmer', async () => {
    state.cards = []
    const { wrapper } = await mountPage({ mode: 'confirmer', session: SESSION })
    expect(wrapper.get('[data-testid="triage-empty"]').text()).toBe(
      'Rien à confirmer.'
    )
    wrapper.unmount()
  })
})

const found = (over: Partial<SimilarListing> = {}): SimilarListing => ({
  listingId: FOUND_ID,
  title: '[Exemple] T3 déjà suivie',
  status: 'discarded',
  price: 209_000,
  surface: 68,
  rooms: 3,
  commune: 'Bordeaux',
  district: 'Caudéran',
  url: null,
  sellerName: '[Exemple] Cabinet Bastide',
  sellerReference: 'CB-77',
  linkCount: 1,
  updatedAt: '2026-11-10T10:00:00.000Z',
  score: 0.92,
  level: 'very_close',
  matches: [{ kind: 'surface', text: 'Même surface (68 m²)' }],
  differences: [{ kind: 'floor', text: 'Au 3e étage, pas au 2e étage' }],
  ...over,
})

describe('lot 27 : « Déjà vue » dans le tri', () => {
  beforeEach(() => {
    localStorage.clear()
    serveDuplicates()
    state.listError = null
    state.listings = [toValidate(1), toValidate(2)]
    state.similar = [found()]
    state.cards = []
    state.overview = overview()
    mergeMock.targets.length = 0
    for (const fn of Object.values(actions)) fn.mockReset()
  })

  it('D ouvre la recherche : les annonces suivies ressemblantes, avec pourquoi', async () => {
    const { wrapper } = await mountPage({
      etape: 'a-valider',
      session: SESSION,
    })
    expect(wrapper.find('[data-testid="already-seen-panel"]').exists()).toBe(
      false
    )
    expect(wrapper.get('[data-action="already-seen"]').text()).toContain(
      'Déjà vue ? La retrouver'
    )
    await press('d')
    const panel = wrapper.get('[data-testid="already-seen-panel"]')
    expect(panel.text()).toContain('Retrouve « [Exemple] Annonce 1 »')
    expect(panel.text()).toContain('écartées comprises')
    // La recherche part de l'annonce de la carte.
    expect(mergeMock.targets.at(-1)).toEqual({ listingId: idAt(1) })
    const row = panel.get(`[data-similar="${FOUND_ID}"]`)
    expect(row.get('[data-testid="similar-level"]').text()).toBe(
      'Très proche · 92 %'
    )
    expect(row.get('[data-testid="similar-status"]').text()).toBe('Écarté')
    expect(row.text()).toContain('Même surface (68 m²)')
    expect(row.get('[data-testid="similar-differences"]').text()).toContain(
      'Au 3e étage, pas au 2e étage'
    )
    expect(row.text()).toContain('[Exemple] Cabinet Bastide · réf. CB-77')
    // Les raccourcis du tri sont à l'arrêt tant que la recherche est ouverte.
    await press('a')
    expect(actions.decide).not.toHaveBeenCalled()
    await wrapper.get('[data-close-panel]').trigger('click')
    expect(wrapper.find('[data-testid="already-seen-panel"]').exists()).toBe(
      false
    )
    wrapper.unmount()
  })

  it('lot 34 : une annonce à valider est fusionnée dans l’annonce retrouvée, la carte passe', async () => {
    const { wrapper } = await mountPage({
      etape: 'a-valider',
      session: SESSION,
    })
    await wrapper.get('[data-action="already-seen"]').trigger('click')
    await wrapper.get('[data-action="pick-similar"]').trigger('click')
    await flushPromises()
    expect(apiMock.duplicates.mergeGroup).toHaveBeenCalledWith(
      ...mergedInto(FOUND_ID, idAt(1))
    )
    expect(wrapper.find('[data-testid="already-seen-panel"]').exists()).toBe(
      false
    )
    expect(wrapper.get('h1').text()).toBe('[Exemple] Annonce 2')
    expect(wrapper.get('[data-testid="triage-live"]').text()).toContain(
      'Déjà vue : « [Exemple] T3 déjà suivie »'
    )
    await press('p')
    const summary = wrapper.get('[data-testid="triage-summary"]')
    expect(summary.get('[data-testid="summary-totals"]').text()).toContain(
      '1 déjà vue'
    )
    expect(summary.get('[data-testid="summary-list"]').text()).toContain(
      'Déjà vue : « [Exemple] T3 déjà suivie »'
    )
    wrapper.unmount()
  })

  it('un doublon à trancher se voit sur la carte : « C’est la même » fusionne', async () => {
    state.listings = [
      toValidate(1, {
        duplicateQuestions: [
          {
            id: '99999999-9999-4999-8999-999999999990',
            otherId: FOUND_ID,
            otherTitle: '[Exemple] T3 déjà suivie',
            askedAt: '2026-11-10T10:00:00.000Z',
            askedChannel: 'mcp',
          },
        ],
      }),
    ]
    const { wrapper } = await mountPage({
      etape: 'a-valider',
      session: SESSION,
    })
    expect(wrapper.get('[data-testid="triage-duplicate"]').text()).toContain(
      '« [Exemple] T3 déjà suivie »'
    )
    await wrapper.get('[data-action="same"]').trigger('click')
    await flushPromises()
    expect(apiMock.duplicates.mergeGroup).toHaveBeenCalledWith(
      ...mergedInto(FOUND_ID, idAt(1))
    )
    expect(wrapper.find('[data-testid="triage-summary"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('un refus reste dans le panneau, la carte ne bouge pas', async () => {
    apiMock.duplicates.mergeGroup.mockRejectedValue(new Error('réseau coupé'))
    const { wrapper } = await mountPage({
      etape: 'a-valider',
      session: SESSION,
    })
    await press('d')
    await wrapper.get('[data-action="pick-similar"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="already-seen-error"]').text()).toContain(
      'L’annonce n’a pas pu être rattachée.'
    )
    expect(wrapper.get('h1').text()).toBe('[Exemple] Annonce 1')
    wrapper.unmount()
  })

  it('une annonce à étudier est fusionnée dans l’annonce retrouvée, et « Annuler » défait la fusion', async () => {
    const card = fakeEvaluated({
      id: '33333333-3333-4333-8333-333333333333',
      title: '[Exemple] Doublon à étudier',
      status: 'to_study',
      updatedAt: '2026-11-11T09:00:00.000Z',
    })
    state.listings = [card]
    const { wrapper } = await mountPage({
      etape: 'a-etudier',
      session: SESSION,
    })
    expect(wrapper.get('h1').text()).toBe('[Exemple] Doublon à étudier')
    await press('d')
    expect(mergeMock.targets.at(-1)).toEqual({ listingId: card.listing.id })
    const panel = wrapper.get('[data-testid="already-seen-panel"]')
    expect(panel.text()).toContain('la fusion s’annule')
    expect(panel.get('[data-action="pick-similar"]').text()).toBe(
      'C’est la même : fusionner'
    )
    await panel.get('[data-action="pick-similar"]').trigger('click')
    await flushPromises()
    // L'annonce retrouvée, déjà vue, est celle qu'on garde.
    expect(apiMock.duplicates.mergeGroup).toHaveBeenCalledWith(
      ...mergedInto(FOUND_ID, card.listing.id)
    )
    expect(wrapper.find('[data-testid="triage-summary"]').exists()).toBe(true)
    const undo = wrapper.get('[data-testid="triage-undo"]')
    expect(undo.attributes('aria-label')).toBe(
      'Annuler : Déjà vue : « [Exemple] T3 déjà suivie »'
    )
    await undo.trigger('click')
    await flushPromises()
    expect(apiMock.duplicates.undoMerges).toHaveBeenCalledWith({
      mergeIds: ['merge-1'],
    })
    expect(wrapper.get('h1').text()).toBe('[Exemple] Doublon à étudier')
    wrapper.unmount()
  })
})

describe('lot 37 : décider sans quitter l’application', () => {
  const photo = (card: number, n: number) =>
    `https://img.example.test/${card}/${n}.jpg`
  const rich = (index: number, over: Partial<EvaluatedListing> = {}) => {
    const item = toValidate(index, over)
    return {
      ...item,
      listing: {
        ...item.listing,
        propertyTax: null as number | null,
        fieldSources: {},
        description: `${'Une phrase de la description. '.repeat(60)}Fin.`,
        portalPhotos: [photo(index, 1), photo(index, 2)],
        url: 'https://annonces.example.test/1',
      },
    }
  }
  const open = () => mountPage({ etape: 'a-valider', session: SESSION })
  const mainPhoto = (w: Awaited<ReturnType<typeof open>>['wrapper']) =>
    w.get('[data-testid="portal-photo-main"]').attributes('src')

  beforeEach(() => {
    localStorage.clear()
    serveDuplicates()
    state.listError = null
    state.listings = [rich(1), rich(2)]
    state.cards = []
    state.overview = overview()
    for (const fn of Object.values(actions)) fn.mockReset()
    actions.decide.mockResolvedValue(proposed)
    actions.finishSession.mockResolvedValue({ message: 'Envoyé.' })
    for (const fn of Object.values(apiMock.listings)) fn.mockReset()
    // La carte affichée assez longtemps se complète : sans réponse, rien ne change.
    apiMock.listings.complete.mockRejectedValue(new Error('hors ligne'))
    apiMock.listings.context.mockRejectedValue(new Error('hors ligne'))
  })

  it('sans photos, la carte dit qu’elles n’ont pas été relevées', async () => {
    const bare = rich(1)
    state.listings = [
      { ...bare, listing: { ...bare.listing, portalPhotos: [] } },
    ]
    const { wrapper } = await open()
    expect(wrapper.get('[data-testid="triage-no-photo"]').text()).toBe(
      'Photos non relevées : à voir sur le portail.'
    )
    wrapper.unmount()
  })

  it('photos, description entière, ce qui manque : tout est sur la carte', async () => {
    const { wrapper } = await open()
    expect(mainPhoto(wrapper)).toBe(photo(1, 1))
    await press('ArrowRight')
    expect(mainPhoto(wrapper)).toBe(photo(1, 2))
    await press('ArrowLeft')
    expect(mainPhoto(wrapper)).toBe(photo(1, 1))
    expect(wrapper.get('[data-testid="triage-description"]').text()).toMatch(
      /Fin\.$/
    )
    expect(wrapper.get('[data-fact="propertyTax"]').text()).toContain(
      'non indiqué'
    )
    // Jamais gardée : pas encore de question à l'agence (ADR 0052).
    expect(wrapper.find('[data-action="ask"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="questions-later"]').exists()).toBe(true)
    const link = wrapper.get('[data-testid="triage-link"]')
    expect(link.attributes()).toMatchObject({
      href: 'https://annonces.example.test/1',
      target: '_blank',
    })
    expect(link.attributes('rel')).toContain('noopener')
    wrapper.unmount()
  })

  it('F ouvre la photo en plein écran ; aucun choix ne part dessous', async () => {
    const { wrapper } = await open()
    await press('f')
    const viewer = document.querySelector('[data-testid="photo-viewer"]')
    expect(viewer?.textContent).toContain('Photo 1 sur 2')
    await press('a')
    expect(actions.decide).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('compléter sur place : l’écriture part sous garde-fou, la carte est à jour', async () => {
    const saved = rich(1)
    saved.listing = {
      ...saved.listing,
      propertyTax: 1200,
      updatedAt: '2026-11-11T10:00:00.000Z',
    }
    apiMock.listings.update.mockResolvedValue(saved)
    const { wrapper } = await open()
    await wrapper
      .get('[data-fact="propertyTax"] [data-action="edit-fact"]')
      .trigger('click')
    const input = wrapper.get<HTMLInputElement>('#quick-propertyTax')
    expect(document.activeElement).toBe(input.element)
    await input.setValue('1200')
    // Pendant la saisie, aucun raccourci ; un choix demande quoi en faire.
    await press('a', input.element)
    await press('a')
    expect(actions.decide).not.toHaveBeenCalled()
    const { useLeaveGuardStore } = await import('@/stores/leave-guard')
    const guard = useLeaveGuardStore()
    expect(guard.pending?.title).toBe('Saisie rapide')
    guard.stay()
    await wrapper.get('[data-testid="quick-edit"]').trigger('submit')
    await flushPromises()
    expect(apiMock.listings.update).toHaveBeenCalledWith(idAt(1), {
      propertyTax: 1200,
      expectedUpdatedAt: '2026-11-11T09:00:00.000Z',
    })
    expect(wrapper.get('[data-fact="propertyTax"]').text()).toContain('200')
    expect(wrapper.find('[data-testid="quick-edit"]').exists()).toBe(false)
    expect(wrapper.get('h1').text()).toBe('[Exemple] Annonce 1')
    await press('a')
    expect(actions.decide).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('ouvrir le portail prépare la saisie, la position ne bouge pas', async () => {
    const opened = vi.spyOn(window, 'open').mockReturnValue(null)
    const { wrapper, router } = await open()
    await press('o')
    expect(opened).toHaveBeenCalledWith(
      'https://annonces.example.test/1',
      '_blank',
      'noopener,noreferrer'
    )
    expect(wrapper.find('[data-testid="quick-edit"]').exists()).toBe(true)
    expect(router.currentRoute.value.query.pos).toBe('0')
    opened.mockRestore()
    wrapper.unmount()
  })

  it('E puis un chiffre : la raison d’un doigt ; Échap renonce', async () => {
    const { wrapper } = await open()
    await press('2')
    expect(actions.decide).not.toHaveBeenCalled()
    await press('e')
    await press('Escape')
    expect(wrapper.find('[data-testid="discard-reasons"]').exists()).toBe(false)
    await press('e')
    await press('2')
    expect(actions.decide).toHaveBeenCalledWith(
      expect.objectContaining({ choice: 'discard', reason: 'Quartier' })
    )
    wrapper.unmount()
  })

  it('U annule le dernier choix', async () => {
    actions.undo.mockResolvedValue({ outcome: 'withdrawn' })
    const { wrapper } = await open()
    await press('a')
    expect(wrapper.get('h1').text()).toBe('[Exemple] Annonce 2')
    await press('u')
    expect(actions.undo).toHaveBeenCalledWith('proposal-1')
    expect(wrapper.get('h1').text()).toBe('[Exemple] Annonce 1')
    wrapper.unmount()
  })

  it('dans les critères d’abord', async () => {
    const fit = (level: 'in' | 'out') => ({
      criteriaFit: {
        ...toValidate(1).criteriaFit,
        activeCriteria: 1,
        level,
      },
    })
    state.listings = [
      rich(1),
      rich(2, fit('in') as Partial<EvaluatedListing>),
    ].map((item, index) =>
      index === 0
        ? {
            ...item,
            criteriaFit: {
              ...item.criteriaFit,
              activeCriteria: 1,
              level: 'margin',
            },
          }
        : item
    )
    const { wrapper } = await open()
    expect(wrapper.get('h1').text()).toBe('[Exemple] Annonce 2')
    wrapper.unmount()
  })

  it('sans aucun choix : recharger ou revenir de la fiche garde la carte et l’ordre, sans reprise proposée', async () => {
    state.listings = [rich(1), rich(2)]
    const first = await mountPage({ etape: 'a-valider' })
    const query = first.router.currentRoute.value.query as Record<
      string,
      string
    >
    const title = first.wrapper.get('h1').text()
    first.wrapper.unmount()
    // Entre-temps, l'ordre de la file a changé (nouvelle annonce en tête).
    state.listings = [rich(3), rich(2), rich(1)]
    const back = await mountPage(query)
    expect(back.wrapper.get('h1').text()).toBe(title)
    expect(back.wrapper.find('[data-testid="triage-resumed"]').exists()).toBe(
      false
    )
    back.wrapper.unmount()
    // Une nouvelle ouverture n'a rien à reprendre : l'ordre du moment.
    const fresh = await mountPage({ etape: 'a-valider' })
    expect(fresh.wrapper.get('h1').text()).not.toBe(title)
    expect(fresh.wrapper.find('[data-testid="triage-resumed"]').exists()).toBe(
      false
    )
    await fresh.wrapper.get('[data-testid="triage-quit"]').trigger('click')
    await flushPromises()
    const session = fresh.router.currentRoute.value.query.session
    expect(session).toBeUndefined()
  })

  it('un tri sans choix ne s’accumule pas : quitter l’efface, un vieux est oublié', async () => {
    const DAY = 86_400_000
    localStorage.setItem(
      'apart.tri.vieux',
      JSON.stringify({
        order: ['a'],
        picks: [],
        outcome: null,
        outcomeText: null,
        openedAt: new Date(Date.now() - 8 * DAY).toISOString(),
      })
    )
    const { wrapper } = await mountPage({ etape: 'a-valider' })
    expect(localStorage.getItem('apart.tri.vieux')).toBeNull()
    expect(Object.keys(localStorage)).toHaveLength(1)
    await wrapper.get('[data-testid="triage-quit"]').trigger('click')
    await flushPromises()
    expect(Object.keys(localStorage)).toHaveLength(0)
  })

  it('rouvrir l’application reprend le tri ; quitter l’oublie', async () => {
    const first = await open()
    await press('a')
    first.wrapper.unmount()
    // Une annonce arrivée depuis passe après.
    state.listings = [rich(1), rich(2), rich(3)]
    const again = await mountPage({ etape: 'a-valider' })
    expect(again.wrapper.get('h1').text()).toBe('[Exemple] Annonce 2')
    expect(again.wrapper.get('[data-testid="progress"]').text()).toBe(
      'À valider · 2 sur 3'
    )
    expect(
      again.wrapper.get('[data-testid="triage-resumed"]').text()
    ).toContain('après 1 annonce.')
    expect(again.router.currentRoute.value.query.session).toBe(SESSION)
    await again.wrapper.get('[data-testid="triage-quit"]').trigger('click')
    await flushPromises()
    // La proposition d'avant la fermeture est bien annoncée.
    expect(actions.finishSession).toHaveBeenCalledWith(SESSION)
    again.wrapper.unmount()
    const fresh = await mountPage({ etape: 'a-valider' })
    expect(fresh.wrapper.get('h1').text()).toBe('[Exemple] Annonce 1')
    expect(fresh.router.currentRoute.value.query.session).not.toBe(SESSION)
    fresh.wrapper.unmount()
  })

  const question = {
    id: '99999999-9999-4999-8999-999999999990',
    otherId: FOUND_ID,
    otherTitle: '[Exemple] T3 déjà suivie',
    askedAt: '2026-11-10T10:00:00.000Z',
    askedChannel: 'mcp' as const,
  }

  it('un doublon : les deux fiches côte à côte ; « Deux biens différents » garde la carte', async () => {
    state.listings = [rich(1, { duplicateQuestions: [question] })]
    const { wrapper } = await open()
    const table = wrapper.get('[data-testid="duplicate-compare"]')
    expect(table.text()).toContain('Cette annonce')
    expect(table.get('[data-fact="price"]').attributes('data-differs')).toBe(
      'true'
    )
    const differs = table.get('[data-fact="price"] th span')
    expect(differs.text()).toBe('diffère')
    expect(differs.classes()).not.toContain('sr-only')
    // ADR 0057 : la comparaison complète s'ouvre sur place.
    await wrapper.get('[data-action="compare-detail"]').trigger('click')
    expect(wrapper.find('[data-testid="duplicate-compare"]').exists()).toBe(
      false
    )
    expect(
      wrapper.get('[data-testid="duplicate-comparison"]').text()
    ).toContain('Prix cible')
    await wrapper.get('[data-action="distinct-group"]').trigger('click')
    await flushPromises()
    expect(apiMock.duplicates.distinct).toHaveBeenCalledWith({
      pairs: [{ listingId: idAt(1), otherId: FOUND_ID }],
    })
    expect(wrapper.find('[data-testid="triage-duplicate"]').exists()).toBe(
      false
    )
    expect(wrapper.get('h1').text()).toBe('[Exemple] Annonce 1')
    wrapper.unmount()
  })

  it('« C’est la même » avec une fiche moins avancée : la carte est gardée et reste', async () => {
    serveDuplicates(idAt(1))
    state.listings = [rich(1, { duplicateQuestions: [question] })]
    const { wrapper } = await open()
    expect(wrapper.get('[data-testid="keep-text"]').text()).toContain(
      'celle-ci est gardée'
    )
    await wrapper.get('[data-action="same"]').trigger('click')
    await flushPromises()
    expect(apiMock.duplicates.mergeGroup).toHaveBeenCalledWith(
      ...mergedInto(idAt(1), FOUND_ID)
    )
    expect(wrapper.get('h1').text()).toBe('[Exemple] Annonce 1')
    expect(wrapper.find('[data-testid="triage-duplicate"]').exists()).toBe(
      false
    )
    wrapper.unmount()
  })

  it('« Annuler » une fusion rend la carte, même sortie de la liste relue', async () => {
    const gone = rich(1, { duplicateQuestions: [question] })
    const list = ref<unknown>({ items: [gone, rich(2)] })
    state.listData = list
    const { wrapper } = await open()
    await wrapper.get('[data-action="same"]').trigger('click')
    await flushPromises()
    // La liste relue n'a plus l'annonce absorbée.
    list.value = { items: [rich(2)] }
    await flushPromises()
    expect(wrapper.get('h1').text()).toBe('[Exemple] Annonce 2')
    await press('u')
    expect(apiMock.duplicates.undoMerges).toHaveBeenCalledWith({
      mergeIds: ['merge-1'],
    })
    expect(wrapper.get('h1').text()).toBe('[Exemple] Annonce 1')
    state.listData = null
    wrapper.unmount()
  })

  it('les cartes suivantes parties avec la fusion : le bilan s’affiche, « Annuler » les rend', async () => {
    const all = [rich(1, { duplicateQuestions: [question] }), rich(2), rich(3)]
    const list = ref<unknown>({ items: all })
    state.listData = list
    const { wrapper } = await open()
    await wrapper.get('[data-action="same"]').trigger('click')
    await flushPromises()
    // La fusion a aussi absorbé les deux cartes suivantes.
    list.value = { items: [] }
    await flushPromises()
    expect(wrapper.find('[data-testid="triage-summary"]').exists()).toBe(true)
    await useFeedbackStore().messages.at(-1)?.action?.run()
    list.value = { items: all }
    await flushPromises()
    expect(wrapper.get('h1').text()).toBe('[Exemple] Annonce 1')
    expect(wrapper.text()).toContain('1 sur 3')
    state.listData = null
    wrapper.unmount()
  })

  it('deux cartes de suite parties ailleurs : la troisième s’affiche', async () => {
    const list = ref<unknown>({ items: [rich(1), rich(2), rich(3)] })
    state.listData = list
    const { wrapper } = await open()
    list.value = { items: [rich(3)] }
    await flushPromises()
    expect(wrapper.get('h1').text()).toBe('[Exemple] Annonce 3')
    state.listData = null
    wrapper.unmount()
  })

  it('la carte et la suivante complétées d’avance : la fusion part avec leurs nouvelles dates', async () => {
    const at = '2026-11-12T08:00:00.000Z'
    const items = [
      rich(1, {
        duplicateQuestions: [
          { ...question, id: idAt(2), otherId: idAt(2), otherTitle: 'Deux' },
        ],
      }),
      rich(2),
    ].map(item => ({
      ...item,
      listing: { ...item.listing, openDataContext: null },
    }))
    state.listings = items
    apiMock.listings.complete.mockImplementation((id: string) => {
      const item = items.find(i => i.listing.id === id)
      if (!item) return Promise.reject(new Error('autre carte'))
      return Promise.resolve({
        ...item,
        listing: { ...item.listing, updatedAt: at },
      })
    })
    serveDuplicates(idAt(2))
    const { wrapper } = await open()
    await new Promise(resolve => setTimeout(resolve, 300))
    await flushPromises()
    await wrapper.get('[data-action="same"]').trigger('click')
    await flushPromises()
    expect(
      apiMock.duplicates.mergeGroup.mock.calls.at(-1)?.[1].expected
    ).toEqual({ [idAt(1)]: at, [idAt(2)]: at })
    wrapper.unmount()
  })

  it('« Annuler » du message rend aussi la carte, même après un autre choix', async () => {
    state.listings = [
      rich(1, { duplicateQuestions: [question] }),
      rich(2),
      rich(3),
    ]
    const { wrapper } = await open()
    await wrapper.get('[data-action="same"]').trigger('click')
    await flushPromises()
    const undo = useFeedbackStore().messages.at(-1)?.action?.run
    await press('p')
    expect(wrapper.get('h1').text()).toBe('[Exemple] Annonce 3')
    await undo?.()
    await flushPromises()
    expect(apiMock.duplicates.undoMerges).toHaveBeenCalledTimes(1)
    expect(wrapper.get('h1').text()).toBe('[Exemple] Annonce 1')
    wrapper.unmount()
  })

  it('trois fiches : la comparaison complète, et tout se réunit d’un coup', async () => {
    const third = '66666666-6666-4666-8666-666666666666'
    state.listings = [
      rich(1, {
        duplicateQuestions: [
          question,
          { ...question, id: third, otherId: third, otherTitle: 'Une autre' },
        ],
      }),
      rich(2),
    ]
    const { wrapper } = await open()
    const block = wrapper.get('[data-testid="triage-duplicate"]')
    expect(block.text()).toContain('2 autres fiches')
    expect(block.find('[data-testid="duplicate-comparison"]').exists()).toBe(
      true
    )
    await block.get('[data-action="merge-group"]').trigger('click')
    await flushPromises()
    expect(apiMock.duplicates.mergeGroup).toHaveBeenCalledWith(
      FOUND_ID,
      expect.objectContaining({ absorbedIds: [idAt(1), third] })
    )
    expect(wrapper.get('h1').text()).toBe('[Exemple] Annonce 2')
    await press('u')
    expect(apiMock.duplicates.undoMerges).toHaveBeenCalledWith({
      mergeIds: ['merge-1', 'merge-2'],
    })
    expect(wrapper.get('h1').text()).toBe('[Exemple] Annonce 1')
    wrapper.unmount()
  })

  it('trois fiches : une seule à part laisse la question sur l’autre', async () => {
    const third = '66666666-6666-4666-8666-666666666666'
    state.listings = [
      rich(1, {
        duplicateQuestions: [
          question,
          { ...question, id: third, otherId: third, otherTitle: 'Une autre' },
        ],
      }),
    ]
    const { wrapper } = await open()
    await wrapper.get(`[data-apart="${third}"]`).trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="triage-duplicate"]').text()).toContain(
      '« [Exemple] T3 déjà suivie »'
    )
    expect(wrapper.find('[data-action="same"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('une fusion refusée se dit sur la carte, qui reste', async () => {
    apiMock.duplicates.mergeGroup.mockRejectedValue(new Error('réseau coupé'))
    state.listings = [rich(1, { duplicateQuestions: [question] })]
    const { wrapper } = await open()
    await wrapper.get('[data-action="same"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="duplicate-error"]').text()).toContain(
      'La fusion a échoué.'
    )
    expect(wrapper.get('h1').text()).toBe('[Exemple] Annonce 1')
    wrapper.unmount()
  })

  it('une annonce à étudier : la donnée manquante devient une question à l’agence', async () => {
    const card = rich(1)
    card.listing.status = 'to_study'
    state.listings = [{ ...card, neverKept: false, tasks: [] }]
    apiMock.tasks.create.mockResolvedValue({
      id: 'task-1',
      done: false,
      field: 'propertyTax',
    })
    const { wrapper } = await mountPage({
      etape: 'a-etudier',
      session: SESSION,
    })
    const row = () => wrapper.get('[data-fact="propertyTax"]')
    await row().get('[data-action="ask"]').trigger('click')
    await flushPromises()
    expect(apiMock.tasks.create).toHaveBeenCalledWith(
      idAt(1),
      expect.objectContaining({ field: 'propertyTax' })
    )
    expect(row().text()).toContain('question prévue')
    wrapper.unmount()
  })
})
