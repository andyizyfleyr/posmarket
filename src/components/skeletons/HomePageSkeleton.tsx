import { HOME_CONTAINER } from '@/components/home/home-ui';
import { HomeFloorSkeleton } from '@/components/home/HomeFloor';
import { Box } from './primitives';

/**
 * En-tête du marché en attente — même charpente que `HomeHeader` :
 * barre collante de 68 px (80 px sur ordinateur) avec logo, recherche et
 * actions ; bande de recherche pleine largeur sous la barre sur téléphone ;
 * rangée de catégories de 40 px sur ordinateur.
 */
function HomeHeaderSkeleton() {
  return (
    <header
      aria-hidden="true"
      className="sticky top-0 z-[900] border-b border-[#ececec] bg-white shadow-[0_1px_0_rgba(0,0,0,0.02)]"
    >
      <div className={HOME_CONTAINER}>
        <div className="flex h-[68px] items-center gap-3 lg:h-20 lg:gap-5">
          <Box className="h-10 w-10 shrink-0 rounded-lg lg:hidden" />
          <Box className="h-6 w-[104px] shrink-0 rounded-md lg:h-8 lg:w-[136px]" />
          <Box className="hidden h-11 min-w-0 flex-1 rounded-full lg:block" />
          <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
            <Box className="hidden h-[38px] w-[76px] rounded-lg md:block" />
            <Box className="h-9 w-[70px] rounded-lg" />
            <Box className="h-10 w-10 rounded-lg" />
          </div>
        </div>

        {/* Recherche mobile : pleine largeur, collée aux deux bords. */}
        <div className="-mx-4 pb-2 sm:-mx-6 md:-mx-8 lg:hidden">
          <div className="flex h-11 items-center border-y border-[#e2e5e9] bg-[#f7f7f7] px-4">
            <Box className="h-3.5 w-2/5 rounded" />
            <Box className="ml-auto h-11 w-14 rounded-none" />
          </div>
        </div>

        {/* Catégories (ordinateur) : rangée de 40 px. */}
        <div className="hidden h-10 items-center gap-1 lg:flex">
          <Box className="mr-1 h-8 w-[132px] shrink-0 rounded-md" />
          {Array.from({ length: 9 }).map((_, index) => (
            <Box key={index} className="h-8 w-[68px] shrink-0 rounded-md" />
          ))}
        </div>
      </div>
    </header>
  );
}

/** Boutiques partenaires : tuiles de 40 px de logo + nom et sous-titre. */
function PartnerTilesSkeleton() {
  return (
    <section aria-hidden="true" className="py-3.5 lg:py-6">
      <div className={HOME_CONTAINER}>
        <div className="mb-3 flex items-end justify-between gap-4">
          <Box className="h-[19px] w-[170px] rounded sm:h-[19px] lg:h-[23px] lg:w-[210px]" />
          <Box className="h-3 w-16 rounded" />
        </div>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-5">
          {Array.from({ length: 5 }).map((_, index) => (
            <li key={index} className="min-w-0">
              <div className="flex h-full w-full items-center gap-2.5 rounded-lg border border-[#efefef] bg-white p-2.5">
                <Box className="h-10 w-10 shrink-0 rounded-md" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <Box className="h-[13px] w-4/5 rounded" />
                  <Box className="h-[10px] w-3/5 rounded" />
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/**
 * Squelette de l'accueil du marché.
 *
 * Il reproduit, dans l'ordre, ce que l'acheteur voit à l'arrivée : l'en-tête,
 * le bandeau de tête (`HomeHero`), trois allées (`HomeFloor` : titre,
 * « Voir tout », carrousel de tuiles sur téléphone, grille de 6 au-delà) puis
 * la section des boutiques partenaires. Les hauteurs sont celles du vrai
 * rendu, donc rien ne se décale quand les données arrivent.
 */
export default function HomePageSkeleton() {
  return (
    <div className="min-h-screen bg-white">
      <HomeHeaderSkeleton />

      <div className="bg-[#f5f5f5] pb-6">
        {/* Bandeau de tête : 152 px sur téléphone, 184 px ensuite. */}
        <div className={`${HOME_CONTAINER} pt-2 pb-0.5 lg:pt-3`}>
          <Box className="-mx-4 h-[152px] border-b border-[#f6e3d8] sm:mx-0 sm:h-[184px] sm:rounded-2xl sm:border" />
        </div>

        <HomeFloorSkeleton />
        <HomeFloorSkeleton />
        <HomeFloorSkeleton />

        <PartnerTilesSkeleton />
      </div>
    </div>
  );
}
