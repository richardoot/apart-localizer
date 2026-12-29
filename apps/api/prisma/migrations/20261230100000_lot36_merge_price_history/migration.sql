-- Lot 36 (ADR 0054). Additif : deux colonnes facultatives, sans valeur par
-- défaut calculée ni ligne réécrite. La version déployée avant celle-ci
-- continue d'écrire ses changements de prix (les deux colonnes restent nulles).
--
-- Un changement de prix venu d'une fiche fusionnée suit la fiche gardée au
-- lieu d'être supprimé avec l'absorbée ; `merged_from` (le titre de cette
-- fiche) le distingue de l'historique de la fiche gardée, `link_id` dit la
-- source concernée quand elle est connue.
ALTER TABLE "app"."price_events"
  ADD COLUMN "link_id" TEXT,
  ADD COLUMN "merged_from" TEXT;

ALTER TABLE "app"."price_events"
  ADD CONSTRAINT "price_events_link_id_fkey"
  FOREIGN KEY ("link_id") REFERENCES "app"."listing_links" ("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "price_events_link_id_idx" ON "app"."price_events" ("link_id");
