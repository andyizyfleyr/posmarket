/**
 * Ce qui est une vente — et ce qui n'en est pas encore une.
 *
 * Une même table `orders` porte trois situations très différentes :
 *
 *  1. **payée** (`payment_status = 'PAID'`) : l'argent est encaissé, la vente
 *     est réelle ;
 *  2. **à encaisser à la livraison** (`cod`, `ussd`) : la commande est réelle —
 *     le vendeur prépare, l'argent arrive à la remise —, elle n'est simplement
 *     pas encore encaissée ;
 *  3. **en attente d'un guichet en ligne** (SasPay, ou une preuve de paiement
 *     pas encore vérifiée) : la ligne n'existe que pour porter la session de
 *     paiement. Tant que le fournisseur n'a pas confirmé, **ce n'est pas une
 *     vente** : c'est un panier qui a quitté le tunnel, et le plus souvent un
 *     panier abandonné.
 *
 * Sans cette distinction, un panier abandonné sur le guichet gonflait le
 * chiffre d'affaires, le panier moyen, la courbe des ventes et le total dépensé
 * du client. Un vendeur qui compare son tableau de bord à son compte Mobile
 * Money voyait un écart qu'il ne pouvait pas expliquer : c'est exactement ce
 * qu'on corrige ici.
 *
 * Module **pur** (aucune dépendance base) : il est utilisé par le serveur
 * (envoi des e-mails, compteurs clients) et par le navigateur (tableau de bord).
 * La liste des moyens hors ligne recopie volontairement celle de
 * `src/lib/store-payments.ts` : importer ce module serveur dans une vue cliente
 * casserait le build.
 */

const OFFLINE_PAYMENT_PROVIDERS = new Set(['cod', 'ussd'])

/** Aligné sur `src/db/api.ts` (isCancelledOrderStatus) et `store-payments.ts`. */
const CANCELLED_ORDER_STATUSES = new Set(['CANCELLED', 'ANNULEE', 'ANNULE'])

export type SaleTruthInput = {
  paymentStatus?: string | null
  paymentProvider?: string | null
  status?: string | null
}

const upper = (value?: string | null): string => String(value || '').trim().toUpperCase()

const providerOf = (value?: string | null): string =>
  String(value || '').trim().toLowerCase()

/** L'argent est encaissé et vérifié côté serveur. Seule preuve de vente. */
export function isPaidPayment(status?: string | null): boolean {
  return upper(status) === 'PAID'
}

/** Paiement remis en main propre (`cod`) ou par code USSD : encaissé au bout. */
export function isOfflinePayment(provider?: string | null): boolean {
  return OFFLINE_PAYMENT_PROVIDERS.has(providerOf(provider))
}

export function isCancelledOrderStatus(status?: string | null): boolean {
  return CANCELLED_ORDER_STATUSES.has(upper(status))
}

const isPendingPayment = (status?: string | null): boolean => {
  const value = upper(status)
  return value === '' || value === 'PENDING'
}

/**
 * La commande attend la confirmation d'un guichet en ligne.
 *
 * `FAILED` n'entre pas dans cette catégorie : un paiement échoué n'attend plus
 * rien, il est mort. Il n'est pas non plus une vente — `countsAsSale` le
 * rejette aussi, mais l'écran vendeur ne doit pas l'annoncer comme « en cours ».
 */
export function awaitsOnlinePayment(order: SaleTruthInput): boolean {
  if (isCancelledOrderStatus(order.status)) return false
  if (!isPendingPayment(order.paymentStatus)) return false
  const provider = providerOf(order.paymentProvider)
  if (!provider) return false
  return !isOfflinePayment(provider)
}

/**
 * La commande compte-t-elle comme une vente ?
 *
 * - annulée : non, jamais ;
 * - payée : oui ;
 * - à la livraison / USSD : oui, c'est une vraie commande (l'argent arrive au
 *   bout, la marchandise sort du stock) ;
 * - en ligne non payée : non ;
 * - sans fournisseur connu (commandes historiques antérieures à
 *   `payment_provider`) : oui — on ne réécrit pas des chiffres existants sur
 *   une information absente.
 */
export function countsAsSale(order: SaleTruthInput): boolean {
  if (isCancelledOrderStatus(order.status)) return false
  if (isPaidPayment(order.paymentStatus)) return true
  const provider = providerOf(order.paymentProvider)
  if (!provider) return true
  return isOfflinePayment(provider)
}

/** Un guichet a refusé le paiement : ce n'est ni une vente, ni une attente. */
export function orderPaymentFailed(order: SaleTruthInput): boolean {
  if (isCancelledOrderStatus(order.status)) return false
  if (isPaidPayment(order.paymentStatus)) return false
  const provider = providerOf(order.paymentProvider)
  if (!provider || isOfflinePayment(provider)) return false
  return upper(order.paymentStatus) === 'FAILED'
}
