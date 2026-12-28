import { describe, expect, it } from 'vitest'
import { fakeEvaluated } from '@/test/fixtures'
import { STATUS_COLORS, groupByPoint, markerLegend } from './map-markers'

const base = fakeEvaluated().listing.location
const visit = fakeEvaluated({ status: 'to_visit' })
const blind = fakeEvaluated({ location: { ...base, point: null } })

describe('repères de la carte des annonces', () => {
  it('« à visiter » et « visitée » n’ont pas la même couleur', () => {
    expect(STATUS_COLORS.to_visit).not.toBe(STATUS_COLORS.visited)
  })
  it('légende : les couleurs présentes, comptées, sans les annonces sans point', () => {
    expect(
      markerLegend([visit, fakeEvaluated(), visit, blind], 'status').map(
        e => `${e.label} ${e.count}`
      )
    ).toEqual(['À étudier 1', 'À visiter 2'])
  })
  it('groupe par endroit et par précision', () => {
    const commune = fakeEvaluated({
      location: { ...base, precision: 'commune' },
    })
    expect(
      groupByPoint([visit, fakeEvaluated(), commune, blind]).map(
        g => g.items.length
      )
    ).toEqual([2, 1])
  })
})
