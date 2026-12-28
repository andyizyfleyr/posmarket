-- Marketing — relances panier réelles et droit de retrait.
--
-- Constat de départ : l'écran promettait « rappel 24 h » et « second rappel
-- 72 h avec remise », mais rien ne mémorisait un panier abandonné. Le seul
-- envoi existant partait d'un clic du client sur la fiche produit, une seule
-- fois, sans suite. On ajoute donc :
--
--   1. `marketing_cart_traps` — le panier tel qu'il a été laissé (client +
--      articles + montant), avec les deux échéances de rappel. Une ligne par
--      couple (boutique, téléphone) : un client qui revient met sa ligne à
--      jour au lieu d'en créer une deuxième.
--   2. `marketing_optouts` — la liste de retrait. Un client qui ne veut plus
--      recevoir de messages marketing est marqué ici, et plus aucun système ne
--      lui écrit, quel que soit le vendeur. Le jeton sert au lien public de
--      désinscription (aucune connexion demandée).
--
-- Aucun argent n'est créé : le second rappel offre un coupon nominatif, comme
-- les autres récompenses.
--
-- Tout est idempotent : rejouer la migration ne casse rien.

CREATE TABLE IF NOT EXISTS "marketing_cart_traps" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "store_id" uuid NOT NULL REFERENCES "stores"("id") ON DELETE CASCADE,
  -- Clé de rapprochement : un panier n'existe que pour un client joignable.
  "phone" text NOT NULL,
  "email" text,
  "name" text,
  -- Instantané lisible des articles : sert le message (« 2 articles »), jamais
  -- le calcul d'un prix (celui-ci reste fait par le tunnel au moment de payer).
  "items" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "item_count" integer NOT NULL DEFAULT 0,
  "total" bigint NOT NULL DEFAULT 0,
  -- OPEN = panier abandonné à relancer ; CONVERTED = commande passée ;
  -- STOPPED = plus de rappel (client revenu sur le site, ou désinscrit).
  "status" text NOT NULL DEFAULT 'OPEN',
  "reminded_24h_at" timestamp with time zone,
  "reminded_72h_at" timestamp with time zone,
  "coupon_code" text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);

-- Un seul panier vivant par client et par boutique : le second ajout met à jour
-- la ligne existante (et relance le cycle de rappel si la session est neuve).
CREATE UNIQUE INDEX IF NOT EXISTS "marketing_cart_traps_store_phone_key"
  ON "marketing_cart_traps" ("store_id", "phone");

CREATE INDEX IF NOT EXISTS "marketing_cart_traps_open_idx"
  ON "marketing_cart_traps" ("store_id", "status", "updated_at");

CREATE TABLE IF NOT EXISTS "marketing_optouts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Jetons générés côté serveur pour le lien de désinscription.
  "token" text NOT NULL UNIQUE,
  "phone" text,
  "email" text,
  -- Système concerné, ou 'all' pour un retrait global.
  "system" text NOT NULL DEFAULT 'all',
  -- `false` = jeton de lien préparé avec le message, pas encore confirmé par le
  -- client. Seules les lignes `true` coupent réellement les envois.
  "active" boolean NOT NULL DEFAULT true,
  "reason" text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "marketing_optouts_phone_idx"
  ON "marketing_optouts" ("phone");

CREATE INDEX IF NOT EXISTS "marketing_optouts_email_idx"
  ON "marketing_optouts" ("email");
