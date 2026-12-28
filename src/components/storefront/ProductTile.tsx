'use client';

import ProductCard from '@/components/ProductCard';
import { isDigitalProduct } from '@/utils';
import type { Product } from '@/types';
import { useStoreAppearance } from '@/components/store/StoreAppearanceContext';
import { cardAspectClass } from '@/lib/storeAppearance';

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
  /*
   * L'apparence vient du contexte de la boutique : hors vitrine (accueil de la
   * place de marché), `useStoreAppearance()` renvoie `null` et la tuile garde
   * exactement son rendu historique.
   */
  const appearance = useStoreAppearance();
  const aspectClassName = appearance ? cardAspectClass(appearance) : undefined;
  const actionVisibility = appearance?.card.cta ?? 'always';

  /*
   * Pastille de stock : calculée ici, pas dans la carte produit, pour que la
   * carte de la place de marché (hors boutique) garde son rendu d'origine.
   */
  const stockValue = typeof product.stock === 'number' ? product.stock : null;
  const stockMode = appearance?.card.stockBadge ?? 'none';
  let stockLabel: string | null = null;
  if (stockMode !== 'none' && stockValue !== null) {
    if (stockValue <= 0 && stockMode === 'all') stockLabel = 'Épuisé';
    else if (stockValue > 0 && stockValue <= 5) stockLabel = `Plus que ${stockValue}`;
  }
  const stockBadge = stockLabel ? (
    <span className="pointer-events-none absolute left-1.5 top-1.5 z-10 rounded-full bg-white/95 px-1.5 py-0.5 text-[10px] leading-none text-[#2e3236] shadow-sm">
      {stockLabel}
    </span>
  ) : null;

  return (
    <article
      data-store-card={appearance ? '' : undefined}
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
        {...(aspectClassName ? { aspectClassName } : {})}
        actionVisibility={actionVisibility}
        showStrikePrice={appearance ? appearance.card.strikePrice : true}
        showMeta={appearance ? appearance.card.meta : true}
        {...(stockBadge ? { mediaOverlay: stockBadge } : {})}
        imageSizes={imageSizes ?? PRODUCT_TILE_SIZES}
        className="h-full"
      />
    </article>
  );
}

export default ProductTile;
