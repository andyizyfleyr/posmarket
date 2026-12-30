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

test('le guichet SasPay se paie dans la feuille, pas en quittant la page', () => {
  const view = readFileSync(path.join(process.cwd(), 'src/views/StorefrontView.tsx'), 'utf8');
  // Si le guichet accepte l'encadrement, il s'affiche dans la feuille.
  assert.match(view, /canEmbedSaspayCheckoutAction/);
  assert.match(view, /src=\{digitalBuyEmbedUrl\}/);
  // Sinon, fenêtre dédiée : jamais une navigation qui perd l'achat en cours.
  assert.doesNotMatch(view, /window\.location\.assign\(digitalBuyGatewayUrl\)/);
  // Le suivi du paiement tourne pendant que le guichet est ouvert.
  assert.match(view, /refreshStorePaymentAction\(gateway\.orderId, gateway\.token\)/);
});

test('le premier « Payer » ouvre le guichet, sans second bouton à presser', () => {
  const view = readFileSync(path.join(process.cwd(), 'src/views/StorefrontView.tsx'), 'utf8');
  /*
   * La commande et la session naissent au même clic : le guichet prend la place
   * du formulaire dans la même feuille. Un écran « Paiement à finaliser » avec
   * un second bouton obligeait l'acheteur à payer deux fois le même geste.
   */
  assert.match(view, /void embedDigitalGateway\(unpaidPayment\.checkoutUrl\)/);
  // La branche guichet ne rend plus de bouton « Payer <montant> ».
  assert.doesNotMatch(view, /Payer\{" "\}\s*\{formatPriceLabel\(digitalBuyGatewayAmount/);
  // Le repli (en-têtes qui interdisent l'encadrement) reste un clic explicite,
  // jamais une navigation automatique.
  assert.match(view, /openDigitalGatewayExternally/);
  assert.doesNotMatch(view, /window\.location\.assign\(digitalBuyGatewayUrl\)/);
});

test('le serveur ne renvoie un jeton de téléchargement que pour une commande payée', () => {
  const action = readFileSync(path.join(process.cwd(), 'src/app/actions/checkout.ts'), 'utf8');
  assert.match(action, /eq\(orders\.paymentStatus, 'PAID'\)/);
  const gate = action.indexOf("eq(orders.paymentStatus, 'PAID')");
  const download = action.indexOf('digitalEntitlements.token');
  assert.ok(gate > 0 && download > gate, 'le filtre PAID doit précéder la sélection des jetons');
});
