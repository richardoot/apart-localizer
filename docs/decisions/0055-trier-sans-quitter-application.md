# 0055. Lot 37 : trier sans quitter l'application

Statut : acceptée, 29 décembre 2026. Complète 0031 (mode tri), 0034 (réponse immédiate) et 0052
(annonces à valider).

## Contexte

Pour juger une annonce, un membre ouvrait le portail, revenait, puis retournait chercher un champ. Le
tri montrait quatre chiffres, quelques raisons, une description coupée et un lien. Ni photos, ni
carte, ni ce qui manque, alors que presque tout est déjà en base. Et une donnée lue sur le portail se
saisissait dans la fiche, donc hors du tri.

| Ce qu'on va chercher sur le portail    | Avant le lot        | Depuis                                  |
| -------------------------------------- | ------------------- | --------------------------------------- |
| Photos                                 | non                 | galerie, balayage, plein écran          |
| Description                            | coupée, repliée     | entière                                 |
| Étage, DPE, charges, taxe, copropriété | si connus, repliés  | toujours dits, « non indiqué » compris  |
| Où c'est                               | commune et quartier | carte, précision, tram, courses, ventes |
| Qui vend, sur quels portails           | un lien             | un bouton par portail, vendeur          |
| Est-ce la même que l'autre ?           | un titre            | les deux fiches côte à côte             |

## Décision

- **Une carte complète**, deux colonnes à partir de 1024 px (ce qui se regarde, ce qui se juge), une
  seule au téléphone dans l'ordre où l'on décide. Les actions sont collées en bas à toutes les
  tailles ; les messages se posent au-dessus (`--page-bar`).
- **Compléter sur place** : une ligne, ou d'un coup tout ce qui manque d'utile. Seuls les champs
  changés partent, sous `expectedUpdatedAt`, provenance « saisi » ; des charges se saisissent au
  mois, au trimestre ou à l'année. Ouvrir un portail ouvre cette saisie pour le retour. Un choix, une
  annulation ou « Quitter » pendant une saisie passe par la garde des modifications.
- **Questions à l'agence** : proposées pour une annonce suivie. Une annonce jamais gardée n'en a pas
  (0052) : la carte dit qu'elles naîtront si on la garde.
- **Doublon** : « C'est la même » garde la fiche que la règle commune désigne (0054) et dit
  laquelle. Si celle de la carte est gardée, elle reste à trier. « Deux biens différents » laisse la
  carte. Trois fiches ou plus : la comparaison complète s'ouvre dans la carte. Ce sont la fusion et la
  paire distincte habituelles.
- **Ordre** : dans les critères, à confirmer, à la marge, hors critères ; puis la rentabilité ; puis
  l'ordre reçu (`orderTriageQueue`). L'ordre est figé au début de la session.
- **Reprise** : la session passe de `sessionStorage` à `localStorage`, par membre et par étape, sept
  jours. Fermer l'application en plein tri n'oublie plus les propositions à annoncer. Quitter ou
  terminer l'efface. L'ordre et la position sont gardés dès l'ouverture : recharger ou revenir de la
  fiche rend la même carte ; une reprise n'est proposée qu'après un premier choix.
- **Une annonce d'avance, jamais plus** : `POST /listings/:id/complete` fait l'enrichissement de la
  première ouverture (une seule fois par annonce) sans la marquer « vue ». Il part pour la carte
  affichée depuis 250 ms, puis pour la suivante ; traverser dix cartes n'appelle rien. La liste n'est
  pas relue pendant la session. Géorisques n'est pas appelé par le tri.
- **Aucune page de portail intégrée ni téléchargée** : un nouvel onglet.
- **Prix cible** : sans loyer, « À surveiller » n'annonce plus de décote, ici comme dans la fiche.

- **Chiffres connus** : une seule règle dans `domain` (`known-figures.ts`), partout et à tout statut.
  Sans prix ou sans loyer, ni prix cible, ni rendement, ni verdict, ni rang : « — » ou
  « À confirmer », en dernier dans les tris.
- **Au-dessus de la liste À valider** : une ligne repliée (dernière exploration, liens rattachés
  d'office), pour que les annonces commencent tout de suite.

## Conséquences

- Les photos viennent toujours du portail : une annonce sans photo relevée le dit.
- Le titre des annonces passées reste jusqu'à sept jours dans le navigateur d'un tri interrompu.
- Les raccourcis à une lettre ne valent ni dans un champ, ni sur la carte géographique, ni quand un
  panneau ou la photo en plein écran est ouvert.
