-- Abonnement : une formule d'accès peut se renouveler par période payée d'avance.
alter table digital_plans
  add column if not exists recurring boolean not null default false;
