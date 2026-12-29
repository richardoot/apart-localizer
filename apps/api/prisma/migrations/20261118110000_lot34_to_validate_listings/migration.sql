-- Lot 34 (ADR 0052). Additif : la version déployée avant celle-ci continue de
-- lire et d'écrire ses brouillons pendant le déploiement, aucune ligne n'est
-- réécrite ici. Les brouillons encore « à valider » ou écartés deviennent des
-- annonces dans l'application (`LegacyDraftsService`), à la première lecture
-- de l'espace par la nouvelle version : la version précédente ne sait pas lire
-- une annonce au statut `to_validate`, et un brouillon arrivé entre cette
-- migration et le basculement est converti comme les autres.

-- Une annonce trouvée (exploration, alerte) que personne n'a encore gardée :
-- à valider, ou écartée sans avoir jamais été suivie.
ALTER TABLE "app"."listings"
  ADD COLUMN "never_kept" BOOLEAN NOT NULL DEFAULT false;

-- La trace de découverte d'une annonce se lit par son annonce.
CREATE INDEX "listing_drafts_listing_id_idx"
  ON "app"."listing_drafts" ("listing_id");
