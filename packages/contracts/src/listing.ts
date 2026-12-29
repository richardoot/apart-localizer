import { z } from 'zod'
import { ExternalUrlSchema } from './external-url.js'
import {
  DpeClassSchema,
  FeesPayerSchema,
  ListingSourceSchema,
  ListingStatusSchema,
  LocationPrecisionSchema,
  SellerTypeSchema,
} from './enums.js'
import { PointSchema } from './geojson.js'
import { PortalPhotosSchema } from './portal-photos.js'
import { ListingPlacementSchema } from './placement.js'
import { RenovationInputSchema, RenovationSchema } from './renovation.js'
import { RentalPlanInputSchema, RentalPlanSchema } from './rental-plan.js'
import { FieldProvenanceMapSchema } from './sourced.js'
import { ListingOpenDataContextSchema } from './opendata.js'
import { withoutDefaults } from './zod-utils.js'

const euros = (what: string) =>
  z.number().min(0).nullable().default(null).describe(`${what}, en euros`)

const nullableText = (max: number, what: string) =>
  z.string().max(max).nullable().default(null).describe(what)

const nullableBool = (what: string) =>
  z.boolean().nullable().default(null).describe(what)

/**
 * Localisation d'une annonce. L'adresse saisie est celle de l'annonce ; les
 * champs normalisés et le point viennent du géocodage.
 */
export const ListingLocationInputSchema = z.object({
  addressRaw: nullableText(
    300,
    "Adresse telle qu'elle apparaît dans l'annonce ou saisie"
  ),
  addressNormalized: nullableText(
    300,
    'Adresse normalisée par le géocodeur ; ignorée quand le connecteur MCP l’envoie'
  ),
  banId: nullableText(
    64,
    'Identifiant Base Adresse Nationale, rendu par le géocodeur ; ignoré quand le connecteur MCP l’envoie'
  ),
  commune: nullableText(120, 'Commune'),
  inseeCode: nullableText(
    5,
    'Code INSEE de la commune, rendu par le géocodeur ; ignoré quand le connecteur MCP l’envoie'
  ),
  district: nullableText(
    200,
    'Quartier ou secteur cité par l’annonce, du plus large au plus fin (« Bordeaux Sud, Victoire ») ; sans adresse au numéro, il place le repère au centre du quartier reconnu. Arrêt de tram ou résidence en complément seulement'
  ),
  point: PointSchema.nullable()
    .default(null)
    .describe('Point géographique WGS 84 ; null si non géocodé'),
  precision: LocationPrecisionSchema.nullable()
    .default(null)
    .describe(
      'Précision du point : exact (au numéro), street (à la rue), district (au centre du quartier), commune (au centre de la commune) ; null si non géocodé'
    ),
})
export type ListingLocationInput = z.infer<typeof ListingLocationInputSchema>

/**
 * Localisation enregistrée : la saisie, plus la façon dont le repère a été
 * placé (lot 12), calculée par le serveur et jamais saisie.
 */
export const ListingLocationSchema = ListingLocationInputSchema.extend({
  placement: ListingPlacementSchema.nullable()
    .default(null)
    .describe(
      'Comment le repère a été placé (adresse, quartier reconnu, lieu-dit, commune, point saisi) ; null pour une annonce antérieure au lot 12'
    ),
})
export type ListingLocation = z.infer<typeof ListingLocationSchema>

/** Caractéristiques du bien, toutes facultatives : une annonce n'en donne jamais la totalité. */
export const ListingPropertyInputSchema = z.object({
  price: z.number().min(0).describe('Prix affiché FAI en euros'),
  feesAmount: euros("Honoraires d'agence en euros"),
  feesPercent: z
    .number()
    .min(0)
    .max(0.3)
    .nullable()
    .default(null)
    .describe("Honoraires d'agence en fraction du prix (0,05 = 5 %)"),
  feesPayer: FeesPayerSchema.nullable().default(null),
  surface: z
    .number()
    .positive()
    .nullable()
    .default(null)
    .describe('Surface Carrez en m² (surface de référence des calculs)'),
  surfaceTotal: z
    .number()
    .positive()
    .nullable()
    .default(null)
    .describe(
      'Surface totale au sol en m², si différente de la surface Carrez'
    ),
  rooms: z
    .number()
    .int()
    .min(0)
    .nullable()
    .default(null)
    .describe('Nombre de pièces principales'),
  bedrooms: z
    .number()
    .int()
    .min(0)
    .nullable()
    .default(null)
    .describe('Nombre de chambres'),
  floor: z
    .number()
    .int()
    .min(-2)
    .nullable()
    .default(null)
    .describe('Étage du bien (0 = rez-de-chaussée)'),
  floorsTotal: z
    .number()
    .int()
    .min(0)
    .nullable()
    .default(null)
    .describe("Nombre d'étages de l'immeuble"),
  floorLabel: nullableText(
    120,
    'Étage en texte libre tel que lu (« 3e sur 5, ascenseur »)'
  ),
  elevator: nullableBool('Ascenseur'),
  constructionYear: z
    .number()
    .int()
    .min(1000)
    .max(2100)
    .nullable()
    .default(null)
    .describe('Année de construction'),
  constructionPeriod: nullableText(
    60,
    'Époque de construction (« avant 1946 », « 1971-1990 »...)'
  ),
  dpeClass: DpeClassSchema.nullable().default(null),
  dpeConsumption: z
    .number()
    .min(0)
    .nullable()
    .default(null)
    .describe('Consommation énergie primaire en kWh/m²/an'),
  gesClass: DpeClassSchema.nullable()
    .default(null)
    .describe('Classe GES, de A à G'),
  dpeNumber: nullableText(
    20,
    'Numéro du DPE à l’observatoire ADEME (13 caractères), quand il est connu ou vérifié'
  ),
  dpeDate: z
    .string()
    .date()
    .nullable()
    .default(null)
    .describe(
      "Date du DPE (AAAA-MM-JJ) ; un DPE antérieur au 1er juillet 2021 n'est plus valable"
    ),
  heatingType: nullableText(
    80,
    'Type de chauffage (gaz, électrique, pompe à chaleur...)'
  ),
  heatingCollective: nullableBool('Chauffage collectif'),
  outdoor: nullableText(120, 'Extérieur : balcon, terrasse, jardin'),
  parking: nullableText(120, 'Stationnement : place, garage, box'),
  cellar: nullableBool('Cave'),
  orientation: nullableText(60, 'Orientation'),
  condition: nullableText(120, 'État général déclaré'),
  annualCharges: euros(
    'Charges de copropriété annuelles, total avant répartition'
  ),
  nonRecoverableChargesMonthly: euros(
    'Part des charges non récupérable sur le locataire, en euros par mois, telle que lue ou dictée ; absente, l’application l’estime à 25 % des charges annuelles / 12 et le dit (ne pas l’estimer soi-même)'
  ),
  lotsCount: z
    .number()
    .int()
    .min(0)
    .nullable()
    .default(null)
    .describe('Nombre de lots de la copropriété'),
  proceedings: nullableText(1000, 'Procédures en cours dans la copropriété'),
  votedWorks: nullableText(1000, 'Travaux votés et leur prise en charge'),
  syndic: nullableText(120, 'Syndic'),
  propertyTax: euros(
    'Taxe foncière annuelle, telle que lue ou dictée ; absente, l’application l’estime à un mois de loyer et le dit (ne pas l’estimer soi-même)'
  ),
  furnitureValue: euros('Mobilier à acheter pour louer meublé'),
})
export type ListingPropertyInput = z.infer<typeof ListingPropertyInputSchema>

/** Identité de l'annonce. */
export const ListingIdentityInputSchema = z.object({
  source: ListingSourceSchema.default('autre'),
  sourceLabel: nullableText(
    200,
    "Précision sur la source (nom de l'agence, texte libre)"
  ),
  url: ExternalUrlSchema.nullable()
    .default(null)
    .describe(
      "Lien principal de l'annonce (les autres portails sont dans ses liens, `links`) ; une URL déjà rattachée à une autre annonce de l'espace est refusée"
    ),
  externalId: nullableText(
    120,
    "Identifiant de l'annonce sur le portail du lien principal (numéro Leboncoin…) ; la référence de l'agence va dans sellerReference"
  ),
  sellerType: SellerTypeSchema.default('unknown'),
  sellerName: nullableText(
    120,
    "Nom de l'agence, ou du réseau pour un mandataire, tel que l'annonce l'écrit ; jamais le nom d'une personne (conseiller, interlocuteur : contact de l'annonceur, onglet « À faire ») ; null pour un particulier"
  ),
  sellerReference: nullableText(
    60,
    "Référence de l'annonce chez l'agence ou le mandataire, telle qu'écrite (« EX-2041 » pour « Réf. EX-2041 », « Mandat n° 2041 ») ; jamais pour un particulier ; sert à retrouver l'annonce sur les autres portails"
  ),
  title: z.string().min(1).max(300).describe("Titre court de l'annonce"),
  publishedAt: z
    .string()
    .datetime()
    .nullable()
    .default(null)
    .describe('Date de publication constatée, ISO 8601'),
  sourceUpdatedAt: z
    .string()
    .datetime()
    .nullable()
    .default(null)
    .describe('Dernière mise à jour constatée sur la source, ISO 8601'),
  description: nullableText(20_000, "Description brute de l'annonce"),
  notes: nullableText(10_000, 'Notes libres des membres'),
  // Lot 32 (ADR 0047) : les liens des photos du portail, jamais téléchargées.
  portalPhotos: PortalPhotosSchema.default([]),
})

/**
 * Entrée de création : tout ce qu'un membre, l'IA ou le MCP peuvent fournir.
 * Les sous-objets travaux et phase 2 sont facultatifs. Les hypothèses de
 * calcul (apport, taux, durée, notaire, année et type de location) sont
 * celles de l'espace, jamais celles de l'annonce (lot 19).
 */
export const ListingInputSchema = ListingIdentityInputSchema.extend({
  ...ListingPropertyInputSchema.shape,
  location: ListingLocationInputSchema.default(() =>
    ListingLocationInputSchema.parse({})
  ),
  status: ListingStatusSchema.default('to_study'),
  discardReason: nullableText(500, "Raison d'écartement"),
  renovation: RenovationInputSchema.nullable().default(null),
  rentalPlan: RentalPlanInputSchema.nullable().default(null),
  // Lot 19 (ADR 0029) : plus d'hypothèses propres à une annonce
  // (`assumptionsOverride`) ; une entrée qui en envoie encore voit la clé
  // ignorée, la colonne `listings.assumptions_override` n'est plus lue.
  fieldSources: FieldProvenanceMapSchema.default({}),
  sourceText: z
    .string()
    .max(50_000)
    .nullable()
    .default(null)
    .describe("Texte source collé ou lu par l'IA, conservé pour vérification"),
})
export type ListingInput = z.infer<typeof ListingInputSchema>
/** Forme acceptée en entrée, avant les valeurs par défaut. */
export type ListingInputRaw = z.input<typeof ListingInputSchema>

/** Mise à jour partielle : tout champ absent est laissé tel quel. */
export const ListingUpdateSchema = z
  .object(withoutDefaults(ListingInputSchema.shape))
  .partial()
export type ListingUpdate = z.infer<typeof ListingUpdateSchema>

/** Garde-fous optimistes d'une mise à jour : « je crois que l'annonce est dans cet état ». */
export const ListingUpdateGuardsSchema = z.object({
  expectedUpdatedAt: z
    .string()
    .datetime()
    .optional()
    .describe(
      "Garde-fou : `updatedAt` lu avant la modification ; refus si l'annonce a changé depuis"
    ),
  expectedPrice: z
    .number()
    .min(0)
    .optional()
    .describe('Garde-fou : prix affiché attendu en euros ; refus si différent'),
})
export type ListingUpdateGuards = z.infer<typeof ListingUpdateGuardsSchema>

/** Le corps d'un `PATCH /listings/:id` : le patch et ses garde-fous. */
export const ListingPatchSchema = ListingUpdateSchema.extend(
  ListingUpdateGuardsSchema.shape
)
export type ListingPatch = z.infer<typeof ListingPatchSchema>

/** Sépare le patch de ses garde-fous. */
export function splitListingPatch(patch: ListingPatch): {
  update: ListingUpdate
  guards: ListingUpdateGuards
} {
  const { expectedUpdatedAt, expectedPrice, ...update } = patch
  const guards: ListingUpdateGuards = {}
  if (expectedUpdatedAt !== undefined)
    guards.expectedUpdatedAt = expectedUpdatedAt
  if (expectedPrice !== undefined) guards.expectedPrice = expectedPrice
  return { update, guards }
}

export const ListingStatusChangeSchema = z.object({
  status: ListingStatusSchema,
  reason: z
    .string()
    .max(500)
    .nullable()
    .default(null)
    .describe('Raison du changement (obligatoire pour écarter)'),
  expectedStatus: ListingStatusSchema.optional().describe(
    'Garde-fou optimiste : statut attendu avant le changement ; refus si différent'
  ),
})
export type ListingStatusChange = z.infer<typeof ListingStatusChangeSchema>

/** « Vu par » un membre. */
export const ListingViewSchema = z.object({
  memberId: z.string().uuid(),
  seenAt: z.string().datetime(),
})
export type ListingView = z.infer<typeof ListingViewSchema>

/** Annonce enregistrée, telle que l'API la renvoie (sans les calculs). */
export const ListingSchema = ListingInputSchema.omit({
  sourceText: true,
}).extend({
  // Lue telle quelle : une adresse d'avant la règle http(s) n'empêche pas de lire la fiche.
  url: z.string().nullable().describe("Lien principal de l'annonce"),
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  location: ListingLocationSchema,
  renovation: RenovationSchema.nullable(),
  rentalPlan: RentalPlanSchema.nullable(),
  discardedAt: z.string().datetime().nullable(),
  createdById: z.string().uuid().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  views: z.array(ListingViewSchema).default([]),
  openDataContext: ListingOpenDataContextSchema.nullable()
    .default(null)
    .describe(
      'Dernier enrichissement par données ouvertes : prix médian DVF, recherche DPE, plafond d’encadrement, tram le plus proche'
    ),
  // Lot 15 : suivi des mises à jour (vérifications sur le portail).
  lastCheckedAt: z
    .string()
    .datetime()
    .nullable()
    .default(null)
    .describe(
      'Dernière vérification sur le portail, quel qu’en soit le résultat ; null si jamais vérifiée'
    ),
  lastSeenOnlineAt: z
    .string()
    .datetime()
    .nullable()
    .default(null)
    .describe('Dernière fois que l’annonce a été vue en ligne sur le portail'),
  republishedFromId: z
    .string()
    .uuid()
    .nullable()
    .default(null)
    .describe(
      'Annonce plus ancienne dont celle-ci est la republication (même bien) : durée en ligne et baisses se cumulent'
    ),
  // Lot 18 : la clé de comparaison de la référence, calculée par le serveur.
  sellerReferenceKey: z
    .string()
    .nullable()
    .default(null)
    .describe(
      'La référence réduite pour la comparer (majuscules, sans espaces, tirets ni points : « EX2041 ») ; calculée, jamais saisie'
    ),
})
export type Listing = z.infer<typeof ListingSchema>

/**
 * Le corps d'un `POST /listings` : l'annonce, plus le choix explicite de
 * créer malgré des doublons signalés. La création n'est jamais bloquée ;
 * `ignoreDuplicates` est journalisé pour savoir que le membre a vu l'alerte.
 */
export const ListingCreateSchema = ListingInputSchema.extend({
  ignoreDuplicates: z
    .boolean()
    .default(false)
    .describe(
      'Vrai si le membre a vu les doublons probables et choisit de créer quand même (journalisé)'
    ),
})
export type ListingCreate = z.infer<typeof ListingCreateSchema>
export type ListingCreateRaw = z.input<typeof ListingCreateSchema>

/** Sépare l'annonce de l'option `ignoreDuplicates`. */
export function splitListingCreate(body: ListingCreate): {
  input: ListingInput
  ignoreDuplicates: boolean
} {
  const { ignoreDuplicates, ...input } = body
  return { input, ignoreDuplicates }
}
