import { normalizePlaceName } from '@/constants/delivery';

/**
 * Règles de livraison — **fonctions pures**, aucune lecture en base.
 *
 * Elles sont appelées à deux endroits qui doivent donner exactement le même
 * résultat : la cotation affichée avant le paiement et la création de la
 * commande. Un écart entre les deux, c'est un client qui voit 1 000 F et se
 * fait débiter autre chose.
 */

export type DeliveryZoneRule = {
  id: string;
  city: string;
  fee: number;
  minOrder: number | null;
  etaMin: number | null;
  etaMax: number | null;
  isActive: boolean;
};

export type DeliveryStoreRule = {
  /** Le vendeur a ouvert la livraison pour cette boutique. */
  deliveryEnabled: boolean;
  /** Le retrait en boutique reste possible (valeur par défaut). */
  pickupEnabled: boolean;
  /** Livraison offerte au-delà de ce sous-total remisé (null = jamais). */
  freeAbove: number | null;
  /** Minutes de préparation ajoutées au délai de la zone. */
  prepTimeMin: number;
  /** Délai par défaut quand la zone n'en fixe pas. */
  etaMin: number | null;
  etaMax: number | null;
  /** Consignes du vendeur pour le livreur (« appeler à l'arrivée »…). */
  instructions: string | null;
};

/** Raison pour laquelle la livraison n'est pas proposée sur cette commande. */
export type DeliveryRefusalReason = 'disabled' | 'no-zone' | 'min-order';

export type DeliveryQuote = {
  /** Mode finalement retenu pour cette boutique. */
  mode: 'PICKUP' | 'SELLER_DELIVERY';
  /** Frais réellement facturés (0 en retrait, 0 si offerte). */
  fee: number;
  /** Zone appliquée — conservée sur la commande pour tracer le tarif. */
  zoneId: string | null;
  city: string | null;
  etaMin: number | null;
  etaMax: number | null;
  /** `true` quand le seuil de gratuité a joué. */
  freeApplied: boolean;
  /** Renseigné si la livraison demandée n'a pas pu être accordée. */
  refusal: DeliveryRefusalReason | null;
  /** Montant manquant pour atteindre le minimum de la zone. */
  missingForMinOrder: number | null;
};

const DEFAULT_ETA_MIN = 60;
const DEFAULT_ETA_MAX = 120;

function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value);
}

/**
 * Trouve la zone applicable. Le nom de ville est comparé sans casse ni accent :
 * « Cotonou » saisi par l'acheteur doit tomber sur « cotonou » enregistré par
 * le vendeur.
 */
export function findZoneForCity(
  zones: DeliveryZoneRule[],
  city: string | null | undefined,
): DeliveryZoneRule | null {
  const wanted = normalizePlaceName(city);
  if (!wanted) return null;
  return (
    zones.find((zone) => zone.isActive && normalizePlaceName(zone.city) === wanted) ??
    null
  );
}

/**
 * Décide du mode et du prix pour **une** boutique.
 *
 * Le principe : jamais de livraison « au hasard ». Si la ville n'est pas
 * couverte, la commande retombe en retrait et la raison est remontée à
 * l'interface, qui l'explique à l'acheteur avant qu'il ne paie.
 */
export function quoteDelivery(params: {
  rules: DeliveryStoreRule;
  zones: DeliveryZoneRule[];
  city: string | null | undefined;
  /** Sous-total **après remise** : le seuil de gratuité s'applique dessus. */
  subtotal: number;
  wantsDelivery: boolean;
}): DeliveryQuote {
  const { rules, zones, city, subtotal, wantsDelivery } = params;
  const pickup: DeliveryQuote = {
    mode: 'PICKUP',
    fee: 0,
    zoneId: null,
    city: city ? String(city).trim() : null,
    etaMin: null,
    etaMax: null,
    freeApplied: false,
    refusal: null,
    missingForMinOrder: null,
  };

  if (!wantsDelivery) return pickup;
  if (!rules.deliveryEnabled) return { ...pickup, refusal: 'disabled' };

  const zone = findZoneForCity(zones, city);
  if (!zone) return { ...pickup, refusal: 'no-zone' };

  const minOrder = Number(zone.minOrder ?? 0);
  if (minOrder > 0 && subtotal < minOrder) {
    return {
      ...pickup,
      zoneId: zone.id,
      refusal: 'min-order',
      missingForMinOrder: roundMoney(minOrder - subtotal),
    };
  }

  const baseFee = Math.max(0, roundMoney(zone.fee));
  const freeAbove = rules.freeAbove === null ? null : Number(rules.freeAbove);
  const freeApplied = freeAbove !== null && freeAbove > 0 && subtotal >= freeAbove;

  const prep = Math.max(0, Number(rules.prepTimeMin) || 0);
  const zoneMin = Number(zone.etaMin ?? rules.etaMin ?? DEFAULT_ETA_MIN);
  const zoneMax = Number(zone.etaMax ?? rules.etaMax ?? DEFAULT_ETA_MAX);

  return {
    mode: 'SELLER_DELIVERY',
    fee: freeApplied ? 0 : baseFee,
    zoneId: zone.id,
    city: zone.city,
    etaMin: Math.max(1, Math.round(zoneMin + prep)),
    etaMax: Math.max(1, Math.round(Math.max(zoneMin, zoneMax) + prep)),
    freeApplied,
    refusal: null,
    missingForMinOrder: null,
  };
}

/**
 * Prix affichable : « Gratuit », « Offerte », ou le montant. Utilisé par le
 * tunnel et le récapitulatif pour que le même mot serve partout.
 */
export function formatDeliveryFee(fee: number, freeApplied = false): string {
  const amount = Math.max(0, roundMoney(fee));
  if (amount === 0) return freeApplied ? 'Offerte' : 'Gratuit';
  return `${new Intl.NumberFormat('fr-FR').format(amount)} FCFA`;
}
