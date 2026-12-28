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
import { normalizeAppearance } from '@/lib/storeAppearance';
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
  // Même règle que pour les produits : une lecture en échec ne doit pas
  // produire un titre « Boutique introuvable » (le corps de la page, lui,
  // remonte l'erreur à `error.tsx` qui propose Réessayer).
  const store = await getStoreSeo(slug).catch((error) => {
    console.error(`[SEO boutique] lecture impossible pour « ${slug} »`, error);
    return null;
  });
  if (!store) {
    // Adresse qui ne correspond à aucune boutique : la page affiche la place
    // de marché (aucune erreur affichée à l'utilisateur). On la garde hors
    // index pour ne pas créer de faux contenu pour les moteurs.
    return { robots: { index: false, follow: true } };
  }
  const name = store.settings?.name || 'Boutique';
  // Le vendeur peut fixer son titre et sa description de partage ; à défaut on
  // garde les valeurs calculées (jamais de balise vide pour les moteurs).
  const appearance = normalizeAppearance((store as { appearance?: unknown }).appearance);
  const desc =
    appearance.seo.description ||
    store.settings?.description?.slice(0, 155) ||
    `Découvrez la boutique ${name} sur PosMarket. Livraison rapide et sécurisée.`;
  // Aperçu de lien : image générée depuis l'apparence (nom, accroche, accent).
  // Le logo seul est carré et illisible dans une carte 1200×630.
  const img = absoluteImage(
    `/api/og?store=${encodeURIComponent(store.slug || store.id)}`,
  );
  return {
    title: appearance.seo.title ? `${appearance.seo.title} — ${name}` : `${name} — Boutique officielle`,
    description: desc,
    alternates: { canonical: storeUrl(store.slug || store.id) },
    openGraph: {
      type: 'website',
      title: appearance.seo.title || name,
      description: desc,
      images: img ? [{ url: img, width: 1200, height: 630, alt: name }] : undefined,
    },
    twitter: {
      card: 'summary_large_image',
      title: appearance.seo.title || name,
      description: desc,
      images: img ? [img] : undefined,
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
        /* Le slug n'est transmis que si la boutique existe vraiment : sinon la
           vue cliente croyait être sur une boutique (`/store/cart`,
           `/store/login`) et affichait un catalogue vide au lieu de la place
           de marché. */
        initialStoreSlug={store ? store.slug || slug : undefined}
        /* La couleur et le gabarit viennent de la fiche de la boutique, pas du
           catalogue en cache : une publication est visible immédiatement. */
        initialAppearance={(store as { appearance?: unknown } | null)?.appearance ?? null}
        initialCategory={store ? initialCategory : undefined}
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
