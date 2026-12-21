'use client';

import { ChevronRight } from 'lucide-react';
import { HomeProductCard } from './HomeProductCard';
import { HOME_CONTAINER, type HomeProduct } from './home-ui';

interface HomeFloorProps {
  /** Identifiant d'ancrage, sert aussi au `aria-labelledby` du titre. */
  id: string;
  title: string;
  subtitle?: string;
  accent?: string;
  items: HomeProduct[];
  /** Nombre de cartes affichées (le reste est accessible via « Voir tout »). */
  limit?: number;
  onSeeAll?: () => void;
  onOpen: (product: HomeProduct) => void;
  onQuickAdd: (product: HomeProduct) => void;
  /** Les images de la première rangée sont chargées sans attendre. */
  eager?: boolean;
}

/**
 * Une « allée » de produits : titre, sous-titre, lien « Voir tout > » à droite,
 * puis une grille responsive — qui devient une rangée à défilement horizontal
 * sur mobile, avec accroche (`snap`) pour que le geste reste net.
 */
export function HomeFloor({
  id,
  title,
  subtitle,
  accent,
  items,
  limit = 6,
  onSeeAll,
  onOpen,
  onQuickAdd,
  eager = false,
}: HomeFloorProps) {
  if (items.length === 0) return null;
  const visible = items.slice(0, limit);

  return (
    <section aria-labelledby={`${id}-title`} className="py-4 lg:py-6">
      <div className={HOME_CONTAINER}>
        <div className="mb-3 flex items-end justify-between gap-4">
          <div className="min-w-0">
            <h2
              id={`${id}-title`}
              className="flex items-center gap-2 text-[20px] font-bold leading-tight text-[#222222] lg:text-[28px]"
            >
              {accent && (
                <span aria-hidden="true" className="text-[18px] lg:text-[22px]">
                  {accent}
                </span>
              )}
              <span className="truncate">{title}</span>
            </h2>
            {subtitle && (
              <p className="mt-1 line-clamp-1 text-[12px] text-[#767676] lg:text-[14px]">{subtitle}</p>
            )}
          </div>

          {onSeeAll && (
            <button
              type="button"
              onClick={onSeeAll}
              className="flex shrink-0 items-center gap-0.5 rounded px-1 py-1 text-[12px] font-medium text-[#666666] transition-colors hover:text-[#d64000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000] lg:text-[14px]"
            >
              Voir tout
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          )}
        </div>

        <ul className="-mx-4 flex snap-x snap-mandatory gap-2 overflow-x-auto px-4 pb-1 no-scrollbar sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-3 sm:overflow-visible sm:px-0 lg:grid-cols-6">
          {visible.map((product, index) => (
            <li key={`${product.storeId}-${product.id}`} className="w-[46%] min-w-[46%] snap-start sm:w-auto sm:min-w-0">
              <HomeProductCard
                product={product}
                onOpen={onOpen}
                onQuickAdd={onQuickAdd}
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
        <div className="mb-3 h-6 w-48 animate-pulse rounded bg-[#e9e9e9] lg:h-7 lg:w-64" />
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
