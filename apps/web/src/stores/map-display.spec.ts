import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { DEFAULT_LAYER_TOGGLES } from '@/composables/useMapLayers'
import { mapDisplayStorageKey, useMapDisplayStore } from './map-display'

describe('store de l’affichage de la carte', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
  })

  it('retient couches et couleur par personne, l’endroit pour la session', () => {
    const store = useMapDisplayStore()
    store.load('a')
    store.setToggles({ ...DEFAULT_LAYER_TOGGLES, tram: true })
    store.setColorBy('status')
    store.setCamera({ center: [-0.5, 44.8], zoom: 13 })
    store.load('b')
    expect(store.toggles.tram).toBe(false)
    expect(store.colorBy).toBe('verdict')
    expect(store.camera).toBeNull()
    setActivePinia(createPinia())
    const again = useMapDisplayStore()
    again.load('a')
    expect(again.toggles.tram).toBe(true)
    expect(again.colorBy).toBe('status')
  })

  it('ignore un enregistrement illisible ou inconnu', () => {
    const store = useMapDisplayStore()
    localStorage.setItem(mapDisplayStorageKey('a'), '{oups')
    store.load('a')
    expect(store.toggles).toEqual(DEFAULT_LAYER_TOGGLES)
    localStorage.setItem(
      mapDisplayStorageKey('a'),
      '{"toggles":{"bus":true,"tram":"oui","autre":true}}'
    )
    store.load('a')
    expect(store.toggles).toEqual({ ...DEFAULT_LAYER_TOGGLES, bus: true })
  })
})
