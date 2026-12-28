/**
 * Apparence de boutique — source unique de vérité.
 *
 * Le vendeur ne choisit pas des valeurs libres : il choisit parmi des presets
 * dessinés, dont le contraste est vérifié. Ce module est partagé par le
 * serveur (validation à l'enregistrement) et par le client (rendu, éditeur) :
 * une seule définition, donc impossible de diverger.
 *
 * Aucune feuille de style n'est générée : l'apparence se traduit en variables
 * CSS posées sur le conteneur de la boutique. Zéro requête, zéro kilo-octet,
 * pas de flash au chargement.
 */

import type { CSSProperties } from 'react';

/* ------------------------------------------------------------------ */
/* Types                                                              */
/* ------------------------------------------------------------------ */

export type StoreAccentKey =
  | 'ink'
  | 'slate'
  | 'forest'
  | 'wine'
  | 'navy'
  | 'plum'
  | 'terracotta'
  | 'sand';

export type StoreSurfaceKey = 'white' | 'paper' | 'mist';
export type StoreTypeKey = 'light' | 'subtle';
export type StoreRadiusKey = 'soft' | 'sharp' | 'square';
export type StoreDensityKey = 'comfortable' | 'compact';
export type StoreHeaderTemplate = 'profile' | 'banner' | 'editorial' | 'minimal';
export type StoreCoverHeight = 'low' | 'medium' | 'high';
export type StoreBadgeKey = 'delivery' | 'cod' | 'returns' | 'whatsapp' | 'verified';
export type StoreBlockType = 'text' | 'image' | 'gallery' | 'promo';

export interface StoreBlock {
  id: string;
  type: StoreBlockType;
  title?: string;
  body?: string;
  src?: string;
  images?: string[];
  href?: string;
}

export interface StoreCardOptions {
  /** Ratio du visuel produit. */
  ratio: 'square' | 'portrait' | 'landscape';
  /** Bouton d'ajout : toujours, au survol (desktop), ou jamais. */
  cta: 'always' | 'hover' | 'none';
  /** Afficher le prix barré des promotions. */
  strikePrice: boolean;
  /** Afficher note et nombre de ventes sous le titre. */
  meta: boolean;
}

export interface StoreAppearance {
  v: 1;
  accent: StoreAccentKey;
  surface: StoreSurfaceKey;
  type: StoreTypeKey;
  radius: StoreRadiusKey;
  density: StoreDensityKey;
  header: {
    template: StoreHeaderTemplate;
    coverHeight: StoreCoverHeight;
    tagline: string;
    badges: StoreBadgeKey[];
  };
  layout: {
    showAbout: boolean;
    showStats: boolean;
    showSocials: boolean;
    desktopColumns: 3 | 4 | 5;
    mobileColumns: 1 | 2;
  };
  card: StoreCardOptions;
  trust: {
    whatsapp: string;
    delivery: string;
    delay: string;
    returns: string;
  };
  blocks: StoreBlock[];
}

/* ------------------------------------------------------------------ */
/* Presets                                                            */
/* ------------------------------------------------------------------ */

export interface StoreAccent {
  key: StoreAccentKey;
  label: string;
  /** Couleur d'action : bouton plein, onglet actif, icône forte. */
  accent: string;
  /** Variante de survol. */
  hover: string;
  /** Fond doux (badges, encarts). */
  soft: string;
  /** Texte posé sur la couleur d'accent. */
  on: string;
}

/**
 * Huit accents, tous vérifiés au moins 4,5:1 avec du blanc (donc lisibles
 * aussi bien en fond de bouton qu'en texte sur fond blanc).
 */
export const STORE_ACCENTS: StoreAccent[] = [
  { key: 'ink', label: 'Encre', accent: '#111111', hover: '#000000', soft: '#f5f5f5', on: '#ffffff' },
  { key: 'slate', label: 'Ardoise', accent: '#334155', hover: '#1e293b', soft: '#f1f5f9', on: '#ffffff' },
  { key: 'forest', label: 'Forêt', accent: '#14532d', hover: '#0f3d21', soft: '#f0fdf4', on: '#ffffff' },
  { key: 'wine', label: 'Bordeaux', accent: '#7f1d1d', hover: '#651616', soft: '#fef2f2', on: '#ffffff' },
  { key: 'navy', label: 'Marine', accent: '#1e3a8a', hover: '#172d6b', soft: '#eff6ff', on: '#ffffff' },
  { key: 'plum', label: 'Prune', accent: '#581c87', hover: '#45166b', soft: '#f5f3ff', on: '#ffffff' },
  { key: 'terracotta', label: 'Terracotta', accent: '#9a3412', hover: '#7c2a0e', soft: '#fff7ed', on: '#ffffff' },
  { key: 'sand', label: 'Sable', accent: '#78716c', hover: '#5f5a56', soft: '#f5f5f4', on: '#ffffff' },
];

export const STORE_SURFACES: { key: StoreSurfaceKey; label: string; value: string }[] = [
  { key: 'white', label: 'Blanc', value: '#ffffff' },
  { key: 'paper', label: 'Papier', value: '#faf9f7' },
  { key: 'mist', label: 'Brume', value: '#f5f5f6' },
];

export const STORE_TYPES: { key: StoreTypeKey; label: string; hint: string; weight: number; tracking: string }[] = [
  { key: 'light', label: 'Léger', hint: 'Titres en demi-gras', weight: 600, tracking: '-0.01em' },
  { key: 'subtle', label: 'Très léger', hint: 'Titres en médium, plus aérés', weight: 500, tracking: '0' },
];

export const STORE_RADII: { key: StoreRadiusKey; label: string; value: string }[] = [
  { key: 'soft', label: 'Doux', value: '16px' },
  { key: 'sharp', label: 'Net', value: '8px' },
  { key: 'square', label: 'Droit', value: '0px' },
];

export const STORE_DENSITIES: { key: StoreDensityKey; label: string; gap: string }[] = [
  { key: 'comfortable', label: 'Confortable', gap: '16px' },
  { key: 'compact', label: 'Compacte', gap: '10px' },
];

export const STORE_HEADER_TEMPLATES: { key: StoreHeaderTemplate; label: string; hint: string }[] = [
  { key: 'profile', label: 'Profil', hint: 'Couverture, logo rond, bio' },
  { key: 'banner', label: 'Bannière', hint: 'Grande image, nom posé dessus' },
  { key: 'editorial', label: 'Éditorial', hint: 'Sans photo, nom en grand' },
  { key: 'minimal', label: 'Minimal', hint: 'Logo et nom, très compact' },
];

export const STORE_COVER_HEIGHTS: { key: StoreCoverHeight; label: string }[] = [
  { key: 'low', label: 'Basse' },
  { key: 'medium', label: 'Moyenne' },
  { key: 'high', label: 'Haute' },
];

export const STORE_BADGES: { key: StoreBadgeKey; label: string }[] = [
  { key: 'delivery', label: 'Livraison rapide' },
  { key: 'cod', label: 'Paiement à la livraison' },
  { key: 'returns', label: 'Retour 7 jours' },
  { key: 'whatsapp', label: 'Contact WhatsApp' },
  { key: 'verified', label: 'Boutique vérifiée' },
];

export const STORE_CARD_RATIOS: { key: StoreCardOptions['ratio']; label: string; className: string }[] = [
  { key: 'square', label: 'Carré', className: 'aspect-square' },
  { key: 'portrait', label: 'Portrait', className: 'aspect-[4/5]' },
  { key: 'landscape', label: 'Paysage', className: 'aspect-[4/3]' },
];

export const STORE_CARD_CTAS: { key: StoreCardOptions['cta']; label: string; hint: string }[] = [
  { key: 'always', label: 'Toujours visible', hint: 'Le bouton « + » reste affiché' },
  { key: 'hover', label: 'Au survol', hint: 'Apparaît quand la souris passe' },
  { key: 'none', label: 'Masqué', hint: 'Achat depuis la fiche produit' },
];

/* ------------------------------------------------------------------ */
/* Défaut et recettes                                                 */
/* ------------------------------------------------------------------ */

export const DEFAULT_APPEARANCE: StoreAppearance = {
  v: 1,
  accent: 'ink',
  surface: 'white',
  type: 'light',
  radius: 'soft',
  density: 'comfortable',
  header: { template: 'profile', coverHeight: 'medium', tagline: '', badges: [] },
  layout: { showAbout: true, showStats: true, showSocials: true, desktopColumns: 5, mobileColumns: 2 },
  card: { ratio: 'square', cta: 'always', strikePrice: true, meta: true },
  trust: { whatsapp: '', delivery: '', delay: '', returns: '' },
  blocks: [],
};

export interface StoreRecipe {
  key: string;
  label: string;
  hint: string;
  patch: Partial<StoreAppearance>;
}

/** Combinaisons prêtes à l'emploi : le vendeur obtient un résultat correct en un clic. */
export const STORE_RECIPES: StoreRecipe[] = [
  {
    key: 'quartier',
    label: 'Épicerie de quartier',
    hint: 'Chaleureux, contact direct, livraison annoncée',
    patch: {
      accent: 'terracotta',
      surface: 'paper',
      radius: 'soft',
      density: 'comfortable',
      header: { template: 'profile', coverHeight: 'medium', tagline: '', badges: ['delivery', 'whatsapp'] },
    },
  },
  {
    key: 'premium',
    label: 'Boutique premium',
    hint: 'Sobre, images en portrait, titres légers',
    patch: {
      accent: 'ink',
      surface: 'white',
      type: 'subtle',
      radius: 'sharp',
      density: 'comfortable',
      header: { template: 'editorial', coverHeight: 'medium', tagline: '', badges: ['returns'] },
      card: { ratio: 'portrait', cta: 'hover', strikePrice: true, meta: false },
    },
  },
  {
    key: 'resto',
    label: 'Restaurant',
    hint: 'Grande bannière, plats en paysage',
    patch: {
      accent: 'wine',
      surface: 'paper',
      radius: 'soft',
      header: { template: 'banner', coverHeight: 'high', tagline: '', badges: ['delivery', 'whatsapp'] },
      card: { ratio: 'landscape', cta: 'always', strikePrice: false, meta: true },
    },
  },
  {
    key: 'editorial',
    label: 'Éditorial',
    hint: 'Nom en grand, catalogue épuré',
    patch: {
      accent: 'forest',
      surface: 'white',
      type: 'subtle',
      radius: 'square',
      header: { template: 'editorial', coverHeight: 'low', tagline: '', badges: [] },
      card: { ratio: 'portrait', cta: 'none', strikePrice: false, meta: false },
    },
  },
  {
    key: 'minimal',
    label: 'Minimal',
    hint: 'Peu de décoration, tout au produit',
    patch: {
      accent: 'slate',
      surface: 'mist',
      radius: 'sharp',
      density: 'compact',
      header: { template: 'minimal', coverHeight: 'low', tagline: '', badges: [] },
      card: { ratio: 'square', cta: 'hover', strikePrice: true, meta: false },
    },
  },
];

/* ------------------------------------------------------------------ */
/* Validation (serveur et client)                                     */
/* ------------------------------------------------------------------ */

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function shortText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, max);
}

function longText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, max);
}

function imageUrl(value: unknown): string {
  if (typeof value !== 'string') return '';
  const url = value.trim();
  if (!url) return '';
  // Uniquement http(s) ou un chemin interne : jamais de data: ni de javascript:.
  if (/^https?:\/\//i.test(url)) return url.slice(0, 500);
  if (url.startsWith('/')) return url.slice(0, 500);
  return '';
}

const BLOCK_MAX = 6;

export function normalizeBlock(raw: unknown, index: number): StoreBlock | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const type = oneOf(value.type, ['text', 'image', 'gallery', 'promo'] as const, 'text');
  const id = typeof value.id === 'string' && value.id.trim() ? value.id.trim().slice(0, 40) : `bloc-${index + 1}`;

  if (type === 'text') {
    const title = shortText(value.title, 80);
    const body = longText(value.body, 400);
    if (!title && !body) return null;
    return { id, type, title, body };
  }
  if (type === 'image') {
    const src = imageUrl(value.src);
    if (!src) return null;
    return { id, type, src, title: shortText(value.title, 80), body: shortText(value.body, 160) };
  }
  if (type === 'gallery') {
    const images = Array.isArray(value.images)
      ? value.images.map(imageUrl).filter(Boolean).slice(0, 6)
      : [];
    if (!images.length) return null;
    return { id, type, images, title: shortText(value.title, 80) };
  }
  const body = shortText(value.body, 80);
  if (!body) return null;
  return { id, type, body, title: shortText(value.title, 60), href: imageUrl(value.href) };
}

/**
 * Ramène n'importe quel objet à une apparence valide.
 *
 * Règle : une valeur inconnue retombe sur le défaut, elle ne fait jamais
 * échouer le rendu. Un objet enregistré avant l'ajout d'une option doit
 * continuer à s'afficher après la mise à jour.
 */
export function normalizeAppearance(raw: unknown): StoreAppearance {
  if (!raw || typeof raw !== 'object') return DEFAULT_APPEARANCE;
  const value = raw as Record<string, unknown>;

  const header = (value.header ?? {}) as Record<string, unknown>;
  const layout = (value.layout ?? {}) as Record<string, unknown>;
  const card = (value.card ?? {}) as Record<string, unknown>;
  const trust = (value.trust ?? {}) as Record<string, unknown>;

  const badges = Array.isArray(header.badges)
    ? Array.from(
        new Set(
          header.badges.filter((badge): badge is StoreBadgeKey =>
            STORE_BADGES.some((entry) => entry.key === badge),
          ),
        ),
      ).slice(0, 3)
    : [];

  const desktopColumns = Number(layout.desktopColumns);
  const mobileColumns = Number(layout.mobileColumns);

  const blocks = Array.isArray(value.blocks)
    ? value.blocks
        .slice(0, BLOCK_MAX)
        .map(normalizeBlock)
        .filter((block): block is StoreBlock => block !== null)
    : [];

  return {
    v: 1,
    accent: oneOf(value.accent, STORE_ACCENTS.map((a) => a.key), DEFAULT_APPEARANCE.accent),
    surface: oneOf(value.surface, STORE_SURFACES.map((s) => s.key), DEFAULT_APPEARANCE.surface),
    type: oneOf(value.type, STORE_TYPES.map((t) => t.key), DEFAULT_APPEARANCE.type),
    radius: oneOf(value.radius, STORE_RADII.map((r) => r.key), DEFAULT_APPEARANCE.radius),
    density: oneOf(value.density, STORE_DENSITIES.map((d) => d.key), DEFAULT_APPEARANCE.density),
    header: {
      template: oneOf(header.template, STORE_HEADER_TEMPLATES.map((t) => t.key), DEFAULT_APPEARANCE.header.template),
      coverHeight: oneOf(header.coverHeight, STORE_COVER_HEIGHTS.map((c) => c.key), DEFAULT_APPEARANCE.header.coverHeight),
      tagline: shortText(header.tagline, 60),
      badges,
    },
    layout: {
      showAbout: layout.showAbout !== false,
      showStats: layout.showStats !== false,
      showSocials: layout.showSocials !== false,
      desktopColumns: (desktopColumns === 3 || desktopColumns === 4 || desktopColumns === 5
        ? desktopColumns
        : DEFAULT_APPEARANCE.layout.desktopColumns) as 3 | 4 | 5,
      mobileColumns: (mobileColumns === 1 || mobileColumns === 2
        ? mobileColumns
        : DEFAULT_APPEARANCE.layout.mobileColumns) as 1 | 2,
    },
    card: {
      ratio: oneOf(card.ratio, ['square', 'portrait', 'landscape'] as const, DEFAULT_APPEARANCE.card.ratio),
      cta: oneOf(card.cta, ['always', 'hover', 'none'] as const, DEFAULT_APPEARANCE.card.cta),
      strikePrice: card.strikePrice !== false,
      meta: card.meta !== false,
    },
    trust: {
      whatsapp: shortText(trust.whatsapp, 24),
      delivery: shortText(trust.delivery, 80),
      delay: shortText(trust.delay, 40),
      returns: longText(trust.returns, 300),
    },
    blocks,
  };
}

/* ------------------------------------------------------------------ */
/* Tokens                                                             */
/* ------------------------------------------------------------------ */

export function accentOf(appearance: StoreAppearance): StoreAccent {
  return STORE_ACCENTS.find((entry) => entry.key === appearance.accent) ?? STORE_ACCENTS[0];
}

export function surfaceOf(appearance: StoreAppearance): string {
  return STORE_SURFACES.find((entry) => entry.key === appearance.surface)?.value ?? '#ffffff';
}

export function typeOf(appearance: StoreAppearance) {
  return STORE_TYPES.find((entry) => entry.key === appearance.type) ?? STORE_TYPES[0];
}

export function radiusOf(appearance: StoreAppearance): string {
  return STORE_RADII.find((entry) => entry.key === appearance.radius)?.value ?? '16px';
}

export function gapOf(appearance: StoreAppearance): string {
  return STORE_DENSITIES.find((entry) => entry.key === appearance.density)?.gap ?? '16px';
}

/**
 * Variables CSS de la boutique.
 *
 * `--color-brand` est redéfini **localement** : tout le bleu de l'interface
 * (boutons, pastilles, onglets) prend la couleur d'accent de la boutique sans
 * qu'aucun composant ne soit modifié.
 */
export function appearanceStyle(appearance: StoreAppearance): CSSProperties {
  const accent = accentOf(appearance);
  const type = typeOf(appearance);
  return {
    '--color-brand': accent.accent,
    '--color-brand-hover': accent.hover,
    '--color-brand-soft': accent.soft,
    '--store-accent': accent.accent,
    '--store-accent-hover': accent.hover,
    '--store-accent-soft': accent.soft,
    '--store-on-accent': accent.on,
    '--store-surface': surfaceOf(appearance),
    '--store-radius': radiusOf(appearance),
    '--store-gap': gapOf(appearance),
    '--store-heading-weight': String(type.weight),
    '--store-heading-tracking': type.tracking,
  } as CSSProperties;
}

/** Ratio du visuel produit, en classe Tailwind. */
export function cardAspectClass(appearance: StoreAppearance | null | undefined): string {
  const ratio = appearance?.card.ratio ?? 'square';
  return STORE_CARD_RATIOS.find((entry) => entry.key === ratio)?.className ?? 'aspect-square';
}

/* ------------------------------------------------------------------ */
/* Contraste (garde-fou de l'éditeur et du serveur)                    */
/* ------------------------------------------------------------------ */

function channel(value: number): number {
  const normalized = value / 255;
  return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
}

export function contrastRatio(foreground: string, background: string): number {
  const parse = (hex: string) => {
    const clean = hex.replace('#', '').trim();
    const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
    return [
      parseInt(full.slice(0, 2), 16) || 0,
      parseInt(full.slice(2, 4), 16) || 0,
      parseInt(full.slice(4, 6), 16) || 0,
    ];
  };
  const toLuminance = (hex: string) => {
    const [r, g, b] = parse(hex);
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  };
  const light = Math.max(toLuminance(foreground), toLuminance(background));
  const dark = Math.min(toLuminance(foreground), toLuminance(background));
  return (light + 0.05) / (dark + 0.05);
}

/** Vrai si chaque paire (texte sur accent, accent sur fond) passe AA. */
export function appearanceIsReadable(appearance: StoreAppearance): boolean {
  const accent = accentOf(appearance);
  const surface = surfaceOf(appearance);
  return (
    contrastRatio(accent.on, accent.accent) >= 4.5 &&
    contrastRatio(accent.accent, surface) >= 4.5
  );
}

/** Applique une recette sans perdre les contenus déjà saisis. */
export function applyRecipe(current: StoreAppearance, recipe: StoreRecipe): StoreAppearance {
  return normalizeAppearance({
    ...current,
    ...recipe.patch,
    header: { ...current.header, ...(recipe.patch.header ?? {}) },
    layout: { ...current.layout, ...(recipe.patch.layout ?? {}) },
    card: { ...current.card, ...(recipe.patch.card ?? {}) },
    trust: { ...current.trust, ...(recipe.patch.trust ?? {}) },
  });
}
