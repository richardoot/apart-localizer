import { z } from 'zod'
import {
  ActivityChannelSchema,
  DpeClassSchema,
  ListingStatusSchema,
  LocationPrecisionSchema,
  ObservedSellerTypeSchema,
  SellerTypeSchema,
} from './enums.js'
import { PointSchema } from './geojson.js'
import { PortalPhotosSchema } from './portal-photos.js'

/**
 * Détection de doublons : ce que l'API cherche quand une annonce est extraite
 * ou créée, et ce qu'elle répond. Les seuils vivent ici pour que la doc, les
 * tests et le MCP parlent des mêmes chiffres ; la comparaison est dans
 * `domain` (`same-listing.ts`). Lot 18 : le lien est comparé à tous les liens
 * de chaque annonce, et la même agence avec la même référence reconnaît la
 * même annonce publiée sur un autre portail.
 */

/**
 * Tolérances. Motifs : surface à ±3 %, prix à ±5 %, voisinage à 50 m avec
 * une surface à ±5 %. Contradictions fortes (ADR 0053) : deux pièces d'écart,
 * deux étages d'écart, plus de 12 % de surface, trois classes de DPE, plus de
 * 25 % de prix, deux lieux à plus de 500 m. En deçà, un écart est une
 * différence explicable (arrondi, Carrez ou habitable, baisse, DPE refait) :
 * il pèse sans écarter. Une autre agence ne compte sa référence qu'à partir de
 * quatre caractères (« 216 » chez deux agences n'est qu'une coïncidence).
 */
export const DUPLICATE_TOLERANCES = {
  surface: 0.03,
  price: 0.05,
  nearbyMeters: 50,
  nearbySurface: 0.05,
  contradictionRooms: 2,
  contradictionFloors: 2,
  contradictionSurface: 0.12,
  contradictionDpeClasses: 3,
  contradictionPrice: 0.25,
  contradictionZoneGapMeters: 500,
  otherAgencyReferenceMinLength: 4,
  /** Le préfiltre SQL : au-delà, une paire n'est comparée que si un lien ou une référence la relie. */
  prefilterSurface: 0.35,
  prefilterPrice: 0.45,
} as const

/**
 * Scores : un doublon probable n'est rendu qu'à partir de 0,5 ; à partir de
 * 0,7, l'application demande si c'est le même bien (et le formulaire bloque
 * la création tant que le membre n'a pas répondu, `ignoreDuplicates`).
 */
export const DUPLICATE_SCORES = {
  minimum: 0.5,
  blocking: 0.7,
} as const

export const DuplicateReasonKindSchema = z
  .enum([
    'same_url',
    'same_reference',
    'same_reference_other_agency',
    'same_reference_to_confirm',
    'same_address',
    'same_commune_price_surface',
    'nearby_similar',
    'reference_cited',
    'same_description',
    'same_photos',
    'same_dpe',
    'same_facts',
  ])
  .describe(
    'Motif : même lien (comparé à tous les liens de l’annonce : certain), même agence et même référence (certain, lot 18), même référence avec une agence différente ou inconnue (probable, à trancher), même agence ou même réseau et même référence avec un doute (réseau sans agence nommée, faits qui se contredisent : jamais certain), même adresse normalisée, même commune avec surface à ±3 % et prix à ±5 %, à moins de 50 m avec une surface proche ; lot 35 : référence de l’une citée dans la description de l’autre, descriptions semblables, photos du portail communes, même diagnostic DPE, ou assez de faits concordants sans autre motif'
  )
export type DuplicateReasonKind = z.infer<typeof DuplicateReasonKindSchema>

export const DUPLICATE_REASON_LABELS: Record<DuplicateReasonKind, string> = {
  same_url: 'Même lien',
  same_reference: 'Même agence, même référence',
  same_reference_other_agency: 'Même référence, autre agence',
  same_reference_to_confirm: 'Même référence, à confirmer',
  same_address: 'Même adresse',
  same_commune_price_surface: 'Même commune, surface et prix proches',
  nearby_similar: 'À moins de 50 m, surface proche',
  reference_cited: 'Référence citée dans la description',
  same_description: 'Descriptions semblables',
  same_photos: 'Photos communes',
  same_dpe: 'Même diagnostic DPE',
  same_facts: 'Faits concordants',
}

/** Les motifs qui suffisent à dire que c'est la même annonce (lot 18). */
export const CERTAIN_DUPLICATE_REASONS: readonly DuplicateReasonKind[] = [
  'same_url',
  'same_reference',
]

export const DuplicateReasonSchema = z.object({
  kind: DuplicateReasonKindSchema,
  score: z.number().min(0).max(1).describe('Vraisemblance du doublon, 0 à 1'),
  detail: z.string().max(300).describe('Explication en français'),
})
export type DuplicateReason = z.infer<typeof DuplicateReasonSchema>

/** Une annonce existante qui ressemble à celle qu'on extrait ou crée. */
export const DuplicateCandidateSchema = z.object({
  listingId: z.string().uuid(),
  title: z.string(),
  status: ListingStatusSchema,
  price: z.number().describe('Prix affiché en euros'),
  surface: z.number().nullable().describe('Surface en m²'),
  commune: z.string().nullable(),
  url: z.string().nullable(),
  score: z
    .number()
    .min(0)
    .max(1)
    .describe(
      'Vraisemblance que ce soit le même bien, tous les faits pesés ensemble'
    ),
  reasons: z.array(DuplicateReasonSchema).min(1),
  certain: z
    .boolean()
    .default(false)
    .describe(
      'Lot 18 : vrai si c’est la même annonce sans aucun doute (même lien, ou même agence identifiée et même référence, sans rien qui se contredise) : ajoute le lien à sa fiche plutôt que de créer une annonce'
    ),
  sellerType: SellerTypeSchema.default('unknown').describe(
    'Le vendeur de l’annonce existante'
  ),
  sellerName: z
    .string()
    .nullable()
    .default(null)
    .describe('L’agence ou le réseau de l’annonce existante'),
  sellerReference: z
    .string()
    .nullable()
    .default(null)
    .describe('La référence de l’annonce existante'),
  linkCount: z
    .number()
    .int()
    .min(0)
    .default(0)
    .describe('Nombre de liens (portails) de l’annonce existante'),
  differences: z
    .array(z.string().max(300))
    .default([])
    .describe(
      'Ce qui diffère malgré les motifs (étage lu autrement, DPE voisin, prix éloigné ; pour un doublon certain, même les faits contradictoires), en français'
    ),
})
export type DuplicateCandidate = z.infer<typeof DuplicateCandidateSchema>

/**
 * Lot 35 (ADR 0053) : les faits qui départagent deux annonces proches, tous
 * facultatifs. Un fait absent d'un côté ne dit rien.
 */
export const DuplicateFactsShape = {
  district: z.string().max(120).optional().describe('Quartier lu'),
  surfaceTotal: z
    .number()
    .positive()
    .optional()
    .describe('Surface au sol en m², à côté de la surface Carrez'),
  floorsTotal: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe('Nombre d’étages de l’immeuble'),
  dpeConsumption: z
    .number()
    .min(0)
    .optional()
    .describe('Consommation du DPE en kWh/m²/an'),
  dpeDate: z
    .string()
    .max(40)
    .optional()
    .describe('Date du DPE (ISO) : la même date rapproche fortement'),
  dpeNumber: z.string().max(40).optional().describe('Numéro ADEME du DPE'),
  lotsCount: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe('Nombre de lots de la copropriété'),
  annualCharges: z
    .number()
    .min(0)
    .optional()
    .describe('Charges de copropriété en euros par an'),
  propertyTax: z
    .number()
    .min(0)
    .optional()
    .describe('Taxe foncière en euros par an'),
  feesAmount: z
    .number()
    .min(0)
    .optional()
    .describe(
      'Honoraires en euros : le prix hors honoraires est aussi comparé'
    ),
  feesPercent: z
    .number()
    .min(0)
    .max(1)
    .optional()
    .describe('Honoraires en fraction du prix net vendeur (0,05 = 5 %)'),
  previousPrices: z
    .array(z.number().min(0))
    .max(50)
    .optional()
    .describe('Prix déjà affichés pour cette annonce, en euros'),
  description: z
    .string()
    .max(20_000)
    .optional()
    .describe('Description lue, comparée sans les formules d’agence'),
  portalPhotos: PortalPhotosSchema.optional().describe(
    'Liens des photos du portail : comparés, jamais téléchargés'
  ),
} as const

/**
 * Ce qu'on compare : une annonce enregistrée (par son identifiant, qui est
 * alors exclue des candidats), ou des champs libres. Au moins un critère.
 */
export const DuplicateProbeSchema = z
  .object({
    listingId: z
      .string()
      .uuid()
      .optional()
      .describe(
        'Annonce enregistrée dont on cherche les doublons (exclue des résultats)'
      ),
    url: z
      .string()
      .max(2000)
      .optional()
      .describe(
        "Lien de l'annonce (comparé à tous les liens de chaque annonce)"
      ),
    address: z.string().max(300).optional().describe('Adresse à comparer'),
    commune: z.string().max(120).optional(),
    price: z.number().min(0).optional().describe('Prix affiché en euros'),
    surface: z.number().positive().optional().describe('Surface en m²'),
    point: PointSchema.optional().describe(
      'Point GeoJSON [lng, lat] pour la recherche à moins de 50 m'
    ),
    precision: LocationPrecisionSchema.optional().describe(
      'Précision du point : seul un point à l’adresse (exact) compte pour le voisinage à 50 m ; absent = exact'
    ),
    rooms: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe(
        'Nombre de pièces : une de plus ou de moins baisse le score, deux écartent le doublon'
      ),
    floor: z
      .number()
      .int()
      .optional()
      .describe(
        'Étage (0 = rez-de-chaussée) : un étage d’écart baisse le score (rez-de-jardin, premier), deux écartent le doublon'
      ),
    dpeClass: DpeClassSchema.optional().describe(
      'Classe DPE : une ou deux classes d’écart baissent le score (DPE refait), trois écartent le doublon'
    ),
    constructionYear: z
      .number()
      .int()
      .optional()
      .describe(
        'Année de construction : un écart baisse peu le score (les agences la lisent mal)'
      ),
    sellerType: ObservedSellerTypeSchema.optional(),
    sellerName: z
      .string()
      .max(120)
      .optional()
      .describe('Agence ou réseau lus (comparés après normalisation)'),
    reference: z
      .string()
      .max(60)
      .optional()
      .describe(
        'Référence de l’annonce lue (comparée sans espaces, tirets ni points)'
      ),
    ...DuplicateFactsShape,
  })
  .refine(
    probe =>
      probe.listingId !== undefined ||
      probe.url !== undefined ||
      probe.address !== undefined ||
      probe.point !== undefined ||
      probe.reference !== undefined ||
      (probe.commune !== undefined &&
        probe.price !== undefined &&
        probe.surface !== undefined),
    {
      message:
        'Donne listingId, url, address, point, reference, ou le trio commune + price + surface',
    }
  )
export type DuplicateProbe = z.infer<typeof DuplicateProbeSchema>

/**
 * Lot 30 (ADR 0043) : Claude crée une annonce malgré un doublon probable et
 * l'application demande au membre s'il s'agit du même bien. « Oui » fusionne
 * les deux fiches ; « Non » les déclare distinctes : la paire n'est plus
 * signalée.
 */
export const DuplicateQuestionSchema = z.object({
  id: z.string().uuid().describe('La paire de fiches'),
  otherId: z.string().uuid().describe('L’autre fiche, peut-être le même bien'),
  otherTitle: z.string(),
  askedAt: z.string().datetime(),
  askedChannel: ActivityChannelSchema.describe(
    'Qui a créé la fiche malgré la ressemblance : Claude (mcp) ou l’application (web)'
  ),
})
export type DuplicateQuestion = z.infer<typeof DuplicateQuestionSchema>

/** Le membre répond « ce sont deux biens différents ». */
export const DuplicateDistinctInputSchema = z.object({
  otherId: z
    .string()
    .uuid()
    .describe('L’autre fiche de la paire, que le membre déclare distincte'),
})
export type DuplicateDistinctInput = z.infer<
  typeof DuplicateDistinctInputSchema
>
