/**
 * Loader d'images Next.js : AUCUNE image n'est optimisée côté Vercel.
 *
 * Les visuels produits sont servis soit par Cloudflare R2 (`images/…webp`
 * déjà compressé à l'upload), soit, pour les fiches historiques, par
 * `/api/products/{id}/image` qui redirige vers R2. Passer par l'optimiseur
 * Vercel n'ajouterait qu'un double encodage facturé en « Fast Data Transfer ».
 *
 * Aucun paramètre n'est ajouté à l'URL : `?w=` multiplierait les variantes de
 * cache pour un gain nul (la route ne redimensionne pas, elle redirige).
 */
export default function imageLoader({ src }: { src: string; width?: number; quality?: number }) {
  return src;
}
