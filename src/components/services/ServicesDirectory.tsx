'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { MapPin, Search, Star } from 'lucide-react';
import ProductCard from '@/components/ProductCard';
import type { Product } from '@/types';

/**
 * Annuaire inter-boutiques des prestations.
 *
 * Les filtres vivent dans l'URL (`?q=&lieu=&prix=&duree=&note=&categorie=`) :
 * un lien partagé ouvre exactement le même résultat, et la page reste
 * indexable. Le rendu reprend la carte produit, une prestation par ligne sur
 * mobile et trois par ligne sur desktop, comme la vitrine d'une boutique.
 */
export type DirectoryOffering = {
  id: string;
  name: string;
  price_type: 'fixed' | 'from' | 'quote';
  price_xof: number | null;
  duration_minutes: number;
  venue: 'provider' | 'customer' | 'remote' | 'agreed';
  image_url: string | null;
  deposit_pct: number | null;
  category_slug: string | null;
  category_name: string | null;
  store_slug: string;
  store_name: string;
  store_verified: boolean;
  place: string | null;
  rating: number | null;
  review_count: number;
};

export type DirectoryFilters = {
  q: string;
  lieu: string;
  prix: string;
  duree: string;
  note: string;
  categorie: string;
};

const venueLabels: Record<DirectoryOffering['venue'], string> = {
  provider: 'Chez le prestataire',
  customer: 'À domicile',
  remote: 'À distance',
  agreed: 'Lieu à convenir',
};

const COVERS = [
  'from-orange-100 to-white text-orange-600',
  'from-amber-100 to-white text-amber-600',
  'from-stone-200 to-white text-stone-600',
  'from-rose-100 to-white text-rose-600',
  'from-sky-100 to-white text-sky-700',
  'from-emerald-100 to-white text-emerald-700',
];

function coverFor(name: string) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) % 997;
  return COVERS[hash % COVERS.length];
}

const priceText = (item: Pick<DirectoryOffering, 'price_type' | 'price_xof'>) => {
  if (item.price_type === 'quote') return 'Sur devis';
  const amount = (item.price_xof ?? 0).toLocaleString('fr-FR');
  if (!item.price_xof) return 'Gratuit';
  return item.price_type === 'from' ? `dès ${amount} FCFA` : `${amount} FCFA`;
};

const durationText = (minutes: number) => {
  if (!minutes) return 'Durée libre';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest}` : `${hours} h`;
};

export default function ServicesDirectory({
  offerings,
  filters,
  categories,
  total,
}: {
  offerings: DirectoryOffering[];
  filters: DirectoryFilters;
  categories: { slug: string; name: string }[];
  total: number;
}) {
  const router = useRouter();
  const [q, setQ] = useState(filters.q);
  const [lieu, setLieu] = useState(filters.lieu);

  const activeCount = useMemo(
    () => Object.values(filters).filter((value) => value && value !== '0').length,
    [filters],
  );

  function apply(next: Partial<DirectoryFilters>) {
    const params = new URLSearchParams();
    const merged = { ...filters, q, lieu, ...next };
    for (const [key, value] of Object.entries(merged)) {
      if (value && value !== '0') params.set(key, value);
    }
    const query = params.toString();
    router.push(query ? `/prestations?${query}` : '/prestations');
  }

  return (
    <div className="min-h-screen bg-white pb-16">
      <div className="mx-auto w-full max-w-[1100px] px-4 pt-4 sm:px-6">
        <h1 className="text-xl font-bold tracking-tight text-gray-950 sm:text-2xl">Prestations</h1>
        <p className="mt-1 text-[12px] font-semibold text-gray-500">
          {total} prestation{total > 1 ? 's' : ''} publiée{total > 1 ? 's' : ''} par les prestataires PosMarket
        </p>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            apply({ q, lieu });
          }}
          className="mt-3 flex flex-wrap items-center gap-2"
        >
          <label className="relative min-w-0 flex-1">
            <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              value={q}
              onChange={(event) => setQ(event.target.value)}
              placeholder="Rechercher une prestation"
              aria-label="Rechercher une prestation"
              className="w-full rounded-lg border border-gray-300 py-2 pl-7 pr-2.5 text-sm focus:border-orange-500 focus:outline-none"
            />
          </label>
          <label className="relative min-w-0 flex-1">
            <MapPin size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              value={lieu}
              onChange={(event) => setLieu(event.target.value)}
              placeholder="Lieu (ville, quartier)"
              aria-label="Filtrer par lieu"
              className="w-full rounded-lg border border-gray-300 py-2 pl-7 pr-2.5 text-sm focus:border-orange-500 focus:outline-none"
            />
          </label>
          <button className="rounded-lg bg-orange-600 px-3.5 py-2 text-sm font-bold text-white hover:bg-orange-700">
            Filtrer
          </button>
        </form>

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400">Prix</span>
          {[
            { value: '', label: 'Tous' },
            { value: '5000', label: '≤ 5 000' },
            { value: '15000', label: '≤ 15 000' },
            { value: '50000', label: '≤ 50 000' },
          ].map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => apply({ prix: option.value })}
              aria-pressed={filters.prix === option.value}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                filters.prix === option.value
                  ? 'border-orange-600 bg-orange-600 text-white'
                  : 'border-gray-200 bg-white text-gray-600 hover:border-orange-300'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400">Durée</span>
          {[
            { value: '', label: 'Toutes' },
            { value: '30', label: '≤ 30 min' },
            { value: '60', label: '≤ 1 h' },
            { value: '120', label: '≤ 2 h' },
          ].map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => apply({ duree: option.value })}
              aria-pressed={filters.duree === option.value}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                filters.duree === option.value
                  ? 'border-orange-600 bg-orange-600 text-white'
                  : 'border-gray-200 bg-white text-gray-600 hover:border-orange-300'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400">Note</span>
          {[
            { value: '', label: 'Toutes' },
            { value: '4', label: '4★ et plus' },
            { value: '3', label: '3★ et plus' },
          ].map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => apply({ note: option.value })}
              aria-pressed={filters.note === option.value}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                filters.note === option.value
                  ? 'border-orange-600 bg-orange-600 text-white'
                  : 'border-gray-200 bg-white text-gray-600 hover:border-orange-300'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        {categories.length > 0 && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400">Catégorie</span>
            <button
              type="button"
              onClick={() => apply({ categorie: '' })}
              aria-pressed={!filters.categorie}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                !filters.categorie
                  ? 'border-orange-600 bg-orange-600 text-white'
                  : 'border-gray-200 bg-white text-gray-600 hover:border-orange-300'
              }`}
            >
              Toutes
            </button>
            {categories.map((category) => (
              <button
                key={category.slug}
                type="button"
                onClick={() => apply({ categorie: category.slug })}
                aria-pressed={filters.categorie === category.slug}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                  filters.categorie === category.slug
                    ? 'border-orange-600 bg-orange-600 text-white'
                    : 'border-gray-200 bg-white text-gray-600 hover:border-orange-300'
                }`}
              >
                {category.name}
              </button>
            ))}
          </div>
        )}

        {activeCount > 0 && (
          <button
            type="button"
            onClick={() => {
              setQ('');
              setLieu('');
              router.push('/prestations');
            }}
            className="mt-2 text-[11px] font-bold text-orange-700 hover:underline"
          >
            Réinitialiser les filtres
          </button>
        )}

        {offerings.length === 0 ? (
          <p className="mt-4 rounded-xl border border-gray-200 bg-white p-6 text-center text-sm text-gray-500">
            Aucune prestation ne correspond à ces filtres.
          </p>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {offerings.map((item) => {
              const asProduct = {
                id: item.id,
                name: item.name,
                price: item.price_xof ?? 0,
                image: '',
                stock: 999,
                storeId: '',
                storeSlug: item.store_slug,
                salesCount: 0,
                rating: 0,
                reviewCount: 0,
              } as unknown as Product;
              return (
                <ProductCard
                  key={`${item.store_slug}-${item.id}`}
                  product={asProduct}
                  href={`/store/${item.store_slug}/services/${item.id}`}
                  onAddToCart={() => undefined}
                  linkAriaLabel={`${item.name}, ${priceText(item)}, ${item.store_name}`}
                  actionAriaLabel={`Voir la prestation ${item.name}`}
                  priceLabel={priceText(item)}
                  secondaryLine={
                    <span className="flex min-w-0 items-center gap-1 truncate text-[9.5px] text-gray-500">
                      <MapPin size={9} strokeWidth={2.6} className="shrink-0" />
                      <span className="truncate">{item.place || venueLabels[item.venue]}</span>
                      {item.rating !== null && (
                        <>
                          <span className="mx-0.5 h-[9px] w-px shrink-0 bg-gray-300" />
                          <Star size={9} className="shrink-0 text-amber-500" fill="currentColor" strokeWidth={0} />
                          <span className="shrink-0">{item.rating.toFixed(1)}</span>
                        </>
                      )}
                    </span>
                  }
                  mediaOverlay={
                    <span
                      className={`pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden bg-gradient-to-br ${coverFor(item.name)}`}
                      aria-hidden="true"
                    >
                      {item.image_url ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={item.image_url}
                          alt=""
                          loading="lazy"
                          className="absolute inset-0 h-full w-full object-cover"
                        />
                      ) : (
                        <MapPin size={40} strokeWidth={1.25} />
                      )}
                      <span className="absolute bottom-1.5 left-1.5 rounded-md bg-white/90 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-gray-700 shadow-sm">
                        {durationText(item.duration_minutes)}
                      </span>
                    </span>
                  }
                  className="rounded-lg border border-gray-100 bg-white p-2 md:rounded-xl"
                />
              );
            })}
          </div>
        )}

        <p className="mt-4 text-center text-[11px] text-gray-500">
          Vous êtes prestataire ?{' '}
          <Link href="/services" className="font-bold text-orange-700 hover:underline">
            Gérez vos prestations
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
