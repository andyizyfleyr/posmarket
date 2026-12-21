'use client';

import { useMemo } from 'react';
import { ArrowRight, BadgeCheck, Store, Zap } from 'lucide-react';
import type { HomepageLayout } from '@/lib/homepage-layout';
import type { StoreData } from '@/types';
import { HomeFloor, HomeFloorSkeleton } from './HomeFloor';
import { HomeHero, type HeroSlide } from './HomeHero';
import type { HomeMenuSection, HomeProduct } from './home-ui';
import { HOME_CONTAINER } from './home-ui';

interface MarketplaceHomeProps {
  products: HomeProduct[];
  stores: StoreData[];
  layout: HomepageLayout;
  loading: boolean;
  slides?: HeroSlide[];
  onOpenProduct: (product: HomeProduct) => void;
  onQuickAdd: (product: HomeProduct) => void;
  onSelectCategory: (category: string) => void;
  onSearchKeyword: (keyword: string) => void;
  onShowFullCatalog: () => void;
  onSelectStore: (slug: string) => void;
  onSell: () => void;
  onNavigate: (href: string) => void;
}

/** Nombre de cartes par allée sur l'accueil. */
const FLOOR_SIZE = 6;
/** Une allée n'est affichée que si elle a au moins ce nombre de produits neufs. */
const MIN_ITEMS = 3;

/**
 * Allées éditoriales par matière.
 *
 * `include` / `exclude` sont testés sur « catégorie + nom » : sans l'exclusion,
 * une huile vendue en « flacon opaque » tombait aussi dans l'emballage, et une
 * boîte « pour sérum » dans les soins — d'où des produits visibles deux fois.
 */
const CURATED_FLOORS: Array<{
  id: string;
  title: string;
  keyword: string;
  include: RegExp;
  exclude?: RegExp;
}> = [
  {
    id: 'huiles',
    title: 'Huiles essentielles',
    keyword: 'huile',
    include: /huile/i,
  },
  {
    id: 'poudres',
    title: 'Poudres cosmétiques',
    keyword: 'poudre',
    include: /poudre/i,
  },
  {
    id: 'emballage',
    title: 'Emballage & flacons',
    keyword: 'boîte',
    include: /emballage|conditionnement|bo[îi]te|flacon|pot\b|couvercle|bouteille/i,
    exclude: /huile|poudre/i,
  },
  {
    id: 'soins',
    title: 'Soins & beauté',
    keyword: 'soin',
    include: /soin|sérum|serum|cr[èe]me|lotion|gel|beauté/i,
    exclude: /bo[îi]te|flacon|pot\b|couvercle|bouteille/i,
  },
];

function sortBySales(products: HomeProduct[]): HomeProduct[] {
  return [...products].sort((a, b) => (b.salesCount || 0) - (a.salesCount || 0));
}

function sortByNewness(products: HomeProduct[]): HomeProduct[] {
  const time = (product: HomeProduct) => {
    const parsed = product.createdAt ? Date.parse(product.createdAt) : 0;
    return Number.isNaN(parsed) ? 0 : parsed;
  };
  return [...products].sort((a, b) => time(b) - time(a));
}

/** Clé d'identité visuelle d'un produit : son nom, sans casse ni accents. */
function productKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function anchorFromLabel(label: string): string {
  return label.replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase();
}

type HomeRow =
  | {
      type: 'floor';
      id: string;
      title: string;
      items: HomeProduct[];
      onSeeAll: () => void;
      eager?: boolean;
    }
  | { type: 'banner' };

/** Bandeau vendeur : respiration entre deux étages de produits. */
function SellerBanner({ onSell }: { onSell: () => void }) {
  return (
    <div className={`${HOME_CONTAINER} py-4 lg:py-6`}>
      <div className="flex flex-col items-start justify-between gap-3 overflow-hidden rounded-xl bg-gradient-to-r from-[#d64000] to-[#cc3d00] px-4 py-4 sm:flex-row sm:items-center sm:px-5">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-white/80">
            <Zap size={13} aria-hidden="true" /> Vendez en gros, livrez en express
          </p>
          <p className="mt-1 text-[16px] font-bold leading-snug text-white lg:text-[20px]">
            Ouvrez votre boutique PosMarket en 5 minutes
          </p>
          <p className="mt-0.5 text-[12px] text-white/85 lg:text-[14px]">
            Catalogue, caisse et suivi des commandes inclus — sans abonnement pour démarrer.
          </p>
        </div>
        <button
          type="button"
          onClick={onSell}
          className="flex w-full shrink-0 items-center justify-center gap-1.5 rounded-full bg-white px-5 py-2.5 text-[13px] font-bold text-[#d64000] transition-colors hover:bg-[#fff4ef] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:w-auto"
        >
          Devenir fournisseur
          <ArrowRight size={15} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/**
 * Page d'accueil de la place de marché.
 *
 * Architecture en « étages » : carrousel, offres express, allées par matière
 * (huiles, poudres, emballage, soins), meilleures ventes, bandeau vendeur,
 * promotions, nouveautés, allées par catégorie, boutiques partenaires.
 *
 * **Aucun produit n'apparaît deux fois.** Les étages sont calculés dans l'ordre
 * d'affichage et chaque carte déjà posée est retirée des étages suivants ; un
 * étage qui tombe sous trois produits neufs n'est pas rendu. Deux fiches qui
 * portent le même nom (doublons de catalogue) ne sont montrées qu'une fois.
 */
export function MarketplaceHome({
  products,
  stores,
  layout,
  loading,
  slides = [],
  onOpenProduct,
  onQuickAdd,
  onSelectCategory,
  onSearchKeyword,
  onShowFullCatalog,
  onSelectStore,
  onSell,
  onNavigate,
}: MarketplaceHomeProps) {
  /**
   * Le catalogue ne garde que ce qui peut réellement être commandé : un prix
   * renseigné. Un produit sans visuel reste visible (la carte affiche alors un
   * emplacement « Sans visuel ») — le masquer retirerait de l'accueil des
   * articles pourtant en vente, ce que faisait la grille historique.
   */
  const verifiedStoreIds = useMemo(
    () => new Set(stores.filter((store) => store.isVerified).map((store) => store.id)),
    [stores],
  );

  const catalog = useMemo(
    () =>
      products
        .filter((product) => product.price > 0)
        .map((product) =>
          verifiedStoreIds.has(product.storeId) ? { ...product, storeVerified: true } : product,
        ),
    [products, verifiedStoreIds],
  );

  const bestSellers = useMemo(
    () => sortBySales(catalog.filter((p) => (p.salesCount || 0) > 0)),
    [catalog],
  );
  const newArrivals = useMemo(() => sortByNewness(catalog), [catalog]);
  const promotions = useMemo(
    () => catalog.filter((product) => (product.originalPrice || 0) > product.price),
    [catalog],
  );
  const expressDeals = useMemo(() => {
    const online = catalog.filter((product) => product.stock > 0);
    return [...online].sort((a, b) => a.price - b.price);
  }, [catalog]);

  const curatedSections = useMemo(
    () =>
      CURATED_FLOORS.map((floor) => {
        const items = sortBySales(
          catalog.filter((product) => {
            const haystack = `${product.mainCategory || ''} ${product.category || ''} ${product.name}`;
            if (!floor.include.test(haystack)) return false;
            return !floor.exclude || !floor.exclude.test(haystack);
          }),
        );
        return { id: floor.id, title: floor.title, keyword: floor.keyword, items };
      }).filter((floor) => floor.items.length >= MIN_ITEMS),
    [catalog],
  );

  /** Allées par catégorie principale, dans l'ordre choisi par l'admin. */
  const categoryFloors = useMemo(() => {
    if (!layout.categoriesEnabled) return [];
    const groups = new Map<string, HomeProduct[]>();
    catalog.forEach((product) => {
      const key = product.mainCategory || product.category || 'Divers';
      if (layout.categoryHidden.includes(key)) return;
      const list = groups.get(key) || [];
      list.push(product);
      groups.set(key, list);
    });

    const order = layout.categoryOrder.filter((label) => groups.has(label));
    const rest = [...groups.keys()]
      .filter((label) => !order.includes(label))
      .sort((a, b) => (groups.get(b)?.length || 0) - (groups.get(a)?.length || 0));
    const labels = [...order, ...rest].slice(0, 6);

    return labels
      .map((label) => ({ label, items: sortBySales(groups.get(label) || []) }))
      .filter((floor) => floor.items.length >= MIN_ITEMS);
  }, [catalog, layout.categoriesEnabled, layout.categoryHidden, layout.categoryOrder]);

  /**
   * Étages de l'accueil, dédoublonnés dans l'ordre d'affichage.
   *
   * Un produit déjà posé dans un étage précédent n'est jamais reposé plus bas ;
   * à l'intérieur d'un étage, deux fiches homonymes ne sont montrées qu'une
   * fois. C'est ce qui supprime les redites entre « Offres express », les
   * allées thématiques, les meilleures ventes et les allées par catégorie.
   */
  const rows = useMemo<HomeRow[]>(() => {
    const seen = new Set<string>();
    const rows: HomeRow[] = [];

    const take = (items: HomeProduct[]) => {
      const picked: HomeProduct[] = [];
      for (const product of items) {
        if (picked.length >= FLOOR_SIZE) break;
        const key = productKey(product.name);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        picked.push(product);
      }
      return picked;
    };

    const add = (id: string, title: string, items: HomeProduct[], onSeeAll: () => void, eager = false) => {
      const fresh = take(items);
      if (fresh.length < MIN_ITEMS) return;
      rows.push({ type: 'floor', id, title, items: fresh, onSeeAll, eager });
    };

    add('express', 'Offres express', expressDeals, onShowFullCatalog, true);

    curatedSections.forEach((floor) => {
      add(`floor-${floor.id}`, floor.title, floor.items, () => onSearchKeyword(floor.keyword));
    });

    if (layout.bestSellers) add('best-sellers', 'Meilleures ventes', bestSellers, onShowFullCatalog);

    rows.push({ type: 'banner' });

    if (layout.promotions) add('promotions', 'Promotions', promotions, onShowFullCatalog);
    if (layout.newArrivals) add('new-arrivals', 'Nouveautés', newArrivals, onShowFullCatalog);

    /**
     * Une allée par catégorie n'est posée que si aucune allée éditoriale ne
     * traite déjà le même sujet : sans ce garde-fou, l'accueil affichait
     * « Emballage & flacons » puis « Emballages et conditionnements », ou
     * « Poudres cosmétiques » deux fois de suite.
     */
    const curatedRendered = new Set(rows.filter((row) => row.type === 'floor').map((row) => row.id));
    categoryFloors.forEach((floor) => {
      const coveredByCurated = CURATED_FLOORS.some((definition) => {
        if (!curatedRendered.has(`floor-${definition.id}`)) return false;
        if (!definition.include.test(floor.label)) return false;
        return !definition.exclude || !definition.exclude.test(floor.label);
      });
      if (coveredByCurated) return;
      add(`cat-${anchorFromLabel(floor.label)}`, floor.label, floor.items, () => onSelectCategory(floor.label));
    });

    return rows;
  }, [
    bestSellers,
    categoryFloors,
    curatedSections,
    expressDeals,
    layout.bestSellers,
    layout.newArrivals,
    layout.promotions,
    newArrivals,
    onSearchKeyword,
    onSelectCategory,
    onShowFullCatalog,
    promotions,
  ]);

  /** Boutiques partenaires : celles qui publient le plus de produits. */
  const partners = useMemo(
    () => {
      const seen = new Set<string>();
      return stores
        .map((store) => ({
          id: store.id || store.slug || store.name,
          slug: store.slug || store.id || '',
          name: store.settings?.name || store.name || 'Boutique',
          logo: store.settings?.logo || '',
          count: (store.products || []).filter((product) => product.isOnline !== false).length,
          verified: Boolean(store.isVerified),
        }))
        .filter((store) => {
          if (store.count === 0 || !store.slug) return false;
          const key = productKey(store.name);
          if (!key || seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .sort((a, b) => b.count - a.count)
        .slice(0, 10);
    },
    [stores],
  );

  const hasCatalog = catalog.length > 0;
  const showSkeletons = loading && !hasCatalog;

  return (
    <div className="bg-[#f5f5f5] pb-6">
      {layout.hero && slides.length > 0 && <HomeHero slides={slides} onNavigate={onNavigate} />}

      {showSkeletons ? (
        <>
          <HomeFloorSkeleton />
          <HomeFloorSkeleton />
          <HomeFloorSkeleton />
        </>
      ) : (
        <>
          {rows.map((row) =>
            row.type === 'banner' ? (
              <SellerBanner key="seller-banner" onSell={onSell} />
            ) : (
              <div key={row.id} className="bg-white">
                <HomeFloor
                  id={row.id}
                  title={row.title}
                  items={row.items}
                  limit={row.items.length}
                  onSeeAll={row.onSeeAll}
                  onOpen={onOpenProduct}
                  onQuickAdd={onQuickAdd}
                  eager={row.eager}
                />
              </div>
            ),
          )}

          {layout.partners && partners.length > 0 && (
            <section aria-labelledby="partners-title" className="py-4 lg:py-6">
              <div className={HOME_CONTAINER}>
                <div className="mb-3 flex items-end justify-between gap-4">
                  <h2
                    id="partners-title"
                    className="text-[18px] font-bold leading-tight text-[#222222] lg:text-[28px]"
                  >
                    Boutiques partenaires
                  </h2>
                  <span className="shrink-0 text-[11px] text-[#767676] lg:text-[14px]">
                    {partners.length} fournisseurs actifs
                  </span>
                </div>
                <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-5">
                  {partners.map((store) => (
                    <li key={store.id} className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onSelectStore(store.slug)}
                        className="flex h-full w-full items-center gap-2.5 rounded-lg border border-[#efefef] bg-white p-2.5 text-left transition-shadow hover:border-[#e4e4e4] hover:shadow-[0_10px_24px_-16px_rgba(0,0,0,0.35)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000]"
                      >
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-[#f7f7f7]">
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
                            <Store size={17} className="text-[#d64000]" aria-hidden="true" />
                          )}
                        </span>
                        <span className="min-w-0">
                          <span className="flex items-center gap-1">
                            <span className="min-w-0 line-clamp-2 text-[13px] font-semibold leading-tight text-[#222222]">
                              {store.name}
                            </span>
                            {store.verified && (
                              <BadgeCheck size={13} className="shrink-0 text-[#d64000]" aria-label="Boutique vérifiée" />
                            )}
                          </span>
                          <span className="block truncate text-[11px] text-[#767676]">
                            {store.count} produit{store.count > 1 ? 's' : ''}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

/** Construit l'arborescence du méga-menu à partir des produits visibles. */
export function buildMenuSections(products: HomeProduct[]): HomeMenuSection[] {
  const sections = new Map<string, Map<string, number>>();
  products.forEach((product) => {
    const parent = product.mainCategory || product.category || 'Divers';
    const child = product.category || parent;
    if (!sections.has(parent)) sections.set(parent, new Map());
    const children = sections.get(parent)!;
    children.set(child, (children.get(child) || 0) + 1);
  });

  return [...sections.entries()]
    .map(([label, children]) => ({
      label,
      count: [...children.values()].reduce((sum, value) => sum + value, 0),
      children: [...children.entries()]
        .map(([childLabel, count]) => ({ label: childLabel, count }))
        .sort((a, b) => b.count - a.count),
    }))
    .sort((a, b) => b.count - a.count);
}
