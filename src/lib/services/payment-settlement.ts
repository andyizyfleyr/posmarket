import { sql } from 'drizzle-orm';
import { db } from '@/db';
import { credentialFingerprint, verifyServiceTransaction } from '@/lib/services/fedapay';
import { loadServicePaymentConfig } from '@/lib/services/payment-config';

/**
 * Rapprochement d'un paiement de prestation.
 *
 * Trois appelants arrivent ici : le webhook FedaPay (paiement sans clic du
 * client), la réconciliation périodique (transaction ouverte dont on ne sait
 * rien), et l'action de retour (le client revient du guichet). Tous doivent
 * produire le même résultat, une seule fois — d'où un unique module plutôt que
 * trois copies de la même règle.
 *
 * Règles tenues ici :
 *   1. le montant attendu est celui enregistré par le serveur, jamais celui du
 *      webhook ;
 *   2. la transaction est revérifiée auprès de FedaPay avec la clé de la
 *      boutique qui a encaissé, et non avec une clé globale ;
 *   3. marquer « payé » est idempotent : un rejeu ne change rien et ne
 *      réenvoie aucune notification.
 */

export type ServicePaymentRow = {
  request_id: string;
  store_id: string;
  amount_xof: number;
  environment: 'sandbox' | 'live';
  credential_fingerprint: string;
  provider_transaction_id: string | null;
  status: 'creating' | 'pending' | 'paid' | 'failed' | 'cancelled';
  paid_at: string | null;
  last_checked_at: string | null;
  check_attempts: number;
  escalated_at: string | null;
};

const SELECT_COLUMNS = sql`request_id,store_id,amount_xof,environment,credential_fingerprint,provider_transaction_id,status,paid_at,last_checked_at,check_attempts,escalated_at`;

/** Retrouve le paiement visé par une transaction, sans jamais en inventer. */
export async function findServicePaymentByTransaction(transactionId: string): Promise<ServicePaymentRow | null> {
  if (!/^[1-9][0-9]{0,17}$/.test(transactionId)) return null;
  const result = await db.execute(sql`SELECT ${SELECT_COLUMNS} FROM service_payments WHERE provider_transaction_id=${transactionId} LIMIT 1`);
  return (result.rows[0] as ServicePaymentRow | undefined) ?? null;
}

export async function loadServicePayment(requestId: string): Promise<ServicePaymentRow | null> {
  const result = await db.execute(sql`SELECT ${SELECT_COLUMNS} FROM service_payments WHERE request_id=${requestId} LIMIT 1`);
  return (result.rows[0] as ServicePaymentRow | undefined) ?? null;
}

/**
 * Marque l'encaissement. `WHERE status <> 'paid'` rend l'opération idempotente :
 * le second appel ne touche aucune ligne et renvoie donc `false`.
 */
async function markPaid(requestId: string): Promise<boolean> {
  const result = await db.execute(sql`UPDATE service_payments
    SET status='paid',paid_at=now(),updated_at=now(),last_checked_at=now()
    WHERE request_id=${requestId} AND status<>'paid' RETURNING request_id`);
  return result.rows.length > 0;
}

async function recordCheck(requestId: string): Promise<void> {
  await db.execute(sql`UPDATE service_payments
    SET last_checked_at=now(),check_attempts=check_attempts+1,updated_at=updated_at
    WHERE request_id=${requestId}`);
}

export type SettleOutcome = 'paid' | 'pending' | 'mismatch' | 'unconfigured' | 'error';

/**
 * Vérifie une transaction auprès du fournisseur et, si elle est réellement
 * approuvée au bon montant, encaisse la demande.
 *
 * `amount` vient toujours de la ligne `service_payments`, jamais de l'appelant.
 */
export async function settleServicePayment(payment: ServicePaymentRow): Promise<SettleOutcome> {
  if (payment.status === 'paid') return 'paid';
  if (!payment.provider_transaction_id) return 'error';

  const config = await loadServicePaymentConfig(payment.store_id, true);
  // Une configuration remplacée (autre clé, autre environnement) rend la
  // vérification impossible : on ne devine pas, on laisse la ligne ouverte et
  // la réconciliation l'escalade au bout de 24 h.
  if (!config) return 'unconfigured';
  if (config.env !== payment.environment || credentialFingerprint(config) !== payment.credential_fingerprint) return 'mismatch';

  try {
    const state = await verifyServiceTransaction(config, payment.provider_transaction_id, payment.amount_xof);
    await recordCheck(payment.request_id);
    if (state !== 'paid') return 'pending';
    await markPaid(payment.request_id);
    return 'paid';
  } catch {
    await recordCheck(payment.request_id);
    return 'error';
  }
}

/** Transactions ouvertes depuis plus de `minutes`, les plus anciennes d'abord. */
export async function listOpenServicePayments(minutes = 5, limit = 50): Promise<ServicePaymentRow[]> {
  const result = await db.execute(sql`SELECT ${SELECT_COLUMNS} FROM service_payments
    WHERE status IN ('creating','pending')
      AND updated_at < now() - (${minutes}::int * interval '1 minute')
    ORDER BY updated_at ASC
    LIMIT ${limit}`);
  return result.rows as ServicePaymentRow[];
}

/**
 * Escalade les paiements qui restent ouverts après 24 h.
 *
 * Aucun ne disparaît en silence : la ligne garde sa transaction, l'horodatage
 * d'escalade est posé une seule fois, et l'équipe est prévenue. La ligne n'est
 * ni « failed » ni « cancelled » — de l'argent a peut-être été encaissé.
 */
export async function escalateStaleServicePayments(now = new Date()): Promise<{ escalated: number }> {
  const cutoff = new Date(now.getTime() - 24 * 3600_000);
  const result = await db.execute(sql`UPDATE service_payments
    SET escalated_at=now(),updated_at=now()
    WHERE status IN ('creating','pending') AND escalated_at IS NULL AND updated_at < ${cutoff.toISOString()}
    RETURNING request_id,store_id,amount_xof,provider_transaction_id`);
  const rows = result.rows as { request_id: string; store_id: string; amount_xof: number; provider_transaction_id: string | null }[];
  if (rows.length === 0) return { escalated: 0 };

  try {
    const { getAdminEmails, notify } = await import('@/lib/notifications');
    const admins = await getAdminEmails();
    for (const row of rows.slice(0, 20)) {
      for (const email of admins) {
        await notify({
          userId: null,
          email,
          eventType: 'PAIEMENT_INCIDENT',
          title: 'Paiement de prestation à vérifier',
          body: `Le paiement de la prestation ${row.request_id} (${row.amount_xof} FCFA, transaction ${row.provider_transaction_id || 'inconnue'}) reste ouvert depuis plus de 24 h.`,
          templateParams: [row.request_id],
          emailData: { tx: row.provider_transaction_id || row.request_id, provider: 'FedaPay' },
        }).catch(() => {});
      }
    }
  } catch {
    // La notification est un bonus : l'escalade en base, elle, est faite.
  }
  return { escalated: rows.length };
}
