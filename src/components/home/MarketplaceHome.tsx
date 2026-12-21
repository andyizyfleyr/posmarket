'use client';

import { useMemo } from 'react';
import { ArrowRight, BadgeCheck, Store } from 'lucide-react';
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

/**
 * Accueil de la place de marché — version sobre.
 *
 * Cinq blocs seulement, séparés par de l'air : le carrousel, les catégories en
 * texte, les meilleures ventes, les promotions (si elles existent), les
 * nouveautés, puis les allées par catégorie (trois au maximum) et un accès au
 * catalogue complet. Pas de bandeau de réassurance, pas de blocs éditoriaux,
 * pas de grande bannière vendeur : la page respire et reste en charte PosMarket.
 *
 * Les interrupteurs de l'administration (`HomepageLayout`) sont respectés :
 * chaque bloc masqué disparaît sans laisser de trou.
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
    () => sortBySales(catalog.filter((product) => (product.salesCount || 0) > 0)),
    [catalog],
  );

  const promotions = useMemo(
    () => catalog.filter((product) => (product.originalPrice || 0) > product.price),
    [catalog],
  );

  const newArrivals = useMemo(() => sortByNewness(catalog), [catalog]);

  /** Catégories principales, de la plus fournie à la moins fournie. */
  const quickCategories = useMemo(() => {
    const counts = new Map<string, number>();
    catalog.forEach((product) => {
      const key = product.mainCategory || product.category || 'Divers';
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    return [...counts.entries()]
      .filter(([label]) => !layout.categoryHidden.includes(label))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([label, count]) => ({ label, count }));
  }, [catalog, layout.categoryHidden]);

  /** Trois allées de catégorie au maximum, dans l'ordre choisi par l'admin. */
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

    return [...order, ...rest]
      .slice(0, 3)
      .map((label) => ({ label, items: sortBySales(groups.get(label) || []) }))
      .filter((floor) => floor.items.length > 0);
  }, [catalog, layout.categoriesEnabled, layout.categoryHidden, layout.categoryOrder]);

  const partners = useMemo(
    () =>
      stores
        .map((store) => ({
          id: store.id || store.slug || store.name,
          slug: store.slug || store.id || '',
          name: store.settings?.name || store.name || 'Boutique',
          logo: store.settings?.logo || '',
          verified: Boolean(store.isVerified),
        }))
        .filter((store) => Boolean(store.slug))
        .slice(0, 8),
    [stores],
  );

  const hasCatalog = catalog.length > 0;

  if (loading && !hasCatalog) {
    return (
      <div className="bg-white">
        {layout.hero && slides.length > 0 && (
          <div className="mx-auto w-full max-w-[1440px] px-4 pt-1 sm:px-6 md:px-8 lg:px-10 xl:px-[60px] md:pt-2">
            <div className="aspect-[16/9] w-full animate-pulse rounded-2xl bg-ink/5 sm:aspect-[2.6/1] lg:aspect-[1400/330]" />
          </div>
        )}
        <HomeFloorSkeleton id="home-skeleton-1" />
        <HomeFloorSkeleton id="home-skeleton-2" />
      </div>
    );
  }

  if (!hasCatalog) {
    return (
      <div className={`${HOME_CONTAINER} py-16 md:py-24`}>
        <div className="mx-auto max-w-md text-center">
          <p className="text-[16px] font-semibold text-ink">Le catalogue arrive</p>
          <p className="mt-2 text-[14px] leading-relaxed text-ink/55">
            Aucune boutique ne publie encore de produit. Les nouveaux arrivages apparaîtront ici
            dès leur mise en ligne.
          </p>
          <button
            type="button"
            onClick={onSell}
            className="mt-6 inline-flex items-center gap-2 rounded-full bg-brand px-5 py-2.5 text-[14px] font-medium text-white transition-colors hover:bg-brand-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
          >
            Ouvrir une boutique
            <ArrowRight size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white pb-10 md:pb-14">
      {/* Carrousel : un seul bloc visuel, sans texte superposé */}
      {layout.hero && slides.length > 0 && (
        <div className="pt-1 md:pt-2">
          <HomeHero slides={slides} onNavigate={onNavigate} />
        </div>
      )}

      {/* Catégories : texte seul */}
      {quickCategories.length > 0 && (
        <nav aria-label="Parcourir par catégorie" className={`${HOME_CONTAINER} pt-5 md:pt-6`}>
          <ul className="flex flex-wrap gap-2">
            {quickCategories.map((category) => (
              <li key={category.label}>
                <button
                  type="button"
                  onClick={() => onSelectCategory(category.label)}
                  className="rounded-full border border-line px-3.5 py-1.5 text-[13px] text-ink-soft transition-colors hover:border-brand/40 hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
                >
                  {category.label}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      )}

      {layout.bestSellers && bestSellers.length >= 3 && (
        <HomeFloor
          id="meilleures-ventes"
          title="Meilleures ventes"
          items={bestSellers}
          limit={12}
          eager
          onOpen={onOpenProduct}
          onQuickAdd={onQuickAdd}
          onSeeAll={() => onSearchKeyword('')}
        />
      )}

      {layout.promotions && promotions.length >= 3 && (
        <HomeFloor
          id="promotions"
          title="Prix réduits"
          items={promotions}
          limit={6}
          onOpen={onOpenProduct}
          onQuickAdd={onQuickAdd}
          onSeeAll={() => onSearchKeyword('promo')}
          seeAllLabel="Toutes les offres"
        />
      )}

      {layout.newArrivals && newArrivals.length >= 3 && (
        <HomeFloor
          id="nouveautes"
          title="Nouveautés"
          items={newArrivals}
          limit={12}
          onOpen={onOpenProduct}
          onQuickAdd={onQuickAdd}
          onSeeAll={() => onSearchKeyword('')}
        />
      )}

      {categoryFloors.map((floor, index) => (
        <HomeFloor
          key={floor.label}
          id={`categorie-${index}`}
          title={floor.label}
          items={floor.items}
          limit={12}
          onOpen={onOpenProduct}
          onQuickAdd={onQuickAdd}
          onSeeAll={() => onSelectCategory(floor.label)}
        />
      ))}

      {/* Boutiques : une ligne discrète, sans cartes */}
      {layout.partners && partners.length > 0 && (
        <section aria-labelledby="boutiques-title" className={`${HOME_CONTAINER} border-t border-line pt-6 md:pt-8`}>
          <h2
            id="boutiques-title"
            className="text-[16px] font-semibold tracking-[-0.01em] text-ink md:text-[18px]"
          >
            Boutiques
          </h2>
          <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
            {partners.map((store) => (
              <li key={store.id}>
                <button
                  type="button"
                  onClick={() => onSelectStore(store.slug)}
                  className="inline-flex items-center gap-1.5 rounded text-[13px] text-ink-soft transition-colors hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
                >
                  {store.logo ? (
                    // eslint-disable-next-line @next/next/no-img-element -- logos de boutiques, chargement paresseux natif
                    <img
                      src={store.logo}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="h-5 w-5 rounded-full object-cover"
                    />
                  ) : (
                    <Store size={14} aria-hidden="true" className="text-ink/40" />
                  )}
                  {store.name}
                  {store.verified && (
                    <BadgeCheck size={13} aria-hidden="true" className="text-brand" />
                  )}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Accès au catalogue complet : un lien, pas une carte */}
      <div className={`${HOME_CONTAINER} pt-6 md:pt-8`}>
        <button
          type="button"
          onClick={onShowFullCatalog}
          className="group inline-flex items-center gap-1.5 rounded text-[14px] font-medium text-ink transition-colors hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
        >
          Parcourir tout le catalogue
          <ArrowRight
            size={15}
            aria-hidden="true"
            className="transition-transform group-hover:translate-x-0.5"
          />
        </button>
      </div>
    </div>
  );
}

/** Une entrée de menu par catégorie principale (conservé pour l'en-tête). */
export function buildMenuSections(products: HomeProduct[]): HomeMenuSection[] {
  const sections = new Map<string, Map<string, number>>();
  products.forEach((product) => {
    const parent = (product.mainCategory || product.category || 'Divers').trim();
    const child = (product.category || parent).trim();
    if (!sections.has(parent)) sections.set(parent, new Map());
    const children = sections.get(parent)!;
    children.set(child, (children.get(child) || 0) + 1);
  });

  return [...sections.entries()]
    .map(([label, children]) => ({
      label,
      count: [...children.values()].reduce((total, value) => total + value, 0),
      children: [...children.entries()]
        .map(([childLabel, count]) => ({ label: childLabel, count }))
        .sort((a, b) => b.count - a.count),
    }))
    .sort((a, b) => b.count - a.count);
}
