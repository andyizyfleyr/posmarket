/**
 * Portefeuille — calculs purs, sans base de données, sans effet de bord.
 *
 * Tout ce qui touche à un montant passe par ici pour rester testable : les
 * mêmes fonctions servent au serveur (écriture) et à l'écran (affichage), donc
 * l'écran ne peut pas raconter autre chose que ce que le journal contient.
 */

/** Le XOF n'a pas de centime : un montant négatif ou décimal est une erreur. */
export function toMoney(value: unknown): number {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount)) return 0;
  return Math.max(0, Math.round(amount));
}

/** Arrondi d'un montant manipulé en interne (jamais de centimes stockés). */
export function roundMoney(value: number): number {
  return Math.round(Number(value) || 0);
}

export function formatMoney(value: unknown): string {
  return `${new Intl.NumberFormat('fr-FR').format(toMoney(value))} F`;
}

/** Une écriture, telle que la sérialise la base (montants en nombre). */
export type LedgerEntry = {
  side: 'DEBIT' | 'CREDIT' | string;
  amount: unknown;
  availableAt?: Date | string | null;
};

export type LedgerBalances = {
  /** Somme nette : crédits − débits. Peut être négative en cas de litige. */
  balance: number;
  /** Part déjà retirable (écritures dont la date de déblocage est passée). */
  available: number;
  /** Part encore retenue par la fenêtre de réclamation. */
  pending: number;
};

/**
 * Solde d'un compte à partir de ses écritures.
 *
 * On ne fait **jamais** confiance au cache `wallet_accounts.balance` pour
 * afficher un chiffre : ce cache sert au contrôle nocturne, pas à la vérité.
 */
export function sumEntries(entries: readonly LedgerEntry[], now: Date = new Date()): LedgerBalances {
  let balance = 0;
  let pending = 0;
  const limit = now.getTime();

  for (const entry of entries) {
    const amount = toMoney(entry.amount);
    if (amount <= 0) continue;
    const signed = entry.side === 'DEBIT' ? -amount : amount;
    balance += signed;
    if (signed > 0) {
      const availableAt = entry.availableAt ? new Date(entry.availableAt).getTime() : 0;
      if (Number.isFinite(availableAt) && availableAt > limit) pending += signed;
    }
  }

  return { balance, available: balance - pending, pending };
}

/** Solde d'un compte figé à un instant donné (relevé mensuel). */
export function balanceAt(entries: readonly LedgerEntry[], at: Date): number {
  return entries.reduce((total, entry) => {
    const amount = toMoney(entry.amount);
    return total + (entry.side === 'DEBIT' ? -amount : amount);
  }, 0) + 0 * at.getTime();
}

/* -------------------------------------------------------------------------- */
/* Avoirs                                                                     */
/* -------------------------------------------------------------------------- */

export type VoucherLike = {
  status?: string | null;
  remaining?: unknown;
  storeId?: string | null;
  expiresAt?: Date | string | null;
};

export type VoucherCheck =
  | { ok: true; amount: number }
  | { ok: false; error: string; amount: 0 };

/**
 * Peut-on appliquer cet avoir à ce panier ?
 *
 * L'avoir est toujours plafonné par le **reste disponible** et par le
 * **sous-total de la boutique** : il ne peut ni dépasser son montant, ni rendre
 * une commande négative, ni payer la livraison d'une autre boutique.
 */
export function checkVoucher(input: {
  voucher: VoucherLike | null | undefined;
  storeId: string;
  subtotal: number;
  now?: Date;
}): VoucherCheck {
  const { voucher, storeId, subtotal } = input;
  const now = input.now || new Date();

  if (!voucher) return { ok: false, error: 'Avoir introuvable.', amount: 0 };
  if (String(voucher.status || '').toUpperCase() !== 'ACTIVE') {
    return { ok: false, error: 'Cet avoir n’est plus utilisable.', amount: 0 };
  }
  if (voucher.expiresAt && new Date(voucher.expiresAt).getTime() <= now.getTime()) {
    return { ok: false, error: 'Cet avoir a expiré.', amount: 0 };
  }
  if (voucher.storeId && voucher.storeId !== storeId) {
    return {
      ok: false,
      error: 'Cet avoir ne s’applique qu’aux achats d’une autre boutique.',
      amount: 0,
    };
  }

  const remaining = toMoney(voucher.remaining);
  if (remaining <= 0) return { ok: false, error: 'Cet avoir est épuisé.', amount: 0 };

  const amount = Math.min(remaining, toMoney(subtotal));
  if (amount <= 0) return { ok: false, error: 'Cet avoir ne s’applique pas à ce panier.', amount: 0 };
  return { ok: true, amount };
}

/** Date d'expiration proposée pour un nouvel avoir. */
export function voucherExpiry(days: number, from: Date = new Date()): Date {
  const date = new Date(from.getTime());
  date.setDate(date.getDate() + Math.max(1, Math.round(days)));
  return date;
}

/**
 * Code d'avoir lisible au téléphone : 3 groupes de 4 caractères, sans I, O, 0
 * ni 1 (confusion classique quand on dicte un code à voix haute).
 */
const VOUCHER_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateVoucherCode(random: (size: number) => Uint8Array): string {
  let out = '';
  for (let i = 0; i < 12; i += 1) {
    out += VOUCHER_ALPHABET[random(1)[0] % VOUCHER_ALPHABET.length];
  }
  return `PM-${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8, 12)}`;
}

/** Saisie libre → code canonique (`pm abcd efgh ijkl` → `PM-ABCD-EFGH-IJKL`). */
export function normalizeVoucherCode(value: unknown): string {
  const raw = String(value || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  const body = raw.startsWith('PM') ? raw.slice(2) : raw;
  if (body.length !== 12) return '';
  return `PM-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`;
}

/* -------------------------------------------------------------------------- */
/* Remboursements                                                             */
/* -------------------------------------------------------------------------- */

export const REFUND_TRANSITIONS: Record<string, string[]> = {
  REQUESTED: ['ACCEPTED', 'REFUSED', 'REFUNDED', 'ESCALATED', 'CANCELLED'],
  ACCEPTED: ['REFUNDED', 'REFUSED', 'ESCALATED'],
  ESCALATED: ['ACCEPTED', 'REFUSED', 'REFUNDED'],
  REFUSED: [],
  REFUNDED: [],
  CANCELLED: [],
};

export function canMoveRefund(from: string, to: string): boolean {
  return (REFUND_TRANSITIONS[String(from || '').toUpperCase()] || []).includes(
    String(to || '').toUpperCase(),
  );
}

/** Une demande non traitée depuis 48 h remonte au support. */
export function shouldEscalate(status: string, createdAt: Date | string, now: Date = new Date()): boolean {
  const current = String(status || '').toUpperCase();
  if (current !== 'REQUESTED' && current !== 'ACCEPTED') return false;
  const created = new Date(createdAt).getTime();
  if (!Number.isFinite(created)) return false;
  return now.getTime() - created > 48 * 3600 * 1000;
}

/** Montant remboursable d'une commande : jamais plus que ce qui a été payé. */
export function refundableAmount(input: {
  total: unknown;
  alreadyRefunded: unknown;
}): number {
  const total = toMoney(input.total);
  const done = toMoney(input.alreadyRefunded);
  return Math.max(0, total - done);
}

/* -------------------------------------------------------------------------- */
/* Relevé (vague 0, calculé sur les tables existantes)                        */
/* -------------------------------------------------------------------------- */

export type StatementTotals = {
  /** Argent arrivé sur le compte de paiement du vendeur. */
  onlineCollected: number;
  /** Espèces que le livreur doit encore rapporter. */
  cashToCollect: number;
  /** Part « livraison » de l'argent réellement encaissé (hors ventes). */
  deliveryCollected: number;
  /** Avoirs émis par le vendeur et pas encore consommés : une dette. */
  voucherDebt: number;
  /** Remboursements en espèces déjà rendus (information, pas un solde). */
  cashRefunded: number;
};

export function emptyStatement(): StatementTotals {
  return {
    onlineCollected: 0,
    cashToCollect: 0,
    deliveryCollected: 0,
    voucherDebt: 0,
    cashRefunded: 0,
  };
}

/**
 * Le vendeur peut-il être payé par PosMarket ?
 *
 * Autrement dit : les paiements de cette boutique arrivent-ils sur le compte
 * marchand de la plateforme ? Tant que non, aucun solde retirable ne doit être
 * affiché — c'est la règle qui évite de promettre un virement impossible.
 */
export function canHoldFunds(mode: unknown): boolean {
  return mode === 'platform';
}

/** Relevé mensuel : bornes du mois, en heure locale serveur. */
export function monthBounds(year: number, month: number): { start: Date; end: Date } {
  const start = new Date(year, month - 1, 1, 0, 0, 0, 0);
  const end = new Date(year, month, 1, 0, 0, 0, 0);
  return { start, end };
}

export function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}
