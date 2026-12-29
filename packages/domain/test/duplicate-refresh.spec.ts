/**
 * Lot 35 (ADR 0053) : la recherche après coup. Ce que la base trie, ce qui
 * relance la recherche, les questions à poser et à retirer. Données fictives.
 */
import { describe, expect, it } from 'vitest'
import type { ListingStatus } from '@apart/contracts'
import {
  duplicatePrefilter,
  duplicateQuestionsPlan,
  probeOfRow,
  touchesDuplicateFacts,
} from '../src/index.js'

describe('le tri de la base', () => {
  it('surface et prix dans une fourchette large, ancien prix et surface au sol compris', () => {
    const filter = duplicatePrefilter({
      price: 200_000,
      previousPrices: [220_000],
      surface: 60,
      surfaceTotal: 65,
    })
    expect(filter?.price?.min).toBeCloseTo(110_000)
    expect(filter?.price?.max).toBeCloseTo(400_000)
    expect(filter?.surface?.min).toBeCloseTo(39)
    expect(filter?.surface?.max).toBeCloseTo(100)
    expect(filter?.linkEndings).toEqual([])
    expect(filter?.referenceKeys).toEqual([])
  })

  it('sans prix ni surface, tout se compare', () => {
    expect(duplicatePrefilter({ url: 'https://exemple.invalid/1' })).toBeNull()
    expect(duplicatePrefilter({ price: 0 })).toBeNull()
  })

  it('un lien se cherche par sa fin, une référence par sa clé, sans doublon', () => {
    const filter = duplicatePrefilter({
      price: 200_000,
      url: 'https://www.bienici.com/annonce/vente/talence/appartement/3pieces/exemple-1-9900500',
      links: ['bienici.com/annonce/exemple-1-9900500', 'exemple.invalid/a/1'],
      reference: 'PRC-9900500',
    })
    expect(filter?.surface).toBeNull()
    expect(filter?.linkEndings).toEqual([
      'exemple-1-9900500',
      'exemple.invalid/a/1',
    ])
    expect(filter?.referenceKeys).toHaveLength(1)
  })
})

describe('la sonde d’une fiche', () => {
  it('garde ses faits connus, sans vide ni identité', () => {
    expect(
      probeOfRow({
        price: 200_000,
        surface: null,
        addressRaw: null,
        addressNormalized: '1 rue Fictive',
        sellerType: 'unknown',
        sellerReference: 'EX-1',
        locationPrecision: 'exact',
      })
    ).toEqual({
      price: 200_000,
      address: '1 rue Fictive',
      reference: 'EX-1',
      precision: 'exact',
    })
    expect(probeOfRow({ sellerType: 'agency' })).toEqual({
      sellerType: 'agency',
    })
  })
})

describe('après une écriture', () => {
  it('seul un fait comparé relance la recherche', () => {
    expect(touchesDuplicateFacts(['notes', 'surface'])).toBe(true)
    expect(touchesDuplicateFacts(['notes', 'rentalPlan'])).toBe(false)
  })

  const candidate = (
    listingId: string,
    score: number,
    status: ListingStatus = 'to_study'
  ) => ({ listingId, score, status })

  it('demande les paires fortes, retire ce qui ne tient plus, laisse le signal en attente', () => {
    expect(
      duplicateQuestionsPlan({
        status: 'to_study',
        candidates: [
          candidate('sure', 1),
          candidate('forte', 0.7),
          candidate('signal', 0.6),
          candidate('attente', 0.55),
          candidate('deja', 0.9),
        ],
        pending: ['attente', 'deja', 'disparue'],
      })
    ).toEqual({ ask: ['sure', 'forte'], withdraw: ['disparue'] })
  })

  it('rien entre deux fiches archivées', () => {
    const plan = (status: ListingStatus) =>
      duplicateQuestionsPlan({
        status,
        candidates: [candidate('ecartee', 0.9, 'discarded')],
        pending: [],
      }).ask
    expect(plan('sold_or_withdrawn')).toEqual([])
    expect(plan('to_study')).toEqual(['ecartee'])
  })
})
