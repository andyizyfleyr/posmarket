import { Box } from './primitives';

/**
 * Squelette du tableau de bord.
 *
 * Il reprend la charpente de `DashboardView` : zone défilante grise, conteneur
 * de 1 250 px, en-tête « Vue d'ensemble » avec le bouton de période, quatre
 * cartes d'indicateurs (2 colonnes sur téléphone, 4 sur grand écran), la carte
 * du graphique des ventes (52 puis 60 px de haut) et les panneaux de listes.
 *
 * Auparavant, ce squelette dessinait des cartes de 6xl de large sans en-tête :
 * la page sautait au moment où les vrais chiffres arrivaient.
 */
export default function DashboardSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="min-h-0 flex-grow overflow-y-auto bg-gray-50/50 px-1 py-3 sm:px-6 sm:py-5 lg:px-8"
    >
      <div className="mx-auto w-full max-w-[1250px] pb-16">
        <main className="space-y-5">
          {/* Indicateurs clés */}
          <section>
            <div className="mb-3 flex items-center justify-between gap-3 px-3 sm:px-0">
              <Box className="h-5 w-36 rounded sm:h-6 sm:w-44" />
              <Box className="h-9 w-[92px] rounded-lg sm:h-10 sm:w-28" />
            </div>

            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
              {Array.from({ length: 4 }).map((_, index) => (
                <article
                  key={index}
                  className="min-w-0 rounded-xl border border-[#e4e6eb] bg-white p-3 shadow-sm sm:p-5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Box className="h-3 w-20 rounded sm:h-3.5 sm:w-24" />
                    <Box className="h-7 w-7 shrink-0 rounded-lg" />
                  </div>
                  <Box className="mt-2 h-5 w-24 rounded sm:mt-4 sm:h-6 sm:w-28" />
                  <Box className="mt-1 h-3 w-16 rounded" />
                </article>
              ))}
            </div>
          </section>

          {/* Graphique des ventes */}
          <section className="rounded-2xl border border-[#e4e6eb] bg-white p-3 shadow-sm sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1.5">
                <Box className="h-4 w-36 rounded" />
                <Box className="h-3 w-48 rounded" />
              </div>
              <Box className="h-8 w-24 rounded-lg" />
            </div>

            <div className="mt-6 flex gap-2 sm:gap-5">
              <div className="flex h-52 w-6 shrink-0 flex-col justify-between pb-[20px] pt-[10px] sm:h-60 sm:w-9">
                {Array.from({ length: 5 }).map((_, index) => (
                  <Box key={index} className="h-2.5 w-full rounded" />
                ))}
              </div>
              <Box className="h-52 min-w-0 flex-1 rounded-xl sm:h-60" />
            </div>
          </section>

          {/* Deux panneaux de listes */}
          <div className="grid gap-5 lg:grid-cols-2">
            {Array.from({ length: 2 }).map((_, panel) => (
              <section
                key={panel}
                className="rounded-2xl border border-[#e4e6eb] bg-white p-3 shadow-sm sm:p-5"
              >
                <div className="flex items-center justify-between gap-3">
                  <Box className="h-4 w-36 rounded" />
                  <Box className="h-8 w-20 rounded-lg" />
                </div>
                <ul className="mt-3 space-y-2">
                  {Array.from({ length: 4 }).map((_, row) => (
                    <li
                      key={row}
                      className="flex items-center gap-3 rounded-lg bg-[#f8f7f5] px-3 py-2"
                    >
                      <Box className="h-9 w-9 shrink-0 rounded-lg" />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <Box className="h-3 w-2/5 rounded" />
                        <Box className="h-2.5 w-1/4 rounded" />
                      </div>
                      <Box className="h-3.5 w-16 shrink-0 rounded" />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </main>
      </div>
    </div>
  );
}
