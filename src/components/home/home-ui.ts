/**
 * Socle commun de la page d'accueil « place de marché ».
 *
 * Tout ce qui est ici est partagé par les composants de `src/components/home` :
 * l'échelle typographique (12 / 14 / 16 / 20 / 28 / 32), les gris de texte, les
 * accents d'encre du marché, et le conteneur fluide plafonné à 1440 px avec ses
 * paddings (60 px en grand écran, 40 px sous 1280 px, 16 px en mobile).
 */

/** Conteneur de page : jamais de `min-width`, la grille se replie d'elle-même. */
export const HOME_CONTAINER =
  'mx-auto w-full max-w-[1440px] px-4 sm:px-6 md:px-8 lg:px-10 xl:px-[60px]';

/** Le fond clair neutre de la place de marché (distinct du gris de l'app). */
export const HOME_PAGE_BG = 'bg-[#f5f5f5]';

/**
 * Prix en FCFA, groupé par milliers avec une espace insécable fine.
 *
 * Formatage manuel et non `toLocaleString` : le rendu serveur et le navigateur
 * n'emploient pas toujours le même caractère d'espace, ce qui provoquait des
 * écarts d'hydratation sur les prix.
 */
export function formatXof(value: number): string {
  const rounded = Math.round(Number.isFinite(value) ? value : 0);
  const sign = rounded < 0 ? '-' : '';
  const digits = Math.abs(rounded).toString();
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
  return `${sign}${grouped} FCFA`;
}

/** Suffixe d'unité affiché après le prix : « / pièce », « / kg »… */
export function unitLabel(unit?: string | null): string {
  const u = (unit || '').trim();
  if (!u) return '';
  return ` / ${u}`;
}

/** Remise en pourcentage, ou `0` s'il n'y a pas de prix barré crédible. */
export function discountPercent(product: Pick<HomeProduct, 'price' | 'originalPrice'>): number {
  const original = product.originalPrice || 0;
  if (!original || original <= product.price) return 0;
  return Math.round(((original - product.price) / original) * 100);
}

/**
 * Produit affichable sur l'accueil.
 *
 * Type structurel : `StorefrontProduct` (défini dans la vue) lui est
 * assignable, ce qui évite un import de valeur entre la vue et ses composants.
 */
export interface HomeProduct {
  id: string;
  name: string;
  price: number;
  originalPrice?: number;
  image: string;
  images?: string[];
  stock: number;
  unit?: string;
  salesCount?: number;
  rating?: number;
  reviewCount?: number;
  /** Nombre de consultations — sert au classement « Les plus consultés ». */
  views?: number;
  category?: string;
  mainCategory?: string;
  createdAt?: string;
  wholesalePrice?: number;
  wholesaleMinQty?: number;
  wholesaleTiers?: unknown[];
  /** Verticale de la boutique : un fichier offert (0 F) reste au catalogue. */
  businessType?: string;
  /** La boutique du produit est vérifiée par l'admin (badge de la carte). */
  storeVerified?: boolean;
  variants?: Array<{ id: string; price?: number; stock?: number }>;
  options?: Array<{ id: string }>;
  storeId: string;
  storeName: string;
  storeSlug?: string;
}

/** Une entrée de méga-menu : une catégorie principale et ses sous-catégories. */
export interface HomeMenuSection {
  label: string;
  count: number;
  children: Array<{ label: string; count: number }>;
}

/** Libellés des filtres de recherche proposés dans l'en-tête. */
export const SEARCH_SCOPES = [
  { value: 'produit', label: 'Produit' },
  { value: 'fournisseur', label: 'Fournisseur' },
  { value: 'unite', label: 'Unité' },
] as const;

export type SearchScope = (typeof SEARCH_SCOPES)[number]['value'];
