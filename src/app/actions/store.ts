'use server'

import { revalidatePath } from 'next/cache'
import { refreshTag } from '@/lib/revalidate'
import { dbFetchStoreData, dbCreateStore, StoreDataFields } from '@/db/api'
import { db } from '@/db'
import { stores, profiles } from '@/db/schema'
import { eq, count, inArray } from 'drizzle-orm'
import { SubscriptionTier, SubscriptionDuration, SubscriptionTierStatus } from '@/types'
import { getSubscriptionPlan, SUBSCRIPTION_PLANS } from '@/constants'
import { toIsoDateString } from '@/utils'
import { requireStoreAccess, authorizeSeller, getAuthUserId } from '@/lib/authorization'
import { DEFAULT_APPEARANCE, normalizeAppearance } from '@/lib/storeAppearance'

export async function fetchStores() {
  try {
    // Borné aux boutiques de l'appelant : cette action renvoyait la totalité de
    // la table `stores` (boutiques en attente comprises, avec email, téléphone
    // et NINEA) à n'importe quel visiteur.
    const access = await authorizeSeller();
    if (!access.ok) return { success: false, error: access.error };
    const storesList = await db
      .select()
      .from(stores)
      .where(inArray(stores.id, access.storeIds.length > 0 ? access.storeIds : ['']));
    return { success: true, stores: storesList };
  } catch (error: unknown) {
    console.error('Error fetching stores with Drizzle:', error);
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function fetchStoreData(storeId: string, ownerId?: string, fields?: StoreDataFields) {
  try {
    // Sans ce contrôle, un vendeur authentifié pouvait lire les produits,
    // commandes, clients et factures d'une boutique concurrente en passant son
    // identifiant en argument.
    const access = await requireStoreAccess(storeId);
    if (!access.ok) return { store: null, products: [], productsTotal: 0, orders: [], customers: [], invoices: [], subscription: null, error: access.error } as never;

    const data = await dbFetchStoreData(storeId, ownerId, fields);
    
    return {
      products: data.products,
      productsTotal: data.productsTotal,
      orders: data.orders,
      customers: data.customers,
      invoices: data.invoices,
      store: data.store,
      subscription: data.profile ? {
        tier: (data.profile.subscriptionTier || 'NONE') as SubscriptionTier,
        duration: (data.profile.subscriptionDuration || 'monthly') as SubscriptionDuration,
        status: (data.profile.subscriptionStatus || 'NONE') as SubscriptionTierStatus,
        startDate: toIsoDateString(data.profile.subscriptionStartDate, new Date().toISOString()),
        endDate: toIsoDateString(data.profile.subscriptionEndDate, new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString())
      } : null,
      errors: {
        products: null,
        orders: null,
        customers: null,
        invoices: null,
        store: null
      }
    };
  } catch (error: unknown) {
    console.error('Error fetching store data with Drizzle:', error);
    return {
      products: [],
      productsTotal: 0,
      orders: [],
      customers: [],
      invoices: [],
      store: null,
      subscription: null,
      errors: { general: error instanceof Error ? error.message : String(error) }
    };
  }
}

/**
 * Quick store creation from the navbar — only needs a name.
 */
export async function quickCreateStoreAction(name: string, businessType: string) {
  try {
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 120 || !['shopping', 'food', 'digital'].includes(businessType)) return { success: false, error: 'Nom ou type de boutique invalide.' };
    name = name.trim();
    // Session NextAuth : createClient() Supabase ne porte plus l'identité
    // depuis la bascule vers les identifiants, ce qui rendait la création
    // (identifiant, type de boutique) impossible hors Supabase.
    const userId = await getAuthUserId();
    if (!userId) return { success: false, error: 'Non authentifié' };

    // Check store limit based on subscription tier
    const [profile] = await db.select().from(profiles).where(eq(profiles.id, userId)).limit(1);
    const tier = (profile?.subscriptionTier || 'NONE') as SubscriptionTier;
    const plan = getSubscriptionPlan(tier) || SUBSCRIPTION_PLANS.STARTER;
    const maxStores = plan.features.maxStores;

    const [{ value: currentStoreCount }] = await db
      .select({ value: count() })
      .from(stores)
      .where(eq(stores.userId, userId));

    if (currentStoreCount >= maxStores) {
      return { success: false, error: `Limite de ${maxStores} boutique(s) atteinte pour votre abonnement ${plan.name}. Passez à un plan supérieur pour créer plus de boutiques.` };
    }

    const newStore = await dbCreateStore(userId, name, businessType);

    const { cookies } = await import('next/headers');
    (await cookies()).set('currentStoreId', newStore.id, { path: '/', maxAge: 60 * 60 * 24 * 7 });

    revalidatePath('/dashboard');
    refreshTag('marketplace');
    refreshTag(`stores:${userId}`);
    refreshTag(`profile:${userId}`);
    return { success: true, store: newStore };
  } catch (error: unknown) {
    console.error('Error creating store with Drizzle:', error);
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Delete a store — with safety checks.
 */
export async function quickDeleteStoreAction(storeId: string) {
  try {
    const access = await requireStoreAccess(storeId);
    if (!access.ok) return { success: false, error: access.error };

    const [store] = await db.select().from(stores).where(eq(stores.id, storeId)).limit(1);
    if (!store) {
      return { success: false, error: 'Boutique introuvable.' };
    }

    const [{ value: storeCount }] = await db
      .select({ value: count() })
      .from(stores)
      .where(eq(stores.userId, store.userId));

    if (storeCount <= 1) {
      return { success: false, error: 'Vous devez avoir au moins une boutique.' };
    }

    await db.delete(stores).where(eq(stores.id, storeId));

    revalidatePath('/dashboard');
    refreshTag('marketplace');
    refreshTag(`store:${storeId}`);
    refreshTag(`stores:${store.userId}`);
    refreshTag(`profile:${store.userId}`);
    return { success: true };
  } catch (error: unknown) {
    console.error('Error deleting store with Drizzle:', error);
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function clearStoreCookieAction() {
  const { cookies } = await import('next/headers');
  (await cookies()).delete('currentStoreId');
  revalidatePath('/dashboard');
  return { success: true };
}

/* ------------------------------------------------------------------ */
/* Apparence de la vitrine                                            */
/* ------------------------------------------------------------------ */

/**
 * Enregistre le brouillon d'apparence. Rien n'est visible des clients.
 *
 * La valeur est normalisée côté serveur : un client malveillant ne peut pas
 * enregistrer une couleur arbitraire ou un bloc de HTML, seulement une
 * combinaison prévue par `storeAppearance`.
 */
export async function saveStoreAppearanceDraftAction(storeId: string, appearance: unknown) {
  try {
    const access = await requireStoreAccess(storeId);
    if (!access.ok) return { success: false, error: access.error };

    const normalized = normalizeAppearance(appearance);
    await db
      .update(stores)
      .set({ appearanceDraft: normalized })
      .where(eq(stores.id, storeId));

    return { success: true, appearance: normalized };
  } catch (error: unknown) {
    console.error('Error saving appearance draft:', error);
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Publie le brouillon : c'est cette valeur que voient les acheteurs.
 *
 * `appearanceUpdatedAt` change à chaque publication et sert de signature au
 * cache client (12 h) : sans cela, un vendeur qui publie un thème ne verrait
 * rien avant plusieurs heures.
 */
export async function publishStoreAppearanceAction(storeId: string, appearance?: unknown) {
  try {
    const access = await requireStoreAccess(storeId);
    if (!access.ok) return { success: false, error: access.error };

    const [row] = await db
      .select({ slug: stores.slug, appearance: stores.appearance, draft: stores.appearanceDraft })
      .from(stores)
      .where(eq(stores.id, storeId))
      .limit(1);

    if (!row) return { success: false, error: 'Boutique introuvable.' };

    const source = appearance ?? row.draft ?? row.appearance ?? {};
    const normalized = normalizeAppearance(source);

    await db
      .update(stores)
      .set({ appearance: normalized, appearanceDraft: normalized, appearanceUpdatedAt: new Date() })
      .where(eq(stores.id, storeId));

    revalidatePath('/');
    revalidatePath(`/${row.slug}`);
    refreshTag('marketplace');
    refreshTag(`store:${storeId}`);

    return { success: true, appearance: normalized };
  } catch (error: unknown) {
    console.error('Error publishing appearance:', error);
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/** Remet la boutique dans son apparence d'origine (brouillon et publié). */
export async function resetStoreAppearanceAction(storeId: string) {
  try {
    const access = await requireStoreAccess(storeId);
    if (!access.ok) return { success: false, error: access.error };

    await db
      .update(stores)
      .set({ appearance: DEFAULT_APPEARANCE, appearanceDraft: DEFAULT_APPEARANCE, appearanceUpdatedAt: new Date() })
      .where(eq(stores.id, storeId));

    const [row] = await db.select({ slug: stores.slug }).from(stores).where(eq(stores.id, storeId)).limit(1);
    if (row) revalidatePath(`/${row.slug}`);
    revalidatePath('/');
    refreshTag('marketplace');
    refreshTag(`store:${storeId}`);

    return { success: true, appearance: DEFAULT_APPEARANCE };
  } catch (error: unknown) {
    console.error('Error resetting appearance:', error);
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
}
