-- Portefeuille PosMarket — socle (vague 0 à 3 du PLAN_WALLET.md).
--
-- Trois idées à garder en tête en lisant ce fichier :
--
-- 1. Aucun solde n'est « écrit » : le solde est la somme des écritures.
--    `wallet_accounts.balance` n'est qu'un cache recalculable à tout moment.
-- 2. Une écriture ne se modifie jamais et ne s'efface jamais. Une erreur se
--    corrige par une écriture inverse (ADJUSTMENT), jamais par un UPDATE.
-- 3. Les espèces ne traversent pas le portefeuille. Le paiement à la livraison
--    est encaissé par le vendeur : il n'apparaît ici que sous forme de relevé
--    (`refund_requests` pour les remboursements, `vouchers` pour les avoirs).

-- ---------------------------------------------------------------------------
-- Comptes et journal
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "wallet_accounts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- STORE | USER | PLATFORM
  "owner_type" text NOT NULL,
  "owner_id" uuid,
  -- BALANCE (argent du vendeur) | CREDIT (avoirs d'un acheteur) | REVENUE (PosMarket)
  "purpose" text NOT NULL DEFAULT 'BALANCE',
  "currency" text NOT NULL DEFAULT 'XOF',
  -- Cache du solde, en FCFA entiers (le XOF n'a pas de centime).
  "balance" bigint NOT NULL DEFAULT 0,
  -- Seul le compte de la plateforme peut passer sous zéro : il représente le
  -- miroir de l'argent détenu chez le prestataire (un actif), pas une dette
  -- envers un tiers. Un solde vendeur négatif, lui, est interdit.
  "allow_negative" boolean NOT NULL DEFAULT false,
  "status" text NOT NULL DEFAULT 'ACTIVE',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

-- Unicité par propriétaire. `COALESCE` est indispensable : le compte de la
-- plateforme n'a pas de propriétaire (owner_id NULL), et Postgres considère
-- deux NULL comme différents — sans cette expression, deux comptes plateforme
-- pourraient coexister et fausser tous les totaux.
CREATE UNIQUE INDEX IF NOT EXISTS "wallet_accounts_owner_purpose_key"
  ON "wallet_accounts" ("owner_type", COALESCE("owner_id", '00000000-0000-0000-0000-000000000000'::uuid), "purpose", "currency");

CREATE TABLE IF NOT EXISTS "wallet_entries" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Regroupe les deux (ou trois) lignes d'un même mouvement : la somme des
  -- débits doit toujours égaler la somme des crédits d'un même transfer_id.
  "transfer_id" uuid NOT NULL,
  "account_id" uuid NOT NULL REFERENCES "wallet_accounts" ("id") ON DELETE RESTRICT,
  -- DEBIT | CREDIT
  "side" text NOT NULL,
  "amount" bigint NOT NULL CHECK ("amount" > 0),
  -- SALE | DELIVERY | PLATFORM_FEE | REFUND | GOODWILL | VOUCHER_ISSUED
  -- | VOUCHER_REDEEMED | SUBSCRIPTION | PAYOUT | PAYOUT_FEE | ADJUSTMENT
  "kind" text NOT NULL,
  -- ORDER | PAYMENT | PAYOUT | VOUCHER | REFUND | SUBSCRIPTION | MANUAL
  "source_type" text NOT NULL,
  "source_id" text NOT NULL,
  -- Ex. « sale:order:<uuid> » : rejouer un webhook ne crédite pas deux fois.
  "idempotency_key" text NOT NULL,
  -- NULL = disponible tout de suite ; sinon, date à partir de laquelle la
  -- somme compte dans le solde retirable (fenêtre de réclamation).
  "available_at" timestamptz,
  "memo" text,
  "created_by" uuid,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "wallet_entries_idempotency_unique" UNIQUE ("idempotency_key", "account_id")
);

CREATE INDEX IF NOT EXISTS "wallet_entries_account_created_idx"
  ON "wallet_entries" ("account_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "wallet_entries_source_idx"
  ON "wallet_entries" ("source_type", "source_id");
CREATE INDEX IF NOT EXISTS "wallet_entries_transfer_idx"
  ON "wallet_entries" ("transfer_id");

-- ---------------------------------------------------------------------------
-- Avoirs (bons d'achat) : une promesse, pas de la monnaie
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "vouchers" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "code" text NOT NULL UNIQUE,
  "amount" bigint NOT NULL CHECK ("amount" > 0),
  "remaining" bigint NOT NULL CHECK ("remaining" >= 0),
  "currency" text NOT NULL DEFAULT 'XOF',
  -- USER (compte) | PHONE (acheteur invité) | ANONYM (code libre)
  "owner_type" text NOT NULL DEFAULT 'PHONE',
  "owner_id" text,
  -- NULL = utilisable chez toutes les boutiques (réservé à la plateforme).
  "store_id" uuid REFERENCES "stores" ("id") ON DELETE SET NULL,
  -- PLATFORM = PosMarket paie · STORE = le vendeur paie (dette dans son relevé)
  "issuer_type" text NOT NULL DEFAULT 'PLATFORM',
  "issuer_id" uuid,
  -- GOODWILL | REFUND | CAMPAIGN
  "source" text NOT NULL DEFAULT 'GOODWILL',
  "reason" text,
  "expires_at" timestamptz,
  -- ACTIVE | USED | EXPIRED | CANCELLED
  "status" text NOT NULL DEFAULT 'ACTIVE',
  "created_by" uuid,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "vouchers_owner_idx"
  ON "vouchers" ("owner_type", "owner_id", "status");
CREATE INDEX IF NOT EXISTS "vouchers_store_idx"
  ON "vouchers" ("store_id", "status");

CREATE TABLE IF NOT EXISTS "voucher_uses" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "voucher_id" uuid NOT NULL REFERENCES "vouchers" ("id") ON DELETE CASCADE,
  "order_id" uuid REFERENCES "orders" ("id") ON DELETE CASCADE,
  "store_id" uuid REFERENCES "stores" ("id") ON DELETE CASCADE,
  "amount" bigint NOT NULL CHECK ("amount" > 0),
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "voucher_uses_voucher_idx"
  ON "voucher_uses" ("voucher_id", "created_at" DESC);

-- ---------------------------------------------------------------------------
-- Remboursements : avoir immédiat ou espèces instruites par le vendeur
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "refund_requests" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "order_id" uuid NOT NULL REFERENCES "orders" ("id") ON DELETE CASCADE,
  "store_id" uuid NOT NULL REFERENCES "stores" ("id") ON DELETE CASCADE,
  "buyer_user_id" uuid REFERENCES "profiles" ("id") ON DELETE SET NULL,
  "buyer_phone" text,
  "amount" bigint NOT NULL CHECK ("amount" > 0),
  "currency" text NOT NULL DEFAULT 'XOF',
  "reason" text NOT NULL,
  -- CREDIT (avoir immédiat) | CASH (le vendeur rend l'argent)
  "channel" text NOT NULL,
  -- REQUESTED | ACCEPTED | REFUSED | REFUNDED | ESCALATED | CANCELLED
  "status" text NOT NULL DEFAULT 'REQUESTED',
  -- Preuve du remboursement en espèces (saisie par le vendeur).
  "provider_ref" text,
  "refunded_at" timestamptz,
  -- Avoir émis en règlement quand channel = CREDIT.
  "voucher_id" uuid REFERENCES "vouchers" ("id") ON DELETE SET NULL,
  "seller_note" text,
  "handled_by" uuid,
  "escalated_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "refund_requests_store_status_idx"
  ON "refund_requests" ("store_id", "status", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "refund_requests_order_idx"
  ON "refund_requests" ("order_id");
CREATE INDEX IF NOT EXISTS "refund_requests_open_idx"
  ON "refund_requests" ("status", "created_at")
  WHERE "status" IN ('REQUESTED', 'ACCEPTED', 'ESCALATED');

-- Un seul dossier ouvert par commande : deux onglets ouverts ne peuvent pas
-- créer deux demandes concurrentes (le second insert échoue proprement).
CREATE UNIQUE INDEX IF NOT EXISTS "refund_requests_one_open_per_order_idx"
  ON "refund_requests" ("order_id")
  WHERE "status" IN ('REQUESTED', 'ACCEPTED', 'ESCALATED');

-- ---------------------------------------------------------------------------
-- Reversements (vague 3) : préparés, désactivés par défaut
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "wallet_destinations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "store_id" uuid NOT NULL REFERENCES "stores" ("id") ON DELETE CASCADE,
  -- MOMO | BANK
  "type" text NOT NULL DEFAULT 'MOMO',
  -- mtn_open | moov | sbin | wave | ...
  "operator" text,
  "number" text NOT NULL,
  "holder_name" text,
  -- NULL = pas encore vérifié : aucun reversement ne part vers un numéro non vérifié.
  "verified_at" timestamptz,
  "is_default" boolean NOT NULL DEFAULT false,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "wallet_destinations_store_idx"
  ON "wallet_destinations" ("store_id", "is_default");

CREATE TABLE IF NOT EXISTS "wallet_payouts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "store_id" uuid NOT NULL REFERENCES "stores" ("id") ON DELETE CASCADE,
  "account_id" uuid REFERENCES "wallet_accounts" ("id") ON DELETE SET NULL,
  "destination_id" uuid REFERENCES "wallet_destinations" ("id") ON DELETE SET NULL,
  "amount" bigint NOT NULL CHECK ("amount" > 0),
  "fee" bigint NOT NULL DEFAULT 0,
  -- REQUESTED | APPROVED | SENT | FAILED | CANCELLED
  "status" text NOT NULL DEFAULT 'REQUESTED',
  "provider" text,
  "provider_ref" text,
  "idempotency_key" text NOT NULL UNIQUE,
  "requested_by" uuid,
  "approved_by" uuid,
  "sent_at" timestamptz,
  "failure_reason" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "wallet_payouts_store_idx"
  ON "wallet_payouts" ("store_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "wallet_payouts_open_idx"
  ON "wallet_payouts" ("status", "created_at")
  WHERE "status" IN ('REQUESTED', 'APPROVED');

-- ---------------------------------------------------------------------------
-- Migration douce : rien à rétro-remplir. Le relevé de la vague 0 se calcule à
-- partir des tables existantes (`order_payments`, `orders`, `subscription_payments`),
-- et le grand livre ne démarre qu'à la première bascule en mode « platform ».
-- ---------------------------------------------------------------------------
