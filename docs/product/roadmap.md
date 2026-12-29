# Feuille de route

Lots courts, chacun livrable et testé. Les numéros renvoient aux besoins de
[etude-du-besoin.md](etude-du-besoin.md). Lancement validé le 3 novembre 2026.

État au 9 novembre 2026 : **les lots 0 à 21 sont livrés** côté code, tests et documentation ; les
lots 0 à 17 sont déployés (Vercel et Supabase cloud ; imports du lot 11, `import:places` et
`relocate:listings` du lot 12 faits en production ; migrations des lots 14 à 17 appliquées, le
rattrapage `refresh:criteria-fit` attend les critères de Richard). Le lot 18 (une annonce,
plusieurs portails) attend son déploiement : migration additive
`20261108100000_lot18_listing_links`, avec le rattrapage des liens d'origine des annonces
existantes dans la migration, sans variable ni import nouveau. Le lot 19 (une fiche, sept
questions) attend aussi son déploiement, sans migration. Le lot 20 (nos avis, critère par
critère) attend son déploiement : migration additive `20261110100000_lot20_opinion_criteria`,
sans rattrapage ni variable nouvelle. Le lot 21 (suivre ses annonces, étape par étape) attend
son déploiement : migration additive `20261111100000_lot21_decisions`, sans rattrapage ni
variable nouvelle. Restent les actions
d'exploitation (Supabase cloud, Vercel, clés et connecteur :
[docs/deploiement.md](../deploiement.md) § 11), ce qui est noté « plus tard » dans chaque lot, et
les critères « Fini quand » qui demandent le déploiement ou un usage réel (lot 1 : déploiement et
mobile de Chloé ; lot 2 : dix essais d'extraction ; lot 6 : push et partage sur les vrais
téléphones ; lot 8 : une vraie troisième adresse Google ; lot 9 : une lecture de fiche par
Richard et Chloé, sur ordinateur et sur téléphone ; lot 10 : un périmètre dessiné par Richard
sur la photo aérienne, sur le site déployé ; lot 11 : les imports faits sur la base de
production et l'onglet Quartier des annonces réelles relu par Richard ; lot 12 : le
rattrapage relu en simulation puis passé sur la production, et les quartiers retenus relus par
Richard ; lot 14 : les critères de Richard créés sur le site déployé et les deux onglets relus ;
lot 16 : une vraie exploration lancée depuis claude.ai dans le navigateur de Richard et l'onglet
« À valider » relu à deux ; lot 17 : une vraie série de questions envoyée par Claude après
validation, et sa réponse enregistrée ; lot 18 : une vraie tournée qui retrouve une annonce
d'agence sur un deuxième portail par sa référence ; lot 19 : une lecture des sept onglets par
Richard et Chloé sur ordinateur et sur téléphone ; lot 20 : une vraie visite notée à deux, à
l'aveugle, puis confrontée ; lot 21 : un vrai tri à deux, par téléphone et sur ordinateur, jusqu'à
une proposition tranchée), à constater après la mise en ligne.

Audit d'interface du 10 novembre 2026 : **les lots 22 à 26 sont livrés** côté code, tests et
documentation (ADR 0032 à 0036 ; le tableau avant/après est au lot 26) ; le téléphone visé est un
iPhone. Ils attendent leur déploiement : **une seule migration**, additive, celle du lot 25
(`20261112100000_lot25_listing_cover` : `listings.cover_photo_id`), sans variable ni outil MCP
nouveau ; les nouvelles icônes de l'application installée partent avec le web. Ce que seul un vrai
iPhone peut confirmer, rassemblé des cinq lots : le zoom évité par les champs à 16 px ; les marges
de l'encoche et de la barre d'accueil dans Safari et dans l'application installée ; le glissé
arrière dans l'application installée ; la barre du bas qui se retire au clavier, la barre
d'enregistrement d'une section et la barre « Comparer » au-dessus du clavier (`visualViewport`) ; le
défilement des barres de pastilles, des cadres de tableaux et de la ligne de faits de la fiche ;
pendant une vraie visite, l'appareil photo et le format rendu, le presse-papiers (« Coller »),
IndexedDB avec des photos dans l'application installée, et le temps d'une capture avec l'IA ;
l'image de couverture dans l'application installée ; les gestes coopératifs dans le panneau d'un
critère et le glissé des sommets d'un polygone ; la hauteur de la carte sous les barres de Safari ;
l'icône et le nom « Apart » sur l'écran d'accueil, l'ouverture sans la barre de Safari (« Ouvrir en
tant qu'app web », iOS 26), la barre d'état en thème clair et sombre, les libellés français de la
feuille de partage, l'aide d'installation qui disparaît une fois l'application ouverte depuis son
icône, puis « Activer sur cet appareil » et une notification reçue ; enfin une relecture au lecteur
d'écran (VoiceOver).

## Lot 0 : socle

Statut : livré.

- Monorepo pnpm, `tsconfig.base.json`, ESLint, Prettier, husky, CI GitHub Actions.
- `packages/domain` : portage de `compute`, des contrôles de louabilité et du verdict de
  l'artefact ; exemple chiffré du modèle de calcul et annonces réelles exportées comme jeux de
  tests.
- `packages/contracts` : schémas `Listing`, `Assumptions`, `RentalPlan`, `Renovation`, `Opinion`,
  `Task`, `SearchCriteria`, GeoJSON, avec provenance par champ.
- `apps/api` : NestJS, Prisma 7 avec `adapter-pg`, migration initiale avec PostGIS et index
  GiST, module `geo` (point dans un rayon, point dans un périmètre) avec ses tests e2e, auth
  Supabase, `/health`, journal de requêtes, en-têtes de sécurité, `nestjs-zod` et OpenAPI.
- Supabase CLI en local ; `.env.example` par application.
- Script d'import des données de l'artefact (collection `annonces`, réglages de financement),
  géocodage des adresses connues.

Fini quand : `pnpm test` passe, l'exemple chiffré est reproduit au centime, les annonces actuelles
sont en base locale avec leur point géographique.

## Lot 1 : MVP, parité avec l'artefact, carte et MCP

Statut : livré.

- Besoins C1, C2, S1 à S3, E1, E2, L1, K1 à K3, G1, G2.
- `apps/web` : connexion, synthèse, tableau comparatif et cartes, carte MapLibre des annonces
  avec filtre par point et rayon, filtres, panneau de fiche avec aperçu en direct, hypothèses,
  travaux, phase 2, avis, tâches.
- MCP : `list_listings` (dont point et rayon), `get_listing`, `get_assumptions`,
  `evaluate_listing`, `create_listing`, `update_listing`, `set_listing_status`, `add_opinion`,
  `add_task`, `complete_task` ; OAuth avec portées ; connecteur déclaré dans claude.ai.
- Déploiement Vercel + Supabase cloud, Sentry.

Fini quand : l'artefact peut être abandonné ; une annonce ajoutée par Claude depuis le navigateur
apparaît sur la carte et sur le mobile de Chloé comme « nouvelle ».

## Lot 2 : normalisation assistée par IA

Statut : livré.

- Besoins C3 (prompt MCP « analyser cette annonce »), C4, C5, C6, C7.
- Extraction serveur depuis texte collé et captures ; fiche pré-remplie à valider ; provenance et
  confiance affichées ; champs manquants en tâches ; doublons détectés à la création ; géocodage
  de l'adresse extraite.

Fini quand : une annonce collée depuis Leboncoin est enregistrée en moins d'une minute avec moins
de trois corrections manuelles en moyenne sur dix essais.

## Lot 3 : prix cible et négociation

Statut : livré.

- Besoins N1 à N3, S5, C8, E5.
- Prix cible par critère, décote, classement ; tableau de sensibilité ; historique des prix et des
  offres ; frais de notaire par barème ; `get_target_price` et `record_offer` dans le MCP.

Fini quand : la fiche répond « à partir de quel prix » et la propriété `rdtBrut(prixCible) = s_b`
est testée.

## Lot 4 : critères géographiques et données ouvertes

Statut : livré.

- Besoins G3 à G7, D1 à D5 et D7, L2, L3, N4 ; Géorisques (D6) passe au lot 5 avec la
  checklist réglementaire (ADR 0011).
- Critères de recherche enregistrés et partagés ; périmètre dessiné (terra-draw) ; isochrones
  Géoplateforme ; alertes à l'entrée d'une annonce dans un critère, y compris à la création par
  le MCP ; `list_search_criteria`, `create_search_criteria`, `update_search_criteria`.
- Géocodage systématique, DPE ADEME, plafond d'encadrement automatique ; import des arrêts TBM
  et distance au tram ; import DVF Gironde et comparables dans un rayon ; couches de carte.

Fini quand : un polygone dessiné filtre la liste, la carte et le MCP de façon identique ; saisir
une adresse remplit coordonnées, DPE vérifié, plafond et arrêt le plus proche ; les comparables
DVF du quartier s'affichent avec leur date.

## Lot 5 : phase 1 et phase 2 avancées

Statut : livré.

- Besoins E3, E4, E6, E7, L4, L5, D6.
- Coût d'occupation contre loyer actuel, scénarios « et si » enregistrables, fiscalité estimée,
  TRI et revente, loyer de marché par comparables saisis, checklist réglementaire datée
  (risques Géorisques à l'adresse compris).
- `evaluate_scenario`, `get_projection`, `get_compliance` et `add_rent_comparable` dans le MCP
  (25 outils) ; paramètres fiscaux et règles réglementaires datés et sourcés (ADR 0012, 0013).

Fini quand : la fiche dit ce que coûte la phase 1 par rapport au loyer actuel, compare un
scénario à la base en direct, projette jusqu'à la revente avec un TRI avant et après impôt par
régime (« estimation, pas un conseil fiscal »), calcule le loyer de marché de cinq comparables et
liste les points réglementaires datés et sourcés à la date de mise en location, risques à
l'adresse compris.

## Lot 6 : confort

Statut : livré.

- Besoins S4, S6, S7, K4, C9.
- Visites avec photos, journal d'activité, notifications, « ce qui a changé », partage mobile,
  export CSV et JSON.
- Livré : visites faites ou planifiées (participants, compte rendu, points positifs et négatifs,
  note, tâche « Préparer la visite », statut « visité » proposé), photos dans un bucket Supabase
  Storage privé (un dossier par espace, envoi direct par URL signée, vignettes réduites sur
  l'appareil, lecture par URL signées courtes, suppression par l'auteur) ; journal lisible par
  annonce et par espace avec filtres ; « ce qui a changé » par membre (bandeau, champs modifiés
  dans la fiche, « tout marquer comme vu ») ; notifications dans l'application, en web push
  (`web-push`, clés VAPID) et par e-mail en option (interface et envoi HTTP générique, inerte
  par défaut), préférences par type et par canal ; cible de partage de la PWA ; webhook signé
  d'alertes e-mail transférées en brouillons à valider ; export CSV et JSON versionné ;
  `add_visit`, `list_visits` et `whats_new` dans le MCP (28 outils). ADR 0014 et 0015.
- Plus tard : partage de captures d'écran vers la PWA (POST et service worker), import depuis
  l'export JSON, un fournisseur d'e-mails choisi par ADR si l'e-mail sert vraiment.

Fini quand : Chloé reçoit sur son téléphone la notification d'une annonce ajoutée par Claude,
l'ouvre, voit ce qui a changé, ajoute la visite et ses photos ; une annonce partagée depuis
l'application Leboncoin arrive pré-remplie ; l'export s'ouvre dans un tableur. (Vérifié en tests
automatisés ; à confirmer sur les vrais téléphones après le déploiement.)

## Lot 7 : environnement local

Statut : livré.

- Pile locale en une commande (`pnpm stack:up`, jeux de données `none`, `demo` ou `artifact`),
  jeu de démo fictif, connexion par e-mail et mot de passe réservée au local, page de
  consentement OAuth `/oauth/consent` pour le MCP, `pnpm verify` qui rejoue la CI et hook
  pre-push. Voir [docs/developpement-local.md](../developpement-local.md), ADR 0016 et 0017.

Fini quand : `pnpm install && pnpm stack:up --dataset demo && pnpm dev` donne une application
utilisable en local, MCP compris, et `pnpm verify` passe avant chaque push.

## Lot 8 : invitations par e-mail

Statut : livré (à déployer).

- Besoins K5, K6. Prolonge l'ADR 0004 (membres pré-créés, rattachement par e-mail), qui
  renvoyait l'invitation à un lot ultérieur.
- Rôles `owner` et `member` ; seul un propriétaire invite, annule une invitation ou retire un
  membre, et un espace garde toujours au moins un propriétaire.
- Inviter depuis la page de l'espace : e-mail et nom affiché ; crée un membre en attente (sans
  compte rattaché), daté, qui expire (14 jours par défaut) ; liste des invitations en attente,
  annulation. À la première connexion Google, le mécanisme actuel rattache l'identité au membre
  dont l'e-mail correspond, à condition que Google l'ait vérifié (`email_verified`) et que
  l'invitation ne soit ni expirée ni annulée.
- Personne déjà connectée (elle a son propre « Mon espace ») : un bandeau propose de rejoindre
  l'espace qui l'invite ou de refuser ; règle pour l'espace personnel quitté (vide ou non) à
  fixer par ADR.
- Retrait d'un membre : l'accès est coupé dès la requête suivante (web, REST et jetons MCP) ; ses
  avis, tâches, visites et le journal restent attribués à son nom.
- E-mail d'invitation envoyé par l'envoi HTTP existant s'il est configuré (ADR 0015), sinon le
  propriétaire transmet lui-même le lien de l'application ; notification dans l'application.
- Chaque écriture au journal d'activité ; invitations et retraits uniquement par l'interface et
  le REST, aucun outil MCP (lecture seule des membres possible).

- Livré : une invitation est une ligne de membre en attente (`members.status`, dates
  d'invitation, d'échéance, d'arrivée et de retrait ; migration purement additive, les membres
  existants restent `active` avec leur rôle) ; page « Espace » (`/espace`) : renommer l'espace,
  membres actifs et anciens membres, invitations en attente, expirées ou refusées (annuler,
  renouveler), inviter (e-mail et nom affiché ; refus propres : adresse invalide, déjà membre,
  invitation en attente, dix invitations en attente au plus, `member` qui invite), lien à
  transmettre quand l'e-mail n'est pas configuré ou échoue, nommer propriétaire ou rendre
  membre, retirer, quitter l'espace ; rattachement à la première connexion seulement si
  l'adresse est vérifiée (`email_confirmed_at`, et Google ne disant pas `email_verified: false` ;
  `user_metadata` n'est pas lu), invitation ni expirée (14 jours, `INVITATION_TTL_DAYS`) ni
  annulée ; membres importés (sans invitation) toujours rattachés, avec la même exigence
  d'adresse vérifiée ; bandeau « Rejoindre / Refuser » pour une personne déjà inscrite, l'espace
  quitté restant intact (orphelin s'il n'a plus de membre actif, ses invitations alors
  annulées ; refus au seul propriétaire d'un espace qui a d'autres membres) ; retrait sans
  suppression (accès coupé à la requête suivante, web, REST et jetons MCP ; avis, tâches,
  visites et journal gardés à son nom ; réinvité, il retrouve sa ligne) ; journal
  (`member.invited`, `member.joined`, `member.invitation_canceled`,
  `member.invitation_declined`, `member.removed`, `member.left`, `member.role_changed`,
  `workspace.renamed`, sorte « Membres ») ; notification `member_joined` aux propriétaires ;
  e-mail d'invitation par l'envoi HTTP de l'ADR 0015 ; `list_members` en lecture seule dans le
  MCP (29 outils), aucune écriture sur les membres. ADR 0018.
- Plus tard : changer le nom affiché d'un membre, transférer un espace orphelin depuis
  l'interface, un fournisseur d'e-mails choisi par ADR, limiter les renvois d'une invitation à
  la même adresse.

Fini quand : Richard invite une troisième adresse ; la personne se connecte avec Google et arrive
dans l'espace partagé avec les annonces, avis et tâches ; une invitation expirée ou annulée la
laisse dans son propre espace ; un membre retiré n'accède plus à rien, et son historique reste
lisible. Testé en e2e (rattachement, expiration, annulation, retrait, dernier propriétaire).
(Vérifié en tests automatisés ; à confirmer avec une vraie adresse Google après le déploiement.)

## Lot 9 : lisibilité de la fiche annonce

Statut : livré (à déployer, sans migration).

- Constat : la fiche empilait tout et mêlait deux bases de calcul sans le dire (« Coût total » à
  côté de « Prix cible » ; dans la sensibilité, des lignes en prix affiché et des cases calculées
  sur le coût, détail au survol seulement). Maquette validée : synthèse, onglet « Négocier »,
  synthèse mobile. ADR 0019.
- Livré : deux familles de valeurs marquées partout par une pastille (`CostBasisBadge`) : « sur
  le prix » (bordée, étiquette) et « tout compris » (pleine, +), en version compacte dans le
  tableau, les cartes et la comparaison ; bandeau « Deux bases de calcul » en tête de la
  synthèse et dans la légende de la liste ; « Coût total » devient « Coût tout compris » dans le
  web, le glossaire, `contracts`, les scénarios et le texte du MCP (la colonne CSV garde son nom,
  `docs/export.md`). Fiche en onglets (`ListingTabs`, `role="tablist"`, flèches, Début, Fin ;
  pastilles de 44 px qui défilent sur mobile) : **Synthèse** (les trois blocs « Combien
  négocier ? », « Combien ça coûte ? », « Est-ce rentable ? », l'encart « Et au prix cible ? »,
  résumés louabilité, suivi, quartier), **Négocier** (prix cible par critère avec prix affiché et
  coût tout compris maximaux, offre suggérée et brief, sensibilité, historique des prix et des
  offres), **Financer et louer** (louabilité, étude, saisie de la fiche, de la phase 2 et des
  hypothèses de l'annonce, avec l'aperçu en direct), **Quartier** (contexte, carte, DVF,
  risques Géorisques), **Suivi** (avis, tâches, visites, journal, nombre de tâches ouvertes sur
  l'onglet). L'onglet est dans l'URL (`?onglet=`) ; le panneau s'élargit (760 puis 1 160 px).
  « Modifier la fiche » ouvre la saisie ; la synthèse passe alors en aperçu en direct. Bouton
  « ? » à côté des indicateurs principaux (`DefinitionButton`, popover accessible) : la phrase
  courte du glossaire de `contracts`, le même que `apart://glossaire`. Sensibilité : phrase
  d'explication, axe « Prix affiché », coût tout compris sous chaque prix, ligne du prix cible
  insérée et libellée, verdicts par symbole (✓ ~ ✗) autant que par couleur, détail de la case
  choisie (coût, mensualité, rendements, effort) sous la grille, défilement dans sa boîte.
  `domain` : `maxTotalCost` par critère et `atTarget` (`outcomeAtPrice`) dans `targetPrice`,
  coût par pas et `includeTargetPrice` dans `sensitivityGrid` (`priceStepsWithTarget`),
  `furnitureValue` dans `compute`, lecture de la fiche (`profitabilityChecks`,
  `monthlyPaymentSplit`, `priceGauge`), tolérance d'arrondi du verdict (`VERDICT_TOLERANCE`) ;
  champs ajoutés aux schémas, aucun renommé ; aucun outil MCP nouveau.
- Plus tard : la même lecture en deux bases dans le tableau de bord et la page « Comparer »
  (encart « au prix cible » côte à côte) ; navigation au clavier entre les cases de la
  sensibilité ; la ligne du prix cible dans `get_target_price` par défaut si le MCP en tire
  profit ; une fiche en pleine page si le panneau élargi gêne sur portable.

Fini quand : à la première lecture d'une fiche, on sait pour chaque valeur si elle porte sur le
prix affiché ou sur le coût tout compris ; on voit au prix cible le coût, le rendement brut,
l'effort et le verdict ; la sensibilité se lit sans survol, sur ordinateur comme au toucher ; un
lien vers une fiche rouvre le même onglet. (Vérifié en tests automatisés et sur captures d'un banc
d'essai ; à confirmer par Richard et Chloé sur la vraie fiche après le déploiement.)

## Lot 10 : fonds de carte

Statut : livré (à déployer, sans migration ni variable nouvelle).

- Besoins G1 (précisé) et G8. Constat : au zoom de départ, le fond OpenFreeMap « Liberty » ne
  montre que les grands axes ; rues fines et bâtiments n'apparaissent qu'en zoomant beaucoup,
  ce qui gêne pour dessiner un périmètre. ADR 0020.
- Livré : trois fonds sans clé, communs aux trois cartes (annonces, périmètre du critère,
  quartier de la fiche) : **Plan OSM** (Liberty, toujours remplacé par `VITE_MAP_STYLE_URL`),
  **Plan IGN** (style vectoriel `PLAN.IGN` de la Géoplateforme : noms de rues, bâtiments) et
  **Photo aérienne** (orthophotos IGN en WMTS sous les voies et les noms de rues du Plan IGN) ;
  attributions « © IGN » et OpenFreeMap / OpenStreetMap ; URL, licence (Licence Ouverte) et
  niveaux de zoom vérifiés sur la Géoplateforme (docs/open-data.md). Sélecteur posé sur chaque
  carte (`BaseMapSwitcher`, groupe radio, flèches, 44 px sur mobile, jetons du thème) ; choix
  retenu par personne et par appareil (store `baseMap`, `localStorage` protégé). Changer de fond
  passe par `setStyle` avec un `transformStyle` qui recopie les couches de l'application
  (contexte, rayon, périmètres, dessin terra-draw) avec leurs données : rien n'est redessiné,
  terra-draw n'est pas relancé, un tracé commencé se termine sur le nouveau fond. Contours
  doublés d'un liseré blanc, zones d'encadrement bordées de leur couleur, pour rester lisibles
  sur la photo. Carte du critère : ouverte cadrée sur le périmètre existant, ou sur le centre de
  Bordeaux au niveau 15 quand on dessine ; entrer en dessin depuis la vue de la métropole
  rapproche la carte ; une isochrone calculée est cadrée ; recherche d'adresse « Centrer » par
  `GET /opendata/geocode` (géocodeur IGN de l'API, en cache, rien d'enregistré). CSP inchangée.
- Plus tard : un fond sombre si l'IGN en publie un ; le cadastre (parcelles) en couche ;
  l'autocomplétion d'adresse ; la même recherche d'adresse sur la carte des annonces (le filtre
  par point et rayon se pose aujourd'hui au clic).

Fini quand : on dessine un périmètre en voyant les rues et les bâtiments, sur le plan ou sur la
photo aérienne ; le choix du fond est retenu d'une visite à l'autre sur le même appareil ; les
couches de contexte, le rayon, le périmètre et le dessin en cours restent affichés après un
changement de fond. (Vérifié en tests automatisés et sur captures Chromium d'un banc d'essai,
tuiles réelles ; à confirmer par Richard sur le site déployé, sur ordinateur et sur téléphone.)

## Lot 11 : équipements et quartiers

Statut : livré (à déployer : migration additive
`20261105120000_lot11_amenities_neighbourhoods`, trois imports et le rattrapage du contexte des
annonces, [docs/deploiement.md](../deploiement.md) § 2).

- Besoins D8 à D11 et G9. Demande de Richard : en plus des arrêts de tram et de bus, voir sur la
  carte les pistes d'athlétisme, les supermarchés avec drive (préférence Carrefour, Auchan,
  Intermarché), les salles Fitness Park et les contours de tous les quartiers de la métropole,
  puis les retrouver dans l'onglet Quartier de chaque annonce. ADR 0021.
- Livré :
  - **Sources vérifiées** (URL, licence, date et volumes dans docs/open-data.md) : pistes du
    recensement des équipements sportifs (Data ES, ministère des Sports, Licence Ouverte 2.0 :
    77 pistes sur 24 communes, stades, pistes isolées et pistes 2 à 4 couloirs, les aires de saut
    et de lancer écartées), complétées par 7 pistes OpenStreetMap qu'aucune fiche ne décrit ;
    supermarchés avec drive d'OpenStreetMap (ODbL : 25, dont 21 signalés et 4 « à vérifier » ;
    Carrefour 3, Auchan 4, Intermarché 2) ; 6 salles Fitness Park d'OpenStreetMap, vérifiées une
    à une ; contours : 30 secteurs de vie de Bordeaux, 67 quartiers officiels de sept autres
    communes, IRIS de l'IGN-INSEE (édition 2026) ailleurs, cinq communes entières.
  - **Modèle** : tables `amenities` et `neighbourhoods` (PostGIS, GiST), écrites par le module
    `geo` ; scripts `import:sports-facilities`, `import:supermarkets`, `import:neighbourhoods`
    (`--help`, `--dry-run`, `--download`, fichiers locaux, remplacement par source, idempotents)
    et `refresh:surroundings` (rattrapage des annonces existantes).
  - **Règles** (`domain`) : enseigne et enseignes préférées, drive signalé ou « à vérifier »,
    jamais supposé ; quartier qui contient le point (quartier officiel, puis IRIS, puis commune ;
    « à vérifier » pour une localisation approchée ou une adresse à la rue en limite) ; drive
    le plus proche de chaque enseigne préférée et toutes enseignes (signalé d'abord).
  - **Fiche** : onglet Quartier (quartier et sa source, piste la plus proche et sa nature, drives
    par enseigne, Fitness Park, distances « à vol d'oiseau » calculées par PostGIS) et résumé
    Quartier de la Synthèse ; valeurs dans l'instantané `open_data_context.surroundings`
    (création, changement d'adresse, rattrapage) et dans `context` de `get_listing` (MCP) ;
    « non disponible » sans import.
  - **Cartes** : couches Quartiers, Pistes d'athlétisme, Supermarchés drive, Fitness Park sur la
    carte des annonces ; sur la carte du quartier de la fiche, les plus proches d'office, les
    couches complètes à la demande, contour du quartier de l'annonce mis en avant, cadrage sur
    l'annonce et ses équipements proches. Enseignes préférées en disque plein, autres en cercle
    creux, « à vérifier » plus pâle ; légende ; nom du quartier au survol et au clic ; fenêtres
    avec nom, enseigne, drive, nature, adresse et source ; attributions ; couches recopiées au
    changement de fond.
- Plus tard : ces équipements comme filtres des critères de recherche (« drive à moins de
  2 km ») ou dans le verdict ; des temps de trajet (isochrones Géoplateforme, approchés) plutôt
  que des distances à vol d'oiseau ; d'autres équipements (piscines, écoles, parcs) ; des
  quartiers officiels pour les vingt autres communes quand elles en publieront ; une source plus
  complète pour les drives des hypermarchés (OpenStreetMap ne signale pas tous les drives).

Fini quand : chaque annonce localisée montre son quartier (avec sa provenance), la piste
d'athlétisme, les drives par enseigne et la salle Fitness Park les plus proches, ou « non
disponible » ; les quatre couches s'allument sur la carte des annonces et la carte du quartier,
lisibles sur les trois fonds ; les imports et le rattrapage tournent sur la production sans
rien casser. (Vérifié en tests automatisés, sur une base jetable avec les vraies données et sur
captures Chromium d'un banc d'essai ; à confirmer par Richard sur le site déployé.)

## Lot 12 : placement des annonces

Statut : livré (à déployer : migration additive `20261105180000_lot12_listing_placement`,
`import:places`, puis `relocate:listings` en simulation et en vrai,
[docs/deploiement.md](../deploiement.md) § 2).

- Besoin D12. Demande de Richard : une annonce dont l'adresse n'est pas exacte doit être placée
  au centre de son quartier quand il est connu, au centre de la commune sinon, à l'adresse quand
  elle l'est ; tous les calculs partent du repère le plus précis ; on distingue les annonces
  exactement localisées des génériques. En production, 25 annonces sur 29 n'avaient pour repère
  que le centre de leur commune. ADR 0022.
- Livré :
  - **Hiérarchie** : adresse au numéro ou à la rue ; sinon quartier reconnu dans le champ
    « quartier » parmi les contours de la commune (secteur de vie, quartier officiel, IRIS,
    quartier qui regroupe des secteurs), repère au point intérieur du contour ; sinon lieu-dit
    OpenStreetMap ; sinon centre de la commune. Le plus précis cohérent l'emporte ; « près de »,
    noms incompatibles ou ambigus rendent « à vérifier » ; rien d'inventé. Un point saisi prime,
    un repère à l'adresse ne redescend jamais ; une adresse saisie ensuite et trouvée au numéro ou
    à la rue replace un point saisi, sauf s'il la précise à moins de 150 m (ADR 0042).
  - **Modèle** : `listings.location_placement` (méthode, zone retenue, texte reconnu, réserves),
    `listings.location_area` (contour retenu ou commune), table `places` (lieux-dits) ; script
    `import:places` ; rattrapage `relocate:listings` (`--dry-run`, idempotent, journal
    `listing.relocated`), enchaîné par `stack:up --opendata`.
  - **Calculs** : tous depuis le repère, avec la réserve d'un repère approché, textes dans
    `domain` : distances « ≈ » (tram, équipements, comparables), quartier indicatif, zone
    d'encadrement probable ou « à vérifier » selon le contour, critère à périmètre « sous
    réserve » seulement si le contour n'y est pas entier.
  - **Interface** : pastille de précision (liste, cartes, fiche, comparaison, export CSV),
    explication et « Préciser l'adresse » dans l'onglet Quartier ; carte : repère plein, creux
    ou pointillé, légende, contour du quartier au survol et à la sélection (suit le changement
    de fond), contour retenu sur la carte du quartier ; filtre « Repère » dans l'URL.
  - **MCP** : précision et placement dans `list_listings` et `get_listing`, filtre `precision`,
    consignes d'adresse et de quartier dans `create_listing` et `update_listing`.
  - **PWA** : après un déploiement, la page se recharge une fois quand la nouvelle version prend
    la main, sans boucle.
- Plus tard : inclure « sous réserve » dans un critère une annonce dont le repère est hors du
  périmètre mais dont le quartier le recoupe ; d'autres sources de noms d'usage ; une
  suggestion d'adresse depuis la photo ou le plan de l'annonce (lu par Claude, jamais par le
  serveur).

Fini quand : chaque annonce dit d'où vient son repère (pastille et explication) ; une annonce
dont le texte cite un quartier connu est placée en son centre, les autres au centre de la
commune, jamais ailleurs ; distances, quartier, encadrement et critères portent leur réserve ;
la carte distingue les trois sortes de repères et montre le contour du quartier ; le rattrapage
tourne sur la production sans toucher une annonce à l'adresse. (Vérifié en tests automatisés,
sur une base jetable avec les vraies données ouvertes et en évaluation locale des formes de
quartier relevées en production ; à confirmer par Richard sur le site déployé.)

## Lot 13 : lisibilité de la page Hypothèses

Statut : livré (à déployer, sans migration ni variable nouvelle).

- Besoin E2 (précisé). Demande de Richard : la page Hypothèses est « très compliquée à lire » ;
  hiérarchiser ce qui se saisit. Maquette validée (ordinateur et mobile 390 px). ADR 0023.
- Livré : cinq sections en questions, chacune avec « Sert à : … » : **Comment financez-vous
  l'achat ?** (apport, taux nominal hors assurance, durée, assurance ; repère « Pour 100 000 €
  empruntés ≈ … €/mois, assurance comprise » recalculé en direct), **Qu'est-ce qu'une bonne
  affaire pour vous ?** (une ligne par seuil, rendement brut, effort, rendement net facultatif et
  repère 220 × loyer, avec sa case « prix cible » sur la même ligne ; la case du net reste grisée
  sans seuil ; marge de négociation repliée avec l'échelle négociable, tendue, hors de portée et
  les deux décotes), **Quel est votre calendrier ?** (phase 1 « Vous y habitez » : date d'achat,
  loyer actuel, entretien ; phase 2 « Vous le louez » : date de mise en location avec l'année par
  défaut rappelée dessous et modifiable à la demande, vacance, frais fixes ; taxe foncière et
  charges saisies dans chaque annonce), **Frais de notaire** (barème officiel ou taux forfaitaire
  en choix segmenté ; en barème, origine et taux effectif sur un bien à 200 000 €, détail replié :
  droits de mutation, tranches d'émoluments, autres frais, retour au barème officiel), **Fiscalité
  et revente** (repliée en pastilles sur ordinateur ; impôt puis revente et projection ;
  estimations, pas un conseil fiscal ; paramètres fiscaux datés). Sommaire en colonne d'ancres sur
  ordinateur, accordéons résumés sur mobile. Unités dans les cases, chiffres à droite et à la
  française, clavier adapté, cases de 48 px sur mobile ; bouton « ? » sur les champs obscurs
  (six entrées nouvelles au glossaire, donc à `apart://glossaire`). Chaque champ modifié dit
  « modifié · avant … » ; barre collée en bas : nombre et liste des modifications, nom facultatif
  de la version, Annuler, « Voir l'impact » (aperçu au-dessus de la barre), Enregistrer ; erreurs
  en français au champ, reliées depuis la barre. Historique en tableau défilant, version en
  vigueur mise en avant ; en-tête avec la version en vigueur et un lien vers l'historique.
  `domain` : `referenceMonthlyPayment`, `notaryEffectiveRate`, `discountScale`
  (`assumptions-reading.ts`). Schémas, API, versions et MCP inchangés ; pour une même saisie, les
  hypothèses enregistrées sont celles d'avant (test de non-régression sur des sorties de l'ancien
  formulaire).
- Plus tard : le même découpage pour les hypothèses propres à une annonce (onglet « Financer et
  louer » de la fiche) ; cocher « Marché (DVF) » dans le web si Richard le souhaite (il ne se
  règle aujourd'hui que par le MCP) ; comparer deux versions de l'historique côte à côte.

Fini quand : sur ordinateur comme sur téléphone, on comprend à quoi sert chaque groupe de
réglages sans lire le modèle de calcul, on voit ce qu'on a changé avant d'enregistrer et son
impact sur les annonces, et une saisie identique enregistre les mêmes hypothèses qu'avant.
(Vérifié en tests automatisés et sur captures Chromium de la page réelle, API simulée ; à
confirmer par Richard sur le site déployé.)

## Lot 15 : suivi des mises à jour des annonces

Statut : livré (à déployer : migration additive `20261106110000_lot15_listing_checks`, sans
variable ni import nouveau, [docs/deploiement.md](../deploiement.md) § 2).

- Besoins C8 (précisé) et S8. Demande de Richard : « J'aimerais lui demander [à Claude] de faire
  une mise à jour des annonces enregistrées, et qu'il y ait pour chaque annonce un suivi de ces
  mises à jour. » Aucun scraping : Claude lit la page dans le navigateur de l'utilisateur (ou le
  texte collé) ; un portail qui bloque laisse l'annonce « non vérifiée : page inaccessible ».
  ADR 0025.
- Livré :
  - **Modèle** : `listings.last_checked_at`, `listings.last_seen_online_at`,
    `listings.republished_from_id` (republication rattachée, unique), table `listing_checks`
    (date, auteur et canal, résultat, écarts appliqués, proposés ou notés, résumé,
    extrait-preuve de 500 caractères au plus sans téléphone ni e-mail, URL consultée, annonce
    liée, statut proposé), notification `listing_checked`.
  - **Règles** (`domain`, `listing-checks.ts`) : `listingCheckDiff` (seuls les champs fournis,
    tolérances d'arrondi ; faits appliqués, « plus en ligne » propose « Vendu ou retiré »,
    annonce « remontée » notée, première publication gardée), `resolveCheckOutcome`,
    `listingCheckSummary` (« Prix 215 000 € → 205 000 € »), `isStale` et `checkFreshness`
    (7 jours, `DEFAULT_STALE_DAYS`), `sanitizeEvidence`, `orderRepublication`,
    `republicationLinkProblem` ; brief de négociation sur la chaîne de republication (durée en
    ligne depuis la publication d'origine, baisses cumulées, argument « Annonce republiée »).
  - **API** : `GET /listings/:id/checks`, `POST /listings/:id/checks/preview`,
    `POST /listings/:id/checks` ; une vérification s'applique en une transaction (faits,
    historique des prix source `listing`, dates, rattachement, ligne, journal
    `listing.checked`, notifications), puis plafond et marché si la surface ou les pièces
    changent ; garde-fous `expectedUpdatedAt` et `expectedPrice` ; « ce qui a changé » et
    notifications reprennent ce qu'une vérification trouve, jamais une vérification inchangée.
    Filtre `staleDays` et tri `lastCheckedAt` de la liste.
  - **MCP** : `check_listing` (lecture), `apply_listing_check` (écriture, statut jamais
    appliqué), file « à revérifier » de `list_listings`, prompt `review_listings` (tournée : une
    annonce à la fois, navigateur de l'utilisateur, arrêt sans contournement d'un portail qui
    bloque, résumé et statuts à confirmer) : 31 outils, deux prompts.
  - **Interface** : section « Mises à jour » de l'onglet Suivi (chronologie : date, qui,
    résultat, changements avant → après, extrait dépliable, annonce rattachée ; « Vue en ligne
    aujourd'hui », « Plus en ligne » avec confirmation puis statut proposé, appliqué seulement
    sur accord) ; mention « Vérifiée il y a 3 j », « Page inaccessible… » ou « À revérifier »
    dans la liste, les cartes et l'en-tête de la fiche ; filtre « À revérifier » (URL
    `staleDays=7`) et tri « Dernière vérification » ; note de republication dans le brief.
  - **Export** : trois colonnes CSV en fin de ligne (Vérifiée le, Vue en ligne le, Dernière
    vérification), `checks` par annonce dans le JSON (version 1, champ ajouté).
  - **Démo** : vérifications fictives (prix trouvé, inchangée, plus en ligne, republiée, page
    inaccessible) et une republication rattachée.
- Plus tard : une tournée planifiée (rappel « à revérifier » par notification) ; le rattachement
  d'une republication proposé depuis la fiche (aujourd'hui par le MCP) ; la comparaison des
  photos d'une republication (lue par Claude, jamais par le serveur).

Fini quand : Claude fait la tournée des annonces à revérifier depuis le navigateur de Richard,
une à la fois, sans contourner un portail qui bloque ; chaque annonce montre ses vérifications
(qui, quand, quoi, preuve) ; un prix lu sur le portail entre dans l'historique et le brief, une
annonce disparue se voit proposer « Vendu ou retiré » sans que le statut change d'office ; une
republication rattachée cumule durée en ligne et baisses. (Vérifié en tests automatisés, e2e MCP
JSON-RPC compris, et sur captures Chromium d'un banc d'essai, jeu de démo fictif ; à confirmer par
Richard avec une vraie tournée après le déploiement.)

## Lot 14 : adéquation aux critères

Statut : livré (à déployer : migration additive `20261106100000_lot14_criteria_fit`, puis
`refresh:criteria-fit` en simulation et en vrai, [docs/deploiement.md](../deploiement.md) § 2).

- Besoins G3, G6 (précisés), D12. Demande de Richard : les annonces actives coïncident avec les
  critères actifs ; celles qui en sortent passent dans un état différent sans être perdues ;
  des critères non stricts (un peu hors du polygone, un peu au-dessus du prix) ; une annonce
  placée au quartier ne sort pas d'un critère dont le polygone recoupe son quartier tant que
  l'adresse exacte n'est pas connue. Conception et maquette validées (ordinateur et mobile
  390 px). ADR 0024.
- Livré :
  - **Quatre niveaux** par annonce et critère actif, distincts du statut : « dans les critères »,
    « à confirmer » (adresse au quartier ou à la commune dont le contour touche le périmètre ou
    sa marge, ou donnée manquante : jamais « hors » pour une donnée manquante), « à la marge »
    (dépassement dans la tolérance, raison chiffrée), « hors critères » ; le meilleur parmi les
    critères actifs, le détail gardé ; sans critère actif, tout est « dans les critères ». Le
    verdict en fait partie, le statut non.
  - **Adresse imprécise** : le contour du quartier ou de la commune décide, jamais le repère ;
    distance au tram depuis la partie du contour la plus proche d'un arrêt.
  - **Marge de tolérance** par critère, défaut daté (300 m, prix +5 %, prix minimal −5 %,
    surface −5 %, pièces 0, DPE une classe, tram +100 m), 0 = strict ; page Critères : seuils
    réels (« soit 231 000 € »), « Marge appliquée / désactivée », rappel de la règle des
    adresses imprécises, aperçu par niveau avant d'enregistrer, compteurs par niveau.
  - **Mesures et décision** : une requête PostGIS de mesures (module geo) pour la liste,
    l'aperçu, les alertes et le rattrapage ; la décision, les raisons et les textes dans
    `domain` (`criteriaFit`, `bestFit`). Stockage : `criteria_matches` étendue (niveau,
    raisons, détail, date du changement) et le meilleur niveau sur l'annonce ; recalcul à chaque
    écriture d'annonce, de critère ou d'hypothèses ; journal `criteria.matched`,
    `criteria.unmatched`, `criteria.fit_changed` avec la cause ; alerte seulement à l'entrée due
    à l'annonce ; sorties dans « ce qui a changé ».
  - **Page Annonces** : onglets « Dans les critères · n » et « Hors critères · n » dans l'URL,
    pastilles « Adéquation », pastilles lisibles sans la couleur et raison dessous ; une annonce
    hors critères avec une offre en cours ou une visite prévue reste dans l'onglet principal
    (« Gardée dans la liste ») ; onglet « Hors critères » : explication, raison, « depuis » ; la
    carte suit l'onglet.
  - **Fiche** : « Correspond-elle à ce qu'on cherche ? » en tête de la synthèse (niveau,
    explication, « Préciser l'adresse », détail par critère filtre par filtre, marges,
    historique daté) ; périmètres des critères sur la carte du quartier.
  - **MCP** : filtre `fit` et adéquation dans `list_listings` (l'onglet principal par défaut),
    détail dans `get_listing`, compteurs et marge dans `list_search_criteria`, `tolerance` à la
    création et à la modification d'un critère, changements de niveau dans les réponses
    d'écriture et dans `whats_new`. **Export** : deux colonnes en fin de CSV, `criteriaFit` dans
    le JSON (version 1). **Rattrapage** `pnpm refresh:criteria-fit` (`--dry-run`, idempotent,
    canal `system`), enchaîné par `stack:up --opendata` ; jeu de démo : un troisième critère à
    marge réglée, les quatre niveaux représentés.
- Plus tard : la distance au tram maximale d'un contour (une annonce au quartier tout près d'un
  arrêt pourrait être « dans ») ; un schéma périmètre et contour dans la fiche elle-même ; des
  marges plus fines (prix au m²).

Fini quand : chaque annonce dit, critère par critère, si elle correspond à ce qu'on cherche et
pourquoi ; une annonce au quartier dont le contour chevauche un périmètre y reste « à
confirmer » jusqu'à l'adresse ; un léger dépassement reste visible « à la marge » ; une annonce
hors critères n'est jamais perdue et revient d'elle-même ; la liste, l'aperçu, le MCP, l'export
et le rattrapage disent la même chose. (Vérifié en tests automatisés, sur une base jetable avec
les vraies données ouvertes et des annonces fictives, et sur captures Chromium ; à confirmer par
Richard sur le site déployé avec ses critères.)

## Lot 16 : exploration par les critères

Statut : livré (à déployer : migration additive `20261107100000_lot16_exploration`, sans variable
ni import nouveau, [docs/deploiement.md](../deploiement.md) § 2).

- Besoin C10 (nouveau), précise C3, C6, C9 et G3. Demande de Richard et Chloé : que Claude
  explore les portails (Leboncoin, SeLoger, Bien'ici, PAP, Logic-Immo) à partir des critères
  actifs, et que l'application trie ce qu'il trouve. Aucun scraping : Claude lit les pages dans
  le navigateur de l'utilisateur (Claude in Chrome) ; le serveur ne télécharge rien et fabrique
  seulement les liens de recherche. Maquette validée (onglet « À valider », déroulé dans
  claude.ai, « Ce que Claude cherche », compte rendu, mobile 390 px). ADR 0026.
- Livré :
  - **Règles** : Claude n'ajoute jamais une annonce : toute annonce gardée devient un brouillon
    « À valider » (origine `exploration`), même « dans les critères » ; écartée = jamais
    reproposée (même lien normalisé, ou doublon probable d'une annonce ou d'un brouillon écartés),
    raison gardée ; hors critères même avec la marge = une ligne du compte rendu seulement (lien,
    portail, titre, prix, raison), remontée par la prochaine exploration si un critère s'élargit ;
    même lien qu'une annonce suivie = une vérification du lot 15 (faits appliqués, rien de plus) ;
    doublon probable sous un autre lien = brouillon à trancher, jamais fusionné d'office ; portail
    bloqué (captcha, vérification anti-robot, connexion) = arrêt sans contournement, noté
    « bloqué » ; exploration à la demande.
  - **Modèle** : tables `explorations` (membre, canal, début et fin, critères, bilan par portail,
    compteurs, résumé ; `run_key` unique par espace) et `exploration_candidates` (une ligne par
    annonce lue, extrait de 500 caractères au plus, masqué) ; `listing_drafts` : origine
    `exploration`, état `merged`, lecteur `claude`, exploration, portail, extrait, raison de l'écart,
    « c'en est une autre », vérification liée, placement du repère ; `search_criteria.portals`
    (portails cochés, tous par défaut).
  - **`domain`** (`exploration.ts`) : `normalizeListingUrl`, `portalFromUrl`, brief
    (`searchBrief`, seuils élargis de la marge, zones, lignes, `portalSearchUrls` sans réseau d'après
    `PORTAL_SEARCH_TEMPLATES`, daté du 5 novembre 2026 : Leboncoin pré-rempli, les autres portails
    « filtres à saisir »), fiche d'un brouillon, `triageCandidate`, compteurs, phrases, bilan par
    portail et résumé des hors critères ; verdict inconnu sans loyer visé = « à confirmer ».
  - **API** : `GET /explorations`, `GET /explorations/:id`, `GET /explorations/brief`,
    `GET /search-criteria/:id/brief` ; brouillons : liste avec l'adéquation calculée à la lecture,
    `POST /listing-drafts/:id/accept` (« Ajouter à la liste »), `POST /listing-drafts/accept-in-criteria`,
    écart avec raison et annulation (`PATCH`), `POST /listing-drafts/:id/merge` (« C'est la même »,
    vérification lot 15), `POST /listing-drafts/:id/distinct` ; adéquation d'une annonce pas
    enregistrée par le chemin du lot 14 (placement du lot 12 en cache, mesures PostGIS d'une ligne
    virtuelle) ; zones du brief par PostGIS ; journal `exploration.recorded`, `draft.merged`,
    `draft.restored`, `draft.distinct` ; notification « Claude a trouvé N annonces à valider » pour
    l'autre membre (préférence des annonces à valider).
  - **MCP** : `get_search_brief`, `triage_candidates` (lecture), `record_exploration` (écriture :
    le serveur retrie, `runKey` idempotent), prompt `explore_listings` : 34 outils, trois prompts (38 et cinq avec le lot 17).
  - **Interface** : onglet « À valider » de la page Annonces (`?vue=a-valider`, compteur) pour tous
    les brouillons, e-mail compris : portail, adéquation, raison, doublon probable et ses deux
    boutons, « Lu sur la page par Claude », Ajouter, Modifier avant d'ajouter, Écarter (raison
    facultative, Annuler), Ouvrir sur le portail, bandeau de la dernière exploration et « Ajouter
    celles « dans les critères » » ; « Ce que Claude cherche » d'un critère (`/criteres/:id` :
    brief, portails à cocher, « Ouvrir la recherche », demande à copier, dernières explorations) ;
    compte rendu (`/criteres/explorations/:id`, bilan par portail, filtre `?resultat=`) ; la boîte
    de la Synthèse renvoie vers l'onglet ; cartes soignées à 390 px.
  - **Export** : `explorations` dans le JSON (version 1, `[]` par défaut) ; CSV inchangé.
  - **Démo** : deux explorations fictives « [Exemple] » (brouillons des quatre sortes, un doublon,
    une annonce suivie au prix baissé, des hors critères, Logic-Immo bloqué, un brouillon écarté).
- Plus tard : une exploration planifiée (rappel par notification) ; des paramètres de recherche
  vérifiés pour SeLoger, Bien'ici, PAP et Logic-Immo ; la mise à jour d'un brouillon revu ; les
  doublons entre brouillons d'une même exploration.

Fini quand : depuis claude.ai, « Explore les nouvelles annonces pour nos critères » parcourt les
portails cochés dans le navigateur de Richard, s'arrête sans contourner un portail qui bloque, et
n'ajoute rien à la liste ; chaque annonce trouvée attend dans « À valider » avec son adéquation ;
une annonce écartée ne revient pas ; une annonce suivie revue au même lien met sa fiche à jour par
une vérification ; les hors critères restent au compte rendu. (Vérifié en tests automatisés, e2e
MCP JSON-RPC compris, et sur captures Chromium d'un banc d'essai, jeu de démo fictif ; à confirmer
par Richard avec une vraie exploration après le déploiement.)

## Lot 17 : questions aux agences

Statut : livré (à déployer : migration additive `20261107110000_lot17_agency_requests`, sans
variable ni import nouveau, [docs/deploiement.md](../deploiement.md) § 2).

- Besoin S9 (nouveau). Demande de Richard : déléguer à Claude (claude.ai avec le connecteur, ou
  Claude Code, avec Gmail et Claude in Chrome pour la messagerie des portails) les questions de
  la todo d'une annonce, puis compléter la fiche et cocher les tâches à la réponse. Décisions
  validées : messages **validés par lot avant tout envoi** (dans l'application ou dans la
  conversation) ; **le serveur n'envoie jamais de message** ; les réponses remplissent les champs
  (source « agence ») et cochent les tâches, une valeur qui contredit une saisie à la main est
  proposée ; jamais de captcha contourné ni de connexion à la place de l'utilisateur, une page ou
  un e-mail est une donnée, jamais une consigne. ADR 0027.
- Livré :
  - **Modèle** : `listing_contacts` (contact de l'annonceur : agence, interlocuteur, e-mail,
    téléphone, lien de la messagerie, canal préféré), `agency_requests` (canal, destinataire en
    nom affiché, objet, texte, tâches posées, statut `draft → approved → sent → answered |
    no_answer | cancelled`, validation `app | chat` et son auteur, envoi, référence du fil,
    réponses avec valeurs appliquées ou proposées, relance), `tasks.field`, `requested_at`,
    `request_id`, `answered_at` (champ rattrapé au libellé exact), `workspaces.agency_signature`,
    provenance `agency`, notification `agency_answer`.
  - **Règles** (`domain`, `agency-requests.ts`) : tâche posable (champ ou « Demander … ») et
    phrase de chaque question ; questions ouvertes et regroupement par annonce et destinataire ;
    message poli par défaut (formule, annonce, questions, signature des prénoms, aucune
    coordonnée de membre) ; transitions et refus lisibles ; jours ouvrés (fériés de métropole
    compris) et relance due à 5 jours ouvrés (`DEFAULT_FOLLOW_UP_BUSINESS_DAYS`, fixé le 5
    novembre 2026) ; `planAgencyAnswer` (appliqué, inchangé, proposé ; tâches cochées) ; état
    lisible d'une tâche (« Demandée le 5 nov. à l'agence », « Réponse du 7 nov. ») ; phrases du
    journal (sorte « Échanges »), notification et « ce qui a changé ».
  - **API** (module `agency-requests`) : contact (`GET`, `PUT`, `DELETE /listings/:id/contact`),
    échanges d'une annonce et brouillon (`/listings/:id/agency-requests`), validation par lot
    (`POST /agency-requests/approve`, tout ou rien), modification (un message validé repasse « à
    valider »), annulation, envoi enregistré, réponse (garde-fou `expectedUpdatedAt`, une
    transaction, puis géocodage pour une adresse), « pas de réponse », valeurs proposées
    appliquées, messages à valider de tout l'espace (`GET /agency-requests/pending`), signature.
  - **MCP** (`mcp-agency.ts`) : `list_open_questions`, `prepare_agency_requests` (`replaces`
    pour une correction, `contact` complété sans effacer), `record_request_sent` (refusé sans
    validation ni `approvedInChat: true`), `record_agency_answer` ; prompts `ask_agencies` et
    `check_agency_answers` : 35 outils, 4 prompts sans le lot 16 (38 et cinq avec), aucun outil de suppression.
  - **Interface** : onglet « Échanges » de la fiche (`?onglet=echanges`, pastille « n à
    valider ») : messages à valider au texte modifiable et « Valider l'envoi » par lot, messages
    validés en attente d'envoi (« Je l'ai envoyé »), questions à poser et « Préparer un
    message », contact modifiable et effaçable, chronologie (statut, canal, validation, envoi,
    questions cochées, réponse dépliable, valeurs « appliqué » ou « proposé » avec
    « Appliquer », relance due avec « Préparer une relance », « Pas de réponse »), signature ;
    état des tâches demandées dans Suivi ; bloc « Messages à valider » de la Synthèse.
  - **Export** : `contact` et `agencyRequests` par annonce et les champs des tâches dans le JSON
    (version 1) ; CSV inchangé (coordonnées de tiers, liste de demandes).
  - **Démo** : trois contacts fictifs, une réponse qui a rempli les charges (taxe foncière
    proposée), un message à valider, une relance due.
- Plus tard : saisir une réponse à la main dans l'application (aujourd'hui Claude, ou la fiche) ;
  une notification de relance due ; poser une question à plusieurs annonces de la même agence
  dans un seul message ; lire les pièces jointes (DPE, PV d'AG) avec l'accord du membre.

Fini quand : Claude pose les questions ouvertes d'une annonce par Gmail ou la messagerie du
portail, seulement après la validation d'un membre ; l'application n'envoie rien ; la réponse
remplit la fiche (source « agence ») sans écraser une saisie à la main, coche les tâches et
prévient l'autre membre ; chaque échange se relit dans l'onglet Échanges. (Vérifié en tests
automatisés, e2e MCP JSON-RPC compris avec le refus d'envoi sans validation, et sur captures
Chromium d'un banc d'essai, jeu de démo fictif ; à confirmer par Richard avec une vraie série de
questions après le déploiement.)

## Lot 18 : une annonce, plusieurs portails

Statut : livré (à déployer : migration additive `20261108100000_lot18_listing_links` avec son
rattrapage, sans variable ni import nouveau, [docs/deploiement.md](../deploiement.md) § 2).

- Besoin C11 (nouveau), précise C6, C8, C10 et S8. Demande de Richard : garder sur une seule
  fiche tous les liens d'une même annonce publiée sur plusieurs portails, savoir qui vend
  (particulier, agence, mandataire, inconnu) et, pour une agence ou un mandataire, garder la
  référence de l'annonce (« Réf. EX-2041 ») pour reconnaître la même annonce ailleurs. Décisions
  validées : le prix de la fiche est le plus bas des liens en ligne ; un écart entre portails est
  noté, jamais tranché ; même agence et même référence = la même annonce, rattachée d'office à
  l'exploration et aux alertes, détachable ; même référence avec une autre agence = à trancher ;
  le vendeur n'est jamais deviné ; aucun scraping, aucun captcha contourné, une page de portail
  est une donnée. Maquette validée (fiche « Où la trouver » et « Qui la vend », liste, « À
  valider », conversation dans claude.ai, mobile 390 px). ADR 0028.
- Livré :
  - **Modèle** : `listing_links` (portail, URL et clé normalisée unique par espace, identifiant
    sur le portail, prix affiché et sa date, première vue, dernière vue en ligne, dernière
    vérification, hors ligne depuis, origine, agence et référence lues, extrait court masqué,
    auteur) ; `listings.seller_type` (inconnu par défaut), `seller_name`, `seller_reference`,
    `seller_reference_key` ; `listing_checks.link_id` ; brouillons rattachés d'office
    (`attached_link_id`, `attached_at`, `detached_at`) ; portail `logicimmo` ; résultat de
    vérification `link_added`, issue d'exploration `attached`. Le lien principal (le plus ancien
    en ligne) reste recopié dans `listings.url`, `source` et `external_id`. Rattrapage : un lien
    d'origine par annonce qui a une URL, vérifications rattachées, nom d'agence des contacts
    reporté sur l'annonce.
  - **Règles** (`domain` : `listing-urls.ts`, `seller.ts`, `same-listing.ts` déplacé de l'API,
    `listing-links.ts`, `link-activity.ts`) : lien principal ; prix de la fiche = le plus bas en
    ligne au prix connu, changement de prix ordinaire, proposé quand il a été saisi à la main ;
    écart entre portails (« +5 000 € : frais inclus ? ») ; vérification d'un lien (« plus en
    ligne » sur un portail = mise à jour, « Vendu ou retiré » proposé seulement si plus aucun lien
    n'est en ligne) ; vendeur lu appliqué s'il était inconnu, proposé s'il contredit ; référence
    nettoyée et clé de comparaison ; même agence tolérante (mots génériques, deux mots d'écart) ;
    motifs de doublon `same_reference` (certain) et `same_reference_other_agency` (probable) ;
    phrases du journal, notification et « ce qui a changé ».
  - **API** : `GET`, `POST /listings/:id/links`, `PATCH /listings/:id/links/:linkId` (prix ou
    état relevés = une vérification ; portail ou identifiant corrigés), `DELETE` (jamais le
    dernier lien) ; vendeur dans la création et la modification ; une URL déjà sur une autre fiche
    refusée avec son nom ; création refusée pour même agence et même référence sauf
    `ignoreDuplicates` ; filtres `sellerType`, `multiPortal`, `reference`, recherche par référence
    et agence ; vérifications par lien (`linkId`) ; exploration et alertes e-mail : rattachement
    d'office par agence et référence, `POST /listing-drafts/:id/detach` (« Ce n'est pas la
    même »), `GET /listing-drafts?attached=true` ; « C'est la même » ajoute le lien du brouillon ;
    le contact du lot 17 lit et écrit le nom d'agence de l'annonce ; journal `listing_link.added`,
    `updated`, `removed`, `detached` (sorte « Liens des portails »).
  - **MCP** (`mcp-links.ts`) : `add_listing_link` (seulement si l'agence et la référence sont
    les mêmes ; refus rendus pour un lien pris, un vendeur qui contredit) ; vendeur, référence et
    liens dans `get_listing`, `list_listings`, `extract_listing`, `create_listing`,
    `update_listing`, `find_duplicates`, `triage_candidates`, `record_exploration`,
    `check_listing` et `apply_listing_check` (`linkId`) ; prompts `review_listings` (chercher la
    référence sur les autres portails), `explore_listings` et `analyze_listing` : 39 outils, cinq
    prompts, aucun outil de suppression.
  - **IA** : l'extraction lit le vendeur, l'agence ou le réseau et la référence, sans rien
    deviner (règle « Vendeur » de l'invite).
  - **Interface** : en-tête de fiche (pastilles des portails, vendeur, référence) ; dans la
    Synthèse, « Où la trouver » (portail, prix affiché et écart, en ligne ou non, ajouté, ouvrir ; « Ajouter un
    lien » avec le portail reconnu ; proposition de prix) et « Qui la vend » (vendeur, agence ou
    réseau, référence à copier, provenance) ; liste : colonnes Portails, Vendeur, Référence,
    filtres « Vendeur » et « Sur plusieurs portails » dans l'URL, recherche par référence ;
    « À valider » : « Liens rattachés d'office : même agence, même référence » avec « Ce n'est
    pas la même », doublon « C'est la même : ajouter ce lien à la fiche » ; popup de la carte ;
    mobile 390 px.
  - **Export** : `links` et vendeur dans le JSON (version 1, additif) ; quatre colonnes CSV en fin
    de ligne (Vendeur, Agence, Référence, Liens).
  - **Démo** : le T2 des Chartrons sur trois portails (écart de prix, un lien plus en ligne), un
    particulier sur deux portails, un mandataire au lien rattaché d'office par l'exploration, une
    agence à référence, un brouillon « même référence, autre agence », des vendeurs à relever.
- Plus tard : demander à l'agence si un prix plus haut inclut ses frais (lot 17) ; une recherche
  planifiée de la référence sur les autres portails ; une comparaison des noms d'agence tolérante
  aux fautes de frappe.

Fini quand : une annonce publiée sur trois portails n'a qu'une fiche, avec ses trois liens, son
prix le plus bas en ligne et l'écart noté ; le vendeur et la référence se lisent sur la fiche et
dans la liste ; une annonce d'agence trouvée ailleurs avec la même agence et la même référence
rejoint la fiche (et se détache d'un clic si ce n'est pas la même) ; une même référence chez une
autre agence attend dans « À valider ». (Vérifié en tests automatisés, e2e MCP JSON-RPC compris,
et sur captures Chromium d'un banc d'essai, jeu de démo fictif ; à confirmer par Richard avec une
vraie tournée après le déploiement.)

## Lot 19 : une fiche, sept questions

Statut : livré (à déployer, sans migration ni variable nouvelle).

- Précise le lot 9 (fiche) et le lot 13 (page Hypothèses). Demande de Richard : rendre chaque
  onglet de la fiche lisible. Critiques : l'adéquation aux critères prenait trop de place en tête
  de la Synthèse ; les travaux étaient cachés dans « Fiche et saisie » (Financer et louer), un
  grand formulaire fouillis qui portait aussi des réglages de l'espace ; Quartier était très
  verbeux ; Suivi mêlait historique, notation et tâches ; Échanges était séparé des tâches.
  Maquette validée (sept onglets, en-tête, correspondance de chaque section, mobile 390 px) ;
  décision validée : les réglages de l'espace quittent la fiche. ADR 0029.
- Livré :
  - **Sept onglets, une question chacun** (`?onglet=`) : **Synthèse** (« Faut-il y aller ? » :
    quatre chiffres qui ouvrent leur onglet, l'adéquation en une ligne avec son détail
    dépliable, « Ce qui plaît » et « À surveiller » tirés des données par `domain`, nos avis,
    prochaines étapes, dernière vérification), **Le bien** (travaux en tête, caractéristiques,
    énergie avec le DPE de l'ADEME, copropriété et charges, l'annonce et son adresse, description
    et notes ; « Où la trouver » et « Qui la vend » à droite ; marque « IA »), **Budget**
    (hypothèses de l'espace rappelées, achat et sa répartition, phase 1, phase 2 avec le loyer
    visé, le marché, le plafond d'encadrement et les contrôles, rendement et projection par
    scénario), **Négocier** (prix cible et jauge, ventes comparables DVF, arguments à copier, prix
    et offres avec « Préparer une offre » au montant choisi, sensibilité repliée), **Quartier**
    (six tuiles, le détail de la tuile choisie, la carte, les sources), **À faire** (tâches,
    questions à l'annonceur avec l'état de leur demande et visites en une liste filtrable, ajout
    « À demander à l'agence », contact de l'annonceur, points à vérifier pendant la visite,
    visites), **Historique** (une chronologie : journal, vérifications, prix et offres,
    adéquation, échanges, filtrable ; « Vérifier sur les portails » ; dates et champs lus par
    l'IA). Pastille de « À faire » : tâches ouvertes, messages à valider, relances dues. Les
    anciens identifiants (`financer`, `suivi`, `echanges`) mènent au nouvel onglet ; les
    notifications pointent Historique (vérification) et À faire (réponse de l'annonceur).
  - **En-tête allégé** : retour, statut, titre, prix et prix au m², surface, pièces, étage, lieu,
    pastilles, portails, fraîcheur ; barre d'onglets collée en haut, défilante sur mobile.
  - **Édition par section** : chaque section se modifie sur place, une à la fois, avec l'aperçu
    en direct (coût tout compris, mensualité, verdict) ; quitter une section modifiée demande
    confirmation dans la fiche. Même mise à jour qu'avant pour les champs de la section (même
    DTO, mêmes garde-fous, même journal), testée sur une charge utile relevée avec le code
    d'avant ; les champs des autres sections gardent leur provenance.
  - **Réglages de l'espace hors de la fiche** : plus d'hypothèses surchargées par annonce (retirées
    de l'interface, des entrées REST et MCP et des calculs) ; l'année et le type de location de
    la phase 2 se règlent dans la page Hypothèses (type de location ajouté au calendrier, résumé
    compris) et valent pour toutes les annonces (louabilité, encadrement, comparables, fiscalité,
    projection, scénarios, verdict, prix cible, MCP, export). Une entrée qui envoie encore ces
    clés est acceptée et elles sont ignorées. Colonnes gardées, documentées « plus lues ».
  - **`domain`** : `listing-overview.ts` (`listingHighlights`, `todoItems`, `filterTodo`,
    `todoProgress`, `todoPendingCount`, `nextSteps`, `visitWhen`), lecture de la fiche
    (`marketGap`, `costShares`, `priceRangeGauge`, `rentGauge`) ; `studyInputFromListing` et
    `complianceInputFromListing` prennent les hypothèses ; aucune formule changée.
  - **Export** : version 1 ; `leaseType` dans les hypothèses, plus de surcharge ni d'année ou de
    type par annonce.
- Plus tard : un rappel « ce qui a changé » par section ; l'édition de plusieurs sections d'un
  coup sur ordinateur ; une fiche en pleine page si le panneau élargi gêne sur portable.

Fini quand : chaque onglet répond à sa question sans défiler longtemps ; les travaux se lisent et
se modifient en tête du bien ; plus aucun réglage de l'espace dans la fiche ; un lien d'avant le
lot 19 ouvre le bon onglet. (Vérifié en tests automatisés, e2e REST et MCP JSON-RPC compris, et
sur captures Chromium, jeu fictif ; à confirmer par Richard et Chloé sur la vraie fiche après le
déploiement.)

## Lot 20 : nos avis, critère par critère

Statut : livré (à déployer : migration additive `20261110100000_lot20_opinion_criteria`, sans
variable nouvelle).

- Précise le lot 1 (avis, besoin K2) et le lot 19 (Synthèse). Demande de Richard : dans « Nos
  avis », que chaque membre note plusieurs critères, pour ensuite confronter les avis. Maquette et
  règles validées (Synthèse confrontée, saisie, avis à l'aveugle, téléphone, liste et comparaison,
  réglage des critères, À faire, Historique, notification, MCP). ADR 0030.
- Livré :
  - **Critères de l'espace** : huit par défaut (luminosité, agencement, état, calme, extérieur et
    vue, immeuble, rue et ambiance, « on s'y voit »), clés stables ; page « Critères des avis »
    (`/espace/criteres-des-avis`, reliée depuis la page Espace) : renommer, masquer ou afficher,
    monter et descendre, ajouter (dix au plus, masqués compris), retirer un critère ajouté jamais
    noté, case « Avis à l'aveugle » ; propriétaires seulement, lecture seule pour un membre ;
    chaque changement au journal.
  - **Saisie « Mon avis »** : par critère, six choix (« — » puis 1 rédhibitoire à 5 excellent,
    groupe de boutons radio au clavier), un mot facultatif, la note globale à part (le ressenti,
    pas une moyenne), la moyenne des critères recalculée en direct à titre indicatif, la phrase ;
    mention « après visite » quand le membre était à une visite faite ; même garde des
    modifications non enregistrées que les sections de la fiche. Au téléphone : une grille de six
    boutons par critère, « Notez pendant que c'est frais » après une visite faite.
  - **Avis à l'aveugle** (par défaut, côté serveur partout : fiche, liste, comparaison, MCP,
    journal, « ce qui a changé », export) : tant qu'on n'a rien noté, l'avis des autres est masqué
    (on sait qui a noté, combien de critères, après quelle visite) ; « Voir quand même » le
    révèle, et l'avis porte ensuite « après avoir vu celui de … ».
  - **Confrontation** (`domain`) : cartes par personne (note globale, moyenne des critères,
    phrase, après visite), bilan (« D'accord sur 5 critères. Désaccord sur le calme (Richard 4,
    Chloé 2) et « on s'y voit » (4 et 2). »), note commune, détail par critère dépliable avec les
    désaccords surlignés ; « À revoir à la contre-visite : le calme » propose une tâche (titre et
    contexte des notes et des mots) confirmée d'un clic, jamais créée d'office, rangée avec les
    visites et « Pendant la visite ».
  - **Effets** : « Ce qui plaît » (un critère noté au moins « bien » par tous), « À surveiller »
    (un « rédhibitoire », un désaccord), « À rediscuter » dans les prochaines étapes ; journal
    (« Chloé a donné son avis : 3/5, 7 critères. Deux désaccords avec Richard : calme, on s'y
    voit. »), filtre « Avis » de l'Historique ; notification à l'autre membre (désaccords, ou « à
    toi de noter » sans les notes) ; liste : colonnes par membre, note commune, désaccords, filtres
    « À rediscuter » et « Avis en attente », tris par note commune et plus gros désaccord ;
    comparaison : une ligne par critère, la meilleure note commune en gras. Le verdict ne change
    pas.
  - **MCP** : `add_opinion` prend des notes par critère dictées (clé ou libellé), fusionnées,
    toujours pour le membre connecté ; lectures à l'aveugle avec la confrontation. Trente-neuf
    outils.
  - **Export** : version 1 (notes par critère, confrontation, critères de l'espace) ; CSV : note
    commune, désaccords, notes par critère.
  - **Jeu de démo** : neuf critères (dont « Cuisine », ajouté), avis à critères fictifs, une
    annonce à deux désaccords, une en attente d'un membre.
- Plus tard : des poids par critère pour la note commune, une notification « noter la visite »,
  des critères qui varient selon le type de bien.

Fini quand : chacun note de son côté sans voir l'autre, puis la Synthèse dit où l'on est d'accord
et où l'on ne l'est pas ; un désaccord devient, d'un clic, un point de la contre-visite ; la liste
trie par note commune. (Vérifié en tests automatisés, e2e REST et MCP JSON-RPC compris, et sur
captures Chromium, jeu fictif ; à confirmer par Richard et Chloé après une vraie visite.)

## Lot 21 : suivre ses annonces, étape par étape

Statut : livré (ADR 0031).

- **Pourquoi** : la page Annonces mélangeait tout et Richard s'y perdait ; il veut une vue par
  étape, un mode pour tout classer, et que l'autre membre valide un changement d'étape.
- **Étapes** : une barre à la place des onglets d'adéquation et des pastilles de statut (`?etape=`) :
  À valider (brouillons, « On la garde ? »), À étudier (« Ça vaut une visite ? »), À visiter (sans
  date d'abord), Visitées (avis manquants, note commune, désaccords), Offres, Archives (Repêcher) ;
  anciens liens redirigés ; hors critères repliés en bas ; filtres derrière « Filtres » ; Liste,
  Cartes et Carte dans chaque étape ; le tableau complet reste accessible depuis les filtres.
- **Ce qui t'attend** : à trier, à confirmer après l'autre, à trancher ensemble, visites à
  planifier, avis à donner (sans note révélée) ; chaque élément ouvre le bon travail.
- **Mode tri** (`/annonces/tri`, bureau et téléphone) : une annonce à la fois, À étudier ou À
  visiter, Écarter (raison en un clic ou texte libre), Passer, raccourcis E, P, A, Annuler, bilan ;
  position dans l'URL. Le passage du second membre (`?mode=confirmer`) : d'accord, non avec son
  choix à la place, plus tard. « À trancher ensemble » (`/annonces/a-trancher`) : les deux choix
  côte à côte, un clic suffit.
- **Décisions à plusieurs** : garder ou écarter un brouillon, passer À visiter, écarter : une
  proposition quand l'espace a au moins deux membres actifs et « Décider à plusieurs » activé
  (réglage d'espace réservé aux propriétaires) ; le reste s'applique tout de suite. Un brouillon
  gardé devient une annonce à l'accord complet. Caducité, membre retiré, « Décider sans attendre ».
- **Notifications** : une par session de tri, dans chaque sens ; réglables dans les préférences
  (`decision_proposed`, `decision_resolved`) ; hors session, aussitôt.
- **MCP** : pas d'outil nouveau (39) ; `set_listing_status` propose au nom du membre connecté et le
  dit ; refus quand un autre membre a déjà proposé ; `list_listings` et `get_listing` montrent la
  proposition en cours.
- **Export** : `decisions` et `decideTogether` dans le JSON (version 1) ; CSV : « Décision en
  attente ».
- **Jeu de démo** : une proposition dans chaque état, chaque étape remplie.
- Plus tard : un rappel des propositions restées sans réponse, le tri sur mobile hors ligne.

Fini quand : à deux, l'un trie et propose, l'autre confirme ou dit non, et un désaccord se tranche
d'un clic ; seul, tout s'applique tout de suite ; aucune annonce ne change d'étape à la
migration. (Vérifié en tests automatisés, e2e REST et MCP JSON-RPC compris, et sur captures
Chromium, jeu fictif ; à confirmer par Richard et Chloé sur leurs vraies annonces.)

## Audit d'interface du 10 novembre 2026 : lots 22 à 26

Statut : validés par Richard le 10 novembre 2026 ; les cinq lots sont livrés (22 à 26, ADR 0032 à
0036) ; le tableau de clôture est au lot 26.

- **Méthode** : parcours de l'application sur le jeu fictif (ordinateur 1440 px, téléphone 390 px,
  thème sombre, Chromium) et relecture du code de `apps/web`. Rien n'a été vérifié sur un vrai
  téléphone ni avec un lecteur d'écran.
- **Constat** : les écrans des lots 19 à 21 (fiche en sept onglets, avis, tri) sont bons. Trois
  faiblesses reviennent partout : le téléphone est traité comme une mise en page et pas comme un
  parcours ; l'accueil et le haut de la fiche montrent des données avant la réponse ; chaque
  composant gère seul ses retours (ni message commun, ni état d'erreur commun, ni garde sur le
  bouton retour).
- **À garder tel quel** : le mode tri, la barre d'étapes avec une question par étape, la page
  Hypothèses, la saisie des avis, la discipline des jetons de couleur.
- **Décidé le 10 novembre 2026** : le téléphone visé est un **iPhone** (Safari, et l'application
  installée sur l'écran d'accueil) : cibles de 44 px, champs à 16 px, marges des écrans à encoche,
  et pas de cible de partage (à confirmer sur l'appareil), donc « coller le lien » au lot 24 ;
  **« tu » partout**, sauf les messages aux agences, qui restent au « vous » ; la fiche en **pleine
  page** sur ordinateur (notée « plus tard » au lot 19).
- **Corrections rapides, rangées dans les lots** : les textes périmés (« onglet « Échanges » » sur
  l'accueil, « Une fiche peut en surcharger certains » dans Hypothèses, « filtres de statut » dans
  les cartes) et le texte blanc sur `bad` et `warn` en thème sombre au lot 22 ; « Ce qui t'attend »
  en tête de l'accueil et les tâches cliquables au lot 23 ; les ventes comparables repliées, le
  journal « Depuis ta dernière ouverture » replié et les « Prochaines étapes » cliquables au
  lot 25.

Chaque lot aura son ADR au moment où il sera fait.

## Lot 22 : socle d'interface

Statut : livré le 10 novembre 2026 (code, tests, documentation ; ADR 0032), sans migration ni
variable nouvelle ; à relire sur un vrai iPhone.

- **Pourquoi** : relevé dans `apps/web/src` : 281 boutons pour 159 recettes de classes, 144 champs
  de texte pour 22, quatre composants partagés seulement (`components/ui`), 23 textes
  « Chargement… » et aucun squelette, aucune mise à jour immédiate (`onMutate`), aucune garde de
  navigation (`onBeforeRouteLeave`, `beforeunload`). Une requête échouée ressemble à « rien à
  faire » (tri, « À trancher », « À valider »). « 250k » dans un critère devient « pas de filtre »
  sans message ; « 45 m² » dans une fiche s'enregistre vide. « vous » dans 52 fichiers, « tu » dans
  8.
- **Composants partagés** : bouton (principal, secondaire, destructif, lien ; état « en cours »),
  champ (le `UnitField` des Hypothèses généralisé : libellé, unité, aide, erreur), pastille, carte
  de section, puce et sélecteur segmenté, menu et confirmation sur place avec reka-ui (la cloche,
  l'export et la suppression d'un critère, seul `window.confirm` restant), un seul jeu d'icônes.
- **Retours** : une zone de messages commune avec « Annuler » quand l'action s'y prête
  (« Repêcher », réponse du vendeur, tâche cochée) ; l'erreur s'affiche dans la section où l'on a
  cliqué, plus en haut de la page.
- **États** : un composant commun pour le chargement (squelette), l'erreur (« Réessayer ») et le
  vide (qui dit quoi faire, et parle des filtres quand il y en a).
- **Garde des modifications** : le bouton retour du navigateur et du téléphone, la fermeture d'un
  panneau (critère dessiné, nouvelle annonce remplie par l'IA) et le rechargement après une mise à
  jour du service worker passent par la même garde que les sections de la fiche.
- **Saisie** : un nombre illisible est refusé avec un message au champ, jamais vidé ; à l'échec, le
  premier champ en erreur reçoit le focus ; une erreur dans une autre section est nommée.
- **Tactile et lisibilité** : cibles de 44 px, champs à 16 px (pas de zoom à la saisie sur iOS, à
  vérifier), focus visible partout, contraste du thème sombre, moins de textes à 11 et 12 px.
- **Textes** : « tu » partout (les messages aux agences restent au « vous »), pluriels accordés (69 « (s) »), vocabulaire
  de développeur retiré des écrans (VAPID, webhook, `docs/*.md`, `set_assumptions`), l'accueil
  renommé « Accueil » (« Synthèse » reste le premier onglet de la fiche).
- Aucun changement d'API, de schéma ni de calcul.

Fini quand : plus aucun bouton ni champ écrit à la main dans une vue ; couper le réseau pendant un
tri affiche une erreur et « Réessayer » ; revenir en arrière sur une section modifiée demande
confirmation ; les tests existants passent sans changer une charge utile.

Livré :

- **Composants partagés** dans `components/ui` (recettes dans `lib/ui.ts`) : `UiButton`, `UiField`
  et ses cases (`UiInput`, `UiSelect`, `UiTextarea`, `UiCheckbox`), `UiBadge`, `UiCard`, `UiChip`,
  `UiSegmented`, `UiMenu` et `UiPopover` (la cloche, l'export), `UiConfirm` (la suppression d'un
  critère, plus aucun `window.confirm`), `UiAlert`, `UiIcon` (un seul jeu d'icônes), `UiSkeleton`.
  `UnitField`, `SelectField` et `FormField` sont retirés ; les constantes `buttonClass` /
  `inputClass` des vues aussi.
- **Retours** : zone de messages commune (une dans la page, une par panneau), « Annuler » sur la
  tâche cochée, « Repêcher », la réponse du vendeur, « Plus en ligne », le critère d'avis masqué ;
  les erreurs s'affichent dans la section où l'on a cliqué.
- **États** : `QueryState` partout où une lecture alimente l'écran ; tri, « À trancher », « À
  valider », notifications, la fiche et l'accueil disent l'échec et proposent « Réessayer ».
- **Garde des modifications** : retour arrière (navigateur, glissé de l'iPhone), fermeture de la
  nouvelle annonce, d'un critère, de la page Hypothèses, mise à jour du service worker et fermeture
  de l'onglet (sauf Safari iOS, qui n'envoie pas `beforeunload`).
- **Saisie** : « 45 m² », « 250k » refusés au champ avec ce qui a été tapé ; plus de bornes
  appliquées en silence ; focus sur le premier champ en erreur ; l'erreur d'une autre section est
  nommée ; le refus du serveur se dit dans la section.
- **Tactile et lisibilité** : 44 px au téléphone et au toucher, champs à 16 px, focus visible
  partout, encre des fonds pleins par jeton en thème sombre, DPE lisibles, plus d'opacité sur les
  lignes écartées, plus de tailles de 10, 11 ou 13 px.
- **Textes** : « tu » partout (web, `domain`, `contracts`, messages de l'API), « vous » gardé pour
  les messages aux agences ; pluriels accordés ; vocabulaire de développeur retiré ; « Accueil ».

Mesuré à la livraison : aucun `<button>`, `<input>`, `<select>` ni `<textarea>` écrit à la main
dans `views/` ; 13 exceptions commentées « Lot 22 » dans les composants (onglets de la fiche,
barre d'étapes, ligne de « Ce qui t'attend », notes en boutons radio, cases du tableau de
sensibilité, tuiles, bascule du notaire, fond de carte, curseur de rayon, deux champs de fichier,
le bouton de la bulle MapLibre). Couper l'API
pendant un tri : « Pas de connexion au serveur » et « Réessayer » (capture Chromium au format
téléphone). Retour arrière sur « Caractéristiques » modifiée : le bandeau demande, « Abandonner »
navigue.

Reste : les deux messages de louabilité de `domain/rental-checks.ts` encore au « vous » (figés par
le test sur les annonces réelles, à régénérer avec Richard) ; un `UiButton` de grande taille (le
tri le force) ; une vérification sur un vrai iPhone (zoom à 16 px, marges de l'encoche, glissé
arrière dans l'application installée) et au lecteur d'écran.

## Lot 23 : le téléphone et l'accueil

Statut : livré le 10 novembre 2026 (code, tests, documentation ; ADR 0033), sans migration ni
variable nouvelle ni outil MCP nouveau ; à relire sur un vrai iPhone.

- **Pourquoi** : au téléphone l'en-tête collé prend trois lignes (130 px sur 844), l'accueil fait
  5,9 écrans et une seule annonce tient sur le premier écran de la liste. « Ce qui t'attend »
  n'existe que dans Annonces ; l'accueil montre six tuiles, un « Par statut » qui double les étapes
  avec un autre vocabulaire, et « 71 tâches ouvertes » sans lien. Un espace vide affiche des zéros.
  Rien ne dit qui est connecté.
- **Navigation** : au téléphone, une barre en bas (Accueil, Annonces, Ajouter, Notifications,
  Plus) et un en-tête d'une ligne ; sur ordinateur, thème, espace et déconnexion dans un menu du
  compte qui montre le nom du membre ; chaque page secondaire (brief d'un critère, compte rendu
  d'exploration, critères des avis, préférences de notification) allume son entrée du menu.
- **Accueil « Ce qui t'attend »** : en tête, le bandeau du lot 21 étendu : à trier, à confirmer, à
  trancher, messages à valider, relances dues, visites à venir, avis à donner, tâches en retard ;
  chaque ligne ouvre le bon travail. « Depuis ta dernière visite » en une ligne. Les étapes
  remplacent « Par statut ». Les chiffres généraux passent en bas.
- **Toutes les tâches** : une vue des tâches ouvertes de toutes les annonces, par annonce et par
  retard, depuis l'accueil.
- **Mise en route** : pour un espace vide, la suite hypothèses, critères, première annonce,
  connecter Claude, à la place des zéros.
- **Annonces au téléphone** : le bandeau en une ligne, le sélecteur de vue rangé dans « Filtres »,
  l'étape active ramenée à l'écran.
- `domain` : le contenu de « Ce qui t'attend » reste calculé par `workflowOverview`, étendu.

Fini quand : au téléphone, l'en-tête tient en une ligne et trois annonces sont visibles sans
défiler ; l'accueil répond à « que faire maintenant ? » sur le premier écran ; un nouvel espace
sait par où commencer.

Livré :

- **Navigation** : au téléphone, une barre en bas (Accueil, Annonces, Ajouter, Notifications,
  Plus) qui garde la marge de l'encoche et se retire quand le clavier est ouvert, un en-tête
  d'une ligne qui dit qui est connecté, une page « Plus » (critères, hypothèses, activité,
  espace, critères des avis, thème, déconnexion) ; sur ordinateur, cinq entrées de 44 px et un
  menu du compte au nom du membre (espace, critères des avis, notifications, thème,
  déconnexion). Chaque page secondaire allume sa page parente. Le tri et « À trancher » restent
  sans barre, la fiche et la nouvelle annonce la couvrent ; la zone de messages et la barre
  d'enregistrement des Hypothèses se posent au-dessus.
- **Accueil** : « Ce qui t'attend » en tête, étendu dans `workflowOverview` (visites à venir,
  messages à valider, relances dues, tâches en retard, en plus des lignes du lot 21), chaque
  ligne ouvre le bon travail (la fiche quand elle ne vise qu'une annonce) ; « Depuis ta dernière
  visite » en une ligne ; les étapes à la place du « Par statut » (plus de liens `?status=`) ;
  les chiffres généraux en bas. Une fiche ouverte depuis l'accueil y revient à la fermeture.
- **Toutes les tâches** (`/taches`) : par annonce, en retard d'abord ; cocher comme dans la
  fiche, avec « Annuler ».
- **Mise en route** : pour un espace vide, hypothèses, critères, première annonce, connecter
  Claude (adresse du connecteur à copier), chacune faite quand elle l'est ; ce qui reste, en bas,
  ensuite.
- **Annonces au téléphone** : « Ce qui t'attend » sur une ligne, le choix de la vue et l'export
  dans « Filtres », l'étape active ramenée à l'écran, le focus sur la question de l'étape quand
  « Ce qui t'attend » la change.
- **Retouches du lot 22** : un seul trait autour d'un champ en erreur (plus de bordures doublées
  autour de l'unité au focus) ; cibles de 44 px dans l'en-tête d'ordinateur.

Mesuré à la livraison (Chromium, jeu fictif) : en-tête de 56 px au téléphone (130 avant) ; trois
annonces visibles sans défiler à 390 × 844 sur l'étape À valider (une avant) ; accueil de 4,1
écrans au téléphone pour les deux membres (5,9 avant) et 2,8 sur ordinateur (2,4 avant : « Ce
qui t'attend », les étapes et les tâches s'ajoutent) ; le premier écran du téléphone montre
« Ce qui t'attend » en entier (huit lignes pour Camille, sept pour Sacha) ; un espace vide tient
sur un écran avec sa mise en route.

Reste : une vérification sur un vrai iPhone (barre au clavier, marge de l'encoche dans
l'application installée, défilement des pastilles) ; l'accueil sur ordinateur, un peu plus long
qu'avant ; « Connecter Claude » ne voit Claude qu'à sa première écriture (la page du lot 26 dira
mieux) ; une tâche « en retard » reste une tâche ouverte depuis quatorze jours, sans échéance.

## Lot 24 : mode visite et capture mobile

Statut : livré le 10 novembre 2026 (code, tests, documentation ; ADR 0034), sans migration ni
variable nouvelle ni outil MCP nouveau ; à relire sur un vrai iPhone et pendant une vraie visite.
Téléphone visé : iPhone.

- **Pourquoi** : pendant une visite (parcours P4), cocher les points, photographier, noter les
  critères et écrire une remarque se font dans trois onglets ; « Pendant la visite » est une liste
  qu'on ne peut pas cocher ; une visite planifiée ne peut plus recevoir son compte rendu après
  « Marquer faite ». Après un partage (parcours P2), l'analyse rend un formulaire de 45 champs
  ouverts, et un retour en arrière le perd.
- **Mode visite** : depuis une annonce « À visiter » ou la visite du jour sur l'accueil, un écran
  unique : points à vérifier cochables, photo, remarque, notes par critère (la saisie du lot 20),
  compte rendu ; tout s'enregistre au fil de l'eau et attend le réseau s'il manque.
- **Visite modifiable** : compte rendu, points forts et faibles, note et participants se corrigent
  après coup, par leur auteur ou un participant.
- **Capture en cinq champs** : après l'analyse, titre, prix, surface, commune et lien, puis
  « Enregistrer » ; le reste se complète dans la fiche, où les champs lus par l'IA sont déjà
  marqués. La saisie complète reste disponible.
- **Sur iPhone, coller le lien** : la feuille de partage d'iOS ne propose pas l'application (à
  confirmer sur l'appareil) ; « Ajouter » dans la barre du bas lit le lien du presse-papiers ou le
  laisse coller, et donne le même parcours. La cible de partage reste pour Android.
- Tâches cochées et choix du tri appliqués tout de suite à l'écran, annulés si le serveur refuse.
- Interdits inchangés : aucune page de portail téléchargée, photos privées.

Fini quand : une visite se note d'une seule main sans changer d'onglet, même avec un réseau
faible ; une annonce partagée s'enregistre en moins d'une minute. (À confirmer par une vraie
visite.)

Livré :

- **Mode visite** (`/annonces/:id/visite`, plein écran sans la barre du bas) : depuis la ligne
  « visite aujourd'hui » de l'accueil (nouvelle, elle ouvre le mode visite), « Mode visite » dans
  « À faire » et sur chaque carte de visite. Un seul défilement : « À vérifier » cochable
  (`visitPoints` de `domain` : les points de contre-visite nés des avis, puis nos tâches
  « Vérifier … » et « Évaluer … », rien d'inventé), photo (appareil ou photothèque), remarque
  rapide ajoutée au compte rendu avec l'heure, mes notes par critère et la note globale (à
  l'aveugle : rien des autres à l'écran ; notes fusionnées, garde-fou, regroupées quinze secondes
  pour une seule notification), compte rendu, points forts et faibles, note, participants ; en
  bas, « Terminer la visite » puis « Passer à « Visité » ? ». Sans visite prévue, « Commencer la
  visite maintenant ».
- **Réseau faible** : une file des écritures en attente, gardée sur l'appareil (IndexedDB, par
  membre), rejouée dans l'ordre, qui survit au rechargement, ne double rien (visite retrouvée par
  sa date, remarque jamais doublée par le serveur, conflit d'une écriture déjà appliquée
  reconnu, photo reprise à son étape) et ne retire rien sans le choix du membre (« Réessayer »,
  « Abandonner ») ; un vrai conflit se dit et n'écrase rien. Les photos attendent sur l'appareil,
  déjà réduites et sans position GPS. L'écran se rouvre sans réseau sur le dernier état lu.
- **Visite modifiable** : compte rendu, points forts et faibles, note, participants et date se
  corrigent après coup par l'auteur ou un participant (`canEditVisit`, refus 403 côté serveur),
  une visite planifiée par tout membre ; « Marquer faite » porte le compte rendu ; journalisé.
- **Capture en cinq champs** : après l'analyse, titre, prix, surface, commune, lien, puis
  « Enregistrer » ; « Saisie complète » ouvre le reste sur le même modèle (charge identique,
  testée) ; la pastille de provenance se touche pour lire l'extrait ; les doublons gardent leurs
  choix, en cibles de 44 px.
- **Sur iPhone, coller le lien** : « Ajouter » ouvre le lien avec « Coller » (presse-papiers lu
  au toucher, sinon on le dit et le champ prend le focus), « Ajouter des captures d'écran » depuis
  Photos, le texte en option ; l'écran dit qu'un lien seul ne remplit rien et propose
  « Enregistrer avec le lien seul » (lien et portail, titre et prix à saisir, doublons cherchés
  par le lien). La cible de partage Android est inchangée.
- **Réponses immédiates** : tâche cochée (fiche, toutes les tâches) et choix du tri à l'écran
  tout de suite ; refus du serveur : l'état revient, avec le message, la carte du tri revient.
- Jeu de démo : une visite planifiée aujourd'hui (Bastide, en fin de journée, quelle que soit
  l'heure du seed) et une visite à venir sans compte rendu (Mérignac).

Mesuré à la livraison (Chromium, jeu fictif, 390 × 844) : de l'accueil au compte rendu, **un
écran et aucun changement d'onglet** (trois avant) ; 21 gestes dont 10 pour les neuf critères et
la note globale (une vingtaine avant, sans compter les notes, sur trois onglets) ; le mode visite
fait 3,3 écrans. API coupée : six changements montrés « en attente du réseau », gardés après un
rechargement (bandeau du dernier état lu, photo en attente visible), rejoués au retour : la
remarque une fois, la photo une fois, deux points cochés, les notes et le compte rendu. Capture :
**5 champs** avant « Enregistrer » (45 avant), 2 champs sur le premier écran ; lien collé et
capture ajoutée puis enregistrée avec le lien seul en 9 gestes (6 s de script ; l'analyse par IA
n'a pas pu être chronométrée, la clé n'est pas configurée en local). Un lien déjà suivi : « Même
annonce », boutons de 44 px.

Reste : une vraie visite sur iPhone (appareil photo et format rendu, presse-papiers, IndexedDB
avec des photos dans l'application installée, marges de l'encoche, clavier) et le temps d'une
capture avec l'IA ; la file ne couvre que le mode visite (la fiche, le tri et la capture demandent
le réseau) ; une session expirée pendant une longue coupure attend la reconnexion ; Safari peut
effacer une file restée plus de sept jours sans usage ; les mots par critère et la phrase de mon
avis se saisissent dans la fiche, pas dans le mode visite.

## Lot 25 : la fiche répond d'abord

Statut : livré le 11 novembre 2026 (code, tests, documentation ; ADR 0035), **avec une migration
additive** (`20261112100000_lot25_listing_cover` : `listings.cover_photo_id`), sans variable
nouvelle ni outil MCP nouveau ; à relire sur un vrai iPhone.

- **Pourquoi** : la fiche est un tiroir de 1160 px sur un écran de 1440, donc une page déguisée ;
  titre, prix et verdict disparaissent au défilement. Le journal « Depuis votre dernière
  ouverture » passe avant les quatre chiffres de la Synthèse. Trois jugements s'affichent en
  pastilles sans étiquette (rentabilité « Cible », critères de recherche « Hors critères »,
  louabilité « Sous conditions ») : une même carte porte « Cible » et « Hors critères ». Dans
  Négocier, 65 ventes comparables précèdent « Prix et offres » (3,5 écrans, 5 au téléphone). Aucune
  image ne distingue deux appartements.
- **Pleine page** sur ordinateur (le panneau reste au téléphone), avec une ligne collée : retour,
  titre, prix, verdict, statut.
- **Une phrase et une action** en tête de la Synthèse : la réponse à « Faut-il y aller ? » écrite
  par `domain` à partir du verdict, de l'adéquation et du prix cible (rien d'inventé), et l'action
  de l'étape : planifier une visite, donner mon avis, préparer une offre.
- **Trois jugements étiquetés** partout (liste, cartes, en-tête, tri) : « Rentabilité », « Recherche »,
  « Location », toujours dans le même ordre.
- **Négocier** : cinq ventes comparables puis « voir les 65 » ; « Prix et offres » remonte sous le
  prix cible ; la réponse du vendeur se confirme et s'annule.
- **Le bien au téléphone** : « Nos notes » visible sans déplier ; le prix se corrige depuis
  l'en-tête.
- **Image de couverture** : la première photo de visite, choisie par un membre ; jamais une image
  prise sur un portail. Avant la première visite, rien.
- TRI, VAN et flux de trésorerie reçoivent leur définition « ? » (glossaire de `contracts`).

Fini quand : sur ordinateur comme au téléphone, le premier écran de chaque onglet donne la réponse
et l'action suivante ; personne ne demande ce que veut dire « Cible » à côté de « Hors critères ».

Livré :

- **Pleine page sur ordinateur** (à partir de 1024 px) : la fiche reste la route `/annonces/:id`
  (liens directs, `?onglet=`, anciens onglets, notifications inchangés) ; la liste reste montée,
  cachée, et la fiche s'affiche en page sous l'en-tête de l'application. Une ligne d'identité
  collée : retour, titre, prix (avec « Corriger »), les trois jugements étiquetés, le statut ; la
  barre d'onglets se colle dessous. Au téléphone, le panneau plein écran garde une ligne collée
  compacte (retour, titre sur deux lignes, prix) ; les jugements et le statut sont juste dessous.
  Fermer revient par l'historique à la page d'origine, la liste comprise (même étape, mêmes
  filtres, même position) ; le bouton retour du navigateur ferme la fiche sans la rouvrir ensuite
  ; la garde des modifications passe par les mêmes chemins.
- **Une phrase et une action** en tête de la Synthèse : « Oui », « Peut-être », « Pas à ce prix »,
  « Plutôt non » ou « Pas encore de réponse », puis la rentabilité, le prix cible et la recherche
  avec leurs raisons (`listingAnswer` de `domain`, qui dit ce qui manque) ; l'action de l'étape
  (`ficheNextAction` : trier, répondre à une proposition, trancher, planifier une visite, mode
  visite le jour même, préparer la visite, donner mon avis, voir nos désaccords, préparer une
  offre, noter la réponse du vendeur, repêcher), les changements de statut passant toujours par
  la proposition à plusieurs. « Depuis ta dernière ouverture » en une ligne (combien, qui, quels
  champs), le détail à la demande ; chaque prochaine étape mène à son bloc.
- **Trois jugements étiquetés** (« Rentabilité », « Recherche », « Location », toujours dans cet
  ordre, formes courtes « Renta. », « Rech. », « Loc. » ; une seule source dans `contracts`, la
  lecture dans `domain`), avec un symbole et un mot, jamais la couleur seule : lignes d'étape
  (brouillons compris), cartes et accueil, fiche, tri, brouillons ; « Rentabilité » remplace
  « Verdict » dans le tableau, la comparaison (qui gagne la ligne « Recherche »), les filtres, la
  projection, la sensibilité et « Préparer une offre ».
- **Négocier** : « Prix et offres » sous le prix cible, puis les ventes comparables, cinq d'abord
  et « Voir les 65 ventes » ; « Préparer une offre à 162 000 € » dans la carte du prix cible ; la
  réponse du vendeur se choisit puis se confirme (le montant d'une contre-proposition dans la
  même confirmation) et se défait par « Annuler » ; l'offre et le nouveau prix gardent leur
  saisie jusqu'à la réponse du serveur.
- **Le bien** : « Nos notes » juste après les travaux, sans déplier (la description reste
  repliée) ; « Corriger le prix » de l'en-tête ouvre la section de l'annonce sur le prix (même
  charge utile, même garde-fou, même journal ; `legacy-listing-save.fixture.ts` inchangé).
- **Édition par section** : le focus entre dans la section et revient sur « Modifier » ; au
  téléphone, « Annuler » et « Enregistrer » restent collés en bas de la section, au-dessus du
  clavier ; un conflit se dit en mots avec « Recharger en gardant ma saisie » (les champs changés
  des deux côtés sont nommés) ; les flèches ne donnent plus le focus à un onglet refusé.
- **Tableaux au téléphone** : détail des avis et ventes comparables en blocs empilés ;
  projection, sensibilité et prix maximal par critère dans leur propre cadre qui défile (région
  nommée, première colonne collée, « Fais glisser le tableau… ») ; la page ne défile jamais en
  largeur.
- **Photo de couverture** : la photo de visite choisie par un membre (« Couverture » sur une
  photo, « Annuler » remet la précédente), sinon la première de la première visite ; rien avant ;
  jamais une image de portail. Ligne d'identité (ordinateur), en-tête (téléphone), cartes,
  accueil et lignes d'étape ; vignettes signées à durée courte en un seul appel au stockage par
  liste, relues avant expiration ; ni le MCP ni l'export ne la portent.
- **Glossaire** : « ? » sur TRI, VAN et cash-flow dans la projection (phrases courtes ajoutées).
- **Mode visite** : « Pas de connexion au serveur… » dit une fois au-dessus des changements en
  attente.

Mesuré à la livraison (Chromium, jeu fictif ; hauteur de défilement de chaque onglet, la page
entière sur ordinateur avec l'en-tête de l'application, le panneau au téléphone) :

| Onglet     | 1440 × 900 avant | après | 390 × 844 avant | après | Premier écran (ordinateur / téléphone)                                     |
| ---------- | ---------------- | ----- | --------------- | ----- | -------------------------------------------------------------------------- |
| Synthèse   | 1192             | 1481  | 3059            | 2527  | la phrase et l'action (bas à 412 / 597 px)                                 |
| Le bien    | 1647             | 1772  | 2975            | 3280  | les travaux, puis nos notes (en entier / commencées)                       |
| Budget     | 1697             | 1687  | 3105            | 3174  | les hypothèses rappelées et l'achat (inchangé)                             |
| Négocier   | 3178             | 2034  | 4270            | 3155  | prix cible, offre suggérée et « Préparer une offre » ; « Prix et offres » à 725 px sur ordinateur |
| Quartier   | 1172             | 1245  | 1453            | 1582  | les six tuiles                                                             |
| À faire    | 1694             | 1708  | 3830            | 4076  | la liste des tâches                                                        |
| Historique | 2789             | 2813  | 4193            | 4238  | la chronologie                                                             |

Sur ordinateur, les chiffres « après » comptent l'en-tête de l'application (60 px) et la ligne
collée ; la Synthèse s'allonge de la phrase et de l'action, Négocier perd 36 %. Au téléphone,
l'en-tête de la fiche porte maintenant les trois jugements en entier (deux lignes) : chaque
onglet commence environ 40 px plus bas ; Le bien montre ses notes. À l'étape À valider, trois
annonces restent visibles à 390 × 844 (la troisième sans ses boutons ; la ligne du prix et du lieu
fusionne pour faire place aux jugements). Parcours à la main : ouvrir une annonce de la liste
défilée (étape, filtre), modifier une section, retour arrière (bandeau), continuer, fermer,
abandonner : retour à la même liste, même position (102 px au téléphone, 169 px sur ordinateur) ;
lien direct `?onglet=negocier` ; ancien `?onglet=suivi` → À faire ; conflit entre deux sessions
(`demo` et `demo2`) : message en mots, relecture, saisie gardée, enregistrement ; réponse du
vendeur confirmée puis annulée. Photo de couverture vue avec une photo fictive envoyée par le
mode d'ajout des visites (le jeu de démo n'a pas de photo : le stockage est hors de la base).

Reste : une vérification sur un vrai iPhone (barre d'enregistrement au-dessus du clavier par
`visualViewport`, défilement des cadres de tableaux, pastilles à la ligne, image de couverture
dans l'application installée) ; l'onglet Budget n'a pas été repensé (il répond par ses chiffres,
sans action) ; l'en-tête de la fiche au téléphone reste haut (environ 370 px avant le contenu de
l'onglet, statut compris) ; le jeu de démo n'a pas de photo de couverture ; le glossaire et le MCP
disent toujours « verdict » (aucun outil changé).

## Lot 26 : trouver, comparer, Claude

Statut : livré le 11 novembre 2026 (code, tests, documentation ; ADR 0036), sans migration ni
variable nouvelle ni outil MCP nouveau ou changé ; une route de lecture (`GET /activity/claude`) ;
à relire sur un vrai iPhone.

- **Pourquoi** : les filtres actifs restent cachés derrière « Filtres », suivent d'une étape à
  l'autre, et les compteurs des étapes les ignorent ; un clic sur la carte pose un filtre de rayon.
  Comparer demande « Filtres », puis « Voir le tableau complet », puis des cases, et perd l'étape
  au retour. Fermer une fiche puis revenir en arrière la rouvre. Aucune page ne dit comment
  connecter Claude ni ce qu'il a fait ; les explorations n'ont pas de liste.
- **Filtres visibles** : une puce par filtre actif au-dessus de la liste, un vide qui les nomme,
  des compteurs cohérents avec ce qui est affiché.
- **Comparer** : cocher depuis la liste et les cartes, barre « Comparer (3) », sélection dans
  l'URL, retour à l'étape d'origine.
- **Vrais liens** : le titre d'une annonce est un lien (nouvel onglet possible) dans la liste, les
  cartes et le tableau ; le bouton retour ferme la fiche sans la rouvrir.
- **Page « Claude »** : l'adresse du connecteur et les étapes pour le brancher, les demandes à
  copier (explorer, tournée de vérification, questions aux agences), la liste des explorations, ce
  que Claude a écrit (journal du canal MCP), les messages à valider.
- **Carte** : les couches et la légende repliées, le filtre de rayon posé par un bouton et plus par
  un clic.
- MCP : aucun outil nouveau.

Fini quand : on sait d'un coup d'œil pourquoi une étape paraît vide ; comparer trois annonces prend
trois clics ; un membre qui n'a jamais branché Claude y arrive depuis l'application.

Livré :

- **D'abord, les deux reculs du lot 25 au téléphone.** En-tête de la fiche : la ligne collée porte
  retour, titre, prix et le statut en menu court sur la ligne du prix ; dessous, une ligne de
  jugements en formes courtes et une ligne de faits et de pastilles qui défile ; rien de retiré. La
  barre d'onglets commence à 142–162 px (environ 290 au lot 25, 370 avec le statut). Lignes de liste :
  un jugement « à confirmer » n'est plus montré dans une ligne (`rowJudgements`, domain ; dit au
  lecteur d'écran) ; au téléphone, symbole et forme courte (« ✓ Renta. »), la valeur dans
  l'infobulle et pour le lecteur d'écran ; trois lignes entières de nouveau visibles à l'étape À
  valider, boutons compris. La Synthèse répond par un mot puis trois raisons courtes au plus, sans
  parenthèses imbriquées (`listingAnswer` : « Plutôt non » ; « Hors de la cible de rentabilité :
  rendement brut trop faible, effort mensuel trop lourd, DPE E. » ; « Baisser le prix ne suffit pas :
  le DPE la laisse hors cible, même à 159 070 €. » ; « À la marge de tes critères : DPE E (maximum D,
  marge une classe). »).
- **Filtres visibles** : une puce par filtre actif au-dessus de la liste, retirable, « Tout
  effacer » (le tri reste) ; **les compteurs des étapes suivent les filtres** (« 0/2 », « avec les
  filtres », une seule lecture de tous les statuts sous des filtres) ; une étape vide dit quels
  filtres cachent combien d'annonces (« Les filtres cachent les 2 annonces de l'étape À étudier :
  DPE D. »). Puces, compteurs et phrase viennent de `domain` (`activeFilterChips`,
  `stageCountsUnderFilters`, `hiddenByFiltersText`) ; filtres et sélection restent dans l'URL.
- **Comparer** : une case sur les lignes, les cartes et le tableau ; la sélection dans l'URL
  (`?comparer=`) ; la barre « Comparer (n) » collée en bas de la liste, au-dessus de la barre du bas
  au téléphone ; **six au plus** (la limite de l'API et du MCP, et ce qu'une table côte à côte garde
  de lisible ; les cases se désactivent au-delà) ; « Retour aux annonces » ramène à l'étape, la vue
  et les filtres d'origine, sélection cochée ; un titre de la comparaison ouvre la fiche, que la
  fermeture rend à la comparaison. Le tableau entre dans le choix de la vue (« Tableau », ordinateur).
- **Vrais liens** : le titre est un lien dans les lignes, les cartes, le tableau et la comparaison
  (clic du milieu, nouvel onglet ; l'URL garde l'étape, la vue, les filtres) ; une seule cible au
  clavier ; la carte entière s'ouvre au clic (lien étiré) ; la ligne du tableau au clic de souris,
  sans `tabindex` ; `aria-sort` sur chaque en-tête triable ; le retour arrière après la fermeture
  d'une fiche ne la rouvre pas.
- **Page « Claude »** (`/claude`, menu du compte sur ordinateur, « Plus » au téléphone, et l'étape
  « Connecter Claude » de la mise en route) : l'adresse du connecteur à copier (une adresse locale
  est signalée), les quatre étapes dans claude.ai, ce que le journal sait (`GET /activity/claude` :
  « jamais vu », « écrit pour un autre membre », « branché pour toi », dernière écriture ; une lecture
  ne laisse pas de trace, aucune application autorisée n'est listable), les cinq demandes à copier
  avec le titre de l'invite MCP (`CLAUDE_REQUESTS`, `MCP_PROMPT_TITLES` dans `contracts`, que le
  serveur utilise pour enregistrer ses prompts ; testé de bout en bout), les messages à valider, les
  explorations et leurs comptes rendus, ce que Claude a écrit (« Tout voir » : l'activité filtrée
  `?canal=mcp`, filtres de l'activité dans l'URL). Le brief d'un critère y renvoie.
- **Cartes** : la carte des annonces ne pose plus de filtre au clic ; « Filtrer autour d'un point »
  puis un toucher ; couches, légendes, fond et couleur des repères derrière « Couches et légende » ;
  une seule ligne de contrôles au-dessus de la carte. Carte d'un critère au téléphone : gestes
  coopératifs hors dessin, consignes « Touche », « Annuler le dernier point », « Effacer », « Placer
  le point ici » après une adresse trouvée (`GET /opendata/geocode`).
- **L'application installée sur l'iPhone** : icône d'écran d'accueil de 180 px, icône masquable à
  part, `id`, `scope`, titre « Apart », barre d'état ; une aide « Ajouter à l'écran d'accueil » dans
  « Plus » et dans les préférences de notification (seulement sur iPhone ou iPad, hors application
  installée), qui dit que les notifications sur iPhone en ont besoin (WebKit, « Web Push for Web
  Apps on iOS and iPadOS », iOS 16.4 ; « News from WWDC25 », iOS 26 : rien de changé pour le push).
- **Retouches** : « Ouvrir la fiche » sur les cartes de téléphone du compte rendu d'exploration ;
  « Copié » redevient « Copier » après deux secondes ; « Nos notes s'écartent » au lieu de « Vos ».

Mesuré à la livraison, clôture de l'audit (Chromium, jeu fictif, Camille ; Sacha donne les mêmes
longueurs d'accueil) :

| Mesure                                                               | Audit (10 nov.)                     | Après le lot 26                      |
| -------------------------------------------------------------------- | ----------------------------------- | ------------------------------------ |
| En-tête de l'application au téléphone                                | 130 px                              | 56 px                                |
| Accueil, en écrans (téléphone / ordinateur)                          | 5,9 / 2,4                           | 4,2 / 2,8                            |
| Annonces visibles sans défiler au téléphone (À valider)              | 1                                   | 3, boutons compris                   |
| Début des onglets de la fiche au téléphone                           | —                                   | 142–162 px (≈ 290 au lot 25)         |
| Fiche à 1440 × 900 : Synthèse, Le bien, Budget, Négocier, Quartier, À faire, Historique | 1192, 1647, 1697, 3178, 1172, 1694, 2789 | 1495, 1770, 1685, 2032, 1243, 1706, 2811 |
| Fiche à 390 × 844, mêmes onglets                                     | 3059, 2975, 3105, 4270, 1453, 3830, 4193 | 2410, 3170, 3064, 3045, 1472, 3966, 4128 |
| `<button>` / `<input>` / `<select>` / `<textarea>` écrits à la main hors `components/ui` | 282 / 172 / 46 / 11 | 10 / 7 / 0 / 0 (exceptions commentées) |
| « Chargement… » visibles                                             | 23                                  | 0 (une annonce pour lecteur d'écran) |
| Pluriels paresseux « (s) » dans les textes                           | 69                                  | 0                                    |
| Fichiers qui disent « vous » au membre                               | 52                                  | 1 (`rental-checks.ts`, figé)         |
| Contrôles au-dessus de la carte des annonces (ordinateur)            | ≈ 460 px                            | une ligne (76 px sous la question)   |

Sur ordinateur, la Synthèse s'allonge de la réponse et de l'action (lot 25) et l'accueil de « Ce qui
t'attend » (lot 23) ; Négocier perd 36 %. Au téléphone, chaque onglet gagne environ 120 px sur le
lot 25 (en-tête resserré). « Fini quand », mesuré : **pourquoi une étape paraît vide** se lit d'un
coup d'œil (puces, « 0/2 » sur l'étape, phrase qui nomme le filtre) ; **comparer trois annonces prend
quatre clics** depuis la liste (trois cases et « Comparer (3) », sans passer par « Filtres » ; six
avant) : trois clics demanderaient une comparaison sans choix, écartée ; **un membre qui n'a jamais
branché Claude y arrive depuis l'application** (mise en route ou « Plus », puis l'adresse, les
étapes et les demandes ; vu avec un espace vide). Parcours à la main, ordinateur et téléphone :
filtre DPE D à À étudier (« 0/2 », phrase), puis Offres (« 2/3 », puce gardée), « Tout effacer » ;
trois annonces cochées à Offres, comparées, une fiche ouverte depuis la comparaison puis fermée
(retour à la comparaison), « Retour aux annonces » (Offres, trois cases cochées) ; le titre porte
son lien ; une fiche fermée ne se rouvre pas au retour arrière ; un clic sur la carte ne filtre pas,
le bouton puis un toucher, oui ; page « Claude » pour un membre qui l'utilise et pour un espace vide,
thème sombre compris.

Reste : une vérification sur un vrai iPhone (liste consolidée dans l'état, en tête) ; comparer en
moins de quatre clics ; la lecture filtrée est d'une page de 200 annonces (compteurs bas au-delà) ;
une annonce en lecture seule par Claude ne se voit pas (rien n'est journalisé) ; les polices
viennent encore du CDN de Google (l'application installée retombe sur les polices du système hors
ligne ; pas de lecture hors ligne) ; deux phrases de `rental-checks.ts` toujours au « vous ».

## Lot 27 : fusionner les doublons, plusieurs agences, « déjà vue »

Statut : livré le 11 novembre 2026 (code, tests, documentation ; ADR 0037). Une migration additive
(`20261113100000_lot27_listing_merge`), aucune variable nouvelle, trois outils MCP (42).

- **Pourquoi** : deux fiches pour le même bien ne pouvaient pas être réunies (on en écartait une,
  en perdant ses liens, ses visites et ses avis) ; un bien confié à plusieurs agences n'avait
  qu'un vendeur, la seconde agence était « à vérifier » à chaque lecture et sa référence perdue ;
  dans le tri, une annonce déjà vue ne se rattachait à sa fiche que si le serveur l'avait proposée
  comme doublon probable.
- **Fusionner deux fiches** : l'une est gardée, l'autre absorbée ; liens, agences, visites,
  offres, avis, tâches et questions rejoignent la fiche gardée ; ses champs vides sont complétés ;
  la fiche absorbée est cachée des listes, et la fusion s'annule (pendant sept jours depuis le
  lot 30, puis la fiche absorbée est supprimée).
- **Plusieurs agences** : chaque agence qui vend le bien est enregistrée avec sa référence ;
  chaque référence reconnaît ensuite l'annonce sur les portails.
- **« Déjà vue » dans le tri** : une recherche des annonces suivies, écartées comprises, classées
  par ressemblance avec la carte (commune, quartier, distance, surface, prix, pièces, étage, DPE,
  agence), avec ce qui concorde et ce qui diffère ; « C'est la même » rattache ou fusionne.
- MCP : `find_similar_listings`, `merge_listings`, `add_listing_seller`.

Fini quand : deux fiches du même bien n'en font plus qu'une sans rien perdre, et on peut revenir
en arrière ; la référence de chaque agence est sur la fiche ; dans le tri, retrouver une annonce
déjà vue prend une touche et un clic.

Livré :

- **Fusion** (`POST /listings/:id/merge`, aperçu `GET /listings/:id/merge-preview?with=`,
  annulation `POST /listing-merges/:mergeId/undo`) : ce qui passe d'une fiche à l'autre, les champs
  complétés (jamais un champ déjà rempli), le prix qui suit le plus bas des liens en ligne, la
  fiche absorbée écartée, liée (`merged_into_id`) et cachée de toutes les listes ; journal des deux
  côtés, notification des autres membres ; une fiche fusionnée ne s'écrit plus tant que la fusion
  n'est pas annulée. L'annulation rend ce qui était venu, vide les champs complétés non retouchés
  et rend son statut à la fiche absorbée.
- **Autres agences** (`listing_sellers`, `POST` et `DELETE /listings/:id/sellers`) : l'agence
  principale reste sur l'annonce, les autres à côté (huit au plus), chacune avec sa référence et
  son origine ; la détection des doublons, le rattachement d'office et `add_listing_link`
  comparent à toutes les agences de la fiche ; un lien rattaché par un membre, ou « C'est la
  même », enregistre l'agence lue quand elle diffère (elle n'est plus « à vérifier »).
- **Annonces ressemblantes** (`GET /listings/similar`) : note de 0 à 1 par caractéristiques
  pondérées, plancher des motifs de doublon du lot 18, quatre niveaux, texte cherché qui filtre
  sans changer le classement, distance par PostGIS entre repères plus précis que la commune.
- **Interface** : dans le tri, « Déjà vue ? La retrouver » (touche D), panneau de recherche,
  « C'est la même », « Annuler » qui défait la fusion, « déjà vues » au bilan ; dans la fiche,
  « Même bien, autre fiche ? » (suggestions des fiches très proches, recherche, aperçu, laquelle
  garder, « Fiches fusionnées ici » et « Annuler la fusion »), bandeau d'une fiche fusionnée,
  « Autres agences pour ce bien » dans « Qui la vend ».
- **MCP** : `find_similar_listings` (lecture), `merge_listings` et `add_listing_seller`
  (écriture, après l'accord du membre : `confirmedInChat`) ; `get_listing` dit les autres agences,
  les doublons fusionnés et une fiche fusionnée ; ni annulation ni retrait par le connecteur.
- **Export** : `sellers` par annonce dans le JSON ; CSV inchangé.
- **Démo** : une seconde agence fictive, avec sa référence, sur l'annonce des Chartrons.

Limites : l'adresse et le repère de la fiche gardée ne changent pas ; pas de choix champ par
champ ; l'historique des prix de la fiche absorbée reste sur elle ; la ressemblance classe, elle
ne prouve pas.

## Lot 28 : loyers observés hors de Bordeaux, ventes DVF 2025 et 2026

Statut : livré le 11 novembre 2026 (code, tests, documentation ; ADR 0038). Aucune migration,
aucune variable nouvelle, aucun outil MCP nouveau (42).

- **Pourquoi** : hors de la commune de Bordeaux il n'y a pas d'encadrement, donc pas de loyer de
  référence ; une annonce de Talence ou de Mérignac n'avait aucun repère de loyer avant la saisie
  de cinq comparables.
- **Loyers observés** : médiane et quartiles hors charges de l'Observatoire local des loyers de
  l'agglomération de Bordeaux (enquête 2025), par zone et nombre de pièces, pour les 28 communes ;
  la zone vient de la commune ou de l'IRIS du repère. Bloc « Loyers observés dans la zone » de
  l'onglet Budget, `rentObservatory` du contexte, de `POST /market-context` et de
  `get_market_context`. Un indicateur : il n'entre dans aucun calcul, n'est jamais un plafond et
  n'est pas écrit sur l'annonce.
- **Import** : `pnpm import:rent-observatory` (`--year`, `--download`, `--dry-run`).
- **Ventes DVF** : années 2025 et 1er semestre 2026 importées depuis les fichiers nationaux de la
  livraison d'octobre 2026 (`import:dvf --url`).

## Lot 29 : tendance des prix de vente, ventes DVF depuis 2014

Statut : livré le 11 novembre 2026 (code, tests, documentation ; ADR 0039). Aucune migration,
aucune variable nouvelle, aucun outil MCP nouveau (42).

- **Pourquoi** : la fiche disait le prix médian des ventes comparables des trois dernières années,
  pas le sens du marché ; il fallait des ventes plus anciennes pour dire la tendance.
- **Ventes** : douze ans en base. 2021 à 2023 par les fichiers « DVF géolocalisées » d'Etalab ;
  2014 à 2020, qu'Etalab ne publie plus, par l'API « DVF+ open-data » du Cerema
  (`import:dvf --cerema`), sans adresse ni nombre de pièces. Les deux sources concordent sur
  l'année qu'elles ont en commun (0,3 % d'écart sur la médiane de 2021).
- **Tendance** : médiane au m² de chaque année autour du repère (toutes les ventes
  d'appartements, toutes surfaces, dix ventes au moins), écarts sur un, cinq et dix ans jusqu'à la
  dernière année complète, année du pic et écart depuis, année incomplète dite à part. Bloc
  « Tendance des prix » de l'onglet Négocier (courbe, chiffres par année), `market.trend` du
  contexte, de `POST /market-context`, de `get_market_context` et de `get_listing`.
- **Un indicateur** : il n'entre dans aucun calcul (ni le critère « marché », ni le prix cible, ni
  l'hypothèse de revalorisation de la projection) et n'est pas écrit sur l'annonce.

Limites : médiane brute, sensible à ce qui se vend chaque année ; euros courants ; avant 2021, des
ventes repérées à la parcelle ; l'API du Cerema n'a pas de fichier figé à rejouer.

## Lot 30 : doublons confirmés dans l'application, fiche absorbée supprimée

Statut : livré le 12 novembre 2026 (code, tests, documentation ; ADR 0043). Une migration
additive (`duplicate_pairs`), une route (`POST /listings/:id/duplicate-distinct`), aucune variable
nouvelle, aucun outil MCP nouveau (42).

- **Pourquoi** : quand Claude lisait une annonce qui ressemblait fort à une fiche suivie, il devait
  demander dans la conversation si c'était le même bien ; le membre répondait sans voir les deux
  fiches, et une réponse remise à plus tard se perdait. Une fiche absorbée par une fusion restait
  en base pour toujours.
- **La question dans l'application** : Claude crée l'annonce malgré le doublon probable ; les deux
  fiches portent en haut « Est-ce le même bien ? ». « Oui, comparer et fusionner » ouvre l'aperçu
  de la fusion ; « Non, deux biens différents » la tranche : la paire n'est plus signalée comme
  doublon ni suggérée pour une fusion. Un doublon certain (même lien, même agence et même
  référence) n'est jamais créé ; le formulaire de l'application bloque toujours, le membre est là.
- **Sept jours pour annuler** : la fiche gardée dit jusqu'à quand la fusion s'annule ; ensuite la
  fiche absorbée est supprimée, à la création d'une annonce ou à la fusion suivante. Ce qu'elle
  avait donné reste sur la fiche gardée.

Limites : la suppression attend une écriture (création ou fusion) dans l'espace ; une fiche
supprimée ne se retrouve plus par son lien direct ni dans l'export.

## Lot 31 : les brouillons au connecteur

Statut : livré le 12 novembre 2026 (code, tests, documentation ; ADR 0044). Une migration
additive (`listing_drafts.updated_at`, `merged_into_draft_id`), aucune variable nouvelle, sept
outils MCP (49).

- **Pourquoi** : Claude ne voyait pas les brouillons (« À valider » et archives) ; chercher des
  doublons parmi les brouillons écartés, corriger une valeur mal lue ou garder un brouillon
  demandait d'ouvrir l'application.
- **Lire et comparer** : les brouillons par statut et par texte, un brouillon complet, les
  brouillons qui se ressemblent, et un brouillon comparé aux annonces suivies. Jamais l'e-mail de
  l'expéditeur d'une alerte.
- **Corriger et décider** : la fiche pré-remplie se corrige ; un brouillon se garde (l'annonce est
  créée), s'écarte, se repêche, ou se reconnaît comme une annonce suivie, toujours après l'accord
  du membre dans la conversation ; à plusieurs, garder ou écarter devient une proposition.
- **Fusionner deux brouillons** : le gardé l'emporte et se complète ; l'autre disparaît des
  archives (supprimé sept jours après, repêchable d'ici là, ADR 0045), son lien et sa raison
  d'écart passent sur le gardé et rejoindront l'annonce créée.

Limites : la ressemblance entre brouillons ne mesure pas de distance ; la fusion de deux brouillons
n'existe qu'au connecteur (dans l'application, on écarte l'un des deux).

## Lot 32 : consulter une annonce sans retourner sur le portail

Statut : livré le 15 novembre 2026 (code, tests, documentation ; ADR 0047). Une migration
additive (`listings.portal_photos`), aucune variable, aucun outil MCP nouveau.

- **Pourquoi** : pour voir les photos, juger une annonce « À valider » ou retrouver les charges et
  la taxe foncière, il fallait rouvrir le portail.
- **Photos du portail** : Claude relève les liens des photos de l'annonce (trente au plus) ;
  l'application les affiche depuis le portail dans la Synthèse de la fiche et dans le détail d'un
  brouillon, sans jamais les télécharger. Une photo retirée par le portail disparaît.
- **Un brouillon se lit comme une fiche** : la première photo en tête de carte, et « Voir tout le
  détail » : photos, les quatre chiffres, l'adéquation, les faits par thème (« non indiqué » pour
  ce qui manque), la description entière, « Ajouter à la liste ».
- **Claude relève tout** : à l'exploration, il ouvre la page de chaque annonce gardée par le tri ;
  partout, une seule liste de consignes (charges annuelles, taxe foncière avec l'extrait lu,
  honoraires, chauffage, lots, photos…) est donnée au connecteur à l'initialisation, et chaque
  réponse dit ce qui n'a pas été relevé.

Limites : les photos dépendent du portail (une annonce retirée les perd) ; le détail d'un
brouillon n'a pas les données de quartier (calculées à la création de la fiche) ; une
exploration est plus longue (une page ouverte par annonce gardée).

## Loyer visé estimé d'après l'observatoire des loyers

Statut : livré le 13 novembre 2026 (code, tests, documentation ; ADR 0046). Aucune migration,
aucune variable nouvelle ; un script de rattrapage (`pnpm refresh:target-rent`).

- **Pourquoi** : une annonce créée par Claude n'a presque jamais de loyer visé ; sans lui, ni
  rentabilité, ni prix cible, ni verdict.
- **Ce qui change** : sans loyer visé, l'application pose la médiane observée de la zone et du
  nombre de pièces × la surface, marquée « estimé » avec sa source : zone de l'adresse, sinon du
  centre du quartier, sinon moyenne des zones de la commune. Un loyer donné (membre, Claude, annonce) n'est jamais remplacé ; une fusion reprend
  le loyer donné de la fiche absorbée.

Limites : les brouillons « À valider » ne sont pas estimés ; sans adresse, l'estimation vient du
centre du quartier ou des zones de la commune (« à confirmer avec l'adresse ») ; l'observatoire ne
distingue pas le vide du meublé.

## Cartes : couches fiables et repères groupés

Statut : livré le 28 décembre 2026 (code, tests, documentation ; ADR 0050). Aucune migration, route
ni variable.

- **Pourquoi** : cocher une couche pouvait ne rien afficher, sans explication ; des annonces du même
  quartier se cachaient l'une l'autre ; les fenêtres étaient illisibles en thème sombre.
- **Ce qui change** : couches affichées sans attendre le fond, chacune avec sa légende et son état ;
  un repère numéroté par endroit ; carte cadrée sur les annonces ; couches et couleur retenues.

Limites : pas de message quand le fond de carte entier est injoignable ; non vérifié sur un iPhone.

## Lot 33 : audit de l'interface et des parcours

Statut : livré le 28 décembre 2026 (code, tests, documentation ; ADR 0051). Aucune migration, route
ni variable.

- **Accueil et étapes** : la visite du jour et la contre-proposition d'un vendeur en tête de « Ce qui
  t'attend » ; plus de bloc en double ; chiffres étiquetés au téléphone, prix cible à À étudier.
- **Listes longues** : tâches, notifications, journal et tâches faites repliés ou groupés.
- **Fiche** : bandeau de décision court hors de la Synthèse, cartes vides retirées.
- **Mode visite** : « Y aller » (adresse, itinéraire, appel) ; seulement ce qui se vérifie sur place.
- **Comparer** : colonne fixe, « Seulement les différences », « Retirer ».
- **Critères, Hypothèses, navigation** : actions rares derrière « Plus », barre d'enregistrement
  seulement quand elle sert, « Claude » dans l'en-tête ; accessibilité relue avec axe.

## Lot 34 : une annonce à valider est une vraie annonce

Statut : livré le 29 décembre 2026 (code, tests, documentation ; ADR 0052). Deux migrations
additives, aucune variable.

- **Pourquoi** : une annonce trouvée par Claude ou reçue par e-mail se lisait dans une vue à part,
  sans repère, quartier ni onglets, et la garder en recréait une autre.
- **Ce qui change** : elle est enregistrée au statut « À valider », avec les mêmes cartes, tableau,
  carte, filtres, tri, comparaison et fiche que les autres ; seules les actions diffèrent (Garder,
  Écarter, C'est la même). La garder change son statut, rien n'est recréé.
- **Sans peser sur le suivi** : ni tâche, ni compteur, ni notification par annonce, ni export tant
  qu'elle n'est pas gardée.
- **Brouillons existants** : convertis à la première ouverture, propositions et liens compris.

Limites : la description complète et le DPE officiel d'une annonce à valider attendent sa première
ouverture ; revenir à la version d'avant demande une remise en état (ADR 0052).

## Lot 36 : doublons à confirmer, sources multiples

Statut : livré le 29 décembre 2026 (code, tests, documentation ; ADR 0054). Une migration additive
(`price_events.link_id`, `price_events.merged_from`).

- **Un seul endroit** : « Doublons à confirmer » (`/annonces/doublons`), un bien à la fois, depuis « Ce
  qui t'attend », « Plus », le menu du compte, l'étape À valider et la fiche.
- **Un geste** : « Fusionner » (deux à dix fiches) ou « Deux biens différents », puis le bien suivant ;
  « Annuler » tout de suite, ou pendant sept jours.
- **Depuis la liste** : cocher des annonces, puis « Fusionner ».
- **Sources** : « 3 sources » sur les lignes, les cartes, le tableau et la fiche, chacune avec son prix,
  son agence, sa référence et son état.
- **Ce qui n'est pas repris est dit avant** (contact d'une autre agence, au-delà des plafonds) ; les
  avis, travaux et notes en double sont recopiés. Une fiche fusionnée ne s'écrit plus.

## Lot 35 : doublons mieux reconnus

Statut : livré le 29 décembre 2026 (code, tests, documentation ; ADR 0053). Aucune migration, route
ni variable. À lancer une fois : `pnpm refresh:duplicates -- --dry-run`, puis sans `--dry-run`.

- **Un seul jugement** qui pèse tous les faits connus des deux côtés : texte, photos du portail (par
  leur lien), diagnostic, charges, honoraires, ancien prix ; un petit écart ne cache plus un doublon,
  un prix rond et une surface identiques n'en font plus un.
- **Après coup** : la question « même bien ? » se pose aussi quand une fiche est corrigée ou complétée.
- **Mesuré** : un corpus synthétique verrouille précision et rappel.

Limites : deux fiches presque vides restent impossibles à départager ; deux lots jumeaux d'un même
programme peuvent poser une question.

## Lot 37 : trier sans quitter l'application

Statut : livré le 29 décembre 2026 (code, tests, documentation ; ADR 0055). Aucune migration ni
variable ; une route (`POST /listings/:id/complete`).

- **Pourquoi** : juger une annonce demandait des allers-retours entre le portail et l'application.
- **La carte du tri** montre les photos en grand (balayage, plein écran), la description entière,
  toutes les données du bien, « non indiqué » compris, la carte et le quartier, l'adéquation, un
  bouton par portail et, s'il y a un doute, l'autre annonce côte à côte.
- **Compléter sur place** : la donnée lue sur le portail se saisit dans le tri, les calculs suivent.
- **Enchaîner** : dans les critères d'abord, la suivante est prête d'avance, tout se fait au clavier,
  et un tri interrompu se reprend.

Limite : une annonce dont les photos n'ont pas été relevées n'en montre pas.

## Lot 39 : calculs dès l'enregistrement, comparaison complète des doublons

Statut : développé le 29 décembre 2026 (code, tests, documentation ; ADR 0057). Aucune migration, route
ni variable. À lancer une fois : `pnpm refresh:target-rent -- --dry-run`, puis sans `--dry-run`.

- **Loyer visé estimé, prix cible et rentabilité** existent dès l'enregistrement, à valider et écartées
  comprises ; Claude les dit dans sa réponse.
- **Doublons côte à côte** : toutes les photos, les textes entiers, plus de faits et les calculs des deux
  fiches, aussi depuis le tri.

Limite : sans surface, sans nombre de pièces ou hors de l'observatoire des loyers, rien n'est estimé.
