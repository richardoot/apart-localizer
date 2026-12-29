/**
 * Lot 33 : « Ce qui t'attend » commence par ce qui n'attend pas : la visite
 * du jour, puis la contre-proposition d'un vendeur. Données fictives.
 */
import { describe, expect, it } from 'vitest'
import { STAGE_AGENDA_KEYS } from '@apart/contracts'
import { agendaActionLabel, workflowOverview } from '../src/index.js'
import type { WorkflowListingFact } from '../src/index.js'

const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const NOW = new Date('2026-11-10T08:00:00.000Z')

const fact = (over: Partial<WorkflowListingFact>): WorkflowListingFact => ({
  id: 'l1',
  status: 'to_study',
  fit: { level: 'in', kept: null },
  plannedVisits: 0,
  viewerRated: true,
  lastOffer: null,
  decision: null,
  ...over,
})
const overview = (listings: WorkflowListingFact[], visitedAt?: string) =>
  workflowOverview({
    viewerId: ME,
    decideTogether: true,
    activeMembers: [{ id: ME, displayName: 'Richard' }],
    listings,
    drafts: [],
    proposals: [],
    now: NOW,
    ...(visitedAt ? { plannedVisits: [{ listingId: 'v', visitedAt }] } : {}),
  })
const offers = (o: ReturnType<typeof overview>) =>
  o.stages.find(s => s.stage === 'offres')?.sub

describe('Lot 33 : la contre-proposition du vendeur attend une réponse', () => {
  it('une ligne à elle, qui ouvre l’annonce, et l’étape Offres le dit', () => {
    const o = overview([
      fact({ id: 'c', status: 'offer_made', lastOffer: 'counter_offer' }),
      fact({ id: 'p', status: 'offer_made', lastOffer: 'pending' }),
    ])
    expect(o.agenda).toEqual([
      {
        key: 'counter_offers',
        count: 1,
        label: 'contre-proposition reçue',
        stage: 'offres',
        detail: 'le vendeur attend une réponse',
        listingId: 'c',
      },
    ])
    expect(offers(o)).toBe('1 à répondre')
    expect(agendaActionLabel('counter_offers')).toBe('Répondre')
    expect(STAGE_AGENDA_KEYS).toContain('counter_offers')
  })

  it('plusieurs : au pluriel, sans annonce unique', () => {
    const o = overview([
      fact({ id: 'c', status: 'offer_made', lastOffer: 'counter_offer' }),
      fact({ id: 'd', status: 'offer_made', lastOffer: 'counter_offer' }),
    ])
    expect(o.agenda[0]).toMatchObject({
      count: 2,
      label: 'contre-propositions reçues',
      listingId: null,
    })
  })

  it('une offre conclue ou en attente ne demande rien', () => {
    const o = overview([
      fact({ id: 'a', status: 'offer_accepted', lastOffer: 'accepted' }),
      fact({ id: 'p', status: 'offer_made', lastOffer: 'pending' }),
    ])
    expect(o.agenda).toEqual([])
    expect(offers(o)).toBe('Réponse attendue')
  })

  it('l’ordre : la visite du jour, la contre-proposition, puis le tri', () => {
    const o = overview(
      [
        fact({ id: 'a' }),
        fact({ id: 'v', status: 'to_visit', plannedVisits: 1 }),
        fact({ id: 'c', status: 'offer_made', lastOffer: 'counter_offer' }),
      ],
      '2026-11-10T17:30:00.000Z'
    )
    expect(o.agenda.map(i => i.key)).toEqual([
      'visit_today',
      'counter_offers',
      'to_sort',
    ])
  })
})
