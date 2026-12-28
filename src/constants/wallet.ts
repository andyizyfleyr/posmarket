/**
 * Portefeuille : vocabulaire partagé entre le serveur, les écrans et les tests.
 *
 * Rien n'est calculé ici — ce fichier ne décrit que des mots, des libellés et
 * des seuils. Les calculs d'argent vivent dans `src/lib/wallet.ts` (pur) et
 * l'accès à la base dans `src/lib/wallet-server.ts`.
 */

/** Mode d'encaissement d'une boutique. `direct` = rien ne change (défaut). */
export const WALLET_MODES = ['direct', 'platform'] as const;
export type WalletMode = (typeof WALLET_MODES)[number];

export function isWalletMode(value: unknown): value is WalletMode {
  return typeof value === 'string' && (WALLET_MODES as readonly string[]).includes(value);
}

/**
 * Mode d'encaissement effectif d'une boutique.
 *
 * Toute valeur inconnue (ou absente) retombe sur `direct` : une boutique ne
 * doit jamais se retrouver en encaissement centralisé par accident, par
 * exemple parce qu'un réglage a été écrit à la main dans `stores.settings`.
 */
export function resolveWalletMode(settings: unknown): WalletMode {
  const value = (settings as { walletMode?: unknown } | null | undefined)?.walletMode;
  return value === 'platform' ? 'platform' : 'direct';
}

export const WALLET_MODE_LABELS: Record<WalletMode, string> = {
  direct: 'Encaissement direct par la boutique',
  platform: 'Encaissement par PosMarket',
};

/** Nature d'une écriture. Sert aux libellés du relevé et aux filtres. */
export const WALLET_KIND_LABELS: Record<string, string> = {
  SALE: 'Vente',
  DELIVERY: 'Frais de livraison',
  PLATFORM_FEE: 'Commission PosMarket',
  REFUND: 'Remboursement',
  GOODWILL: 'Geste commercial',
  VOUCHER_ISSUED: 'Avoir émis',
  VOUCHER_REDEEMED: 'Avoir utilisé',
  SUBSCRIPTION: 'Abonnement',
  PAYOUT: 'Reversement',
  PAYOUT_FEE: 'Frais de reversement',
  ADJUSTMENT: 'Correction',
};

export const REFUND_CHANNELS = ['CREDIT', 'CASH'] as const;
export type RefundChannel = (typeof REFUND_CHANNELS)[number];

export function isRefundChannel(value: unknown): value is RefundChannel {
  return typeof value === 'string' && (REFUND_CHANNELS as readonly string[]).includes(value);
}

export const REFUND_CHANNEL_LABELS: Record<RefundChannel, string> = {
  CREDIT: 'Avoir immédiat',
  CASH: 'Remboursement en espèces par la boutique',
};

export const REFUND_STATUSES = [
  'REQUESTED',
  'ACCEPTED',
  'REFUSED',
  'REFUNDED',
  'ESCALATED',
  'CANCELLED',
] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];

export function isRefundStatus(value: unknown): value is RefundStatus {
  return typeof value === 'string' && (REFUND_STATUSES as readonly string[]).includes(value);
}

export const REFUND_STATUS_LABELS: Record<RefundStatus, string> = {
  REQUESTED: 'Demande envoyée',
  ACCEPTED: 'Acceptée, en attente du virement',
  REFUSED: 'Refusée',
  REFUNDED: 'Remboursée',
  ESCALATED: 'Transmise au support PosMarket',
  CANCELLED: 'Annulée',
};

/** Ce que le client voit, en une phrase, sur son suivi. */
export const REFUND_STATUS_BUYER_LABELS: Record<RefundStatus, string> = {
  REQUESTED: 'La boutique a 48 h pour répondre.',
  ACCEPTED: 'La boutique a accepté : elle procède au virement.',
  REFUSED: 'La boutique a refusé. Vous pouvez contacter PosMarket.',
  REFUNDED: 'Remboursement effectué.',
  ESCALATED: 'PosMarket a repris le dossier.',
  CANCELLED: 'Demande annulée.',
};

export const VOUCHER_STATUSES = ['ACTIVE', 'USED', 'EXPIRED', 'CANCELLED'] as const;
export type VoucherStatus = (typeof VOUCHER_STATUSES)[number];

export const VOUCHER_STATUS_LABELS: Record<VoucherStatus, string> = {
  ACTIVE: 'Utilisable',
  USED: 'Utilisé',
  EXPIRED: 'Expiré',
  CANCELLED: 'Annulé',
};

/** Un avoir se retire **jamais** en espèces : c'est une promesse, pas un solde. */
export const VOUCHER_NOTICE =
  'Un avoir s’utilise sur une prochaine commande. Il ne se retire pas en espèces et n’est pas remboursable.';

/** Durée de validité par défaut d'un avoir. */
export const VOUCHER_VALIDITY_DAYS = 90;

/** Plafonds de prudence pour les avoirs émis par la plateforme. */
export const VOUCHER_MAX_PER_GESTURE = 25_000;
export const VOUCHER_MONTHLY_BUDGET = 200_000;

/** Délai laissé au vendeur avant que le support reprenne un remboursement. */
export const REFUND_ESCALATION_HOURS = 48;

/**
 * Fenêtre de rétention d'une vente encaissée par PosMarket : l'argent devient
 * retirable après ce délai, le temps qu'un litige se déclare.
 */
export const WALLET_HOLD_HOURS = 48;

/** En dessous de ce montant, un reversement coûterait plus qu'il ne rapporte. */
export const WALLET_MIN_PAYOUT = 5_000;

/**
 * Interrupteur général des reversements.
 *
 * Il reste fermé tant que le compte marchand FedaPay n'est pas ouvert : le
 * portefeuille peut calculer des soldes, il ne doit pas promettre un virement
 * qu'aucun prestataire n'exécuterait. `WALLET_PAYOUTS_ENABLED=1` l'ouvre.
 */
export const payoutsEnabled = (): boolean => process.env.WALLET_PAYOUTS_ENABLED === '1';

/** Sous-titre affiché quand les reversements ne sont pas encore ouverts. */
export const PAYOUTS_DISABLED_NOTICE =
  'Les retraits seront ouverts dès l’activation du compte marchand PosMarket. Vos gains restent visibles et comptabilisés ici.';
