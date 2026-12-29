/**
 * Lot 38 (ADR 0056) : tout texte qui n'est pas écrit par l'application
 * (titre, agence, adresse, note, page de portail) avant de l'afficher dans la
 * partie lisible d'une réponse du connecteur ou dans une étape. Un titre ne
 * doit pouvoir ni ouvrir une ligne, ni imiter « PROCHAINE ÉTAPE » ou un appel
 * d'outil, ni fermer la balise des données. Le texte exact reste dans les
 * données en JSON. Pur.
 */

export const EXTERNAL_TEXT_MAX = 500
/** Une phrase composée par l'application peut réunir plusieurs textes. */
const COMPOSED_TEXT_MAX = 2000

/** Contrôles, sauts de ligne et de paragraphe, caractères invisibles ou de sens. */
const BREAKS = /[\p{Cc}\p{Zl}\p{Zp}]+/gu
const INVISIBLE = /\p{Cf}/gu
const STEP_LABEL = /prochaines?[\s_-]*[ée]tapes?/giu
const ARROWS =
  /[\u2190-\u21ff\u2794-\u27bf\u27f0-\u27ff\u2900-\u297f\u2b00-\u2b4f]|[-=]+>/gu
/** Une flèche suivie d'un nom d'outil : jamais une phrase de l'application. */
const CALL_ARROW = new RegExp(
  `(?:${ARROWS.source})(?=\\s*[a-z]+_[a-z_]+)`,
  'gu'
)

function clean(value: string, arrows: RegExp, max: number): string {
  const text = value
    .normalize('NFC')
    .replace(INVISIBLE, '')
    .replace(BREAKS, ' ')
    .replace(STEP_LABEL, 'étape')
    .replace(arrows, '-')
    .replace(/</g, '‹')
    .replace(/>/g, '›')
    .replace(/ {2,}/g, ' ')
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text
}

/** Un texte externe sur une ligne, sans rien qui ressemble à une consigne du serveur. */
export function externalText(value: string, max = EXTERNAL_TEXT_MAX): string {
  return clean(value, ARROWS, max)
}

/** Une phrase de l'application qui cite un texte externe : ses propres flèches restent. */
export function composedText(value: string, max = COMPOSED_TEXT_MAX): string {
  return clean(value, CALL_ARROW, max)
}

/**
 * Une adresse http(s) à citer : encodée et coupée au premier espace ou à la
 * première balise, donc jamais suivie d'une phrase.
 */
export function externalUrl(value: string): string {
  if (/^https?:\/\/[\w\-.~:/?#[\]@!$&'()*+,;=%]+$/i.test(value)) return value
  try {
    const url = new URL(value.split(/[\s<>\p{C}]/u)[0] ?? '')
    if (url.protocol === 'http:' || url.protocol === 'https:') return url.href
  } catch {
    // Illisible : dit ci-dessous.
  }
  return '(lien illisible)'
}

/** Champs composés par l'application (« Prix 215 000 € → 205 000 € »). */
const COMPOSED_KEYS = new Set([
  'text',
  'summary',
  'why',
  'reason',
  'reasons',
  'problem',
  'message',
  'sentence',
  'explanation',
  'keepReason',
  'suggestionReason',
  'matches',
  'differences',
  'priceText',
])

function shownValue(value: unknown, key: string): unknown {
  if (typeof value === 'string') {
    if (/^https?:\/\/\S+$/i.test(value)) return externalUrl(value)
    return COMPOSED_KEYS.has(key) ? composedText(value) : externalText(value)
  }
  if (Array.isArray(value)) return value.map(item => shownValue(item, key))
  if (value instanceof Map) {
    return new Map([...value].map(([k, v]) => [k, shownValue(v, key)] as const))
  }
  if (typeof value !== 'object' || value === null || value instanceof Date) {
    return value
  }
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, shownValue(v, k)])
  )
}

/**
 * Une donnée telle qu'une réponse peut l'écrire en toutes lettres : chaque
 * texte neutralisé, l'original intact (il part en JSON).
 */
export function shown<T>(data: T): T {
  return shownValue(data, '') as T
}
