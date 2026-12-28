import { Box } from './primitives';
import { ProductRailSkeleton, ProductTileSkeleton } from './ProductTileSkeleton';

/**
 * Squelette d'une fiche produit.
 *
 * Deux mises en page dans un seul fichier, comme la vraie vue :
 *
 * - **téléphone** : filet de 3 px, galerie carrée pleine largeur avec pastilles,
 *   carte blanche (vendeur, titre, bloc prix, réassurance), onglets et
 *   description, rangée « Dans la même boutique », barre d'action fixe ;
 * - **ordinateur** : fil d'Ariane, galerie de 380 / 420 px avec vignettes,
 *   panneau d'achat à droite, onglets, puis 6 tuiles similaires.
 *
 * Les mesures viennent de `ProductDetailsView` : conteneur `max-w-6xl`, résine
 * de 84 px en bas pour la barre d'action sur téléphone.
 */
export default function ProductPageSkeleton() {
  return (
    <div className="mx-auto max-w-6xl bg-[#f8f9fc] px-0 pb-[calc(84px+env(safe-area-inset-bottom,0px))] lg:bg-transparent lg:px-6 lg:pb-16">
      {/* Fil d'Ariane (ordinateur) */}
      <div
        aria-hidden="true"
        className="hidden items-center gap-2 px-4 pb-6 pt-5 md:flex lg:px-0"
      >
        <Box className="h-3 w-14 rounded" />
        <Box className="h-2 w-2 rounded-full" />
        <Box className="h-3 w-20 rounded" />
        <Box className="h-2 w-2 rounded-full" />
        <Box className="h-3 w-36 rounded" />
      </div>

      {/* Filet de tête (téléphone) */}
      <div aria-hidden="true" className="h-[3px] w-full border-b border-gray-100/80 bg-white lg:hidden" />

      {/* Galerie mobile, pleine largeur */}
      <div
        aria-hidden="true"
        className="relative mb-3.5 aspect-square w-full overflow-hidden border-b border-gray-100 bg-white lg:hidden"
      >
        <Box className="h-full w-full rounded-none" />
        <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-gray-100 bg-white/85 px-2 py-1.5 shadow-sm">
          <Box className="h-1.5 w-4 rounded-full" />
          <Box className="h-1.5 w-1.5 rounded-full" />
          <Box className="h-1.5 w-1.5 rounded-full" />
        </div>
      </div>

      {/* Carte mobile : vendeur, titre, prix */}
      <div aria-hidden="true" className="border-y border-gray-100 bg-white p-4 lg:hidden">
        <div className="mb-3 flex items-center gap-2.5">
          <Box className="h-9 w-9 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Box className="h-3 w-28 rounded" />
            <Box className="h-2.5 w-20 rounded" />
          </div>
          <Box className="h-8 w-24 rounded-full" />
        </div>

        <div className="mb-2 space-y-2">
          <Box className="h-4 w-11/12 rounded" />
          <Box className="h-4 w-2/3 rounded" />
        </div>

        <div className="mb-2.5 flex items-center justify-between gap-3 rounded-xl border border-gray-100 bg-gray-50/80 p-3">
          <Box className="h-6 w-28 rounded" />
          <Box className="h-6 w-16 rounded" />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Box className="h-3.5 w-24 rounded" />
          <Box className="h-3.5 w-20 rounded" />
        </div>

        <div className="mt-3 flex items-center gap-2">
          <Box className="h-11 w-28 rounded-xl" />
          <Box className="h-11 flex-1 rounded-xl" />
        </div>
      </div>

      {/* Deux colonnes (ordinateur) */}
      <div
        aria-hidden="true"
        className="hidden gap-8 lg:grid lg:grid-cols-[380px_1fr] xl:grid-cols-[420px_1fr]"
      >
        <div className="space-y-2.5">
          <Box className="aspect-square w-full rounded-2xl" />
          <div className="grid grid-cols-4 gap-2.5">
            {Array.from({ length: 4 }).map((_, index) => (
              <Box key={index} className="aspect-square w-full rounded-xl" />
            ))}
          </div>
        </div>

        <div className="space-y-4 rounded-2xl border border-gray-200/80 bg-white p-5 xl:p-6">
          <div className="flex items-center gap-2.5">
            <Box className="h-9 w-9 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <Box className="h-3 w-32 rounded" />
              <Box className="h-2.5 w-24 rounded" />
            </div>
          </div>

          <div className="space-y-2">
            <Box className="h-6 w-4/5 rounded" />
            <Box className="h-6 w-1/2 rounded" />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-gray-200/70 bg-gray-50/90 p-3.5">
            <Box className="h-7 w-32 rounded" />
            <Box className="h-7 w-20 rounded" />
          </div>

          <div className="flex items-center gap-2">
            <Box className="h-11 w-32 rounded-xl" />
            <Box className="h-11 flex-1 rounded-xl" />
            <Box className="h-11 w-11 rounded-xl" />
          </div>

          <div className="grid grid-cols-3 gap-2">
            {Array.from({ length: 3 }).map((_, index) => (
              <Box key={index} className="h-9 rounded-lg" />
            ))}
          </div>
        </div>
      </div>

      {/* Onglets + description */}
      <div
        aria-hidden="true"
        className="mt-4 border-y border-gray-100 bg-white lg:mt-8 lg:overflow-hidden lg:rounded-2xl lg:border"
      >
        <div className="grid grid-cols-3 border-b border-gray-100 px-2">
          {[0, 1, 2].map((index) => (
            <div
              key={index}
              className={`relative flex min-h-11 items-center justify-center px-2 ${
                index === 0 ? 'bg-gray-50/80' : ''
              }`}
            >
              <Box className="h-3 w-20 rounded" />
            </div>
          ))}
        </div>
        <div className="space-y-2.5 p-4">
          <Box className="h-3.5 w-36 rounded" />
          <Box className="h-3 w-full rounded" />
          <Box className="h-3 w-11/12 rounded" />
          <Box className="h-3 w-3/4 rounded" />
          <Box className="mt-3 h-3.5 w-28 rounded" />
          <Box className="h-3 w-2/3 rounded" />
        </div>
      </div>

      {/* Dans la même boutique */}
      <div className="mt-3.5 px-4 lg:mt-14 lg:px-0">
        <div className="mb-4 flex items-center gap-2.5 px-1 lg:mb-6">
          <Box className="hidden h-5 w-1 rounded-full md:block" />
          <Box className="h-3 w-40 rounded md:h-3.5 md:w-56" />
        </div>
        <ProductRailSkeleton cards={6} />
      </div>

      {/* Barre d'action fixe (téléphone) */}
      <div
        aria-hidden="true"
        className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-3 border-t border-gray-100 bg-white px-4 pb-[calc(12px+env(safe-area-inset-bottom,0px))] pt-3 lg:hidden"
      >
        <div className="min-w-0 flex-1 space-y-1.5">
          <Box className="h-2.5 w-16 rounded" />
          <Box className="h-4 w-24 rounded" />
        </div>
        <Box className="h-12 w-40 shrink-0 rounded-xl" />
      </div>
    </div>
  );
}

/** Exporté pour les pages qui alignent des tuiles dans une grille 2/3/6. */
export { ProductTileSkeleton };
