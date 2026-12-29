/**
 * Lot 34 (ADR 0052) : ce que « À valider » a en plus des autres étapes. Les
 * liens rattachés d'office et « Ce n'est pas la même » (lot 18), la dernière
 * exploration et « Garder celles dans les critères », et en tête de la fiche
 * d'où vient l'annonce, avec les trois choix. API simulée, données fictives.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { createPinia, setActivePinia } from 'pinia'
import type { Component } from 'vue'
import type { ListingDiscovery, ListingDraft } from '@apart/contracts'
import {
  EXPLORATION_ID,
  LISTING_ID,
  fakeDraft,
  fakeExplorationSummary,
} from '@/test/exploration-fixtures'
import { fakeEvaluated } from '@/test/fixtures'

const apiMock = vi.hoisted(() => ({
  attachedLinks: { list: vi.fn(), detach: vi.fn() },
  decisions: { keepInCriteria: vi.fn() },
  explorations: { list: vi.fn() },
}))
vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api')
  return { ...actual, api: apiMock }
})

import AttachedLinks from './AttachedLinks.vue'
import FoundPanel from './FoundPanel.vue'
import FoundSection from './FoundSection.vue'
import { useFeedbackStore } from '@/stores/feedback'
import { ApiError } from '@/lib/api'

const n = (value: string) =>
  value.replace(/[\u202f\u00a0]/g, ' ').replace(/\s+/g, ' ')

const stubs = {
  RouterLink: { props: ['to'], template: '<a><slot /></a>' },
  MergeDialog: {
    props: ['item'],
    emits: ['close', 'merged'],
    template: '<div data-testid="merge-dialog" />',
  },
}

function mountWith(component: Component, props = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return mount(component, {
    props,
    global: {
      plugins: [[VueQueryPlugin, { queryClient: client }]],
      stubs,
    },
  })
}

/** Un lien SeLoger rattaché d'office à « [Exemple] T3 68 m², balcon sud ». */
function attachedDraft(over: Partial<ListingDraft> = {}): ListingDraft {
  const base = fakeDraft()
  return fakeDraft({
    id: 'dddddddd-dddd-4ddd-8ddd-dddddddddd11',
    status: 'merged',
    listingId: LISTING_ID,
    portal: 'seloger',
    url: 'https://www.seloger.com/annonces/0000000202.htm',
    listing: {
      ...base.listing,
      price: 219_000,
      sellerType: 'agency',
      sellerName: '[Exemple] Immobilier des Chartrons',
      sellerReference: 'EX-2041',
    },
    attachment: {
      listingId: LISTING_ID,
      listingTitle: '[Exemple] T3 68 m², balcon sud',
      linkId: 'ffffffff-ffff-4fff-8fff-ffffffffff02',
      portal: 'seloger',
      attachedAt: '2026-11-05T17:40:00.000Z',
      fichePrice: 214_000,
      sellerName: '[Exemple] Immobilier des Chartrons',
      sellerReference: 'EX-2041',
      summary: 'Lien SeLoger ajouté : 219 000 € (+5 000 € : frais inclus ?)',
    },
    ...over,
  })
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.clearAllMocks()
})

describe('Liens rattachés d’office', () => {
  it('l’annonce, le portail, le prix comparé, la référence et l’agence', async () => {
    apiMock.attachedLinks.list.mockResolvedValue([
      attachedDraft(),
      attachedDraft({
        id: 'dddddddd-dddd-4ddd-8ddd-dddddddddd12',
        portal: 'bienici',
        listing: { ...attachedDraft().listing, price: 214_000 },
        attachment: {
          ...(attachedDraft().attachment as NonNullable<
            ListingDraft['attachment']
          >),
          portal: 'bienici',
          attachedAt: '2026-11-04T17:40:00.000Z',
        },
      }),
    ])
    const wrapper = mountWith(AttachedLinks)
    await flushPromises()
    expect(apiMock.attachedLinks.list).toHaveBeenCalled()
    const block = wrapper.get('[data-testid="attached-links"]')
    expect(block.text()).toContain(
      'Liens rattachés d’office : même agence, même référence'
    )
    const rows = block.findAll('li')
    expect(rows).toHaveLength(2)
    expect(n(rows[0]?.text() ?? '')).toContain(
      'SeLoger Ajouté à [Exemple] T3 68 m², balcon sud · Réf. EX-2041 · [Exemple] Immobilier des Chartrons'
    )
    expect(n(rows[0]?.get('[data-testid="attached-price"]').text() ?? '')).toBe(
      '219 000 € : 5 000 € de plus'
    )
    expect(rows[1]?.get('[data-testid="attached-price"]').text()).toBe(
      'même prix'
    )
    expect(rows[0]?.text()).toContain('rattaché le 5 nov.')
  })

  it('« Ce n’est pas la même » : confirmation, détachement, l’annonce repasse à valider', async () => {
    const draft = attachedDraft()
    apiMock.attachedLinks.list.mockResolvedValue([draft])
    apiMock.attachedLinks.detach.mockResolvedValue({
      ...draft,
      status: 'pending',
      attachment: null,
      detachedAt: '2026-11-06T09:00:00.000Z',
    })
    const wrapper = mountWith(AttachedLinks)
    await flushPromises()
    await wrapper.get('[data-action="detach"]').trigger('click')
    expect(apiMock.attachedLinks.detach).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('Retirer ce lien de la fiche ?')
    apiMock.attachedLinks.list.mockResolvedValue([])
    await wrapper.get('[data-action="confirm-detach"]').trigger('click')
    await flushPromises()
    expect(apiMock.attachedLinks.detach).toHaveBeenCalledWith(draft.id)
    // Gardée à sa place, dite détachée.
    expect(wrapper.get('[data-testid="attached-detached"]').text()).toBe(
      'Détachée : elle passe dans les annonces à valider.'
    )
    expect(wrapper.find('[data-action="detach"]').exists()).toBe(false)
  })

  it('un refus est affiché ; rien à montrer sans lien rattaché', async () => {
    apiMock.attachedLinks.list.mockResolvedValue([attachedDraft()])
    apiMock.attachedLinks.detach.mockRejectedValue(
      new ApiError(
        409,
        'Ce brouillon n’a pas de lien rattaché d’office à détacher.'
      )
    )
    const wrapper = mountWith(AttachedLinks)
    await flushPromises()
    await wrapper.get('[data-action="detach"]').trigger('click')
    await wrapper.get('[data-action="confirm-detach"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toContain(
      'pas de lien rattaché d’office'
    )
    apiMock.attachedLinks.list.mockResolvedValue([])
    const empty = mountWith(AttachedLinks)
    await flushPromises()
    expect(empty.find('[data-testid="attached-links"]').exists()).toBe(false)
  })
})

const found = (over: Partial<ListingDiscovery> = {}): ListingDiscovery => ({
  origin: 'exploration',
  extractedBy: 'claude',
  receivedAt: '2026-11-05T17:40:00.000Z',
  explorationId: EXPLORATION_ID,
  portal: 'leboncoin',
  excerpt: 'Exemple fictif : T3 traversant.',
  warnings: ['Taxe foncière non affichée : à demander.'],
  emailSubject: null,
  ...over,
})

describe('FoundPanel : la dernière exploration', () => {
  const items = [
    fakeEvaluated({ status: 'to_validate' }),
    fakeEvaluated(
      { status: 'to_validate', id: '22222222-2222-4222-8222-222222222222' },
      { duplicateQuestions: [{ otherId: LISTING_ID } as never] }
    ),
  ]
  beforeEach(() => {
    apiMock.attachedLinks.list.mockResolvedValue([])
    apiMock.explorations.list.mockResolvedValue([fakeExplorationSummary()])
  })

  it('résumé, compte rendu, doublons à trancher ; garder celles dans les critères', async () => {
    const wrapper = mountWith(FoundPanel, { items })
    await flushPromises()
    const banner = n(wrapper.get('[data-testid="exploration-banner"]').text())
    expect(banner).toContain('pour Richard')
    expect(banner).toContain('1 critère · Leboncoin · 4 annonces vues')
    expect(banner).toContain('Voir le compte rendu')
    expect(wrapper.get('[data-testid="waiting-duplicates"]').text()).toBe(
      'Un doublon probable attend toujours ton choix.'
    )
    apiMock.decisions.keepInCriteria.mockResolvedValue({
      kept: [{ listingId: LISTING_ID, title: '[Exemple] T3' }],
      proposed: 0,
      skipped: 1,
    })
    await wrapper.get('[data-action="keep-in-criteria"]').trigger('click')
    await flushPromises()
    expect(apiMock.decisions.keepInCriteria).toHaveBeenCalledWith({
      explorationId: EXPLORATION_ID,
    })
    expect(useFeedbackStore().messages.at(-1)?.text).toBe(
      '1 annonce gardée : à étudier.'
    )
  })

  it('à plusieurs, propose ; rien à garder et une erreur se lisent sur place', async () => {
    const wrapper = mountWith(FoundPanel, { items, agreement: true })
    await flushPromises()
    const button = wrapper.get('[data-action="keep-in-criteria"]')
    expect(button.text()).toBe('Proposer celles « dans les critères »')
    apiMock.decisions.keepInCriteria.mockResolvedValueOnce({
      kept: [],
      proposed: 2,
      skipped: 0,
    })
    await button.trigger('click')
    await flushPromises()
    expect(useFeedbackStore().messages.at(-1)?.text).toContain(
      '2 propositions envoyées'
    )
    apiMock.decisions.keepInCriteria.mockResolvedValueOnce({
      kept: [],
      proposed: 0,
      skipped: 2,
    })
    await button.trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="batch-message"]').text()).toContain(
      'sans doublon à trancher'
    )
    apiMock.decisions.keepInCriteria.mockRejectedValueOnce(
      new ApiError(503, 'Le serveur ne répond pas.')
    )
    await button.trigger('click')
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toContain(
      'Le serveur ne répond pas.'
    )
  })

  it('une ligne repliée au-dessus de la liste : l’exploration et les liens rattachés', async () => {
    apiMock.attachedLinks.list.mockResolvedValue([attachedDraft()])
    const wrapper = mountWith(FoundPanel, { items })
    await flushPromises()
    const fold = wrapper.get('details[data-testid="found-panel"]')
    expect((fold.element as HTMLDetailsElement).open).toBe(false)
    expect(n(fold.get('summary').text())).toMatch(
      /^Exploration le \d+ \S+ · 1 lien rattaché d’office$/
    )
    expect(fold.find('[data-testid="exploration-banner"]').exists()).toBe(true)
    expect(fold.find('[data-testid="attached-links"]').exists()).toBe(true)
  })

  it('sans exploration ni lien rattaché, rien à montrer', async () => {
    apiMock.explorations.list.mockResolvedValue([])
    const wrapper = mountWith(FoundPanel, { items: [] })
    await flushPromises()
    expect(wrapper.text()).toBe('')
  })
})

describe('FoundSection : en tête de la fiche à valider', () => {
  const item = fakeEvaluated({ status: 'to_validate' }, { discovery: found() })

  it('d’où elle vient, ce qui a été lu ; garder, écarter avec une raison', async () => {
    const wrapper = mountWith(FoundSection, { item })
    expect(wrapper.get('[data-testid="found-source"]').text()).toContain(
      'Claude · Leboncoin'
    )
    expect(wrapper.get('[data-testid="found-excerpt"]').text()).toBe(
      'Exemple fictif : T3 traversant.'
    )
    expect(wrapper.get('[data-testid="found-warnings"]').text()).toContain(
      'Taxe foncière non affichée'
    )
    await wrapper.get('[data-action="keep"]').trigger('click')
    expect(wrapper.emitted('keep')).toHaveLength(1)
    await wrapper.get('[data-action="discard"]').trigger('click')
    expect(wrapper.emitted('discard')).toBeUndefined()
    await wrapper.get('[data-action="reason"]').trigger('click')
    expect(wrapper.emitted('discard')).toEqual([['Trop cher']])
    expect(wrapper.find('[data-testid="merge-dialog"]').exists()).toBe(false)
    await wrapper.get('[data-action="same"]').trigger('click')
    expect(wrapper.find('[data-testid="merge-dialog"]').exists()).toBe(true)
  })

  it('à plusieurs, propose ; une proposition en cours retire les choix', () => {
    const shared = mountWith(FoundSection, { item, agreement: true })
    expect(shared.get('[data-action="keep"]').text()).toBe(
      'Proposer de la garder'
    )
    const waiting = mountWith(FoundSection, {
      item: { ...item, decision: { id: 'p' } },
    })
    expect(waiting.find('[data-action="keep"]').exists()).toBe(false)
  })

  it('une alerte e-mail donne son sujet, jamais d’extrait inventé', () => {
    const wrapper = mountWith(FoundSection, {
      item: fakeEvaluated(
        { status: 'to_validate' },
        {
          discovery: found({
            origin: 'email',
            extractedBy: 'parser',
            portal: null,
            excerpt: null,
            explorationId: null,
            emailSubject: 'Alerte fictive',
          }),
        }
      ),
    })
    const source = n(wrapper.get('[data-testid="found-source"]').text())
    expect(source).toContain('Alerte e-mail')
    expect(source).toContain('« Alerte fictive »')
    expect(wrapper.find('[data-testid="found-excerpt"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="found-warnings"]').text()).toContain(
      'analyseur simple'
    )
  })
})
