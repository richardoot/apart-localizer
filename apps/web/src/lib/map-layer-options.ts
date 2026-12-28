import type { MapLayerToggles } from '@/composables/useMapLayers'
import {
  AMENITY_COLORS,
  CRITERIA_COLOR,
  NEIGHBOURHOOD_COLOR,
  POINT_COLORS,
  RENT_ZONE_COLORS,
} from './map-layers'

/** Le dessin d'une couche dans la liste : la légende est à côté de sa case. */
export interface LayerSwatch {
  shape: 'dot' | 'ring' | 'line' | 'area'
  color: string
  label?: string
}

export interface LayerOption {
  key: keyof MapLayerToggles
  label: string
  swatches: readonly LayerSwatch[]
  /** Précision montrée quand la couche est allumée. */
  note?: string
}

export interface LayerGroup {
  label: string
  layers: readonly LayerOption[]
}

export const LAYER_OPTIONS: Record<keyof MapLayerToggles, LayerOption> = {
  criteria: {
    key: 'criteria',
    label: 'Périmètres des critères',
    swatches: [{ shape: 'area', color: CRITERIA_COLOR }],
  },
  neighbourhoods: {
    key: 'neighbourhoods',
    label: 'Quartiers',
    swatches: [{ shape: 'line', color: NEIGHBOURHOOD_COLOR }],
    note: 'Quartiers officiels, IRIS ou commune à défaut.',
  },
  tram: {
    key: 'tram',
    label: 'Arrêts de tram',
    swatches: [{ shape: 'dot', color: POINT_COLORS.tram }],
  },
  bus: {
    key: 'bus',
    label: 'Arrêts de bus',
    swatches: [{ shape: 'dot', color: POINT_COLORS.bus }],
  },
  dvf: {
    key: 'dvf',
    label: 'Ventes DVF (3 ans)',
    swatches: [{ shape: 'dot', color: POINT_COLORS.dvf }],
  },
  rentZones: {
    key: 'rentZones',
    label: 'Zones d’encadrement',
    swatches: Object.entries(RENT_ZONE_COLORS).map(([zone, color]) => ({
      shape: 'area' as const,
      color,
      label: `zone ${zone}`,
    })),
  },
  drives: {
    key: 'drives',
    label: 'Supermarchés drive',
    swatches: [
      {
        shape: 'dot',
        color: AMENITY_COLORS.drives,
        label: 'Carrefour, Auchan, Intermarché',
      },
      { shape: 'ring', color: AMENITY_COLORS.drives, label: 'autre enseigne' },
    ],
    note: 'Pâle : drive à vérifier.',
  },
  athletics: {
    key: 'athletics',
    label: 'Pistes d’athlétisme',
    swatches: [{ shape: 'dot', color: AMENITY_COLORS.athletics }],
  },
  fitness: {
    key: 'fitness',
    label: 'Fitness Park',
    swatches: [{ shape: 'dot', color: AMENITY_COLORS.fitness }],
  },
}

/** La carte des annonces : toutes les couches, rangées par question. */
export const LISTINGS_LAYER_GROUPS: readonly LayerGroup[] = [
  {
    label: 'Recherche',
    layers: [LAYER_OPTIONS.criteria, LAYER_OPTIONS.neighbourhoods],
  },
  { label: 'Transports', layers: [LAYER_OPTIONS.tram, LAYER_OPTIONS.bus] },
  {
    label: 'Prix et loyers',
    layers: [LAYER_OPTIONS.dvf, LAYER_OPTIONS.rentZones],
  },
  {
    label: 'Équipements',
    layers: [
      LAYER_OPTIONS.drives,
      LAYER_OPTIONS.athletics,
      LAYER_OPTIONS.fitness,
    ],
  },
]
