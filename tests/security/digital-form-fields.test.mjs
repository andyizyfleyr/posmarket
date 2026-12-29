import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  DIGITAL_KINDS,
  digitalDelivery,
  digitalDeliveryPending,
  digitalDeliveryTakesFile,
  digitalDeliveryTakesLink,
  normalizeDigitalKind,
} from '../../src/lib/digital-cta.ts';

/**
 * Lot P3 : la fiche produit et le formulaire vendeur devaient dire la même
 * chose. Ces tests figent le vocabulaire de l'étape 3 et la règle de
 * livraison, qui était recopiée à la main dans trois écrans.
 */

const read = (path) => readFileSync(path, 'utf8');
const KINDS = Object.keys(DIGITAL_KINDS);

test('chaque nature a ses textes d’étape 3', () => {
  for (const kind of KINDS) {
    const meta = DIGITAL_KINDS[kind];
    for (const field of ['stepTitle', 'stepHint', 'stepDetail', 'optionsTitle']) {
      assert.ok(meta[field] && meta[field].length > 0, `${kind} sans ${field}`);
    }
    assert.ok(meta.stepDetail.length <= 16, `${kind} : libellé d’étape trop long`);
    assert.ok(meta.reassurance.length > 0, `${kind} sans réassurance`);
  }
  // Un fichier est la seule nature qui parle de fichier dans son étape.
  for (const kind of KINDS) {
    if (kind === 'file') continue;
    const text = [DIGITAL_KINDS[kind].stepTitle, DIGITAL_KINDS[kind].stepHint].join(' ');
    assert.equal(/fichier/i.test(text), false, `${kind} parle de fichier à l’étape 3`);
  }
});

test('le formulaire vendeur ne garde plus de table locale', () => {
  const source = read('src/views/InventoryView.tsx');
  assert.match(source, /DIGITAL_KINDS\[normalizeDigitalKind\(kind\)\]\.stepTitle/);
  assert.match(source, /DIGITAL_KINDS\[normalizeDigitalKind\(kind\)\]\.stepHint/);
  assert.match(source, /DIGITAL_KINDS\[normalizeDigitalKind\(kind\)\]\.stepDetail/);
  assert.equal(/function digitalPromiseLabel/.test(source), false, 'promesse locale revenue');
  assert.equal(/function digitalKindDeliversFile/.test(source), false, 'doublon de digitalDeliveryTakesFile');
  assert.match(source, /DIGITAL_KINDS\[normalizeDigitalKind\(formData\.digitalKind\)\]\.reassurance/);
});

test('le bloc d’options de la nature vient de la table', () => {
  const source = read('src/components/inventory/DigitalOfferEditor.tsx');
  assert.match(source, /DIGITAL_KINDS\[kind\]\.optionsTitle/);
  assert.equal(/kind === 'access'\s*\?\s*'Options de l’accès'/.test(source), false, 'titre en dur');
});

test('la règle « il manque de quoi livrer » est unique', () => {
  // Fichier : un dépôt est obligatoire, un lien ne le remplace pas.
  assert.equal(digitalDeliveryPending('file', { file: false, links: true }), true);
  assert.equal(digitalDeliveryPending('file', { file: true, links: false }), false);
  // Accès : un lien est obligatoire, un fichier ne le remplace pas.
  assert.equal(digitalDeliveryPending('access', { file: true, links: false }), true);
  assert.equal(digitalDeliveryPending('access', { file: false, links: true }), false);
  // Location, précommande : l'un ou l'autre suffit.
  assert.equal(digitalDeliveryPending('rental', { file: false, links: true }), false);
  assert.equal(digitalDeliveryPending('preorder', { file: true, links: false }), false);
  assert.equal(digitalDeliveryPending('rental', { file: false, links: false }), true);
  // Rendez-vous et licence : rien à préparer.
  assert.equal(digitalDeliveryPending('booking', { file: false, links: false }), false);
  assert.equal(digitalDeliveryPending('license', { file: false, links: false }), false);
  // Anciennes natures repliées.
  assert.equal(normalizeDigitalKind('community'), 'access');
  assert.equal(digitalDelivery('event')[0], 'link');
});

test('un accès sans lien n’est plus achetable', () => {
  const fiche = read('src/views/storefront/ProductDetailsView.tsx');
  assert.match(fiche, /digitalDeliveryPending\(digitalKind, \{/);
  assert.equal(
    /const deliversFile =\s*digitalKind === "file"/.test(fiche),
    false,
    'la liste de natures recopiée est revenue',
  );

  const boutique = read('src/views/StorefrontView.tsx');
  assert.match(boutique, /digitalDeliveryPending\(kind, \{/);
  assert.equal(
    /if \(kind === 'access' \|\| kind === 'rental' \|\| kind === 'preorder'\)/.test(boutique),
    false,
    'la règle recopiée est revenue',
  );
});

test('les natures à fichier passent par la même décision', () => {
  for (const kind of KINDS) {
    assert.equal(
      digitalDeliveryTakesFile(kind),
      digitalDelivery(kind).includes('file'),
      `${kind} : divergence fichier`,
    );
    assert.equal(
      digitalDeliveryTakesLink(kind),
      digitalDelivery(kind).includes('link'),
      `${kind} : divergence lien`,
    );
  }
  assert.equal(digitalDeliveryTakesFile('access'), false);
  assert.equal(digitalDeliveryTakesLink('access'), true);
});

test('dupliquer une offre garde toute sa configuration', () => {
  const source = read('src/app/actions/inventory.ts');
  const start = source.indexOf('export async function duplicateProductAction');
  assert.ok(start > 0, 'action de duplication introuvable');
  const body = source.slice(start, source.indexOf('export async function', start + 10));

  assert.match(body, /const \{ id: _id, createdAt: _createdAt[^}]*\} = source;/);
  assert.match(body, /\.\.\.rest,/, 'la copie n’hérite pas de la source');
  assert.match(body, /isOnline: false/, 'une copie ne doit pas se publier seule');
  // Aucun champ numérique n'est réécrit à la main dans la copie.
  for (const field of ['digitalKind:', 'digitalLinks:', 'digitalCta:', 'digitalQuestions:', 'digitalFileKey:']) {
    assert.equal(body.includes(field), false, `la copie réécrit ${field}`);
  }
});
