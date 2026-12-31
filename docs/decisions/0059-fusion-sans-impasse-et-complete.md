# 0059. Fusion : un choix sans impasse, une fiche gardée complétée

Statut : acceptée, 31 décembre 2026. Précise les ADR 0052 et 0054.

## Contexte

- L'écran laissait choisir une fiche jamais gardée à la place d'une fiche suivie, puis refusait la fusion.
- La fusion complétait déjà les vides de la fiche gardée, sans le dire sur la page Doublons. Deux cas
  se perdaient : la moitié d'un DPE, d'un étage, d'honoraires ou d'une époque quand les deux fiches
  n'avaient aucun champ commun ; la référence d'une agence déjà connue sans elle.

## Décision

1. **Le choix impossible n'est pas proposé** (`keepChoiceRefusal`, `neverKeptOverKept`) : la case est
   grisée, avec la raison. À trois fiches ou plus, garder une jamais gardée laisse les suivies en dehors
   (`defaultAbsorbed`). Le serveur refuse toujours.
2. **Ce qui sera complété est dit avant** (`mergeGroupFillLines`), par les règles de la fusion
   elle-même ; `DuplicateSide.values` porte les valeurs comparées.
3. **Une moitié manquante se complète si elle tient avec ce que la fiche dit déjà** (`groupAgrees`) :
   une consommation compatible avec la classe, un étage avec son libellé, une année avec son époque. Un
   champ commun qui se contredit bloque toujours le groupe. Un montant et un pourcentage d'honoraires
   disent la même chose : l'un connu, l'autre ne se complète pas.
4. **La même agence se complète** (`mergeSellersPlan`, `completed`) : nom, référence ou type manquant.
   `principalBefore` garde l'état d'avant pour l'annulation.

## Conséquences

- Une valeur connue de la fiche gardée n'est jamais remplacée par ces règles : seuls les vides changent.
- Les fusions déjà faites ne sont pas reprises. Aucune migration.
