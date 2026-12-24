'use client';

import { useRef, useState, type ReactNode } from 'react';

/** Gouttière entre deux cartes du carrousel (alignée sur `gap-2`). */
const GAP = 8;
/** Cartes visibles par page du carrousel : deux, la troisième dépasse. */
const CARDS_PER_PAGE = 2;

interface ProductRailProps<T> {
  items: T[];
  renderItem: (item: T, index: number) => ReactNode;
  keyOf: (item: T, index: number) => string;
  /** Colonnes à partir de `lg`. Trois colonnes en tablette dans tous les cas. */
  desktopColumns?: 4 | 5 | 6;
  /** Libellé du carrousel pour les lecteurs d'écran. */
  ariaLabel?: string;
  /** Coupe les marges négatives quand le parent gère déjà son rembourrage. */
  bleed?: boolean;
  className?: string;
  /**
   * Puces de pagination sous la rangée (défaut : true). La page boutique les
   * masque : la rangée y sert de liste continue, pas de carrousel paginé.
   */
  showDots?: boolean;
  /**
   * Nombre de cartes conservées à partir de `sm` (tablette et ordinateur).
   * Les suivantes restent dans la rangée mais sont masquées dès `sm` : c'est
   * ce qui permet d'afficher 20 produits dans le carrousel du téléphone tout
   * en gardant une seule rangée de 6 sur grand écran.
   */
  limitFromSm?: number;
  /**
   * Renvoyer une valeur non vide met la cellule en pleine largeur sur
   * téléphone. Sert aux vignettes de fichiers numériques, qui s'affichent une
   * par ligne.
   */
  fullWidthItem?: (item: T, index: number) => boolean;
}

const DESKTOP_GRID: Record<4 | 5 | 6, string> = {
  4: 'lg:grid-cols-4',
  5: 'lg:grid-cols-5',
  6: 'lg:grid-cols-6',
};

/**
 * Rangée de produits : **carrousel à accroche sur téléphone, grille au-delà**.
 *
 * Même geste que les allées de l'accueil — deux cartes par page, puces de
 * pagination sous la rangée — pour que le balayage se voie et qu'on sache
 * combien de pages restent. À partir de la tablette, c'est une grille : trois
 * colonnes, puis cinq ou six sur ordinateur selon la place disponible.
 *
 * Les cartes elles-mêmes viennent de l'appelant (`renderItem`), en général une
 * `ProductTile` : le carrousel ne connaît ni le produit ni le panier.
 */
export function ProductRail<T>({
  items,
  renderItem,
  keyOf,
  desktopColumns = 6,
  ariaLabel = 'Produits',
  bleed = true,
  className,
  showDots = true,
  limitFromSm,
  fullWidthItem,
}: ProductRailProps<T>) {
  const trackRef = useRef<HTMLUListElement>(null);
  const [pageIndex, setPageIndex] = useState(0);

  if (items.length === 0) return null;

  const pageCount = Math.ceil(items.length / CARDS_PER_PAGE);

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
    <div className={className}>
      <ul
        ref={trackRef}
        onScroll={handleScroll}
        aria-label={ariaLabel}
        className={`flex snap-x snap-mandatory scroll-pl-4 gap-2 overflow-x-auto pb-1 no-scrollbar sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-3 sm:scroll-pl-0 sm:overflow-visible sm:px-0 sm:pb-0 ${
          bleed ? '-mx-4 px-4' : ''
        } ${DESKTOP_GRID[desktopColumns]}`}
      >
        {items.map((item, index) => {
          // Au-delà de `limitFromSm`, la carte n'existe que pour le carrousel
          // du téléphone : `sm:hidden` la retire une fois la grille affichée.
          const hiddenFromSm =
            limitFromSm !== undefined && index >= limitFromSm;
          // Une carte plein écran (fichier numérique) prend toute la largeur,
          // y compris dans le carrousel : elle se parcourt au balayage.
          const fullWidth = fullWidthItem?.(item, index) ?? false;
          return (
            <li
              key={keyOf(item, index)}
              className={`${
                fullWidth
                  ? 'w-full min-w-full shrink-0 snap-start sm:w-auto sm:min-w-0'
                  : 'w-[47%] min-w-[47%] shrink-0 snap-start sm:w-auto sm:min-w-0'
              } ${hiddenFromSm ? 'sm:hidden' : ''}`}
            >
              {renderItem(item, index)}
            </li>
          );
        })}
      </ul>

      {/* Puces : uniquement là où il y a réellement un carrousel. */}
      {showDots && pageCount > 1 && (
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
  );
}

export default ProductRail;
