import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { splitSqlStatements } from '../../scripts/lib/sql.mjs';

/**
 * Le type de boutique « service » a été retiré du produit : ni écran, ni action,
 * ni table. Deux gardes, parce que les deux régressions sont silencieuses :
 *
 *   1. **Le code** : une route `/services`, une action `service-*.ts` ou un
 *      `business_type === 'service'` réintroduit referait apparaître des écrans
 *      sans données derrière.
 *   2. **La base** : `0055_drop_service_vertical.sql` doit retirer les données
 *      de la fonctionnalité sans toucher aux autres boutiques ni aux profils.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SERVICE_STORE = '99999999-9999-4999-8999-999999999999';
const SHOP_STORE = '99999999-9999-4999-8999-999999999998';
const OWNER = '88888888-8888-4888-8888-888888888888';

test('le code ne contient plus aucun écran ni garde de type Service', () => {
  assert.equal(fs.existsSync(path.join(root, 'src/app/(app)/services')), false, 'route /services encore présente');
  assert.equal(fs.existsSync(path.join(root, 'src/app/prestations')), false, 'annuaire /prestations encore présent');
  assert.equal(fs.existsSync(path.join(root, 'src/lib/services')), false, 'lib/services encore présente');
  assert.equal(fs.existsSync(path.join(root, 'src/components/services')), false, 'composants services encore présents');

  const actions = fs.readdirSync(path.join(root, 'src/app/actions'));
  assert.deepEqual(actions.filter((file) => file.startsWith('service')), [], 'actions service encore présentes');

  const offenders = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!/\.(ts|tsx)$/.test(entry.name)) continue;
      const source = fs.readFileSync(full, 'utf8');
      if (/business_type\s*===\s*'service'|businessType\s*===\s*'service'/.test(source)) {
        offenders.push(path.relative(root, full));
      }
    }
  };
  walk(path.join(root, 'src'));
  assert.deepEqual(offenders, [], `garde « service » encore active dans : ${offenders.join(', ')}`);
});

test('0055 retire les tables Service, sa boutique et ses données, sans toucher au reste', async () => {
  const pg = new PGlite();
  try {
    const dir = path.join(root, 'drizzle');
    // Les extensions contrib (pg_trgm, unaccent) n'existent pas dans PGlite :
    // ces deux fichiers sont vérifiés séparément sur Neon.
    const skipped = new Set(['0005_search_engine.sql', '0006_search_unaccent.sql']);
    const files = fs.readdirSync(dir).filter((file) => file.endsWith('.sql')).sort();
    const run = async (sql) => {
      for (const statement of splitSqlStatements(sql)) {
        if (statement.trim()) await pg.exec(statement);
      }
    };

    // Tout le schéma jusqu'avant le retrait : c'est l'état de la production.
    for (const file of files) {
      if (skipped.has(file) || file >= '0055') continue;
      await run(await readFile(path.join(dir, file), 'utf8'));
    }

    await pg.query(`INSERT INTO profiles (id, email, full_name) VALUES ($1, 'p@example.com', 'Client Test')`, [OWNER]);
    await pg.query(
      `INSERT INTO stores (id, user_id, name, slug, business_type, status)
       VALUES ($1, $3, 'Presta', 'presta', 'service', 'APPROVED'),
              ($2, $3, 'Boutique', 'boutique', 'shopping', 'APPROVED')`,
      [SERVICE_STORE, SHOP_STORE, OWNER],
    );
    await pg.query(
      `INSERT INTO service_offerings (store_id, name, description, included, excluded, duration_minutes,
         booking_mode, venue, price_type, price_xof, cancellation_policy)
       VALUES ($1, 'Coupe', 'desc', 'inclus', 'exclus', 60, 'request', 'provider', 'fixed', 5000, '24 h')`,
      [SERVICE_STORE],
    );
    await pg.query(
      `INSERT INTO service_requests (store_id, service_id, customer_id, snapshot, status)
       SELECT store_id, id, $2, '{"name":"Coupe"}', 'pending' FROM service_offerings WHERE store_id = $1`,
      [SERVICE_STORE, OWNER],
    );

    // Le balayage des contraintes suit leur ordre de création : en recréant les
    // clés étrangères de `service_requests`, on force la migration à tenter
    // `service_offerings` d'abord — le cas RESTRICT qui a fait échouer le
    // premier déploiement (SQLSTATE 23001, pas 23503).
    await pg.exec(`
      ALTER TABLE service_requests DROP CONSTRAINT service_requests_store_id_fkey;
      ALTER TABLE service_requests ADD CONSTRAINT service_requests_store_id_fkey
        FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE RESTRICT;
      ALTER TABLE service_requests DROP CONSTRAINT service_requests_service_id_store_id_fkey;
      ALTER TABLE service_requests ADD CONSTRAINT service_requests_service_id_store_id_fkey
        FOREIGN KEY (service_id, store_id) REFERENCES service_offerings(id, store_id) ON DELETE RESTRICT;
    `);

    // Témoin : dans cet ordre, supprimer la prestation avant la demande est refusé.
    await assert.rejects(
      pg.query(`DELETE FROM service_offerings WHERE store_id = $1`, [SERVICE_STORE]),
      /service_requests_service_id_store_id_fkey/,
    );

    await run(await readFile(path.join(dir, '0055_drop_service_vertical.sql'), 'utf8'));

    const tables = await pg.query(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename LIKE 'service%'`,
    );
    assert.deepEqual(tables.rows, [], 'tables service encore présentes');

    const stores = await pg.query(`SELECT id, business_type FROM stores ORDER BY slug`);
    assert.deepEqual(
      stores.rows.map((row) => row.id),
      [SHOP_STORE],
      'la boutique Service devait disparaître, la boutique classique rester',
    );

    const profiles = await pg.query(`SELECT count(*)::int AS n FROM profiles`);
    assert.equal(profiles.rows[0].n, 1, 'le profil du client ne doit pas être supprimé');

    // Rejouer la migration ne casse rien (base déjà nettoyée).
    await run(await readFile(path.join(dir, '0055_drop_service_vertical.sql'), 'utf8'));
  } finally {
    await pg.close();
  }
});
