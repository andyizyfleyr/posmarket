/**
 * Les e-mails d'une commande partent quand l'argent est là.
 *
 * PosMarket crée la commande **avant** l'encaissement pour les guichets
 * hébergés (SasPay) : la ligne est nécessaire pour porter la session de
 * paiement, mais rien n'a encore été débité. Or un e-mail « Commande
 * confirmée » envoyé à ce moment-là affirme au client et au vendeur quelque
 * chose de faux — et le vendeur prépare un colis pour une commande qui ne sera
 * peut-être jamais payée.
 *
 * D'où cette règle unique, appliquée au même endroit pour tout le monde :
 *
 *  - commande **payée** → les deux messages partent (client + vendeur) ;
 *  - commande **à encaisser à la livraison** (`cod`, `ussd`) → ils partent
 *    aussi : la commande est réelle, le vendeur doit la préparer ;
 *  - commande **en attente d'un guichet en ligne** → **silence**. Les messages
 *    partiront depuis `markStorePaymentPaid`, au moment exact où le fournisseur
 *    confirme l'encaissement.
 *
 * L'idempotence ne repose pas sur la mémoire du processus : chaque envoi porte
 * un marqueur (`order:<id>`) et `notification_outbox` refuse un second message
 * identique. Un webhook rejoué, un retour de guichet, une confirmation manuelle
 * et le suivi automatique peuvent donc appeler cette fonction en parallèle sans
 * envoyer deux fois le même e-mail.
 */

import { db } from '@/db'
import { customers, digitalEntitlements, orders } from '@/db/schema'
import { eq } from 'drizzle-orm'

import { orderEmailProducts } from '@/lib/email'
import { getStorePhone, notify, resolveVertical } from '@/lib/notifications'
import { countsAsSale, isPaidPayment } from '@/lib/sale-truth'
import { humanPaymentMethod } from '@/lib/payment-labels'

export type OrderNoticeResult = {
  ok: boolean
  sent: boolean
  /** Pourquoi rien n'est parti (journalisation, tests). */
  reason?: 'no-order' | 'awaiting-payment' | 'not-a-sale' | 'already-sent' | 'no-recipient'
}

const shortId = (orderId: string) => orderId.slice(0, 8).toUpperCase()

/** Nature du moyen, pour la tonalité du mail (espèces vs carte). */
const paymentTone = (provider: string): string =>
  provider === 'cod' || provider === 'ussd' ? 'ESPECES' : 'CARTE'

/**
 * Annonce une commande au vendeur et confirme l'achat à l'acheteur — une seule
 * fois, et seulement si la commande est réellement une vente.
 */
export async function notifyOrderPlaced(orderId: string): Promise<OrderNoticeResult> {
  const id = String(orderId || '').trim()
  if (!id) return { ok: false, sent: false, reason: 'no-order' }

  const [order] = await db
    .select({
      id: orders.id,
      storeId: orders.storeId,
      status: orders.status,
      paymentStatus: orders.paymentStatus,
      paymentProvider: orders.paymentProvider,
      // `payment_method` porte déjà le libellé lisible choisi à la commande.
      paymentMethod: orders.paymentMethod,
      total: orders.total,
      buyerEmail: orders.buyerEmail,
      buyerPhone: orders.buyerPhone,
      buyerUserId: orders.buyerUserId,
      customerName: customers.name,
    })
    .from(orders)
    .leftJoin(customers, eq(customers.id, orders.customerId))
    .where(eq(orders.id, id))
    .limit(1)

  if (!order) return { ok: false, sent: false, reason: 'no-order' }

  /*
   * Le silence est décidé **ici**, pas chez les appelants : un futur chemin de
   * création de commande ne peut pas oublier la règle.
   */
  if (!countsAsSale(order)) {
    return {
      ok: true,
      sent: false,
      reason: isPaidPayment(order.paymentStatus) ? 'not-a-sale' : 'awaiting-payment',
    }
  }

  const provider = String(order.paymentProvider || '').trim().toLowerCase()
  const total = Number(order.total) || 0
  const paid = isPaidPayment(order.paymentStatus)

  const storeInfo = await getStorePhone(order.storeId).catch(() => null)
  const vertical = await resolveVertical({ storeSlug: storeInfo?.slug || '' })
  const emailProducts = await orderEmailProducts(order.id).catch(() => [])

  /* Un fichier dont le droit existe mais qui n'est pas encore réglé : le lien
     du mail ne s'ouvrira pas, et l'e-mail de livraison partira au paiement. */
  const hasDigital = await db
    .select({ id: digitalEntitlements.id })
    .from(digitalEntitlements)
    .where(eq(digitalEntitlements.orderId, order.id))
    .limit(1)
    .then((rows) => rows.length > 0)
    .catch(() => false)

  const storeName = storeInfo?.name || ''
  const orderShort = shortId(order.id)
  const totalStr = new Intl.NumberFormat('fr-FR').format(total)
  /*
   * `orders.payment_method` porte un jeton machine (`MOBILE_MONEY`, `ESPECES`)
   * écrit à la commande. Il s'affichait tel quel dans les e-mails — majuscules
   * et souligné compris. On le traduit une fois, ici, pour toutes les surfaces.
   */
  const paymentLabel = total <= 0 ? 'Gratuit' : humanPaymentMethod(order.paymentMethod, provider)
  const payment = paymentTone(provider)
  const buyerName = String(order.customerName || '').trim()
  const marker = `order:${order.id}`

  /* ── Vendeur : il y a quelque chose à préparer (ou une vente à constater) ── */
  if (storeInfo) {
    await notify({
      userId: storeInfo.ownerId,
      phone: storeInfo.phone,
      email: storeInfo.email || '',
      eventType: vertical === 'digital' ? 'NOUVELLE_COMMANDE' : 'COMMANDE_A_PREPARER',
      title: vertical === 'digital' ? 'Nouvelle commande' : 'Commande à préparer',
      body: `Nouvelle commande ${orderShort}${
        buyerName ? `\nClient : ${buyerName}` : ''
      }\nTotal : ${totalStr} FCFA\nPaiement : ${paymentLabel}`,
      templateParams: [orderShort, buyerName || 'Client', totalStr],
      marker,
      emailData: {
        order: orderShort,
        orderId: order.id,
        buyer: buyerName || undefined,
        phone: order.buyerPhone || undefined,
        total: totalStr,
        payment,
        paymentLabel,
        // Le vendeur n'a rien à télécharger : le jeton d'achat est celui de
        // l'acheteur, et un bouton « Télécharger » dans SON mail n'a pas de
        // sens. Il en va de même du « × 1 pièce » d'un fichier.
        paid: paid ? 1 : 0,
        items: emailProducts.length || undefined,
        store: storeName,
        storeSlug: storeInfo.slug || '',
        vertical,
        products: emailProducts.map((item) => ({
          ...item,
          downloadUrl: undefined,
          downloadLabel: undefined,
          unit: vertical === 'digital' ? undefined : item.unit,
        })),
      },
    }).catch((error) => {
      console.error('[commande] annonce vendeur impossible', error)
    })
  }

  /* ── Acheteur : confirmation, jamais avant l'encaissement ── */
  const buyerReachable = !!(order.buyerEmail || order.buyerPhone || order.buyerUserId)
  if (!buyerReachable) {
    return { ok: true, sent: false, reason: 'no-recipient' }
  }

  const result = await notify({
    userId: order.buyerUserId || null,
    phone: order.buyerPhone || '',
    email: order.buyerEmail || '',
    eventType: 'CONFIRMATION_COMMANDE',
    title: 'Commande confirmée',
    body: `Votre commande ${orderShort}${
      storeName ? ` chez ${storeName}` : ''
    } est confirmée. Total : ${totalStr} FCFA.`,
    templateParams: [orderShort, storeName, totalStr],
    marker,
    emailData: {
      order: orderShort,
      orderId: order.id,
      store: storeName,
      storeSlug: storeInfo?.slug || '',
      vertical,
      total: totalStr,
      payment,
      paymentLabel,
      paid: paid ? 1 : 0,
      items: emailProducts.length || undefined,
      products: emailProducts.map((item) => ({
        ...item,
        unit: vertical === 'digital' ? undefined : item.unit,
      })),
      /*
       * Commande à encaisser à la livraison contenant un fichier : le lien du
       * mail ne s'ouvrira qu'au paiement, et un second e-mail partira à ce
       * moment-là. On le dit, plutôt que de laisser un bouton mort.
       */
      accessPending: hasDigital && !paid ? '1' : undefined,
    },
  }).catch((error) => {
    console.error('[commande] confirmation acheteur impossible', error)
    return { ok: false, skipped: true }
  })

  if (!result.ok || result.skipped) return { ok: true, sent: false, reason: 'already-sent' }
  return { ok: true, sent: true }
}
