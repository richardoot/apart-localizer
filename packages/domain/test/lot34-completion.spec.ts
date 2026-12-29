import { describe, expect, it } from 'vitest'
import type { ListingPlacement, Point } from '@apart/contracts'
import {
  completionReplaces,
  externalLookupDue,
  lessPrecisePlacement,
  needsAddressLookup,
} from '../src/index.js'

const point = (x: number): Point => ({ type: 'Point', coordinates: [x, 44.8] })
const placed = (method: ListingPlacement['method']): ListingPlacement => ({
  method,
  precision: 'district',
  matchedText: null,
  area: null,
  toVerify: false,
  reasons: [],
  computedAt: '2026-12-01T10:00:00.000Z',
})

describe('compléter une annonce', () => {
  it('ne remplace jamais un repère par un moins précis', () => {
    const exact = {
      point: point(-0.57),
      precision: 'exact' as const,
      placement: null,
    }
    const district = { point: point(-0.58), precision: 'district' as const }
    expect(lessPrecisePlacement(exact, district)).toBe(true)
    expect(completionReplaces(exact, district)).toBe(false)
    expect(
      completionReplaces(exact, { point: point(-0.58), precision: 'exact' })
    ).toBe(true)
    expect(
      completionReplaces(
        { point: null, precision: null, placement: null },
        district
      )
    ).toBe(true)
    // Un point sans précision connue n'est pas « plus précis ».
    expect(
      lessPrecisePlacement({ point: point(-0.57), precision: null }, district)
    ).toBe(false)
  })

  it('garde un point saisi, et ne réécrit pas le même repère', () => {
    const at = (placement: ListingPlacement) => ({
      point: point(-0.57),
      precision: 'district' as const,
      placement,
    })
    const same = { point: point(-0.57), precision: 'district' as const }
    const better = { point: point(-0.58), precision: 'exact' as const }
    expect(completionReplaces(at(placed('manual')), better)).toBe(false)
    expect(completionReplaces(at(placed('neighbourhood_match')), same)).toBe(
      false
    )
    expect(completionReplaces(at(placed('neighbourhood_match')), better)).toBe(
      true
    )
  })

  it('géocode une adresse pas encore reconnue, une commune jamais placée', () => {
    const base = {
      addressRaw: null,
      commune: 'Bordeaux',
      banId: null,
      placement: null,
    }
    expect(needsAddressLookup(base)).toBe(true)
    expect(needsAddressLookup({ ...base, commune: ' ' })).toBe(false)
    const placement = placed('neighbourhood_match')
    expect(needsAddressLookup({ ...base, placement })).toBe(false)
    const address = { ...base, addressRaw: '12 rue Fictive', placement }
    expect(needsAddressLookup(address)).toBe(true)
    expect(needsAddressLookup({ ...address, banId: 'x' })).toBe(false)
    expect(
      needsAddressLookup({ ...address, placement: placed('manual') })
    ).toBe(false)
  })

  it('rappelle un service muet après dix minutes, un service qui a répondu jamais', () => {
    const now = new Date('2026-12-01T10:10:00.000Z')
    const at = (status: string, searchedAt: string) =>
      externalLookupDue({ status, searchedAt }, now, { firstTime: true })
    expect(at('unavailable', '2026-12-01T10:00:00.000Z')).toBe(true)
    expect(at('unavailable', '2026-12-01T10:01:00.000Z')).toBe(false)
    expect(at('none', '2026-11-01T10:00:00.000Z')).toBe(false)
    expect(externalLookupDue(null, now, { firstTime: true })).toBe(true)
    expect(externalLookupDue(undefined, now, { firstTime: false })).toBe(false)
  })
})
