-- Lot 34 (ADR 0052) : les annonces à valider sont de vraies annonces.
-- Seule dans sa migration : une valeur ajoutée à un type énuméré ne peut pas
-- être utilisée dans la transaction qui l'ajoute.
ALTER TYPE "app"."ListingStatus" ADD VALUE IF NOT EXISTS 'to_validate' BEFORE 'to_study';
