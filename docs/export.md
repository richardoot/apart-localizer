# Export des données

`GET /export` (jeton du membre, comme toute l'API) rend un fichier en pièce jointe
(`Content-Disposition: attachment`, `Cache-Control: no-store`). Le web le propose par le bouton
« Exporter » de la liste des annonces. Il n'y a pas d'outil MCP d'export : le MCP lit déjà tout
(ADR 0014).

| Paramètre | Valeurs                               | Rôle                                                                                                                     |
| --------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `format`  | `json` (défaut), `csv`                | JSON complet et versionné, ou CSV pour un tableur                                                                        |
| `scope`   | `workspace` (défaut), `selection`     | Toutes les annonces de l'espace, tous statuts ; ou la sélection courante : les filtres de la liste (`GET /listings`)     |
| `ids`     | identifiants séparés par des virgules | Avec `selection`, restreint aux annonces cochées                                                                         |
| filtres   | ceux de `GET /listings`               | `status`, `commune`, `dpe`, `verdict`, `priceMin`… `criteriaId`, `lng`/`lat`/`radius` (sans `status` : annonces actives) |

L'export ne contient que l'espace du membre connecté. Aucune photo n'en sort (elles restent dans
le stockage privé), aucune adresse e-mail ni identifiant de connexion de membre. `members`
liste les membres actifs et les anciens membres (auteurs d'avis, de tâches, de visites), jamais
les invitations (lot 8). Le contact de l'annonceur (lot 17 : agence, interlocuteur, e-mail,
téléphone, messagerie, données d'un tiers) n'est que dans le JSON.

## CSV

Une ligne par annonce, pour Excel ou LibreOffice : séparateur `;`, encodage UTF-8 avec BOM, fins
de ligne CRLF, nombres à la française sans séparateur de milliers (`4,09`, `-361,92`), dates ISO
(`2026-11-03`), booléens `oui` / `non`. Une cellule de texte qui commencerait par `=`, `+`, `-`
ou `@` est précédée d'une apostrophe (injection de formule). Les indicateurs sont ceux de
`packages/domain`, calculés à l'export avec les hypothèses en vigueur.

Colonnes, dans l'ordre (`LISTING_CSV_COLUMNS`, `apps/api/src/export/csv.ts`) : Titre, Statut,
Portail, Lien, Commune, Quartier, Adresse, Repère, Prix (€), Honoraires d'agence (€), Surface Carrez (m²),
Pièces, Chambres, Étage, Ascenseur, Année de construction, DPE, GES, Charges annuelles (€),
Taxe foncière (€), Loyer visé (€/mois), Loyer retenu (€/mois), Prix au m² (€), Frais de notaire
(€), Travaux (€), Coût total (€), Mensualité (€), Rendement brut (%), Rendement net (%), Effort
mensuel (€), Verdict, Location, Prix cible (€), Décote nécessaire (%), Note moyenne (/5), Tâches
ouvertes, Visites, Dernière offre (€), Ajoutée le, Modifiée le, Identifiant, puis, en fin de ligne
pour ne décaler aucune colonne existante, Vérifiée le, Vue en ligne le, Dernière vérification
(lot 15), Adéquation, Raisons de l'adéquation (lot 14), Vendeur, Agence, Référence, Liens
(lot 18), Note commune (/5), Désaccords, Notes par critère (lot 20) et Décision en attente
(lot 21 : la proposition en cours, « À visiter, proposé par Richard, En attente de Chloé »).

« Vérifiée le » est la dernière vérification sur le portail, quel qu'en soit le résultat ;
« Dernière vérification » en donne le résultat (« Inchangée », « Mise à jour », « Plus en ligne »,
« Republiée », « Non vérifiée : page inaccessible » ; vide si jamais vérifiée). Les deux colonnes
du lot 14 (ADR 0024) : « Adéquation » vaut « Dans les critères », « À confirmer », « À la marge »,
« Hors critères » ou « Aucun critère actif » ; « Raisons de l'adéquation » donne le critère qui
fixe ce niveau, ses raisons chiffrées (« « Talence » : Prix +3,6 % (maximum 220 000 €, marge
5 %) ») et, le cas échéant, « Gardée dans la liste : offre en cours ». L'export de tout l'espace
(`scope=workspace`) prend toutes les annonces, hors critères comprises ; une sélection suit
l'onglet de la liste (`fit`).

Les quatre colonnes du lot 18 (ADR 0028) : « Vendeur » vaut « Agence », « Mandataire »,
« Particulier » ou « Inconnu » ; « Agence » est l'agence ou le réseau du mandataire (vide pour un
particulier), « Référence » la référence de l'annonce telle qu'enregistrée ; « Liens » donne
tous les liens de l'annonce, le principal d'abord, séparés par « | » : « Leboncoin : <lien> |
SeLoger : <lien> | Bien'ici : <lien> (plus en ligne) ». « Portail » et « Lien » restent ceux du
lien principal (le plus ancien en ligne). « Dernière vérification » peut valoir « Lien ajouté ».

Les trois colonnes du lot 20 (ADR 0030) suivent l'avis à l'aveugle, comme l'écran : elles ne
lisent que les avis visibles par le membre qui exporte. « Note commune (/5) » vaut la note
commune au dixième (« 3,6 »), « en attente » quand un avis manque ou est masqué, vide quand
personne n'a noté ; « Désaccords » cite les critères dont les notes s'écartent de 2 points ou
plus (« calme (2 points), on s’y voit (2 points) ») ; « Notes par critère » donne les notes
visibles de chacun, séparées par « | » (« Luminosité : Richard 5, Chloé 4 | Calme : Richard 4,
Chloé 2 »). « Note moyenne (/5) » reste la moyenne des notes globales visibles. Les mots par
critère et les phrases ne sont que dans le JSON.

La colonne « Coût total (€) » garde son nom depuis le lot 9, pour les tableurs qui la lisent :
c'est le **coût tout compris** de l'interface (prix affiché + frais de notaire + travaux +
mobilier, ADR 0019).

## JSON, version 1

Validé à l'écriture par `ExportDocumentSchema` (`packages/contracts/src/export.ts`) ; les nombres
non finis (rendement d'une annonce sans coût) valent `null`. Une modification incompatible du
format change `version`. Le lot 9 n'ajoute que des champs, la version reste 1 :
`indicators.metrics.furnitureValue`, et dans `indicators.targetPrice` le coût tout compris
maximal de chaque critère (`criteria[].maxTotalCost`) et l'annonce évaluée au prix cible
(`atTarget`). Le lot 11 non plus : l'instantané `listing.openDataContext` gagne `surroundings`
(quartier et équipements les plus proches, `null` tant qu'il n'a pas été calculé). Le lot 12
non plus : `listing.location.placement` (comment le repère a été placé : méthode, zone retenue,
texte reconnu, réserves ; `null` pour une annonce antérieure au lot 12), les champs
`approximate` des équipements de `surroundings` (`false` par défaut), et la colonne CSV
« Repère » (« Adresse exacte », « À la rue », « Au quartier (X) », « Commune seulement »,
« Non localisée »). Le lot 14 non plus : `criteriaFit` par annonce (niveau, critère, raisons,
« depuis » et sa cause, `kept`, détail par critère filtre par filtre) et `tolerance` de chaque
critère dans `searchCriteria` (la marge par défaut pour un critère antérieur). Le lot 15 non plus :
`listing.lastCheckedAt`, `listing.lastSeenOnlineAt` et `listing.republishedFromId` (`null` par
défaut), et `checks` par annonce (les vérifications sur le portail, de la plus récente à la plus
ancienne ; une liste vide quand un export antérieur n'en a pas) ; l'extrait-preuve d'une
vérification est court (500 caractères), téléphones et adresses e-mail masqués. Le lot 16 non
plus : `explorations` (les explorations des portails par Claude, de la plus récente à la plus
ancienne : membre, canal, dates, critères, bilan par portail, compteurs, résumé, notes, et les
lignes du compte rendu — lien, portail, titre, prix, surface, pièces, commune, quartier, résultat,
raison, niveau d'adéquation, annonce et brouillon liés, extrait court masqué ; une liste vide
quand un export antérieur n'en a pas) et `portals` de chaque critère (portails cochés, tous par
défaut). Les annonces « à valider », et celles écartées sans avoir été gardées, ne sont pas exportées (lot 34). Le CSV est inchangé.
Le lot 17 non
plus : `contact` par annonce (le contact de l'annonceur, `null` s'il n'y en a pas ou dans un
export antérieur), `agencyRequests` (les demandes à l'annonceur : message, tâches posées,
validation, envoi, référence du fil, réponses avec leurs valeurs appliquées ou proposées et un
extrait de 1 000 caractères masqué ; liste vide par défaut) et, dans chaque tâche, `field`,
`requestedAt`, `requestId`, `answeredAt` (`null` par défaut). Le CSV ne change pas : une liste de
demandes ne tient pas dans une cellule, et les coordonnées d'un tiers n'ont rien à faire dans un
tableur partagé ; les tâches cochées par une réponse comptent déjà dans « Tâches ouvertes ».
Le lot 18 non plus : `listing.sellerType` (`unknown` par défaut), `listing.sellerName`,
`listing.sellerReference` et `listing.sellerReferenceKey` (`null` par défaut), `links` par
annonce (un par portail : portail, lien et sa clé, identifiant sur le portail, prix affiché et
sa date, première vue, dernière vue en ligne, dernière vérification, hors ligne depuis, en ligne
ou non, principal ou non, origine, agence et référence lues, extrait court masqué ; le principal
d'abord ; une liste vide dans un export antérieur, où `listing.url` est alors le seul lien),
`link` de chaque vérification (le lien vérifié, `null` par défaut) et, dans les explorations, le
compteur `attached` et le résultat « rattachée d'office » des lignes du compte rendu.
Le lot 27 non plus : `sellers` par annonce (les autres agences qui vendent le même bien : type,
nom, référence et sa clé, origine, auteur, date ; une liste vide par défaut et dans un export
antérieur ; l'agence principale reste dans `listing.sellerName` et `listing.sellerReference`). Une
fiche fusionnée dans une autre (doublon) n'est pas exportée : ses liens, ses agences et son suivi
sont sur la fiche gardée. Le CSV ne change pas.
`listing.url`, `source` et `externalId` restent ceux du lien principal.
Le lot 19 garde aussi la version 1 : une annonce n'a plus d'hypothèses propres ni d'année ou de
type de location de la phase 2 (ADR 0029) ; `listing.assumptionsOverride`, `rentalPlan.year` et
`rentalPlan.leaseType` ne sont plus exportés, et les hypothèses (`assumptions.current.values`,
`history[].values`) portent `leaseType` (`unfurnished` pour une version antérieure). Un export
antérieur se relit avec `ExportDocumentSchema.parse` (les clés retirées sont ignorées) ; le CSV
ne change pas.
Le lot 20 garde aussi la version 1 (ajouts seulement) : chaque avis porte ses notes par
critère (`opinions[].scores` : clé, note de 1 à 5 ou `null` pour un mot seul, mot, date ; toutes,
critères masqués compris), `ratedAt`, `afterVisit` et `seenBefore` (valeurs par défaut pour un
export antérieur) ; `opinionSummary` par annonce (la confrontation des avis visibles, informative,
`null` par défaut) ; `opinionCriteria` (les critères de l'espace, masqués compris, dans l'ordre :
clé, libellé, aide, position, masqué, défaut ou ajouté ; liste vide par défaut) et
`opinionSettings` (`blind`, vrai par défaut). **Avis à l'aveugle** : l'export applique la règle
de l'écran au membre qui exporte ; l'avis d'un autre membre qu'il ne peut pas encore voir n'est
pas dans le fichier (ni ses notes, ni sa phrase, ni ses désaccords). C'est le choix le plus
prudent : un fichier circule plus facilement qu'un écran. Les tâches portent `details` (le
contexte d'une tâche proposée depuis « Nos avis », `null` par défaut).
Le lot 21 garde aussi la version 1 (ajouts seulement) : `decideTogether` (le réglage « Décider à
plusieurs », vrai par défaut) et `decisions` (toutes les propositions de l'espace, de la plus
récente à la plus ancienne : annonce ou brouillon visé, auteur, choix, raison, état, statut de
départ, résolution, réponses de chaque membre, dates ; une liste vide dans un export antérieur).
Une proposition ne porte aucune note d'avis. Le CSV gagne une seule colonne, en fin de ligne,
« Décision en attente ».
Le lot 32 garde aussi la version 1 (ajout seulement) : `listing.portalPhotos`, les liens https
des photos de l'annonce sur le portail (ADR 0047 ; une liste vide par défaut et dans un export
antérieur). Ce sont des liens vers le portail, pas des images : le fichier n'en contient aucune.
Le CSV ne change pas.

```text
{
  format: "apart-localizer.export",
  version: 1,
  exportedAt: ISO 8601,
  scope: "workspace" | "selection",
  workspace: { id, name },
  members: [{ id, handle, displayName }],
  assumptions: { current: AssumptionsVersion, history: AssumptionsVersion[] },
  listings: [{
    listing: Listing,                       // champs, provenance, travaux, phase 2, « vu par »
    indicators: { metrics, rentalVerdict, targetPrice },   // calculés à l'export
    opinions: Opinion[],                    // lot 20 : visibles par qui exporte, avec `scores` par critère
    opinionSummary: OpinionSummary | null,  // lot 20 : note commune, désaccords, bilan
    tasks: Task[],
    priceEvents: PriceEvent[],
    sourcePriceEvents: SourcePriceEvent[],  // lot 36 : prix des fiches fusionnées, avec leur source
    offers: Offer[],
    visits: Visit[],                        // sans `photos` ; `photoCount` seulement
    rentComparables: RentComparable[],
    checks: ListingCheck[],                 // lot 15 : date, auteur, canal, résultat, écarts, extrait
    criteriaFit: ListingCriteriaFit,        // lot 14 : adéquation aux critères actifs
    contact: ListingContact | null,         // lot 17 : contact de l'annonceur
    agencyRequests: AgencyRequest[],        // lot 17 : demandes, validation, envoi, réponses
    links: ListingLink[],                   // lot 18 : un lien par portail, le principal d'abord
    sellers: ListingSeller[]                // lot 27 : les autres agences du même bien, avec leur référence
  }],
  searchCriteria: SearchCriteria[],         // filtres, marge de tolérance, périmètre GeoJSON, portails (lot 16)
  scenarios: Scenario[],                    // de l'espace et des annonces exportées
  explorations: Exploration[],              // lot 16 : explorations des portails et lignes du compte rendu
  opinionCriteria: OpinionCriterion[],      // lot 20 : critères des avis de l'espace, masqués compris
  opinionSettings: { blind: boolean },      // lot 20 : avis à l'aveugle
  decideTogether: boolean,                  // lot 21 : réglage « Décider à plusieurs »
  decisions: ExportDecisionProposal[]       // lot 21 : propositions de l'espace et réponses
}
```

Les objets reprennent les schémas de `packages/contracts` (montants en euros, surfaces en m²,
taux en fractions, dates ISO 8601). Le fichier se relit avec `ExportDocumentSchema.parse` ; il
n'existe pas encore d'import depuis ce format.
