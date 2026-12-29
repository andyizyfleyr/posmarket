import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * Le formulaire produit ne suggère plus rien.
 *
 * `/inventory/new?type=store` affiche trois étapes de champs métier ; les
 * exemples écrits en filigrane (« Ex : T-shirt Oversize Bio… ») sont retirés.
 * Le champ de recherche de la liste, lui, garde le sien : il n'appartient pas
 * au formulaire.
 */

const source = readFileSync('src/views/InventoryView.tsx', 'utf8');

/** La zone du formulaire, bornée par ses deux repères d'étapes. */
function formArea() {
  const start = source.indexOf('STEP 1: IDENTITÉ & MÉDIAS');
  const end = source.indexOf('STEP 3: VARIANTES');
  assert.notEqual(start, -1, 'repère de l’étape 1 absent');
  assert.notEqual(end, -1, 'repère de l’étape 3 absent');
  return source.slice(start, end);
}

test('aucun champ du formulaire ne porte de placeholder', () => {
  const area = formArea();
  const leftovers = [...area.matchAll(/placeholder\s*=/g)].map((m) => m[0]);
  assert.deepEqual(leftovers, [], `${leftovers.length} placeholder(s) restants`);
  assert.equal(/placeholder:text-/.test(area), false, 'classes de placeholder encore présentes');
});

test('la recherche de la liste garde la sienne', () => {
  assert.match(source, /placeholder=\{catalogue\.searchPlaceholder\}/);
});

test('les champs restent utilisables : label, nom accessible ou repère', () => {
  const area = formArea();
  /*
   * Retirer un filigrane ne doit pas retirer le nom du champ : un écran lu au
   * lecteur d'écran doit encore dire ce qu'il demande. On vérifie donc que la
   * zone garde ses libellés de champ.
   */
  const labels = (area.match(/<label/g) || []).length;
  assert.ok(labels >= 10, `seulement ${labels} libellés dans le formulaire`);
  assert.equal(/<input[^>]*required/.test(area), true, 'le champ requis a perdu son marqueur');
});
