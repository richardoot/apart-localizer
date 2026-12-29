<script setup lang="ts">
  import type { RouteLocationRaw } from 'vue-router'
  import type {
    EvaluatedListing,
    ListingCover as Cover,
  } from '@apart/contracts'
  import {
    judgementsOfListing,
    knownMetrics,
    locationApproximation,
    priceRangeText,
    sellerListLabel,
  } from '@apart/domain'
  import {
    formatDistance,
    formatEuros,
    formatEurosPerM2,
    formatEurosPerMonth,
    formatPercent,
    formatSurface,
    plural,
  } from '@/lib/format'
  import { cardClasses } from '@/lib/ui'
  import CostBasisBadge from './CostBasisBadge.vue'
  import DpeBadge from './DpeBadge.vue'
  import FitSummary from './FitSummary.vue'
  import CheckFreshnessBadge from './CheckFreshnessBadge.vue'
  import NewBadge from './NewBadge.vue'
  import ListingSources from './ListingSources.vue'
  import { sourcesOf } from '@/lib/sources'
  import PrecisionBadge from './PrecisionBadge.vue'
  import JudgementPills from './JudgementPills.vue'
  import ListingCover from './ListingCover.vue'
  import StatusBadge from './StatusBadge.vue'
  import UiButton from '@/components/ui/UiButton.vue'
  import UiCheckbox from '@/components/ui/UiCheckbox.vue'

  /**
   * Les cartes des annonces. Lot 25 (ADR 0035) : la photo de couverture en
   * bandeau quand l'annonce en a une (photo de visite, jamais du portail),
   * les trois jugements étiquetés sous le titre, la raison de l'adéquation
   * dessous. Lot 26 : le titre est un vrai lien (nouvel onglet, clic du
   * milieu), étiré sur la carte pour que tout clic l'ouvre ; une seule
   * cible au clavier ; une case pour comparer.
   */
  withDefaults(
    defineProps<{
      items: EvaluatedListing[]
      /** Lot 14 : l'onglet « Hors critères » (depuis quand). */
      outTab?: boolean
      /** Lot 25 : les couvertures par annonce. */
      covers?: ReadonlyMap<string, Cover> | null
      /** Lot 26 : le lien de la fiche (le titre est un vrai lien, toute la carte s'ouvre au clic). */
      linkOf?: ((id: string) => RouteLocationRaw) | null
      /** Lot 26 : les annonces cochées pour comparer ; null : pas de case. */
      selected?: readonly string[] | null
      selectionFull?: boolean
    }>(),
    {
      outTab: false,
      covers: null,
      linkOf: null,
      selected: null,
      selectionFull: false,
    }
  )
  const emit = defineEmits<{
    open: [id: string]
    coverExpired: []
    select: [id: string, checked: boolean]
  }>()

  const openTasks = (item: EvaluatedListing): number =>
    item.tasks.filter(t => !t.done).length

  /** Les chiffres qui se calculent ; un inconnu se lit « — ». */
  const figures = (item: EvaluatedListing) =>
    knownMetrics(item.evaluation.metrics)
</script>

<template>
  <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
    <article
      v-for="item in items"
      :key="item.listing.id"
      class="relative grid gap-2 focus-within:border-accent hover:border-accent"
      :class="
        cardClasses(item.listing.status === 'discarded' ? 'muted' : 'default')
      "
      :data-id="item.listing.id"
    >
      <ListingCover
        :cover="covers?.get(item.listing.id) ?? null"
        size="card"
        @expired="emit('coverExpired')"
      />
      <header class="flex items-start justify-between gap-2">
        <div class="grid min-w-0 flex-1 gap-1">
          <h3 class="flex items-center gap-2 font-medium">
            <!-- Lot 26 : le lien couvre la carte (::after) ; la case et les liens internes passent au-dessus. -->
            <UiButton
              v-if="linkOf"
              :to="linkOf(item.listing.id)"
              variant="link"
              size="inline"
              class="justify-start text-left font-medium text-fg no-underline after:absolute after:inset-0 after:rounded-2xl after:content-[''] hover:underline"
              data-testid="card-title"
              >{{ item.listing.title }}</UiButton
            >
            <UiButton
              v-else
              variant="link"
              size="inline"
              class="justify-start text-left font-medium text-fg no-underline after:absolute after:inset-0 after:rounded-2xl after:content-[''] hover:underline"
              data-testid="card-title"
              @click="emit('open', item.listing.id)"
              >{{ item.listing.title }}</UiButton
            >
            <NewBadge :is-new="item.isNewForMe" />
          </h3>
          <JudgementPills :judgements="judgementsOfListing(item)" />
          <FitSummary :fit="item.criteriaFit" :since="outTab" :badge="false" />
          <p class="text-xs text-muted">
            {{
              [item.listing.location.commune, item.listing.location.district]
                .filter(Boolean)
                .join(' · ') || 'Commune inconnue'
            }}
            <template v-if="item.distanceMeters !== null">
              · à
              {{
                locationApproximation(item.listing.location).approximate
                  ? '≈ '
                  : ''
              }}{{ formatDistance(item.distanceMeters) }}</template
            >
          </p>
          <div class="flex flex-wrap items-center gap-2">
            <PrecisionBadge :location="item.listing.location" />
            <CheckFreshnessBadge
              :listing="item.listing"
              :last-outcome="item.lastCheck?.outcome ?? null"
            />
          </div>
          <div
            class="flex flex-wrap items-center gap-1.5 text-xs text-muted"
            data-testid="card-seller"
          >
            <ListingSources :sources="sourcesOf(item)" with-add />
            <span>{{ sellerListLabel(item.listing.sellerType) }}</span>
            <span v-if="item.listing.sellerReference" class="font-mono"
              >· réf. {{ item.listing.sellerReference }}</span
            >
          </div>
        </div>
        <UiCheckbox
          v-if="selected !== null"
          class="relative z-10 -my-2 flex-none"
          :model-value="selected.includes(item.listing.id)"
          :disabled="selectionFull && !selected.includes(item.listing.id)"
          :aria-label="`Comparer « ${item.listing.title} »`"
          data-testid="card-compare"
          @update:model-value="
            (checked: unknown) =>
              emit('select', item.listing.id, checked === true)
          "
        />
      </header>
      <dl class="grid grid-cols-3 gap-2 text-sm">
        <div>
          <dt
            class="inline-flex items-center gap-1 text-xs text-muted uppercase"
          >
            Prix <CostBasisBadge basis="price" compact />
          </dt>
          <dd class="font-mono text-sm">
            {{ formatEuros(figures(item).price) }}
          </dd>
          <dd
            v-if="priceRangeText(item.links)"
            class="text-xs text-warn"
            data-testid="card-price-range"
          >
            {{ priceRangeText(item.links) }}
          </dd>
        </div>
        <div>
          <dt class="text-xs text-muted uppercase">€/m²</dt>
          <dd class="font-mono text-sm">
            {{ formatEurosPerM2(figures(item).pricePerM2) }}
          </dd>
        </div>
        <div>
          <dt class="text-xs text-muted uppercase">Surface</dt>
          <dd class="font-mono text-sm">
            {{ formatSurface(item.listing.surface) }}
          </dd>
        </div>
        <div>
          <dt class="text-xs text-muted uppercase">Loyer HC</dt>
          <dd class="font-mono text-sm">
            {{ formatEurosPerMonth(figures(item).rent) }}
          </dd>
        </div>
        <div>
          <dt
            class="inline-flex items-center gap-1 text-xs text-muted uppercase"
          >
            Brut <CostBasisBadge basis="all_in" compact />
          </dt>
          <dd class="font-mono text-sm">
            {{ formatPercent(figures(item).grossYield) }}
          </dd>
        </div>
        <div>
          <dt
            class="inline-flex items-center gap-1 text-xs text-muted uppercase"
          >
            Effort <CostBasisBadge basis="all_in" compact />
          </dt>
          <dd class="font-mono text-sm">
            {{ formatEurosPerMonth(figures(item).effort) }}
          </dd>
        </div>
      </dl>
      <footer class="flex flex-wrap items-center gap-1.5 text-xs text-muted">
        <StatusBadge :status="item.listing.status" />
        <DpeBadge :dpe="item.listing.dpeClass" />
        <span v-if="openTasks(item) > 0"
          >{{ plural(openTasks(item), 'tâche') }} à faire</span
        >
      </footer>
    </article>
    <p
      v-if="items.length === 0"
      class="col-span-full rounded-2xl border border-line bg-surface px-4 py-8 text-center text-sm text-muted"
    >
      Aucune annonce dans cette étape avec ces filtres : change d’étape ou
      élargis les filtres.
    </p>
  </div>
</template>
