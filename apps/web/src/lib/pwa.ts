import type { RegisterSWOptions } from 'virtual:pwa-register'
import type { Router } from 'vue-router'

/**
 * Le service worker de l'application (vite-plugin-pwa, `autoUpdate`) :
 * après un déploiement, la nouvelle version s'installe et prend la main
 * aussitôt (`skipWaiting` et `clientsClaim` de vite.config.ts, vérifiés sur
 * le worker construit par scripts/check-build.mjs), mais la page déjà ouverte garde
 * l'ancienne coquille précachée. On la recharge une fois quand le nouveau
 * worker est actif (`onNeedReload`), jamais deux fois de suite : un second
 * signal dans les `RELOAD_GUARD_MS` qui suivent un rechargement est ignoré
 * (pas de boucle si le navigateur rejoue l'événement). Les mises à jour sont
 * aussi cherchées toutes les heures quand l'application reste ouverte.
 *
 * Lot 22 : le rechargement passe par la garde des modifications. Si une
 * saisie est en cours (`canReload` faux), il attend : `onDeferred` reçoit
 * de quoi recharger quand le membre le choisit (« Mettre à jour », après la
 * confirmation de la garde). Pendant cette attente, les pages pas encore
 * chargées de l'ancienne version n'existent plus : en ouvrir une charge la
 * nouvelle version (`installStalePageFallback`).
 */

/** La clé (stockage de session) du dernier rechargement dû à une mise à jour. */
export const RELOAD_GUARD_KEY = 'apart-localizer-sw-reloaded-at'
/** Pas de second rechargement automatique avant ce délai, en millisecondes. */
export const RELOAD_GUARD_MS = 30_000
/** Intervalle de recherche d'une nouvelle version, en millisecondes. */
export const UPDATE_CHECK_MS = 60 * 60 * 1000

export interface PwaDeps {
  register: (options: RegisterSWOptions) => unknown
  /** Le stockage de session ; null s'il est inaccessible. */
  storage: Pick<Storage, 'getItem' | 'setItem'> | null
  reload: () => void
  now: () => number
  setInterval: (callback: () => void, ms: number) => unknown
  /** Lot 22 : faux tant qu'une saisie est en cours (garde des modifications). */
  canReload?: () => boolean
  /** Lot 22 : le rechargement attend ; `reload` le fera à la demande. */
  onDeferred?: (reload: () => void) => void
}

/** Vrai si la page peut se recharger maintenant ; note l'instant du rechargement. */
export function shouldReload(
  storage: PwaDeps['storage'],
  now: number
): boolean {
  try {
    const last = Number(storage?.getItem(RELOAD_GUARD_KEY) ?? 0)
    if (last > 0 && now - last >= 0 && now - last < RELOAD_GUARD_MS) {
      return false
    }
    storage?.setItem(RELOAD_GUARD_KEY, String(now))
  } catch {
    // Stockage refusé (navigation privée) : rechargement simple, comme le
    // ferait vite-plugin-pwa ; le worker actif ne redemande rien ensuite.
  }
  return true
}

/** Enregistre le service worker et recharge une fois la nouvelle version active. */
export function installServiceWorker(deps: PwaDeps): unknown {
  return deps.register({
    immediate: true,
    onNeedReload: () => {
      if (deps.canReload && !deps.canReload()) {
        deps.onDeferred?.(() => deps.reload())
        return
      }
      if (shouldReload(deps.storage, deps.now())) deps.reload()
    },
    onRegisteredSW: (_url, registration) => {
      if (!registration) return
      deps.setInterval(() => {
        void registration.update().catch(() => undefined)
      }, UPDATE_CHECK_MS)
    },
  })
}

/**
 * Une page de l'ancienne version, demandée alors que la nouvelle a pris la
 * main, ne se charge plus : l'ouvrir par un chargement complet. Sans mise à
 * jour en attente, l'erreur reste celle du routeur (réseau coupé, etc.).
 */
export function installStalePageFallback(
  router: Pick<Router, 'onError'>,
  deps: { updatePending: () => boolean; open: (path: string) => void }
): void {
  router.onError((_error, to) => {
    if (deps.updatePending()) deps.open(to.fullPath)
  })
}

/** Le stockage de session du navigateur, s'il est accessible. */
export function sessionStorageOrNull(): Storage | null {
  try {
    return globalThis.sessionStorage ?? null
  } catch {
    return null
  }
}
