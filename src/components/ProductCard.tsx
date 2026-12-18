'use client';

import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Product } from '@/types';
import { Check, ChevronRight, Plus, Star } from 'lucide-react';
import { formatCurrency, formatNumber, formatRating, variantPriceRange } from '@/utils';
import ProductImage from './ProductImage';
import { generateProductSlug } from '@/utils/slug';

interface ProductCardProps {
  product: Product;
  onAddToCart: (product: Product) => void;
  onClick?: () => void;
  onPrefetch?: () => void;
  className?: string;
  /**
   * Personnalisations utilisées par le catalogue de prestations (type Service).
   * Toutes sont facultatives : sans elles, la carte produit se comporte
   * exactement comme avant.
   */
  /** Cible du clic (par défaut la fiche produit). */
  href?: string;
  /** Remplaçant du bloc « X vendus / note » (ex. lieu et durée d'une prestation). */
  secondaryLine?: React.ReactNode;
  /** Remplaçant du prix formaté (ex. « Sur devis »). */
  priceLabel?: React.ReactNode;
  /** Libellé d'action lisible par les lecteurs d'écran. */
  actionAriaLabel?: string;
  /** Libellé du lien de la carte (par défaut nom + prix formaté). */
  linkAriaLabel?: string;
  /** Contenu superposé au visuel (ex. couverture d'une prestation). */
  mediaOverlay?: React.ReactNode;
}

const STAR_SIZE = 9;

/** Étoiles pleines superposées aux étoiles vides (notation lisible). */
function Stars({ rating }: { rating: number }) {
  const ratio = Math.max(0, Math.min(5, rating)) / 5;
  return (
    <span className="relative inline-flex align-middle" aria-hidden="true">
      <span className="inline-flex gap-[1px]">
        {[0, 1, 2, 3, 4].map((index) => (
          <Star key={`empty-${index}`} size={STAR_SIZE} strokeWidth={2} className="text-gray-300" fill="none" />
        ))}
      </span>
      <span
        className="absolute inset-y-0 left-0 overflow-hidden inline-flex gap-[1px]"
        style={{ width: `${ratio * 100}%` }}
      >
        {[0, 1, 2, 3, 4].map((index) => (
          <Star key={`full-${index}`} size={STAR_SIZE} strokeWidth={2} className="text-yellow-500" fill="currentColor" />
        ))}
      </span>
    </span>
  );
}

const ProductCard: React.FC<ProductCardProps> = memo(
  ({
    product,
    onAddToCart,
    onClick,
    onPrefetch,
    className = '',
    href: hrefProp,
    secondaryLine,
    priceLabel,
    actionAriaLabel,
    linkAriaLabel,
    mediaOverlay,
  }) => {
    const href = hrefProp ?? `/product/${generateProductSlug(product)}`;
    const hasOptions =
      (Array.isArray(product.options) && product.options.length > 0) ||
      (Array.isArray(product.variants) && product.variants.length > 0);
    const stock = Number(product.stock ?? 0);
    const isOutOfStock = stock <= 0;
    const isLowStock = !isOutOfStock && stock <= 5;
    const [adding, setAdding] = useState(false);
    const addingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
      return () => {
        if (addingTimerRef.current) clearTimeout(addingTimerRef.current);
      };
    }, []);

    const discount =
      product.originalPrice && product.originalPrice > product.price
        ? Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)
        : 0;

    const salesCount = product.salesCount ?? 0;
    const rating = product.rating ?? 0;
    const reviewCount = product.reviewCount ?? 0;

    // Un produit à variantes affiche « dès X » : le prix dépend des options.
    const priceRange = variantPriceRange(product);
    const displayPrice = priceRange?.min ?? (Number(product.price) || 0);
    const pricePrefix =
      priceRange && priceRange.max > priceRange.min ? 'dès ' : '';

    const handleAddToCart = useCallback(
      (e: React.MouseEvent) => {
        e.stopPropagation();
        e.preventDefault();
        // Produit en rupture : on n'ajoute rien.
        if (isOutOfStock) return;
        // Produit à options obligatoires : la fiche produit permet de choisir.
        if (hasOptions) {
          onClick?.();
          return;
        }
        setAdding(true);
        if (addingTimerRef.current) clearTimeout(addingTimerRef.current);
        addingTimerRef.current = setTimeout(() => setAdding(false), 900);
        onAddToCart(product);
      },
      [product, onAddToCart, onClick, isOutOfStock, hasOptions],
    );

    const handleClick = useCallback(() => {
      onClick?.();
    }, [onClick]);

    return (
      <div
        className={`group relative flex h-full flex-col will-change-transform ${className}`}
      >
        {/* Image + badges */}
        <div className="relative">
          <a
            href={href}
            onTouchStart={onPrefetch}
            onMouseEnter={onPrefetch}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
              e.preventDefault();
              handleClick();
            }}
            className="relative block aspect-square w-full cursor-pointer overflow-hidden rounded-lg bg-gray-50 md:rounded-xl"
            aria-label={linkAriaLabel ?? `${product.name}, ${formatCurrency(product.price)}`}
          >
            <ProductImage
              src={product.image}
              alt={product.name}
              containerClassName="h-full w-full"
              objectFit="cover"
            >
              {mediaOverlay}
            </ProductImage>

            <div className="pointer-events-none absolute inset-x-1.5 top-1.5 z-10 flex flex-wrap items-start justify-between gap-1.5">
              {discount > 0 && <span className="site-badge rounded-md bg-red-600 text-[9px] font-bold uppercase tracking-widest text-white shadow-md">-{discount}%</span>}
              {isOutOfStock && <span className="site-badge ml-auto rounded-md bg-gray-900/85 text-[9px] font-bold uppercase tracking-wide text-white">Rupture</span>}
              {isLowStock && <span className="site-badge ml-auto rounded-md bg-amber-700 text-[9px] font-bold tracking-wide text-white">Plus que {stock}</span>}
            </div>

          </a>

        </div>

        {/* Informations : titre, ventes / note, prix */}
        <div className="flex flex-grow flex-col px-[1px] pb-[1px] pt-[6px]">
          <a
            href={href}
            onTouchStart={onPrefetch}
            onMouseEnter={onPrefetch}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
              e.preventDefault();
              handleClick();
            }}
            className="flex-grow cursor-pointer"
          >
            <h3 className="line-clamp-1 text-[11px] font-normal leading-tight text-gray-800 md:text-[12px]">
              {product.name}
            </h3>

            {secondaryLine ? (
              <div className="mt-0.5 flex min-h-[14px] items-center gap-1 overflow-hidden">{secondaryLine}</div>
            ) : (
            <div className="mt-0.5 flex min-h-[14px] items-center gap-1 overflow-hidden">
              {salesCount > 0 ? (
                <span className="truncate text-[9.5px] text-gray-500">
                  {formatNumber(salesCount)} vendu{salesCount > 1 ? 's' : ''}
                </span>
              ) : null}

              {salesCount > 0 && rating > 0 ? (
                <span className="mx-1 h-[9px] w-px shrink-0 bg-gray-300" />
              ) : null}

              {rating > 0 ? (
                <span className="flex shrink-0 items-center gap-1">
                  <Stars rating={rating} />
                  <span className="text-[9.5px] font-semibold text-gray-600">
                    {formatRating(rating)}
                  </span>
                  {reviewCount > 0 ? (
                    <span className="text-[9px] text-gray-500">({formatNumber(reviewCount)})</span>
                  ) : null}
                </span>
              ) : null}

            </div>
            )}
          </a>

          <div className="mt-auto flex items-baseline pt-1">
            <a
              href={href}
              onTouchStart={onPrefetch}
              onMouseEnter={onPrefetch}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                e.preventDefault();
                handleClick();
              }}
              className="flex min-w-0 items-baseline gap-1"
            >
              {pricePrefix ? (
                <span className="text-[9px] font-semibold text-gray-400">{pricePrefix}</span>
              ) : null}
              <span className="truncate text-[12px] font-bold text-[#1a1a1a] md:text-[13px]">
                {priceLabel ?? formatCurrency(displayPrice)}
              </span>
              {product.originalPrice && product.originalPrice > product.price && (
                <span className="text-[9px] text-gray-400 line-through">
                  {formatCurrency(product.originalPrice)}
                </span>
              )}
              {product.unit ? (
                <span className="truncate text-[9px] text-gray-400">/ {product.unit}</span>
              ) : null}
            </a>
            {!isOutOfStock && (
              <button
                type="button"
                onClick={handleAddToCart}
                aria-label={
                  actionAriaLabel ??
                  (hasOptions
                    ? `Choisir les options de ${product.name}`
                    : adding
                      ? 'Ajouté au panier'
                      : `Ajouter ${product.name} au panier`)
                }
                className={`relative ml-auto flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border shadow-sm transition-all duration-200 active:scale-90 ${
                  adding
                    ? 'border-brand/30 bg-brand-soft text-brand'
                    : 'border-gray-100 bg-white/95 text-gray-900 hover:border-brand hover:bg-brand hover:text-white'
                }`}
              >
                {adding ? (
                  <Check size={12} strokeWidth={3} className="text-brand" />
                ) : hasOptions ? (
                  <ChevronRight size={13} strokeWidth={2.8} className="text-gray-900" />
                ) : (
                  <Plus size={12} strokeWidth={2.6} className="text-gray-900" />
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  },
);

ProductCard.displayName = 'ProductCard';

export default ProductCard;
