-- Reconnaissance d'un acheteur invité (sans compte).
--
-- Deux signaux, du plus fiable au plus approximatif :
--
--   1. l'appareil — cookie opaque `pm_visiteur` posé au paiement, inscrit dans
--      `digital_buyer_devices` avec la commande. Aucun faux positif ;
--   2. l'adresse IP — empreinte SHA-256 salée de l'IP de commande, conservée
--      ici pour retrouver un achat fait depuis un autre appareil du même
--      réseau. Approximation assumée, fenêtre courte côté code.
--
-- Jamais d'IP en clair : seule l'empreinte est stockée.

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS buyer_ip_hash text;

CREATE INDEX IF NOT EXISTS orders_ip_hash_date_idx
  ON orders (buyer_ip_hash, date)
  WHERE buyer_ip_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS digital_buyer_devices (
  visitor_id text NOT NULL,
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS digital_buyer_devices_visitor_order_key
  ON digital_buyer_devices (visitor_id, order_id);

CREATE INDEX IF NOT EXISTS digital_buyer_devices_order_idx
  ON digital_buyer_devices (order_id);
