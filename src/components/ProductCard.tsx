'use client';

import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import { Product } from '@/types';
import { Check, ChevronRight, ImageOff, Plus } from 'lucide-react';
import { formatCurrency, formatNumber, formatPriceLabel, formatRating, isDigitalProduct, variantPriceRange } from '@/utils';
import { needsNoOptimization } from '@/lib/imageOptimizer';
import { generateProductSlug } from '@/utils/slug';


/**
 * Cadrage du visuel produit.
 *
 * `cover` : photos studio/lifestyle plein cadre. `contain` : détourages
 * (flacons, sachets, cosmétiques) pour ne jamais couper un bouchon ou une
 * étiquette. `auto` : `contain` si l'URL désigne un détourage, `cover` sinon.
 */
export type ProductImageMode = 'cover' | 'contain' | 'auto';

/** Visuel de secours, servi localement (aucune dépendance réseau). */
export const PRODUCT_IMAGE_FALLBACK = '/images/product-placeholder.svg';

/** Extensions qui trahissent un packshot détouré. */
const CUTOUT_EXTENSION = /\.(png|svg)(\?.*)?$/i;

/** Marqueurs explicites d'un détourage dans le nom de fichier. */
const CUTOUT_KEYWORDS = /d[eé]tour|cutout|packshot|transparent|sans[-_ ]fond/i;

export function resolveImageMode(
  src: string | null | undefined,
  requested: ProductImageMode = 'auto',
): Exclude<ProductImageMode, 'auto'> {
  if (requested === 'cover' || requested === 'contain') return requested;
  if (!src || !src.trim()) return 'contain';
  if (CUTOUT_EXTENSION.test(src)) return 'contain';
  if (CUTOUT_KEYWORDS.test(src)) return 'contain';
  return 'cover';
}

type VisualState = {
  signature: string;
  attempt: number;
  ready: string | null;
  failed: string | null;
};

interface ProductVisualProps {
  /** Ratio exact du cadre (classe Tailwind). Prioritaire sur `frameAspect`. */
  aspectClassName?: string;
  /**
   * Sources à essayer dans l'ordre : photo principale, galerie, puis
   * l'endpoint `/api/products/{id}/image` qui sait servir l'une ou l'autre.
   * Le visuel de remplacement n'apparaît que si TOUTES échouent.
   */
  sources: string[];
  alt: string;
  mode: Exclude<ProductImageMode, 'auto'>;
  sizes: string;
  eager: boolean;
  fallbackSrc: string;
  /**
   * Cadre du visuel. `preview` = 590×300, le format des aperçus de produits
   * numériques (capture d'écran de template, de logiciel, de formation) :
   * c'est le rapport des vignettes de vente de templates, et il évite de
   * rogner une maquette paysage dans un carré.
   */
  frameAspect?: 'square' | 'preview';
  children?: React.ReactNode;
}

/** Identifiant UUID (produit, boutique) — base de l'endpoint image. */
const UUID_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Liste ordonnée des visuels d'un produit.
 *
 * Un produit peut avoir une photo principale vide ou cassée alors que sa
 * galerie contient un visuel : on essaie donc la galerie, puis l'endpoint
 * `/api/products/{id}/image`, qui sert `image` et retombe sur `images[0]`.
 * Les data URLs ne sont jamais utilisées comme `src` (plusieurs Mo).
 */
export function productImageSources(product: {
  id?: unknown;
  image?: unknown;
  images?: unknown;
}): string[] {
  const sources: string[] = [];
  const push = (value: unknown) => {
    if (typeof value !== 'string') return;
    const ref = value.trim();
    if (!ref || ref.startsWith('data:') || sources.includes(ref)) return;
    sources.push(ref);
  };

  push(product.image);
  if (Array.isArray(product.images)) product.images.forEach(push);
  if (typeof product.id === 'string' && UUID_LIKE.test(product.id)) {
    push(`/api/products/${product.id}/image`);
  }
  return sources;
}

/**
 * Carré d'image : squelette discret pendant le chargement, `contain`/`cover`
 * selon le mode, visuel PosMarket si l'image est cassée.
 */
function ProductVisual({
  aspectClassName, sources, alt, mode, sizes, eager, fallbackSrc, frameAspect = 'square', children }: ProductVisualProps) {
  const candidates = useMemo(() => {
    const list: string[] = [];
    for (const raw of sources) {
      if (typeof raw !== 'string') continue;
      const ref = raw.trim();
      if (!ref || ref.startsWith('data:') || list.includes(ref)) continue;
      list.push(ref);
    }
    return list;
  }, [sources]);

  // `?v=` et compagnie changent l'URL mais pas le produit : la signature sert
  // à repartir du premier candidat quand la carte est réutilisée (pas d'effet,
  // l'état périmé est simplement ignoré au rendu).
  const signature = candidates.join('|');
  const [visual, setVisual] = useState<VisualState>({ signature: '', attempt: 0, ready: null, failed: null });
  const current = visual.signature === signature
    ? visual
    : { signature, attempt: 0, ready: null, failed: null };

  const index = Math.min(current.attempt, Math.max(candidates.length - 1, 0));
  const src = candidates[index] ?? null;
  const status: 'loading' | 'ready' | 'error' = !src
    ? 'error'
    : current.ready === src
      ? 'ready'
      : current.failed === src
        ? 'error'
        : 'loading';

  // Un aperçu de produit numérique occupe déjà tout son cadre : pas de marge
  // intérieure, sinon la capture paraît rapetissée.
  const imageClassName =
    mode === 'contain'
      ? frameAspect === 'preview'
        ? 'object-contain'
        : 'object-contain p-3'
      : 'object-cover object-center';

  const handleLoad = useCallback(() => {
    setVisual({ signature, attempt: current.attempt, ready: src, failed: current.failed });
  }, [signature, current.attempt, current.failed, src]);

  const handleError = useCallback(() => {
    // Une autre source reste disponible : on bascule dessus sans afficher le
    // visuel de remplacement (l'échec d'une URL ne condamne pas le produit).
    setVisual({
      signature,
      attempt: current.attempt < candidates.length - 1 ? current.attempt + 1 : current.attempt,
      ready: current.failed === src ? current.ready : current.ready,
      failed: src,
    });
  }, [signature, current.attempt, current.ready, current.failed, candidates.length, src]);

  return (
    <div
      className={`relative w-full overflow-hidden rounded-lg md:rounded-xl ${
        aspectClassName ?? (frameAspect === 'preview' ? 'aspect-[590/300]' : 'aspect-square')
      } ${mode === 'contain' ? 'bg-white' : 'bg-gray-50'}`}
    >
      {status === 'loading' && (
        <span
          aria-hidden="true"
          className="absolute inset-0 animate-pulse bg-gradient-to-br from-gray-100 via-gray-50 to-gray-100"
        />
      )}

      {src && status !== 'error' && (
        <Image
          src={src}
          alt={alt}
          fill
          sizes={sizes}
          className={`${imageClassName} transition-opacity duration-300 ${
            status === 'ready' ? 'opacity-100' : 'opacity-0'
          }`}
          onLoad={handleLoad}
          onError={handleError}
          loading={eager ? 'eager' : 'lazy'}
          unoptimized={needsNoOptimization(src)}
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
          <span className="absolute inset-x-0 bottom-2 flex items-center justify-center gap-1 text-[11px] text-gray-400">
            <ImageOff size={11} aria-hidden="true" />
            Visuel indisponible
          </span>
        </>
      )}

      {children}
    </div>
  );
}

interface ProductCardProps {
  product: Product;
  onAddToCart: (product: Product) => void;
  /**
   * Achat direct d'un fichier : ouvre le choix du moyen de paiement. Sans ce
   * rappel (vignette d'un rail secondaire), la carte ouvre la fiche produit.
   */
  onBuyNow?: (product: Product) => void;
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
  /**
   * Ratio du visuel, choisi par le vendeur dans l'apparence de sa boutique.
   * `undefined` = comportement historique (carré, paysage pour un fichier).
   */
  aspectClassName?: string;
  /**
   * Bouton d'ajout au panier : `always` (défaut), `hover` (apparaît au survol
   * et au focus clavier) ou `none` (l'achat se fait depuis la fiche produit).
   */
  actionVisibility?: 'always' | 'hover' | 'none';
  /** Prix d'origine barré (apparence de boutique). `true` par défaut. */
  showStrikePrice?: boolean;
  /** Note et nombre de ventes sous le titre. `true` par défaut. */
  showMeta?: boolean;

  /* ---- Visuel : ajouté à la refonte, le bloc d'informations reste inchangé ---- */
  /** Cadrage demandé (`auto` par défaut). */
  imageMode?: ProductImageMode;
  /** Visuel de secours en cas d'image cassée. */
  imageFallbackSrc?: string;
  /** Largeur d'affichage annoncée au navigateur. */
  imageSizes?: string;
  /** Première rangée visible : chargement immédiat de l'image. */
  eager?: boolean;
}

const STAR_SIZE = 9;

/** Contour de l'étoile (tracé Lucide), dans une boîte de 24 unités. */
const STAR_PATH =
  'M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z';

/**
 * Note en étoiles — **un seul SVG**, cinq tracés.
 *
 * La version précédente empilait deux rangées de cinq icônes (vides puis
 * pleines, rognées par un conteneur en pourcentage) : dix SVG, quatre
 * conteneurs et deux `overflow: hidden` par carte notée. Sur une page de deux
 * cents cartes, cela faisait deux mille icônes à peindre pour une information
 * de trois caractères. Le dégradé à deux arrêts donne exactement le même
 * remplissage partiel (jaune jusqu'au ratio, gris au-delà), en une seule
 * forme.
 */
function Stars({ rating }: { rating: number }) {
  const ratio = Math.max(0, Math.min(5, rating)) / 5;
  const gradientId = `pm-stars-${Math.round(ratio * 100)}`;
  return (
    <svg
      aria-hidden="true"
      width={STAR_SIZE * 5 + 4}
      height={STAR_SIZE}
      viewBox="0 0 130 24"
      className="shrink-0 align-middle"
      focusable="false"
    >
      <defs>
        {/* `userSpaceOnUse` : le dégradé couvre la rangée entière (130 unités),
            pas chaque étoile — sinon 4,3/5 remplirait chaque étoile à 86 %. */}
        <linearGradient id={gradientId} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="130" y2="0">
          <stop offset={ratio} stopColor="#eab308" />
          <stop offset={ratio} stopColor="#d1d5db" />
        </linearGradient>
      </defs>
      <g
        fill={`url(#${gradientId})`}
        stroke={`url(#${gradientId})`}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {[0, 1, 2, 3, 4].map((index) => (
          <path key={index} d={STAR_PATH} transform={`translate(${index * 26} 0)`} />
        ))}
      </g>
    </svg>
  );
}

const ProductCard: React.FC<ProductCardProps> = memo(
  ({
    product,
    onAddToCart,
    onBuyNow,
    onClick,
    onPrefetch,
    className = '',
    href: hrefProp,
    secondaryLine,
    priceLabel,
    actionAriaLabel,
    linkAriaLabel,
    mediaOverlay,
    aspectClassName,
    actionVisibility = 'always',
    showStrikePrice = true,
    showMeta = true,
    imageMode = 'auto',
    imageFallbackSrc = PRODUCT_IMAGE_FALLBACK,
    imageSizes = '(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 17vw',
    eager = false,
  }) => {
    const href = hrefProp ?? `/product/${generateProductSlug(product)}`;
    const imageSources = useMemo(
      () => productImageSources(product),
      [product],
    );
    /** Produit numérique : fichier, aperçu paysage 590×300, jamais recadré. */
    const digitalProduct = isDigitalProduct(product);
    const resolvedImageMode = useMemo(() => {
      // Un produit numérique s'illustre par une capture d'écran (16:9, 590×300,
      // maquette de template…). La vignette carrée recadrée en coupait les
      // bords : on montre l'aperçu entier, comme une fiche de template.
      if (isDigitalProduct(product)) return 'contain' as const;
      return resolveImageMode(imageSources[0] ?? product.image, imageMode);
    }, [imageSources, product, imageMode]);
    const hasOptions =
      (Array.isArray(product.options) && product.options.length > 0) ||
      (Array.isArray(product.variants) && product.variants.length > 0);
    const stock = Number(product.stock ?? 0);
    // Un fichier n'a pas de stock : la carte ne doit ni l'annoncer en rupture
    // ni masquer le bouton d'ajout.
    const isOutOfStock = !isDigitalProduct(product) && stock <= 0;
    const [adding, setAdding] = useState(false);
    const addingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
      return () => {
        if (addingTimerRef.current) clearTimeout(addingTimerRef.current);
      };
    }, []);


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

    /*
     * Un fichier ne s'empile pas dans un panier : le bouton de la carte est un
     * achat direct (« Acheter » s'il est payant, « Obtenir » s'il est offert).
     */
    const isFreeDigital = digitalProduct && (Number(product.price) || 0) <= 0;
    const handleDigitalBuy = useCallback(
      (e: React.MouseEvent) => {
        e.stopPropagation();
        e.preventDefault();
        if (onBuyNow) {
          onBuyNow(product);
          return;
        }
        onClick?.();
      },
      [onBuyNow, onClick, product],
    );

    /*
     * Pas de `will-change: transform` sur la carte : elle n'anime aucune
     * transformation, et la déclaration créait une couche de composition GPU
     * **par carte** — deux cents couches sur un téléphone, c'est-à-dire de la
     * mémoire vidéo prise sur le défilement. Le retour d'appui global
     * (`button:active`) et les transitions ciblées suffisent.
     */
    return (
      <div className={`group relative flex h-full flex-col ${className}`}>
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
            className={`relative block w-full cursor-pointer overflow-hidden rounded-lg bg-gray-50 md:rounded-xl ${
              digitalProduct ? 'aspect-[590/300]' : aspectClassName ?? 'aspect-square'
            }`}
            aria-label={linkAriaLabel ?? `${product.name}, ${formatPriceLabel(product.price)}`}
          >
            <ProductVisual
              sources={imageSources}
              alt={product.name}
              mode={resolvedImageMode}
              sizes={imageSizes}
              eager={eager}
              fallbackSrc={imageFallbackSrc}
              frameAspect={digitalProduct ? 'preview' : 'square'}
              {...(digitalProduct ? {} : { aspectClassName })}
            >
              {mediaOverlay}
            </ProductVisual>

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

            {showMeta && secondaryLine ? (
              <div className="mt-0.5 flex min-h-[14px] items-center gap-1 overflow-hidden">{secondaryLine}</div>
            ) : showMeta && (salesCount > 0 || rating > 0) ? (
            /* La ligne « X vendus · note » n'existe que s'il y a quelque chose
               à dire. Sans ce garde-fou, une fiche sans vente ni avis réservait
               14 px de vide sous le nom : une bande blanche en bas de chaque
               carte, très visible sur les boutiques qui n'ont encore ni l'un
               ni l'autre. */
            <div className="mt-0.5 flex min-h-[14px] items-center gap-1 overflow-hidden">
              {salesCount > 0 ? (
                <span className="truncate text-[10px] text-gray-500">
                  {formatNumber(salesCount)} vendu{salesCount > 1 ? 's' : ''}
                </span>
              ) : null}

              {salesCount > 0 && rating > 0 ? (
                <span className="mx-1 h-[9px] w-px shrink-0 bg-gray-300" />
              ) : null}

              {rating > 0 ? (
                <span className="flex shrink-0 items-center gap-1">
                  <Stars rating={rating} />
                  <span className="text-[10px] font-semibold text-gray-600">
                    {formatRating(rating)}
                  </span>
                  {reviewCount > 0 ? (
                    <span className="text-[10px] text-gray-500">({formatNumber(reviewCount)})</span>
                  ) : null}
                </span>
              ) : null}

            </div>
            ) : null}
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
                <span className="text-[10px] font-semibold text-gray-400">{pricePrefix}</span>
              ) : null}
              <span className="truncate text-[12px] font-semibold text-[#33383d] md:text-[13px]">
                {priceLabel ?? formatPriceLabel(displayPrice)}
              </span>
              {showStrikePrice && product.originalPrice && product.originalPrice > product.price && (
                <span className="text-[10px] text-gray-400 line-through">
                  {formatCurrency(product.originalPrice)}
                </span>
              )}
              {/* Un fichier ne se vend pas « au kilo » ou « à la pièce ». */}
              {product.unit && !digitalProduct ? (
                <span className="truncate text-[10px] text-gray-400">/ {product.unit}</span>
              ) : null}
            </a>
            {digitalProduct ? (
              <button
                type="button"
                onClick={handleDigitalBuy}
                aria-label={
                  isFreeDigital ? `Obtenir ${product.name}` : `Acheter ${product.name}`
                }
                className={`ml-auto flex h-[24px] shrink-0 items-center justify-center rounded-full px-2.5 text-[10px] font-semibold shadow-sm transition-all duration-200 active:scale-95 ${
                  isFreeDigital
                    ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                    : 'bg-brand text-[color:var(--store-on-accent,#fff)] hover:brightness-110'
                }`}
              >
                {isFreeDigital ? 'Obtenir' : 'Acheter'}
              </button>
            ) : null}
            {!digitalProduct && !isOutOfStock && actionVisibility !== 'none' && (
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
                className={`relative ml-auto flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border shadow-sm transition-all duration-200 ${actionVisibility === 'hover' ? 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100' : ''} active:scale-90 ${
                  adding
                    ? 'border-brand/30 bg-brand-soft text-brand'
                    : 'border-gray-100 bg-white/95 text-gray-900 hover:border-brand hover:bg-brand hover:text-[color:var(--store-on-accent)]'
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
