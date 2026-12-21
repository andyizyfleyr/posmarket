'use client';

import ProductCard from '@/components/ProductCard';
import type { Product } from '@/types';
import type { HomeProduct } from './home-ui';

interface HomeProductCardProps {
  product: HomeProduct;
  onOpen: (product: HomeProduct) => void;
  onQuickAdd: (product: HomeProduct) => void;
  /** Première rangée visible : chargement de l'image en priorité. */
  eager?: boolean;
  /** Largeur d'affichage annoncée au navigateur (grille 3 → 6 colonnes). */
  imageSizes?: string;
}

/**
 * Carte de l'accueil de la place de marché.
 *
 * Simple habillage de `ProductCard` (tuile blanche bordée) : le rendu — carré
 * d'image, cadrage `contain`/`cover`, squelette, visuel de secours, métadonnées
 * et prix FCFA — est défini une seule fois pour toutes les grilles du site.
 */
export function HomeProductCard({
  product,
  onOpen,
  onQuickAdd,
  eager = false,
  imageSizes,
}: HomeProductCardProps) {
  return (
    <ProductCard
      variant="tile"
      product={product as unknown as Product}
      onAddToCart={() => onQuickAdd(product)}
      onClick={() => onOpen(product)}
      eager={eager}
      imageMode="auto"
      imageSizes={imageSizes ?? '(max-width: 640px) 45vw, (max-width: 1024px) 30vw, 16vw'}
      className="transition-shadow duration-200 hover:shadow-[0_10px_24px_-16px_rgba(0,0,0,0.35)]"
    />
  );
}
