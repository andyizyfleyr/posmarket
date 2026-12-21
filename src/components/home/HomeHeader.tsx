'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ChevronDown, Menu, Search, ShoppingCart, User, X } from 'lucide-react';
import {
  HOME_CONTAINER,
  SEARCH_SCOPES,
  type HomeMenuSection,
  type SearchScope,
} from './home-ui';

interface HomeHeaderProps {
  categories: string[];
  /** Conservé pour compatibilité : les sous-catégories ne sont plus exposées. */
  menu?: HomeMenuSection[];
  quickSuggestions?: string[];
  searchTerm: string;
  onSearchTermChange: (value: string) => void;
  onSearchSubmit: (term: string, scope: SearchScope) => void;
  onSelectCategory: (category: string) => void;
  onSelectSubCategory?: (parent: string, child: string) => void;
  onOpenAccount: () => void;
  onOpenCart: () => void;
  onOpenSeller: () => void;
  onOpenHelp: () => void;
  cartCount: number;
  user: unknown;
  loading?: boolean;
}

/**
 * En-tête de la place de marché — version sobre.
 *
 * Une seule barre : logo, recherche, compte, panier. Pas de bandeau
 * d'annonces, pas de méga-menu : une rangée de catégories en texte simple,
 * qui défile horizontalement sur petit écran. Tout est blanc, séparé par un
 * filet `--color-line`, et seule la marque (#f56b2a) porte l'accent.
 */
export function HomeHeader({
  categories,
  searchTerm,
  onSearchTermChange,
  onSearchSubmit,
  onSelectCategory,
  onOpenAccount,
  onOpenCart,
  onOpenSeller,
  onOpenHelp,
  cartCount,
  user,
}: HomeHeaderProps) {
  const [scope, setScope] = useState<SearchScope>('produit');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawerOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = '';
    };
  }, [drawerOpen]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    onSearchSubmit(searchTerm.trim(), scope);
    setDrawerOpen(false);
  };

  const badge = cartCount > 0 ? (cartCount > 99 ? '99+' : String(cartCount)) : null;

  return (
    <header className="sticky top-0 z-[900] border-b border-line bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/85">
      <div className={HOME_CONTAINER}>
        {/* Rangée principale */}
        <div className="flex h-14 items-center gap-3 md:h-[72px] md:gap-6">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Ouvrir le menu"
            aria-expanded={drawerOpen}
            className="-ml-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink transition-colors hover:bg-ink/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand md:hidden"
          >
            <Menu size={20} aria-hidden="true" />
          </button>

          <Link
            href="/"
            aria-label="PosMarket — retour à l'accueil"
            className="flex shrink-0 items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <Image
              src="/logo-trimmed.png"
              alt="PosMarket"
              width={1767}
              height={401}
              priority
              unoptimized
              className="h-6 w-auto md:h-7"
            />
          </Link>

          {/* Recherche bureau : discrète, bordée, un seul accent à la validation */}
          <form
            role="search"
            onSubmit={submit}
            className="hidden min-w-0 flex-1 md:block md:max-w-[620px]"
          >
            <div className="flex h-10 items-stretch overflow-hidden rounded-full border border-line bg-white transition-colors focus-within:border-brand/50 focus-within:ring-2 focus-within:ring-brand/15">
              <label htmlFor="home-search-scope" className="sr-only">
                Chercher dans
              </label>
              <div className="relative flex items-center">
                <select
                  id="home-search-scope"
                  value={scope}
                  onChange={(event) => setScope(event.target.value as SearchScope)}
                  className="h-full appearance-none bg-transparent pl-4 pr-7 text-[13px] text-ink-soft focus:outline-none"
                >
                  {SEARCH_SCOPES.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  size={14}
                  className="pointer-events-none absolute right-2 text-ink/40"
                  aria-hidden="true"
                />
              </div>
              <span className="my-2 w-px bg-line" aria-hidden="true" />
              <label htmlFor="home-search-input" className="sr-only">
                Rechercher un produit, un fournisseur ou une unité
              </label>
              <input
                id="home-search-input"
                ref={searchRef}
                value={searchTerm}
                onChange={(event) => onSearchTermChange(event.target.value)}
                placeholder="Rechercher un produit, un fournisseur…"
                className="min-w-0 flex-1 bg-transparent px-3 text-[14px] text-ink placeholder:text-ink/40 focus:outline-none"
                autoComplete="off"
              />
              <button
                type="submit"
                aria-label="Rechercher"
                className="m-1 flex h-8 w-9 shrink-0 items-center justify-center rounded-full bg-brand text-white transition-colors hover:bg-brand-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1"
              >
                <Search size={16} aria-hidden="true" />
              </button>
            </div>
          </form>

          <div className="ml-auto flex items-center gap-1 md:gap-2">
            <button
              type="button"
              onClick={onOpenSeller}
              className="hidden rounded-full px-3 py-2 text-[13px] font-medium text-ink-soft transition-colors hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand md:block"
            >
              Vendre
            </button>
            <button
              type="button"
              onClick={onOpenHelp}
              className="hidden rounded-full px-3 py-2 text-[13px] text-ink-soft transition-colors hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:block"
            >
              Aide
            </button>
            <button
              type="button"
              onClick={onOpenAccount}
              aria-label={user ? 'Mon compte' : 'Se connecter'}
              className="flex h-9 w-9 items-center justify-center rounded-full text-ink-soft transition-colors hover:bg-ink/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand md:flex"
            >
              <User size={19} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onOpenCart}
              aria-label={badge ? `Panier, ${badge} article(s)` : 'Panier'}
              className="relative flex h-9 w-9 items-center justify-center rounded-full text-ink-soft transition-colors hover:bg-ink/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <ShoppingCart size={19} aria-hidden="true" />
              {badge && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[10px] font-semibold leading-none text-white">
                  {badge}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Recherche mobile : sa propre ligne, pleine largeur */}
        <form role="search" onSubmit={submit} className="pb-3 md:hidden">
          <div className="flex h-10 items-center overflow-hidden rounded-full border border-line bg-white focus-within:border-brand/50 focus-within:ring-2 focus-within:ring-brand/15">
            <label htmlFor="home-search-mobile" className="sr-only">
              Rechercher un produit
            </label>
            <input
              id="home-search-mobile"
              value={searchTerm}
              onChange={(event) => onSearchTermChange(event.target.value)}
              placeholder="Rechercher un produit…"
              className="min-w-0 flex-1 bg-transparent px-4 text-[14px] text-ink placeholder:text-ink/40 focus:outline-none"
              autoComplete="off"
            />
            <button
              type="submit"
              aria-label="Rechercher"
              className="m-1 flex h-8 w-9 shrink-0 items-center justify-center rounded-full bg-brand text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1"
            >
              <Search size={16} aria-hidden="true" />
            </button>
          </div>
        </form>
      </div>

      {/* Catégories : texte simple, sur une seule rangée */}
      {categories.length > 0 && (
        <div className="hidden border-t border-line md:block">
          <div className={HOME_CONTAINER}>
            <nav aria-label="Catégories" className="hidden h-10 items-center gap-6 md:flex">
              {categories.slice(0, 9).map((category) => (
                <button
                  key={category}
                  type="button"
                  onClick={() => onSelectCategory(category)}
                  className="shrink-0 whitespace-nowrap text-[13px] text-ink-soft transition-colors hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:rounded"
                >
                  {category}
                </button>
              ))}
              <button
                type="button"
                onClick={() => onSelectCategory('all')}
                className="ml-auto shrink-0 whitespace-nowrap text-[13px] font-medium text-ink transition-colors hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                Tout le catalogue
              </button>
            </nav>
          </div>
        </div>
      )}

      {/* Tiroir mobile */}
      {drawerOpen && (
        <div className="fixed inset-0 z-[1000] md:hidden">
          <button
            type="button"
            aria-label="Fermer le menu"
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 bg-ink/40 backdrop-blur-sm"
          />
          <div
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Menu PosMarket"
            className="absolute inset-y-0 left-0 flex w-[86%] max-w-[340px] flex-col bg-white shadow-xl"
          >
            <div className="flex h-14 items-center justify-between border-b border-line px-4">
              <Image
                src="/logo-trimmed.png"
                alt="PosMarket"
                width={1767}
                height={401}
                unoptimized
                className="h-6 w-auto"
              />
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Fermer"
                className="flex h-9 w-9 items-center justify-center rounded-full text-ink-soft hover:bg-ink/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-4">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-ink/40">
                Catégories
              </p>
              <ul className="space-y-1">
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectCategory('all');
                      setDrawerOpen(false);
                    }}
                    className="w-full rounded-lg px-2 py-2.5 text-left text-[14px] font-medium text-ink hover:bg-brand-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                  >
                    Tout le catalogue
                  </button>
                </li>
                {categories.map((category) => (
                  <li key={category}>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectCategory(category);
                        setDrawerOpen(false);
                      }}
                      className="w-full rounded-lg px-2 py-2.5 text-left text-[14px] text-ink-soft hover:bg-brand-soft hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                    >
                      {category}
                    </button>
                  </li>
                ))}
              </ul>

              <div className="mt-5 space-y-1 border-t border-line pt-4">
                <button
                  type="button"
                  onClick={() => {
                    onOpenSeller();
                    setDrawerOpen(false);
                  }}
                  className="w-full rounded-lg px-2 py-2.5 text-left text-[14px] font-medium text-brand hover:bg-brand-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  Vendre sur PosMarket
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onOpenHelp();
                    setDrawerOpen(false);
                  }}
                  className="w-full rounded-lg px-2 py-2.5 text-left text-[14px] text-ink-soft hover:bg-brand-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  Centre d’aide
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onOpenAccount();
                    setDrawerOpen(false);
                  }}
                  className="w-full rounded-lg px-2 py-2.5 text-left text-[14px] text-ink-soft hover:bg-brand-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  {user ? 'Mon compte' : 'Se connecter'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
