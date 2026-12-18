-- V2, lot 5 : l'agenda d'une boutique de services peut être tenu à plusieurs.
--
-- Un collaborateur n'est pas un compte : il n'a ni mot de passe ni accès. C'est
-- une personne de l'équipe à qui un rendez-vous peut être assigné, et dont les
-- créneaux restent distincts de ceux des autres. Le prestataire garde la main :
-- sans collaborateur déclaré, la boutique fonctionne exactement comme avant,
-- avec elle-même comme unique ressource (lignes `staff_id` nulles).
CREATE TABLE IF NOT EXISTS service_staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 60),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, store_id)
);
CREATE INDEX IF NOT EXISTS service_staff_store_idx ON service_staff(store_id, active, created_at);

ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS staff_id uuid;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'service_requests_staff_fk'
      AND conrelid = 'service_requests'::regclass
  ) THEN
    ALTER TABLE service_requests ADD CONSTRAINT service_requests_staff_fk
      FOREIGN KEY (staff_id, store_id) REFERENCES service_staff(id, store_id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS service_requests_staff_idx
  ON service_requests(staff_id)
  WHERE staff_id IS NOT NULL;

-- Le verrou de créneau porte désormais la ressource : deux collaborateurs
-- peuvent tenir deux rendez-vous à la même heure, un seul ne peut pas en tenir
-- deux. Sans collaborateur déclaré, la ligne reste nulle et l'unicité
-- s'applique à la boutique entière, comme avant.
ALTER TABLE service_reserved_minutes ADD COLUMN IF NOT EXISTS staff_id uuid;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'service_reserved_minutes_staff_fk'
      AND conrelid = 'service_reserved_minutes'::regclass
  ) THEN
    ALTER TABLE service_reserved_minutes ADD CONSTRAINT service_reserved_minutes_staff_fk
      FOREIGN KEY (staff_id) REFERENCES service_staff(id) ON DELETE CASCADE;
  END IF;
END $$;

ALTER TABLE service_reserved_minutes DROP CONSTRAINT IF EXISTS service_reserved_minutes_pkey;
CREATE UNIQUE INDEX IF NOT EXISTS service_reserved_minutes_store_minute_uidx
  ON service_reserved_minutes(store_id, minute_at) WHERE staff_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS service_reserved_minutes_staff_minute_uidx
  ON service_reserved_minutes(store_id, minute_at, staff_id) WHERE staff_id IS NOT NULL;

-- Le trigger recopie la ressource du rendez-vous confirmé, sinon toutes les
-- lignes resteraient « boutique » et le second collaborateur serait bloqué.
CREATE OR REPLACE FUNCTION sync_service_reserved_minutes() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE duration_minutes integer;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
  IF NEW.status = 'confirmed' AND NEW.requested_at IS NOT NULL THEN
    IF NEW.requested_at <= now() THEN RAISE EXCEPTION 'SERVICE_DATE_PASSED'; END IF;
    IF (NEW.snapshot->>'durationMinutes') IS NULL OR (NEW.snapshot->>'durationMinutes') !~ '^[0-9]{1,4}$' THEN
      RAISE EXCEPTION 'SERVICE_DURATION_INVALID';
    END IF;
    duration_minutes := (NEW.snapshot->>'durationMinutes')::integer;
    IF duration_minutes < 5 OR duration_minutes > 1440 THEN RAISE EXCEPTION 'SERVICE_DURATION_INVALID'; END IF;
    INSERT INTO service_reserved_minutes(store_id, request_id, minute_at, staff_id)
      SELECT NEW.store_id, NEW.id, minute_at, NEW.staff_id
      FROM generate_series(date_trunc('minute', NEW.requested_at),
        date_trunc('minute', NEW.requested_at + make_interval(mins => duration_minutes) - interval '1 microsecond'),
        interval '1 minute') AS minute_at;
  ELSIF NEW.status IN ('cancelled_by_client', 'cancelled_by_provider', 'declined') THEN
    DELETE FROM service_reserved_minutes WHERE request_id = NEW.id;
  END IF;
  RETURN NEW;
END $$;
