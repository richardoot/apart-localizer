import { z } from 'zod'
import { AssumptionsOverrideSchema, AssumptionsSchema } from './assumptions.js'
import {
  OfferSchema,
  OpinionSchema,
  PriceEventSchema,
  SourcePriceEventSchema,
  TaskSchema,
} from './collaboration.js'
import { DecisionProposalSchema, ListingStageFactsSchema } from './decisions.js'
import {
  DuplicateCandidateSchema,
  DuplicateQuestionSchema,
} from './duplicates.js'
import { ListingDiscoverySchema } from './drafts.js'
import { CatchingUpSchema, ListingStatusSchema } from './enums.js'
import { LISTING_PAGE_MAX } from './filters.js'
import { ListingInputSchema, ListingSchema } from './listing.js'
import { ListingLinkSchema } from './listing-links.js'
import {
  ListingMergeRecordSchema,
  ListingMergedIntoSchema,
  ListingSellerSchema,
} from './listing-merge.js'
import {
  ListingCheckSummarySchema,
  ListingRepublicationSchema,
} from './listing-checks.js'
import {
  ListingEvaluationSchema,
  NotaryFeesBreakdownSchema,
  SensitivityGridSchema,
  TargetPriceSchema,
} from './metrics.js'
import { NegotiationBriefSchema } from './negotiation.js'
import { OpinionSummarySchema } from './opinions.js'
import {
  CriteriaFitCountsSchema,
  EMPTY_FIT_COUNTS,
  ListingCriteriaFitSchema,
  NO_CRITERIA_FIT,
} from './criteria-fit.js'
import {
  CriteriaMatchChangesSchema,
  CriteriaMatchSchema,
} from './search-criteria.js'
import { withoutDefaults } from './zod-utils.js'

/**
 * Une annonce « vue » : ses champs, ses calculs, et ce que le membre
 * connecté a besoin de savoir pour l'afficher (nouveau pour moi, distance au
 * point du filtre, avis, tâches, historique des prix). La même forme sert à
 * la liste, à la fiche, et aux réponses du MCP.
 */
export const EvaluatedListingSchema = z.object({
  listing: ListingSchema,
  evaluation: ListingEvaluationSchema,
  distanceMeters: z
    .number()
    .nullable()
    .default(null)
    .describe('Distance au point du filtre « près de », en mètres, sinon null'),
  isNewForMe: z
    .boolean()
    .describe("Vrai si le membre connecté n'a pas encore ouvert l'annonce"),
  opinions: z
    .array(OpinionSchema)
    .default([])
    .describe(
      'Les avis visibles par le membre connecté : le sien, et ceux des autres sauf à l’aveugle (lot 20 : un avis masqué n’est jamais dans la réponse)'
    ),
  opinionSummary: OpinionSummarySchema.nullable()
    .default(null)
    .describe(
      'Lot 20 : la confrontation des avis visibles (moyennes, écarts, désaccords, note commune, bilan ; qui a noté sans montrer ses notes quand elles sont masquées)'
    ),
  tasks: z.array(TaskSchema).default([]),
  priceEvents: z
    .array(PriceEventSchema)
    .default([])
    .describe('Historique des prix, du plus récent au plus ancien'),
  sourcePriceEvents: z
    .array(SourcePriceEventSchema)
    .default([])
    .describe(
      'Lot 36 : les changements de prix des fiches fusionnées dans celle-ci, chacun avec sa source, du plus récent au plus ancien'
    ),
  offers: z
    .array(OfferSchema)
    .default([])
    .describe('Offres faites, de la plus récente à la plus ancienne'),
  criteriaMatches: z
    .array(CriteriaMatchSchema)
    .default([])
    .describe(
      "Critères de recherche actifs dans lesquels l'annonce est entrée (alertes)"
    ),
  criteriaFit: ListingCriteriaFitSchema.default(() => ({
    ...NO_CRITERIA_FIT,
  })).describe(
    'Adéquation aux critères actifs (lot 14) : meilleur niveau, raisons, détail par critère, « depuis », gardée malgré « hors critères »'
  ),
  criteriaChanges: CriteriaMatchChangesSchema.nullable()
    .default(null)
    .describe(
      "Après une création ou une mise à jour : critères dans lesquels l'annonce entre, dont elle sort, ou dont le niveau change ; null à la lecture"
    ),
  lastCheck: ListingCheckSummarySchema.nullable()
    .default(null)
    .describe(
      'Lot 15 : la dernière vérification sur le portail (date, canal, résultat, résumé) ; null si jamais vérifiée'
    ),
  republication: ListingRepublicationSchema.default({
    from: null,
    to: null,
  }).describe(
    'Lot 15 : annonce que celle-ci reprend et annonce qui la reprend (republication du même bien)'
  ),
  links: z
    .array(ListingLinkSchema)
    .default([])
    .describe(
      'Lot 18 : les liens de l’annonce, un par portail où elle est publiée (le principal d’abord, puis du plus ancien au plus récent) : prix affiché, en ligne ou non, origine ; le prix de la fiche est le plus bas des liens en ligne dont le prix est connu'
    ),
  sellers: z
    .array(ListingSellerSchema)
    .default([])
    .describe(
      'Lot 27 : les autres agences qui vendent le même bien (mandat simple), chacune avec sa référence ; l’agence principale reste dans listing.sellerName et listing.sellerReference'
    ),
  mergedInto: ListingMergedIntoSchema.nullable()
    .default(null)
    .describe(
      'Lot 27 : la fiche qui a absorbé celle-ci (doublon fusionné) ; une fiche fusionnée est cachée des listes et ne se modifie plus tant que la fusion n’est pas annulée ; null sinon'
    ),
  absorbed: z
    .array(ListingMergeRecordSchema)
    .default([])
    .describe(
      'Lot 27 : les fiches en double fusionnées dans celle-ci, la plus récente d’abord ; chaque fusion s’annule dans l’application pendant sept jours (lot 30)'
    ),
  duplicateQuestions: z
    .array(DuplicateQuestionSchema)
    .default([])
    .describe(
      'Lot 30 : les fiches qui sont peut-être le même bien, créées malgré la ressemblance : l’application demande au membre de confirmer (fusionner) ou de dire que ce sont deux biens différents'
    ),
  decision: DecisionProposalSchema.nullable()
    .default(null)
    .describe(
      'Lot 21 : la proposition en cours sur cette annonce (ouverte ou à trancher), telle que le membre connecté la lit ; le statut ne bouge pas tant que l’accord n’est pas complet ; null sinon'
    ),
  neverKept: z
    .boolean()
    .default(false)
    .describe(
      'Lot 34 : vrai pour une annonce que personne n’a encore gardée (à valider, ou écartée depuis À valider) : hors du suivi, des tâches, des alertes et de l’export ; repêchée, elle revient À valider'
    ),
  discovery: ListingDiscoverySchema.nullable()
    .default(null)
    .describe(
      'Lot 34 : d’où vient une annonce trouvée par Claude ou reçue par une alerte e-mail ; null pour une annonce saisie'
    ),
  stage: ListingStageFactsSchema.nullable()
    .default(null)
    .describe(
      'Lot 21 : ce que les lignes de l’étape affichent (prochaine visite, dernière visite, entrée aux archives)'
    ),
})
export type EvaluatedListing = z.infer<typeof EvaluatedListingSchema>

/**
 * L'adéquation de la page de liste (lot 14) : les critères actifs, et les
 * annonces par niveau pour les autres filtres de la liste (les compteurs des
 * deux onglets ne dépendent pas de l'onglet ouvert).
 */
export const ListingListFitSchema = z.object({
  activeCriteria: z
    .array(z.object({ id: z.string().uuid(), name: z.string() }))
    .describe(
      'Les critères actifs comparés (aucun : toutes les annonces sont « dans les critères »)'
    ),
  counts: CriteriaFitCountsSchema.describe(
    'Annonces par niveau, filtres de la liste appliqués sauf `fit`'
  ),
  kept: z
    .number()
    .int()
    .min(0)
    .describe(
      'Parmi les « hors critères », celles gardées dans l’onglet principal (offre en cours, visite prévue)'
    ),
  criteriaId: z
    .string()
    .uuid()
    .nullable()
    .describe(
      'Le critère appliqué (`criteriaId`) : les niveaux sont les siens'
    ),
})
export type ListingListFit = z.infer<typeof ListingListFitSchema>

/** Une page de la liste d'annonces. */
export const ListingListSchema = z.object({
  items: z.array(EvaluatedListingSchema),
  total: z
    .number()
    .int()
    .describe('Nombre total d’annonces qui passent les filtres'),
  page: z.number().int().min(1),
  limit: z.number().int().min(1).max(LISTING_PAGE_MAX),
  pageCount: z.number().int().min(0),
  fit: ListingListFitSchema.default(() => ({
    activeCriteria: [],
    counts: { ...EMPTY_FIT_COUNTS },
    kept: 0,
    criteriaId: null,
  })),
  catchingUp: CatchingUpSchema,
})
export type ListingList = z.infer<typeof ListingListSchema>

/**
 * Une annonce hypothétique à évaluer sans l'enregistrer : les mêmes champs
 * qu'une création, le titre en option.
 */
export const HypotheticalListingSchema = ListingInputSchema.omit({
  status: true,
  discardReason: true,
  fieldSources: true,
  sourceText: true,
}).extend({
  title: z.string().min(1).max(300).default('Annonce hypothétique'),
})
export type HypotheticalListing = z.infer<typeof HypotheticalListingSchema>

/**
 * Demande d'évaluation : soit une annonce enregistrée (`listingId`), avec des
 * surcharges facultatives de ses champs, soit une annonce hypothétique
 * (`listing`). Dans les deux cas, `assumptions` surcharge les hypothèses en
 * vigueur pour un scénario « et si » (taux, apport, durée...).
 */
export const EvaluateRequestSchema = z
  .object({
    listingId: z
      .string()
      .uuid()
      .optional()
      .describe(
        'Annonce enregistrée à évaluer ; absent = annonce hypothétique'
      ),
    listing: HypotheticalListingSchema.optional().describe(
      'Annonce hypothétique complète (sans listingId) ou champs à surcharger (avec listingId)'
    ),
    overrides: z
      .object(withoutDefaults(HypotheticalListingSchema.shape))
      .partial()
      .optional()
      .describe(
        "Avec listingId : champs de l'annonce à remplacer pour le calcul (prix négocié, loyer, travaux...)"
      ),
    assumptions: AssumptionsOverrideSchema.optional().describe(
      'Scénario : hypothèses remplacées champ par champ (taux, apport, durée...) pour ce calcul seulement'
    ),
  })
  .refine(
    value => value.listingId !== undefined || value.listing !== undefined,
    {
      message:
        'Donnez listingId (annonce enregistrée) ou listing (hypothétique)',
    }
  )
export type EvaluateRequest = z.infer<typeof EvaluateRequestSchema>

export const EvaluateResultSchema = z.object({
  listing: HypotheticalListingSchema.describe(
    "L'annonce telle qu'évaluée, surcharges appliquées"
  ),
  assumptions: AssumptionsSchema.describe('Les hypothèses utilisées'),
  evaluation: ListingEvaluationSchema,
  persisted: z.boolean().describe('Faux : rien n’a été enregistré'),
})
export type EvaluateResult = z.infer<typeof EvaluateResultSchema>

/**
 * Réponse d'une création : l'annonce vue, les doublons probables trouvés au
 * moment de créer (la création n'est pas bloquée) et les tâches posées pour
 * les champs manquants d'une annonce extraite par l'IA.
 */
export const ListingCreateResultSchema = EvaluatedListingSchema.extend({
  duplicates: z
    .array(DuplicateCandidateSchema)
    .default([])
    .describe('Annonces existantes qui ressemblent à celle créée'),
  createdTasks: z
    .array(TaskSchema)
    .default([])
    .describe('Tâches créées pour les champs indispensables manquants'),
})
export type ListingCreateResult = z.infer<typeof ListingCreateResultSchema>

/** Rang d'une annonce par décote nécessaire parmi les annonces actives de l'espace. */
export const TargetPriceRankSchema = z.object({
  position: z
    .number()
    .int()
    .min(1)
    .describe(
      'Rang par décote nécessaire croissante (1 = la plus proche de sa cible)'
    ),
  total: z
    .number()
    .int()
    .min(1)
    .describe('Annonces actives dont le prix cible est calculable'),
})
export type TargetPriceRank = z.infer<typeof TargetPriceRankSchema>

/**
 * « À partir de quel prix ? » : les prix cibles par critère, le critère liant,
 * la décote et son classement, le rang parmi les annonces actives, le brief
 * de négociation et le détail des frais de notaire, pour une annonce
 * enregistrée (`listingId`) ou hypothétique (`listingId` null).
 */
export const TargetPriceReportSchema = z.object({
  listingId: z
    .string()
    .uuid()
    .nullable()
    .describe('Annonce enregistrée ; null pour une annonce hypothétique'),
  title: z.string(),
  status: ListingStatusSchema.nullable(),
  price: z.number().describe('Prix affiché en euros'),
  targetPrice: TargetPriceSchema,
  rank: TargetPriceRankSchema.nullable().describe(
    'Rang parmi les annonces actives ; null pour une annonce hypothétique ou sans prix cible'
  ),
  negotiation: NegotiationBriefSchema,
  notaryFees: NotaryFeesBreakdownSchema.describe(
    'Frais de notaire au prix affiché, détaillés en mode barème'
  ),
  assumptions: AssumptionsSchema.describe('Les hypothèses utilisées'),
  sensitivity: SensitivityGridSchema.nullable()
    .default(null)
    .describe('Tableau de sensibilité, si demandé'),
})
export type TargetPriceReport = z.infer<typeof TargetPriceReportSchema>

/**
 * Lot 26 : six annonces au plus côte à côte, partout (la page Comparer, sa
 * sélection dans l'URL, le MCP) : au-delà, la table ne se lit plus sur un
 * écran de 1440 px, et le classement par ligne perd son sens.
 */
export const COMPARE_MAX = 6

/** Comparaison côte à côte de 2 à 6 annonces de l'espace. */
export const CompareRequestSchema = z.object({
  listingIds: z
    .array(z.string().uuid())
    .min(2)
    .max(COMPARE_MAX)
    .describe('Identifiants des annonces à comparer (2 à 6)'),
})
export type CompareRequest = z.infer<typeof CompareRequestSchema>

const rank = (what: string) =>
  z
    .number()
    .int()
    .min(1)
    .nullable()
    .describe(`Rang (1 = meilleur) parmi les annonces comparées : ${what}`)

export const CompareRanksSchema = z.object({
  score: rank('score de verdict'),
  grossYield: rank('rendement brut'),
  netYield: rank('rendement net'),
  effort: rank('effort mensuel (le moins lourd)'),
  pricePerM2: rank('prix au m² (le plus bas)'),
  discount: rank('décote nécessaire (la plus faible)'),
})
export type CompareRanks = z.infer<typeof CompareRanksSchema>

export const CompareItemSchema = EvaluatedListingSchema.extend({
  ranks: CompareRanksSchema,
})
export type CompareItem = z.infer<typeof CompareItemSchema>

export const CompareResultSchema = z.object({
  items: z
    .array(CompareItemSchema)
    .describe('Dans l’ordre des identifiants demandés'),
  best: z
    .object({
      score: z.string().uuid().nullable(),
      grossYield: z.string().uuid().nullable(),
      netYield: z.string().uuid().nullable(),
      effort: z.string().uuid().nullable(),
      pricePerM2: z.string().uuid().nullable(),
      discount: z.string().uuid().nullable(),
    })
    .describe('Identifiant de la meilleure annonce pour chaque indicateur'),
})
export type CompareResult = z.infer<typeof CompareResultSchema>
