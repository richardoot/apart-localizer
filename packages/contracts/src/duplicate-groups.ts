import { z } from 'zod'
import { DuplicateQuestionSchema } from './duplicates.js'
import {
  DpeClassSchema,
  FieldSourceSchema,
  ListingStatusSchema,
  LocationPrecisionSchema,
  SellerTypeSchema,
  VerdictSchema,
} from './enums.js'
import { ListingLinkSchema } from './listing-links.js'
import {
  ListingMergeRecordSchema,
  SimilarReasonSchema,
  SimilarityLevelSchema,
} from './listing-merge.js'

/**
 * Lot 36 (ADR 0054) : « Doublons à confirmer ». Les questions « même bien ? »
 * en attente, regroupées par bien (A ressemble à B, B à C : un groupe de
 * trois), avec de quoi décider sans ouvrir de portail ; puis la fusion d'un
 * groupe entier en une action, son annulation, et « deux biens différents ».
 * Les règles (regroupement, fiche à garder, valeurs présélectionnées) sont
 * dans `domain` (`duplicate-groups.ts`, `listing-merge.ts`).
 */

/** Au plus dix fiches comparées et fusionnées ensemble. */
export const DUPLICATE_GROUP_MAX = 10
/** Les photos du portail montrées par fiche dans la comparaison. */
export const DUPLICATE_SIDE_PHOTOS = 30
/** La longueur de l'extrait de description. */
export const DUPLICATE_EXCERPT_MAX = 320

const uuid = z.string().uuid()

export const DuplicateSideSellerSchema = z.object({
  sellerType: SellerTypeSchema,
  sellerName: z.string().nullable(),
  sellerReference: z.string().nullable(),
})
export type DuplicateSideSeller = z.infer<typeof DuplicateSideSellerSchema>

/**
 * ADR 0057 : ce que l'application calcule pour une fiche comparée ; null
 * quand le prix ou le loyer manque (jamais un zéro).
 */
export const DuplicateSideFiguresSchema = z.object({
  pricePerM2: z.number().nullable().describe('Prix affiché en euros par m²'),
  targetRent: z.number().nullable().describe('Loyer visé en euros par mois'),
  rentEstimated: z
    .boolean()
    .describe('Vrai si l’application a estimé ce loyer (ADR 0046)'),
  targetPrice: z.number().nullable().describe('Prix cible en euros'),
  grossYield: z.number().nullable().describe('Rendement brut (0,05 = 5 %)'),
  verdict: VerdictSchema.nullable(),
})
export type DuplicateSideFigures = z.infer<typeof DuplicateSideFiguresSchema>

/** Une des fiches comparées : ce qui permet de reconnaître le bien. */
export const DuplicateSideSchema = z.object({
  id: uuid,
  title: z.string(),
  status: ListingStatusSchema,
  neverKept: z.boolean(),
  price: z.number().describe('Prix affiché en euros'),
  priceSource: FieldSourceSchema.nullable().describe(
    'D’où vient ce prix (user : saisi par un membre)'
  ),
  surface: z.number().nullable().describe('Surface en m²'),
  rooms: z.number().nullable(),
  bedrooms: z.number().nullable(),
  floor: z.number().nullable(),
  floorsTotal: z.number().nullable(),
  dpeClass: DpeClassSchema.nullable(),
  constructionYear: z.number().nullable(),
  annualCharges: z.number().nullable().describe('Charges en euros par an'),
  gesClass: DpeClassSchema.nullable(),
  propertyTax: z.number().nullable().describe('Taxe foncière en euros par an'),
  lotsCount: z.number().nullable().describe('Lots de la copropriété'),
  heatingType: z.string().nullable(),
  outdoor: z.string().nullable(),
  parking: z.string().nullable(),
  cellar: z.boolean().nullable(),
  elevator: z.boolean().nullable(),
  figures: DuplicateSideFiguresSchema,
  commune: z.string().nullable(),
  district: z.string().nullable(),
  address: z.string().nullable(),
  locationPrecision: LocationPrecisionSchema.nullable(),
  manualPoint: z
    .boolean()
    .describe('Vrai si un membre a placé le repère à la main'),
  photos: z
    .array(z.string())
    .describe('Les premières photos du portail (liens, jamais copiées)'),
  photoCount: z.number().int().min(0),
  excerpt: z.string().nullable().describe('Le début de la description'),
  description: z.string().nullable().describe('La description entière'),
  sellers: z
    .array(DuplicateSideSellerSchema)
    .describe('Les agences de la fiche, la principale d’abord'),
  links: z
    .array(ListingLinkSchema)
    .describe('Ses sources, la principale d’abord'),
  counts: z.object({
    links: z.number().int().min(0),
    visits: z.number().int().min(0),
    offers: z.number().int().min(0),
    opinions: z.number().int().min(0),
    tasks: z.number().int().min(0),
    agencyRequests: z.number().int().min(0),
  }),
  values: z
    .record(z.string(), z.unknown())
    .describe(
      'Les caractéristiques que la fusion peut compléter, sans la description ni les photos'
    ),
  hasContact: z
    .boolean()
    .describe('Vrai si la fiche a un contact d’annonceur (jamais rendu ici)'),
  filledFields: z
    .number()
    .int()
    .min(0)
    .describe('Nombre de caractéristiques renseignées'),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime().describe('Garde-fou d’une fusion'),
})
export type DuplicateSide = z.infer<typeof DuplicateSideSchema>

/** Deux fiches du groupe comparées entre elles. */
export const DuplicatePairViewSchema = z.object({
  listingAId: uuid,
  listingBId: uuid,
  verdict: z
    .enum(['pending', 'distinct'])
    .nullable()
    .describe(
      'pending : la question est posée ; distinct : un membre a dit que ce sont deux biens ; null : jamais demandé'
    ),
  askedAt: z.string().datetime().nullable(),
  askedChannel: DuplicateQuestionSchema.shape.askedChannel.nullable(),
  score: z.number().min(0).max(1),
  level: SimilarityLevelSchema,
  matches: z
    .array(SimilarReasonSchema)
    .describe('Pourquoi elles se ressemblent'),
  differences: z.array(SimilarReasonSchema).describe('Ce qui diffère'),
})
export type DuplicatePairView = z.infer<typeof DuplicatePairViewSchema>

/** Une valeur d'un champ en conflit, avec sa provenance. */
export const DuplicateFieldValueSchema = z.object({
  listingId: uuid,
  text: z.string(),
  size: z
    .number()
    .int()
    .min(0)
    .describe('Longueur du texte, pour les descriptions'),
  source: FieldSourceSchema.nullable(),
})
export type DuplicateFieldValue = z.infer<typeof DuplicateFieldValueSchema>

/** Un champ rempli autrement d'une fiche à l'autre. */
export const DuplicateFieldConflictSchema = z.object({
  field: z.string(),
  label: z.string(),
  values: z.array(DuplicateFieldValueSchema).min(2),
})
export type DuplicateFieldConflict = z.infer<
  typeof DuplicateFieldConflictSchema
>

export const DuplicateGroupSchema = z.object({
  key: z.string().describe('Stable tant que le groupe a les mêmes fiches'),
  sides: z.array(DuplicateSideSchema).min(2).max(DUPLICATE_GROUP_MAX),
  pairs: z.array(DuplicatePairViewSchema),
  fields: z
    .array(DuplicateFieldConflictSchema)
    .describe('Les champs remplis avec des valeurs différentes'),
  suggestedKeepId: uuid,
  suggestionReason: z.string(),
  hidden: z
    .number()
    .int()
    .min(0)
    .describe(
      `Fiches du même groupe non montrées (au plus ${DUPLICATE_GROUP_MAX} à la fois)`
    ),
})
export type DuplicateGroup = z.infer<typeof DuplicateGroupSchema>

/** `GET /duplicates/groups` : les groupes, la question la plus ancienne d'abord. */
export const DuplicateGroupsResultSchema = z.object({
  groups: z.array(DuplicateGroupSchema),
  summary: z.string().describe('« 2 biens en double à confirmer, 5 fiches »'),
})
export type DuplicateGroupsResult = z.infer<typeof DuplicateGroupsResultSchema>

const idList = z.preprocess(
  value =>
    typeof value === 'string'
      ? value
          .split(',')
          .map(id => id.trim())
          .filter(Boolean)
      : value,
  z
    .array(uuid)
    .min(2, 'Choisis au moins deux annonces')
    .max(
      DUPLICATE_GROUP_MAX,
      `Au plus ${DUPLICATE_GROUP_MAX} annonces à la fois`
    )
)

/** `GET /duplicates/compare?ids=a,b,c` : la même comparaison pour un choix à la main. */
export const DuplicateCompareQuerySchema = z.object({
  ids: idList.describe('Les annonces à comparer, séparées par des virgules'),
})
export type DuplicateCompareQuery = z.infer<typeof DuplicateCompareQuerySchema>

/** `POST /listings/:id/merge-group` : la fiche `:id` absorbe toutes les autres. */
export const ListingMergeGroupInputSchema = z.object({
  absorbedIds: z
    .array(uuid)
    .min(1)
    .max(DUPLICATE_GROUP_MAX - 1)
    .describe('Les fiches en double, absorbées dans l’ordre donné'),
  choices: z
    .record(z.string(), uuid)
    .default({})
    .describe(
      'Champ → fiche dont la valeur est retenue ; un champ absent garde la valeur de la fiche gardée. `location` choisit l’adresse et le repère, `price` le prix'
    ),
  expected: z
    .record(z.string().uuid(), z.string().datetime())
    .default({})
    .describe('Garde-fou : `updatedAt` lu avant, par fiche'),
})
export type ListingMergeGroupInput = z.infer<
  typeof ListingMergeGroupInputSchema
>

/** Le choix du lieu dans `choices`. */
export const MERGE_LOCATION_CHOICE = 'location'
/** Le choix du prix dans `choices` : sans lui, un prix saisi par un membre reste. */
export const MERGE_PRICE_CHOICE = 'price'

export const ListingMergesUndoInputSchema = z.object({
  mergeIds: z
    .array(uuid)
    .min(1)
    .max(DUPLICATE_GROUP_MAX - 1)
    .describe(
      'Les fusions à annuler ensemble (une fusion déjà annulée est ignorée)'
    ),
})
export type ListingMergesUndoInput = z.infer<
  typeof ListingMergesUndoInputSchema
>

/** Ce qu'une annulation groupée a fait. */
export const ListingMergesUndoResultSchema = z.object({
  merges: z.array(ListingMergeRecordSchema),
  summary: z.string(),
})
export type ListingMergesUndoResult = z.infer<
  typeof ListingMergesUndoResultSchema
>

const PairSchema = z
  .object({ listingId: uuid, otherId: uuid })
  .refine(pair => pair.listingId !== pair.otherId, {
    message: 'Une fiche ne se compare pas avec elle-même.',
  })

const PAIRS_MAX = (DUPLICATE_GROUP_MAX * (DUPLICATE_GROUP_MAX - 1)) / 2

/** `POST /duplicates/distinct` : ces paires sont des biens différents. */
export const DuplicatesDistinctInputSchema = z.object({
  pairs: z.array(PairSchema).min(1).max(PAIRS_MAX),
})
export type DuplicatesDistinctInput = z.infer<
  typeof DuplicatesDistinctInputSchema
>

/** Une paire tranchée, et ce qu'elle était avant, pour « Annuler ». */
export const DuplicateDistinctPairSchema = z.object({
  listingId: uuid,
  otherId: uuid,
  asked: z
    .boolean()
    .describe('Vrai si la question était posée : « Annuler » la repose'),
})
export type DuplicateDistinctPair = z.infer<typeof DuplicateDistinctPairSchema>

export const DuplicatesDistinctResultSchema = z.object({
  pairs: z
    .array(DuplicateDistinctPairSchema)
    .describe(
      'Les paires tranchées à l’instant (celles qui l’étaient déjà n’y sont pas)'
    ),
  summary: z.string(),
})
export type DuplicatesDistinctResult = z.infer<
  typeof DuplicatesDistinctResultSchema
>

/** `POST /duplicates/reopen` : annule « deux biens différents ». */
export const DuplicatesReopenInputSchema = z.object({
  pairs: z.array(DuplicateDistinctPairSchema).min(1).max(PAIRS_MAX),
})
export type DuplicatesReopenInput = z.infer<typeof DuplicatesReopenInputSchema>
