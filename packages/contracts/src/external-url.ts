import { z } from 'zod'

/**
 * Une adresse venue de l'extérieur (page de portail, e-mail, saisie) : http
 * ou https seulement. Un lien `javascript:` ou `data:` s'exécuterait au clic.
 * Un seul schéma pour toutes les entrées ; la lecture d'une donnée déjà
 * enregistrée ne passe pas par lui (`withReadableUrl`).
 */
export const EXTERNAL_URL_MAX = 2000

const HTTP_URL = /^https?:\/\//i

export const ExternalUrlSchema = z
  .string()
  .trim()
  .url()
  .max(EXTERNAL_URL_MAX)
  .regex(HTTP_URL, 'Un lien commence par http:// ou https://')

/** Vrai pour une adresse http(s) lisible. */
export function isExternalUrl(value: string): boolean {
  return ExternalUrlSchema.safeParse(value).success
}

/**
 * Une fiche enregistrée avant cette règle, à relire par un schéma d'entrée :
 * un lien qui n'est pas http(s) est vidé, le reste est gardé.
 */
export function withReadableUrl<T>(stored: T): T {
  if (typeof stored !== 'object' || stored === null) return stored
  const { url } = stored as { url?: unknown }
  if (typeof url !== 'string' || isExternalUrl(url)) return stored
  return { ...stored, url: null }
}
