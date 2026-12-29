import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  awaitsOnlinePayment,
  countsAsSale,
  isOfflinePayment,
  orderPaymentFailed,
} from '../../src/lib/sale-truth.ts';

/**
 * Régression : un panier arrêté sur le guichet SasPay envoyait « Commande
 * confirmée » à l'acheteur, « Nouvelle commande » au vendeur, et comptait dans
 * le chiffre d'affaires — alors qu'aucun franc n'avait été encaissé.
 *
 * Deux règles sont verrouillées ici :
 *   1. une commande en attente de guichet n'est pas une vente ;
 *   2. les e-mails de commande répondent à cette même règle.
 */

const read = (relative) => readFileSync(path.join(process.cwd(), relative), 'utf8');

const saspayPending = { paymentStatus: 'PENDING', paymentProvider: 'saspay', status: 'PENDING' };
const codPending = { paymentStatus: 'PENDING', paymentProvider: 'cod', status: 'PENDING' };
const paidSaspay = { paymentStatus: 'PAID', paymentProvider: 'saspay', status: 'PENDING' };
const failedSaspay = { paymentStatus: 'FAILED', paymentProvider: 'saspay', status: 'PENDING' };

test('un guichet encore ouvert n’est pas une vente', () => {
  assert.equal(countsAsSale(saspayPending), false);
  assert.equal(awaitsOnlinePayment(saspayPending), true);
  assert.equal(orderPaymentFailed(saspayPending), false);
});

test('un paiement encaissé est une vente, quel que soit le fournisseur', () => {
  assert.equal(countsAsSale(paidSaspay), true);
  assert.equal(awaitsOnlinePayment(paidSaspay), false);
  assert.equal(orderPaymentFailed(paidSaspay), false);
});

test('le paiement à la livraison reste une vraie commande', () => {
  // L'argent arrive à la remise : le vendeur doit préparer, on ne l'efface pas
  // des chiffres comme un panier abandonné.
  assert.equal(isOfflinePayment('cod'), true);
  assert.equal(isOfflinePayment('USSD'), true);
  assert.equal(isOfflinePayment('saspay'), false);
  assert.equal(countsAsSale(codPending), true);
  assert.equal(awaitsOnlinePayment(codPending), false);
});

test('un paiement échoué n’est ni une vente ni une attente', () => {
  assert.equal(countsAsSale(failedSaspay), false);
  assert.equal(awaitsOnlinePayment(failedSaspay), false);
  assert.equal(orderPaymentFailed(failedSaspay), true);
});

test('une commande annulée ne compte jamais, même payée', () => {
  assert.equal(countsAsSale({ paymentStatus: 'PAID', paymentProvider: 'saspay', status: 'CANCELLED' }), false);
  assert.equal(countsAsSale({ paymentStatus: 'PENDING', paymentProvider: 'cod', status: 'ANNULEE' }), false);
});

test('un fournisseur inconnu (commandes historiques) ne réécrit pas les chiffres', () => {
  assert.equal(countsAsSale({ paymentStatus: 'PENDING', paymentProvider: null }), true);
  assert.equal(awaitsOnlinePayment({ paymentStatus: 'PENDING', paymentProvider: null }), false);
});

test('les e-mails de commande attendent l’encaissement', () => {
  const notices = read('src/lib/order-notices.ts');
  // Le refus est dans le module, pas chez les appelants : aucun futur chemin de
  // création de commande ne peut l'oublier.
  assert.match(notices, /if \(!countsAsSale\(order\)\)/);
  assert.match(notices, /reason: isPaidPayment\(order\.paymentStatus\) \? 'not-a-sale' : 'awaiting-payment'/);
  // L'idempotence passe par la base (clé unique de `notification_outbox`).
  assert.match(notices, /marker/);
  assert.match(notices, /order:\$\{order\.id\}/);
});

test('le tunnel n’envoie plus de confirmation avant le paiement', () => {
  const checkout = read('src/app/actions/checkout.ts');
  assert.match(checkout, /notifyOrderPlaced\(sc\.orderId\)/);
  // Plus aucune confirmation de commande écrite en dur dans le tunnel : elle
  // partirait avant le guichet SasPay.
  assert.doesNotMatch(checkout, /eventType: 'CONFIRMATION_COMMANDE'/);
  assert.doesNotMatch(checkout, /eventType: 'COMMANDE_A_PREPARER'/);
  assert.doesNotMatch(checkout, /title: 'Commande confirmée'/);
});

test('le crédit du client suit l’encaissement', () => {
  const checkout = read('src/app/actions/checkout.ts');
  // À la commande, `total_spent` n'est crédité que si l'argent est déjà là
  // (offert, prépayé) ou s'il s'agit d'un paiement à la livraison.
  assert.match(checkout, /const creditNow = isPrepaid \|\| !isOnlineStorePayment\(sc\.paymentProvider\)/);
  assert.match(checkout, /if \(phone && creditNow\)/);

  const payments = read('src/lib/store-payments.ts');
  // Pour un paiement en ligne, le crédit a lieu sur la transition PENDING→PAID,
  // atomique : deux webhooks simultanés ne comptent qu'une fois.
  assert.match(payments, /ne\(orders\.paymentStatus, 'PAID'\)/);
  assert.match(payments, /SET total_spent = COALESCE\(total_spent, 0\) \+ \$\{goods\}/);
  // Et c'est là que part la confirmation, une fois l'argent constaté.
  assert.match(payments, /notifyOrderPlaced\(row\.orderId\)/);
});

test('le tableau de bord ne compte que les ventes réelles', () => {
  const dashboard = read('src/views/DashboardView.tsx');
  assert.match(dashboard, /const sold = current\.filter\(countsAsSale\)/);
  assert.match(dashboard, /const revenue = sum\(sold\)/);
  assert.match(dashboard, /count: sold\.length/);
  // Un panier abandonné reste visible, mais à part.
  assert.match(dashboard, /awaitingPayment = current\.filter\(awaitsOnlinePayment\)/);
  assert.match(dashboard, /non comptée/);
  assert.doesNotMatch(dashboard, /sum\(current\)/);
  assert.doesNotMatch(dashboard, /revenue \/ current\.length/);
});
