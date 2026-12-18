import { sql } from 'drizzle-orm';
import { db } from '@/db';
import {
  loadStorePaymentCredential,
  pickPublicConfig,
  looksLikeLiveKey,
  looksLikeSandboxKey,
} from '@/lib/store-payments';
import type { ServicePaymentConfig } from '@/lib/services/fedapay';

/**
 * Configuration FedaPay d'une boutique pour les prestations.
 *
 * Elle vivait dans l'action de paiement, donc inaccessible au webhook et à la
 * réconciliation. Un encaissement qui n'arrive pas par l'action serveur doit
 * pourtant être rapproché avec exactement les mêmes garde-fous : même clé, même
 * environnement, même refus des clés mélangées (sandbox dans un environnement
 * live et inversement).
 */
export function servicePaymentsEnabled(): boolean {
  return process.env.SERVICE_PAYMENTS_ENABLED === 'true';
}

export async function loadServicePaymentConfig(
  storeId: string,
  allowDisabled = false,
): Promise<ServicePaymentConfig | null> {
  const result = await db.execute(sql`SELECT config,enabled FROM store_payment_methods WHERE store_id=${storeId} AND provider='fedapay' LIMIT 1`);
  const row = result.rows[0] as { config: unknown; enabled: boolean } | undefined;
  if (!row || (!allowDisabled && !row.enabled)) return null;
  const publicConfig = pickPublicConfig(row.config);
  const secret = (await loadStorePaymentCredential(storeId, 'fedapay'))?.secretKey;
  if (!secret || !publicConfig.publicKey) return null;
  const env = publicConfig.env || 'live';
  if (
    (env === 'live' && (looksLikeSandboxKey(secret) || looksLikeSandboxKey(publicConfig.publicKey))) ||
    (env === 'sandbox' && (looksLikeLiveKey(secret) || looksLikeLiveKey(publicConfig.publicKey)))
  ) return null;
  return { secret, env };
}
