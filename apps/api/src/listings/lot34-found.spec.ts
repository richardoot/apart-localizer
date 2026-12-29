import { ListingInputSchema } from '@apart/contracts'
import type { DuplicateCandidate } from '@apart/contracts'
import { describe, expect, it, vi } from 'vitest'
import { mapLimit } from '../common/map-limit'
import { matchesSearch } from '../mcp/mcp-drafts'
import { foundQuestions } from './found-listings.service'
import {
  minimalListingInput,
  salvageListingInput,
} from './legacy-drafts.service'
import { offlineLocation } from './offline-location'

/** Lot 34 : les annonces à valider et la conversion des brouillons. Données fictives. */

describe('une fiche de brouillon abîmée', () => {
  const good = {
    title: '[Exemple] T2 Bacalan',
    price: 150_000,
    surface: 42,
    location: { commune: 'Bordeaux', district: 'Bacalan' },
  }

  it('est reprise telle quelle quand elle est lisible', () => {
    expect(salvageListingInput(good)).toEqual(ListingInputSchema.parse(good))
  })

  it('ne perd que les champs illisibles, sous-champs compris', () => {
    const read = salvageListingInput({
      ...good,
      dpeClass: 'Z',
      surface: 'quarante',
      rooms: 2,
      location: { commune: 'Bordeaux', precision: 'à peu près' },
    })
    expect(read).toMatchObject({
      title: good.title,
      price: 150_000,
      rooms: 2,
      surface: null,
      dpeClass: null,
      location: { commune: 'Bordeaux', precision: null },
    })
  })

  it('a toujours un titre et un prix, même sans rien de lisible', () => {
    for (const raw of [null, 'texte', 12, [], {}, { title: null, price: -3 }]) {
      expect(salvageListingInput(raw)).toMatchObject({
        title: 'Annonce reçue',
        price: 0,
      })
    }
  })

  it('se réduit à l’essentiel en dernier recours', () => {
    const input = ListingInputSchema.parse(good)
    expect(minimalListingInput(input)).toMatchObject({
      title: good.title,
      price: 150_000,
      surface: null,
      location: { commune: 'Bordeaux', district: null },
    })
  })
})

describe('les questions de doublon d’une annonce trouvée', () => {
  const candidate = (
    id: string,
    over: Partial<DuplicateCandidate> = {}
  ): DuplicateCandidate =>
    ({
      listingId: id,
      title: id,
      status: 'to_study',
      score: 0.5,
      certain: false,
      reasons: [],
      ...over,
    }) as unknown as DuplicateCandidate

  it('garde un doublon probable faible comme question, jamais une écartée', () => {
    expect(foundQuestions([])).toEqual([])
    expect(
      foundQuestions([
        candidate('a', { status: 'discarded' }),
        candidate('b'),
        candidate('c'),
      ]).map(d => d.listingId)
    ).toEqual(['b'])
  })
})

describe('le repère hors ligne', () => {
  const input = ListingInputSchema.parse({
    title: 'x',
    price: 1,
    location: { commune: 'Bordeaux' },
  })

  it('prend le centre de la commune, ou rien', async () => {
    const point = { type: 'Point' as const, coordinates: [-0.57, 44.84] }
    const found = await offlineLocation(
      { communeInteriorPoint: vi.fn().mockResolvedValue(point) },
      input,
      null
    )
    expect(found.listing.location).toMatchObject({
      point,
      precision: 'commune',
    })
    expect(found.area).toMatchObject({ kind: 'commune' })
    const none = await offlineLocation(
      { communeInteriorPoint: vi.fn().mockRejectedValue(new Error('base')) },
      input,
      null
    )
    expect(none).toEqual({ listing: input, area: null })
  })
})

describe('mapLimit', () => {
  it('garde l’ordre et ne dépasse pas la limite', async () => {
    let running = 0
    let most = 0
    const result = await mapLimit([3, 1, 2, 0], 2, async n => {
      running += 1
      most = Math.max(most, running)
      await new Promise(resolve => setTimeout(resolve, n))
      running -= 1
      return n * 10
    })
    expect(result).toEqual([30, 10, 20, 0])
    expect(most).toBe(2)
  })
})

describe('la recherche de list_drafts', () => {
  it('ignore la casse et les accents, tous les mots comptent', () => {
    const draft = {
      listing: ListingInputSchema.parse({
        title: 'T3 rénové',
        price: 1,
        location: { commune: 'Bègles' },
      }),
      url: null,
      dismissReason: 'trop cher',
    }
    expect(matchesSearch(draft, 'BEGLES renove')).toBe(true)
    expect(matchesSearch(draft, 'cher')).toBe(true)
    expect(matchesSearch(draft, 'begles neuf')).toBe(false)
    expect(matchesSearch(draft, undefined)).toBe(true)
  })
})
