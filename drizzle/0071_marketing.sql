-- Marketing vendeur — dix systèmes activables, chacun avec ses réglages.
--
-- Principe : **une seule table de réglages** (`store_marketing`) porte les
-- interrupteurs et la configuration de chaque système. Les tables métier ne
-- existent que pour ce qui doit être tracé (parrainages, ventes flash, packs,
-- offres négociées, abonnements, partages). Ajouter un onzième système ne
-- demandera donc aucune migration : une ligne de plus dans `store_marketing`.

-- ---------------------------------------------------------------------------
-- Réglages : un interrupteur + une configuration libre par système
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "store_marketing" (
  "store_id" uuid NOT NULL REFERENCES "stores" ("id") ON DELETE CASCADE,
  -- referral | share | tiers | flash | bundle | offer | reactivation | reviews | vip | subscription
  "system" text NOT NULL,
  "enabled" boolean NOT NULL DEFAULT false,
  -- Tout est réglable : seuils, montants, délais. Le serveur valide et borne
  -- chaque valeur avant de l'utiliser (voir `src/lib/marketing.ts`).
  "config" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("store_id", "system")
);

-- Coupons : un montant fixe redevient possible (une remise de parrainage est un
-- montant en FCFA, pas un pourcentage). `discount_amount` s'ajoute au
-- pourcentage existant ; 0 = comportement historique inchangé.
ALTER TABLE "coupons" ADD COLUMN IF NOT EXISTS "discount_amount" bigint NOT NULL DEFAULT 0;

-- Journal : un compteur par événement, pour mesurer chaque système.
CREATE TABLE IF NOT EXISTS "marketing_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "store_id" uuid NOT NULL REFERENCES "stores" ("id") ON DELETE CASCADE,
  -- Système concerné (même vocabulaire que store_marketing.system).
  "system" text NOT NULL,
  -- visit | order | message | invite | reward | scan | offer | subscribe
  "kind" text NOT NULL,
  "channel" text,
  "ref" text,
  "amount" bigint NOT NULL DEFAULT 0,
  "order_id" uuid,
  -- Sert au plafond d'envoi (trois messages par client et par mois).
  "recipient" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "marketing_events_store_idx"
  ON "marketing_events" ("store_id", "system", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "marketing_events_recipient_idx"
  ON "marketing_events" ("recipient", "created_at" DESC);

-- ---------------------------------------------------------------------------
-- 2. Vitrine partageable : un code par canal, des visites et des ventes
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "marketing_links" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "store_id" uuid NOT NULL REFERENCES "stores" ("id") ON DELETE CASCADE,
  -- Code court présent dans l'URL (`?s=qr3f9k`), unique pour retrouver la source.
  "code" text NOT NULL UNIQUE,
  -- qr | statut | flyer | lien | parrainage
  "channel" text NOT NULL DEFAULT 'lien',
  "label" text,
  "visits" integer NOT NULL DEFAULT 0,
  "orders" integer NOT NULL DEFAULT 0,
  "revenue" bigint NOT NULL DEFAULT 0,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "last_visit_at" timestamptz
);

CREATE INDEX IF NOT EXISTS "marketing_links_store_idx"
  ON "marketing_links" ("store_id", "created_at" DESC);

-- ---------------------------------------------------------------------------
-- 1. Parrainage : un code par client, un dossier par filleul
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "referral_codes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "store_id" uuid NOT NULL REFERENCES "stores" ("id") ON DELETE CASCADE,
  "code" text NOT NULL UNIQUE,
  "owner_phone" text,
  "owner_user_id" uuid REFERENCES "profiles" ("id") ON DELETE SET NULL,
  "owner_name" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "referral_codes_owner_idx"
  ON "referral_codes" ("store_id", "owner_phone");

CREATE TABLE IF NOT EXISTS "referrals" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "store_id" uuid NOT NULL REFERENCES "stores" ("id") ON DELETE CASCADE,
  "code" text NOT NULL,
  "referrer_phone" text,
  "referrer_user_id" uuid,
  "referee_phone" text,
  "referee_user_id" uuid,
  "referee_email" text,
  -- PENDING (lien utilisé) | QUALIFIED (première commande payée) | REWARDED
  "status" text NOT NULL DEFAULT 'PENDING',
  "first_order_id" uuid,
  "reward_referrer" bigint NOT NULL DEFAULT 0,
  "reward_referee" bigint NOT NULL DEFAULT 0,
  -- Remises émises sous forme de coupons personnels (aucun solde monétaire).
  "referrer_coupon" text,
  "referee_coupon" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "qualified_at" timestamptz
);

CREATE INDEX IF NOT EXISTS "referrals_store_status_idx"
  ON "referrals" ("store_id", "status", "created_at" DESC);
CREATE UNIQUE INDEX IF NOT EXISTS "referrals_referee_once_idx"
  ON "referrals" ("store_id", "referee_phone")
  WHERE "referee_phone" IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 4. Ventes flash : une fenêtre, des articles, un stock limité
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "flash_sales" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "store_id" uuid NOT NULL REFERENCES "stores" ("id") ON DELETE CASCADE,
  "title" text NOT NULL,
  "discount_pct" numeric(5, 2) NOT NULL,
  "starts_at" timestamptz NOT NULL,
  "ends_at" timestamptz NOT NULL,
  -- Nombre d'articles vendus autorisé sur la fenêtre (0 = illimité).
  "max_items" integer NOT NULL DEFAULT 0,
  -- SCHEDULED | RUNNING | ENDED | CANCELLED
  "status" text NOT NULL DEFAULT 'SCHEDULED',
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "flash_sales_store_idx"
  ON "flash_sales" ("store_id", "starts_at" DESC);
CREATE INDEX IF NOT EXISTS "flash_sales_running_idx"
  ON "flash_sales" ("status", "starts_at", "ends_at");

CREATE TABLE IF NOT EXISTS "flash_sale_products" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "flash_id" uuid NOT NULL REFERENCES "flash_sales" ("id") ON DELETE CASCADE,
  "product_id" uuid NOT NULL REFERENCES "products" ("id") ON DELETE CASCADE,
  UNIQUE ("flash_id", "product_id")
);

-- ---------------------------------------------------------------------------
-- 5. Packs : un prix d'ensemble, des articles imposés
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "bundles" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "store_id" uuid NOT NULL REFERENCES "stores" ("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "price" bigint NOT NULL CHECK ("price" > 0),
  "active" boolean NOT NULL DEFAULT true,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "bundles_store_idx" ON "bundles" ("store_id", "active");

CREATE TABLE IF NOT EXISTS "bundle_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "bundle_id" uuid NOT NULL REFERENCES "bundles" ("id") ON DELETE CASCADE,
  "product_id" uuid NOT NULL REFERENCES "products" ("id") ON DELETE CASCADE,
  "quantity" integer NOT NULL DEFAULT 1,
  UNIQUE ("bundle_id", "product_id")
);

-- ---------------------------------------------------------------------------
-- 6. Offre à faire : le client propose, le vendeur répond
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "product_offers" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "store_id" uuid NOT NULL REFERENCES "stores" ("id") ON DELETE CASCADE,
  "product_id" uuid NOT NULL REFERENCES "products" ("id") ON DELETE CASCADE,
  "buyer_phone" text NOT NULL,
  "buyer_user_id" uuid,
  "amount" bigint NOT NULL CHECK ("amount" > 0),
  -- Contre-offre du vendeur, appliquée si le client l'accepte (un tap).
  "counter_amount" bigint,
  -- PENDING | ACCEPTED | COUNTERED | REFUSED | EXPIRED | USED
  "status" text NOT NULL DEFAULT 'PENDING',
  -- Jeton public : permet de payer au prix convenu sans compte.
  "token" text NOT NULL UNIQUE,
  "expires_at" timestamptz NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "answered_at" timestamptz
);

CREATE INDEX IF NOT EXISTS "product_offers_store_status_idx"
  ON "product_offers" ("store_id", "status", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "product_offers_token_idx" ON "product_offers" ("token");
-- Une seule offre en attente par client et par article.
CREATE UNIQUE INDEX IF NOT EXISTS "product_offers_one_pending_idx"
  ON "product_offers" ("product_id", "buyer_phone")
  WHERE "status" IN ('PENDING', 'COUNTERED');

-- ---------------------------------------------------------------------------
-- 10. Abonnement : « je rachète chaque mois »
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "product_subscriptions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "store_id" uuid NOT NULL REFERENCES "stores" ("id") ON DELETE CASCADE,
  "product_id" uuid NOT NULL REFERENCES "products" ("id") ON DELETE CASCADE,
  "buyer_phone" text NOT NULL,
  "buyer_user_id" uuid,
  "buyer_name" text,
  "quantity" integer NOT NULL DEFAULT 1,
  -- 7 | 14 | 30 (jours)
  "interval_days" integer NOT NULL DEFAULT 30,
  "discount_pct" numeric(5, 2) NOT NULL DEFAULT 5,
  "next_date" date NOT NULL,
  -- ACTIVE | PAUSED | CANCELLED
  "status" text NOT NULL DEFAULT 'ACTIVE',
  "reminded_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "product_subscriptions_store_idx"
  ON "product_subscriptions" ("store_id", "status", "next_date");
CREATE UNIQUE INDEX IF NOT EXISTS "product_subscriptions_once_idx"
  ON "product_subscriptions" ("product_id", "buyer_phone")
  WHERE "status" = 'ACTIVE';

-- ---------------------------------------------------------------------------
-- 9. VIP : la liste est calculée à partir des commandes (aucune table).
--    Rien à migrer ici : `marketing_events` suffit pour tracer les ventes privées.
-- ---------------------------------------------------------------------------

-- Une offre acceptée ne sert qu'une fois : la commande qui l'a consommée est
-- mémorisée, ce qui rend un rejeu de webhook inoffensif.
ALTER TABLE product_offers ADD COLUMN IF NOT EXISTS used_order_id uuid;
