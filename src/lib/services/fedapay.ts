import { createHash } from 'node:crypto';

type Env = 'sandbox' | 'live';
export type ServicePaymentConfig = { secret: string; env: Env };
export function credentialFingerprint(config: ServicePaymentConfig): string {
  return createHash('sha256').update('service-payment-v1\0').update(config.env).update('\0').update(config.secret).digest('hex');
}
function base(env: Env) { return env === 'sandbox' ? 'https://sandbox-api.fedapay.com/v1' : 'https://api.fedapay.com/v1'; }
async function call(config: ServicePaymentConfig, path: string, method: 'GET' | 'POST', body?: object): Promise<Record<string, unknown>> {
  const response = await fetch(`${base(config.env)}${path}`, { method, headers: { Authorization: `Bearer ${config.secret}`, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}), cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`FedaPay HTTP ${response.status}`);
  const data: unknown = await response.json();
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Réponse FedaPay invalide');
  return data as Record<string, unknown>;
}
function transaction(raw: Record<string, unknown>): Record<string, unknown> {
  const tx = raw['v1/transaction'] ?? raw.transaction;
  if (!tx || typeof tx !== 'object' || Array.isArray(tx)) throw new Error('Transaction FedaPay invalide');
  return tx as Record<string, unknown>;
}
function transactionId(id: unknown): string {
  const value = String(id ?? '');
  if (!/^[1-9][0-9]{0,17}$/.test(value)) throw new Error('Identifiant FedaPay invalide');
  return value;
}
export async function createServiceTransaction(config: ServicePaymentConfig, input: { amount: number; description: string; email: string; callbackUrl: string }): Promise<string> {
  const data = await call(config, '/transactions', 'POST', { amount: input.amount, description: input.description, currency: { iso: 'XOF' }, customer: { email: input.email, firstname: 'Client', lastname: 'PosMarket' }, callback_url: input.callbackUrl });
  const tx = transaction(data);
  if (Number(tx.amount) !== input.amount) throw new Error('Montant FedaPay incorrect');
  return transactionId(tx.id);
}
export async function serviceCheckoutUrl(config: ServicePaymentConfig, id: string): Promise<string> {
  const data = await call(config, `/transactions/${transactionId(id)}/token`, 'POST', {});
  const url = new URL(String(data.url || ''));
  if (url.protocol !== 'https:' || (url.hostname !== 'fedapay.com' && !url.hostname.endsWith('.fedapay.com')) || url.username || url.password || url.port) throw new Error('Adresse de paiement non fiable');
  return url.toString();
}
export async function verifyServiceTransaction(config: ServicePaymentConfig, id: string, amount: number): Promise<'paid' | 'pending'> {
  const expectedId = transactionId(id);
  const tx = transaction(await call(config, `/transactions/${expectedId}?include=currency`, 'GET'));
  if (transactionId(tx.id) !== expectedId || Number(tx.amount) !== amount) throw new Error('Transaction ou montant incohérent');
  const currency = tx.currency;
  if (!currency || typeof currency !== 'object' || String((currency as Record<string, unknown>).iso || '').toUpperCase() !== 'XOF') throw new Error('Devise incorrecte');
  return ['approved', 'transferred'].includes(String(tx.status || '').toLowerCase()) ? 'paid' : 'pending';
}
