-- V2, lot 1 : sortir la demande du silence.
--
-- Trois manques concrets de la V1, corrigés ici sans toucher aux demandes
-- existantes (toutes les nouvelles colonnes restent NULL tant qu'aucune action
-- ne les renseigne) :
--
--   1. le prestataire ne pouvait pas proposer une autre date : seul le client
--      avait une date, et la seule issue était de refuser ;
--   2. une annulation ne laissait aucune trace du pourquoi, ni côté client ni
--      côté prestataire ;
--   3. aucun rappel n'était envoyé avant le rendez-vous.

ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS proposed_at timestamptz;
ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS cancellation_reason text;

-- Une proposition de date est toujours postérieure à la création de la demande.
-- Le contrôle reste volontairement large : l'agenda vérifie déjà que la date
-- confirmée est future, cette contrainte ne fait qu'empêcher une valeur absurde.
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'service_proposed_at_after_creation'
      AND conrelid = 'service_requests'::regclass
  ) THEN
    ALTER TABLE service_requests ADD CONSTRAINT service_proposed_at_after_creation
      CHECK (proposed_at IS NULL OR proposed_at > created_at);
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'service_cancellation_reason_length'
      AND conrelid = 'service_requests'::regclass
  ) THEN
    ALTER TABLE service_requests ADD CONSTRAINT service_cancellation_reason_length
      CHECK (cancellation_reason IS NULL OR char_length(trim(cancellation_reason)) BETWEEN 5 AND 2000);
  END IF;
END $$;

-- L'historique mélangeait trois natures d'événement derrière le même statut.
-- La colonne `kind` les distingue sans réécrire les lignes existantes : toutes
-- restent des changements de statut, ce qu'elles étaient déjà.
ALTER TABLE service_request_events ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'status';
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'service_request_events_kind'
      AND conrelid = 'service_request_events'::regclass
  ) THEN
    ALTER TABLE service_request_events ADD CONSTRAINT service_request_events_kind
      CHECK (kind IN ('status', 'proposal', 'proposal_accepted', 'cancel', 'payment', 'admin'));
  END IF;
END $$;

-- Un rappel par demande, jamais deux : la clé primaire sert de verrou
-- d'idempotence au cron, y compris si deux exécutions se chevauchent.
CREATE TABLE IF NOT EXISTS service_reminders (
  request_id uuid PRIMARY KEY REFERENCES service_requests(id) ON DELETE CASCADE,
  sent_at timestamptz NOT NULL DEFAULT now()
);
