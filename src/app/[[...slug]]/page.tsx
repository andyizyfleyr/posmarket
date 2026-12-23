import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { submitCheckoutAction } from '@/app/actions/checkout';
import {
  fetchMarketplaceData,
  notifyCartInterestAction,
  notifyPostCheckoutAction,
} from '@/app/actions/marketplace';
import { getHomepageLayout } from '@/lib/homepage-layout';
import { StorefrontWrapper } from '@/components/StorefrontWrapper';
import { getStoreSeo } from '@/utils/catalog-seo';
import {
  buildStoreMetadata,
  StorePageRoute,
} from '@/views/storefront/StorePageRoute';
import { isClientRootSegment, storeSlugFromSegments } from '@/lib/store-url';

// Next.js ISR: Cache the page on Vercel CDN for 60 seconds to eliminate Server TTFB delay.
export const revalidate = 3600;
export const dynamicParams = true;

// Volontairement pas de `searchParams` ici : sa lecture rendrait la route
// dynamique et ferait perdre le cache CDN de l'accueil. Le filtre `?cat=` est
// de toute façon relu côté client (`StorefrontView` lit `location.search`).
type Props = {
  params: Promise<{ slug?: string[] }>;
};

/**
 * Accueil de la place de marché, et — depuis le passage des boutiques à la
 * racine du domaine — page boutique `/{slug}`.
 *
 * Une seule route attrape-tout gère les deux : un segment unique qui
 * correspond à une boutique affiche la boutique, un segment unique inconnu
 * renvoie un vrai 404 (au lieu d'un duplicata de l'accueil, mauvais pour le
 * référencement), et tout le reste (`/`, `/liste/…`, vues clientes) affiche la
 * place de marché comme avant.
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const storeSlug = storeSlugFromSegments(slug);
  if (!storeSlug) return {};
  return buildStoreMetadata(storeSlug);
}

export default async function MarketplacePage({ params }: Props) {
  const { slug } = await params;
  const storeSlug = storeSlugFromSegments(slug);

  if (storeSlug) {
    const store = await getStoreSeo(storeSlug).catch(() => null);
    if (store) {
      return <StorePageRoute slug={store.slug || storeSlug} />;
    }
    // Segment inconnu : `/cart`, `/feed`, `/boutiques`… restent des vues de la
    // place de marché ; tout le reste est une adresse qui n'existe pas.
    if (!isClientRootSegment(storeSlug)) {
      notFound();
    }
  }

  const [stores, homepageLayout] = await Promise.all([
    fetchMarketplaceData(),
    getHomepageLayout(),
  ]);

  return (
    <StorefrontWrapper
      stores={stores}
      homepageLayout={homepageLayout}
      onBackToApp={async () => {
        'use server';
        // Handled by client-side router usually, but providing a server action if needed
      }}
      onMarketplaceCheckout={submitCheckoutAction}
      onNotifyCartInterest={notifyCartInterestAction}
      onNotifyPostCheckout={notifyPostCheckoutAction}
    />
  );
}
