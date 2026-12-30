import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  DIGITAL_DELIVERS_FILE,
  DIGITAL_EXPIRED_ACTION,
  DIGITAL_EXPIRED_LABEL,
  DIGITAL_KINDS,
  DIGITAL_MISSING_DELIVERY,
  DIGITAL_MISSING_DELIVERY_ACTION,
  DIGITAL_MISSING_NOUN,
  DIGITAL_NOT_CREATED,
  DIGITAL_NOT_CREATED_ACTION,
  normalizeDigitalKind,
} from '../../src/lib/digital-cta.ts';

/**
 * Lot P2 : les alertes du vendeur parlaient « fichier » à tout le monde.
 * Ces tests figent le vocabulaire et empêchent les requêtes de crier au
 * fichier manquant sur une offre qui n'en a jamais eu.
 */

const read = (path) => readFileSync(path, 'utf8');
const KINDS = Object.keys(DIGITAL_KINDS);

test('chaque nature a son vocabulaire d’alerte', () => {
  for (const kind of KINDS) {
    assert.ok(DIGITAL_MISSING_NOUN[kind], `${kind} sans objet manquant`);
    assert.ok(DIGITAL_NOT_CREATED[kind], `${kind} sans objet non créé`);
    assert.ok(DIGITAL_EXPIRED_LABEL[kind], `${kind} sans libellé d’échéance`);
    assert.ok(DIGITAL_MISSING_DELIVERY[kind]?.title, `${kind} sans titre de fiche incomplète`);
    assert.ok(DIGITAL_MISSING_DELIVERY[kind]?.detail, `${kind} sans raison de fiche incomplète`);
    assert.ok(DIGITAL_NOT_CREATED_ACTION[kind], `${kind} sans action « rien créé »`);
    assert.ok(DIGITAL_EXPIRED_ACTION[kind], `${kind} sans action « échéance »`);
    assert.ok(DIGITAL_MISSING_DELIVERY_ACTION[kind], `${kind} sans action « compléter »`);
  }
});

test('seules les natures fichier parlent de fichier ou de téléchargement', () => {
  for (const kind of KINDS) {
    if (DIGITAL_DELIVERS_FILE.includes(kind)) continue;
    const text = [
      DIGITAL_MISSING_NOUN[kind],
      DIGITAL_NOT_CREATED[kind],
      DIGITAL_EXPIRED_LABEL[kind],
      DIGITAL_MISSING_DELIVERY[kind].title,
      DIGITAL_MISSING_DELIVERY[kind].detail,
      DIGITAL_MISSING_DELIVERY_ACTION[kind],
    ].join(' ');
    assert.equal(
      /fichier|télécharg/i.test(text),
      false,
      `${kind} parle encore de fichier : ${text}`,
    );
  }
  assert.equal(DIGITAL_MISSING_DELIVERY.file.title, 'fiche en ligne sans fichier');
  assert.equal(DIGITAL_MISSING_DELIVERY.license.title, 'plus aucune clé en stock');
  assert.equal(DIGITAL_MISSING_DELIVERY.access.title, 'accès en ligne sans lien');
});

test('une échéance dépassée se nomme selon la nature', () => {
  assert.equal(DIGITAL_EXPIRED_LABEL.file, 'lien de téléchargement expiré');
  assert.equal(DIGITAL_EXPIRED_LABEL.access, 'durée d’accès terminée');
  assert.equal(DIGITAL_EXPIRED_LABEL.booking, 'créneau passé');
  assert.equal(DIGITAL_EXPIRED_ACTION.booking, 'Ouvrir', 'un créneau passé ne se prolonge pas');
  assert.equal(DIGITAL_EXPIRED_ACTION.access, 'Prolonger 30 j');
  assert.equal(DIGITAL_EXPIRED_ACTION.file, 'Retrait + 30 j');
});

test('les anciennes natures sont repliées avant de choisir un libellé', () => {
  for (const alias of ['community', 'event', 'session']) {
    const kind = normalizeDigitalKind(alias);
    assert.equal(kind, 'access');
    assert.equal(DIGITAL_EXPIRED_LABEL[kind], DIGITAL_EXPIRED_LABEL.access);
  }
});

test('les requêtes d’alerte suivent la nature', () => {
  const source = read('src/lib/digital-delivery.ts');

  // Le quota n'existe que pour ce qui se retire.
  assert.match(
    source,
    /COALESCE\(\$\{digitalEntitlements\.kind\}, 'file'\) IN \('file', 'preorder'\)/,
    'le quota s’applique encore à toutes les natures',
  );
  // L'échéance d'un accès n'est pas `expires_at`.
  assert.match(source, /digitalEntitlements\.accessUntil} < NOW\(\)/, 'la durée d’accès n’est pas surveillée');
  assert.match(source, /digitalBookings\.startsAt} < NOW\(\)/, 'le créneau passé n’est pas surveillé');
  // Une fiche « incomplète » dépend de ce qu'elle vend.
  assert.match(source, /digital_license_keys k/, 'le stock de clés n’est pas vérifié');
  assert.match(source, /jsonb_array_length\(\$\{products\.digitalLinks\}\)/, 'les liens livrés ne sont pas vérifiés');
  // Plus aucun titre figé.
  assert.equal(/'Fichier'/.test(source), false, 'un nom de produit par défaut reste « Fichier »');
  assert.equal(
    /aucun lien de téléchargement'/.test(source),
    false,
    'un titre d’alerte est resté en dur',
  );
});

test('le tableau de bord utilise le libellé porté par l’alerte', () => {
  const source = read('src/views/DashboardView.tsx');
  assert.match(source, /alert\.actionLabel \|\| ALERT_ACTION_LABEL\[alert\.action\]/);
  assert.match(source, /'missing-delivery': FileText/, 'icône manquante pour la nouvelle alerte');
  assert.equal(/missing-file/.test(source), false, 'l’ancienne catégorie subsiste');
  assert.match(source, /Envoi reçu, jamais ouvert après 48 h/);
});

test('l’export CSV nomme la nature et la bonne échéance', () => {
  const source = read('src/app/actions/export.ts');
  assert.match(source, /DIGITAL_KINDS\[kind\]\.label/, 'la nature n’est pas exportée');
  assert.match(source, /'Nature'/, 'colonne Nature absente');
  assert.match(source, /'Clé délivrée'/, 'la clé réellement attribuée n’est pas exportée');
  assert.match(source, /'Échéance'/, 'colonne Échéance absente');
  assert.match(source, /digitalBookings, eq\(digitalBookings\.id/, 'le créneau n’est pas joint');
  assert.match(source, /kind === 'booking'\) return row\.bookingStartsAt/, 'le créneau n’est pas l’échéance');
  /*
   * « Jamais téléchargé » ne concerne qu'un fichier : un accès se juge sur ses
   * ouvertures (le compteur de retraits ne bouge jamais pour lui), un fichier
   * sur ses retraits (le quota le prouve).
   */
  assert.match(source, /return Number\(row\.downloadCount\) > 0 \? 'Téléchargé' : 'Jamais téléchargé'/);
  assert.match(source, /opened\.opens > 0 \|\| Number\(row\.downloadCount\) > 0 \? 'Ouvert' : 'Jamais ouvert'/);
});
