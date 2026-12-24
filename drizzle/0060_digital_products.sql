-- Boutiques de produits digitaux.
--
-- Un produit digital n'a ni stock ni livraison : il porte un fichier privé
-- stocké sur R2 (`digital_file_key`, jamais exposé publiquement) et le client
-- y accède après paiement via un droit de téléchargement (`digital_entitlements`).
-- Les colonnes sont ajoutées en `IF NOT EXISTS` : la migration peut être jouée
-- plusieurs fois sans effet de bord.

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS digital_file_key text,
  ADD COLUMN IF NOT EXISTS digital_file_name text,
  ADD COLUMN IF NOT EXISTS digital_file_size bigint,
  ADD COLUMN IF NOT EXISTS digital_file_type text;

CREATE TABLE IF NOT EXISTS digital_entitlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token text NOT NULL,
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id uuid REFERENCES products(id) ON DELETE SET NULL,
  store_id uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  download_count integer NOT NULL DEFAULT 0,
  last_download_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT digital_entitlements_token_key UNIQUE (token),
  CONSTRAINT digital_entitlements_order_product_key UNIQUE (order_id, product_id)
);

CREATE INDEX IF NOT EXISTS digital_entitlements_order_idx
  ON digital_entitlements (order_id);
