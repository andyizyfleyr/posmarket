import { Box } from './primitives';

/**
 * Squelettes de l'espace vendeur.
 *
 * Chaque écran de gestion a sa propre charpente : un en-tête de page (sur-titre,
 * titre, sous-titre, actions), puis un panneau blanc arrondi qui porte les
 * filtres et la liste. Les squelettes ci-dessous reprennent ces mesures
 * (conteneur de 1 440 px, fond `#f8f7f4`, cartes `rounded-2xl` sur téléphone et
 * `rounded-3xl` au-delà) pour que rien ne se décale à l'arrivée des données.
 */

/** En-tête de page vendeur : sur-titre, titre, sous-titre, boutons à droite. */
function VendorPageHeader({ actions = 2 }: { actions?: number }) {
  return (
    <header className="flex flex-col gap-3 px-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between sm:gap-4 sm:px-0">
      <div className="space-y-2">
        <Box className="h-3 w-40 rounded" />
        <Box className="h-6 w-40 rounded sm:h-8 sm:w-52" />
        <Box className="mt-1.5 h-3.5 w-64 rounded sm:w-80" />
      </div>
      <div className="flex flex-wrap gap-2">
        {Array.from({ length: actions }).map((_, index) => (
          <Box key={index} className="h-11 w-36 rounded-xl" />
        ))}
      </div>
    </header>
  );
}

/**
 * Commandes : en-tête, panneau avec recherche, filtres, barre de sélection puis
 * les lignes — carte empilée sur téléphone, ligne de tableau au-delà.
 */
export function OrdersSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="flex min-h-0 flex-grow flex-col overflow-y-auto bg-[#f8f7f4] px-0 py-0 sm:p-6 xl:p-8">
      <div className="mx-auto w-full max-w-[1440px] space-y-3 pb-20 sm:space-y-5">
        <div className="hidden sm:block">
          <VendorPageHeader />
        </div>

        <section className="overflow-hidden bg-[#f8f7f4] sm:rounded-3xl sm:border sm:border-stone-200/80 sm:bg-white sm:shadow-[0_8px_28px_rgba(41,37,36,0.04)]">
          <div className="space-y-2 border-0 bg-[#f8f7f4] px-3 pb-1 pt-3 sm:space-y-4 sm:border-b sm:border-stone-100 sm:bg-white sm:p-6">
            <div className="hidden flex-wrap items-center justify-between gap-3 sm:flex">
              <div className="space-y-1.5">
                <Box className="h-4 w-32 rounded" />
                <Box className="h-3 w-48 rounded" />
              </div>
              <Box className="h-6 w-24 rounded-full" />
            </div>

            <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
              <Box className="h-11 min-w-0 flex-1 rounded-full sm:rounded-xl" />
              <Box className="h-11 w-full rounded-xl sm:w-40 lg:w-40" />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Box className="h-9 w-24 rounded-full sm:h-10 sm:w-28 sm:rounded-xl" />
            </div>

            <div className="grid grid-cols-4 gap-1 rounded-full bg-white p-1 sm:flex sm:gap-2 sm:rounded-none sm:bg-transparent sm:p-0 sm:pb-1">
              {Array.from({ length: 4 }).map((_, index) => (
                <Box
                  key={index}
                  className="h-9 min-w-0 rounded-full sm:h-10 sm:w-24 sm:rounded-xl"
                />
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#f8f7f4] px-4 py-2 sm:gap-3 sm:border-b sm:border-stone-100 sm:bg-white sm:px-6 sm:py-3">
            <Box className="h-4 w-56 rounded" />
          </div>

          <div className="space-y-2 bg-[#f8f7f4] px-3 pb-3 sm:space-y-0 sm:divide-y sm:divide-stone-100 sm:bg-white sm:px-0 sm:pb-0">
            {Array.from({ length: rows }).map((_, index) => (
              <div
                key={index}
                className="rounded-2xl bg-white px-3 py-3 sm:flex sm:items-center sm:gap-4 sm:rounded-none sm:px-6 sm:py-4"
              >
                {/* Téléphone : carte empilée */}
                <div className="flex items-start justify-between gap-2 pl-7 sm:hidden">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <Box className="h-[13px] w-4/5 rounded" />
                    <Box className="h-[11px] w-3/5 rounded" />
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    <Box className="h-[13px] w-16 rounded" />
                    <Box className="h-[11px] w-14 rounded" />
                  </div>
                </div>
                <Box className="mt-2.5 h-9 w-full rounded-lg sm:hidden" />

                {/* Ordinateur : ligne alignée */}
                <div className="hidden w-full items-center gap-4 sm:flex">
                  <Box className="h-4 w-4 shrink-0 rounded" />
                  <Box className="h-12 w-12 shrink-0 rounded-xl" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <Box className="h-3.5 w-1/3 rounded" />
                    <Box className="h-3 w-1/4 rounded" />
                  </div>
                  <div className="flex w-[310px] shrink-0 items-center justify-end gap-3 lg:w-[360px]">
                    <div className="flex flex-1 flex-col items-end gap-2">
                      <Box className="h-3.5 w-20 rounded" />
                      <Box className="h-3 w-14 rounded" />
                    </div>
                    <Box className="h-6 w-24 rounded-full" />
                    <Box className="h-4 w-4 shrink-0 rounded" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

/**
 * Clients : en-tête, panneau avec compteur, recherche, segments et tri, puis
 * les lignes (case à cocher, pastille d'initiales, nom, téléphone, colonnes de
 * droite).
 */
export function CustomersSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="flex min-h-0 flex-grow flex-col overflow-y-auto bg-[#f8f7f4] px-0 py-3 sm:p-6 xl:p-8">
      <div className="mx-auto w-full max-w-[1440px] space-y-3 pb-20 sm:space-y-5">
        <VendorPageHeader />

        <section className="overflow-hidden rounded-2xl border border-stone-200/80 bg-white shadow-[0_8px_28px_rgba(41,37,36,0.04)] sm:rounded-3xl">
          <div className="space-y-3 border-b border-stone-100 p-3 sm:space-y-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1.5">
                <Box className="h-4 w-28 rounded" />
                <Box className="h-3 w-64 rounded" />
              </div>
              <Box className="h-6 w-20 rounded-full" />
            </div>

            <Box className="h-11 w-full rounded-xl" />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex gap-2 overflow-x-auto">
                {[76, 88, 72, 92].map((width, index) => (
                  <Box
                    key={index}
                    className="h-10 shrink-0 rounded-xl"
                    style={{ width }}
                  />
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Box className="h-3 w-32 rounded" />
                <Box className="h-9 w-20 rounded-lg" />
                <Box className="h-9 w-20 rounded-lg" />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 px-4 py-3 sm:px-6">
            <Box className="h-4 w-52 rounded" />
          </div>

          <div className="divide-y divide-stone-100">
            {Array.from({ length: rows }).map((_, index) => (
              <div
                key={index}
                className="flex items-start gap-3 px-3 py-3 sm:items-center sm:gap-4 sm:px-6 sm:py-4"
              >
                <Box className="mt-1 h-4 w-4 shrink-0 rounded sm:mt-0" />
                <Box className="hidden h-11 w-11 shrink-0 rounded-xl sm:block" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <Box className="h-3.5 w-2/5 rounded" />
                  <Box className="h-3 w-1/3 rounded" />
                  <div className="flex gap-3 pt-1 sm:hidden">
                    <Box className="h-3 w-16 rounded" />
                    <Box className="h-3 w-24 rounded" />
                  </div>
                </div>
                <div className="hidden w-24 shrink-0 space-y-1.5 sm:block">
                  <Box className="h-2.5 w-20 rounded" />
                  <Box className="h-3.5 w-8 rounded" />
                </div>
                <div className="hidden w-32 shrink-0 items-end space-y-1.5 sm:flex sm:flex-col">
                  <Box className="h-2.5 w-24 rounded" />
                  <Box className="h-3.5 w-20 rounded" />
                </div>
                <div className="hidden shrink-0 gap-1 sm:flex">
                  <Box className="h-9 w-9 rounded-lg" />
                  <Box className="h-9 w-9 rounded-lg" />
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

/**
 * Inventaire : en-tête (titre et boutons d'ajout), panneau avec titre, outils,
 * recherche et filtres, barre de sélection, puis la grille de cartes produit
 * (2 / 3 / 4 / 5 colonnes).
 */
export function InventorySkeleton({ cards = 10 }: { cards?: number }) {
  return (
    <div className="relative flex min-h-0 flex-grow flex-col overflow-y-auto bg-[#f8f7f4] px-0 py-3 sm:p-6 xl:p-8">
      <div className="mx-auto w-full max-w-[1440px] space-y-3 pb-24 sm:space-y-5">
        <header className="flex flex-col gap-3 px-3 sm:gap-5 sm:px-0 xl:flex-row xl:items-end xl:justify-between">
          <div className="space-y-2">
            <Box className="h-3 w-44 rounded" />
            <Box className="h-6 w-36 rounded sm:h-8 sm:w-48" />
            <Box className="mt-1.5 h-3.5 w-64 rounded sm:w-80" />
          </div>
          <div className="flex flex-wrap gap-2">
            <Box className="h-11 w-40 rounded-xl" />
            <Box className="h-11 w-40 rounded-xl bg-[#d9d9d9]" />
          </div>
        </header>

        <section className="rounded-2xl border border-stone-200/80 bg-white shadow-[0_8px_28px_rgba(41,37,36,0.04)] sm:rounded-3xl">
          <div className="flex flex-col gap-3 border-b border-stone-100 p-3 sm:gap-4 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1.5">
                <Box className="h-4 w-44 rounded" />
                <Box className="h-3 w-56 rounded" />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[96, 88, 88, 96, 92].map((width, index) => (
                  <Box key={index} className="h-9 rounded-lg" style={{ width }} />
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
              <Box className="h-11 min-w-0 flex-1 rounded-xl" />
              <div className="flex flex-wrap items-center gap-2">
                <Box className="h-11 w-40 rounded-xl" />
                <Box className="h-11 w-36 rounded-xl" />
                <Box className="h-11 w-[74px] rounded-xl" />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 border-b border-stone-100 px-4 py-3 sm:px-6">
            <Box className="h-4 w-52 rounded" />
            <Box className="h-3 w-16 rounded" />
          </div>

          <div className="grid grid-cols-2 gap-2 p-2 sm:grid-cols-3 sm:gap-3 sm:p-6 lg:grid-cols-4 xl:grid-cols-5">
            {Array.from({ length: cards }).map((_, index) => (
              <article
                key={index}
                className="flex min-w-0 flex-col rounded-2xl border border-stone-200 p-3"
              >
                <div className="relative mb-3 aspect-square w-full">
                  <Box className="absolute left-1 top-1 h-6 w-6 rounded-md" />
                  <Box className="h-full w-full rounded-xl" />
                </div>
                <Box className="h-3 w-4/5 rounded sm:h-3.5" />
                <Box className="mt-1 h-3 w-2/5 rounded" />
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Box className="h-[18px] w-20 rounded-md" />
                  <Box className="h-3 w-12 rounded" />
                </div>
                <div className="mt-3 space-y-1.5 sm:mt-4">
                  <Box className="h-3.5 w-20 rounded" />
                  <Box className="h-3 w-16 rounded" />
                </div>
              </article>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

/**
 * Squelette neutre d'une page de l'espace vendeur sans `loading.tsx` dédié
 * (réglages, abonnement, création de boutique).
 *
 * Avant, ces pages recevaient le tableau de bord : quatre cartes de
 * statistiques fantômes apparaissaient avant un formulaire. Ici, seule la
 * charpente commune est dessinée — un en-tête, une barre d'onglets et un
 * panneau de sections.
 */
export function AppPageSkeleton() {
  return (
    <div className="flex min-h-0 flex-grow flex-col overflow-y-auto bg-[#f8f7f4] px-0 py-3 sm:p-6 xl:p-8">
      <div className="mx-auto w-full max-w-[1100px] space-y-3 pb-20 sm:space-y-5">
        <VendorPageHeader actions={1} />

        <div className="flex gap-1 overflow-x-auto rounded-xl border border-stone-200/80 bg-white p-1">
          {[92, 84, 108, 76].map((width, index) => (
            <Box
              key={index}
              className={`h-9 shrink-0 rounded-lg ${index === 0 ? 'bg-[#e4e4e4]' : ''}`}
              style={{ width }}
            />
          ))}
        </div>

        <section className="rounded-2xl border border-stone-200/80 bg-white p-3 shadow-[0_8px_28px_rgba(41,37,36,0.04)] sm:rounded-3xl sm:p-6">
          <div className="space-y-1.5 border-b border-stone-100 pb-4">
            <Box className="h-4 w-40 rounded" />
            <Box className="h-3 w-72 rounded" />
          </div>
          <div className="mt-4 space-y-4">
            {[0, 1, 2, 3].map((index) => (
              <div key={index} className="flex items-center justify-between gap-4">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <Box className="h-3.5 w-2/5 rounded" />
                  <Box className="h-3 w-3/5 rounded" />
                </div>
                <Box className="h-9 w-20 shrink-0 rounded-lg" />
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
