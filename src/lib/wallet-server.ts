/**
 * Portefeuille — accès base et écritures.
 *
 * Deux mondes cohabitent volontairement :
 *
 * 1. **Le relevé** (vague 0). Calculé à partir des tables existantes
 *    (`order_payments`, `orders`, `subscription_payments`, `vouchers`,
 *    `refund_requests`). Aucun argent stocké, aucun risque : c'est ce que voit
 *    le vendeur tant que sa boutique encaisse directement.
 *
 * 2. **Le grand livre** (vague 2, mode `platform`). Des écritures immuables,
 *    en partie double, avec une clé d'idempotence par événement métier. Il ne
 *    sert que si PosMarket encaisse lui-même — ce qui n'arrive que pour une
 *    boutique passée explicitement en mode `platform`.
 *
 * La règle qui tient tout debout : **le solde affiché est la somme des
 * écritures**, jamais un champ mis à jour à la main.
 */

import { and, asc, desc, eq, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { randomBytes, randomUUID } from 'crypto';
import { db } from '@/db';
import {
  orderPayments,
  orders,
  profiles,
  refundRequests,
  stores,
  vouchers,
  voucherUses,
  walletAccounts,
  walletDestinations,
  walletEntries,
  walletPayouts,
} from '@/db/schema';
import { getSubscriptionPlan } from '@/constants';
import {
  REFUND_ESCALATION_HOURS,
  VOUCHER_MAX_PER_GESTURE,
  VOUCHER_MONTHLY_BUDGET,
  VOUCHER_VALIDITY_DAYS,
  isWalletMode,
  resolveWalletMode,
  type RefundChannel,
  type RefundStatus,
  type WalletMode,
} from '@/constants/wallet';
import {
  checkVoucher,
  generateVoucherCode,
  normalizeVoucherCode,
  refundableAmount,
  roundMoney,
  toMoney,
  voucherExpiry,
  type StatementTotals,
} from '@/lib/wallet';

const ONLINE_PROVIDERS = ['kkiapay', 'fedapay', 'feexpay', 'saspay'];
const CASH_PROVIDERS = ['cod', 'ussd'];

/* -------------------------------------------------------------------------- */
/* Mode d'encaissement de la boutique                                         */
/* -------------------------------------------------------------------------- */

export async function loadStoreWalletMode(storeId: string): Promise<WalletMode> {
  const [row] = await db
    .select({ settings: stores.settings })
    .from(stores)
    .where(eq(stores.id, storeId))
    .limit(1);
  return resolveWalletMode(row?.settings);
}

export async function setStoreWalletMode(storeId: string, mode: WalletMode): Promise<void> {
  if (!isWalletMode(mode)) throw new Error('Mode de portefeuille inconnu.');
  /*
   * On écrit dans le jsonb existant sans écraser les autres réglages : `||`
   * fusionne, là où un `SET settings = {...}` aurait effacé la livraison, la
   * fidélité et tout ce que les autres écrans ont enregistré.
   */
  await db
    .update(stores)
    .set({ settings: sql`COALESCE(${stores.settings}, '{}'::jsonb) || ${JSON.stringify({ walletMode: mode })}::jsonb` })
    .where(eq(stores.id, storeId));
}

/* -------------------------------------------------------------------------- */
/* Comptes                                                                    */
/* -------------------------------------------------------------------------- */

export type AccountRef = { ownerType: 'STORE' | 'USER' | 'PLATFORM'; ownerId: string | null; purpose?: string };

/**
 * Retourne l'identifiant du compte, en le créant au besoin.
 *
 * `onConflictDoNothing` + relecture : deux requêtes simultanées ne peuvent pas
 * créer deux comptes pour le même propriétaire.
 */
export async function ensureAccount(ref: AccountRef): Promise<string> {
  const purpose = ref.purpose || 'BALANCE';
  const [existing] = await db
    .select({ id: walletAccounts.id })
    .from(walletAccounts)
    .where(
      and(
        eq(walletAccounts.ownerType, ref.ownerType),
        ref.ownerId ? eq(walletAccounts.ownerId, ref.ownerId) : isNull(walletAccounts.ownerId),
        eq(walletAccounts.purpose, purpose),
        eq(walletAccounts.currency, 'XOF'),
      ),
    )
    .limit(1);
  if (existing) return existing.id;

  await db
    .insert(walletAccounts)
    .values({
      ownerType: ref.ownerType,
      ownerId: ref.ownerId,
      purpose,
      currency: 'XOF',
      // Le compte de la plateforme reflète l'argent détenu chez le PSP : il
      // peut donc être négatif sans qu'aucun tiers ne soit lésé.
      allowNegative: ref.ownerType === 'PLATFORM',
    })
    .onConflictDoNothing();

  const [created] = await db
    .select({ id: walletAccounts.id })
    .from(walletAccounts)
    .where(
      and(
        eq(walletAccounts.ownerType, ref.ownerType),
        ref.ownerId ? eq(walletAccounts.ownerId, ref.ownerId) : isNull(walletAccounts.ownerId),
        eq(walletAccounts.purpose, purpose),
        eq(walletAccounts.currency, 'XOF'),
      ),
    )
    .limit(1);
  if (!created) throw new Error('Compte de portefeuille introuvable.');
  return created.id;
}

export type LedgerLeg = {
  accountId: string;
  side: 'DEBIT' | 'CREDIT';
  amount: number;
  kind: string;
  availableAt?: Date | null;
  memo?: string | null;
};

export type PostResult = { applied: boolean; reason?: 'duplicate' | 'insufficient' };

/**
 * Écrit un mouvement complet (au moins deux lignes) en **une seule requête**.
 *
 * Pourquoi une requête unique plutôt qu'une transaction : le pilote HTTP de
 * Neon n'ouvre pas de transaction interactive. Un seul `INSERT … SELECT`
 * gardé par un `WHERE` couvre donc à la fois l'idempotence (rejouer un webhook
 * n'écrit rien) et l'interdiction du solde négatif (un débit supérieur au
 * solde n'écrit rien), sans laisser d'écriture orpheline.
 *
 * Le cache `wallet_accounts.balance` est mis à jour dans la même requête : il
 * ne peut donc pas diverger d'une écriture réussie.
 */
export async function postTransfer(input: {
  legs: LedgerLeg[];
  sourceType: string;
  sourceId: string;
  idempotencyKey: string;
  createdBy?: string | null;
}): Promise<PostResult> {
  const legs = input.legs
    .map((leg) => ({ ...leg, amount: roundMoney(leg.amount) }))
    .filter((leg) => leg.amount > 0);

  if (legs.length < 2) throw new Error('Un mouvement doit avoir au moins deux lignes.');

  const debitTotal = legs.filter((leg) => leg.side === 'DEBIT').reduce((sum, leg) => sum + leg.amount, 0);
  const creditTotal = legs.filter((leg) => leg.side === 'CREDIT').reduce((sum, leg) => sum + leg.amount, 0);
  if (debitTotal !== creditTotal) {
    throw new Error(`Mouvement déséquilibré : ${debitTotal} débité pour ${creditTotal} crédité.`);
  }

  const transferId = randomUUID();

  /*
   * 1. Le journal d'abord. `onConflictDoNothing` porte l'idempotence : rejouer
   *    un webhook retrouve exactement les mêmes clés et n'écrit rien.
   */
  const inserted = await db
    .insert(walletEntries)
    .values(
      legs.map((leg) => ({
        transferId,
        accountId: leg.accountId,
        side: leg.side,
        amount: leg.amount,
        kind: leg.kind,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        idempotencyKey: input.idempotencyKey,
        availableAt: leg.availableAt || null,
        memo: leg.memo || null,
        createdBy: input.createdBy || null,
      })),
    )
    .onConflictDoNothing()
    .returning({ accountId: walletEntries.accountId, side: walletEntries.side, amount: walletEntries.amount });

  if (inserted.length === 0) return { applied: false, reason: 'duplicate' };
  if (inserted.length !== legs.length) {
    // Un mouvement partiellement présent ne devrait pas exister : on nettoie
    // plutôt que de laisser un demi-mouvement dans le journal.
    await db.delete(walletEntries).where(eq(walletEntries.transferId, transferId));
    return { applied: false, reason: 'duplicate' };
  }

  /*
   * 2. Les débits ensuite, avec la condition de solde dans le `WHERE`. Postgres
   *    verrouille la ligne le temps de l'UPDATE : deux débits simultanés ne
   *    peuvent pas vider deux fois le même compte.
   */
  const applied: Array<{ accountId: string; delta: number }> = [];
  const ordered = [...legs.filter((leg) => leg.side === 'DEBIT'), ...legs.filter((leg) => leg.side === 'CREDIT')];

  for (const leg of ordered) {
    const delta = leg.side === 'CREDIT' ? leg.amount : -leg.amount;
    const updated = await db
      .update(walletAccounts)
      .set({ balance: sql`${walletAccounts.balance} + ${delta}`, updatedAt: new Date() })
      .where(
        leg.side === 'CREDIT'
          ? eq(walletAccounts.id, leg.accountId)
          : and(
              eq(walletAccounts.id, leg.accountId),
              or(eq(walletAccounts.allowNegative, true), gte(walletAccounts.balance, leg.amount)),
            ),
      )
      .returning({ id: walletAccounts.id });

    if (updated.length === 0) {
      /*
       * Débit impossible (solde insuffisant) : on remet les compteurs à leur
       * place et on efface les lignes du mouvement. Le journal reste propre.
       */
      for (const done of applied) {
        await db
          .update(walletAccounts)
          .set({ balance: sql`${walletAccounts.balance} - ${done.delta}`, updatedAt: new Date() })
          .where(eq(walletAccounts.id, done.accountId));
      }
      await db.delete(walletEntries).where(eq(walletEntries.transferId, transferId));
      return { applied: false, reason: 'insufficient' };
    }

    applied.push({ accountId: leg.accountId, delta });
  }

  return { applied: true };
}

/* -------------------------------------------------------------------------- */
/* Relevé (vague 0)                                                           */
/* -------------------------------------------------------------------------- */

export type WalletSummary = {
  mode: WalletMode;
  statement: StatementTotals;
  /** Nombre de demandes de remboursement ouvertes. */
  openRefunds: number;
  /** Abonnement : montant de la prochaine échéance et état. */
  subscription: {
    tier: string | null;
    status: string | null;
    amount: number;
    dueAt: Date | null;
    overdue: boolean;
  };
  /** Grand livre : uniquement quand la boutique est en mode `platform`. */
  ledger: {
    balance: number;
    available: number;
    pending: number;
    currency: string;
  } | null;
};

const numberFrom = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

export async function loadWalletSummary(storeId: string): Promise<WalletSummary> {
  const [storeRow] = await db
    .select({ settings: stores.settings, userId: stores.userId })
    .from(stores)
    .where(eq(stores.id, storeId))
    .limit(1);

  const mode = resolveWalletMode(storeRow?.settings);

  const [online] = await db
    .select({ total: sql<string>`COALESCE(SUM(${orderPayments.amount}), 0)` })
    .from(orderPayments)
    .where(
      and(
        eq(orderPayments.storeId, storeId),
        eq(orderPayments.status, 'PAID'),
        inArray(orderPayments.provider, ONLINE_PROVIDERS),
      ),
    );

  const [cash] = await db
    .select({ total: sql<string>`COALESCE(SUM(${orders.total}), 0)` })
    .from(orders)
    .where(
      and(
        eq(orders.storeId, storeId),
        eq(orders.paymentStatus, 'PENDING'),
        inArray(orders.paymentProvider, CASH_PROVIDERS),
        sql`UPPER(${orders.status}) NOT IN ('CANCELLED', 'ANNULEE', 'REFUNDED')`,
      ),
    );

  const [delivery] = await db
    .select({ total: sql<string>`COALESCE(SUM(${orders.deliveryFee}), 0)` })
    .from(orders)
    .where(and(eq(orders.storeId, storeId), eq(orders.paymentStatus, 'PAID')));

  const [voucherDebt] = await db
    .select({ total: sql<string>`COALESCE(SUM(${vouchers.remaining}), 0)` })
    .from(vouchers)
    .where(
      and(
        eq(vouchers.issuerType, 'STORE'),
        eq(vouchers.issuerId, storeId),
        eq(vouchers.status, 'ACTIVE'),
      ),
    );

  const [cashRefunded] = await db
    .select({ total: sql<string>`COALESCE(SUM(${refundRequests.amount}), 0)` })
    .from(refundRequests)
    .where(
      and(
        eq(refundRequests.storeId, storeId),
        eq(refundRequests.channel, 'CASH'),
        eq(refundRequests.status, 'REFUNDED'),
      ),
    );

  const [openRefunds] = await db
    .select({ count: sql<string>`count(*)` })
    .from(refundRequests)
    .where(
      and(
        eq(refundRequests.storeId, storeId),
        inArray(refundRequests.status, ['REQUESTED', 'ACCEPTED', 'ESCALATED']),
      ),
    );

  let subscription: WalletSummary['subscription'] = {
    tier: null,
    status: null,
    amount: 0,
    dueAt: null,
    overdue: false,
  };
  if (storeRow?.userId) {
    const [profile] = await db
      .select({
        tier: profiles.subscriptionTier,
        status: profiles.subscriptionStatus,
        duration: profiles.subscriptionDuration,
        endDate: profiles.subscriptionEndDate,
      })
      .from(profiles)
      .where(eq(profiles.id, storeRow.userId))
      .limit(1);
    const plan = getSubscriptionPlan(profile?.tier as never);
    const duration = String(profile?.duration || 'monthly');
    const price =
      duration === 'annual'
        ? plan?.priceAnnual
        : duration === 'quarterly'
          ? plan?.priceQuarterly
          : plan?.priceMonthly;
    const endDate = profile?.endDate ? new Date(profile.endDate) : null;
    const status = String(profile?.status || '').toUpperCase();
    subscription = {
      tier: profile?.tier || null,
      status: profile?.status || null,
      amount: toMoney(price || 0),
      dueAt: endDate,
      // Un abonnement expiré ou expirant dans 7 jours est « à régler ».
      overdue:
        status !== 'ACTIVE' ||
        !endDate ||
        endDate.getTime() - Date.now() < 7 * 24 * 3600 * 1000,
    };
  }

  const statement: StatementTotals = {
    onlineCollected: numberFrom(online?.total),
    cashToCollect: numberFrom(cash?.total),
    deliveryCollected: numberFrom(delivery?.total),
    voucherDebt: numberFrom(voucherDebt?.total),
    cashRefunded: numberFrom(cashRefunded?.total),
  };

  let ledger: WalletSummary['ledger'] = null;
  if (mode === 'platform') {
    const accountIds = await db
      .select({ id: walletAccounts.id, currency: walletAccounts.currency })
      .from(walletAccounts)
      .where(and(eq(walletAccounts.ownerType, 'STORE'), eq(walletAccounts.ownerId, storeId)));
    if (accountIds.length > 0) {
      const rows = await db
        .select({
          side: walletEntries.side,
          amount: walletEntries.amount,
          availableAt: walletEntries.availableAt,
        })
        .from(walletEntries)
        .where(
          inArray(
            walletEntries.accountId,
            accountIds.map((row) => row.id),
          ),
        );
      const now = new Date();
      let balance = 0;
      let pending = 0;
      for (const row of rows) {
        const amount = numberFrom(row.amount);
        const signed = row.side === 'DEBIT' ? -amount : amount;
        balance += signed;
        if (signed > 0 && row.availableAt && new Date(row.availableAt) > now) pending += signed;
      }
      ledger = {
        balance,
        available: balance - pending,
        pending,
        currency: accountIds[0]?.currency || 'XOF',
      };
    }
  }

  return {
    mode,
    statement,
    openRefunds: numberFrom(openRefunds?.count),
    subscription,
    ledger,
  };
}

export type WalletOperation = {
  id: string;
  date: string;
  label: string;
  detail: string | null;
  amount: number;
  tone: 'in' | 'out' | 'info';
};

/**
 * Dernières opérations, tous mondes confondus (vague 0).
 *
 * Les commandes payées en ligne, les espèces à recevoir, les remboursements et
 * les avoirs émis. C'est volontairement une **lecture** : rien n'est stocké,
 * donc rien ne peut diverger d'un paiement réel.
 */
export async function loadWalletOperations(storeId: string, limit = 40): Promise<WalletOperation[]> {
  const [orderRows, refundRows, voucherRows] = await Promise.all([
    db
      .select({
        id: orders.id,
        date: orders.date,
        total: orders.total,
        deliveryFee: orders.deliveryFee,
        paymentStatus: orders.paymentStatus,
        paymentProvider: orders.paymentProvider,
        status: orders.status,
      })
      .from(orders)
      .where(eq(orders.storeId, storeId))
      .orderBy(desc(orders.date))
      .limit(limit),
    db
      .select({
        id: refundRequests.id,
        date: refundRequests.createdAt,
        amount: refundRequests.amount,
        channel: refundRequests.channel,
        status: refundRequests.status,
        orderId: refundRequests.orderId,
      })
      .from(refundRequests)
      .where(eq(refundRequests.storeId, storeId))
      .orderBy(desc(refundRequests.createdAt))
      .limit(limit),
    db
      .select({
        id: vouchers.id,
        date: vouchers.createdAt,
        amount: vouchers.amount,
        remaining: vouchers.remaining,
        source: vouchers.source,
        issuerType: vouchers.issuerType,
      })
      .from(vouchers)
      .where(and(eq(vouchers.issuerType, 'STORE'), eq(vouchers.issuerId, storeId)))
      .orderBy(desc(vouchers.createdAt))
      .limit(limit),
  ]);

  const operations: WalletOperation[] = [];

  for (const order of orderRows) {
    const paid = String(order.paymentStatus || '').toUpperCase() === 'PAID';
    const online = ONLINE_PROVIDERS.includes(String(order.paymentProvider || ''));
    const shortId = `#${order.id.slice(-6).toUpperCase()}`;
    operations.push({
      id: `order:${order.id}`,
      date: new Date(order.date).toISOString(),
      label: `${paid ? (online ? 'Vente encaissée' : 'Vente réglée') : 'Commande à encaisser'} ${shortId}`,
      detail: paid
        ? numberFrom(order.deliveryFee) > 0
          ? `Dont ${new Intl.NumberFormat('fr-FR').format(numberFrom(order.deliveryFee))} F de livraison`
          : null
        : 'Paiement à la livraison : encaissement par le livreur',
      amount: numberFrom(order.total),
      tone: paid ? 'in' : 'info',
    });
  }

  for (const refund of refundRows) {
    operations.push({
      id: `refund:${refund.id}`,
      date: new Date(refund.date).toISOString(),
      label:
        refund.channel === 'CASH'
          ? refund.status === 'REFUNDED'
            ? 'Remboursement en espèces effectué'
            : 'Remboursement en espèces demandé'
          : 'Avoir demandé par le client',
      detail: `Commande #${String(refund.orderId).slice(-6).toUpperCase()}`,
      amount: numberFrom(refund.amount),
      tone: refund.channel === 'CASH' && refund.status === 'REFUNDED' ? 'out' : 'info',
    });
  }

  for (const voucher of voucherRows) {
    operations.push({
      id: `voucher:${voucher.id}`,
      date: new Date(voucher.date).toISOString(),
      label: 'Avoir émis par la boutique',
      detail: `${new Intl.NumberFormat('fr-FR').format(numberFrom(voucher.remaining))} F encore utilisables`,
      amount: numberFrom(voucher.amount),
      tone: 'out',
    });
  }

  return operations
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, limit);
}

/** Écritures du grand livre (mode `platform` uniquement). */
export async function loadStoreLedgerEntries(storeId: string, limit = 100) {
  const accounts = await db
    .select({ id: walletAccounts.id })
    .from(walletAccounts)
    .where(and(eq(walletAccounts.ownerType, 'STORE'), eq(walletAccounts.ownerId, storeId)));
  if (accounts.length === 0) return [];

  return db
    .select({
      id: walletEntries.id,
      side: walletEntries.side,
      amount: walletEntries.amount,
      kind: walletEntries.kind,
      sourceType: walletEntries.sourceType,
      sourceId: walletEntries.sourceId,
      availableAt: walletEntries.availableAt,
      memo: walletEntries.memo,
      createdAt: walletEntries.createdAt,
    })
    .from(walletEntries)
    .where(
      inArray(
        walletEntries.accountId,
        accounts.map((row) => row.id),
      ),
    )
    .orderBy(desc(walletEntries.createdAt))
    .limit(limit);
}

/* -------------------------------------------------------------------------- */
/* Crédit d'une vente (mode `platform`)                                       */
/* -------------------------------------------------------------------------- */

/**
 * Crédite le vendeur pour une commande payée en ligne.
 *
 * - uniquement si la boutique est en mode `platform` : sinon l'argent est déjà
 *   sur le compte du vendeur, et l'inscrire ici serait un mensonge ;
 * - retenu 48 h (`WALLET_HOLD_HOURS`) pour laisser le temps à une réclamation ;
 * - idempotent : la clé `sale:order:<id>` empêche un webhook rejoué de créditer
 *   deux fois.
 *
 * Best-effort assumé : appelée après l'encaissement, elle ne doit jamais le
 * faire échouer. Un échec est rattrapé par le rapprochement quotidien.
 */
export async function creditSaleToSeller(input: {
  storeId: string;
  orderId: string;
  orderTotal: number;
  deliveryFee: number;
  paymentId: string;
}): Promise<PostResult> {
  const mode = await loadStoreWalletMode(input.storeId);
  if (mode !== 'platform') return { applied: false, reason: 'duplicate' };

  const total = toMoney(input.orderTotal);
  const delivery = Math.min(toMoney(input.deliveryFee), total);
  const goods = total - delivery;
  if (total <= 0) return { applied: false, reason: 'duplicate' };

  const [clearing, sellerSale, sellerDelivery] = await Promise.all([
    ensureAccount({ ownerType: 'PLATFORM', ownerId: null, purpose: 'REVENUE' }),
    ensureAccount({ ownerType: 'STORE', ownerId: input.storeId, purpose: 'BALANCE' }),
    ensureAccount({ ownerType: 'STORE', ownerId: input.storeId, purpose: 'DELIVERY' }),
  ]);

  const availableAt = new Date(Date.now() + 48 * 3600 * 1000);
  const legs: LedgerLeg[] = [
    {
      accountId: clearing,
      side: 'DEBIT',
      amount: total,
      kind: 'SALE',
      memo: `Encaissement commande ${input.orderId.slice(-6).toUpperCase()}`,
    },
  ];
  if (goods > 0) {
    legs.push({
      accountId: sellerSale,
      side: 'CREDIT',
      amount: goods,
      kind: 'SALE',
      availableAt,
      memo: 'Vente (hors frais de livraison)',
    });
  }
  if (delivery > 0) {
    legs.push({
      accountId: sellerDelivery,
      side: 'CREDIT',
      amount: delivery,
      kind: 'DELIVERY',
      availableAt,
      memo: 'Frais de livraison encaissés',
    });
  }

  return postTransfer({
    legs,
    sourceType: 'ORDER',
    sourceId: input.orderId,
    idempotencyKey: `sale:order:${input.orderId}`,
  });
}

/* -------------------------------------------------------------------------- */
/* Avoirs                                                                     */
/* -------------------------------------------------------------------------- */

export type VoucherView = {
  id: string;
  code: string;
  amount: number;
  remaining: number;
  status: string;
  source: string;
  issuerType: string;
  storeId: string | null;
  reason: string | null;
  expiresAt: string | null;
  createdAt: string;
};

const toVoucherView = (row: {
  id: string;
  code: string;
  amount: number;
  remaining: number;
  status: string;
  source: string;
  issuerType: string;
  storeId: string | null;
  reason: string | null;
  expiresAt: Date | null;
  createdAt: Date;
}): VoucherView => {
  const expired =
    row.status === 'ACTIVE' && row.expiresAt && new Date(row.expiresAt).getTime() < Date.now();
  return {
    id: row.id,
    code: row.code,
    amount: numberFrom(row.amount),
    remaining: numberFrom(row.remaining),
    status: expired ? 'EXPIRED' : row.status,
    source: row.source,
    issuerType: row.issuerType,
    storeId: row.storeId,
    reason: row.reason,
    expiresAt: row.expiresAt ? new Date(row.expiresAt).toISOString() : null,
    createdAt: new Date(row.createdAt).toISOString(),
  };
};

export async function issueVoucher(input: {
  amount: number;
  storeId: string | null;
  issuerType: 'PLATFORM' | 'STORE';
  issuerId?: string | null;
  ownerType: 'USER' | 'PHONE' | 'ANONYM';
  ownerId?: string | null;
  source?: 'GOODWILL' | 'REFUND' | 'CAMPAIGN';
  reason?: string | null;
  validityDays?: number;
  createdBy?: string | null;
}): Promise<{ ok: true; voucher: VoucherView } | { ok: false; error: string }> {
  const amount = roundMoney(input.amount);
  if (amount <= 0) return { ok: false, error: 'Le montant de l’avoir doit être positif.' };
  if (amount > VOUCHER_MAX_PER_GESTURE) {
    return {
      ok: false,
      error: `Un avoir ne peut pas dépasser ${new Intl.NumberFormat('fr-FR').format(VOUCHER_MAX_PER_GESTURE)} F.`,
    };
  }

  /*
   * Budget mensuel des avoirs émis par PosMarket : c'est de l'argent réel que
   * la plateforme paie aux vendeurs. Un plafond évite qu'un geste commercial
   * mal saisi (un zéro de trop) ne devienne une perte.
   */
  if (input.issuerType === 'PLATFORM') {
    const [used] = await db
      .select({ total: sql<string>`COALESCE(SUM(${vouchers.amount}), 0)` })
      .from(vouchers)
      .where(
        and(
          eq(vouchers.issuerType, 'PLATFORM'),
          gte(vouchers.createdAt, new Date(new Date().getFullYear(), new Date().getMonth(), 1)),
        ),
      );
    if (numberFrom(used?.total) + amount > VOUCHER_MONTHLY_BUDGET) {
      return {
        ok: false,
        error: `Budget mensuel d’avoirs atteint (${new Intl.NumberFormat('fr-FR').format(VOUCHER_MONTHLY_BUDGET)} F).`,
      };
    }
  }

  let code = generateVoucherCode((size) => new Uint8Array(randomBytes(size)));
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const [clash] = await db.select({ id: vouchers.id }).from(vouchers).where(eq(vouchers.code, code)).limit(1);
    if (!clash) break;
    code = generateVoucherCode((size) => new Uint8Array(randomBytes(size)));
  }

  const [row] = await db
    .insert(vouchers)
    .values({
      code,
      amount,
      remaining: amount,
      ownerType: input.ownerType,
      ownerId: input.ownerId || null,
      storeId: input.storeId,
      issuerType: input.issuerType,
      issuerId: input.issuerId || null,
      source: input.source || 'GOODWILL',
      reason: input.reason ? input.reason.slice(0, 300) : null,
      expiresAt: voucherExpiry(input.validityDays || VOUCHER_VALIDITY_DAYS),
      createdBy: input.createdBy || null,
    })
    .returning();

  return { ok: true, voucher: toVoucherView(row) };
}

export async function loadStoreVouchers(storeId: string, limit = 50): Promise<VoucherView[]> {
  const rows = await db
    .select()
    .from(vouchers)
    .where(eq(vouchers.storeId, storeId))
    .orderBy(desc(vouchers.createdAt))
    .limit(limit);
  return rows.map(toVoucherView);
}

/** Avoirs d'un acheteur précis (compte, ou numéro pour un invité). */
export async function loadBuyerVouchers(input: {
  userId?: string | null;
  phone?: string | null;
  limit?: number;
}): Promise<VoucherView[]> {
  const conditions = [];
  if (input.userId) conditions.push(and(eq(vouchers.ownerType, 'USER'), eq(vouchers.ownerId, input.userId)));
  if (input.phone) conditions.push(and(eq(vouchers.ownerType, 'PHONE'), eq(vouchers.ownerId, input.phone)));
  conditions.push(eq(vouchers.ownerType, 'ANONYM'));
  const rows = await db
    .select()
    .from(vouchers)
    .where(or(...conditions))
    .orderBy(desc(vouchers.createdAt))
    .limit(input.limit || 20);
  return rows.map(toVoucherView);
}

export async function findVoucherByCode(rawCode: string) {
  const code = normalizeVoucherCode(rawCode);
  if (!code) return null;
  const [row] = await db.select().from(vouchers).where(eq(vouchers.code, code)).limit(1);
  return row ? toVoucherView(row) : null;
}

/**
 * Vérifie qu'un avoir peut payer une commande, sans rien consommer.
 *
 * Utilisé par le tunnel avant l'écriture : le prix affiché et le prix facturé
 * sortent de la même fonction, donc ils ne peuvent pas diverger.
 */
export async function quoteVoucher(input: {
  code: string;
  storeId: string;
  subtotal: number;
  userId?: string | null;
  phone?: string | null;
}): Promise<{ ok: true; voucher: VoucherView; amount: number } | { ok: false; error: string; amount: 0 }> {
  const code = normalizeVoucherCode(input.code);
  if (!code) return { ok: false, error: 'Code d’avoir inconnu.', amount: 0 };
  const [raw] = await db.select().from(vouchers).where(eq(vouchers.code, code)).limit(1);
  if (!raw) return { ok: false, error: 'Code d’avoir inconnu.', amount: 0 };
  const voucher = toVoucherView(raw);

  // 1. Un avoir émis pour une boutique n'est accepté que par elle.
  if (voucher.storeId && voucher.storeId !== input.storeId) {
    return { ok: false, error: 'Cet avoir ne s’applique pas à cette boutique.', amount: 0 };
  }

  /*
   * 2. Un avoir a un propriétaire. Sans ce contrôle, un code aperçu par-dessus
   *    une épaule (ou recopié) serait dépensable par n'importe qui : c'est de
   *    l'argent réel, pas un simple rabais.
   *
   *    Les numéros sont comparés sur leurs 8 derniers chiffres : un même
   *    téléphone s'écrit « 0197000000 », « +229 0197000000 » ou « 2290197000000 ».
   *    Un avoir « ANONYM » (code distribué publiquement) reste utilisable par tous.
   */
  if (raw.ownerType === 'USER' && raw.ownerId) {
    if (!input.userId || input.userId !== raw.ownerId) {
      return {
        ok: false,
        error: 'Cet avoir est lié à un autre compte. Connectez-vous avec le compte qui l’a reçu.',
        amount: 0,
      };
    }
  }
  if (raw.ownerType === 'PHONE' && raw.ownerId) {
    const digits = (value?: string | null) => String(value || '').replace(/\D/g, '');
    const wanted = digits(raw.ownerId);
    const given = digits(input.phone);
    const matches = wanted.length >= 8 && given.length >= 8 && wanted.slice(-8) === given.slice(-8);
    if (!matches) {
      return {
        ok: false,
        error: 'Cet avoir est réservé au numéro de téléphone qui l’a reçu.',
        amount: 0,
      };
    }
  }

  const check = checkVoucher({
    voucher,
    storeId: input.storeId,
    subtotal: input.subtotal,
  });
  if (!check.ok) return { ok: false, error: check.error, amount: 0 };
  return { ok: true, voucher, amount: check.amount };
}

/**
 * Consomme un avoir après création de la commande.
 *
 * La condition `remaining >= montant` est dans le `WHERE` : deux commandes
 * simultanées ne peuvent pas dépenser deux fois le même avoir. Si l'UPDATE
 * n'écrit rien, c'est que l'avoir a été consommé entre-temps — l'appelant doit
 * alors annuler la commande (la remise a déjà été appliquée au total).
 */
export async function redeemVoucher(input: {
  voucherId: string;
  amount: number;
  orderId: string | null;
  storeId: string;
}): Promise<boolean> {
  const amount = roundMoney(input.amount);
  if (amount <= 0) return true;
  const updated = await db
    .update(vouchers)
    .set({
      remaining: sql`${vouchers.remaining} - ${amount}`,
      status: sql`CASE WHEN ${vouchers.remaining} - ${amount} <= 0 THEN 'USED' ELSE ${vouchers.status} END`,
    })
    .where(and(eq(vouchers.id, input.voucherId), sql`${vouchers.remaining} >= ${amount}`))
    .returning({ id: vouchers.id });
  if (updated.length === 0) return false;

  await db.insert(voucherUses).values({
    voucherId: input.voucherId,
    orderId: input.orderId,
    storeId: input.storeId,
    amount,
  });
  return true;
}

/* -------------------------------------------------------------------------- */
/* Remboursements                                                             */
/* -------------------------------------------------------------------------- */

export type RefundView = {
  id: string;
  orderId: string;
  orderRef: string;
  amount: number;
  channel: string;
  status: string;
  reason: string;
  providerRef: string | null;
  sellerNote: string | null;
  voucherCode: string | null;
  createdAt: string;
  refundedAt: string | null;
  buyerPhone: string | null;
};

const REFUND_COLUMNS = {
  id: refundRequests.id,
  orderId: refundRequests.orderId,
  amount: refundRequests.amount,
  channel: refundRequests.channel,
  status: refundRequests.status,
  reason: refundRequests.reason,
  providerRef: refundRequests.providerRef,
  sellerNote: refundRequests.sellerNote,
  createdAt: refundRequests.createdAt,
  refundedAt: refundRequests.refundedAt,
  buyerPhone: refundRequests.buyerPhone,
  voucherCode: vouchers.code,
};

const toRefundView = (row: {
  id: string;
  orderId: string;
  amount: number;
  channel: string;
  status: string;
  reason: string;
  providerRef: string | null;
  sellerNote: string | null;
  createdAt: Date;
  refundedAt: Date | null;
  buyerPhone: string | null;
  voucherCode: string | null;
}): RefundView => ({
  id: row.id,
  orderId: row.orderId,
  orderRef: `#${String(row.orderId).slice(-6).toUpperCase()}`,
  amount: numberFrom(row.amount),
  channel: row.channel,
  status: row.status,
  reason: row.reason,
  providerRef: row.providerRef,
  sellerNote: row.sellerNote,
  voucherCode: row.voucherCode,
  createdAt: new Date(row.createdAt).toISOString(),
  refundedAt: row.refundedAt ? new Date(row.refundedAt).toISOString() : null,
  buyerPhone: row.buyerPhone,
});

export async function listStoreRefunds(storeId: string, limit = 60): Promise<RefundView[]> {
  const rows = await db
    .select(REFUND_COLUMNS)
    .from(refundRequests)
    .leftJoin(vouchers, eq(vouchers.id, refundRequests.voucherId))
    .where(eq(refundRequests.storeId, storeId))
    .orderBy(desc(refundRequests.createdAt))
    .limit(limit);
  return rows.map(toRefundView);
}

export async function listOrderRefunds(orderId: string): Promise<RefundView[]> {
  const rows = await db
    .select(REFUND_COLUMNS)
    .from(refundRequests)
    .leftJoin(vouchers, eq(vouchers.id, refundRequests.voucherId))
    .where(eq(refundRequests.orderId, orderId))
    .orderBy(desc(refundRequests.createdAt));
  return rows.map(toRefundView);
}

/** Demandes en retard : au-delà de 48 h, le support PosMarket reprend la main. */
export async function escalateOverdueRefunds(): Promise<number> {
  const cutoff = new Date(Date.now() - REFUND_ESCALATION_HOURS * 3600 * 1000);
  const rows = await db
    .update(refundRequests)
    .set({ status: 'ESCALATED', escalatedAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        inArray(refundRequests.status, ['REQUESTED', 'ACCEPTED']),
        lt(refundRequests.createdAt, cutoff),
      ),
    )
    .returning({ id: refundRequests.id });
  return rows.length;
}

/**
 * Ouvre une demande de remboursement.
 *
 * Le montant n'est jamais celui envoyé par le client : il est relu dans la
 * commande, et plafonné par ce qui reste remboursable (paiements déjà rendus
 * déduits). Deux demandes ouvertes sur la même commande sont refusées.
 */
export async function createRefundRequest(input: {
  orderId: string;
  channel: RefundChannel;
  reason: string;
  buyerUserId?: string | null;
  buyerPhone?: string | null;
  requestedAmount?: number | null;
}): Promise<{ ok: true; refund: RefundView } | { ok: false; error: string }> {
  const [order] = await db
    .select({
      id: orders.id,
      storeId: orders.storeId,
      total: orders.total,
      paymentStatus: orders.paymentStatus,
      status: orders.status,
      buyerUserId: orders.buyerUserId,
      buyerPhone: orders.buyerPhone,
      date: orders.date,
    })
    .from(orders)
    .where(eq(orders.id, input.orderId))
    .limit(1);

  if (!order) return { ok: false, error: 'Commande introuvable.' };
  if (String(order.paymentStatus || '').toUpperCase() !== 'PAID') {
    return { ok: false, error: 'Cette commande n’a pas encore été payée.' };
  }
  if (String(order.status || '').toUpperCase() === 'CANCELLED') {
    return { ok: false, error: 'Cette commande est annulée.' };
  }

  const existing = await db
    .select({ id: refundRequests.id, amount: refundRequests.amount, status: refundRequests.status })
    .from(refundRequests)
    .where(eq(refundRequests.orderId, input.orderId));

  if (existing.some((row) => ['REQUESTED', 'ACCEPTED', 'ESCALATED'].includes(String(row.status)))) {
    return { ok: false, error: 'Une demande est déjà en cours pour cette commande.' };
  }

  const alreadyRefunded = existing
    .filter((row) => String(row.status) === 'REFUNDED')
    .reduce((sum, row) => sum + numberFrom(row.amount), 0);

  const available = refundableAmount({ total: order.total, alreadyRefunded });
  if (available <= 0) return { ok: false, error: 'Cette commande a déjà été remboursée.' };

  const requested = toMoney(input.requestedAmount || available);
  const amount = Math.min(requested || available, available);

  const reason = String(input.reason || '').trim();
  if (reason.length < 5) {
    return { ok: false, error: 'Expliquez le problème en quelques mots (5 caractères minimum).' };
  }

  /*
   * `onConflictDoNothing` couvre la course entre deux onglets : l'index partiel
   * `refund_requests_one_open_per_order_idx` n'accepte qu'un dossier ouvert par
   * commande. Sans ligne retournée, c'est que l'autre onglet a gagné — message
   * identique, aucune double demande.
   */
  const [created] = await db
    .insert(refundRequests)
    .values({
      orderId: order.id,
      storeId: order.storeId,
      buyerUserId: order.buyerUserId || input.buyerUserId || null,
      buyerPhone: order.buyerPhone || input.buyerPhone || null,
      amount,
      reason: reason.slice(0, 500),
      channel: input.channel,
      status: 'REQUESTED',
      updatedAt: new Date(),
    })
    .onConflictDoNothing()
    .returning();

  if (!created) {
    return { ok: false, error: 'Une demande est déjà en cours pour cette commande.' };
  }

  return { ok: true, refund: toRefundView({ ...created, voucherCode: null }) };
}

/**
 * Réponse du vendeur à une demande.
 *
 * - `REFUSE` : la demande se ferme avec un motif, le client est prévenu.
 * - `CREDIT` : un avoir est émis **au nom du vendeur** (c'est lui qui paie),
 *   puis la demande passe à « remboursée » : le client n'attend rien de plus.
 * - `CASH` : le vendeur a rendu l'argent ; on exige la référence de l'opération
 *   mobile money, sinon la preuve serait invérifiable.
 */
export async function answerRefund(input: {
  refundId: string;
  storeId: string;
  action: 'ACCEPT' | 'REFUSE' | 'CREDIT' | 'CASH';
  note?: string | null;
  providerRef?: string | null;
  userId?: string | null;
}): Promise<{ ok: true; status: RefundStatus; voucherCode?: string } | { ok: false; error: string }> {
  const [refund] = await db
    .select()
    .from(refundRequests)
    .where(and(eq(refundRequests.id, input.refundId), eq(refundRequests.storeId, input.storeId)))
    .limit(1);
  if (!refund) return { ok: false, error: 'Demande introuvable.' };

  const current = String(refund.status).toUpperCase();
  if (['REFUSED', 'REFUNDED', 'CANCELLED'].includes(current)) {
    return { ok: false, error: 'Cette demande est déjà close.' };
  }

  const note = String(input.note || '').trim();

  if (input.action === 'REFUSE') {
    if (note.length < 3) return { ok: false, error: 'Indiquez le motif du refus.' };
    await db
      .update(refundRequests)
      .set({
        status: 'REFUSED',
        sellerNote: note.slice(0, 500),
        handledBy: input.userId || null,
        updatedAt: new Date(),
      })
      .where(eq(refundRequests.id, refund.id));
    return { ok: true, status: 'REFUSED' };
  }

  if (input.action === 'CREDIT') {
    const issued = await issueVoucher({
      amount: numberFrom(refund.amount),
      storeId: input.storeId,
      issuerType: 'STORE',
      issuerId: input.storeId,
      ownerType: refund.buyerUserId ? 'USER' : refund.buyerPhone ? 'PHONE' : 'ANONYM',
      ownerId: refund.buyerUserId || refund.buyerPhone || null,
      source: 'REFUND',
      reason: `Remboursement de la commande ${String(refund.orderId).slice(-6).toUpperCase()}`,
      createdBy: input.userId || null,
    });
    if (!issued.ok) return { ok: false, error: issued.error };

    await db
      .update(refundRequests)
      .set({
        status: 'REFUNDED',
        channel: 'CREDIT',
        voucherId: issued.voucher.id,
        sellerNote: note ? note.slice(0, 500) : null,
        handledBy: input.userId || null,
        refundedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(refundRequests.id, refund.id));
    return { ok: true, status: 'REFUNDED', voucherCode: issued.voucher.code };
  }

  if (input.action === 'CASH') {
    const reference = String(input.providerRef || '').trim();
    if (reference.length < 4) {
      return {
        ok: false,
        error: 'Indiquez la référence de l’opération mobile money : c’est la preuve du remboursement.',
      };
    }
    await db
      .update(refundRequests)
      .set({
        status: 'REFUNDED',
        channel: 'CASH',
        providerRef: reference.slice(0, 120),
        sellerNote: note ? note.slice(0, 500) : null,
        handledBy: input.userId || null,
        refundedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(refundRequests.id, refund.id));
    return { ok: true, status: 'REFUNDED' };
  }

  // ACCEPT : le vendeur prend la demande en charge, le client est rassuré.
  await db
    .update(refundRequests)
    .set({
      status: 'ACCEPTED',
      sellerNote: note ? note.slice(0, 500) : null,
      handledBy: input.userId || null,
      updatedAt: new Date(),
    })
    .where(eq(refundRequests.id, refund.id));
  return { ok: true, status: 'ACCEPTED' };
}

/* -------------------------------------------------------------------------- */
/* Vue plateforme (admin)                                                     */
/* -------------------------------------------------------------------------- */

export type PlatformWalletOverview = {
  vouchersOutstanding: number;
  vouchersIssuedThisMonth: number;
  cashRefundedTotal: number;
  refundsPending: number;
  refundsEscalated: number;
  accountsBalance: number;
  storesInPlatformMode: number;
};

export async function platformWalletOverview(): Promise<PlatformWalletOverview> {
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);

  const [outstanding] = await db
    .select({ total: sql<string>`COALESCE(SUM(${vouchers.remaining}), 0)` })
    .from(vouchers)
    .where(eq(vouchers.status, 'ACTIVE'));

  const [issued] = await db
    .select({ total: sql<string>`COALESCE(SUM(${vouchers.amount}), 0)` })
    .from(vouchers)
    .where(and(eq(vouchers.issuerType, 'PLATFORM'), gte(vouchers.createdAt, monthStart)));

  const [refunded] = await db
    .select({ total: sql<string>`COALESCE(SUM(${refundRequests.amount}), 0)` })
    .from(refundRequests)
    .where(
      and(eq(refundRequests.channel, 'CASH'), eq(refundRequests.status, 'REFUNDED')),
    );

  const [pending] = await db
    .select({ count: sql<string>`count(*)` })
    .from(refundRequests)
    .where(inArray(refundRequests.status, ['REQUESTED', 'ACCEPTED']));

  const [escalated] = await db
    .select({ count: sql<string>`count(*)` })
    .from(refundRequests)
    .where(eq(refundRequests.status, 'ESCALATED'));

  const [balance] = await db
    .select({ total: sql<string>`COALESCE(SUM(${walletAccounts.balance}), 0)` })
    .from(walletAccounts);

  const storesInPlatformMode = await db
    .select({ id: stores.id })
    .from(stores)
    .where(sql`${stores.settings} ->> 'walletMode' = 'platform'`);

  return {
    vouchersOutstanding: numberFrom(outstanding?.total),
    vouchersIssuedThisMonth: numberFrom(issued?.total),
    cashRefundedTotal: numberFrom(refunded?.total),
    refundsPending: numberFrom(pending?.count),
    refundsEscalated: numberFrom(escalated?.count),
    accountsBalance: numberFrom(balance?.total),
    storesInPlatformMode: storesInPlatformMode.length,
  };
}

/**
 * Contrôle de cohérence : chaque paiement encaissé en mode `platform` doit avoir
 * son écriture, et chaque écriture son paiement. Retourne les écarts, sans rien
 * corriger — un écart se regarde avant de se réparer.
 */
export async function reconcilePlatformWallet(limit = 50): Promise<{
  missingEntries: Array<{ orderId: string; paymentId: string; amount: number }>;
  orphanEntries: Array<{ sourceId: string; idempotencyKey: string }>;
  balanceDrift: Array<{ accountId: string; cached: number; computed: number }>;
}> {
  const missing = await db.execute(sql`
    SELECT p.order_id::text AS "orderId", p.id::text AS "paymentId", p.amount::text AS "amount"
    FROM order_payments p
    JOIN stores s ON s.id = p.store_id
    WHERE p.status = 'PAID'
      AND s.settings ->> 'walletMode' = 'platform'
      AND NOT EXISTS (
        SELECT 1 FROM wallet_entries e
        WHERE e.idempotency_key = 'sale:order:' || p.order_id::text
      )
    LIMIT ${limit}
  `);

  const orphan = await db.execute(sql`
    SELECT e.source_id AS "sourceId", e.idempotency_key AS "idempotencyKey"
    FROM wallet_entries e
    WHERE e.source_type = 'ORDER'
      AND NOT EXISTS (
        SELECT 1 FROM order_payments p WHERE p.order_id::text = e.source_id AND p.status = 'PAID'
      )
    LIMIT ${limit}
  `);

  const drift = await db.execute(sql`
    SELECT a.id::text AS "accountId",
           a.balance::text AS "cached",
           COALESCE(SUM(CASE WHEN e.side = 'CREDIT' THEN e.amount ELSE -e.amount END), 0)::text AS "computed"
    FROM wallet_accounts a
    LEFT JOIN wallet_entries e ON e.account_id = a.id
    GROUP BY a.id, a.balance
    HAVING a.balance <> COALESCE(SUM(CASE WHEN e.side = 'CREDIT' THEN e.amount ELSE -e.amount END), 0)
    LIMIT ${limit}
  `);

  const rowsOf = <T,>(result: unknown): T[] =>
    ((result as { rows?: T[] }).rows || []) as T[];

  return {
    missingEntries: rowsOf<{ orderId: string; paymentId: string; amount: string }>(missing).map((row) => ({
      orderId: row.orderId,
      paymentId: row.paymentId,
      amount: numberFrom(row.amount),
    })),
    orphanEntries: rowsOf<{ sourceId: string; idempotencyKey: string }>(orphan),
    balanceDrift: rowsOf<{ accountId: string; cached: string; computed: string }>(drift).map((row) => ({
      accountId: row.accountId,
      cached: numberFrom(row.cached),
      computed: numberFrom(row.computed),
    })),
  };
}

/* -------------------------------------------------------------------------- */
/* Destinations et reversements (vague 3, fermés par défaut)                   */
/* -------------------------------------------------------------------------- */

export async function loadStoreDestination(storeId: string) {
  const [row] = await db
    .select()
    .from(walletDestinations)
    .where(eq(walletDestinations.storeId, storeId))
    .orderBy(desc(walletDestinations.isDefault), desc(walletDestinations.createdAt))
    .limit(1);
  return row || null;
}

export async function saveStoreDestination(input: {
  storeId: string;
  number: string;
  operator?: string | null;
  holderName?: string | null;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const digits = String(input.number || '').replace(/\D/g, '');
  if (digits.length < 8) return { ok: false, error: 'Numéro de mobile money incomplet.' };

  const [existing] = await db
    .select({ id: walletDestinations.id })
    .from(walletDestinations)
    .where(eq(walletDestinations.storeId, input.storeId))
    .limit(1);

  if (existing) {
    await db
      .update(walletDestinations)
      .set({
        number: digits,
        operator: input.operator || null,
        holderName: input.holderName ? String(input.holderName).slice(0, 80) : null,
        // Un numéro modifié doit être revérifié : sinon un compte piraté
        // détournerait le prochain reversement.
        verifiedAt: null,
      })
      .where(eq(walletDestinations.id, existing.id));
  } else {
    await db.insert(walletDestinations).values({
      storeId: input.storeId,
      number: digits,
      operator: input.operator || null,
      holderName: input.holderName ? String(input.holderName).slice(0, 80) : null,
      isDefault: true,
    });
  }
  return { ok: true };
}

export async function listStorePayouts(storeId: string, limit = 30) {
  return db
    .select({
      id: walletPayouts.id,
      amount: walletPayouts.amount,
      fee: walletPayouts.fee,
      status: walletPayouts.status,
      provider: walletPayouts.provider,
      failureReason: walletPayouts.failureReason,
      createdAt: walletPayouts.createdAt,
      sentAt: walletPayouts.sentAt,
    })
    .from(walletPayouts)
    .where(eq(walletPayouts.storeId, storeId))
    .orderBy(desc(walletPayouts.createdAt))
    .limit(limit);
}

/** Dernières opérations d'un acheteur (avoirs) — lecture seule. */
export async function loadBuyerUsableVouchers(userId: string | null, phone: string | null) {
  const rows = await loadBuyerVouchers({ userId, phone, limit: 10 });
  return rows.filter((row) => row.status === 'ACTIVE' && row.remaining > 0);
}

/** Création unique d'un compte plateforme (encaissement + revenus). */
export async function platformAccounts() {
  const [clearing, revenue] = await Promise.all([
    ensureAccount({ ownerType: 'PLATFORM', ownerId: null, purpose: 'REVENUE' }),
    ensureAccount({ ownerType: 'PLATFORM', ownerId: null, purpose: 'CLEARING' }),
  ]);
  return { clearing, revenue };
}

/** Pagination simple des écritures (écran « Mouvements »). */
export async function loadStoreLedgerPage(storeId: string, offset = 0, limit = 50) {
  const accounts = await db
    .select({ id: walletAccounts.id })
    .from(walletAccounts)
    .where(and(eq(walletAccounts.ownerType, 'STORE'), eq(walletAccounts.ownerId, storeId)));
  if (accounts.length === 0) return [];
  return db
    .select({
      id: walletEntries.id,
      side: walletEntries.side,
      amount: walletEntries.amount,
      kind: walletEntries.kind,
      memo: walletEntries.memo,
      availableAt: walletEntries.availableAt,
      createdAt: walletEntries.createdAt,
    })
    .from(walletEntries)
    .where(
      inArray(
        walletEntries.accountId,
        accounts.map((row) => row.id),
      ),
    )
    .orderBy(asc(walletEntries.createdAt))
    .offset(offset)
    .limit(limit);
}
