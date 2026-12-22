'use client';

import { useRef, useState } from 'react';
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
  /** Nombre de cartes affichées (le reste est accessible via « Voir tout »). */
  limit?: number;
  onSeeAll?: () => void;
  onOpen: (product: HomeProduct) => void;
  onQuickAdd: (product: HomeProduct) => void;
  /** Les images de la première rangée sont chargées sans attendre. */
  eager?: boolean;
}

/** Gouttière entre deux cartes du carrousel mobile (alignée sur `gap-2`). */
const GAP = 8;
/** Cartes visibles par page du carrousel (deux, la troisième dépasse légèrement). */
const CARDS_PER_PAGE = 2;

/**
 * Une « allée » de produits : titre, lien « Voir tout > » à droite, puis les
 * cartes.
 *
 * Sur téléphone, les cartes défilent dans un carrousel à accroche (`snap`),
 * avec des puces de pagination sous la rangée : le balayage se voit, et l'on
 * sait combien de pages restent. À partir de la tablette, c'est une grille —
 * 3 colonnes, puis 6 sur ordinateur.
 */
export function HomeFloor({
  id,
  title,
  items,
  limit = 6,
  onSeeAll,
  onOpen,
  onQuickAdd,
  eager = false,
}: HomeFloorProps) {
  const trackRef = useRef<HTMLUListElement>(null);
  const [pageIndex, setPageIndex] = useState(0);

  if (items.length === 0) return null;
  const visible = items.slice(0, limit);
  const pageCount = Math.ceil(visible.length / CARDS_PER_PAGE);

  const step = () => {
    const card = trackRef.current?.firstElementChild as HTMLElement | null;
    return card ? card.offsetWidth + GAP : 0;
  };

  const scrollToPage = (page: number) => {
    const track = trackRef.current;
    if (!track) return;
    track.scrollTo({ left: page * step() * CARDS_PER_PAGE, behavior: 'smooth' });
  };

  const handleScroll = () => {
    const track = trackRef.current;
    if (!track) return;
    const unit = step();
    if (unit <= 0) return;
    const page = Math.round(track.scrollLeft / (unit * CARDS_PER_PAGE));
    setPageIndex(Math.max(0, Math.min(pageCount - 1, page)));
  };

  return (
    <section
      aria-labelledby={title ? `${id}-title` : undefined}
      aria-label={title ? undefined : 'Produits'}
      className={title ? 'py-4 lg:py-6' : 'py-2.5 lg:py-3.5'}
    >
      <div className={HOME_CONTAINER}>
        {title && (
        <div className="mb-2.5 flex items-end justify-between gap-3 lg:mb-3">
          <h2
            id={`${id}-title`}
            className="line-clamp-2 text-[18px] font-bold leading-tight text-[#222222] lg:line-clamp-1 lg:text-[28px]"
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

        <ul
          ref={trackRef}
          onScroll={handleScroll}
          className="-mx-4 flex snap-x snap-mandatory scroll-pl-4 gap-2 overflow-x-auto px-4 pb-1 no-scrollbar sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-3 sm:scroll-pl-0 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-6"
        >
          {visible.map((product, index) => (
            <li
              key={`${product.storeId}-${product.id}`}
              className="w-[47%] min-w-[47%] shrink-0 snap-start sm:w-auto sm:min-w-0"
            >
              <HomeProductCard
                product={product}
                onOpen={onOpen}
                onQuickAdd={onQuickAdd}
                eager={eager && index < 3}
              />
            </li>
          ))}
        </ul>

        {/* Puces du carrousel : uniquement là où il y a un carrousel. */}
        {pageCount > 1 && (
          <div className="mt-2.5 flex items-center justify-center gap-1.5 sm:hidden">
            {Array.from({ length: pageCount }).map((_, page) => (
              <button
                key={page}
                type="button"
                onClick={() => scrollToPage(page)}
                aria-label={`Aller à la page ${page + 1} sur ${pageCount}`}
                aria-current={page === pageIndex}
                className={`h-1.5 rounded-full transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000] ${
                  page === pageIndex ? 'w-5 bg-[#d64000]' : 'w-1.5 bg-[#c9c9c9] hover:bg-[#b0b0b0]'
                }`}
              />
            ))}
          </div>
        )}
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
