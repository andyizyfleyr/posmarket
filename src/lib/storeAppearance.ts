/**
 * Apparence de boutique — version 2 — source unique de vérité.
 *
 * Le vendeur ne choisit pas des valeurs libres : il choisit parmi des presets
 * dessinés, dont le contraste est vérifié. Ce module est partagé par le serveur
 * (validation à l'enregistrement) et par le client (rendu, éditeur) : une seule
 * définition, donc impossible de diverger.
 *
 * Aucune feuille de style n'est générée : l'apparence se traduit en variables
 * CSS posées sur le conteneur de la boutique. Zéro requête, zéro kilo-octet,
 * pas de flash au chargement.
 *
 * v2 = boutique composable : identité étendue, en-tête à six gabarits, sections
 * ordonnables et typées, options de catalogue et de fiche produit, gouvernance.
 * Un document v1 est traduit à la lecture (`normalizeAppearance`), sans
 * migration de données : une boutique qui ne touche à rien ne bouge pas d'un
 * pixel.
 */

import type { CSSProperties } from 'react';

export const APPEARANCE_VERSION = 2 as const;

/* ------------------------------------------------------------------ */
/* Types                                                              */
/* ------------------------------------------------------------------ */

export type StoreAccentKey =
  | 'ink'
  | 'graphite'
  | 'slate'
  | 'forest'
  | 'olive'
  | 'wine'
  | 'navy'
  | 'plum'
  | 'terracotta'
  | 'clay'
  | 'sand'
  | 'brown'
  | 'teal'
  | 'mustard'
  | 'rose'
  | 'custom';

export type StoreSurfaceKey = 'white' | 'paper' | 'mist' | 'stone';
/** Échelle typographique (taille de base + graisse des titres). */
export type StoreTypeKey = 'compact' | 'regular' | 'ample';
/** Pile de polices, sans téléchargement : trois familles système. */
export type StoreFontKey = 'sans' | 'serif' | 'compact';
export type StoreRadiusKey = 'soft' | 'sharp' | 'square' | 'pill';
export type StoreDensityKey = 'compact' | 'comfortable' | 'airy';
export type StoreMotionKey = 'subtle' | 'off';

export type StoreHeaderTemplate =
  | 'profile'
  | 'banner'
  | 'editorial'
  | 'minimal'
  | 'split'
  | 'showcase';

export type StoreCoverHeight = 'low' | 'medium' | 'high' | 'xl';
export type StoreCoverOverlay = 'none' | 'light' | 'dense';
export type StoreLogoShape = 'circle' | 'rounded' | 'square';

export type StoreBadgeKey =
  | 'delivery'
  | 'cod'
  | 'returns'
  | 'whatsapp'
  | 'verified'
  | 'secure'
  | 'pickup'
  | 'preorder';

export type StoreSectionType =
  | 'hero'
  | 'selection'
  | 'categories'
  | 'text'
  | 'image'
  | 'gallery'
  | 'promo'
  | 'testimonials'
  | 'faq'
  | 'payments'
  | 'hoursMap'
  | 'whatsappCta';

export type StoreCatalogueLayout = 'grid' | 'list';
export type StoreGalleryStyle = 'stacked' | 'carousel';
export type StoreDescriptionPosition = 'tabs' | 'stacked';

export interface StoreMenuItem {
  id: string;
  label: string;
  /** Ancre interne (`#catalogue`) ou URL http(s). */
  href: string;
}

/**
 * Une section de boutique. Même forme pour les douze types : les champs
 * inutilisés restent vides. Un client générique (éditeur, rendu) suffit, et
 * l'ajout d'un type ne demande pas de migration de données.
 */
export interface StoreSection {
  id: string;
  type: StoreSectionType;
  /** Au-dessus du catalogue (`top`) ou après lui (`bottom`). */
  zone: 'top' | 'bottom';
  visible: boolean;
  title?: string;
  body?: string;
  href?: string;
  src?: string;
  images?: string[];
  slides?: { src: string; title?: string; href?: string }[];
  productIds?: string[];
  reviewIds?: string[];
  /** FAQ : questions et réponses. */
  items?: { q?: string; a?: string }[];
  /** Moyens de paiement acceptés. */
  methods?: string[];
  /** Compte à rebours (ISO 8601), converti en texte neutre une fois passé. */
  countdown?: string;
  columns?: 2 | 3 | 4 | 5 | 6;
}

export interface StoreCardOptions {
  /** Ratio du visuel produit. */
  ratio: 'square' | 'portrait' | 'landscape' | 'tall';
  /** Bouton d'ajout : toujours, au survol (desktop), ou jamais. */
  cta: 'always' | 'hover' | 'none';
  strikePrice: boolean;
  meta: boolean;
  /** Pastille de stock : rien, « Plus que X », « Épuisé ». */
  stockBadge: 'none' | 'low' | 'all';
}

export interface StoreHour {
  /** 0 = dimanche … 6 = samedi. */
  day: number;
  closed: boolean;
  /** « 08:00 ». */
  open: string;
  close: string;
}

export interface StoreAppearance {
  v: 2;

  /* Identité */
  accent: StoreAccentKey;
  customAccent: string;
  surface: StoreSurfaceKey;
  type: StoreTypeKey;
  font: StoreFontKey;
  radius: StoreRadiusKey;
  density: StoreDensityKey;
  motion: StoreMotionKey;

  /* En-tête */
  header: {
    template: StoreHeaderTemplate;
    coverHeight: StoreCoverHeight;
    coverOverlay: StoreCoverOverlay;
    logoShape: StoreLogoShape;
    tagline: string;
    announcement: string;
    badges: StoreBadgeKey[];
    customBadges: string[];
    menu: StoreMenuItem[];
  };

  /* Structure */
  layout: {
    showAbout: boolean;
    showStats: boolean;
    showSocials: boolean;
    desktopColumns: 3 | 4 | 5 | 6;
    mobileColumns: 1 | 2;
    catalogue: StoreCatalogueLayout;
    filters: boolean;
    stickyCartBar: boolean;
  };

  card: StoreCardOptions;

  sections: StoreSection[];

  productPage: {
    gallery: StoreGalleryStyle;
    stickyCta: boolean;
    trustBlock: boolean;
    related: 'none' | 'category' | 'store';
    descriptionPosition: StoreDescriptionPosition;
  };

  trust: {
    whatsapp: string;
    delivery: string;
    delay: string;
    returns: string;
    hours: StoreHour[];
    payments: string[];
    mapUrl: string;
  };

  seo: {
    title: string;
    description: string;
  };

  pages: {
    about: string;
    faq: { q: string; a: string }[];
  };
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
 * Seize accents, tous vérifiés au moins 4,5:1 avec du blanc — donc lisibles
 * aussi bien en fond de bouton qu'en texte sur fond clair.
 */
export const STORE_ACCENTS: StoreAccent[] = [
  { key: 'ink', label: 'Graphite', accent: '#2e3236', hover: '#454b52', soft: '#f1f2f3', on: '#ffffff' },
  { key: 'graphite', label: 'Anthracite', accent: '#374151', hover: '#1f2937', soft: '#f3f4f6', on: '#ffffff' },
  { key: 'slate', label: 'Ardoise', accent: '#334155', hover: '#1e293b', soft: '#f1f5f9', on: '#ffffff' },
  { key: 'forest', label: 'Forêt', accent: '#14532d', hover: '#0f3d21', soft: '#f0fdf4', on: '#ffffff' },
  { key: 'olive', label: 'Olive', accent: '#3f6212', hover: '#314d0e', soft: '#f7fee7', on: '#ffffff' },
  { key: 'wine', label: 'Bordeaux', accent: '#7f1d1d', hover: '#651616', soft: '#fef2f2', on: '#ffffff' },
  { key: 'navy', label: 'Marine', accent: '#1e3a8a', hover: '#172d6b', soft: '#eff6ff', on: '#ffffff' },
  { key: 'plum', label: 'Prune', accent: '#581c87', hover: '#45166b', soft: '#f5f3ff', on: '#ffffff' },
  { key: 'terracotta', label: 'Terracotta', accent: '#9a3412', hover: '#7c2a0e', soft: '#fff7ed', on: '#ffffff' },
  { key: 'clay', label: 'Argile', accent: '#8d4b3a', hover: '#733c2e', soft: '#fdf5f2', on: '#ffffff' },
  { key: 'sand', label: 'Sable', accent: '#78716c', hover: '#5f5a56', soft: '#f5f5f4', on: '#ffffff' },
  { key: 'brown', label: 'Cacao', accent: '#78350f', hover: '#5f290c', soft: '#fef6ee', on: '#ffffff' },
  { key: 'teal', label: 'Cyan profond', accent: '#155e63', hover: '#104a4e', soft: '#f0fdfa', on: '#ffffff' },
  { key: 'mustard', label: 'Moutarde', accent: '#854d0e', hover: '#6b3e0b', soft: '#fefce8', on: '#ffffff' },
  { key: 'rose', label: 'Vieux rose', accent: '#9d174d', hover: '#831843', soft: '#fdf2f8', on: '#ffffff' },
  // `custom` n'a pas de couleur fixe : elle vient de `customAccent`.
  { key: 'custom', label: 'Personnalisée', accent: '#2e3236', hover: '#454b52', soft: '#f1f2f3', on: '#ffffff' },
];

export const STORE_SURFACES: { key: StoreSurfaceKey; label: string; value: string }[] = [
  { key: 'white', label: 'Blanc', value: '#ffffff' },
  { key: 'paper', label: 'Papier', value: '#faf9f7' },
  { key: 'mist', label: 'Brume', value: '#f5f5f6' },
  { key: 'stone', label: 'Pierre', value: '#f4f2ee' },
];

export const STORE_TYPES: {
  key: StoreTypeKey;
  label: string;
  hint: string;
  base: string;
  weight: number;
  tracking: string;
}[] = [
  { key: 'compact', label: 'Compacte', hint: '15 px, titres en médium', base: '15px', weight: 500, tracking: '0' },
  { key: 'regular', label: 'Régulière', hint: '16 px, titres en demi-gras', base: '16px', weight: 600, tracking: '-0.01em' },
  { key: 'ample', label: 'Ample', hint: '17 px, plus respiré', base: '17px', weight: 600, tracking: '-0.015em' },
];

export const STORE_FONTS: { key: StoreFontKey; label: string; hint: string; stack: string }[] = [
  { key: 'sans', label: 'Sans empattement', hint: 'La police de l\u2019application' , stack: 'inherit' },
  { key: 'serif', label: 'Empattement', hint: 'Georgia — aucun téléchargement', stack: "Georgia, 'Times New Roman', serif" },
  { key: 'compact', label: 'Condensée', hint: 'Helvetica / Arial — titres serrés', stack: "'Helvetica Neue', Helvetica, Arial, system-ui, sans-serif" },
];

export const STORE_RADII: { key: StoreRadiusKey; label: string; value: string }[] = [
  { key: 'soft', label: 'Doux', value: '16px' },
  { key: 'sharp', label: 'Net', value: '8px' },
  { key: 'square', label: 'Droit', value: '0px' },
  { key: 'pill', label: 'Capsule', value: '999px' },
];

export const STORE_DENSITIES: { key: StoreDensityKey; label: string; gap: string }[] = [
  { key: 'compact', label: 'Compacte', gap: '10px' },
  { key: 'comfortable', label: 'Confortable', gap: '16px' },
  { key: 'airy', label: 'Aérée', gap: '22px' },
];

export const STORE_MOTIONS: { key: StoreMotionKey; label: string; hint: string }[] = [
  { key: 'subtle', label: 'Sobre', hint: 'Transitions courtes, sans mouvement automatique' },
  { key: 'off', label: 'Aucune', hint: 'Aucune transition' },
];

export const STORE_HEADER_TEMPLATES: { key: StoreHeaderTemplate; label: string; hint: string }[] = [
  { key: 'profile', label: 'Profil', hint: 'Couverture, logo rond, bio' },
  { key: 'banner', label: 'Bannière', hint: 'Grande image, nom posé dessous' },
  { key: 'editorial', label: 'Éditorial', hint: 'Sans photo, nom en grand' },
  { key: 'minimal', label: 'Minimal', hint: 'Logo et nom, très compact' },
  { key: 'split', label: 'Deux colonnes', hint: 'Logo à gauche, accroche à droite' },
  { key: 'showcase', label: 'Vitrine', hint: 'Grand visuel, texte surimpressionné' },
];

export const STORE_COVER_HEIGHTS: { key: StoreCoverHeight; label: string }[] = [
  { key: 'low', label: 'Basse' },
  { key: 'medium', label: 'Moyenne' },
  { key: 'high', label: 'Haute' },
  { key: 'xl', label: 'Très haute' },
];

export const STORE_COVER_OVERLAYS: { key: StoreCoverOverlay; label: string }[] = [
  { key: 'none', label: 'Aucun' },
  { key: 'light', label: 'Léger' },
  { key: 'dense', label: 'Dense' },
];

export const STORE_LOGO_SHAPES: { key: StoreLogoShape; label: string; className: string }[] = [
  { key: 'circle', label: 'Rond', className: 'rounded-full' },
  { key: 'rounded', label: 'Arrondi', className: 'rounded-2xl' },
  { key: 'square', label: 'Carré', className: 'rounded-none' },
];

export const STORE_BADGES: { key: StoreBadgeKey; label: string }[] = [
  { key: 'delivery', label: 'Livraison rapide' },
  { key: 'cod', label: 'Paiement à la livraison' },
  { key: 'returns', label: 'Retour 7 jours' },
  { key: 'whatsapp', label: 'Contact WhatsApp' },
  { key: 'verified', label: 'Boutique vérifiée' },
  { key: 'secure', label: 'Paiement sécurisé' },
  { key: 'pickup', label: 'Retrait en boutique' },
  { key: 'preorder', label: 'Sur commande' },
];

export const STORE_CARD_RATIOS: { key: StoreCardOptions['ratio']; label: string; className: string }[] = [
  { key: 'square', label: 'Carré', className: 'aspect-square' },
  { key: 'portrait', label: 'Portrait', className: 'aspect-[4/5]' },
  { key: 'tall', label: 'Mode', className: 'aspect-[2/3]' },
  { key: 'landscape', label: 'Paysage', className: 'aspect-[4/3]' },
];

export const STORE_CARD_CTAS: { key: StoreCardOptions['cta']; label: string; hint: string }[] = [
  { key: 'always', label: 'Toujours visible', hint: 'Le bouton « + » reste affiché' },
  { key: 'hover', label: 'Au survol', hint: 'Apparaît quand la souris passe' },
  { key: 'none', label: 'Masqué', hint: 'Achat depuis la fiche produit' },
];

export const STORE_STOCK_BADGES: { key: StoreCardOptions['stockBadge']; label: string; hint: string }[] = [
  { key: 'none', label: 'Aucune', hint: 'Rien sur le visuel' },
  { key: 'low', label: 'Stock faible', hint: '« Plus que X » seulement' },
  { key: 'all', label: 'Tout signaler', hint: 'Stock faible et épuisé' },
];

export const STORE_SECTION_TYPES: {
  key: StoreSectionType;
  label: string;
  hint: string;
}[] = [
  { key: 'hero', label: 'Bandeau visuel', hint: '1 à 5 visuels, titre et bouton' },
  { key: 'selection', label: 'Sélection de produits', hint: 'Jusqu\u2019à 12 produits choisis' },
  { key: 'categories', label: 'Catégories', hint: 'Grille des catégories vendues' },
  { key: 'text', label: 'Texte', hint: 'Titre et paragraphe' },
  { key: 'image', label: 'Image', hint: 'Visuel 16:9 et légende' },
  { key: 'gallery', label: 'Galerie', hint: '3 à 6 visuels' },
  { key: 'promo', label: 'Promotion', hint: 'Bandeau, lien, compte à rebours' },
  { key: 'testimonials', label: 'Avis en vedette', hint: '3 avis réels choisis' },
  { key: 'faq', label: 'Questions fréquentes', hint: '5 questions/réponses' },
  { key: 'payments', label: 'Moyens de paiement', hint: 'Ce que vous acceptez' },
  { key: 'hoursMap', label: 'Horaires et carte', hint: 'Repris des réglages de confiance' },
  { key: 'whatsappCta', label: 'Bouton WhatsApp', hint: 'Contact direct, pleine largeur' },
];

export const STORE_PAYMENT_METHODS = [
  'Mobile Money',
  'Espèces à la livraison',
  'Carte bancaire',
  'Virement',
  'Chèque',
] as const;

export const STORE_SECTION_MAX = 12;
export const STORE_IMAGE_MAX = 6;
export const STORE_MENU_MAX = 5;
export const STORE_HOURS_DEFAULT: StoreHour[] = [
  { day: 1, closed: false, open: '08:00', close: '20:00' },
  { day: 2, closed: false, open: '08:00', close: '20:00' },
  { day: 3, closed: false, open: '08:00', close: '20:00' },
  { day: 4, closed: false, open: '08:00', close: '20:00' },
  { day: 5, closed: false, open: '08:00', close: '20:00' },
  { day: 6, closed: false, open: '09:00', close: '14:00' },
  { day: 0, closed: true, open: '09:00', close: '13:00' },
];

/* ------------------------------------------------------------------ */
/* Défaut                                                             */
/* ------------------------------------------------------------------ */

/**
 * Valeurs par défaut : elles reproduisent **exactement** le rendu de la v1 pour
 * une boutique qui n'a rien personnalisé. Toute évolution doit préserver cette
 * propriété, sinon les boutiques existantes changent d'apparence sans que leur
 * vendeur l'ait demandé.
 */
export const DEFAULT_APPEARANCE: StoreAppearance = {
  v: 2,
  accent: 'ink',
  customAccent: '#2e3236',
  surface: 'white',
  type: 'regular',
  font: 'sans',
  radius: 'soft',
  density: 'comfortable',
  motion: 'subtle',
  header: {
    template: 'profile',
    coverHeight: 'medium',
    coverOverlay: 'none',
    logoShape: 'circle',
    tagline: '',
    announcement: '',
    badges: [],
    customBadges: [],
    menu: [],
  },
  layout: {
    showAbout: true,
    showStats: true,
    showSocials: true,
    desktopColumns: 5,
    mobileColumns: 2,
    catalogue: 'grid',
    filters: false,
    stickyCartBar: true,
  },
  card: { ratio: 'square', cta: 'always', strikePrice: true, meta: true, stockBadge: 'none' },
  sections: [],
  productPage: {
    gallery: 'stacked',
    stickyCta: true,
    trustBlock: true,
    // `store` par défaut : la fiche produit montrait déjà les autres produits
    // de la boutique avant la v2 ; une boutique qui ne touche à rien ne perd
    // donc pas cette rangée.
    related: 'store',
    descriptionPosition: 'stacked',
  },
  trust: {
    whatsapp: '',
    delivery: '',
    delay: '',
    returns: '',
    hours: STORE_HOURS_DEFAULT,
    payments: [],
    mapUrl: '',
  },
  seo: { title: '', description: '' },
  pages: { about: '', faq: [] },
};

/* ------------------------------------------------------------------ */
/* Recettes                                                           */
/* ------------------------------------------------------------------ */

export type StoreRecipePatch = Omit<Partial<StoreAppearance>, 'header' | 'card' | 'layout'> & {
  header?: Partial<StoreAppearance['header']>;
  card?: Partial<StoreCardOptions>;
  layout?: Partial<StoreAppearance['layout']>;
};

export interface StoreRecipe {
  key: string;
  label: string;
  hint: string;
  /** Ne touche qu'à la forme : jamais aux contenus (sections, textes, avis). */
  patch: StoreRecipePatch;
}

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
      header: { template: 'profile', coverHeight: 'medium', badges: ['delivery', 'whatsapp'] },
    },
  },
  {
    key: 'premium',
    label: 'Boutique premium',
    hint: 'Sobre, images en portrait, titres légers',
    patch: {
      accent: 'ink',
      surface: 'white',
      type: 'compact',
      font: 'serif',
      radius: 'sharp',
      header: { template: 'editorial', coverHeight: 'medium', badges: ['returns', 'secure'] },
      card: { ratio: 'portrait', cta: 'hover', meta: false },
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
      header: { template: 'banner', coverHeight: 'high', badges: ['delivery', 'whatsapp'] },
      card: { ratio: 'landscape', cta: 'always', strikePrice: false },
    },
  },
  {
    key: 'editorial',
    label: 'Éditorial',
    hint: 'Nom en grand, catalogue épuré',
    patch: {
      accent: 'forest',
      surface: 'white',
      type: 'compact',
      radius: 'square',
      header: { template: 'editorial', coverHeight: 'low', badges: [] },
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
      header: { template: 'minimal', coverHeight: 'low', badges: [] },
      card: { ratio: 'square', cta: 'hover', meta: false },
    },
  },
  {
    key: 'showcase',
    label: 'Vitrine',
    hint: 'Grand visuel, nom surimpressionné',
    patch: {
      accent: 'navy',
      surface: 'white',
      type: 'ample',
      radius: 'soft',
      header: { template: 'showcase', coverHeight: 'xl', coverOverlay: 'dense', badges: ['secure'] },
      card: { ratio: 'portrait', cta: 'hover' },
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

function bool(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  return fallback;
}

function hexColor(value: unknown): string {
  if (typeof value !== 'string') return '';
  const match = value.trim().match(/^#([0-9a-f]{6})$/i);
  return match ? `#${match[1].toLowerCase()}` : '';
}

function timeOfDay(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const match = value.trim().match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  return match ? `${match[1]}:${match[2]}` : fallback;
}

/* --- Couleur ------------------------------------------------------- */

function channels(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function toHex(rgb: [number, number, number]): string {
  return `#${rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
}

function mix(a: string, b: string, ratio: number): string {
  const [r1, g1, b1] = channels(a);
  const [r2, g2, b2] = channels(b);
  return toHex([r1 * (1 - ratio) + r2 * ratio, g1 * (1 - ratio) + g2 * ratio, b1 * (1 - ratio) + b2 * ratio]);
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((value) => {
    const normalized = value / 255;
    return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(foreground: string, background: string): number {
  const a = luminance(foreground) + 0.05;
  const b = luminance(background) + 0.05;
  return a > b ? a / b : b / a;
}

/**
 * Ramène une couleur libre à une couleur utilisable : on assombrit par pas de
 * 8 % jusqu'à dépasser 4,5:1 sur le fond de la boutique. Si aucune valeur
 * n'atteint le seuil (teinte trop claire), on retombe sur l'encre.
 */
export function ensureReadableAccent(hex: string, background = '#ffffff'): string {
  const safe = hexColor(hex);
  if (!safe) return '#2e3236';
  let current = safe;
  for (let step = 0; step < 14; step += 1) {
    if (contrastRatio(current, background) >= 4.5) return current;
    current = mix(current, '#000000', 0.12);
  }
  return '#2e3236';
}

/* --- Sections ------------------------------------------------------ */

const SECTION_TYPES = STORE_SECTION_TYPES.map((entry) => entry.key);

export function normalizeSection(raw: unknown, index: number): StoreSection | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const type = oneOf(value.type, SECTION_TYPES, 'text');
  const id =
    typeof value.id === 'string' && value.id.trim()
      ? value.id.trim().slice(0, 40)
      : `section-${index + 1}`;
  const zone = oneOf(value.zone, ['top', 'bottom'] as const, 'top');
  const visible = bool(value.visible, true);
  const title = shortText(value.title, 80);

  const section: StoreSection = { id, type, zone, visible, title };

  switch (type) {
    case 'text': {
      const body = longText(value.body, 400);
      if (!title && !body) return null;
      return { ...section, body };
    }
    case 'image': {
      const src = imageUrl(value.src);
      if (!src) return null;
      return { ...section, src, body: shortText(value.body, 160) };
    }
    case 'gallery': {
      const images = Array.isArray(value.images)
        ? value.images.map(imageUrl).filter(Boolean).slice(0, STORE_IMAGE_MAX)
        : [];
      if (!images.length) return null;
      return { ...section, images };
    }
    case 'promo': {
      const body = shortText(value.body, 80);
      if (!body) return null;
      const countdown =
        typeof value.countdown === 'string' && !Number.isNaN(Date.parse(value.countdown))
          ? new Date(value.countdown).toISOString()
          : undefined;
      return { ...section, body, href: imageUrl(value.href), countdown };
    }
    case 'hero': {
      const slides = Array.isArray(value.slides)
        ? value.slides
            .map((entry) => {
              const slide = (entry ?? {}) as Record<string, unknown>;
              const src = imageUrl(slide.src);
              return src ? { src, title: shortText(slide.title, 60), href: imageUrl(slide.href) } : null;
            })
            .filter((slide): slide is { src: string; title: string; href: string } => slide !== null)
            .slice(0, 5)
        : [];
      if (!slides.length) return null;
      return { ...section, slides, body: shortText(value.body, 120), href: imageUrl(value.href) };
    }
    case 'selection': {
      const productIds = Array.isArray(value.productIds)
        ? Array.from(new Set(value.productIds.filter((id): id is string => typeof id === 'string')))
            .slice(0, 12)
        : [];
      if (!productIds.length) return null;
      const columns = Number(value.columns);
      return {
        ...section,
        productIds,
        columns: (columns === 2 || columns === 3 || columns === 4 || columns === 6 ? columns : 4) as StoreSection['columns'],
        body: shortText(value.body, 120),
      };
    }
    case 'categories': {
      const columns = Number(value.columns);
      return {
        ...section,
        body: shortText(value.body, 120),
        columns: (columns === 2 || columns === 3 || columns === 4 || columns === 6 ? columns : 3) as StoreSection['columns'],
      };
    }
    case 'testimonials': {
      const reviewIds = Array.isArray(value.reviewIds)
        ? Array.from(new Set(value.reviewIds.filter((id): id is string => typeof id === 'string'))).slice(0, 3)
        : [];
      if (!reviewIds.length) return null;
      return { ...section, reviewIds };
    }
    case 'faq': {
      const items = Array.isArray(value.items)
        ? value.items
            .map((entry) => {
              const item = (entry ?? {}) as Record<string, unknown>;
              const q = shortText(item.q, 120);
              const a = longText(item.a, 400);
              return q && a ? { q, a } : null;
            })
            .filter((item): item is { q: string; a: string } => item !== null)
            .slice(0, 5)
        : [];
      if (!items.length) return null;
      return { ...section, items };
    }
    case 'payments': {
      const methods = Array.isArray(value.methods)
        ? Array.from(
            new Set(
              value.methods.filter(
                (method): method is string =>
                  typeof method === 'string' && (STORE_PAYMENT_METHODS as readonly string[]).includes(method),
              ),
            ),
          ).slice(0, 5)
        : [];
      if (!methods.length) return null;
      return { ...section, methods };
    }
    case 'hoursMap':
      return { ...section, body: shortText(value.body, 120) };
    case 'whatsappCta': {
      const body = shortText(value.body, 120);
      return { ...section, body };
    }
    default:
      return null;
  }
}

function normalizeMenu(raw: unknown): StoreMenuItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry, index) => {
      const item = (entry ?? {}) as Record<string, unknown>;
      const label = shortText(item.label, 20);
      const href = imageUrl(item.href);
      if (!label || !href) return null;
      return {
        id: typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 40) : `menu-${index + 1}`,
        label,
        href,
      };
    })
    .filter((item): item is StoreMenuItem => item !== null)
    .slice(0, STORE_MENU_MAX);
}

function normalizeHours(raw: unknown): StoreHour[] {
  if (!Array.isArray(raw)) return STORE_HOURS_DEFAULT;
  const byDay = new Map<number, StoreHour>();
  for (const entry of raw) {
    const value = (entry ?? {}) as Record<string, unknown>;
    const day = Number(value.day);
    if (!Number.isInteger(day) || day < 0 || day > 6) continue;
    byDay.set(day, {
      day,
      closed: bool(value.closed, false),
      open: timeOfDay(value.open, '08:00'),
      close: timeOfDay(value.close, '20:00'),
    });
  }
  // Tous les jours doivent exister : un jour absent reprend le défaut.
  return STORE_HOURS_DEFAULT.map((fallback) => byDay.get(fallback.day) ?? fallback);
}

/**
 * Ramène n'importe quel objet (v1 compris) à une apparence v2 valide.
 *
 * Règle : une valeur inconnue retombe sur le défaut, elle ne fait jamais
 * échouer le rendu. Un objet enregistré avant l'ajout d'une option continue de
 * s'afficher après la mise à jour.
 */
export function normalizeAppearance(raw: unknown): StoreAppearance {
  if (!raw || typeof raw !== 'object') return DEFAULT_APPEARANCE;
  const value = raw as Record<string, unknown>;

  const header = (value.header ?? {}) as Record<string, unknown>;
  const layout = (value.layout ?? {}) as Record<string, unknown>;
  const card = (value.card ?? {}) as Record<string, unknown>;
  const trust = (value.trust ?? {}) as Record<string, unknown>;
  const seo = (value.seo ?? {}) as Record<string, unknown>;
  const pages = (value.pages ?? {}) as Record<string, unknown>;
  const productPage = (value.productPage ?? {}) as Record<string, unknown>;

  const badges = Array.isArray(header.badges)
    ? Array.from(
        new Set(
          header.badges.filter((badge): badge is StoreBadgeKey =>
            STORE_BADGES.some((entry) => entry.key === badge),
          ),
        ),
      ).slice(0, 3)
    : [];

  const customBadges = Array.isArray(header.customBadges)
    ? header.customBadges.map((badge) => shortText(badge, 16)).filter(Boolean).slice(0, 2)
    : [];

  const desktopColumns = Number(layout.desktopColumns);
  const mobileColumns = Number(layout.mobileColumns);

  /* v1 → v2 : les blocs deviennent des sections, dans le même ordre. */
  const rawSections = Array.isArray(value.sections)
    ? value.sections
    : Array.isArray(value.blocks)
      ? (value.blocks as unknown[])
      : [];

  const sections = rawSections
    .slice(0, STORE_SECTION_MAX)
    .map(normalizeSection)
    .filter((section): section is StoreSection => section !== null);

  /* v1 → v2 : `type` portait une graisse, il porte maintenant une échelle. */
  const legacyType = value.type;
  const type = oneOf(
    legacyType,
    STORE_TYPES.map((entry) => entry.key),
    legacyType === 'light' ? 'regular' : legacyType === 'subtle' ? 'compact' : DEFAULT_APPEARANCE.type,
  );

  const requestedAccent = oneOf(
    value.accent,
    STORE_ACCENTS.map((entry) => entry.key),
    DEFAULT_APPEARANCE.accent,
  );
  const customAccent = hexColor(value.customAccent) || DEFAULT_APPEARANCE.customAccent;
  const surface = oneOf(value.surface, STORE_SURFACES.map((s) => s.key), DEFAULT_APPEARANCE.surface);
  // Une couleur libre est conservée telle quelle : `accentOf` la ramène à une
  // valeur lisible (assombrie jusqu'à 4,5:1, sinon encre).
  const accent = requestedAccent;

  const faq = Array.isArray(pages.faq)
    ? pages.faq
        .map((entry) => {
          const item = (entry ?? {}) as Record<string, unknown>;
          const q = shortText(item.q, 120);
          const a = longText(item.a, 400);
          return q && a ? { q, a } : null;
        })
        .filter((item): item is { q: string; a: string } => item !== null)
        .slice(0, 5)
    : [];

  return {
    v: 2,
    accent,
    customAccent,
    surface,
    type,
    font: oneOf(value.font, STORE_FONTS.map((f) => f.key), DEFAULT_APPEARANCE.font),
    radius: oneOf(value.radius, STORE_RADII.map((r) => r.key), DEFAULT_APPEARANCE.radius),
    density: oneOf(value.density, STORE_DENSITIES.map((d) => d.key), DEFAULT_APPEARANCE.density),
    motion: oneOf(value.motion, STORE_MOTIONS.map((m) => m.key), DEFAULT_APPEARANCE.motion),

    header: {
      template: oneOf(
        header.template,
        STORE_HEADER_TEMPLATES.map((t) => t.key),
        DEFAULT_APPEARANCE.header.template,
      ),
      coverHeight: oneOf(
        header.coverHeight,
        STORE_COVER_HEIGHTS.map((c) => c.key),
        DEFAULT_APPEARANCE.header.coverHeight,
      ),
      coverOverlay: oneOf(
        header.coverOverlay,
        STORE_COVER_OVERLAYS.map((o) => o.key),
        DEFAULT_APPEARANCE.header.coverOverlay,
      ),
      logoShape: oneOf(header.logoShape, STORE_LOGO_SHAPES.map((l) => l.key), DEFAULT_APPEARANCE.header.logoShape),
      tagline: shortText(header.tagline, 60),
      announcement: shortText(header.announcement, 80),
      badges,
      customBadges,
      menu: normalizeMenu(header.menu),
    },

    layout: {
      showAbout: bool(layout.showAbout, true),
      showStats: bool(layout.showStats, true),
      showSocials: bool(layout.showSocials, true),
      desktopColumns: (desktopColumns === 3 || desktopColumns === 4 || desktopColumns === 5 || desktopColumns === 6
        ? desktopColumns
        : DEFAULT_APPEARANCE.layout.desktopColumns) as 3 | 4 | 5 | 6,
      mobileColumns: (mobileColumns === 1 || mobileColumns === 2
        ? mobileColumns
        : DEFAULT_APPEARANCE.layout.mobileColumns) as 1 | 2,
      catalogue: oneOf(layout.catalogue, ['grid', 'list'] as const, 'grid'),
      filters: bool(layout.filters, false),
      stickyCartBar: bool(layout.stickyCartBar, true),
    },

    card: {
      ratio: oneOf(card.ratio, ['square', 'portrait', 'landscape', 'tall'] as const, DEFAULT_APPEARANCE.card.ratio),
      cta: oneOf(card.cta, ['always', 'hover', 'none'] as const, DEFAULT_APPEARANCE.card.cta),
      strikePrice: bool(card.strikePrice, true),
      meta: bool(card.meta, true),
      stockBadge: oneOf(card.stockBadge, ['none', 'low', 'all'] as const, 'none'),
    },

    sections,

    productPage: {
      gallery: oneOf(productPage.gallery, ['stacked', 'carousel'] as const, 'stacked'),
      stickyCta: bool(productPage.stickyCta, true),
      trustBlock: bool(productPage.trustBlock, true),
      related: oneOf(productPage.related, ['none', 'category', 'store'] as const, 'store'),
      descriptionPosition: oneOf(productPage.descriptionPosition, ['tabs', 'stacked'] as const, 'stacked'),
    },

    trust: {
      whatsapp: shortText(trust.whatsapp, 24),
      delivery: shortText(trust.delivery, 80),
      delay: shortText(trust.delay, 40),
      returns: longText(trust.returns, 300),
      hours: normalizeHours(trust.hours),
      payments: Array.isArray(trust.payments)
        ? Array.from(
            new Set(
              trust.payments.filter(
                (method): method is string =>
                  typeof method === 'string' && (STORE_PAYMENT_METHODS as readonly string[]).includes(method),
              ),
            ),
          )
        : [],
      mapUrl: imageUrl(trust.mapUrl),
    },

    seo: {
      title: shortText(seo.title, 60),
      description: shortText(seo.description, 155),
    },

    pages: {
      about: longText(pages.about, 1200),
      faq,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Tokens                                                             */
/* ------------------------------------------------------------------ */

export function accentOf(appearance: StoreAppearance): StoreAccent {
  if (appearance.accent === 'custom') {
    // La couleur libre est utilisée **telle quelle** : un jaune reste un jaune.
    // C'est le texte posé dessus qui s'adapte (blanc ou encre, au contraste le
    // plus fort), et les libellés d'accent qui prennent la variante lisible
    // (`accentTextOf`). Assombrir l'aplat donnait l'impression que le choix
    // n'était jamais appliqué.
    const base = hexColor(appearance.customAccent) ?? '#2e3236';
    const white = contrastRatio(base, '#ffffff');
    const ink = contrastRatio(base, '#2b2f33');
    return {
      key: 'custom',
      label: 'Personnalisée',
      accent: base,
      hover: mix(base, '#000000', 0.18),
      soft: mix(base, '#ffffff', 0.94),
      on: white >= ink ? '#ffffff' : '#2b2f33',
    };
  }
  return STORE_ACCENTS.find((entry) => entry.key === appearance.accent) ?? STORE_ACCENTS[0];
}

/**
 * Variante de l'accent utilisable en **texte** sur le fond de la boutique.
 *
 * Un aplat supporte toutes les teintes (le texte s'inverse dessus), mais un
 * libellé coloré sur fond blanc devient illisible dès que la couleur est
 * claire. On assombrit donc la teinte par pas jusqu'au seuil AA — sans jamais
 * toucher à l'aplat, qui garde la couleur exacte choisie par le vendeur.
 */
export function accentTextOf(appearance: StoreAppearance): string {
  return ensureReadableAccent(accentOf(appearance).accent, surfaceOf(appearance));
}

export function surfaceOf(appearance: StoreAppearance): string {
  return STORE_SURFACES.find((entry) => entry.key === appearance.surface)?.value ?? '#ffffff';
}

export function typeOf(appearance: StoreAppearance) {
  return STORE_TYPES.find((entry) => entry.key === appearance.type) ?? STORE_TYPES[1];
}

export function fontOf(appearance: StoreAppearance) {
  return STORE_FONTS.find((entry) => entry.key === appearance.font) ?? STORE_FONTS[0];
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
  const font = fontOf(appearance);
  return {
    '--color-brand': accent.accent,
    '--color-brand-hover': accent.hover,
    '--color-brand-soft': accent.soft,
    '--color-brand-tint': mix(accent.accent, '#ffffff', 0.86),
    '--store-accent': accent.accent,
    '--store-accent-hover': accent.hover,
    '--store-accent-soft': accent.soft,
    '--store-on-accent': accent.on,
    '--store-accent-text': accentTextOf(appearance),
    '--store-surface': surfaceOf(appearance),
    '--store-radius': radiusOf(appearance),
    '--store-gap': gapOf(appearance),
    '--store-heading-weight': String(type.weight),
    '--store-heading-tracking': type.tracking,
    '--store-base-size': type.base,
    '--store-font': font.stack,
    '--store-duration': appearance.motion === 'off' ? '0ms' : '160ms',
  } as CSSProperties;
}

/** Ratio du visuel produit, en classe Tailwind. */
export function cardAspectClass(appearance: StoreAppearance | null | undefined): string {
  const ratio = appearance?.card.ratio ?? 'square';
  return STORE_CARD_RATIOS.find((entry) => entry.key === ratio)?.className ?? 'aspect-square';
}

/**
 * Une apparence est-elle lisible ?
 *
 * Le critère porte sur la **variante texte** de l'accent, pas sur l'aplat :
 * un jaune vif est parfaitement lisible en fond de bouton (texte encre), et
 * c'est la déclinaison assombrie qui sert aux libellés. Refuser la publication
 * d'un accent clair empêchait le vendeur d'appliquer la couleur qu'il voulait.
 */
export function appearanceIsReadable(appearance: StoreAppearance): boolean {
  return contrastRatio(accentTextOf(appearance), surfaceOf(appearance)) >= 4.5;
}

/** Fusionne une recette dans l'apparence courante, sans toucher aux contenus. */
export function applyRecipe(current: StoreAppearance, recipe: StoreRecipe): StoreAppearance {
  return normalizeAppearance({
    ...current,
    ...recipe.patch,
    header: { ...current.header, ...(recipe.patch.header ?? {}) },
    card: { ...current.card, ...(recipe.patch.card ?? {}) },
    layout: { ...current.layout, ...(recipe.patch.layout ?? {}) },
    sections: current.sections,
    pages: current.pages,
    seo: current.seo,
    trust: current.trust,
  });
}

/* ------------------------------------------------------------------ */
/* Aides de lecture                                                   */
/* ------------------------------------------------------------------ */

const DAY_LABELS = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
const DAY_SHORT = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];

export function dayLabel(day: number, short = false): string {
  const list = short ? DAY_SHORT : DAY_LABELS;
  return list[day] ?? '';
}

/** Ordre d'affichage : lundi d'abord, dimanche en dernier. */
export function hoursInWeekOrder(hours: StoreHour[]): StoreHour[] {
  return [1, 2, 3, 4, 5, 6, 0]
    .map((day) => hours.find((entry) => entry.day === day))
    .filter((entry): entry is StoreHour => Boolean(entry));
}

/** Boutique ouverte maintenant ? (calculé côté client, jamais au rendu serveur) */
export function isOpenAt(hours: StoreHour[], date: Date): boolean {
  const entry = hours.find((item) => item.day === date.getDay());
  if (!entry || entry.closed) return false;
  const minutes = date.getHours() * 60 + date.getMinutes();
  const [openH, openM] = entry.open.split(':').map(Number);
  const [closeH, closeM] = entry.close.split(':').map(Number);
  return minutes >= openH * 60 + openM && minutes < closeH * 60 + closeM;
}

/** Diff lisible entre deux apparences, pour le bouton « Publier ». */
export function appearanceChanges(next: StoreAppearance, previous: StoreAppearance | null): string[] {
  if (!previous) return ['Première publication'];
  const changes: string[] = [];
  if (next.accent !== previous.accent || next.customAccent !== previous.customAccent) changes.push('couleur d\u2019accent');
  if (next.surface !== previous.surface) changes.push('fond');
  if (next.type !== previous.type || next.font !== previous.font) changes.push('typographie');
  if (next.radius !== previous.radius || next.density !== previous.density) changes.push('angles et densité');
  if (JSON.stringify(next.header) !== JSON.stringify(previous.header)) changes.push('en-tête');
  if (JSON.stringify(next.sections) !== JSON.stringify(previous.sections)) changes.push('sections');
  if (JSON.stringify(next.card) !== JSON.stringify(previous.card)) changes.push('cartes produit');
  if (JSON.stringify(next.productPage) !== JSON.stringify(previous.productPage)) changes.push('fiche produit');
  if (JSON.stringify(next.trust) !== JSON.stringify(previous.trust)) changes.push('confiance');
  if (JSON.stringify(next.seo) !== JSON.stringify(previous.seo)) changes.push('référencement');
  if (JSON.stringify(next.pages) !== JSON.stringify(previous.pages)) changes.push('pages');
  return changes;
}
