-- Variantes d'un contenu numérique : libellé, prix et fichier propres.
alter table products
  add column if not exists digital_variants jsonb not null default '[]'::jsonb;
