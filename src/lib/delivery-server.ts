import { db } from '@/db';
import { deliveryZones, storeDeliverySettings } from '@/db/schema';
import { inArray } from 'drizzle-orm';
import type { DeliveryStoreRule, DeliveryZoneRule } from '@/lib/delivery';

/**
 * Lecture des règles de livraison, côté serveur uniquement.
 *
 * Ce module est volontairement séparé de `lib/delivery.ts` (qui reste pur) :
 * ici on touche la base, là-bas on calcule. Le tunnel d'achat et les actions
 * serveur partagent exactement cette lecture.
 */

export const DEFAULT_DELIVERY_RULES: DeliveryStoreRule = {
  deliveryEnabled: false,
  pickupEnabled: true,
  freeAbove: null,
  prepTimeMin: 30,
  etaMin: null,
  etaMax: null,
  instructions: null,
};

export type StoreDeliveryConfig = {
  rules: DeliveryStoreRule;
  zones: DeliveryZoneRule[];
  /**
   * Plafond du paiement à la livraison, `null` quand la boutique n'a jamais
   * ouvert ses réglages de livraison. Dans ce cas on **n'applique aucun
   * plafond** : une boutique qui n'a rien demandé ne doit pas voir ses ventes
   * en espèces refusées du jour au lendemain.
   */
  cod: { enabled: boolean; max: number } | null;
};

function toRule(row: typeof storeDeliverySettings.$inferSelect): DeliveryStoreRule {
  return {
    deliveryEnabled: Boolean(row.deliveryEnabled),
    pickupEnabled: Boolean(row.pickupEnabled),
    freeAbove: row.freeAbove === null ? null : Number(row.freeAbove),
    prepTimeMin: Number(row.prepTimeMin) || 0,
    etaMin: row.etaMin === null ? null : Number(row.etaMin),
    etaMax: row.etaMax === null ? null : Number(row.etaMax),
    instructions: row.instructions ?? null,
  };
}

function toZone(row: typeof deliveryZones.$inferSelect): DeliveryZoneRule {
  return {
    id: row.id,
    city: row.city,
    fee: Number(row.fee) || 0,
    minOrder: row.minOrder === null ? null : Number(row.minOrder),
    etaMin: row.etaMin === null ? null : Number(row.etaMin),
    etaMax: row.etaMax === null ? null : Number(row.etaMax),
    isActive: Boolean(row.isActive),
  };
}

/**
 * Charge les règles et les zones de plusieurs boutiques en deux requêtes.
 *
 * Sur toute erreur (table absente sur un environnement pas encore migré, base
 * momentanément indisponible), on retombe sur les valeurs par défaut : **la
 * livraison se désactive alors proprement** au lieu de casser le paiement.
 */
export async function loadDeliveryConfigs(
  storeIds: string[],
): Promise<Map<string, StoreDeliveryConfig>> {
  const ids = Array.from(new Set(storeIds.filter(Boolean)));
  const result = new Map<string, StoreDeliveryConfig>();
  for (const id of ids) {
    result.set(id, { rules: DEFAULT_DELIVERY_RULES, zones: [], cod: null });
  }
  if (ids.length === 0) return result;

  try {
    const [settingsRows, zoneRows] = await Promise.all([
      db
        .select()
        .from(storeDeliverySettings)
        .where(inArray(storeDeliverySettings.storeId, ids)),
      db.select().from(deliveryZones).where(inArray(deliveryZones.storeId, ids)),
    ]);

    for (const row of settingsRows) {
      const current = result.get(row.storeId);
      if (current) {
        current.rules = toRule(row);
        current.cod = {
          enabled: Boolean(row.codEnabled),
          max: Number(row.codMax) || 0,
        };
      }
    }
    for (const row of zoneRows) {
      const current = result.get(row.storeId);
      if (current) current.zones.push(toZone(row));
    }
  } catch (error) {
    console.error('[delivery] lecture des réglages impossible:', error);
  }

  return result;
}

/** Variante pour une seule boutique. */
export async function loadDeliveryConfig(storeId: string): Promise<StoreDeliveryConfig> {
  const map = await loadDeliveryConfigs([storeId]);
  return map.get(storeId) ?? { rules: DEFAULT_DELIVERY_RULES, zones: [], cod: null };
}
