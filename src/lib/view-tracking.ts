/**
 * Compteurs de vues publics (boutique et produit).
 *
 * Partagé entre la boutique (`StorefrontView`) et le catalogue de prestations :
 * une visite est comptée une seule fois par onglet, sinon revenir sur la page
 * regonflait le compteur affiché.
 */
export const VIEWED_STORES_KEY = 'storefront_viewed_stores_v1';
export const VIEWED_PRODUCTS_KEY = 'storefront_viewed_products_v1';

/** Nombre maximum d'identifiants mémorisés par liste (mémoire bornée). */
const VIEWED_MAX_ENTRIES = 300;

/**
 * `true` si `id` n'a pas encore été compté pendant cette session d'onglet.
 *
 * Les vues étaient mémorisées dans un `useRef`, réinitialisé à chaque
 * remontage du storefront : le compteur repartait donc à chaque navigation.
 * On garde la mémoire dans `sessionStorage` (par onglet, survit à un
 * rechargement).
 */
export function trackOnceForSession(storageKey: string, id: string): boolean {
  try {
    const raw = sessionStorage.getItem(storageKey);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    const seen: string[] = Array.isArray(parsed) ? (parsed as string[]) : [];
    if (seen.includes(id)) return false;
    seen.push(id);
    const trimmed =
      seen.length > VIEWED_MAX_ENTRIES
        ? seen.slice(seen.length - VIEWED_MAX_ENTRIES)
        : seen;
    sessionStorage.setItem(storageKey, JSON.stringify(trimmed));
    return true;
  } catch {
    // sessionStorage indisponible (mode privé strict) : on ne bloque pas.
    return true;
  }
}
