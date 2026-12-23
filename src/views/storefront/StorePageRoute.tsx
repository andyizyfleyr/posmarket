import type { Metadata } from 'next';
import { serializeJsonLd } from '@/lib/json-ld';
import { StorefrontWrapper } from '@/components/StorefrontWrapper';
import { submitCheckoutAction } from '@/app/actions/checkout';
import {
  fetchMarketplaceData,
  notifyCartInterestAction,
  notifyPostCheckoutAction,
} from '@/app/actions/marketplace';
import { getStoreSeo, absoluteImage } from '@/utils/catalog-seo';
import { getHomepageLayout } from '@/lib/homepage-layout';
import { storeUrl } from '@/lib/store-url';

/**
 * Page boutique, servie à la racine du domaine (`/{slug}`).
 *
 * Ce module est partagé par deux routes :
 * — `src/app/[[...slug]]/page.tsx`, l'entrée normale (`/mbc-dekoungbe`) ;
 * — `src/app/store/[slug]/page.tsx`, qui ne sert plus que les slugs réservés
 *   (`/store/login`…) et redirige les autres vers la racine.
 */

/** Métadonnées SEO d'une boutique (canonique sur son adresse racine). */
export async function buildStoreMetadata(slug: string): Promise<Metadata> {
  const store = await getStoreSeo(slug);
  if (!store) {
    return { title: 'Boutique introuvable', robots: { index: false } };
  }
  const name = store.settings?.name || 'Boutique';
  const desc =
    store.settings?.description?.slice(0, 155) ||
    `Découvrez la boutique ${name} sur PosMarket. Livraison rapide et sécurisée.`;
  const img = absoluteImage(store.settings?.logo);
  return {
    title: `${name} — Boutique officielle`,
    description: desc,
    alternates: { canonical: storeUrl(store.slug || store.id) },
    openGraph: {
      type: 'website',
      title: name,
      description: desc,
      images: img ? [{ url: img }] : undefined,
    },
  };
}

type StorePageRouteProps = {
  /** Slug (ou identifiant) de la boutique lu dans l'URL. */
  slug: string;
  /** Catégorie présélectionnée (`?cat=`). */
  cat?: string;
};

/** Rendu de la page boutique (données + place de marché complète). */
export async function StorePageRoute({ slug, cat }: StorePageRouteProps) {
  const initialCategory = cat && cat !== 'all' ? cat : undefined;
  const [stores, store, homepageLayout] = await Promise.all([
    fetchMarketplaceData(),
    getStoreSeo(slug),
    getHomepageLayout(),
  ]);
  const storeId = store?.id || '';

  let jsonLd: Record<string, unknown>[] | null = null;
  if (store) {
    const products = (store.products || []).slice(0, 25);
    const site = process.env.NEXT_PUBLIC_SITE_URL || 'https://posmarket-eight.vercel.app';
    jsonLd = [
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Accueil', item: `${site}/` },
          {
            '@type': 'ListItem',
            position: 2,
            name: store.settings?.name || 'Boutique',
            item: `${site}${storeUrl(store.slug || store.id)}`,
          },
        ],
      },
      {
        '@context': 'https://schema.org',
        '@type': 'Store',
        name: store.settings?.name,
        description: store.settings?.description || undefined,
        image: absoluteImage(store.settings?.logo),
        telephone: store.phone || undefined,
        ...(Number.isFinite(store.rating) && {
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: store.rating,
          },
        }),
        hasOfferCatalog: {
          '@type': 'OfferCatalog',
          itemListElement: products.map((p) => ({
            '@type': 'Offer',
            itemOffered: {
              '@type': 'Product',
              name: p.name,
              url: `/product/${p.id}`,
              image: absoluteImage(p.image),
            },
            priceCurrency: 'XOF',
            price: Math.round(p.price || 0),
          })),
        },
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
        initialStoreId={storeId}
        initialStoreSlug={store?.slug || slug}
        initialCategory={initialCategory}
        onBackToApp={async () => {
          'use server';
        }}
        onMarketplaceCheckout={submitCheckoutAction}
        onNotifyCartInterest={notifyCartInterestAction}
        onNotifyPostCheckout={notifyPostCheckoutAction}
      />
    </>
  );
}
