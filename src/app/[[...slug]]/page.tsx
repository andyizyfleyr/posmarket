import type { Metadata } from 'next';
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
import { storeSlugFromSegments } from '@/lib/store-url';
import { promoteScheduledAppearances } from '@/lib/appearance-schedule';

// ISR : la page est régénérée au plus tard toutes les 5 minutes. Une heure de
// cache laissait la vitrine — couverture comprise — en retard sur les réglages
// du vendeur, et une image remplacée mettait jusqu'à 60 minutes à apparaître.
// Les actions du vendeur (réglages, publication) purgent en plus leur propre
// adresse immédiatement, donc ce délai ne joue que pour les visiteurs.
export const revalidate = 300;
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
 * Une seule route attrape-tout gère les deux. Un segment unique qui correspond
 * à une boutique affiche la boutique ; tout le reste (accueil, `/liste/…`,
 * vues clientes, **et un segment inconnu**) affiche la place de marché.
 *
 * Un segment inconnu ne renvoie volontairement pas de 404 : une adresse reprise
 * d'un ancien lien, d'un favori ou d'un partage ne doit pas terminer sur une
 * page « introuvable » sans issue. La page est simplement marquée `noindex`
 * pour ne pas créer de faux contenu aux yeux des moteurs.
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
    // Pas de `.catch(() => null)` : une panne de base ne doit pas se
    // transformer en boutique inexistante (l'erreur remonte à `error.tsx`,
    // qui propose Réessayer).
    // Une apparence programmée devient publique à la première visite qui suit
    // l'heure dite (voir `appearance-schedule.ts`).
    await promoteScheduledAppearances();
    const store = await getStoreSeo(storeSlug);
    if (store) {
      return <StorePageRoute slug={store.slug || storeSlug} />;
    }
    // Segment inconnu : on rend la place de marché, jamais une page d'erreur.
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
