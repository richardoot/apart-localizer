import { computed, ref, watch } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import type { ListingStatus } from '@apart/contracts'
import { TRIAGE_PREFIX } from '@/lib/triage-storage'

/**
 * Lot 21 (ADR 0031) : l'état d'une session de tri, gardé sous son
 * identifiant (qui est dans l'URL) : recharger la page ne perd ni la
 * position, ni les choix, ni le bilan. La file est figée au début de la
 * session ; chaque choix avance d'une carte.
 *
 * Lot 37 (ADR 0055) : gardé dans `localStorage`, avec la dernière session de
 * chaque tri : l'application fermée en plein tri (l'onglet, le téléphone) se
 * rouvre là où elle en était, avec ses propositions à annoncer. Quitter,
 * terminer, se déconnecter ou attendre `TRIAGE_RESUME_DAYS` jours l'oublie.
 */

/** Un choix de la session. */
export interface TriagePick {
  id: string
  title: string
  /** Ce qui s'affiche au bilan et sur « Annuler ». */
  label: string
  /** Le résultat au bilan (« Passée en À visiter », « À trancher ensemble »). */
  result: string
  action:
    | 'keep'
    | 'to_visit'
    | 'discard'
    | 'skip'
    | 'agree'
    | 'refuse'
    | 'later'
    /** Lot 27 : « Déjà vue », fusionnée à une annonce suivie. */
    | 'seen'
  /** La proposition écrite, à retirer si on annule. */
  proposalId: string | null
  /** Comment annuler : retirer la proposition, remettre le statut, défaire une fusion (lot 27), rien. */
  undo: 'proposal' | 'listing' | 'skip' | 'merge' | null
  /** Les fusions faites par « C'est la même » ou « Déjà vue », à annuler. */
  mergeIds?: string[]
  /** Le statut à remettre d'une annonce changée tout de suite. */
  statusBefore: ListingStatus | null
  /** L'annonce du choix (ou celle où elle est fusionnée). */
  listingId: string | null
  /** Le choix a mis l'annonce « À trancher ensemble ». */
  toSettle?: boolean
  /** Lot 24 : affiché tout de suite, la réponse du serveur n'est pas encore là. */
  pending?: boolean
}

export interface TriageSnapshot {
  order: string[]
  picks: TriagePick[]
  /** « Terminer et prévenir » ou « Décider sans attendre » fait. */
  outcome: 'sent' | 'solo' | null
  outcomeText: string | null
  /** Les cartes sorties de la file sans choix : relues À trier, elles reviennent. */
  withdrawn?: string[]
  /** L'ouverture de la session : un vieux tri sans suite s'efface. */
  openedAt?: string
}

const keyOf = (sessionId: string): string => `${TRIAGE_PREFIX}${sessionId}`

/** Au-delà, un tri interrompu ne se reprend plus. */
export const TRIAGE_RESUME_DAYS = 7

/** Le tri interrompu d'un membre à une étape : quelle session, depuis quand. */
interface LastSession {
  sessionId: string
  at: string
}
const lastKeyOf = (scope: string): string => `${TRIAGE_PREFIX}dernier.${scope}`

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}
function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Sans stockage (navigation privée), la session vit tant que la page reste ouverte.
  }
}
function remove(key: string): void {
  try {
    localStorage.removeItem(key)
  } catch {
    // Rien à oublier.
  }
}

/** Lit une session gardée ; illisible ou absente : null. */
export function loadTriage(sessionId: string): TriageSnapshot | null {
  return read<TriageSnapshot>(keyOf(sessionId))
}

/**
 * Il reste des cartes, ou des propositions que personne n'a annoncées (les
 * réponses de « Confirmer », elles, partent d'elles-mêmes à la fin).
 */
function unfinished(snapshot: TriageSnapshot): boolean {
  if (snapshot.outcome || snapshot.picks.length === 0) return false
  return (
    snapshot.picks.length < snapshot.order.length ||
    snapshot.picks.some(
      p =>
        p.proposalId !== null && p.action !== 'agree' && p.action !== 'refuse'
    )
  )
}

/**
 * La session interrompue à reprendre (`scope` : le membre et le tri), ou
 * null. Périmée ou finie, elle est effacée. Une carte demandée (« Trier »
 * d'une ligne) déjà décidée dans cette session en ouvre une neuve.
 */
export function resumableTriage(
  scope: string,
  options: { startAt?: string | null; now?: Date } = {}
): LastSession | null {
  const last = read<LastSession>(lastKeyOf(scope))
  if (!last) return null
  const snapshot = loadTriage(last.sessionId)
  const age = (options.now ?? new Date()).getTime() - Date.parse(last.at)
  if (
    !snapshot ||
    !unfinished(snapshot) ||
    !(age < TRIAGE_RESUME_DAYS * 86_400_000)
  ) {
    forgetTriage(scope)
    return null
  }
  return snapshot.picks.some(p => p.id === options.startAt) ? null : last
}

/** Oublie un tri quitté, terminé ou recommencé : la session en cours et celle à reprendre. */
export function forgetTriage(scope: string, sessionId?: string): void {
  if (sessionId) remove(keyOf(sessionId))
  const last = read<LastSession>(lastKeyOf(scope))
  if (last) remove(keyOf(last.sessionId))
  remove(lastKeyOf(scope))
}

/**
 * Efface les tris ouverts depuis plus de `TRIAGE_RESUME_DAYS` jours : un tri
 * sans aucun choix n'a pas de reprise qui le ferait oublier.
 */
function purgeOldTriages(now: number): void {
  let keys: string[]
  try {
    keys = Object.keys(localStorage)
  } catch {
    return
  }
  for (const key of keys) {
    if (!key.startsWith(keyOf(''))) continue
    const { openedAt } = read<Partial<TriageSnapshot>>(key) ?? {}
    if (
      openedAt &&
      now - Date.parse(openedAt) > TRIAGE_RESUME_DAYS * 86_400_000
    )
      remove(key)
  }
}

function startingWith(ids: readonly string[], id: string | null): string[] {
  return id && ids.includes(id)
    ? [id, ...ids.filter(other => other !== id)]
    : [...ids]
}

/** Une session reprise : ce qui reste, la carte demandée d'abord, puis les nouvelles. */
function resumedSnapshot(
  stored: TriageSnapshot,
  queue: readonly string[],
  startAt: string | null
): TriageSnapshot {
  // Un choix resté sans réponse à la fermeture : la carte revient, sauf si
  // elle a quitté la file (le serveur l'avait bien enregistré).
  const picks = stored.picks.filter(p => !p.pending)
  const decided = new Set(picks.map(p => p.id))
  const known = new Set(stored.order)
  const waiting = new Set(queue)
  return {
    ...stored,
    picks,
    order: [
      ...picks.map(p => p.id),
      ...startingWith(
        [
          ...stored.order.filter(id => !decided.has(id) && waiting.has(id)),
          ...queue.filter(id => !known.has(id)),
        ],
        startAt
      ),
    ],
  }
}

export function useTriageSession<T extends { id: string }>(input: {
  sessionId: Ref<string>
  /** Les cartes disponibles, dans leur ordre ; `queue` = celles à traiter. */
  queue: ComputedRef<T[]>
  byId: ComputedRef<Map<string, T>>
  loaded: ComputedRef<boolean>
  /** La carte par laquelle commencer (bouton « Trier » d'une ligne). */
  startAt?: string | null
  /** Lot 37 : le tri d'un membre, pour le reprendre après fermeture. */
  scope: string
  /** Vrai si la session reprend un tri interrompu : les nouvelles annonces suivent. */
  resumed?: boolean
}) {
  const snapshot = ref<TriageSnapshot | null>(null)

  /** Ouvre la session : celle gardée, ou la file du moment. */
  function ensureSnapshot(): void {
    if (snapshot.value || !input.loaded.value) return
    const stored = loadTriage(input.sessionId.value)
    const ids = input.queue.value.map(item => item.id)
    if (stored) {
      snapshot.value = input.resumed
        ? resumedSnapshot(stored, ids, input.startAt ?? null)
        : stored
      return
    }
    snapshot.value = {
      order: startingWith(ids, input.startAt ?? null),
      picks: [],
      outcome: null,
      outcomeText: null,
      openedAt: new Date().toISOString(),
    }
    purgeOldTriages(Date.now())
  }
  watch(input.loaded, ensureSnapshot, { immediate: true })

  watch(
    snapshot,
    value => {
      if (!value) return
      const key = keyOf(input.sessionId.value)
      // Dès l'ouverture : recharger ou revenir de la fiche (la session est
      // dans l'URL) retrouve la même carte, même si la file a changé.
      write(key, value)
      const last = read<LastSession>(lastKeyOf(input.scope))
      // Sans aucun choix, rien à reprendre à une autre ouverture.
      if (value.picks.length === 0) {
        if (last?.sessionId === input.sessionId.value) {
          remove(lastKeyOf(input.scope))
        }
        return
      }
      if (last && last.sessionId !== input.sessionId.value) {
        remove(keyOf(last.sessionId))
      }
      write(lastKeyOf(input.scope), {
        sessionId: input.sessionId.value,
        at: new Date().toISOString(),
      } satisfies LastSession)
    },
    { deep: true, immediate: true }
  )

  const order = computed(() => snapshot.value?.order ?? [])
  const picks = computed(() => snapshot.value?.picks ?? [])
  const position = computed(() => picks.value.length)
  const total = computed(() => order.value.length)
  const finished = computed(
    () => snapshot.value !== null && position.value >= total.value
  )
  const current = computed<T | null>(() => {
    const id = order.value[position.value]
    return id ? (input.byId.value.get(id) ?? null) : null
  })
  /** Lot 37 : la carte d'après, à préparer d'avance. */
  const next = computed<T | null>(() => {
    const id = order.value[position.value + 1]
    return id ? (input.byId.value.get(id) ?? null) : null
  })
  const lastPick = computed(() => picks.value[picks.value.length - 1] ?? null)

  /**
   * Les cartes qui ne sont plus là (décidées ailleurs, ou fusionnées avec la
   * carte tranchée) sont passées sans bruit, toutes celles qui se suivent d'un
   * coup : la file continue, ou le bilan s'affiche.
   */
  watch(
    [current, () => snapshot.value, input.loaded],
    ([item, snap, loaded]) => {
      if (!loaded || !snap || item || finished.value) return
      const at = snap.picks.length
      const found = snap.order.findIndex(
        (id, index) => index >= at && input.byId.value.has(id)
      )
      const gone = snap.order.splice(
        at,
        (found < 0 ? snap.order.length : found) - at
      )
      snap.withdrawn = [...(snap.withdrawn ?? []), ...gone]
    }
  )

  /** Une carte sortie de la file y revient (fusion annulée) : en dernier. */
  watch([input.queue, () => snapshot.value], ([queue, snap]) => {
    if (!snap?.withdrawn?.length || snap.outcome || !input.loaded.value) return
    const waiting = new Set(queue.map(item => item.id))
    const back = snap.withdrawn.filter(id => waiting.has(id))
    if (back.length === 0) return
    snap.withdrawn = snap.withdrawn.filter(id => !waiting.has(id))
    snap.order.push(...back.filter(id => !snap.order.includes(id)))
  })

  function push(pick: TriagePick): void {
    snapshot.value?.picks.push(pick)
  }

  function pop(): TriagePick | null {
    return snapshot.value?.picks.pop() ?? null
  }

  /** Lot 24 : la réponse du serveur complète un choix affiché d'avance. */
  function patch(id: string, value: Partial<TriagePick>): void {
    const pick = snapshot.value?.picks.find(p => p.id === id && p.pending)
    if (pick) Object.assign(pick, value, { pending: false })
  }

  /**
   * Lot 24 : le serveur a refusé un choix affiché d'avance. Le choix sort du
   * bilan et la carte revient tout de suite, à la place de la carte
   * courante (celle-ci passe juste après) : rien n'est perdu ni décalé.
   */
  function rollback(id: string): TriagePick | null {
    const snap = snapshot.value
    if (!snap) return null
    const index = snap.picks.findIndex(p => p.id === id && p.pending)
    if (index < 0) return null
    const [pick] = snap.picks.splice(index, 1)
    const at = snap.order.indexOf(id)
    if (at >= 0) snap.order.splice(at, 1)
    snap.order.splice(snap.picks.length, 0, id)
    return pick ?? null
  }

  /** Un choix défait ailleurs (« Annuler » du message) : sa carte revient. */
  function takeBack(id: string): TriagePick | null {
    const pick = snapshot.value?.picks.find(p => p.id === id && !p.pending)
    if (!pick) return null
    pick.pending = true
    return rollback(id)
  }

  function setOutcome(outcome: 'sent' | 'solo', text: string): void {
    if (!snapshot.value) return
    snapshot.value.outcome = outcome
    snapshot.value.outcomeText = text
  }

  return {
    snapshot,
    order,
    picks,
    position,
    total,
    finished,
    current,
    next,
    lastPick,
    ensureSnapshot,
    push,
    pop,
    patch,
    rollback,
    takeBack,
    setOutcome,
  }
}
