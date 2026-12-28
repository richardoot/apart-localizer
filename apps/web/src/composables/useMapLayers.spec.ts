import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import { withQuery } from '@/test/with-query'

const collection = (name: string) => ({
  type: 'FeatureCollection' as const,
  features: [
    {
      type: 'Feature' as const,
      geometry: {
        type: 'Point' as const,
        coordinates: [-0.58, 44.84] as [number, number],
      },
      properties: { name },
    },
  ],
})

const apiMock = vi.hoisted(() => ({
  opendata: {
    transitStops: vi.fn(),
    rentControlZones: vi.fn(),
    dvf: vi.fn(),
    amenities: vi.fn(),
    neighbourhoods: vi.fn(),
  },
}))

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api')
  return { ...actual, api: apiMock }
})

import {
  DEFAULT_LAYER_TOGGLES,
  DVF_LAYER_MAX,
  useMapLayers,
} from './useMapLayers'
import type { MapLayerToggles } from './useMapLayers'

describe('useMapLayers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    apiMock.opendata.transitStops.mockImplementation((mode: string) =>
      Promise.resolve(collection(mode))
    )
    apiMock.opendata.rentControlZones.mockResolvedValue(collection('zones'))
    apiMock.opendata.dvf.mockResolvedValue(collection('dvf'))
    apiMock.opendata.amenities.mockImplementation((kind: string) =>
      Promise.resolve(collection(kind))
    )
    apiMock.opendata.neighbourhoods.mockResolvedValue(collection('quartiers'))
  })

  it('ne charge une couche que lorsqu’elle est allumée ; DVF suit l’emprise', async () => {
    const toggles = ref<MapLayerToggles>({ ...DEFAULT_LAYER_TOGGLES })
    const bbox = ref<[number, number, number, number] | null>(null)
    const { result, unmount } = withQuery(() => useMapLayers(toggles, bbox))
    await flushPromises()
    expect(DEFAULT_LAYER_TOGGLES).toMatchObject({ criteria: true, tram: false })
    expect(apiMock.opendata.transitStops).not.toHaveBeenCalled()
    expect(apiMock.opendata.rentControlZones).not.toHaveBeenCalled()
    expect(apiMock.opendata.dvf).not.toHaveBeenCalled()
    expect(result.data.value).toEqual({
      tram: null,
      bus: null,
      rentZones: null,
      dvf: null,
      athletics: null,
      drives: null,
      fitness: null,
      neighbourhoods: null,
    })

    toggles.value = {
      ...toggles.value,
      tram: true,
      bus: true,
      rentZones: true,
      dvf: true,
    }
    await flushPromises()
    expect(apiMock.opendata.transitStops).toHaveBeenCalledWith('tram')
    expect(apiMock.opendata.transitStops).toHaveBeenCalledWith('bus')
    expect(apiMock.opendata.rentControlZones).toHaveBeenCalledTimes(1)
    // Pas d'emprise connue : pas de ventes.
    expect(apiMock.opendata.dvf).not.toHaveBeenCalled()
    expect(result.data.value.tram?.features[0]?.properties.name).toBe('tram')
    expect(result.data.value.bus?.features[0]?.properties.name).toBe('bus')

    bbox.value = [-0.7, 44.75, -0.5, 44.9]
    await flushPromises()
    expect(apiMock.opendata.dvf).toHaveBeenCalledWith([-0.7, 44.75, -0.5, 44.9])
    expect(result.data.value.dvf?.features).toHaveLength(1)
    bbox.value = [-0.6, 44.8, -0.55, 44.85]
    await flushPromises()
    expect(apiMock.opendata.dvf).toHaveBeenCalledTimes(2)
    unmount()
  })

  it('lot 11 : équipements par genre et contours, entiers, une fois chacun', async () => {
    const toggles = ref<Partial<MapLayerToggles>>({ athletics: true })
    const { result, unmount } = withQuery(() => useMapLayers(toggles, null))
    await flushPromises()
    expect(apiMock.opendata.amenities).toHaveBeenCalledWith('athletics_track')
    expect(apiMock.opendata.amenities).toHaveBeenCalledTimes(1)
    expect(apiMock.opendata.neighbourhoods).not.toHaveBeenCalled()
    expect(result.data.value.athletics?.features[0]?.properties.name).toBe(
      'athletics_track'
    )
    toggles.value = {
      athletics: true,
      drives: true,
      fitness: true,
      neighbourhoods: true,
    }
    await flushPromises()
    expect(apiMock.opendata.amenities).toHaveBeenCalledWith('supermarket_drive')
    expect(apiMock.opendata.amenities).toHaveBeenCalledWith('fitness_park')
    expect(apiMock.opendata.neighbourhoods).toHaveBeenCalledWith()
    expect(result.data.value.drives?.features[0]?.properties.name).toBe(
      'supermarket_drive'
    )
    expect(result.data.value.neighbourhoods?.features[0]?.properties.name).toBe(
      'quartiers'
    )
    // Éteindre puis rallumer ne recharge pas (couches gardées en cache).
    toggles.value = { athletics: false }
    await flushPromises()
    toggles.value = { athletics: true }
    await flushPromises()
    expect(apiMock.opendata.amenities).toHaveBeenCalledTimes(3)
    unmount()
  })

  it('ADR 0050 : état de chaque couche, nouvel essai, emprise en grille', async () => {
    const toggles = ref<Partial<MapLayerToggles>>({ tram: true, dvf: true })
    const bbox = ref<[number, number, number, number] | null>(null)
    apiMock.opendata.transitStops.mockRejectedValue(new Error('panne'))
    const { result, unmount } = withQuery(() => useMapLayers(toggles, bbox))
    expect(result.status.value).toMatchObject({
      tram: 'loading',
      dvf: 'waiting',
      bus: 'off',
    })
    await flushPromises()
    expect(result.status.value.tram).toBe('error')
    apiMock.opendata.transitStops.mockResolvedValue({
      type: 'FeatureCollection',
      features: [],
    })
    result.retry('tram')
    await flushPromises()
    expect(result.status.value.tram).toBe('empty')

    bbox.value = [-0.6512, 44.7634, -0.5088, 44.8891]
    await flushPromises()
    expect(result.status.value.dvf).toBe('ready')
    expect(apiMock.opendata.dvf).toHaveBeenLastCalledWith([
      -0.66, 44.76, -0.5, 44.89,
    ])
    // Un petit déplacement reste dans la grille : aucune relecture.
    bbox.value = [-0.6515, 44.7631, -0.5085, 44.8895]
    await flushPromises()
    expect(apiMock.opendata.dvf).toHaveBeenCalledTimes(1)
    apiMock.opendata.dvf.mockResolvedValue({
      type: 'FeatureCollection',
      features: Array.from(
        { length: DVF_LAYER_MAX },
        () => collection('v').features[0]
      ),
    })
    bbox.value = [-0.8, 44.7, -0.4, 45]
    await flushPromises()
    expect(result.status.value.dvf).toBe('truncated')
    unmount()
  })
})
