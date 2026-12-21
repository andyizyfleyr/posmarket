'use client';

import { useMemo } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  Banknote,
  BookOpen,
  Car,
  Droplets,
  Dumbbell,
  FlaskConical,
  Laptop,
  Package,
  Puzzle,
  ShieldCheck,
  Shirt,
  ShoppingBasket,
  Sofa,
  Store,
  Tag,
  Truck,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { HomepageLayout } from '@/lib/homepage-layout';
import type { StoreData } from '@/types';
import { HomeFloor, HomeFloorSkeleton } from './HomeFloor';
import { HomeHero, type HeroSlide } from './HomeHero';
import type { HomeMenuSection, HomeProduct } from './home-ui';
import { HOME_CONTAINER, formatXof } from './home-ui';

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

/** Motifs de recherche utilisés pour les allées éditoriales. */
const CURATED_FLOORS: Array<{
  id: string;
  title: string;
  subtitle: string;
  keyword: string;
  test: RegExp;
}> = [
  {
    id: 'huiles',
    title: 'Huiles essentielles',
    subtitle: 'Distillation, cosmétique et soins capillaires — au litre ou au détail',
    keyword: 'huile',
    test: /huile/i,
  },
  {
    id: 'poudres',
    title: 'Poudres cosmétiques',
    subtitle: 'Argiles, poudres de plante et actifs — matière première prête à formuler',
    keyword: 'poudre',
    test: /poudre/i,
  },
  {
    id: 'emballage',
    title: 'Emballage & flacons',
    subtitle: 'Pots, boîtes et couvercles par douzaine, livrés au dépôt',
    keyword: 'boîte',
    test: /bo[îi]te|flacon|pot\b|couvercle|emballage|bouteille/i,
  },
  {
    id: 'soins',
    title: 'Soins & beauté',
    subtitle: 'Sérums, crèmes et actifs finis, prêts à la revente',
    keyword: 'soin',
    test: /soin|sérum|serum|cr[èe]me|beauté|lotion|gel/i,
  },
];

/**
 * Icône de repli par grande famille de catégorie : un pictogramme sobre du jeu
 * Lucide, jamais un emoji — le rendu reste identique d'un système à l'autre.
 */
function categoryIcon(category: string): LucideIcon {
  const value = category.toLowerCase();
  if (value.includes('huile')) return Droplets;
  if (value.includes('poudre') || value.includes('cosmétique') || value.includes('beauté')) return FlaskConical;
  if (value.includes('emballage') || value.includes('conditionnement') || value.includes('flacon')) return Package;
  if (value.includes('électronique') || value.includes('high-tech') || value.includes('informatique')) return Laptop;
  if (value.includes('mode') || value.includes('vêtement') || value.includes('habillement')) return Shirt;
  if (value.includes('épicerie') || value.includes('restauration') || value.includes('alimentaire')) return ShoppingBasket;
  if (value.includes('mobilier') || value.includes('maison') || value.includes('décoration')) return Sofa;
  if (value.includes('auto') || value.includes('moto')) return Car;
  if (value.includes('sport') || value.includes('loisir')) return Dumbbell;
  if (value.includes('bricolage') || value.includes('outillage') || value.includes('quincaillerie')) return Wrench;
  if (value.includes('livre') || value.includes('papeterie')) return BookOpen;
  if (value.includes('jouet') || value.includes('enfant')) return Puzzle;
  return Tag;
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
 * Page d'accueil de la place de marché.
 *
 * Architecture en « étages » : bandeau d'accès rapides, carrousel, offres
 * express, allées par matière (huiles, poudres, emballage), meilleures ventes,
 * nouveautés, promotions, boutiques partenaires, puis une allée par catégorie
 * principale. Chaque étage est masquable depuis l'administration
 * (`HomepageLayout`), et le dernier bouton ouvre le catalogue complet.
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

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    catalog.forEach((product) => {
      const key = product.mainCategory || product.category || 'Divers';
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    return counts;
  }, [catalog]);

  const bestSellers = useMemo(() => sortBySales(catalog.filter((p) => (p.salesCount || 0) > 0)), [catalog]);
  const newArrivals = useMemo(() => sortByNewness(catalog), [catalog]);
  const promotions = useMemo(
    () => catalog.filter((product) => (product.originalPrice || 0) > product.price),
    [catalog],
  );
  const expressDeals = useMemo(() => {
    const online = catalog.filter((product) => product.stock > 0);
    return [...online].sort((a, b) => a.price - b.price).slice(0, 18);
  }, [catalog]);

  const curatedSections = useMemo(
    () =>
      CURATED_FLOORS.map((floor) => ({
        ...floor,
        items: sortBySales(catalog.filter((product) => floor.test.test(`${product.category || ''} ${product.name}`))),
      })).filter((floor) => floor.items.length >= 3),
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
      .filter((floor) => floor.items.length >= 3);
  }, [catalog, layout.categoriesEnabled, layout.categoryHidden, layout.categoryOrder]);

  /** Boutiques partenaires : celles qui publient le plus de produits. */
  const partners = useMemo(
    () =>
      stores
        .map((store) => ({
          id: store.id || store.slug || store.name,
          slug: store.slug || store.id || '',
          name: store.settings?.name || store.name || 'Boutique',
          logo: store.settings?.logo || '',
          count: (store.products || []).filter((product) => product.isOnline !== false).length,
          verified: Boolean(store.isVerified),
        }))
        .filter((store) => store.count > 0 && store.slug)
        .sort((a, b) => b.count - a.count)
        .slice(0, 10),
    [stores],
  );

  const quickCategories = useMemo(
    () =>
      [...categoryCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([label, count]) => ({ label, count })),
    [categoryCounts],
  );

  const cheapestPrice = useMemo(() => {
    const prices = catalog.map((product) => product.price).filter((price) => price > 0);
    return prices.length > 0 ? Math.min(...prices) : 0;
  }, [catalog]);

  const hasCatalog = catalog.length > 0;
  const showSkeletons = loading && !hasCatalog;

  return (
    <div className="bg-[#f5f5f5] pb-6">
      {/* Accès rapides : la densité d'Alibaba, sans image à charger. */}
      {quickCategories.length > 0 && (
        <nav aria-label="Accès rapides par catégorie" className="border-b border-[#ececec] bg-white">
          {/* Grille, jamais de rail horizontal : sur téléphone les cinq dernières
              catégories étaient hors écran et donc invisibles. */}
          <div
            className={`${HOME_CONTAINER} grid grid-cols-4 gap-x-1 gap-y-2 py-2.5 sm:grid-cols-5 lg:flex lg:justify-between lg:gap-2`}
          >
            {quickCategories.map((category) => {
              const Icon = categoryIcon(category.label);
              return (
                <button
                  key={category.label}
                  type="button"
                  onClick={() => onSelectCategory(category.label)}
                  className="group flex min-w-0 flex-col items-center gap-1 rounded-md px-1 py-1 text-center transition-colors hover:bg-[#fff4ef] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000] lg:flex-1"
                >
                  <span
                    aria-hidden="true"
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-[#fff4ef] text-[#d64000] transition-colors group-hover:bg-[#ffe2d3]"
                  >
                    <Icon size={17} strokeWidth={1.9} />
                  </span>
                  <span className="line-clamp-2 text-[11px] leading-tight text-[#333333] group-hover:text-[#d64000]">
                    {category.label}
                  </span>
                  <span className="text-[10px] tabular-nums text-[#767676]">{category.count}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {layout.hero && slides.length > 0 && <HomeHero slides={slides} onNavigate={onNavigate} />}

      {/* Bandeau de réassurance : paiement, livraison, vérification. */}
      <div className="border-y border-[#ececec] bg-white">
        <div className={`${HOME_CONTAINER} grid grid-cols-2 gap-x-4 gap-y-2 py-2.5 sm:grid-cols-4`}>
          {[
            { icon: Truck, title: 'Livraison express', text: 'Cotonou le jour même' },
            { icon: Banknote, title: 'Mobile Money', text: 'Paiement sécurisé' },
            { icon: BadgeCheck, title: 'Fournisseurs vérifiés', text: 'Boutiques contrôlées' },
            { icon: ShieldCheck, title: 'Prix de gros', text: 'Dès 12 pièces' },
          ].map(({ icon: Icon, title, text }) => (
            <div key={title} className="flex items-center gap-2">
              <Icon size={18} className="shrink-0 text-[#d64000]" aria-hidden="true" />
              <p className="min-w-0 leading-tight">
                <span className="block text-[12px] font-semibold text-[#222222]">{title}</span>
                <span className="block text-[11px] text-[#767676]">{text}</span>
              </p>
            </div>
          ))}
        </div>
      </div>

      {showSkeletons ? (
        <>
          <HomeFloorSkeleton />
          <HomeFloorSkeleton />
          <HomeFloorSkeleton />
        </>
      ) : (
        <>
          {expressDeals.length > 0 && (
            <div className="bg-white">
              <HomeFloor
                id="express"
                title="Offres express"
                subtitle={
                  cheapestPrice > 0
                    ? `À partir de ${formatXof(cheapestPrice)} — stock disponible, expédition immédiate`
                    : 'Stock disponible, expédition immédiate'
                }
                items={expressDeals}
                limit={6}
                onSeeAll={onShowFullCatalog}
                onOpen={onOpenProduct}
                onQuickAdd={onQuickAdd}
                eager
              />
            </div>
          )}

          {curatedSections.map((floor) => (
            <div key={floor.id} className="bg-white">
              <HomeFloor
                id={`floor-${floor.id}`}
                title={floor.title}
                subtitle={floor.subtitle}
                items={floor.items}
                limit={6}
                onSeeAll={() => onSearchKeyword(floor.keyword)}
                onOpen={onOpenProduct}
                onQuickAdd={onQuickAdd}
              />
            </div>
          ))}

          {layout.bestSellers && bestSellers.length > 0 && (
            <div className="bg-white">
              <HomeFloor
                id="best-sellers"
                title="Meilleures ventes"
                subtitle="Les références les plus commandées par les revendeurs"
                items={bestSellers}
                limit={6}
                onSeeAll={onShowFullCatalog}
                onOpen={onOpenProduct}
                onQuickAdd={onQuickAdd}
              />
            </div>
          )}

          {/* Bandeau vendeur : respiration entre deux étages de produits. */}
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

          {layout.promotions && promotions.length > 0 && (
            <div className="bg-white">
              <HomeFloor
                id="promotions"
                title="Promotions"
                subtitle="Prix barrés : la remise est appliquée au panier"
                items={promotions}
                limit={6}
                onSeeAll={onShowFullCatalog}
                onOpen={onOpenProduct}
                onQuickAdd={onQuickAdd}
              />
            </div>
          )}

          {layout.newArrivals && newArrivals.length > 0 && (
            <div className="bg-white">
              <HomeFloor
                id="new-arrivals"
                title="Nouveautés"
                subtitle="Les derniers arrivages publiés par les fournisseurs"
                items={newArrivals}
                limit={6}
                onSeeAll={onShowFullCatalog}
                onOpen={onOpenProduct}
                onQuickAdd={onQuickAdd}
              />
            </div>
          )}

          {categoryFloors.map((floor) => (
            <div key={floor.label} className="bg-white">
              <HomeFloor
                id={`cat-${floor.label.replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase()}`}
                title={floor.label}
                subtitle={`${floor.items.length} référence${floor.items.length > 1 ? 's' : ''} disponibles`}
                items={floor.items}
                limit={6}
                onSeeAll={() => onSelectCategory(floor.label)}
                onOpen={onOpenProduct}
                onQuickAdd={onQuickAdd}
              />
            </div>
          ))}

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
                            <span className="min-w-0 line-clamp-2 text-[13px] font-semibold leading-tight text-[#222222]">{store.name}</span>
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

          {/* Pied de page éditorial : l'accès au catalogue complet. */}
          <div className={`${HOME_CONTAINER} pb-2 pt-4`}>
            <div className="flex flex-col items-center gap-2 rounded-xl border border-[#ececec] bg-white px-4 py-5 text-center">
              <p className="text-[16px] font-semibold text-[#222222] lg:text-[20px]">
                {hasCatalog ? 'Tout le catalogue PosMarket' : 'Le catalogue arrive'}
              </p>
              <p className="max-w-xl text-[12px] leading-relaxed text-[#666666] lg:text-[14px]">
                {hasCatalog
                  ? 'Parcourez les références par catégorie, filtrez par fournisseur ou par unité de vente, et commandez au détail comme en gros.'
                  : 'Aucune boutique ne publie encore de produit. Les nouveaux arrivages apparaîtront ici dès leur mise en ligne.'}
              </p>
              <button
                type="button"
                onClick={onShowFullCatalog}
                className="mt-1 flex items-center gap-1.5 rounded-full bg-[#d64000] px-5 py-2.5 text-[13px] font-bold text-white transition-colors hover:bg-[#cc3d00] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000] focus-visible:ring-offset-2"
              >
                Voir les {catalog.length} produits
                <ArrowRight size={15} aria-hidden="true" />
              </button>
            </div>
          </div>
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
