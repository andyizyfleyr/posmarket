#!/usr/bin/env node
/**
 * Migration des visuels produits vers Cloudflare R2.
 *
 * Objectif : plus aucune fiche produit ne dépend de `/api/products/{id}/image`
 * (route applicative, lente et fragile) ni d'un base64 en base. Chaque visuel
 * devient une URL publique `R2_PUBLIC_URL/products/{productId}-{n}.webp`,
 * servie par le CDN de Cloudflare.
 *
 * Ce que le script traite, pour chaque produit :
 *   1. `data:image/...`           → converti en WebP (≤ 1600 px, q82) puis uploadé ;
 *   2. URL distante (R2, CDN…)    → téléchargée, reconvertie si nécessaire, réuploadée ;
 *   3. `/api/products/{ancien}/image` (référence morte écrit par un ancien
 *      export/import) → résolue via `--recover-from` (branche Neon restaurée)
 *      ou, si la fiche existe encore, dans la base cible ;
 *   4. URL R2 déjà en place       → conservée (idempotence).
 *
 * Prérequis (variables d'environnement) :
 *   DATABASE_URL, CLOUDFLARE_ACCOUNT_ID, R2_ACCESS_KEY_ID,
 *   R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_URL
 *   (+ RECOVER_DATABASE_URL ou --recover-from pour les références mortes)
 *
 * Usage :
 *   # 1. simulation (aucune écriture, affiche le plan)
 *   node --env-file=.env.local scripts/migrate-product-images-r2.mjs --store=mbc-dekoungbe
 *
 *   # 2. exécution réelle (sauvegarde JSON des valeurs précédentes)
 *   node --env-file=.env.local scripts/migrate-product-images-r2.mjs --store=mbc-dekoungbe --apply
 *
 *   # 3. avec récupération depuis une branche Neon restaurée avant la suppression
 *   node --env-file=.env.local scripts/migrate-product-images-r2.mjs \
 *     --recover-from="$NEON_RESTORED_URL" --apply
 *
 *   # 4. retour arrière (rollback) depuis une sauvegarde
 *   node --env-file=.env.local scripts/migrate-product-images-r2.mjs \
 *     --restore=scripts/out/image-migration-backup-2026-12-16T10-00-00-000Z.json --apply
 */
import fs from 'node:fs';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import sharp from 'sharp';

const INTERNAL_REF_RE =
  /^\/api\/products\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/image(?:\?([^#]*))?$/i;

const MAX_WIDTH = 1600;
const WEBP_QUALITY = 82;
const MAX_HOPS = 3;

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name) => {
  const prefixed = args.find((arg) => arg.startsWith(`--${name}=`));
  return prefixed ? prefixed.slice(name.length + 3) : null;
};

const apply = flag('apply');
const storeFilter = option('store');
const limit = option('limit') ? Number(option('limit')) : null;
const recoverFrom = option('recover-from') || process.env.RECOVER_DATABASE_URL || null;
const restoreFile = option('restore');

const required = [
  'DATABASE_URL',
  'CLOUDFLARE_ACCOUNT_ID',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'R2_BUCKET',
  'R2_PUBLIC_URL',
];
const missing = required.filter((key) => !process.env[key]);
if (missing.length > 0) {
  console.error(`Variables d'environnement manquantes : ${missing.join(', ')}`);
  process.exit(1);
}

const publicUrl = process.env.R2_PUBLIC_URL.replace(/\/$/, '');
const bucket = process.env.R2_BUCKET;
const sql = neon(process.env.DATABASE_URL);
const recoverSql = recoverFrom ? neon(recoverFrom) : null;

const s3 = new S3Client({
  region: 'auto',
  endpoint: `https://${process.env.CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  },
});

const outDir = path.join(process.cwd(), 'scripts', 'out');
const log = (...values) => console.log(...values);

/** Type d'une valeur d'image : r2 | data | remote | ref | vide | inconnu. */
function classify(value) {
  if (typeof value !== 'string') return { kind: 'empty' };
  const ref = value.trim();
  if (!ref) return { kind: 'empty' };
  if (ref.startsWith(publicUrl)) return { kind: 'r2', value: ref };
  if (ref.startsWith('data:')) return { kind: 'data', value: ref };
  if (/^https?:\/\//i.test(ref)) return { kind: 'remote', value: ref };
  const internal = INTERNAL_REF_RE.exec(ref);
  if (internal) {
    const indexParam = new URLSearchParams(internal[2] ?? '').get('i');
    return {
      kind: 'ref',
      value: ref,
      id: internal[1],
      index: indexParam === null ? null : Number(indexParam),
    };
  }
  return { kind: 'unknown', value: ref };
}

async function readProductImages(client, id) {
  if (!client) return null;
  const rows = await client`
    SELECT image, images FROM products WHERE id = ${id} LIMIT 1`;
  const row = rows[0];
  if (!row) return null;
  return {
    image: typeof row.image === 'string' ? row.image : null,
    images: Array.isArray(row.images) ? row.images.filter((v) => typeof v === 'string' && v) : [],
  };
}

/** Cache des résolutions par référence (évite de relire la même fiche). */
const refCache = new Map();

async function resolveRef(ref, depth = 0) {
  if (depth > MAX_HOPS) return null;
  const cacheKey = `${ref.id}:${ref.index}`;
  if (refCache.has(cacheKey)) return refCache.get(cacheKey);

  let source = await readProductImages(sql, ref.id).catch(() => null);
  if (!source && recoverSql) {
    source = await readProductImages(recoverSql, ref.id).catch(() => null);
  }

  let next = null;
  if (source) {
    next =
      ref.index !== null
        ? source.images[ref.index] ?? (ref.index === 0 ? source.image : null)
        : source.image ?? source.images[0] ?? null;
  }

  let result = null;
  if (next) {
    const kind = classify(next);
    if (kind.kind === 'ref') result = await resolveRef(kind, depth + 1);
    else if (kind.kind !== 'empty') result = kind;
  }
  refCache.set(cacheKey, result);
  return result;
}

async function optimize(buffer) {
  const image = sharp(buffer, { failOn: 'none', animated: false });
  const meta = await image.metadata();
  let pipeline = image.rotate();
  if (meta.width && meta.width > MAX_WIDTH) {
    pipeline = pipeline.resize({ width: MAX_WIDTH, withoutEnlargement: true });
  }
  return pipeline.webp({ quality: WEBP_QUALITY, effort: 4 }).toBuffer();
}

async function uploadBytes(bytes, productId, slot) {
  const key = `products/${productId}-${slot}.webp`;
  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: bytes,
      ContentType: 'image/webp',
      CacheControl: 'public, max-age=31536000, immutable',
    }),
  );
  return `${publicUrl}/${key}`;
}

async function bytesFrom(kind) {
  if (kind.kind === 'data') {
    const match = /^data:([^;,]+)?(;base64)?,([\s\S]*)$/i.exec(kind.value);
    if (!match) return null;
    return match[2]
      ? Buffer.from(match[3], 'base64')
      : Buffer.from(decodeURIComponent(match[3]), 'utf8');
  }
  if (kind.kind === 'remote') {
    const response = await fetch(kind.value);
    if (!response.ok) return null;
    const type = response.headers.get('content-type') ?? '';
    if (!/^image\//i.test(type)) return null;
    return Buffer.from(await response.arrayBuffer());
  }
  return null;
}

const stats = {
  products: 0,
  updated: 0,
  untouched: 0,
  uploaded: 0,
  droppedRefs: 0,
  withoutSource: [],
  failed: [],
};

/** Résout puis migre la liste de visuels d'un produit. */
async function migrateProduct(product) {
  stats.products += 1;
  const sourceValues = (product.images.length > 0 ? product.images : [product.image]).filter(
    (value) => typeof value === 'string' && value,
  );

  const resolved = [];
  for (const value of sourceValues) {
    const kind = classify(value);
    if (kind.kind === 'r2') {
      resolved.push({ kind });
      continue;
    }
    if (kind.kind === 'ref') {
      const target = await resolveRef(kind);
      if (!target) {
        stats.droppedRefs += 1;
        resolved.push({ kind: { kind: 'dead', value: kind.value }, dead: true });
        continue;
      }
      resolved.push({ kind: target });
      continue;
    }
    resolved.push({ kind });
  }

  const nextImages = [];
  for (const [slot, entry] of resolved.entries()) {
    if (entry.dead) continue;
    if (entry.kind.kind === 'r2') {
      if (!nextImages.includes(entry.kind.value)) nextImages.push(entry.kind.value);
      continue;
    }
    if (entry.kind.kind === 'data' || entry.kind.kind === 'remote') {
      try {
        const bytes = await bytesFrom(entry.kind);
        if (!bytes || bytes.length === 0) throw new Error('octets illisibles');
        const optimized = await optimize(bytes);
        if (!apply) {
          const preview = `[simulation] ${product.id}-${slot}.webp (${Math.round(optimized.length / 1024)} Ko)`;
          nextImages.push(preview);
          continue;
        }
        const url = await uploadBytes(optimized, product.id, slot);
        stats.uploaded += 1;
        if (!nextImages.includes(url)) nextImages.push(url);
      } catch (error) {
        stats.failed.push(`${product.name} (${product.id}) : ${error.message}`);
      }
      continue;
    }
    if (entry.kind.kind === 'unknown') {
      stats.failed.push(`${product.name} (${product.id}) : valeur non gérée ${entry.kind.value.slice(0, 60)}`);
    }
  }

  const nextImage = nextImages[0] ?? null;
  const sameImages =
    nextImages.length === product.images.length &&
    nextImages.every((value, index) => value === product.images[index]);
  const sameMain = (product.image ?? null) === nextImage;

  if (nextImages.length === 0) stats.withoutSource.push(`${product.name} (${product.id})`);

  if (sameImages && sameMain) {
    stats.untouched += 1;
    return;
  }

  if (!apply) {
    log(
      `  · ${product.name} : ${sourceValues.length} visuel(s) → ${nextImages.length || 0} (${nextImages[0] ?? 'aucun'})`,
    );
    stats.updated += 1;
    return;
  }

  await sql`
    UPDATE products
    SET image = ${nextImage}, images = ${JSON.stringify(nextImages)}::jsonb
    WHERE id = ${product.id}`;
  stats.updated += 1;
  log(`  ✓ ${product.name} → ${nextImage ?? 'aucun visuel'}`);
}

/** Couverture de boutique : une référence morte est remplacée/retirée. */
async function migrateStoreCovers() {
  const rows = await sql`
    SELECT id, name, slug, settings->>'coverImage' AS cover
    FROM stores
    WHERE settings->>'coverImage' LIKE '/api/products/%'`;
  if (rows.length === 0) return;
  log(`\nCouvertures de boutique pointant vers un produit : ${rows.length}`);
  for (const row of rows) {
    const kind = classify(row.cover);
    const target = kind.kind === 'ref' ? await resolveRef(kind) : null;
    if (!target) {
      log(`  · ${row.name} : couverture morte → retirée (la boutique reprend sa première photo produit)`);
      if (apply) {
        await sql`
          UPDATE stores
          SET settings = settings - 'coverImage'
          WHERE id = ${row.id}`;
      }
      continue;
    }
    log(`  · ${row.name} : couverture résolue (${target.kind})`);
  }
}

async function restoreFromBackup(file) {
  const payload = JSON.parse(fs.readFileSync(file, 'utf8'));
  log(`Restauration : ${payload.products.length} produits, ${payload.stores?.length ?? 0} boutiques`);
  for (const row of payload.products) {
    if (!apply) {
      log(`  · [simulation] ${row.id}`);
      continue;
    }
    await sql`
      UPDATE products
      SET image = ${row.image}, images = ${JSON.stringify(row.images)}::jsonb
      WHERE id = ${row.id}`;
  }
  for (const row of payload.stores ?? []) {
    if (!apply) continue;
    await sql`
      UPDATE stores
      SET settings = jsonb_set(settings, '{coverImage}', ${JSON.stringify(row.cover)}::jsonb)
      WHERE id = ${row.id}`;
  }
  log(`Restauration terminée${apply ? '' : ' (simulation)'}.`);
}

async function main() {
  if (restoreFile) {
    await restoreFromBackup(restoreFile);
    return;
  }

  log(`Migration des visuels produits vers R2 — ${apply ? 'EXÉCUTION' : 'SIMULATION (--apply pour écrire)'}`);
  log(`Bucket : ${bucket} → ${publicUrl}`);
  log(`Récupération des références mortes : ${recoverSql ? 'branche restaurée fournie' : 'base cible uniquement'}`);

  const rows = storeFilter
    ? await sql`
        SELECT p.id, p.name, p.image, p.images
        FROM products p
        JOIN stores s ON s.id = p.store_id
        WHERE s.slug = ${storeFilter} OR s.id::text = ${storeFilter}
        ORDER BY p.name`
    : await sql`
        SELECT p.id, p.name, p.image, p.images
        FROM products p
        ORDER BY p.name`;

  const products = rows.slice(0, limit ?? rows.length).map((row) => ({
    id: row.id,
    name: row.name ?? '(sans nom)',
    image: typeof row.image === 'string' ? row.image : null,
    images: Array.isArray(row.images) ? row.images.filter((v) => typeof v === 'string' && v) : [],
  }));

  log(`\nProduits à examiner : ${products.length}`);
  const backup = { createdAt: new Date().toISOString(), products: [], stores: [] };

  for (const product of products) {
    if (apply) backup.products.push({ id: product.id, image: product.image, images: product.images });
    try {
      await migrateProduct(product);
    } catch (error) {
      stats.failed.push(`${product.name} (${product.id}) : ${error.message}`);
    }
  }

  await migrateStoreCovers();

  log('\n— Résumé —');
  log(`Produits examinés        : ${stats.products}`);
  log(`Fiches mises à jour      : ${stats.updated}`);
  log(`Fiches déjà conformes    : ${stats.untouched}`);
  log(`Visuels uploadés sur R2  : ${stats.uploaded}`);
  log(`Références mortes        : ${stats.droppedRefs}`);
  log(`Sans aucune source       : ${stats.withoutSource.length}`);
  log(`Erreurs                  : ${stats.failed.length}`);
  for (const item of stats.withoutSource.slice(0, 20)) log(`  - sans visuel : ${item}`);
  for (const item of stats.failed.slice(0, 20)) log(`  - échec : ${item}`);

  if (apply && backup.products.length > 0) {
    fs.mkdirSync(outDir, { recursive: true });
    const file = path.join(outDir, `image-migration-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.writeFileSync(file, JSON.stringify(backup, null, 2));
    log(`\nSauvegarde des valeurs précédentes : ${path.relative(process.cwd(), file)}`);
    log(`Rollback : node --env-file=.env.local scripts/migrate-product-images-r2.mjs --restore=<fichier> --apply`);
  } else if (!apply) {
    log('\nAucune écriture effectuée. Relancer avec --apply pour appliquer.');
  }
}

main().catch((error) => {
  console.error('Migration interrompue :', error);
  process.exit(1);
});
