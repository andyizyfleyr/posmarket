-- Produits numériques V2 : au-delà du fichier unique.
--
-- Idempotente : chaque objet est créé avec IF NOT EXISTS, chaque colonne est
-- ajoutée sans échouer si elle existe déjà. Le script
-- scripts/apply-pending-migrations.mjs la rejoue sans risque.
--
-- Rétro-compatibilité : tous les produits `digital` existants prennent
-- kind = 'file' et cta = 'buy' — comportement strictement identique à avant.
-- Les fichiers déjà déposés sont recopiés dans `digital_assets`.

-- ── 1. Le produit : nature de l'offre et verbe affiché ──────────────────────
alter table if exists products
  add column if not exists digital_kind text not null default 'file',
  add column if not exists digital_cta text not null default 'buy',
  add column if not exists digital_min_price numeric(12,2),
  add column if not exists digital_release_at timestamptz,
  add column if not exists digital_deposit_pct integer,
  add column if not exists digital_capacity integer,
  add column if not exists digital_join_url text;

-- ── 2. Le droit : polymorphe, avec la fin d'accès achetée ───────────────────
alter table if exists digital_entitlements
  add column if not exists kind text not null default 'file',
  add column if not exists status text not null default 'active',
  add column if not exists access_until timestamptz,
  add column if not exists plan_id uuid,
  add column if not exists booking_id uuid,
  add column if not exists license_key text,
  add column if not exists seats integer not null default 1,
  add column if not exists context jsonb default '{}'::jsonb;

-- ── 3. Fichiers livrés (un ou plusieurs par produit) ────────────────────────
create table if not exists digital_assets (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  store_id uuid not null references stores(id) on delete cascade,
  position integer not null default 0,
  r2_key text not null,
  file_name text not null,
  file_size bigint,
  file_type text,
  label text,
  created_at timestamptz not null default now()
);
create index if not exists digital_assets_product_idx on digital_assets (product_id, position);

-- ── 4. Formules de durée (accès, location) ──────────────────────────────────
create table if not exists digital_plans (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  store_id uuid not null references stores(id) on delete cascade,
  label text not null,
  duration_days integer not null,
  price_override numeric(12,2),
  max_downloads integer,
  seats integer not null default 1,
  position integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists digital_plans_product_idx on digital_plans (product_id, position);

-- ── 5. Disponibilités hebdomadaires (rendez-vous) ───────────────────────────
create table if not exists digital_availability (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  store_id uuid not null references stores(id) on delete cascade,
  weekday integer not null,
  start_time text not null,
  end_time text not null,
  slot_minutes integer not null default 30,
  capacity integer not null default 1,
  active boolean not null default true
);
create index if not exists digital_availability_product_idx on digital_availability (product_id, weekday);

-- ── 6. Rendez-vous et places de session ─────────────────────────────────────
create table if not exists digital_bookings (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  store_id uuid not null references stores(id) on delete cascade,
  order_id uuid references orders(id) on delete cascade,
  entitlement_id uuid,
  starts_at timestamptz not null,
  ends_at timestamptz,
  seats integer not null default 1,
  buyer_name text,
  buyer_phone text,
  buyer_email text,
  status text not null default 'held',
  join_url text,
  reminder_sent_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text,
  created_at timestamptz not null default now()
);
create index if not exists digital_bookings_slot_idx on digital_bookings (product_id, starts_at);
create index if not exists digital_bookings_order_idx on digital_bookings (order_id);

-- ── 7. Stock de clés de licence ─────────────────────────────────────────────
create table if not exists digital_license_keys (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  store_id uuid not null references stores(id) on delete cascade,
  key text not null unique,
  status text not null default 'available',
  entitlement_id uuid,
  activations integer not null default 0,
  max_activations integer not null default 1,
  created_at timestamptz not null default now(),
  assigned_at timestamptz
);
create index if not exists digital_license_keys_pool_idx on digital_license_keys (product_id, status);

-- ── 8. Invitations communauté ───────────────────────────────────────────────
create table if not exists digital_memberships (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  store_id uuid not null references stores(id) on delete cascade,
  order_id uuid references orders(id) on delete cascade,
  entitlement_id uuid,
  email text,
  phone text,
  status text not null default 'invited',
  invite_url text,
  invited_at timestamptz default now(),
  joined_at timestamptz,
  removed_at timestamptz
);
create index if not exists digital_memberships_product_idx on digital_memberships (product_id, status);

-- ── 9. Reprise des fichiers existants ───────────────────────────────────────
-- L'ancienne colonne unique `products.digital_file_key` reste en place (lecture
-- de repli) ; on recopie son contenu pour que la nouvelle page d'accès liste le
-- fichier sans dépendre d'elle.
insert into digital_assets (product_id, store_id, position, r2_key, file_name, file_size, file_type)
select p.id, p.store_id, 0, p.digital_file_key,
       coalesce(p.digital_file_name, 'fichier'), p.digital_file_size, p.digital_file_type
from products p
where p.business_type = 'digital'
  and p.digital_file_key is not null
  and not exists (
    select 1 from digital_assets a where a.product_id = p.id
  );
