/**
 * Lot 34 (ADR 0052) : le statut « À valider » et le filtre « suivies », des
 * annonces gardées au moins une fois.
 */
import { describe, expect, it } from 'vitest'
import {
  ListingFiltersSchema,
  ListingListQuerySchema,
  ListingStatusSchema,
  listingFiltersFromQuery,
  listingFiltersToQuery,
} from '../src/index.js'

describe('lot 34 : annonces à valider', () => {
  it('« À valider » est un statut d’annonce', () => {
    expect(ListingStatusSchema.parse('to_validate')).toBe('to_validate')
  })

  it('le filtre « suivies » va et vient par l’URL, absent sinon', () => {
    const query = listingFiltersToQuery(
      ListingFiltersSchema.parse({ tracked: true })
    )
    expect(query).toMatchObject({ tracked: 'true' })
    expect(
      listingFiltersFromQuery(ListingListQuerySchema.parse(query)).tracked
    ).toBe(true)
    expect(
      listingFiltersToQuery(ListingFiltersSchema.parse({}))
    ).not.toHaveProperty('tracked')
  })
})
