-- Un prestataire par boutique pour la première version de l'agenda.
-- La clé unique protège les confirmations concurrentes, y compris entre serveurs.
CREATE TABLE IF NOT EXISTS service_reserved_minutes (
  store_id uuid NOT NULL REFERENCES stores(id) ON DELETE RESTRICT,
  request_id uuid NOT NULL REFERENCES service_requests(id) ON DELETE RESTRICT,
  minute_at timestamptz NOT NULL,
  PRIMARY KEY (store_id, minute_at)
);
CREATE INDEX IF NOT EXISTS service_reserved_minutes_request_idx ON service_reserved_minutes(request_id);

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
    INSERT INTO service_reserved_minutes(store_id, request_id, minute_at)
      SELECT NEW.store_id, NEW.id, minute_at
      FROM generate_series(date_trunc('minute', NEW.requested_at),
        date_trunc('minute', NEW.requested_at + make_interval(mins => duration_minutes) - interval '1 microsecond'),
        interval '1 minute') AS minute_at;
  ELSIF NEW.status IN ('cancelled_by_client', 'cancelled_by_provider', 'declined') THEN
    DELETE FROM service_reserved_minutes WHERE request_id = NEW.id;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS service_reservation_sync ON service_requests;
CREATE TRIGGER service_reservation_sync AFTER UPDATE OF status ON service_requests
FOR EACH ROW EXECUTE FUNCTION sync_service_reserved_minutes();
