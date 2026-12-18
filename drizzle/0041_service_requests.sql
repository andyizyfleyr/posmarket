-- Phase 1 : demandes manuelles uniquement. Aucun créneau ni paiement n'est promis.
CREATE TABLE IF NOT EXISTS service_offerings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 120),
  description text NOT NULL CHECK (char_length(trim(description)) BETWEEN 1 AND 4000),
  included text NOT NULL CHECK (char_length(trim(included)) BETWEEN 1 AND 4000),
  excluded text NOT NULL DEFAULT '' CHECK (char_length(excluded) <= 4000),
  duration_minutes integer NOT NULL CHECK (duration_minutes BETWEEN 5 AND 1440),
  booking_mode text NOT NULL CHECK (booking_mode IN ('request', 'quote')),
  venue text NOT NULL CHECK (venue IN ('provider', 'customer', 'remote', 'agreed')),
  price_type text NOT NULL CHECK (price_type IN ('fixed', 'from', 'quote')),
  price_xof integer CHECK (price_xof BETWEEN 0 AND 100000000),
  cancellation_policy text NOT NULL CHECK (char_length(trim(cancellation_policy)) BETWEEN 1 AND 4000),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT service_price_consistency CHECK ((price_type = 'quote' AND price_xof IS NULL AND booking_mode = 'quote') OR (price_type IN ('fixed', 'from') AND price_xof IS NOT NULL)),
  UNIQUE (id, store_id)
);
CREATE INDEX IF NOT EXISTS service_offerings_store_idx ON service_offerings(store_id, active, created_at DESC);

CREATE TABLE IF NOT EXISTS service_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES stores(id) ON DELETE RESTRICT,
  service_id uuid NOT NULL,
  customer_id uuid NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  requested_at timestamptz,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 2000),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','declined','cancelled_by_client','cancelled_by_provider','completed','disputed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (service_id, store_id) REFERENCES service_offerings(id, store_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS service_requests_store_idx ON service_requests(store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS service_requests_customer_idx ON service_requests(customer_id, created_at DESC);

-- Historique immuable des changements de statut, inséré par le serveur.
CREATE TABLE IF NOT EXISTS service_request_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES service_requests(id) ON DELETE RESTRICT,
  actor_id uuid NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  from_status text,
  to_status text NOT NULL CHECK (to_status IN ('pending','confirmed','declined','cancelled_by_client','cancelled_by_provider','completed','disputed')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS service_request_events_request_idx ON service_request_events(request_id, created_at);
