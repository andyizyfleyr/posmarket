'use server';

import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/db';
import { getAuthUserId } from '@/lib/authorization';
import { rateLimitShared } from '@/lib/rate-limit-db';
import { loadStorePaymentCredential, pickPublicConfig, looksLikeLiveKey, looksLikeSandboxKey } from '@/lib/store-payments';
import { credentialFingerprint, createServiceTransaction, serviceCheckoutUrl, verifyServiceTransaction, ServicePaymentProviderError, type ServicePaymentConfig } from '@/lib/services/fedapay';

type RequestRow = { store_id: string; status: string; email: string; snapshot: { name?: string; priceType?: string; priceXof?: number } };
type PaymentRow = { store_id: string; amount_xof: number; environment: 'sandbox' | 'live'; credential_fingerprint: string; provider_transaction_id: string | null; status: 'creating' | 'pending' | 'paid' | 'failed' | 'cancelled' };
const uuid = z.string().uuid();
const enabled = () => process.env.SERVICE_PAYMENTS_ENABLED === 'true';

async function configFor(storeId: string, allowDisabled = false): Promise<ServicePaymentConfig | null> {
  const result = await db.execute(sql`SELECT config,enabled FROM store_payment_methods WHERE store_id=${storeId} AND provider='fedapay' LIMIT 1`);
  const row = result.rows[0] as { config: unknown; enabled: boolean } | undefined;
  if (!row || (!allowDisabled && !row.enabled)) return null;
  const publicConfig = pickPublicConfig(row.config);
  const secret = (await loadStorePaymentCredential(storeId, 'fedapay'))?.secretKey;
  if (!secret || !publicConfig.publicKey) return null;
  const env = publicConfig.env || 'live';
  if ((env === 'live' && (looksLikeSandboxKey(secret) || looksLikeSandboxKey(publicConfig.publicKey))) || (env === 'sandbox' && (looksLikeLiveKey(secret) || looksLikeLiveKey(publicConfig.publicKey)))) return null;
  return { secret, env };
}

/**
 * L'identifiant de transaction est créé et conservé par le serveur, pas par le navigateur.
 *
 * Trois règles tiennent l'ensemble :
 *   1. une seule ligne `service_payments` par demande (clé primaire) ;
 *   2. `creating` verrouille l'encaissement tant que la réponse du fournisseur
 *      est inconnue — jamais de seconde transaction ;
 *   3. un refus explicite (4xx) devient `failed` et autorise un nouvel essai,
 *      puisqu'aucune transaction n'existe côté FedaPay.
 */
export async function startServicePaymentAction(requestId: string): Promise<{success: boolean; url?: string; error?: string}> {
  const userId = await getAuthUserId();
  if (!userId || !uuid.safeParse(requestId).success || !enabled()) return { success: false, error: 'Paiement indisponible.' };
  if (!(await rateLimitShared(`service-payment:${userId}`, 15, 3600_000)).ok) return { success: false, error: 'Trop de tentatives. Réessayez plus tard.' };
  try {
    const req = await db.execute(sql`SELECT r.store_id,r.status,r.snapshot,p.email FROM service_requests r JOIN profiles p ON p.id=r.customer_id WHERE r.id=${requestId} AND r.customer_id=${userId} AND p.email_verified IS NOT NULL LIMIT 1`);
    const row = req.rows[0] as RequestRow | undefined;
    if (!row || row.status !== 'confirmed' || row.snapshot.priceType !== 'fixed' || !Number.isInteger(row.snapshot.priceXof) || (row.snapshot.priceXof || 0) < 1 || (row.snapshot.priceXof || 0) > 100_000_000) return { success: false, error: 'Seules les prestations confirmées à prix fixe peuvent être payées en ligne.' };
    const config = await configFor(row.store_id);
    if (!config) return { success: false, error: 'FedaPay n’est pas configuré pour cette boutique.' };
    const siteUrl = new URL(process.env.NEXT_PUBLIC_SITE_URL || '');
    if (siteUrl.protocol !== 'https:' || siteUrl.username || siteUrl.password) return { success: false, error: 'Adresse de retour non configurée.' };
    const amount = row.snapshot.priceXof as number;
    const fingerprint = credentialFingerprint(config);

    const existing = await db.execute(sql`SELECT store_id,amount_xof,environment,credential_fingerprint,provider_transaction_id,status FROM service_payments WHERE request_id=${requestId} LIMIT 1`);
    const current = existing.rows[0] as PaymentRow | undefined;
    if (current?.status === 'paid') return { success: false, error: 'Cette prestation est déjà payée.' };
    if (current?.status === 'creating') return { success: false, error: 'Paiement en cours d’initialisation. Contactez le support avant toute nouvelle tentative.' };

    if (current) {
      const sameSetup = current.store_id === row.store_id && current.amount_xof === amount && current.environment === config.env && current.credential_fingerprint === fingerprint;
      if (!sameSetup && current.status === 'pending') return { success: false, error: 'Configuration du paiement modifiée : contactez le support.' };
      if (!sameSetup) {
        // `failed` et `cancelled` ne portent aucune créance en cours : la ligne
        // est remplacée pour repartir sur des conditions à jour.
        await db.execute(sql`DELETE FROM service_payments WHERE request_id=${requestId} AND status IN ('failed','cancelled')`);
      }
    }

    if (current?.status === 'pending' && current.provider_transaction_id && current.amount_xof === amount && current.credential_fingerprint === fingerprint && current.environment === config.env) {
      const state = await verifyServiceTransaction(config, current.provider_transaction_id, amount);
      if (state === 'paid') {
        await markPaid(requestId);
        return { success: false, error: 'Paiement déjà effectué. Actualisez la page.' };
      }
      return { success: true, url: await serviceCheckoutUrl(config, current.provider_transaction_id) };
    }

    // Verrou persistant : en cas de délai réseau ambigu, ne jamais recréer automatiquement une transaction.
    const inserted = await db.execute(sql`INSERT INTO service_payments(request_id,store_id,amount_xof,environment,credential_fingerprint)
      SELECT id,store_id,${amount},${config.env},${fingerprint} FROM service_requests
      WHERE id=${requestId} AND customer_id=${userId} AND status='confirmed'
      ON CONFLICT(request_id) DO NOTHING RETURNING request_id`);
    if (inserted.rows.length) {
      try {
        const id = await createServiceTransaction(config, { amount, description: `Prestation Posmarket ${requestId}`, email: row.email, callbackUrl: new URL('/mes-prestations', siteUrl).toString() });
        const saved = await db.execute(sql`UPDATE service_payments SET provider_transaction_id=${id},status='pending',updated_at=now() WHERE request_id=${requestId} AND status='creating' RETURNING request_id`);
        if (!saved.rows.length) return { success: false, error: 'Paiement à vérifier auprès du support avant toute nouvelle tentative.' };
      } catch (error) {
        if (error instanceof ServicePaymentProviderError && error.definitive) {
          await db.execute(sql`UPDATE service_payments SET status='failed',updated_at=now() WHERE request_id=${requestId} AND status='creating'`);
          return { success: false, error: 'FedaPay a refusé le paiement. Vous pouvez réessayer.' };
        }
        throw error;
      }
    }

    const payments = await db.execute(sql`SELECT store_id,amount_xof,environment,credential_fingerprint,provider_transaction_id,status FROM service_payments WHERE request_id=${requestId} LIMIT 1`);
    const payment = payments.rows[0] as PaymentRow | undefined;
    if (!payment || payment.store_id !== row.store_id || payment.amount_xof !== amount || payment.credential_fingerprint !== fingerprint || payment.environment !== config.env) return { success: false, error: 'Configuration du paiement modifiée : contactez le support.' };
    if (payment.status === 'creating' || !payment.provider_transaction_id) return { success: false, error: 'Initialisation à vérifier auprès du support avant toute nouvelle tentative.' };
    if (payment.status === 'paid') return { success: false, error: 'Cette prestation est déjà payée.' };

    // La demande a pu être annulée pendant l'appel au fournisseur : le lien ne
    // doit pas être remis au client dans ce cas.
    const still = await db.execute(sql`SELECT status FROM service_requests WHERE id=${requestId} AND customer_id=${userId} LIMIT 1`);
    if ((still.rows[0] as { status?: string } | undefined)?.status !== 'confirmed') {
      await db.execute(sql`UPDATE service_payments SET status='cancelled',updated_at=now() WHERE request_id=${requestId} AND status IN ('creating','pending')`);
      return { success: false, error: 'La demande a été annulée : aucun paiement ne doit être effectué.' };
    }

    const state = await verifyServiceTransaction(config, payment.provider_transaction_id, amount);
    if (state === 'paid') {
      await markPaid(requestId);
      return { success: false, error: 'Paiement déjà effectué. Actualisez la page.' };
    }
    return { success: true, url: await serviceCheckoutUrl(config, payment.provider_transaction_id) };
  } catch { return { success: false, error: 'Paiement momentanément indisponible. Si le problème persiste, contactez le support avant de réessayer.' }; }
}

/** Marque l'encaissement, y compris s'il arrive après une annulation. */
async function markPaid(requestId: string) {
  await db.execute(sql`UPDATE service_payments SET status='paid',paid_at=now(),updated_at=now() WHERE request_id=${requestId} AND status<>'paid'`);
}

/** Seule la transaction conservée par notre serveur peut être vérifiée. */
export async function refreshServicePaymentAction(requestId: string): Promise<{success: boolean; status?: string; error?: string}> {
  const userId = await getAuthUserId();
  if (!userId || !uuid.safeParse(requestId).success) return { success: false, error: 'Paiement indisponible.' };
  if (!(await rateLimitShared(`service-payment-refresh:${userId}`, 30, 3600_000)).ok) return { success: false, error: 'Trop de tentatives. Réessayez plus tard.' };
  try {
    const result = await db.execute(sql`SELECT sp.* FROM service_payments sp JOIN service_requests r ON r.id=sp.request_id WHERE r.id=${requestId} AND r.customer_id=${userId} LIMIT 1`);
    const payment = result.rows[0] as PaymentRow | undefined;
    if (!payment) return { success: false, error: 'Paiement introuvable.' };
    if (payment.status === 'paid') return { success: true, status: 'paid' };
    if (!payment.provider_transaction_id) return { success: false, error: 'Aucune transaction à vérifier pour le moment.' };
    const config = await configFor(payment.store_id, true);
    if (!config || credentialFingerprint(config) !== payment.credential_fingerprint || config.env !== payment.environment) return { success: false, error: 'Configuration modifiée : contactez le support pour vérifier ce paiement.' };
    const state = await verifyServiceTransaction(config, payment.provider_transaction_id, payment.amount_xof);
    if (state !== 'paid') return { success: true, status: payment.status };
    // Un encaissement tardif (après annulation) doit rester enregistré : c'est
    // de l'argent réellement reçu, jamais une ligne à ignorer.
    await markPaid(requestId);
    return { success: true, status: 'paid' };
  } catch { return { success: false, error: 'Vérification du paiement impossible. Réessayez plus tard.' }; }
}
