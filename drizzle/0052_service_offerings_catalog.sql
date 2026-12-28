-- V2, lot 5 : ce qui manquait à une prestation pour être vendue comme un
-- produit — une image, une catégorie, et un acompte facultatif.
--
--   - `image_url` : une visuel par prestation, téléversé sur R2 (5 Mo max),
--     affiché sur les cartes et la fiche.
--   - `category_id` : réutilise l'arbre global `product_categories` (celui de
--     /pam/categories), pour que le filtre de la vitrine parle le même
--     vocabulaire que le reste du site.
--   - `deposit_pct` : part du prix réglée en ligne à la confirmation. 0 (ou
--     NULL) signifie « paiement direct au prestataire » : c'est le défaut, et
--     aucun texte ne doit promettre un encaissement en ligne sans lui.
ALTER TABLE service_offerings ADD COLUMN IF NOT EXISTS image_url text;
ALTER TABLE service_offerings ADD COLUMN IF NOT EXISTS category_id uuid;
ALTER TABLE service_offerings ADD COLUMN IF NOT EXISTS deposit_pct integer;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'service_offerings_image_url_shape'
      AND conrelid = 'service_offerings'::regclass
  ) THEN
    ALTER TABLE service_offerings ADD CONSTRAINT service_offerings_image_url_shape
      CHECK (image_url IS NULL OR (char_length(image_url) <= 2048 AND image_url ~ '^https://'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'service_offerings_deposit_pct_range'
      AND conrelid = 'service_offerings'::regclass
  ) THEN
    ALTER TABLE service_offerings ADD CONSTRAINT service_offerings_deposit_pct_range
      CHECK (deposit_pct IS NULL OR deposit_pct BETWEEN 1 AND 100);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'service_offerings_category_fk'
      AND conrelid = 'service_offerings'::regclass
  ) THEN
    ALTER TABLE service_offerings ADD CONSTRAINT service_offerings_category_fk
      FOREIGN KEY (category_id) REFERENCES product_categories(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS service_offerings_category_idx
  ON service_offerings(category_id)
  WHERE category_id IS NOT NULL;

-- L'annuaire inter-boutiques trie et filtre par prix et par durée.
CREATE INDEX IF NOT EXISTS service_offerings_public_idx
  ON service_offerings(price_xof, duration_minutes)
  WHERE active = true;
