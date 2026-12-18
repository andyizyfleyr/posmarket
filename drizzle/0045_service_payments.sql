-- Une transaction créée par le serveur par demande, jamais une référence choisie par le navigateur.
CREATE UNIQUE INDEX IF NOT EXISTS service_requests_id_store_uidx ON service_requests(id,store_id);
CREATE TABLE IF NOT EXISTS service_payments (
  request_id uuid PRIMARY KEY REFERENCES service_requests(id) ON DELETE RESTRICT,
  store_id uuid NOT NULL REFERENCES stores(id) ON DELETE RESTRICT,
  amount_xof integer NOT NULL CHECK (amount_xof BETWEEN 1 AND 100000000),
  provider text NOT NULL DEFAULT 'fedapay' CHECK (provider='fedapay'),
  environment text NOT NULL CHECK (environment IN ('sandbox','live')),
  credential_fingerprint text NOT NULL CHECK (credential_fingerprint ~ '^[a-f0-9]{64}$'),
  provider_transaction_id text,
  status text NOT NULL DEFAULT 'creating' CHECK (status IN ('creating','pending','paid')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  FOREIGN KEY (request_id,store_id) REFERENCES service_requests(id,store_id) ON DELETE RESTRICT,
  CHECK ((status='creating' AND provider_transaction_id IS NULL AND paid_at IS NULL) OR (status='pending' AND provider_transaction_id IS NOT NULL AND paid_at IS NULL) OR (status='paid' AND provider_transaction_id IS NOT NULL AND paid_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS service_payments_transaction_idx ON service_payments(environment,provider_transaction_id) WHERE provider_transaction_id IS NOT NULL;
