<script setup lang="ts">
  import type {
    MapLayerStatus,
    MapLayerToggles,
  } from '@/composables/useMapLayers'
  import type { LayerGroup, LayerSwatch } from '@/lib/map-layer-options'
  import UiButton from '@/components/ui/UiButton.vue'
  import UiCheckbox from '@/components/ui/UiCheckbox.vue'
  import UiIcon from '@/components/ui/UiIcon.vue'

  /**
   * Le choix des couches d'une carte (ADR 0050) : chaque case porte sa
   * légende et dit ce qui se passe (lecture en cours, échec à réessayer,
   * rien à montrer). `inline` les aligne au-dessus d'une petite carte.
   */
  const props = withDefaults(
    defineProps<{
      groups: readonly LayerGroup[]
      toggles: Partial<MapLayerToggles>
      status?: Partial<Record<keyof MapLayerToggles, MapLayerStatus>>
      inline?: boolean
    }>(),
    { status: () => ({}), inline: false }
  )
  const emit = defineEmits<{
    toggle: [key: keyof MapLayerToggles, on: boolean]
    retry: [key: keyof MapLayerToggles]
  }>()

  const STATUS_TEXT: Partial<Record<MapLayerStatus, string>> = {
    loading: 'Chargement…',
    empty: 'Rien à montrer ici.',
    truncated: 'Les 2 000 plus récentes de la vue : zoome pour tout voir.',
    waiting: 'La carte se prépare…',
  }

  function statusOf(key: keyof MapLayerToggles): MapLayerStatus {
    return props.toggles[key] ? (props.status[key] ?? 'ready') : 'off'
  }

  function swatchStyle(swatch: LayerSwatch): Record<string, string> {
    if (swatch.shape === 'dot') return { background: swatch.color }
    return { borderColor: swatch.color }
  }
  const SWATCH_CLASSES: Record<LayerSwatch['shape'], string> = {
    dot: 'size-2.5 rounded-full dark:ring-1 dark:ring-white/70',
    ring: 'size-2.5 rounded-full border-2',
    line: 'h-0 w-4 border-t-2 dark:ring-1 dark:ring-white/70',
    area: 'h-2.5 w-4 rounded-sm border-2 dark:bg-white/70',
  }
</script>

<template>
  <div
    :class="inline ? 'flex flex-wrap items-start gap-x-4' : 'grid gap-2'"
    role="group"
    aria-label="Couches de la carte"
  >
    <div
      v-for="group in groups"
      :key="group.label"
      :class="inline ? 'contents' : 'grid'"
      role="group"
      :aria-label="group.label"
    >
      <span v-if="!inline" class="text-xs font-semibold text-muted">{{
        group.label
      }}</span>
      <div v-for="layer in group.layers" :key="layer.key">
        <UiCheckbox
          :model-value="toggles[layer.key] === true"
          :data-layer="layer.key"
          @update:model-value="emit('toggle', layer.key, $event === true)"
        >
          <span class="inline-flex items-center gap-2">
            {{ layer.label }}
            <span
              v-if="layer.swatches.length === 1"
              class="inline-block shrink-0"
              :class="SWATCH_CLASSES[layer.swatches[0]!.shape]"
              :style="swatchStyle(layer.swatches[0]!)"
              aria-hidden="true"
            />
          </span>
        </UiCheckbox>
        <div
          v-if="toggles[layer.key]"
          class="grid gap-0.5 pl-7.5 text-xs text-muted"
          :data-layer-details="layer.key"
        >
          <span
            v-if="layer.swatches.length > 1"
            class="flex flex-wrap gap-x-3 gap-y-0.5"
          >
            <span
              v-for="swatch in layer.swatches"
              :key="swatch.label"
              class="inline-flex items-center gap-1"
            >
              <span
                class="inline-block shrink-0"
                :class="SWATCH_CLASSES[swatch.shape]"
                :style="swatchStyle(swatch)"
                aria-hidden="true"
              />{{ swatch.label }}
            </span>
          </span>
          <span v-if="layer.note">{{ layer.note }}</span>
          <span
            v-if="STATUS_TEXT[statusOf(layer.key)]"
            class="inline-flex items-center gap-1"
            role="status"
            :data-layer-status="statusOf(layer.key)"
          >
            <UiIcon
              v-if="statusOf(layer.key) === 'loading'"
              name="spinner"
              class="size-3.5 animate-spin"
            />{{ STATUS_TEXT[statusOf(layer.key)] }}
          </span>
          <span
            v-else-if="statusOf(layer.key) === 'error'"
            class="inline-flex flex-wrap items-center gap-x-2 text-bad"
            role="alert"
            data-layer-status="error"
          >
            La couche ne s’est pas chargée.
            <UiButton
              variant="link"
              size="sm"
              :data-layer-retry="layer.key"
              @click="emit('retry', layer.key)"
              >Réessayer</UiButton
            >
          </span>
        </div>
      </div>
    </div>
  </div>
</template>
