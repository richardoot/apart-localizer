# 0054. Doublons à confirmer par bien, fusion en un geste, sources visibles

Statut : acceptée, 29 décembre 2026 (lot 36). Complète 0037 (fusion) et 0043 (questions, sept jours) ;
remplace dans 0037 « l'historique des prix reste sur la fiche absorbée » et « la fiche gardée l'emporte
toujours ».

## Contexte

La fusion existait, mais il fallait trouver la question sur chaque fiche, ouvrir un aperçu, et
recommencer paire par paire. Trois fiches du même bien demandaient deux fusions. Des faits se perdaient
aussi : l'historique des prix de l'absorbée, supprimé avec elle au bout de sept jours, une partie de ses
photos, et un repère plus précis que celui de la fiche gardée.

## Décision

- **Un bien, pas une paire** (`duplicateGroupsOf`) : A~B et B~C forment un groupe de trois. La page
  `/annonces/doublons` montre un groupe à la fois, puis le suivant. `?avec=<id>` commence par le bien
  d'une fiche ; `?fiches=a,b,c` compare des annonces cochées dans la liste.
- **Décider sans portail** : photos, faits ligne par ligne (« diffère » écrit), sources, extrait du
  texte, ce qui se ressemble et ce qui diffère. `DuplicateComparison.vue` reçoit un groupe et émet
  `merge` et `distinct` ; il sert aussi ailleurs (le tri).
- **La fiche gardée** (`suggestKeepAmong`) : une fiche suivie avant une jamais gardée (0052), puis la
  plus avancée, celle qui porte le plus de travail des membres, la plus complète, la mieux placée, la
  plus ancienne. Une seule règle pour la page, le tri et le connecteur. Le membre peut en choisir une autre, sauf une jamais gardée à la place d'une suivie.
- **Les valeurs en conflit** (`mergeChoices`) : la source la plus sûre (membre, agence, données
  ouvertes, page, IA, estimation), la description la plus longue, sinon la fiche gardée. Les choix sont
  repliés, modifiables. DPE, honoraires, étage et époque viennent chacun d'une seule fiche
  (`fieldsReadTogether`) : un vide ne se complète que si le reste du groupe est vide ou dit la même
  chose, et une valeur choisie entraîne les autres.
- **Ce qui est repris** : liens (avec l'agence lue), agences, photos du portail réunies dans la limite, prix
  de l'absorbée avec leur source (`price_events.merged_from`, `link_id`), faits manquants, notes, raison
  d'écart, scénarios, questions posées avec d'autres fiches. Le repère de l'absorbée est repris s'il
  manque ou est plus précis, jamais à la place d'un repère posé à la main. Une valeur non retenue est
  écrite au journal de la fusion.
- **Ce que chaque fiche ne porte qu'une fois** (`listing-merge-details.ts`) : l'avis d'un membre qui en a
  un sur les deux fiches est recopié à la suite de celui de la gardée, donc lu sous les mêmes règles
  (masqué, il le reste). Les travaux et la phase 2 complètent les vides, leurs notes sont recopiées ;
  des postes de travaux ne s'ajoutent jamais à d'autres, ils compteraient deux fois. Le contact de
  l'annonceur ne se complète que pour la même agence ; ni le journal ni la trace de la fusion n'en
  gardent la valeur.
- **Ce qui ne l'est pas est dit avant** (`mergeGroupLeftLines`, `mergeLeftBehindLines`) : le contact
  d'une autre agence, une tâche que la gardée a déjà, les photos et agences au-delà du plafond, le
  journal de l'absorbée. L'application ne promet plus que rien n'est perdu.
- **Une fiche fusionnée ne s'écrit plus** (`assertListingOpen`) : offre, visite, prix, avis, tâche,
  message, étude, vérification, décision et réponse « distinct » sont refusés (409). Le refus porte
  `mergedIntoId`, et la file hors ligne du mode visite repart sur la fiche gardée ; un avis n'y remplace
  jamais celui qui s'y trouve. Effacer un contact reste permis.
- **Le prix se choisit et s'annonce** (`listing-merge-price.ts`, choix `price` d'un groupe, `takePrice`
  d'une fusion à deux) : par défaut le plus bas en ligne, sauf un prix saisi par un membre que ses liens
  n'affichent pas ; la phrase « Prix retenu… » ou « Prix gardé… » est en vue avant de confirmer, et dans
  la réponse du connecteur.
- **Une seule bannière par fiche**, repliée en une ligne hors de la Synthèse ; plusieurs ressemblances
  mènent à leur comparaison commune.
- **Des fiches dites distinctes entre elles** ne sont pas présélectionnées ensemble ; les réunir avertit.
- **Les prix d'une fiche fusionnée restent à part** (`sourcePriceEvents`) : ils n'entrent ni dans
  `priceEvents`, ni dans la baisse constatée, ni dans la négociation.
- **API** : `GET /duplicates/groups`, `GET /duplicates/compare?ids=`, `POST /duplicates/distinct`,
  `POST /duplicates/reopen`, `POST /listings/:id/merge-group`, `POST /listing-merges/undo`. Chaque
  écriture tient en une transaction, verrouille les fiches dans le même ordre et se rejoue sans effet ;
  les lectures font un nombre constant de requêtes, quel que soit le nombre de groupes.
- **Décision à plusieurs** : inchangée. Une fusion est un fait, appliqué tout de suite ; la proposition
  en cours sur une fiche absorbée est close (0037).

## Conséquences

- Migration additive : l'ancienne version de l'application lit et écrit la même base pendant la mise en
  ligne.
- « Annuler » d'un groupe défait ses fusions ensemble, en ordre inverse. Une à une, elles s'annulent de
  la dernière à la première (409 sinon) : l'état d'avant de chacune est celui que la précédente a
  laissé. Les fiches sont réservées avant la relecture : deux envois n'en font qu'un.
- « Annuler » rend le prix d'avant et sa provenance, et retire de l'historique le changement écrit par la
  fusion : il ne reste aucune fausse baisse. Un prix changé depuis n'est pas repris.
- Une écriture restée hors ligne plus de sept jours vise une fiche supprimée : elle reste « à revoir »
  sur l'appareil.
- La fusion avec une fiche cherchée à la main, dans « Le bien », garde son aperçu du lot 27 : la fiche
  gardée y l'emporte sur les valeurs en conflit.
- Le connecteur garde `merge_listings`, une paire à la fois, après l'accord du membre.
