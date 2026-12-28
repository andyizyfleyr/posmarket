'use client';

import dynamic from 'next/dynamic';
import ShareTracker from '@/components/storefront/ShareTracker';
import { usePathname } from 'next/navigation';
import { StoreData } from '@/types';
import type { HomepageLayout } from '@/lib/homepage-layout';
import type { CheckoutStoreOrderDraft, CheckoutCustomerDraft } from '@/views/StorefrontView';

const StorefrontView = dynamic(
  () => import('@/views/StorefrontView').then((m) => m.StorefrontView),
  {
    ssr: true,
    loading: () => null,
  },
);

interface StorefrontWrapperProps {
  stores: StoreData[];
  /** Mise en page de l'accueil (blocs + catégories), choisie par l'admin. */
  homepageLayout?: HomepageLayout;
  initialCategory?: string;
  initialStoreId?: string;
  /**
   * Slug de la boutique lu dans l'URL racine (`/mbc-dekoungbe`). La vue
   * cliente ne peut pas le déduire du chemin (un seul segment, sans préfixe) :
   * la page serveur le fournit explicitement.
   */
  initialStoreSlug?: string;
  /**
   * Apparence **publiée** de la boutique ciblée par l'URL, lue par le serveur
   * sur la fiche de la boutique elle-même (`getStoreSeo`, purgée à chaque
   * publication). Elle prime sur l'apparence véhiculée par le catalogue, qui
   * peut sortir d'un cache d'une heure : c'est ce décalage qui faisait qu'une
   * couleur publiée par le vendeur n'apparaissait pas sur sa vitrine.
   */
  initialAppearance?: unknown;
  /**
   * Conservé pour la compatibilité des 5 pages qui le fournissent. La prop
   * n'était pas consommée par `StorefrontView` : elle est délibérément absente
   * de la destructuration ci-dessous (paramètre déclaré sans usage = lint).
   */
  onBackToApp?: () => void | Promise<void>;
  onMarketplaceCheckout: (
    ordersData: Record<string, CheckoutStoreOrderDraft>,
    customerData: CheckoutCustomerDraft,
    idempotencyKey?: string,
    prepaidProofs?: Array<{ storeId: string; provider: string; reference: string }>,
  ) => Promise<{
    success: boolean;
    error?: string | undefined;
    orderId?: string;
    orderIds?: string[];
  }>;
  onNotifyCartInterest: (
    storeId: string,
    productName: string,
  ) => Promise<{ success: boolean; error?: string | undefined }>;
  onNotifyPostCheckout: (
    ordersData: Record<string, CheckoutStoreOrderDraft>,
  ) => Promise<{ success: boolean; error?: string | undefined }>;
}

export function StorefrontWrapper({ stores, homepageLayout, initialCategory, initialStoreId, initialStoreSlug, initialAppearance, onMarketplaceCheckout, onNotifyCartInterest, onNotifyPostCheckout }: StorefrontWrapperProps) {
  const pathname = usePathname();

  return (
    <>
    {/*
      Codes d'arrivée (`?s=` vitrine, `?p=` parrainage) : mémorisés côté
      navigateur, puis crédités par le serveur au moment de la commande.
    */}
    <ShareTracker />
    <StorefrontView
      key={pathname || '/'}
      stores={stores}
      homepageLayout={homepageLayout}
      initialCategory={initialCategory}
      initialStoreId={initialStoreId}
      initialStoreSlug={initialStoreSlug}
      initialAppearance={initialAppearance}
      onMarketplaceCheckout={async (ordersData, customerData, idempotencyKey, prepaidProofs) => {
        const result = await onMarketplaceCheckout(
          ordersData,
          customerData,
          idempotencyKey,
          prepaidProofs,
        );
        return result;
      }}
      onNotifyCartInterest={onNotifyCartInterest}
      onNotifyPostCheckout={onNotifyPostCheckout}
      notify={(msg, type) => {
          if (process.env.NODE_ENV !== 'production') console.log(`${type}: ${msg}`);
      }}
    />
    </>
  );
}
