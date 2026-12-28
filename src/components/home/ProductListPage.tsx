'use client';

import { useMemo, useState } from 'react';
import { ArrowLeft, BadgeCheck, ChevronRight } from 'lucide-react';
import type { StoreData } from '@/types';
import { HOME_CONTAINER, type HomeProduct } from './home-ui';
import { HomeProductCard } from './HomeProductCard';

/**
 * Les cinq classements de l'accueil. Chaque titre de rangée a désormais sa
 * propre page : l'URL dit ce qu'on regarde, le bouton Retour ramène à la
 * liste précédente, et le classement affiché est vraiment celui du titre.
 */
export type ProductListKind =
  | 'plus-vendus'
  | 'mieux-notes'
  | 'plus-consultes'
  | 'promotions'
  | 'nouveautes';

interface ListDefinition {
  slug: ProductListKind;
  title: string;
  /** Ce que la liste promet, en clair : le tri appliqué. */
  lead: string;
  /** Message quand le classement est vide. */
  empty: string;
}

export const PRODUCT_LISTS: ListDefinition[] = [
  {
    slug: 'plus-vendus',
    title: 'Les plus vendus',
    lead: 'Classés par nombre d’exemplaires vendus, du plus commandé au moins commandé.',
    empty: 'Aucune vente enregistrée pour le moment.',
  },
  {
    slug: 'mieux-notes',
    title: 'Les mieux notés',
    lead: 'Classés par note moyenne, puis par nombre d’avis : les mieux établis d’abord.',
    empty: 'Aucun produit n’a encore reçu d’avis.',
  },
  {
    slug: 'plus-consultes',
    title: 'Les plus consultés',
    lead: 'Classés par nombre de consultations de la fiche produit.',
    empty: 'Aucune consultation enregistrée pour le moment.',
  },
  {
    slug: 'promotions',
    title: 'Promotions',
    lead: 'Uniquement les produits en remise, la plus forte réduction d’abord.',
    empty: 'Aucune promotion en cours : tous les prix sont au tarif normal.',
  },
  {
    slug: 'nouveautes',
    title: 'Nouveautés',
    lead: 'Les dernières fiches publiées par les boutiques, de la plus récente à la plus ancienne.',
    empty: 'Aucun produit publié pour le moment.',
  },
];

/** Nombre de cartes posées à l'ouverture, puis par clic sur « Afficher plus ». */
const BATCH = 24;

/** Clé d'identité visuelle : le nom, sans casse ni accents. */
function nameKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function publishedAt(product: HomeProduct): number {
  const parsed = product.createdAt ? Date.parse(product.createdAt) : 0;
  return Number.isNaN(parsed) ? 0 : parsed;
}

interface ProductListPageProps {
  /** Slug lu dans l'URL : une liste inconnue est signalée, pas devinée. */
  kind: string;
  products: HomeProduct[];
  stores: StoreData[];
  loading?: boolean;
  onOpenProduct: (product: HomeProduct) => void;
  onQuickAdd: (product: HomeProduct) => void;
  /** Achat direct d'un fichier : ouvre le choix du moyen de paiement. */
  onBuyNow?: (product: HomeProduct) => void;
  onBack: () => void;
  onOpenList: (slug: ProductListKind) => void;
}

export function ProductListPage({
  kind,
  products,
  stores,
  loading = false,
  onOpenProduct,
  onQuickAdd,
  onBuyNow,
  onBack,
  onOpenList,
}: ProductListPageProps) {
  const definition = PRODUCT_LISTS.find((list) => list.slug === kind);
  const [visible, setVisible] = useState(BATCH);

  const verifiedStoreIds = useMemo(
    () => new Set(stores.filter((store) => store.isVerified).map((store) => store.id)),
    [stores],
  );

  /** Le catalogue utile : un prix renseigné, chaque nom une seule fois. */
  const catalog = useMemo(() => {
    const seen = new Set<string>();
    return products
      // Un fichier offert (prix 0) reste commandable : il ne doit pas
      // disparaître du catalogue, seul un produit payant sans prix est écarté.
      .filter((product) => product.price > 0 || product.businessType === 'digital')
      .filter((product) => {
        const key = nameKey(product.name);
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((product) =>
        verifiedStoreIds.has(product.storeId) ? { ...product, storeVerified: true } : product,
      );
  }, [products, verifiedStoreIds]);

  const ranked = useMemo(() => {
    switch (definition?.slug) {
      case 'mieux-notes': {
        const compare = (a: HomeProduct, b: HomeProduct) =>
          (b.rating || 0) - (a.rating || 0) ||
          (b.reviewCount || 0) - (a.reviewCount || 0) ||
          (b.salesCount || 0) - (a.salesCount || 0);
        const rated = catalog.filter((p) => (p.rating || 0) > 0 && (p.reviewCount || 0) > 0);
        // Un socle d'avis d'abord : une note de 5 sur un seul avis ne passe pas
        // devant un 4,9 sur dix avis.
        const solid = rated.filter((p) => (p.reviewCount || 0) >= 3).sort(compare);
        const thin = rated.filter((p) => (p.reviewCount || 0) < 3).sort(compare);
        return [...solid, ...thin];
      }
      case 'plus-consultes':
        return [...catalog.filter((p) => (p.views || 0) > 0)].sort(
          (a, b) => (b.views || 0) - (a.views || 0),
        );
      case 'promotions':
        return [...catalog.filter((p) => (p.originalPrice || 0) > p.price)].sort((a, b) => {
          const aSave = 1 - a.price / (a.originalPrice || a.price);
          const bSave = 1 - b.price / (b.originalPrice || b.price);
          return bSave - aSave;
        });
      case 'nouveautes':
        return [...catalog].sort((a, b) => publishedAt(b) - publishedAt(a));
      case 'plus-vendus':
      default:
        return [...catalog].sort(
          (a, b) => (b.salesCount || 0) - (a.salesCount || 0) || (b.rating || 0) - (a.rating || 0),
        );
    }
  }, [catalog, definition?.slug]);

  const shown = ranked.slice(0, visible);

  // Adresse tapée à la main ou lien périmé : on le dit, et on propose les
  // cinq classements qui existent.
  if (!definition) {
    return (
      <div className="bg-[#f5f5f5] pb-10">
        <div className="bg-white">
          <div className={`${HOME_CONTAINER} py-10 text-center`}>
            <h1 className="text-[20px] font-semibold text-[#3a4046] lg:text-[26px]">
              Cette liste n’existe pas
            </h1>
            <p className="mt-1 text-[12.5px] text-[#767676]">
              Les classements de l’accueil sont au nombre de cinq.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-1.5">
              {PRODUCT_LISTS.map((list) => (
                <button
                  key={list.slug}
                  type="button"
                  onClick={() => onOpenList(list.slug)}
                  className="flex h-9 items-center rounded-full border border-[#e2e5e9] bg-white px-3 text-[12px] font-semibold text-[#333333] transition-colors hover:border-[#2e3236] hover:text-[#2e3236] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236]"
                >
                  {list.title}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onBack}
              className="mt-4 rounded-full bg-[#2e3236] px-5 py-2 text-[12.5px] font-semibold text-white transition-colors hover:bg-[#454b52] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236] focus-visible:ring-offset-2"
            >
              Retour à l’accueil
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[#f5f5f5] pb-10">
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
              {definition.title}
            </h1>
            <p className="text-[11.5px] text-[#767676] lg:text-[14px]">
              {ranked.length} produit{ranked.length > 1 ? 's' : ''}
            </p>
          </div>

          <p className="mt-1 text-[11.5px] leading-snug text-[#767676] lg:text-[13px]">
            {definition.lead}
          </p>

          {/* Les autres classements : on passe de l'un à l'autre sans repasser
              par l'accueil, l'URL suivant à chaque fois. */}
          <nav aria-label="Autres classements" className="-mx-4 mt-3 px-4 sm:mx-0 sm:px-0">
            <ul className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              {PRODUCT_LISTS.map((list) => {
                const current = list.slug === definition.slug;
                return (
                  <li key={list.slug} className="shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenList(list.slug)}
                      aria-current={current ? 'page' : undefined}
                      className={`flex h-9 items-center gap-1 rounded-full border px-3 text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236] ${
                        current
                          ? 'border-[#2e3236] bg-[#f5f5f5] text-[#2e3236]'
                          : 'border-[#e2e5e9] bg-white text-[#333333] hover:border-[#2e3236] hover:text-[#2e3236]'
                      }`}
                    >
                      {list.title}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>
      </div>

      <div className={`${HOME_CONTAINER} pt-3 lg:pt-4`}>
        {ranked.length === 0 ? (
          <div className="rounded-xl border border-[#efefef] bg-white px-5 py-10 text-center">
            <p className="text-[14px] font-semibold text-[#3a4046]">
              {loading ? 'Chargement du catalogue…' : definition.empty}
            </p>
            <p className="mt-1 text-[12px] text-[#767676]">
              {loading
                ? 'Les produits arrivent.'
                : 'Revenez plus tard : cette liste se remplit toute seule.'}
            </p>
            <button
              type="button"
              onClick={onBack}
              className="mt-3 rounded-full border border-[#e2e5e9] px-4 py-1.5 text-[12px] font-semibold text-[#2e3236] transition-colors hover:border-[#2e3236] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236]"
            >
              Retour à l’accueil
            </button>
          </div>
        ) : (
          <>
            <ul className="grid grid-cols-2 gap-2 md:grid-cols-3 md:gap-3 lg:grid-cols-5 xl:grid-cols-6">
              {shown.map((product, index) => (
                <li key={`${product.storeId}-${product.id}`} className="min-w-0">
                  <HomeProductCard
                    product={product}
                    onOpen={onOpenProduct}
                    onQuickAdd={onQuickAdd}
                    onBuyNow={onBuyNow}
                    eager={index < 6}
                  />
                </li>
              ))}
            </ul>

            {visible < ranked.length ? (
              <div className="mt-5 flex justify-center">
                <button
                  type="button"
                  onClick={() => setVisible((count) => count + BATCH)}
                  className="flex h-11 items-center gap-1.5 rounded-full border border-[#2e3236] bg-white px-5 text-[13px] font-semibold text-[#2e3236] transition-colors hover:bg-[#f5f5f5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236]"
                >
                  Afficher plus
                  <ChevronRight size={15} className="rotate-90" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <p className="mt-5 text-center text-[11.5px] text-[#8a8a8a]">
                {ranked.length} produit{ranked.length > 1 ? 's' : ''} · fin de la liste
              </p>
            )}

            <p className="mt-4 flex items-center justify-center gap-1 text-[11px] text-[#8a8a8a]">
              <BadgeCheck size={12} className="text-[#2e3236]" aria-hidden="true" />
              Le badge d&apos;encre signale une boutique vérifiée par PosMarket.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

export default ProductListPage;
