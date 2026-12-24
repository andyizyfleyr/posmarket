'use client';

import { ChevronRight } from 'lucide-react';
import { HomeProductCard } from './HomeProductCard';
import { HOME_CONTAINER, type HomeProduct } from './home-ui';

interface HomeFloorProps {
  /** Identifiant d'ancrage, sert aussi au `aria-labelledby` du titre. */
  id: string;
  /**
   * Titre de l'allée. Facultatif : les allées de catégorie de l'accueil
   * n'en portent pas — la rangée parle d'elle-même.
   */
  title?: string;
  items: HomeProduct[];
  /**
   * Nombre de cartes de la grille à partir de la tablette. Sur téléphone, le
   * carrousel montre tout ce que `items` contient (voir MarketplaceHome).
   */
  desktopLimit?: number;
  onSeeAll?: () => void;
  onOpen: (product: HomeProduct) => void;
  onQuickAdd: (product: HomeProduct) => void;
  /** Achat direct d'un fichier : ouvre le choix du moyen de paiement. */
  onBuyNow?: (product: HomeProduct) => void;
  /** Les images de la première rangée sont chargées sans attendre. */
  eager?: boolean;
}

/**
 * Une « allée » de produits : titre, lien « Voir tout > » à droite, puis les
 * cartes.
 *
 * Sur téléphone, **toutes** les cartes reçues défilent dans un carrousel à
 * accroche (`snap`), sans puces : la rangée se termine net, rien ne s'intercale
 * entre deux sections. À partir de la tablette, c'est une grille — 3 colonnes,
 * puis 6 sur ordinateur — qui ne garde que les `desktopLimit` premières cartes :
 * une grille de vingt tuiles ferait quatre écrans de haut.
 */
export function HomeFloor({
  id,
  title,
  items,
  desktopLimit = 6,
  onSeeAll,
  onOpen,
  onQuickAdd,
  onBuyNow,
  eager = false,
}: HomeFloorProps) {
  if (items.length === 0) return null;

  return (
    <section
      aria-labelledby={title ? `${id}-title` : undefined}
      aria-label={title ? undefined : 'Produits'}
      className={title ? 'py-3.5 lg:py-6' : 'py-2.5 lg:py-3.5'}
    >
      <div className={HOME_CONTAINER}>
        {title && (
        <div className="mb-2.5 flex items-end justify-between gap-3 lg:mb-3">
          <h2
            id={`${id}-title`}
            className="line-clamp-2 text-[15px] font-semibold leading-tight tracking-[-0.01em] text-[#222222] sm:text-[16px] lg:line-clamp-1 lg:text-[19px]"
          >
            {title}
          </h2>

          {onSeeAll && (
            <button
              type="button"
              onClick={onSeeAll}
              aria-label={`Voir tout : ${title}`}
              className="-my-2 flex h-10 shrink-0 items-center gap-0.5 rounded px-2 text-[12px] font-medium text-[#666666] transition-colors hover:text-[#d64000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000] lg:text-[14px]"
            >
              Voir tout
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          )}
        </div>
        )}

        <ul className="-mx-4 flex snap-x snap-mandatory scroll-pl-4 gap-2 overflow-x-auto px-4 no-scrollbar sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-3 sm:scroll-pl-0 sm:overflow-visible sm:px-0 lg:grid-cols-6">
          {items.map((product, index) => (
            <li
              key={`${product.storeId}-${product.id}`}
              className={`w-[47%] min-w-[47%] shrink-0 snap-start sm:w-auto sm:min-w-0${
                index >= desktopLimit ? ' sm:hidden' : ''
              }`}
            >
              <HomeProductCard
                product={product}
                onOpen={onOpen}
                onQuickAdd={onQuickAdd}
                onBuyNow={onBuyNow ? () => onBuyNow(product) : undefined}
                eager={eager && index < 3}
              />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Squelette d'allée : mêmes dimensions, aucune secousse au chargement. */
export function HomeFloorSkeleton({ cards = 6 }: { cards?: number }) {
  return (
    <section aria-hidden="true" className="py-4 lg:py-6">
      <div className={HOME_CONTAINER}>
        <div className="mb-2.5 h-4 w-32 animate-pulse rounded bg-[#e9e9e9] lg:h-5 lg:w-48" />
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-6">
          {Array.from({ length: cards }).map((_, index) => (
            <li key={index} className="overflow-hidden rounded-lg border border-[#efefef] bg-white">
              <div className="aspect-square w-full animate-pulse bg-[#f0f0f0]" />
              <div className="space-y-2 p-2.5">
                <div className="h-3 w-4/5 animate-pulse rounded bg-[#f0f0f0]" />
                <div className="h-3 w-2/5 animate-pulse rounded bg-[#f0f0f0]" />
                <div className="h-4 w-3/5 animate-pulse rounded bg-[#f0f0f0]" />
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
