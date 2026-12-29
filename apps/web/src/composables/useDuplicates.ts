import { computed, unref } from 'vue'
import type { MaybeRef } from 'vue'
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import type {
  DuplicateGroup,
  ListingMergeGroupInput,
  ListingMergeGroupResult,
  ListingMergesUndoInput,
  DuplicatesDistinctInput,
  DuplicatesReopenInput,
} from '@apart/contracts'
import { api } from '@/lib/api'
import { isConflict } from '@/lib/errors'
import { useAction } from './useAction'
import { listingKeys } from './useListings'

/** Sous `['listings']` : une annonce écrite relit les doublons. */
export const duplicateKeys = {
  groups: ['listings', 'duplicates', 'groups'] as const,
  compareAll: ['listings', 'duplicates', 'compare'] as const,
  compare: (ids: readonly string[]) =>
    ['listings', 'duplicates', 'compare', ids.join(',')] as const,
}

/** Lot 36 : les doublons à confirmer de l'espace, regroupés par bien. */
export function useDuplicateGroups(enabled: MaybeRef<boolean> = true) {
  return useQuery({
    queryKey: duplicateKeys.groups,
    queryFn: () => api.duplicates.groups(),
    enabled: computed(() => unref(enabled)),
  })
}

/** Lot 36 : des annonces choisies à la main, comparées comme un groupe. */
export function useDuplicateCompare(ids: MaybeRef<readonly string[]>) {
  return useQuery({
    queryKey: computed(() => duplicateKeys.compare(unref(ids))),
    queryFn: () => api.duplicates.compare(unref(ids)),
    enabled: computed(() => unref(ids).length >= 2),
  })
}

/** Ce que `DuplicateComparison` demande : fusionner. */
export interface MergeRequest {
  keepId: string
  absorbedIds: string[]
  choices: ListingMergeGroupInput['choices']
}
/** Ce que `DuplicateComparison` demande : ce sont des biens différents. */
export interface DistinctRequest {
  pairs: { listingId: string; otherId: string }[]
}

/**
 * Lot 36 : fusionner un groupe ou dire que ce sont des biens différents,
 * chacun en une requête, avec « Annuler » dans la zone de messages. L'erreur
 * reste dans `error`, à montrer près des boutons ; une fiche modifiée
 * entre-temps relit la comparaison. `onUndo` prévient l'écran que le groupe
 * revient, avec les fiches concernées. `undoMerges` défait des fusions depuis
 * un autre bouton que celui du message (le tri).
 */
export function useDuplicateResolution(
  options: {
    onUndo?: (listingIds: string[]) => void
    mergeFallback?: string
  } = {}
) {
  const client = useQueryClient()
  const action = useAction('La réponse n’a pas été enregistrée.')

  /**
   * `merged` : une fiche vient d'être absorbée ; relire la comparaison à
   * l'écran demanderait une fiche qui ne se compare plus (404). Elle est
   * seulement marquée périmée : « Annuler » la relit.
   */
  function refresh({ merged = false } = {}): void {
    for (const key of ['listings', 'decisions', 'tasks', 'listing-drafts']) {
      void client.invalidateQueries({
        queryKey: [key],
        ...(merged
          ? {
              predicate: ({ queryKey }) =>
                !duplicateKeys.compareAll.every((k, i) => queryKey[i] === k),
            }
          : {}),
      })
    }
    if (merged) {
      void client.invalidateQueries({
        queryKey: duplicateKeys.compareAll,
        refetchType: 'none',
      })
    }
  }
  const merging = useMutation({
    mutationFn: ({
      keepId,
      input,
    }: {
      keepId: string
      input: ListingMergeGroupInput
    }) => api.duplicates.mergeGroup(keepId, input),
    onSuccess: result => {
      client.setQueryData(
        listingKeys.detail(result.listing.listing.id),
        result.listing
      )
      refresh({ merged: true })
    },
  })
  const undoing = useMutation({
    mutationFn: (input: ListingMergesUndoInput) =>
      api.duplicates.undoMerges(input),
    onSuccess: () => refresh(),
  })
  const separating = useMutation({
    mutationFn: (input: DuplicatesDistinctInput) =>
      api.duplicates.distinct(input),
    onSuccess: () => refresh(),
  })
  const reopening = useMutation({
    mutationFn: (input: DuplicatesReopenInput) => api.duplicates.reopen(input),
    onSuccess: () => refresh(),
  })

  const undoMerges = (mergeIds: string[]) => undoing.mutateAsync({ mergeIds })

  function merge(
    group: Pick<DuplicateGroup, 'sides'>,
    request: MergeRequest
  ): Promise<ListingMergeGroupResult | undefined> {
    const involved = [request.keepId, ...request.absorbedIds]
    return action.run(
      async () => {
        try {
          return await merging.mutateAsync({
            keepId: request.keepId,
            input: {
              absorbedIds: request.absorbedIds,
              choices: request.choices,
              expected: Object.fromEntries(
                group.sides
                  .filter(side => involved.includes(side.id))
                  .map(side => [side.id, side.updatedAt])
              ),
            },
          })
        } catch (error) {
          if (isConflict(error)) refresh()
          throw error
        }
      },
      {
        success: result => `${result.summary}.`,
        undo: async result => {
          await undoMerges(result.merges.map(m => m.id))
          options.onUndo?.(involved)
        },
        fallback: options.mergeFallback ?? 'La fusion a échoué.',
      }
    )
  }

  function distinct(request: DistinctRequest) {
    return action.run(() => separating.mutateAsync({ pairs: request.pairs }), {
      success: result => `${result.summary}.`,
      undo: async result => {
        if (result.pairs.length > 0) {
          await reopening.mutateAsync({ pairs: result.pairs })
        }
        options.onUndo?.([
          ...new Set(request.pairs.flatMap(p => [p.listingId, p.otherId])),
        ])
      },
    })
  }

  return { ...action, merge, distinct, undoMerges }
}
