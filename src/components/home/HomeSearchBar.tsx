'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Clock, Loader2, Search, X } from 'lucide-react';
import { highlightSegments } from '@/utils/search';
import { SEARCH_SCOPES, type SearchScope } from './home-ui';

export interface SearchSuggestion {
  id: string;
  name: string;
  category?: string;
  storeName?: string;
}

interface HomeSearchBarProps {
  /** `desktop` : pilule bordée orange ; `mobile` : pilule compacte pleine largeur. */
  variant: 'desktop' | 'mobile';
  term: string;
  onTermChange: (value: string) => void;
  scope: SearchScope;
  onScopeChange: (scope: SearchScope) => void;
  /**
   * Validation (Entrée, clic sur la loupe, choix d'une suggestion).
   * Reçoit le terme retenu : l'appelant n'a pas à le relire dans son état, qui
   * peut être en retard d'un rendu.
   */
  onSubmit: (value: string) => void;
  /** Vide le champ et la recherche en cours. */
  onClear: () => void;
  suggestions: SearchSuggestion[];
  recentSearches: string[];
  /** Recherche serveur en cours : la barre doit le montrer. */
  searching?: boolean;
  onClearRecentSearches?: () => void;
}

/** Longueur minimale réellement exploitée par le moteur de recherche. */
const MIN_TERM_LENGTH = 2;

const PLACEHOLDERS: Record<SearchScope, string> = {
  produit: 'Huile essentielle, poudre de nila, boîte 50 g…',
  fournisseur: 'Nom du fournisseur, boutique, @slug…',
  unite: 'Unité de vente : kg, douzaine, pièce…',
};

// Sur téléphone, le sélecteur de portée mange la moitié de la largeur :
// ces rappels doivent tenir dans les ~150 px restants, sinon ils sont coupés.
const MOBILE_PLACEHOLDERS: Record<SearchScope, string> = {
  produit: 'Produit, marque…',
  fournisseur: 'Boutique, vendeur…',
  unite: 'kg, douzaine…',
};

/**
 * Barre de recherche de la place de marché.
 *
 * Trois choses qu'elle doit toujours faire, sur téléphone comme sur ordinateur :
 * 1. dire ce qu'elle cherche — le sélecteur de portée est réellement transmis
 *    au moteur, et pas seulement au texte indicatif ;
 * 2. répondre pendant la frappe — suggestions de produits et recherches
 *    récentes listées sous le champ, navigables au clavier ;
 * 3. se vider d'un geste — croix de tout effacer, jamais la croix native du
 *    navigateur (masquée pour rester cohérente entre Chrome, Safari et Firefox).
 */
export function HomeSearchBar({
  variant,
  term,
  onTermChange,
  scope,
  onScopeChange,
  onSubmit,
  onClear,
  suggestions,
  recentSearches,
  searching = false,
  onClearRecentSearches,
}: HomeSearchBarProps) {
  const isDesktop = variant === 'desktop';
  const inputRef = useRef<HTMLInputElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const [open, setOpen] = useState(false);
  /**
   * L'élément actif est mémorisé avec la liste à laquelle il appartient :
   * dès que le panneau change de contenu, il redevient inactif sans effet
   * ni rendu en cascade.
   */
  const [active, setActive] = useState<{ key: string; index: number }>({
    key: '',
    index: -1,
  });

  const trimmed = term.trim();
  const tooShort = trimmed.length > 0 && trimmed.length < MIN_TERM_LENGTH;

  /**
   * Contenu du panneau : les suggestions dès deux caractères, les recherches
   * récentes quand le champ est vide. Jamais les deux à la fois.
   */
  const entries = useMemo(() => {
    if (trimmed.length >= MIN_TERM_LENGTH) {
      return suggestions.map((suggestion) => ({
        key: `s-${suggestion.id}`,
        value: suggestion.name,
        hint: suggestion.storeName || suggestion.category || '',
        kind: 'suggestion' as const,
      }));
    }
    return recentSearches.slice(0, 6).map((recent) => ({
      key: `r-${recent}`,
      value: recent,
      hint: '',
      kind: 'recent' as const,
    }));
  }, [recentSearches, suggestions, trimmed.length]);

  const entriesKey = `${trimmed.length}:${entries.length}`;
  const activeIndex = active.key === entriesKey ? active.index : -1;
  const setActiveIndex = (next: number | ((index: number) => number)) => {
    setActive({
      key: entriesKey,
      index: typeof next === 'function' ? next(activeIndex) : next,
    });
  };

  // Fermeture au clic extérieur : le panneau ne doit pas survivre à un clic
  // sur le reste de la page.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
    };
  }, [open]);

  const runSearch = (value: string) => {
    const next = value.trim();
    if (next.length < MIN_TERM_LENGTH) {
      inputRef.current?.focus();
      return;
    }
    onTermChange(next);
    onSubmit(next);
    setOpen(false);
    inputRef.current?.blur();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      setOpen(false);
      inputRef.current?.blur();
      return;
    }
    if (!open || entries.length === 0) {
      if (event.key === 'ArrowDown' && entries.length > 0) setOpen(true);
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % entries.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => (index <= 0 ? entries.length - 1 : index - 1));
    } else if (event.key === 'Enter' && activeIndex >= 0) {
      event.preventDefault();
      runSearch(entries[activeIndex].value);
    }
  };

  const showPanel = open && entries.length > 0;

  return (
    <div ref={wrapperRef} className="relative">
      <form
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          runSearch(term);
        }}
      >
        <div
          aria-busy={searching}
          className={
            isDesktop
              ? 'flex h-11 items-stretch overflow-hidden rounded-full border-[1.5px] border-[#d64000] bg-white transition-shadow focus-within:shadow-[0_0_0_3px_rgba(214,64,0,0.14)]'
              : 'flex h-11 items-stretch overflow-hidden rounded-full border border-[#e2e5e9] bg-[#f7f7f7] transition-colors focus-within:border-[#d64000] focus-within:bg-white'
          }
        >
          <label htmlFor={`${listId}-scope`} className="sr-only">
            Chercher dans
          </label>
          {/* `no-global-border` neutralise la règle de base de `globals.css` :
              sans elle, le navigateur dessine une bordure rose, un fond blanc et
              24 px de padding vertical DANS la capsule — la barre paraît alors
              faite de trois boîtes collées au lieu d'un seul champ. */}
          <select
            id={`${listId}-scope`}
            value={scope}
            onChange={(event) => onScopeChange(event.target.value as SearchScope)}
            className={`no-global-border cursor-pointer rounded-l-full rounded-r-none border-0 bg-transparent py-0 font-medium text-[#333333] shadow-none outline-none focus-visible:bg-[#fff4ef] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#d64000] ${
              isDesktop ? 'pl-4 pr-6 text-[13px]' : 'pl-3 pr-4 text-[11.5px]'
            }`}
            aria-label="Portée de la recherche"
          >
            {SEARCH_SCOPES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>

          <span
            className={isDesktop ? 'my-2.5 w-px bg-[#ececec]' : 'my-3 w-px bg-[#e2e5e9]'}
            aria-hidden="true"
          />

          <label htmlFor={`${listId}-input`} className="sr-only">
            Rechercher un produit, un fournisseur ou une unité
          </label>
          <input
            id={`${listId}-input`}
            ref={inputRef}
            type="search"
            value={term}
            onChange={(event) => {
              onTermChange(event.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={handleKeyDown}
            placeholder={
              isDesktop ? PLACEHOLDERS[scope] : MOBILE_PLACEHOLDERS[scope]
            }
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            role="combobox"
            aria-expanded={showPanel}
            aria-controls={`${listId}-panel`}
            aria-autocomplete="list"
            className={`no-global-border min-w-0 flex-1 appearance-none rounded-none border-0 bg-transparent py-0 text-[#222222] shadow-none outline-none placeholder:text-[#767676] [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden ${
              isDesktop ? 'px-3 text-[14px]' : 'px-2.5 text-[13px]'
            }`}
          />

          {term.length > 0 && (
            <button
              type="button"
              onClick={() => {
                onClear();
                setOpen(false);
                inputRef.current?.focus();
              }}
              className="flex shrink-0 items-center justify-center px-1.5 text-[#767676] transition-colors hover:text-[#d64000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000]"
              aria-label="Effacer la recherche"
            >
              <X size={isDesktop ? 16 : 15} aria-hidden="true" />
            </button>
          )}

          <button
            type="submit"
            className={`flex shrink-0 items-center justify-center gap-2 rounded-r-full font-semibold text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/80 ${
              isDesktop
                ? 'bg-[#d64000] px-6 text-[14px] hover:bg-[#cc3d00]'
                : 'bg-[#d64000] px-4 text-[12px]'
            }`}
            aria-label="Rechercher"
          >
            {searching ? (
              <Loader2 size={16} strokeWidth={2.5} className="animate-spin spinner-always" aria-hidden="true" />
            ) : (
              <Search size={isDesktop ? 16 : 15} strokeWidth={2.5} aria-hidden="true" />
            )}
            {isDesktop && 'Rechercher'}
          </button>
        </div>
      </form>

      {/* Aide : un seul caractère ne déclenche aucune recherche côté serveur. */}
      {tooShort && !showPanel && (
        <p className="mt-1.5 px-1 text-[11.5px] text-[#767676]">
          Saisissez au moins {MIN_TERM_LENGTH} caractères pour lancer la recherche.
        </p>
      )}

      {showPanel && (
        <div
          id={`${listId}-panel`}
          role="listbox"
          className="absolute inset-x-0 top-full z-[950] mt-2 overflow-hidden rounded-xl border border-[#efefef] bg-white py-1 shadow-[0_18px_40px_-24px_rgba(0,0,0,0.35)]"
        >
          {entries[0]?.kind === 'recent' && (
            <div className="flex items-center justify-between px-3 pb-1 pt-1.5">
              <span className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.08em] text-[#8a8a8a]">
                <Clock size={11} aria-hidden="true" /> Recherches récentes
              </span>
              {onClearRecentSearches && (
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={onClearRecentSearches}
                  className="rounded px-1 text-[10.5px] font-semibold text-[#8a8a8a] transition-colors hover:text-[#d64000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000]"
                >
                  Effacer
                </button>
              )}
            </div>
          )}

          {entries.map((entry, index) => (
            <button
              key={entry.key}
              type="button"
              role="option"
              aria-selected={index === activeIndex}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => runSearch(entry.value)}
              className={`flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors ${
                index === activeIndex ? 'bg-[#fff4ef]' : 'hover:bg-[#fafafa]'
              }`}
            >
              <Search size={13} className="shrink-0 text-[#d64000]/60" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] leading-tight text-[#222222]">
                  {entry.kind === 'suggestion'
                    ? highlightSegments(entry.value, trimmed).map((segment, segmentIndex) =>
                        segment.highlight ? (
                          <mark
                            key={segmentIndex}
                            className="rounded bg-[#ffe2d3] px-0.5 font-semibold text-[#d64000]"
                          >
                            {segment.text}
                          </mark>
                        ) : (
                          <span key={segmentIndex}>{segment.text}</span>
                        ),
                      )
                    : entry.value}
                </span>
                {entry.hint && (
                  <span className="block truncate text-[10.5px] leading-tight text-[#8a8a8a]">
                    {entry.hint}
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default HomeSearchBar;
