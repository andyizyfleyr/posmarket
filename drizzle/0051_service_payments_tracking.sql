-- V2, lot 4 : suivre chaque transaction ouverte jusqu'à son dénouement.
--
-- Un paiement `pending` pouvait rester ouvert indéfiniment sans laisser de
-- trace : la réconciliation (cron toutes les 15 min) a besoin de savoir quand
-- la ligne a été vérifiée pour la dernière fois, combien de fois, et depuis
-- quand elle mérite une intervention humaine (plus de 24 h sans réponse).
ALTER TABLE service_payments ADD COLUMN IF NOT EXISTS last_checked_at timestamptz;
ALTER TABLE service_payments ADD COLUMN IF NOT EXISTS check_attempts integer NOT NULL DEFAULT 0;
ALTER TABLE service_payments ADD COLUMN IF NOT EXISTS escalated_at timestamptz;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'service_payments_check_attempts_range'
      AND conrelid = 'service_payments'::regclass
  ) THEN
    ALTER TABLE service_payments ADD CONSTRAINT service_payments_check_attempts_range
      CHECK (check_attempts >= 0 AND check_attempts <= 100000);
  END IF;
END $$;

-- La réconciliation balaie les lignes ouvertes, les plus anciennes d'abord.
CREATE INDEX IF NOT EXISTS service_payments_open_idx
  ON service_payments(updated_at)
  WHERE status IN ('creating', 'pending');
