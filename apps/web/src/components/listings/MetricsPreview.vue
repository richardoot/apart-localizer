<script setup lang="ts">
  import { computed } from 'vue'
  import { knownMetrics } from '@apart/domain'
  import type { ListingEvaluation } from '@apart/contracts'
  import {
    formatEuros,
    formatEurosPerM2,
    formatEurosPerMonth,
    formatPercent,
  } from '@/lib/format'
  import CostBasisBadge from './CostBasisBadge.vue'
  import RentalPill from './RentalPill.vue'
  import VerdictPill from './VerdictPill.vue'

  const props = defineProps<{
    evaluation: ListingEvaluation | null
    compact?: boolean
  }>()

  /** Un chiffre qui ne se calcule pas se lit « — ». */
  const metrics = computed(() =>
    props.evaluation ? knownMetrics(props.evaluation.metrics) : null
  )
</script>

<template>
  <section
    class="rounded-xl bg-surface-2 px-4 py-3 text-sm tabular-nums"
    aria-live="polite"
    aria-label="Aperçu des indicateurs"
  >
    <p v-if="!evaluation" class="text-muted">
      Saisis un prix et un loyer visé pour voir les indicateurs.
    </p>
    <template v-else-if="metrics">
      <div class="mb-2 flex flex-wrap items-center gap-2">
        <VerdictPill :verdict="metrics.verdict" />
        <RentalPill :verdict="evaluation.rental.verdict" />
        <span
          v-if="evaluation.targetPrice.targetPrice !== null"
          class="inline-flex flex-wrap items-center gap-1 text-xs text-muted"
        >
          <CostBasisBadge basis="price" compact />
          Prix cible {{ formatEuros(evaluation.targetPrice.targetPrice) }}
          <template v-if="evaluation.targetPrice.discount !== null">
            (décote {{ formatPercent(evaluation.targetPrice.discount) }})
          </template>
        </span>
      </div>
      <dl
        class="grid grid-cols-2 gap-x-4 gap-y-1"
        :class="compact ? '' : 'sm:grid-cols-3'"
      >
        <div class="flex justify-between gap-2">
          <dt class="inline-flex items-center gap-1 text-muted">
            Coût tout compris <CostBasisBadge basis="all_in" compact />
          </dt>
          <dd data-testid="total-cost">
            {{ formatEuros(metrics.totalCost) }}
          </dd>
        </div>
        <div class="flex justify-between gap-2">
          <dt class="text-muted">Mensualité</dt>
          <dd>{{ formatEurosPerMonth(metrics.monthlyPayment) }}</dd>
        </div>
        <div class="flex justify-between gap-2">
          <dt class="text-muted">Prix au m²</dt>
          <dd>{{ formatEurosPerM2(metrics.pricePerM2) }}</dd>
        </div>
        <div class="flex justify-between gap-2">
          <dt class="text-muted">Loyer retenu</dt>
          <dd>
            {{ formatEurosPerMonth(metrics.rent) }}
            <span v-if="metrics.rentCap !== null" class="text-xs text-muted"
              >(plafond {{ formatEuros(metrics.rentCap) }})</span
            >
          </dd>
        </div>
        <div class="flex justify-between gap-2">
          <dt class="text-muted">Rendement brut</dt>
          <dd data-testid="gross-yield">
            {{ formatPercent(metrics.grossYield) }}
          </dd>
        </div>
        <div class="flex justify-between gap-2">
          <dt class="text-muted">Rendement net</dt>
          <dd>
            <span
              v-if="
                Number.isFinite(metrics.netYield) &&
                (metrics.propertyTaxEstimated ||
                  metrics.nonRecoverableChargesEstimated)
              "
              title="Valeur estimée faute de saisie"
              >≈ </span
            >{{ formatPercent(metrics.netYield) }}
          </dd>
        </div>
        <div class="flex justify-between gap-2">
          <dt class="text-muted">Effort mensuel</dt>
          <dd data-testid="effort">
            {{ formatEurosPerMonth(metrics.effort) }}
          </dd>
        </div>
        <div class="flex justify-between gap-2">
          <dt class="text-muted">Taxe foncière</dt>
          <dd>
            <span
              v-if="
                metrics.propertyTaxEstimated &&
                Number.isFinite(metrics.propertyTax)
              "
              >≈ </span
            >{{ formatEuros(metrics.propertyTax)
            }}<template v-if="Number.isFinite(metrics.propertyTax)"
              >/an</template
            >
          </dd>
        </div>
        <div class="flex justify-between gap-2">
          <dt class="text-muted">Repère 220 × loyer</dt>
          <dd>{{ formatEuros(metrics.maxCostRule220) }}</dd>
        </div>
      </dl>
      <p class="mt-2 text-xs text-muted">
        « ≈ » : valeur estimée faute de saisie (taxe foncière = un mois de
        loyer, part non récupérable = 25 % des charges).
      </p>
    </template>
  </section>
</template>
