import { decodeDescription } from '@/lib/product-description-blocks';
import type { Metadata } from "next";
import { serializeJsonLd } from '@/lib/json-ld';
import { StorefrontWrapper } from "@/components/StorefrontWrapper";
import { submitCheckoutAction } from '@/app/actions/checkout';
import { fetchMarketplaceData, notifyCartInterestAction, notifyPostCheckoutAction } from "@/app/actions/marketplace";
import { getProductSeo, absoluteImage } from "@/utils/catalog-seo";
import { getHomepageLayout } from "@/lib/homepage-layout";
import { storeUrl } from "@/lib/store-url";

export const revalidate = 3600;
export const dynamicParams = true;

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const { slug } = await params;
    const found = await getProductSeo(slug);
    if (!found) {
        return { title: "Produit introuvable", robots: { index: false } };
    }
    const { product, store } = found;
    const name = product.name || "Produit";
    const price = Math.round(product.price || 0);
    const desc =
        decodeDescription(product.description || '').plain.slice(0, 155) ||
        `Achetez ${name} à ${price} FCFA sur PosMarket. Livraison rapide et sécurisée.`;
    const img = absoluteImage(product.image);
    return {
        title: `${name} — ${store.settings?.name || "PosMarket"}`,
        description: desc,
        alternates: { canonical: `/product/${product.id}` },
        openGraph: {
            type: "website",
            title: name,
            description: desc,
            images: img ? [{ url: img }] : undefined,
        },
        twitter: {
            card: "summary_large_image",
            title: name,
            description: desc,
            images: img ? [img] : undefined,
        },
    };
}

export default async function ProductPage({ params }: Props) {
    const { slug } = await params;
    const [stores, found, homepageLayout] = await Promise.all([
        fetchMarketplaceData(),
        getProductSeo(slug),
        getHomepageLayout(),
    ]);

    let jsonLd: Record<string, unknown>[] | null = null;
    if (found) {
        const { product, store } = found;
        const storeName = store.settings?.name || "PosMarket";
        const storeSlug = store.slug || store.id;
        const site = process.env.NEXT_PUBLIC_SITE_URL || "https://posmarket-eight.vercel.app";
        jsonLd = [
            {
                "@context": "https://schema.org",
                "@type": "BreadcrumbList",
                itemListElement: [
                    { "@type": "ListItem", position: 1, name: "Accueil", item: `${site}/` },
                    { "@type": "ListItem", position: 2, name: storeName, item: `${site}${storeUrl(storeSlug)}` },
                    { "@type": "ListItem", position: 3, name: product.name },
                ],
            },
            {
            "@context": "https://schema.org",
            "@type": "Product",
            name: product.name,
            description: decodeDescription(product.description || '').plain || undefined,
            image: absoluteImage(product.image),
            brand: { "@type": "Brand", name: store.settings?.name || "PosMarket" },
            offers: {
                "@type": "Offer",
                priceCurrency: "XOF",
                price: Math.round(product.price || 0),
                availability:
                    (product.stock ?? 1) > 0
                        ? "https://schema.org/InStock"
                        : "https://schema.org/OutOfStock",
                url: `/product/${product.id}`,
                seller: { "@type": "Organization", name: store.settings?.name || "PosMarket" },
            },
            ...((product.rating || product.reviewCount) && {
                aggregateRating: {
                    "@type": "AggregateRating",
                    ratingValue: product.rating || undefined,
                    reviewCount: product.reviewCount || undefined,
                },
            }),
            },
        ];
    }

    return (
        <>
            {jsonLd && (
                <script
                    type="application/ld+json"
                    dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
                />
            )}
            <StorefrontWrapper
                stores={stores}
                homepageLayout={homepageLayout}
                onBackToApp={async () => {
                    "use server";
                }}
                onMarketplaceCheckout={submitCheckoutAction}
                onNotifyCartInterest={notifyCartInterestAction}
                onNotifyPostCheckout={notifyPostCheckoutAction}
            />
        </>
    );
}
