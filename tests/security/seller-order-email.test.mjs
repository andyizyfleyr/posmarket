import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  humanPaymentMethod,
  paymentProviderLabel,
} from '../../src/lib/payment-labels.ts';

/**
 * E-mail « nouvelle commande » du vendeur.
 *
 * Constaté le 30/12 : une commande DÉJÀ payée arrivait avec le badge
 * « À TRAITER », la phrase « le contenu se débloque dès le paiement », un
 * bouton « Télécharger » (le fichier de l'acheteur !) et le moyen de paiement
 * écrit `MOBILE_MONEY` en majuscules soulignées. Le vendeur cherchait quoi
 * traiter, et l'e-mail lui apprenait à douter de son propre encaissement.
 */

const read = (p) => readFileSync(path.join(process.cwd(), p), 'utf8');
const email = read('src/lib/email.ts');
const notices = read('src/lib/order-notices.ts');

test('les jetons machine de paiement deviennent des mots lisibles', () => {
  // Ce que la base écrit, et ce qu'un vendeur doit lire.
  assert.equal(humanPaymentMethod('MOBILE_MONEY'), 'Mobile money');
  assert.equal(humanPaymentMethod('ESPECES'), 'Espèces');
  assert.equal(humanPaymentMethod('CASH'), 'Espèces');
  assert.equal(humanPaymentMethod('CARTE'), 'Carte bancaire');
  // Le fournisseur précis vaut mieux que la famille, quand on le connaît.
  assert.equal(humanPaymentMethod('MOBILE_MONEY', 'saspay'), 'SasPay (Mobile Money)');
  assert.equal(humanPaymentMethod('ESPECES', 'cod'), 'Paiement à la livraison');
  // Rien ne doit conserver un souligné ou des majuscules de jeton.
  for (const raw of ['MOBILE_MONEY', 'ESPECES', 'CASH', 'CARTE', 'CARD']) {
    const out = humanPaymentMethod(raw);
    assert.doesNotMatch(out, /_/, `${raw} garde un souligné`);
    assert.notEqual(out, out.toUpperCase().replace('MOBILE MONEY', ''), `${raw} reste un jeton`);
  }
  // Une valeur déjà humaine est rendue telle quelle ; l'absence retombe juste.
  assert.equal(humanPaymentMethod('Wave'), 'Wave');
  assert.equal(humanPaymentMethod('', 'saspay'), 'SasPay (Mobile Money)');
  assert.equal(humanPaymentMethod(null, null), 'Paiement');
  assert.equal(paymentProviderLabel('kkiapay'), 'Kkiapay');
});

test('l’e-mail vendeur affiche l’état réel du paiement', () => {
  /*
   * Le badge et la phrase d'introduction suivent `paid` : une vente encaissée
   * n'a rien « à traiter ».
   */
  assert.match(email, /const paid = d\.paid === 1;/);
  assert.match(email, /paid\s*\?\s*\{ text: 'Payée', tone: 'success'/);
  assert.match(email, /intro: paid \? paidSellerIntro\(verticalOf\(d\)\) : copy\.sellerIntro/);
  assert.match(email, /function paidSellerIntro/);
  // « À traiter » ne doit plus être écrit en dur sans condition.
  assert.doesNotMatch(
    email,
    /status: \{ text: 'À traiter', tone: 'warning' \},/,
    'le badge « À traiter » est encore inconditionnel',
  );
  // L'objet du mail dit ce qui s'est passé.
  assert.match(email, /Commande payée/);
});

test('le vendeur ne reçoit ni lien de téléchargement ni « × 1 pièce »', () => {
  // Le jeton d'achat appartient à l'acheteur : il ne part pas chez le vendeur.
  assert.match(notices, /downloadUrl: undefined/);
  assert.match(notices, /downloadLabel: undefined/);
  assert.match(notices, /unit: vertical === 'digital' \? undefined : item\.unit/);
  // L'état du paiement accompagne la commande jusqu'au gabarit.
  assert.match(notices, /paid: paid \? 1 : 0/);
});

test('le moyen de paiement est traduit avant d’entrer dans un e-mail', () => {
  assert.match(notices, /humanPaymentMethod\(order\.paymentMethod, provider\)/);
  assert.doesNotMatch(
    notices,
    /order\.paymentMethod \|\| 'Paiement en ligne'/,
    'le jeton machine repart tel quel',
  );
});

test('une seule table de libellés de fournisseurs', () => {
  // La table a quitté `store-payments` (qui traîne la base) pour un module pur.
  const labels = read('src/lib/payment-labels.ts');
  assert.match(labels, /export const PAYMENT_PROVIDER_LABELS/);
  assert.match(read('src/lib/store-payments.ts'), /STORE_PAYMENT_LABELS: Record<StorePaymentProvider, string> =\s*\n?\s*PAYMENT_PROVIDER_LABELS/);
});
