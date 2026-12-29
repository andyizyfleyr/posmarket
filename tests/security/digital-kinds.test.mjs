import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  DIGITAL_FIELDS,
  DIGITAL_KINDS,
  DIGITAL_KIND_ORDER,
  ctaLabel,
  digitalFields,
  digitalQuestionsAllowed,
  normalizeDigitalKind,
} from '../../src/lib/digital-cta.ts';
import { sanitizeDigitalAnswers } from '../../src/lib/digital-questions.ts';

/**
 * Le modèle des offres numériques a été refondu : six natures, et une seule
 * table (`DIGITAL_FIELDS`) qui décide de ce que chaque nature affiche. Ces
 * tests figent les règles qui ont mis du temps à être comprises.
 */

test('les anciennes natures sont lues comme des accès', () => {
  assert.equal(normalizeDigitalKind('community'), 'access');
  assert.equal(normalizeDigitalKind('event'), 'access');
  assert.equal(normalizeDigitalKind('session'), 'access');
  assert.equal(normalizeDigitalKind('Access'), 'access');
  assert.equal(normalizeDigitalKind('inconnu'), 'file');
});

test('six natures, pas une de plus', () => {
  assert.deepEqual(DIGITAL_KIND_ORDER, [
    'file',
    'access',
    'booking',
    'preorder',
    'rental',
    'license',
  ]);
  assert.equal(Object.keys(DIGITAL_KINDS).length, 6);
});

test('un accès n’a ni fichier ni conditions de fichier', () => {
  const fields = digitalFields('access');
  assert.ok(fields.includes('links'), 'le lien est le contenu de l’accès');
  assert.equal(fields.includes('file'), false, 'aucun dépôt de fichier sur un accès');
  assert.equal(fields.includes('fileConditions'), false, 'aucune condition de fichier');
  assert.deepEqual(DIGITAL_FIELDS.access, ['links', 'release', 'capacity', 'plans', 'questions']);
});

test('un fichier n’a pas de questions', () => {
  assert.equal(digitalQuestionsAllowed('file'), false);
  assert.equal(digitalQuestionsAllowed('rental'), false);
  assert.equal(digitalQuestionsAllowed('booking'), true);
  assert.equal(digitalQuestionsAllowed('license'), true);
  /* Un accès ne questionne que s'il ouvre une session datée. */
  assert.equal(digitalQuestionsAllowed('access', false), false);
  assert.equal(digitalQuestionsAllowed('access', true), true);
});

test('le verbe « possédé » dépend de la nature', () => {
  const owned = (kind) => ctaLabel({ cta: DIGITAL_KINDS[kind].defaultCta, kind, owned: true });
  assert.equal(owned('file'), 'Télécharger');
  assert.equal(owned('access'), 'Ouvrir mon accès');
  assert.equal(owned('booking'), 'Voir mon rendez-vous');
  assert.equal(owned('license'), 'Voir ma clé');
  assert.notEqual(owned('access'), 'Télécharger');
});

test('une question obligatoire sans réponse est refusée', () => {
  const questions = [{ label: 'Système', required: true }];
  const empty = sanitizeDigitalAnswers([], questions);
  assert.equal(empty.ok, false, 'réponse obligatoire manquante acceptée');

  const filled = sanitizeDigitalAnswers([{ label: 'Système', answer: 'Windows' }], questions);
  assert.equal(filled.ok, true);
  assert.deepEqual(filled.answers, [{ label: 'Système', answer: 'Windows' }]);

  /* Une réponse à une question qui n'existe plus est ignorée. */
  const stray = sanitizeDigitalAnswers([{ label: 'Autre', answer: 'x' }], []);
  assert.equal(stray.answers.length, 0);
});
