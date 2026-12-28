'use client';

import { useMemo, useState } from 'react';
import { ArrowLeft, BadgeCheck, Search, Store } from 'lucide-react';
import type { StoreData } from '@/types';
import { HOME_CONTAINER } from './home-ui';

interface AllStoresPageProps {
  stores: StoreData[];
  /** Vrai tant que les boutiques ne sont pas arrivées (squelettes). */
  loading?: boolean;
  onOpenStore: (slug: string) => void;
  onBack: () => void;
}

interface StoreEntry {
  id: string;
  slug: string;
  name: string;
  logo: string;
  /** Produits publiés dans la boutique. */
  count: number;
  verified: boolean;
  /** Ville ou adresse déclarée, pour distinguer deux boutiques homonymes. */
  place: string;
  rating: number;
  reviewCount: number;
  /** Texte de recherche pré-calculé (nom, description, adresse). */
  search: string;
}

/** Même clé d'identité que l'accueil : nom sans casse ni accents. */
function storeKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Répertoire de toutes les boutiques, dans le design des « Boutiques
 * partenaires » de l'accueil : même carte compacte (logo, nom, badge vérifié,
 * nombre de produits), mais en grille complète, avec une recherche par nom.
 *
 * L'accueil n'en montre que dix ; cette page donne accès à l'ensemble du
 * réseau, y compris les boutiques qui n'ont pas encore publié de produit.
 */
export function AllStoresPage({ stores, loading = false, onOpenStore, onBack }: AllStoresPageProps) {
  const [term, setTerm] = useState('');

  const entries = useMemo<StoreEntry[]>(() => {
    const seen = new Set<string>();
    return stores
      .map((store) => {
        const name = store.settings?.name || store.name || 'Boutique';
        const logo = store.settings?.logo || '';
        const place = store.address || store.settings?.address || '';
        const description = store.description || store.settings?.description || '';
        const count = (store.products || []).filter((product) => product.isOnline !== false).length;
        return {
          id: store.id || store.slug || name,
          slug: store.slug || store.id || '',
          name,
          logo,
          count,
          verified: Boolean(store.isVerified),
          place,
          rating: Number(store.rating) || 0,
          reviewCount: Number(store.reviewCount) || 0,
          search: storeKey(`${name} ${description} ${place}`),
        };
      })
      .filter((store) => {
        const key = storeKey(store.name);
        if (!key || !store.slug || seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'fr'));
  }, [stores]);

  const filtered = useMemo(() => {
    const needle = storeKey(term);
    if (!needle) return entries;
    return entries.filter((store) => store.search.includes(needle));
  }, [entries, term]);

  const totals = useMemo(
    () => ({
      stores: entries.length,
      products: entries.reduce((sum, store) => sum + store.count, 0),
      verified: entries.filter((store) => store.verified).length,
    }),
    [entries],
  );

  const showSkeletons = loading && entries.length === 0;

  return (
    <div className="bg-[#f5f5f5] pb-10">
      {/* Chapeau : le titre, les chiffres du réseau, la recherche. */}
      <div className="bg-white">
        <div className={`${HOME_CONTAINER} py-4 lg:py-7`}>
          <button
            type="button"
            onClick={onBack}
            className="-ml-1 mb-2 flex items-center gap-1 rounded px-1 py-1 text-[12px] font-medium text-[#666666] transition-colors hover:text-[#2e3236] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236] lg:text-[13px]"
          >
            <ArrowLeft size={14} aria-hidden="true" />
            Accueil
          </button>

          <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
            <h1 className="text-[22px] font-semibold leading-tight text-[#3a4046] lg:text-[30px]">
              {`Toutes les boutiques`}
            </h1>
            <p className="text-[11.5px] text-[#767676] lg:text-[14px]">
              {totals.stores} boutique{totals.stores > 1 ? 's' : ''} · {totals.products} produit
              {totals.products > 1 ? 's' : ''} en ligne
              {totals.verified > 0 ? ` · ${totals.verified} vérifiée${totals.verified > 1 ? 's' : ''}` : ''}
            </p>
          </div>

          <p className="mt-1 text-[11.5px] leading-snug text-[#767676] lg:text-[13px]">
            Les commerçants du réseau PosMarket : chacun expédie depuis sa boutique, avec paiement à
            la livraison.
          </p>

          <div className="relative mt-3 max-w-[520px]">
            <Search
              size={16}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8a8a8a]"
              aria-hidden="true"
            />
            <label htmlFor="store-directory-search" className="sr-only">
              Rechercher une boutique
            </label>
            <input
              id="store-directory-search"
              type="search"
              value={term}
              onChange={(event) => setTerm(event.target.value)}
              placeholder="Rechercher une boutique, une ville…"
              autoComplete="off"
              className="no-global-border h-11 w-full appearance-none rounded-full border border-[#e2e5e9] bg-[#f7f7f7] pl-10 pr-4 text-[13px] text-[#3a4046] outline-none placeholder:text-[#767676] focus:border-[#2e3236] focus:bg-white [&::-webkit-search-cancel-button]:hidden"
            />
          </div>
        </div>
      </div>

      <div className={`${HOME_CONTAINER} pt-3 lg:pt-4`}>
        {showSkeletons ? (
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4 xl:grid-cols-5">
            {Array.from({ length: 10 }).map((_, index) => (
              <li
                key={index}
                className="flex items-center gap-2.5 rounded-lg border border-[#efefef] bg-white p-3"
              >
                <span className="h-11 w-11 shrink-0 animate-pulse rounded-md bg-[#f0f0f0]" />
                <span className="min-w-0 flex-1 space-y-1.5">
                  <span className="block h-3 w-4/5 animate-pulse rounded bg-[#f0f0f0]" />
                  <span className="block h-2.5 w-2/5 animate-pulse rounded bg-[#f5f5f5]" />
                </span>
              </li>
            ))}
          </ul>
        ) : filtered.length === 0 ? (
          <div className="rounded-xl border border-[#efefef] bg-white px-5 py-10 text-center">
            <Store size={22} className="mx-auto text-[#2e3236]" aria-hidden="true" />
            <p className="mt-2 text-[14px] font-semibold text-[#3a4046]">
              {entries.length === 0 ? 'Aucune boutique pour le moment' : 'Aucune boutique ne correspond'}
            </p>
            <p className="mt-1 text-[12px] text-[#767676]">
              {entries.length === 0
                ? 'Les boutiques apparaîtront ici dès qu’elles seront ouvertes.'
                : 'Essayez un autre nom, ou effacez la recherche pour voir tout le réseau.'}
            </p>
            {term.length > 0 && (
              <button
                type="button"
                onClick={() => setTerm('')}
                className="mt-3 rounded-full border border-[#e2e5e9] px-4 py-1.5 text-[12px] font-semibold text-[#2e3236] transition-colors hover:border-[#2e3236] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236]"
              >
                Effacer la recherche
              </button>
            )}
          </div>
        ) : (
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4 xl:grid-cols-5">
            {filtered.map((store) => (
              <li key={store.id} className="min-w-0">
                <button
                  type="button"
                  onClick={() => onOpenStore(store.slug)}
                  className="flex h-full w-full items-center gap-2.5 rounded-lg border border-[#efefef] bg-white p-2.5 text-left transition-shadow hover:border-[#e4e4e4] hover:shadow-[0_10px_24px_-16px_rgba(0,0,0,0.35)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236]"
                >
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-md bg-[#f7f7f7]">
                    {store.logo ? (
                      // eslint-disable-next-line @next/next/no-img-element -- logo R2 distant
                      <img
                        src={store.logo}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <Store size={18} className="text-[#2e3236]" aria-hidden="true" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start gap-1">
                      <span className="min-w-0 line-clamp-2 text-[13px] font-semibold leading-tight text-[#3a4046]">
                        {store.name}
                      </span>
                      {store.verified && (
                        <BadgeCheck
                          size={13}
                          className="mt-0.5 shrink-0 text-[#2e3236]"
                          aria-label="Boutique vérifiée"
                        />
                      )}
                    </span>
                    <span className="mt-0.5 block truncate text-[11px] text-[#767676]">
                      {store.count > 0
                        ? `${store.count} produit${store.count > 1 ? 's' : ''}`
                        : 'Aucun produit publié'}
                      {store.place ? ` · ${store.place}` : ''}
                    </span>
                    {store.reviewCount > 0 && (
                      <span className="mt-0.5 block truncate text-[11px] text-[#8a8a8a]">
                        {store.rating.toFixed(1).replace('.', ',')} sur 5 · {store.reviewCount} avis
                      </span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export default AllStoresPage;
