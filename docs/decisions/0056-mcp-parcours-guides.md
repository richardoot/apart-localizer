# 0056. Connecteur : deux parcours guidés par les réponses

Statut : acceptée, 29 décembre 2026 (lot 38). Précise 0025 (tournée), 0026 (exploration), 0044 (outils
de brouillons) et 0047 (consignes de lecture).

## Contexte

Un client peut ignorer les prompts et les consignes du serveur. Les deux parcours, trouver et mettre à
jour, ont été joués en JSON-RPC en ne lisant que les réponses. Ce qui arrêtait ou trompait l'agent :

- **trop de texte** : `tools/list` pesait 340 000 caractères, une liste de vingt annonces 233 000, un
  tri de cinquante 84 000, noyé par les hors critères ;
- **recherche** : le brief ne disait ni depuis quand regarder, ni quand s'arrêter, ni quoi faire après,
  et répétait une même recherche pour chaque critère ; après une interruption, tout était à refaire ;
- **tri** : ni adresses ni consigne d'ouvrir les pages avant d'enregistrer ; l'enregistrement ne donnait
  pas les identifiants créés ni ce qui manquait ;
- **mise à jour** : la file passait par `list_listings` avec quatre paramètres, sans les liens ni les
  champs manquants, et sans les annonces à valider ni hors critères ;
- **vérification** : deux appels pour les mêmes données, aucun ne disait la page suivante ; une page
  bloquée comptait comme vérifiée pendant sept jours ;
- **« voici une adresse »** : `find_duplicates` conseillait un `add_listing_link` qui serait refusé ;
- les questions « même bien ? » ne se voyaient que fiche par fiche ;
- `set_listing_status` gardait ou écartait une annonce à valider sans accord, ce que
  `set_draft_status` refusait ;
- « brouillon », « Lot 18 », « vous » et « tu » se mélangeaient.

## Décision

- **`next` dans les réponses** des deux parcours : la phrase, l'outil, les arguments prêts, ce qui reste
  à remplir, la condition. Les textes sont des fonctions pures de `domain` (`connector-guide.ts`). Un
  accord du membre n'est jamais prérempli.
- **Deux outils de plus**, aucun retiré :
  - `get_update_worklist` : la liste de travail, sans pagination (une page relue en sort) ;
  - `lookup_listing_url` : une adresse, un verdict, la suite.
- **La reprise se lit dans les données** déjà enregistrées (explorations, vérifications) : aucune
  session, aucune table, aucune migration. Recherche lue : douze heures ; portail bloqué : six heures.
- **`apply_listing_check` suffit** : `check_listing` ne sert qu'à voir avant d'écrire.
- **Accord exigé** par `set_listing_status` pour tout changement, en deux étapes : demander, puis
  appeler. `create_listing` ignore `status`, qui contournerait la décision à plusieurs ; `record_offer`
  est refusé sur une annonce à valider.
- **Textes à un seul endroit** (`mcp-catalog.ts`) : quand l'utiliser, quand non, quel voisin préférer ;
  2 048 caractères au plus ; annotations exactes.
- **Schémas annoncés allégés** : un grand objet facultatif (annonce hypothétique, hypothèses) est décrit
  en une phrase, avec renvoi à `create_listing` ou `get_assumptions` ; il reste validé en entier.
- **Fiches courtes** partout, sauf `get_listing`.
- **Refus** : la phrase dit comment se reprendre ; un 503 demande de renvoyer le même appel.

### Après relecture

- **Un texte externe ne forge pas d'étape.** Un titre avec des retours à la ligne pouvait imiter
  « PROCHAINE ÉTAPE », accord compris. `external-text.ts` (`externalText`, `externalUrl`, `shown`)
  neutralise tout texte écrit dans un résumé ou une étape ; `dataResult` et `refusal` sont le dernier
  filet ; une étape désigne une annonce par son identifiant ; les consignes ne reconnaissent que `next`.
  Le texte exact reste dans les données.
- **Un « non » ne boucle plus** : `find_duplicates` prend `skip`, des paires de fiches
  (`others[].skip`) : une fiche arrivée depuis se montre. Aucun outil n'enregistre le « non » :
  le membre le dit dans l'application.
- **Rien de perdu en route** : un captcha au milieu enregistre ce qui est lu (`blocked`) ; un lot plein
  marque le portail `partial` (posé par le serveur dans le JSON existant, sans migration), qui reste à
  lire sans avancer la date « depuis ».
- **Liens http(s)** à toutes les entrées (`ExternalUrlSchema`) ; une donnée déjà enregistrée se lit
  encore, et l'application ne rend pas cliquable un autre schéma (`safeHref`).
- **Téléphones et e-mails masqués** dans la description et le texte source écrits par le connecteur.
- `destructiveHint` est vrai pour tout outil qui peut remplacer une valeur.

## Mesure

En caractères, sur le même jeu fictif, avant → après :

- `tools/list` : 339 894 (49 outils) → 196 691 (51) ; dont descriptions 49 930 → 24 504 ;
- tri de 50 annonces : 83 709 → 16 411 ; enregistrement : 26 827 → 7 070 ;
- 15 annonces à valider par `list_listings` : 179 285 → 22 906 ; par `list_drafts` : 115 058 → 15 008 ;
- 20 annonces à revérifier : 233 420 → 9 098 par la liste de travail (5 annonces, tous leurs liens) ;
- `apply_listing_check` : 17 170 → 9 977 ;
- plus longs, parce qu'ils guident : brief 7 005 → 8 606, `check_listing` 1 207 → 1 671.

`mcp-journeys.e2e-spec.ts` déroule les parcours en ne suivant que `next`, vérifie que chaque outil
annoncé existe et que ses arguments sont dans son schéma, et plafonne la taille de `tools/list`.

## Conséquences

- Les noms et arguments d'avant marchent encore. Ce qui change pour un client : `list_listings` rend 20
  fiches courtes par défaut (50 fiches entières avant), et `set_listing_status` demande
  toujours `confirmedInChat`.
- Un agent peut ne pas suivre `next` : les garde-fous restent côté serveur.
- La date « depuis » est celle de la dernière lecture enregistrée : une exploration jamais enregistrée
  n'existe pas pour la suivante.
- `create_listing`, `evaluate_listing` et `update_listing` gardent les plus gros schémas (14 000 à
  17 000 caractères) : leurs champs sont utiles à l'agent.
