/**
 * Lot 35 (ADR 0053) : le corpus de référence des doublons. Des paires
 * d'annonces **inventées** (agences, rues, prix et textes fictifs), chacune
 * avec sa réponse : même bien, ou autre bien. Les situations reprennent ce
 * que les portails font vraiment : arrondis, champs manquants, étage lu
 * autrement, baisse de prix, deux mandats, lots voisins, textes d'agence.
 * Une nouvelle situation mal jugée s'ajoute ici avant de toucher aux poids.
 */
import type { DuplicateRow } from '../../src/index.js'

export type CorpusSide = Partial<Omit<DuplicateRow, 'id' | 'title' | 'status'>>

export interface CorpusPair {
  name: string
  same: boolean
  a: CorpusSide
  b: CorpusSide
  /** Distance entre deux repères à l'adresse, en mètres. */
  distance?: number
  /** Écart mesuré entre les deux lieux, en mètres. */
  zoneGap?: number
}

const lac =
  'Au deuxième étage d’une résidence arborée, ce trois pièces traversant profite d’un séjour de 24 m² ouvert sur une loggia plein sud. La cuisine séparée garde son carrelage d’origine. Deux chambres sur cour, dont une avec dressing, une salle de bains refaite en 2021 et un cellier. Cave voûtée et local à vélos au sous-sol.'
const lacCourt =
  'Trois pièces traversant : séjour de 24 m² ouvert sur une loggia plein sud, cuisine séparée, deux chambres sur cour dont une avec dressing, salle de bains refaite en 2021, cellier. Cave voûtée.'
const lacAutreMots =
  'Bel appartement lumineux et calme, belle pièce de vie avec extérieur, chambres au calme, cave. Proche écoles et commerces, idéal premier achat.'
const mansarde =
  'Sous les toits d’un immeuble en pierre, deux pièces mansardé avec poutres apparentes, coin nuit en mezzanine, kitchenette équipée et vue sur les clochers. Parquet en point de Hongrie, cheminée décorative, chauffage par radiateurs électriques récents.'
const formules =
  'Votre agence vous propose ce bien à visiter sans tarder. Honoraires à la charge du vendeur. Les informations sur les risques auxquels ce bien est exposé sont disponibles sur le site Géorisques. Montant estimé des dépenses annuelles d’énergie pour un usage standard : entre 900 € et 1 260 €. Contactez votre conseiller pour tout renseignement, visite virtuelle sur demande.'
const programme =
  'Nouvelle résidence intimiste de 38 logements du T2 au T4, prestations soignées, balcons filants, stationnement en sous-sol, jardin paysager en cœur d’îlot. Livraison prévue au deuxième trimestre, frais de notaire réduits, normes thermiques en vigueur.'

const photo = (host: string, name: string) => `https://${host}/${name}`
const hash = (seed: string) => seed.repeat(40).slice(0, 40)
const galerie = ['a1', 'b2', 'c3', 'd4'].map(s =>
  photo('img.exemple.invalid/large', `${hash(s)}.jpg`)
)

/** Le bien de départ : un T3 fictif, complet. */
const t3: CorpusSide = {
  price: 745_050,
  surface: 63.2,
  rooms: 3,
  commune: 'Talence',
  floor: 2,
  floorsTotal: 4,
  dpeClass: 'D',
  dpeConsumption: 214,
  dpeDate: '2025-03-14',
  constructionYear: 1968,
  lotsCount: 64,
  annualCharges: 1_234,
  propertyTax: 1_357,
  sellerType: 'agency',
  sellerName: '[Exemple] Pierres Claires',
  sellerReference: 'EX-31402',
  description: lac,
}

/** Une ligne de résultats : ce qu'un portail montre sans ouvrir la page. */
const line = (over: CorpusSide): CorpusSide => ({
  commune: 'Talence',
  rooms: 3,
  ...over,
})

export const DUPLICATE_CORPUS: readonly CorpusPair[] = [
  // --- Même bien -----------------------------------------------------------
  {
    name: 'même agence, même référence, autre portail',
    same: true,
    a: t3,
    b: { ...t3, surface: 63, sellerReference: 'EX 31402', description: null },
  },
  {
    name: 'même annonce, le même lien, prix baissé de 13 %',
    same: true,
    a: { ...t3, url: 'https://www.exemple.invalid/annonce/77' },
    b: line({
      price: 672_000,
      surface: 63,
      url: 'https://exemple.invalid/annonce/77?utm_source=mail',
    }),
  },
  {
    name: 'deux agences, tous les faits connus',
    same: true,
    a: t3,
    b: {
      ...t3,
      sellerName: '[Exemple] Agence du Parc',
      sellerReference: 'P-880',
      description: lacAutreMots,
    },
  },
  {
    name: 'deux agences, surface arrondie, peu de faits',
    same: true,
    a: line({ price: 745_050, surface: 63.2, dpeClass: 'D' }),
    b: line({ price: 745_050, surface: 63 }),
  },
  {
    name: 'deux agences, prix rond, faits d’une ligne de résultats',
    same: true,
    a: line({ price: 798_000, surface: 61, dpeClass: 'C', floor: 1 }),
    b: line({ price: 798_000, surface: 61, dpeClass: 'C' }),
  },
  {
    name: 'baisse de prix de 8 %, le reste identique',
    same: true,
    a: t3,
    b: {
      ...t3,
      price: 699_000,
      sellerName: null,
      sellerReference: null,
      description: null,
    },
  },
  {
    name: 'baisse de prix de 9 %, l’ancien prix est dans l’historique',
    same: true,
    a: {
      ...t3,
      price: 696_000,
      previousPrices: [745_050, 722_700],
      description: null,
    },
    b: line({ price: 745_050, surface: 63, dpeClass: 'D', floor: 2 }),
  },
  {
    name: 'prix net vendeur contre prix honoraires inclus',
    same: true,
    a: line({ price: 822_150, surface: 63, feesPercent: 0.05, dpeClass: 'D' }),
    b: line({ price: 783_000, surface: 63, dpeClass: 'D' }),
  },
  {
    name: 'surface au sol contre surface Carrez',
    same: true,
    a: line({
      price: 826_500,
      surface: 48.6,
      surfaceTotal: 56,
      floor: 5,
      dpeClass: 'E',
      annualCharges: 1_010,
    }),
    b: line({
      price: 826_500,
      surface: 56,
      floor: 5,
      dpeClass: 'E',
      annualCharges: 1_010,
    }),
  },
  {
    name: 'rez-de-jardin : rez-de-chaussée chez l’un, premier chez l’autre',
    same: true,
    a: { ...t3, floor: 0, description: null },
    b: line({ price: 745_050, surface: 63, floor: 1, dpeClass: 'D' }),
  },
  {
    name: 'étage lu à un près (dernier étage)',
    same: true,
    a: { ...t3, floor: 4, description: lac },
    b: {
      ...t3,
      floor: 3,
      sellerName: '[Exemple] Agence du Parc',
      sellerReference: 'P-880',
      description: lacCourt,
    },
  },
  {
    name: 'DPE refait : une classe gagnée',
    same: true,
    a: t3,
    b: {
      ...t3,
      dpeClass: 'C',
      dpeConsumption: 168,
      dpeDate: '2026-02-02',
      sellerName: null,
      sellerReference: null,
      description: lacCourt,
    },
  },
  {
    name: 'DPE refait : deux classes, prix proche',
    same: true,
    a: { ...t3, dpeClass: 'F', dpeDate: '2022-05-10', dpeConsumption: 340 },
    b: {
      ...t3,
      price: 752_700,
      dpeDate: '2026-04-01',
      sellerName: null,
      sellerReference: null,
      description: null,
    },
  },
  {
    name: 'quatre pièces dont une cloison est tombée : trois chez l’autre',
    same: true,
    a: { ...t3, rooms: 4 },
    b: {
      ...t3,
      rooms: 3,
      sellerName: '[Exemple] Agence du Parc',
      sellerReference: 'P-881',
      description: lacCourt,
      constructionYear: 1970,
    },
  },
  {
    name: 'année de construction lue autrement par deux agences',
    same: true,
    a: {
      ...t3,
      constructionYear: 1962,
      lotsCount: 23,
      annualCharges: 1_057,
      description: null,
    },
    b: {
      ...t3,
      constructionYear: 1975,
      lotsCount: 21,
      annualCharges: 1_319,
      sellerName: '[Exemple] Agence du Parc',
      sellerReference: null,
      description: lac,
    },
  },
  {
    name: 'commune absente d’un côté',
    same: true,
    a: t3,
    b: { price: 745_050, surface: 63.2, rooms: 3, dpeClass: 'D' },
  },
  {
    name: 'commune voisine : le bien est en limite',
    same: true,
    a: line({
      price: 801_900,
      surface: 71.5,
      floor: 1,
      floorsTotal: 5,
      dpeClass: 'C',
      constructionYear: 1977,
    }),
    b: line({
      commune: 'Pessac',
      price: 801_900,
      surface: 71.5,
      floor: 1,
      floorsTotal: 5,
      dpeClass: 'C',
      constructionYear: 1977,
    }),
  },
  {
    name: 'republiée par la même agence sous une nouvelle référence',
    same: true,
    a: t3,
    b: { ...t3, sellerReference: 'EX-40077' },
  },
  {
    name: 'même agence, préfixe de référence propre au portail',
    same: true,
    a: line({
      price: 837_000,
      surface: 70,
      sellerName: '[Exemple] Cabinet Lune',
      sellerReference: 'AA1-70707',
      floor: 2,
    }),
    b: line({
      price: 837_000,
      surface: 70,
      sellerName: 'Cabinet Lune',
      sellerReference: 'BB1-70707',
      floor: 2,
    }),
  },
  {
    name: 'deux agences d’un réseau, deux références',
    same: true,
    a: line({
      price: 697_500,
      surface: 67,
      dpeClass: 'F',
      annualCharges: 1_501,
      sellerName: 'Orpi',
      sellerReference: '70001',
    }),
    b: line({
      price: 697_500,
      surface: 67,
      dpeClass: 'F',
      annualCharges: 1_501,
      sellerName: 'Orpi',
      sellerReference: '70002',
    }),
  },
  {
    name: 'réseau nommé seul et l’une de ses agences, même référence, même bien',
    same: true,
    a: line({
      price: 705_000,
      surface: 66,
      floor: 2,
      sellerName: 'Orpi',
      sellerReference: '70003',
    }),
    b: line({
      price: 705_000,
      surface: 66,
      floor: 2,
      sellerName: 'Orpi Talence',
      sellerReference: '70003',
    }),
  },
  {
    name: 'autre agence, même texte recopié, prix et surface absents d’un côté',
    same: true,
    a: {
      ...t3,
      sellerName: '[Exemple] Agence du Parc',
      sellerReference: 'P-12',
    },
    b: {
      commune: 'Talence',
      rooms: 3,
      floor: 2,
      description: lacCourt,
      price: 759_000,
      surface: null,
    },
  },
  {
    name: 'photos communes, prix baissé, surface arrondie',
    same: true,
    a: line({ price: 780_000, surface: 63.2, portalPhotos: galerie }),
    b: line({
      price: 738_000,
      surface: 63,
      portalPhotos: galerie.slice(1).map(u => u.replace('/large', '/small')),
    }),
  },
  {
    name: 'la référence de l’autre annonce est citée dans le texte',
    same: true,
    a: line({
      price: 780_000,
      surface: 63,
      sellerName: '[Exemple] Agence du Parc',
      sellerReference: 'PRC20417',
    }),
    b: line({
      price: 795_000,
      surface: 63.2,
      description: 'Trois pièces en étage, cave et balcon. Réf. PRC-20417.',
    }),
  },
  {
    name: 'même date et même consommation de DPE, deux textes différents',
    same: true,
    a: {
      ...t3,
      constructionYear: 1966,
      annualCharges: 2_444,
      sellerName: '[Exemple] Agence du Parc',
      sellerReference: 'P-7',
    },
    b: {
      ...t3,
      constructionYear: 1972,
      price: 756_000,
      annualCharges: 2_357,
      description: lacAutreMots,
    },
  },
  {
    name: 'à la même adresse exacte, prix baissé de 6 %',
    same: true,
    a: {
      ...line({ price: 780_000, surface: 57.5, floor: 3 }),
      addressRaw: '12 rue de l’Exemple, 33400 Talence',
      locationPrecision: 'exact',
    },
    b: {
      ...line({ price: 744_000, surface: 57 }),
      addressRaw: '12 R. de l’Exemple',
      locationPrecision: 'exact',
    },
    distance: 0,
  },
  {
    name: 'charges et taxe foncière identiques, prix à 1 %',
    same: true,
    a: line({
      price: 810_000,
      surface: 63,
      annualCharges: 1_789,
      propertyTax: 1_135,
    }),
    b: line({
      price: 814_500,
      surface: 64,
      annualCharges: 1_789,
      propertyTax: 1_135,
    }),
  },
  {
    name: 'deux portails, presque rien de connu, chiffres ronds',
    same: true,
    a: line({ price: 723_000, surface: 55 }),
    b: line({ price: 723_000, surface: 55.1 }),
  },
  {
    name: 'prix et surface à 2 % près, rien d’autre',
    same: true,
    a: line({ price: 717_000, surface: 58 }),
    b: line({ price: 706_500, surface: 57 }),
  },
  // --- Autre bien ----------------------------------------------------------
  {
    name: 'deux T3 de la même ville, prix et surface proches',
    same: false,
    a: line({ price: 780_000, surface: 62, dpeClass: 'D' }),
    b: line({ price: 792_000, surface: 63, dpeClass: 'D' }),
  },
  {
    name: 'deux T3 proches, DPE voisins',
    same: false,
    a: line({ price: 782_700, surface: 60.5, dpeClass: 'D' }),
    b: line({ price: 783_600, surface: 61, dpeClass: 'C' }),
  },
  {
    name: 'même surface ronde, prix à 3 %',
    same: false,
    a: line({ price: 796_500, surface: 58, dpeClass: 'C' }),
    b: line({ price: 782_700, surface: 58, dpeClass: 'C' }),
  },
  {
    name: 'même surface ronde, prix à 0,5 %, mêmes pièces et DPE',
    same: false,
    a: line({
      price: 810_000,
      surface: 61,
      dpeClass: 'C',
      annualCharges: 1_267,
    }),
    b: line({
      price: 813_000,
      surface: 61,
      dpeClass: 'C',
      annualCharges: 2_600,
    }),
  },
  {
    name: 'même prix rond et mêmes pièces, surface à 2 %',
    same: false,
    a: line({ price: 813_000, surface: 74.5, dpeClass: 'D' }),
    b: line({ price: 813_000, surface: 76, dpeClass: 'D' }),
  },
  {
    name: 'même prix et même surface, étages éloignés',
    same: false,
    a: line({ price: 780_000, surface: 62, floor: 1, dpeClass: 'D' }),
    b: line({ price: 780_000, surface: 62, floor: 3, dpeClass: 'D' }),
  },
  {
    name: 'même prix, deux pièces contre quatre',
    same: false,
    a: line({ price: 723_000, surface: 62, rooms: 2 }),
    b: line({ price: 723_000, surface: 63, rooms: 4 }),
  },
  {
    name: 'appartements jumeaux du même immeuble, même agence',
    same: false,
    a: t3,
    b: { ...t3, floor: 4, price: 765_000, sellerReference: 'EX-31403' },
  },
  {
    name: 'jumeaux du même immeuble, étages voisins, même agence, textes communs',
    same: false,
    a: t3,
    b: {
      ...t3,
      floor: 3,
      price: 766_500,
      dpeConsumption: 201,
      dpeDate: '2025-03-20',
      annualCharges: 1_600,
      propertyTax: null,
      sellerReference: 'EX-31403',
    },
  },
  {
    name: 'jumeaux du même immeuble, deux agences, étages éloignés',
    same: false,
    a: t3,
    b: {
      ...t3,
      floor: 7,
      floorsTotal: 8,
      price: 798_000,
      dpeConsumption: 190,
      dpeDate: '2024-10-01',
      sellerName: '[Exemple] Agence du Parc',
      sellerReference: 'P-55',
      description: lacAutreMots,
    },
  },
  ...[
    { floor: 2, price: 636_000, surface: 74.1, ref: 'EX-1102' },
    { floor: 4, price: 687_000, surface: 72.6, ref: 'EX-1104' },
  ].map((other): CorpusPair => ({
    name: `trois lots d’un même immeuble, même agence (${other.ref})`,
    same: false,
    a: {
      ...line({ price: 681_000, surface: 73, floor: 8 }),
      addressRaw: '12 rue de l’Exemple',
      locationPrecision: 'exact',
      sellerType: 'agency',
      sellerName: '[Exemple] Pierres Claires',
      sellerReference: 'EX-1108',
    },
    b: {
      ...line({
        price: other.price,
        surface: other.surface,
        floor: other.floor,
      }),
      addressRaw: '12 rue de l’Exemple',
      locationPrecision: 'exact',
      sellerType: 'agency',
      sellerName: '[Exemple] Pierres Claires',
      sellerReference: other.ref,
    },
    distance: 0,
  })),
  {
    name: 'lots voisins d’un programme neuf, même texte et mêmes images',
    same: false,
    a: {
      ...line({
        price: 840_000,
        surface: 63.2,
        floor: 1,
        dpeClass: 'A',
        constructionYear: 2027,
      }),
      lotsCount: 38,
      description: programme,
      portalPhotos: galerie,
      sellerName: '[Exemple] Promotion Rive',
      sellerReference: 'A-102',
    },
    b: {
      ...line({
        price: 855_000,
        surface: 63.2,
        floor: 3,
        dpeClass: 'A',
        constructionYear: 2027,
      }),
      lotsCount: 38,
      description: programme,
      portalPhotos: galerie,
      sellerName: '[Exemple] Promotion Rive',
      sellerReference: 'A-302',
    },
  },
  {
    name: 'programme neuf vendu par deux agences, deux lots',
    same: false,
    a: {
      ...line({
        price: 840_000,
        surface: 63.2,
        floor: 1,
        dpeClass: 'A',
        constructionYear: 2027,
      }),
      lotsCount: 38,
      description: programme,
      portalPhotos: galerie,
      sellerName: '[Exemple] Promotion Rive',
      sellerReference: 'A-102',
    },
    b: {
      ...line({
        price: 876_000,
        surface: 66.4,
        floor: 4,
        dpeClass: 'A',
        constructionYear: 2027,
      }),
      lotsCount: 38,
      description: programme,
      portalPhotos: galerie,
      sellerName: '[Exemple] Agence du Parc',
      sellerReference: 'P-402',
    },
  },
  {
    name: 'programme neuf, un T3 et un T4 au même étage',
    same: false,
    a: {
      ...line({ price: 840_000, surface: 63.2, floor: 2 }),
      description: programme,
      lotsCount: 38,
      sellerName: '[Exemple] Promotion Rive',
      sellerReference: 'A-202',
    },
    b: {
      ...line({ price: 987_000, surface: 80.2, rooms: 4, floor: 2 }),
      description: programme,
      lotsCount: 38,
      sellerName: '[Exemple] Promotion Rive',
      sellerReference: 'A-203',
    },
  },
  {
    name: 'formules d’agence communes, deux biens différents',
    same: false,
    a: line({
      price: 780_000,
      surface: 62,
      description: `${mansarde} ${formules}`,
      sellerName: '[Exemple] Pierres Claires',
    }),
    b: line({
      price: 795_000,
      surface: 63,
      description: `${lac} ${formules}`,
      sellerName: '[Exemple] Pierres Claires',
    }),
  },
  {
    name: 'même agence, même modèle de texte, autre bien',
    same: false,
    a: {
      ...t3,
      sellerReference: 'EX-50001',
      price: 711_000,
      surface: 59,
      floor: 1,
      lotsCount: 22,
      annualCharges: 980,
      constructionYear: 1955,
      dpeDate: null,
      dpeConsumption: 240,
      propertyTax: 990,
    },
    b: { ...t3, sellerReference: 'EX-50002' },
  },
  {
    name: 'tout concorde, mais les deux lieux sont à 2 km',
    same: false,
    a: line({ price: 752_400, surface: 57.7, floor: 1, dpeClass: 'D' }),
    b: line({ price: 751_501, surface: 57.8, floor: 1, dpeClass: 'D' }),
    zoneGap: 2_100,
  },
  {
    name: 'au centre du même quartier, autres DPE et prix',
    same: false,
    a: {
      ...line({ price: 699_000, surface: 66, dpeClass: 'E' }),
      locationPrecision: 'district',
    },
    b: {
      ...line({ price: 741_000, surface: 66.3, dpeClass: 'C' }),
      locationPrecision: 'district',
    },
    distance: 0,
  },
  {
    name: 'même référence courte chez deux agences',
    same: false,
    a: line({
      price: 803_100,
      surface: 70,
      sellerName: '[Exemple] Agence A',
      sellerReference: '216',
    }),
    b: line({
      price: 781_501,
      surface: 56,
      sellerName: '[Exemple] Agence B',
      sellerReference: '216',
    }),
  },
  {
    name: 'réseau nommé seul et l’une de ses agences, même référence, autre bien',
    same: false,
    a: line({
      price: 1_200_000,
      surface: 105,
      rooms: 2,
      floor: 6,
      sellerName: 'Orpi',
      sellerReference: '1234',
    }),
    b: line({
      commune: 'Bègles',
      price: 450_000,
      surface: 41,
      rooms: 4,
      floor: 0,
      sellerName: 'Orpi Bègles',
      sellerReference: '1234',
    }),
  },
  {
    name: 'programme neuf, une seule référence pour tous les lots',
    same: false,
    a: line({
      price: 1_110_000,
      surface: 88,
      rooms: 4,
      floor: 3,
      sellerName: '[Exemple] Promotion Rive',
      sellerReference: 'RIVE-A',
    }),
    b: line({
      price: 660_000,
      surface: 44,
      rooms: 2,
      floor: 1,
      sellerName: '[Exemple] Promotion Rive',
      sellerReference: 'RIVE-A',
    }),
  },
  {
    name: 'même rue, numéros différents',
    same: false,
    a: {
      ...line({ price: 780_000, surface: 62, floor: 2 }),
      addressRaw: '12 rue de l’Exemple',
      locationPrecision: 'exact',
    },
    b: {
      ...line({ price: 792_000, surface: 63.5 }),
      addressRaw: '48 rue de l’Exemple',
      locationPrecision: 'exact',
    },
  },
  {
    name: 'communes différentes, mêmes chiffres ronds',
    same: false,
    a: line({ price: 783_000, surface: 60, dpeClass: 'D' }),
    b: line({ commune: 'Pessac', price: 783_000, surface: 60, dpeClass: 'D' }),
  },
  {
    name: 'même grande copropriété, T3 et T4',
    same: false,
    a: line({
      price: 747_000,
      surface: 62,
      lotsCount: 333,
      floor: 3,
      constructionYear: 1959,
      dpeClass: 'D',
    }),
    b: line({
      price: 781_501,
      surface: 71,
      rooms: 4,
      lotsCount: 333,
      floor: 3,
      constructionYear: 1959,
      dpeClass: 'D',
    }),
  },
  {
    name: 'même grande copropriété, deux T3 du même type, étages 2 et 6',
    same: false,
    a: line({
      price: 747_000,
      surface: 62,
      lotsCount: 333,
      floor: 2,
      constructionYear: 1959,
      annualCharges: 2_345,
    }),
    b: line({
      price: 756_000,
      surface: 62,
      lotsCount: 333,
      floor: 6,
      constructionYear: 1959,
      annualCharges: 2_345,
    }),
  },
  {
    name: 'surfaces à 15 % d’écart, même prix',
    same: false,
    a: line({ price: 745_050, surface: 54, dpeClass: 'D' }),
    b: line({ price: 745_050, surface: 63.2, dpeClass: 'D' }),
  },
  {
    name: 'prix à 40 % d’écart, même surface',
    same: false,
    a: line({ price: 570_000, surface: 63, floor: 1 }),
    b: line({ price: 828_000, surface: 63, floor: 1 }),
  },
  {
    name: 'DPE à trois classes',
    same: false,
    a: line({ price: 780_000, surface: 62, dpeClass: 'B' }),
    b: line({ price: 780_000, surface: 62, dpeClass: 'F' }),
  },
  {
    name: 'même prix et même surface ronds, année et lots éloignés, DPE voisin',
    same: false,
    a: line({
      price: 828_000,
      surface: 62,
      dpeClass: 'D',
      lotsCount: 14,
      constructionYear: 1911,
      annualCharges: 1_111,
      floorsTotal: 3,
    }),
    b: line({
      price: 828_000,
      surface: 62,
      dpeClass: 'C',
      lotsCount: 150,
      constructionYear: 1983,
      annualCharges: 2_222,
      floorsTotal: 7,
    }),
  },
]
