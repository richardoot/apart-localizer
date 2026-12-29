# 0057. Une annonce est calculée dès son enregistrement ; comparaison complète des doublons

Statut : acceptée, 29 décembre 2026 (lot 39). Amende 0046 (les annonces à valider sont estimées), 0052
(ce qui suit l'enregistrement) et 0054 (ce que la comparaison montre).

## Contexte

- **Loyer visé absent** des annonces trouvées : l'estimation (ADR 0046) venait avec les données
  ouvertes, après l'enregistrement et dans une limite de temps. La reprise ne cherchait que les
  annonces sans adéquation : une annonce coupée entre les deux restait sans loyer, donc sans prix cible
  ni rentabilité, jusqu'à l'ouverture de sa fiche. Les écartées n'étaient jamais estimées. La
  conversion des anciens brouillons (lot 34) a mis presque toutes les annonces à valider dans ce cas.
- **Doublons** : la comparaison côte à côte existait, avec de petites photos vues une par une, un
  extrait du texte et peu de faits. Dans le tri, une vue plus courte encore. Il fallait rouvrir les
  portails pour être sûr.

## Décision

1. **Le loyer visé estimé s'écrit avec l'annonce**, dans la même transaction, quelle que soit son étape
   (`FoundListingsService.prepare`, `ListingEnrichmentService.estimateFor`). Le prix cible, le rendement
   et le verdict, calculés à la lecture, existent donc aussitôt. Règle et provenance de 0046
   inchangées : jamais à la place d'un loyer donné, rien sans surface, pièces ou commune couverte.
2. **Ce que la limite de temps laisse est repris** : `resume` complète aussi, par lots et à valider
   d'abord, les annonces jamais gardées sans `open_data_context`. Une annonce qui échoue n'est pas
   retentée à chaque lecture.
3. **Au connecteur**, `record_exploration` rend pour chaque annonce créée le loyer visé (dit estimé), le
   prix cible et le verdict, ou ce qui manque pour les calculer.
4. **La comparaison des doublons** montre toutes les photos et les textes entiers des deux fiches à la
   fois, davantage de faits (taxe foncière, lots, chauffage, cave…) et les calculs de l'application. Un
   texte libre ou un calcul n'est jamais dit « diffère ». Le tri l'ouvre sur place (« Comparer en
   détail »), la fiche par « Comparer côte à côte ».

## Options écartées

- **Allonger la limite de temps** : elle protège l'enregistrement ; un lot plus gros la dépasserait encore.
- **Une carte dans la comparaison** : la plupart des repères sont au quartier ou à la commune ; l'écart
  mesuré est déjà dit quand il a un sens.

## Conséquences

- Aucune migration ni variable. Rattrapage des annonces existantes, une fois :
  `pnpm refresh:target-rent -- --dry-run`, puis sans `--dry-run`.
- `DUPLICATE_SIDE_PHOTOS` passe de 6 à 30 : des liens, chargés seulement si on les demande.
