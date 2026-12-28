-- Livraison — socle V1 (retrait + livraison par le vendeur).
--
-- Trois objets :
--   1. `store_delivery_settings` : ce que le vendeur accepte de faire
--      (retrait, livraison, préparation, seuil de gratuité, plafond COD) ;
--   2. `delivery_zones` : où il livre et à quel prix (une ligne par ville) ;
--   3. `delivery_events` : la chronologie d'une livraison, pièce de référence
--      en cas de litige (qui a fait quoi, quand, avec quel motif).
--
-- Et deux séries de colonnes :
--   - sur `orders` : mode de remise, adresse figée à la commande, frais,
--     zone appliquée, délai estimé et statut logistique ;
--   - sur `buyer_addresses` : quartier et point de repère, indispensables pour
--     qu'un livreur trouve l'adresse (il n'y a pas de numéro de rue partout).
--
-- Les commandes existantes restent valides : `fulfillment = 'PICKUP'`,
-- `delivery_fee = 0`, `delivery_status = 'PENDING'`.

CREATE TABLE IF NOT EXISTS store_delivery_settings (
  store_id uuid PRIMARY KEY REFERENCES stores(id) ON DELETE CASCADE,
  pickup_enabled boolean NOT NULL DEFAULT true,
  delivery_enabled boolean NOT NULL DEFAULT false,
  courier_pool_enabled boolean NOT NULL DEFAULT false,
  prep_time_min integer NOT NULL DEFAULT 30,
  eta_min integer,
  eta_max integer,
  free_above numeric(12, 2),
  cod_enabled boolean NOT NULL DEFAULT true,
  cod_max numeric(12, 2) NOT NULL DEFAULT 100000,
  instructions text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS delivery_zones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  country_code text NOT NULL DEFAULT 'BJ',
  city text NOT NULL,
  fee numeric(12, 2) NOT NULL DEFAULT 0,
  min_order numeric(12, 2),
  eta_min integer,
  eta_max integer,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Une seule zone par couple boutique / ville : la mise à jour est un upsert.
CREATE UNIQUE INDEX IF NOT EXISTS delivery_zones_store_city_key
  ON delivery_zones (store_id, city);

CREATE INDEX IF NOT EXISTS delivery_zones_store_idx
  ON delivery_zones (store_id, is_active);

CREATE TABLE IF NOT EXISTS delivery_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status text NOT NULL,
  actor_type text NOT NULL DEFAULT 'SYSTEM',
  actor_id uuid,
  note text,
  lat numeric(9, 6),
  lng numeric(9, 6),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS delivery_events_order_idx
  ON delivery_events (order_id, created_at);

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS fulfillment text NOT NULL DEFAULT 'PICKUP',
  ADD COLUMN IF NOT EXISTS delivery_zone_id uuid,
  ADD COLUMN IF NOT EXISTS delivery_fee numeric(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS delivery_address jsonb,
  ADD COLUMN IF NOT EXISTS delivery_eta_min integer,
  ADD COLUMN IF NOT EXISTS delivery_eta_max integer,
  ADD COLUMN IF NOT EXISTS delivery_status text NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS delivery_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS delivered_at timestamptz,
  ADD COLUMN IF NOT EXISTS delivery_proof jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'orders_delivery_zone_id_fkey'
  ) THEN
    ALTER TABLE orders
      ADD CONSTRAINT orders_delivery_zone_id_fkey
      FOREIGN KEY (delivery_zone_id) REFERENCES delivery_zones(id) ON DELETE SET NULL;
  END IF;
END $$;

-- File de travail du vendeur : « qu'est-ce qui reste à livrer ? »
CREATE INDEX IF NOT EXISTS orders_delivery_status_date_idx
  ON orders (delivery_status, date)
  WHERE fulfillment IN ('SELLER_DELIVERY', 'COURIER');

ALTER TABLE buyer_addresses
  ADD COLUMN IF NOT EXISTS district text,
  ADD COLUMN IF NOT EXISTS landmark text;
