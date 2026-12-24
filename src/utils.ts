export const formatNumber = (num: number): string => {
  if (num === undefined || num === null || isNaN(num)) return '0';
  if (num >= 1_000_000_000) {
    const value = num / 1_000_000_000;
    return value % 1 === 0 ? `${value}B` : `${value.toFixed(1).replace(/\.0$/, '')}B`;
  }
  if (num >= 1_000_000) {
    const value = num / 1_000_000;
    return value % 1 === 0 ? `${value}M` : `${value.toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (num >= 1_000) {
    const value = num / 1_000;
    return value % 1 === 0 ? `${value}K` : `${value.toFixed(1).replace(/\.0$/, '')}K`;
  }
  return num.toString();
};

export const formatCurrency = (amount: number): string => {
  if (amount === undefined || amount === null || isNaN(amount)) return '0 FCFA';
  return Math.floor(amount).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ") + " FCFA";
};

/**
 * Prix affiché côté acheteur. Un produit numérique peut être offert : un
 * montant nul ne s'écrit pas « 0 FCFA » mais « Gratuit », sinon l'acheteur
 * croit à une erreur de prix.
 */
export const formatPriceLabel = (amount: number | string | null | undefined): string => {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) return 'Gratuit';
  return formatCurrency(value);
};

/** Libellé français d'un moyen de paiement (enum interne ou valeur libre). */
export const formatPaymentMethod = (method?: string | null): string => {
  const m = String(method || '').trim().toUpperCase();
  switch (m) {
    case 'CASH':
    case 'ESPECES':
      return 'Espèces';
    case 'MOBILE_MONEY':
    case 'MOBILE MONEY':
      return 'Mobile Money';
    case 'CARD':
    case 'CARTE':
      return 'Carte bancaire';
    case 'BANK_TRANSFER':
      return 'Virement bancaire';
    case 'OTHER':
      return 'Autre';
    default:
      return method ? String(method) : '—';
  }
};

/** Note affichée à la française : 4,8 (et non 4.8). */
export const formatRating = (rating: number): string =>
  (Number.isFinite(rating) ? rating : 0).toFixed(1).replace('.', ',');

/**
 * Fourchette de prix des variantes actives. Sert à afficher « dès X FCFA »
 * sur la carte quand les options changent le prix.
 */
export const variantPriceRange = (
  product: {
    variants?: Array<{ price?: number | null; enabled?: boolean }> | null;
  } | null
  | undefined,
): { min: number; max: number } | null => {
  const prices = (product?.variants || [])
    .filter((variant) => variant.enabled !== false)
    .map((variant) => Number(variant.price))
    .filter((price) => Number.isFinite(price) && price > 0);
  if (prices.length === 0) return null;
  return { min: Math.min(...prices), max: Math.max(...prices) };
};

/**
 * Prix affiché d'un produit : celui de la variante la moins chère quand le
 * produit en a, sinon le prix de base.
 */
export const displayPriceOf = (
  product: {
    price?: number | null;
    variants?: Array<{ price?: number | null; enabled?: boolean }> | null;
  } | null
  | undefined,
): number => {
  const basePrice = Number(product?.price) || 0;
  return variantPriceRange(product)?.min ?? basePrice;
};

/**
 * Stock réellement disponible : somme des variantes actives quand le produit
 * en a, sinon stock de base. Évite d'afficher « en stock » alors que toutes
 * les variantes sont épuisées.
 */
export const effectiveProductStock = (product: {
  stock?: number | null;
  variants?: Array<{ stock?: number | null; enabled?: boolean }> | null;
} | null | undefined): number => {
  const variants = product?.variants;
  if (Array.isArray(variants) && variants.length > 0) {
    return Math.max(
      0,
      variants.reduce(
        (total, variant) =>
          total + (variant.enabled === false ? 0 : Number(variant.stock) || 0),
        0,
      ),
    );
  }
  return Math.max(0, Number(product?.stock) || 0);
};

/** Remise affichée sur un produit, en pourcentage entier. */
export const productDiscountPercent = (product: {
  price?: number | null;
  originalPrice?: number | null;
} | null | undefined): number => {
  const price = Number(product?.price) || 0;
  const original = Number(product?.originalPrice) || 0;
  if (original <= 0 || price <= 0 || original <= price) return 0;
  return Math.round(((original - price) / original) * 100);
};

/**
 * Produit numérique : businessType fait foi, sinon la catégorie principale.
 *
 * On ne dépend pas d'un import de `@/constants` ici : `utils` est importé par
 * la couche de données, et cette fonction doit rester sans cycle.
 */
export const isDigitalProduct = (product: {
  businessType?: string | null;
  mainCategory?: string | null;
  category?: string | null;
} | null | undefined): boolean => {
  if (!product) return false;
  if (product.businessType) return product.businessType === 'digital';
  const main = product.mainCategory || product.category || '';
  return (
    main === 'Formations & E-books' ||
    main === 'Templates & Design' ||
    main === 'Logiciels & Outils' ||
    main === 'Photo & Vidéo' ||
    main === 'Audio & Musique' ||
    main === 'Services numériques'
  );
};

/**
 * Produit affichable en vitrine : image, prix valide et au moins une unité
 * disponible. Les fiches à 0 FCFA sans variante tarifée sont écartées de
 * l'accueil (elles restent accessibles via la recherche).
 */
export const isMarketableProduct = (
  product: {
    image?: string | null;
    price?: number | null;
    stock?: number | null;
    businessType?: string | null;
    mainCategory?: string | null;
    variants?: Array<{ stock?: number | null; enabled?: boolean }> | null;
  } | null
  | undefined,
): boolean => {
  if (!product?.image) return false;
  if (displayPriceOf(product) <= 0) return false;
  // Un fichier n'a pas de stock : l'exiger le rendrait invisible à l'accueil.
  if (isDigitalProduct(product)) return true;
  return effectiveProductStock(product) > 0;
};

/**
 * Masque le nom complet pour préserver la vie privée des clients dans les avis.
 * Exemple : "Poppy Roberts" -> "P**** R*****"
 */
export const maskName = (name?: string | null): string => {
  if (!name || !name.trim()) return 'Client vérifié';
  const parts = name.trim().split(/\s+/);
  return parts
    .map((part) => {
      if (part.length <= 1) return part + '***';
      return part[0] + '*'.repeat(Math.min(part.length - 1, 5));
    })
    .join(' ');
};

export * from '@/constants/countries';
import { formatPhoneNumber, isValidPhoneNumber } from '@/constants/countries';

// Legacy / Helper aliases for backward-compatibility
export const formatPhoneSN = (value: string): string => {
  return formatPhoneNumber(value);
};

export const isValidPhoneSN = (value: string): boolean => {
  return isValidPhoneNumber(value);
};

export const playSuccessSound = () => {
  try {
    const AudioContextCtor = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    const audioContext = new AudioContextCtor();
    
    // Resume context on mobile
    if (audioContext.state === 'suspended') {
      audioContext.resume();
    }
    
    const oscillator = audioContext.createOscillator();
    const gainNode = audioContext.createGain();
    
    oscillator.connect(gainNode);
    gainNode.connect(audioContext.destination);
    
    oscillator.frequency.setValueAtTime(800, audioContext.currentTime);
    oscillator.frequency.setValueAtTime(1200, audioContext.currentTime + 0.1);
    oscillator.frequency.setValueAtTime(800, audioContext.currentTime + 0.2);
    
    gainNode.gain.setValueAtTime(0.3, audioContext.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.4);
    
    oscillator.start(audioContext.currentTime);
    oscillator.stop(audioContext.currentTime + 0.4);
  } catch {
    console.log('Sound not supported');
  }
};

export const getDaysRemaining = (end: string): number => {
  const endDate = new Date(end);
  const now = new Date();
  const diffTime = endDate.getTime() - now.getTime();
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  return Math.max(0, diffDays);
};

/**
 * Convertit en toute sécurité une date (Date, string ISO, timestamp ou null)
 * en chaîne ISO sans risquer de TypeError si la valeur est déjà sérialisée en string
 * (par ex. suite à un passage dans unstable_cache ou JSON).
 */
export const toIsoDateString = (val: unknown, fallback?: string): string => {
  if (!val) return fallback || '';
  if (val instanceof Date) {
    return isNaN(val.getTime()) ? (fallback || '') : val.toISOString();
  }
  if (typeof val === 'string') {
    return val;
  }
  if (typeof val === 'number') {
    const d = new Date(val);
    return isNaN(d.getTime()) ? (fallback || '') : d.toISOString();
  }
  return fallback || '';
};

export const generateSlug = (text: string): string => {
  return text
    .toString()
    .toLowerCase()
    .normalize('NFD') // remove accents
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^\w-]+/g, '')
    .replace(/--+/g, '-');
};
