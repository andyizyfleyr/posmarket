'use client';

import { useMemo } from 'react';
import { BadgeCheck, ChevronRight, Store } from 'lucide-react';
import type { HomepageLayout } from '@/lib/homepage-layout';
import type { StoreData } from '@/types';
import { HomeFloor, HomeFloorSkeleton } from './HomeFloor';
import { DeferredRow } from './DeferredRow';
import { HomeHero, type HeroSlide } from './HomeHero';
import type { HomeMenuSection, HomeProduct } from './home-ui';
import { HOME_CONTAINER } from './home-ui';
import { isDigitalProduct } from '@/utils';

interface MarketplaceHomeProps {
  products: HomeProduct[];
  stores: StoreData[];
  layout: HomepageLayout;
  loading: boolean;
  slides?: HeroSlide[];
  onOpenProduct: (product: HomeProduct) => void;
  onQuickAdd: (product: HomeProduct) => void;
  /** Achat direct d'un fichier : ouvre le choix du moyen de paiement. */
  onBuyNow?: (product: HomeProduct) => void;
  onSelectStore: (slug: string) => void;
  onNavigate: (href: string) => void;
}

/**
 * Longueur d'une allée sur téléphone : le carrousel ne doit pas s'arrêter au
 * bout de trois gestes, on veut pouvoir faire défiler au moins vingt produits.
 * Le reste du classement est derrière « Voir tout ».
 */
const MOBILE_FLOOR_SIZE = 20;
/** Cartes de la grille à partir de la tablette (3 puis 6 colonnes). */
const DESKTOP_FLOOR_SIZE = 6;
/**
 * Seuil des sections transversales (meilleures ventes, promotions, nouveautés) :
 * une catégorie réelle, elle, s'affiche dès son premier produit publié.
 */
const MIN_ITEMS = 3;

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
      /** Absent sur les allées de catégorie : elles n'affichent pas de titre. */
      title?: string;
      items: HomeProduct[];
      onSeeAll?: () => void;
      eager?: boolean;
    };

/**
 * Page d'accueil de la place de marché.
 *
 * Architecture en « étages » : carrousel, offres express, allées par matière
 * (huiles, poudres, emballage, soins), meilleures ventes, bandeau vendeur,
 * promotions, nouveautés, allées par catégorie, boutiques partenaires.
 *
 * **Chaque étage tient son propre classement.** Une même fiche peut donc
 * figurer dans « Les plus vendus » et dans « Les mieux notés » : c'est ce que
 * ces titres promettent. En revanche, un étage ne montre jamais deux fois le
 * même nom (doublons de catalogue), et un étage qui tombe sous trois produits
 * n'est pas rendu.
 */
export function MarketplaceHome({
  products,
  stores,
  layout,
  loading,
  slides = [],
  onOpenProduct,
  onQuickAdd,
  onBuyNow,
  onSelectStore,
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
        /*
         * Accueil = biens et plats. Un fichier numérique ne s'y affiche pas :
         * il se découvre sur la vitrine de sa boutique, dans le catalogue et
         * sur sa fiche produit — là où le bouton d'achat direct existe.
         */
        .filter((product) => !isDigitalProduct(product) && product.price > 0)
        .map((product) =>
          verifiedStoreIds.has(product.storeId) ? { ...product, storeVerified: true } : product,
        ),
    [products, verifiedStoreIds],
  );

  const bestSellers = useMemo(
    () => sortBySales(catalog.filter((p) => (p.salesCount || 0) > 0)),
    [catalog],
  );

  /**
   * Les mieux notés : note moyenne décroissante, puis nombre d'avis. Les fiches
   * qui ont un vrai socle d'avis (trois et plus) passent devant celles notées
   * sur un ou deux avis seulement — la note veut alors dire quelque chose — et
   * ces dernières complètent la rangée quand le socle ne suffit pas à la remplir.
   */
  const topRated = useMemo(() => {
    const rated = catalog.filter(
      (product) => (product.rating || 0) > 0 && (product.reviewCount || 0) > 0,
    );
    const compare = (a: HomeProduct, b: HomeProduct) => {
      const rating = (b.rating || 0) - (a.rating || 0);
      if (rating !== 0) return rating;
      const reviews = (b.reviewCount || 0) - (a.reviewCount || 0);
      if (reviews !== 0) return reviews;
      return (b.salesCount || 0) - (a.salesCount || 0);
    };
    const solid = rated.filter((product) => (product.reviewCount || 0) >= 3).sort(compare);
    const thin = rated.filter((product) => (product.reviewCount || 0) < 3).sort(compare);
    return [...solid, ...thin];
  }, [catalog]);

  /** Les plus consultés : nombre de vues du produit, décroissant. */
  const mostViewed = useMemo(
    () => [...catalog.filter((product) => (product.views || 0) > 0)].sort((a, b) => (b.views || 0) - (a.views || 0)),
    [catalog],
  );
  const newArrivals = useMemo(() => sortByNewness(catalog), [catalog]);
  const promotions = useMemo(
    () => catalog.filter((product) => (product.originalPrice || 0) > product.price),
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
    const labels = [...order, ...rest];

    return labels
      .map((label) => ({ label, items: sortBySales(groups.get(label) || []) }))
      .filter((floor) => floor.items.length > 0);
  }, [catalog, layout.categoriesEnabled, layout.categoryHidden, layout.categoryOrder]);

  /**
   * Étages de l'accueil, dans l'ordre d'affichage :
   * 1. les classements réels (les plus vendus, les mieux notés, les plus
   *    consultés) — ils passent en premier pour rester les vrais sommets ;
   * 2. promotions et nouveautés, qui parlent du moment présent ;
   * 3. **une allée par catégorie réelle du catalogue**, dans l'ordre choisi
   *    dans l'administration ;
   * 4. rien d'autre : pas de bandeau publicitaire intercalé.
   *
   * Aucun thème inventé côté code : tout sort des données publiées par les
   * vendeurs. Deux fiches homonymes ne sont montrées qu'une fois par étage.
   */
  const rows = useMemo<HomeRow[]>(() => {
    const rows: HomeRow[] = [];

    /**
     * Les `MOBILE_FLOOR_SIZE` premiers produits du classement de l'allée, sans
     * doublon de nom à l'intérieur de la rangée.
     *
     * On ne retire plus les fiches déjà posées plus haut : c'était le prix à
     * payer pour tenir vingt cartes par carrousel. Avec un catalogue de quelques
     * centaines de produits et une dizaine de rangées, réserver chaque fiche à
     * une seule rangée vidait les allées du bas **et** faisait commencer « Les
     * mieux notés » par des fiches à un seul avis, une fois les mieux notées
     * consommées par la rangée précédente. Chaque rangée porte donc son propre
     * classement, comme son titre l'annonce.
     */
    const take = (items: HomeProduct[]) => {
      const picked: HomeProduct[] = [];
      const inRow = new Set<string>();
      for (const product of items) {
        if (picked.length >= MOBILE_FLOOR_SIZE) break;
        const key = productKey(product.name);
        if (!key || inRow.has(key)) continue;
        inRow.add(key);
        picked.push(product);
      }
      return picked;
    };

    const add = (
      id: string,
      title: string | undefined,
      items: HomeProduct[],
      /** Page du classement, ouverte par « Voir tout ». */
      listHref?: string,
    ) => {
      const fresh = take(items);
      if (fresh.length < MIN_ITEMS) return;
      // Une rangée qui montre déjà tout son contenu ne promet pas de suite :
      // sans cette garde, « Voir tout » s'affichait sur des listes complètes
      // de trois ou quatre produits.
      const hasMore = items.length > fresh.length;
      rows.push({
        type: 'floor',
        id,
        title,
        items: fresh,
        onSeeAll: hasMore && listHref ? () => onNavigate(listHref) : undefined,
      });
    };

    /** Classements : ils passent en premier pour rester les vrais sommets. */
    if (layout.bestSellers) add('best-sellers', 'Les plus vendus', bestSellers, '/liste/plus-vendus');
    add('top-rated', 'Les mieux notés', topRated, '/liste/mieux-notes');
    add('most-viewed', 'Les plus consultés', mostViewed, '/liste/plus-consultes');

    /**
     * Promotions et nouveautés juste derrière les classements : ce sont les
     * deux seules rangées qui parlent du moment présent, elles ne peuvent pas
     * finir en pied de page, après toutes les catégories.
     */
    if (layout.promotions) add('promotions', 'Promotions', promotions, '/liste/promotions');
    if (layout.newArrivals) add('new-arrivals', 'Nouveautés', newArrivals, '/liste/nouveautes');

    /**
     * Une allée par catégorie réelle, dès le premier produit publié — mais
     * sans titre : sur l'accueil, les catégories se lisent dans les produits,
     * pas dans un sommaire. La navigation par catégorie reste dans l'en-tête.
     */
    categoryFloors.forEach((floor) => {
      const fresh = take(floor.items);
      if (fresh.length === 0) return;
      rows.push({
        type: 'floor',
        id: `cat-${anchorFromLabel(floor.label)}`,
        items: fresh,
      });
    });

    return rows;
  }, [
    bestSellers,
    categoryFloors,
    layout.bestSellers,
    layout.newArrivals,
    layout.promotions,
    mostViewed,
    newArrivals,
    onNavigate,
    promotions,
    topRated,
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
          {/* Les deux premières rangées partent avec la page : elles forment ce
              que l'acheteur voit en arrivant. Les suivantes se montent à
              l'approche de l'écran, sans changer d'un pixel leur contenu. */}
          {rows.map((row, index) => (
            <DeferredRow key={row.id} immediate={index < 2} index={index} className="bg-white">
              <HomeFloor
                id={row.id}
                title={row.title}
                items={row.items}
                desktopLimit={DESKTOP_FLOOR_SIZE}
                onSeeAll={row.onSeeAll}
                onOpen={onOpenProduct}
                onQuickAdd={onQuickAdd}
                onBuyNow={onBuyNow}
                eager={row.eager}
              />
            </DeferredRow>
          ))}

          {layout.partners && partners.length > 0 && (
            <section aria-labelledby="partners-title" className="py-3.5 lg:py-6">
              <div className={HOME_CONTAINER}>
                <div className="mb-3 flex items-end justify-between gap-4">
                  <h2
                    id="partners-title"
                    className="text-[15px] font-semibold leading-tight tracking-[-0.01em] text-[#222222] sm:text-[16px] lg:text-[19px]"
                  >
                    Boutiques partenaires
                  </h2>
                  <div className="flex shrink-0 items-center gap-2.5">
                    <span className="hidden text-[14px] text-[#767676] sm:inline">
                      {partners.length} boutique{partners.length > 1 ? 's' : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => onNavigate('/boutiques')}
                      aria-label="Voir toutes les boutiques"
                      className="-my-2 flex h-10 items-center gap-0.5 rounded px-2 text-[12px] font-medium text-[#666666] transition-colors hover:text-[#d64000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000] lg:text-[14px]"
                    >
                      Voir tout
                      <ChevronRight size={15} aria-hidden="true" />
                    </button>
                  </div>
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
