-- Postes activés par clé de licence (limite « Appareils par clé »).
create table if not exists digital_activations (
  id uuid primary key default gen_random_uuid(),
  key_id uuid not null references digital_license_keys(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  store_id uuid not null references stores(id) on delete cascade,
  entitlement_id uuid,
  fingerprint text not null,
  label text,
  created_at timestamptz not null default now()
);

create unique index if not exists digital_activations_key_fingerprint_idx
  on digital_activations (key_id, fingerprint);
