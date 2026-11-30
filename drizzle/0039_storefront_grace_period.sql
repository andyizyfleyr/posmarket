-- Grâce vitrine en ligne : les boutiques Starter conservent leur vitrine
-- publique 30 jours après le déploiement, puis passent en POS-only jusqu'au
-- passage en Pro/Entreprise.
ALTER TABLE "stores" ADD COLUMN IF NOT EXISTS "storefront_enabled_at" timestamptz;
ALTER TABLE "stores" ALTER COLUMN "storefront_enabled_at" SET DEFAULT now();

-- Backfill : toutes les boutiques existantes bénéficient des 30 jours de grâce
-- à compter du déploiement.
UPDATE "stores" SET "storefront_enabled_at" = now() WHERE "storefront_enabled_at" IS NULL;

-- Index pour les requêtes de vitrine (catalogue public, page magasin).
CREATE INDEX IF NOT EXISTS "stores_storefront_enabled_at_idx" ON "stores" ("storefront_enabled_at");
