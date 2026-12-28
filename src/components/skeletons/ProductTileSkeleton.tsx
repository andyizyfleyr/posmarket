import { Box } from './primitives';

/**
 * Squelette d'une tuile produit — copie de la géométrie de `ProductTile`
 * (`rounded-xl border-[#efefef] bg-white p-1.5`) et de son contenu
 * (`ProductCard`) :
 *
 * - visuel carré `rounded-lg` (arrondi plus large au-delà du téléphone) ;
 * - nom sur une ligne (`text-[11px]` → `md:text-[12px]`, `leading-tight`) ;
 * - ligne de méta de 14 px (ventes · note) ;
 * - prix (`text-[12px]` → `md:text-[13px]`) et bouton rond de 22 px.
 *
 * C'est cette tuile qui sert partout où des produits s'affichent (accueil,
 * boutique, catégorie, similaires) : une seule source, donc aucun décalage
 * d'une page à l'autre.
 */
export function ProductTileSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="h-full rounded-xl border border-[#efefef] bg-white p-1.5"
    >
      <Box className="aspect-square w-full rounded-lg md:rounded-xl" />

      <div className="flex flex-grow flex-col px-[1px] pb-[1px] pt-[6px]">
        <Box className="h-[13px] w-4/5 rounded" />
        <Box className="mt-0.5 h-[14px] w-2/5 rounded" />
        <div className="mt-1.5 flex items-center justify-between gap-1">
          <Box className="h-[13px] w-1/2 rounded md:h-[14px]" />
          <Box className="h-[22px] w-[22px] shrink-0 rounded-full" />
        </div>
      </div>
    </div>
  );
}

/**
 * Rangée de tuiles avec **les mêmes colonnes que la page** :
 * carrousel à accroche de 47 % de largeur sur téléphone (comme `ProductRail`
 * et `HomeFloor`), 3 colonnes sur tablette, 6 sur ordinateur.
 */
export function ProductRailSkeleton({ cards = 6 }: { cards?: number }) {
  return (
    <ul
      aria-hidden="true"
      className="-mx-4 flex snap-x snap-mandatory scroll-pl-4 gap-2 overflow-x-auto px-4 no-scrollbar sm:mx-0 sm:grid sm:scroll-pl-0 sm:grid-cols-3 sm:gap-3 sm:overflow-visible sm:px-0 lg:grid-cols-6"
    >
      {Array.from({ length: cards }).map((_, index) => (
        <li
          key={index}
          className="w-[47%] min-w-[47%] shrink-0 snap-start sm:w-auto sm:min-w-0"
        >
          <ProductTileSkeleton />
        </li>
      ))}
    </ul>
  );
}

/** Grille de tuiles : colonnes identiques à la grille de catalogue en cours. */
export function ProductGridSkeleton({
  count = 12,
  className = 'grid grid-cols-2 gap-2 md:grid-cols-3 md:gap-3 lg:grid-cols-5 xl:grid-cols-6',
}: {
  count?: number;
  className?: string;
}) {
  return (
    <div aria-hidden="true" className={className}>
      {Array.from({ length: count }).map((_, index) => (
        <ProductTileSkeleton key={index} />
      ))}
    </div>
  );
}
