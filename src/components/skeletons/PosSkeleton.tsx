import { Box } from './primitives';

/**
 * Squelette de la page de vente (caisse).
 *
 * Même découpe que `POSView` : à gauche, la barre de titre (pastille, nom de la
 * boutique, recherche, bouton « Gros », compteur), la rangée de catégories puis
 * la grille de produits en 3 / 4 / 5 / 6 / 7 colonnes ; à droite, le panier de
 * 360 à 420 px — masqué sur téléphone, comme dans la vraie page, où il devient
 * une feuille qui ne s'ouvre qu'une fois le panier rempli.
 */
export default function PosSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="relative flex h-full flex-grow overflow-hidden bg-gray-50/30"
    >
      {/* Colonne produits */}
      <div className="flex flex-grow flex-col overflow-hidden">
        {/* Barre de titre */}
        <div className="flex items-center gap-3 border-b border-gray-100 bg-white px-3 py-2.5 md:px-5 md:py-3">
          <Box className="h-8 w-8 shrink-0 rounded-xl md:h-9 md:w-9" />
          <div className="hidden shrink-0 space-y-1.5 sm:block">
            <Box className="h-3.5 w-28 rounded md:h-4 md:w-32" />
            <Box className="h-2.5 w-20 rounded" />
          </div>
          <Box className="h-9 min-w-0 flex-grow rounded-xl md:h-10" />
          <Box className="h-9 w-16 shrink-0 rounded-xl md:h-10 md:w-[70px]" />
          <Box className="hidden h-9 w-16 shrink-0 rounded-xl md:block md:h-10" />
        </div>

        {/* Catégories */}
        <div className="border-b border-gray-50 bg-white px-3 py-2 md:px-5 md:py-2.5">
          <div className="flex gap-2 overflow-hidden">
            {[56, 76, 68, 88, 64, 72].map((width, index) => (
              <Box
                key={index}
                className="h-8 shrink-0 rounded-xl md:h-9"
                style={{ width }}
              />
            ))}
          </div>
        </div>

        {/* Grille produits : mêmes colonnes que la caisse */}
        <div className="flex-grow overflow-hidden px-3 py-3 pb-28 md:px-5 md:py-4 md:pb-4">
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-4 md:gap-3 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7">
            {Array.from({ length: 21 }).map((_, index) => (
              <div
                key={index}
                className="flex flex-col overflow-hidden rounded-xl border border-gray-100 bg-white p-1.5"
              >
                <Box className="aspect-square w-full rounded-lg" />
                <div className="space-y-1.5 px-0.5 pt-1.5">
                  <Box className="h-2.5 w-4/5 rounded" />
                  <Box className="h-3 w-1/2 rounded" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Panier (ordinateur) */}
      <div className="hidden h-full w-[360px] flex-shrink-0 flex-col border-l border-gray-100 bg-white shadow-[-4px_0_20px_rgba(0,0,0,0.02)] md:flex lg:w-[400px] xl:w-[420px]">
        <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-4 py-3">
          <Box className="h-4 w-24 rounded" />
          <Box className="h-6 w-6 rounded-md" />
        </div>

        <div className="flex-1 space-y-3 overflow-hidden px-4 py-3">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="flex items-center gap-3">
              <Box className="h-12 w-12 shrink-0 rounded-xl" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <Box className="h-3 w-3/4 rounded" />
                <Box className="h-2.5 w-1/3 rounded" />
              </div>
              <Box className="h-7 w-16 shrink-0 rounded-lg" />
            </div>
          ))}
        </div>

        <div className="space-y-2.5 border-t border-gray-100 px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <Box className="h-3 w-20 rounded" />
            <Box className="h-3 w-16 rounded" />
          </div>
          <div className="flex items-center justify-between gap-2">
            <Box className="h-3 w-16 rounded" />
            <Box className="h-3 w-20 rounded" />
          </div>
          <div className="flex items-center justify-between gap-2 pt-1">
            <Box className="h-4 w-16 rounded" />
            <Box className="h-5 w-24 rounded" />
          </div>
          <Box className="mt-1 h-12 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}
