import { Box } from './primitives';
import { ProductGridSkeleton } from './ProductTileSkeleton';

/**
 * Squelette d'une page de catégorie.
 *
 * La page catégorie réutilise la place de marché sans son en-tête : le titre de
 * section (« Catégorie ») et la grille 2 / 3 / 6 sont exactement ceux du
 * catalogue filtré (`StorefrontView`, mode catégorie).
 */
export default function CategoryPageSkeleton() {
  return (
    <div className="container mx-auto px-4 py-4 md:py-8">
      <div aria-hidden="true" className="mb-6 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Box className="h-5 w-5 rounded" />
          <Box className="h-[22px] w-40 rounded md:h-6 md:w-52" />
        </div>
        <Box className="h-3.5 w-20 rounded" />
      </div>

      <ProductGridSkeleton
        count={18}
        className="grid grid-cols-2 gap-2 md:grid-cols-3 md:gap-3 lg:grid-cols-6"
      />
    </div>
  );
}
