import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { DIGITAL_KINDS, digitalMailCopy, digitalSheetCopy } from '../../src/lib/digital-cta.ts';

/**
 * Lot P0 : le vocabulaire devait descendre jusqu'aux données de l'acheteur.
 * Ces tests figent les quatre surfaces qui mentaient encore.
 */

test('l’e-mail d’achat suit la nature, pas le mot « fichier »', () => {
  for (const kind of ['access', 'booking', 'rental', 'license', 'preorder']) {
    const copy = digitalMailCopy(kind);
    const text = `${copy.title} ${copy.intro} ${copy.note}`.toLowerCase();
    assert.equal(
      /fichier|télécharg/.test(text),
      false,
      `${kind} parle encore de fichier : ${text}`,
    );
  }
  assert.equal(digitalMailCopy('file').title, 'Vos fichiers sont prêts');
});

test('le gabarit e-mail ne fige plus son titre', () => {
  const source = readFileSync('src/lib/email.ts', 'utf8');
  assert.match(source, /digitalMailCopy\(d\.digitalKind\)/, 'le gabarit n’utilise pas la nature');
  assert.equal(
    /title: 'Vos fichiers sont prêts',/.test(source),
    false,
    'l’ancien titre figé subsiste',
  );
});

test('la notification d’achat transmet la nature à l’e-mail', () => {
  const source = readFileSync('src/lib/digital-delivery.ts', 'utf8');
  assert.match(source, /digitalKind: soleKind \?\? 'file'/, 'la nature n’est pas transmise');
  assert.match(source, /normalizeDigitalKind\(row\.kind\)/, 'les anciennes natures ne sont pas lues');
  assert.equal(
    /community: \{/.test(source),
    false,
    'une branche « communauté » supprimée est revenue',
  );
});

test('le compte acheteur connaît la nature de chaque achat', () => {
  const action = readFileSync('src/app/actions/digital.ts', 'utf8');
  for (const field of ['kind: DigitalKind', 'accessUntil: string | null', 'licenseKey: string | null', 'bookingStartsAt: string | null']) {
    assert.ok(action.includes(field), `BuyerFile sans ${field}`);
  }
  assert.match(action, /kind: digitalEntitlements\.kind/, 'la requête ne lit pas la nature');

  const tab = readFileSync('src/components/buyer/FilesTab.tsx', 'utf8');
  assert.match(tab, /DIGITAL_KINDS\[file\.kind\]\.label/, 'l’écran n’affiche pas la nature');
  assert.match(tab, /DIGITAL_KINDS\[file\.kind\]|actionOf\(file\.kind\)/, 'le bouton n’est pas tiré de la nature');
  assert.equal(
    /> Télécharger</.test(tab),
    false,
    'le bouton reste « Télécharger » pour toutes les natures',
  );
});

test('le quota du compte suit la surcharge du droit', () => {
  const source = readFileSync('src/app/actions/digital.ts', 'utf8');
  assert.match(source, /overrideMax \?\? row\.productMax/, 'la surcharge du droit est ignorée');
});

test('la page de livraison nomme chaque nature', () => {
  const page = readFileSync('src/app/telechargement/[token]/page.tsx', 'utf8');
  assert.match(page, /function untilLabel/, 'aucun libellé de fin par nature');
  assert.match(page, /Location jusqu’au/, 'la location n’a pas son mot');
  assert.match(page, /info\.total > 0 \? 'Paiement confirmé' : 'Achat confirmé'/, 'offre gratuite annoncée payée');
});

test('l’expiration de lien ne s’applique pas aux accès', () => {
  const source = readFileSync('src/app/actions/checkout.ts', 'utf8');
  assert.match(
    source,
    /line\.digitalKind === 'file' \|\| line\.digitalKind === 'preorder'/,
    'l’expiration s’applique encore à toutes les natures',
  );
});

test('la fiche produit annonce le prix le plus bas des formules', () => {
  const source = readFileSync('src/views/storefront/ProductDetailsView.tsx', 'utf8');
  assert.match(source, /lowestPlanPrice/, 'aucune lecture des formules');
  assert.match(source, /DIGITAL_KINDS\[digitalKind\]\.reassurance/, 'réassurance générique');
  assert.equal(
    /Accès immédiat après paiement/.test(source),
    false,
    'la promesse d’accès immédiat subsiste',
  );
});

test('les copies de la feuille et de l’e-mail restent alignées', () => {
  for (const kind of Object.keys(DIGITAL_KINDS)) {
    assert.ok(digitalSheetCopy(kind).payNote.length > 0, `${kind} sans note de paiement`);
    assert.ok(digitalMailCopy(kind).title.length > 0, `${kind} sans titre`);
  }
});
