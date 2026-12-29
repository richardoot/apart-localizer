/** Le préfixe de tout ce qu'une session de tri garde sur l'appareil (lot 37). */
export const TRIAGE_PREFIX = 'apart.tri.'

/**
 * Lot 38 : à la déconnexion, oublie les tris de l'appareil (titres, choix) :
 * le compte suivant ne doit ni les voir ni les reprendre.
 */
export function forgetAllTriage(): void {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(TRIAGE_PREFIX)) localStorage.removeItem(key)
    }
  } catch {
    // Sans stockage, rien à oublier.
  }
}
