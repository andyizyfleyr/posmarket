import { sql } from 'drizzle-orm';

/**
 * Les conditions d'une prestation, en un seul endroit.
 *
 * Le client reçoit un `terms_version` calculé par le serveur (empreinte md5 du
 * contenu qu'il a lu) et le renvoie à la création de la demande : si le
 * prestataire a changé un prix, une durée ou une condition entre l'affichage et
 * l'envoi, la demande est refusée. L'empreinte était recopiée dans quatre
 * requêtes, avec le risque réel qu'une colonne ajoutée à l'une manque aux
 * autres — le contrôle deviendrait alors partiel sans que rien ne le signale.
 */
const TERMS_FIELDS = [
  "'name'", 'o.name',
  "'description'", 'o.description',
  "'included'", 'o.included',
  "'excluded'", 'o.excluded',
  "'durationMinutes'", 'o.duration_minutes',
  "'bookingMode'", 'o.booking_mode',
  "'venue'", 'o.venue',
  "'priceType'", 'o.price_type',
  "'priceXof'", 'o.price_xof',
  "'depositPct'", 'o.deposit_pct',
  "'cancellationPolicy'", 'o.cancellation_policy',
].join(',');

/** `md5(jsonb_build_object(…))` — l'empreinte des conditions lues par le client. */
export function serviceTermsVersionSql() {
  return sql`md5(jsonb_build_object(${sql.raw(TERMS_FIELDS)})::text)`;
}

/** Le même objet, pour l'instantané figé dans la demande. */
export function serviceSnapshotSql() {
  return sql`jsonb_build_object(${sql.raw(TERMS_FIELDS)})`;
}

/** Part du prix réglée en ligne, en pourcentage entier (0 = tout sur place). */
export function depositPercent(value: unknown): number {
  const pct = Number(value);
  if (!Number.isInteger(pct) || pct < 1 || pct > 100) return 0;
  return pct;
}

/** Montant à encaisser en ligne : l'acompte si la prestation en prévoit un. */
export function depositAmount(priceXof: number, depositPct: unknown): number {
  const pct = depositPercent(depositPct);
  if (!Number.isInteger(priceXof) || priceXof < 1) return 0;
  if (!pct) return priceXof;
  return Math.max(1, Math.ceil((priceXof * pct) / 100));
}
