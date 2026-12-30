/**
 * Livraison numérique : envoi de l'e-mail « vos fichiers sont prêts ».
 *
 * Le lien de téléchargement ne sert à rien tant que la commande n'est pas
 * payée (`/api/digital/<token>` refuse une commande non réglée). Une commande à
 * encaisser à la livraison peut tout de même contenir un fichier : son e-mail de
 * confirmation dit alors que le lien s'ouvrira au paiement, et ce bouton mort
 * n'est plus jamais recliqué une fois l'argent remis.
 *
 * Ce module envoie le bon e-mail **au passage à « payé »**, une seule fois par
 * droit (`access_email_sent_at`), quel que soit le fournisseur de paiement —
 * y compris depuis un webhook rejoué. Pour un paiement en ligne, la
 * confirmation de commande elle-même part à ce moment-là (voir
 * `src/lib/order-notices.ts`) : rien n'annonce une vente avant l'encaissement.
 */

import { db } from '@/db'
import { digitalBookings, digitalEntitlements, orders, products, stores } from '@/db/schema'
import { and, desc, eq, gte, inArray, isNull, lt, sql } from 'drizzle-orm'
import { notify } from '@/lib/notifications'
import { orderEmailProducts } from '@/lib/email'
import {
  DIGITAL_EXPIRED_ACTION,
  DIGITAL_EXPIRED_LABEL,
  DIGITAL_KINDS,
  DIGITAL_MISSING_DELIVERY,
  DIGITAL_MISSING_DELIVERY_ACTION,
  DIGITAL_MISSING_NOUN,
  DIGITAL_NOT_CREATED,
  DIGITAL_NOT_CREATED_ACTION,
  digitalMailCopy,
  normalizeDigitalKind,
  type DigitalKind,
} from '@/lib/digital-cta'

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

  /*
   * Une seule nature possible dans la plupart des commandes : c'est elle qui
   * décide du mot juste. Deux natures mélangées retombent sur « contenu »,
   * jamais sur « fichiers ».
   */
  const kinds = new Set(granted.map((row) => normalizeDigitalKind(row.kind)))
  const soleKind = kinds.size === 1 ? [...kinds][0] : null
  const unit = soleKind ? DIGITAL_KINDS[soleKind].unit : 'contenu'
  const productName =
    downloads.length === 1
      ? downloads[0].name
      : `${downloads.length} ${unit}${unit.endsWith('s') ? '' : 's'}`
  const mail = digitalMailCopy(soleKind ?? 'file')

  const places = order.storeName ? ` chez ${order.storeName}` : ''
  const bodyByKind: Record<DigitalKind, string> = {
    file: `Votre achat${places} est disponible : ${productName}.`,
    access: `Votre accès${places} est actif : ${productName}.`,
    rental: `Votre location${places} est ouverte : ${productName}.`,
    booking: `Votre rendez-vous${places} est enregistré : ${productName}.`,
    preorder: `Votre précommande${places} est enregistrée : ${productName}. L’accès s’ouvrira à la sortie.`,
    license: `Votre licence${places} est disponible : ${productName}.`,
  }
  const wording = {
    title: mail.title,
    body: bodyByKind[soleKind ?? 'file'],
  }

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
      /* Une seule source pour l'e-mail, le push et le libellé de l'événement. */
      digitalKind: soleKind ?? 'file',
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
    | 'missing-delivery'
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
    /**
     * Libellé du bouton quand le verbe générique ne dit pas la vérité
     * (« Créer le lien » pour un rendez-vous, « Retrait + 30 j » pour un
     * fichier, « Prolonger 30 j » pour un accès).
     */
    actionLabel?: string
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
    /** Nature vendue : décide du mot employé par le rappel. */
    kind: DigitalKind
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
    counts: { 'email-pending': 0, 'no-rights': 0, 'missing-delivery': 0, expired: 0, quota: 0, unpaid: 0 },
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
                    productName: sql<string>`COALESCE(${products.name}, 'Achat numérique')`,
                    email: sql<string>`COALESCE(${orders.buyerEmail}, '')`,
                    date: orders.date,
                    kind: digitalEntitlements.kind,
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

            // 2. Commande numérique payée sans aucun droit : rien à ouvrir.
            db
                .select({
                    orderId: orders.id,
                    email: sql<string>`COALESCE(${orders.buyerEmail}, '')`,
                    date: orders.date,
                    // Plusieurs lignes = plusieurs natures ; la première nomme
                    // l'alerte, les autres restent visibles dans la commande.
                    kind: sql<string>`COALESCE((
                        SELECT p.digital_kind FROM order_items oi
                          JOIN products p ON p.id = oi.product_id
                         WHERE oi.order_id = ${orders.id}
                           AND COALESCE(p.business_type, 'digital') = 'digital'
                         LIMIT 1
                    ), 'file')`,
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

            // 3. Fiche publiée dont la livraison manque. Ce qui « manque »
            //    dépend de la nature : un fichier pour un fichier ou une
            //    précommande, un lien pour un accès ou une location, une clé
            //    disponible pour une licence. Signaler « fichier manquant » à
            //    un vendeur d'accès était un faux problème.
            db
                .select({
                    productId: products.id,
                    name: products.name,
                    kind: products.digitalKind,
                    total: sql<number>`count(*) OVER ()`,
                })
                .from(products)
                .where(and(
                    eq(products.storeId, storeId),
                    sql`COALESCE(${products.businessType}, 'digital') = 'digital'`,
                    sql`COALESCE(${products.isOnline}, true) = true`,
                    sql`(
                        (COALESCE(${products.digitalKind}, 'file') IN ('file', 'preorder')
                            AND (${products.digitalFileKey} IS NULL OR ${products.digitalFileKey} = ''))
                        OR (COALESCE(${products.digitalKind}, 'file') IN ('access', 'rental')
                            AND COALESCE(jsonb_array_length(${products.digitalLinks}), 0) = 0
                            AND (${products.digitalJoinUrl} IS NULL OR ${products.digitalJoinUrl} = ''))
                        OR (COALESCE(${products.digitalKind}, 'file') = 'license'
                            AND NOT EXISTS (
                                SELECT 1 FROM digital_license_keys k
                                 WHERE k.product_id = ${products.id} AND k.status = 'available'
                            ))
                    )`,
                ))
                .limit(SAMPLE),

            // 4. Échéance dépassée : le clic ne donne plus rien. La date qui
            //    compte dépend de la nature — fenêtre de retrait d'un fichier,
            //    durée d'un accès, créneau d'un rendez-vous.
            db
                .select({
                    entitlementId: digitalEntitlements.id,
                    orderId: orders.id,
                    productName: sql<string>`COALESCE(${products.name}, 'Achat numérique')`,
                    email: sql<string>`COALESCE(${orders.buyerEmail}, '')`,
                    date: orders.date,
                    kind: digitalEntitlements.kind,
                    total: sql<number>`count(*) OVER ()`,
                })
                .from(digitalEntitlements)
                .innerJoin(orders, eq(orders.id, digitalEntitlements.orderId))
                .leftJoin(products, eq(products.id, digitalEntitlements.productId))
                .leftJoin(digitalBookings, eq(digitalBookings.id, digitalEntitlements.bookingId))
                .where(and(
                    eq(digitalEntitlements.storeId, storeId),
                    paid,
                    isNull(digitalEntitlements.revokedAt),
                    sql`(
                        (COALESCE(${digitalEntitlements.kind}, 'file') IN ('access', 'rental', 'community', 'event', 'session')
                            AND ${digitalEntitlements.accessUntil} IS NOT NULL
                            AND ${digitalEntitlements.accessUntil} < NOW())
                        OR (COALESCE(${digitalEntitlements.kind}, 'file') = 'booking'
                            AND ${digitalBookings.startsAt} IS NOT NULL
                            AND ${digitalBookings.startsAt} < NOW())
                        OR (COALESCE(${digitalEntitlements.kind}, 'file') IN ('file', 'preorder', 'license')
                            AND ${digitalEntitlements.expiresAt} IS NOT NULL
                            AND ${digitalEntitlements.expiresAt} < NOW())
                    )`,
                    gte(orders.date, since90),
                ))
                .orderBy(desc(orders.date))
                .limit(SAMPLE),

            // 5. Quota atteint : le lien est valide, mais le compteur est à zéro.
            db
                .select({
                    entitlementId: digitalEntitlements.id,
                    orderId: orders.id,
                    productName: sql<string>`COALESCE(${products.name}, 'Achat numérique')`,
                    email: sql<string>`COALESCE(${orders.buyerEmail}, '')`,
                    downloads: digitalEntitlements.downloadCount,
                    kind: digitalEntitlements.kind,
                    total: sql<number>`count(*) OVER ()`,
                })
                .from(digitalEntitlements)
                .innerJoin(orders, eq(orders.id, digitalEntitlements.orderId))
                .innerJoin(products, eq(products.id, digitalEntitlements.productId))
                .where(and(
                    eq(digitalEntitlements.storeId, storeId),
                    paid,
                    isNull(digitalEntitlements.revokedAt),
                    // Un quota n'existe que pour ce qui se retire : un accès
                    // ou une licence n'ont pas de « téléchargements épuisés ».
                    sql`COALESCE(${digitalEntitlements.kind}, 'file') IN ('file', 'preorder')`,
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
                    productName: sql<string>`COALESCE(${products.name}, 'Achat numérique')`,
                    email: sql<string>`COALESCE(${orders.buyerEmail}, '')`,
                    date: orders.date,
                    kind: digitalEntitlements.kind,
                    total: sql<number>`count(*) OVER ()`,
                })
                .from(digitalEntitlements)
                .innerJoin(orders, eq(orders.id, digitalEntitlements.orderId))
                .leftJoin(products, eq(products.id, digitalEntitlements.productId))
                .where(and(
                    eq(digitalEntitlements.storeId, storeId),
                    paid,
                    isNull(digitalEntitlements.revokedAt),
                    /*
                     * « Jamais ouvert » se juge sur les deux mesures : un
                     * acheteur d'accès ou de licence ne télécharge rien, son
                     * ouverture vit dans le contexte du droit. Ne regarder que
                     * `download_count` relançait des acheteurs déjà venus.
                     */
                    eq(digitalEntitlements.downloadCount, 0),
                    sql`COALESCE(${digitalEntitlements.context} ->> 'opens', '0') IN ('0', '')`,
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
            'missing-delivery': total(missingFiles[0]?.total),
            expired: total(expired[0]?.total),
            quota: total(quota[0]?.total),
            unpaid: total(unpaid[0]?.total),
        } as Record<DigitalAlertKind, number>

        const items: DigitalAlert[] = [
            ...noRights.map((row): DigitalAlert => {
                const kind = normalizeDigitalKind(row.kind)
                return {
                    kind: 'no-rights',
                    id: `no-rights-${row.orderId}`,
                    title: `Commande payée, ${DIGITAL_NOT_CREATED[kind]}`,
                    detail: `${row.email || 'acheteur sans e-mail'} · payé il y a ${daysSince(row.date)} j · commande ${row.orderId.slice(0, 8).toUpperCase()}`,
                    action: 'grant',
                    actionLabel: DIGITAL_NOT_CREATED_ACTION[kind],
                    orderId: row.orderId,
                }
            }),
            ...missingFiles.map((row): DigitalAlert => {
                const kind = normalizeDigitalKind(row.kind)
                const copy = DIGITAL_MISSING_DELIVERY[kind]
                return {
                    kind: 'missing-delivery',
                    id: `missing-delivery-${row.productId}`,
                    title: `${row.name} : ${copy.title}`,
                    detail: copy.detail,
                    action: 'upload',
                    actionLabel: DIGITAL_MISSING_DELIVERY_ACTION[kind],
                    productId: row.productId,
                }
            }),
            ...emailPending.map((row): DigitalAlert => {
                const kind = normalizeDigitalKind(row.kind)
                return {
                    kind: 'email-pending',
                    id: `email-pending-${row.entitlementId}`,
                    title: `${row.productName} : rien n’a été envoyé`,
                    detail: `${row.email || 'acheteur sans e-mail'} · payé il y a ${daysSince(row.date)} j · l’acheteur n’a reçu ni e-mail ni ${DIGITAL_MISSING_NOUN[kind]}`,
                    action: 'resend',
                    orderId: row.orderId,
                    entitlementId: row.entitlementId,
                }
            }),
            ...expired.map((row): DigitalAlert => {
                const kind = normalizeDigitalKind(row.kind)
                // Un créneau passé ne se prolonge pas : on rouvre la commande.
                const booking = kind === 'booking'
                return {
                    kind: 'expired',
                    id: `expired-${row.entitlementId}`,
                    title: `${row.productName} : ${DIGITAL_EXPIRED_LABEL[kind]}`,
                    detail: `${row.email || 'acheteur sans e-mail'} · ${
                        booking
                            ? 'la date du rendez-vous est passée'
                            : kind === 'access' || kind === 'rental'
                                ? 'la durée vendue est écoulée, le clic ne donne plus rien'
                                : 'le clic renvoie « ce contenu n’est plus disponible »'
                    }`,
                    action: booking ? 'order' : 'extend',
                    actionLabel: DIGITAL_EXPIRED_ACTION[kind],
                    orderId: row.orderId,
                    entitlementId: row.entitlementId,
                }
            }),
            ...quota.map((row): DigitalAlert => {
                const kind = normalizeDigitalKind(row.kind)
                return {
                    kind: 'quota',
                    id: `quota-${row.entitlementId}`,
                    title: `${row.productName} : retraits épuisés`,
                    detail: `${row.email || 'acheteur sans e-mail'} · ${row.downloads} retrait${Number(row.downloads) > 1 ? 's' : ''} sur ${DIGITAL_KINDS[kind].unit}`,
                    action: 'quota',
                    actionLabel: '5 retraits de plus',
                    orderId: row.orderId,
                    entitlementId: row.entitlementId,
                }
            }),
            ...unpaid.map((row): DigitalAlert => ({
                kind: 'unpaid',
                id: `unpaid-${row.orderId}`,
                title: 'Paiement en attente, contenu toujours fermé',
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
                kind: normalizeDigitalKind(row.kind),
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
