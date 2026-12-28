'use server'

import { storeProfileFields } from '@/lib/store-profile';

import { db } from '@/db'
import { stores, products, productStats, productReviews, orders, orderItems, buyerAddresses, profiles, coupons } from '@/db/schema'
import { eq, sql, and, or, desc, inArray } from 'drizzle-orm'
import { unstable_cache } from 'next/cache'
import { revalidatePath } from 'next/cache'
import { refreshTag } from '@/lib/revalidate'
import { getCurrentSession } from '@/app/actions/session'
import { notify, getStorePhone } from '@/lib/notifications'
import { generateProductSlug } from '@/utils/slug'
import { uploadDataUriToR2 } from '@/lib/r2'
import { getClientIp, rateLimit, rateLimitMessage } from '@/lib/rate-limit'
import { validate } from '@/lib/validation'
import {
  buyerAddressSchema,
  buyerProfileUpdateSchema,
  reviewPayloadSchema,
} from '@/lib/schemas'
import { StoreData, BusinessVertical, ProductOption, ProductVariant, WholesaleTier, SubscriptionTier, SubscriptionTierStatus } from '@/types'
import { isStorefrontPubliclyVisible } from '@/lib/subscription'

const CATALOG_TAG = 'marketplace'

/**
 * IDs des boutiques dont le badge « Vérifiée » est actif (`verified_at` non
 * nul — distribué par l'admin via /pam/stores).
 *
 * Lecture brute : la colonne n'existe pas dans le schéma Drizzle tant que la
 * migration 0036 n'est pas appliquée, et on refuse de faire tomber tout le
 * catalogue pour un badge. Toute erreur → aucune boutique vérifiée.
 */
async function fetchVerifiedStoreIds(): Promise<Set<string>> {
  try {
    const rows = await db.execute(
      sql`SELECT id::text AS id FROM stores WHERE verified_at IS NOT NULL`,
    );
    return new Set((rows.rows as Array<{ id: string }>).map((r) => r.id));
  } catch {
    return new Set();
  }
}



type SaveAddressPayload = {
  id?: string;
  userId?: string;
  email?: string;
  name: string;
  fullName: string;
  phone: string;
  address: string;
  city: string;
  isDefault: boolean;
}

type ReviewPayload = {
  rating: number;
  comment?: string;
  author?: string;
  authorName?: string;
}

async function fetchMarketplaceDataUncached(): Promise<StoreData[]> {
  try {
    const [verifiedIds, storesData, productsData, productStatsData, salesCountsData, reviewsAggData] = await Promise.all([
      fetchVerifiedStoreIds(),
      db
        .select({
          id: stores.id,
          userId: stores.userId,
          name: stores.name,
          slug: stores.slug,
          email: stores.email,
          phone: stores.phone,
          address: stores.address,
          ninea: stores.ninea,
          description: stores.description,
          views: stores.views,
          businessType: stores.businessType,
          createdAt: stores.createdAt,
          settings: sql<
            Record<string, unknown> | null
          >`${stores.settings} - 'logo'`,
          hasLogo: sql<boolean>`TRIM(COALESCE(${stores.settings}->>'logo','')) <> ''`,
          // Apparence publiée + signature de cache (thème de la vitrine).
          appearance: stores.appearance,
          appearanceUpdatedAt: stores.appearanceUpdatedAt,
          // Abonnement du propriétaire : utilisé pour masquer la vitrine
          // publique des boutiques Starter hors grâce.
          subTier: profiles.subscriptionTier,
          subStatus: profiles.subscriptionStatus,
          subEndDate: profiles.subscriptionEndDate,
          storefrontEnabledAt: stores.storefrontEnabledAt,
        })
        .from(stores)
        .leftJoin(profiles, eq(stores.userId, profiles.id)),
      db
        .select({
          id: products.id,
          storeId: products.storeId,
          name: products.name,
          description: products.description,
          price: products.price,
          originalPrice: products.originalPrice,
          stock: products.stock,
          mainCategory: products.mainCategory,
          businessType: products.businessType,
          wholesalePrice: products.wholesalePrice,
          wholesaleMinQty: products.wholesaleMinQty,
          wholesaleTiers: products.wholesaleTiers,
          isOnline: products.isOnline,
          views: products.views,
          image: sql<
            string | null
          >`CASE WHEN ${products.image} LIKE 'data:%' THEN NULL ELSE ${products.image} END`,
          images: sql<unknown>`
            CASE 
              WHEN ${products.images} IS NOT NULL AND jsonb_typeof(${products.images}) = 'array' AND jsonb_array_length(${products.images}) > 0
              THEN (
                SELECT COALESCE(jsonb_agg(elem), '[]'::jsonb)
                FROM jsonb_array_elements(${products.images}) AS elem
                WHERE elem#>>'{}' NOT LIKE 'data:%'
              )
              ELSE '[]'::jsonb 
            END
          `,
          unit: products.unit,
          deliveryTime: products.deliveryTime,
          preparationTime: products.preparationTime,
          // Métadonnées du fichier digital : la clé R2 reste côté serveur.
          digitalFileName: products.digitalFileName,
          digitalFileSize: products.digitalFileSize,
          digitalFileType: products.digitalFileType,
          digitalLicense: products.digitalLicense,
          digitalVersion: products.digitalVersion,
          digitalMaxDownloads: products.digitalMaxDownloads,
          digitalKind: products.digitalKind,
          digitalCta: products.digitalCta,
          digitalMinPrice: products.digitalMinPrice,
          digitalReleaseAt: products.digitalReleaseAt,
          digitalDepositPct: products.digitalDepositPct,
          digitalCapacity: products.digitalCapacity,
          digitalJoinUrl: products.digitalJoinUrl,
          options: products.options,
          variants: products.variants,
          createdAt: products.createdAt,
          // « A une image » = une source réellement servable : photo
          // principale (data URL ou URL distante) ou galerie non vide.
          hasImage: sql<boolean>`(
            (${products.image} IS NOT NULL AND TRIM(${products.image}) <> '')
            OR (
              ${products.images} IS NOT NULL
              AND jsonb_typeof(${products.images}) = 'array'
              AND jsonb_array_length(${products.images}) > 0
            )
          )`,
        })
        .from(products)
        .where(eq(products.isOnline, true)),
      db.select().from(productStats).catch(() => []),
      db
        .select({
          productId: orderItems.productId,
          totalSales: sql<number>`COALESCE(SUM(${orderItems.quantity}), 0)::int`,
        })
        .from(orderItems)
        .where(sql`${orderItems.productId} IS NOT NULL`)
        .groupBy(orderItems.productId)
        .catch(() => []),
      db
        .select({
          storeId: productReviews.storeId,
          averageRating: sql<string>`COALESCE(ROUND(AVG(${productReviews.rating})::numeric, 2), 0)::text`,
          reviewCount: sql<number>`COUNT(${productReviews.id})::int`,
        })
        .from(productReviews)
        .groupBy(productReviews.storeId)
        .catch(() => []),
    ]);

    const toImageRef = (
      uri: string | null | undefined,
      hasImage: boolean | null | undefined,
      apiId: string
    ): string => {
      // Une URL distante (R2, CDN, Supabase…) se sert telle quelle.
      const direct = typeof uri === 'string' ? uri.trim() : '';
      if (direct && !direct.startsWith('data:')) return direct;
      // Photo en base (data URL) ou galerie : l'endpoint dédié sert les octets
      // à la demande et retombe sur `images[0]` quand `image` est vide. C'est
      // lui qui évite le « Visuel indisponible » d'un produit illustré.
      return hasImage ? `/api/products/${apiId}/image` : '';
    };

    const toGalleryRefs = (uris: unknown): string[] => {
      if (!Array.isArray(uris)) return [];
      const refs: string[] = [];
      for (const raw of uris) {
        if (typeof raw !== 'string') continue;
        const ref = raw.trim();
        // Les data URLs de galerie sont servies par `/api/products/{id}/image?i=`,
        // jamais transportées dans le payload.
        if (!ref || ref.startsWith('data:')) continue;
        if (!refs.includes(ref)) refs.push(ref);
      }
      return refs;
    };

    const productStatsMap = Object.fromEntries((productStatsData || []).map((s) => [s.productId, s]));
    const orderSalesMap = Object.fromEntries(
      (salesCountsData || [])
        .filter((s) => s.productId)
        .map((s) => [s.productId!, Number(s.totalSales) || 0])
    );
    const storeReviewsMap = Object.fromEntries(
      (reviewsAggData || []).map((r) => [
        r.storeId,
        {
          rating: Number(r.averageRating) || 0,
          reviewCount: Number(r.reviewCount) || 0,
        },
      ])
    );

    const productsByStoreMap: Record<string, Array<(typeof productsData)[number]>> = {};
    (productsData || []).forEach((p) => {
      if (!productsByStoreMap[p.storeId]) productsByStoreMap[p.storeId] = [];
      productsByStoreMap[p.storeId].push(p);
    });

    const marketplaceStores: StoreData[] = (storesData || [])
      .filter((s) =>
        isStorefrontPubliclyVisible({
          tier: (s.subTier || 'NONE') as SubscriptionTier,
          status: (s.subStatus || 'NONE') as SubscriptionTierStatus,
          endDate: s.subEndDate,
          storefrontEnabledAt: s.storefrontEnabledAt,
        }),
      )
      .map((s) => {
      const settingsObj: Record<string, unknown> = { ...(s.settings || {}) };
      if (s.hasLogo) {
        settingsObj.logo = `/api/image/s${s.id}`;
      }
      const { description } = storeProfileFields(settingsObj, s);
      
      return {
        id: s.id,
        slug: s.slug,
        ownerId: s.userId,
        description: description,
        // Objet brut : la validation (et les valeurs par défaut) se fait dans
        // `normalizeAppearance`, partagé avec l'éditeur du vendeur.
        appearance: (s.appearance ?? null) as StoreData['appearance'],
        appearanceUpdatedAt:
          s.appearanceUpdatedAt instanceof Date
            ? s.appearanceUpdatedAt.toISOString()
            : (s.appearanceUpdatedAt ?? null),
        views: s.views || 0,
        rating: storeReviewsMap[s.id]?.rating || 0,
        reviewCount: storeReviewsMap[s.id]?.reviewCount || 0,
        isVerified: verifiedIds.has(s.id),
        createdAt:
          s.createdAt instanceof Date ? s.createdAt.toISOString() : String(s.createdAt || ''),
        // Type de vitrine (commerce ou restauration).
        business_type:
          (s.businessType as BusinessVertical) ||
          (settingsObj.businessType as BusinessVertical) ||
          undefined,
        settings: {
          name: s.name,
          email: s.email || '',
          phone: s.phone || '',
          address: s.address || '',
          ninea: s.ninea || '',
          description: description,
          ...(settingsObj as Partial<StoreData['settings']>)
        },
        products: (productsByStoreMap[s.id] || [])
          .map((p) => {
            const stats = productStatsMap[p.id];
            const realSales = Math.max(Number(orderSalesMap[p.id] || 0), Number(stats?.totalSales || 0));
            return {
              id: p.id,
              name: p.name,
              price: Number(p.price) || 0,
              originalPrice: p.originalPrice ? Number(p.originalPrice) : undefined,
              image: toImageRef(p.image, p.hasImage, p.id),
              images: toGalleryRefs(p.images),
              storeVerified: verifiedIds.has(s.id),
              unit: p.unit || undefined,
              deliveryTime: p.deliveryTime || undefined,
              preparationTime: p.preparationTime || undefined,
              stock: p.stock || 0,
              category: p.mainCategory || 'Autre',
              mainCategory: p.mainCategory || '',
              description: p.description || '',
              isOnline: p.isOnline !== false,
              views: p.views || 0,
              rating: stats?.averageRating ? parseFloat(stats.averageRating) : 0,
              reviewCount: stats?.reviewCount ? Number(stats.reviewCount) : 0,
              salesCount: realSales,
              wholesalePrice: p.wholesalePrice ? parseFloat(p.wholesalePrice) : undefined,
              wholesaleMinQty: p.wholesaleMinQty ?? undefined,
              wholesaleTiers: Array.isArray(p.wholesaleTiers) ? (p.wholesaleTiers as Array<{ minQty: number; price: number }>) : [],
              options: Array.isArray(p.options) ? (p.options as ProductOption[]) : [],
              variants: Array.isArray(p.variants) ? (p.variants as ProductVariant[]) : [],
              businessType: (p.businessType as BusinessVertical) || undefined,
              digitalFileName: p.digitalFileName || undefined,
              digitalFileSize: p.digitalFileSize ?? undefined,
              digitalFileType: p.digitalFileType || undefined,
              digitalLicense: p.digitalLicense || undefined,
              digitalVersion: p.digitalVersion || undefined,
              digitalMaxDownloads: p.digitalMaxDownloads ?? undefined,
              digitalKind: p.digitalKind || undefined,
              digitalCta: p.digitalCta || undefined,
              digitalMinPrice:
                p.digitalMinPrice != null ? parseFloat(String(p.digitalMinPrice)) : undefined,
              digitalReleaseAt:
                p.digitalReleaseAt instanceof Date
                  ? p.digitalReleaseAt.toISOString()
                  : p.digitalReleaseAt
                    ? String(p.digitalReleaseAt)
                    : undefined,
              digitalDepositPct: p.digitalDepositPct ?? undefined,
              digitalCapacity: p.digitalCapacity ?? undefined,
              digitalJoinUrl: p.digitalJoinUrl || undefined,
              createdAt:
                p.createdAt instanceof Date
                  ? p.createdAt.toISOString()
                  : p.createdAt
                    ? String(p.createdAt)
                    : undefined,
            };
          }),
        customers: [],
        orders: [],
        invoices: [],
        staff: []
      };
    });

    return marketplaceStores;
  } catch (error: unknown) {
    console.error('Error fetching marketplace data with Drizzle:', error);
    return [];
  }
}

const getCachedMarketplaceData = unstable_cache(fetchMarketplaceDataUncached, ['marketplace-catalog'], {
  tags: [CATALOG_TAG],
  revalidate: 3600,
});

export async function fetchMarketplaceData(): Promise<StoreData[]> {
  return getCachedMarketplaceData();
}

/**
 * Catalogue allégé dédié à l'accueil mobile.
 *
 * L'accueil n'a besoin que des cartes produit (prix, image, stock, note,
 * options/variantes) et des informations de vitrine. On évite ainsi de
 * transporter descriptions, galeries, clients, commandes et factures.
 */
async function fetchHomeMarketplaceDataUncached(): Promise<StoreData[]> {
  try {
    const [verifiedIds, storesData, productsData, productStatsData, salesCountsData, reviewsAggData] = await Promise.all([
      fetchVerifiedStoreIds(),
      db
        .select({
          id: stores.id,
          name: stores.name,
          slug: stores.slug,
          views: stores.views,
          businessType: stores.businessType,
          createdAt: stores.createdAt,
          settings: sql<Record<string, unknown> | null>`${stores.settings} - 'logo'`,
          hasLogo: sql<boolean>`TRIM(COALESCE(${stores.settings}->>'logo','')) <> ''`,
          subTier: profiles.subscriptionTier,
          subStatus: profiles.subscriptionStatus,
          subEndDate: profiles.subscriptionEndDate,
          storefrontEnabledAt: stores.storefrontEnabledAt,
        })
        .from(stores)
        .leftJoin(profiles, eq(stores.userId, profiles.id)),
      db
        .select({
          id: products.id,
          storeId: products.storeId,
          name: products.name,
          price: products.price,
          originalPrice: products.originalPrice,
          stock: products.stock,
          mainCategory: products.mainCategory,
          businessType: products.businessType,
          digitalFileName: products.digitalFileName,
          digitalFileSize: products.digitalFileSize,
          digitalFileType: products.digitalFileType,
          digitalLicense: products.digitalLicense,
          digitalVersion: products.digitalVersion,
          digitalMaxDownloads: products.digitalMaxDownloads,
          digitalKind: products.digitalKind,
          digitalCta: products.digitalCta,
          digitalMinPrice: products.digitalMinPrice,
          digitalReleaseAt: products.digitalReleaseAt,
          digitalDepositPct: products.digitalDepositPct,
          digitalCapacity: products.digitalCapacity,
          digitalJoinUrl: products.digitalJoinUrl,
          wholesalePrice: products.wholesalePrice,
          wholesaleMinQty: products.wholesaleMinQty,
          wholesaleTiers: products.wholesaleTiers,
          isOnline: products.isOnline,
          views: products.views,
          image: sql<string | null>`CASE WHEN ${products.image} LIKE 'data:%' THEN NULL ELSE ${products.image} END`,
          unit: products.unit,
          options: products.options,
          variants: products.variants,
          createdAt: products.createdAt,
          // « A une image » = une source réellement servable : photo
          // principale (data URL ou URL distante) ou galerie non vide.
          hasImage: sql<boolean>`(
            (${products.image} IS NOT NULL AND TRIM(${products.image}) <> '')
            OR (
              ${products.images} IS NOT NULL
              AND jsonb_typeof(${products.images}) = 'array'
              AND jsonb_array_length(${products.images}) > 0
            )
          )`,
        })
        .from(products)
        .where(eq(products.isOnline, true)),
      db.select().from(productStats).catch(() => []),
      db
        .select({
          productId: orderItems.productId,
          totalSales: sql<number>`COALESCE(SUM(${orderItems.quantity}), 0)::int`,
        })
        .from(orderItems)
        .where(sql`${orderItems.productId} IS NOT NULL`)
        .groupBy(orderItems.productId)
        .catch(() => []),
      db
        .select({
          storeId: productReviews.storeId,
          averageRating: sql<string>`COALESCE(ROUND(AVG(${productReviews.rating})::numeric, 2), 0)::text`,
          reviewCount: sql<number>`COUNT(${productReviews.id})::int`,
        })
        .from(productReviews)
        .groupBy(productReviews.storeId)
        .catch(() => []),
    ]);

    const toImageRef = (
      uri: string | null | undefined,
      hasImage: boolean | null | undefined,
      apiId: string,
    ): string => {
      const direct = typeof uri === 'string' ? uri.trim() : '';
      if (direct && !direct.startsWith('data:')) return direct;
      return hasImage ? `/api/products/${apiId}/image` : '';
    };

    const productStatsMap = Object.fromEntries(
      (productStatsData || []).map((s) => [s.productId, s]),
    );
    const orderSalesMap = Object.fromEntries(
      (salesCountsData || [])
        .filter((s) => s.productId)
        .map((s) => [s.productId!, Number(s.totalSales) || 0]),
    );
    const storeReviewsMap = Object.fromEntries(
      (reviewsAggData || []).map((r) => [
        r.storeId,
        {
          rating: Number(r.averageRating) || 0,
          reviewCount: Number(r.reviewCount) || 0,
        },
      ]),
    );

    const productsByStoreMap: Record<string, Array<(typeof productsData)[number]>> = {};
    (productsData || []).forEach((p) => {
      if (!productsByStoreMap[p.storeId]) productsByStoreMap[p.storeId] = [];
      productsByStoreMap[p.storeId].push(p);
    });

    return (storesData || [])
      .filter((s) =>
        isStorefrontPubliclyVisible({
          tier: (s.subTier || 'NONE') as SubscriptionTier,
          status: (s.subStatus || 'NONE') as SubscriptionTierStatus,
          endDate: s.subEndDate,
          storefrontEnabledAt: s.storefrontEnabledAt,
        }),
      )
      .map((s) => {
        const settingsObj: Record<string, unknown> = { ...(s.settings || {}) };
        if (s.hasLogo) settingsObj.logo = `/api/image/s${s.id}`;

        return {
          id: s.id,
          slug: s.slug,
          name: s.name,
          views: s.views || 0,
          rating: storeReviewsMap[s.id]?.rating || 0,
          reviewCount: storeReviewsMap[s.id]?.reviewCount || 0,
          isVerified: verifiedIds.has(s.id),
          createdAt:
            s.createdAt instanceof Date ? s.createdAt.toISOString() : String(s.createdAt || ''),
          // Le type vient de la colonne, pas des réglages.
          business_type:
            (s.businessType as BusinessVertical) ||
            (settingsObj.businessType as BusinessVertical) ||
            undefined,
          settings: {
            name: s.name,
            email: '',
            phone: '',
            address: '',
            ninea: '',
            ...(settingsObj as Partial<StoreData['settings']>),
          },
          products: (productsByStoreMap[s.id] || []).map((p) => {
            const stats = productStatsMap[p.id];
            const realSales = Math.max(
              Number(orderSalesMap[p.id] || 0),
              Number(stats?.totalSales || 0),
            );
            return {
              id: p.id,
              name: p.name,
              price: Number(p.price) || 0,
              originalPrice: p.originalPrice ? Number(p.originalPrice) : undefined,
              image: toImageRef(p.image, p.hasImage, p.id),
              storeVerified: verifiedIds.has(s.id),
              stock: p.stock || 0,
              category: p.mainCategory || 'Autre',
              mainCategory: p.mainCategory || '',
              isOnline: p.isOnline !== false,
              views: p.views || 0,
              rating: stats?.averageRating ? parseFloat(stats.averageRating) : 0,
              reviewCount: stats?.reviewCount ? Number(stats.reviewCount) : 0,
              salesCount: realSales,
              unit: p.unit || undefined,
              wholesalePrice: p.wholesalePrice ? parseFloat(p.wholesalePrice) : undefined,
              wholesaleMinQty: p.wholesaleMinQty ?? undefined,
              wholesaleTiers: Array.isArray(p.wholesaleTiers)
                ? (p.wholesaleTiers as WholesaleTier[])
                : [],
              options: Array.isArray(p.options) ? (p.options as ProductOption[]) : [],
              variants: Array.isArray(p.variants) ? (p.variants as ProductVariant[]) : [],
              businessType: (p.businessType as BusinessVertical) || undefined,
              digitalFileName: p.digitalFileName || undefined,
              digitalFileSize: p.digitalFileSize ?? undefined,
              digitalFileType: p.digitalFileType || undefined,
              digitalLicense: p.digitalLicense || undefined,
              digitalVersion: p.digitalVersion || undefined,
              digitalMaxDownloads: p.digitalMaxDownloads ?? undefined,
              digitalKind: p.digitalKind || undefined,
              digitalCta: p.digitalCta || undefined,
              digitalMinPrice:
                p.digitalMinPrice != null ? parseFloat(String(p.digitalMinPrice)) : undefined,
              digitalReleaseAt:
                p.digitalReleaseAt instanceof Date
                  ? p.digitalReleaseAt.toISOString()
                  : p.digitalReleaseAt
                    ? String(p.digitalReleaseAt)
                    : undefined,
              digitalDepositPct: p.digitalDepositPct ?? undefined,
              digitalCapacity: p.digitalCapacity ?? undefined,
              digitalJoinUrl: p.digitalJoinUrl || undefined,
              createdAt:
                p.createdAt instanceof Date
                  ? p.createdAt.toISOString()
                  : p.createdAt
                    ? String(p.createdAt)
                    : undefined,
            };
          }),
        } as StoreData;
      })
      // Un annuaire de vitrines vides n'apporte rien : seules les boutiques
      // qui ont au moins un produit publié sont listées.
      .filter((store) => (store.products?.length || 0) > 0);
  } catch (error: unknown) {
    console.error('Error fetching home marketplace data:', error);
    return [];
  }
}

const getCachedHomeMarketplaceData = unstable_cache(
  fetchHomeMarketplaceDataUncached,
  ['marketplace-home'],
  {
    tags: [CATALOG_TAG],
    revalidate: 3600,
  },
);

export async function fetchHomeMarketplaceData(): Promise<StoreData[]> {
  return getCachedHomeMarketplaceData();
}

const normalizeImageUrl = (uri: string | null | undefined): string => {
  if (!uri) return '';
  if (uri.startsWith('data:')) return '';
  return uri;
};

/**
 * Identité de l'acheteur, établie EXCLUSIVEMENT à partir de la session Auth.js.
 *
 * Une version antérieure acceptait un `fallbackIdOrEmail` transmis par le
 * client et, à défaut de session, résolvait — voire créait — le profil
 * correspondant. Sans être connecté, il suffisait donc de passer l'email de
 * quelqu'un d'autre pour lire ses commandes et ses adresses, modifier son
 * profil ou y injecter une adresse.
 *
 * Le paramètre est conservé pour ne pas casser les appels existants côté
 * client, mais il n'est plus utilisé : l'identité vient du cookie de session.
 */
const resolveCurrentBuyer = async (_fallbackIdOrEmail?: string) => {
  const { user: sessionUser } = await getCurrentSession();
  const sessionId = sessionUser?.id ? String(sessionUser.id) : '';
  if (!sessionId) return { user: null };

  const select = {
    id: profiles.id,
    email: profiles.email,
    fullName: profiles.fullName,
    phone: profiles.phone,
    companyName: profiles.companyName,
    ninea: profiles.ninea,
    avatarUrl: profiles.avatarUrl,
    createdAt: profiles.createdAt
  };

  const [existing] = await db.select(select).from(profiles).where(eq(profiles.id, sessionId)).limit(1);
  if (existing) return { user: existing };

  // Compte Auth.js valide mais profil pas encore créé : on l'aligne une fois.
  const email = String(sessionUser?.email || '').trim().toLowerCase();
  if (!email) return { user: null };
  try {
    const [created] = await db
      .insert(profiles)
      .values({
        id: sessionId,
        email,
        fullName: String(sessionUser?.user_metadata?.full_name || email.split('@')[0] || 'Client'),
      })
      .returning(select);
    if (created) return { user: created };
  } catch {
    const [retry] = await db.select(select).from(profiles).where(eq(profiles.id, sessionId)).limit(1);
    return { user: retry || null };
  }
  return { user: null };
}

export async function saveProductReviewAction(
  storeId: string,
  productId: string,
  reviewData?: ReviewPayload,
) {
  try {
    if (!storeId || !productId) {
      return { success: false, error: 'Données d\'avis invalides' };
    }
    const validated = validate(reviewPayloadSchema, reviewData || {});
    if (!validated) {
      return { success: false, error: 'Données d\'avis invalides' };
    }
    const data = validated;
    const rating = Math.min(5, Math.max(1, Number(data.rating) || 5));

    // Avis : les visiteurs anonymes peuvent spammer sans limite et faire
    // fonctionner la moyenne d'une boutique.
    const ip = await getClientIp();
    const reviewer = await resolveCurrentBuyer();
    const scope = reviewer.user?.id || ip;
    const perScope = rateLimit(`review:${storeId}:${productId}:${scope}`, 3, 60 * 60 * 1000);
    const perIp = rateLimit(`review:ip:${ip}`, 20, 60 * 60 * 1000);
    if (!perScope.ok) return { success: false, error: rateLimitMessage(perScope.retryAfterSeconds) };
    if (!perIp.ok) return { success: false, error: rateLimitMessage(perIp.retryAfterSeconds) };

    const { user } = reviewer;

    const [review] = await db
      .insert(productReviews)
      .values({
        storeId,
        productId,
        userId: user?.id || null,
        authorName: user ? (user.fullName || user.email?.split('@')[0] || 'Client') : (data.author || data.authorName || 'Anonyme'),
        rating,
        comment: data.comment || '',
      })
      .returning();

    const [{ count }] = await db
      .select({ count: sql<number>`count(*)` })
      .from(productReviews)
      .where(eq(productReviews.productId, productId));

    const [avgRow] = await db
      .select({ avg: sql<string>`avg(rating)` })
      .from(productReviews)
      .where(eq(productReviews.productId, productId));

    const avg = Number(avgRow?.avg || rating);

    await db
      .insert(productStats)
      .values({
        storeId,
        productId,
        averageRating: avg.toFixed(2),
        reviewCount: Number(count),
        totalSales: 0,
      })
      .onConflictDoUpdate({
        target: productStats.productId,
        set: { averageRating: avg.toFixed(2), reviewCount: Number(count) },
      });

    refreshTag(CATALOG_TAG);
    refreshTag(`reviews:${productId}`);
    refreshTag(`store-reviews:${storeId}`);

    try {
      const storeInfo = await getStorePhone(storeId);
      if (storeInfo) {
        const [prod] = await db.select({ id: products.id, name: products.name }).from(products).where(eq(products.id, productId)).limit(1);
        await notify({
          userId: storeInfo.ownerId,
          email: storeInfo.email || '',
          eventType: 'NOUVEL_AVIS',
          title: 'Nouvel avis',
          body: `Un nouvel avis (${rating}/5) a été publié sur un de vos produits.`,
          templateParams: [String(rating), String(count)],
          emailData: { rating, count, product: prod?.name || '', productSlug: prod ? generateProductSlug({ id: prod.id, name: prod.name }) : '', buyer: review.authorName || '' },
        });
      }
    } catch {}

    return { success: true, error: undefined, review };
  } catch (error) {
    console.error('Error saving review:', error);
    const message = error instanceof Error ? error.message : 'Erreur lors de l\'enregistrement de l\'avis';
    return { success: false, error: message };
  }
}

/**
* Avis d'un produit avec la photo de son auteur.
  *
  * Jointure externe sur `profiles` : les avis anonymes (`user_id` NULL) n'ont
  * pas de photo et conservent l'affichage par initiale côté client.
  * Les avis boostés fournissent `author_avatar` depuis le pool admin.
  */
const getCachedProductReviews = (productId: string) =>
  unstable_cache(
    async () => {
      const rows = await db
        .select({
          id: productReviews.id,
          rating: productReviews.rating,
          comment: productReviews.comment,
          createdAt: productReviews.createdAt,
          authorName: productReviews.authorName,
          avatarUrl: profiles.avatarUrl,
          authorAvatar: productReviews.authorAvatar,
          sellerReply: productReviews.sellerReply,
        })
        .from(productReviews)
        .leftJoin(profiles, eq(productReviews.userId, profiles.id))
        .where(eq(productReviews.productId, productId))
        .orderBy(desc(productReviews.createdAt));

      return rows.map((r) => ({
        id: r.id,
        author: r.authorName || 'Anonyme',
        avatarUrl: r.avatarUrl || r.authorAvatar || null,
        rating: Number(r.rating) || 0,
        comment: r.comment || '',
        date: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt || ''),
        productId,
        sellerReply: r.sellerReply || null,
      }));
    },
    ['product-reviews', productId],
    {
      tags: [`reviews:${productId}`, CATALOG_TAG],
      revalidate: 3600,
    }
  )();

export async function fetchProductReviewsAction(productId: string) {
  if (!productId) return { success: false, error: 'Produit invalide', reviews: [] };

  try {
    const reviews = await getCachedProductReviews(productId);
    return {
      success: true,
      error: undefined,
      reviews,
    };
  } catch (error) {
    console.error('Error fetching product reviews:', error);
    const message = error instanceof Error ? error.message : 'Erreur lors du chargement des avis';
    return { success: false, error: message, reviews: [] };
  }
}

const getCachedStoreReviews = (storeId: string) =>
  unstable_cache(
    async () => {
      const rows = await db
        .select({
          id: productReviews.id,
          rating: productReviews.rating,
          comment: productReviews.comment,
          createdAt: productReviews.createdAt,
          authorName: productReviews.authorName,
          productId: productReviews.productId,
          productName: products.name,
          productImage: products.image,
          avatarUrl: profiles.avatarUrl,
          authorAvatar: productReviews.authorAvatar,
          sellerReply: productReviews.sellerReply,
        })
        .from(productReviews)
        .leftJoin(profiles, eq(productReviews.userId, profiles.id))
        .leftJoin(products, eq(productReviews.productId, products.id))
        .where(eq(productReviews.storeId, storeId))
        .orderBy(desc(productReviews.createdAt));

      return rows.map((r) => ({
        id: r.id,
        author: r.authorName || 'Anonyme',
        avatarUrl: r.avatarUrl || r.authorAvatar || null,
        rating: Number(r.rating) || 0,
        comment: r.comment || '',
        date: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt || ''),
        productId: r.productId || undefined,
        productName: r.productName || undefined,
        productImage: normalizeImageUrl(r.productImage),
        storeId,
        sellerReply: r.sellerReply || null,
      }));
    },
    ['store-reviews', storeId],
    {
      tags: [`store-reviews:${storeId}`, CATALOG_TAG],
      revalidate: 3600,
    }
  )();

/**
 * Avis d'une boutique (tous ses produits) avec la photo de chaque auteur.
 * Même jointure externe que `fetchProductReviewsAction`.
 * Les avis boostés fournissent `author_avatar` depuis le pool admin.
 */
export async function fetchStoreReviewsAction(storeId: string) {
  if (!storeId) return { success: false, error: 'Boutique invalide', reviews: [] };

  try {
    const reviews = await getCachedStoreReviews(storeId);
    return {
      success: true,
      error: undefined,
      reviews,
    };
  } catch (error) {
    console.error('Error fetching store reviews:', error);
    const message = error instanceof Error ? error.message : 'Erreur lors du chargement des avis';
    return { success: false, error: message, reviews: [] };
  }
}

const getCachedActiveCoupons = (key: string, ids: string[]) =>
  unstable_cache(
    async () => {
      const rows = await db
        .select()
        .from(coupons)
        .where(and(inArray(coupons.storeId, ids), eq(coupons.active, true)));

      return rows.map((c) => ({
        id: c.id,
        code: c.code,
        discount_pct: Number(c.discountPct) || 0,
        active: c.active,
        store_id: c.storeId,
        created_at:
          c.createdAt instanceof Date
            ? c.createdAt.toISOString()
            : String(c.createdAt || ''),
      }));
    },
    ['active-coupons', key],
    {
      tags: ['coupons', CATALOG_TAG],
      revalidate: 300,
    }
  )();

/**
 * Codes promo actifs des boutiques demandées.
 *
 * Même requête que le chargement des coupons du web (`useCoupons`) : seuls les
 * coupons actifs des boutiques du panier sont renvoyés. Les noms de colonnes
 * restent en snake_case, comme les lignes Supabase lues par le web, pour que
 * la logique d'application du panier soit identique des deux côtés.
 */
export async function fetchActiveCouponsAction(storeIds: string[]) {
  const ids = Array.isArray(storeIds) ? storeIds.filter(Boolean) : [];
  if (ids.length === 0) return { success: true, error: undefined, coupons: [] };

  const key = [...ids].sort().join(',');
  try {
    const coupons = await getCachedActiveCoupons(key, ids);
    return {
      success: true,
      error: undefined,
      coupons,
    };
  } catch (error) {
    console.error('Error fetching coupons:', error);
    const message = error instanceof Error ? error.message : 'Erreur lors du chargement des codes promo';
    return { success: false, error: message, coupons: [] };
  }
}

export async function notifyCartInterestAction(data: unknown) {
  const payload = (data || {}) as {
    phone?: string;
    userId?: string;
    name?: string;
    itemsCount?: number;
    total?: number | string;
  };
  const phone = String(payload.phone || '').trim();
  // Le `userId` du payload n'est jamais fiable : on utilise la session.
  const { user } = await getCurrentSession();
  const targetUserId = user?.id || null;
  if (!phone && !targetUserId) return { success: true, error: undefined };

  // Cette action déclenche un WhatsApp à un numéro fourni par le client : sans
  // plafond, elle devient un outil d'envoi de SMS en masse.
  const ip = await getClientIp();
  const notifyLimit = rateLimit(`notify-cart:${ip}`, 10, 60 * 60 * 1000);
  if (!notifyLimit.ok) return { success: false, error: rateLimitMessage(notifyLimit.retryAfterSeconds) };

  try {
    const retryAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await notify({
      userId: targetUserId,
      phone,
      eventType: 'RELANCE_PANIER_ABANDONNE',
      title: 'Votre panier vous attend',
      body: `Bonjour ${payload.name || 'vous'}, vous avez laissé ${payload.itemsCount || 'des articles'} dans votre panier (${Number(payload.total) || 0} FCFA). Revenez finaliser votre commande !`,
      templateParams: [payload.name || 'vous', String(payload.itemsCount || ''), String(Number(payload.total) || 0)],
      emailData: { name: payload.name || '', items: Number(payload.itemsCount) || 0, total: String(Number(payload.total) || 0) },
      scheduledAt: retryAt,
    });
    return { success: true, error: undefined };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Erreur relance panier' };
  }
}

export async function notifyPostCheckoutAction() {
  return { success: true, error: undefined };
}

/** Mode de remise exposé à l'acheteur ; toute valeur inconnue = retrait. */
type BuyerFulfillment = 'PICKUP' | 'SELLER_DELIVERY' | 'COURIER' | 'DIGITAL';
const toBuyerFulfillment = (value: string | null | undefined): BuyerFulfillment =>
  value === 'SELLER_DELIVERY' || value === 'COURIER' || value === 'DIGITAL'
    ? value
    : 'PICKUP';

export async function fetchBuyerOrdersAction(page: number = 1, pageSize: number = 10, fallbackIdOrEmail?: string) {
  const { user } = await resolveCurrentBuyer(fallbackIdOrEmail);
  if (!user) return { success: false, error: 'Unauthorized', orders: [], totalCount: 0 };

  const safePage = Math.max(1, Number(page) || 1);
  const safePageSize = Math.min(50, Math.max(1, Number(pageSize) || 10));

  try {
    const buyerWhere = or(
      eq(orders.buyerUserId, user.id),
      and(eq(orders.buyerEmail, user.email), sql`${orders.buyerUserId} IS NULL`)
    );

    const [{ count }] = await db
      .select({ count: sql<number>`count(*)` })
      .from(orders)
      .where(buyerWhere);

    const rows = await db
      .select({
        id: orders.id,
        date: orders.date,
        total: orders.total,
        subtotal: orders.subtotal,
        status: orders.status,
        paymentMethod: orders.paymentMethod,
        paymentStatus: orders.paymentStatus,
        paymentProvider: orders.paymentProvider,
        paymentReference: orders.paymentReference,
        storeId: orders.storeId,
        storeName: stores.name,
        storeBusinessType: stores.businessType,
        // Livraison : l'acheteur doit voir les frais et l'avancement réels,
        // pas seulement le statut commercial.
        fulfillment: orders.fulfillment,
        deliveryStatus: orders.deliveryStatus,
        deliveryFee: orders.deliveryFee,
        deliveryEtaMin: orders.deliveryEtaMin,
        deliveryEtaMax: orders.deliveryEtaMax,
        trackingToken: orders.trackingToken,
      })
      .from(orders)
      .innerJoin(stores, eq(orders.storeId, stores.id))
      .where(buyerWhere)
      .orderBy(desc(orders.date))
      .limit(safePageSize)
      .offset((safePage - 1) * safePageSize);

    const orderIds = rows.map((o) => o.id);
    const itemsByOrder: Record<string, OrderItemRow[]> = {};
    if (orderIds.length > 0) {
      const items = await db
        .select({
          id: orderItems.id,
          orderId: orderItems.orderId,
          quantity: orderItems.quantity,
          unitPrice: orderItems.unitPrice,
          variantLabel: orderItems.variantLabel,
          variantSku: orderItems.variantSku,
          variantOptionValues: orderItems.variantOptionValues,
          productId: products.id,
          productName: products.name,
          productImage: products.image,
          productBusinessType: products.businessType,
        })
        .from(orderItems)
        .leftJoin(products, eq(orderItems.productId, products.id))
        .where(inArray(orderItems.orderId, orderIds));
      items.forEach((it) => {
        if (!itemsByOrder[it.orderId]) itemsByOrder[it.orderId] = [];
        itemsByOrder[it.orderId].push(it);
      });
    }

    return {
      success: true,
      error: undefined,
      totalCount: Number(count) || 0,
      orders: rows.map((o) => ({
        id: o.id,
        date: o.date instanceof Date ? o.date.toISOString() : String(o.date || ''),
        total: Number(o.total) || 0,
        subtotal: Number(o.subtotal) || 0,
        status: o.status || 'PENDING',
        paymentMethod: o.paymentMethod || '',
        paymentStatus: o.paymentStatus || 'PENDING',
        paymentProvider: o.paymentProvider || null,
        paymentReference: o.paymentReference || null,
        store_id: o.storeId,
        fulfillment: toBuyerFulfillment(o.fulfillment),
        deliveryStatus: o.deliveryStatus || 'PENDING',
        deliveryFee: Number(o.deliveryFee) || 0,
        deliveryEtaMin: o.deliveryEtaMin ?? null,
        deliveryEtaMax: o.deliveryEtaMax ?? null,
        trackingToken: o.trackingToken ?? null,
        stores: [{ name: o.storeName, business_type: o.storeBusinessType }],
        order_items: (itemsByOrder[o.id] || []).map((i) => ({
          id: i.id,
          quantity: Number(i.quantity) || 0,
          price: Number(i.unitPrice) || 0,
          variantLabel: i.variantLabel || null,
          variantSku: i.variantSku || null,
          variantOptionValues:
            i.variantOptionValues && typeof i.variantOptionValues === 'object'
              ? (i.variantOptionValues as Record<string, string>)
              : {},
          products: i.productId
            ? [{
                id: i.productId,
                name: i.productName || 'Produit',
                image: normalizeImageUrl(i.productImage),
                business_type: i.productBusinessType || undefined,
              }]
            : [],
        })),
      })),
    };
  } catch (error) {
    console.error('Error fetching buyer orders:', error);
    const message = error instanceof Error ? error.message : 'Erreur lors du chargement des commandes';
    return { success: false, error: message, orders: [], totalCount: 0 };
  }
}

type OrderItemRow = {
  id: string;
  orderId: string;
  quantity: string | number | null;
  unitPrice: string | number | null;
  variantLabel?: string | null;
  variantSku?: string | null;
  variantOptionValues?: unknown;
  productId: string | null;
  productName: string | null;
  productImage: string | null;
  productBusinessType: string | null;
}

export async function fetchBuyerAddressesAction(fallbackIdOrEmail?: string) {
  const { user } = await resolveCurrentBuyer(fallbackIdOrEmail);
  if (!user) return { success: false, error: 'Unauthorized', addresses: [] };

  try {
    const rows = await db
      .select()
      .from(buyerAddresses)
      .where(eq(buyerAddresses.userId, user.id))
      .orderBy(desc(buyerAddresses.isDefault), desc(buyerAddresses.createdAt));

    return {
      success: true,
      error: undefined,
      addresses: rows.map((a) => ({
        id: a.id,
        name: a.name,
        full_name: a.fullName,
        phone: a.phone,
        address: a.address,
        city: a.city,
        is_default: a.isDefault,
      })),
    };
  } catch (error) {
    console.error('Error fetching buyer addresses:', error);
    const message = error instanceof Error ? error.message : 'Erreur lors du chargement des adresses';
    return { success: false, error: message, addresses: [] };
  }
}

export async function saveBuyerAddressAction(address: SaveAddressPayload) {
  const validated = validate(buyerAddressSchema, address);
  if (!validated) {
    return { success: false, error: 'Tous les champs obligatoires sont requis' };
  }
  address = validated as unknown as SaveAddressPayload;
  const fallback = address?.userId || address?.email;
  const { user } = await resolveCurrentBuyer(fallback);
  if (!user) return { success: false, error: 'Unauthorized' };

  const data = address || {};
  const name = String(data.name || '').trim();
  const fullName = String(data.fullName || '').trim();
  const phone = String(data.phone || '').trim();
  const addr = String(data.address || '').trim();
  const city = String(data.city || '').trim();
  const isDefault = Boolean(data.isDefault);

  if (!name || !fullName || !phone || !addr || !city) {
    return { success: false, error: 'Tous les champs obligatoires sont requis' };
  }

  try {
    if (isDefault) {
      await db
        .update(buyerAddresses)
        .set({ isDefault: false })
        .where(eq(buyerAddresses.userId, user.id));
    }

    if (data.id) {
      await db
        .update(buyerAddresses)
        .set({ name, fullName, phone, address: addr, city, isDefault })
        .where(and(eq(buyerAddresses.id, data.id), eq(buyerAddresses.userId, user.id)));
    } else {
      await db.insert(buyerAddresses).values({
        userId: user.id,
        name,
        fullName,
        phone,
        address: addr,
        city,
        isDefault,
      });
    }
    return { success: true, error: undefined };
  } catch (error) {
    console.error('Error saving buyer address:', error);
    const message = error instanceof Error ? error.message : 'Erreur lors de l\'enregistrement de l\'adresse';
    return { success: false, error: message };
  }
}

export async function deleteBuyerAddressAction(id: string, fallbackIdOrEmail?: string) {
  const { user } = await resolveCurrentBuyer(fallbackIdOrEmail);
  if (!user) return { success: false, error: 'Unauthorized' };

  try {
    await db
      .delete(buyerAddresses)
      .where(and(eq(buyerAddresses.id, id), eq(buyerAddresses.userId, user.id)));
    return { success: true, error: undefined };
  } catch (error) {
    console.error('Error deleting buyer address:', error);
    const message = error instanceof Error ? error.message : 'Erreur lors de la suppression de l\'adresse';
    return { success: false, error: message };
  }
}

export async function fetchBuyerReviewsAction(fallbackIdOrEmail?: string) {
  const { user } = await resolveCurrentBuyer(fallbackIdOrEmail);
  if (!user) return { success: false, error: 'Unauthorized', reviews: [] };

  try {
    const rows = await db
      .select({
        id: productReviews.id,
        rating: productReviews.rating,
        comment: productReviews.comment,
        createdAt: productReviews.createdAt,
        storeName: stores.name,
        productId: products.id,
        productName: products.name,
        productImage: products.image,
        productBusinessType: products.businessType,
      })
      .from(productReviews)
      .innerJoin(stores, eq(productReviews.storeId, stores.id))
      .innerJoin(products, eq(productReviews.productId, products.id))
      .where(eq(productReviews.userId, user.id))
      .orderBy(desc(productReviews.createdAt));

    return {
      success: true,
      error: undefined,
      reviews: rows.map((r) => ({
        id: r.id,
        rating: Number(r.rating) || 0,
        comment: r.comment || '',
        date: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt || ''),
        stores: [{ name: r.storeName }],
        products: [{
          id: r.productId,
          name: r.productName || 'Produit',
          image: normalizeImageUrl(r.productImage),
          business_type: r.productBusinessType || undefined,
        }],
      })),
    };
  } catch (error) {
    console.error('Error fetching buyer reviews:', error);
    const message = error instanceof Error ? error.message : 'Erreur lors du chargement des avis';
    return { success: false, error: message, reviews: [] };
  }
}

export async function updateBuyerProfileAction(updates: {
  fullName?: string;
  phone?: string;
  companyName?: string;
  ninea?: string;
  /** Photo de profil : URL R2, ou data-URI envoyee par le client. */
  avatarUrl?: string | null;
}, fallbackIdOrEmail?: string) {
  const validated = validate(buyerProfileUpdateSchema, updates);
  if (!validated) {
    return { success: false, error: 'Données de profil invalides' };
  }
  updates = validated;
  const { user } = await resolveCurrentBuyer(fallbackIdOrEmail);
  if (!user) return { success: false, error: 'Unauthorized' };

  const fullName = String(updates?.fullName || '').trim();
  const phone = String(updates?.phone || '').trim();
  const companyName = String(updates?.companyName || '').trim();
  const ninea = String(updates?.ninea || '').trim();

  if (fullName && fullName.length < 2) {
    return { success: false, error: 'Le nom doit contenir au moins 2 caractères' };
  }

  // Photo de profil : une data-URI est d'abord envoyee sur R2, on ne stocke
  // jamais l'image brute en base. Une URL est acceptee telle quelle.
  let avatarUrl: string | null = null;
  if (typeof updates?.avatarUrl !== 'undefined') {
    const raw = String(updates.avatarUrl || '').trim();
    if (!raw) {
      avatarUrl = null;
    } else if (raw.startsWith('data:')) {
      const uploaded = await uploadDataUriToR2(raw, 'avatars').catch(() => null);
      if (!uploaded) {
        return { success: false, error: "La photo n'a pas pu être envoyée. Réessayez." };
      }
      avatarUrl = uploaded;
    } else if (/^https?:\/\//i.test(raw)) {
      avatarUrl = raw;
    } else {
      return { success: false, error: 'Format de photo non pris en charge.' };
    }
  }

  const patch: Record<string, unknown> = {};
  if (typeof updates?.avatarUrl !== 'undefined') patch.avatarUrl = avatarUrl;
  if (fullName) patch.fullName = fullName;
  if (typeof updates?.phone !== 'undefined') patch.phone = phone || null;
  if (typeof updates?.companyName !== 'undefined') patch.companyName = companyName || null;
  if (typeof updates?.ninea !== 'undefined') patch.ninea = ninea || null;

  if (Object.keys(patch).length === 0) {
    return { success: false, error: 'Aucune modification à enregistrer' };
  }

  try {
    const [profile] = await db
      .update(profiles)
      .set(patch)
      .where(eq(profiles.id, user.id))
      .returning({
        id: profiles.id,
        email: profiles.email,
        fullName: profiles.fullName,
        phone: profiles.phone,
        companyName: profiles.companyName,
        ninea: profiles.ninea,
        avatarUrl: profiles.avatarUrl,
      });
    revalidatePath('/mon-compte');
    return {
      success: true,
      error: undefined,
      user: {
        id: profile.id,
        email: profile.email,
        fullName: profile.fullName,
        phone: profile.phone || '',
        companyName: profile.companyName || '',
        ninea: profile.ninea || '',
        avatarUrl: profile.avatarUrl || '',
      },
    };
  } catch (error) {
    console.error('Error updating buyer profile:', error);
    const message = error instanceof Error ? error.message : 'Erreur lors de la mise à jour du profil';
    return { success: false, error: message };
  }
}

export async function fetchBuyerProfileAction(fallbackIdOrEmail?: string) {
  const { user } = await resolveCurrentBuyer(fallbackIdOrEmail);
  if (!user) return { success: false, error: 'Unauthorized' };
  return {
    success: true,
    error: undefined,
    profile: {
      email: user.email,
      fullName: user.fullName || user.email?.split('@')[0] || 'Utilisateur',
      phone: user.phone || '',
      companyName: user.companyName || '',
      ninea: user.ninea || '',
      avatarUrl: (user as { avatarUrl?: string | null }).avatarUrl || '',
    },
  };
}

/** Portée de la recherche : produit (défaut), fournisseur ou unité de vente. */
export type MarketplaceSearchScope = 'produit' | 'fournisseur' | 'unite';

const getCachedSearchProducts = (
  normalized: string,
  limit: number,
  scope: MarketplaceSearchScope = 'produit',
) => {
  /**
   * Le filtre et le plancher de pertinence dépendent de la portée.
   *  - `produit`   : nom / description / catégorie, comme historiquement ;
   *  - `fournisseur` : seules les fiches des boutiques dont le nom correspond ;
   *  - `unite`     : seules les fiches vendues dans cette unité (kg, douzaine…).
   * Pour ces deux dernières, la pertinence texte du nom de produit est nulle :
   * le plancher de score doit donc tomber à zéro, sinon la recherche renvoie
   * toujours une page vide.
   */
  const scopeCondition =
    scope === 'fournisseur'
      ? sql`(
          immutable_unaccent(s.name) LIKE ${'%' + normalized + '%'}
          OR immutable_unaccent(s.name) % immutable_unaccent(${normalized})
          OR s.slug ILIKE ${'%' + normalized + '%'}
        )`
      : scope === 'unite'
        ? sql`immutable_unaccent(coalesce(p.unit, '')) LIKE ${'%' + normalized + '%'}`
        : sql`(
            p.search_vector @@ websearch_to_tsquery('french', immutable_unaccent(${normalized}))
            OR immutable_unaccent(p.name) % immutable_unaccent(${normalized})
            OR immutable_unaccent(coalesce(p.description, '')) % immutable_unaccent(${normalized})
            OR p.name ILIKE ${'%' + normalized + '%'}
            OR s.name ILIKE ${'%' + normalized + '%'}
          )`;
  const rankFloor = scope === 'produit' ? 0.08 : 0;

  return unstable_cache(
    async () => {
      const rows = await db.execute(sql`
        WITH ranked AS (
          SELECT
            p.id,
            p.name,
            p.price,
            p.original_price,
            CASE WHEN p.image LIKE 'data:%' THEN NULL ELSE p.image END AS image,
            (p.image IS NOT NULL) AS has_image,
            p.stock,
            p.main_category,
            p.store_id,
            p.is_online,
            p.business_type,
            p.wholesale_price,
            p.wholesale_min_qty,
            p.wholesale_tiers,
            p.unit,
            p.options,
            p.variants,
            p.created_at,
            p.views,
            s.name          AS store_name,
            s.slug          AS store_slug,
            COALESCE(ps.total_sales, 0)     AS total_sales,
            COALESCE(ps.average_rating, 0)  AS average_rating,
            COALESCE(ps.review_count, 0)    AS review_count,
            (
              -- 1. FTS relevance (unaccented — uses GIN index on search_vector)
              ts_rank(p.search_vector, websearch_to_tsquery('french', immutable_unaccent(${normalized}))) * 2.0

              -- 2. Trigram on unaccented name (typo tolerance)
              + similarity(immutable_unaccent(p.name), immutable_unaccent(${normalized})) * 1.5

              -- 3. Trigram on unaccented description (wider fuzzy surface)
              + similarity(immutable_unaccent(coalesce(p.description, '')), immutable_unaccent(${normalized})) * 0.3

              -- 4. Prefix bonus: query is a prefix of the product name → immediate match
              + CASE
                  WHEN lower(immutable_unaccent(p.name)) LIKE lower(immutable_unaccent(${normalized})) || '%'
                  THEN 0.5 ELSE 0
                END

              -- 5. Store name match: brand/store searches surface relevant products
              + similarity(immutable_unaccent(s.name), immutable_unaccent(${normalized})) * 0.8
            )
            -- Popularity boost: log-damped so viral products don't bury fresh ones
            * (1.0 + ln(1.0 + COALESCE(ps.total_sales, 0)::float * 3
                            + p.views::float * 0.1))
            AS rank_score
          FROM products p
          JOIN stores s ON s.id = p.store_id
          LEFT JOIN product_stats ps ON ps.product_id = p.id
          WHERE
            p.is_online = true
            AND ${scopeCondition}
        )
        SELECT * FROM ranked
        WHERE rank_score >= ${rankFloor}
        ORDER BY rank_score DESC
        LIMIT ${limit}
      `);

      return (rows.rows as Record<string, unknown>[]).map((p) => ({
        id: p.id as string,
        name: p.name as string,
        price: Number(p.price),
        originalPrice: p.original_price ? Number(p.original_price) : undefined,
        image:
          (p.image as string) ||
          (p.has_image ? `/api/image/${p.id as string}` : ''),
        stock: Number(p.stock) || 0,
        category: (p.main_category as string) || 'Autre',
        mainCategory: (p.main_category as string) || '',
        storeId: p.store_id as string,
        storeName: (p.store_name as string) || '',
        storeSlug: (p.store_slug as string) || undefined,
        isOnline: p.is_online !== false,
        businessType: ((p.business_type as string) || 'shopping') as BusinessVertical,
        wholesalePrice: p.wholesale_price ? Number(p.wholesale_price) : undefined,
        wholesaleMinQty: p.wholesale_min_qty
          ? Number(p.wholesale_min_qty)
          : undefined,
        wholesaleTiers: Array.isArray(p.wholesale_tiers) ? (p.wholesale_tiers as WholesaleTier[]) : [],
        unit: (p.unit as string) || undefined,
        options: Array.isArray(p.options) ? (p.options as ProductOption[]) : [],
        variants: Array.isArray(p.variants) ? (p.variants as ProductVariant[]) : [],
        createdAt: p.created_at
          ? new Date(p.created_at as string).toISOString()
          : undefined,
        views: Number(p.views) || 0,
        salesCount: Number(p.total_sales) || 0,
        rating: Number(p.average_rating) || 0,
        reviewCount: Number(p.review_count) || 0,
        rankScore: Number(p.rank_score) || 0,
      }));
    },
    ['search-products', scope, normalized, String(limit)],
    {
      tags: ['search', CATALOG_TAG],
      revalidate: 300,
    },
  )();
};

export async function searchProductsAction(
  query: string,
  limit: number = 30,
  scope: MarketplaceSearchScope = 'produit',
) {
  // Normalize: trim, collapse spaces (accent handling done in SQL via unaccent)
  const normalized = query.trim().replace(/\s+/g, ' ');
  if (!normalized || normalized.length < 2) {
    return { success: true, error: undefined, products: [] };
  }

  try {
    const products = await getCachedSearchProducts(normalized, limit, scope);
    return { success: true, error: undefined, products };
  } catch (error) {
    console.error('[searchProductsAction] error:', error);
    const message = error instanceof Error ? error.message : 'Erreur de recherche';
    return { success: false, error: message, products: [] };
  }
}

const getCachedSearchSuggestions = (normalized: string) =>
  unstable_cache(
    async () => {
      const rows = await db.execute(sql`
        SELECT DISTINCT ON (lower(immutable_unaccent(p.name)))
          p.id,
          p.name,
          p.main_category,
          s.name AS store_name,
          similarity(immutable_unaccent(p.name), immutable_unaccent(${normalized})) AS sim
        FROM products p
        JOIN stores s ON s.id = p.store_id
        WHERE
          p.is_online = true
          AND (
            immutable_unaccent(p.name) % immutable_unaccent(${normalized})
            OR p.name ILIKE ${normalized + '%'}
            OR p.name ILIKE ${'%' + normalized + '%'}
          )
        ORDER BY lower(immutable_unaccent(p.name)), sim DESC
        LIMIT 5
      `);

      return (rows.rows as Record<string, unknown>[]).map((r) => ({
        id: r.id as string,
        name: r.name as string,
        category: (r.main_category as string) || '',
        storeName: (r.store_name as string) || '',
      }));
    },
    ['search-suggestions', normalized],
    {
      tags: ['search', CATALOG_TAG],
      revalidate: 600,
    }
  )();

/** Lightweight autocomplete — returns up to 5 product name suggestions in < 50ms.
 *  Uses only pg_trgm + ILIKE (no JOIN to product_stats) for maximum speed. */
export async function searchSuggestionsAction(query: string) {
  const normalized = query.trim().replace(/\s+/g, ' ');
  if (!normalized || normalized.length < 2) {
    return { success: true, suggestions: [] };
  }

  try {
    const suggestions = await getCachedSearchSuggestions(normalized);
    return { success: true, suggestions };
  } catch (error) {
    console.error('[searchSuggestionsAction] error:', error);
    return { success: true, suggestions: [] }; // fail silently for autocomplete
  }
}

