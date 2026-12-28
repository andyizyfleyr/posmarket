-- Apparence de boutique personnalisable par le vendeur.
--
-- `appearance` est l'objet publié (lu par la vitrine), `appearance_draft` le
-- brouillon en cours d'édition. `appearance_updated_at` sert de signature au
-- cache client : quand il change, le cache local de la boutique est ignoré.
ALTER TABLE stores ADD COLUMN IF NOT EXISTS appearance jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS appearance_draft jsonb;
ALTER TABLE stores ADD COLUMN IF NOT EXISTS appearance_updated_at timestamptz;
