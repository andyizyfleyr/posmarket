'use client';

import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import { BadgeCheck, Check, ChevronRight, ImageOff, Plus } from 'lucide-react';
import { Product } from '@/types';
import { formatNumber, variantPriceRange } from '@/utils';
import { needsNoOptimization } from '@/lib/imageOptimizer';
import { generateProductSlug } from '@/utils/slug';

/**
 * Carte produit de la place de marché.
 *
 * Rendu calqué sur les tuiles Alibaba :
 *   • visuel **strictement carré** (aspect-ratio 1/1), coins 10 px, fond neutre
 *     `#f5f5f5` qui harmonise des photos de provenances très diverses ;
 *   • aucun badge ni texte posé sur l'image — la remise, le MOQ et la rupture
 *     sont écrits dans la zone d'informations, jamais sur la photo ;
 *   • cadrage pilotable (`imageMode`) : `contain` pour les détourages (flacons,
 *     sachets, cosmétiques) afin de ne jamais couper un bouchon ou une étiquette,
 *     `cover` pour les photos studio/lifestyle, `auto` pour laisser la carte
 *     décider à partir de l'URL et de la catégorie ;
 *   • squelette de chargement discret + visuel de secours PosMarket si l'image
 *     est cassée (404, R2 indisponible, URL expirée) ;
 *   • titre sur 2 lignes, métadonnées 12 px, prix FCFA en gras avec unité
 *     discrète, toutes les cartes de la ligne à la même hauteur.
 */

/** Cadrage du visuel produit. */
export type ProductImageMode = 'cover' | 'contain' | 'auto';

export interface ProductCardProps {
  product: Product;
  onAddToCart: (product: Product) => void;
  onClick?: () => void;
  onPrefetch?: () => void;
  className?: string;

  /**
   * Cadrage demandé. `auto` (par défaut) : `contain` quand l'URL désigne un
   * détourage (PNG/SVG, nom de fichier « detour »/« packshot »/« sans-fond »),
   * `cover` sinon.
   */
  imageMode?: ProductImageMode;
  /** Visuel de secours (par défaut le placeholder PosMarket). */
  imageFallbackSrc?: string;
  /** Largeur d'affichage annoncée au navigateur (grille 2 → 6 colonnes). */
  imageSizes?: string;
  /** Première rangée visible : chargement de l'image en priorité. */
  eager?: boolean;
  /**
   * `tile` (défaut) : tuile blanche bordée, coins arrondis — rendu Alibaba.
   * `plain` : contenu nu, pour les bandeaux déjà posés sur une surface blanche.
   */
  variant?: 'plain' | 'tile';

  /* ---- Personnalisations héritées (vitrines, listes publiques) ---- */
  /** Cible du clic (par défaut la fiche produit). */
  href?: string;
  /** Remplaçant du bloc de métadonnées (« X vendus », MOQ, vérifié). */
  secondaryLine?: React.ReactNode;
  /** Remplaçant du prix formaté (ex. « Sur devis »). */
  priceLabel?: React.ReactNode;
  /** Libellé d'action lisible par les lecteurs d'écran. */
  actionAriaLabel?: string;
  /** Libellé du lien de la carte (par défaut nom + prix formaté). */
  linkAriaLabel?: string;
  /** Contenu superposé au visuel (aucun badge par défaut). */
  mediaOverlay?: React.ReactNode;
}

/** Visuel de secours, servi localement (aucune dépendance réseau). */
export const PRODUCT_IMAGE_FALLBACK = '/images/product-placeholder.svg';

const IMAGE_SIZES_DEFAULT = '(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 17vw';

/* -------------------------------------------------------------------------
 * Formatage des prix
 * ---------------------------------------------------------------------- */

/**
 * Montant FCFA groupé par milliers avec une espace insécable fine.
 *
 * Formatage manuel : `toLocaleString` ne produit pas le même caractère
 * d'espace côté serveur et côté navigateur, ce qui provoquait des écarts
 * d'hydratation sur les prix.
 */
export function formatXofAmount(value: number): string {
  const rounded = Math.round(Number.isFinite(value) ? value : 0);
  const sign = rounded < 0 ? '-' : '';
  const grouped = Math.abs(rounded).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
  return `${sign}${grouped}`;
}

/** « 2 500 FCFA ». */
export function formatXof(value: number): string {
  return `${formatXofAmount(value)} FCFA`;
}

/** Remise en pourcentage, ou `0` si le prix barré n'est pas crédible. */
function discountPercent(product: Pick<Product, 'price' | 'originalPrice'>): number {
  const original = Number(product.originalPrice) || 0;
  const price = Number(product.price) || 0;
  if (!original || original <= price) return 0;
  return Math.round(((original - price) / original) * 100);
}

/* -------------------------------------------------------------------------
 * Cadrage intelligent
 * ---------------------------------------------------------------------- */

/** Extensions qui trahissent un packshot détouré (fond transparent). */
const CUTOUT_EXTENSION = /\.(png|svg)(\?.*)?$/i;

/**
 * Marqueurs explicites d'un détourage dans le nom de fichier. Volontairement
 * étroits : chercher « flacon » ou « cosmétique » dans le nom du produit
 * classerait en `contain` des photos studio pleines (un coffret de flacons
 * photographié plein cadre), et rognerait donc l'image pour rien.
 */
const CUTOUT_KEYWORDS = /d[eé]tour|cutout|packshot|transparent|sans[-_ ]fond/i;

/**
 * Applique la règle de cadrage. Exportée pour être testée et pour permettre
 * aux écrans qui le savent déjà (fiche produit, back-office) d'imposer un mode.
 */
export function resolveImageMode(
  src: string | null | undefined,
  requested: ProductImageMode = 'auto',
  hint?: string | null,
): Exclude<ProductImageMode, 'auto'> {
  if (requested === 'cover' || requested === 'contain') return requested;
  if (!src || !src.trim()) return 'contain';
  if (CUTOUT_EXTENSION.test(src)) return 'contain';
  if (CUTOUT_KEYWORDS.test(`${src} ${hint || ''}`)) return 'contain';
  return 'cover';
}

/* -------------------------------------------------------------------------
 * Visuel
 * ---------------------------------------------------------------------- */

interface ProductVisualProps {
  src?: string | null;
  alt: string;
  mode: Exclude<ProductImageMode, 'auto'>;
  sizes: string;
  eager: boolean;
  fallbackSrc: string;
  children?: React.ReactNode;
}

/**
 * Carré d'image : squelette pendant le chargement, `object-contain` /
 * `object-cover` selon le mode, visuel de secours en cas d'erreur.
 */
function ProductVisual({
  src,
  alt,
  mode,
  sizes,
  eager,
  fallbackSrc,
  children,
}: ProductVisualProps) {
  const hasSource = Boolean(src && src.trim());
  /**
   * Résultat du chargement, mémorisé avec l'URL qui l'a produit : quand la
   * carte est réutilisée pour un autre visuel (listes virtualisées, filtres),
   * l'état repart automatiquement en chargement sans passer par un effet.
   */
  const [loaded, setLoaded] = useState<{ src: string; state: 'ready' | 'error' } | null>(null);
  const status: 'loading' | 'ready' | 'error' = !hasSource
    ? 'error'
    : loaded && loaded.src === src
      ? loaded.state
      : 'loading';

  const contain = mode === 'contain';
  const imageClassName = contain
    ? 'object-contain p-3'
    : 'object-cover object-center';

  return (
    <div
      className={`relative aspect-square w-full overflow-hidden rounded-[10px] ${
        contain ? 'bg-white' : 'bg-[#f5f5f5]'
      }`}
    >
      {status === 'loading' && (
        <span
          aria-hidden="true"
          className="absolute inset-0 animate-pulse bg-gradient-to-br from-[#f2f2f2] via-[#ececec] to-[#f2f2f2]"
        />
      )}

      {hasSource && status !== 'error' && (
        <Image
          src={src as string}
          alt={alt}
          fill
          sizes={sizes}
          className={`${imageClassName} transition-[opacity,transform] duration-300 ease-out ${
            status === 'ready' ? 'opacity-100' : 'opacity-0'
          } group-hover:scale-[1.02]`}
          onLoad={() => setLoaded({ src: src as string, state: 'ready' })}
          onError={() => setLoaded({ src: src as string, state: 'error' })}
          loading={eager ? 'eager' : 'lazy'}
          unoptimized={needsNoOptimization(src as string)}
        />
      )}

      {status === 'error' && (
        <>
          <Image
            src={fallbackSrc}
            alt=""
            aria-hidden="true"
            fill
            sizes={sizes}
            className="object-contain p-6 opacity-70"
            unoptimized
          />
          <span className="absolute inset-x-0 bottom-2 flex items-center justify-center gap-1 text-[11px] text-[#9a9a9a]">
            <ImageOff size={11} aria-hidden="true" />
            Visuel indisponible
          </span>
        </>
      )}

      {children}
    </div>
  );
}

/* -------------------------------------------------------------------------
 * Carte
 * ---------------------------------------------------------------------- */

const ProductCard: React.FC<ProductCardProps> = memo(
  ({
    product,
    onAddToCart,
    onClick,
    onPrefetch,
    className = '',
    imageMode = 'auto',
    imageFallbackSrc = PRODUCT_IMAGE_FALLBACK,
    imageSizes = IMAGE_SIZES_DEFAULT,
    eager = false,
    variant = 'tile',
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
    const [adding, setAdding] = useState(false);
    const addingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
      return () => {
        if (addingTimerRef.current) clearTimeout(addingTimerRef.current);
      };
    }, []);

    const discount = discountPercent(product);
    const salesCount = product.salesCount ?? 0;
    const moq = Number(product.wholesaleMinQty ?? 0);

    // Un produit à variantes affiche « dès X » : le prix dépend des options.
    const priceRange = variantPriceRange(product);
    const displayPrice = priceRange?.min ?? (Number(product.price) || 0);
    const pricePrefix = priceRange && priceRange.max > priceRange.min ? 'dès' : '';

    const mode = useMemo(
      () => resolveImageMode(product.image, imageMode),
      [product.image, imageMode],
    );

    const handleAddToCart = useCallback(
      (e: React.MouseEvent) => {
        e.stopPropagation();
        e.preventDefault();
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

    const openCard = useCallback(
      (e: React.MouseEvent<HTMLAnchorElement>) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        onClick?.();
      },
      [onClick],
    );

    /** Métadonnées : « Vérifié · 37 vendus · dès 12 pièces ». */
    const meta = useMemo(() => {
      const items: React.ReactNode[] = [];

      if (product.storeVerified) {
        items.push(
          <span key="verified" className="inline-flex shrink-0 items-center gap-0.5 text-[#2f7d32]">
            <BadgeCheck size={12} aria-hidden="true" />
            <span className="sr-only">Boutique vérifiée</span>
          </span>,
        );
      }
      if (salesCount > 0) {
        items.push(
          <span key="sales" className="truncate">
            {formatNumber(salesCount)} vendu{salesCount > 1 ? 's' : ''}
          </span>,
        );
      }
      if (moq > 1) {
        items.push(
          <span key="moq" className="shrink-0">
            dès {formatNumber(moq)} pièces
          </span>,
        );
      }

      return items;
    }, [product.storeVerified, salesCount, moq]);

    const imageArea = (
      <ProductVisual
        src={product.image}
        alt={product.name}
        mode={mode}
        sizes={imageSizes}
        eager={eager}
        fallbackSrc={imageFallbackSrc}
      >
        {mediaOverlay}
      </ProductVisual>
    );

    const addButton = isOutOfStock ? null : (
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
        className={`relative ml-auto flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition-colors duration-200 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000] focus-visible:ring-offset-1 ${
          adding
            ? 'border-[#ffd9c6] bg-[#fff4ef] text-[#d64000]'
            : 'border-[#e5e5e5] bg-white text-[#222222] hover:border-[#d64000] hover:bg-[#d64000] hover:text-white'
        }`}
      >
        {adding ? (
          <Check size={14} strokeWidth={3} aria-hidden="true" />
        ) : hasOptions ? (
          <ChevronRight size={14} strokeWidth={2.8} aria-hidden="true" />
        ) : (
          <Plus size={14} strokeWidth={2.6} aria-hidden="true" />
        )}
      </button>
    );

    const isTile = variant === 'tile';

    return (
      <div
        className={`group relative flex h-full flex-col ${
          isTile ? 'overflow-hidden rounded-xl border border-[#efefef] bg-white' : ''
        } ${isTile ? 'p-1.5' : ''} ${className}`}
      >
        {/* Visuel carré : le lien est la seule cible de navigation. */}
        <a
          href={href}
          onTouchStart={onPrefetch}
          onMouseEnter={onPrefetch}
          onClick={openCard}
          className="block rounded-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000] focus-visible:ring-offset-2"
          aria-label={linkAriaLabel ?? `${product.name}, ${formatXof(displayPrice)}`}
        >
          {imageArea}
        </a>

        <div className={`flex flex-1 flex-col gap-1 ${isTile ? 'px-1.5 pb-1 pt-2' : 'px-0.5 pb-0.5 pt-2'}`}>
          {/* Titre : deux lignes maximum, hauteur réservée pour l'alignement. */}
          <h3 className="min-h-[2.6em] text-[13px] font-normal leading-[1.3] text-[#222222] md:text-[14px]">
            <a
              href={href}
              onTouchStart={onPrefetch}
              onMouseEnter={onPrefetch}
              onClick={openCard}
              className="line-clamp-2 break-words transition-colors hover:text-[#d64000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000] focus-visible:rounded"
            >
              {product.name}
            </a>
          </h3>

          {/* Métadonnées 12 px : vérifié, volume de ventes, MOQ ou rupture. */}
          <div className="flex min-h-[16px] items-center gap-1 overflow-hidden text-[12px] leading-none text-[#666666]">
            {secondaryLine ? (
              secondaryLine
            ) : isOutOfStock ? (
              <span className="font-semibold text-[#767676]">Rupture de stock</span>
            ) : (
              meta.map((item, index) => (
                <React.Fragment key={index}>
                  {index > 0 && <span aria-hidden="true" className="shrink-0 text-[#c9c9c9]">·</span>}
                  {item}
                </React.Fragment>
              ))
            )}
          </div>

          {/* Prix FCFA : montant en gras, devise et unité discrètes. */}
          <div className="mt-auto flex items-end gap-1.5 pt-1.5">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-1 gap-y-0.5">
                {pricePrefix ? (
                  <span className="text-[11px] font-normal text-[#767676]">{pricePrefix}</span>
                ) : null}
                {priceLabel ?? (
                  <>
                    <span
                      className={`text-[16px] font-bold leading-none tracking-tight md:text-[17px] ${
                        isOutOfStock ? 'text-[#9a9a9a]' : 'text-[#d64000]'
                      }`}
                    >
                      {formatXofAmount(displayPrice)}
                    </span>
                    <span
                      className={`text-[11px] font-semibold leading-none ${
                        isOutOfStock ? 'text-[#9a9a9a]' : 'text-[#d64000]'
                      }`}
                    >
                      FCFA
                    </span>
                    {product.unit ? (
                      <span className="truncate text-[12px] leading-none text-[#767676]">
                        / {product.unit}
                      </span>
                    ) : null}
                  </>
                )}
              </div>

              {!priceLabel && (discount > 0 || (product.originalPrice || 0) > product.price) && (
                <p className="mt-1 flex items-center gap-1.5 text-[12px] leading-none">
                  <s className="text-[#9a9a9a]">{formatXof(product.originalPrice as number)}</s>
                  {discount > 0 && (
                    <span className="font-semibold text-[#d64000]">-{discount} %</span>
                  )}
                </p>
              )}
            </div>

            {addButton}
          </div>
        </div>
      </div>
    );
  },
);

ProductCard.displayName = 'ProductCard';

export default ProductCard;
