import type { MetadataRoute } from "next";
import { fetchMarketplaceData } from "@/app/actions/marketplace";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { generateProductSlug } from "@/utils/slug";
import { MAIN_CATEGORIES } from "@/constants";

const SITE =
    process.env.NEXT_PUBLIC_SITE_URL || "https://posmarket-eight.vercel.app";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
    const entries: MetadataRoute.Sitemap = [
        { url: `${SITE}/`, changeFrequency: "daily", priority: 1 },
        // Annuaire inter-boutiques des prestations (V2, lot 5).
        { url: `${SITE}/prestations`, changeFrequency: "daily", priority: 0.8 },
    ];

    // Category pages
    for (const cat of MAIN_CATEGORIES) {
        entries.push({
            url: `${SITE}/category/${encodeURIComponent(cat)}`,
            changeFrequency: "daily",
            priority: 0.7,
        });
    }

    try {
        const stores = await fetchMarketplaceData();
        for (const store of stores) {
            const storeSlug = store.slug || store.id;
            // Une boutique Services n'a pas de produits : son URL publique est
            // le catalogue de prestations, /store/<slug> ne fait qu'y rediriger.
            const isService = store.business_type === "service";
            entries.push({
                url: `${SITE}/store/${storeSlug}${isService ? "/services" : ""}`,
                changeFrequency: "daily",
                priority: 0.8,
            });
            for (const product of (store.products || []).slice(0, 500)) {
                entries.push({
                    url: `${SITE}/product/${generateProductSlug(product)}`,
                    changeFrequency: "weekly",
                    priority: 0.6,
                });
            }
        }
    } catch {
        // Sitemap still returns home if catalog fetch fails
    }

    // Pages de prestation : elles existent depuis la V2 et se référencent
    // comme une fiche produit. Une requête dédiée suffit, le catalogue
    // marketplace ne contient que les articles.
    try {
        const offerings = await db.execute(sql`
            SELECT o.id, s.slug AS store_slug
            FROM service_offerings o JOIN stores s ON s.id = o.store_id
            WHERE o.active AND s.business_type='service' AND s.status='APPROVED' AND s.slug IS NOT NULL
            ORDER BY o.updated_at DESC LIMIT 2000`);
        for (const row of offerings.rows as unknown as { id: string; store_slug: string }[]) {
            entries.push({
                url: `${SITE}/store/${row.store_slug}/services/${row.id}`,
                changeFrequency: "weekly",
                priority: 0.6,
            });
        }
    } catch {
        // Une base indisponible ne doit pas casser le sitemap des boutiques.
    }

    return entries.slice(0, 10000);
}
