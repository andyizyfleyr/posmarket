#!/usr/bin/env node
/**
 * Applique à la base les migrations manquantes, et rien d'autre.
 *
 * Contexte : plusieurs fonctionnalités livrées dans le code restent inertes
 * tant que leur migration n'est pas jouée —
 *
 *   - `api_rate_limits`      → limitation de débit partagée entre instances
 *   - `push_tokens`          → notifications vendeur
 *   - `guest_push_tokens`    → suivi des commandes invitées
 *   - `orders.buyer_phone`   → vérification du téléphone au checkout
 *
 * et `npm run db:migrate` ne convient pas : il rejoue le journal Drizzle depuis
 * 0000, alors que ces migrations ont longtemps été appliquées à la main.
 *
 * Ce script sonde `information_schema` pour chaque objet attendu et ne joue que
 * les fichiers réellement absents. Il est donc idempotent et sans risque sur
 * une base déjà à jour.
 *
 * Deux transports, choisis automatiquement :
 *
 *   1. `@neondatabase/serverless` (HTTPS) — le seul possible depuis Vercel.
 *   2. `pg` (TCP + TLS) — nécessaire en local et depuis GitHub Actions :
 *      `*.tech` sur Neon n'expose pas l'endpoint HTTP.
 *
 * Usage :
 *   DATABASE_URL="postgresql://…" node scripts/apply-pending-migrations.mjs
 *   DATABASE_URL="postgresql://…" node scripts/apply-pending-migrations.mjs --dry-run
 *   node scripts/apply-pending-migrations.mjs --force-pg   # forcer TCP/TLS
 *
 * Le script lit aussi `.env.local` s'il existe, et accepte `DIRECT_URL` (chaîne
 * non poolée) en repli — préférable pour du DDL.
 */
import fs from 'node:fs';
import path from 'node:path';
import { splitSqlStatements } from './lib/sql.mjs';

/**
 * Lit `.env.local` puis `.env` (premier gagnant).
 *
 * `.env.local` reste prioritaire : c'est la convention Next.js. `.env` est
 * accepté en repli pour les machines où l'on garde une seule configuration.
 */
function loadEnv() {
  for (const name of ['.env.local', '.env']) {
    const envPath = path.resolve(process.cwd(), name);
    if (!fs.existsSync(envPath)) continue;
    for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
      const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
      if (match && !(match[1] in process.env)) {
        process.env[match[1]] = match[2].replace(/^["']|["']$/g, '');
      }
    }
  }
}

loadEnv();

const dryRun = process.argv.includes('--dry-run');
const forcePg = process.argv.includes('--force-pg');
const url = process.env.DATABASE_URL || process.env.DIRECT_URL;

if (!url) {
  console.error(
    '✗ DATABASE_URL (ou DIRECT_URL) est requis.\n' +
      '  Exemple : DATABASE_URL="postgresql://user:pass@host/db" node scripts/apply-pending-migrations.mjs',
  );
  process.exit(1);
}

/**
 * Objet témoin de chaque migration : s'il existe, la migration est considérée
 * comme déjà appliquée. On ne se fie pas au journal Drizzle, puisque ces
 * fichiers ont été joués hors journal.
 */
const MIGRATIONS = [
  {
    /*
     * Questions à l'acheteur, activations de licence, relance avant la fin
     * d'un accès.
     *
     * Sonde : la colonne `digital_questions` existe → la migration est passée.
     */
    file: '0077_digital_advanced.sql',
    describe: 'produits numériques : questions, activations, relance de renouvellement',
    probe: `SELECT 1 FROM information_schema.columns
            WHERE table_name = 'products' AND column_name = 'digital_questions'`,
  },
  {
    /*
     * Postes activés par clé de licence.
     *
     * Sonde : la table `digital_activations` existe → la migration est passée.
     */
    file: '0078_digital_activations.sql',
    describe: 'clés de licence : postes activés (limite d’appareils)',
    probe: `SELECT 1 FROM information_schema.tables WHERE table_name = 'digital_activations'`,
  },
  {
    /*
     * Abonnement : une formule d'accès peut se renouveler.
     *
     * Sonde : la colonne `recurring` existe sur `digital_plans`.
     */
    file: '0079_digital_plan_recurring.sql',
    describe: 'formules d’accès : renouvellement par période',
    probe: `SELECT 1 FROM information_schema.columns
            WHERE table_name = 'digital_plans' AND column_name = 'recurring'`,
  },
  {
    /*
     * Variantes de contenu : libellé, prix et fichier propres.
     *
     * Sonde : la colonne `digital_variants` existe sur `products`.
     */
    file: '0080_digital_variants.sql',
    describe: 'produits numériques : variantes de contenu',
    probe: `SELECT 1 FROM information_schema.columns
            WHERE table_name = 'products' AND column_name = 'digital_variants'`,
  },
  {
    /*
     * Fusion Accès / Communauté / Session : un lien livré après paiement.
     *
     * Sonde : plus aucune ligne `community` ou `event` dans `products`.
     */
    file: '0081_digital_kinds_merge.sql',
    describe: 'offres numériques : communauté et session fondues dans l’accès',
    /* La sonde rend une ligne seulement quand il ne reste AUCUNE nature
       fusionnée : c'est la définition d'une migration passée. */
    probe: `SELECT 1 WHERE NOT EXISTS (
              SELECT 1 FROM products
               WHERE digital_kind IN ('community', 'event', 'session')
            ) AND EXISTS (SELECT 1 FROM products)`,
  },
  {
    /*
     * Livraison par liens : un accès ou une location se remettent souvent par
     * une URL (espace membre, vidéo privée), pas par un fichier déposé.
     *
     * Sonde : la colonne `digital_links` existe → la migration est passée.
     */
    file: '0076_digital_links.sql',
    describe: 'produits numériques : liens de livraison après paiement',
    probe: `SELECT 1 FROM information_schema.columns
            WHERE table_name = 'products' AND column_name = 'digital_links'`,
  },
  {
    /*
     * Produits numériques V2 : type d'offre, verbe affiché (CTA), fichiers
     * multiples, formules de durée, disponibilités, rendez-vous, clés de
     * licence et invitations communauté.
     *
     * Sonde : la colonne `digital_kind` existe → la migration est passée.
     */
    file: '0075_digital_offers.sql',
    describe: 'produits numériques : types d’offre, CTA, accès, créneaux, licences',
    probe: `SELECT 1 FROM information_schema.columns
            WHERE table_name = 'products' AND column_name = 'digital_kind'`,
  },
  {
    /*
     * Clé d'idempotence des envois (`notification_outbox.dedupe_key`).
     * Sans elle, les rappels d'abonnement partaient chaque jour et les
     * relances marketing pouvaient se cumuler sans plafond.
     */
    file: '0074_notification_dedupe.sql',
    describe: 'anti-doublon des notifications : clé unique par message',
    probe: `SELECT 1 FROM information_schema.columns
            WHERE table_name = 'notification_outbox' AND column_name = 'dedupe_key'`,
  },
  {
    /*
     * Suppression du portefeuille (décision du 16/12/2026). La sonde est
     * inversée : la migration est considérée comme faite quand les tables
     * n'existent plus. Elle ne touche à aucune autre table.
     */
    file: '0070_drop_wallet.sql',
    describe: 'suppression du portefeuille : avoirs, remboursements, grand livre',
    probe: `SELECT 1 WHERE to_regclass('public.wallet_accounts') IS NULL`,
  },
  {
    /*
     * Relances panier réelles (`marketing_cart_traps`) et droit de retrait
     * (`marketing_optouts`). Sans ces tables, les deux interrupteurs « rappel
     * 24 h » et « second rappel 72 h » n'envoient rien, et un client ne peut
     * pas refuser les messages.
     */
    file: '0073_marketing_relances.sql',
    describe: 'marketing : paniers abandonnés à relancer et désinscription',
    probe: `SELECT 1 WHERE to_regclass('public.marketing_cart_traps') IS NOT NULL
              AND to_regclass('public.marketing_optouts') IS NOT NULL`,
  },
  {
    /*
     * Coupons nominatifs : liés à un client, à usage unique, panier minimum.
     * Correctif de sécurité du marketing (un code de parrainage ne doit pas
     * servir à dix personnes). Toutes les colonnes sont ajoutées en
     * `IF NOT EXISTS`, et les coupons existants restent publics.
     */
    file: '0072_coupons_nominatifs.sql',
    describe: 'marketing : coupons nominatifs, usage unique, panier minimum',
    probe: `SELECT 1 FROM information_schema.columns
             WHERE table_name = 'coupons' AND column_name = 'owner_phone'`,
  },
  {
    /*
     * Marketing vendeur : tables des dix systèmes + colonnes de coupon.
     * Tout est idempotent (`IF NOT EXISTS`) : rejouer la migration ne casse
     * rien, y compris si la colonne `discount_amount` existe déjà.
     */
    file: '0071_marketing.sql',
    describe: 'marketing : parrainage, vitrine, paliers, flash, packs, offres, abonnements',
    probe: `SELECT 1 FROM information_schema.tables
             WHERE table_schema = 'public' AND table_name = 'store_marketing'`,
  },
  {
    file: '0068_order_courier.sql',
    describe: 'livraison : livreur affecté à une commande',
    probe: `SELECT 1 FROM information_schema.columns
             WHERE table_name = 'orders' AND column_name = 'delivery_courier_name'`,
  },
  {
    file: '0067_delivery_tracking.sql',
    describe: 'livraison : jeton de suivi public par commande',
    probe: `SELECT 1 FROM information_schema.columns
             WHERE table_name = 'orders' AND column_name = 'tracking_token'`,
  },
  {
    file: '0066_delivery.sql',
    describe: 'livraison : réglages, zones, adresse et suivi de commande',
    probe: `SELECT 1 WHERE to_regclass('delivery_zones') IS NOT NULL
              AND to_regclass('store_delivery_settings') IS NOT NULL
              AND to_regclass('delivery_events') IS NOT NULL
              AND EXISTS (
                SELECT 1 FROM information_schema.columns
                 WHERE table_name = 'orders' AND column_name = 'fulfillment'
              )`,
  },
  {
    file: '0065_store_appearance_v2.sql',
    describe: 'historique des apparences et publication programmée',
    probe: `SELECT 1 WHERE to_regclass('store_appearance_versions') IS NOT NULL
              AND EXISTS (
                SELECT 1 FROM information_schema.columns
                 WHERE table_name = 'stores' AND column_name = 'appearance_publish_at'
              )`,
  },
  {
    file: '0064_store_appearance.sql',
    describe: 'apparence de boutique personnalisable (couleurs, en-tête, blocs)',
    probe: `SELECT 1 FROM information_schema.columns
            WHERE table_name = 'stores' AND column_name = 'appearance_updated_at'`,
  },
  {
    file: '0063_buyer_recognition.sql',
    describe: 'reconnaissance d’un acheteur invité (appareil + empreinte IP)',
    probe: `SELECT 1 WHERE to_regclass('digital_buyer_devices') IS NOT NULL
              AND EXISTS (
                SELECT 1 FROM information_schema.columns
                 WHERE table_name = 'orders' AND column_name = 'buyer_ip_hash'
              )`,
  },
  {
    file: '0062_digital_entitlement_quota.sql',
    describe: 'quota de téléchargements propre à un achat',
    probe: `SELECT 1 FROM information_schema.columns
            WHERE table_name = 'digital_entitlements' AND column_name = 'max_downloads'`,
  },
  {
    file: '0061_digital_delivery.sql',
    describe: 'livraison numérique (expiration, révocation, licence/version)',
    probe: `SELECT 1 WHERE EXISTS (
                SELECT 1 FROM information_schema.columns
                 WHERE table_name = 'digital_entitlements' AND column_name = 'access_email_sent_at'
              ) AND EXISTS (
                SELECT 1 FROM information_schema.columns
                 WHERE table_name = 'products' AND column_name = 'digital_license'
              )`,
  },
  {
    file: '0060_digital_products.sql',
    describe: 'produits digitaux (fichier privé + droits de téléchargement)',
    // Deux objets : les colonnes du produit ET la table des droits.
    probe: `SELECT 1 WHERE to_regclass('digital_entitlements') IS NOT NULL
              AND EXISTS (
                SELECT 1 FROM information_schema.columns
                 WHERE table_name = 'products' AND column_name = 'digital_file_key'
              )`,
  },
  {
    file: '0025_saspay_subscriptions.sql',
    describe: 'subscription_payments.saspay_checkout_id',
    probe: `SELECT 1 FROM information_schema.columns
            WHERE table_name = 'subscription_payments' AND column_name = 'saspay_checkout_id'`,
  },
  {
    file: '0026_boost_flags.sql',
    describe: 'orders.boosted',
    probe: `SELECT 1 FROM information_schema.columns
            WHERE table_name = 'orders' AND column_name = 'boosted'`,
  },
  {
    file: '0027_review_authors.sql',
    describe: 'table review_authors',
    probe: `SELECT 1 FROM information_schema.tables WHERE table_name = 'review_authors'`,
  },
  {
    file: '0028_boost_v2.sql',
    describe: 'table boost_logs',
    probe: `SELECT 1 FROM information_schema.tables WHERE table_name = 'boost_logs'`,
  },
  {
    file: '0029_boost_logs_voided.sql',
    describe: 'boost_logs.voided',
    probe: `SELECT 1 FROM information_schema.columns
            WHERE table_name = 'boost_logs' AND column_name = 'voided'`,
  },
  {
    file: '0030_api_rate_limits.sql',
    describe: 'table api_rate_limits',
    probe: `SELECT 1 FROM information_schema.tables WHERE table_name = 'api_rate_limits'`,
  },
  {
    file: '0031_push_tokens.sql',
    describe: 'table push_tokens',
    probe: `SELECT 1 FROM information_schema.tables WHERE table_name = 'push_tokens'`,
  },
  {
    file: '0032_guest_push_tokens.sql',
    describe: 'table guest_push_tokens',
    probe: `SELECT 1 FROM information_schema.tables WHERE table_name = 'guest_push_tokens'`,
  },
  {
    file: '0033_orders_buyer_phone.sql',
    describe: 'orders.buyer_phone',
    probe: `SELECT 1 FROM information_schema.columns
            WHERE table_name = 'orders' AND column_name = 'buyer_phone'`,
  },
  {
    file: '0034_store_payments.sql',
    describe: 'table store_payment_methods',
    probe: `SELECT 1 FROM information_schema.tables WHERE table_name = 'store_payment_methods'`,
  },
  {
    file: '0035_feexpay_provider.sql',
    describe: 'contraintes provider store_payment_* incluant feexpay',
    // La version d'avant 0035 listait les providers connus sans « feexpay » :
    // la sonde détecte la contrainte À JOUR (expression contenant feexpay).
    probe: `SELECT 1 FROM information_schema.check_constraints
            WHERE constraint_name = 'store_payment_credentials_provider_check'
              AND check_clause LIKE '%feexpay%'`,
  },
  {
    file: '0036_store_verified.sql',
    describe: 'stores.verified_at',
    probe: `SELECT 1 FROM information_schema.columns
            WHERE table_name = 'stores' AND column_name = 'verified_at'`,
  },
  {
    file: '0037_product_barcode_low_stock.sql',
    describe: 'products.barcode',
    probe: `SELECT 1 FROM information_schema.columns
            WHERE table_name = 'products' AND column_name = 'barcode'`,
  },
  {
    file: '0041_service_requests.sql',
    feature: 'service',
    describe: 'tables des prestations et demandes',
    probe: `SELECT 1 WHERE to_regclass('service_offerings') IS NOT NULL AND to_regclass('service_requests') IS NOT NULL AND to_regclass('service_request_events') IS NOT NULL`,
  },
  {
    file: '0042_service_dispute_reason.sql',
    feature: 'service',
    describe: 'motif de signalement et contrainte',
    probe: `SELECT 1 FROM information_schema.columns WHERE table_name='service_request_events' AND column_name='reason' AND EXISTS (SELECT 1 FROM pg_constraint WHERE conname='service_event_reason_length' AND conrelid='service_request_events'::regclass)`,
  },
  {
    file: '0043_service_booking_slots.sql',
    feature: 'service',
    describe: 'protection des créneaux confirmés',
    probe: `SELECT 1 WHERE to_regclass('service_reserved_minutes') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='service_reservation_sync' AND NOT tgisinternal)`,
  },
  {
    file: '0044_service_dispute_resolutions.sql',
    feature: 'service',
    describe: 'clôture des litiges Services',
    probe: `SELECT 1 WHERE to_regclass('service_dispute_resolutions') IS NOT NULL`,
  },
  {
    file: '0045_service_payments.sql',
    feature: 'service',
    describe: 'paiements des prestations',
    probe: `SELECT 1 WHERE to_regclass('service_payments') IS NOT NULL AND to_regclass('service_payments_transaction_idx') IS NOT NULL`,
  },
  {
    file: '0046_service_payment_states.sql',
    feature: 'service',
    describe: 'états failed et cancelled des paiements Services',
    probe: `SELECT 1 WHERE EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'service_payments'::regclass AND conname = 'service_payments_status_check'
        AND pg_get_constraintdef(oid) LIKE '%cancelled%'
    )`,
  },
  {
    file: '0047_service_request_workflow.sql',
    feature: 'service',
    describe: 'contre-proposition, motif d’annulation et rappels Services',
    probe: `SELECT 1 FROM information_schema.columns
            WHERE table_name = 'service_requests' AND column_name = 'proposed_at'
              AND EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'service_reminders')`,
  },
  {
    file: '0048_service_availability.sql',
    feature: 'service',
    describe: 'horaires d’ouverture et absences',
    probe: `SELECT 1 WHERE to_regclass('service_availability') IS NOT NULL AND to_regclass('service_time_off') IS NOT NULL`,
  },
  {
    file: '0049_service_reviews.sql',
    feature: 'service',
    describe: 'avis des prestations',
    probe: `SELECT 1 WHERE to_regclass('service_reviews') IS NOT NULL`,
  },
  {
    file: '0050_service_description_rich.sql',
    feature: 'service',
    describe: 'description riche des prestations',
    probe: `SELECT 1 FROM information_schema.columns
            WHERE table_name = 'service_offerings' AND column_name = 'description_rich'`,
  },
  {
    file: '0051_service_payments_tracking.sql',
    feature: 'service',
    describe: 'suivi et réconciliation des paiements Services',
    probe: `SELECT 1 FROM information_schema.columns
            WHERE table_name = 'service_payments' AND column_name = 'last_checked_at'`,
  },
  {
    file: '0052_service_offerings_catalog.sql',
    feature: 'service',
    describe: 'image, catégorie et acompte des prestations',
    probe: `SELECT 1 FROM information_schema.columns
            WHERE table_name = 'service_offerings' AND column_name = 'deposit_pct'
              AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'service_offerings' AND column_name = 'image_url')`,
  },
  {
    file: '0053_service_staff.sql',
    feature: 'service',
    describe: 'collaborateurs de l’agenda',
    probe: `SELECT 1 WHERE to_regclass('service_staff') IS NOT NULL`,
  },
  {
    file: '0054_service_staff_delete.sql',
    feature: 'service',
    describe: 'retrait d’un collaborateur sans perte du rendez-vous',
    probe: `SELECT 1 FROM pg_constraint
            WHERE conname = 'service_requests_staff_fk'
              AND conrelid = 'service_requests'::regclass
              AND pg_get_constraintdef(oid) LIKE '%SET NULL (staff_id)%'`,
  },
  {
    file: '0055_drop_service_vertical.sql',
    describe: 'retrait du type de boutique Service (boutique, données et tables)',
    feature: 'service',
    probe: `SELECT 1 WHERE to_regclass('service_offerings') IS NULL`,
  },
  {
    file: '0056_product_heading_cosmetique.sql',
    describe: 'titre « CE QUE CE PRODUIT FAIT » raccourci sur les fiches produits',
    // Sonde inversée : la migration est considérée comme faite quand plus
    // aucune fiche ne porte le titre long. Elle se rejoue donc d'elle-même
    // tant que le texte existe, puis se tait définitivement.
    probe: `SELECT 1 WHERE NOT EXISTS (
      SELECT 1 FROM products
      WHERE description ~* 'CE QUE CE PRODUIT FAIT( VRAIMENT)? EN COSM[EÉ]TIQUE'
    )`,
  },
  {
    file: '0059_product_description_filets.sql',
    describe: 'filets décoratifs « ━━━ » retirés des descriptions produits',
    // Sonde inversée, comme 0056 : la migration est considérée comme faite
    // quand plus aucune description ne contient de ligne de séparation.
    probe: `SELECT 1 WHERE NOT EXISTS (
      SELECT 1 FROM products
      WHERE description ~ '^[ \t]*[-–—=~*#|+_.━─═▬▁▂▃▄▅▆▇█■□▪▫●•·]{3,}[ \t]*$'
    )`,
  },
];

/**
 * Fabrique un exécuteur `run(sqlText) → lignes`.
 *
 * - `pg` : une seule connexion pour tout le script (DDL + plusieurs
 *   instructions dans la même session, comme un `psql -f`).
 * - Neon serverless : une requête HTTP par instruction ; on ne peut pas y
 *   ouvrir de transaction longue, mais nos migrations sont idempotentes.
 */
async function makeRunner() {
  if (!forcePg) {
    try {
      const { neon } = await import('@neondatabase/serverless');
      const neonSql = neon(url);
      // Sonde : si l'endpoint HTTP n'est pas disponible (base `.tech`), on
      // bascule sur TCP plutôt que d'échouer avec « fetch failed ».
      await neonSql`select 1 as ok`;
      console.log('• transport : Neon serverless (HTTPS)');
      return async (statement) => {
        const result = await neonSql(statement);
        return Array.isArray(result) ? result : [];
      };
    } catch (error) {
      console.log(
        `• transport HTTPS indisponible (${error?.message?.slice(0, 60) || 'échec'}) → bascule sur TCP/TLS`,
      );
    }
  }

  const pg = (await import('pg')).default;
  const client = new pg.Client({
    connectionString: url,
    // Neon impose TLS ; le certificat est signé par une AC publique, mais on
    // ne durcit pas la vérification ici : le but est de faire passer du DDL
    // depuis un environnement dont on ne maîtrise pas le magasin d'AC.
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 15000,
  });
  await client.connect();
  console.log('• transport : pg (TCP + TLS)');
  return async (statement) => {
    const result = await client.query(statement);
    return result.rows || [];
  };
}

let runner;
try {
  runner = await makeRunner();
} catch (error) {
  console.error('✗ connexion impossible :', error?.message || error);
  process.exit(1);
}

let applied = 0;
let pending = 0;

/**
 * Le type de boutique Service a été retiré du produit (migration 0055).
 *
 * Sur une base qui a déjà connu la fonctionnalité, les sondes des migrations
 * 0041 à 0054 ne trouvent plus leurs tables : elles seraient rejouées. On
 * vérifie donc une fois, avant la boucle, que la verticale a bien disparu —
 * `stores` existant déjà, ce n'est pas une base neuve.
 */
const serviceVerticalRemoved =
  (await runner(
    `SELECT 1 WHERE to_regclass('service_offerings') IS NULL
       AND to_regclass('stores') IS NOT NULL`,
  )).length > 0;

for (const migration of MIGRATIONS) {
  if (migration.feature === 'service' && serviceVerticalRemoved) {
    console.log(`= ${migration.file} — caduque (type Service retiré)`);
    continue;
  }

  const filePath = path.resolve('drizzle', migration.file);
  if (!fs.existsSync(filePath)) {
    console.error(`✗ fichier introuvable : ${migration.file}`);
    process.exit(1);
  }

  const existing = await runner(migration.probe);
  if (existing.length > 0) {
    console.log(`= ${migration.file} — déjà appliquée (${migration.describe})`);
    continue;
  }

  pending += 1;
  if (dryRun) {
    console.log(`→ ${migration.file} — À APPLIQUER (${migration.describe})`);
    continue;
  }

  const statements = splitSqlStatements(fs.readFileSync(filePath, 'utf8')).filter((statement) =>
    statement.trim(),
  );
  for (const statement of statements) {
    await runner(statement);
  }
  applied += 1;
  console.log(`✔ ${migration.file} appliquée (${statements.length} instruction(s))`);
}

if (typeof runner.close === 'function') await runner.close();

if (dryRun) {
  console.log(
    pending === 0
      ? '✓ Base à jour : aucune migration à appliquer.'
      : `→ ${pending} migration(s) à appliquer.`,
  );
} else {
  console.log(
    applied === 0
      ? '✓ Base à jour : aucune migration à appliquer.'
      : `✓ ${applied} migration(s) appliquée(s).`,
  );
}
