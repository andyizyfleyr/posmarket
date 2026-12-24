'use client';

import type { Product } from '@/types';
import { ProductTile } from '@/components/storefront/ProductTile';
import type { HomeProduct } from './home-ui';

interface HomeProductCardProps {
  product: HomeProduct;
  onOpen: (product: HomeProduct) => void;
  onQuickAdd: (product: HomeProduct) => void;
  /** Achat direct d'un fichier : ouvre le choix du moyen de paiement. */
  onBuyNow?: (product: HomeProduct) => void;
  /** Première rangée visible : chargement de l'image en priorité. */
  eager?: boolean;
  /** Largeur d'affichage annoncée au navigateur (grille 3 → 6 colonnes). */
  imageSizes?: string;
}

/**
 * Carte de produit de la place de marché.
 *
 * L'habillage (tuile blanche bordée) et l'intérieur (nom, ventes, note, prix
 * FCFA, bouton `+`) viennent de `ProductTile`, partagé avec le catalogue, les
 * catégories, les boutiques et la fiche produit : une seule carte sur tout le
 * site, un seul endroit à retoucher.
 */
export function HomeProductCard({
  product,
  onOpen,
  onQuickAdd,
  onBuyNow,
  eager = false,
  imageSizes,
}: HomeProductCardProps) {
  return (
    <ProductTile
      product={product as unknown as Product}
      onAddToCart={() => onQuickAdd(product)}
      onBuyNow={onBuyNow ? () => onBuyNow(product) : undefined}
      onClick={() => onOpen(product)}
      eager={eager}
      imageSizes={imageSizes}
    />
  );
}
