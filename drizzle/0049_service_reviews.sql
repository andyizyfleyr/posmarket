-- V2, lot 3 : un avis par prestation terminée, et une réponse du prestataire.
--
-- Rien n'existait côté Services : les avis ne couvraient que les produits.
-- La clé primaire est la demande elle-même, ce qui interdit deux avis pour un
-- même rendez-vous sans avoir à le vérifier côté application.
CREATE TABLE IF NOT EXISTS service_reviews (
  request_id uuid PRIMARY KEY REFERENCES service_requests(id) ON DELETE RESTRICT,
  store_id uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text NOT NULL DEFAULT '' CHECK (char_length(comment) <= 2000),
  provider_reply text CHECK (provider_reply IS NULL OR char_length(trim(provider_reply)) BETWEEN 1 AND 2000),
  replied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (request_id, store_id) REFERENCES service_requests(id, store_id) ON DELETE RESTRICT,
  CONSTRAINT service_reviews_reply_pair CHECK ((provider_reply IS NULL) = (replied_at IS NULL))
);
CREATE INDEX IF NOT EXISTS service_reviews_store_idx ON service_reviews(store_id, created_at DESC);
