import { computed, onScopeDispose, shallowRef, watch } from 'vue'
import type { Ref } from 'vue'
import { useQueryClient } from '@tanstack/vue-query'
import type {
  EvaluatedListing,
  ListingQuestionField,
  ListingUpdate,
} from '@apart/contracts'
import { externalLookupDue } from '@apart/domain'
import { api } from '@/lib/api'
import { duplicateIds, questionLabel } from '@/lib/triage'
import { duplicateKeys } from './useDuplicates'
import { contextKeys } from './useListingContext'
import { listingKeys } from './useListings'

/**
 * Lot 37 (ADR 0055) : ce que le tri lit et écrit sur la carte affichée, sans
 * recharger la liste des annonces à chaque geste.
 *
 * Une annonce d'avance, jamais plus : l'affichée puis la suivante sont
 * complétées (repère, données ouvertes ; un appel qui n'a lieu qu'une fois
 * par annonce), leur contexte de quartier et la première photo de la suivante
 * sont lus d'avance. Passer dix cartes à toute vitesse n'appelle rien : la
 * carte doit rester affichée `TRIAGE_SETTLE_MS`.
 */
export const TRIAGE_SETTLE_MS = 250
/** Le contexte lu d'avance reste bon le temps de lire la carte d'avant. */
export const TRIAGE_CONTEXT_STALE_MS = 10 * 60_000

/** Ce qui change le quartier, les distances ou les ventes comparables. */
const CONTEXT_KEYS: readonly (keyof ListingUpdate)[] = [
  'location',
  'surface',
  'rooms',
  'price',
  'dpeClass',
  'constructionYear',
]

export function useTriageDetails(input: {
  current: Ref<EvaluatedListing | null>
  next: Ref<EvaluatedListing | null>
}) {
  const client = useQueryClient()
  /** Les fiches relues pendant la session, plus fraîches que la liste. */
  const fresh = shallowRef<ReadonlyMap<string, EvaluatedListing>>(new Map())
  /** Les annonces dont le quartier peut être lu (complétées s'il le fallait). */
  const ready = shallowRef<ReadonlySet<string>>(new Set())
  const completing = new Map<string, Promise<void>>()
  const preloaded = new Set<string>()

  function keep(item: EvaluatedListing): void {
    const id = item.listing.id
    const known = fresh.value.get(id)
    if (known && known.listing.updatedAt > item.listing.updatedAt) return
    fresh.value = new Map(fresh.value).set(id, item)
  }

  /** La version la plus récente d'une annonce de la file. */
  function latest(item: EvaluatedListing): EvaluatedListing {
    const known = fresh.value.get(item.listing.id)
    return known && known.listing.updatedAt >= item.listing.updatedAt
      ? known
      : item
  }

  function complete(item: EvaluatedListing): Promise<void> {
    const { id, status, openDataContext } = item.listing
    if (
      status !== 'to_validate' ||
      !externalLookupDue(openDataContext?.dpe, new Date(), { firstTime: true })
    ) {
      return Promise.resolve()
    }
    const running = completing.get(id)
    if (running) return running
    // Un échec ne bloque pas le tri : la carte se lit sans ces données.
    const task = api.listings.complete(id).then(
      done => {
        keep(done)
        // Compléter change la date de la fiche : une comparaison déjà à
        // l'écran, dont elle fait partie, se relit.
        if (done.listing.updatedAt !== item.listing.updatedAt) {
          void client.invalidateQueries({
            queryKey: duplicateKeys.compareAll,
            predicate: ({ queryKey }) =>
              String(queryKey.at(-1)).split(',').includes(id),
          })
        }
      },
      () => undefined
    )
    completing.set(id, task)
    return task
  }

  async function prepare(item: EvaluatedListing): Promise<void> {
    const { id } = item.listing
    await complete(latest(item))
    if (!ready.value.has(id)) ready.value = new Set(ready.value).add(id)
    const compared = duplicateIds(item)
    await Promise.all([
      client.prefetchQuery({
        queryKey: contextKeys.detail(id),
        queryFn: () => api.listings.context(id),
        staleTime: TRIAGE_CONTEXT_STALE_MS,
      }),
      compared.length > 1
        ? client.prefetchQuery({
            queryKey: duplicateKeys.compare(compared),
            queryFn: () => api.duplicates.compare(compared),
          })
        : undefined,
    ])
  }

  function preloadPhoto(url: string | undefined): void {
    if (!url || preloaded.has(url) || typeof Image === 'undefined') return
    preloaded.add(url)
    const image = new Image()
    image.referrerPolicy = 'no-referrer'
    image.src = url
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  const target = computed(
    () =>
      `${input.current.value?.listing.id ?? ''}|${input.next.value?.listing.id ?? ''}`
  )
  watch(
    target,
    () => {
      clearTimeout(timer)
      const seen = target.value
      timer = setTimeout(() => {
        void (async () => {
          if (input.current.value) await prepare(input.current.value)
          // Le membre est déjà plus loin : la suivante n'est plus celle-là.
          if (target.value !== seen || !input.next.value) return
          preloadPhoto(input.next.value.listing.portalPhotos[0])
          await prepare(input.next.value)
        })()
      }, TRIAGE_SETTLE_MS)
    },
    { immediate: true }
  )
  onScopeDispose(() => clearTimeout(timer))

  /** Une écriture de la session : la fiche en cache, les listes à relire plus tard. */
  function settle(item: EvaluatedListing): void {
    keep(item)
    void client.invalidateQueries({
      queryKey: ['listings'],
      refetchType: 'none',
    })
    client.setQueryData(listingKeys.detail(item.listing.id), item)
    // Le doublon affiché se compare avec ce qu'on vient de saisir.
    void client.invalidateQueries({ queryKey: duplicateKeys.compareAll })
  }

  /** Saisie rapide : la mise à jour part sous garde-fou, les calculs reviennent avec. */
  async function save(
    item: EvaluatedListing,
    patch: ListingUpdate
  ): Promise<void> {
    const { id } = item.listing
    // Compléter change la fiche : attendre évite un faux conflit.
    await settled(id)
    const saved = await api.listings.update(id, {
      ...patch,
      expectedUpdatedAt: latest(item).listing.updatedAt,
    })
    settle(saved)
    if (CONTEXT_KEYS.some(key => key in patch)) {
      void client.invalidateQueries({ queryKey: contextKeys.detail(id) })
    }
  }

  /** Une question à l'agence : une tâche de l'annonce, à envoyer depuis « À faire ». */
  async function ask(
    item: EvaluatedListing,
    field: ListingQuestionField
  ): Promise<void> {
    const task = await api.tasks.create(item.listing.id, {
      label: questionLabel(field),
      field,
    })
    const now = latest(item)
    settle({ ...now, tasks: [...now.tasks, task] })
  }

  /** Attend la fin de l'enrichissement en cours d'une annonce, s'il y en a un. */
  const settled = (id: string): Promise<void> =>
    completing.get(id) ?? Promise.resolve()

  /** La date d'une fiche relue ou complétée pendant la session, si elle est plus récente. */
  const freshDate = (id: string, updatedAt: string): string => {
    const known = fresh.value.get(id)?.listing.updatedAt
    return known && known > updatedAt ? known : updatedAt
  }

  /** Relit une annonce (après un conflit). */
  async function reload(id: string): Promise<void> {
    settle(await api.listings.get(id))
  }

  return { latest, ready, settled, freshDate, keep, save, ask, reload }
}
