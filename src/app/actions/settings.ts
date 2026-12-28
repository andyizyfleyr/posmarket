'use server'

import { revalidatePath } from 'next/cache'
import { refreshTag } from '@/lib/revalidate'
import { uploadDataUriToR2 } from '@/lib/r2'
import { db } from '@/db'
import { stores, profiles, coupons, storeStaff } from '@/db/schema'
import { eq } from 'drizzle-orm'
import { StoreSettings } from '@/types'
import { validateSocialLinks } from '@/lib/social-links'
import { requireStoreAccess, requireSelfOrAdmin } from '@/lib/authorization'
import { validate } from '@/lib/validation'
import { couponInputSchema, profileUpdateSchema, staffInputSchema } from '@/lib/schemas'

/**
 * Résout la boutique d'une ligne (coupon, membre d'équipe) afin d'en vérifier
 * la propriété avant de la modifier ou de la supprimer.
 */
async function requireRowStoreAccess(
    table: typeof coupons | typeof storeStaff,
    id: string,
): Promise<{ ok: true; storeId: string } | { ok: false; error: string }> {
    const [row] = await db
        .select({ storeId: table.storeId })
        .from(table)
        .where(eq(table.id, id))
        .limit(1)
    if (!row) return { ok: false, error: 'Introuvable' }
    const access = await requireStoreAccess(row.storeId)
    if (!access.ok) return { ok: false, error: access.error }
    return { ok: true, storeId: row.storeId }
}

export async function updateStoreSettingsAction(storeId: string, settings: StoreSettings) {
    try {
        const access = await requireStoreAccess(storeId)
        if (!access.ok) return { success: false, error: access.error }

        // Les anciens clients peuvent ne pas envoyer ce champ : préserver les liens existants.
        if (settings.socialLinks === undefined) {
            const [existing] = await db.select({ settings: stores.settings }).from(stores).where(eq(stores.id, storeId)).limit(1);
            const previous = existing?.settings as Record<string, unknown> | null;
            if (previous?.socialLinks !== undefined) {
                const retained = validateSocialLinks(previous.socialLinks);
                settings = { ...settings, socialLinks: retained.links };
            }
        } else {
            const validated = validateSocialLinks(settings.socialLinks);
            if (validated.error) return { success: false, error: validated.error };
            settings = { ...settings, socialLinks: validated.links };
        }
        // Photo de couverture : conservée si le client ne l'envoie pas (les
        // anciens formulaires l'ignorent), téléversée sur R2 si elle arrive en
        // base64, effacée si la chaîne est vide.
        settings = { ...settings };
        if (settings.coverImage === undefined) {
            const [existing] = await db.select({ settings: stores.settings }).from(stores).where(eq(stores.id, storeId)).limit(1);
            const previousCover = (existing?.settings as Record<string, unknown> | null)?.coverImage;
            if (typeof previousCover === 'string' && previousCover.trim()) {
                settings = { ...settings, coverImage: previousCover.trim() };
            }
        } else {
            const coverInput = typeof settings.coverImage === 'string' ? settings.coverImage.trim() : '';
            if (!coverInput) {
                delete (settings as StoreSettings & { coverImage?: unknown }).coverImage;
            } else if (coverInput.startsWith('data:')) {
                // Format exigé, vérifié côté serveur : le navigateur le fait
                // déjà, mais un appel direct d'action ne doit pas pouvoir
                // enregistrer un portrait ou une vignette en couverture.
                const { inspectCoverDataUri } = await import('@/lib/cover-server');
                const verdict = await inspectCoverDataUri(coverInput);
                if (!verdict.ok) return { success: false, error: verdict.message };
                const r2Cover = await uploadDataUriToR2(coverInput, 'covers').catch(() => null);
                if (!r2Cover) return { success: false, error: "Impossible d'enregistrer la photo de couverture." };
                settings = { ...settings, coverImage: r2Cover };
            } else if (coverInput.startsWith('/api/image/') || /^https:\/\//.test(coverInput)) {
                settings = { ...settings, coverImage: coverInput };
            } else {
                delete (settings as StoreSettings & { coverImage?: unknown }).coverImage;
            }
        }
        if (typeof settings.logo === 'string' && settings.logo.startsWith('data:')) {
            const r2Logo = await uploadDataUriToR2(settings.logo, 'logos').catch(() => null);
            if (r2Logo) settings = { ...settings, logo: r2Logo };
        }

        const slug = settings.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

        await db.update(stores).set({
            name: settings.name,
            slug,
            email: settings.email,
            phone: settings.phone,
            address: settings.address,
            ...(settings.description !== undefined ? { description: settings.description } : {}),
            ninea: settings.ninea,
            settings,
        }).where(eq(stores.id, storeId));

        revalidatePath('/settings');
        // La vitrine publique est un rendu ISR distinct : sans cette purge, la
        // nouvelle couverture (ou le nouveau nom) attendait la fin du cache.
        revalidatePath(`/${slug}`);
        revalidatePath(`/store/${slug}`);
        refreshTag('marketplace');
        refreshTag(`store:${storeId}`);
        return { success: true };
    } catch (error: unknown) {
        console.error('Error updating store settings with Drizzle:', error);
        return { success: false, error: "Impossible de mettre à jour la boutique : " + (error instanceof Error ? error.message : String(error)) };
    }
}

export async function createStoreAction(settings: StoreSettings, userId: string) {
    try {
        // Sans ce contrôle, n'importe qui pouvait créer une boutique au nom
        // d'un autre compte.
        const self = await requireSelfOrAdmin(userId)
        if (!self.ok) return { success: false, error: self.error }

        const validated = validateSocialLinks(settings.socialLinks);
        if (validated.error) return { success: false, error: validated.error };
        settings = { ...settings, socialLinks: validated.links };
        // Couverture éventuelle fournie à la création : téléversée, jamais en base64.
        settings = { ...settings };
        if (typeof settings.coverImage === 'string' && settings.coverImage.startsWith('data:')) {
            const r2Cover = await uploadDataUriToR2(settings.coverImage, 'covers').catch(() => null);
            if (r2Cover) settings = { ...settings, coverImage: r2Cover };
            else delete (settings as StoreSettings & { coverImage?: unknown }).coverImage;
        } else if (!settings.coverImage) {
            delete (settings as StoreSettings & { coverImage?: unknown }).coverImage;
        }
        const slug = settings.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
        
        const [newStore] = await db.insert(stores).values({
            userId,
            name: settings.name,
            slug,
            settings,
            email: settings.email,
            phone: settings.phone,
            address: settings.address,
            description: settings.description ?? '',
            ninea: settings.ninea,
        }).returning();

        revalidatePath('/settings');
        refreshTag('marketplace');
        return { success: true, store: newStore };
    } catch (error: unknown) {
        console.error('Error creating store with Drizzle:', error);
        return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
}

export async function deleteStoreAction(id: string) {
    try {
        const access = await requireStoreAccess(id)
        if (!access.ok) return { success: false, error: access.error }

        await db.delete(stores).where(eq(stores.id, id));
        revalidatePath('/settings');
        refreshTag('marketplace');
        refreshTag(`store:${id}`);
        return { success: true };
    } catch (error: unknown) {
        console.error('Error deleting store with Drizzle:', error);
        return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
}

export async function updateProfileSettingsAction(userId: string, data: { fullName: string, email?: string, avatarUrl?: string }) {
    try {
        const self = await requireSelfOrAdmin(userId)
        if (!self.ok) return { success: false, error: self.error }

        const updateData: Record<string, unknown> = {};
        if (data.fullName) updateData.fullName = data.fullName;
        if (data.email) updateData.email = data.email;

        // Photo de profil : data-URI envoyee sur R2 avant enregistrement, on ne
        // stocke jamais l'image brute en base (meme contrat que
        // updateBuyerProfileAction).
        if (typeof data.avatarUrl !== 'undefined') {
            const raw = String(data.avatarUrl || '').trim();
            if (!raw) {
                updateData.avatarUrl = null;
            } else if (raw.startsWith('data:')) {
                const uploaded = await uploadDataUriToR2(raw, 'avatars').catch(() => null);
                if (!uploaded) return { success: false, error: "La photo n'a pas pu être envoyée. Réessayez." };
                updateData.avatarUrl = uploaded;
            } else if (/^https?:\/\//i.test(raw)) {
                updateData.avatarUrl = raw;
            } else {
                return { success: false, error: 'Format de photo non pris en charge.' };
            }
        }

        await db.update(profiles).set(updateData as Partial<typeof profiles.$inferInsert>).where(eq(profiles.id, userId));

        revalidatePath('/settings');
        revalidatePath('/mon-compte');
        refreshTag('marketplace');
        refreshTag(`profile:${userId}`);
        return { success: true };
    } catch (error: unknown) {
        console.error('Error updating profile with Drizzle:', error);
        return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
}

// Coupons
type CouponInput = {
  code?: string;
  discountPct?: number | string;
  active?: boolean;
  expiresAt?: string | Date | null;
}

export async function saveCouponAction(coupon: CouponInput, storeId: string) {
    try {
        const access = await requireStoreAccess(storeId)
        if (!access.ok) return { success: false, error: access.error }

        const validated = validate(couponInputSchema, coupon);
        if (!validated) return { success: false, error: 'Code promo manquant' };
        coupon = validated as unknown as CouponInput;

        const [saved] = await db.insert(coupons).values({
            storeId,
            code: String(coupon.code).toUpperCase(),
            discountPct: String(coupon.discountPct ?? 10),
            active: coupon.active !== false,
            expiresAt: coupon.expiresAt ? new Date(coupon.expiresAt) : null,
        }).returning();

        revalidatePath('/settings');
        return { success: true, coupon: saved };
    } catch (error: unknown) {
        console.error('Error saving coupon with Drizzle:', error);
        return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
}

export async function deleteCouponAction(id: string) {
    try {
        const access = await requireRowStoreAccess(coupons, id)
        if (!access.ok) return { success: false, error: access.error }

        await db.delete(coupons).where(eq(coupons.id, id));
        revalidatePath('/settings');
        return { success: true };
    } catch (error: unknown) {
        console.error('Error deleting coupon with Drizzle:', error);
        return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
}

export async function toggleCouponAction(id: string, active: boolean) {
    try {
        const access = await requireRowStoreAccess(coupons, id)
        if (!access.ok) return { success: false, error: access.error }

        await db.update(coupons).set({ active }).where(eq(coupons.id, id));
        revalidatePath('/settings');
        return { success: true };
    } catch (error: unknown) {
        console.error('Error toggling coupon with Drizzle:', error);
        return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
}

// Staff
type StaffInput = {
  email?: string;
  role?: string;
  password?: string;
}

export async function addStaffAction(staff: StaffInput, storeId: string) {
    try {
        const access = await requireStoreAccess(storeId)
        if (!access.ok) return { success: false, error: access.error }

        const validated = validate(staffInputSchema, staff);
        if (!validated) return { success: false, error: 'Email manquant' };
        staff = validated as unknown as StaffInput;

        const email = String(staff?.email || '').trim().toLowerCase();
        if (!email) return { success: false, error: 'Email manquant' };

        const [profile] = await db.select().from(profiles).where(eq(profiles.email, email)).limit(1);
        if (!profile) {
            return {
                success: false,
                error: "Aucun compte n'est associé à cet email. L'employé doit d'abord créer son compte avant d'être ajouté à votre équipe.",
            };
        }
        if (profile.accountType === 'buyer' && !profile.isSuperAdmin) {
            return {
                success: false,
                error: "Cet email est associé à un compte acheteur. L'employé doit disposer d'un compte vendeur pour accéder au POS.",
            };
        }

        await db.insert(storeStaff).values({
            storeId,
            userId: profile.id,
            role: staff.role || 'SELLER',
        }).onConflictDoNothing();

        revalidatePath('/settings');
        return { success: true, staff: { ...staff, id: profile.id, userId: profile.id } };
    } catch (error: unknown) {
        console.error('Error adding staff with Drizzle:', error);
        return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
}

export async function deleteStaffAction(id: string) {
    try {
        const access = await requireRowStoreAccess(storeStaff, id)
        if (!access.ok) return { success: false, error: access.error }

        await db.delete(storeStaff).where(eq(storeStaff.id, id));
        revalidatePath('/settings');
        return { success: true };
    } catch (error: unknown) {
        console.error('Error deleting staff with Drizzle:', error);
        return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
}

export async function updateProfileAction(userId: string, data: { fullName: string, email?: string, avatarUrl?: string }) {
    const validated = validate(profileUpdateSchema, data);
    if (!validated) {
        return { success: false, error: 'Données de profil invalides.' };
    }
    return updateProfileSettingsAction(userId, validated as { fullName: string; email?: string; avatarUrl?: string });
}
