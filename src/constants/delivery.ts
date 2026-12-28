/**
 * Vocabulaire de la livraison — une seule source pour le web, le mobile et
 * les notifications.
 *
 * Deux notions distinctes, à ne jamais confondre :
 *
 * 1. `FulfillmentMode` : **comment** la commande est remise au client
 *    (retrait, livraison par le vendeur, coursier, fichier numérique) ;
 * 2. `DeliveryStatus` : **où en est** la livraison (préparation → route →
 *    remise). Ce second axe vit à côté de `orders.status`, qui reste le statut
 *    commercial (commandé / prête / terminée / annulée) : les filtres, exports
 *    et indicateurs existants continuent donc de fonctionner sans retouche.
 */

export type FulfillmentMode = 'PICKUP' | 'SELLER_DELIVERY' | 'COURIER' | 'DIGITAL';

export const FULFILLMENT_MODES: FulfillmentMode[] = [
  'PICKUP',
  'SELLER_DELIVERY',
  'DIGITAL',
  'COURIER',
];

export const FULFILLMENT_LABELS: Record<FulfillmentMode, string> = {
  PICKUP: 'Retrait en boutique',
  SELLER_DELIVERY: 'Livraison par le vendeur',
  COURIER: 'Livraison par coursier',
  DIGITAL: 'Téléchargement',
};

/** Forme courte, pour les badges et les tableaux. */
export const FULFILLMENT_SHORT_LABELS: Record<FulfillmentMode, string> = {
  PICKUP: 'Retrait',
  SELLER_DELIVERY: 'Livraison',
  COURIER: 'Coursier',
  DIGITAL: 'Fichier',
};

export type DeliveryStatus =
  | 'PENDING'
  | 'PREPARING'
  | 'READY'
  | 'ASSIGNED'
  | 'PICKED_UP'
  | 'IN_TRANSIT'
  | 'DELIVERED'
  | 'FAILED'
  | 'RETURNED'
  | 'CANCELLED';

export const DELIVERY_STATUS_LABELS: Record<DeliveryStatus, string> = {
  PENDING: 'À préparer',
  PREPARING: 'En préparation',
  READY: 'Prête',
  ASSIGNED: 'Livreur assigné',
  PICKED_UP: 'Récupérée par le livreur',
  IN_TRANSIT: 'En cours de livraison',
  DELIVERED: 'Livrée',
  FAILED: 'Tentative échouée',
  RETURNED: 'Retour boutique',
  CANCELLED: 'Annulée',
};

/** Ce qu'en voit l'acheteur (plus court, plus humain que le statut interne). */
export const DELIVERY_BUYER_LABELS: Record<DeliveryStatus, string> = {
  PENDING: 'Commande reçue',
  PREPARING: 'En préparation',
  READY: 'Prête',
  ASSIGNED: 'Livreur en route',
  PICKED_UP: 'Livreur en route',
  IN_TRANSIT: 'En cours de livraison',
  DELIVERED: 'Livrée',
  FAILED: 'Livraison à reprogrammer',
  RETURNED: 'Retour en boutique',
  CANCELLED: 'Annulée',
};

/** Statuts pour lesquels la course n'est plus modifiable par l'acheteur. */
export const DELIVERY_LOCKED_STATUSES: DeliveryStatus[] = [
  'PICKED_UP',
  'IN_TRANSIT',
  'DELIVERED',
  'RETURNED',
];

export function isDeliveryStatus(value: unknown): value is DeliveryStatus {
  return typeof value === 'string' && value in DELIVERY_STATUS_LABELS;
}

/**
 * Normalise un nom de ville ou de quartier : minuscules, sans accents, espaces
 * réduits. « Abomey-Calavi », « abomey calavi » et « ABOMEY-CALAVI » doivent
 * désigner la même zone, sinon un tarif saisi par le vendeur ne s'applique
 * jamais et l'acheteur se voit refuser sa commune.
 */
export function normalizePlaceName(input: string | null | undefined): string {
  return String(input ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** « 1 h 30 », « 45 min », « 2 h » — jamais « 90.0 min ». */
export function formatEtaMinutes(minutes: number | null | undefined): string | null {
  const value = Number(minutes);
  if (!Number.isFinite(value) || value <= 0) return null;
  const total = Math.round(value);
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${String(rest).padStart(2, '0')}`;
}

/** Bornes d'un délai : « entre 1 h et 2 h », ou une seule valeur. */
export function formatEtaRange(
  min: number | null | undefined,
  max: number | null | undefined,
): string | null {
  const low = formatEtaMinutes(min);
  const high = formatEtaMinutes(max);
  if (low && high) {
    if (Math.abs(Number(min) - Number(max)) < 1) return low;
    return `entre ${low} et ${high}`;
  }
  return low || high;
}

/**
 * Transitions autorisées côté vendeur.
 *
 * Volontairement permissives — un vendeur qui livre lui-même sait ce qu'il fait
 * et n'a pas besoin qu'on lui impose un parcours — mais jamais rétrogrades :
 * une commande « livrée » ne redevient pas « en préparation », sinon les
 * horodatages (`delivered_at`) et les preuves cesseraient d'être fiables.
 */
export const DELIVERY_NEXT_STATUSES: Record<DeliveryStatus, DeliveryStatus[]> = {
  PENDING: ['PREPARING', 'READY', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED'],
  PREPARING: ['READY', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED'],
  READY: ['ASSIGNED', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED'],
  ASSIGNED: ['PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'FAILED', 'CANCELLED'],
  PICKED_UP: ['IN_TRANSIT', 'DELIVERED', 'FAILED'],
  IN_TRANSIT: ['DELIVERED', 'FAILED'],
  DELIVERED: [],
  FAILED: ['IN_TRANSIT', 'DELIVERED', 'RETURNED', 'CANCELLED'],
  RETURNED: ['CANCELLED'],
  CANCELLED: [],
};

/** Le statut est-il terminal (plus aucune action possible) ? */
export function isDeliveryStatusFinal(status: DeliveryStatus): boolean {
  return DELIVERY_NEXT_STATUSES[status].length === 0;
}
