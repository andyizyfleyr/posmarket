-- V2, lot 2 : des créneaux réels au lieu d'une date libre.
--
-- La V1 acceptait n'importe quelle date future ; le prestataire confirmait ou
-- refusait, et la moitié des demandes portaient sur un moment où il n'était
-- pas disponible. Ces deux tables décrivent l'ouverture hebdomadaire et les
-- congés. Les minutes déjà réservées restent dans `service_reserved_minutes`,
-- qui demeure la seule vérité en cas de concurrence.

CREATE TABLE IF NOT EXISTS service_availability (
  store_id uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  -- 0 = dimanche, 6 = samedi, comme `Date.getUTCDay()`.
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  -- Minutes depuis minuit, heure locale du prestataire.
  start_minute smallint NOT NULL CHECK (start_minute BETWEEN 0 AND 1439),
  end_minute smallint NOT NULL CHECK (end_minute BETWEEN 15 AND 1440),
  -- Temps de battement ajouté après chaque rendez-vous (rangement, trajet).
  buffer_minutes smallint NOT NULL DEFAULT 0 CHECK (buffer_minutes BETWEEN 0 AND 240),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (store_id, weekday),
  CONSTRAINT service_availability_order CHECK (end_minute >= start_minute + 15)
);

CREATE TABLE IF NOT EXISTS service_time_off (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  reason text NOT NULL DEFAULT '' CHECK (char_length(reason) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT service_time_off_order CHECK (ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS service_time_off_store_idx ON service_time_off(store_id, starts_at);
