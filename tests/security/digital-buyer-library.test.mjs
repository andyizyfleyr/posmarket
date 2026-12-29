import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  DIGITAL_DEADLINE_REACHED,
  DIGITAL_KINDS,
  digitalDeadlineLabel,
  digitalUsageSummary,
} from '../../src/lib/digital-cta.ts';

/**
 * Lot P7 : la bibliothèque de l'acheteur.
 *
 * Dernière surface qui parlait fichier à tout le monde : l'onglet « Mes
 * achats ». Le titre était déjà neutre, mais le résumé additionnait des
 * retraits et des consultations sous le mot « téléchargements », et l'échéance
 * d'une licence s'annonçait comme celle d'un lien.
 */

const KINDS = Object.keys(DIGITAL_KINDS);
const read = (path) => readFileSync(path, 'utf8');

test('le total garde le compteur de chaque famille', () => {
  const summary = digitalUsageSummary([
    { kind: 'file', count: 3 },
    { kind: 'preorder', count: 1 },
    { kind: 'access', count: 2 },
    { kind: 'booking', count: 1 },
    { kind: 'license', count: 4 },
  ]);
  assert.equal(summary, '4 téléchargements · 3 ouvertures · 4 consultations');
});

test('une seule famille ne montre que son mot', () => {
  assert.equal(digitalUsageSummary([{ kind: 'license', count: 2 }]), '2 consultations');
  assert.equal(digitalUsageSummary([{ kind: 'rental', count: 1 }]), '1 ouverture');
  assert.equal(digitalUsageSummary([{ kind: 'file', count: 12 }]), '12 téléchargements');
});

test('rien à compter ne produit aucune phrase', () => {
  assert.equal(digitalUsageSummary([]), '');
  assert.equal(digitalUsageSummary([{ kind: 'file', count: 0 }]), '');
  /* Une vieille valeur en base retombe sur le mot des accès. */
  assert.equal(digitalUsageSummary([{ kind: 'community', count: 2 }]), '2 ouvertures');
});

test('l’échéance atteinte porte le nom de ce qui s’est arrêté', () => {
  for (const kind of KINDS) {
    const label = DIGITAL_DEADLINE_REACHED[kind];
    assert.ok(label?.trim(), `${kind} : échéance sans mot`);
    if (kind !== 'file' && kind !== 'preorder') {
      assert.equal(
        /fichier|télécharg|download/i.test(label),
        false,
        `${kind} : « ${label} » parle de fichier`,
      );
    }
  }
  assert.equal(DIGITAL_DEADLINE_REACHED.license, 'Licence expirée');
  assert.equal(DIGITAL_DEADLINE_REACHED.rental, 'Location terminée');
  assert.equal(DIGITAL_DEADLINE_REACHED.booking, 'Créneau passé');
});

test('la date qui ferme le droit s’annonce par nature', () => {
  assert.equal(digitalDeadlineLabel('file'), 'lien valable jusqu’au');
  assert.equal(digitalDeadlineLabel('preorder'), 'retrait possible jusqu’au');
  assert.equal(digitalDeadlineLabel('license'), 'licence valable jusqu’au');
  for (const kind of ['access', 'rental', 'booking']) {
    assert.equal(
      /fichier|télécharg/i.test(digitalDeadlineLabel(kind)),
      false,
      `${kind} : date annoncée comme un fichier`,
    );
  }
});

test('la bibliothèque lit ces tables, elle ne les recopie pas', () => {
  const tab = read('src/components/buyer/FilesTab.tsx');
  assert.match(tab, /digitalUsageSummary\(/, 'résumé : compteur recopié');
  assert.match(tab, /digitalDeadlineLabel\(/, 'échéance : mot recopié');
  assert.match(tab, /DIGITAL_DEADLINE_REACHED\[file\.kind\]/, 'état : échéance recopiée');
  assert.equal(
    /téléchargement\$\{/.test(tab),
    false,
    'le résumé se construit encore son propre mot',
  );
  assert.equal(
    /'lien valable jusqu’au'/.test(tab),
    false,
    'l’échéance est encore écrite en dur',
  );
});

test('le tiroir commande et la bibliothèque disent le même mot', () => {
  const orders = read('src/views/OrdersView.tsx');
  assert.match(orders, /DIGITAL_DEADLINE_REACHED\[kind\]/);
  assert.equal(/Échéance dépassée/.test(orders), false, 'deuxième vocabulaire d’échéance');
});

test('l’erreur de chargement vaut pour les six natures', () => {
  const source = read('src/app/actions/digital.ts');
  const load = source.slice(
    source.indexOf('export async function loadMyFilesAction'),
    source.indexOf('Les fichiers numériques que CE visiteur a déjà payés'),
  );
  assert.equal(/Vos fichiers sont/.test(load), false, 'erreur écrite pour un fichier');
  assert.match(load, /Vos achats sont momentanément indisponibles/);
});
