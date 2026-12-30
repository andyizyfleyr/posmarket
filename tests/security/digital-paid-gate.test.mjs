import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  canRevealDigitalDownloads,
  isPaymentSettled,
  pendingGatewayPayments,
  unsettledStorePayments,
} from '../../src/lib/store-payment-status.ts';

/**
 * Régression : « Payer 13 000 FCFA » affichait « Paiement confirmé » sans
 * qu'un franc soit débité, parce que SasPay (guichet hébergé) crée la
 * commande AVANT le paiement. Les tests ci-dessous verrouillent la règle :
 * aucune confirmation, aucun téléchargement tant que la ligne de paiement
 * n'est pas PAID.
 */

const SASPAY_PENDING = {
  provider: 'saspay',
  status: 'PENDING',
  checkoutUrl: 'https://checkout.saspay.me/session-1',
  error: null,
};
const PAID = { provider: 'kkiapay', status: 'PAID', checkoutUrl: null, error: null };

test('un guichet encore ouvert n’est jamais un paiement', () => {
  assert.deepEqual(unsettledStorePayments([SASPAY_PENDING]), [SASPAY_PENDING]);
  assert.equal(isPaymentSettled([SASPAY_PENDING]), false);
  assert.deepEqual(pendingGatewayPayments([SASPAY_PENDING]), [SASPAY_PENDING]);

  assert.deepEqual(unsettledStorePayments([PAID]), []);
  assert.equal(isPaymentSettled([PAID]), true);
  assert.deepEqual(pendingGatewayPayments([PAID]), []);
});

test('un paiement en échec ne propose pas de guichet', () => {
  const failed = { provider: 'saspay', status: 'FAILED', checkoutUrl: null, error: 'refusé' };
  assert.deepEqual(unsettledStorePayments([failed]), [failed]);
  assert.deepEqual(pendingGatewayPayments([failed]), []);
  assert.equal(isPaymentSettled([failed]), false);
});

test('aucune ligne de paiement ni liste absente ne vaut « payé »', () => {
  assert.equal(isPaymentSettled([]), true);
  assert.equal(isPaymentSettled(null), true);
  assert.equal(isPaymentSettled(undefined), true);
  assert.deepEqual(unsettledStorePayments(null), []);
  assert.deepEqual(pendingGatewayPayments(undefined), []);
  // Un statut inconnu n'est pas une confirmation.
  assert.equal(isPaymentSettled([{ status: 'SUCCESS' }]), false);
  assert.equal(isPaymentSettled([{ status: null }]), false);
  // Casse et espaces : le fournisseur écrit 'paid', la base écrit 'PAID'.
  assert.equal(isPaymentSettled([{ status: ' paid ' }]), true);
});

test('les fichiers ne s’affichent que pour une commande encaissée', () => {
  const downloads = [{ token: 'jeton-de-test-1234567890' }];
  assert.equal(canRevealDigitalDownloads([SASPAY_PENDING], downloads), false);
  assert.equal(canRevealDigitalDownloads([PAID], downloads), true);
  assert.equal(canRevealDigitalDownloads([], downloads), true);
  assert.equal(canRevealDigitalDownloads([PAID], []), false);
  assert.equal(canRevealDigitalDownloads([PAID], null), false);
});

test('l’écran d’achat direct ne bascule plus en succès sans encaissement', () => {
  const view = readFileSync(path.join(process.cwd(), 'src/views/StorefrontView.tsx'), 'utf8');
  assert.match(view, /unsettledStorePayments\(payments\)/);
  assert.match(view, /"gateway"/);
  // Le succès de la création est atteint seulement APRÈS la garde sur les
  // paiements non réglés (le suivi du guichet, lui, ne passe au succès que
  // lorsque le serveur répond PAID).
  const guard = view.indexOf('unsettledStorePayments(payments)[0]');
  const success = view.indexOf('setDigitalBuyPhase("success")', guard);
  assert.ok(guard > 0 && success > guard, 'la garde de paiement doit précéder le succès');
  const polled = view.indexOf('String(res.status || "").toUpperCase() === "PAID"');
  assert.ok(polled > 0, 'le succès par suivi exige un statut PAID explicite');
});

test('rejouer une commande rouvre un guichet SasPay resté sans adresse', () => {
  const action = readFileSync(path.join(process.cwd(), 'src/app/actions/checkout.ts'), 'utf8');
  // Une clé d'idempotence rejouée ne doit pas laisser l'acheteur avec un
  // paiement FAILED sans URL : la session est rouverte.
  assert.match(action, /needsGateway/);
  const replay = action.indexOf('if (existing?.orderIds)');
  const retry = action.indexOf('needsGateway');
  assert.ok(replay > 0 && retry > replay, 'la reprise doit vivre dans le chemin de rejeu');
  assert.match(action, /provider: 'saspay'/);
});

test('le paiement SasPay s’ouvre dans l’onglet, et le retour ramène à la commande', () => {
  /*
   * SasPay sert `X-Frame-Options: DENY` (nginx, `checkout.saspay.me` et
   * `sandbox-checkout.saspay.me`) : son guichet ne peut pas vivre dans une
   * iframe. L'encadrement a donc été retiré au lieu de produire un écran
   * d'excuse. Ce qui compte est que le retour du guichet rende l'acheteur à sa
   * commande, avec son fichier.
   */
  const view = readFileSync(path.join(process.cwd(), 'src/views/StorefrontView.tsx'), 'utf8');
  assert.doesNotMatch(view, /<iframe/);
  assert.match(view, /refreshStorePaymentAction\(gateway\.orderId, gateway\.token\)/);

  const route = readFileSync(
    path.join(process.cwd(), 'src/app/api/store-payments/saspay/return/route.ts'),
    'utf8',
  );
  assert.match(route, /confirmStorePayment/);
  assert.match(route, /\/suivi\//);
});

test('le premier « Payer » ouvre la page de paiement, sans second écran', () => {
  const view = readFileSync(path.join(process.cwd(), 'src/views/StorefrontView.tsx'), 'utf8');
  /*
   * La commande et la session naissent au même clic, puis la page SasPay
   * s'ouvre dans le même onglet. Un écran « Paiement à finaliser » avec un
   * second bouton obligeait l'acheteur à payer deux fois le même geste.
   */
  assert.match(view, /openDigitalGateway\(unpaidPayment\.checkoutUrl\)/);
  // La branche guichet ne rend plus de bouton « Payer <montant> ».
  assert.doesNotMatch(view, /Payer\{" "\}\s*\{formatPriceLabel\(digitalBuyGatewayAmount/);
  assert.doesNotMatch(view, /Paiement à finaliser<\/p>/);
  /*
   * SasPay sert `X-Frame-Options: DENY` : aucune iframe ne peut l'afficher.
   * On n'essaie donc plus d'encadrer, et on ne présente plus d'écran
   * « Le guichet ne s'affiche pas ici » : le paiement s'ouvre, point.
   */
  assert.doesNotMatch(view, /Le guichet ne s’affiche pas ici/);
  assert.doesNotMatch(view, /<iframe/);
  assert.doesNotMatch(view, /canEmbedSaspayCheckoutAction/);
  const open = view.slice(
    view.indexOf('const openDigitalGateway'),
    view.indexOf('const openDigitalGateway') + 700,
  );
  assert.match(open, /window\.location\.assign\(clean\)/, 'la page de paiement doit s’ouvrir');
  assert.doesNotMatch(open, /window\.open\(/, 'pas de fenêtre surgissante : elle serait bloquée');
});

test('le serveur ne renvoie un jeton de téléchargement que pour une commande payée', () => {
  const action = readFileSync(path.join(process.cwd(), 'src/app/actions/checkout.ts'), 'utf8');
  assert.match(action, /eq\(orders\.paymentStatus, 'PAID'\)/);
  const gate = action.indexOf("eq(orders.paymentStatus, 'PAID')");
  const download = action.indexOf('digitalEntitlements.token');
  assert.ok(gate > 0 && download > gate, 'le filtre PAID doit précéder la sélection des jetons');
});

test('une page de suivi ne dit jamais « payez » à quelqu’un qui a payé', () => {
  /*
   * Régression du 30/12 : SasPay encaisse, l'acheteur revient sur son suivi,
   * et la page relisait la base — « Fichier en attente de paiement », « À
   * régler à la remise », « Payer maintenant ». Le webhook n'était jamais
   * arrivé. La page redemande donc l'état réel au fournisseur avant de
   * conclure, et continue de le faire tant que la commande n'est pas réglée.
   */
  const page = readFileSync(path.join(process.cwd(), 'src/app/suivi/[token]/page.tsx'), 'utf8');
  assert.match(page, /confirmStorePaymentByTrackingToken/);
  // La confirmation précède le verdict « impayé » : second chargement après PAID.
  assert.match(page, /if \(confirmed\.success[\s\S]{0,120}status[\s\S]{0,120}PAID[\s\S]{0,80}row = await load\(\)/);
  // Un guichet lent ne retarde pas l'affichage : course bornée à 4 s.
  assert.match(page, /setTimeout\(\(\) => resolve\(\{ success: false \}\), 4_000\)/);

  const watcher = readFileSync(
    path.join(process.cwd(), 'src/components/storefront/PaymentConfirmationWatcher.tsx'),
    'utf8',
  );
  assert.match(watcher, /refreshTrackingPaymentAction/);
  assert.match(watcher, /POLL_MS = 5_000/);
  assert.match(watcher, /router\.refresh\(\)/);

  // Le jeton de paiement (secret distinct) ne part jamais dans le HTML public.
  assert.doesNotMatch(page, /orderPayments\.token/);

  // Fichier acheté : la page de suivi donne le lien au lieu de le taire.
  assert.match(page, /digitalDownloadPath\(item\.token\)/);

  // Filet de dernier recours côté serveur, même sans webhook.
  const cron = readFileSync(
    path.join(process.cwd(), 'src/app/api/cron/notifications/route.ts'),
    'utf8',
  );
  assert.match(cron, /reconcilePendingStorePaymentsForProvider\('saspay'/);
});
