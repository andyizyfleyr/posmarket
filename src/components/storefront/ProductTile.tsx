'use client';

import ProductCard from '@/components/ProductCard';
import { isDigitalProduct } from '@/utils';
import type { Product } from '@/types';

/** Largeur d'affichage annoncée au navigateur (grille 2 → 6 colonnes). */
export const PRODUCT_TILE_SIZES = '(max-width: 640px) 45vw, (max-width: 1024px) 30vw, 16vw';

interface ProductTileProps {
  product: Product;
  onAddToCart: (product: Product) => void;
  /** Achat direct d'un fichier : ouvre le choix du moyen de paiement. */
  onBuyNow?: (product: Product) => void;
  onClick?: () => void;
  onPrefetch?: () => void;
  /** Première rangée visible : image chargée sans attendre. */
  eager?: boolean;
  imageSizes?: string;
  className?: string;
}

/**
 * Carte produit de la place de marché, habillage unique.
 *
 * L'intérieur de la carte (nom, ventes, note, prix FCFA, bouton `+`) est celui
 * de `ProductCard` et ne change pas d'une page à l'autre. Seul l'écrin diffère
 * de la carte « nue » : une tuile blanche bordée, telle qu'elle est apparue sur
 * l'accueil. Toutes les pages qui alignent des produits (accueil, catalogue,
 * catégories, boutiques, recherche, fiche produit) passent par ici pour rester
 * visuellement identiques.
 */
export function ProductTile({
  product,
  onAddToCart,
  onBuyNow,
  onClick,
  onPrefetch,
  eager = false,
  imageSizes,
  className,
}: ProductTileProps) {
  return (
    <article
      className={`h-full rounded-xl border border-[#efefef] bg-white p-1.5 transition-shadow duration-200 hover:shadow-[0_10px_24px_-16px_rgba(0,0,0,0.35)] ${
        /*
         * Un fichier numérique occupe toute la largeur sur mobile : son aperçu
         * est un paysage 590×300, illisible dans une demi-colonne.
         */
        isDigitalProduct(product) ? 'col-span-full md:col-span-1' : ''
      } ${className ?? ''}`}
    >
      <ProductCard
        product={product}
        onAddToCart={onAddToCart}
        onBuyNow={onBuyNow}
        onClick={onClick}
        onPrefetch={onPrefetch}
        eager={eager}
        imageMode="auto"
        imageSizes={imageSizes ?? PRODUCT_TILE_SIZES}
        className="h-full"
      />
    </article>
  );
}

export default ProductTile;
