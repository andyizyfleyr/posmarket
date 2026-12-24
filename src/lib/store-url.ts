/**
 * Adresses publiques des boutiques.
 *
 * Une boutique est servie à la racine du domaine : `/{slug}`. L'ancienne
 * adresse `/store/{slug}` reste valide — elle redirige en 308 vers la nouvelle
 * (sauf pour les slugs réservés, voir plus bas), donc les liens déjà partagés,
 * les e-mails et l'index des moteurs continuent de fonctionner.
 *
 * Un slug qui entre en collision avec une route applicative existante
 * (`/login`, `/product`, `/cart`, un fichier de `public/`…) ne peut pas être
 * servi à la racine : il garde son adresse `/store/{slug}`. `storeUrl()`
 * centralise ce choix pour que l'interface, les e-mails, le plan du site et les
 * données structurées pointent toujours vers une adresse réellement servie.
 */

export const STORE_PATH_PREFIX = '/store';

/**
 * Segments déjà pris à la racine du domaine.
 *
 * Ils viennent de trois sources : les dossiers de `src/app` (routes réelles),
 * les redirections de `next.config.ts`, et les vues clientes servies par la
 * route attrape-tout (`/cart`, `/feed`, `/boutiques`, `/liste/...`).
 * `images`, `brands`, `manifest.json`, etc. sont des fichiers de `public/`.
 */
const RESERVED_ROOT_SEGMENTS = new Set([
  // Routes applicatives
  'api',
  'auth',
  'customers',
  'beopen',
  'category',
  'cgv',
  'confidentialite',
  'dashboard',
  'docs',
  'inventory',
  'login',
  'logout',
  'mon-compte',
  'offline',
  'orders',
  'pam',
  'pos',
  'product',
  'products',
  'settings',
  'store',
  'subscription',
  'telechargement',
  'new-store',
  // Redirections permanentes de next.config.ts
  'prestations',
  'mes-prestations',
  'services',
  // Vues clientes de la place de marché
  'account',
  'boutiques',
  'cart',
  'checkout',
  'paiement',
  'feed',
  'liste',
  // Assets servis depuis public/
  'apple-icon.png',
  'brands',
  'file.svg',
  'globe.svg',
  'icon-192.png',
  'icon-512.png',
  'images',
  'logo-trimmed.png',
  'logo.png',
  'manifest.json',
  'next.svg',
  'sw.js',
  'vercel.svg',
  'window.svg',
  // Fichiers spéciaux Next
  '_next',
  'favicon.ico',
  'opengraph-image',
  'robots.txt',
  'sitemap.xml',
]);

/** Vues clientes : un segment de ce type n'est pas un slug de boutique. */
const CLIENT_ROOT_SEGMENTS = new Set([
  'account',
  'boutiques',
  'cart',
  'checkout',
  'paiement',
  'feed',
  'liste',
  'mes-prestations',
  'prestations',
  'services',
]);

function normalize(value: string | null | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Ce slug ne peut pas être servi à la racine : il garde `/store/{slug}`. */
export function isReservedRootSegment(slug: string | null | undefined): boolean {
  const value = normalize(slug).toLowerCase();
  return value.length > 0 && RESERVED_ROOT_SEGMENTS.has(value);
}

/** Segment correspondant à une vue cliente (`/cart`, `/boutiques`, `/feed`…). */
export function isClientRootSegment(segment: string | null | undefined): boolean {
  const value = normalize(segment).toLowerCase();
  return value.length > 0 && CLIENT_ROOT_SEGMENTS.has(value);
}

/**
 * Adresse publique d'une boutique.
 *
 * `storeUrl('mbc-dekoungbe')` → `/mbc-dekoungbe`
 * `storeUrl('login')` → `/store/login` (slug réservé, servi par l'ancienne route)
 * `storeUrl(null)` → `/boutiques` (repli : le répertoire des boutiques)
 */
export function storeUrl(slugOrId: string | null | undefined): string {
  const value = normalize(slugOrId);
  if (!value) return '/boutiques';
  const encoded = encodeURIComponent(value);
  return isReservedRootSegment(value)
    ? `${STORE_PATH_PREFIX}/${encoded}`
    : `/${encoded}`;
}

/**
 * Slug de boutique contenu dans un chemin racine à un seul segment, ou `null`.
 *
 * `storeSlugFromSegments(['mbc-dekoungbe'])` → `mbc-dekoungbe`
 * `storeSlugFromSegments(['cart'])` → `null` (vue cliente)
 */
export function storeSlugFromSegments(
  segments: string[] | undefined | null,
): string | null {
  if (!segments || segments.length !== 1) return null;
  const [segment] = segments;
  const value = normalize(segment);
  if (!value || value.startsWith('_')) return null;
  if (isReservedRootSegment(value) || isClientRootSegment(value)) return null;
  return value;
}
