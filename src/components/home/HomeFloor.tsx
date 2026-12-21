'use client';

import { ArrowRight } from 'lucide-react';
import { HomeProductCard } from './HomeProductCard';
import { HOME_CONTAINER, type HomeProduct } from './home-ui';

interface HomeFloorProps {
  /** Identifiant d'ancrage, sert aussi au `aria-labelledby` du titre. */
  id: string;
  title: string;
  /** Phrase d'accroche optionnelle : une seule ligne, jamais deux. */
  subtitle?: string;
  items: HomeProduct[];
  /** Nombre de cartes affichées (le reste est accessible via « Voir tout »). */
  limit?: number;
  onOpen: (product: HomeProduct) => void;
  onQuickAdd: (product: HomeProduct) => void;
  onSeeAll?: () => void;
  /** Libellé du lien de fin de rangée. */
  seeAllLabel?: string;
  /** Première rangée de la page : images chargées sans attendre le défilement. */
  eager?: boolean;
}

/**
 * Rangée de produits.
 *
 * Version sobre : un titre de 16/18 px, un lien « Voir tout » discret, une
 * seule ligne de cartes (2 colonnes en mobile, 3 en tablette, 6 en desktop).
 * Aucune décoration, aucun fond de bloc : c'est le produit qui porte la page.
 */
export function HomeFloor({
  id,
  title,
  subtitle,
  items,
  limit = 12,
  onOpen,
  onQuickAdd,
  onSeeAll,
  seeAllLabel = 'Voir tout',
  eager = false,
}: HomeFloorProps) {
  const visible = items.slice(0, limit);
  if (visible.length === 0) return null;

  return (
    <section aria-labelledby={`${id}-title`} className="py-6 md:py-8">
      <div className={HOME_CONTAINER}>
        <div className="mb-4 flex items-baseline justify-between gap-4">
          <div className="min-w-0">
            <h2
              id={`${id}-title`}
              className="text-[16px] font-semibold tracking-[-0.01em] text-ink md:text-[18px]"
            >
              {title}
            </h2>
            {subtitle && (
              <p className="mt-0.5 truncate text-[13px] text-ink/50">{subtitle}</p>
            )}
          </div>
          {onSeeAll && (
            <button
              type="button"
              onClick={onSeeAll}
              className="group inline-flex shrink-0 items-center gap-1 rounded text-[13px] font-medium text-ink-soft transition-colors hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
            >
              {seeAllLabel}
              <ArrowRight
                size={14}
                aria-hidden="true"
                className="transition-transform group-hover:translate-x-0.5"
              />
            </button>
          )}
        </div>

        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6 md:gap-4">
          {visible.map((product, index) => (
            <li key={`${product.storeId || 'store'}-${product.id}`} className="min-w-0">
              <HomeProductCard
                product={product}
                onOpen={onOpen}
                onQuickAdd={onQuickAdd}
                eager={eager && index < 6}
              />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Squelette de rangée, aligné sur la grille réelle. */
export function HomeFloorSkeleton({ id }: { id: string }) {
  return (
    <section aria-labelledby={`${id}-skeleton-title`} aria-busy="true" className="py-6 md:py-8">
      <div className={HOME_CONTAINER}>
        <div className="mb-4 h-5 w-40 animate-pulse rounded bg-ink/5" />
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6 md:gap-4">
          {Array.from({ length: 6 }).map((_, index) => (
            <li key={index} className="animate-pulse">
              <div className="aspect-square w-full rounded-xl bg-ink/5" />
              <div className="mt-2 h-3 w-4/5 rounded bg-ink/5" />
              <div className="mt-1.5 h-3 w-1/2 rounded bg-ink/5" />
              <div className="mt-2 h-4 w-2/3 rounded bg-ink/5" />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
