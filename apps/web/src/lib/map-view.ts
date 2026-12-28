import type { Map as MapLibreMap, MapGeoJSONFeature } from 'maplibre-gl'

/**
 * Les gestes communs aux trois cartes (ADR 0050) : quand poser les couches,
 * ce qui se trouve sous un clic, les textes de MapLibre en français.
 */

/** Les textes des contrôles et des gestes de MapLibre, en anglais par défaut. */
export const MAP_LOCALE_FR: Record<string, string> = {
  'AttributionControl.ToggleAttribution': 'Afficher ou masquer les sources',
  'AttributionControl.MapFeedback': 'Signaler une erreur de la carte',
  'Map.Title': 'Carte',
  'Marker.Title': 'Repère',
  'NavigationControl.ResetBearing':
    'Glisser pour tourner la carte, cliquer pour remettre le nord en haut',
  'NavigationControl.ZoomIn': 'Zoomer',
  'NavigationControl.ZoomOut': 'Dézoomer',
  'Popup.Close': 'Fermer',
  'CooperativeGesturesHandler.WindowsHelpText':
    'Ctrl + molette pour zoomer sur la carte',
  'CooperativeGesturesHandler.MacHelpText':
    '⌘ + molette pour zoomer sur la carte',
  'CooperativeGesturesHandler.MobileHelpText':
    'Deux doigts pour déplacer la carte',
}

/**
 * Appelle `ready` une fois, dès que le style du fond est lu. L'événement
 * `load` attend en plus toutes les tuiles du premier affichage : sur un
 * réseau lent, ou si une tuile ne répond pas, les couches cochées
 * n'apparaissaient jamais.
 */
export function onStyleReady(map: MapLibreMap, ready: () => void): void {
  let done = false
  map.on('style.load', () => {
    if (done) return
    done = true
    ready()
  })
}

interface ScreenPoint {
  x: number
  y: number
}

/** Marge autour du clic : un arrêt de bus fait 5 px, un doigt bien plus. */
export const HIT_TOLERANCE = { fine: 4, coarse: 14 } as const

/**
 * L'élément sous le clic parmi des couches : l'endroit exact d'abord, puis
 * une petite marge autour. Une couche absente de la carte est ignorée :
 * MapLibre, lui, refuse toute la recherche si une seule manque.
 */
export function featureAt(
  map: MapLibreMap,
  point: ScreenPoint,
  layerIds: readonly string[],
  tolerance = 0
): MapGeoJSONFeature | undefined {
  const layers = layerIds.filter(id => map.getLayer(id))
  if (layers.length === 0) return undefined
  const exact = map.queryRenderedFeatures([point.x, point.y], { layers })[0]
  if (exact || tolerance <= 0) return exact
  return map.queryRenderedFeatures(
    [
      [point.x - tolerance, point.y - tolerance],
      [point.x + tolerance, point.y + tolerance],
    ],
    { layers }
  )[0]
}

/**
 * Vrai si l'événement de la carte vient d'un repère ou d'une fenêtre posés
 * dessus : MapLibre le transmet aussi à la carte, qui ouvrait une seconde
 * fenêtre (le quartier, l'arrêt) sous celle de l'annonce.
 */
export function isOnMarkerOrPopup(event: { originalEvent?: Event }): boolean {
  const target = event.originalEvent?.target
  return (
    target instanceof Element &&
    target.closest('.maplibregl-marker, .maplibregl-popup') !== null
  )
}

/** Le pointeur en main au-dessus des points qui ouvrent une fenêtre. */
export function bindPointerCursor(
  map: MapLibreMap,
  layerIds: readonly string[]
): void {
  for (const id of layerIds) {
    map.on('mouseenter', id, () => {
      map.getCanvas().style.cursor = 'pointer'
    })
    map.on('mouseleave', id, () => {
      map.getCanvas().style.cursor = ''
    })
  }
}

export type Bbox = readonly [number, number, number, number]

/** Le pas de l'emprise demandée au serveur, en degrés (environ un kilomètre). */
export const BBOX_STEP = 0.01

/**
 * L'emprise élargie à une grille : un petit déplacement de la carte garde la
 * même demande au lieu de réveiller l'API (ADR 0048).
 */
export function snapBbox(bbox: Bbox): [number, number, number, number] {
  const down = (v: number) =>
    Math.round(Math.floor(v / BBOX_STEP + 1e-6) * BBOX_STEP * 100) / 100
  const up = (v: number) =>
    Math.round(Math.ceil(v / BBOX_STEP - 1e-6) * BBOX_STEP * 100) / 100
  return [down(bbox[0]), down(bbox[1]), up(bbox[2]), up(bbox[3])]
}

/** L'emprise [[ouest, sud], [est, nord]] de points ; null sans point. */
export function pointsBounds(
  points: readonly (readonly [number, number])[]
): [[number, number], [number, number]] | null {
  if (points.length === 0) return null
  const lngs = points.map(p => p[0])
  const lats = points.map(p => p[1])
  return [
    [Math.min(...lngs), Math.min(...lats)],
    [Math.max(...lngs), Math.max(...lats)],
  ]
}
