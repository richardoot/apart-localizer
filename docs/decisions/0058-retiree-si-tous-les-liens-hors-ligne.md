# 0058. « Vendu ou retiré » seulement si tous les liens sont hors ligne

Statut : acceptée, 30 décembre 2026. Complète 0025, 0028 et 0056 ; amende 0052 (étapes d'une annonce
à valider).

## Contexte

- Une fiche porte souvent plusieurs liens, vers plusieurs portails ou agences. Une page disparue ne dit
  pas que le bien est vendu : un autre lien est peut-être en ligne. La proposition de statut en tenait
  compte, pas le changement lui-même.
- L'application et la vérification proposaient « Vendu ou retiré » pour une annonce à valider disparue,
  mais le serveur refusait ce passage : il fallait l'écarter, comme si elle n'avait pas plu.

## Décision

1. **Par le connecteur, `sold_or_withdrawn` est refusé tant qu'un lien est noté en ligne**
   (`withdrawalRefusal`, `domain`). Le refus nomme les portails à relire. Chaque lien se constate par
   `apply_listing_check` ; un captcha, une connexion demandée ou un blocage n'est pas une preuve. L'accord
   du membre reste demandé.
2. **L'application reste libre** : un membre peut savoir par l'agence que le bien est vendu alors que la
   page est encore affichée.
3. **Une annonce à valider peut passer « Vendu ou retiré »**. C'est un fait, pas un choix : pas de
   proposition à plusieurs. Elle reste « jamais gardée » (hors du suivi et des compteurs) et se repêche
   « À valider ». Les réponses du connecteur proposent ce statut au lieu d'écarter.

## Conséquences

- Les outils « brouillons » comptent ces annonces parmi les écartées (`dismissed`).
- Une fiche sans lien peut être passée « Vendu ou retiré » : rien à vérifier.
