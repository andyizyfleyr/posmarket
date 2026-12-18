-- Clôture administrative distincte de l'état de la prestation et du paiement.
CREATE TABLE IF NOT EXISTS service_dispute_resolutions (
  request_id uuid PRIMARY KEY REFERENCES service_requests(id) ON DELETE RESTRICT,
  admin_id uuid NOT NULL REFERENCES admin_users(id) ON DELETE RESTRICT,
  decision text NOT NULL CHECK (char_length(trim(decision)) BETWEEN 10 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);
