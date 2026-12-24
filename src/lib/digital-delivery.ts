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
import { and, eq, inArray, isNull } from 'drizzle-orm'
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

  await notify({
    userId: order.buyerUserId || null,
    email,
    eventType: 'ACCES_FICHIER',
    title: 'Vos fichiers sont prêts',
    body: `Votre achat${order.storeName ? ` chez ${order.storeName}` : ''} est disponible : ${productName}.`,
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
