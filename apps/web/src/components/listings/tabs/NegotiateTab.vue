<script setup lang="ts">
  import { computed, inject, ref } from 'vue'
  import type {
    Assumptions,
    EvaluatedListing,
    ListingEvaluation,
    ListingStatus,
    NegotiationBrief,
    OfferInputRaw,
    OfferUpdate,
    SensitivityAxis,
    TargetPrice,
    TargetPriceRank,
  } from '@apart/contracts'
  import { financialsFromListing, profitabilityKnown } from '@apart/domain'
  import { LISTING_EDITOR } from '@/composables/useListingEditor'
  import { useSensitivity } from '@/composables/useListings'
  import type { ListingTab } from '@/lib/listing-tabs'
  import UiAlert from '@/components/ui/UiAlert.vue'
  import HistorySection from '../HistorySection.vue'
  import SensitivityTable from '../SensitivityTable.vue'
  import TargetPriceSection from '../TargetPriceSection.vue'
  import MarketSales from '../negotiate/MarketSales.vue'
  import MarketTrend from '../negotiate/MarketTrend.vue'
  import NegotiationArguments from '../negotiate/NegotiationArguments.vue'

  /**
   * Lot 19 (ADR 0029) : « Négocier : combien proposer ? ». Le prix cible et sa
   * jauge, les ventes comparables (DVF) et les arguments du brief, les prix
   * et les offres avec « Préparer une offre » (coût, mensualité et verdict au
   * montant choisi, par `domain`), et la sensibilité repliée, demandée au
   * serveur seulement à son ouverture. Pendant une modification de la fiche,
   * l'aperçu en direct.
   *
   * Lot 25 (ADR 0035) : « Prix et offres » remonte sous le prix cible (c'est
   * ce qu'on vient faire ici) ; les ventes comparables suivent, cinq d'abord.
   *
   * Lot 29 (ADR 0039) : la tendance des prix du secteur sous les ventes
   * comparables.
   */
  /** Lot 25 : la fiche dit si l'écriture a réussi ; la saisie n'est vidée qu'alors. */
  type Done = (ok: boolean) => void
  const props = defineProps<{
    item: EvaluatedListing
    evaluation: ListingEvaluation | null
    targetPrice: TargetPrice | null
    negotiation: NegotiationBrief | null
    rank: TargetPriceRank | null
    assumptions: Assumptions | null
    live?: boolean
    busy?: boolean
    suggestedStatus?: ListingStatus | null
    /** Lot 22 : l'échec du dernier prix ou de la dernière offre, sous « Prix et offres ». */
    error?: string | null
  }>()
  const emit = defineEmits<{
    go: [tab: ListingTab]
    recordPrice: [newPrice: number, done?: Done]
    addOffer: [input: OfferInputRaw, done?: Done]
    updateOffer: [offerId: string, update: OfferUpdate, done?: Done]
    setStatus: [status: ListingStatus]
  }>()

  // L'éditeur de la fiche (aperçu en direct), s'il est fourni.
  const editor = inject(LISTING_EDITOR, null)
  const financials = computed(() => {
    const preview = editor?.preview.value.financials ?? null
    return props.live && preview
      ? preview
      : financialsFromListing(props.item.listing)
  })
  const price = computed(
    () => props.evaluation?.metrics.price ?? props.item.listing.price
  )

  const judged = computed(() =>
    profitabilityKnown((props.evaluation ?? props.item.evaluation).metrics)
  )

  // La sensibilité : axes au choix, recalculée côté serveur avec la ligne du
  // prix cible ; la requête ne part qu'à l'ouverture du dépli.
  /** Lot 25 : « Préparer une offre » du prix cible ouvre le formulaire de « Prix et offres ». */
  const history = ref<InstanceType<typeof HistorySection> | null>(null)
  const sensitivityOpen = ref(false)
  const rowAxis = ref<SensitivityAxis>('price')
  const colAxis = ref<SensitivityAxis>('rent')
  const sensitivity = useSensitivity(
    computed(() =>
      sensitivityOpen.value && judged.value ? props.item.listing.id : null
    ),
    computed(() => ({
      rowAxis: rowAxis.value,
      colAxis: colAxis.value,
      includeTargetPrice: true,
    }))
  )
  function onToggle(event: Event): void {
    sensitivityOpen.value = (event.target as HTMLDetailsElement).open
  }
</script>

<template>
  <div class="@container grid gap-4" data-testid="tab-negotiate">
    <TargetPriceSection
      :price="price"
      :target-price="targetPrice"
      :negotiation="negotiation"
      :rank="live ? null : rank"
      :notary-fees="evaluation?.metrics.notaryFeesDetail ?? null"
      :assumptions="assumptions"
      :rent="evaluation?.metrics.rent ?? 0"
      :live="live"
      @prepare-offer="amount => history?.prepare(amount)"
    />

    <HistorySection
      ref="history"
      :events="item.priceEvents"
      :offers="item.offers"
      :current-price="item.listing.price"
      :suggested-status="suggestedStatus ?? null"
      :busy="busy"
      :financials="financials"
      :assumptions="assumptions"
      :suggested-offer="negotiation?.suggestedOffer ?? null"
      :target-price="targetPrice?.targetPrice ?? null"
      @record="(newPrice, done) => emit('recordPrice', newPrice, done)"
      @add-offer="(input, done) => emit('addOffer', input, done)"
      @update-offer="
        (offerId, update, done) => emit('updateOffer', offerId, update, done)
      "
      @set-status="status => emit('setStatus', status)"
    />
    <UiAlert v-if="error" data-testid="negotiate-error">{{ error }}</UiAlert>

    <div
      class="grid gap-4 @4xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] @4xl:items-start"
    >
      <div class="grid min-w-0 content-start gap-4">
        <MarketSales
          :listing-id="item.listing.id"
          @go="tab => emit('go', tab)"
        />
        <MarketTrend :listing-id="item.listing.id" />
      </div>
      <NegotiationArguments
        :title="item.listing.title"
        :price="price"
        :target-price="targetPrice"
        :negotiation="negotiation"
      />
    </div>

    <details
      class="rounded-2xl border border-line bg-surface px-4 sm:px-5"
      data-testid="sensitivity"
      @toggle="onToggle"
    >
      <summary
        class="flex min-h-[52px] cursor-pointer items-center text-base font-semibold"
      >
        Sensibilité : prix et taux, prix et loyer
      </summary>
      <div class="pb-4">
        <p
          v-if="!judged"
          class="text-sm text-muted"
          data-testid="sensitivity-missing"
        >
          Renseigne le prix et le loyer visé pour voir ce que chaque variation
          change.
        </p>
        <SensitivityTable
          v-else-if="sensitivityOpen"
          v-model:row-axis="rowAxis"
          v-model:col-axis="colAxis"
          :grid="sensitivity.data.value ?? null"
          :loading="sensitivity.isFetching.value"
          bare
        />
      </div>
    </details>
  </div>
</template>
