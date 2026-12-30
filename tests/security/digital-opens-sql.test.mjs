import test from 'node:test';
import assert from 'node:assert/strict';

import { OPEN_INCREMENT_SQL, readDigitalOpenStats } from '../../src/lib/digital-opens.ts';

/**
 * La phrase d'incrément, rejouée dans un PostgreSQL jetable (PGlite).
 *
 * Les autres tests de ce dossier lisent le code ; celui-ci exécute la requête.
 * C'est la seule façon d'attraper une faute de cast, une clé mal orthographiée
 * ou un `context` NULL — trois erreurs qui ne se voient qu'à l'exécution, et
 * toujours au moment où un acheteur ouvre son achat.
 */

async function withTable(run) {
  let PGlite;
  try {
    ({ PGlite } = await import('@electric-sql/pglite'));
  } catch {
    // Dépendance de développement absente : on ne fait pas échouer la suite.
    return;
  }
  const db = await PGlite.create();
  await db.exec('CREATE TABLE digital_entitlements (id uuid PRIMARY KEY, "context" jsonb)');
  try {
    await run(db);
  } finally {
    await db.close();
  }
}

const bump = (db, id) =>
  db.query(`UPDATE digital_entitlements SET "context" = ${OPEN_INCREMENT_SQL} WHERE id = $1`, [id]);

test('une ouverture incrémente le compteur sans perdre le contexte de la vente', async () => {
  await withTable(async (db) => {
    await db.exec(`INSERT INTO digital_entitlements (id, "context") VALUES
      ('11111111-1111-1111-1111-111111111111', '{"variant":"30 j","rentalStartAt":"2026-12-01"}'::jsonb)`);
    const id = '11111111-1111-1111-1111-111111111111';

    await bump(db, id);
    await bump(db, id);

    const { rows } = await db.query('SELECT "context" FROM digital_entitlements WHERE id = $1', [id]);
    const stats = readDigitalOpenStats(rows[0].context);
    assert.equal(stats.opens, 2, 'deux ouvertures ne font pas deux lignes');
    assert.ok(stats.lastOpenAt instanceof Date && !Number.isNaN(stats.lastOpenAt.getTime()));
    // Le contexte de la vente survit à l'écriture du compteur.
    assert.equal(rows[0].context.variant, '30 j');
    assert.equal(rows[0].context.rentalStartAt, '2026-12-01');
  });
});

test('un contexte NULL ou abîmé ne fait pas échouer l’ouverture', async () => {
  await withTable(async (db) => {
    await db.exec(`INSERT INTO digital_entitlements (id, "context") VALUES
      ('22222222-2222-2222-2222-222222222222', NULL),
      ('33333333-3333-3333-3333-333333333333', '{"opens":"beaucoup"}'::jsonb)`);

    await bump(db, '22222222-2222-2222-2222-222222222222');
    await bump(db, '33333333-3333-3333-3333-333333333333');

    const { rows } = await db.query('SELECT id, "context" FROM digital_entitlements ORDER BY id');
    assert.equal(readDigitalOpenStats(rows[0].context).opens, 1, 'contexte NULL non rattrapé');
    assert.equal(readDigitalOpenStats(rows[1].context).opens, 1, 'valeur illisible non neutralisée');
  });
});
