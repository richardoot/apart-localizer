/**
 * Lot 21 : les lignes de la page Annonces par étapes, les anciens liens, les
 * cartes du tri. L'état et l'ordre viennent de `domain` ; ici leur mise en
 * mots. Données fictives.
 */
import { describe, expect, it } from 'vitest'
import type {
  DecisionProposal,
  Listing,
  ListingDiscovery,
} from '@apart/contracts'
import { NO_CRITERIA_FIT } from '@apart/contracts'
import { fakeEvaluated, fakeOffer } from '@/test/fixtures'
import {
  confirmLabel,
  legacyStageRedirect,
  listingRow,
  listingTriageCard,
  memberRating,
  orderedRows,
  outLabel,
  outReasonOfListing,
  primaryChoice,
  primaryLabel,
  progressText,
  questionsText,
  rowPillTone,
  shortDay,
  shortVisit,
  stageCta,
  tabOfAction,
} from './workflow'

const NOW = new Date('2026-11-09T12:00:00.000Z')
const RICHARD = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const CHLOE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const members = [
  { id: RICHARD, displayName: 'Richard' },
  { id: CHLOE, displayName: 'Chloé' },
]
const context = { members, meId: RICHARD, now: NOW }

const n = (value: string) => value.replace(/[\u202f\u00a0]/g, ' ')

const decision = (over: Partial<DecisionProposal> = {}): DecisionProposal => ({
  id: '11111111-1111-4111-8111-111111111111',
  target: 'listing',
  listingId: '22222222-2222-4222-8222-222222222222',
  draftId: null,
  title: '[Exemple] T3',
  choice: 'to_visit',
  choiceLabel: 'À visiter',
  reason: null,
  state: 'open',
  resolution: null,
  appliedChoice: null,
  fromStatus: 'to_study',
  fromStage: 'a-etudier',
  author: { id: RICHARD, displayName: 'Richard' },
  channel: 'web',
  sessionId: null,
  createdAt: '2026-11-08T10:00:00.000Z',
  closedAt: null,
  closedBy: null,
  responses: [],
  waitingFor: [{ id: CHLOE, displayName: 'Chloé' }],
  settleOptions: [],
  viewer: {
    isAuthor: true,
    hasResponded: false,
    canRespond: false,
    canWithdraw: true,
    canDecideNow: true,
    canSettle: false,
    nobodyLeft: false,
  },
  ...over,
})

const stage = (over = {}) => ({
  nextVisitAt: null,
  nextVisitNames: [],
  lastVisitAt: null,
  archivedAt: null,
  archivedBy: null,
  ...over,
})

describe('les lignes d’une annonce', () => {
  it('À étudier : prix, coût ; les trois jugements étiquetés ; à trier', () => {
    const row = listingRow(
      'a-etudier',
      fakeEvaluated({ price: 226_000, surface: 66, dpeClass: 'D' }),
      context
    )
    // Lot 25 : la rentabilité n'est plus une colonne « Verdict » sans étiquette.
    expect(row.stats.map(s => s.label)).toEqual([
      'Prix',
      'Prix cible',
      'Coût tout compris',
    ])
    expect(row.judgements.map(j => j.label)).toEqual([
      'Rentabilité',
      'Location',
    ])
    expect(row.meta).toContain('66 m²')
    expect(row.meta).toContain('DPE D')
    expect(row.pill).toBe('À trier')
    expect(row.detail).toBe('Personne n’a encore trié')
    expect(row.action).toEqual({ kind: 'sort', label: 'Trier' })
  })

  it('une proposition prime : en attente, à confirmer, à trancher', () => {
    const waiting = listingRow(
      'a-etudier',
      fakeEvaluated({}, { decision: decision() }),
      context
    )
    expect(waiting.pill).toBe('En attente de Chloé')
    expect(waiting.detail).toBe('Tu proposes : À visiter')
    expect(waiting.action.kind).toBe('open')
    const toConfirm = listingRow(
      'a-etudier',
      fakeEvaluated(
        {},
        {
          decision: decision({
            viewer: { ...decision().viewer, isAuthor: false, canRespond: true },
            author: { id: CHLOE, displayName: 'Chloé' },
            waitingFor: [],
          }),
        }
      ),
      context
    )
    expect(toConfirm.pill).toBe('À confirmer')
    expect(toConfirm.detail).toBe('Chloé propose : À visiter')
    expect(toConfirm.action).toEqual({ kind: 'confirm', label: 'Confirmer' })
  })

  it('À visiter : la prochaine visite, ce qu’il reste à demander', () => {
    const row = listingRow(
      'a-visiter',
      fakeEvaluated(
        { status: 'to_visit' },
        {
          stage: stage({
            nextVisitAt: '2026-11-17T17:30:00.000Z',
            nextVisitNames: ['Richard', 'Chloé'],
          }),
          tasks: [],
        }
      ),
      context
    )
    expect(n(row.stats[0]?.value ?? '')).toBe('mar. 17 nov., 18 h 30')
    expect(row.stats[2]?.value).toBe('Rien')
    expect(row.pill).toBe('Visite prévue')
    expect(row.detail).toBe('Richard et Chloé')
    const none = listingRow(
      'a-visiter',
      fakeEvaluated({ status: 'to_visit' }, { stage: stage(), tasks: [] }),
      context
    )
    expect(none.pill).toBe('Sans date')
    expect(none.detail).toBe('Aucune visite prévue')
    expect(none.action.kind).toBe('plan')
    expect(none.stats[0]?.value).toBe('—')
  })

  it('Visitées : les avis de chacun, sans dévoiler une note masquée', () => {
    const summary = {
      blind: true,
      masked: true,
      revealed: false,
      viewerRated: false,
      members: [
        { memberId: RICHARD, displayName: 'Richard', state: 'missing' },
        { memberId: CHLOE, displayName: 'Chloé', state: 'masked' },
      ],
      rows: [],
      agreements: 0,
      disagreementKeys: [],
      maxGap: null,
      commonScore: null,
      status: 'pending',
      pendingMemberIds: [RICHARD],
      sentence: '',
    }
    const row = listingRow(
      'visitees',
      fakeEvaluated(
        { status: 'visited' },
        {
          opinionSummary: summary as never,
          stage: stage({ lastVisitAt: '2026-11-06T10:00:00.000Z' }),
        }
      ),
      context
    )
    expect(row.meta).toBe('Visitée le 6 nov.')
    expect(row.stats[0]).toEqual({
      label: 'Richard · Chloé',
      value: '— · a noté',
    })
    expect(row.pill).toBe('À toi de noter')
    expect(row.detail).toBe('L’avis de Chloé reste masqué')
    expect(row.stats[1]?.value).toBe('en attente')
  })

  it('Offres : notre offre, la réponse attendue', () => {
    const row = listingRow(
      'offres',
      fakeEvaluated(
        { status: 'offer_made', price: 219_000 },
        {
          offers: [
            fakeOffer({
              amount: 205_000,
              madeAt: '2026-11-04T10:00:00.000Z',
            }),
          ],
        }
      ),
      context
    )
    expect(n(row.stats[0]?.value ?? '')).toBe('205 000 €')
    expect(row.pill).toBe('Réponse attendue')
    expect(row.detail).toBe('Sans réponse depuis 5 j')
    expect(row.action).toEqual({ kind: 'follow', label: 'Suivre' })
    const none = listingRow(
      'offres',
      fakeEvaluated({ status: 'offer_made' }, { offers: [] }),
      context
    )
    expect(none.detail).toBe('Offre à enregistrer')
    expect(none.stats[0]?.value).toBe('—')
    const counter = listingRow(
      'offres',
      fakeEvaluated(
        { status: 'offer_made' },
        {
          offers: [
            fakeOffer({ response: 'counter_offer', counterAmount: 212_000 }),
          ],
        }
      ),
      context
    )
    expect(n(counter.detail)).toBe('Contre-proposition à 212 000 €')
  })

  it('Archives : quand, par qui, repêcher', () => {
    const row = listingRow(
      'archives',
      fakeEvaluated(
        { status: 'discarded', discardReason: 'quartier' },
        {
          stage: stage({
            archivedAt: '2026-11-03T10:00:00.000Z',
            archivedBy: 'Richard et Chloé',
          }),
        }
      ),
      context
    )
    expect(row.stats[1]?.value).toBe('3 nov.')
    expect(row.stats[2]?.value).toBe('Richard et Chloé')
    expect(row.pill).toBe('Écartée')
    expect(row.detail).toBe('Raison : quartier')
    expect(row.action).toEqual({ kind: 'rescue', label: 'Repêcher' })
    const sold = listingRow(
      'archives',
      fakeEvaluated({ status: 'sold_or_withdrawn' }),
      context
    )
    expect(sold.pill).toBe('Vendue')
    expect(sold.action.kind).toBe('open')
    const refused = listingRow(
      'archives',
      fakeEvaluated(
        { status: 'offer_refused' },
        { offers: [fakeOffer({ amount: 225_000 })] }
      ),
      context
    )
    expect(n(refused.detail)).toBe('Offre à 225 000 €')
  })

  it('les petits textes', () => {
    expect(n(shortVisit('2026-11-19T11:30:00.000Z'))).toBe(
      'jeu. 19 nov., 12 h 30'
    )
    expect(n(shortVisit('2026-11-21T09:00:00.000Z'))).toBe('sam. 21 nov., 10 h')
    expect(shortDay('2026-11-06T10:00:00.000Z')).toBe('6 nov.')
    expect(questionsText({ tasks: [] })).toBe('Rien')
    expect(
      questionsText({
        tasks: [
          {
            done: false,
            label: 'Demander le DTG',
            field: null,
          } as never,
        ],
      })
    ).toBe('1 question')
    expect(tabOfAction('plan')).toBe('a-faire')
    expect(tabOfAction('follow')).toBe('negocier')
    expect(tabOfAction('rate')).toBe('synthese')
    expect(tabOfAction('open')).toBeNull()
    expect(rowPillTone('to_settle')).toBe('ai')
    expect(rowPillTone('archived_refused')).toBe('bad')
    expect(rowPillTone('to_sort')).toBe('neutral')
  })

  it('une note visible, ou la moyenne sans note globale', () => {
    const summary = {
      members: [
        { memberId: RICHARD, state: 'rated', rating: 4, average: 3.8 },
        { memberId: CHLOE, state: 'rated', rating: null, average: 3 },
      ],
    } as never
    expect(memberRating(summary, RICHARD)).toBe('4/5')
    expect(memberRating(summary, CHLOE)).toBe('3,0')
    expect(memberRating(summary, 'autre')).toBe('—')
  })

  it('l’ordre de l’étape vient de `domain`', () => {
    const toSort = listingRow(
      'a-etudier',
      fakeEvaluated({ id: '33333333-3333-4333-8333-333333333333' }),
      context
    )
    const waiting = listingRow(
      'a-etudier',
      fakeEvaluated(
        { id: '44444444-4444-4444-8444-444444444444' },
        { decision: decision() }
      ),
      context
    )
    expect(orderedRows('a-etudier', [waiting, toSort])[0]?.id).toBe(toSort.id)
  })

  it('les raisons d’une annonce hors critères', () => {
    expect(
      outReasonOfListing(
        fakeEvaluated(
          {},
          {
            criteriaFit: {
              ...NO_CRITERIA_FIT,
              reasons: ['À 4,2 km du périmètre'],
            },
          }
        )
      )
    ).toBe('À 4,2 km du périmètre')
    expect(outReasonOfListing(fakeEvaluated())).toBe('Hors critères')
    expect(outLabel(2)).toBe('Voir 2 annonces hors critères')
    expect(outLabel(1)).toBe('Voir 1 annonce hors critères')
    expect(confirmLabel(1)).toBe('Confirmer 1 proposition')
    expect(confirmLabel(2)).toBe('Confirmer 2 propositions')
  })
})

describe('lot 34 : une annonce à valider est une annonce', () => {
  const discovery = (
    over: Partial<ListingDiscovery> = {}
  ): ListingDiscovery => ({
    origin: 'exploration',
    extractedBy: 'claude',
    receivedAt: '2026-11-08T08:00:00.000Z',
    explorationId: null,
    portal: 'leboncoin',
    excerpt: null,
    warnings: [],
    emailSubject: null,
    ...over,
  })
  const found = (
    listing: Partial<Listing> = {},
    over: Parameters<typeof fakeEvaluated>[1] = {}
  ) =>
    fakeEvaluated(
      { status: 'to_validate', rentalPlan: null, ...listing },
      { discovery: discovery(), ...over }
    )

  it('d’où elle vient, les mêmes chiffres que les autres étapes, à trier', () => {
    const row = listingRow('a-valider', found(), context)
    expect(row.meta).toContain('Claude · Leboncoin')
    expect(row.stats.map(s => s.label)).toEqual([
      'Prix',
      'Prix cible',
      'Coût tout compris',
    ])
    expect(row.judgements[0]).toMatchObject({
      label: 'Rentabilité',
      value: 'À confirmer',
    })
    expect(row.pill).toBe('À trier')
    expect(row.detail).toBe('Personne n’a encore trié')
    expect(row.action.kind).toBe('sort')
    const email = listingRow(
      'a-valider',
      found(
        { price: 0 },
        { discovery: discovery({ origin: 'email', portal: null }) }
      ),
      context
    )
    expect(email.meta).toContain('Alerte e-mail')
    expect(email.stats[0]?.value).toBe('—')
  })

  it('un doublon à trancher se voit ; en attente, on va voir', () => {
    expect(
      listingRow(
        'a-valider',
        found({}, { duplicateQuestions: [{ otherId: 'x' } as never] }),
        context
      ).detail
    ).toBe('Doublon probable à trancher')
    const waiting = listingRow(
      'a-valider',
      found({}, { decision: decision({ choice: 'keep' }) }),
      context
    )
    expect(waiting.pill).toBe('En attente de Chloé')
    expect(waiting.action).toEqual({ kind: 'open', label: 'Voir' })
  })

  it('la carte du tri : pourquoi Claude l’a proposée, ce qui manque', () => {
    const card = listingTriageCard(
      found(
        {},
        {
          discovery: discovery({ excerpt: 'Traversant, balcon de 8 m²' }),
          criteriaFit: {
            ...NO_CRITERIA_FIT,
            activeCriteria: 1,
            level: 'in',
            name: 'Bastide',
          },
        }
      )
    )
    expect(card.source).toBe('Claude · Leboncoin')
    expect(card.whyTitle).toBe('Pourquoi Claude l’a proposée')
    expect(card.why).toEqual(['Traversant, balcon de 8 m²'])
    expect(card.fit).toContain('Bastide')
    // Sans loyer visé : le verdict n'est pas inventé.
    expect(card.judgements[0]).toMatchObject({
      label: 'Rentabilité',
      value: 'À confirmer',
    })
    expect(card.figures[3]).toMatchObject({
      label: 'Prix cible',
      value: '—',
      note: 'loyer visé inconnu',
    })
  })

  it('une alerte sans prix lu', () => {
    const card = listingTriageCard(
      found(
        { price: 0, dpeClass: null },
        {
          discovery: discovery({
            origin: 'email',
            portal: null,
            emailSubject: 'Alerte fictive',
          }),
        }
      )
    )
    expect(card.whyTitle).toBe('Ce que dit l’alerte')
    expect(card.why).toEqual(['« Alerte fictive »'])
    expect(card.figures[0]).toMatchObject({ label: 'Prix', value: 'prix ?' })
    expect(card.dpe).toBe('DPE inconnu')
  })
})

describe('la carte du tri d’une annonce', () => {
  it('ce qui plaît, ce qui manque, les chiffres', () => {
    const card = listingTriageCard(
      fakeEvaluated(
        { dpeClass: null },
        {
          criteriaFit: {
            ...NO_CRITERIA_FIT,
            activeCriteria: 1,
            level: 'margin',
          },
        }
      )
    )
    // Lot 37 : pas de « pourquoi » pour une annonce suivie ; ses points et son adéquation.
    expect(card.why).toEqual([])
    expect(card.fit).not.toBeNull()
    expect([...card.good, ...card.watch].length).toBeGreaterThan(0)
    expect(card.judgements.map(j => `${j.label} : ${j.value}`)).toEqual([
      expect.stringMatching(/^Rentabilité : /),
      'Recherche : À la marge',
      expect.stringMatching(/^Location : /),
    ])
    expect(card.dpe).toBe('DPE inconnu')
    expect(card.figures).toHaveLength(4)
  })
})

describe('le mode tri', () => {
  it('le bouton principal, le titre', () => {
    expect(primaryChoice('a-valider')).toBe('keep')
    expect(primaryChoice('a-etudier')).toBe('to_visit')
    expect(primaryLabel('a-valider')).toBe('À étudier')
    expect(primaryLabel('a-etudier')).toBe('À visiter')
    expect(progressText('a-valider', 2, 4)).toBe('À valider · 2 sur 4')
    expect(progressText(null, 5, 4)).toBe('4 sur 4')
  })

  it('les boutons d’appel à l’action', () => {
    expect(stageCta('a-valider', 4, 0, 0)).toBe('Trier les 4 annonces')
    expect(stageCta('a-etudier', 1, 0, 0)).toBe('Trier l’annonce')
    expect(stageCta('a-valider', 0, 0, 0)).toBeNull()
    expect(stageCta('a-visiter', 0, 1, 0)).toBe('Planifier la visite sans date')
    expect(stageCta('a-visiter', 0, 2, 0)).toBe(
      'Planifier les visites sans date'
    )
    expect(stageCta('a-visiter', 0, 0, 0)).toBeNull()
    expect(stageCta('visitees', 0, 0, 1)).toBe('Donner mon avis')
    expect(stageCta('visitees', 0, 0, 0)).toBeNull()
    expect(stageCta('offres', 0, 0, 0)).toBeNull()
  })
})

describe('les anciens liens', () => {
  it('?vue=a-valider, ?fit=, ?status= mènent à leur étape', () => {
    expect(legacyStageRedirect({})).toBeNull()
    expect(legacyStageRedirect({ dpe: 'C' })).toBeNull()
    expect(legacyStageRedirect({ vue: 'a-valider', dpe: 'C' })).toEqual({
      etape: 'a-valider',
      dpe: 'C',
    })
    expect(legacyStageRedirect({ fit: 'out' })).toEqual({
      etape: 'a-etudier',
      hors: '1',
    })
    expect(legacyStageRedirect({ fit: 'in,margin' })).toEqual({})
    expect(legacyStageRedirect({ status: 'to_visit,visited' })).toEqual({
      etape: 'a-visiter',
    })
    expect(legacyStageRedirect({ status: ['discarded'] })).toEqual({
      etape: 'archives',
    })
    expect(legacyStageRedirect({ status: 'inconnu' })).toEqual({})
    expect(legacyStageRedirect({ status: 'visited', etape: 'offres' })).toEqual(
      { etape: 'offres' }
    )
    expect(legacyStageRedirect({ vue: 'autre' })).toEqual({})
  })
})
