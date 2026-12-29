
import { BusinessVertical, SubscriptionPlan, SubscriptionTier } from '@/types';
 
export const MAIN_CATEGORIES = [
  'Cosmétique & Emballage',
  'Électronique & High-Tech',
  'Mode & Accessoires',
  'Épicerie & Supermarché',
  'Restauration & Livraison Rapide',
  'Mobilier & Décoration',
  'Beauté, Santé & Bien-être',
  'Auto & Moto',
  'Sport & Loisirs',
  'Bricolage & Jardin',
  'Livres & Papeterie',
  'Jouets & Enfants',
  'Divers'
];

/**
 * Taxonomie par verticale.
 *
 * `MAIN_CATEGORIES` mélange historiquement commerce et restauration : sans ce
 * découpage, un produit de resto apparaissait dans les sections d'un shop et
 * l'inverse. Les catégories Food comme Shopping ne doivent jamais être
 * mélangées, pas plus que leurs produits.
 */
export const FOOD_MAIN_CATEGORIES = [
  'Restauration & Livraison Rapide',
  'Épicerie & Supermarché',
];

/**
 * Catégories des produits digitaux (fichiers, licences, contenus).
 *
 * Volontairement exclusives : un produit digital ne doit jamais se retrouver
 * dans une catégorie de marchandise physique, et l'inverse est vrai aussi.
 */
export const DIGITAL_MAIN_CATEGORIES = [
  'Formations & E-books',
  'Templates & Design',
  'Logiciels & Outils',
  'Photo & Vidéo',
  'Audio & Musique',
  'Services numériques',
];

export const SHOPPING_MAIN_CATEGORIES = MAIN_CATEGORIES.filter(
  (category) =>
    !FOOD_MAIN_CATEGORIES.includes(category) &&
    !DIGITAL_MAIN_CATEGORIES.includes(category),
);

/** Normalise une valeur libre en verticale connue ('shopping' par défaut). */
export function asVertical(value: unknown): BusinessVertical {
  return value === 'food' || value === 'digital' ? value : 'shopping';
}

/** Catégories de la verticale demandée, dans l'ordre d'affichage historique. */
export function categoriesForVertical(vertical: BusinessVertical): string[] {
  if (vertical === 'food') return FOOD_MAIN_CATEGORIES;
  if (vertical === 'digital') return DIGITAL_MAIN_CATEGORIES;
  return SHOPPING_MAIN_CATEGORIES;
}

/** Verticale déduite du nom d'une catégorie. */
export function verticalOfCategory(category: string): BusinessVertical {
  if (FOOD_MAIN_CATEGORIES.includes(category)) return 'food';
  if (DIGITAL_MAIN_CATEGORIES.includes(category)) return 'digital';
  return 'shopping';
}

/**
 * Verticale d'un produit. `businessType` fait foi ; à défaut, on retombe sur la
 * catégorie, la seule information disponible sur les anciennes données.
 */
export function verticalOfProduct(product: {
  businessType?: string | null;
  mainCategory?: string | null;
  category?: string | null;
}): BusinessVertical {
  if (
    product.businessType === 'food' ||
    product.businessType === 'digital' ||
    product.businessType === 'shopping'
  ) {
    return product.businessType;
  }
  return verticalOfCategory(product.mainCategory || product.category || '');
}

/**
 * Libellés dépendant de la verticale.
 *
 * Un resto ne parle pas de « panier » mais de « commande », et la vente en gros
 * n'a aucun sens pour de la restauration : les textes doivent suivre le type de
 * la boutique, sinon un shop affiche du vocabulaire de resto et inversement.
 */
export function cartNoun(vertical: BusinessVertical): string {
  return vertical === 'food' ? 'Commande' : 'Panier';
}

export function cartNounLower(vertical: BusinessVertical): string {
  return vertical === 'food' ? 'commande' : 'panier';
}

/** Les tarifs de gros n'existent que pour le commerce. */
export function wholesaleLabel(vertical: BusinessVertical): string {
  if (vertical === 'food') return 'Restauration';
  if (vertical === 'digital') return 'Numérique';
  return 'Commerce';
}

/**
 * Vocabulaire de la remise au client.
 *
 * Une boutique physique livre, une boutique digitale met à disposition : tous
 * les écrans réutilisent ce libellé pour ne jamais parler de « livraison »
 * d'un fichier.
 */
export function fulfillmentLabel(vertical: BusinessVertical): string {
  return vertical === 'digital' ? 'Achat numérique' : 'Livraison';
}

export function fulfillmentPastLabel(vertical: BusinessVertical): string {
  if (vertical === 'digital') return 'Disponible';
  return vertical === 'food' ? 'Prêt' : 'Livré';
}

export function fulfillmentCopy(vertical: BusinessVertical): string {
  if (vertical === 'digital') {
    return 'Contenu numérique — disponible dès la confirmation du paiement.';
  }
  if (vertical === 'food') {
    return 'Préparé par la boutique, retrait ou livraison selon les zones desservies.';
  }
  return 'Expédié par la boutique, paiement à la livraison disponible.';
}

/** Un produit digital n'a ni stock ni frais d’envoi. */
export function verticalHasStock(vertical: BusinessVertical): boolean {
  return vertical !== 'digital';
}

export function verticalHasDeliveryAddress(vertical: BusinessVertical): boolean {
  return vertical !== 'digital';
}

export const CATEGORY_MAPPING: Record<string, string> = {
  'Boîtes pour Crème de Visage': 'Cosmétique & Emballage',
  'Boîtes pour Savon': 'Cosmétique & Emballage',
  'Boîtes pour Gel Douche': 'Cosmétique & Emballage',
  'Boîtes pour Poudre': 'Cosmétique & Emballage',
  'Boîtes pour Parfum': 'Cosmétique & Emballage',
  'Boîtes pour Lotion': 'Cosmétique & Emballage',
  'Boîtes pour Huile': 'Cosmétique & Emballage',
  'Boîtes pour Sérum': 'Cosmétique & Emballage',
  'Matière Première': 'Cosmétique & Emballage',
  'Outils Professionnels': 'Cosmétique & Emballage',
  'Électronique': 'Électronique & High-Tech',
  'Téléphones & Tablettes': 'Électronique & High-Tech',
  'Audio': 'Électronique & High-Tech',
  'Gaming': 'Électronique & High-Tech',
  'Télévision': 'Électronique & High-Tech',
  'Beauté': 'Beauté, Santé & Bien-être',
  'Maquillage & Soins': 'Beauté, Santé & Bien-être',
  'Santé': 'Beauté, Santé & Bien-être',
  'Vêtements': 'Mode & Accessoires',
  'Chaussures': 'Mode & Accessoires',
  'Montres': 'Mode & Accessoires',
  'Sacs & Bagages': 'Mode & Accessoires',
  'Alimentation': 'Épicerie & Supermarché',
  'Boissons': 'Épicerie & Supermarché',
  'Légumes & Fruits': 'Épicerie & Supermarché',
  'Petit Déjeuner Resto': 'Restauration & Livraison Rapide',
  'Déjeuner Resto': 'Restauration & Livraison Rapide',
  'Dîner Resto': 'Restauration & Livraison Rapide',
  'Plats Cuisinés': 'Restauration & Livraison Rapide',
  'Fast-Food & Snacks': 'Restauration & Livraison Rapide',
  'Desserts & Douceurs': 'Restauration & Livraison Rapide',
  'Boissons Resto': 'Restauration & Livraison Rapide',
  'Mobilier': 'Mobilier & Décoration',
  'Sport': 'Sport & Loisirs',
  'Loisirs': 'Sport & Loisirs',
  'Auto': 'Auto & Moto',
  'Moto': 'Auto & Moto',
  'Bricolage': 'Bricolage & Jardin',
  'Jardin': 'Bricolage & Jardin',
  'Livres Physique': 'Livres & Papeterie',
  'Papeterie': 'Livres & Papeterie',
  'Jouets': 'Jouets & Enfants',
  'Bébés': 'Jouets & Enfants',
  /*
   * Trente rayons ajoutés après les premiers retours vendeurs : les catégories
   * existantes étaient trop larges (« Alimentation » couvrait les épices, les
   * céréales et les couches). Chaque ajout suit une catégorie parente déjà
   * présente, pour que le filtre par verticale continue de marcher.
   * La migration 0082 pose les mêmes lignes en base, à l'identique.
   */
  'Flacons & Pots': 'Cosmétique & Emballage',
  'Étiquettes & Stickers': 'Cosmétique & Emballage',
  'Sacs Kraft & Emballage': 'Cosmétique & Emballage',
  'Accessoires Téléphone': 'Électronique & High-Tech',
  'Informatique': 'Électronique & High-Tech',
  'Énergie & Solaire': 'Électronique & High-Tech',
  'Bijoux & Fantaisie': 'Mode & Accessoires',
  'Pagnes & Tissus': 'Mode & Accessoires',
  'Lunettes': 'Mode & Accessoires',
  'Produits Locaux': 'Épicerie & Supermarché',
  'Épices & Condiments': 'Épicerie & Supermarché',
  'Céréales & Légumineuses': 'Épicerie & Supermarché',
  'Huiles & Corps Gras': 'Épicerie & Supermarché',
  'Hygiène & Entretien': 'Épicerie & Supermarché',
  'Bébé & Couches': 'Épicerie & Supermarché',
  'Grillades & Braisés': 'Restauration & Livraison Rapide',
  'Poisson & Fruits de Mer': 'Restauration & Livraison Rapide',
  'Jus & Cocktails': 'Restauration & Livraison Rapide',
  'Pâtisserie': 'Restauration & Livraison Rapide',
  'Cuisine & Vaisselle': 'Mobilier & Décoration',
  'Linge de Maison': 'Mobilier & Décoration',
  'Soins Capillaires': 'Beauté, Santé & Bien-être',
  'Parfums': 'Beauté, Santé & Bien-être',
  'Compléments Alimentaires': 'Beauté, Santé & Bien-être',
  'Pièces Détachées': 'Auto & Moto',
  'Lubrifiants & Huiles Moteur': 'Auto & Moto',
  'Équipement Sportif': 'Sport & Loisirs',
  'Vélos & Trottinettes': 'Sport & Loisirs',
  'Peinture & Revêtement': 'Bricolage & Jardin',
  'Fournitures Scolaires': 'Livres & Papeterie',
  'Général': 'Divers'
};

export const SUBSCRIPTION_PLANS: Record<'STARTER' | 'PRO' | 'ENTERPRISE', SubscriptionPlan> = {
  STARTER: {
    tier: 'STARTER',
    name: 'Starter',
    description: 'Pour bien commencer.',
    priceMonthly: 12000,
    priceQuarterly: 32000,
    priceAnnual: 120000,
    features: {
      maxStores: 1,
      maxProducts: 50,
      enableStorefront: false,
    }
  },
  PRO: {
    tier: 'PRO',
    name: 'Pro',
    description: 'Pour les commerces en croissance.',
    priceMonthly: 15000,
    priceQuarterly: 40000,
    priceAnnual: 150000,
    features: {
      maxStores: 3,
      maxProducts: 500,
      enableStorefront: true,
    }
  },
  ENTERPRISE: {
    tier: 'ENTERPRISE',
    name: 'Entreprise',
    description: 'Solution complète sans limites.',
    priceMonthly: 20000,
    priceQuarterly: 55000,
    priceAnnual: 200000,
    features: {
      maxStores: 999,
      maxProducts: 999999,
      enableStorefront: true,
    }
  }
};

export function getSubscriptionPlan(tier: SubscriptionTier | null | undefined): SubscriptionPlan | undefined {
  if (!tier) return undefined;
  if (tier === 'NONE' || tier === 'UNKNOWN') return undefined;
  return SUBSCRIPTION_PLANS[tier];
}
