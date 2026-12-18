import { db } from '@/db'
import { profiles } from '@/db/schema'
import { eq } from 'drizzle-orm'
import { refreshTag } from '@/lib/revalidate'
import { SubscriptionTier, SubscriptionDuration, SubscriptionTierStatus } from '@/types'
import { SUBSCRIPTION_PLANS } from '@/constants'

export function isPayableTier(tier: SubscriptionTier): tier is keyof typeof SUBSCRIPTION_PLANS {
    return tier === 'STARTER' || tier === 'PRO' || tier === 'ENTERPRISE';
}

/** Ventes en ligne (vitrine publique) réservées aux formules payantes Pro+. */
export function isStorefrontTier(tier: SubscriptionTier): boolean {
    return tier === 'PRO' || tier === 'ENTERPRISE';
}

/**
 * Détermine si la vitrine publique d'une boutique est accessible.
 *
 * Règle :
 *  - Pro / Entreprise : vitrine ouverte (abonnement actif requis, déjà vérifié par l'appelant).
 *  - Starter : grâce de 30 jours depuis storefront_enabled_at, tant que
 *    l'abonnement est actif et non expiré. Au-delà, POS-only jusqu'au passage en Pro+.
 *  - NONE / inconnu : jamais de vitrine publique.
 */
export function isStorefrontPubliclyVisible({
    tier,
    status,
    endDate,
    storefrontEnabledAt,
}: {
    tier: SubscriptionTier;
    status: SubscriptionTierStatus;
    endDate: string | Date | null | undefined;
    storefrontEnabledAt: string | Date | null | undefined;
}): boolean {
    if (isStorefrontTier(tier)) return true;
    if (tier !== 'STARTER') return false;
    if (status !== 'ACTIVE') return false;
    if (!endDate || new Date(endDate) < new Date()) return false;
    if (!storefrontEnabledAt) return false;

    const graceEnd = new Date(storefrontEnabledAt);
    graceEnd.setDate(graceEnd.getDate() + 30);
    return new Date() < graceEnd;
}

export function subscriptionAmount(tier: SubscriptionTier, duration: SubscriptionDuration): number | null {
    if (!isPayableTier(tier)) return null;
    const plan = SUBSCRIPTION_PLANS[tier];
    if (!plan) return null;
    if (duration === 'quarterly') return plan.priceQuarterly;
    if (duration === 'annual') return plan.priceAnnual;
    return plan.priceMonthly;
}

export async function activateSubscription(userId: string, tier: SubscriptionTier, duration: SubscriptionDuration) {
    const startDate = new Date();
    const endDate = new Date();

    if (duration === 'monthly') {
        endDate.setMonth(startDate.getMonth() + 1);
    } else if (duration === 'quarterly') {
        endDate.setMonth(startDate.getMonth() + 3);
    } else if (duration === 'annual') {
        endDate.setFullYear(startDate.getFullYear() + 1);
    }

    await db.update(profiles).set({
        subscriptionTier: tier,
        subscriptionDuration: duration,
        subscriptionStartDate: startDate,
        subscriptionEndDate: endDate,
        subscriptionStatus: 'ACTIVE'
    }).where(eq(profiles.id, userId));
    // Le profil est lu via `unstable_cache` (tag `profile:<id>`) : sans cette
    // invalidation, la page Abonnement affichait l'ancien plan jusqu'à 5 min.
    refreshTag(`profile:${userId}`);
}