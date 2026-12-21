'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  ChevronDown,
  Grid2X2,
  Heart,
  Menu,
  Package,
  Search,
  ShoppingCart,
  Store,
  User,
  X,
} from 'lucide-react';
import {
  HOME_CONTAINER,
  SEARCH_SCOPES,
  type HomeMenuSection,
  type SearchScope,
} from './home-ui';

interface HomeHeaderProps {
  /** Catégories principales présentes dans le catalogue (ordre d'affichage). */
  categories: string[];
  /** Arborescence du méga-menu (catégorie → sous-catégories). */
  menu: HomeMenuSection[];
  /** Suggestions rapides affichées sous le champ de recherche. */
  quickSuggestions: string[];
  searchTerm: string;
  onSearchTermChange: (value: string) => void;
  onSearchSubmit: (term: string, scope: SearchScope) => void;
  onSelectCategory: (category: string) => void;
  onSelectSubCategory: (category: string, subCategory: string) => void;
  onOpenAccount: () => void;
  onOpenCart: () => void;
  onOpenSeller: () => void;
  onOpenHelp: () => void;
  cartCount: number;
  user: { name: string; avatarUrl?: string | null } | null;
  /** Vrai pendant le premier chargement : l'en-tête reste utilisable. */
  loading?: boolean;
}

/**
 * En-tête du marché : 40 px de barre de navigation + 80 px de rangée
 * principale = 120 px, collé en haut (z-index 900).
 *
 * La recherche est au centre : sélecteur de portée (produit / fournisseur /
 * unité), champ large, bouton orange, et suggestions rapides dessous. Le fond
 * décoratif est en `pointer-events: none` : il ne vole jamais un clic.
 */
export function HomeHeader({
  categories,
  menu,
  quickSuggestions,
  searchTerm,
  onSearchTermChange,
  onSearchSubmit,
  onSelectCategory,
  onSelectSubCategory,
  onOpenAccount,
  onOpenCart,
  onOpenSeller,
  onOpenHelp,
  cartCount,
  user,
  loading = false,
}: HomeHeaderProps) {
  const [scope, setScope] = useState<SearchScope>('produit');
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

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    onSearchSubmit(searchTerm.trim(), scope);
    inputRef.current?.blur();
  };

  const activeSection = menu.find((section) => section.label === openMenu) || null;

  return (
    <header className="sticky top-0 z-[900] border-b border-[#ececec] bg-white/[0.98] shadow-[0_1px_0_rgba(0,0,0,0.02)] backdrop-blur">
      <div className={`${HOME_CONTAINER} relative`}>
        {/* Fond décoratif discret derrière la zone de recherche. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-1/2 hidden w-[620px] -translate-x-1/2 opacity-70 lg:block"
          style={{
            background:
              'radial-gradient(60% 120% at 50% 0%, rgba(214,64,0,0.07) 0%, rgba(214,64,0,0) 70%)',
          }}
        />

        {/* Rangée principale : 80 px */}
        <div className="relative flex h-[68px] items-center gap-3 lg:h-20 lg:gap-5">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((open) => !open)}
            className="-ml-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[#333333] transition-colors hover:bg-[#f5f5f5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000] lg:hidden"
            aria-expanded={mobileMenuOpen}
            aria-controls={`${panelId}-mobile`}
            aria-label={mobileMenuOpen ? 'Fermer les catégories' : 'Ouvrir les catégories'}
          >
            {mobileMenuOpen ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}
          </button>

          <Link
            href="/"
            className="flex shrink-0 items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000]"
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
            <form role="search" onSubmit={submit} className="relative">
              <div className="flex h-11 items-stretch overflow-hidden rounded-full border-[1.5px] border-[#d64000] bg-white transition-shadow focus-within:shadow-[0_0_0_3px_rgba(214,64,0,0.14)]">
                <label htmlFor="home-search-scope" className="sr-only">
                  Chercher dans
                </label>
                <select
                  id="home-search-scope"
                  value={scope}
                  onChange={(event) => setScope(event.target.value as SearchScope)}
                  className="cursor-pointer rounded-l-full bg-transparent py-0 pl-4 pr-6 text-[13px] font-medium text-[#333333] outline-none focus-visible:bg-[#fff4ef]"
                >
                  {SEARCH_SCOPES.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <span className="my-2.5 w-px bg-[#ececec]" aria-hidden="true" />
                <label htmlFor="home-search-input" className="sr-only">
                  Rechercher un produit, un fournisseur ou une unité
                </label>
                <input
                  id="home-search-input"
                  ref={inputRef}
                  type="search"
                  value={searchTerm}
                  onChange={(event) => onSearchTermChange(event.target.value)}
                  placeholder={
                    scope === 'fournisseur'
                      ? 'Nom du fournisseur, boutique, @slug…'
                      : scope === 'unite'
                        ? 'Unité de vente : kg, douzaine, pièce…'
                        : 'Huile essentielle, poudre de nila, boîte 50 g…'
                  }
                  className="min-w-0 flex-1 bg-transparent px-3 text-[14px] text-[#222222] outline-none placeholder:text-[#767676] [&::-webkit-search-cancel-button]:hidden"
                />
                <button
                  type="submit"
                  className="flex shrink-0 items-center gap-2 rounded-r-full bg-[#d64000] px-6 text-[14px] font-semibold text-white transition-colors hover:bg-[#cc3d00] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/80"
                >
                  <Search size={16} strokeWidth={2.5} aria-hidden="true" />
                  Rechercher
                </button>
              </div>
            </form>

            {quickSuggestions.length > 0 && (
              <ul className="mt-1.5 flex items-center gap-2 overflow-hidden text-[12px] text-[#767676]">
                <li className="shrink-0 text-[#666666]">Tendances&nbsp;:</li>
                {quickSuggestions.slice(0, 5).map((suggestion) => (
                  <li key={suggestion} className="shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        onSearchTermChange(suggestion);
                        onSearchSubmit(suggestion, scope);
                      }}
                      className="rounded px-1 transition-colors hover:text-[#d64000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000]"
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
              className="hidden items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-semibold text-[#333333] transition-colors hover:bg-[#f5f5f5] hover:text-[#d64000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000] md:flex"
            >
              <Store size={17} aria-hidden="true" />
              Vendre
            </button>

            <button
              type="button"
              onClick={onOpenHelp}
              className="hidden items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-semibold text-[#333333] transition-colors hover:bg-[#f5f5f5] hover:text-[#d64000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000] xl:flex"
            >
              Aide
            </button>

            <span className="mx-1 hidden h-6 w-px bg-[#ececec] xl:block" aria-hidden="true" />

            <button
              type="button"
              onClick={onOpenAccount}
              className="flex items-center gap-2 rounded-lg px-2 py-2 text-[13px] font-semibold text-[#333333] transition-colors hover:bg-[#f5f5f5] hover:text-[#d64000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000]"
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
              className="relative flex h-10 items-center gap-2 rounded-lg px-2.5 text-[13px] font-semibold text-[#333333] transition-colors hover:bg-[#f5f5f5] hover:text-[#d64000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000]"
              aria-label={cartCount > 0 ? `Panier, ${cartCount} article(s)` : 'Panier, vide'}
            >
              <span className="relative">
                <ShoppingCart size={20} aria-hidden="true" />
                {cartCount > 0 && (
                  <span className="absolute -right-2 -top-2 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-[#d64000] px-1 text-[10px] font-bold tabular-nums text-white">
                    {cartCount > 99 ? '99+' : cartCount}
                  </span>
                )}
              </span>
              <span className="hidden xl:inline">Panier</span>
            </button>
          </div>
        </div>

        {/* Recherche mobile : pleine largeur, sous la rangée principale. */}
        <form role="search" onSubmit={submit} className="pb-2 lg:hidden">
          <div className="flex h-10 items-stretch overflow-hidden rounded-full border border-[#e2e5e9] bg-[#f7f7f7] focus-within:border-[#d64000] focus-within:bg-white">
            <label htmlFor="home-search-mobile" className="sr-only">
              Rechercher sur PosMarket
            </label>
            <span className="flex items-center pl-3 text-[#767676]" aria-hidden="true">
              <Search size={15} />
            </span>
            <input
              id="home-search-mobile"
              type="search"
              value={searchTerm}
              onChange={(event) => onSearchTermChange(event.target.value)}
              placeholder="Rechercher un produit, un fournisseur…"
              className="min-w-0 flex-1 bg-transparent px-2.5 text-[13px] text-[#222222] outline-none placeholder:text-[#767676] [&::-webkit-search-cancel-button]:hidden"
            />
            <button
              type="submit"
              className="shrink-0 bg-[#d64000] px-4 text-[12px] font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/80"
            >
              OK
            </button>
          </div>
        </form>

        {/* Navigation catégories : 40 px, méga-menu au survol et au clavier. */}
        <nav
          aria-label="Catégories du marché"
          className="relative hidden h-10 items-center gap-1 lg:flex"
          onMouseLeave={scheduleClose}
        >
          <button
            type="button"
            className="flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-[#f5f5f5] px-3 text-[13px] font-semibold text-[#222222] transition-colors hover:bg-[#fff4ef] hover:text-[#d64000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000]"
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
              className="flex h-8 shrink-0 items-center rounded-md px-2.5 text-[13px] text-[#333333] transition-colors hover:bg-[#fff4ef] hover:text-[#d64000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000]"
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
              <p className="mb-3 text-[12px] font-bold uppercase tracking-wide text-[#767676]">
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
                      className="flex w-full items-baseline justify-between gap-3 rounded px-1 py-1 text-left text-[14px] text-[#333333] transition-colors hover:text-[#d64000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000]"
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
              <p className="mb-3 text-[12px] font-bold uppercase tracking-wide text-[#767676]">
                Accès rapides
              </p>
              <div className="grid grid-cols-2 gap-x-6 gap-y-1.5">
                <button
                  type="button"
                  onClick={() => onSelectCategory(activeSection.label)}
                  className="text-left text-[14px] text-[#333333] transition-colors hover:text-[#d64000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000]"
                >
                  Voir toute la catégorie
                </button>
                <button
                  type="button"
                  onClick={onOpenSeller}
                  className="text-left text-[14px] text-[#333333] transition-colors hover:text-[#d64000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000]"
                >
                  Devenir fournisseur
                </button>
                <button
                  type="button"
                  onClick={onOpenHelp}
                  className="text-left text-[14px] text-[#333333] transition-colors hover:text-[#d64000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000]"
                >
                  Commander en gros
                </button>
                <button
                  type="button"
                  onClick={onOpenCart}
                  className="text-left text-[14px] text-[#333333] transition-colors hover:text-[#d64000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000]"
                >
                  Reprendre mon panier
                </button>
              </div>
            </div>

            <div className="rounded-xl bg-[#fff4ef] p-4">
              <p className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-[#d64000]">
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
                className="flex items-baseline justify-between gap-2 rounded px-1 py-1.5 text-left text-[14px] text-[#333333] transition-colors hover:bg-[#fff4ef] hover:text-[#d64000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000]"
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
              <p className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-[#767676]">
                Recherches tendance
              </p>
              <ul className="flex flex-wrap gap-1.5">
                {quickSuggestions.slice(0, 5).map((suggestion) => (
                  <li key={suggestion}>
                    <button
                      type="button"
                      onClick={() => {
                        onSearchSubmit(suggestion, scope);
                        setMobileMenuOpen(false);
                      }}
                      className="rounded-full border border-[#ececec] bg-[#f7f7f7] px-3 py-1.5 text-[12px] text-[#333333] transition-colors hover:border-[#d64000] hover:text-[#d64000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000]"
                    >
                      {suggestion}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <p className="mb-2 text-[12px] font-bold uppercase tracking-wide text-[#767676]">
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
                  className="flex w-full items-baseline justify-between gap-2 rounded-md px-1 py-2 text-left text-[14px] text-[#222222] transition-colors hover:bg-[#f5f5f5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000]"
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
              className="flex items-center justify-center gap-2 rounded-md bg-[#fff4ef] px-3 py-2.5 text-[13px] font-semibold text-[#d64000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000]"
            >
              <Store size={15} aria-hidden="true" /> Vendre
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenHelp();
                setMobileMenuOpen(false);
              }}
              className="flex items-center justify-center gap-2 rounded-md bg-[#f5f5f5] px-3 py-2.5 text-[13px] font-semibold text-[#333333] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000]"
            >
              <Heart size={15} aria-hidden="true" /> Aide
            </button>
          </div>
        </div>
      )}

      {/* Chargement initial : une barre de progression fine, jamais de saut. */}
      {loading && (
        <div
          className="h-0.5 w-full overflow-hidden bg-[#ffe2d3]"
          role="status"
          aria-label="Chargement du catalogue"
        >
          <div className="h-full w-1/3 animate-pulse bg-[#d64000]" />
        </div>
      )}
    </header>
  );
}
