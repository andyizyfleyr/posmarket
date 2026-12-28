-- Personnalisation v2 : historique des apparences et publication programmée.
--
-- Les versions permettent de revenir en arrière sans garder tout l'historique
-- dans la ligne de la boutique (on n'en conserve que dix, voir l'action
-- `publishStoreAppearanceAction`). `appearance_publish_at` porte l'heure à
-- laquelle un brouillon doit devenir public.
CREATE TABLE IF NOT EXISTS store_appearance_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  appearance jsonb NOT NULL,
  label text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS store_appearance_versions_store_idx
  ON store_appearance_versions (store_id, created_at DESC);

ALTER TABLE stores ADD COLUMN IF NOT EXISTS appearance_publish_at timestamptz;
