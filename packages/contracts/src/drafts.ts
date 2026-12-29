import { z } from 'zod'
import { ListingCriteriaFitSchema } from './criteria-fit.js'
import { DecisionProposalSchema } from './decisions.js'
import { DuplicateCandidateSchema } from './duplicates.js'
import { LocationPrecisionSchema, SellerTypeSchema } from './enums.js'
import { PointSchema } from './geojson.js'
import { ListingInputSchema, ListingUpdateSchema } from './listing.js'
import { ListingObservedSchema } from './listing-checks.js'
import { SimilarListingSchema } from './listing-merge.js'
import { ListingEvaluationSchema } from './metrics.js'
import { ExplorationPortalSchema, ListingPortalSchema } from './portals.js'

/**
 * Les annonces trouvées (exploration des portails par Claude, lot 16) ou
 * reçues (alerte e-mail transférée au webhook entrant, besoin C9). Depuis le
 * lot 34 (ADR 0052), chacune est une annonce de l'espace au statut « À
 * valider » ; `listing_drafts` n'en garde que la provenance
 * (`ListingDiscoverySchema`), au même identifiant. `ListingDraftSchema` est
 * la lecture que le connecteur en donne sous le nom de « brouillon », et la
 * trace d'un lien rattaché d'office. Rien n'est téléchargé depuis les
 * portails : seul ce que l'e-mail ou Claude transmet compte.
 */

/** Au plus autant d'annonces lues dans un e-mail d'alerte. */
export const INBOUND_EMAIL_MAX_LISTINGS = 10

/** Le format générique d'un e-mail entrant, que l'adaptateur du service d'e-mails produit. */
export const InboundEmailSchema = z
  .object({
    from: z.string().max(320).nullable().default(null).describe('Expéditeur'),
    to: z.string().max(2000).nullable().default(null).describe('Destinataires'),
    subject: z.string().max(1000).default('').describe('Sujet'),
    text: z
      .string()
      .max(500_000)
      .nullable()
      .default(null)
      .describe('Partie texte'),
    html: z
      .string()
      .max(2_000_000)
      .nullable()
      .default(null)
      .describe('Partie HTML'),
    receivedAt: z
      .string()
      .datetime({ offset: true })
      .nullable()
      .default(null)
      .describe('Date de réception ISO 8601'),
  })
  .refine(value => Boolean(value.text?.trim() || value.html?.trim()), {
    message: 'Un e-mail sans texte ni HTML ne contient aucune annonce',
  })
export type InboundEmail = z.infer<typeof InboundEmailSchema>
export type InboundEmailRaw = z.input<typeof InboundEmailSchema>

export const ListingDraftStatusSchema = z
  .enum(['pending', 'accepted', 'dismissed', 'merged'])
  .describe(
    'À valider, validé (gardée, elle est suivie), écarté sans avoir été gardé, ou reconnu comme une annonce déjà suivie (merged : son lien a rejoint sa fiche)'
  )
export type ListingDraftStatus = z.infer<typeof ListingDraftStatusSchema>

export const ListingDraftOriginSchema = z
  .enum(['email', 'exploration'])
  .describe(
    'Origine du brouillon : alerte e-mail transférée, ou exploration des portails par Claude (lot 16)'
  )
export type ListingDraftOrigin = z.infer<typeof ListingDraftOriginSchema>

export const DraftExtractorSchema = z
  .enum(['ai', 'parser', 'claude'])
  .describe(
    "Qui a lu l'annonce : l'extraction IA, l'analyseur simple (lien, prix, surface) d'un e-mail, ou Claude sur la page du portail (lot 16)"
  )
export type DraftExtractor = z.infer<typeof DraftExtractorSchema>

/** Lot 34 : d'où vient une annonce trouvée par Claude ou reçue par e-mail. */
export const ListingDiscoverySchema = z.object({
  origin: ListingDraftOriginSchema,
  extractedBy: DraftExtractorSchema,
  receivedAt: z.string().datetime(),
  explorationId: z
    .string()
    .uuid()
    .nullable()
    .describe('L’exploration qui a trouvé l’annonce'),
  portal: ExplorationPortalSchema.nullable().describe(
    'Le portail où Claude l’a lue'
  ),
  excerpt: z
    .string()
    .nullable()
    .describe(
      'Ce que Claude a lu sur la page (500 caractères au plus, téléphones et e-mails masqués)'
    ),
  warnings: z
    .array(z.string())
    .describe('Ce qui manquait à la lecture (prix, surface, DPE…)'),
  emailSubject: z
    .string()
    .nullable()
    .describe(
      'Le sujet de l’alerte e-mail (jamais son expéditeur, donnée d’un tiers)'
    ),
})
export type ListingDiscovery = z.infer<typeof ListingDiscoverySchema>

/** Longueur maximale de la raison d'un écart. */
export const DRAFT_DISMISS_REASON_MAX = 500

/**
 * Lot 31 (ADR 0045), avant le lot 34 : le lien d'un brouillon absorbé par une
 * fusion de brouillons, gardé sur le brouillon gardé. Lu seulement par la
 * conversion des brouillons en annonces (ADR 0052), qui en fait des liens.
 */
export const DraftMergedLinkSchema = z.object({
  draftId: z
    .string()
    .uuid()
    .describe('Le brouillon absorbé (supprimé sept jours après la fusion)'),
  url: z.string(),
  portal: ExplorationPortalSchema.nullable().default(null),
  origin: z.enum(['email', 'exploration']).default('exploration'),
  title: z.string().nullable().default(null),
  price: z
    .number()
    .min(0)
    .default(0)
    .describe('Prix lu, en euros ; 0 = non lu'),
  sellerType: SellerTypeSchema.default('unknown'),
  sellerName: z.string().nullable().default(null),
  sellerReference: z.string().nullable().default(null),
  observed: ListingObservedSchema.default({}).describe(
    'Les faits lus sur la page (surface, pièces, DPE, charges, taxe foncière)'
  ),
  reason: z
    .string()
    .nullable()
    .default(null)
    .describe('La raison de l’écart du brouillon absorbé, avant la fusion'),
  mergedAt: z.string().datetime(),
})
export type DraftMergedLink = z.infer<typeof DraftMergedLinkSchema>

/** Lot 18 : le lien d'un brouillon rattaché d'office à une annonce suivie. */
export const DraftAttachmentSchema = z.object({
  listingId: z
    .string()
    .uuid()
    .describe('L’annonce suivie à laquelle le lien a été ajouté'),
  listingTitle: z.string(),
  linkId: z
    .string()
    .uuid()
    .nullable()
    .describe('Le lien ajouté ; null s’il a été retiré depuis'),
  portal: ListingPortalSchema,
  attachedAt: z.string().datetime(),
  fichePrice: z
    .number()
    .describe('Le prix de la fiche de l’annonce suivie, en euros'),
  sellerName: z.string().nullable(),
  sellerReference: z.string().nullable(),
  summary: z
    .string()
    .describe(
      '« Lien SeLoger ajouté : 219 000 € (+5 000 € : frais inclus ?) »'
    ),
})
export type DraftAttachment = z.infer<typeof DraftAttachmentSchema>

export const ListingDraftSchema = z.object({
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  origin: ListingDraftOriginSchema,
  status: ListingDraftStatusSchema,
  extractedBy: DraftExtractorSchema,
  listing: ListingInputSchema.describe('La fiche pré-remplie, à valider'),
  duplicates: z
    .array(DuplicateCandidateSchema)
    .describe('Doublons probables à la réception'),
  warnings: z.array(z.string()),
  url: z.string().nullable(),
  emailSubject: z.string().nullable(),
  emailFrom: z.string().nullable(),
  receivedAt: z.string().datetime(),
  decidedAt: z.string().datetime().nullable(),
  decidedById: z.string().uuid().nullable(),
  listingId: z
    .string()
    .uuid()
    .nullable()
    .describe(
      'Annonce créée à la validation, ou annonce suivie mise à jour (merged)'
    ),
  createdAt: z.string().datetime(),
  // Lot 16 : exploration des portails par Claude.
  explorationId: z
    .string()
    .uuid()
    .nullable()
    .default(null)
    .describe('L’exploration qui a trouvé l’annonce'),
  portal: ExplorationPortalSchema.nullable()
    .default(null)
    .describe('Le portail où Claude l’a lue'),
  excerpt: z
    .string()
    .nullable()
    .default(null)
    .describe(
      'Ce que Claude a lu sur la page (500 caractères au plus, téléphones et e-mails masqués)'
    ),
  dismissReason: z
    .string()
    .nullable()
    .default(null)
    .describe('Raison de l’écart, si elle a été donnée'),
  distinct: z
    .boolean()
    .default(false)
    .describe(
      'Vrai si un membre a dit « c’en est une autre » : les doublons probables ne sont plus proposés'
    ),
  merge: z
    .object({
      checkId: z.string().uuid().nullable(),
      summary: z.string(),
    })
    .nullable()
    .default(null)
    .describe(
      'Pour un brouillon reconnu comme une annonce suivie : la vérification enregistrée sur sa fiche'
    ),
  fit: ListingCriteriaFitSchema.nullable()
    .default(null)
    .describe(
      'Adéquation aux critères actifs, calculée à la lecture (lot 14) ; null si non calculée'
    ),
  // Lot 18 : lien rattaché d'office (même agence, même référence).
  attachment: DraftAttachmentSchema.nullable()
    .default(null)
    .describe(
      'Lot 18 : le lien rattaché d’office à une annonce suivie (même agence, même référence) ; « Ce n’est pas la même » le détache'
    ),
  detachedAt: z
    .string()
    .datetime()
    .nullable()
    .default(null)
    .describe(
      'Lot 18 : date à laquelle un membre a détaché le lien rattaché d’office (« Ce n’est pas la même ») : le brouillon est revenu « À valider »'
    ),
  // Lot 21 : le tri et la décision à plusieurs.
  decision: DecisionProposalSchema.nullable()
    .default(null)
    .describe(
      'Lot 21 : la proposition en cours sur ce brouillon (ouverte ou à trancher), telle que le membre connecté la lit ; null sinon'
    ),
  evaluation: ListingEvaluationSchema.nullable()
    .default(null)
    .describe(
      'Lot 21 : les chiffres du brouillon (coût tout compris, mensualité, prix cible, verdict) avec les hypothèses de l’espace, calculés à la lecture d’un brouillon en attente ; null sinon'
    ),
  located: z
    .object({
      point: PointSchema.nullable(),
      precision: LocationPrecisionSchema.nullable().default(null),
    })
    .nullable()
    .default(null)
    .describe(
      'Lot 21 : le repère du brouillon sur la carte et sa précision, recalculés hors ligne à la lecture ; null sinon'
    ),
  // Lot 31 : les brouillons au connecteur MCP.
  updatedAt: z
    .string()
    .datetime()
    .optional()
    .describe(
      'Lot 31 : dernière écriture sur le brouillon ; à repasser en `expectedUpdatedAt` pour le corriger ou le fusionner'
    ),
  mergedIntoDraftId: z
    .string()
    .uuid()
    .nullable()
    .optional()
    .describe(
      'La fiche qui a absorbé celle-ci (deux annonces du même bien fusionnées) ; ses liens l’ont rejointe'
    ),
})
export type ListingDraft = z.infer<typeof ListingDraftSchema>

/**
 * Lot 31 (ADR 0044) : corriger la fiche pré-remplie d'un brouillon à valider
 * ou écarté. Seuls les champs donnés changent ; un sous-objet fourni
 * (localisation, phase 2, travaux) remplace l'existant.
 */
export const DraftUpdateSchema = z.object({
  patch: ListingUpdateSchema.describe(
    'Champs de la fiche pré-remplie à corriger ; les sous-objets fournis remplacent les existants'
  ),
  expectedUpdatedAt: z
    .string()
    .datetime()
    .describe('Garde-fou : `updatedAt` de l’annonce lu juste avant'),
})
export type DraftUpdate = z.infer<typeof DraftUpdateSchema>

/** Lot 31 : un brouillon qui ressemble à un autre brouillon. */
export const SimilarDraftSchema = SimilarListingSchema.omit({
  listingId: true,
  status: true,
  linkCount: true,
}).extend({
  draftId: z.string().uuid(),
  status: ListingDraftStatusSchema,
  dismissReason: z.string().nullable(),
})
export type SimilarDraft = z.infer<typeof SimilarDraftSchema>

export const SimilarDraftsResultSchema = z.object({
  items: z.array(SimilarDraftSchema),
  compared: z.number().int().min(0).describe('Nombre de brouillons comparés'),
})
export type SimilarDraftsResult = z.infer<typeof SimilarDraftsResultSchema>

export const ListingDraftQuerySchema = z.object({
  status: ListingDraftStatusSchema.default('pending'),
  attached: z
    .preprocess(
      value =>
        value === undefined || value === ''
          ? undefined
          : value === true || value === 'true' || value === '1',
      z.boolean().optional()
    )
    .describe(
      'Lot 18 : seulement les brouillons rattachés d’office (même agence, même référence) des derniers jours, avec status=merged'
    ),
  explorationId: z
    .string()
    .uuid()
    .optional()
    .describe('Seulement les brouillons de cette exploration (lot 16)'),
})
export type ListingDraftQuery = z.infer<typeof ListingDraftQuerySchema>

/** « Garder celles « dans les critères » » : les annonces à valider dans les critères, sans doublon à trancher. */
export const KeepInCriteriaRequestSchema = z.object({
  explorationId: z
    .string()
    .uuid()
    .optional()
    .describe('Seulement celles de cette exploration ; absent = toutes'),
})
export type KeepInCriteriaRequest = z.infer<typeof KeepInCriteriaRequestSchema>

export const KeepInCriteriaResultSchema = z.object({
  kept: z.array(z.object({ listingId: z.string().uuid(), title: z.string() })),
  proposed: z
    .number()
    .int()
    .min(0)
    .describe('Proposées aux autres membres : l’accord reste à obtenir'),
  skipped: z
    .number()
    .int()
    .min(0)
    .describe(
      'Laissées à valider : pas dans les critères, ou doublon probable à trancher'
    ),
})
export type KeepInCriteriaResult = z.infer<typeof KeepInCriteriaResultSchema>

export const InboundEmailResultSchema = z.object({
  candidates: z
    .number()
    .int()
    .min(0)
    .describe("Annonces repérées dans l'e-mail"),
  created: z.number().int().min(0).describe('Annonces à valider créées'),
  skipped: z
    .number()
    .int()
    .min(0)
    .describe('Annonces déjà dans l’espace (même lien)'),
  draftIds: z.array(z.string().uuid()),
  extractedBy: DraftExtractorSchema,
  attached: z
    .number()
    .int()
    .min(0)
    .default(0)
    .describe(
      'Lot 18 : liens rattachés d’office à une annonce suivie (même agence, même référence), montrés dans « Liens rattachés d’office »'
    ),
})
export type InboundEmailResult = z.infer<typeof InboundEmailResultSchema>
