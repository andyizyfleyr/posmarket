import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  DIGITAL_END,
  DIGITAL_KINDS,
  digitalEndCopy,
  digitalMailCopy,
} from '../../src/lib/digital-cta.ts';

/**
 * Lot P4 : ce qui part chez l'acheteur après l'achat. Le bouton du reçu, le
 * push de confirmation et le rappel de fin d'accès parlaient encore fichier à
 * un acheteur de rendez-vous, de licence ou de location.
 */

const read = (path) => readFileSync(path, 'utf8');
const KINDS = Object.keys(DIGITAL_KINDS);

test('chaque nature a sa phrase de fin de droit', () => {
  for (const kind of KINDS) {
    assert.ok(DIGITAL_END[kind]?.subject.includes('{produit}'), `${kind} sans objet d’e-mail`);
    assert.ok(DIGITAL_END[kind]?.holder, `${kind} sans début de phrase`);
    assert.ok(DIGITAL_END[kind]?.cta, `${kind} sans bouton`);
    assert.ok(DIGITAL_END[kind]?.stop, `${kind} sans sujet de fin`);
    const filled = digitalEndCopy(kind, 'Pack Studio');
    assert.equal(filled.subject.includes('{produit}'), false, `${kind} : gabarit non remplacé`);
    assert.ok(filled.subject.includes('Pack Studio'), `${kind} : produit absent`);
  }
});

test('un rappel de fin ne dit « fichier » qu’à un fichier', () => {
  for (const kind of KINDS) {
    if (kind === 'file') continue;
    const text = [
      DIGITAL_END[kind].subject,
      DIGITAL_END[kind].holder,
      DIGITAL_END[kind].cta,
      DIGITAL_END[kind].stop,
    ].join(' ');
    assert.equal(/fichier|télécharg/i.test(text), false, `${kind} parle encore de fichier : ${text}`);
  }
  assert.match(digitalEndCopy('access', 'Pack').subject, /Votre accès à/);
  assert.match(digitalEndCopy('rental', 'Pack').subject, /Votre location de/);
  assert.equal(digitalEndCopy('', '').subject.includes('votre achat'), true, 'produit vide mal géré');
});

test('le rappel de renouvellement suit la nature et la durée', () => {
  const source = read('src/lib/digital-fulfilment.ts');
  assert.match(source, /digitalEndCopy\(row\.kind, row\.productName/);
  assert.match(source, /kind: digitalEntitlements\.kind/, 'la nature n’est pas lue');
  assert.match(source, /orderedAt: orders\.date/, 'la date d’achat n’est pas lue');
  // Un rappel ne part pas avant la moitié de la durée vendue.
  assert.match(source, /Math\.min\(7 \* 86_400_000, total \/ 2\)/, 'fenêtre de rappel figée à 7 jours');
  assert.match(source, /if \(remaining > window\) continue/, 'le rappel trop tôt n’est pas écarté');
  // Un échec d'envoi ne doit pas marquer le droit comme rappelé.
  assert.match(source, /if \(result\?\.error\) continue/);
});

test('le bouton du reçu suit la nature', () => {
  const source = read('src/lib/email.ts');
  assert.match(source, /downloadLabel\?: string;/, 'interface sans libellé de bouton');
  assert.match(source, /it\.downloadLabel \|\| 'Télécharger'/, 'le HTML garde « Télécharger »');
  assert.match(source, /DIGITAL_KINDS\[normalizeDigitalKind\(downloads\.get\(r\.productId\)!\.kind\)\]\.ownedVerb/);
  assert.match(source, /kind: digitalEntitlements\.kind/, 'la nature n’est pas jointe aux droits');
  // Plus aucun bouton figé.
  assert.equal(
    /line-height:1\.4;">Télécharger<\/a>/.test(source),
    false,
    'un bouton « Télécharger » reste en dur',
  );
});

test('le push de confirmation ne promet plus un fichier', () => {
  const source = read('src/lib/push-templates.ts');
  assert.equal(/Vos fichiers s'ouvrent au paiement/.test(source), false, 'texte figé');
  assert.equal(/Le fichier se débloque au paiement/.test(source), false, 'phrase vendeur figée');
  assert.match(source, /Votre achat s’ouvre au paiement/);
  assert.match(source, /Le contenu se débloque au paiement/);
});

test('les e-mails d’achat restent alignés sur la nature', () => {
  for (const kind of KINDS) {
    const mail = digitalMailCopy(kind);
    if (kind === 'file') continue;
    assert.equal(
      /fichiers?\b|télécharg/i.test(`${mail.title} ${mail.intro}`),
      false,
      `${kind} : e-mail d’achat incohérent`,
    );
  }
});
