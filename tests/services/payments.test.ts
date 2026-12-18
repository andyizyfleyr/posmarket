import test from 'node:test';
import assert from 'node:assert/strict';
import { createServiceTransaction, credentialFingerprint, serviceCheckoutUrl, verifyServiceTransaction, ServicePaymentProviderError } from '../../src/lib/services/fedapay';

const config = { secret: 'sk_test_123', env: 'sandbox' as const };
const originalFetch = globalThis.fetch;
function mockFetch(body: unknown, inspect?: (url: string, init?: RequestInit) => void) {
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => { inspect?.(String(url), init); return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }); }) as typeof fetch;
}
test('FedaPay : création serveur et validation des données du fournisseur', async () => {
  try {
    mockFetch({ 'v1/transaction': { id: 123, amount: 5000 } }, (url,init) => {
      assert.equal(url,'https://sandbox-api.fedapay.com/v1/transactions');
      const payload = JSON.parse(String(init?.body));
      assert.equal(payload.amount,5000); assert.equal(payload.currency.iso,'XOF');
      assert.equal((init?.headers as Record<string,string>).Authorization,'Bearer sk_test_123');
    });
    assert.equal(await createServiceTransaction(config,{amount:5000,description:'prestation',email:'client@example.com',callbackUrl:'https://example.com/mes-prestations'}),'123');
    mockFetch({ 'v1/transaction': { id: 123, amount: 1 } });
    await assert.rejects(createServiceTransaction(config,{amount:5000,description:'x',email:'x@example.com',callbackUrl:'https://example.com'}));
  } finally { globalThis.fetch=originalFetch; }
});
test('FedaPay : transaction, devise et montant vérifiés, aucune référence fournie par le client', async () => {
  try {
    mockFetch({ 'v1/transaction': { id: 123, amount: 5000, status: 'approved', currency: { iso: 'XOF' } } });
    assert.equal(await verifyServiceTransaction(config,'123',5000),'paid');
    mockFetch({ 'v1/transaction': { id: 123, amount: 5000, status: 'pending', currency: { iso: 'XOF' } } });
    assert.equal(await verifyServiceTransaction(config,'123',5000),'pending');
    for (const tx of [{ id: 124, amount: 5000, status:'approved',currency:{iso:'XOF'} }, { id: 123, amount: 1,status:'approved',currency:{iso:'XOF'} }, { id:123, amount:5000,status:'approved',currency:{iso:'EUR'} }]) {
      mockFetch({ 'v1/transaction': tx }); await assert.rejects(verifyServiceTransaction(config,'123',5000));
    }
    await assert.rejects(verifyServiceTransaction(config,'../other',5000));
    assert.notEqual(credentialFingerprint(config),credentialFingerprint({ ...config,secret:'other' }));
  } finally { globalThis.fetch=originalFetch; }
});
test('FedaPay : seul un refus explicite autorise un nouvel essai', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = (async () => new Response('{}', { status: 400 })) as typeof fetch;
    await assert.rejects(createServiceTransaction(config,{amount:5000,description:'x',email:'x@example.com',callbackUrl:'https://example.com'}), (error: unknown) => error instanceof ServicePaymentProviderError && error.definitive === true);
    globalThis.fetch = (async () => new Response('{}', { status: 503 })) as typeof fetch;
    await assert.rejects(createServiceTransaction(config,{amount:5000,description:'x',email:'x@example.com',callbackUrl:'https://example.com'}), (error: unknown) => error instanceof ServicePaymentProviderError && error.definitive === false);
    // Une réponse illisible après création reste ambiguë : la transaction
    // existe peut-être, il ne faut surtout pas en recréer une.
    globalThis.fetch = (async () => new Response('not-json', { status: 200 })) as typeof fetch;
    await assert.rejects(createServiceTransaction(config,{amount:5000,description:'x',email:'x@example.com',callbackUrl:'https://example.com'}), (error: unknown) => error instanceof ServicePaymentProviderError && error.definitive === false);
    // Coupure réseau : aucune erreur typée, donc traitée comme ambiguë par l'action.
    globalThis.fetch = (async () => { throw new TypeError('fetch failed'); }) as typeof fetch;
    await assert.rejects(createServiceTransaction(config,{amount:5000,description:'x',email:'x@example.com',callbackUrl:'https://example.com'}), (error: unknown) => !(error instanceof ServicePaymentProviderError));
  } finally { globalThis.fetch = original; }
});
test('FedaPay : les redirections vers des hôtes tiers sont refusées', async () => {
  try {
    mockFetch({url:'https://checkout.fedapay.com/example'}); assert.equal(await serviceCheckoutUrl(config,'123'),'https://checkout.fedapay.com/example');
    for (const url of ['https://fedapay.com.attacker.invalid/', 'http://checkout.fedapay.com/', 'https://user:pass@checkout.fedapay.com/']) { mockFetch({url}); await assert.rejects(serviceCheckoutUrl(config,'123')); }
  } finally { globalThis.fetch=originalFetch; }
});
