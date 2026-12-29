# 0051. Lot 33 : chaque chose une fois, ce qui presse d'abord, le détail à la demande

Statut : acceptée, 28 décembre 2026. Précise 0029 (fiche), 0031 (étapes et décisions), 0033
(téléphone et accueil), 0034 (mode visite) et 0036 (comparaison).

## Contexte

Audit de toutes les pages et des parcours du besoin (P1 à P6) sur le jeu de démo, au téléphone
(390 px) et sur ordinateur (1 440 px), avec axe. Pas de débordement ni d'erreur, mais :

- **Un parcours s'arrêtait** : la contre-proposition d'un vendeur n'apparaissait nulle part dans
  « Ce qui t'attend » ; la visite du jour passait après le tri.
- **Trop long au téléphone** : l'accueil disait trois fois « À valider » et deux fois les nouvelles
  annonces ; 71 tâches, 48 notifications et 50 lignes de journal dépliées (6 500 à 7 500 px).
- **Des chiffres sans intitulé** au téléphone : « 139 000 € · 149 425 € » ne dit pas lequel est le
  prix, et le prix cible, la question de l'étape À étudier, n'y était pas.
- **Rien pour aller à la visite** : ni adresse, ni itinéraire, ni téléphone ; des vérifications de
  bureau (mairie, règlement, loyer de marché) parmi les points à voir sur place.
- **Comparer** : l'intitulé des lignes disparaissait en défilant ; impossible de retirer une annonce.
- Des boutons lourds au premier plan (supprimer un critère), une barre d'enregistrement affichée
  sans rien à enregistrer, des cartes vides, deux repères `main`, des liens distingués par la seule
  couleur.

## Décision

- **Ce qui presse d'abord** : `agendaOf` commence par la visite du jour, puis `counter_offers` (lot
  33), puis l'ordre d'avant. L'étape Offres dit « n à répondre » avant « Réponse attendue ».
- **Chaque chose une fois** : le bloc « À valider » de l'accueil et deux tuiles sont retirés ; dans
  la Synthèse, le bandeau de la proposition suffit, sans second bouton ; un côté vide de « Ce qui
  plaît / À surveiller » n'est pas montré.
- **Le détail à la demande** : trois tâches par annonce, dix notifications déjà lues, les tâches
  faites de la fiche repliées, sauf celle dont une réponse attend encore « Appliquer ». Un repli dit
  toujours combien il cache. Le journal se lit par jour ; « Web », le cas ordinaire, ne se dit plus.
- **Un chiffre a toujours son intitulé**, au téléphone aussi ; « Prix cible » entre dans À étudier.
- **Mode visite** : carte « Y aller ». L'itinéraire n'est proposé que pour une adresse connue à la
  rue ou au numéro ; c'est un lien, rien n'est transmis avant le clic. Le contact n'est jamais gardé
  sur l'appareil, l'adresse l'est avec le reste de la visite. `visitPoints` écarte ce qui se vérifie
  à un bureau.
- **Comparer** : première colonne fixe, « Seulement les différences », « Retirer » au-delà de deux.
- **Actions rares derrière « Plus »** (archiver et supprimer un critère), confirmation inchangée.
- **« Claude » dans l'en-tête** à partir de 1 024 px ; il reste dans le menu du compte.

## Conséquences

- Aucune route, migration ni variable. `WorkflowAgendaKey` gagne `counter_offers`.
- Non changé : le signe de l'effort mensuel (« −51 €/mois » pour une sortie d'argent), différent du
  réglage « effort maximal 150 € », suit le modèle de calcul.
- Non vérifié sur un iPhone.
