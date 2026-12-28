import { db } from "@/db";
import { stores, products, productStats, profiles } from "@/db/schema";
import { eq, or, and, sql } from "drizzle-orm";
import { unstable_cache } from "next/cache";
import { generateProductSlug } from "@/utils/slug";
import { isStorefrontPubliclyVisible } from "@/lib/subscription";
import type { SubscriptionTier, SubscriptionTierStatus } from "@/types";

const SITE =
    process.env.NEXT_PUBLIC_SITE_URL || "https://posmarket-eight.vercel.app";

export function absoluteImage(url?: string | null): string | undefined {
    if (!url) return undefined;
    if (/^https?:\/\//.test(url)) return url;
    return `${SITE}${url.startsWith("/") ? "" : "/"}${url}`;
}

const imgSql = () =>
    sql<
        string | null
    >`CASE WHEN ${products.image} LIKE 'data:%' THEN NULL ELSE ${products.image} END`;

function imgRef(
    uri: string | null | undefined,
    hasImage: boolean | null | undefined,
    apiId: string,
): string {
    return uri || (hasImage ? `/api/image/${apiId}` : "");
}

/**
 * Dedicated lightweight query for product metadata/JSON-LD.
 * Matches by exact id OR by public slug (name-slug ending with id prefix).
 * Never loads the full catalog.
 */
type ProductSeoData = {
  id: string;
  name: string | null;
  description: string;
  price: number;
  stock: number;
  image: string;
  rating: number;
  reviewCount: number;
};

type StoreSeoData = {
  id: string;
  slug: string | null;
  phone: string;
  settings: { name: string | null };
};

async function getProductSeoUncached(
    slugOrId: string,
): Promise<{ product: ProductSeoData; store: StoreSeoData } | null> {
    try {
        const wanted = decodeURIComponent(slugOrId);
        const idPrefix = wanted.split("-").pop() || "";
        const rows = await db
            .select({
                id: products.id,
                storeId: products.storeId,
                name: products.name,
                description: products.description,
                price: products.price,
                originalPrice: products.originalPrice,
                stock: products.stock,
                image: imgSql(),
                hasImage:
                    sql<boolean>`${products.image} IS NOT NULL`,
                avgRating: productStats.averageRating,
                reviewCount: productStats.reviewCount,
                storeName: stores.name,
                storeSlug: stores.slug,
                storePhone: stores.phone,
                subTier: profiles.subscriptionTier,
                subStatus: profiles.subscriptionStatus,
                subEndDate: profiles.subscriptionEndDate,
                storefrontEnabledAt: stores.storefrontEnabledAt,
            })
            .from(products)
            .innerJoin(stores, eq(products.storeId, stores.id))
            .leftJoin(profiles, eq(stores.userId, profiles.id))
            .leftJoin(productStats, eq(productStats.productId, products.id))
            .where(
                and(
                    eq(products.isOnline, true),
                    or(
                        sql`${products.id}::text = ${wanted}`,
                        sql`${products.id}::text LIKE ${idPrefix + "%"}`,
                    ),
                ),
            )
            .limit(10);

        const row = rows.find(
            (r) =>
                r.id === wanted ||
                generateProductSlug({ id: r.id, name: r.name }) === wanted,
        );
        if (!row) return null;

        // Une vitrine non publique ne doit pas exposer de métadonnées produit.
        if (
            !isStorefrontPubliclyVisible({
                tier: (row.subTier || 'NONE') as SubscriptionTier,
                status: (row.subStatus || 'NONE') as SubscriptionTierStatus,
                endDate: row.subEndDate,
                storefrontEnabledAt: row.storefrontEnabledAt,
            })
        ) {
            return null;
        }

        return {
            product: {
                id: row.id,
                name: row.name,
                description: row.description || "",
                price: Number(row.price) || 0,
                stock: row.stock || 0,
                image: imgRef(row.image as string | null, row.hasImage, row.id),
                rating: row.avgRating ? parseFloat(row.avgRating ?? '') : 0,
                reviewCount: row.reviewCount
                    ? Number(row.reviewCount)
                    : 0,
            },
            store: {
                id: row.storeId,
                slug: row.storeSlug,
                phone: row.storePhone || "",
                settings: { name: row.storeName },
            },
        };
    } catch (error) {
        // Même règle que pour la boutique : une panne technique ne doit pas
        // se déguiser en « Produit introuvable » (et rester en cache).
        console.error(`[catalog-seo] produit « ${slugOrId} » : lecture impossible`, error);
        throw error;
    }
}

const cachedProductSeo = unstable_cache(getProductSeoUncached, ["product-seo"], {
    tags: ["marketplace"],
    revalidate: 3600,
});

/** Lightweight single-store query with its online products (SEO/JSON-LD). */
async function getStoreSeoUncached(slugOrId: string) {
    try {
        const s = decodeURIComponent(slugOrId);
        const [row] = await db
            .select({
                id: stores.id,
                slug: stores.slug,
                name: stores.name,
                phone: stores.phone,
                address: stores.address,
                description: stores.description,
                settings: stores.settings,
                appearance: stores.appearance,
                hasLogo: sql<boolean>`TRIM(COALESCE(${stores.settings}->>'logo','')) <> ''`,
                subTier: profiles.subscriptionTier,
                subStatus: profiles.subscriptionStatus,
                subEndDate: profiles.subscriptionEndDate,
                storefrontEnabledAt: stores.storefrontEnabledAt,
            })
            .from(stores)
            .leftJoin(profiles, eq(stores.userId, profiles.id))
            .where(
                or(
                    // Comparaison insensible à la casse : une majuscule dans un
                    // lien partagé ne doit pas produire une « boutique introuvable ».
                    sql`lower(${stores.slug}) = lower(${s})`,
                    sql`${stores.id}::text = ${s}`,
                ),
            )
            .limit(1);
        if (!row) return null;

        // Vitrine publique réservée aux formules Pro+ (30 jours de grâce pour
        // les boutiques Starter existantes).
        if (
            !isStorefrontPubliclyVisible({
                tier: (row.subTier || 'NONE') as SubscriptionTier,
                status: (row.subStatus || 'NONE') as SubscriptionTierStatus,
                endDate: row.subEndDate,
                storefrontEnabledAt: row.storefrontEnabledAt,
            })
        ) {
            return null;
        }

        const prodRows = await db
            .select({
                id: products.id,
                name: products.name,
                price: products.price,
                image: imgSql(),
                hasImage: sql<boolean>`${products.image} IS NOT NULL`,
            })
            .from(products)
            .where(and(eq(products.storeId, row.id), eq(products.isOnline, true)))
            .limit(50);

        const settingsObj: Record<string, unknown> = {
            ...((row.settings as Record<string, unknown>) || {}),
        };
        if (row.hasLogo) settingsObj.logo = `/api/image/s${row.id}`;

        return {
            id: row.id,
            slug: row.slug,
            phone: row.phone || "",
            rating: 0,
            settings: {
                name: row.name,
                description:
                    row.description ||
                    ((settingsObj.description as string) || ""),
                logo: settingsObj.logo as string | undefined,
            },
            appearance: row.appearance,
            products: prodRows.map((p) => ({
                id: p.id,
                name: p.name,
                price: Number(p.price) || 0,
                image: imgRef(p.image, p.hasImage, p.id),
            })),
        };
    } catch (error) {
        // Une panne de base (timeout, connexion coupée) n'est PAS une boutique
        // absente : la confondre avec un `null` affichait « Boutique
        // introuvable » — et `unstable_cache` mémorisait ce faux résultat
        // pendant une heure. L'erreur remonte donc à l'appelant, qui réessaie.
        console.error(`[catalog-seo] boutique « ${slugOrId} » : lecture impossible`, error);
        throw error;
    }
}

const cachedStoreSeo = unstable_cache(getStoreSeoUncached, ["store-seo"], {
    tags: ["marketplace"],
    revalidate: 3600,
});

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Lecture du catalogue avec **une** nouvelle tentative.
 *
 * Les pages boutique et produit ont besoin de distinguer deux choses :
 * « cette boutique / ce produit n'existe pas » (→ message explicite) et
 * « la base n'a pas répondu » (→ on réessaie, puis on laisse remonter l'erreur
 * vers la page d'erreur qui propose un bouton Réessayer). Sans cette seconde
 * chance, un simple timeout de connexion transformait une boutique en
 * « Boutique introuvable » et un produit en « Produit introuvable ».
 */
async function lookupWithRetry<T>(label: string, run: () => Promise<T>): Promise<T> {
    try {
        return await run();
    } catch (firstError) {
        console.error(
            `[catalog-seo] ${label} : première lecture en échec, nouvelle tentative`,
            firstError,
        );
        await delay(150);
        return run();
    }
}

export function getProductSeo(slugOrId: string) {
    return lookupWithRetry(`produit ${slugOrId}`, () => cachedProductSeo(slugOrId));
}

export function getStoreSeo(slugOrId: string) {
    return lookupWithRetry(`boutique ${slugOrId}`, () => cachedStoreSeo(slugOrId));
}
