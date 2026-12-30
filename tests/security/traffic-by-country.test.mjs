import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { countryName, normalizeCountryCode } from '../../src/lib/country-flags.ts';
import { summarizeTraffic } from '../../src/lib/traffic-summary.ts';

/**
 * « D'où viennent vos clients » : visites et achats par pays.
 *
 * Le pays est lu sur l'en-tête du proxy (`x-vercel-ip-country`), enregistré au
 * moment de la visite d'une boutique et de la commande, puis agrégé par jour et
 * par pays. Ces tests couvrent les deux bouts : la lecture tolérante des codes,
 * le résumé affiché, et la requête réellement exécutée.
 */

const read = (file) => readFileSync(path.join(process.cwd(), file), 'utf8');

test('un pays porte toujours un nom lisible et un vrai drapeau', () => {
  assert.equal(countryName('BJ'), 'Bénin');
  assert.equal(countryName('ci'), "Côte d'Ivoire");
  // Hors catalogue : nom français via Intl.
  assert.equal(countryName('FR'), 'France');
  // Un code absent ou réservé ne s'affiche jamais comme un pays.
  assert.equal(normalizeCountryCode('XX'), null);
  assert.equal(normalizeCountryCode(''), null);
  assert.equal(normalizeCountryCode('Benin'), null);
  assert.equal(countryName(null), 'Pays non identifié');

  /*
   * L'emoji drapeau ne s'affiche pas sur Windows (deux lettres « BJ » à la
   * place du drapeau) : le drapeau doit être une image SVG.
   */
  const flag = read('src/components/CountryFlag.tsx');
  assert.match(flag, /className=\{`fi fi-\$\{iso\.toLowerCase\(\)\}/, 'le drapeau n’est pas une image');
  assert.doesNotMatch(flag, /0x1f1e6|fromCodePoint/, 'retour à l’emoji drapeau');
  const css = read('src/app/globals.css');
  assert.match(css, /flag-icons\/css\/flag-icons\.min\.css/);
  // Le panneau et les sélecteurs de pays utilisent bien ce composant.
  for (const file of ['src/views/DashboardView.tsx', 'src/components/CountrySelect.tsx', 'src/components/PhoneInput.tsx']) {
    assert.match(read(file), /<CountryFlag /, `${file} n’utilise pas le drapeau image`);
  }
});

test('le résumé additionne les jours de la période, pays par pays', () => {
  const rows = [
    { country: 'BJ', day: '2026-12-01', visits: 4, orders: 1 },
    { country: 'BJ', day: '2026-12-02', visits: 3, orders: 2 },
    { country: 'CI', day: '2026-12-02', visits: 5, orders: 0 },
    { country: 'SN', day: '2026-11-20', visits: 9, orders: 9 }, // hors période
    { country: null, day: '2026-12-01', visits: 7, orders: 0 }, // pays inconnu
  ];
  const summary = summarizeTraffic(rows, '2026-12-01', '2026-12-02');
  assert.deepEqual(summary, [
    { country: 'BJ', visits: 7, orders: 3 },
    { country: 'CI', visits: 5, orders: 0 },
  ]);
  // Le classement suit le volume de visites, pas l'ordre d'arrivée des lignes.
  assert.equal(summary[0].country, 'BJ');
});

test('le résumé fusionne les doublons, trie et reste borné', () => {
  const rows = [
    { country: 'BJ', day: '2026-12-01', visits: 2, orders: 0 },
    { country: 'BJ', day: '2026-12-02', visits: 3, orders: 1 },
    { country: 'CI', day: '2026-12-01', visits: 9, orders: 0 },
    { country: 'FR', day: '2026-12-01', visits: 1, orders: 1 },
    { country: 'SN', day: '2026-12-01', visits: 4, orders: 0 },
  ];
  const all = summarizeTraffic(rows, '2026-12-01', '2026-12-02');
  assert.deepEqual(
    all.map((row) => row.country),
    ['CI', 'BJ', 'SN', 'FR'],
    'le classement suit les visites décroissantes',
  );
  assert.equal(all[1].visits, 5, 'les deux jours du Bénin ne font qu’une ligne');
  assert.equal(all[1].orders, 1);
  // À visites égales, le pays qui a vendu passe devant.
  const tied = summarizeTraffic(
    [
      { country: 'BJ', day: '2026-12-01', visits: 3, orders: 0 },
      { country: 'CI', day: '2026-12-01', visits: 3, orders: 2 },
    ],
    '2026-12-01',
    '2026-12-01',
  );
  assert.equal(tied[0].country, 'CI');
  assert.equal(summarizeTraffic(all.length ? rows : [], '2026-12-01', '2026-12-02', 2).length, 2, 'la limite est ignorée');
  assert.deepEqual(summarizeTraffic([], '2026-12-01', '2026-12-31'), []);
});

test('la visite et la commande sont relevées côté serveur', () => {
  const sqlAction = read('src/app/actions/sql.ts');
  assert.match(sqlAction, /rpc === 'increment_store_views'/, 'la visite de boutique n’est pas relevée');
  // En-tête du proxy ET repli par IP : une seule source ne suffisait pas.
  assert.match(sqlAction, /await detectClientCountry\(\)/);
  assert.match(sqlAction, /await recordStoreVisit\(storeId, code\)/);
  assert.match(read('src/app/actions/checkout.ts'), /await recordStoreOrder\(\{/, 'la commande ne relève pas son pays');
  // Une fiche produit ouverte directement compte comme une visite de boutique.
  assert.match(read('src/views/StorefrontView.tsx'), /trackOnceForSession\(VIEWED_STORES_KEY, productStoreId\)/);
});

test('un achat ne peut jamais s’afficher sans visite', () => {
  // Côté écriture : la commande ajoute la visite manquante.
  const traffic = read('src/lib/traffic.ts');
  assert.match(traffic, /kind: 'visit', country \}/, 'la visite d’achat n’est pas ajoutée');
  assert.match(traffic, /Date\.now\(\) - 60 \* 60 \* 1000/);
  // Côté affichage : les visites ne passent jamais sous les achats.
  const summary = summarizeTraffic(
    [
      { country: 'BJ', day: '2026-12-01', visits: 0, orders: 1 },
      { country: 'TG', day: '2026-12-01', visits: 5, orders: 1 },
    ],
    '2026-12-01',
    '2026-12-01',
  );
  assert.deepEqual(summary, [
    { country: 'TG', visits: 5, orders: 1 },
    { country: 'BJ', visits: 1, orders: 1 },
  ]);
});

test('le tableau de bord affiche le pays avec son drapeau, ses visites et ses achats', () => {
  const view = read('src/views/DashboardView.tsx');
  assert.match(view, /D’où viennent vos clients/);
  assert.match(view, /<CountryFlag code=\{row\.country\}/, 'le drapeau n’est pas rendu');
  assert.match(view, /countryName\(row\.country\)/, 'le nom du pays n’est pas rendu');
  assert.match(view, /summarizeTraffic\(trafficByCountry, startDate, endDate/, 'la période n’est pas respectée');
  assert.match(read('src/app/(app)/dashboard/page.tsx'), /loadTrafficByCountry\(storeId\)/);
});

test('la requête d’agrégation s’exécute et ignore le marketing', async () => {
  process.env.DATABASE_URL ||= 'postgresql://user:pass@localhost:5432/db';
  let PGlite;
  try {
    ({ PGlite } = await import('@electric-sql/pglite'));
  } catch {
    return; // dépendance de développement absente
  }
  const { trafficRowsQuery } = await import('../../src/lib/traffic.ts');
  const built = trafficRowsQuery(
    '11111111-1111-1111-1111-111111111111',
    new Date('2026-01-01T00:00:00Z'),
  ).toSQL();

  const db = await PGlite.create();
  try {
    await db.exec(`CREATE TABLE marketing_events (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      store_id uuid NOT NULL, system text NOT NULL, kind text NOT NULL,
      channel text, ref text, amount bigint DEFAULT 0 NOT NULL,
      order_id uuid, recipient text, created_at timestamptz DEFAULT now() NOT NULL)`);
    await db.exec(`INSERT INTO marketing_events (store_id, system, kind, ref, created_at) VALUES
      ('11111111-1111-1111-1111-111111111111','traffic','visit','BJ', now()),
      ('11111111-1111-1111-1111-111111111111','traffic','visit','BJ', now()),
      ('11111111-1111-1111-1111-111111111111','traffic','order','BJ', now()),
      ('11111111-1111-1111-1111-111111111111','traffic','visit','CI', now()),
      ('11111111-1111-1111-1111-111111111111','marketing','visit','BJ', now())`);
    const { rows } = await db.query(built.sql, built.params);
    const cells = rows.map((row) => `${row.ref}:${row.kind}:${row.count}`).sort();
    assert.deepEqual(cells, ['BJ:order:1', 'BJ:visit:2', 'CI:visit:1']);
    // La journée est datée à l'heure de Cotonou, pas en UTC.
    assert.ok(rows.every((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.to_char)));
  } finally {
    await db.close();
  }
});
