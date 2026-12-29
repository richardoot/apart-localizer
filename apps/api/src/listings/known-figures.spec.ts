import { describe, expect, it } from 'vitest'
import { DEFAULT_ASSUMPTIONS, ListingInputSchema } from '@apart/contracts'
import type { EvaluatedListing } from '@apart/contracts'
import { criteriaCandidateOf } from './criteria-match.service'
import { evaluateListing } from './evaluate'
import { comparator } from './listings.service'

/** Une annonce sans prix ou sans loyer ne se trie ni ne se juge. */
const item = (
  id: string,
  price: number,
  targetRent: number | null
): EvaluatedListing => {
  const listing = {
    ...ListingInputSchema.parse({
      title: id,
      price,
      surface: 45,
      renovationItems: [],
      rentalPlan: { targetRent },
    }),
    id,
  }
  return {
    listing,
    evaluation: evaluateListing(listing, DEFAULT_ASSUMPTIONS),
  } as unknown as EvaluatedListing
}
const items = [
  item('sans-loyer', 100_000, null),
  item('sans-prix', 0, 800),
  item('cher', 300_000, 800),
  item('bon', 120_000, 800),
]

describe('tri des annonces dont la rentabilité ne se calcule pas', () => {
  it.each(['score', 'grossYield', 'netYield', 'effort', 'discount'] as const)(
    '%s : à la fin, dans les deux sens',
    sort => {
      for (const order of ['asc', 'desc'] as const) {
        const ids = [...items]
          .sort(comparator({ sort, order }))
          .map(i => i.listing.id)
        expect(ids.slice(0, 2).sort(), order).toEqual(['bon', 'cher'])
      }
    }
  )
  it('prix : l’inconnu n’est pas le moins cher', () => {
    const ids = [...items]
      .sort(comparator({ sort: 'price', order: 'asc' }))
      .map(i => i.listing.id)
    expect(ids).toEqual(['sans-loyer', 'bon', 'cher', 'sans-prix'])
  })
})

describe('le verdict lu par un critère de recherche', () => {
  it('null sans prix ou sans loyer', () => {
    expect(items.map(i => criteriaCandidateOf(i).verdict)).toEqual([
      null,
      null,
      'off_target',
      'to_dig',
    ])
  })
})
