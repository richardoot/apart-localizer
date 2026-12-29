/**
 * Lot 37 (ADR 0055) : une annonce d'avance, jamais de rafale. Aucun réseau.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import type { Ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import type { EvaluatedListing, Listing } from '@apart/contracts'
import { fakeEvaluated } from '@/test/fixtures'

const listings = vi.hoisted(() => ({
  complete: vi.fn(),
  context: vi.fn(),
  update: vi.fn(),
  get: vi.fn(),
}))
vi.mock('@/lib/api', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  api: { listings, tasks: { create: vi.fn() } },
}))
import { TRIAGE_SETTLE_MS, useTriageDetails } from './useTriageDetails'

const id = (n: number) => `dddddddd-dddd-4ddd-8ddd-dddddddddd0${n}`
const card = (n: number, over: Partial<Listing> = {}): EvaluatedListing =>
  fakeEvaluated({
    id: id(n),
    status: 'to_validate',
    openDataContext: null,
    updatedAt: '2026-11-11T09:00:00.000Z',
    ...over,
  })

function setup(
  current: Ref<EvaluatedListing | null>,
  next: Ref<EvaluatedListing | null>
) {
  let details!: ReturnType<typeof useTriageDetails>
  const wrapper = mount(
    defineComponent({
      setup() {
        details = useTriageDetails({ current, next })
        return () => h('div')
      },
    }),
    {
      global: {
        plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]],
      },
    }
  )
  return { details, wrapper }
}
const settle = async () => {
  await vi.advanceTimersByTimeAsync(TRIAGE_SETTLE_MS)
  await flushPromises()
}

describe('useTriageDetails', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    for (const fn of Object.values(listings)) fn.mockReset()
    listings.complete.mockImplementation((key: string) =>
      Promise.resolve(
        fakeEvaluated({ id: key, updatedAt: '2026-11-11T09:30:00.000Z' })
      )
    )
    listings.context.mockResolvedValue({})
  })
  afterEach(() => vi.useRealTimers())

  it('l’affichée puis la suivante, une fois chacune', async () => {
    const current = ref(card(1)) as Ref<EvaluatedListing | null>
    const next = ref(card(2)) as Ref<EvaluatedListing | null>
    const { details, wrapper } = setup(current, next)
    expect(listings.complete).not.toHaveBeenCalled()
    await settle()
    expect(listings.complete.mock.calls).toEqual([[id(1)], [id(2)]])
    expect(listings.context.mock.calls).toEqual([[id(1)], [id(2)]])
    expect(details.ready.value.has(id(2))).toBe(true)
    // La version complétée remplace celle de la liste.
    expect(details.latest(card(1)).listing.updatedAt).toBe(
      '2026-11-11T09:30:00.000Z'
    )
    current.value = card(2)
    next.value = null
    await settle()
    expect(listings.complete).toHaveBeenCalledTimes(2)
    expect(listings.context).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  })

  it('passer vite n’appelle rien pour les cartes traversées', async () => {
    const current = ref(card(1)) as Ref<EvaluatedListing | null>
    const next = ref(null) as Ref<EvaluatedListing | null>
    const { wrapper } = setup(current, next)
    for (const n of [2, 3, 4]) {
      current.value = card(n)
      await vi.advanceTimersByTimeAsync(TRIAGE_SETTLE_MS / 5)
    }
    await settle()
    expect(listings.complete.mock.calls).toEqual([[id(4)]])
    wrapper.unmount()
  })

  it('une annonce suivie n’est pas complétée ; un échec n’arrête pas la lecture', async () => {
    listings.complete.mockRejectedValue(new Error('coupé'))
    const current = ref(
      card(1, { status: 'to_study' })
    ) as Ref<EvaluatedListing | null>
    const next = ref(card(2)) as Ref<EvaluatedListing | null>
    const { wrapper } = setup(current, next)
    await settle()
    expect(listings.complete.mock.calls).toEqual([[id(2)]])
    expect(listings.context.mock.calls).toEqual([[id(1)], [id(2)]])
    wrapper.unmount()
  })

  it('une écriture part avec la dernière date connue', async () => {
    const saved = card(1, { updatedAt: '2026-11-11T10:00:00.000Z' })
    listings.update.mockResolvedValue(saved)
    const current = ref(card(1)) as Ref<EvaluatedListing | null>
    const { details, wrapper } = setup(current, ref(null))
    await settle()
    await details.save(card(1), { propertyTax: 1000 })
    expect(listings.update).toHaveBeenCalledWith(id(1), {
      propertyTax: 1000,
      expectedUpdatedAt: '2026-11-11T09:30:00.000Z',
    })
    expect(details.latest(card(1))).toEqual(saved)
    wrapper.unmount()
  })
})
