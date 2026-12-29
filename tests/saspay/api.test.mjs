import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  createSaspayCheckout,
  findSaspayCheckoutForPayment,
  getSaspayCheckoutStatus,
  normalizeSaspayAmount,
  publicSaspayError,
  saspayApiBase,
  saspayBusinessMessage,
  parseSaspayCheckout,
  saspayCheckoutHostAllowed,
  saspayFrameAllowed,
  saspayCheckoutProbe,
  saspayErrorDiagnostic,
  isSaspaySessionId,
  saspayMode,
  saspayPaymentAmounts,
  saspayPaymentMatches,
  saspayReturnUrl,
  SaspayApiError,
  verifySaspayPayment,
  verifySaspayWebhookSignature,
} from '../../src/lib/saspay.ts';

const SESSION = 'c9a17e2c-4b1a-4f0e-9c3d-2a1b3c4d5e6f';
const PAYMENT = '9c3f2a10-4b7e-4f1a-9d2e-9b6a7c1e4a02';
const INVOICE = '3fa85f64-5717-4562-b3fc-2c963f66afa6';
const KEY = 'sk_test_fake_for_unit_tests';

function envelope(data, status = 200) {
  return new Response(JSON.stringify({ success: true, data, code: status }), { status });
}

test('signature webhook : corps brut, horodatage, secret et anti-rejeu', () => {
  const secret = 'fake-webhook-secret';
  const timestamp = '1780000000';
  const raw = Buffer.from('{ "event": "transaction.success",\n"data": {"id": "é"}}');
  const signature = createHmac('sha256', secret).update(`${timestamp}.`).update(raw).digest('hex');
  const valid = (body = raw, sig = signature, ts = timestamp, key = secret, now = Number(timestamp)) =>
    verifySaspayWebhookSignature(body, sig, ts, key, now);

  assert.equal(valid(), true);
  assert.equal(valid(raw, signature, timestamp, secret, Number(timestamp) + 300), true);
  assert.equal(valid(raw, signature, timestamp, secret, Number(timestamp) + 301), false);
  assert.equal(valid(raw, signature, timestamp, secret, Number(timestamp) - 301), false);
  assert.equal(valid(Buffer.from(raw.toString().replace('é', 'e'))), false);
  assert.equal(valid(raw, signature.toUpperCase()), false);
  assert.equal(valid(raw, signature, 'NaN'), false);
  assert.equal(valid(raw, signature, ''), false);
  assert.equal(valid(raw, signature, timestamp, ''), false);
  assert.equal(valid(raw, null), false);
});

test('le retour et le webhook ne suffisent pas à approuver un paiement', () => {
  const session = { id: SESSION, status: 'PAID', transaction_id: PAYMENT, transaction_status: 'SUCCESS' };
  const payment = {
    id: PAYMENT, status: 'SUCCESS', requested_amount: '12000.00', currency: 'XOF',
    flow_direction: 'INBOUND', transaction_type: 'PAIEMENT',
    debited_amount: '12300.00', net_amount: '12000.00', fee_charge_mode: 'ADD_ON',
  };
  const expected = { sessionId: SESSION, amount: 12000, currency: 'XOF', paymentId: PAYMENT };
  assert.equal(saspayPaymentMatches(session, payment, expected), true);
  for (const invalid of [
    { ...payment, status: 'PENDING' },
    { ...payment, status: 'FAILED' },
    { ...payment, requested_amount: '11999.99' },
    { ...payment, requested_amount: 12000 },
    { ...payment, requested_amount: undefined },
    { ...payment, currency: 'XAF' },
    { ...payment, currency: undefined },
    { ...payment, id: INVOICE },
    { ...payment, flow_direction: 'OUTBOUND' },
    { ...payment, transaction_type: 'PAYOUT' },
  ]) assert.equal(saspayPaymentMatches(session, invalid, expected), false);
  assert.equal(saspayPaymentMatches({ ...session, status: 'PENDING' }, payment, expected), false);
  assert.equal(saspayPaymentMatches({ ...session, transaction_status: 'FAILED' }, payment, expected), false);
  assert.equal(saspayPaymentMatches({ ...session, transaction_id: INVOICE }, payment, expected), false);
  assert.equal(saspayPaymentMatches(session, payment, { ...expected, sessionId: INVOICE }), false);
  assert.equal(saspayPaymentMatches(session, payment, { ...expected, paymentId: INVOICE }), false);
  assert.equal(saspayPaymentMatches(session, payment, { ...expected, amount: 0 }), false);

  assert.equal(normalizeSaspayAmount('0012000.0'), '12000.00');
  assert.equal(normalizeSaspayAmount('12000'), '12000.00');
  for (const invalid of [12000, '-1.00', '1.001', '1e3', '', null]) assert.equal(normalizeSaspayAmount(invalid), null);
});

test('le guichet accepte saspay.me et ses sous-domaines, jamais un domaine déguisé', () => {
  for (const host of [
    'saspay.me',
    'pay.saspay.me',
    'checkout.saspay.me',
    'sandbox-checkout.saspay.me',
    'PAY.SASPAY.ME',
    'pay.saspay.me.',
  ]) {
    assert.equal(saspayCheckoutHostAllowed(host), true, host);
  }
  for (const host of [
    'saspay.me.evil.test',
    'evil-saspay.me',
    'saspay.com',
    'notsaspay.me',
    'saspay.me@evil.test',
    '',
    '   ',
  ]) {
    assert.equal(saspayCheckoutHostAllowed(host), false, host);
  }
  // UUID documenté ou slug base64 : les deux désignent une vraie session.
  assert.equal(isSaspaySessionId(SESSION), true);
  assert.equal(isSaspaySessionId('kZ2v9rT4bQxL8mNpYw=='), true);
  for (const invalid of ['', 'a', 'id avec espaces', 'a/b', 'x'.repeat(200), 42, null]) {
    assert.equal(isSaspaySessionId(invalid), false);
  }
});

test('le guichet n’est encadré que si ses en-têtes l’autorisent', () => {
  const headers = (map) => ({ get: (name) => map[name.toLowerCase()] ?? null });
  const origin = 'https://posmarket.test';

  // Aucune consigne : les navigateurs autorisent l'encadrement.
  assert.equal(saspayFrameAllowed(headers({}), origin), true);
  assert.equal(saspayFrameAllowed(headers({ 'x-frame-options': 'DENY' }), origin), false);
  assert.equal(saspayFrameAllowed(headers({ 'x-frame-options': 'SAMEORIGIN' }), origin), false);
  assert.equal(saspayFrameAllowed(headers({ 'x-frame-options': 'ALLOW-FROM https://posmarket.test' }), origin), false);
  assert.equal(saspayFrameAllowed(headers({ 'content-security-policy': "frame-ancestors 'none'" }), origin), false);
  assert.equal(saspayFrameAllowed(headers({ 'content-security-policy': "default-src 'self'; frame-ancestors 'none';" }), origin), false);
  assert.equal(saspayFrameAllowed(headers({ 'content-security-policy': 'frame-ancestors *' }), origin), true);
  assert.equal(saspayFrameAllowed(headers({ 'content-security-policy': 'frame-ancestors https://posmarket.test' }), origin), true);
  assert.equal(saspayFrameAllowed(headers({ 'content-security-policy': 'frame-ancestors https://autre.test' }), origin), false);
  // Origine inconnue (APP_URL absent) : on n'encadre pas plutôt que de risquer une page blanche.
  assert.equal(saspayFrameAllowed(headers({ 'content-security-policy': 'frame-ancestors https://posmarket.test' }), ''), false);
});

test('l’adresse du guichet est lue dans le bon champ, et on le dit', t => {
  const originalError = console.error;
  const logged = [];
  console.error = (...args) => { logged.push(args.join(' ')); };
  t.after(() => { console.error = originalError; });

  const fromPrimary = parseSaspayCheckout({
    id: SESSION,
    checkout_url: 'https://checkout.saspay.me/pay/1',
  });
  assert.deepEqual(fromPrimary, { id: SESSION, checkoutUrl: 'https://checkout.saspay.me/pay/1' });
  assert.equal(logged.some((line) => line.includes('checkout_url absente')), false);

  const fromLink = parseSaspayCheckout({
    id: SESSION,
    payment_link: { url: 'https://pay.saspay.me/checkout/2' },
  });
  assert.deepEqual(fromLink, { id: SESSION, checkoutUrl: 'https://pay.saspay.me/checkout/2' });
  assert.match(logged.join('\n'), /lue dans « payment_link\.url »/);

  const fromSlug = parseSaspayCheckout({ id: SESSION, slug: 'kZ2v9rT4bQxL8mNpYw==' });
  assert.match(fromSlug.checkoutUrl, /^https:\/\/pay\.saspay\.me\/checkout\//);
  assert.match(logged.join('\n'), /reconstruite depuis le slug/);
});

test('la sonde d’administration rapporte l’hôte et la source de l’adresse', async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });

  globalThis.fetch = async () => envelope({
    id: SESSION,
    slug: 'kZ2v9rT4bQxL8mNpYw==',
    payment_link: { url: 'https://checkout.saspay.me/pay/alias' },
  }, 201);
  const ok = await saspayCheckoutProbe(KEY, {
    amount: 1000,
    customerEmail: 'test@example.test',
    returnUrl: 'https://shop.example.test/pam/settings',
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.host, 'checkout.saspay.me');
  assert.equal(ok.source, 'payment_link.url');
  assert.equal(ok.sessionIdFormat, 'uuid');

  globalThis.fetch = async () => envelope({ id: SESSION }, 201);
  const noUrl = await saspayCheckoutProbe(KEY, {
    amount: 1000,
    customerEmail: 'test@example.test',
    returnUrl: 'https://shop.example.test/pam/settings',
  });
  assert.equal(noUrl.ok, false);
  assert.equal(noUrl.reason, 'invalid_checkout_url');
  assert.ok(Array.isArray(noUrl.fields) && noUrl.fields.includes('id'));

  globalThis.fetch = async () => envelope({ id: SESSION, checkout_url: 'https://evil.test/pay' }, 201);
  const notAllowed = await saspayCheckoutProbe(KEY, {
    amount: 1000,
    customerEmail: 'test@example.test',
    returnUrl: 'https://shop.example.test/pam/settings',
  });
  assert.equal(notAllowed.reason, 'checkout_url_not_allowed');
  assert.match(notAllowed.message, /hors de son domaine/);
  assert.match(notAllowed.message, /evil\.test/);
});

test('l’environnement se déduit de la clé : sk_test_ ne touche jamais l’API de production', () => {
  assert.equal(saspayMode(KEY), 'sandbox');
  assert.equal(saspayApiBase(KEY), 'https://sandbox-api.saspay.me/api/v1');
  const liveKey = 'sk_live_fake_for_unit_tests';
  assert.equal(saspayMode(liveKey), 'live');
  assert.equal(saspayApiBase(liveKey), 'https://api.saspay.me/api/v1');
  assert.equal(saspayApiBase('  sk_test_abc  '), 'https://sandbox-api.saspay.me/api/v1');
  // Une clé inconnue reste traitée comme production : refusée par saspayConfigured.
  assert.equal(saspayMode(''), 'live');
});

test('les codes métier SasPay sont traduits, pas écrasés par le statut HTTP', () => {
  assert.match(saspayBusinessMessage('merchant_suspended', 403) || '', /suspendu/i);
  assert.match(saspayBusinessMessage('insufficient_balance', 400) || '', /solde/i);
  assert.match(saspayBusinessMessage('prepayment_otp_missing', 422) || '', /USSD/i);
  assert.match(saspayBusinessMessage(null, 401) || '', /invalide/i);
  assert.match(saspayBusinessMessage(null, 429) || '', /trop de demandes/i);
  assert.equal(saspayBusinessMessage(null, 500), null);

  const suspended = new SaspayApiError(403, 'http', 'merchant_suspended');
  assert.equal(suspended.code, 'merchant_suspended');
  assert.match(suspended.message, /suspendu/i);
  // Le message public d'un compte suspendu ne parle plus de panne de service.
  assert.doesNotMatch(publicSaspayError(suspended), /indisponible/i);
});

test('les montants SasPay distinguent demandé, débité et net', () => {
  const amounts = saspayPaymentAmounts({
    id: PAYMENT, status: 'SUCCESS', requested_amount: '12000.00', currency: 'XOF',
    debited_amount: '12300.00', net_amount: '12000.00', fee_charge_mode: 'ADD_ON',
  });
  assert.deepEqual(amounts, { requested: '12000.00', charged: '12300.00', net: '12000.00', feeChargeMode: 'ADD_ON' });
  const charged = saspayPaymentAmounts({
    id: PAYMENT, status: 'SUCCESS', requested_amount: '12000', currency: 'XOF',
    charged: '12000.00', net_amount: '11500.00', fee_charge_mode: 'DEDUCTED',
  });
  assert.equal(charged.charged, '12000.00');
  assert.equal(charged.net, '11500.00');
  assert.equal(charged.feeChargeMode, 'DEDUCTED');
  const unknown = saspayPaymentAmounts({ id: PAYMENT, status: 'PENDING', requested_amount: 'x', currency: 'XOF' });
  assert.deepEqual(unknown, { requested: null, charged: null, net: null, feeChargeMode: null });
});

test('checkout serveur, statuts API enveloppés, URL autorisée et erreurs sans fuite', async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const input = {
    amount: 12000, transactionId: INVOICE, tier: 'STARTER', duration: 'monthly',
    customerEmail: 'client@example.test', customerName: 'Client Test',
    returnUrl: `https://shop.example.test/subscription?saspay=return&payment=${INVOICE}`,
  };

  await t.test('création : chaîne décimale, clé sur serveur, pas de retry ni de clé d’idempotence', async () => {
    let calls = 0;
    globalThis.fetch = async (url, options) => {
      calls++;
      // Clé sk_test_ : l'appel doit partir sur le bac à sable, sinon 401.
      assert.equal(url, 'https://sandbox-api.saspay.me/api/v1/checkout-sessions/');
      assert.equal(options.method, 'POST');
      assert.equal(options.headers.Authorization, `Bearer ${KEY}`);
      assert.equal(options.headers['Idempotency-Key'], undefined);
      const sent = JSON.parse(options.body);
      assert.equal(sent.amount, '12000.00');
      assert.equal(sent.currency, 'XOF');
      assert.equal(sent.return_url, input.returnUrl);
      assert.equal(sent.metadata.posmarket_payment_id, INVOICE);
      return envelope({ id: SESSION, checkout_url: 'https://pay.saspay.me/checkout/abc' }, 201);
    };
    const result = await createSaspayCheckout(KEY, input);
    assert.deepEqual(result, { id: SESSION, checkoutUrl: 'https://pay.saspay.me/checkout/abc' });
    assert.equal(calls, 1);
    assert.equal(JSON.stringify(result).includes(KEY), false);
  });

  await t.test('accepte le guichet SasPay, quel que soit son sous-domaine', async () => {
    // La session venait d'être créée mais l'adresse refusée : une liste fermée
    // de deux hôtes bloquait les nouveaux sous-domaines (bac à sable inclus).
    for (const [url, id] of [
      ['https://checkout.saspay.me/example-session', SESSION],
      ['https://pay.saspay.me/checkout/kZ2v9rT4bQxL8mNpYw==', SESSION],
      ['https://sandbox-checkout.saspay.me/pay/abc', SESSION],
      ['https://saspay.me/pay/abc', 'kZ2v9rT4bQxL8mNpYw=='],
    ]) {
      globalThis.fetch = async () => envelope({ id, checkout_url: url }, 201);
      const result = await createSaspayCheckout(KEY, input);
      assert.deepEqual(result, { id, checkoutUrl: url });
    }
  });

  await t.test('accepte les alias documentés du champ d’adresse', async () => {
    globalThis.fetch = async () => envelope({
      id: SESSION,
      payment_link: { url: 'https://pay.saspay.me/checkout/alias' },
    }, 201);
    assert.deepEqual(await createSaspayCheckout(KEY, input), {
      id: SESSION,
      checkoutUrl: 'https://pay.saspay.me/checkout/alias',
    });
    globalThis.fetch = async () => envelope({ id: SESSION, url: 'https://pay.saspay.me/checkout/u' }, 201);
    assert.deepEqual(await createSaspayCheckout(KEY, input), {
      id: SESSION,
      checkoutUrl: 'https://pay.saspay.me/checkout/u',
    });
    // Réponse sans aucune adresse mais avec le slug documenté.
    globalThis.fetch = async () => envelope({ id: SESSION, slug: 'kZ2v9rT4bQxL8mNpYw==' }, 201);
    assert.deepEqual(await createSaspayCheckout(KEY, input), {
      id: SESSION,
      checkoutUrl: 'https://pay.saspay.me/checkout/kZ2v9rT4bQxL8mNpYw%3D%3D',
    });
  });

  await t.test('refuse une URL ou un identifiant de session forgé', async () => {
    for (const url of [
      'https://pay.saspay.me.evil.test/checkout',
      'https://checkout.saspay.me.evil.test/checkout',
      'https://evil-saspay.me/pay',
      'https://saspay.me@evil.test/pay',
      'http://checkout.saspay.me/example-session',
      'https://checkout.saspay.me:8443/example-session',
      'https://evil@checkout.saspay.me/example-session',
      'https://checkout.saspay.me@evil.test/example-session',
      'http://pay.saspay.me/checkout',
      'https://evil@pay.saspay.me/checkout',
    ]) {
      globalThis.fetch = async () => envelope({ id: SESSION, checkout_url: url });
      await assert.rejects(createSaspayCheckout(KEY, input), error => error instanceof SaspayApiError && error.reason === 'checkout_url_not_allowed');
    }
    globalThis.fetch = async () => envelope({ id: SESSION, checkout_url: 'not-a-url' });
    await assert.rejects(createSaspayCheckout(KEY, input), error => error.reason === 'invalid_checkout_url');
    globalThis.fetch = async () => envelope({ id: SESSION }, 201);
    await assert.rejects(createSaspayCheckout(KEY, input), error => error.reason === 'invalid_checkout_url');
    for (const id of ['', 'a', 'id avec espaces', 'a/b', 'x'.repeat(200), 42, null]) {
      globalThis.fetch = async () => envelope({ id, checkout_url: 'https://pay.saspay.me/checkout/abc' }, 201);
      await assert.rejects(createSaspayCheckout(KEY, input), error => error.reason === 'invalid_checkout_id');
    }
  });

  await t.test('la session fournit la transaction puis verify confirme son montant et sa devise', async () => {
    const urls = [];
    globalThis.fetch = async url => {
      urls.push(url);
      if (url.endsWith('/status/')) return envelope({ id: SESSION, status: 'PAID', transaction_id: PAYMENT, transaction_status: 'SUCCESS' });
      return envelope({ id: PAYMENT, status: 'SUCCESS', requested_amount: '12000.00', currency: 'XOF' });
    };
    const session = await getSaspayCheckoutStatus(KEY, SESSION);
    const payment = await verifySaspayPayment(KEY, session.transaction_id);
    assert.equal(saspayPaymentMatches(session, payment, { sessionId: SESSION, amount: 12000, currency: 'XOF' }), true);
    assert.deepEqual(urls, [
      `https://sandbox-api.saspay.me/api/v1/checkout-sessions/${SESSION}/status/`,
      `https://sandbox-api.saspay.me/api/v1/payments/${PAYMENT}/verify/`,
    ]);
  });

  await t.test('recherche la transaction du webhook uniquement dans les sessions payées', async () => {
    let calls = 0;
    globalThis.fetch = async url => {
      calls++;
      assert.equal(url, 'https://sandbox-api.saspay.me/api/v1/checkout-sessions/?status=PAID&page=1&page_size=100');
      return envelope({ results: [{ id: SESSION, transaction: PAYMENT, metadata: { posmarket_payment_id: INVOICE } }] });
    };
    // Deux événements simultanés pour le même paiement : une seule requête.
    const [first, second] = await Promise.all([
      findSaspayCheckoutForPayment(KEY, PAYMENT),
      findSaspayCheckoutForPayment(KEY, PAYMENT),
    ]);
    assert.deepEqual(first, { id: SESSION, localTransactionId: INVOICE });
    assert.deepEqual(second, { id: SESSION, localTransactionId: INVOICE });
    assert.equal(calls, 1);
    // Un paiement inconnu repart toujours de la liste fraîche (retry possible).
    assert.equal(await findSaspayCheckoutForPayment(KEY, INVOICE), null);
    assert.equal(calls, 2);
    // Une re-livraison du même événement ne rappelle plus l'API (300 req/min).
    globalThis.fetch = async () => { throw new Error('appel réseau inattendu'); };
    assert.deepEqual(await findSaspayCheckoutForPayment(KEY, PAYMENT), { id: SESSION, localTransactionId: INVOICE });
    assert.equal(calls, 2);
  });

  await t.test('erreurs 401, 403, 422 et 429 : messages publics sans secret', async () => {
    for (const code of [400, 401, 403, 422, 429, 500]) {
      let calls = 0;
      globalThis.fetch = async () => {
        calls++;
        return new Response(JSON.stringify({ success: false, error: { message: KEY }, code }), { status: code });
      };
      await assert.rejects(createSaspayCheckout(KEY, input), error => {
        assert.equal(error.status, code);
        assert.equal(error.reason, 'http');
        assert.equal(publicSaspayError(error).includes(KEY), false);
        return true;
      });
      assert.equal(calls, 1);
    }
    globalThis.fetch = async () => { throw new Error(KEY); };
    await assert.rejects(createSaspayCheckout(KEY, input), error => {
      assert.equal(error.reason, 'transport');
      assert.equal(publicSaspayError(error).includes(KEY), false);
      return true;
    });
    assert.equal(publicSaspayError(new Error(KEY)).includes(KEY), false);
  });
});

test('chaque échec SasPay dit sa cause, jamais « service indisponible »', async t => {
  const originalFetch = globalThis.fetch;
  const originalError = console.error;
  t.after(() => {
    globalThis.fetch = originalFetch;
    console.error = originalError;
  });
  // Les journaux serveur ne doivent jamais contenir la clé.
  const logged = [];
  console.error = (...args) => { logged.push(args.join(' ')); };
  const input = {
    amount: 12000, transactionId: INVOICE, tier: 'STARTER', duration: 'monthly',
    customerEmail: 'client@example.test', customerName: 'Client Test',
    returnUrl: 'https://shop.example.test/subscription?saspay=return',
  };
  const failure = async (fetchImpl) => {
    globalThis.fetch = fetchImpl;
    try {
      await createSaspayCheckout(KEY, input);
      throw new Error('la création aurait dû échouer');
    } catch (error) {
      return error;
    }
  };

  // 1. Notre serveur n'atteint pas SasPay (DNS, egress, délai dépassé).
  const network = await failure(async () => { throw new TypeError('fetch failed'); });
  assert.equal(network.reason, 'transport');
  assert.match(network.message, /injoignable/i);
  assert.match(network.message, /aucun montant n’a été débité/i);
  assert.equal(network.endpoint, 'sandbox-api.saspay.me');

  const timeout = await failure(async () => {
    const error = new Error('timeout');
    error.name = 'TimeoutError';
    throw error;
  });
  assert.equal(timeout.reason, 'transport');
  assert.match(logged.join('\n'), /délai dépassé/);

  // 2. SasPay est en incident (5xx).
  const incident = await failure(async () =>
    new Response(JSON.stringify({ success: false, error: { message: 'boom', code: 'internal_error' } }), { status: 503 }),
  );
  assert.equal(incident.status, 503);
  assert.match(incident.message, /incident/i);
  assert.match(incident.message, /aucun montant n’a été débité/i);

  // 3. Réponse illisible : 200 mais pas de JSON.
  const garbage = await failure(async () => new Response('<html>maintenance</html>', { status: 200 }));
  assert.equal(garbage.reason, 'invalid_response');
  assert.match(garbage.message, /réponse inattendue/i);

  // 4. Redirection : l'adresse d'API n'est pas la bonne (pas une panne réseau).
  const redirected = await failure(async () =>
    new Response(null, { status: 302, headers: { location: 'https://api.saspay.me/api/v2/' } }),
  );
  assert.equal(redirected.reason, 'redirected');
  assert.match(redirected.message, /redirigé/i);
  assert.match(logged.join('\n'), /redirection 302 vers api\.saspay\.me/);

  // 5. Session disparue.
  const gone = await failure(async () =>
    new Response(JSON.stringify({ success: false, error: { message: 'gone' } }), { status: 410 }),
  );
  assert.match(gone.message, /n’existe plus|expirée/i);

  // Aucun message ne retombe sur l'ancienne phrase fourre-tout.
  for (const error of [network, incident, garbage, gone]) {
    assert.doesNotMatch(error.message, /momentanément indisponible/i);
  }
  // Diagnostics exploitables, sans secret.
  assert.match(saspayErrorDiagnostic(network), /reason=transport status=0 host=sandbox-api\.saspay\.me/);
  assert.match(saspayErrorDiagnostic(incident), /status=503 code=internal_error/);
  assert.equal(saspayErrorDiagnostic(new Error(KEY)), 'erreur inconnue');
  for (const line of logged) assert.equal(line.includes(KEY), false);
  // L'identifiant de session est masqué dans les journaux.
  assert.match(logged.join('\n'), /\{id\}|checkout-sessions/);
});

test('URL de retour : uniquement origine HTTPS configurée côté serveur', t => {
  const previous = process.env.APP_URL;
  const previousSite = process.env.NEXT_PUBLIC_SITE_URL;
  t.after(() => {
    if (previous === undefined) delete process.env.APP_URL; else process.env.APP_URL = previous;
    if (previousSite === undefined) delete process.env.NEXT_PUBLIC_SITE_URL; else process.env.NEXT_PUBLIC_SITE_URL = previousSite;
  });
  process.env.APP_URL = 'https://shop.example.test';
  assert.equal(saspayReturnUrl(INVOICE), `https://shop.example.test/subscription?saspay=return&payment=${INVOICE}`);
  for (const invalid of ['http://shop.example.test', 'https://shop.example.test/path', 'https://user:pass@shop.example.test', 'https://shop.example.test/?x=1']) {
    process.env.APP_URL = invalid;
    assert.throws(() => saspayReturnUrl(INVOICE));
  }
});
