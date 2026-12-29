-- Offres numériques : livrer un lien, pas seulement un fichier.
--
-- Un accès, une location ou une précommande se livrent souvent par une URL
-- (espace membre, vidéo privée, dossier partagé). La colonne stocke une liste
-- `{ label, url }` — `[]` par défaut, donc aucun produit existant ne change de
-- comportement. Idempotente : rejouable par scripts/apply-pending-migrations.mjs.

alter table if exists products
  add column if not exists digital_links jsonb not null default '[]'::jsonb;
