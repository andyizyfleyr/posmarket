import { and, desc, eq, inArray, isNotNull, isNull, lte, sql } from 'drizzle-orm'

import { db } from '@/db'
import {
  digitalBookings,
  digitalEntitlements,
  orders,
  products,
  stores,
} from '@/db/schema'
import { digitalEndCopy, normalizeDigitalKind } from '@/lib/digital-cta'
import { digitalDownloadUrl } from '@/lib/digital-link'
import { sendEmail } from '@/lib/email'

/**
 * Livraison d'un achat numérique au moment où l'argent est confirmé.
 *
 * Idempotente : elle peut être appelée par le retour du prestataire, par le
 * webhook, par un cron de rattrapage ou par un « renvoyer le lien » sans
 * jamais doubler une clé, un rendez-vous ou une invitation. Toutes les gardes
 * sont donc des conditions d'écriture (`where … is null`), pas des `if` côté
 * JavaScript.
 *
 * Trois choses sont faites ici, et seulement ici :
 *   1. ouvrir la durée achetée (`access_until` pour un accès ou une location) ;
 *   2. tirer une clé de licence dans le stock du produit ;
 *   3. convertir une place « retenue » en rendez-vous confirmé, et créer
 *      l'invitation d'une communauté.
 *
 * Une précommande n'est pas ouverte : son droit reste `pending` jusqu'à la
 * date de sortie (`runDigitalMaintenance` s'en charge).
 */

type FulfilledKind = ReturnType<typeof normalizeDigitalKind>

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + Math.max(1, Math.round(days)) * 86_400_000)
}

type Context = {
  durationDays?: number
  slotAt?: string
  rentalStartAt?: string
  rentalEndAt?: string
  planLabel?: string
  depositPct?: number
  amount?: number
}

/**
 * Tire une clé libre pour un droit.
 *
 * `FOR UPDATE SKIP LOCKED` : deux paiements simultanés ne peuvent pas recevoir
 * la même clé. Le stock est la seule vérité — une commande sans clé reste
 * « pending-key » et le vendeur voit l'alerte, plutôt qu'un client qui a payé
 * pour rien.
 */
async function assignLicenseKey(entitlementId: string, productId: string): Promise<string | null> {
  const rows = await db.execute(sql`
    UPDATE digital_license_keys
       SET status = 'assigned',
           entitlement_id = ${entitlementId},
           assigned_at = now()
     WHERE id = (
       SELECT id FROM digital_license_keys
        WHERE product_id = ${productId} AND status = 'available'
        ORDER BY created_at ASC
        LIMIT 1
        FOR UPDATE SKIP LOCKED
     )
     RETURNING key
  `)

  const list = (rows as unknown as { rows?: Array<{ key?: string }> }).rows
    || (rows as unknown as Array<{ key?: string }>)
  const key = Array.isArray(list) ? String(list[0]?.key || '') : ''
  if (!key) return null

  await db
    .update(digitalEntitlements)
    .set({ licenseKey: key, status: 'active' })
    .where(eq(digitalEntitlements.id, entitlementId))

  return key
}

export async function fulfilDigitalOrder(orderId: string): Promise<{ fulfilled: number }> {
  if (!orderId) return { fulfilled: 0 }

  const rows = await db
    .select({
      id: digitalEntitlements.id,
      productId: digitalEntitlements.productId,
      storeId: digitalEntitlements.storeId,
      kind: digitalEntitlements.kind,
      bookingId: digitalEntitlements.bookingId,
      status: digitalEntitlements.status,
      accessUntil: digitalEntitlements.accessUntil,
      licenseKey: digitalEntitlements.licenseKey,
      context: digitalEntitlements.context,
      releaseAt: products.digitalReleaseAt,
      joinUrl: products.digitalJoinUrl,
    })
    .from(digitalEntitlements)
    .leftJoin(products, eq(products.id, digitalEntitlements.productId))
    .where(eq(digitalEntitlements.orderId, orderId))
    .catch(() => [])

  if (rows.length === 0) return { fulfilled: 0 }

  let fulfilled = 0
  const now = new Date()

  /*
   * Renouvellement : un abonnement racheté prolonge l'accès existant au lieu de
   * repartir de zéro. On retrouve l'acheteur par l'e-mail de la commande, jamais
   * par le navigateur.
   */
  const [order] = await db
    .select({ email: orders.buyerEmail })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1)
    .catch(() => [])
  const buyerEmail = String(order?.email || '').trim().toLowerCase()

  for (const row of rows) {
    const kind: FulfilledKind = normalizeDigitalKind(row.kind)
    const context = (row.context || {}) as Context

    try {
      /* 1. Durée achetée : accès et location. */
      if ((kind === 'access' || kind === 'rental') && !row.accessUntil) {
        const days = Math.max(1, Number(context.durationDays) || (kind === 'rental' ? 1 : 30))
        /*
         * Location réservée pour plus tard : l'accès court à partir de la date
         * choisie, pas du jour du paiement. Un accès, lui, démarre au paiement.
         */
        const bookedStart = kind === 'rental' && context.rentalStartAt
          ? new Date(String(context.rentalStartAt))
          : null
        let start =
          bookedStart && !Number.isNaN(bookedStart.getTime()) && bookedStart.getTime() > now.getTime()
            ? bookedStart
            : now

        if (kind === 'access' && buyerEmail) {
          const [previous] = await db
            .select({ accessUntil: digitalEntitlements.accessUntil })
            .from(digitalEntitlements)
            .innerJoin(orders, eq(orders.id, digitalEntitlements.orderId))
            .where(
              and(
                eq(digitalEntitlements.productId, String(row.productId)),
                eq(digitalEntitlements.kind, 'access'),
                eq(digitalEntitlements.status, 'active'),
                isNull(digitalEntitlements.revokedAt),
                sql`lower(${orders.buyerEmail}) = ${buyerEmail}`,
                sql`${digitalEntitlements.accessUntil} > ${now.toISOString()}`,
              ),
            )
            .orderBy(desc(digitalEntitlements.accessUntil))
            .limit(1)
            .catch(() => [])
          const end = previous?.accessUntil ? new Date(previous.accessUntil) : null
          if (end && end.getTime() > start.getTime()) start = end
        }
        await db
          .update(digitalEntitlements)
          .set({ accessUntil: addDays(start, days), status: 'active' })
          .where(
            and(
              eq(digitalEntitlements.id, row.id),
              isNull(digitalEntitlements.accessUntil),
            ),
          )
        fulfilled += 1
      }

      /* 2. Clé de licence. */
      if (kind === 'license' && !row.licenseKey) {
        const key = await assignLicenseKey(row.id, String(row.productId))
        if (!key) {
          await db
            .update(digitalEntitlements)
            .set({ status: 'pending' })
            .where(eq(digitalEntitlements.id, row.id))
        } else {
          fulfilled += 1
        }
      }

      /* 3. Rendez-vous (et accès daté) : une place retenue devient confirmée. */
      if (kind === 'booking' || row.bookingId) {
        await db
          .update(digitalBookings)
          .set({ status: 'confirmed' })
          .where(
            and(
              eq(digitalBookings.entitlementId, row.id),
              inArray(digitalBookings.status, ['held']),
            ),
          )
        fulfilled += 1
      }

      /*
       * 4. Accès daté : la place est confirmée quand la réservation existe
       * (créée par le tunnel pour une session). Plus d'invitation séparée :
       * l'accès livre son lien, la réservation porte la date.
       */

      /* 5. Précommande : ouverture automatique si la sortie est déjà passée. */
      if (kind === 'preorder' && row.releaseAt && new Date(row.releaseAt) <= now) {
        await db
          .update(digitalEntitlements)
          .set({ status: 'active' })
          .where(and(eq(digitalEntitlements.id, row.id), eq(digitalEntitlements.status, 'pending')))
        fulfilled += 1
      }
    } catch (error) {
      console.error('[digital] livraison impossible', { orderId, entitlementId: row.id, error })
    }
  }

  return { fulfilled }
}

/**
 * Entretien quotidien : ouvre les précommandes arrivées à échéance et ferme
 * les accès dont la durée est écoulée.
 *
 * Appelé par le cron `/api/cron/notifications` (8 h) — pas de nouveau cron,
 * pas de nouvelle fenêtre de facturation.
 */
/**
 * Rappel de fin d'accès : sept jours avant, une fois, et une seule.
 *
 * Podia envoie ce mail pour ses abonnements ; sans lui, un accès qui s'arrête
 * est vécu comme une panne. `renewal_reminded_at` rend l'envoi unique même si
 * le cron tourne plusieurs fois par jour. Aucun débit automatique : le rappel
 * propose de racheter, il ne prélève rien.
 */
async function sendRenewalReminders(now: Date): Promise<number> {
  const horizon = new Date(now.getTime() + 7 * 86_400_000)
  const due = await db
    .select({
      id: digitalEntitlements.id,
      token: digitalEntitlements.token,
      accessUntil: digitalEntitlements.accessUntil,
      kind: digitalEntitlements.kind,
      orderedAt: orders.date,
      email: orders.buyerEmail,
      productName: products.name,
      storeName: stores.name,
      storeSlug: stores.slug,
    })
    .from(digitalEntitlements)
    .innerJoin(orders, eq(orders.id, digitalEntitlements.orderId))
    .leftJoin(products, eq(products.id, digitalEntitlements.productId))
    .leftJoin(stores, eq(stores.id, digitalEntitlements.storeId))
    .where(
      and(
        eq(digitalEntitlements.status, 'active'),
        inArray(digitalEntitlements.kind, ['access', 'rental']),
        isNull(digitalEntitlements.renewalRemindedAt),
        isNull(digitalEntitlements.revokedAt),
        lte(digitalEntitlements.accessUntil, horizon),
        sql`${digitalEntitlements.accessUntil} > ${now.toISOString()}`,
      ),
    )
    .limit(200)
    .catch(() => [])

  let sent = 0
  for (const row of due) {
    const email = String(row.email || '').trim()
    const until = row.accessUntil ? new Date(row.accessUntil) : null
    const when = until
      ? until.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
      : ''

    /*
     * Le rappel part à mi-parcours au plus tard : sept jours avant la fin,
     * mais jamais avant la moitié de la durée vendue. Une location de 48 h
     * recevait sinon « renouvelez maintenant » quelques heures après l'achat,
     * avant même d'avoir servi.
     */
    if (until) {
      const total = until.getTime() - new Date(row.orderedAt).getTime()
      const remaining = until.getTime() - now.getTime()
      const window = total > 0 ? Math.min(7 * 86_400_000, total / 2) : 7 * 86_400_000
      if (remaining > window) continue
    }

    if (email.includes('@') && until) {
      const url = digitalDownloadUrl(row.token)
      /* Le mot de la fin dépend de la nature : une location de 48 h n'est pas
         un abonnement, et un accès n'est pas un fichier. */
      const end = digitalEndCopy(row.kind, row.productName || '')
      const result = await sendEmail({
        to: email,
        subject: end.subject,
        html: `
          <p>Bonjour,</p>
          <p>${end.holder} <strong>${row.productName || 'votre achat'}</strong>
             chez ${row.storeName || 'la boutique'} se termine le <strong>${when}</strong>.</p>
          <p>Pour continuer sans interruption, renouvelez depuis la boutique :</p>
          <p><a href="${url}">${end.cta}</a></p>
          <p>Si vous ne renouvelez pas, rien n'est prélevé : ${end.stop} s'arrête
             simplement à la date indiquée.</p>
        `.trim(),
      }).catch(() => ({ error: 'envoi impossible' }))
      /* Un échec SMTP ne doit pas condamner le rappel : il repassera demain. */
      if (result?.error) continue
      sent += 1
    }

    await db
      .update(digitalEntitlements)
      .set({ renewalRemindedAt: now })
      .where(eq(digitalEntitlements.id, row.id))
      .catch(() => undefined)
  }

  return sent
}

export async function runDigitalMaintenance(): Promise<{
  opened: number
  closed: number
  keyed: number
}> {
  const now = new Date()
  let opened = 0
  let closed = 0
  let keyed = 0

  try {
    /* Précommandes dont la date de sortie est passée → accès ouvert. */
    const due = await db
      .select({ id: digitalEntitlements.id, orderId: digitalEntitlements.orderId })
      .from(digitalEntitlements)
      .innerJoin(products, eq(products.id, digitalEntitlements.productId))
      .where(
        and(
          eq(digitalEntitlements.kind, 'preorder'),
          eq(digitalEntitlements.status, 'pending'),
          isNull(digitalEntitlements.revokedAt),
          lte(products.digitalReleaseAt, now),
        ),
      )
      .limit(200)
      .catch(() => [])

    for (const row of due) {
      await db
        .update(digitalEntitlements)
        .set({ status: 'active' })
        .where(eq(digitalEntitlements.id, row.id))
      await db
        .update(digitalBookings)
        .set({ status: 'confirmed' })
        .where(
          and(eq(digitalBookings.entitlementId, row.id), eq(digitalBookings.status, 'held')),
        )
        .catch(() => undefined)
      opened += 1
    }

    /*
     * Licences payées restées sans clé : le stock a pu se remplir depuis le
     * paiement. Sans ce rattrapage, l'acheteur attendait une clé que le
     * vendeur avait déjà ajoutée, et la page disait « en préparation ».
     */
    const waiting = await db
      .select({ id: digitalEntitlements.id, productId: digitalEntitlements.productId })
      .from(digitalEntitlements)
      .innerJoin(orders, eq(orders.id, digitalEntitlements.orderId))
      .where(
        and(
          eq(digitalEntitlements.kind, 'license'),
          eq(digitalEntitlements.status, 'pending'),
          isNull(digitalEntitlements.revokedAt),
          eq(orders.paymentStatus, 'PAID'),
          isNotNull(digitalEntitlements.productId),
        ),
      )
      .limit(100)
      .catch(() => [])

    for (const row of waiting) {
      const key = await assignLicenseKey(row.id, String(row.productId)).catch(() => null)
      if (key) keyed += 1
    }
    if (keyed > 0) console.log(`[digital] ${keyed} clé(s) de licence attribuée(s)`)

    /* Accès et locations terminés : le statut suit la date, sans suppression. */
    const expired = await db
      .update(digitalEntitlements)
      .set({ status: 'expired' })
      .where(
        and(
          eq(digitalEntitlements.status, 'active'),
          inArray(digitalEntitlements.kind, ['access', 'rental']),
          lte(digitalEntitlements.accessUntil, now),
        ),
      )
      .returning({ id: digitalEntitlements.id })
      .catch(() => [])
    closed = expired.length

    /* Rappel J-7, après l'expiration : l'ordre évite de relancer un droit mort. */
    const reminded = await sendRenewalReminders(now)
    if (reminded > 0) console.log(`[digital] ${reminded} rappel(s) de renouvellement envoyé(s)`)
  } catch (error) {
    console.error('[digital] entretien impossible', error)
  }

  return { opened, closed, keyed }
}
