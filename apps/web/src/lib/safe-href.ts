/**
 * Lot 38 : l'adresse d'un lien venu d'une page de portail ou d'une agence.
 * Seuls http(s), téléphone, e-mail, ancre et chemin de l'application sont
 * cliquables ; un `javascript:` ou un `data:` (même enregistré avant le
 * contrôle du serveur) rend un lien sans adresse.
 */
export function safeHref(href: string | null | undefined): string | undefined {
  if (!href) return undefined
  if (/^(?:https?:\/\/|tel:|mailto:|#|\/(?!\/))/i.test(href)) return href
  return undefined
}
