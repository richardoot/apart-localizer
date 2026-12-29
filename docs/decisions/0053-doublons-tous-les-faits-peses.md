# 0053. Doublons : chaque fait pèse, un seul jugement, des questions posées après coup

Statut : acceptée, 29 décembre 2026 (lot 35). Remplace les notes et les contradictions de 0041 ;
précise 0037 (ressemblance) et 0043 (questions posées sur les deux fiches).

## Contexte

La règle de 0041 partait de motifs fixes (lien, référence, adresse, trio commune, prix, surface), et
un seul fait contraire écartait la paire. À l'usage :

- **des doublons perdus** : un portail compte une pièce ou un étage autrement, arrondit la surface,
  affiche le prix hors honoraires ou l'ancien prix, donne une autre année de construction ;
- **des voisins accusés** : deux T3 différents au même prix rond et à la même surface suffisaient ;
- le texte, les photos, le diagnostic, les charges et la taxe foncière, relevés depuis le lot 32, ne
  servaient pas ;
- la ressemblance (fusion) notait autrement que les doublons ;
- rien n'était cherché quand une fiche était corrigée ou complétée après sa création.

## Mesure

`packages/domain/test/fixtures/duplicate-corpus.ts` : des paires synthétiques étiquetées « même bien »
ou « autre bien », tirées des situations rencontrées, sans aucune donnée réelle.
`duplicate-corpus.spec.ts` rejoue l'ancienne règle, gardée en fixture, et verrouille la nouvelle.

- Question posée (0,7) : précision 67 % → **100 %**, rappel 41 % → **93 %**.
- Signal rendu (0,5) : précision 62 % → **80 %**, rappel 45 % → **97 %** ; deux des signaux à tort sont des
  références partagées, demandées exprès au membre (voir « Certain »).

Le corpus a servi à régler les poids : ces chiffres disent que les situations connues sont bien
jugées, pas ce que la règle vaudra sur des annonces nouvelles. Rejouée sur toutes les paires d'un
espace réel (214 annonces et brouillons, sans les distances), l'ancienne règle signalait 188 paires
dont 87 au seuil de la question ; la nouvelle 84, dont 51. À la relecture, presque toutes ces 51
semblent justes ; ce n'est pas une vérité de terrain.

## Décision

- **Peser, pas compter** (`duplicate-evidence.ts`) : chaque fait connu des deux côtés ajoute ou
  retire des points selon ce qu'il distingue (un prix à l'euro près plus qu'un prix rond). Un fait
  inconnu ne pèse rien. La somme devient une note de 0 à 0,97.
- **Faits ajoutés** : description (suites de trois mots, formules d'agence retirées), photos du portail
  (identité du lien, jamais téléchargées), référence citée dans le texte de l'autre, diagnostic DPE,
  charges, taxe foncière, lots, étages de l'immeuble, surface au sol, ancien prix, prix net
  d'honoraires.
- **Deux sortes d'écarts.** Explicable (une pièce, un étage, quelques pour cent) : il baisse la note.
  Fort (deux pièces, deux étages, plus de 12 % de surface, plus de 25 % de prix, trois classes de DPE,
  lieux à plus de 500 m, même agence avec une autre référence) : il écarte. Une preuve (texte, photos,
  diagnostic) ramène une paire à un seul écart fort au rang de signal, sous le seuil de la question.
- **Certain** est réservé au même lien, et à la même agence **identifiée** avec la même référence
  **sans rien qui se contredise** (relecture du lot). Le nom d'un réseau ou d'un promoteur, seul, ne
  dit pas quelle agence (`isNetworkName`), et les lots d'un programme neuf partagent souvent une
  référence : un écart fort, une autre commune, ou deux écarts parmi surface, pièces, étage et
  adresse suffisent à douter. Le motif devient `same_reference_to_confirm` : jamais rattaché
  d'office, une annonce à valider et une question, quelle que soit la note.
- **Un même lien n'écrase pas en silence.** Une exploration ou une alerte e-mail qui lit, au lien
  d'une annonce suivie, un prix à plus de 25 %, une surface à plus de 12 % ou deux pièces d'écart
  (`LISTING_CHECK_HOLD`) n'applique rien : la vérification est notée « À confirmer » et le membre
  choisit dans l'Historique, « Appliquer ces valeurs » ou « Garder la fiche ». Une vérification
  demandée par un membre s'applique comme avant.
- **Un seul jugement**, `assessDuplicate`, pour la création, les questions, les suggestions de fusion,
  l'exploration et le connecteur. « Proche » commence à 0,3, « très proche » à 0,7.
- **Après coup** : `DuplicatesService.refreshQuestions` suit chaque écriture qui change un fait comparé,
  pose les questions et retire celles qui ne tiennent plus. Même un doublon certain entre deux fiches
  enregistrées devient une question. Jamais pour une paire déclarée distincte, montrée au membre lors
  d'un « Créer quand même », déjà reliée par une republication, ou entre deux fiches archivées.
- **Sobre** : la base trie d'abord (surface à ±35 %, prix à ±45 %, valeurs inconnues gardées, ou lien ou
  référence en commun) ; les écarts entre lieux ne se mesurent que pour les paires retenues. Aucune
  recherche à la lecture d'une fiche. Pour un enregistrement de plusieurs annonces
  (`refreshQuestionsFor`), l'espace est lu une fois sans les textes, qui ne viennent que pour les
  fiches retenues par le tri. Mesuré sur 30 annonces dans un espace fictif de 330 : 502 requêtes,
  51 Mo et 2,4 s avant ; 31 requêtes, 1,7 Mo et 1,3 s après, mêmes questions. Au-delà de cinq
  secondes, le reste est laissé sans adéquation et repris par `FoundListingsService.resume`.
- **Fusion et questions** : une question vers une fiche fusionnée n'est plus retirée ; annuler une
  fusion rend ses questions telles quelles et relance la recherche pour la fiche rendue.

## Conséquences

- Aucune migration ni variable. `DuplicateCandidate` garde sa forme ; six motifs s'ajoutent.
- `pnpm refresh:duplicates -- --dry-run`, puis sans `--dry-run`, pose les questions entre les annonces
  déjà enregistrées.
- Commune, prix et surface seulement voisins ne suffisent plus : `find_duplicates` demande au
  connecteur tout ce que la page dit et renvoie sinon vers `find_similar_listings`.
- Manqués connus : deux annonces presque vides aux chiffres ronds, prix et surface à 2 % près sans
  autre fait, et une fiche dont la surface ou le prix est faux au-delà du tri de la base (sauf lien ou
  référence en commun).
- Deux appartements jumeaux d'un même programme neuf, au même texte et aux mêmes photos, peuvent encore
  poser une question : le membre répond une fois.
