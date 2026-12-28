import { defineStore } from 'pinia'
import { ref } from 'vue'
import { DEFAULT_LAYER_TOGGLES } from '@/composables/useMapLayers'
import type { MapLayerToggles } from '@/composables/useMapLayers'
import type { MarkerColorBy } from '@/lib/map-markers'

export const MAP_DISPLAY_STORAGE_KEY = 'apart-localizer-map-display'

export function mapDisplayStorageKey(
  userId: string | null | undefined
): string {
  return userId
    ? `${MAP_DISPLAY_STORAGE_KEY}:${userId}`
    : MAP_DISPLAY_STORAGE_KEY
}

export interface MapCamera {
  center: [number, number]
  zoom: number
}

/** Les couches enregistrées : clés connues et booléens seulement. */
function readToggles(value: unknown): MapLayerToggles {
  const toggles = { ...DEFAULT_LAYER_TOGGLES }
  if (typeof value !== 'object' || value === null) return toggles
  for (const key of Object.keys(toggles) as (keyof MapLayerToggles)[]) {
    const stored = (value as Record<string, unknown>)[key]
    if (typeof stored === 'boolean') toggles[key] = stored
  }
  return toggles
}

/**
 * Ce que montre la carte des annonces (ADR 0050) : couches allumées et
 * couleur des repères, retenues par personne et par appareil comme le fond
 * (`stores/base-map.ts`) ; l'endroit regardé, retenu pour la session, pour
 * retrouver la carte telle quelle en revenant d'une fiche.
 */
export const useMapDisplayStore = defineStore('mapDisplay', () => {
  const toggles = ref<MapLayerToggles>({ ...DEFAULT_LAYER_TOGGLES })
  const colorBy = ref<MarkerColorBy>('verdict')
  const camera = ref<MapCamera | null>(null)
  const userId = ref<string | null>(null)

  /** L'affichage de cette personne sur cet appareil ; appelé à chaque connexion. */
  function load(nextUserId: string | null | undefined): void {
    const next = nextUserId ?? null
    if (next !== userId.value) camera.value = null
    userId.value = next
    let stored: Record<string, unknown> = {}
    try {
      const parsed: unknown = JSON.parse(
        localStorage.getItem(mapDisplayStorageKey(next)) ?? '{}'
      )
      if (typeof parsed === 'object' && parsed !== null)
        stored = parsed as Record<string, unknown>
    } catch {
      // Stockage indisponible ou illisible : l'affichage par défaut.
    }
    toggles.value = readToggles(stored.toggles)
    colorBy.value = stored.colorBy === 'status' ? 'status' : 'verdict'
  }

  function save(): void {
    try {
      localStorage.setItem(
        mapDisplayStorageKey(userId.value),
        JSON.stringify({ toggles: toggles.value, colorBy: colorBy.value })
      )
    } catch {
      // Stockage indisponible : le choix vaut pour la session.
    }
  }

  function setToggles(next: MapLayerToggles): void {
    toggles.value = next
    save()
  }
  function setColorBy(next: MarkerColorBy): void {
    colorBy.value = next
    save()
  }
  function setCamera(next: MapCamera): void {
    camera.value = next
  }

  return {
    toggles,
    colorBy,
    camera,
    userId,
    load,
    setToggles,
    setColorBy,
    setCamera,
  }
})
