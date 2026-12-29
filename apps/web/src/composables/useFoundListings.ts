import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import type { KeepInCriteriaRequest } from '@apart/contracts'
import { api } from '@/lib/api'

/** Lot 18 : les liens rattachés d'office des derniers jours. */
export const attachedLinksKey = ['listing-drafts', 'attached'] as const

/** Ce qu'une écriture sur les annonces trouvées fait relire. */
function useRefresh(): () => void {
  const client = useQueryClient()
  return () => {
    for (const key of [
      'listing-drafts',
      'listings',
      'explorations',
      // Lot 21 : les compteurs des étapes et « Ce qui t'attend ».
      'decisions',
    ]) {
      void client.invalidateQueries({ queryKey: [key] })
    }
  }
}

/**
 * Lot 34 (ADR 0052) : « Garder celles « dans les critères » » d'une
 * exploration, sans doublon à trancher ; à plusieurs, une proposition chacune.
 */
export function useKeepInCriteria() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: (request: KeepInCriteriaRequest) =>
      api.decisions.keepInCriteria(request),
    onSuccess: refresh,
  })
}

/**
 * Lot 18 : les liens rattachés d'office à une annonce suivie (même agence,
 * même référence), montrés quelques jours dans « À valider », et « Ce
 * n'est pas la même » : le lien est retiré de la fiche (son prix suit les
 * liens restants), l'annonce lue est à valider.
 */
export function useAttachedLinks() {
  const refresh = useRefresh()
  const query = useQuery({
    queryKey: attachedLinksKey,
    queryFn: () => api.attachedLinks.list(),
    staleTime: 60_000,
  })
  const detach = useMutation({
    mutationFn: (id: string) => api.attachedLinks.detach(id),
    onSuccess: refresh,
  })
  return { ...query, detach }
}
