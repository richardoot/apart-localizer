# 0050. Cartes : des couches qui s'affichent et disent leur état, un repère par endroit, un affichage retenu

Statut : acceptée, 28 décembre 2026. Précise 0020 (fonds de carte), 0021 (équipements et quartiers),
0022 (repères) et 0036 (panneau « Couches et légende »).

## Contexte

Audit des trois cartes (annonces, périmètre d'un critère, quartier de la fiche), rejoué avec le vrai
MapLibre dans Chromium ; les tests, eux, le simulent et ne voyaient rien.

- **Cocher une couche pouvait ne rien afficher.** Les couches se posaient à l'événement `load`, qui
  attend toutes les tuiles du premier affichage : une tuile lente ou bloquée, et rien ne venait (ni
  périmètre, ni arrêt, ni dessin sur la carte d'un critère). Rien ne disait non plus qu'une couche se
  chargeait, avait échoué, était vide ou tronquée (ventes DVF au-delà de 2 000).
- **Un clic sur la carte du quartier n'ouvrait jamais un point** : la recherche citait des couches
  absentes de cette carte, et MapLibre refuse alors toute la recherche.
- **Un clic sur un repère ouvrait deux fenêtres**, celle de l'annonce et celle du quartier dessous.
- **Des annonces cachées** : celles d'un même quartier tombent sur son centre ; seule celle du dessus
  était visible et cliquable.
- **Fenêtres illisibles en thème sombre** : encre claire sur le fond blanc de MapLibre.
- Chaque case cochée renvoyait toutes les couches et parcourait toutes leurs coordonnées ; couches,
  couleur et endroit regardé se perdaient en quittant la page ; la couleur des repères n'avait pas de
  légende, « à visiter » et « visitée » avaient la même ; textes de MapLibre en anglais.

## Décision

- **Poser au style, pas aux tuiles** : `onStyleReady` (`lib/map-view.ts`, événement `style.load`) sur
  les trois cartes. `upsertGeoJsonLayer` ne renvoie pas une collection inchangée ; plus de
  surveillance profonde.
- **Une liste de couches unique** : `LayerPicker` (cartes des annonces et du quartier), décrite dans
  `lib/map-layer-options.ts`. Couches rangées par question, légende à côté de chaque case, état sous
  la case (chargement, échec et « Réessayer », rien ici, 2 000 au plus), « Tout masquer ». Au
  téléphone, le panneau s'ancre en bas de la carte, qui reste visible.
- **Cliquer** : `featureAt` ignore les couches absentes et cherche dans une marge (4 px à la souris,
  14 px au doigt) ; un clic sur un repère ne traverse plus (`isOnMarkerOrPopup`). Les ventes
  comparables de la fiche ouvrent leur fenêtre. Échap ferme une fenêtre et abandonne le placement.
- **Un repère par endroit** : `groupByPoint` (même point, même précision) ; un nombre, et la fenêtre
  liste les annonces. Pas de grappes selon le zoom : zoomer sépare déjà des points distincts.
- **Retenu** : couches et couleur par personne et par appareil (store `mapDisplay`, `localStorage`,
  comme le fond) ; l'endroit regardé pour la session. Première ouverture cadrée sur les annonces,
  « Tout voir » y ramène.
- **Ventes DVF** : l'emprise demandée est élargie à une grille d'un centième de degré ; un petit
  déplacement ne relit rien (ADR 0048).

## Conséquences

- Aucune route, migration ni variable. `useMapLayers` rend `{ data, status, retry }`.
- Le faux MapLibre des tests refuse une recherche sur une couche absente et émet `style.load` avant
  `load`, comme le vrai.
- Si le style du fond lui-même ne se charge pas, seuls les repères s'affichent et rien ne le dit
  encore. Non vérifié sur un iPhone.
