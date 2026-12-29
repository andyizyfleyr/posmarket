#!/usr/bin/env tsx
/**
 * Diagnostic des droits numériques : ce que le droit promet contre ce qu'il
 * contient vraiment.
 *
 * Une vente numérique peut se casser sans qu'aucune erreur ne s'affiche : le
 * paiement passe, le droit est créé, mais aucune clé n'a été attribuée, le
 * fichier a été remplacé, le créneau a été annulé. Le vendeur ne l'apprend
 * qu'au moment où l'acheteur écrit. Ce script parcourt les droits et sort la
 * liste des incohérences, avec le geste qui répare.
 *
 * Usage :
 *   node --env-file=.env.local --import tsx scripts/audit-digital-rights.mts
 *   npm run db:audit:digital
 *   npm run db:audit:digital -- --store <uuid> --limit 500
 *   npm run db:audit:digital -- --json        # sortie lisible par un outil
 *
 * Code de sortie : 0 si tout est cohérent, 1 si au moins une incohérence
 * subsiste, 2 si le script n'a pas pu interroger la base. Un cron ou une CI
 * peut donc l'appeler directement.
 */
import fs from 'node:fs'
import path from 'node:path'

import { eq } from 'drizzle-orm'

/**
 * Lit `.env.local` puis `.env` avant d'importer la base : `src/db` jette une
 * erreur à la première requête si `DATABASE_URL` manque, pas à l'import.
 * `.env.local` reste prioritaire (convention Next.js).
 */
function loadEnv() {
  for (const name of ['.env.local', '.env']) {
    const file = path.join(process.cwd(), name)
    if (!fs.existsSync(file)) continue
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
      if (!match) continue
      const key = match[1]
      if (process.env[key]) continue
      process.env[key] = match[2].replace(/^["']|["']$/g, '')
    }
  }
}

loadEnv()

const { db } = await import('../src/db/index.ts')
const { orders, products, stores, digitalBookings, digitalEntitlements } = await import(
  '../src/db/schema.ts'
)
const { auditDigitalRights, summarizeDigitalIssues, DIGITAL_RIGHT_ISSUE } = await import(
  '../src/lib/digital-audit.ts'
)

type Options = { store?: string; limit: number; json: boolean; strict: boolean }

function parseArgs(argv: string[]): Options {
  const options: Options = { limit: 2000, json: false, strict: true }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--json') options.json = true
    else if (arg === '--no-strict') options.strict = false
    else if (arg === '--store') options.store = argv[++i]
    else if (arg === '--limit') options.limit = Number(argv[++i]) || options.limit
    else if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage : tsx scripts/audit-digital-rights.mts [--store <uuid>] [--limit <n>] [--json] [--no-strict]',
      )
      process.exit(0)
    }
  }
  return options
}

const options = parseArgs(process.argv.slice(2))

try {
  const rows = await db
    .select({
      id: digitalEntitlements.id,
      kind: digitalEntitlements.kind,
      status: digitalEntitlements.status,
      licenseKey: digitalEntitlements.licenseKey,
      fileKey: products.digitalFileKey,
      links: products.digitalLinks,
      bookingStatus: digitalBookings.status,
      accessUntil: digitalEntitlements.accessUntil,
      expiresAt: digitalEntitlements.expiresAt,
      revokedAt: digitalEntitlements.revokedAt,
      paymentStatus: orders.paymentStatus,
      orderStatus: orders.status,
      storeName: stores.name,
      productName: products.name,
    })
    .from(digitalEntitlements)
    .innerJoin(orders, eq(orders.id, digitalEntitlements.orderId))
    .innerJoin(stores, eq(stores.id, digitalEntitlements.storeId))
    .leftJoin(products, eq(products.id, digitalEntitlements.productId))
    .leftJoin(digitalBookings, eq(digitalBookings.id, digitalEntitlements.bookingId))
    .where(options.store ? eq(digitalEntitlements.storeId, options.store) : undefined)
    .limit(options.limit)

  const issues = auditDigitalRights(rows)
  const byId = new Map(rows.map((row) => [row.id, row]))
  const summary = summarizeDigitalIssues(issues)

  if (options.json) {
    console.log(
      JSON.stringify(
        {
          scanned: rows.length,
          issues: issues.map((issue) => ({
            ...issue,
            fix: DIGITAL_RIGHT_ISSUE[issue.code].fix,
            store: byId.get(issue.id)?.storeName ?? null,
            product: byId.get(issue.id)?.productName ?? null,
          })),
          summary,
        },
        null,
        2,
      ),
    )
  } else {
    console.log(
      `\n${rows.length} droit(s) numériques analysés — ${issues.length} incohérence(s).\n`,
    )
    for (const { code, count } of summary) {
      console.log(`  ${String(count).padStart(4)} × ${DIGITAL_RIGHT_ISSUE[code].label}`)
      console.log(`         → ${DIGITAL_RIGHT_ISSUE[code].fix}`)
    }
    if (issues.length) {
      console.log('\nDétail :')
      for (const issue of issues) {
        const row = byId.get(issue.id)
        const who = [row?.productName || 'produit supprimé', row?.storeName]
          .filter(Boolean)
          .join(' · ')
        console.log(`  ${issue.code}  ${issue.kind}  ${who}`)
        console.log(`    droit ${issue.id}`)
      }
      console.log('')
    }
  }

  process.exit(options.strict && issues.length > 0 ? 1 : 0)
} catch (error) {
  console.error('[audit] diagnostic impossible :', error instanceof Error ? error.message : error)
  process.exit(2)
}
