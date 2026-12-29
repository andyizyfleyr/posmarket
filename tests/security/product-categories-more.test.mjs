import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import { CATEGORY_MAPPING, MAIN_CATEGORIES } from '../../src/constants.ts';

/**
 * Trente rayons ajoutés à la taxonomie, dans le code ET en base.
 *
 * Le formulaire produit lit ses catégories en base quand la taxonomie live
 * existe (`product_categories`), et retombe sur `CATEGORY_MAPPING` sinon. Les
 * deux sources doivent dire exactement la même chose : un libellé ajouté d'un
 * seul côté serait invisible, ou pire, visible puis effacé au premier
 * enregistrement.
 */

const MIGRATION = 'drizzle/0082_product_categories_more.sql';
const JOURNAL = 'drizzle/meta/_journal.json';

const NEW_PAIRS = [
  ['Flacons & Pots', 'Cosmétique & Emballage'],
  ['Étiquettes & Stickers', 'Cosmétique & Emballage'],
  ['Sacs Kraft & Emballage', 'Cosmétique & Emballage'],
  ['Accessoires Téléphone', 'Électronique & High-Tech'],
  ['Informatique', 'Électronique & High-Tech'],
  ['Énergie & Solaire', 'Électronique & High-Tech'],
  ['Bijoux & Fantaisie', 'Mode & Accessoires'],
  ['Pagnes & Tissus', 'Mode & Accessoires'],
  ['Lunettes', 'Mode & Accessoires'],
  ['Produits Locaux', 'Épicerie & Supermarché'],
  ['Épices & Condiments', 'Épicerie & Supermarché'],
  ['Céréales & Légumineuses', 'Épicerie & Supermarché'],
  ['Huiles & Corps Gras', 'Épicerie & Supermarché'],
  ['Hygiène & Entretien', 'Épicerie & Supermarché'],
  ['Bébé & Couches', 'Épicerie & Supermarché'],
  ['Grillades & Braisés', 'Restauration & Livraison Rapide'],
  ['Poisson & Fruits de Mer', 'Restauration & Livraison Rapide'],
  ['Jus & Cocktails', 'Restauration & Livraison Rapide'],
  ['Pâtisserie', 'Restauration & Livraison Rapide'],
  ['Cuisine & Vaisselle', 'Mobilier & Décoration'],
  ['Linge de Maison', 'Mobilier & Décoration'],
  ['Soins Capillaires', 'Beauté, Santé & Bien-être'],
  ['Parfums', 'Beauté, Santé & Bien-être'],
  ['Compléments Alimentaires', 'Beauté, Santé & Bien-être'],
  ['Pièces Détachées', 'Auto & Moto'],
  ['Lubrifiants & Huiles Moteur', 'Auto & Moto'],
  ['Équipement Sportif', 'Sport & Loisirs'],
  ['Vélos & Trottinettes', 'Sport & Loisirs'],
  ['Peinture & Revêtement', 'Bricolage & Jardin'],
  ['Fournitures Scolaires', 'Livres & Papeterie'],
];

const slugify = (value) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

test('les trente rayons sont dans le code, chacun sous un parent existant', () => {
  assert.equal(NEW_PAIRS.length, 30);
  for (const [sub, main] of NEW_PAIRS) {
    assert.equal(CATEGORY_MAPPING[sub], main, `${sub} absent ou mal rattaché`);
    assert.equal(MAIN_CATEGORIES.includes(main), true, `${main} n’est pas une catégorie parente`);
  }
});

test('aucun doublon de nom ni de slug', () => {
  const names = Object.keys(CATEGORY_MAPPING);
  assert.equal(new Set(names).size, names.length, 'nom dupliqué');
  const slugs = names.map(slugify);
  assert.equal(new Set(slugs).size, slugs.length, 'deux noms donnent le même slug');
});

test('la migration pose exactement les mêmes lignes', () => {
  assert.equal(existsSync(MIGRATION), true, 'migration absente');
  const sql = readFileSync(MIGRATION, 'utf8');
  const rows = [...sql.matchAll(/\(\s*'((?:[^']|'')*)',\s*'([^']*)',\s*(\d+),\s*'((?:[^']|'')*)'\s*\)/g)].map(
    (m) => ({ name: m[1].replace(/''/g, "'"), slug: m[2], position: Number(m[3]), parent: m[4].replace(/''/g, "'") }),
  );
  assert.equal(rows.length, 30, 'la migration ne pose pas trente rayons');
  for (const [sub, main] of NEW_PAIRS) {
    const row = rows.find((entry) => entry.name === sub);
    assert.ok(row, `${sub} absent de la migration`);
    assert.equal(row.parent, main, `${sub} rattaché ailleurs en base`);
    assert.equal(row.slug, slugify(sub), `${sub} : slug différent du code`);
  }
  /* Idempotent : rejouer la migration sur une base à jour ne change rien. */
  assert.match(sql, /ON CONFLICT \(name\) DO NOTHING/);
  assert.match(sql, /JOIN "product_categories" p ON p\.name = v\.parent_name/);
});

test('la migration est journalisée, sinon db:migrate l’ignore', () => {
  const journal = JSON.parse(readFileSync(JOURNAL, 'utf8'));
  const entries = journal.entries.filter((entry) => entry.tag === '0082_product_categories_more');
  assert.equal(entries.length, 1, 'entrée absente ou dupliquée');
  const last = journal.entries[journal.entries.length - 1];
  assert.equal(last.tag, '0082_product_categories_more', 'la migration n’est pas la dernière');
  assert.equal(last.idx, journal.entries.length - 1, 'index incohérent');
});
