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
 * L'intérieur de la carte (nom, ventes, note, prix FCFA, bouton `+`) est celui
 * de la carte historique, inchangé. Seul l'habillage diffère : une tuile
 * blanche bordée, pour tenir la grille dense de l'accueil.
 */
export function HomeProductCard({
  product,
  onOpen,
  onQuickAdd,
  eager = false,
  imageSizes,
}: HomeProductCardProps) {
  return (
    <article className="h-full rounded-xl border border-[#efefef] bg-white p-1.5 transition-shadow duration-200 hover:shadow-[0_10px_24px_-16px_rgba(0,0,0,0.35)]">
      <ProductCard
        product={product as unknown as Product}
        onAddToCart={() => onQuickAdd(product)}
        onClick={() => onOpen(product)}
        eager={eager}
        imageMode="auto"
        imageSizes={imageSizes ?? '(max-width: 640px) 45vw, (max-width: 1024px) 30vw, 16vw'}
        className="h-full"
      />
    </article>
  );
}
