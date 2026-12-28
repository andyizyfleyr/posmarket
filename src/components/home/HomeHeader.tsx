'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ChevronDown, Grid2X2, Heart, Menu, Package, ShoppingCart, Store, User, X } from 'lucide-react';
import { HOME_CONTAINER, type HomeMenuSection } from './home-ui';
import { HomeSearchBar, type SearchSuggestion } from './HomeSearchBar';

interface HomeHeaderProps {
  /** Catégories principales présentes dans le catalogue (ordre d'affichage). */
  categories: string[];
  /** Arborescence du méga-menu (catégorie → sous-catégories). */
  menu: HomeMenuSection[];
  /** Suggestions rapides affichées sous le champ de recherche. */
  quickSuggestions: string[];
  searchTerm: string;
  onSearchTermChange: (value: string) => void;
  onSearchSubmit: (term: string) => void;
  /** Vide le champ et la recherche en cours. */
  onClearSearch: () => void;
  /** Recherche serveur en cours : la barre affiche un indicateur. */
  searching?: boolean;
  /** Suggestions de produits affichées sous le champ pendant la frappe. */
  suggestions?: SearchSuggestion[];
  /** Recherches récentes, proposées quand le champ est vide. */
  recentSearches?: string[];
  onClearRecentSearches?: () => void;
  onSelectCategory: (category: string) => void;
  onSelectSubCategory: (category: string, subCategory: string) => void;
  onOpenAccount: () => void;
  onOpenCart: () => void;
  onOpenSeller: () => void;
  onOpenHelp: () => void;
  /** « Commander en gros » : la page des tarifs dégressifs. */
  onOpenWholesale: () => void;
  cartCount: number;
  user: { name: string; avatarUrl?: string | null } | null;
  /** Vrai pendant le premier chargement : l'en-tête reste utilisable. */
  loading?: boolean;
}

/**
 * En-tête du marché : 40 px de barre de navigation + 80 px de rangée
 * principale = 120 px, collé en haut (z-index 900).
 *
 * La recherche est au centre : un seul champ large, bouton d'encre, et
 * suggestions rapides dessous. Le fond
 * décoratif est en `pointer-events: none` : il ne vole jamais un clic.
 */
export function HomeHeader({
  categories,
  menu,
  quickSuggestions,
  searchTerm,
  onSearchTermChange,
  onSearchSubmit,
  onClearSearch,
  searching = false,
  suggestions = [],
  recentSearches = [],
  onClearRecentSearches,
  onSelectCategory,
  onSelectSubCategory,
  onOpenAccount,
  onOpenCart,
  onOpenSeller,
  onOpenHelp,
  onOpenWholesale,
  cartCount,
  user,
  loading = false,
}: HomeHeaderProps) {
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const closeTimer = useRef<number | null>(null);
  const panelId = useId();

  // Fermeture au clavier : Échap referme le méga-menu et sort du champ.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpenMenu(null);
      setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const scheduleClose = () => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setOpenMenu(null), 140);
  };
  const cancelClose = () => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };

  /** Validation de la barre : le terme retenu arrive en argument. */
  const submit = (value: string) => {
    const term = value.trim();
    if (term.length < 2) {
      inputRef.current?.focus();
      return;
    }
    onSearchSubmit(term);
    inputRef.current?.blur();
  };

  const activeSection = menu.find((section) => section.label === openMenu) || null;

  return (
    /*
     * En-tête collant **sans** `backdrop-blur` : le fond est déjà blanc à 98 %,
     * le flou ne se voyait pas, mais il forçait le navigateur à recalculer un
     * flou de tout l'arrière-plan à chaque image pendant le défilement — le
     * poste le plus coûteux sur un téléphone d'entrée de gamme. Un blanc opaque
     * donne exactement le même rendu, sans le coût.
     */
    <header className="sticky top-0 z-[900] border-b border-[#ececec] bg-white shadow-[0_1px_0_rgba(0,0,0,0.02)]">
      <div className={`${HOME_CONTAINER} relative`}>
        {/* Fond décoratif discret derrière la zone de recherche. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-1/2 hidden w-[620px] -translate-x-1/2 opacity-70 lg:block"
          style={{
            background:
              'radial-gradient(60% 120% at 50% 0%, rgba(17,17,17,0.06) 0%, rgba(17,17,17,0) 70%)',
          }}
        />

        {/* Rangée principale : 80 px */}
        <div className="relative flex h-[68px] items-center gap-3 lg:h-20 lg:gap-5">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((open) => !open)}
            className="-ml-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[#333333] transition-colors hover:bg-[#f5f5f5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236] lg:hidden"
            aria-expanded={mobileMenuOpen}
            aria-controls={`${panelId}-mobile`}
            aria-label={mobileMenuOpen ? 'Fermer les catégories' : 'Ouvrir les catégories'}
          >
            {mobileMenuOpen ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}
          </button>

          <Link
            href="/"
            className="flex shrink-0 items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236]"
            aria-label="PosMarket — retour à l'accueil"
          >
            <Image
              src="/logo-trimmed.png"
              alt="PosMarket"
              width={1767}
              height={401}
              priority
              unoptimized
              className="h-6 w-auto lg:h-8"
            />
          </Link>

          {/* Recherche : au centre, la pièce maîtresse de l'en-tête. */}
          <div className="hidden min-w-0 flex-1 lg:block">
            <HomeSearchBar
              variant="desktop"
              term={searchTerm}
              onTermChange={onSearchTermChange}
              onSubmit={submit}
              onClear={onClearSearch}
              suggestions={suggestions}
              recentSearches={recentSearches}
              searching={searching}
              onClearRecentSearches={onClearRecentSearches}
            />

            {quickSuggestions.length > 0 && (
              <ul className="mt-1.5 flex items-center gap-2 overflow-hidden text-[12px] text-[#767676]">
                <li className="shrink-0 text-[#666666]">Tendances&nbsp;:</li>
                {quickSuggestions.slice(0, 5).map((suggestion) => (
                  <li key={suggestion} className="shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        onSearchTermChange(suggestion);
                        submit(suggestion);
                      }}
                      className="rounded px-1 transition-colors hover:text-[#2e3236] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236]"
                    >
                      {suggestion}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Actions de droite */}
          <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={onOpenSeller}
              className="hidden items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-semibold text-[#333333] transition-colors hover:bg-[#f5f5f5] hover:text-[#2e3236] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236] md:flex"
            >
              <Store size={17} aria-hidden="true" />
              Vendre
            </button>

            <button
              type="button"
              onClick={onOpenHelp}
              className="hidden items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-semibold text-[#333333] transition-colors hover:bg-[#f5f5f5] hover:text-[#2e3236] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236] xl:flex"
            >
              Aide
            </button>

            <span className="mx-1 hidden h-6 w-px bg-[#ececec] xl:block" aria-hidden="true" />

            <button
              type="button"
              onClick={onOpenAccount}
              className="flex items-center gap-2 rounded-lg px-2 py-2 text-[13px] font-semibold text-[#333333] transition-colors hover:bg-[#f5f5f5] hover:text-[#2e3236] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236]"
              aria-label={user ? `Mon compte — ${user.name}` : 'Se connecter ou créer un compte'}
            >
              {user?.avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- avatar distant, déjà redimensionné à la source
                <img
                  src={user.avatarUrl}
                  alt=""
                  width={26}
                  height={26}
                  loading="lazy"
                  decoding="async"
                  className="h-[26px] w-[26px] rounded-full object-cover"
                />
              ) : (
                <User size={19} aria-hidden="true" />
              )}
              <span className="hidden max-w-[110px] truncate xl:inline">
                {user ? user.name : 'Se connecter'}
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenCart}
              className="relative flex h-10 items-center gap-2 rounded-lg px-2.5 text-[13px] font-semibold text-[#333333] transition-colors hover:bg-[#f5f5f5] hover:text-[#2e3236] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236]"
              aria-label={cartCount > 0 ? `Panier, ${cartCount} article(s)` : 'Panier, vide'}
            >
              <span className="relative">
                <ShoppingCart size={20} aria-hidden="true" />
                {cartCount > 0 && (
                  <span className="absolute -right-2 -top-2 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-[#2e3236] px-1 text-[10px] font-semibold tabular-nums text-white">
                    {cartCount > 99 ? '99+' : cartCount}
                  </span>
                )}
              </span>
              <span className="hidden xl:inline">Panier</span>
            </button>
          </div>
        </div>

        {/* Recherche mobile : pleine largeur, sous la rangée principale. Les
            marges négatives annulent le padding du conteneur pour que la barre
            touche les deux bords de l'écran. */}
        <div className="-mx-4 pb-2 sm:-mx-6 md:-mx-8 lg:hidden">
          <HomeSearchBar
            variant="mobile"
            term={searchTerm}
            onTermChange={onSearchTermChange}
            onSubmit={submit}
            onClear={onClearSearch}
            suggestions={suggestions}
            recentSearches={recentSearches}
            searching={searching}
            onClearRecentSearches={onClearRecentSearches}
          />
        </div>

        {/* Navigation catégories : 40 px, méga-menu au survol et au clavier. */}
        <nav
          aria-label="Catégories du marché"
          className="relative hidden h-10 items-center gap-1 lg:flex"
          onMouseLeave={scheduleClose}
        >
          <button
            type="button"
            className="flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-[#f5f5f5] px-3 text-[13px] font-semibold text-[#3a4046] transition-colors hover:bg-[#f5f5f5] hover:text-[#2e3236] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236]"
            aria-expanded={openMenu === '__all__'}
            aria-controls={`${panelId}-all`}
            onMouseEnter={() => {
              cancelClose();
              setOpenMenu('__all__');
            }}
            onFocus={() => {
              cancelClose();
              setOpenMenu('__all__');
            }}
          >
            <Grid2X2 size={14} aria-hidden="true" />
            Toutes les catégories
            <ChevronDown size={13} aria-hidden="true" className="text-[#767676]" />
          </button>

          <span className="mx-1 h-4 w-px bg-[#ececec]" aria-hidden="true" />

          {categories.slice(0, 7).map((category) => (
            <button
              key={category}
              type="button"
              onMouseEnter={() => {
                cancelClose();
                setOpenMenu(category);
              }}
              onFocus={() => {
                cancelClose();
                setOpenMenu(category);
              }}
              onClick={() => onSelectCategory(category)}
              className="flex h-8 shrink-0 items-center rounded-md px-2.5 text-[13px] text-[#333333] transition-colors hover:bg-[#f5f5f5] hover:text-[#2e3236] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236]"
              aria-expanded={openMenu === category}
              aria-controls={`${panelId}-${category}`}
            >
              {category}
            </button>
          ))}
        </nav>
      </div>

      {/* Panneau du méga-menu : au-dessus du contenu, sous l'en-tête collant. */}
      {activeSection && (
        <div
          id={`${panelId}-${activeSection.label}`}
          className="absolute left-0 right-0 top-full hidden border-t border-[#ececec] bg-white shadow-[0_18px_40px_-24px_rgba(0,0,0,0.35)] lg:block"
          onMouseEnter={cancelClose}
          onMouseLeave={scheduleClose}
        >
          <div className={`${HOME_CONTAINER} grid grid-cols-4 gap-8 py-6`}>
            <div>
              <p className="mb-3 text-[12px] font-semibold uppercase tracking-wide text-[#767676]">
                {activeSection.label}
              </p>
              <ul className="space-y-1.5">
                {activeSection.children.slice(0, 8).map((child) => (
                  <li key={child.label}>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectSubCategory(activeSection.label, child.label);
                        setOpenMenu(null);
                      }}
                      className="flex w-full items-baseline justify-between gap-3 rounded px-1 py-1 text-left text-[14px] text-[#333333] transition-colors hover:text-[#2e3236] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236]"
                    >
                      <span className="truncate">{child.label}</span>
                      <span className="shrink-0 text-[12px] tabular-nums text-[#767676]">
                        {child.count}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            <div className="col-span-2 border-l border-[#f0f0f0] pl-8">
              <p className="mb-3 text-[12px] font-semibold uppercase tracking-wide text-[#767676]">
                Accès rapides
              </p>
              <div className="grid grid-cols-2 gap-x-6 gap-y-1.5">
                <button
                  type="button"
                  onClick={() => onSelectCategory(activeSection.label)}
                  className="text-left text-[14px] text-[#333333] transition-colors hover:text-[#2e3236] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236]"
                >
                  Voir toute la catégorie
                </button>
                <button
                  type="button"
                  onClick={onOpenSeller}
                  className="text-left text-[14px] text-[#333333] transition-colors hover:text-[#2e3236] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236]"
                >
                  Devenir fournisseur
                </button>
                <button
                  type="button"
                  onClick={onOpenWholesale}
                  className="text-left text-[14px] text-[#333333] transition-colors hover:text-[#2e3236] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236]"
                >
                  Commander en gros
                </button>
                <button
                  type="button"
                  onClick={onOpenCart}
                  className="text-left text-[14px] text-[#333333] transition-colors hover:text-[#2e3236] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236]"
                >
                  Reprendre mon panier
                </button>
              </div>
            </div>

            <div className="rounded-xl bg-[#f5f5f5] p-4">
              <p className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-[#2e3236]">
                <Package size={13} aria-hidden="true" /> Express
              </p>
              <p className="mt-1.5 text-[13px] leading-snug text-[#333333]">
                Livraison le jour même à Cotonou pour toute commande validée avant 18 h.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Panneau « toutes les catégories » : la liste complète, en colonnes. */}
      {openMenu === '__all__' && (
        <div
          id={`${panelId}-all`}
          className="absolute left-0 right-0 top-full hidden border-t border-[#ececec] bg-white shadow-[0_18px_40px_-24px_rgba(0,0,0,0.35)] lg:block"
          onMouseEnter={cancelClose}
          onMouseLeave={scheduleClose}
        >
          <div className={`${HOME_CONTAINER} grid grid-cols-4 gap-x-8 gap-y-2 py-6`}>
            {menu.map((section) => (
              <button
                key={section.label}
                type="button"
                onClick={() => {
                  onSelectCategory(section.label);
                  setOpenMenu(null);
                }}
                className="flex items-baseline justify-between gap-2 rounded px-1 py-1.5 text-left text-[14px] text-[#333333] transition-colors hover:bg-[#f5f5f5] hover:text-[#2e3236] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236]"
              >
                <span className="truncate">{section.label}</span>
                <span className="shrink-0 text-[12px] tabular-nums text-[#767676]">{section.count}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Menu mobile : catégories et raccourcis, en tiroir sous l'en-tête. */}
      {mobileMenuOpen && (
        <div
          id={`${panelId}-mobile`}
          className="max-h-[70vh] overflow-y-auto border-t border-[#ececec] bg-white px-4 pb-5 pt-3 lg:hidden"
        >
          {/* Tendances : sur ordinateur elles vivent sous le champ de recherche,
              sur mobile elles étaient absentes — elles sont ici, en clair. */}
          {quickSuggestions.length > 0 && (
            <div className="mb-3">
              <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-[#767676]">
                Recherches tendance
              </p>
              <ul className="flex flex-wrap gap-1.5">
                {quickSuggestions.slice(0, 5).map((suggestion) => (
                  <li key={suggestion}>
                    <button
                      type="button"
                      onClick={() => {
                        onSearchTermChange(suggestion);
                        submit(suggestion);
                        setMobileMenuOpen(false);
                      }}
                      className="rounded-full border border-[#ececec] bg-[#f7f7f7] px-3 py-1.5 text-[12px] text-[#333333] transition-colors hover:border-[#2e3236] hover:text-[#2e3236] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236]"
                    >
                      {suggestion}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <p className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-[#767676]">
            Catégories
          </p>
          <ul className="grid grid-cols-1 gap-0.5">
            {menu.map((section) => (
              <li key={section.label}>
                <button
                  type="button"
                  onClick={() => {
                    onSelectCategory(section.label);
                    setMobileMenuOpen(false);
                  }}
                  className="flex w-full items-baseline justify-between gap-2 rounded-md px-1 py-2 text-left text-[14px] text-[#3a4046] transition-colors hover:bg-[#f5f5f5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236]"
                >
                  <span className="truncate">{section.label}</span>
                  <span className="shrink-0 text-[12px] tabular-nums text-[#767676]">{section.count}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[#ececec] pt-3">
            <button
              type="button"
              onClick={() => {
                onOpenSeller();
                setMobileMenuOpen(false);
              }}
              className="flex items-center justify-center gap-2 rounded-md bg-[#f5f5f5] px-3 py-2.5 text-[13px] font-semibold text-[#2e3236] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236]"
            >
              <Store size={15} aria-hidden="true" /> Vendre
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenHelp();
                setMobileMenuOpen(false);
              }}
              className="flex items-center justify-center gap-2 rounded-md bg-[#f5f5f5] px-3 py-2.5 text-[13px] font-semibold text-[#333333] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236]"
            >
              <Heart size={15} aria-hidden="true" /> Aide
            </button>
          </div>
        </div>
      )}

      {/* Chargement initial : une barre de progression fine, jamais de saut. */}
      {loading && (
        <div
          className="h-0.5 w-full overflow-hidden bg-[#e5e5e5]"
          role="status"
          aria-label="Chargement du catalogue"
        >
          <div className="h-full w-1/3 animate-pulse bg-[#2e3236]" />
        </div>
      )}
    </header>
  );
}
