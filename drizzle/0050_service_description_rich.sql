-- V2, lot design : une description riche pour les prestations, comme les produits.
--
-- Les produits stockent leurs blocs éditoriaux dans `description`, encodés
-- derrière un marqueur (`encodeDescription`). Cette colonne borne la
-- description à 4 000 caractères, ce qui suffit à un texte mais pas à un
-- article illustré. On sépare donc les deux : `description` reste le texte
-- lisible, `description_rich` porte les blocs encodés et n'est jamais requise.
ALTER TABLE service_offerings ADD COLUMN IF NOT EXISTS description_rich text;
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'service_offerings_description_rich_length'
      AND conrelid = 'service_offerings'::regclass
  ) THEN
    ALTER TABLE service_offerings ADD CONSTRAINT service_offerings_description_rich_length
      CHECK (description_rich IS NULL OR char_length(description_rich) <= 200000);
  END IF;
END $$;
