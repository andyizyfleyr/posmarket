-- Offres numériques : questions à l'acheteur, activations de licence, relance.
--
-- `digital_questions` : 0 à 3 questions posées au moment de l'achat
-- (Calendly, Gumroad). `digital_max_activations` : nombre d'appareils sur
-- lesquels une clé peut être activée (Lemon Squeezy). `renewal_reminded_at` :
-- preuve d'envoi de la relance avant la fin d'un accès, pour ne pas la répéter.
--
-- Idempotente : rejouable par scripts/apply-pending-migrations.mjs.

alter table if exists products
  add column if not exists digital_max_activations integer not null default 1,
  add column if not exists digital_questions jsonb not null default '[]'::jsonb;

alter table if exists digital_entitlements
  add column if not exists renewal_reminded_at timestamptz;
