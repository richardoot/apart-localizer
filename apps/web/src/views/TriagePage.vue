<script setup lang="ts">
  import { safeHref } from '@/lib/safe-href'
  import {
    computed,
    onBeforeUnmount,
    onMounted,
    ref,
    shallowRef,
    watch,
  } from 'vue'
  import { useRoute, useRouter } from 'vue-router'
  import { useQueryClient } from '@tanstack/vue-query'
  import type {
    DecisionChoice,
    DecisionProposal,
    DecisionResult,
    DuplicateGroup,
    EvaluatedListing,
    ListingQuestionField,
    ListingStatus,
    ListingUpdate,
    SimilarListing,
    WorkflowStage,
  } from '@apart/contracts'
  import { DISCARD_QUICK_REASONS } from '@apart/contracts'
  import {
    agreeLabel,
    counterChoice,
    defaultMergeRequest,
    finishLabel,
    isFoldedOut,
    isWorkflowStage,
    knownVerdict,
    missingPhotosText,
    orderTriageQueue,
    refuseLabel,
    sessionIntro,
  } from '@apart/domain'
  import {
    duplicateKeys,
    useDuplicateResolution,
  } from '@/composables/useDuplicates'
  import type {
    DistinctRequest,
    MergeRequest,
  } from '@/composables/useDuplicates'
  import { useListingList } from '@/composables/useListings'
  import { DESKTOP_QUERY, useMediaQuery } from '@/composables/useMediaQuery'
  import { usePageBar } from '@/composables/usePageBar'
  import { useTriageDetails } from '@/composables/useTriageDetails'
  import {
    forgetTriage,
    resumableTriage,
    useTriageSession,
  } from '@/composables/useTriageSession'
  import type { TriagePick } from '@/composables/useTriageSession'
  import {
    useDecisionActions,
    useDecisionCards,
    useWorkflowOverview,
  } from '@/composables/useWorkflow'
  import { useWorkspace } from '@/composables/useWorkspace'
  import { api } from '@/lib/api'
  import { useAction } from '@/composables/useAction'
  import PortalPhotos from '@/components/listings/PortalPhotos.vue'
  import TriageArea from '@/components/triage/TriageArea.vue'
  import TriageDuplicate from '@/components/triage/TriageDuplicate.vue'
  import TriageFacts from '@/components/triage/TriageFacts.vue'
  import TriageSources from '@/components/triage/TriageSources.vue'
  import SimilarListingPicker from '@/components/merge/SimilarListingPicker.vue'
  import QueryState from '@/components/ui/QueryState.vue'
  import SidePanel from '@/components/ui/SidePanel.vue'
  import UiAlert from '@/components/ui/UiAlert.vue'
  import { errorMessage } from '@/lib/errors'
  import JudgementPills from '@/components/listings/JudgementPills.vue'
  import UiBadge from '@/components/ui/UiBadge.vue'
  import UiButton from '@/components/ui/UiButton.vue'
  import UiCard from '@/components/ui/UiCard.vue'
  import { alreadySeenLabel } from '@/lib/merge'
  import { TRIAGE_SHORTCUTS, triageSources } from '@/lib/triage'
  import {
    listingTriageCard,
    orderedRows,
    primaryChoice,
    primaryLabel,
    progressText,
    listingRow,
  } from '@/lib/workflow'
  import type { TriageCardView } from '@/lib/workflow'
  import { useAuthStore } from '@/stores/auth'
  import { stageApiFilters } from '@/stores/filters'
  import { useLeaveGuardStore } from '@/stores/leave-guard'
  import DiscardReasons from '@/components/workflow/DiscardReasons.vue'

  /**
   * Lot 21 (ADR 0031) : le mode tri, une annonce à la fois (`/annonces/tri`).
   * Trois modes : trier « À valider » ou « À étudier » (À étudier ou À
   * visiter, Écarter, Passer), ou confirmer les propositions d'un autre
   * membre (`?mode=confirmer`). La session est dans l'URL (`session`, `pos`) :
   * recharger ne perd pas la position. Une seule notification à la fin.
   *
   * Lot 27 (ADR 0037) : « Déjà vue » (touche D) ouvre la recherche des
   * annonces suivies, classées par ressemblance avec la carte ; « C'est la
   * même » fusionne les deux fiches (la plus avancée est gardée ; la
   * fusion s'annule). Lot 34 : une annonce à valider est une annonce.
   *
   * Lot 37 (ADR 0055) : décider sans quitter l'application. Photos en grand,
   * données dites même quand elles manquent et complétées sur place,
   * description entière, quartier et carte, doublon côte à côte ; la suivante
   * est prête d'avance ; un tri interrompu se reprend.
   */
  const route = useRoute()
  const router = useRouter()

  const confirmMode = computed(() => route.query.mode === 'confirmer')
  const stage = computed<WorkflowStage>(() =>
    isWorkflowStage(route.query.etape) ? route.query.etape : 'a-valider'
  )

  const startAt =
    typeof route.query.carte === 'string' ? route.query.carte : null
  /** Ce tri, pour ce membre : ce qui se reprend après une fermeture. */
  const auth = useAuthStore()
  const scope = `${auth.user?.id ?? ''}.${confirmMode.value ? 'confirmer' : stage.value}`
  // L'URL d'abord (rechargement), puis le tri interrompu, sinon un neuf.
  const urlSession =
    typeof route.query.session === 'string' ? route.query.session : null
  const interrupted = urlSession ? null : resumableTriage(scope, { startAt })
  const sessionId = ref(
    urlSession ?? interrupted?.sessionId ?? crypto.randomUUID()
  )
  const resumed = interrupted !== null

  const { me, activeMembers } = useWorkspace()
  const { data: overview } = useWorkflowOverview()
  const others = computed(() => overview.value?.others ?? [])
  const agreement = computed(() => overview.value?.agreementRequired ?? false)
  const actions = useDecisionActions({ inSession: true })

  // Les annonces à trier : celles de l'étape.
  const listingFilters = computed(() => ({
    ...stageApiFilters(stage.value),
    page: 1,
    limit: 200,
  }))
  const listings = useListingList(
    listingFilters,
    computed(() => !confirmMode.value)
  )
  const cards = useDecisionCards('confirm', confirmMode)

  interface QueueItem {
    id: string
    card: TriageCardView
    listing: EvaluatedListing
    proposal: DecisionProposal | null
  }

  function itemOfListing(
    listing: EvaluatedListing,
    proposal: DecisionProposal | null
  ): QueueItem {
    return {
      id: proposal?.id ?? listing.listing.id,
      card: listingTriageCard(listing),
      listing,
      proposal,
    }
  }

  const allItems = computed<QueueItem[]>(() => {
    if (confirmMode.value) {
      return (cards.data.value ?? []).flatMap(card =>
        card.listing ? [itemOfListing(card.listing, card.proposal)] : []
      )
    }
    return (listings.data.value?.items ?? []).map(i => itemOfListing(i, null))
  })

  /** Lot 37 : dans les critères d'abord, puis les plus rentables (`domain`). */
  const queue = computed<QueueItem[]>(() => {
    if (confirmMode.value) return allItems.value
    const meId = me.value?.id ?? null
    const rows = (listings.data.value?.items ?? [])
      .filter(i => !isFoldedOut(i.criteriaFit, i.decision))
      .map(i =>
        listingRow(stage.value, i, { members: activeMembers.value, meId })
      )
    const sortable = orderedRows(stage.value, rows)
      .filter(r => r.rowKind === 'to_sort')
      .flatMap(r => allItems.value.filter(i => i.id === r.id))
    return orderTriageQueue(sortable, ({ listing }) => ({
      fit: listing.criteriaFit.level,
      verdict: knownVerdict(listing.evaluation.metrics),
    }))
  })
  /**
   * Une annonce fusionnée quitte la liste : « Annuler » rend sa carte tout de
   * suite, sans attendre que la liste relue la contienne de nouveau.
   */
  const shown = new Map<string, QueueItem>()
  const restored = shallowRef<ReadonlyMap<string, QueueItem>>(new Map())
  const byId = computed(
    () =>
      new Map([
        ...restored.value,
        ...allItems.value.map(item => [item.id, item] as const),
      ])
  )
  const loaded = computed(() => {
    if (confirmMode.value) return cards.data.value !== undefined
    return (
      listings.data.value !== undefined && !listings.isPlaceholderData.value
    )
  })

  /**
   * Lot 22 : la lecture qui nourrit ce tri. Un échec (réseau coupé) se dit,
   * avec « Réessayer » ; jamais un « Chargement… » sans fin.
   */
  const activeQuery = computed(() => (confirmMode.value ? cards : listings))

  const session = useTriageSession({
    sessionId,
    queue,
    byId,
    loaded,
    startAt,
    scope,
    resumed,
  })
  const { picks, position, total, finished, lastPick } = session

  /** Lot 37 : la carte affichée, dans sa version la plus fraîche, et la suivante prête. */
  const details = useTriageDetails({
    current: computed(() => session.current.value?.listing ?? null),
    next: computed(() => session.next.value?.listing ?? null),
  })
  const current = computed<QueueItem | null>(() => {
    const item = session.current.value
    if (!item) return null
    const listing = details.latest(item.listing)
    return listing === item.listing
      ? item
      : { ...item, listing, card: listingTriageCard(listing) }
  })
  watch(
    current,
    item => {
      if (item) shown.set(item.id, item)
    },
    { immediate: true, flush: 'sync' }
  )
  /** Ne pas laisser croire à un tri neuf : dit une fois, tant qu'on n'a rien choisi. */
  const resumedAt = ref<number | null>(null)
  watch(
    session.snapshot,
    snap => {
      if (snap && resumed) resumedAt.value ??= snap.picks.length
    },
    { immediate: true }
  )
  const resumedText = computed(() => {
    const done = resumedAt.value
    if (!done || done !== picks.value.length) return null
    return `Tu reprends ton tri interrompu, après ${done} annonce${done > 1 ? 's' : ''}. « Quitter le tri » puis « Trier » repart de zéro.`
  })

  // --- Lot 37 : compléter sur place ------------------------------------------

  const leave = useLeaveGuardStore()
  /** Une saisie en cours n'est jamais perdue en silence par un choix. */
  const guarded = (action: () => void): void => leave.guard(action)

  const gallery = ref<InstanceType<typeof PortalPhotos>[] | null>(null)
  const facts = ref<InstanceType<typeof TriageFacts>[] | null>(null)
  const photoOpen = ref(false)
  const actionBar = ref<HTMLElement | null>(null)
  usePageBar(actionBar)
  const desktop = useMediaQuery(DESKTOP_QUERY)

  type Section =
    | 'photos'
    | 'identity'
    | 'duplicate'
    | 'points'
    | 'facts'
    | 'description'
    | 'area'
  /** L'ordre où l'on décide ; sur ordinateur, ce qui se regarde à gauche, ce qui se juge à droite. */
  const columns = computed<Section[][]>(() =>
    desktop.value
      ? [
          ['photos', 'description', 'area'],
          ['identity', 'duplicate', 'points', 'facts'],
        ]
      : [
          [
            'photos',
            'identity',
            'duplicate',
            'points',
            'facts',
            'description',
            'area',
          ],
        ]
  )

  async function saveFacts(patch: ListingUpdate): Promise<void> {
    if (current.value) await details.save(current.value.listing, patch)
  }
  async function askAgency(field: ListingQuestionField): Promise<void> {
    if (current.value) await details.ask(current.value.listing, field)
  }
  async function reloadCurrent(): Promise<void> {
    if (current.value) await details.reload(current.value.listing.listing.id)
  }

  /** Le portail s'ouvre dans un autre onglet : au retour, la saisie rapide attend. */
  function onPortalOpened(): void {
    facts.value?.[0]?.openMissing({ focus: false })
  }
  function openPortal(): void {
    const source = current.value && triageSources(current.value.listing)[0]
    const url = safeHref(source?.url)
    if (!url) return
    window.open(url, '_blank', 'noopener,noreferrer')
    onPortalOpened()
  }

  // L'URL porte la session et la position : recharger retrouve la carte.
  watch(
    [sessionId, position],
    ([id, pos]) => {
      void router.replace({
        name: route.name ?? 'triage',
        query: { ...route.query, session: id, pos: String(pos) },
      })
    },
    { immediate: true }
  )

  const announce = ref('')
  const action = useAction('L’action a échoué.')
  const busy = computed(() => action.pending.value || resolution.pending.value)
  const asking = ref(false)

  async function run(task: () => Promise<void>): Promise<void> {
    if (busy.value) return
    await action.run(task)
  }

  /**
   * Lot 24 : un choix s'applique à l'écran tout de suite (la carte suivante
   * arrive sans attendre le serveur) ; la réponse complète le bilan. Si le
   * serveur refuse, le choix sort du bilan, la carte revient et l'erreur le
   * dit au-dessus des boutons. Terminer, décider ou quitter attend les
   * réponses en route.
   */
  const inflight = new Set<Promise<void>>()
  const failure = ref<string | null>(null)
  const shownError = computed(() => failure.value ?? action.error.value)
  function optimistic(
    item: QueueItem,
    pick: TriagePick,
    send: () => Promise<{ message: string; patch: Partial<TriagePick> }>
  ): void {
    failure.value = null
    action.clear()
    session.push({ ...pick, pending: true })
    asking.value = false
    refuseAsking.value = false
    announce.value = `${pick.label}. ${progressLine.value}`
    const task = (async () => {
      try {
        const { message, patch } = await send()
        session.patch(item.id, patch)
        announce.value = `${message} ${progressLine.value}`
      } catch (error) {
        session.rollback(item.id)
        failure.value = `« ${item.card.title} » : ${errorMessage(error, 'le choix n’a pas été enregistré.')} La carte est revenue.`
        announce.value = failure.value
      }
    })()
    inflight.add(task)
    void task.finally(() => inflight.delete(task))
  }
  const settled = () => Promise.all([...inflight])

  const stageWord = computed(() => primaryLabel(stage.value))

  function pickFrom(
    item: QueueItem,
    action: DecisionChoice,
    reason: string | null,
    result: Pick<DecisionResult, 'outcome' | 'proposal' | 'listingId'>,
    statusBefore: ListingStatus
  ): TriagePick {
    const label =
      action === 'discard'
        ? reason
          ? `Écarter (${reason.toLowerCase()})`
          : 'Écarter'
        : stageWord.value
    return {
      id: item.id,
      title: item.card.title,
      label,
      result: result.outcome === 'stale' ? 'Caduque' : label,
      action,
      proposalId: result.proposal?.id ?? null,
      undo: result.proposal ? 'proposal' : 'listing',
      statusBefore,
      listingId: result.listingId,
    }
  }

  /** Trier : une proposition, ou tout de suite dans un espace à un membre. */
  function decide(choice: DecisionChoice, reason: string | null = null): void {
    guarded(() => sendChoice(choice, reason))
  }
  function sendChoice(choice: DecisionChoice, reason: string | null): void {
    const item = current.value
    if (!item || busy.value) return
    const statusBefore = item.listing.listing.status
    const ahead = pickFrom(
      item,
      choice,
      reason,
      {
        outcome: 'applied',
        proposal: null,
        listingId: null,
      },
      statusBefore
    )
    optimistic(item, { ...ahead, undo: null }, async () => {
      const result = await actions.decide.mutateAsync({
        target: { kind: 'listing', id: item.card.id },
        choice,
        ...(reason ? { reason } : {}),
        sessionId: sessionId.value,
        expectedStatus: statusBefore,
      })
      return {
        message: result.message,
        patch: pickFrom(item, choice, reason, result, statusBefore),
      }
    })
  }

  function skip(): void {
    guarded(skipNow)
  }
  function skipNow(): void {
    const item = current.value
    if (!item) return
    session.push({
      id: item.id,
      title: item.card.title,
      label: 'Passée',
      result: 'Passée',
      action: 'skip',
      proposalId: null,
      undo: 'skip',
      statusBefore: null,
      listingId: null,
    })
    asking.value = false
    announce.value = `Passée. ${progressLine.value}`
  }

  /** Confirmer : d'accord, non avec son choix à la place, ou plus tard. */
  function agree(): void {
    guarded(agreeNow)
  }
  function agreeNow(): void {
    const item = current.value
    if (!item?.proposal || busy.value) return
    const proposal = item.proposal
    const out = proposal.choice === 'discard'
    optimistic(
      item,
      {
        id: item.id,
        title: item.card.title,
        label: `D’accord : ${proposal.choiceLabel}`,
        result: out ? 'Écartée' : `Passée en ${proposal.choiceLabel}`,
        action: 'agree',
        proposalId: proposal.id,
        undo: null,
        statusBefore: proposal.fromStatus,
        listingId: null,
      },
      async () => {
        const result = await actions.respond.mutateAsync({
          id: proposal.id,
          input: { agree: true, sessionId: sessionId.value },
        })
        return {
          message: result.message,
          patch: {
            ...(result.outcome === 'stale' ? { result: 'Caduque' } : {}),
            undo: 'proposal',
            listingId: result.listingId,
          },
        }
      }
    )
  }

  const refuseAsking = ref(false)

  function refuse(): void {
    const item = current.value
    if (!item?.proposal) return
    const counter = counterChoice(
      item.proposal.choice,
      item.proposal.fromStatus
    )
    if (counter === 'discard') {
      refuseAsking.value = true
      return
    }
    sendRefuse(counter, null)
  }

  function sendRefuse(choice: DecisionChoice, reason: string | null): void {
    guarded(() => sendRefuseNow(choice, reason))
  }
  function sendRefuseNow(choice: DecisionChoice, reason: string | null): void {
    const item = current.value
    if (!item?.proposal || busy.value) return
    const proposal = item.proposal
    optimistic(
      item,
      {
        id: item.id,
        title: item.card.title,
        label: refuseLabel(proposal.choice),
        result: 'À trancher ensemble',
        action: 'refuse',
        proposalId: proposal.id,
        undo: null,
        statusBefore: proposal.fromStatus,
        listingId: null,
        toSettle: true,
      },
      async () => {
        const result = await actions.respond.mutateAsync({
          id: proposal.id,
          input: {
            agree: false,
            choice,
            ...(reason ? { reason } : {}),
            sessionId: sessionId.value,
          },
        })
        return { message: result.message, patch: { undo: 'proposal' } }
      }
    )
  }

  function later(): void {
    guarded(laterNow)
  }
  function laterNow(): void {
    const item = current.value
    if (!item) return
    session.push({
      id: item.id,
      title: item.card.title,
      label: 'Plus tard',
      result: 'Plus tard',
      action: 'later',
      proposalId: null,
      undo: 'skip',
      statusBefore: null,
      listingId: null,
    })
    announce.value = `Plus tard. ${progressLine.value}`
  }

  const canUndo = computed(
    () =>
      lastPick.value !== null &&
      !lastPick.value.pending &&
      lastPick.value.undo !== null &&
      !session.snapshot.value?.outcome
  )
  const undoText = computed(() =>
    confirmMode.value
      ? 'Annuler mon dernier choix'
      : `Annuler : ${lastPick.value?.label ?? ''}`
  )

  function undo(): void {
    guarded(undoNow)
  }
  function undoNow(): void {
    const pick = lastPick.value
    if (!pick) return
    void run(async () => {
      if (pick.undo === 'proposal' && pick.proposalId) {
        await actions.undo.mutateAsync(pick.proposalId)
      } else if (pick.undo === 'listing' && pick.statusBefore) {
        await api.listings.setStatus(pick.id, {
          status: pick.statusBefore,
          reason: null,
        })
      } else if (pick.undo === 'merge' && pick.mergeIds) {
        await resolution.undoMerges(pick.mergeIds)
      }
      giveBack(pick.id)
      session.pop()
      announce.value = `Annulé. ${progressLine.value}`
    })
  }

  const progressLine = computed(() =>
    progressText(
      confirmMode.value ? null : stage.value,
      Math.min(position.value + 1, total.value),
      total.value
    )
  )
  const progressTitle = computed(() => {
    if (confirmMode.value) {
      const author =
        current.value?.proposal?.author?.displayName ??
        others.value[0]?.displayName ??
        ''
      return `Propositions de ${author} · ${Math.min(position.value + 1, total.value)} sur ${total.value}`
    }
    return progressLine.value
  })
  const percent = computed(() =>
    total.value ? Math.round((position.value / total.value) * 100) : 100
  )

  const proposals = computed(() =>
    picks.value.filter(p => p.action !== 'skip' && p.proposalId !== null)
  )
  const hasProposals = computed(() => proposals.value.length > 0)
  const count = (action: TriagePick['action']): number =>
    picks.value.filter(p => p.action === action).length
  const totals = computed(() => [
    {
      n: count('keep') + count('to_visit'),
      label: stageWord.value.toLowerCase(),
    },
    {
      n: count('discard'),
      label: count('discard') > 1 ? 'écartées' : 'écartée',
    },
    { n: count('skip'), label: count('skip') > 1 ? 'passées' : 'passée' },
    // Lot 27 : seulement s'il y en a (la grille reste à trois sinon).
    ...(count('seen') > 0
      ? [
          {
            n: count('seen'),
            label: count('seen') > 1 ? 'déjà vues' : 'déjà vue',
          },
        ]
      : []),
  ])
  const hasClash = computed(() => picks.value.some(p => p.toSettle))
  const finishedLabel = computed(() => finishLabel(others.value))

  const outcome = computed(() => session.snapshot.value?.outcome ?? null)
  const outcomeText = computed(
    () => session.snapshot.value?.outcomeText ?? null
  )

  function finishAndNotify(): void {
    void run(async () => {
      await settled()
      const result = await actions.finishSession.mutateAsync(sessionId.value)
      session.setOutcome('sent', result.message)
      announce.value = result.message
    })
  }

  function decideNow(): void {
    void run(async () => {
      await settled()
      const result = await actions.decideSessionNow.mutateAsync(sessionId.value)
      session.setOutcome('solo', result.message)
      announce.value = result.message
    })
  }

  // Confirmer : à la fin, le retour part tout seul (une notification).
  watch(finished, done => {
    if (done && confirmMode.value && picks.value.length > 0) {
      void actions.finishSession.mutateAsync(sessionId.value)
    }
  })

  function backTarget(): { name: string; query?: Record<string, string> } {
    return confirmMode.value
      ? { name: 'listings' }
      : { name: 'listings', query: { etape: stage.value } }
  }

  /** Quitter : s'il y a des propositions, l'autre est prévenu une fois. */
  function quit(): void {
    guarded(quitNow)
  }
  function quitNow(): void {
    void run(async () => {
      await settled()
      if (hasProposals.value && !outcome.value) {
        await actions.finishSession.mutateAsync(sessionId.value)
      } else {
        actions.refreshAll()
      }
      forgetTriage(scope, sessionId.value)
      await router.push(backTarget())
    })
  }

  /**
   * Les raccourcis (affichés sous les boutons) ; jamais pendant une saisie, ni
   * quand un panneau, la photo en plein écran ou une question est ouvert.
   */
  function onKey(event: KeyboardEvent): void {
    if (event.defaultPrevented) return
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const target = event.target as HTMLElement | null
    if (
      target instanceof HTMLElement &&
      (target.matches('input, textarea, select, [role="menuitem"]') ||
        target.isContentEditable ||
        // Les flèches déplacent la carte quand elle a le focus.
        target.closest('.maplibregl-map'))
    ) {
      return
    }
    if (!current.value || busy.value) return
    // Lot 27 : la recherche « Déjà vue » est ouverte, ses touches sont à elle.
    if (seenOpen.value || photoOpen.value || leave.pending) return
    const key = event.key.toLowerCase()
    const run = shortcutOf(key)
    if (!run) return
    event.preventDefault()
    run()
  }

  function shortcutOf(key: string): (() => void) | null {
    if (key === 'arrowleft') return () => gallery.value?.[0]?.go(-1)
    if (key === 'arrowright') return () => gallery.value?.[0]?.go(1)
    if (key === 'f') return () => gallery.value?.[0]?.open()
    if (key === 'o') return openPortal
    if (asking.value || refuseAsking.value) {
      const reason = DISCARD_QUICK_REASONS[Number(key) - 1]
      if (reason) {
        return () =>
          asking.value
            ? decide('discard', reason)
            : sendRefuse('discard', reason)
      }
      return key === 'escape'
        ? () => {
            asking.value = false
            refuseAsking.value = false
          }
        : null
    }
    if (key === 'c') return () => facts.value?.[0]?.openMissing()
    if (key === 'u') return canUndo.value ? undo : null
    if (confirmMode.value) return null
    if (key === 'e') return () => (asking.value = true)
    if (key === 'p') return skip
    if (key === 'a') return () => decide(primaryChoice(stage.value))
    if (key === 'd') return openSeen
    return null
  }
  onMounted(() => window.addEventListener('keydown', onKey))
  onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

  const currentCard = computed(() => current.value?.card ?? null)
  const hasPoints = computed(() => {
    const card = currentCard.value
    return (
      card !== null &&
      (card.fit !== null ||
        [card.why, card.good, card.watch, card.warnings].some(l => l.length))
    )
  })

  // Une nouvelle carte se lit depuis le haut ; l'ancienne était peut-être lue jusqu'en bas.
  watch(
    () => currentCard.value?.id,
    (id, before) => {
      if (id && before) window.scrollTo?.({ top: 0 })
    }
  )

  /**
   * Le doublon tranché sur la carte, avec les règles et les appels de
   * « Doublons à confirmer » (lot 36). La carte absorbée est une carte triée ;
   * gardée, elle reste à trier, complétée. « Annuler », dans le message comme
   * dans la barre, rend la carte tout de suite.
   */
  const resolution = useDuplicateResolution({ onUndo: afterUndo })

  /** Une fusion défaite, ou une question reposée. */
  function afterUndo(listingIds: string[]): void {
    for (const id of listingIds) {
      if (session.takeBack(id)) giveBack(id)
      else if (id === current.value?.id) void details.reload(id)
    }
  }
  /** La carte est de nouveau dans la file, même sortie de la liste relue. */
  function giveBack(id: string): void {
    const card = shown.get(id)
    if (card) restored.value = new Map(restored.value).set(id, card)
  }

  async function mergeWith(
    using: typeof resolution,
    group: DuplicateGroup,
    request: MergeRequest
  ): Promise<boolean> {
    const before = current.value
    if (!before) return false
    const id = before.listing.listing.id
    // La carte et la suivante, peut-être du même groupe, se complètent
    // d'avance : attendre et prendre leur date évite un faux conflit.
    await Promise.all(group.sides.map(side => details.settled(side.id)))
    const sides = group.sides.map(side => ({
      ...side,
      updatedAt: details.freshDate(side.id, side.updatedAt),
    }))
    const merged = await using.merge({ sides }, request)
    if (!merged) return false
    if (request.absorbedIds.includes(id)) {
      const label = alreadySeenLabel(
        sides.find(side => side.id === request.keepId)?.title ?? ''
      )
      session.push({
        id: before.id,
        title: before.card.title,
        label,
        result: 'Fusionnée avec la fiche déjà suivie',
        action: 'seen',
        proposalId: null,
        undo: 'merge',
        mergeIds: merged.merges.map(merge => merge.id),
        statusBefore: null,
        listingId: request.keepId,
      })
      announce.value = `${label}. ${progressLine.value}`
    } else if (request.keepId === id) details.keep(merged.listing)
    else await details.reload(id)
    return true
  }

  function mergeDuplicate(group: DuplicateGroup, request: MergeRequest): void {
    guarded(() => {
      if (!busy.value) void mergeWith(resolution, group, request)
    })
  }

  /** « Deux biens différents » : la question ne revient plus, la carte reste. */
  async function distinct(request: DistinctRequest): Promise<void> {
    const item = current.value?.listing
    if (!item || busy.value) return
    if (!(await resolution.distinct(request))) return
    const apart = (otherId: string): boolean =>
      request.pairs.some(
        ({ listingId, otherId: other }) =>
          [listingId, other].includes(item.listing.id) &&
          [listingId, other].includes(otherId)
      )
    const now = details.latest(item)
    details.keep({
      ...now,
      duplicateQuestions: now.duplicateQuestions.filter(
        question => !apart(question.otherId)
      ),
    })
  }

  // --- Lot 27 : « Déjà vue » ------------------------------------------------

  const client = useQueryClient()
  const seenOpen = ref(false)
  const SEEN_FAILED = 'L’annonce n’a pas pu être rattachée.'
  const seenAction = useAction(SEEN_FAILED)
  const seenResolution = useDuplicateResolution({
    onUndo: afterUndo,
    mergeFallback: SEEN_FAILED,
  })
  const seenError = computed(
    () => seenAction.error.value ?? seenResolution.error.value
  )
  /** Ce qu'on compare aux autres annonces : celle de la carte. */
  const seenTarget = computed(() =>
    current.value ? { listingId: current.value.listing.listing.id } : {}
  )

  function openSeen(): void {
    guarded(openSeenNow)
  }
  function openSeenNow(): void {
    if (!current.value || confirmMode.value) return
    asking.value = false
    seenAction.clear()
    seenResolution.clear()
    seenOpen.value = true
  }

  /** L'annonce retrouvée est la même : la règle commune dit laquelle est gardée. */
  async function alreadySeen(found: SimilarListing): Promise<void> {
    const id = current.value?.listing.listing.id
    if (!id || seenAction.pending.value) return
    seenResolution.clear()
    const done = await seenAction.run(async () => {
      const ids = [id, found.listingId]
      const group = await client.fetchQuery({
        queryKey: duplicateKeys.compare(ids),
        queryFn: () => api.duplicates.compare(ids),
      })
      return mergeWith(seenResolution, group, {
        ...defaultMergeRequest(group),
        // Un choix explicite l'emporte sur un ancien « deux biens différents ».
        absorbedIds: ids.filter(other => other !== group.suggestedKeepId),
      })
    })
    if (done) seenOpen.value = false
  }
</script>

<template>
  <div class="flex min-h-screen flex-col bg-bg text-fg">
    <header class="border-b border-line bg-surface">
      <div
        class="mx-auto flex w-full max-w-[1600px] flex-col gap-1.5 px-4 pt-2 pb-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4 sm:gap-y-2 sm:px-5 sm:py-2.5"
      >
        <div class="flex items-center justify-between gap-2 sm:contents">
          <UiButton
            variant="ghost"
            icon="arrow-left"
            class="-ml-2 text-accent"
            data-testid="triage-quit"
            :disabled="busy"
            @click="quit"
          >
            {{ confirmMode ? 'Quitter' : 'Quitter le tri' }}
          </UiButton>
          <strong class="sm:hidden" data-testid="progress-mobile">
            {{ Math.min(position + 1, total) }} sur {{ total }}
          </strong>
          <UiButton
            v-if="canUndo"
            icon="undo"
            class="sm:order-last"
            :aria-label="undoText"
            :disabled="busy"
            data-testid="triage-undo"
            @click="undo"
          >
            <span class="sm:hidden">Annuler</span>
            <span class="hidden sm:inline">{{ undoText }}</span>
          </UiButton>
        </div>
        <div class="flex min-w-0 flex-col gap-1.5 sm:flex-[1_1_280px]">
          <strong class="hidden sm:block" data-testid="progress">{{
            progressTitle
          }}</strong>
          <div
            role="progressbar"
            aria-label="Avancement du tri"
            :aria-valuemin="0"
            :aria-valuemax="total"
            :aria-valuenow="position"
            class="h-1.5 overflow-hidden rounded-full bg-surface-2 sm:h-2"
          >
            <div class="h-full bg-accent" :style="{ width: `${percent}%` }" />
          </div>
        </div>
      </div>
    </header>

    <div
      id="triage-main"
      class="mx-auto flex w-full max-w-[1600px] min-w-0 flex-1 flex-col gap-3 px-4 py-3.5 pb-32 sm:px-5 lg:pb-36"
    >
      <p class="sr-only" aria-live="polite" data-testid="triage-live">
        {{ announce }}
      </p>
      <QueryState
        :query="activeQuery"
        :pending="!loaded"
        :empty="loaded && total === 0"
        skeleton="cards"
        :skeleton-count="1"
        loading-label="ce qu’il y a à trier"
        error-fallback="Impossible de lire ce qu’il y a à trier."
        data-testid="triage-state"
      >
        <template #empty>
          <UiCard>
            <h1 class="font-semibold" data-testid="triage-empty">
              {{ confirmMode ? 'Rien à confirmer.' : 'Rien à trier ici.' }}
            </h1>
            <p class="mt-1 text-sm text-muted">
              {{
                confirmMode
                  ? 'Les propositions des autres membres arriveront ici.'
                  : 'Les nouvelles annonces de cette étape arriveront ici.'
              }}
            </p>
            <UiButton class="mt-3" data-action="empty-back" @click="quit"
              >Retour aux annonces</UiButton
            >
          </UiCard>
        </template>
        <template v-if="!finished && currentCard">
          <p
            v-if="resumedText"
            class="text-sm text-muted"
            role="status"
            data-testid="triage-resumed"
          >
            {{ resumedText }}
          </p>
          <p
            v-else-if="!confirmMode && agreement"
            class="text-sm text-muted"
            data-testid="triage-intro"
          >
            {{ sessionIntro(others) }}
          </p>

          <article
            v-if="current"
            :data-card="currentCard.id"
            :aria-label="currentCard.title"
            data-testid="triage-card"
          >
            <div
              v-if="current.proposal"
              class="mb-3 flex flex-col gap-0.5 rounded-xl px-3.5 py-3"
              :class="
                current.proposal.choice === 'discard'
                  ? 'bg-bad-soft text-bad'
                  : 'bg-accent-soft text-accent'
              "
              data-testid="confirm-banner"
            >
              <strong class="text-base">{{
                current.proposal.choice === 'discard'
                  ? `${current.proposal.author?.displayName ?? 'Un membre'} propose de l’écarter`
                  : `${current.proposal.author?.displayName ?? 'Un membre'} propose : ${current.proposal.choiceLabel}`
              }}</strong>
              <span>{{
                current.proposal.reason
                  ? current.proposal.choice === 'discard'
                    ? `Raison : ${current.proposal.reason}.`
                    : `« ${current.proposal.reason} »`
                  : 'Aucune raison donnée.'
              }}</span>
            </div>

            <!-- Lot 37 : une colonne au téléphone, dans l'ordre où l'on décide ; deux sur ordinateur. -->
            <div
              class="grid items-start gap-3 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-5"
            >
              <div
                v-for="(sections, column) in columns"
                :key="column"
                class="grid min-w-0 gap-3 lg:gap-4"
              >
                <template v-for="section in sections" :key="section">
                  <template v-if="section === 'photos'">
                    <PortalPhotos
                      v-if="current.listing.listing.portalPhotos.length"
                      ref="gallery"
                      v-model:fullscreen="photoOpen"
                      :photos="current.listing.listing.portalPhotos"
                      large
                    />
                    <p
                      v-else
                      class="flex min-h-24 items-center justify-center rounded-xl bg-surface-2 p-4 text-center text-sm text-muted lg:min-h-64"
                      data-testid="triage-no-photo"
                    >
                      {{
                        missingPhotosText(current.listing.listing) ??
                        'Photos non relevées.'
                      }}
                    </p>
                  </template>

                  <UiCard v-else-if="section === 'identity'" class="grid gap-3">
                    <div class="grid gap-1.5">
                      <h1
                        class="font-display text-2xl leading-tight font-bold break-words"
                      >
                        {{ currentCard.title }}
                      </h1>
                      <div
                        class="flex flex-wrap gap-x-3.5 gap-y-1 text-sm text-muted"
                      >
                        <span v-if="currentCard.where">{{
                          currentCard.where
                        }}</span>
                        <span>{{ currentCard.size }}</span>
                        <span>{{ currentCard.rooms }}</span>
                        <span v-if="!confirmMode">{{
                          currentCard.source
                        }}</span>
                      </div>
                      <!-- Lot 25 : les trois jugements étiquetés, puis le DPE. -->
                      <div class="flex flex-wrap items-center gap-1.5">
                        <JudgementPills :judgements="currentCard.judgements" />
                        <UiBadge>{{ currentCard.dpe }}</UiBadge>
                      </div>
                    </div>
                    <dl
                      class="grid grid-cols-2 gap-2 xl:grid-cols-4"
                      data-testid="triage-figures"
                    >
                      <div
                        v-for="figure in currentCard.figures"
                        :key="figure.label"
                        class="rounded-xl bg-bg px-3 py-2.5"
                      >
                        <dt class="text-xs text-muted">{{ figure.label }}</dt>
                        <dd>
                          <strong
                            class="block font-display text-xl whitespace-nowrap"
                            >{{ figure.value }}</strong
                          >
                          <span class="block min-h-4 text-xs text-muted">{{
                            figure.note
                          }}</span>
                        </dd>
                      </div>
                    </dl>
                    <TriageSources
                      :item="current.listing"
                      @open="onPortalOpened"
                    />
                    <div class="flex flex-wrap gap-x-4">
                      <UiButton
                        variant="link"
                        :to="{
                          name: 'listing',
                          params: { id: current.listing.listing.id },
                        }"
                        >Ouvrir la fiche</UiButton
                      >
                      <UiButton
                        v-if="!confirmMode && !desktop"
                        variant="link"
                        :disabled="busy"
                        data-action="already-seen"
                        @click="openSeen"
                        >Déjà vue ? La retrouver</UiButton
                      >
                    </div>
                  </UiCard>

                  <TriageDuplicate
                    v-else-if="section === 'duplicate' && !confirmMode"
                    :item="current.listing"
                    :busy="busy"
                    :error="resolution.error.value"
                    @merge="mergeDuplicate"
                    @distinct="distinct"
                  />

                  <UiCard
                    v-else-if="section === 'points' && hasPoints"
                    class="grid gap-3"
                    aria-label="Ce qu’il faut en savoir"
                    data-testid="triage-points"
                  >
                    <section
                      v-if="currentCard.why.length"
                      data-testid="triage-why"
                    >
                      <h2 class="text-base font-semibold">
                        {{ currentCard.whyTitle }}
                      </h2>
                      <p
                        v-for="why in currentCard.why"
                        :key="why"
                        class="leading-normal"
                      >
                        {{ why }}
                      </p>
                    </section>
                    <section v-if="currentCard.fit" data-testid="triage-fit">
                      <h2 class="text-base font-semibold">Ta recherche</h2>
                      <p class="leading-normal">{{ currentCard.fit }}</p>
                    </section>
                    <div
                      v-if="currentCard.good.length || currentCard.watch.length"
                      class="grid gap-3"
                      :class="
                        currentCard.good.length && currentCard.watch.length
                          ? 'sm:grid-cols-2'
                          : ''
                      "
                    >
                      <section
                        v-if="currentCard.good.length"
                        data-testid="triage-good"
                      >
                        <h2 class="text-base font-semibold text-good">
                          Ce qui plaît
                        </h2>
                        <ul class="ml-4.5 list-disc leading-normal">
                          <li v-for="text in currentCard.good" :key="text">
                            {{ text }}
                          </li>
                        </ul>
                      </section>
                      <section
                        v-if="currentCard.watch.length"
                        data-testid="triage-watch"
                      >
                        <h2 class="text-base font-semibold text-warn">
                          À surveiller
                        </h2>
                        <ul class="ml-4.5 list-disc leading-normal">
                          <li v-for="text in currentCard.watch" :key="text">
                            {{ text }}
                          </li>
                        </ul>
                      </section>
                    </div>
                    <section
                      v-if="currentCard.warnings.length"
                      data-testid="triage-warnings"
                    >
                      <h2 class="text-base font-semibold">
                        À vérifier dans la lecture
                      </h2>
                      <ul class="ml-4.5 list-disc leading-normal">
                        <li v-for="text in currentCard.warnings" :key="text">
                          {{ text }}
                        </li>
                      </ul>
                    </section>
                  </UiCard>

                  <TriageFacts
                    v-else-if="section === 'facts'"
                    ref="facts"
                    :item="current.listing"
                    :save="saveFacts"
                    :reload="reloadCurrent"
                    :ask="askAgency"
                  />

                  <UiCard
                    v-else-if="section === 'description'"
                    title="Description de l’annonce"
                    data-testid="triage-description"
                  >
                    <p
                      v-if="currentCard.description"
                      class="max-w-[75ch] leading-normal break-words whitespace-pre-line"
                    >
                      {{ currentCard.description }}
                    </p>
                    <p v-else class="text-warn">non indiquée</p>
                  </UiCard>

                  <TriageArea
                    v-else-if="section === 'area'"
                    :item="current.listing"
                    :ready="details.ready.value.has(current.listing.listing.id)"
                  />
                </template>
              </div>
            </div>

            <!-- Toujours là : collées en bas, au-dessus de la barre de navigation s'il y en a une. -->
            <div
              ref="actionBar"
              class="fixed inset-x-0 bottom-[var(--bottom-nav,0px)] z-10 border-t border-line bg-surface px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5"
              data-testid="triage-actions"
            >
              <div class="mx-auto flex w-full max-w-[1600px] flex-col gap-2">
                <!-- Lot 22 : l'échec d'un choix se dit au-dessus des boutons. -->
                <UiAlert v-if="shownError" data-testid="triage-failure">
                  {{ shownError }}
                </UiAlert>
                <template v-if="confirmMode && current?.proposal">
                  <DiscardReasons
                    v-if="refuseAsking"
                    :busy="busy"
                    numbered
                    @pick="reason => sendRefuse('discard', reason)"
                    @cancel="refuseAsking = false"
                  />
                  <div
                    v-else
                    class="grid grid-cols-[1fr_0.8fr_1.2fr] gap-2 sm:grid-cols-[repeat(auto-fit,minmax(160px,1fr))] sm:gap-2.5"
                  >
                    <UiButton
                      class="min-h-15! rounded-[14px]! font-semibold sm:min-h-14! sm:rounded-xl! sm:text-base border-[1.5px] border-ai! text-ai"
                      :disabled="busy"
                      data-action="refuse"
                      @click="refuse"
                    >
                      {{ refuseLabel(current.proposal.choice) }}
                    </UiButton>
                    <UiButton
                      class="min-h-15! rounded-[14px]! font-semibold sm:min-h-14! sm:rounded-xl! sm:text-base border-[1.5px]"
                      :disabled="busy"
                      data-action="later"
                      @click="later"
                    >
                      Plus tard
                    </UiButton>
                    <UiButton
                      variant="primary"
                      class="min-h-15! rounded-[14px]! font-semibold sm:min-h-14! sm:rounded-xl! sm:text-base"
                      :disabled="busy"
                      data-action="agree"
                      @click="agree"
                    >
                      {{
                        agreeLabel(
                          current.proposal.choice,
                          current.proposal.fromStatus
                        )
                      }}
                    </UiButton>
                  </div>
                  <p
                    v-if="!refuseAsking"
                    class="hidden text-xs text-muted sm:block"
                  >
                    D’accord : l’annonce change d’étape tout de suite. Sinon,
                    elle part dans « À trancher ensemble ».
                  </p>
                </template>
                <template v-else>
                  <DiscardReasons
                    v-if="asking"
                    :busy="busy"
                    numbered
                    @pick="reason => decide('discard', reason)"
                    @cancel="asking = false"
                  />
                  <div
                    v-else
                    class="grid grid-cols-[1fr_0.8fr_1.2fr] gap-2 sm:grid-cols-[repeat(auto-fit,minmax(160px,1fr))] sm:gap-2.5"
                  >
                    <UiButton
                      variant="danger-soft"
                      class="min-h-15! rounded-[14px]! font-semibold sm:min-h-14! sm:rounded-xl! sm:text-base border-[1.5px] border-bad!"
                      :disabled="busy"
                      data-action="discard"
                      @click="asking = true"
                    >
                      Écarter
                      <span class="hidden text-xs font-normal lg:inline"
                        >touche E</span
                      >
                    </UiButton>
                    <UiButton
                      class="min-h-15! rounded-[14px]! font-semibold sm:min-h-14! sm:rounded-xl! sm:text-base border-[1.5px]"
                      :disabled="busy"
                      data-action="skip"
                      @click="skip"
                    >
                      Passer
                      <span class="hidden text-xs font-normal lg:inline"
                        >touche P</span
                      >
                    </UiButton>
                    <UiButton
                      variant="primary"
                      class="min-h-15! rounded-[14px]! font-semibold sm:min-h-14! sm:rounded-xl! sm:text-base"
                      :disabled="busy"
                      data-action="keep"
                      @click="decide(primaryChoice(stage))"
                    >
                      {{ primaryLabel(stage) }}
                      <span class="hidden text-xs font-normal lg:inline"
                        >touche A</span
                      >
                    </UiButton>
                  </div>
                  <div
                    v-if="!asking && desktop"
                    class="flex flex-wrap items-center justify-between gap-x-4"
                  >
                    <p
                      class="text-xs text-muted"
                      data-testid="triage-shortcuts"
                    >
                      <span class="sr-only">Raccourcis clavier :</span>
                      <span
                        v-for="shortcut in TRIAGE_SHORTCUTS"
                        :key="shortcut.keys"
                        class="mr-3 inline-block"
                        ><kbd
                          class="rounded border border-line bg-surface-2 px-1 font-sans font-semibold text-fg"
                          >{{ shortcut.keys }}</kbd
                        >
                        {{ shortcut.label }}</span
                      >
                    </p>
                    <!-- Lot 27 : on l'a déjà vue ? La retrouver et la rattacher. -->
                    <UiButton
                      variant="ghost"
                      icon="search"
                      class="text-accent"
                      :disabled="busy"
                      data-action="already-seen"
                      @click="openSeen"
                    >
                      Déjà vue ? La retrouver
                    </UiButton>
                  </div>
                </template>
              </div>
            </div>
          </article>
        </template>

        <article
          v-else-if="finished"
          class="flex flex-col gap-3.5 rounded-2xl border border-line bg-surface p-4 sm:gap-4 sm:p-6"
          data-testid="triage-summary"
        >
          <h1 class="font-display text-2xl font-bold sm:text-3xl">
            {{ confirmMode ? 'C’est fait' : 'Ton tri est fini' }}
          </h1>
          <div
            v-if="!confirmMode"
            class="grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-2.5"
            data-testid="summary-totals"
          >
            <div
              v-for="line in totals"
              :key="line.label"
              class="rounded-xl bg-bg px-3.5 py-3"
            >
              <strong class="font-display text-3xl">{{ line.n }}</strong>
              {{ line.label }}
            </div>
          </div>
          <ul class="m-0 list-none p-0" data-testid="summary-list">
            <li
              v-for="pick in picks"
              :key="pick.id"
              class="flex flex-wrap justify-between gap-x-4 gap-y-1 border-t border-line py-2.5"
            >
              <span class="font-medium">{{ pick.title }}</span>
              <span class="text-muted">{{
                confirmMode ? pick.result : pick.label
              }}</span>
            </li>
          </ul>

          <div
            v-if="!confirmMode && hasProposals && !outcome"
            class="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center"
          >
            <UiButton
              variant="primary"
              class="min-h-12!"
              :loading="busy"
              data-action="finish"
              @click="finishAndNotify"
            >
              {{ finishedLabel }}
            </UiButton>
            <UiButton
              class="min-h-12!"
              :disabled="busy"
              data-action="decide-now"
              @click="decideNow"
            >
              Décider sans attendre
            </UiButton>
            <span class="text-sm text-muted">
              « Décider sans attendre » applique tes choix tout de suite et
              l’inscrit au journal.
            </span>
          </div>
          <div
            v-if="outcome"
            class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 rounded-xl bg-accent-soft px-3.5 py-3 text-accent"
            data-testid="triage-outcome"
          >
            <span>{{ outcomeText }}</span>
            <UiButton variant="link" class="font-semibold" @click="quit">
              Retour aux annonces
            </UiButton>
          </div>
          <div
            v-else-if="confirmMode || !hasProposals"
            class="flex flex-wrap gap-2"
          >
            <UiButton
              v-if="hasClash"
              :to="{ name: 'settle' }"
              variant="primary"
              data-action="go-settle"
              >Voir ce qui reste à trancher</UiButton
            >
            <UiButton data-action="back" @click="quit">
              Retour aux annonces
            </UiButton>
          </div>
          <UiAlert v-if="shownError">{{ shownError }}</UiAlert>
        </article>
      </QueryState>
    </div>

    <!-- Lot 27 : « Déjà vue » : les annonces suivies, par ressemblance. -->
    <SidePanel
      v-if="seenOpen && currentCard"
      title="Déjà vue ?"
      @close="seenOpen = false"
    >
      <div class="grid gap-3" data-testid="already-seen-panel">
        <p class="text-sm text-muted">
          Retrouve « {{ currentCard.title }} » parmi les annonces déjà suivies,
          écartées comprises. Les deux fiches n’en feront plus qu’une : celle
          que tu choisis est gardée (sauf si celle-ci est plus avancée), et la
          fusion s’annule.
        </p>
        <UiAlert v-if="seenError" data-testid="already-seen-error">
          {{ seenError }}
        </UiAlert>
        <SimilarListingPicker
          :target="seenTarget"
          :busy="seenAction.pending.value"
          action-label="C’est la même : fusionner"
          @pick="alreadySeen"
        />
      </div>
    </SidePanel>
  </div>
</template>
