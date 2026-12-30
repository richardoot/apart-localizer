/**
 * Lot 34 (ADR 0052) : les annonces à valider sont de vraies annonces. Les
 * changements de statut qui ont un sens, ce que le journal, « Ce qui a
 * changé » et les notifications en disent. Données fictives.
 */
import { describe, expect, it } from 'vitest'
import { ACTIVE_LISTING_STATUSES, ListingStatusSchema } from '@apart/contracts'
import type { ListingStatus } from '@apart/contracts'
import {
  NEVER_KEPT_QUIET_ACTIONS,
  counterChoice,
  decisionChoiceRefusal,
  describeActivity,
  fitForCriteria,
  isToValidate,
  isTrackedStatus,
  listingCriteriaFit,
  listingRowKind,
  mergeRefusal,
  notificationTypeOf,
  notificationsForActivity,
  stageOfDecision,
  stageOfStatus,
  statusChangeRefusal,
  withdrawalRefusal,
  suggestKeep,
  validationStep,
  whatsNewKindOf,
} from '../src/index.js'
import type { MergeListingFacts, MemberNames } from '../src/index.js'

const RICHARD = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const CHLOE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const LISTING = '11111111-1111-4111-8111-111111111111'

const event = (
  before: string,
  after: string,
  over: Record<string, unknown> = {}
) => ({
  id: 'e1',
  action: 'listing.status_changed',
  actorMemberId: RICHARD,
  channel: 'mcp' as const,
  listingId: LISTING,
  before: { status: before },
  after: { status: after, ...over },
  createdAt: '2026-12-01T10:00:00.000Z',
})

describe('Lot 34 : le statut « À valider »', () => {
  it('a son étape, à trier, hors des annonces suivies', () => {
    expect(ListingStatusSchema.options[0]).toBe('to_validate')
    expect(stageOfStatus('to_validate')).toBe('a-valider')
    expect(stageOfDecision({ fromStatus: 'to_validate' })).toBe('a-valider')
    expect(isTrackedStatus('to_validate')).toBe(false)
    expect(ACTIVE_LISTING_STATUSES).not.toContain('to_validate')
    expect(
      listingRowKind({
        status: 'to_validate',
        decision: null,
        stage: null,
        offers: [],
        opinionSummary: null,
      })
    ).toBe('to_sort')
    expect(isToValidate('to_validate')).toBe(true)
    expect(isToValidate(null)).toBe(true)
    expect(isToValidate('to_study')).toBe(false)
  })

  it('se garde, s’écarte ou a disparu du portail, rien d’autre', () => {
    const from = (next: (typeof ListingStatusSchema.options)[number]) =>
      statusChangeRefusal({ current: 'to_validate', next, neverKept: true })
    expect(from('to_validate')).toBeNull()
    expect(from('to_study')).toBeNull()
    expect(from('discarded')).toBeNull()
    expect(from('sold_or_withdrawn')).toBeNull()
    for (const next of ['to_visit', 'offer_made'] as const)
      expect(from(next)).toContain('garde-la')
    expect(decisionChoiceRefusal('to_validate', 'keep')).toBeNull()
    expect(decisionChoiceRefusal('to_validate', 'discard')).toBeNull()
    expect(decisionChoiceRefusal('to_validate', 'to_visit')).toContain(
      'se garde ou s’écarte'
    )
    expect(decisionChoiceRefusal('to_study', 'keep')).toContain('À visiter')
    expect(decisionChoiceRefusal('to_study', 'to_visit')).toBeNull()
  })

  it('« Vendu ou retiré » par le connecteur : tous les liens hors ligne', () => {
    const link = (portal: 'seloger' | 'leboncoin', online: boolean) => ({
      portal,
      online,
    })
    const refused = withdrawalRefusal('sold_or_withdrawn', [
      link('leboncoin', false),
      link('seloger', true),
    ])
    expect(refused).toContain('1 sur 2 encore noté en ligne (SeLoger)')
    expect(refused).toContain('apply_listing_check')
    expect(
      withdrawalRefusal('sold_or_withdrawn', [
        link('seloger', true),
        link('seloger', true),
      ])
    ).toContain('2 sur 2 encore notés en ligne (SeLoger)')
    expect(
      withdrawalRefusal('sold_or_withdrawn', [
        link('leboncoin', false),
        link('seloger', false),
      ])
    ).toBeNull()
    expect(withdrawalRefusal('sold_or_withdrawn', [])).toBeNull()
    expect(withdrawalRefusal('discarded', [link('seloger', true)])).toBeNull()
  })

  it('repêcher : une jamais gardée revient À valider, une suivie jamais', () => {
    expect(
      statusChangeRefusal({
        current: 'discarded',
        next: 'to_validate',
        neverKept: true,
      })
    ).toBeNull()
    expect(
      statusChangeRefusal({
        current: 'discarded',
        next: 'to_study',
        neverKept: true,
      })
    ).toContain('remets-la d’abord')
    expect(
      statusChangeRefusal({
        current: 'discarded',
        next: 'to_validate',
        neverKept: false,
      })
    ).toContain('déjà suivie')
    expect(
      statusChangeRefusal({
        current: 'discarded',
        next: 'to_study',
        neverKept: false,
      })
    ).toBeNull()
  })

  it('le « non » à une annonce à valider est l’autre choix', () => {
    expect(counterChoice('keep', 'to_validate')).toBe('discard')
    expect(counterChoice('discard', 'to_validate')).toBe('keep')
  })

  it('une fusion garde plutôt l’annonce suivie', () => {
    const facts = (over: Partial<MergeListingFacts>): MergeListingFacts => ({
      id: 'a',
      title: '[Exemple]',
      status: 'to_study',
      neverKept: false,
      createdAt: '2026-11-01T10:00:00.000Z',
      mergedIntoId: null,
      locationPrecision: null,
      counts: { links: 1, visits: 0, offers: 0, opinions: 0, tasks: 0 },
      ...over,
    })
    expect(
      suggestKeep(
        facts({ id: 'v', status: 'to_validate', neverKept: true }),
        facts({})
      ).id
    ).toBe('a')
    expect(
      suggestKeep(
        facts({ id: 'v', status: 'to_validate', neverKept: true }),
        facts({ status: 'discarded', neverKept: true })
      ).id
    ).toBe('v')
    // Suivie puis écartée : elle porte peut-être une visite.
    expect(
      suggestKeep(
        facts({ id: 'v', status: 'to_validate', neverKept: true }),
        facts({ status: 'discarded' })
      ).id
    ).toBe('a')
  })
})

describe('Lot 34 : ce qu’on en dit', () => {
  it('l’étape d’un changement', () => {
    const step = (before: string, after: string) =>
      validationStep({ status: before }, { status: after })
    expect(step('to_validate', 'to_study')).toBe('kept')
    expect(step('to_validate', 'discarded')).toBe('dismissed')
    expect(step('discarded', 'to_validate')).toBe('restored')
    expect(step('to_study', 'to_visit')).toBeNull()
    expect(validationStep(null, null)).toBeNull()
  })

  it('le journal', () => {
    expect(describeActivity(event('to_validate', 'to_study')).summary).toBe(
      'a gardé une annonce à valider'
    )
    const discarded = describeActivity(
      event('to_validate', 'discarded', { reason: 'Trop cher' })
    )
    expect(discarded.summary).toBe('a écarté une annonce à valider')
    expect(discarded.changes.map(c => c.after)).toEqual(['Écarté', 'Trop cher'])
    expect(describeActivity(event('discarded', 'to_validate')).summary).toBe(
      'a remis l’annonce « à valider »'
    )
  })

  it('gardée, elle est nouvelle dans le suivi', () => {
    expect(whatsNewKindOf(event('to_validate', 'to_study'), CHLOE)).toBe(
      'new_listing'
    )
    expect(whatsNewKindOf(event('to_study', 'to_visit'), CHLOE)).toBe(
      'status_change'
    )
  })

  it('garder prévient comme un ajout ; écarter et repêcher ne préviennent pas', () => {
    expect(notificationTypeOf(event('to_validate', 'to_study'))).toBe(
      'listing_created'
    )
    expect(notificationTypeOf(event('to_validate', 'discarded'))).toBeNull()
    expect(notificationTypeOf(event('discarded', 'to_validate'))).toBeNull()
    expect(notificationTypeOf(event('to_study', 'visited'))).toBe(
      'status_changed'
    )
  })

  it('une annonce jamais gardée ne prévient que par ses décisions, avis et tâches', () => {
    const context = {
      members: [
        { id: RICHARD, displayName: 'Richard' },
        { id: CHLOE, displayName: 'Chloé' },
      ],
      listingTitle: '[Exemple] T3',
    }
    const checked = {
      ...event('to_validate', 'to_validate'),
      action: 'listing.checked',
      after: { outcome: 'changed', summary: 'Prix' },
    }
    expect(notificationsForActivity(checked, context)).toHaveLength(1)
    expect(
      notificationsForActivity(checked, { ...context, listingNeverKept: true })
    ).toEqual([])
    expect(
      notificationsForActivity(
        {
          ...checked,
          action: 'decision.proposed',
          after: { choiceLabel: 'À étudier' },
        },
        { ...context, listingNeverKept: true }
      )
    ).toHaveLength(1)
  })
})

describe('le journal et la fusion d’une annonce à valider', () => {
  const names: MemberNames = new Map()
  const line = (after: Record<string, unknown>) =>
    describeActivity(
      {
        action: 'listing.found',
        channel: 'mcp',
        actorMemberId: null,
        before: null,
        after,
      },
      names
    ).summary

  it('dit d’où vient l’annonce', () => {
    expect(line({ origin: 'exploration', price: 200000 })).toContain(
      'en explorant les portails'
    )
    expect(line({ origin: 'email', price: null })).toContain('par e-mail')
  })

  it('garde les lignes d’une annonce jamais gardée sur sa fiche', () => {
    expect(NEVER_KEPT_QUIET_ACTIONS).toContain('listing.found')
    expect(NEVER_KEPT_QUIET_ACTIONS).not.toContain('listing.status_changed')
  })

  it('refuse d’absorber une annonce suivie dans une annonce jamais gardée', () => {
    const counts = { links: 1, visits: 0, offers: 0, opinions: 0, tasks: 0 }
    const side = (
      id: string,
      status: ListingStatus,
      neverKept = status === 'to_validate'
    ) => ({
      id,
      title: id,
      status,
      neverKept,
      mergedIntoId: null,
      counts,
    })
    const found = side('a', 'to_validate')
    expect(mergeRefusal(found, side('b', 'to_visit'))).toContain(
      'garde plutôt la fiche suivie'
    )
    expect(mergeRefusal(side('b', 'to_visit'), found)).toBeNull()
    expect(mergeRefusal(found, side('b', 'to_validate'))).toBeNull()
    expect(mergeRefusal(found, side('b', 'discarded', true))).toBeNull()
    // Une écartée jamais gardée ne reprend pas non plus une annonce suivie.
    const dismissed = side('a', 'discarded', true)
    for (const status of ['to_visit', 'discarded'] as const) {
      expect(mergeRefusal(dismissed, side('b', status, false))).toContain(
        'garde plutôt la fiche suivie'
      )
    }
  })
})

describe('l’adéquation d’une annonce pas encore comparée', () => {
  it('est « à confirmer », jamais « dans les critères »', () => {
    const fit = listingCriteriaFit({
      entries: [],
      since: null,
      status: 'to_validate',
      plannedVisits: 0,
      notCompared: true,
    })
    expect(fit).toMatchObject({
      level: 'to_confirm',
      reasons: ['pas encore comparée aux critères'],
    })
    expect(fitForCriteria(fit, 'c1', 'to_validate', 0).level).toBe('to_confirm')
    expect(
      listingCriteriaFit({
        entries: [],
        since: null,
        status: 'to_validate',
        plannedVisits: 0,
      }).level
    ).toBe('in')
  })
})
