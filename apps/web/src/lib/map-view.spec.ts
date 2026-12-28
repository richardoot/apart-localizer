import { describe, expect, it, vi } from 'vitest'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { MockMap } from '@/test/setup'
import {
  featureAt,
  isOnMarkerOrPopup,
  onStyleReady,
  pointsBounds,
  snapBbox,
} from './map-view'

const mapWith = (...ids: string[]) => {
  const mock = new MockMap({})
  for (const id of ids) mock.addLayer({ id })
  return { mock, map: mock as unknown as MapLibreMap }
}

describe('gestes communs aux cartes', () => {
  it('une couche absente n’empêche pas de trouver les autres', () => {
    const { mock, map } = mapWith('tram')
    mock.rendered = [{ layer: { id: 'tram' }, properties: {} }]
    expect(
      mock.queryRenderedFeatures(null, { layers: ['tram', 'bus'] })
    ).toEqual([])
    expect(featureAt(map, { x: 1, y: 1 }, ['tram', 'bus'])?.layer.id).toBe(
      'tram'
    )
    expect(featureAt(map, { x: 1, y: 1 }, ['bus'])).toBeUndefined()
  })

  it('cherche à l’endroit exact, puis dans la marge', () => {
    const { mock, map } = mapWith('tram')
    const query = vi.spyOn(mock, 'queryRenderedFeatures')
    featureAt(map, { x: 10, y: 20 }, ['tram'], 4)
    expect(query.mock.calls.map(c => c[0])).toEqual([
      [10, 20],
      [
        [6, 16],
        [14, 24],
      ],
    ])
  })

  it('prêt une seule fois, même après une reconstruction du style', () => {
    const { mock, map } = mapWith()
    const ready = vi.fn()
    onStyleReady(map, ready)
    mock.emit('style.load')
    mock.emit('style.load')
    expect(ready).toHaveBeenCalledTimes(1)
  })

  it('reconnaît un repère, une emprise, une grille', () => {
    const marker = document.createElement('div')
    marker.className = 'maplibregl-marker'
    const inside = marker.appendChild(document.createElement('span'))
    expect(
      isOnMarkerOrPopup({
        originalEvent: { target: inside } as unknown as Event,
      })
    ).toBe(true)
    expect(isOnMarkerOrPopup({})).toBe(false)
    expect(pointsBounds([])).toBeNull()
    expect(snapBbox([-0.7, 44.75, -0.5, 44.9])).toEqual([
      -0.7, 44.75, -0.5, 44.9,
    ])
  })
})
