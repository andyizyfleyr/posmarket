/**
 * Livraison numérique : envoi de l'e-mail « vos fichiers sont prêts ».
 *
 * Le lien de téléchargement ne sert à rien tant que la commande n'est pas
 * payée (`/api/digital/<token>` refuse une commande non réglée). Or l'e-mail de
 * confirmation part à la **création** de la commande : avec Mobile Money,
 * l'acheteur reçoit donc un bouton qui répond « pas encore réglé », paie
 * quelques secondes plus tard, et n'est plus jamais relancé.
 *
 * Ce module envoie le bon e-mail **au passage à « payé »**, une seule fois par
 * droit (`access_email_sent_at`), quel que soit le fournisseur de paiement —
 * y compris depuis un webhook rejoué.
 */

import { db } from '@/db'
import { digitalEntitlements, orders, products, stores } from '@/db/schema'
import { and, desc, eq, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm'
import { notify } from '@/lib/notifications'
import { orderEmailProducts } from '@/lib/email'

export type DigitalAccessEmailResult =
  | { ok: true; sent: boolean; reason?: string }
  | { ok: false; reason: string }

const shortId = (orderId: string) => orderId.slice(0, 8).toUpperCase()

/**
 * Envoie (ou renvoie) les liens de téléchargement d'une commande.
 *
 * `force` sert au bouton « Renvoyer le lien » du vendeur : on ne tient plus
 * compte de `access_email_sent_at`, mais on ne crée jamais de doublon d'e-mail
 * (chaque appel force correspond à un geste explicite).
 */
export async function sendDigitalAccessEmail(
  orderId: string,
  options: { force?: boolean } = {},
): Promise<DigitalAccessEmailResult> {
  if (!orderId) return { ok: false, reason: 'order' }

  const [order] = await db
    .select({
      id: orders.id,
      paymentStatus: orders.paymentStatus,
      total: orders.total,
      buyerEmail: orders.buyerEmail,
      buyerUserId: orders.buyerUserId,
      storeName: stores.name,
      storeSlug: stores.slug,
    })
    .from(orders)
    .leftJoin(stores, eq(stores.id, orders.storeId))
    .where(eq(orders.id, orderId))
    .limit(1)

  if (!order) return { ok: false, reason: 'order' }
  if (String(order.paymentStatus || '').toUpperCase() !== 'PAID') {
    return { ok: false, reason: 'unpaid' }
  }

  const email = String(order.buyerEmail || '').trim()
  if (!email) return { ok: false, reason: 'no-email' }

  const granted = await db
    .select({
      id: digitalEntitlements.id,
      productId: digitalEntitlements.productId,
      sentAt: digitalEntitlements.accessEmailSentAt,
      kind: digitalEntitlements.kind,
      licenseKey: digitalEntitlements.licenseKey,
      accessUntil: digitalEntitlements.accessUntil,
    })
    .from(digitalEntitlements)
    .where(and(eq(digitalEntitlements.orderId, orderId), isNull(digitalEntitlements.revokedAt)))

  if (granted.length === 0) return { ok: true, sent: false, reason: 'no-entitlement' }

  const pending = options.force ? granted : granted.filter((row) => !row.sentAt)
  if (pending.length === 0) return { ok: true, sent: false, reason: 'already-sent' }

  // Les liens sont construits par le même chargeur que les autres e-mails de
  // commande : une seule source de vérité pour l'URL et le nom du fichier.
  const items = await orderEmailProducts(orderId)
  /*
   * On ne garde que les liens encore valables : un produit révoqué ne doit pas
   * figurer dans un e-mail renvoyé, sinon l'acheteur clique sur un lien mort.
   */
  const liveProductIds = new Set(granted.map((row) => row.productId).filter((id): id is string => !!id))
  const downloads = items.filter(
    (item) => !!item.downloadUrl && !!item.productId && liveProductIds.has(item.productId),
  )
  if (downloads.length === 0) {
    // Produit supprimé ou fichier retiré entre-temps : rien à envoyer, et il
    // ne faut pas marquer l'envoi comme fait — le vendeur doit le voir.
    return { ok: false, reason: 'no-file' }
  }

  const productName = downloads.length === 1 ? downloads[0].name : `${downloads.length} fichiers`

  /*
   * Le même envoi sert les huit natures d'offre : seul le vocabulaire change.
   * Annoncer « vos fichiers sont prêts » à un acheteur de rendez-vous ou de
   * licence était faux, et l'incitait à chercher un fichier inexistant.
   */
  const kinds = new Set(
    granted.map((row) => String(row.kind || 'file').toLowerCase()),
  )
  const soleKind = kinds.size === 1 ? [...kinds][0] : null
  const t = {
    file: {
      title: 'Vos fichiers sont prêts',
      body: `Votre achat${order.storeName ? ` chez ${order.storeName}` : ''} est disponible : ${productName}.`,
    },
    access: {
      title: 'Votre accès est ouvert',
      body: `Votre accès${order.storeName ? ` chez ${order.storeName}` : ''} est actif : ${productName}.`,
    },
    rental: {
      title: 'Votre location commence',
      body: `Votre location${order.storeName ? ` chez ${order.storeName}` : ''} est ouverte : ${productName}.`,
    },
    booking: {
      title: 'Votre rendez-vous est confirmé',
      body: `Votre rendez-vous${order.storeName ? ` chez ${order.storeName}` : ''} est enregistré : ${productName}.`,
    },
    event: {
      title: 'Votre place est confirmée',
      body: `Votre inscription${order.storeName ? ` chez ${order.storeName}` : ''} est confirmée : ${productName}.`,
    },
    preorder: {
      title: 'Votre précommande est enregistrée',
      body: `Votre précommande${order.storeName ? ` chez ${order.storeName}` : ''} est enregistrée : ${productName}. L’accès s’ouvrira à la sortie.`,
    },
    license: {
      title: 'Votre clé de licence est prête',
      body: `Votre licence${order.storeName ? ` chez ${order.storeName}` : ''} est disponible : ${productName}.`,
    },
    community: {
      title: 'Votre invitation est prête',
      body: `Votre invitation${order.storeName ? ` chez ${order.storeName}` : ''} vous attend : ${productName}.`,
    },
  } as const
  const wording = soleKind && soleKind in t ? t[soleKind as keyof typeof t] : t.file

  /* La clé et la date de fin sont dans le corps : l'acheteur n'a pas besoin
     d'ouvrir un lien pour savoir ce qu'il a acheté. */
  const key = granted.find((row) => !!row.licenseKey)?.licenseKey
  const until = granted.find((row) => !!row.accessUntil)?.accessUntil
  const extraBits: string[] = []
  if (key) extraBits.push(`Clé : ${key}`)
  if (until) {
    extraBits.push(
      `Accès jusqu’au ${new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'Africa/Porto-Novo' }).format(new Date(until))}`,
    )
  }
  const body = extraBits.length > 0 ? `${wording.body} ${extraBits.join(' · ')}.` : wording.body

  await notify({
    userId: order.buyerUserId || null,
    email,
    eventType: 'ACCES_FICHIER',
    title: wording.title,
    body,
    emailData: {
      order: shortId(orderId),
      orderId,
      store: order.storeName || '',
      storeSlug: order.storeSlug || '',
      total: new Intl.NumberFormat('fr-FR').format(Number(order.total) || 0),
      items: downloads.length,
      products: downloads,
    },
  })

  await db
    .update(digitalEntitlements)
    .set({ accessEmailSentAt: new Date() })
    .where(inArray(digitalEntitlements.id, pending.map((row) => row.id)))
    .catch(() => undefined)

  return { ok: true, sent: true }
}

/**
 * Expiration par défaut des liens d'une boutique.
 *
 * Le réglage vit dans `stores.settings` (`digitalLinkExpiryDays`) : 0 ou absent
 * signifie « sans expiration ». Renvoie `null` dans ce cas.
 */
export function digitalExpiryFromSettings(
  settings: unknown,
  now: Date = new Date(),
): Date | null {
  const days = Number((settings as { digitalLinkExpiryDays?: unknown } | null)?.digitalLinkExpiryDays)
  if (!Number.isFinite(days) || days <= 0) return null
  return new Date(now.getTime() + Math.min(days, 3650) * 24 * 60 * 60 * 1000)
}

/** Lit le réglage d'expiration de plusieurs boutiques en une requête. */
export async function digitalExpiryByStore(
  storeIds: string[],
): Promise<Record<string, Date | null>> {
  const unique = Array.from(new Set(storeIds.filter(Boolean)))
  if (unique.length === 0) return {}
  const rows = await db
    .select({ id: stores.id, settings: stores.settings })
    .from(stores)
    .where(inArray(stores.id, unique))
    .catch(() => [])
  const out: Record<string, Date | null> = {}
  for (const row of rows) out[row.id] = digitalExpiryFromSettings(row.settings)
  return out
}

/** Produits numériques d'une boutique, pour les compteurs de l'inventaire. */
export async function digitalProductStats(storeId: string) {
  const rows = await db
    .select({
      productId: digitalEntitlements.productId,
      entitlements: digitalEntitlements.id,
      downloads: digitalEntitlements.downloadCount,
    })
    .from(digitalEntitlements)
    .innerJoin(products, eq(products.id, digitalEntitlements.productId))
    .where(eq(digitalEntitlements.storeId, storeId))
    .catch(() => [])

  const map: Record<string, { entitlements: number; downloads: number }> = {}
  for (const row of rows) {
    if (!row.productId) continue
    const entry = map[row.productId] || (map[row.productId] = { entitlements: 0, downloads: 0 })
    entry.entitlements += 1
    entry.downloads += Number(row.downloads) || 0
  }
  return map
}


/* -------------------------------------------------------------------------
 * « À traiter maintenant » : ce qui empêche réellement un acheteur de
 * recevoir son fichier.
 *
 * La première version était fausse sur trois points :
 *
 *  1. elle filtrait sur la période choisie dans le tableau de bord — or une
 *     livraison cassée n'est pas une métrique de période : elle disparaissait
 *     dès qu'on regardait « aujourd'hui » ;
 *  2. elle comptait « payé mais jamais téléchargé » comme un blocage, alors
 *     qu'un acheteur qui a reçu son lien il y a dix minutes n'a simplement pas
 *     encore cliqué ;
 *  3. elle lisait les commandes déjà chargées côté client (plafonnées, sans
 *     les fichiers non publiés), donc les comptes affichés étaient faux.
 *
 * Ici, chaque catégorie vient d'une requête dédiée sur l'état réel, avec le
 * total exact (`count(*) over ()`) et un échantillon borné à afficher.
 * ---------------------------------------------------------------------- */

export type DigitalAlertKind =
    | 'email-pending'
    | 'no-rights'
    | 'missing-file'
    | 'expired'
    | 'quota'
    | 'unpaid'

export type DigitalAlertAction = 'resend' | 'grant' | 'upload' | 'extend' | 'quota' | 'order'

export type DigitalAlert = {
    kind: DigitalAlertKind
    /** Clé stable pour React (catégorie + identifiant). */
    id: string
    title: string
    detail: string
    action: DigitalAlertAction
    orderId?: string | null
    entitlementId?: string | null
    productId?: string | null
}

export type DigitalRelance = {
    orderId: string
    entitlementId: string
    productName: string
    email: string
    days: number
}

export type DigitalAlerts = {
    items: DigitalAlert[]
    counts: Record<DigitalAlertKind, number>
    total: number
    relance: DigitalRelance[]
    relanceTotal: number
}

const EMPTY_ALERTS: DigitalAlerts = {
    items: [],
    counts: { 'email-pending': 0, 'no-rights': 0, 'missing-file': 0, expired: 0, quota: 0, unpaid: 0 },
    total: 0,
    relance: [],
    relanceTotal: 0,
}

const SAMPLE = 4
const day = 86_400_000

/** `count(*) over ()` revient en bigint : on le ramène à un nombre sûr. */
function total(value: unknown): number {
    const parsed = Number(value)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
}

function daysSince(date: Date | string | null): number {
    if (!date) return 0
    const time = new Date(date).getTime()
    if (!Number.isFinite(time)) return 0
    return Math.max(0, Math.floor((Date.now() - time) / day))
}

export async function digitalDeliveryAlerts(storeId: string): Promise<DigitalAlerts> {
    if (!storeId) return EMPTY_ALERTS

    const now = Date.now()
    const since30 = new Date(now - 30 * day)
    const since90 = new Date(now - 90 * day)
    const olderThan24h = new Date(now - day)
    const olderThan48h = new Date(now - 2 * day)
    const paid = sql`UPPER(COALESCE(${orders.paymentStatus}, '')) = 'PAID'`
    /*
     * Un produit sans `business_type` (fiche antérieure à la colonne) reste un
     * fichier dans une boutique numérique : le traiter comme physique ferait
     * disparaître précisément les cas qu'on cherche à réparer.
     */
    const paidDigitalOrder = sql`(
        UPPER(COALESCE(${orders.paymentStatus}, '')) = 'PAID'
        AND EXISTS (
            SELECT 1 FROM order_items oi
              JOIN products p ON p.id = oi.product_id
             WHERE oi.order_id = ${orders.id}
               AND COALESCE(p.business_type, 'digital') = 'digital'
        )
    )`

    try {
        const [emailPending, noRights, missingFiles, expired, quota, unpaid, relance] = await Promise.all([
            // 1. Droit payé dont l'e-mail n'est jamais parti : l'acheteur n'a
            //    aucun lien, seulement son reçu.
            db
                .select({
                    entitlementId: digitalEntitlements.id,
                    orderId: orders.id,
                    productName: sql<string>`COALESCE(${products.name}, 'Fichier')`,
                    email: sql<string>`COALESCE(${orders.buyerEmail}, '')`,
                    date: orders.date,
                    total: sql<number>`count(*) OVER ()`,
                })
                .from(digitalEntitlements)
                .innerJoin(orders, eq(orders.id, digitalEntitlements.orderId))
                .leftJoin(products, eq(products.id, digitalEntitlements.productId))
                .where(and(
                    eq(digitalEntitlements.storeId, storeId),
                    paid,
                    isNull(digitalEntitlements.revokedAt),
                    isNull(digitalEntitlements.accessEmailSentAt),
                    gte(orders.date, since90),
                ))
                .orderBy(desc(orders.date))
                .limit(SAMPLE),

            // 2. Commande payée d'un fichier sans aucun droit : rien à ouvrir.
            db
                .select({
                    orderId: orders.id,
                    email: sql<string>`COALESCE(${orders.buyerEmail}, '')`,
                    date: orders.date,
                    total: sql<number>`count(*) OVER ()`,
                })
                .from(orders)
                .where(and(
                    eq(orders.storeId, storeId),
                    paidDigitalOrder,
                    sql`NOT EXISTS (SELECT 1 FROM digital_entitlements e WHERE e.order_id = ${orders.id})`,
                    gte(orders.date, since90),
                ))
                .orderBy(desc(orders.date))
                .limit(SAMPLE),

            // 3. Fiche publiée sans fichier : la page produit promet un
            //    téléchargement qui n'existe pas.
            db
                .select({
                    productId: products.id,
                    name: products.name,
                    total: sql<number>`count(*) OVER ()`,
                })
                .from(products)
                .where(and(
                    eq(products.storeId, storeId),
                    sql`COALESCE(${products.businessType}, 'digital') = 'digital'`,
                    sql`COALESCE(${products.isOnline}, true) = true`,
                    or(isNull(products.digitalFileKey), eq(products.digitalFileKey, '')),
                ))
                .limit(SAMPLE),

            // 4. Lien expiré : le clic renvoie « ce lien a expiré ».
            db
                .select({
                    entitlementId: digitalEntitlements.id,
                    orderId: orders.id,
                    productName: sql<string>`COALESCE(${products.name}, 'Fichier')`,
                    email: sql<string>`COALESCE(${orders.buyerEmail}, '')`,
                    date: orders.date,
                    total: sql<number>`count(*) OVER ()`,
                })
                .from(digitalEntitlements)
                .innerJoin(orders, eq(orders.id, digitalEntitlements.orderId))
                .leftJoin(products, eq(products.id, digitalEntitlements.productId))
                .where(and(
                    eq(digitalEntitlements.storeId, storeId),
                    paid,
                    isNull(digitalEntitlements.revokedAt),
                    sql`${digitalEntitlements.expiresAt} IS NOT NULL AND ${digitalEntitlements.expiresAt} < NOW()`,
                    gte(orders.date, since90),
                ))
                .orderBy(desc(orders.date))
                .limit(SAMPLE),

            // 5. Quota atteint : le lien est valide, mais le compteur est à zéro.
            db
                .select({
                    entitlementId: digitalEntitlements.id,
                    orderId: orders.id,
                    productName: sql<string>`COALESCE(${products.name}, 'Fichier')`,
                    email: sql<string>`COALESCE(${orders.buyerEmail}, '')`,
                    downloads: digitalEntitlements.downloadCount,
                    total: sql<number>`count(*) OVER ()`,
                })
                .from(digitalEntitlements)
                .innerJoin(orders, eq(orders.id, digitalEntitlements.orderId))
                .innerJoin(products, eq(products.id, digitalEntitlements.productId))
                .where(and(
                    eq(digitalEntitlements.storeId, storeId),
                    paid,
                    isNull(digitalEntitlements.revokedAt),
                    sql`(${digitalEntitlements.expiresAt} IS NULL OR ${digitalEntitlements.expiresAt} > NOW())`,
                    sql`COALESCE(${digitalEntitlements.maxDownloads}, ${products.digitalMaxDownloads}, 0) > 0`,
                    sql`${digitalEntitlements.downloadCount} >= COALESCE(${digitalEntitlements.maxDownloads}, ${products.digitalMaxDownloads}, 0)`,
                    gte(orders.date, since30),
                ))
                .orderBy(desc(orders.date))
                .limit(SAMPLE),

            // 6. Paiement en attente depuis plus de 24 h : le lien reste fermé.
            db
                .select({
                    orderId: orders.id,
                    email: sql<string>`COALESCE(${orders.buyerEmail}, '')`,
                    date: orders.date,
                    total: sql<number>`count(*) OVER ()`,
                })
                .from(orders)
                .where(and(
                    eq(orders.storeId, storeId),
                    sql`UPPER(COALESCE(${orders.paymentStatus}, '')) <> 'PAID'`,
                    sql`UPPER(COALESCE(${orders.status}, '')) NOT IN ('CANCELLED', 'ANNULEE', 'REFUNDED', 'REMBOURSEE')`,
                    sql`EXISTS (
                        SELECT 1 FROM order_items oi
                          JOIN products p ON p.id = oi.product_id
                         WHERE oi.order_id = ${orders.id}
                           AND COALESCE(p.business_type, 'digital') = 'digital'
                    )`,
                    lt(orders.date, olderThan24h),
                    gte(orders.date, since30),
                ))
                .orderBy(desc(orders.date))
                .limit(SAMPLE),

            // 7. Relance commerciale (hors blocage) : lien reçu, jamais ouvert.
            db
                .select({
                    orderId: orders.id,
                    entitlementId: digitalEntitlements.id,
                    productName: sql<string>`COALESCE(${products.name}, 'Fichier')`,
                    email: sql<string>`COALESCE(${orders.buyerEmail}, '')`,
                    date: orders.date,
                    total: sql<number>`count(*) OVER ()`,
                })
                .from(digitalEntitlements)
                .innerJoin(orders, eq(orders.id, digitalEntitlements.orderId))
                .leftJoin(products, eq(products.id, digitalEntitlements.productId))
                .where(and(
                    eq(digitalEntitlements.storeId, storeId),
                    paid,
                    isNull(digitalEntitlements.revokedAt),
                    eq(digitalEntitlements.downloadCount, 0),
                    sql`${digitalEntitlements.accessEmailSentAt} IS NOT NULL`,
                    lt(orders.date, olderThan48h),
                    gte(orders.date, since30),
                ))
                .orderBy(desc(orders.date))
                .limit(5),
        ])

        const counts = {
            'email-pending': total(emailPending[0]?.total),
            'no-rights': total(noRights[0]?.total),
            'missing-file': total(missingFiles[0]?.total),
            expired: total(expired[0]?.total),
            quota: total(quota[0]?.total),
            unpaid: total(unpaid[0]?.total),
        } as Record<DigitalAlertKind, number>

        const items: DigitalAlert[] = [
            ...noRights.map((row): DigitalAlert => ({
                kind: 'no-rights',
                id: `no-rights-${row.orderId}`,
                title: 'Commande payée, aucun lien de téléchargement',
                detail: `${row.email || 'acheteur sans e-mail'} · payé il y a ${daysSince(row.date)} j · commande ${row.orderId.slice(0, 8).toUpperCase()}`,
                action: 'grant',
                orderId: row.orderId,
            })),
            ...missingFiles.map((row): DigitalAlert => ({
                kind: 'missing-file',
                id: `missing-file-${row.productId}`,
                title: `${row.name} : fiche en ligne sans fichier`,
                detail: 'La page produit est achetable mais le téléchargement renvoie une erreur.',
                action: 'upload',
                productId: row.productId,
            })),
            ...emailPending.map((row): DigitalAlert => ({
                kind: 'email-pending',
                id: `email-pending-${row.entitlementId}`,
                title: `${row.productName} : lien jamais envoyé`,
                detail: `${row.email || 'acheteur sans e-mail'} · payé il y a ${daysSince(row.date)} j · aucun e-mail parti`,
                action: 'resend',
                orderId: row.orderId,
                entitlementId: row.entitlementId,
            })),
            ...expired.map((row): DigitalAlert => ({
                kind: 'expired',
                id: `expired-${row.entitlementId}`,
                title: `${row.productName} : lien expiré`,
                detail: `${row.email || 'acheteur sans e-mail'} · le clic renvoie « lien expiré »`,
                action: 'extend',
                orderId: row.orderId,
                entitlementId: row.entitlementId,
            })),
            ...quota.map((row): DigitalAlert => ({
                kind: 'quota',
                id: `quota-${row.entitlementId}`,
                title: `${row.productName} : téléchargements épuisés`,
                detail: `${row.email || 'acheteur sans e-mail'} · ${row.downloads} téléchargement(s) consommé(s)`,
                action: 'quota',
                orderId: row.orderId,
                entitlementId: row.entitlementId,
            })),
            ...unpaid.map((row): DigitalAlert => ({
                kind: 'unpaid',
                id: `unpaid-${row.orderId}`,
                title: 'Paiement en attente, fichier toujours fermé',
                detail: `${row.email || 'acheteur sans e-mail'} · en attente depuis ${daysSince(row.date)} j`,
                action: 'order',
                orderId: row.orderId,
            })),
        ]

        return {
            items,
            counts,
            total: Object.values(counts).reduce((sum, value) => sum + value, 0),
            relance: relance.map((row) => ({
                orderId: row.orderId,
                entitlementId: row.entitlementId,
                productName: row.productName,
                email: row.email,
                days: daysSince(row.date),
            })),
            relanceTotal: total(relance[0]?.total),
        }
    } catch (error) {
        // Un tableau de bord ne doit jamais tomber parce qu'une sonde a échoué :
        // les cartes de revenus restent affichables.
        console.error('[digital] état de livraison indisponible', error)
        return EMPTY_ALERTS
    }
}
