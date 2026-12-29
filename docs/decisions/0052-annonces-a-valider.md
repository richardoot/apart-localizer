# 0052. Lot 34 : une annonce à valider est une vraie annonce

Statut : acceptée, 29 décembre 2026. Remplace dans 0026, 0031, 0044, 0045 et 0047 ce qui dit qu'une
trouvaille est un brouillon à part ; leurs règles (jamais ajoutée sans un membre, jamais reproposée,
décision à plusieurs, accord dans la conversation) restent.

## Contexte

Une annonce trouvée par Claude ou reçue par e-mail vivait dans `listing_drafts`, un JSON à côté des
annonces : ses propres cartes, son propre détail, ses propres filtres, sa propre recherche de
doublons et sa propre fusion. Ni repère, ni quartier, ni fiche complète avant d'être gardée ; et la
garder recréait une annonce, avec un autre identifiant.

## Options

- **Rendre la vue des brouillons plus riche** : c'était le lot 32 ; chaque écran reste en double.
- **Un statut `to_validate`** (retenu) : une seule table, les mêmes routes, vues et règles.

## Décision

- **Statut `to_validate`**, étape « À valider ». Garder = `to_study`, même identifiant ; écarter =
  `discarded` avec raison ; repêcher une annonce jamais gardée la ramène à `to_validate`
  (`statusChangeRefusal`). Une annonce gardée ne redevient jamais « à valider ».
- **`listings.never_kept`** : vrai tant que personne ne l'a gardée, écart compris. C'est la seule
  règle d'exclusion : un écarté jamais gardé ne doit pas plus compter dans le suivi qu'une annonce à
  valider, et le statut seul ne le dit pas.
- **`listing_drafts` devient la trace de découverte** (origine, exploration, portail, extrait,
  avertissements, sujet de l'alerte), reliée à l'annonce **sous le même identifiant**. Plus simple
  qu'une table neuve : les liens rattachés d'office, les lignes d'exploration, les anciennes adresses
  et les identifiants que le connecteur connaît restent valables. L'expéditeur n'en sort jamais.
- **Une écriture** (`insertListing`) pour la création à la main, par Claude, par exploration et par
  alerte : lien, vendeur, premier prix, provenances. Une annonce trouvée n'a ni tâche ni checklist :
  elles naissent quand on la garde.
- **Une recherche de doublons, une fusion** : celles des annonces. « C'est la même » et la fusion de
  deux trouvailles sont des fusions d'annonces, annulables sept jours. Un doublon certain rattache
  toujours son lien d'office. Lot 35 (ADR 0053) : chaque annonce trouvée ou convertie passe par
  `refreshQuestions` une fois enregistrée et enrichie, quatre de front ; deux annonces du même
  enregistrement sont donc comparées entre elles. Son lien de découverte compte parmi ses faits, même
  si une autre fiche le portait déjà. Garder ne repose pas une question tranchée.
- **Dans l'application**, mêmes liste, cartes, tableau, carte, filtres, tri, comparaison et fiche ;
  la fiche porte en tête d'où vient l'annonce, et Garder, Écarter, C'est la même.
- **Coût** (ADR 0048, 0049) : enregistrer n'appelle ni géocodeur, ni ADEME, ni Géorisques. Le tri
  cherche déjà chaque adresse, une fois, en cache ; quartier, tram, marché et loyer estimé viennent
  des données importées, quatre annonces de front et huit secondes au plus ; le reste se complète à
  la première ouverture ou quand on garde.

### Où une annonce jamais gardée compte

- **Oui** : liste filtrée par statut, carte, comparaison, doublons, ressemblance, fusion, adéquation
  aux critères (sans notification), étape « À valider », scripts de rattrapage.
- **Non** : `list_listings` et liste sans statut demandé, tâches et checklist, tableau de bord, mise
  en route, « Ce qui a changé », journal courant, notifications (une par exploration, comme avant),
  questions aux agences, vérifications à refaire, rang du prix cible, impact des hypothèses, export.

### Données existantes

Deux migrations, additives : la valeur d'énumération (inutilisable dans la transaction qui
l'ajoute), puis la colonne et un index. **Aucune ligne n'est réécrite en SQL** : l'ancienne version
sert encore pendant `prisma migrate deploy` et son client refuse de lire un statut inconnu ; toute la
liste serait tombée. La conversion est faite par la nouvelle version, à la première lecture de
l'espace (`LegacyDraftsService`) :

- à valider et écartés non absorbés deviennent des annonces du même identifiant, avec liens (ceux des
  absorbés compris), vendeur, repère, propositions, lignes d'exploration et journal reliés ;
- un JSON abîmé est lu champ par champ ; au pire, l'annonce garde titre, prix, commune et lien ;
- seule une valeur que la base refuse réduit une fiche ; une panne passagère (délai, coupure,
  interblocage) laisse le brouillon entier, à convertir ;
- une lecture n'attend jamais une autre conversion et rend la main après six secondes ; une exploration
  ou une alerte qui ne peut pas la finir est refusée, à renvoyer ;
- une annonce enregistrée dont l'adéquation n'a pas été calculée (fonction coupée) est reprise à une
  lecture suivante ; d'ici là elle est « à confirmer », jamais gardée d'un coup ;
- un brouillon à convertir est un brouillon sans annonce : la conversion se rejoue sans effet, un
  brouillon arrivé pendant le basculement est pris à la lecture suivante ; un verrou par espace.

`/annonces?brouillon=<id>` et l'identifiant d'un brouillon absorbé mènent à la bonne fiche, et l'URL
prend l'identifiant de l'annonce rendue.

Tant que la reprise n'est pas finie, la liste et les compteurs des étapes portent `catchingUp` :
l'interface les relit toutes les deux secondes, quinze lectures au plus. Le reste du temps, le champ
est absent et rien n'est relu.

## Conséquences

- **Retour arrière** : l'ancienne version échoue dès qu'une ligne qu'elle lit porte `to_validate`.
  Après une première lecture par la nouvelle, passer d'abord le SQL de la section suivante.
- Écarter demande toujours une raison. « Modifier avant d'ajouter » disparaît : la fiche se corrige
  par section, avant ou après l'avoir gardée.
- Une fusion ne reprend pas le repère de la fiche absorbée quand la gardée n'en a pas (règle des
  annonces).
- Au connecteur, les outils des brouillons gardent leurs noms ; repêcher une trouvaille fusionnée est
  refusé : la fusion s'annule dans l'application.
- L'étape « À valider » lit la liste par pages de 200.
- **Ancienne interface encore installée** (service worker) : elle lit toujours « À valider » par
  `GET /listing-drafts` et son tri fonctionne (`POST /decisions`, `kind: 'draft'`) ; ses autres actions
  sur un brouillon répondent 404 et n'écrivent rien ; « Ajouter » un brouillon qui a un lien est refusé
  comme doublon. Ouverte par un lien direct, une annonce à valider s'y affiche avec un statut vide. Elle
  se met à jour à l'ouverture, ou dans l'heure si elle reste ouverte.
- **Service externe muet** (géocodeur, ADEME) : la recherche est « indisponible », pas faite ; elle est
  refaite à une ouverture suivante, dix minutes plus tard au plus tôt, aussi pour une annonce suivie. En
  complétant une fiche ou en la géocodant de nouveau, un repère n'est jamais remplacé par un moins précis.

## Revenir à la version d'avant

À lancer juste après avoir remis l'ancienne version en service (la nouvelle réécrirait la valeur). Le
statut est lu dans trois colonnes ; il est aussi copié dans trois JSON que l'ancienne version valide :
sans eux, elle perdrait les filtres d'un critère, les doublons d'une trace, ou ne pourrait plus annuler
une fusion. Le journal le contient aussi, sans gêner : l'ancienne version y affiche le mot tel quel.

```sql
BEGIN;
-- Une proposition « la garder » n'a plus d'objet : elle est close, sans statut de départ.
UPDATE app.decision_proposals
SET from_status = NULL,
    closed_at = CASE WHEN state IN ('open', 'to_settle') THEN now() ELSE closed_at END,
    state = CASE WHEN state IN ('open', 'to_settle') THEN 'stale'::app."DecisionState" ELSE state END
WHERE from_status = 'to_validate';
UPDATE app.listing_checks SET suggested_status = NULL WHERE suggested_status = 'to_validate';
UPDATE app.listings SET status = 'to_study' WHERE status = 'to_validate';
UPDATE app.search_criteria
SET filters = replace(filters::text, '"to_validate"', '"to_study"')::jsonb
WHERE filters::text LIKE '%"to_validate"%';
UPDATE app.listing_drafts
SET duplicates = replace(duplicates::text, '"to_validate"', '"to_study"')::jsonb,
    listing_input = replace(listing_input::text, '"to_validate"', '"to_study"')::jsonb
WHERE duplicates::text LIKE '%"to_validate"%' OR listing_input::text LIKE '%"to_validate"%';
UPDATE app.listing_merges
SET moved = replace(moved::text, '"to_validate"', '"to_study"')::jsonb
WHERE moved::text LIKE '%"to_validate"%';
COMMIT;
```

`never_kept` retrouve ces annonces, mêlées aux annonces à étudier : `WHERE never_kept AND status =
'to_study'`. La même condition les remet « à valider » si la nouvelle version revient.
