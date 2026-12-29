import { HttpException } from '@nestjs/common'
import { ZodError } from 'zod'
import { MCP_SCOPE_WRITE } from '@apart/contracts'
import type { McpScope, NextStep } from '@apart/contracts'
import { composedText, describeNextSteps, refusalHint } from '@apart/domain'
import { hasScope } from './mcp-scopes'

/** Ce qu'un outil renvoie : du texte lisible, du JSON structuré, ou un refus. */
export interface ToolResult {
  content: Array<{ type: 'text'; text: string }>
  structuredContent?: Record<string, unknown>
  isError?: boolean
  [key: string]: unknown
}

/** La balise qui encadre les données pour que le modèle les lise comme des données. */
export const DATA_TAG = 'apart_listing_data'

/**
 * Une réponse de données : une ligne lisible, puis le JSON encadré dans la
 * balise ; le même JSON en `structuredContent` pour les clients qui le lisent.
 * Les `NaN` (surface ou coût nul) deviennent `null` au passage en JSON.
 * Lot 38 : les prochaines étapes finissent la partie lisible et ouvrent les
 * données (`next`), car certains clients ne montrent que l'une ou l'autre.
 * Le résumé s'écrit à partir de `shown(…)` : aucun texte d'annonce n'y ouvre
 * une ligne. Ici, un dernier filet : seul ce serveur écrit « PROCHAINE ÉTAPE »
 * et la balise, et aucun `<` des données ne peut la fermer.
 */
export function dataResult(
  summary: string,
  payload: Record<string, unknown>,
  next: readonly NextStep[] = []
): ToolResult {
  const steps = describeNextSteps(next)
  const data = steps ? { next, ...payload } : payload
  const json = JSON.stringify(data, (_key, value: unknown) =>
    typeof value === 'number' && Number.isNaN(value) ? null : value
  )
  const safe = summary
    .replace(/prochaines?\s+étapes?/giu, 'étape')
    .replace(/<(?=\/?\s*apart_listing_data)/gi, '‹')
  return {
    content: [
      {
        type: 'text',
        text: `${safe}${steps ? `\n\n${steps}` : ''}\n<${DATA_TAG}>\n${json.replace(/</g, '\\u003c')}\n</${DATA_TAG}>`,
      },
    ],
    structuredContent: JSON.parse(json) as Record<string, unknown>,
  }
}

/**
 * Un refus que l'agent peut lire et dont il peut tirer parti. Rendu, jamais
 * lancé : une exception sortie d'un outil devient une erreur de transport et
 * l'agent n'apprend rien de la cause.
 */
export function refusal(message: string): ToolResult {
  // Un refus peut citer un titre ou une saisie : une seule ligne, sans étape.
  return {
    content: [{ type: 'text', text: composedText(message) }],
    isError: true,
  }
}

/** Le refus d'écriture d'un jeton sans la portée `listings:write`, ou null s'il peut écrire. */
export function writeRefusal(scopes: McpScope[]): ToolResult | null {
  if (hasScope(scopes, MCP_SCOPE_WRITE)) return null
  return refusal(
    `Refusé : le jeton ne porte pas la portée « ${MCP_SCOPE_WRITE} » ; demande au membre de reconnecter le connecteur en accordant l'écriture.`
  )
}

/**
 * Exécute le corps d'un outil en traduisant les refus des services (404,
 * 400, 409...) et les erreurs de validation en réponses. Le reste est une
 * vraie panne et continue de remonter.
 */
export async function answer(
  body: () => Promise<ToolResult>
): Promise<ToolResult> {
  try {
    return await body()
  } catch (error) {
    if (error instanceof HttpException) {
      const status = error.getStatus()
      const message = httpMessage(error)
      const hint = refusalHint(status, message)
      const text = [message, hint]
        .filter(Boolean)
        .join(message.endsWith('.') ? ' ' : '. ')
      if (status < 500) return refusal(`Refusé : ${text}`)
      // Une indisponibilité passagère se dit aussi : le même appel repassera.
      if (status === 503) return refusal(`Indisponible : ${text}`)
    }
    if (error instanceof ZodError) {
      const issues = error.issues
        .map(
          issue => `${issue.path.join('.') || '(racine)'} : ${issue.message}`
        )
        .join(' ; ')
      return refusal(`Entrée invalide : ${issues}`)
    }
    throw error
  }
}

function httpMessage(error: HttpException): string {
  const response = error.getResponse()
  if (typeof response === 'string') return response
  const message = (response as { message?: unknown }).message
  if (Array.isArray(message)) return message.join(', ')
  if (typeof message === 'string') return message
  return error.message
}
