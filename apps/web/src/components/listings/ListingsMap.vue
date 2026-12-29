<script setup lang="ts">
  import UiButton from '@/components/ui/UiButton.vue'
  import UiSegmented from '@/components/ui/UiSegmented.vue'
  import {
    computed,
    nextTick,
    onBeforeUnmount,
    onMounted,
    ref,
    useId,
    watch,
  } from 'vue'
  import '@/lib/maplibre-worker'
  import * as maplibregl from 'maplibre-gl'
  import type { Map as MapLibreMap, Marker } from 'maplibre-gl'
  import { LISTING_PORTAL_LABELS } from '@apart/contracts'
  import type {
    EvaluatedListing,
    LayerFeatureCollection,
    PointRadius,
  } from '@apart/contracts'
  import {
    knownMetrics,
    locationApproximation,
    orderLinks,
    precisionBadge,
    sellerListLabel,
  } from '@apart/domain'
  import type { PrecisionTone } from '@apart/domain'
  import { useBaseMap } from '@/composables/useBaseMap'
  import type {
    MapLayerData,
    MapLayerStatus,
    MapLayerToggles,
  } from '@/composables/useMapLayers'
  import { DEFAULT_LAYER_TOGGLES } from '@/composables/useMapLayers'
  import { circlePolygon } from '@/lib/geo-circle'
  import {
    ATHLETICS_LAYERS,
    CRITERIA_COLOR,
    CRITERIA_LAYERS,
    DRIVE_LAYERS,
    FITNESS_LAYERS,
    LISTING_AREA_LAYERS,
    LISTING_AREA_SOURCE,
    NEIGHBOURHOOD_HIT_LAYER,
    NEIGHBOURHOOD_HOVER_LAYERS,
    NEIGHBOURHOOD_HOVER_SOURCE,
    NEIGHBOURHOOD_LAYERS,
    POINT_COLORS,
    POPUP_LAYER_IDS,
    RENT_ZONE_LAYERS,
    SURROUNDINGS_ATTRIBUTIONS,
    bindNeighbourhoodHover,
    layerFeaturePopupHtml,
    listingAreaCollection,
    neighbourhoodPopupHtml,
    perimeterLayers,
    pointLayer,
    upsertGeoJsonLayer,
  } from '@/lib/map-layers'
  import {
    formatDistance,
    formatEuros,
    formatPercent,
    plural,
  } from '@/lib/format'
  import { LISTING_STATUS_LABELS, VERDICT_LABELS } from '@/lib/labels'
  import { LISTINGS_LAYER_GROUPS } from '@/lib/map-layer-options'
  import { groupByPoint, markerColor, markerLegend } from '@/lib/map-markers'
  import type { MarkerColorBy, MarkerGroup } from '@/lib/map-markers'
  import {
    HIT_TOLERANCE,
    MAP_LOCALE_FR,
    bindPointerCursor,
    featureAt,
    isOnMarkerOrPopup,
    onStyleReady,
    pointsBounds,
  } from '@/lib/map-view'
  import type { MapCamera } from '@/stores/map-display'
  import {
    DEFAULT_MAP_CENTER,
    DEFAULT_MAP_ZOOM,
    DEFAULT_RADIUS_METERS,
    RADIUS_STEPS,
  } from '@/lib/map-style'
  import BaseMapSwitcher from '@/components/map/BaseMapSwitcher.vue'
  import LayerPicker from '@/components/map/LayerPicker.vue'
  import { useMediaQuery } from '@/composables/useMediaQuery'
  import {
    COARSE_POINTER_QUERY,
    activeLayerCount,
    layersButtonLabel,
    placingHint,
    roundCoordinate,
  } from '@/lib/map-draw'

  /**
   * La carte des annonces. Lot 26 (ADR 0036) : peu de chrome au-dessus de la
   * carte. Une ligne d'outils : « Filtrer autour d'un point » (le clic
   * suivant pose le point, et seulement lui : un clic ordinaire ne filtre
   * plus rien), le rayon quand un point est posé, « Couches et légende ».
   * Couches, légendes, couleur des repères et fond de carte sont repliés dans
   * un panneau posé sur la carte. Au toucher, un doigt fait défiler la page,
   * deux doigts déplacent la carte (`cooperativeGestures`).
   *
   * ADR 0050 : les couches se posent dès que le style du fond est lu ; chaque
   * case porte sa légende et l'état de sa lecture ; les annonces au même
   * endroit partagent un repère numéroté ; la carte s'ouvre sur les annonces,
   * ou là où on l'avait laissée (`camera`).
   */

  const props = withDefaults(
    defineProps<{
      items: EvaluatedListing[]
      near: PointRadius | undefined
      colorBy: MarkerColorBy
      layers?: MapLayerData | null
      /** Où en est la lecture de chaque couche allumée. */
      layerStatus?: Partial<Record<keyof MapLayerToggles, MapLayerStatus>>
      /** L'endroit à rouvrir ; sans lui, la carte se cadre sur les annonces. */
      camera?: MapCamera | null
      toggles?: MapLayerToggles
      /** Lot 12 : contours des annonces placées au quartier (`GET /listings/areas`). */
      areas?: LayerFeatureCollection | null
    }>(),
    {
      layers: null,
      layerStatus: () => ({}),
      camera: null,
      toggles: () => ({ ...DEFAULT_LAYER_TOGGLES }),
      areas: null,
    }
  )
  const emit = defineEmits<{
    open: [id: string]
    'update:near': [near: PointRadius | undefined]
    'update:toggles': [toggles: MapLayerToggles]
    'update:colorBy': [colorBy: MarkerColorBy]
    'update:camera': [camera: MapCamera]
    retryLayer: [key: keyof MapLayerToggles]
    bounds: [bbox: [number, number, number, number]]
  }>()

  const coarse = useMediaQuery(COARSE_POINTER_QUERY)
  /** Le placement du point est ouvert : le prochain clic sur la carte le pose. */
  const placing = ref(false)
  const layersOpen = ref(false)
  const panelId = useId()
  const layersButton = ref<{ $el?: HTMLElement } | null>(null)
  const layerCount = computed(() => activeLayerCount(props.toggles))
  const COLOR_OPTIONS: { value: MarkerColorBy; label: string }[] = [
    { value: 'verdict', label: 'par rentabilité' },
    { value: 'status', label: 'par statut' },
  ]
  const colorModel = computed({
    get: () => props.colorBy,
    set: value => emit('update:colorBy', value),
  })

  function closeLayers(): void {
    layersOpen.value = false
    void nextTick(() => layersButton.value?.$el?.focus?.())
  }

  function toggle(key: keyof MapLayerToggles, on: boolean): void {
    emit('update:toggles', { ...props.toggles, [key]: on })
  }
  function hideAllLayers(): void {
    emit(
      'update:toggles',
      Object.fromEntries(
        Object.keys(DEFAULT_LAYER_TOGGLES).map(key => [key, false])
      ) as unknown as MapLayerToggles
    )
  }

  /** Les couches de contexte, sous les marqueurs ; une couche éteinte reçoit des données vides. */
  function renderLayers(): void {
    if (!map || !ready.value) return
    const on = props.toggles
    const data = props.layers
    upsertGeoJsonLayer(
      map,
      'rent-zones',
      on.rentZones ? data?.rentZones : null,
      RENT_ZONE_LAYERS
    )
    upsertGeoJsonLayer(
      map,
      'neighbourhoods',
      on.neighbourhoods ? data?.neighbourhoods : null,
      NEIGHBOURHOOD_LAYERS,
      SURROUNDINGS_ATTRIBUTIONS.neighbourhoods
    )
    if (!on.neighbourhoods) hoverLabel.value = null
    upsertGeoJsonLayer(
      map,
      NEIGHBOURHOOD_HOVER_SOURCE,
      null,
      NEIGHBOURHOOD_HOVER_LAYERS
    )
    upsertGeoJsonLayer(
      map,
      'criteria-perimeters',
      on.criteria ? data?.criteria : null,
      CRITERIA_LAYERS
    )
    upsertGeoJsonLayer(
      map,
      'dvf-sales',
      on.dvf ? data?.dvf : null,
      pointLayer('dvf-sales-points', POINT_COLORS.dvf, 3)
    )
    upsertGeoJsonLayer(
      map,
      'bus-stops',
      on.bus ? data?.bus : null,
      pointLayer('bus-stops-points', POINT_COLORS.bus, 2.5)
    )
    upsertGeoJsonLayer(
      map,
      'tram-stops',
      on.tram ? data?.tram : null,
      pointLayer('tram-stops-points', POINT_COLORS.tram, 4)
    )
    upsertGeoJsonLayer(
      map,
      'athletics',
      on.athletics ? data?.athletics : null,
      ATHLETICS_LAYERS,
      SURROUNDINGS_ATTRIBUTIONS.athletics
    )
    upsertGeoJsonLayer(
      map,
      'fitness',
      on.fitness ? data?.fitness : null,
      FITNESS_LAYERS,
      SURROUNDINGS_ATTRIBUTIONS.osm
    )
    upsertGeoJsonLayer(
      map,
      'drives',
      on.drives ? data?.drives : null,
      DRIVE_LAYERS,
      SURROUNDINGS_ATTRIBUTIONS.osm
    )
    renderArea()
  }

  // Lot 12 : le contour du quartier d'un repère au quartier, au survol (ou
  // au focus) de son repère, et tant que sa fenêtre est ouverte.
  const hoveredId = ref<string | null>(null)
  const selectedId = ref<string | null>(null)
  const shownAreaId = computed(() => hoveredId.value ?? selectedId.value)
  function renderArea(): void {
    if (!map || !ready.value) return
    upsertGeoJsonLayer(
      map,
      LISTING_AREA_SOURCE,
      listingAreaCollection(props.areas, shownAreaId.value),
      LISTING_AREA_LAYERS
    )
  }

  /** Combien de repères de chaque sorte, pour la légende. */
  const precisionCounts = computed(() => {
    const counts = { address: 0, district: 0, commune: 0 }
    for (const item of props.items) {
      const tone = precisionBadge(item.listing.location).tone
      if (tone === 'exact' || tone === 'street') counts.address++
      else if (tone === 'district') counts.district++
      else if (tone === 'commune') counts.commune++
    }
    return counts
  })

  /** Le nom du quartier survolé, près du pointeur (lot 11). */
  const hoverLabel = ref<string | null>(null)
  const hoverPoint = ref<{ x: number; y: number } | null>(null)

  function emitBounds(): void {
    const bounds = map?.getBounds()
    if (!bounds) return
    const [[west, south], [east, north]] = bounds.toArray() as [
      [number, number],
      [number, number],
    ]
    emit('bounds', [west, south, east, north])
  }

  const container = ref<HTMLDivElement | null>(null)
  let map: MapLibreMap | null = null
  let markers: Marker[] = []
  const ready = ref(false)
  const { baseMap, setBaseMap, styleOptions } = useBaseMap(() => map)
  const radius = ref(props.near?.radiusMeters ?? DEFAULT_RADIUS_METERS)
  const radiusIndex = ref(Math.max(0, RADIUS_STEPS.indexOf(radius.value)))

  /** La légende des couleurs présentes sur la carte. */
  const colorLegend = computed(() => markerLegend(props.items, props.colorBy))
  const hasNew = computed(() => props.items.some(item => item.isNewForMe))
  const placedCount = computed(
    () => props.items.filter(i => i.listing.location.point).length
  )

  /**
   * Lot 12 : la forme du repère dit sa précision. Point plein (cerclé de
   * blanc) pour une adresse au numéro ou à la rue ; anneau creux plus grand,
   * de la couleur, liseré de blanc, pour un repère au centre du quartier ;
   * anneau pâle en pointillé pour le centre de la commune.
   */
  const MARKER_SHAPES: Record<PrecisionTone, string> = {
    exact: 'h-4 w-4 rounded-full border-2 border-white shadow',
    street: 'h-4 w-4 rounded-full border-2 border-white shadow',
    district:
      'h-5 w-5 rounded-full border-[3px] shadow-[0_0_0_2px_rgba(255,255,255,0.9)]',
    commune:
      'h-5 w-5 rounded-full border-2 border-dashed opacity-75 shadow-[0_0_0_1px_rgba(255,255,255,0.8)]',
    none: 'h-4 w-4 rounded-full border-2 border-white shadow',
  }

  /** Au doigt, 44 px cliquables autour d'un repère de 16 à 24 px. */
  const TOUCH_TARGET =
    "pointer-coarse:before:absolute pointer-coarse:before:-inset-3 pointer-coarse:before:content-['']"

  function markerElement(group: MarkerGroup): HTMLElement {
    const el = document.createElement('button')
    el.type = 'button'
    const [first] = group.items
    if (!first) return el
    const several = group.items.length > 1
    const badge = precisionBadge(first.listing.location)
    const colors = new Set(
      group.items.map(item => markerColor(item, props.colorBy))
    )
    // Des annonces de couleurs différentes : un repère neutre, le détail dans la fenêtre.
    const color =
      colors.size === 1 ? ([...colors][0] as string) : 'var(--muted)'
    const shape = several
      ? `h-7 min-w-7 rounded-full border-[3px] px-1 text-xs font-bold text-fg shadow ${badge.tone === 'commune' ? 'border-dashed' : ''}`
      : MARKER_SHAPES[badge.tone]
    el.className = `${shape} ${TOUCH_TARGET} cursor-pointer focus:outline-none focus:ring-2 focus:ring-accent`
    if (several) {
      el.textContent = String(group.items.length)
      el.style.background = 'var(--surface)'
      el.style.borderColor = color
    } else if (badge.tone === 'district' || badge.tone === 'commune') {
      // Creux : la carte se voit au centre ; seul l'anneau porte la couleur.
      el.style.background = 'transparent'
      el.style.borderColor = color
    } else {
      el.style.background = color
    }
    el.dataset.precision = badge.tone
    el.setAttribute(
      'aria-label',
      several
        ? `${group.items.length} annonces au même endroit : ${group.items.map(i => i.listing.title).join(', ')} — ${badge.label}`
        : `${first.listing.title} — ${badge.label}`
    )
    el.title = several
      ? `${group.items.length} annonces ici · ${badge.label}`
      : badge.label
    el.dataset.id = first.listing.id
    if (group.items.some(item => item.isNewForMe))
      el.classList.add('ring-2', 'ring-accent')
    if (badge.tone === 'district') {
      const show = () => {
        hoveredId.value = first.listing.id
        renderArea()
      }
      const hide = () => {
        if (hoveredId.value !== first.listing.id) return
        hoveredId.value = null
        renderArea()
      }
      el.addEventListener('mouseenter', show)
      el.addEventListener('focus', show)
      el.addEventListener('mouseleave', hide)
      el.addEventListener('blur', hide)
    }
    return el
  }

  function popupHtml(item: EvaluatedListing): string {
    const esc = (s: string): string =>
      s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
    const m = knownMetrics(item.evaluation.metrics)
    const distance =
      item.distanceMeters !== null
        ? ` · à ${locationApproximation(item.listing.location).approximate ? '≈ ' : ''}${formatDistance(item.distanceMeters)}`
        : ''
    const badge = precisionBadge(item.listing.location)
    // Lot 18 : les portails (barrés : plus en ligne) et le vendeur.
    const portals = orderLinks(item.links)
      .map(link =>
        link.online
          ? esc(LISTING_PORTAL_LABELS[link.portal])
          : `<s title="plus en ligne">${esc(LISTING_PORTAL_LABELS[link.portal])}</s>`
      )
      .join(' · ')
    const where = portals
      ? `<span data-portals style="opacity:.7">Sur ${portals} · ${esc(sellerListLabel(item.listing.sellerType))}</span><br>`
      : ''
    return (
      `<strong>${esc(item.listing.title)}</strong><br>` +
      `${esc(formatEuros(m.price))} · brut ${esc(formatPercent(m.grossYield))} · ${esc(m.verdict ? VERDICT_LABELS[m.verdict] : 'rentabilité à confirmer')}<br>` +
      `<span style="opacity:.7">${esc(LISTING_STATUS_LABELS[item.listing.status])}${esc(distance)}</span><br>` +
      `<span data-precision="${esc(badge.tone)}" style="opacity:.7">Repère : ${esc(badge.label)}</span><br>` +
      where +
      // Lot 22 : HTML de la bulle MapLibre (pas de composant Vue possible ici).
      `<button type="button" data-open="${esc(item.listing.id)}" style="min-height:44px;margin-top:2px;color:var(--accent);text-decoration:underline">Ouvrir la fiche</button>`
    )
  }

  function groupPopupHtml(group: MarkerGroup): string {
    const [first] = group.items
    if (group.items.length === 1 && first) return popupHtml(first)
    return (
      `<p style="font-weight:600;margin-bottom:6px">${group.items.length} annonces au même endroit</p>` +
      `<div style="display:grid;gap:8px;max-height:260px;overflow-y:auto">` +
      group.items
        .map(
          item =>
            `<div style="border-top:1px solid var(--line);padding-top:6px">${popupHtml(item)}</div>`
        )
        .join('') +
      `</div>`
    )
  }

  function renderMarkers(): void {
    if (!map) return
    for (const marker of markers) marker.remove()
    markers = []
    // Les repères sont recréés, leurs fenêtres fermées : plus de contour montré.
    hoveredId.value = null
    selectedId.value = null
    renderArea()
    for (const group of groupByPoint(props.items)) {
      const id = group.items[0]?.listing.id ?? null
      const popup = new maplibregl.Popup({
        offset: 14,
        closeButton: false,
        maxWidth: '280px',
      }).setHTML(groupPopupHtml(group))
      const element = markerElement(group)
      popup.on('open', () => {
        const content = popup.getElement()
        // `onclick` et non `addEventListener` : la fenêtre garde son contenu d'une ouverture à l'autre.
        content
          ?.querySelectorAll<HTMLButtonElement>('[data-open]')
          .forEach(button => {
            button.onclick = () => emit('open', button.dataset.open as string)
          })
        if (content) {
          content.onkeydown = event => {
            if (event.key !== 'Escape') return
            event.stopPropagation()
            popup.remove()
            element.focus()
          }
        }
        selectedId.value = id
        renderArea()
      })
      popup.on('close', () => {
        if (selectedId.value !== id) return
        selectedId.value = null
        renderArea()
      })
      const marker = new maplibregl.Marker({ element })
        .setLngLat(group.coordinates)
        .setPopup(popup)
        .addTo(map)
      markers.push(marker)
    }
  }

  /** Cadre la carte sur toutes les annonces placées ; faux s'il n'y en a pas. */
  function fitListings(animate = true): boolean {
    const bounds = pointsBounds(
      props.items.flatMap(item =>
        item.listing.location.point
          ? [item.listing.location.point.coordinates]
          : []
      )
    )
    if (!map || !bounds) return false
    map.fitBounds(bounds, { padding: 56, maxZoom: 14, animate })
    return true
  }
  /** Le cadrage d'ouverture ne se fait qu'une fois : ensuite, la vue est à la personne. */
  let framed = false
  function frameOnce(): void {
    if (framed || !ready.value) return
    framed = Boolean(props.camera ?? props.near) || fitListings(false)
  }

  const RADIUS_SOURCE = 'near-radius'
  const RADIUS_LAYERS = perimeterLayers(RADIUS_SOURCE, CRITERIA_COLOR)

  function renderRadius(): void {
    if (!map || !ready.value) return
    const feature = props.near
      ? {
          type: 'Feature' as const,
          properties: {},
          geometry: circlePolygon(
            {
              type: 'Point',
              coordinates: [props.near.longitude, props.near.latitude],
            },
            props.near.radiusMeters
          ),
        }
      : null
    upsertGeoJsonLayer(
      map,
      RADIUS_SOURCE,
      { type: 'FeatureCollection', features: feature ? [feature] : [] },
      RADIUS_LAYERS
    )
  }

  function setCenter(lng: number, lat: number): void {
    emit('update:near', {
      longitude: roundCoordinate(lng),
      latitude: roundCoordinate(lat),
      radiusMeters: radius.value,
    })
  }

  function onRadiusInput(event: Event): void {
    const index = Number((event.target as HTMLInputElement).value)
    radiusIndex.value = index
    radius.value = RADIUS_STEPS[index] ?? DEFAULT_RADIUS_METERS
    if (props.near) {
      emit('update:near', { ...props.near, radiusMeters: radius.value })
    }
  }

  onMounted(() => {
    if (!container.value) return
    const created = new maplibregl.Map({
      container: container.value,
      ...styleOptions(),
      center:
        props.camera?.center ??
        (props.near
          ? [props.near.longitude, props.near.latitude]
          : DEFAULT_MAP_CENTER),
      zoom: props.camera?.zoom ?? (props.near ? 13 : DEFAULT_MAP_ZOOM),
      locale: MAP_LOCALE_FR,
      attributionControl: { compact: true },
      // Lot 26 : au toucher, un doigt fait défiler la page, deux déplacent la carte.
      cooperativeGestures: coarse.value,
    })
    map = created
    created.addControl(new maplibregl.NavigationControl(), 'top-right')
    onStyleReady(created, () => {
      ready.value = true
      renderLayers()
      renderRadius()
      frameOnce()
      emitBounds()
    })
    created.on('moveend', () => {
      emitBounds()
      const { lng, lat } = created.getCenter()
      emit('update:camera', { center: [lng, lat], zoom: created.getZoom() })
    })
    bindPointerCursor(created, POPUP_LAYER_IDS)
    bindNeighbourhoodHover(created, {
      features: () =>
        props.toggles.neighbourhoods
          ? (props.layers?.neighbourhoods ?? null)
          : null,
      onHover: (label, point) => {
        hoverLabel.value = label
        hoverPoint.value = point
      },
    })
    created.on('click', event => {
      // Lot 26 : le point du filtre ne se pose que si on l'a demandé.
      if (placing.value) {
        placing.value = false
        setCenter(event.lngLat.lng, event.lngLat.lat)
        return
      }
      // Le clic sur un repère ouvre déjà la fenêtre de l'annonce.
      if (isOnMarkerOrPopup(event)) return
      // Un arrêt ou une vente sous le clic : sa fiche.
      const hit = ready.value
        ? featureAt(
            created,
            event.point,
            POPUP_LAYER_IDS,
            coarse.value ? HIT_TOLERANCE.coarse : HIT_TOLERANCE.fine
          )
        : undefined
      if (hit) {
        new maplibregl.Popup({ offset: 8, closeButton: false })
          .setLngLat(event.lngLat)
          .setHTML(layerFeaturePopupHtml(hit))
          .addTo(created)
        return
      }
      // Le quartier sous le clic (utile sans survol, sur un téléphone).
      const area =
        ready.value && props.toggles.neighbourhoods
          ? featureAt(created, event.point, [NEIGHBOURHOOD_HIT_LAYER])
          : undefined
      if (area) {
        new maplibregl.Popup({ offset: 8, closeButton: false })
          .setLngLat(event.lngLat)
          .setHTML(neighbourhoodPopupHtml(area.properties))
          .addTo(created)
      }
    })
    renderMarkers()
  })

  /** Échap abandonne le placement du point, où que soit le focus. */
  function onPlacingKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') placing.value = false
  }
  watch(placing, on => {
    if (on) window.addEventListener('keydown', onPlacingKey)
    else window.removeEventListener('keydown', onPlacingKey)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onPlacingKey)
    for (const marker of markers) marker.remove()
    map?.remove()
    map = null
  })

  watch(
    () => [props.items, props.colorBy],
    () => {
      renderMarkers()
      frameOnce()
    }
  )
  // Pas de `deep` : la page remplace ces objets, et parcourir des milliers de
  // coordonnées à chaque case cochée figeait la carte.
  watch(() => [props.layers, props.toggles], renderLayers)
  watch(() => props.areas, renderArea)
  watch(
    () => props.near,
    near => {
      if (near) {
        radius.value = near.radiusMeters
        radiusIndex.value = Math.max(0, RADIUS_STEPS.indexOf(near.radiusMeters))
      }
      renderRadius()
    }
  )

  defineExpose({ setCenter })
</script>

<template>
  <div class="grid gap-2">
    <!-- Lot 26 : une seule ligne d'outils au-dessus de la carte. -->
    <div
      class="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm"
      data-testid="map-toolbar"
    >
      <template v-if="placing">
        <span
          class="font-medium text-fg"
          role="status"
          data-testid="placing-hint"
        >
          {{ placingHint(coarse) }}
        </span>
        <UiButton
          size="sm"
          data-testid="placing-cancel"
          @click="placing = false"
        >
          Annuler
        </UiButton>
      </template>
      <UiButton
        v-else-if="!near"
        size="sm"
        icon="map-pin"
        data-testid="near-start"
        @click="placing = true"
      >
        Filtrer autour d’un point
      </UiButton>
      <template v-else>
        <label class="flex items-center gap-2">
          <span class="text-sm text-muted">Rayon</span>
          <!-- Lot 22 : contrôle de carte (curseur du rayon), sans équivalent partagé. -->
          <input
            type="range"
            class="accent-accent"
            min="0"
            :max="RADIUS_STEPS.length - 1"
            step="1"
            :value="radiusIndex"
            aria-label="Rayon du filtre"
            @input="onRadiusInput"
          />
          <span class="font-mono text-sm" data-testid="radius-label">{{
            formatDistance(radius)
          }}</span>
        </label>
        <UiButton size="sm" data-testid="near-move" @click="placing = true">
          Déplacer le point
        </UiButton>
        <UiButton
          size="sm"
          icon="close"
          data-testid="near-clear"
          @click="emit('update:near', undefined)"
        >
          Retirer le point
        </UiButton>
      </template>
      <UiButton
        ref="layersButton"
        size="sm"
        icon="sliders"
        :aria-expanded="layersOpen"
        :aria-controls="panelId"
        data-testid="layers-toggle"
        @click="layersOpen = !layersOpen"
      >
        {{ layersButtonLabel(layerCount) }}
      </UiButton>
      <UiButton
        v-if="placedCount > 0"
        size="sm"
        icon="search"
        data-testid="fit-listings"
        @click="fitListings()"
      >
        Tout voir
      </UiButton>
      <span class="sr-only text-sm text-muted sm:not-sr-only sm:ml-auto">
        {{ plural(placedCount, 'annonce placée', 'annonces placées') }}
      </span>
    </div>
    <div class="relative">
      <div
        ref="container"
        class="h-[calc(100dvh-var(--bottom-nav,0px)-16rem)] min-h-[360px] w-full overflow-hidden rounded-2xl border border-line sm:h-[70vh]"
        :class="
          placing
            ? 'ring-2 ring-accent [&_.maplibregl-canvas-container]:cursor-crosshair [&_.maplibregl-marker]:pointer-events-none'
            : ''
        "
        role="region"
        aria-label="Carte des annonces"
      />
      <!-- Lot 26 : couches, légendes, couleur et fond repliés, posés sur la carte. -->
      <div
        v-show="layersOpen"
        :id="panelId"
        role="group"
        aria-label="Couches et légende"
        class="absolute inset-x-2 bottom-2 z-10 grid max-h-[60%] gap-3 overscroll-contain sm:inset-x-auto sm:top-2 sm:bottom-auto sm:left-2 sm:max-h-[calc(100%-1rem)] sm:w-[22rem] overflow-y-auto rounded-xl border border-line bg-surface p-3 text-sm text-fg shadow-lg"
        data-testid="layers-panel"
        @keydown.esc.stop="closeLayers"
      >
        <div class="flex items-center justify-between gap-2">
          <strong class="font-semibold">Couches et légende</strong>
          <UiButton
            variant="ghost"
            size="icon"
            icon="close"
            aria-label="Fermer les couches"
            data-testid="layers-close"
            @click="closeLayers"
          />
        </div>
        <LayerPicker
          :groups="LISTINGS_LAYER_GROUPS"
          :toggles="toggles"
          :status="layerStatus"
          @toggle="toggle"
          @retry="key => emit('retryLayer', key)"
        />
        <UiButton
          v-if="layerCount > 0"
          size="sm"
          class="w-fit"
          data-testid="layers-none"
          @click="hideAllLayers"
        >
          Tout masquer
        </UiButton>
        <div class="grid gap-1.5 border-t border-line pt-3">
          <span class="text-xs font-semibold text-muted"
            >Couleur des repères</span
          >
          <UiSegmented
            v-model="colorModel"
            :options="COLOR_OPTIONS"
            label="Couleur des repères"
            data-testid="color-by"
          />
          <ul
            class="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted"
            data-testid="color-legend"
          >
            <li
              v-for="entry in colorLegend"
              :key="entry.label"
              class="flex items-center gap-1"
            >
              <span
                class="inline-block size-3 rounded-full"
                :style="{ background: entry.color }"
                aria-hidden="true"
              />{{ entry.label }} ({{ entry.count }})
            </li>
            <li v-if="hasNew" class="flex items-center gap-1">
              <span
                class="inline-block size-3 rounded-full ring-2 ring-accent"
                aria-hidden="true"
              />nouvelle pour toi
            </li>
          </ul>
        </div>
        <div
          class="grid gap-1 text-xs text-muted"
          data-testid="precision-legend"
        >
          <span>Repères :</span>
          <span class="flex items-center gap-1">
            <span
              class="inline-block h-3 w-3 rounded-full border-2 border-white bg-muted shadow"
              aria-hidden="true"
            />
            à l’adresse ({{ precisionCounts.address }})
          </span>
          <span class="flex items-center gap-1">
            <span
              class="inline-block h-3.5 w-3.5 rounded-full border-[3px] border-muted"
              aria-hidden="true"
            />
            au quartier ({{ precisionCounts.district }}, contour au survol)
          </span>
          <span class="flex items-center gap-1">
            <span
              class="inline-block h-3.5 w-3.5 rounded-full border-2 border-dashed border-muted"
              aria-hidden="true"
            />
            commune seulement ({{ precisionCounts.commune }})
          </span>
          <span>Un nombre : plusieurs annonces au même endroit.</span>
        </div>
        <div class="grid gap-1 border-t border-line pt-3">
          <span class="text-xs font-semibold text-muted">Fond de carte</span>
          <BaseMapSwitcher
            class="w-fit"
            :model-value="baseMap"
            @update:model-value="setBaseMap"
          />
        </div>
      </div>
      <div
        v-if="hoverLabel && hoverPoint"
        class="pointer-events-none absolute z-10 rounded-md bg-surface px-2 py-1 text-xs font-medium text-fg shadow"
        :style="{
          left: `${hoverPoint.x + 12}px`,
          top: `${hoverPoint.y + 12}px`,
        }"
        data-testid="neighbourhood-hover"
      >
        {{ hoverLabel }}
      </div>
    </div>
  </div>
</template>
