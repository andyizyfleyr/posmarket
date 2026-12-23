/**
 * Loader d'images Next.js : AUCUNE image n'est optimisée côté Vercel.
 *
 * Les visuels produits sont déjà compressés en WebP (max 1600 px) à l'upload
 * (`src/utils/image-optimization.ts`). Le passage par l'optimiseur Vercel
 * ne produisait donc qu'un double encodage — et surtout des octets facturés
 * en « Fast Data Transfer » pour chaque vignette, à chaque visite.
 *
 * Les images sont servies directement depuis R2 (préconnecté dans
 * `src/app/layout.tsx`) ou depuis Unsplash ; les URLs historiques
 * `/api/image/*` continuent de fonctionner telles quelles.
 */
/** Endpoints produits qui savent renvoyer une vignette (`?w=`) déjà encodée. */
const THUMBNAILABLE = /^\/api\/products\/[^/?#]+\/image(?:[?#]|$)/;

export default function imageLoader({
  src,
  width,
}: {
  src: string;
  width?: number;
  quality?: number;
}) {
  // L'URL est servie telle quelle, sauf pour les visuels produits : la route
  // `/api/products/{id}/image` sait réduire et réencoder l'image (`sharp`),
  // ce qui évite de télécharger une photo de plusieurs mégaoctets pour une
  // vignette de 180 px sur téléphone. Les octets sortent toujours de notre
  // domaine : aucune image ne transite par l'optimiseur facturé de Vercel.
  if (
    typeof width === 'number' &&
    Number.isFinite(width) &&
    width > 0 &&
    THUMBNAILABLE.test(src) &&
    !/[?&]w=/.test(src)
  ) {
    return `${src}${src.includes('?') ? '&' : '?'}w=${Math.round(width)}`;
  }
  return src;
}
