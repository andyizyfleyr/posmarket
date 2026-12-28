/**
 * Marketing vendeur — définitions des dix systèmes.
 *
 * Ce fichier est **partagé client/serveur** : il ne touche jamais la base. Il
 * porte les valeurs par défaut, les bornes de chaque réglage et la
 * normalisation de la configuration. Une valeur hors bornes n'est jamais
 * refusée brutalement : elle est ramenée dans l'intervalle autorisé, pour que
 * l'écran et le serveur calculent toujours la même chose.
 */

export const MARKETING_SYSTEMS = [
  'referral',
  'share',
  'tiers',
  'flash',
  'bundle',
  'offer',
  'reactivation',
  'reviews',
  'vip',
  'subscription',
] as const;

export type MarketingSystem = (typeof MARKETING_SYSTEMS)[number];

export const isMarketingSystem = (value: unknown): value is MarketingSystem =>
  typeof value === 'string' && (MARKETING_SYSTEMS as readonly string[]).includes(value);

/** Description courte : sert la carte de réglage côté vendeur. */
export type SystemMeta = {
  id: MarketingSystem;
  /** Numéro de la proposition (1 à 10), pour s'y retrouver dans les échanges. */
  order: number;
  title: string;
  tagline: string;
  /** Ce que ça change concrètement, en une phrase sans jargon. */
  benefit: string;
  /** Levier principal : acquisition, panier, confiance, retour. */
  lever: 'Acquisition' | 'Panier' | 'Conversion' | 'Confiance' | 'Retour' | 'Récurrence';
};

export const SYSTEM_META: Record<MarketingSystem, SystemMeta> = {
  referral: {
    id: 'referral',
    order: 1,
    title: 'Parrainage',
    tagline: 'Vos clients amènent leurs amis',
    benefit:
      'Chaque client a un lien. Son ami gagne une remise sur sa première commande, lui aussi — mais seulement quand la commande est réellement payée.',
    lever: 'Acquisition',
  },
  share: {
    id: 'share',
    order: 2,
    title: 'Vitrine & QR code',
    tagline: 'Le flyer, le camion, le statut WhatsApp deviennent des portes d’entrée mesurées',
    benefit:
      'Un QR à imprimer et des liens par canal. Le vendeur voit ce qui amène vraiment des visites et des ventes.',
    lever: 'Acquisition',
  },
  tiers: {
    id: 'tiers',
    order: 3,
    title: 'Paliers de remise',
    tagline: '« Plus que 500 F pour −10 % »',
    benefit:
      'Deux ou trois paliers affichés dans le panier poussent à ajouter un article. Calcul serveur, jamais de saisie.',
    lever: 'Panier',
  },
  flash: {
    id: 'flash',
    order: 4,
    title: 'Ventes flash',
    tagline: 'Trois heures pour profiter',
    benefit:
      'Une fenêtre horaire, une remise, un stock d’articles. Tout s’arrête seul à l’heure dite.',
    lever: 'Conversion',
  },
  bundle: {
    id: 'bundle',
    order: 5,
    title: 'Packs',
    tagline: 'La chemise avec le pantalon',
    benefit:
      'Plusieurs articles pour un prix unique. Dès que le panier contient tous les articles du pack, la remise s’applique.',
    lever: 'Panier',
  },
  offer: {
    id: 'offer',
    order: 6,
    title: 'Offre à faire',
    tagline: 'Le client propose, vous décidez',
    benefit:
      'Sur les articles chers, le client envoie un prix. Vous acceptez, refusez ou contre-offrez en un tap — sans marchandage WhatsApp.',
    lever: 'Conversion',
  },
  reactivation: {
    id: 'reactivation',
    order: 7,
    title: 'Relance automatique',
    tagline: 'Le panier oublié, le client qui n’est pas revenu',
    benefit:
      'Trois messages maximum par client et par mois, au bon moment, avec un coupon au deuxième envoi.',
    lever: 'Retour',
  },
  reviews: {
    id: 'reviews',
    order: 8,
    title: 'Avis automatiques',
    tagline: 'La preuve que d’autres ont acheté',
    benefit:
      'Une demande d’avis part après la livraison. Un avis récompensé d’une remise sur la commande suivante.',
    lever: 'Confiance',
  },
  vip: {
    id: 'vip',
    order: 9,
    title: 'Vente privée VIP',
    tagline: 'Vos meilleurs clients servis d’abord',
    benefit:
      'Les clients qui commandent souvent voient les ventes flash avant les autres. Liste calculée, jamais choisie à la main.',
    lever: 'Retour',
  },
  subscription: {
    id: 'subscription',
    order: 10,
    title: 'Abonnement mensuel',
    tagline: '« Je rachète chaque mois »',
    benefit:
      'Riz, savon, gaz, recharges : le client s’abonne, reçoit un rappel et commande en un tap, avec une remise de fidélité.',
    lever: 'Récurrence',
  },
};

/* -------------------------------------------------------------------------- */
/* Bornes et normalisation                                                    */
/* -------------------------------------------------------------------------- */

const toInt = (value: unknown, fallback: number, min: number, max: number): number => {
  const parsed = Math.round(Number(value));
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
};

const toPct = (value: unknown, fallback: number, min = 0, max = 50): number =>
  toInt(value, fallback, min, max);

const toBool = (value: unknown, fallback: boolean): boolean =>
  typeof value === 'boolean' ? value : fallback;

export type TierConfig = { min: number; pct: number };

export type MarketingConfig = {
  referral: { rewardReferrer: number; rewardReferee: number; maxPerMonth: number };
  share: { printHint: boolean };
  tiers: { tiers: TierConfig[]; freeDeliveryFrom: number };
  flash: { notifyPush: boolean };
  bundle: { maxSuggestions: number };
  offer: {
    minAmount: number;
    minPctOfPrice: number;
    maxDiscountPct: number;
    expiresHours: number;
  };
  reactivation: {
    abandoned24h: boolean;
    abandoned72h: boolean;
    couponPct: number;
    couponHours: number;
    dormantDays: number;
    maxPerMonth: number;
  };
  reviews: { delayDays: number; rewardAmount: number; rewardExpiresDays: number };
  vip: { minOrders: number; minSpent: number; earlyAccessHours: number };
  subscription: { discountPct: number; defaultInterval: number };
};

export const DEFAULT_CONFIG: MarketingConfig = {
  referral: { rewardReferrer: 1000, rewardReferee: 1000, maxPerMonth: 5 },
  share: { printHint: true },
  tiers: {
    tiers: [
      { min: 10_000, pct: 5 },
      { min: 20_000, pct: 10 },
    ],
    freeDeliveryFrom: 25_000,
  },
  flash: { notifyPush: true },
  bundle: { maxSuggestions: 3 },
  offer: { minAmount: 5_000, minPctOfPrice: 60, maxDiscountPct: 30, expiresHours: 24 },
  reactivation: {
    abandoned24h: true,
    abandoned72h: true,
    couponPct: 5,
    couponHours: 24,
    dormantDays: 30,
    maxPerMonth: 3,
  },
  reviews: { delayDays: 3, rewardAmount: 2_000, rewardExpiresDays: 30 },
  vip: { minOrders: 3, minSpent: 50_000, earlyAccessHours: 48 },
  subscription: { discountPct: 5, defaultInterval: 30 },
};

/**
 * Ramène une configuration brute dans les bornes autorisées.
 *
 * Pourquoi normaliser plutôt que refuser : un vendeur qui tape « 300 000 » dans
 * un champ de remise doit voir 50 % (le maximum), pas une erreur qui bloque
 * l'enregistrement. Le serveur et l'écran lisent ensuite la même valeur.
 */
export function normalizeConfig<S extends MarketingSystem>(
  system: S,
  raw: unknown,
): MarketingConfig[S] {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const result: MarketingConfig[MarketingSystem] = (() => {
    switch (system) {
      case 'referral': {
        const d = DEFAULT_CONFIG.referral
        return {
          rewardReferrer: toInt(source.rewardReferrer, d.rewardReferrer, 0, 20_000),
          rewardReferee: toInt(source.rewardReferee, d.rewardReferee, 0, 20_000),
          maxPerMonth: toInt(source.maxPerMonth, d.maxPerMonth, 1, 50),
        }
      }

      case 'share': {
        const d = DEFAULT_CONFIG.share
        return { printHint: toBool(source.printHint, d.printHint) }
      }

      case 'tiers': {
        const d = DEFAULT_CONFIG.tiers
        const rawTiers = Array.isArray(source.tiers) ? source.tiers : []
        const tiers = rawTiers
          .map((tier) => {
            const row = (tier && typeof tier === 'object' ? tier : {}) as Record<string, unknown>
            return {
              min: toInt(row.min, 0, 1_000, 5_000_000),
              pct: toPct(row.pct, 0, 0, 30),
            }
          })
          .filter((tier) => tier.min > 0 && tier.pct > 0)
          .sort((a, b) => a.min - b.min)
          .slice(0, 3)
        return {
          tiers: tiers.length > 0 ? tiers : d.tiers,
          freeDeliveryFrom: toInt(source.freeDeliveryFrom, d.freeDeliveryFrom, 0, 5_000_000),
        }
      }

      case 'flash': {
        const d = DEFAULT_CONFIG.flash
        return { notifyPush: toBool(source.notifyPush, d.notifyPush) }
      }

      case 'bundle': {
        const d = DEFAULT_CONFIG.bundle
        return { maxSuggestions: toInt(source.maxSuggestions, d.maxSuggestions, 1, 6) }
      }

      case 'offer': {
        const d = DEFAULT_CONFIG.offer
        return {
          minAmount: toInt(source.minAmount, d.minAmount, 1_000, 1_000_000),
          minPctOfPrice: toPct(source.minPctOfPrice, d.minPctOfPrice, 30, 100),
          maxDiscountPct: toPct(source.maxDiscountPct, d.maxDiscountPct, 5, 50),
          expiresHours: toInt(source.expiresHours, d.expiresHours, 2, 168),
        }
      }

      case 'reactivation': {
        const d = DEFAULT_CONFIG.reactivation
        return {
          abandoned24h: toBool(source.abandoned24h, d.abandoned24h),
          abandoned72h: toBool(source.abandoned72h, d.abandoned72h),
          couponPct: toPct(source.couponPct, d.couponPct, 0, 20),
          couponHours: toInt(source.couponHours, d.couponHours, 1, 168),
          dormantDays: toInt(source.dormantDays, d.dormantDays, 7, 365),
          maxPerMonth: toInt(source.maxPerMonth, d.maxPerMonth, 1, 10),
        }
      }

      case 'reviews': {
        const d = DEFAULT_CONFIG.reviews
        return {
          delayDays: toInt(source.delayDays, d.delayDays, 0, 30),
          rewardAmount: toInt(source.rewardAmount, d.rewardAmount, 0, 10_000),
          rewardExpiresDays: toInt(source.rewardExpiresDays, d.rewardExpiresDays, 7, 365),
        }
      }

      case 'vip': {
        const d = DEFAULT_CONFIG.vip
        return {
          minOrders: toInt(source.minOrders, d.minOrders, 1, 50),
          minSpent: toInt(source.minSpent, d.minSpent, 0, 10_000_000),
          earlyAccessHours: toInt(source.earlyAccessHours, d.earlyAccessHours, 0, 168),
        }
      }

      case 'subscription': {
        const d = DEFAULT_CONFIG.subscription
        return {
          discountPct: toPct(source.discountPct, d.discountPct, 0, 20),
          defaultInterval: toInt(source.defaultInterval, d.defaultInterval, 7, 90),
        }
      }

      default:
        return DEFAULT_CONFIG.referral
    }
  })()

  return result as MarketingConfig[S]
}

/** Ligne de réglage telle que l'enregistre la base, convertie pour l'écran. */
export type SystemState = {
  system: MarketingSystem;
  enabled: boolean;
  config: MarketingConfig[MarketingSystem];
};

export const formatFcfa = (value: number): string =>
  `${new Intl.NumberFormat('fr-FR').format(Math.round(value || 0))} F`;

export const OFFER_STATUS_LABELS: Record<string, string> = {
  PENDING: 'En attente',
  ACCEPTED: 'Acceptée',
  COUNTERED: 'Contre-offre',
  REFUSED: 'Refusée',
  EXPIRED: 'Expirée',
  USED: 'Utilisée',
};

export const SUBSCRIPTION_STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Actif',
  PAUSED: 'En pause',
  CANCELLED: 'Arrêté',
};
