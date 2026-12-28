import { Box } from './primitives';
import { ProductGridSkeleton } from './ProductTileSkeleton';

/**
 * Squelette d'une vitrine de boutique.
 *
 * Il suit le rendu réel obtenu tâche 75/76, dans l'ordre exact :
 * en-tête de profil (couverture, logo en débord, nom, `@handle`, description,
 * lieu et membre depuis, statistiques), onglets **Produits / Avis**, barre de
 * recherche en capsule, filtres de catégories, puis la grille de tuiles
 * (2 colonnes sur téléphone, 3 sur tablette, 5 puis 6 sur ordinateur).
 *
 * Les hauteurs sont celles du gabarit « profil » par défaut : couverture
 * moyenne (80 / 96 / 128 px), logo de 48 puis 64 px remonté de 24 / 32 px.
 */
export default function StorePageSkeleton() {
  return (
    <div className="min-h-full bg-white">
      <div className="container mx-auto px-4 pb-4">
        {/* En-tête de la boutique */}
        <section aria-hidden="true" className="store-surface overflow-hidden bg-white">
          <Box className="h-20 w-full sm:h-24 md:h-32" />

          <div className="px-3 pb-3 md:px-5">
            <div className="-mt-6 md:-mt-8">
              <Box className="h-12 w-12 rounded-full ring-[3px] ring-white md:h-16 md:w-16 md:ring-4" />
            </div>

            <Box className="mt-1.5 h-[22px] w-44 rounded md:h-[26px] md:w-56" />
            <Box className="mt-1 h-3 w-20 rounded" />

            {/* Description : deux lignes de 19 px (13 px / interligne 19 px). */}
            <div className="mt-1.5 space-y-0">
              <Box className="h-[19px] w-full rounded" />
              <Box className="h-[19px] w-4/5 rounded" />
            </div>

            {/* Lieu et ancienneté : interligne de 17 px. */}
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
              <Box className="h-[17px] w-24 rounded" />
              <Box className="h-[17px] w-32 rounded" />
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
              <Box className="h-[17px] w-16 rounded" />
              <Box className="h-[17px] w-20 rounded" />
              <Box className="h-[17px] w-14 rounded" />
            </div>
          </div>
        </section>

        {/* Onglets Produits / Avis */}
        <div
          aria-hidden="true"
          className="-mx-4 mb-5 grid grid-cols-2 border-b border-gray-200 bg-white md:mx-0"
        >
          {[0, 1].map((index) => (
            <div
              key={index}
              className={`relative flex min-h-12 items-center justify-center gap-2 border-b-2 px-4 ${
                index === 0 ? 'border-[#2e3236]' : 'border-transparent'
              }`}
            >
              <Box className="h-4 w-4 rounded" />
              <Box className="h-3.5 w-16 rounded" />
            </div>
          ))}
        </div>

        {/* Recherche dans la boutique */}
        <div aria-hidden="true" className="mb-4">
          <div className="flex h-11 items-stretch overflow-hidden rounded-full border-[1.5px] border-[#e0e0e0] bg-white">
            <div className="flex min-w-0 flex-1 items-center pl-4 pr-3">
              <Box className="h-3.5 w-2/5 rounded" />
            </div>
            <Box className="my-0 w-12 shrink-0 rounded-none bg-[#e8e8e8] sm:w-28" />
          </div>
        </div>

        {/* Filtres de catégories */}
        <div aria-hidden="true" className="-mx-1 mb-3 flex gap-1.5 px-1 pb-0.5">
          {/* Largeurs alignées sur les pastilles réelles (`px-3 py-1.5 text-[12px]`). */}
          {[44, 76, 92, 68, 84].map((width, index) => (
            <Box
              key={index}
              className={`h-[30px] shrink-0 rounded-full ${index === 0 ? 'bg-[#dcdcdc]' : ''}`}
              style={{ width }}
            />
          ))}
        </div>

        {/* Catalogue */}
        <ProductGridSkeleton count={12} />
      </div>
    </div>
  );
}
