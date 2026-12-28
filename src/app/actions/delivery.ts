'use server';

import { revalidatePath } from 'next/cache';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/db';
import { deliveryZones, storeDeliverySettings } from '@/db/schema';
import { requireStoreAccess } from '@/lib/authorization';
import { loadDeliveryConfig, loadDeliveryConfigs, DEFAULT_DELIVERY_RULES } from '@/lib/delivery-server';
import { deliverySettingsInputSchema, deliveryZoneInputSchema } from '@/lib/schemas';
import type { DeliveryZoneRule } from '@/lib/delivery';
import { rateLimit } from '@/lib/rate-limit';

/**
 * Actions serveur de la livraison.
 *
 * Deux familles :
 *  - **vendeur** : lire et écrire ses règles (modes, délais, seuil, zones) ;
 *  - **acheteur** : connaître les options d'un panier. Cette seconde famille
 *    ne renvoie que ce qui est public (villes desservies, tarifs, délais) et
 *    ne divulgue ni le plafond COD ni les consignes internes.
 */

export type DeliverySettingsView = {
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  prepTimeMin: number;
  etaMin: number | null;
  etaMax: number | null;
  freeAbove: number | null;
  codEnabled: boolean;
  codMax: number;
  instructions: string | null;
};

export type DeliveryZoneView = DeliveryZoneRule & {
  countryCode: string;
  /** Nombre de commandes à livrer dans cette ville (facultatif, informatif). */
  minOrder: number | null;
};

function toMoney(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number) : 0;
}

function optionalNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number) : null;
}

/* ── Vendeur ───────────────────────────────────────────────────────────── */

export async function fetchStoreDeliveryAction(
  storeId: string,
): Promise<{
  success: boolean;
  settings?: DeliverySettingsView;
  zones?: DeliveryZoneView[];
  error?: string;
}> {
  try {
    const access = await requireStoreAccess(storeId);
    if (!access.ok) return { success: false, error: access.error };

    const [row] = await db
      .select()
      .from(storeDeliverySettings)
      .where(eq(storeDeliverySettings.storeId, storeId))
      .limit(1);

    const settings: DeliverySettingsView = row
      ? {
          pickupEnabled: Boolean(row.pickupEnabled),
          deliveryEnabled: Boolean(row.deliveryEnabled),
          prepTimeMin: Number(row.prepTimeMin) || 0,
          etaMin: optionalNumber(row.etaMin),
          etaMax: optionalNumber(row.etaMax),
          freeAbove: optionalNumber(row.freeAbove),
          codEnabled: Boolean(row.codEnabled),
          codMax: Number(row.codMax) || 0,
          instructions: row.instructions ?? null,
        }
      : {
          pickupEnabled: DEFAULT_DELIVERY_RULES.pickupEnabled,
          deliveryEnabled: DEFAULT_DELIVERY_RULES.deliveryEnabled,
          prepTimeMin: DEFAULT_DELIVERY_RULES.prepTimeMin,
          etaMin: null,
          etaMax: null,
          freeAbove: null,
          codEnabled: true,
          codMax: 100000,
          instructions: null,
        };

    const zoneRows = await db
      .select()
      .from(deliveryZones)
      .where(eq(deliveryZones.storeId, storeId));

    const zones: DeliveryZoneView[] = zoneRows
      .map((zone) => ({
        id: zone.id,
        city: zone.city,
        countryCode: zone.countryCode,
        fee: Number(zone.fee) || 0,
        minOrder: optionalNumber(zone.minOrder),
        etaMin: optionalNumber(zone.etaMin),
        etaMax: optionalNumber(zone.etaMax),
        isActive: Boolean(zone.isActive),
      }))
      .sort((a, b) => a.city.localeCompare(b.city, 'fr'));

    return { success: true, settings, zones };
  } catch (error) {
    console.error('[delivery] lecture des réglages:', error);
    return { success: false, error: 'Impossible de charger les réglages de livraison.' };
  }
}

export async function saveStoreDeliverySettingsAction(
  storeId: string,
  input: unknown,
): Promise<{ success: boolean; error?: string }> {
  try {
    const access = await requireStoreAccess(storeId);
    if (!access.ok) return { success: false, error: access.error };

    const parsed = deliverySettingsInputSchema.safeParse(input);
    if (!parsed.success) {
      return { success: false, error: 'Ces réglages de livraison ne sont pas valides.' };
    }

    const data = parsed.data;
    const etaMin = optionalNumber(data.etaMin);
    const etaMax = optionalNumber(data.etaMax);
    if (etaMin !== null && etaMax !== null && etaMax < etaMin) {
      return { success: false, error: 'Le délai maximum doit dépasser le délai minimum.' };
    }

    const values = {
      storeId,
      pickupEnabled: data.pickupEnabled,
      deliveryEnabled: data.deliveryEnabled,
      prepTimeMin: data.prepTimeMin,
      etaMin,
      etaMax,
      freeAbove: optionalNumber(data.freeAbove) === null || optionalNumber(data.freeAbove) === 0
        ? null
        : String(toMoney(data.freeAbove)),
      instructions: data.instructions?.trim() ? data.instructions.trim() : null,
      updatedAt: new Date(),
    };

    /*
     * Plafond du paiement à la livraison : `0` ou vide = pas de plafond. On
     * n'écrit la colonne que si une valeur est fournie, pour ne pas écraser
     * silencieusement un réglage existant lors d'un enregistrement partiel.
     */
    const codMaxInput = (input as { codMax?: unknown } | null)?.codMax;
    const codMax =
      codMaxInput === undefined || codMaxInput === null || codMaxInput === ''
        ? undefined
        : Math.max(0, Math.round(Number(codMaxInput) || 0));

    await db
      .insert(storeDeliverySettings)
      .values(values)
      .onConflictDoUpdate({
        target: storeDeliverySettings.storeId,
        set: {
          ...(codMax === undefined ? {} : { codMax: String(codMax) }),
          pickupEnabled: values.pickupEnabled,
          deliveryEnabled: values.deliveryEnabled,
          prepTimeMin: values.prepTimeMin,
          etaMin: values.etaMin,
          etaMax: values.etaMax,
          freeAbove: values.freeAbove,
          instructions: values.instructions,
          updatedAt: values.updatedAt,
        },
      });

    revalidatePath('/settings');
    return { success: true };
  } catch (error) {
    console.error('[delivery] enregistrement des réglages:', error);
    return { success: false, error: "Les réglages n'ont pas pu être enregistrés." };
  }
}

export async function saveDeliveryZoneAction(
  storeId: string,
  input: unknown,
): Promise<{ success: boolean; zone?: DeliveryZoneView; error?: string }> {
  try {
    const access = await requireStoreAccess(storeId);
    if (!access.ok) return { success: false, error: access.error };

    const parsed = deliveryZoneInputSchema.safeParse(input);
    if (!parsed.success) {
      return { success: false, error: 'Cette zone de livraison n’est pas valide.' };
    }
    const data = parsed.data;
    const etaMin = optionalNumber(data.etaMin);
    const etaMax = optionalNumber(data.etaMax);
    if (etaMin !== null && etaMax !== null && etaMax < etaMin) {
      return { success: false, error: 'Le délai maximum doit dépasser le délai minimum.' };
    }

    const city = data.city.trim();

    /*
     * La ville est la clé : enregistrer « Cotonou » puis « cotonou » avec deux
     * tarifs différents serait une source d'erreur silencieuse. La comparaison
     * ignore donc la casse (l'acheteur, lui, est déjà comparé sans accent).
     */
    const [existing] = await db
      .select({ id: deliveryZones.id })
      .from(deliveryZones)
      .where(
        and(
          eq(deliveryZones.storeId, storeId),
          sql`lower(${deliveryZones.city}) = lower(${city})`,
        ),
      )
      .limit(1);

    const targetId = data.id || existing?.id;

    if (targetId) {
      await db
        .update(deliveryZones)
        .set({
          city,
          countryCode: data.countryCode.toUpperCase(),
          fee: String(toMoney(data.fee)),
          minOrder:
            optionalNumber(data.minOrder) === null || optionalNumber(data.minOrder) === 0
              ? null
              : String(toMoney(data.minOrder)),
          etaMin,
          etaMax,
          isActive: data.isActive,
        })
        .where(and(eq(deliveryZones.id, targetId), eq(deliveryZones.storeId, storeId)));
    } else {
      await db.insert(deliveryZones).values({
        storeId,
        city,
        countryCode: data.countryCode.toUpperCase(),
        fee: String(toMoney(data.fee)),
        minOrder:
          optionalNumber(data.minOrder) === null || optionalNumber(data.minOrder) === 0
            ? null
            : String(toMoney(data.minOrder)),
        etaMin,
        etaMax,
        isActive: data.isActive,
      });
    }

    revalidatePath('/settings');
    const config = await loadDeliveryConfig(storeId);
    const zone = config.zones.find((entry) => entry.city === city);
    return {
      success: true,
      zone: zone
        ? { ...zone, countryCode: data.countryCode.toUpperCase() }
        : undefined,
    };
  } catch (error) {
    console.error('[delivery] enregistrement de la zone:', error);
    return { success: false, error: "La zone n'a pas pu être enregistrée." };
  }
}

export async function deleteDeliveryZoneAction(
  storeId: string,
  zoneId: string,
): Promise<{ success: boolean; error?: string }> {
  try {
    const access = await requireStoreAccess(storeId);
    if (!access.ok) return { success: false, error: access.error };
    await db
      .delete(deliveryZones)
      .where(and(eq(deliveryZones.id, zoneId), eq(deliveryZones.storeId, storeId)));
    revalidatePath('/settings');
    return { success: true };
  } catch (error) {
    console.error('[delivery] suppression de la zone:', error);
    return { success: false, error: "La zone n'a pas pu être supprimée." };
  }
}

/* ── Acheteur ──────────────────────────────────────────────────────────── */

export type PublicStoreDeliveryOption = {
  storeId: string;
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  cities: Array<{
    city: string;
    fee: number;
    minOrder: number | null;
    etaMin: number | null;
    etaMax: number | null;
  }>;
  freeAbove: number | null;
  prepTimeMin: number;
  etaMin: number | null;
  etaMax: number | null;
  /**
   * Plafond du paiement à la livraison annoncé à l'acheteur (`null` = pas de
   * plafond appliqué). C'est une règle commerciale, pas un secret.
   */
  codMax: number | null;
};

/**
 * Options de livraison pour les boutiques d'un panier.
 *
 * Publique par nécessité (le tunnel s'en sert avant connexion), donc sans
 * aucune donnée sensible : ni plafond COD, ni consignes, ni identifiants.
 * Limité en débit pour ne pas servir de sonde de catalogue.
 */
export async function fetchCartDeliveryOptionsAction(
  storeIds: string[],
): Promise<{
  success: boolean;
  options?: Record<string, PublicStoreDeliveryOption>;
  error?: string;
}> {
  try {
    const ids = Array.from(new Set((storeIds || []).filter(Boolean))).slice(0, 10);
    if (ids.length === 0) return { success: true, options: {} };

    const limit = rateLimit('delivery-options', 120, 60_000);
    if (!limit.ok) {
      return { success: false, error: 'Trop de demandes : réessayez dans un instant.' };
    }

    const configs = await loadDeliveryConfigs(ids);
    const options: Record<string, PublicStoreDeliveryOption> = {};
    for (const id of ids) {
      const config = configs.get(id);
      if (!config) continue;
      options[id] = {
        storeId: id,
        pickupEnabled: config.rules.pickupEnabled,
        deliveryEnabled: config.rules.deliveryEnabled,
        cities: config.zones
          .filter((zone) => zone.isActive)
          .map((zone) => ({
            city: zone.city,
            fee: zone.fee,
            minOrder: zone.minOrder,
            etaMin: zone.etaMin,
            etaMax: zone.etaMax,
          }))
          .sort((a, b) => a.city.localeCompare(b.city, 'fr')),
        freeAbove: config.rules.freeAbove,
        prepTimeMin: config.rules.prepTimeMin,
        etaMin: config.rules.etaMin,
        etaMax: config.rules.etaMax,
        codMax: config.cod?.max && config.cod.max > 0 ? config.cod.max : null,
      };
    }
    return { success: true, options };
  } catch (error) {
    console.error('[delivery] options du panier:', error);
    // Un échec ici ne doit jamais empêcher de commander : l'acheteur retombe
    // simplement sur le retrait en boutique.
    return { success: true, options: {} };
  }
}
