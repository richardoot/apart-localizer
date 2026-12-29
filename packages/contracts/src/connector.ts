import { z } from 'zod'
import type { CriteriaFitLevel } from './criteria-fit.js'
import { DEFAULT_STALE_DAYS } from './listing-checks.js'
import { ListingStatusSchema } from './enums.js'
import { ListingPortalSchema, SearchPortalSchema } from './portals.js'

/**
 * Lot 38 (ADR 0056) : ce que le connecteur dit à Claude de faire ensuite.
 * Un client MCP peut ignorer les prompts et les consignes du serveur : chaque
 * réponse des deux parcours (découverte, mise à jour) porte donc ses
 * prochaines étapes, prêtes à appeler. Les règles et les phrases sont dans
 * `domain` (`connector-guide.ts`, `update-worklist.ts`).
 */

/** Une étape à faire ensuite : un outil à appeler, ou une action hors du serveur. */
export const NextStepSchema = z.object({
  do: z.string().describe('Ce qu’il faut faire, en une phrase'),
  tool: z
    .string()
    .nullable()
    .describe(
      'L’outil du connecteur à appeler ; null pour une action hors du serveur (ouvrir une page, parler au membre)'
    ),
  arguments: z
    .record(z.string(), z.unknown())
    .describe('Les arguments déjà connus, à passer tels quels'),
  complete: z
    .array(z.string())
    .describe(
      'Les arguments à ajouter, d’après la page ou la réponse du membre'
    ),
  when: z
    .string()
    .nullable()
    .describe('La condition ; null = à faire dans tous les cas'),
})
export type NextStep = z.infer<typeof NextStepSchema>

/** Annonces rendues par appel de la liste de travail : une fournée courte. */
export const UPDATE_WORKLIST_DEFAULT = 5
export const UPDATE_WORKLIST_MAX = 20

/** Un portail vu bloqué n'est pas rouvert avant ce délai (sauf demande). */
export const PORTAL_BLOCK_HOURS = 6

/** Un portail lu depuis moins longtemps est fait : l'exploration reprend au suivant. */
export const EXPLORATION_DONE_HOURS = 12

/** Pages de résultats lues au plus par recherche. */
export const EXPLORATION_MAX_PAGES = 3

/** Pourquoi une annonce passe avant une autre, de la plus pressée à la moins pressée. */
export const WorklistPrioritySchema = z
  .enum(['engaged', 'tracked', 'to_validate', 'out'])
  .describe(
    'engaged : visite ou offre en cours ; tracked : à étudier ; to_validate : à valider ; out : hors critères'
  )
export type WorklistPriority = z.infer<typeof WorklistPrioritySchema>

/** Un lien d'une annonce, à relire ou non. */
export const WorklistLinkSchema = z.object({
  linkId: z.string().uuid(),
  portal: ListingPortalSchema,
  url: z.string(),
  price: z.number().nullable().describe('Prix affiché au dernier relevé'),
  online: z.boolean(),
  lastCheckedAt: z.string().datetime().nullable(),
  open: z
    .boolean()
    .describe('Vrai : page à ouvrir maintenant ; faux : rien à relire'),
  why: z.string().describe('Pourquoi la page est à ouvrir, ou ne l’est pas'),
})
export type WorklistLink = z.infer<typeof WorklistLinkSchema>

/** Une annonce à revérifier, avec de quoi l'enregistrer sans autre lecture. */
export const WorklistItemSchema = z.object({
  listingId: z.string().uuid(),
  title: z.string(),
  status: ListingStatusSchema,
  priority: WorklistPrioritySchema,
  reason: z.string(),
  lastCheckedAt: z.string().datetime().nullable(),
  guards: z.object({
    expectedUpdatedAt: z.string().datetime(),
    expectedPrice: z.number(),
  }),
  links: z.array(WorklistLinkSchema).describe('TOUS les liens de l’annonce'),
  missing: z
    .array(z.string())
    .describe('Ce que la fiche n’a pas et que la page peut donner'),
})
export type WorklistItem = z.infer<typeof WorklistItemSchema>

/** Une annonce de l'espace, à montrer au membre. */
export const WorklistRefSchema = z.object({
  listingId: z.string().uuid(),
  title: z.string(),
  status: ListingStatusSchema,
})
export type WorklistRef = z.infer<typeof WorklistRefSchema>

export const UpdateWorklistSchema = z.object({
  items: z.array(WorklistItemSchema),
  total: z.number().int().min(0).describe('Annonces à revérifier en tout'),
  remaining: z
    .number()
    .int()
    .min(0)
    .describe('Annonces qui viendront après celles-ci'),
  blockedPortals: z
    .array(ListingPortalSchema)
    .describe('Portails bloqués il y a peu : leurs pages attendent'),
  waiting: z
    .number()
    .int()
    .min(0)
    .describe('Annonces qui n’attendent que ces portails'),
  offline: z
    .array(WorklistRefSchema)
    .describe('Plus en ligne nulle part : statut à demander au membre'),
  withoutLink: z
    .array(WorklistRefSchema)
    .describe('Sans aucun lien : rien à ouvrir'),
  duplicateQuestions: z
    .number()
    .int()
    .min(0)
    .describe(
      'Questions « même bien ? » (une par bien) qui attendent une réponse du membre'
    ),
})
export type UpdateWorklist = z.infer<typeof UpdateWorklistSchema>

export const UpdateWorklistQuerySchema = z.object({
  staleDays: z
    .number()
    .int()
    .min(1)
    .max(365)
    .default(DEFAULT_STALE_DAYS)
    .describe(
      `Pages non relues depuis plus de N jours (${DEFAULT_STALE_DAYS} par défaut)`
    ),
  listingIds: z
    .array(z.string().uuid())
    .min(1)
    .max(UPDATE_WORKLIST_MAX)
    .optional()
    .describe(
      'Seulement ces annonces, même vérifiées récemment ; absent = toute la tournée'
    ),
  retryBlocked: z
    .boolean()
    .default(false)
    .describe(
      'Vrai si le membre a débloqué le portail lui-même : ses pages reviennent dans la liste'
    ),
  limit: z
    .number()
    .int()
    .min(1)
    .max(UPDATE_WORKLIST_MAX)
    .default(UPDATE_WORKLIST_DEFAULT)
    .describe(
      `Annonces par appel (${UPDATE_WORKLIST_MAX} au plus). Pas de page : une annonce relue sort de la liste, rappelle l’outil pour la suite`
    ),
})
export type UpdateWorklistQuery = z.infer<typeof UpdateWorklistQuerySchema>

/** Les faits qu'une liste de travail lit (pour `domain`). */
export interface WorklistListingFacts {
  id: string
  title: string
  status: z.infer<typeof ListingStatusSchema>
  price: number
  createdAt: string
  updatedAt: string
  lastCheckedAt: string | null
  fitLevel: CriteriaFitLevel | null
  missing: readonly string[]
  links: readonly WorklistLinkFacts[]
}
export interface WorklistLinkFacts {
  id: string
  portal: z.infer<typeof ListingPortalSchema>
  url: string
  price: number | null
  online: boolean
  createdAt: string
  lastCheckedAt: string | null
  /** La dernière vérification de ce lien n'a pas pu lire la page. */
  inaccessible: boolean
}

/** Ce que l'espace sait d'une adresse de page donnée par le membre. */
export const LinkVerdictSchema = z
  .enum(['unknown', 'tracked', 'to_validate', 'discarded', 'merged'])
  .describe(
    'unknown : jamais vue ; tracked : suivie ; to_validate : à valider ; discarded : écartée ; merged : absorbée par une autre fiche (rendue ici)'
  )
export type LinkVerdict = z.infer<typeof LinkVerdictSchema>

/** Une recherche à lire sur un portail, pour un ou plusieurs critères. */
export const PlannedSearchSchema = z.object({
  portal: SearchPortalSchema,
  label: z.string(),
  url: z.string(),
  toEnter: z.array(z.string()).describe('Filtres à régler sur la page'),
  criteria: z.array(z.object({ id: z.string().uuid(), name: z.string() })),
  state: z
    .enum(['todo', 'done', 'blocked'])
    .describe('à lire, lue il y a peu, ou portail bloqué il y a peu'),
  since: z
    .string()
    .datetime()
    .nullable()
    .describe('Dernière lecture : s’arrêter aux annonces plus anciennes'),
})
export type PlannedSearch = z.infer<typeof PlannedSearchSchema>

/** Une fiche d'une question « même bien ? », avec de quoi la montrer et la fusionner. */
export const DuplicateQuestionSideSchema = WorklistRefSchema.extend({
  price: z.number(),
  surface: z.number().nullable(),
  rooms: z.number().int().nullable(),
  floor: z.number().int().nullable(),
  commune: z.string().nullable(),
  sellerName: z.string().nullable(),
  sellerReference: z.string().nullable(),
  url: z.string().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime().describe('Garde-fou de merge_listings'),
})
export type DuplicateQuestionSide = z.infer<typeof DuplicateQuestionSideSchema>

const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}'
/** Une paire de fiches, ses deux identifiants triés (`duplicateGroupKey`). */
export const DuplicatePairKeySchema = z
  .string()
  .regex(new RegExp(`^${UUID}_${UUID}$`, 'i'), 'Une paire : « id_id »')

/**
 * Une question « même bien ? » en attente : un bien, la fiche à garder
 * (`suggestKeepAmong`), puis les autres. Deux fiches le plus souvent ; à trois
 * ou plus, chacune se compare à celle qu'on garde.
 */
export const PendingDuplicateSchema = z.object({
  askedAt: z.string().datetime(),
  keep: DuplicateQuestionSideSchema.describe(
    'La fiche à garder si c’est le même bien'
  ),
  keepReason: z.string().describe('Pourquoi celle-là'),
  others: z
    .array(
      DuplicateQuestionSideSchema.extend({
        distinct: z
          .boolean()
          .describe(
            'Un membre a déjà dit que ce n’est pas le même bien que `keep` : ne les fusionne pas'
          ),
        matches: z.array(z.string()).describe('Ce qui concorde avec `keep`'),
        differences: z.array(z.string()).describe('Ce qui diffère de `keep`'),
        skip: z
          .array(DuplicatePairKeySchema)
          .describe(
            'Si le membre dit que ce n’est pas le même bien : à ajouter au `skip` de find_duplicates'
          ),
      })
    )
    .min(1)
    .describe('Les autres fiches, celles à trancher d’abord'),
  hidden: z.number().int().min(0).describe('Fiches du même groupe non rendues'),
})
export type PendingDuplicate = z.infer<typeof PendingDuplicateSchema>
