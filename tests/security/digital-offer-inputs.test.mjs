import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * Deux refus vus en production, tous deux nés d'un contrôle qui regardait la
 * mauvaise chose.
 */

test('générer des clés prend en compte la nature affichée, pas seulement celle en base', () => {
  const source = readFileSync('src/app/actions/digital.ts', 'utf8');
  assert.match(
    source,
    /draft\?: \{ kind\?: unknown; maxActivations\?: unknown \}/,
    'la nature du formulaire n’est pas transmise',
  );
  assert.match(source, /draftKind !== 'license'/, 'nature brouillon non vérifiée');
  assert.match(
    source,
    /\.set\(\{ digitalKind: 'license', digitalMaxActivations: draftMax \}\)/,
    'la nature n’est pas enregistrée avant de tirer le stock',
  );

  const view = readFileSync('src/views/InventoryView.tsx', 'utf8');
  assert.match(view, /kind: formData\.digitalKind/, 'le formulaire n’envoie pas sa nature');
});

test('un lien refusé est nommé, et un doublon n’est pas appelé « adresse invalide »', () => {
  const source = readFileSync('src/views/InventoryView.tsx', 'utf8');
  assert.match(source, /normalizeDigitalLinkUrl/, 'le lien n’est pas validé à l’unité');
  assert.match(source, /Le lien \$\{index \+ 1\} n’est pas une adresse http ou https valide/);
  assert.match(source, /reprend la même adresse que le lien/, 'doublon non distingué');
  assert.equal(
    /Un des liens saisis n’est pas une adresse valide/.test(source),
    false,
    'l’ancien message collectif subsiste',
  );
});
