import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  DIGITAL_KINDS,
  DIGITAL_SELLER,
  digitalSellerCopy,
} from '../../src/lib/digital-cta.ts';

/**
 * Lot P6 : le vendeur aussi.
 *
 * Le vocabulaire de l'acheteur était propre ; côté vendeur, le service
 * après-vente parlait encore fichier pour tout le monde — « renvoyer le lien »
 * sur une licence, « le fichier a été retiré » sur un rendez-vous. Et les
 * droits réparés à la main naissaient en « fichier », quelle que soit la fiche.
 */

const KINDS = Object.keys(DIGITAL_KINDS);
const read = (path) => readFileSync(path, 'utf8');

function bodyOf(source, startAnchor, endAnchor) {
  const start = source.indexOf(startAnchor);
  assert.notEqual(start, -1, `ancre absente : ${startAnchor}`);
  const end = source.indexOf(endAnchor, start);
  assert.notEqual(end, -1, `fin absente : ${endAnchor}`);
  return source.slice(start, end);
}

test('chaque nature donne ses mots au vendeur', () => {
  for (const kind of KINDS) {
    const copy = digitalSellerCopy(kind);
    assert.ok(copy, `${kind} : aucune phrase vendeur`);
    for (const field of ['resendCta', 'resent', 'missing', 'addAction']) {
      assert.ok(copy[field]?.trim(), `${kind} : ${field} vide`);
    }
    assert.equal(/[{}]/.test(Object.values(copy).join(' ')), false, `${kind} : gabarit oublié`);
  }
  /* Une vieille valeur en base (`community`, `event`, `session`) retombe juste. */
  assert.equal(digitalSellerCopy('session').resendCta, DIGITAL_SELLER.access.resendCta);
  assert.equal(digitalSellerCopy(undefined).resendCta, DIGITAL_SELLER.file.resendCta);
});

test('le vendeur ne cherche pas un fichier là où il n’y en a pas', () => {
  for (const kind of KINDS) {
    if (kind === 'file' || kind === 'preorder') continue;
    const { missing, addAction } = digitalSellerCopy(kind);
    assert.equal(
      /fichier|télécharg|download/i.test(`${missing} ${addAction}`),
      false,
      `${kind} : le vendeur est envoyé chercher un fichier`,
    );
  }
  assert.match(digitalSellerCopy('license').missing, /clé/);
  assert.match(digitalSellerCopy('access').missing, /lien/);
  assert.match(digitalSellerCopy('preorder').missing, /fichier/);
});

test('ce qu’on renvoie porte le nom de ce qui a été vendu', () => {
  assert.equal(digitalSellerCopy('file').resendCta, 'Renvoyer le lien');
  assert.equal(digitalSellerCopy('access').resendCta, "Renvoyer l'accès");
  assert.equal(digitalSellerCopy('booking').resendCta, 'Renvoyer le rendez-vous');
  assert.equal(digitalSellerCopy('license').resendCta, 'Renvoyer la clé');
  assert.match(digitalSellerCopy('license').resent, /Clé/);
});

test('les actions vendeur lisent la nature, jamais un mot en dur', () => {
  const source = read('src/app/actions/digital.ts');

  /* Le renvoi d'accès : la nature vient du droit, pas du propos. */
  const resend = bodyOf(source, 'export async function resendDigitalAccessAction', 'export async function setDigitalAccessRevokedAction');
  assert.match(resend, /digitalSellerCopy\(access\.kind\)/, 'renvoi : nature ignorée');
  assert.equal(/téléchargement actif/.test(resend), false, 'renvoi : « accès de téléchargement »');
  assert.equal(/ajoutez-le de nouveau avant d'envoyer le lien/.test(resend), false, 'renvoi : message figé');

  /* Le quota accordé parle le compteur de la nature. */
  const quota = bodyOf(source, 'export async function grantDigitalDownloadsAction', 'export async function grantMissingDigitalAccessAction');
  assert.match(quota, /digitalUsageLabel\(access\.kind/, 'quota : compteur figé');
  assert.equal(/téléchargements illimités/.test(quota), false, 'quota : « fichier » en dur');

  /* Les droits réparés recopient la nature de la fiche. */
  const repair = bodyOf(source, 'export async function grantMissingDigitalAccessAction', 'export type BuyerFile');
  assert.match(repair, /kind: products\.digitalKind/, 'réparation : nature non lue');
  assert.match(repair, /kind,$/m, 'réparation : nature non écrite');
  assert.match(repair, /'preorder' \|\| kind === 'license' \? 'pending' : 'active'/, 'réparation : un droit non servi naîtrait actif');
  assert.match(repair, /kind === 'file' \|\| kind === 'preorder' \? expiry/, 'réparation : date de retrait donnée à un accès');
});

test('le tiroir commande nomme ce qu’il renvoie', () => {
  const view = read('src/views/OrdersView.tsx');
  assert.match(view, /digitalSellerCopy\(accessOf\(selectedOrder\)\[0\]\.kind\)\.resendCta/);
  assert.equal(/Renvoyer le lien\s*<\/button>/.test(view), false, 'bouton encore figé');
});
