<script setup lang="ts">
  import { computed, nextTick, ref, watch } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import {
    COMPARE_MAX,
    ListingStatusSchema,
    WORKFLOW_STAGE_INTROS,
    WORKFLOW_STAGE_QUESTIONS,
  } from '@apart/contracts'
  import type {
    CriteriaMatchChanges,
    EvaluatedListing,
    PointRadius,
    WorkflowStage,
  } from '@apart/contracts'
  import {
    activeFilterChips,
    decisionRowKind,
    defaultStage,
    hiddenByFiltersText,
    isFoldedOut,
    stageCountText,
    stageCountsUnderFilters,
    stageOfDecision,
    stageOfStatus,
  } from '@apart/domain'
  import type { RouteLocationRaw } from 'vue-router'
  import { criteriaChangesMessage } from '@/lib/criteria'
  import CompareBar from '@/components/listings/CompareBar.vue'
  import CostBasisBadge from '@/components/listings/CostBasisBadge.vue'
  import FilterChips from '@/components/listings/FilterChips.vue'
  import DraftsTab from '@/components/drafts/DraftsTab.vue'
  import FiltersBar from '@/components/listings/FiltersBar.vue'
  import ListingCards from '@/components/listings/ListingCards.vue'
  import ListingCreatePanel from '@/components/listings/ListingCreatePanel.vue'
  import ListingPanel from '@/components/listings/ListingPanel.vue'
  import ListingsMap from '@/components/listings/ListingsMap.vue'
  import ListingsTable from '@/components/listings/ListingsTable.vue'
  import ExportMenu from '@/components/listings/ExportMenu.vue'
  import ViewSwitch from '@/components/listings/ViewSwitch.vue'
  import OutOfCriteria from '@/components/workflow/OutOfCriteria.vue'
  import PropertyFacts from '@/components/workflow/PropertyFacts.vue'
  import StageBar from '@/components/workflow/StageBar.vue'
  import StageRows from '@/components/workflow/StageRows.vue'
  import WorkflowAgenda from '@/components/workflow/WorkflowAgenda.vue'
  import { useDismissedDrafts, useDrafts } from '@/composables/useDrafts'
  import {
    useListingAreas,
    useListingList,
    useListingMutations,
  } from '@/composables/useListings'
  import { useMapLayers } from '@/composables/useMapLayers'
  import { useMapDisplayStore } from '@/stores/map-display'
  import { useSearchCriteriaList } from '@/composables/useSearchCriteria'
  import { useWorkflowOverview } from '@/composables/useWorkflow'
  import { useWorkspace } from '@/composables/useWorkspace'
  import {
    legacyTabRedirect,
    listingTabFromQuery,
    listingTabQuery,
    withoutListingTab,
  } from '@/lib/listing-tabs'
  import type { ListingTab } from '@/lib/listing-tabs'
  import { FICHE_PAGE_QUERY, closeTarget, closesBack } from '@/lib/navigation'
  import { useMediaQuery } from '@/composables/useMediaQuery'
  import { useListingCovers } from '@/composables/useCovers'
  import { criteriaFeatures } from '@/lib/perimeter'
  import { useAction } from '@/composables/useAction'
  import type { ActionOptions } from '@/composables/useAction'
  import QueryState from '@/components/ui/QueryState.vue'
  import UiAlert from '@/components/ui/UiAlert.vue'
  import UiBadge from '@/components/ui/UiBadge.vue'
  import UiButton from '@/components/ui/UiButton.vue'
  import UiCard from '@/components/ui/UiCard.vue'
  import { useFeedbackStore } from '@/stores/feedback'
  import {
    confirmLabel,
    dismissedDraftRow,
    draftMapItem,
    draftMatchesFilters,
    isDraftSortApplied,
    legacyStageRedirect,
    listingRow,
    orderedRows,
    outLabel,
    outReasonOfDraft,
    outReasonOfListing,
    propertyFacts,
    sortDrafts,
    stageCta,
    tabOfAction,
    STAGE_EMPTY_TEXT,
  } from '@/lib/workflow'
  import type { StageRowView } from '@/lib/workflow'
  import { stageApiFilters, useFiltersStore } from '@/stores/filters'

  const route = useRoute()
  const router = useRouter()
  const store = useFiltersStore()
  // Lot 20 : une colonne d'avis par membre actif.
  const { me, activeMembers } = useWorkspace()

  /** L'onglet de la fiche ouverte, lu et écrit dans l'URL : le retour et un lien partagé le gardent. */
  const panelTab = computed<ListingTab>({
    get: () => listingTabFromQuery(route.query),
    set: tab => {
      void router.replace({
        name: route.name ?? 'listing',
        params: route.params,
        query: { ...withoutListingTab(route.query), ...listingTabQuery(tab) },
      })
    },
  })

  // Lot 19 : un ancien identifiant d'onglet (`?onglet=suivi`, `financer`,
  // `echanges`) d'un lien partagé, d'une notification ou d'un e-mail mène au
  // nouvel onglet, et l'URL se réécrit. Lot 21 : de même `?vue=a-valider`,
  // `?fit=` et `?status=` mènent à leur étape.
  watch(
    () => route.query,
    query => {
      const next = legacyTabRedirect(query) ?? legacyStageRedirect(query)
      if (next) {
        void router.replace({
          name: route.name ?? 'listing',
          params: route.params,
          query: next,
        })
      }
    },
    { immediate: true }
  )

  // L'URL fait foi : au chargement et à chaque navigation, les filtres se
  // relisent depuis la requête ; chaque changement de filtre réécrit l'URL.
  // L'onglet de la fiche (`onglet`, lot 9) n'est pas un filtre : il est mis
  // de côté pour la comparaison et gardé quand les filtres réécrivent l'URL.
  /** La requête de la page, sans ce qui n'est pas un filtre. */
  function pageQuery(query: typeof route.query): typeof route.query {
    const { hors: _hors, ...rest } = withoutListingTab(query)
    return rest
  }
  store.loadFromQuery(pageQuery(route.query))
  /** Lot 26 : la page ne réécrit l'URL que sur ses propres routes (pas en partant vers Comparer). */
  const ownRoute = (): boolean =>
    route.name === 'listings' ||
    route.name === 'listing' ||
    route.name === 'listing-new' ||
    route.name === undefined
  watch(
    () => route.query,
    query => {
      if (!ownRoute()) return
      const filters = pageQuery(query)
      if (JSON.stringify(filters) !== JSON.stringify(store.routeQuery)) {
        store.loadFromQuery(filters)
      }
    }
  )
  watch(
    () => store.routeQuery,
    query => {
      if (!ownRoute()) return
      if (JSON.stringify(query) !== JSON.stringify(pageQuery(route.query))) {
        void router.replace({
          name: route.name ?? 'listings',
          params: route.params,
          query: { ...query, ...listingTabQuery(panelTab.value) },
        })
      }
    }
  )

  // Lot 21 : les compteurs de la barre et « Ce qui t'attend ».
  // Lot 22 : un échec des compteurs se dit (avec « Réessayer ») et
  // n'empêche pas la liste de se lire.
  const overviewQuery = useWorkflowOverview()
  const overview = overviewQuery.data
  const overviewReady = overviewQuery.isSuccess
  const overviewFailed = computed(() => overviewQuery.isError?.value === true)
  /** L'étape ouverte : celle de l'URL, sinon la première qui a quelque chose. */
  const stage = computed<WorkflowStage>(
    () => store.stage ?? defaultStage(overview.value?.stages ?? [])
  )
  const stages = computed(() => overview.value?.stages ?? [])
  const stageCount = computed(() =>
    stages.value.find(s => s.stage === stage.value)
  )
  const agreement = computed(() => overview.value?.agreementRequired ?? false)

  const draftsStage = computed(() => stage.value === 'a-valider')
  /**
   * Lot 26 (ADR 0036) : sous des filtres, une seule lecture pour toutes les
   * étapes (tous les statuts) : elle donne la liste de l'étape et les
   * compteurs qui suivent les filtres ; changer d'étape ne relit rien.
   * Sans filtre, la lecture de l'étape seule, comme avant.
   */
  const filtersActive = computed(() => store.activeCount > 0)
  const listFilters = computed(() =>
    filtersActive.value
      ? {
          ...store.apiFilters(),
          ...stageApiFilters(stage.value),
          status: [...ListingStatusSchema.options],
        }
      : { ...store.apiFilters(), ...stageApiFilters(stage.value) }
  )
  /** À valider sans filtre : pas d'appel de liste ; sinon, l'étape est connue. */
  const listEnabled = computed(
    () =>
      (!draftsStage.value || filtersActive.value) &&
      (store.stage !== null || overviewReady.value || overviewFailed.value)
  )
  const listQuery = useListingList(listFilters, listEnabled)
  const { data, isPending, isFetching, isPlaceholderData, error } = listQuery
  // Lot 12 : contours des annonces au quartier, chargés pour la carte seulement.
  const listingAreas = useListingAreas(computed(() => store.view === 'map'))
  /** Les annonces de l'étape (les précédentes s'effacent le temps du chargement). */
  const items = computed(() =>
    (data.value?.items ?? []).filter(
      item => stageOfStatus(item.listing.status) === stage.value
    )
  )
  const switching = computed(
    () => (isPlaceholderData?.value ?? false) && items.value.length === 0
  )
  /** Lot 14 : les critères actifs, l'adéquation de chaque annonce. */
  const fit = computed(() => data.value?.fit ?? null)
  const activeCriteria = computed(() => fit.value?.activeCriteria ?? [])
  const mainItems = computed(() =>
    items.value.filter(item => !isFoldedOut(item.criteriaFit, item.decision))
  )
  const outItems = computed(() =>
    items.value.filter(item => isFoldedOut(item.criteriaFit, item.decision))
  )

  const draftQueries = useDrafts()
  const draftsData = draftQueries.data
  const filteredDrafts = computed(() =>
    (draftsData.value ?? []).filter(d => draftMatchesFilters(d, store.filters))
  )
  const sortedDrafts = computed(() =>
    sortDrafts(filteredDrafts.value, store.filters.sort, store.filters.order)
  )
  const draftsKeepOrder = computed(() => isDraftSortApplied(store.filters.sort))

  // Un brouillon écarté n'a jamais été une annonce suivie : les archives le
  // montrent à côté des annonces écartées, et « Repêcher » le remet À valider.
  const { data: dismissedData } = useDismissedDrafts(
    computed(() => stage.value === 'archives' || filtersActive.value)
  )
  const dismissedMatching = computed(() =>
    (dismissedData.value ?? []).filter(d =>
      draftMatchesFilters(d, store.filters)
    )
  )
  const dismissedDrafts = computed(() =>
    stage.value === 'archives' ? dismissedMatching.value : []
  )

  const communes = computed(() => {
    const set = new Set<string>()
    for (const item of items.value) {
      if (item.listing.location.commune) set.add(item.listing.location.commune)
    }
    for (const d of draftsData.value ?? []) {
      if (d.listing.location.commune) set.add(d.listing.location.commune)
    }
    for (const c of store.filters.commune ?? []) set.add(c)
    return [...set]
  })
  const filtersOpen = ref(false)

  /** Lot 26 : une puce par filtre actif, nommée par `domain`. */
  const chips = computed(() =>
    activeFilterChips(store.filters, {
      criteriaName: id => criteria.value.find(c => c.id === id)?.name ?? null,
    })
  )
  /** Lot 26 : les compteurs de la barre suivent les filtres (« 1/4 »). */
  const stageCounts = computed(() =>
    stageCountsUnderFilters({
      stages: stages.value,
      filtered: filtersActive.value,
      listings:
        data.value && !(isPlaceholderData?.value ?? false)
          ? data.value.items.map(item => ({
              status: item.listing.status,
              fit: item.criteriaFit,
              decision: item.decision,
            }))
          : null,
      drafts: draftsData.value
        ? filteredDrafts.value.map(d => ({ fit: d.fit, decision: d.decision }))
        : null,
      dismissedDrafts: dismissedData.value
        ? dismissedMatching.value.length
        : null,
    })
  )
  const currentCount = computed(
    () => stageCounts.value.find(c => c.stage === stage.value) ?? null
  )
  const chipsSummary = computed(() =>
    currentCount.value?.filtered
      ? stageCountText(currentCount.value).spoken
      : null
  )
  /** Lot 26 : pourquoi l'étape paraît vide : les filtres qui cachent ses annonces. */
  const hiddenText = computed(() =>
    currentCount.value
      ? hiddenByFiltersText(currentCount.value, chips.value)
      : null
  )

  /** Lot 26 : le lien d'une fiche, qui garde l'étape, la vue, les filtres et la sélection. */
  function listingLink(id: string): RouteLocationRaw {
    return {
      name: 'listing',
      params: { id },
      query: { ...withoutListingTab(route.query) },
    }
  }
  const rowLink = (row: StageRowView): RouteLocationRaw | null =>
    row.kind === 'listing' ? listingLink(row.id) : null
  const selectionFull = computed(() => store.compare.length >= COMPARE_MAX)

  const context = computed(() => ({
    members: activeMembers.value,
    meId: me.value?.id ?? null,
  }))
  const listingRows = computed<StageRowView[]>(() =>
    mainItems.value.map(item => listingRow(stage.value, item, context.value))
  )
  const dismissedRows = computed<StageRowView[]>(() =>
    dismissedDrafts.value.map(d => dismissedDraftRow(d, context.value))
  )
  /** L'ordre de l'étape, sauf si un tri a été demandé dans les filtres. */
  const rows = computed(() => {
    const all = [...listingRows.value, ...dismissedRows.value]
    return store.filters.sort === 'score' ? orderedRows(stage.value, all) : all
  })
  /** Le brouillon écarté déplié dans les archives (il n'a pas de fiche). */
  const expandedDismissed = ref<string | null>(null)
  const expandedDismissedIds = computed(() =>
    expandedDismissed.value ? [expandedDismissed.value] : []
  )
  const factsOpen = ref(true)
  const dismissedOf = (id: string) =>
    dismissedDrafts.value.find(d => d.id === id) ?? null
  /** Le titre d'une ligne : la fiche, ou le détail d'un brouillon écarté. */
  function openRow(row: StageRowView): void {
    if (row.kind === 'draft') {
      expandedDismissed.value =
        expandedDismissed.value === row.id ? null : row.id
      return
    }
    open(row.id)
  }
  /** Archives : les vingt plus récentes, puis « Voir les autres ». */
  const ARCHIVE_PAGE = 20
  const showAllArchives = ref(false)
  const visibleRows = computed(() =>
    stage.value === 'archives' && !showAllArchives.value
      ? rows.value.slice(0, ARCHIVE_PAGE)
      : rows.value
  )
  const hiddenArchives = computed(
    () => rows.value.length - visibleRows.value.length
  )

  const outRows = computed(() =>
    outItems.value.map(item => ({
      id: item.listing.id,
      title: item.listing.title,
      why: outReasonOfListing(item),
    }))
  )
  const outOpenByDefault = computed(() => route.query.hors === '1')

  // Critères de recherche : sélecteur des filtres et périmètres sur la carte.
  const { data: criteriaData } = useSearchCriteriaList(false)
  const criteria = computed(() => criteriaData.value ?? [])
  const bbox = ref<[number, number, number, number] | null>(null)
  // ADR 0050 : couches, couleur et endroit regardé, gardés d'une visite à l'autre.
  const mapDisplay = useMapDisplayStore()
  /** Les couches ne se lisent que quand la carte est affichée. */
  const mapLayerToggles = computed(() =>
    store.view === 'map' ? mapDisplay.toggles : {}
  )
  const {
    data: layerData,
    status: layerStatus,
    retry: retryLayer,
  } = useMapLayers(mapLayerToggles, bbox)
  // À part : les périmètres ne changent pas quand une autre couche arrive.
  const criteriaLayer = computed(() =>
    criteriaFeatures(criteria.value, store.filters.criteriaId)
  )
  const mapLayers = computed(() => ({
    ...layerData.value,
    criteria: criteriaLayer.value,
  }))
  /** Carte de l'étape « À valider » : les brouillons repérés. */
  const mapItems = computed<EvaluatedListing[]>(() =>
    draftsStage.value
      ? filteredDrafts.value.flatMap(d => {
          const item = draftMapItem(d)
          return item ? [item] : []
        })
      : mainItems.value
  )

  const openedId = computed(() =>
    typeof route.params.id === 'string' ? route.params.id : null
  )
  const creating = computed(() => route.name === 'listing-new')

  /** Le message de création (« entre dans le critère… »), montré à l'ouverture de la fiche. */
  const notice = ref<string | null>(null)
  /** Lot 22 : les échecs des actions de la page, dits près des lignes. */
  const pageAction = useAction('L’action a échoué.')
  const feedback = useFeedbackStore()

  /** Une autre fiche s'ouvre sur sa synthèse : l'onglet ne suit pas. */
  function open(id: string, tab?: ListingTab): void {
    void router.push({
      name: 'listing',
      params: { id },
      query: {
        ...withoutListingTab(route.query),
        ...listingTabQuery(tab ?? 'synthese'),
      },
    })
  }
  function onCreated(id: string, changes?: CriteriaMatchChanges | null): void {
    notice.value = ['Annonce créée.', criteriaChangesMessage(changes)]
      .filter(Boolean)
      .join(' ')
    open(id)
  }
  /**
   * Lot 23 : une fiche (ou la nouvelle annonce) ouverte depuis l'accueil, les
   * tâches ou le tri y revient à la fermeture ; sinon, la liste.
   */
  /** La page d'où la fiche a été ouverte, si elle n'est pas la page Annonces. */
  function origin(): { name: unknown; title: string | undefined } | null {
    const back: unknown = window.history.state?.back
    if (typeof back !== 'string') return null
    const resolved = router.resolve(back)
    return closesBack(resolved.name)
      ? { name: resolved.name, title: resolved.meta.title }
      : null
  }
  /** « Accueil », « Toutes les tâches » : le bouton retour de la fiche dit où il mène. */
  const backLabel = computed(() => {
    void route.fullPath
    return origin()?.title
  })
  /**
   * Lot 25 : fermer revient par l'historique à la page d'où la fiche a été
   * ouverte, la liste comprise (même étape, mêmes filtres, même position :
   * le routeur garde le défilement) ; un lien direct mène à la liste.
   */
  function closePanel(): void {
    const back: unknown = window.history.state?.back
    const previous =
      typeof back === 'string' ? router.resolve(back).name : undefined
    if (closeTarget(previous) === 'history') {
      router.back()
      return
    }
    void router.push({
      name: 'listings',
      query: withoutListingTab(route.query),
    })
  }

  /**
   * Lot 25 (ADR 0035) : sur ordinateur, la fiche est une page ; la liste reste
   * montée, cachée (filtres, étape, lignes dépliées gardés), et la carte se
   * remonte au retour (MapLibre ne se dessine pas dans un bloc caché).
   */
  const fichePage = useMediaQuery(FICHE_PAGE_QUERY)
  const pageFiche = computed(() => Boolean(openedId.value) && fichePage.value)

  /** Lot 25 : les photos de couverture des annonces affichées, en une lecture. */
  const coverIds = computed(() =>
    store.view === 'list' || store.view === 'cards'
      ? mainItems.value.map(item => item.listing.id)
      : []
  )
  const covers = useListingCovers(coverIds)
  function onNear(near: PointRadius | undefined): void {
    store.setNear(near)
  }
  /**
   * Lot 26 : la comparaison emporte la requête de la page (étape, vue,
   * filtres) pour y revenir, la sélection comprise.
   */
  function compare(): void {
    const { comparer: _comparer, ...rest } = withoutListingTab(route.query)
    void router.push({
      name: 'compare',
      query: { ...rest, ids: store.compare.join(',') },
    })
  }

  /** Lot 21 : changer d'étape referme les hors critères et les filtres ouverts restent. */
  function selectStage(next: WorkflowStage): void {
    store.setStage(next)
    showAllArchives.value = false
    pageAction.clear()
  }
  /**
   * Lot 23 : « Ce qui t'attend » change l'étape plus bas dans la page : la
   * question de l'étape reçoit le focus et vient à l'écran (lecteur d'écran
   * compris), au lieu d'un changement invisible.
   */
  const stageQuestion = ref<HTMLElement | null>(null)
  function selectStageFromAgenda(next: WorkflowStage): void {
    selectStage(next)
    void nextTick(() => {
      stageQuestion.value?.scrollIntoView?.({ block: 'start' })
      stageQuestion.value?.focus({ preventScroll: true })
    })
  }

  const mutations = useListingMutations()

  /** Ce que fait le bouton d'une ligne. */
  function onRowAction(row: StageRowView): void {
    pageAction.clear()
    switch (row.action.kind) {
      case 'sort':
        void router.push({
          name: 'triage',
          query: { etape: stage.value, carte: row.id },
        })
        return
      case 'confirm':
        void router.push({
          name: 'triage',
          query: { mode: 'confirmer', carte: row.decision?.id ?? row.id },
        })
        return
      case 'settle':
        void router.push({ name: 'settle' })
        return
      case 'rescue':
        void rescue(row)
        return
      default:
        open(row.id, tabOfAction(row.action.kind) ?? 'synthese')
    }
  }

  /**
   * « Repêcher » : un fait, appliqué tout de suite, retour À étudier ou À
   * valider. Lot 22 : « Annuler » le remet aux archives comme il était
   * (même statut, même raison), par les mêmes routes.
   */
  async function rescue(row: StageRowView): Promise<void> {
    if (row.kind === 'draft') {
      const before = dismissedOf(row.id)
      await pageAction.run(
        () =>
          draftQueries.decide.mutateAsync({
            id: row.id,
            decision: { status: 'pending' },
          }),
        {
          success: `« ${row.title} » revient À valider.`,
          undo: () =>
            draftQueries.decide.mutateAsync({
              id: row.id,
              decision: before?.dismissReason
                ? { status: 'dismissed', reason: before.dismissReason }
                : { status: 'dismissed' },
            }),
        }
      )
      return
    }
    const before = items.value.find(i => i.listing.id === row.id)?.listing
    const options: ActionOptions<unknown> = {
      success: `« ${row.title} » revient À étudier.`,
    }
    if (before) {
      options.undo = async () => {
        const saved = await mutations.setStatus.mutateAsync({
          id: row.id,
          change: {
            status: before.status,
            reason: before.discardReason,
            expectedStatus: 'to_study',
          },
        })
        // À plusieurs, écarter de nouveau est une proposition.
        if (saved?.decision && saved.listing.status !== before.status) {
          feedback.notify(
            `« ${row.title} » : la remise aux archives est proposée aux autres membres.`,
            { tone: 'info' }
          )
        }
      }
    }
    await pageAction.run(
      () =>
        mutations.setStatus.mutateAsync({
          id: row.id,
          change: { status: 'to_study', reason: null },
        }),
      options
    )
  }

  const draftsExpandedId = ref<string | null>(null)

  /** Le bouton principal d'une étape. */
  const ctaLabel = computed(() => {
    const count = stageCount.value
    if (!count) return null
    return stageCta(
      stage.value,
      count.toSort,
      rows.value.filter(r => r.rowKind === 'no_date').length,
      rows.value.filter(r => r.rowKind === 'to_rate').length
    )
  })
  function runCta(): void {
    if (stage.value === 'a-valider' || stage.value === 'a-etudier') {
      void router.push({ name: 'triage', query: { etape: stage.value } })
      return
    }
    const kind = stage.value === 'a-visiter' ? 'no_date' : 'to_rate'
    const first = rows.value.find(r => r.rowKind === kind)
    if (first) onRowAction(first)
  }

  /** Les propositions de cette étape qui attendent ma réponse. */
  const toConfirm = computed(
    () =>
      (overview.value?.proposals ?? []).filter(
        p =>
          p.viewer.canRespond &&
          decisionRowKind(p) === 'to_confirm' &&
          stageOfDecision(p) === stage.value
      ).length
  )

  const outDraftRows = computed(() =>
    filteredDrafts.value
      .filter(d => isFoldedOut(d.fit, d.decision))
      .map(d => ({
        id: d.id,
        title: d.listing.title,
        why: outReasonOfDraft(d),
      }))
  )

  const stageEmpty = computed(
    () =>
      !draftsStage.value &&
      !isPending.value &&
      !error.value &&
      rows.value.length === 0
  )
  /** Lot 22 : les filtres actifs sont nommés quand l'étape paraît vide. */
  const filtered = computed(() => store.activeCount > 0)
</script>

<template>
  <section class="mx-auto grid max-w-7xl min-w-0 gap-3.5 px-4 py-5">
    <div v-show="!pageFiche" class="contents" data-testid="listings-list">
      <!-- Lot 23 : au téléphone, la barre du bas nomme la page et porte « Ajouter » ; l'export est dans « Filtres ». -->
      <header
        class="hidden flex-wrap items-center justify-between gap-x-4 gap-y-2 sm:flex"
      >
        <div>
          <h1 class="font-display text-3xl font-bold">Annonces</h1>
          <p
            v-if="isFetching && !isPending"
            class="text-sm text-muted"
            aria-live="polite"
          >
            actualisation…
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <ExportMenu
            :filters="draftsStage ? store.apiFilters() : listFilters"
          />
          <UiButton
            :to="{ name: 'listing-new', query: withoutListingTab(route.query) }"
            variant="primary"
            icon="plus"
          >
            Ajouter
          </UiButton>
        </div>
      </header>

      <h1 class="sr-only sm:hidden">Annonces</h1>
      <WorkflowAgenda
        :items="overview?.agenda ?? []"
        @stage="selectStageFromAgenda"
      />

      <StageBar :stages="stageCounts" :current="stage" @select="selectStage" />
      <UiAlert
        v-if="overviewFailed"
        tone="warn"
        retry
        :retrying="overviewQuery.isFetching?.value ?? false"
        data-testid="overview-error"
        @retry="overviewQuery.refetch?.()"
      >
        Les compteurs des étapes et « Ce qui t’attend » n’ont pas pu être lus :
        les chiffres affichés sont peut-être faux.
      </UiAlert>

      <div
        class="flex flex-wrap items-center justify-between gap-x-2 gap-y-2.5 sm:gap-x-4"
        data-testid="stage-head"
      >
        <div
          class="flex min-w-0 flex-[1_1_160px] flex-col gap-0.5 sm:flex-[1_1_380px]"
        >
          <h2
            ref="stageQuestion"
            tabindex="-1"
            class="font-display text-lg font-bold focus:outline-none sm:text-xl"
            data-testid="stage-question"
          >
            {{ WORKFLOW_STAGE_QUESTIONS[stage] }}
          </h2>
          <!-- Lot 23 : au téléphone, la question suffit ; l'explication reste sur ordinateur. -->
          <p class="hidden text-sm text-muted sm:block">
            {{ WORKFLOW_STAGE_INTROS[stage] }}
          </p>
        </div>
        <!-- Lot 23 : au téléphone, « Filtres » sur la ligne de la question, les deux boutons d'action côte à côte. -->
        <div class="contents sm:flex sm:flex-wrap sm:items-center sm:gap-2">
          <UiButton
            icon="filter"
            :aria-expanded="filtersOpen"
            data-testid="filters-toggle"
            @click="filtersOpen = !filtersOpen"
          >
            Filtres<template v-if="store.activeCount">
              ({{ store.activeCount }})</template
            >
          </UiButton>
          <!-- Lot 23 : au téléphone, le choix de la vue est rangé dans « Filtres ». Lot 26 : le tableau y entre (ordinateur). -->
          <ViewSwitch
            v-model="store.view"
            :with-table="!draftsStage"
            class="hidden! sm:inline-flex!"
          />
          <UiButton
            v-if="toConfirm > 0"
            :to="{ name: 'triage', query: { mode: 'confirmer' } }"
            variant="outline"
            class="flex-1 sm:flex-none"
            data-testid="stage-confirm"
            >{{ confirmLabel(toConfirm) }}</UiButton
          >
          <UiButton
            v-if="ctaLabel"
            variant="primary"
            class="flex-[1_1_auto] sm:flex-none"
            data-testid="stage-cta"
            @click="runCta"
          >
            {{ ctaLabel }}
          </UiButton>
        </div>
      </div>

      <div v-if="filtersOpen" class="grid gap-2" data-testid="filters-panel">
        <div class="flex flex-wrap items-center gap-2 sm:hidden">
          <ViewSwitch
            v-model="store.view"
            :with-table="false"
            data-testid="view-switch-phone"
          />
          <ExportMenu
            :filters="draftsStage ? store.apiFilters() : listFilters"
          />
        </div>
        <FiltersBar
          :communes="communes"
          :criteria="criteria"
          :drafts-only="draftsStage"
        />
        <p
          v-if="activeCriteria.length"
          class="text-sm text-muted"
          data-testid="fit-criteria"
        >
          Comparées
          {{
            activeCriteria.length > 1
              ? `aux ${activeCriteria.length} critères actifs`
              : 'au critère actif'
          }}
          :
          <template v-for="(c, index) in activeCriteria" :key="c.id"
            ><template v-if="index > 0"> · </template
            ><RouterLink
              :to="{ name: 'listings', query: { criteriaId: c.id } }"
              class="text-accent underline-offset-2 hover:underline"
              >{{ c.name }}</RouterLink
            ></template
          >
        </p>
      </div>

      <!-- Lot 26 : les filtres actifs se voient, une puce chacun, au-dessus de la liste. -->
      <FilterChips
        :chips="chips"
        :summary="chipsSummary"
        @remove="chip => store.removeChip(chip)"
        @clear="store.reset()"
      />

      <template v-if="draftsStage && store.view !== 'map'">
        <DraftsTab
          :view="store.view === 'cards' ? 'cards' : 'list'"
          :drafts="sortedDrafts"
          :keep-order="draftsKeepOrder"
          :agreement="agreement"
          :expanded="draftsExpandedId"
          :filtered="filtered"
          @update:expanded="draftsExpandedId = $event"
          @clear-filters="store.reset()"
        />
        <OutOfCriteria
          :label="outLabel('draft', outDraftRows.length)"
          :rows="outDraftRows"
          :default-open="outOpenByDefault"
          @open="id => (draftsExpandedId = id)"
        />
      </template>
      <template v-else-if="draftsStage">
        <ListingsMap
          v-if="!pageFiche"
          :toggles="mapDisplay.toggles"
          :color-by="mapDisplay.colorBy"
          :camera="mapDisplay.camera"
          :layer-status="layerStatus"
          :items="mapItems"
          :near="store.filters.near"
          :layers="mapLayers"
          :areas="null"
          @update:toggles="mapDisplay.setToggles"
          @update:color-by="mapDisplay.setColorBy"
          @update:camera="mapDisplay.setCamera"
          @retry-layer="retryLayer"
          @open="
            id => {
              draftsExpandedId = id
              store.view = 'list'
            }
          "
          @update:near="onNear"
          @bounds="value => (bbox = value)"
        />
      </template>
      <QueryState
        v-else
        :query="listQuery"
        :pending="switching"
        :skeleton="store.view === 'cards' ? 'cards' : 'rows'"
        loading-label="les annonces"
        error-fallback="Impossible de lire les annonces."
      >
        <UiCard
          v-if="stageEmpty && !switching"
          padding="sm"
          class="grid gap-2 text-sm"
          data-testid="stage-empty"
        >
          <p class="text-muted">{{ STAGE_EMPTY_TEXT[stage] }}</p>
          <template v-if="filtered">
            <!-- Lot 26 : l'étape vide nomme les filtres et dit combien d'annonces ils cachent. -->
            <p class="text-fg" data-testid="stage-empty-filters">
              {{
                hiddenText ??
                `Des filtres sont actifs (${store.activeCount}) : ${chips.map(c => c.label).join(', ')}.`
              }}
            </p>
            <UiButton
              size="sm"
              class="w-fit"
              data-testid="clear-filters"
              @click="store.reset()"
              >Effacer les filtres</UiButton
            >
          </template>
        </UiCard>
        <UiAlert v-if="pageAction.error.value" data-testid="page-failure">
          {{ pageAction.error.value }}
        </UiAlert>
        <StageRows
          v-if="store.view === 'list'"
          :rows="visibleRows"
          :covers="covers.byId.value"
          :expanded="expandedDismissedIds"
          :link-of="rowLink"
          :selected="store.compare"
          :selection-full="selectionFull"
          @open="openRow"
          @action="onRowAction"
          @select="(id, checked) => store.toggleCompare(id, checked)"
        >
          <template #expanded="{ row }">
            <div class="flex flex-col gap-2.5">
              <UiButton
                v-if="dismissedOf(row.id)?.url"
                :href="dismissedOf(row.id)?.url ?? undefined"
                variant="link"
                icon-right="external"
                class="w-fit font-semibold"
                target="_blank"
                rel="noopener noreferrer"
                >Voir l’annonce en ligne
                <span class="sr-only">(nouvel onglet)</span></UiButton
              >
              <PropertyFacts
                v-if="dismissedOf(row.id)"
                v-model:open="factsOpen"
                :facts="propertyFacts(dismissedOf(row.id)!.listing)"
                :description="dismissedOf(row.id)!.listing.description"
              />
            </div>
          </template>
        </StageRows>
        <ListingsTable
          v-else-if="store.view === 'table'"
          :items="items"
          :members="activeMembers"
          :me-id="me?.id ?? null"
          :selected="store.compare"
          :selection-full="selectionFull"
          :link-of="listingLink"
          @open="open"
          @select="(id, checked) => store.toggleCompare(id, checked)"
        />
        <ListingCards
          v-else-if="store.view === 'cards'"
          :items="mainItems"
          :covers="covers.byId.value"
          :link-of="listingLink"
          :selected="store.compare"
          :selection-full="selectionFull"
          @open="open"
          @select="(id, checked) => store.toggleCompare(id, checked)"
          @cover-expired="covers.refresh"
        />
        <template v-else>
          <ListingsMap
            v-if="!pageFiche"
            :toggles="mapDisplay.toggles"
            :color-by="mapDisplay.colorBy"
            :camera="mapDisplay.camera"
            :layer-status="layerStatus"
            :items="mapItems"
            :near="store.filters.near"
            :layers="mapLayers"
            :areas="listingAreas.data.value ?? null"
            @update:toggles="mapDisplay.setToggles"
            @update:color-by="mapDisplay.setColorBy"
            @update:camera="mapDisplay.setCamera"
            @retry-layer="retryLayer"
            @open="open"
            @update:near="onNear"
            @bounds="value => (bbox = value)"
          />
        </template>
        <section
          v-if="
            (store.view === 'table' || store.view === 'cards') &&
            dismissedRows.length
          "
          class="grid gap-2"
          data-testid="dismissed-drafts"
        >
          <h3 class="text-base font-semibold">Écartées à l’étape À valider</h3>
          <StageRows
            :rows="dismissedRows"
            :expanded="expandedDismissedIds"
            @open="openRow"
            @action="onRowAction"
          >
            <template #expanded="{ row }">
              <PropertyFacts
                v-if="dismissedOf(row.id)"
                v-model:open="factsOpen"
                :facts="propertyFacts(dismissedOf(row.id)!.listing)"
                :description="dismissedOf(row.id)!.listing.description"
              />
            </template>
          </StageRows>
        </section>
        <UiButton
          v-if="store.view === 'list' && hiddenArchives > 0"
          variant="link"
          class="w-fit"
          data-testid="archives-more"
          @click="showAllArchives = true"
        >
          {{
            hiddenArchives > 1
              ? `Voir les ${hiddenArchives} autres`
              : 'Voir l’autre'
          }}
        </UiButton>
        <OutOfCriteria
          v-if="store.view !== 'table'"
          :label="outLabel('listing', outRows.length)"
          :rows="outRows"
          :default-open="outOpenByDefault"
          @open="open"
        />
      </QueryState>

      <!-- Lot 26 : « Comparer (n) » reste à portée, au-dessus de la barre du bas au téléphone. -->
      <CompareBar
        v-if="!draftsStage"
        :count="store.compare.length"
        @compare="compare"
        @clear="store.clearCompare()"
      />

      <p
        v-if="store.view === 'table' && !draftsStage"
        class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted"
      >
        <!-- Lot 25 : la légende nomme le jugement qu'elle explique. -->
        <span class="font-semibold text-fg">Rentabilité :</span>
        <span
          ><UiBadge tone="good">Cible</UiBadge> rendement brut ≥ seuil, effort ≤
          maximum, DPE A à D</span
        >
        <span
          ><UiBadge tone="warn">À creuser</UiBadge> un critère manque de
          peu</span
        >
        <span
          ><UiBadge tone="bad">Hors cible</UiBadge> rendement trop faible, DPE E
          à G ou effort trop lourd</span
        >
        <span
          >« ≈ » : valeur estimée faute de saisie (taxe foncière = 1 mois de
          loyer), ou distance depuis le centre du quartier ou de la
          commune</span
        >
        <span class="inline-flex items-center gap-1" data-testid="legend-price"
          ><CostBasisBadge basis="price" /> se compare au prix affiché</span
        >
        <span class="inline-flex items-center gap-1" data-testid="legend-all-in"
          ><CostBasisBadge basis="all_in" /> coût tout compris : prix + notaire
          + travaux + mobilier</span
        >
      </p>
    </div>

    <ListingPanel
      v-if="openedId"
      :id="openedId"
      :key="openedId"
      v-model:tab="panelTab"
      :layout="fichePage ? 'page' : 'panel'"
      :notice="notice"
      :back-label="backLabel"
      @close="
        () => {
          notice = null
          closePanel()
        }
      "
    />
    <ListingCreatePanel
      v-if="creating"
      @close="closePanel"
      @created="onCreated"
      @open="open"
    />
  </section>
</template>
