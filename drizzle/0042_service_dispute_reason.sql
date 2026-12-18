-- Le motif est conservé dans l'historique, jamais présenté comme remboursement garanti.
ALTER TABLE service_request_events ADD COLUMN IF NOT EXISTS reason text;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_event_reason_length' AND conrelid = 'service_request_events'::regclass) THEN
    ALTER TABLE service_request_events ADD CONSTRAINT service_event_reason_length CHECK (reason IS NULL OR char_length(trim(reason)) BETWEEN 10 AND 2000);
  END IF;
END $$;
