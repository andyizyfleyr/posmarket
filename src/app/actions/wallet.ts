'use server';

/**
 * Portefeuille — actions serveur.
 *
 * Trois publics, trois gardes différents :
 *
 * - **vendeur** : `requireStoreAccess` (et propriétaire pour tout ce qui touche
 *   à l'argent : destination, mode d'encaissement, reversement) ;
 * - **acheteur** : le jeton de suivi de la commande (`tracking_token`) fait
 *   office de capacité — il est opaque, non devinable, et ne donne accès qu'à
 *   cette commande. Aucun compte n'est nécessaire pour demander un remboursement ;
 * - **admin** : session `/pam` (`getPamAdmin`).
 */

import { revalidatePath } from 'next/cache';
import { desc, eq } from 'drizzle-orm';
import { db } from '@/db';
import {
  orders,
  profiles,
  refundRequests,
  stores,
  vouchers,
  walletPayouts,
} from '@/db/schema';
import { requireStoreAccess, getPamAdmin } from '@/lib/authorization';
import { resolveCurrentStoreId } from '@/lib/current-store';
import { getAccountAccess, getSessionUser } from '@/lib/request-cache';
import { notify } from '@/lib/notifications';
import {
  PAYOUTS_DISABLED_NOTICE,
  REFUND_ESCALATION_HOURS,
  VOUCHER_VALIDITY_DAYS,
  isWalletMode,
  payoutsEnabled,
  resolveWalletMode,
  type RefundChannel,
  type WalletMode,
} from '@/constants/wallet';
import {
  answerRefund,
  createRefundRequest,
  issueVoucher,
  loadStoreDestination,
  loadStoreLedgerEntries,
  listStorePayouts as loadStorePayouts,
  loadBuyerVouchers,
  loadStoreVouchers,
  listStoreRefunds,
  loadWalletOperations,
  loadWalletSummary,
  reconcilePlatformWallet,
  escalateOverdueRefunds,
  quoteVoucher,
  saveStoreDestination,
  setStoreWalletMode,
  platformWalletOverview,
  type RefundView,
  type VoucherView,
  type WalletOperation,
  type WalletSummary,
} from '@/lib/wallet-server';

export type WalletSnapshot = {
  summary: WalletSummary;
  operations: WalletOperation[];
  refunds: RefundView[];
  vouchers: VoucherView[];
  ledger: Array<{
    id: string;
    side: string;
    amount: number;
    kind: string;
    memo: string | null;
    availableAt: string | null;
    createdAt: string;
  }>;
  destination: { number: string; operator: string | null; holderName: string | null; verified: boolean } | null;
  payouts: Array<{ id: string; amount: number; status: string; createdAt: string; failureReason: string | null }>;
  payoutsEnabled: boolean;
  isOwner: boolean;
  storeName: string;
};

/** Vrai si l'appelant possède la boutique (et pas seulement un accès équipe). */
async function isStoreOwner(storeId: string, userId: string): Promise<boolean> {
  const access = await getAccountAccess(userId);
  return access.ownedStores.some((store) => store.id === storeId);
}

/**
 * Photographie complète du portefeuille d'une boutique.
 *
 * Appelée par la page (rendu serveur) et par les actions après une mutation :
 * une seule requête par bloc, pour que l'écran ne fasse pas dix allers-retours.
 */
export async function loadWalletSnapshot(storeId: string): Promise<WalletSnapshot> {
  const [storeRow] = await db
    .select({ name: stores.name, settings: stores.settings })
    .from(stores)
    .where(eq(stores.id, storeId))
    .limit(1);

  const [summary, operations, refunds, vouchers, ledger, destination, payouts] = await Promise.all([
    loadWalletSummary(storeId),
    loadWalletOperations(storeId, 40),
    listStoreRefunds(storeId, 60),
    loadStoreVouchers(storeId, 30),
    loadStoreLedgerEntries(storeId, 100),
    loadStoreDestination(storeId),
    loadStorePayouts(storeId, 20),
  ]);

  const user = await getSessionUser();
  const owner = user ? await isStoreOwner(storeId, user.id) : false;

  return {
    summary,
    operations,
    refunds,
    vouchers,
    ledger: ledger.map((row) => ({
      id: row.id,
      side: row.side,
      amount: Number(row.amount) || 0,
      kind: row.kind,
      memo: row.memo,
      availableAt: row.availableAt ? new Date(row.availableAt).toISOString() : null,
      createdAt: new Date(row.createdAt).toISOString(),
    })),
    destination: destination
      ? {
          number: destination.number,
          operator: destination.operator,
          holderName: destination.holderName,
          verified: Boolean(destination.verifiedAt),
        }
      : null,
    payouts: payouts.map((row) => ({
      id: row.id,
      amount: Number(row.amount) || 0,
      status: row.status,
      createdAt: new Date(row.createdAt).toISOString(),
      failureReason: row.failureReason,
    })),
    payoutsEnabled: payoutsEnabled(),
    isOwner: owner,
    storeName: storeRow?.name || 'Boutique',
  };
}

/** Recharge le portefeuille de la boutique courante (après une mutation). */
export async function fetchWalletSnapshotAction(): Promise<
  { success: true; data: WalletSnapshot } | { success: false; error: string }
> {
  try {
    const storeId = await resolveCurrentStoreId();
    if (!storeId) return { success: false, error: 'Aucune boutique sélectionnée.' };
    const access = await requireStoreAccess(storeId);
    if (!access.ok) return { success: false, error: access.error };
    const data = await loadWalletSnapshot(storeId);
    return { success: true, data };
  } catch (error) {
    console.error('[wallet] lecture impossible:', error);
    return { success: false, error: 'Impossible de charger le portefeuille.' };
  }
}

/* -------------------------------------------------------------------------- */
/* Remboursements                                                             */
/* -------------------------------------------------------------------------- */

/**
 * Réponse du vendeur à une demande de remboursement.
 *
 * On prévient le client à chaque décision : sans message, une demande traitée
 * ressemble à une demande ignorée.
 */
export async function answerRefundAction(input: {
  refundId: string;
  action: 'ACCEPT' | 'REFUSE' | 'CREDIT' | 'CASH';
  note?: string;
  providerRef?: string;
}): Promise<{ success: boolean; error?: string; message?: string }> {
  try {
    const storeId = await resolveCurrentStoreId();
    if (!storeId) return { success: false, error: 'Aucune boutique sélectionnée.' };
    const access = await requireStoreAccess(storeId);
    if (!access.ok) return { success: false, error: access.error };

    const result = await answerRefund({
      refundId: input.refundId,
      storeId,
      action: input.action,
      note: input.note,
      providerRef: input.providerRef,
      userId: access.userId,
    });
    if (!result.ok) return { success: false, error: result.error };

    const [refund] = await db
      .select({
        orderId: refundRequests.orderId,
        amount: refundRequests.amount,
        buyerPhone: refundRequests.buyerPhone,
        buyerUserId: refundRequests.buyerUserId,
      })
      .from(refundRequests)
      .where(eq(refundRequests.id, input.refundId))
      .limit(1);

    if (refund) {
      const buyer = await loadBuyerContact(refund.orderId, refund.buyerPhone);
      const amountLabel = new Intl.NumberFormat('fr-FR').format(Number(refund.amount) || 0);
      const shortId = `#${String(refund.orderId).slice(-6).toUpperCase()}`;
      const body =
        result.status === 'REFUNDED'
          ? input.action === 'CREDIT'
            ? `Votre remboursement de ${amountLabel} F sur la commande ${shortId} est réglé par un avoir${result.voucherCode ? ` (code ${result.voucherCode})` : ''}, utilisable sur une prochaine commande.`
            : `Votre remboursement de ${amountLabel} F sur la commande ${shortId} a été effectué. Référence de l’opération : ${String(input.providerRef || '').trim()}.`
          : result.status === 'REFUSED'
            ? `Votre demande de remboursement sur la commande ${shortId} a été refusée. Motif : ${String(input.note || '').trim() || 'non précisé'}.`
            : `La boutique a accepté votre demande de remboursement sur la commande ${shortId}. Elle procède au virement.`;

      await notify({
        userId: refund.buyerUserId || null,
        phone: buyer.phone,
        email: buyer.email,
        eventType: result.status === 'REFUNDED' && input.action === 'CREDIT' ? 'AVOIR_RECU' : 'REMBOURSEMENT_DECIDE',
        // Données du gabarit e-mail : montant, commande, code d'avoir, motif.
        emailData: {
          order: shortId,
          amount: Number(refund.amount) || 0,
          code: result.voucherCode || null,
          reason: String(input.note || '').trim() || null,
          reference: String(input.providerRef || '').trim() || null,
          outcome:
            result.status === 'REFUNDED'
              ? input.action === 'CREDIT'
                ? 'CREDIT'
                : 'CASH'
              : result.status,
        },
        title:
          result.status === 'REFUNDED'
            ? input.action === 'CREDIT'
              ? 'Votre avoir est disponible'
              : 'Remboursement effectué'
            : result.status === 'REFUSED'
              ? 'Demande de remboursement refusée'
              : 'Demande acceptée',
        body,
      }).catch(() => {});
    }

    revalidatePath('/wallet');
    revalidatePath('/orders');
    return {
      success: true,
      message:
        result.status === 'REFUNDED'
          ? input.action === 'CREDIT'
            ? 'Avoir émis, le client est prévenu.'
            : 'Remboursement enregistré avec sa référence.'
          : result.status === 'REFUSED'
            ? 'Demande refusée, le client est prévenu.'
            : 'Demande acceptée, le client est prévenu.',
    };
  } catch (error) {
    console.error('[wallet] réponse remboursement:', error);
    return { success: false, error: 'Impossible de traiter cette demande.' };
  }
}

/** Coordonnées de l'acheteur (compte ou invité), pour le prévenir. */
async function loadBuyerContact(
  orderId: string,
  fallbackPhone: string | null,
): Promise<{ email: string | null; phone: string | null }> {
  const [order] = await db
    .select({ buyerEmail: orders.buyerEmail, buyerPhone: orders.buyerPhone })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);
  return {
    email: order?.buyerEmail || null,
    phone: order?.buyerPhone || fallbackPhone || null,
  };
}

/**
 * Demande de remboursement côté acheteur.
 *
 * Pas de session exigée : le jeton de suivi est la preuve que l'appelant a bien
 * la commande sous les yeux, et il ne donne accès à rien d'autre.
 */
export async function requestRefundAction(input: {
  token: string;
  channel: RefundChannel;
  reason: string;
  amount?: number | null;
}): Promise<{ success: boolean; error?: string; message?: string }> {
  try {
    const token = String(input.token || '').trim();
    if (!token) return { success: false, error: 'Lien de suivi invalide.' };

    const [order] = await db
      .select({
        id: orders.id,
        storeId: orders.storeId,
        buyerUserId: orders.buyerUserId,
        buyerPhone: orders.buyerPhone,
      })
      .from(orders)
      .where(eq(orders.trackingToken, token))
      .limit(1);
    if (!order) return { success: false, error: 'Commande introuvable.' };

    const channel: RefundChannel = input.channel === 'CASH' ? 'CASH' : 'CREDIT';
    const result = await createRefundRequest({
      orderId: order.id,
      channel,
      reason: input.reason,
      buyerUserId: order.buyerUserId,
      buyerPhone: order.buyerPhone,
      requestedAmount: input.amount ?? null,
    });
    if (!result.ok) return { success: false, error: result.error };

    // Le vendeur doit répondre sous 48 h : on le prévient tout de suite.
    const [store] = await db
      .select({ name: stores.name, userId: stores.userId, email: stores.email, phone: stores.phone })
      .from(stores)
      .where(eq(stores.id, order.storeId))
      .limit(1);
    if (store?.userId) {
      const [profile] = await db
        .select({ email: profiles.email, phone: profiles.phone })
        .from(profiles)
        .where(eq(profiles.id, store.userId))
        .limit(1);
      await notify({
        userId: store.userId,
        phone: profile?.phone || store.phone,
        email: profile?.email || store.email,
        eventType: 'REMBOURSEMENT_DEMANDE',
        emailData: {
          order: result.refund.orderRef,
          amount: result.refund.amount,
          store: store.name,
          hours: REFUND_ESCALATION_HOURS,
        },
        title: 'Demande de remboursement',
        body: `Un client demande le remboursement de ${new Intl.NumberFormat('fr-FR').format(result.refund.amount)} F sur la commande ${result.refund.orderRef}. Vous avez 48 h pour répondre.`,
      }).catch(() => {});
    }

    revalidatePath('/wallet');
    return {
      success: true,
      message:
        channel === 'CREDIT'
          ? 'Demande envoyée. La boutique peut régler immédiatement par un avoir.'
          : 'Demande envoyée. La boutique a 48 h pour vous répondre.',
    };
  } catch (error) {
    console.error('[wallet] demande de remboursement:', error);
    return { success: false, error: 'Impossible d’envoyer la demande.' };
  }
}

/* -------------------------------------------------------------------------- */
/* Avoirs                                                                     */
/* -------------------------------------------------------------------------- */

/** Le vendeur offre un avoir à un client (geste commercial à sa charge). */
export async function issueStoreVoucherAction(input: {
  amount: number;
  phone: string;
  reason?: string;
}): Promise<{ success: boolean; error?: string; code?: string }> {
  try {
    const storeId = await resolveCurrentStoreId();
    if (!storeId) return { success: false, error: 'Aucune boutique sélectionnée.' };
    const access = await requireStoreAccess(storeId);
    if (!access.ok) return { success: false, error: access.error };

    const phone = String(input.phone || '').replace(/[^\d+]/g, '');
    if (phone.replace(/\D/g, '').length < 8) {
      return { success: false, error: 'Indiquez le numéro du client bénéficiaire.' };
    }

    const issued = await issueVoucher({
      amount: Number(input.amount) || 0,
      storeId,
      issuerType: 'STORE',
      issuerId: storeId,
      ownerType: 'PHONE',
      ownerId: phone,
      source: 'GOODWILL',
      reason: input.reason || null,
      validityDays: VOUCHER_VALIDITY_DAYS,
      createdBy: access.userId,
    });
    if (!issued.ok) return { success: false, error: issued.error };

    revalidatePath('/wallet');
    return { success: true, code: issued.voucher.code };
  } catch (error) {
    console.error('[wallet] émission avoir:', error);
    return { success: false, error: 'Impossible d’émettre cet avoir.' };
  }
}

/** Vérification d'un code d'avoir (tunnel d'achat), sans consommation. */
export async function checkVoucherAction(input: {
  code: string;
  storeId: string;
  subtotal: number;
  /** Numéro saisi par l'acheteur : un avoir nominatif n'est valable que pour lui. */
  phone?: string | null;
}): Promise<{ success: boolean; amount?: number; error?: string }> {
  try {
    const user = await getSessionUser();
    const result = await quoteVoucher({
      code: input.code,
      storeId: input.storeId,
      subtotal: input.subtotal,
      userId: user?.id || null,
      phone: String(input.phone || '').replace(/\D/g, '') || null,
    });
    if (!result.ok) return { success: false, error: result.error };
    return { success: true, amount: result.amount };
  } catch (error) {
    console.error('[wallet] vérification avoir:', error);
    return { success: false, error: 'Impossible de vérifier ce code.' };
  }
}

/* -------------------------------------------------------------------------- */
/* Réglages d'argent (propriétaire uniquement)                                */
/* -------------------------------------------------------------------------- */

export async function setWalletModeAction(
  mode: WalletMode,
): Promise<{ success: boolean; error?: string; message?: string }> {
  try {
    const storeId = await resolveCurrentStoreId();
    if (!storeId) return { success: false, error: 'Aucune boutique sélectionnée.' };
    const access = await requireStoreAccess(storeId);
    if (!access.ok) return { success: false, error: access.error };
    if (!(await isStoreOwner(storeId, access.userId))) {
      return { success: false, error: 'Seul le propriétaire de la boutique peut changer ce réglage.' };
    }
    if (!isWalletMode(mode)) return { success: false, error: 'Mode inconnu.' };

    await setStoreWalletMode(storeId, mode);
    revalidatePath('/wallet');
    revalidatePath('/settings');
    return {
      success: true,
      message:
        mode === 'platform'
          ? 'Encaissement par PosMarket activé pour les prochaines commandes.'
          : 'Encaissement direct rétabli : les prochains paiements arrivent chez vous.',
    };
  } catch (error) {
    console.error('[wallet] changement de mode:', error);
    return { success: false, error: 'Impossible d’enregistrer ce réglage.' };
  }
}

export async function saveWalletDestinationAction(input: {
  number: string;
  operator?: string;
  holderName?: string;
}): Promise<{ success: boolean; error?: string; message?: string }> {
  try {
    const storeId = await resolveCurrentStoreId();
    if (!storeId) return { success: false, error: 'Aucune boutique sélectionnée.' };
    const access = await requireStoreAccess(storeId);
    if (!access.ok) return { success: false, error: access.error };
    if (!(await isStoreOwner(storeId, access.userId))) {
      return { success: false, error: 'Seul le propriétaire peut enregistrer un numéro de retrait.' };
    }

    const saved = await saveStoreDestination({
      storeId,
      number: input.number,
      operator: input.operator || null,
      holderName: input.holderName || null,
    });
    if (!saved.ok) return { success: false, error: saved.error };

    revalidatePath('/wallet');
    return { success: true, message: 'Numéro enregistré. Il devra être vérifié avant le premier retrait.' };
  } catch (error) {
    console.error('[wallet] destination:', error);
    return { success: false, error: 'Impossible d’enregistrer ce numéro.' };
  }
}

/**
 * Demande de reversement.
 *
 * Tant que `WALLET_PAYOUTS_ENABLED` n'est pas ouvert (compte marchand FedaPay
 * en place), la demande est refusée avec un message qui explique pourquoi. On
 * préfère refuser clairement plutôt que d'enregistrer une demande que personne
 * n'exécutera.
 */
export async function requestPayoutAction(
  amount: number,
): Promise<{ success: boolean; error?: string; message?: string }> {
  try {
    const storeId = await resolveCurrentStoreId();
    if (!storeId) return { success: false, error: 'Aucune boutique sélectionnée.' };
    const access = await requireStoreAccess(storeId);
    if (!access.ok) return { success: false, error: access.error };
    if (!(await isStoreOwner(storeId, access.userId))) {
      return { success: false, error: 'Seul le propriétaire peut demander un retrait.' };
    }
    if (!payoutsEnabled()) return { success: false, error: PAYOUTS_DISABLED_NOTICE };

    const mode = resolveWalletMode(
      (await db.select({ settings: stores.settings }).from(stores).where(eq(stores.id, storeId)).limit(1))[0]
        ?.settings,
    );
    if (mode !== 'platform') {
      return {
        success: false,
        error: 'Votre boutique encaisse directement : l’argent est déjà sur votre compte de paiement.',
      };
    }

    const requested = Math.round(Number(amount) || 0);
    if (requested <= 0) return { success: false, error: 'Montant invalide.' };

    const summary = await loadWalletSummary(storeId);
    const available = summary.ledger?.available || 0;
    if (requested > available) {
      return {
        success: false,
        error: `Disponible : ${new Intl.NumberFormat('fr-FR').format(available)} F.`,
      };
    }

    await db.insert(walletPayouts).values({
      storeId,
      amount: requested,
      status: 'REQUESTED',
      idempotencyKey: `payout:${storeId}:${Date.now()}`,
      requestedBy: access.userId,
      updatedAt: new Date(),
    });

    revalidatePath('/wallet');
    return { success: true, message: 'Demande enregistrée. Elle sera vérifiée avant envoi.' };
  } catch (error) {
    console.error('[wallet] reversement:', error);
    return { success: false, error: 'Impossible d’enregistrer la demande.' };
  }
}

/* -------------------------------------------------------------------------- */
/* Administration                                                             */
/* -------------------------------------------------------------------------- */

export type AdminWalletData = {
  overview: Awaited<ReturnType<typeof platformWalletOverview>>;
  refunds: Array<{
    id: string;
    orderRef: string;
    storeName: string;
    amount: number;
    channel: string;
    status: string;
    createdAt: string;
  }>;
  recentVouchers: Array<{ code: string; amount: number; remaining: number; issuerType: string; createdAt: string }>;
  stores: Array<{ id: string; name: string; mode: string }>;
  drift: Awaited<ReturnType<typeof reconcilePlatformWallet>>;
};

export async function fetchAdminWalletAction(): Promise<
  { success: true; data: AdminWalletData } | { success: false; error: string }
> {
  try {
    const admin = await getPamAdmin();
    if (!admin) return { success: false, error: 'Accès refusé.' };

    const [overview, refunds, vouchersRows, storeRows, drift] = await Promise.all([
      platformWalletOverview(),
      db
        .select({
          id: refundRequests.id,
          orderId: refundRequests.orderId,
          amount: refundRequests.amount,
          channel: refundRequests.channel,
          status: refundRequests.status,
          createdAt: refundRequests.createdAt,
          storeName: stores.name,
        })
        .from(refundRequests)
        .innerJoin(stores, eq(stores.id, refundRequests.storeId))
        .orderBy(desc(refundRequests.createdAt))
        .limit(40),
      db
        .select({
          code: vouchers.code,
          amount: vouchers.amount,
          remaining: vouchers.remaining,
          issuerType: vouchers.issuerType,
          createdAt: vouchers.createdAt,
        })
        .from(vouchers)
        .orderBy(desc(vouchers.createdAt))
        .limit(20),
      db
        .select({ id: stores.id, name: stores.name, settings: stores.settings })
        .from(stores)
        .orderBy(stores.name)
        .limit(200),
      reconcilePlatformWallet(),
    ]);

    return {
      success: true,
      data: {
        overview,
        refunds: refunds.map((row) => ({
          id: row.id,
          orderRef: `#${String(row.orderId).slice(-6).toUpperCase()}`,
          storeName: row.storeName || 'Boutique',
          amount: Number(row.amount) || 0,
          channel: row.channel,
          status: row.status,
          createdAt: new Date(row.createdAt).toISOString(),
        })),
        recentVouchers: vouchersRows.map((row) => ({
          code: row.code,
          amount: Number(row.amount) || 0,
          remaining: Number(row.remaining) || 0,
          issuerType: row.issuerType,
          createdAt: new Date(row.createdAt).toISOString(),
        })),
        stores: storeRows.map((row) => ({
          id: row.id,
          name: row.name,
          mode: resolveWalletMode(row.settings),
        })),
        drift,
      },
    };
  } catch (error) {
    console.error('[wallet] vue admin:', error);
    return { success: false, error: 'Impossible de charger les portefeuilles.' };
  }
}

/** Avoir émis par la plateforme (geste commercial, litige, campagne). */
export async function adminIssueVoucherAction(input: {
  amount: number;
  phone?: string;
  userId?: string;
  storeId?: string | null;
  reason?: string;
}): Promise<{ success: boolean; error?: string; code?: string }> {
  try {
    const admin = await getPamAdmin();
    if (!admin) return { success: false, error: 'Accès refusé.' };

    const phone = input.phone ? String(input.phone).replace(/[^\d+]/g, '') : '';
    if (!phone && !input.userId) {
      return { success: false, error: 'Indiquez le numéro du client (ou son compte).' };
    }

    const issued = await issueVoucher({
      amount: Number(input.amount) || 0,
      storeId: input.storeId || null,
      issuerType: 'PLATFORM',
      issuerId: null,
      ownerType: input.userId ? 'USER' : 'PHONE',
      ownerId: input.userId || phone,
      source: 'GOODWILL',
      reason: input.reason || null,
      createdBy: null,
    });
    if (!issued.ok) return { success: false, error: issued.error };

    if (phone) {
      await notify({
        phone,
        eventType: 'AVOIR_RECU',
        emailData: {
          code: issued.voucher.code,
          amount: issued.voucher.amount,
          days: VOUCHER_VALIDITY_DAYS,
        },
        title: 'Un avoir vous attend',
        body: `PosMarket vous offre un avoir de ${new Intl.NumberFormat('fr-FR').format(issued.voucher.amount)} F (code ${issued.voucher.code}), valable ${VOUCHER_VALIDITY_DAYS} jours sur une prochaine commande.`,
      }).catch(() => {});
    }

    revalidatePath('/pam/portefeuilles');
    return { success: true, code: issued.voucher.code };
  } catch (error) {
    console.error('[wallet] avoir plateforme:', error);
    return { success: false, error: 'Impossible d’émettre cet avoir.' };
  }
}

/** Contrôles à la demande : escalade des remboursements en retard + écarts. */
export async function adminRunWalletChecksAction(): Promise<{
  success: boolean;
  error?: string;
  escalated?: number;
  drift?: number;
}> {
  try {
    const admin = await getPamAdmin();
    if (!admin) return { success: false, error: 'Accès refusé.' };
    const escalated = await escalateOverdueRefunds();
    const drift = await reconcilePlatformWallet();
    revalidatePath('/pam/portefeuilles');
    return {
      success: true,
      escalated,
      drift: drift.missingEntries.length + drift.orphanEntries.length + drift.balanceDrift.length,
    };
  } catch (error) {
    console.error('[wallet] contrôles:', error);
    return { success: false, error: 'Contrôle impossible.' };
  }
}

/** Change le mode d'encaissement d'une boutique (admin). */
export async function adminSetWalletModeAction(
  storeId: string,
  mode: WalletMode,
): Promise<{ success: boolean; error?: string }> {
  try {
    const admin = await getPamAdmin();
    if (!admin) return { success: false, error: 'Accès refusé.' };
    if (!isWalletMode(mode)) return { success: false, error: 'Mode inconnu.' };
    await setStoreWalletMode(storeId, mode);
    revalidatePath('/pam/portefeuilles');
    return { success: true };
  } catch (error) {
    console.error('[wallet] mode admin:', error);
    return { success: false, error: 'Impossible de changer le mode.' };
  }
}

/** Avoirs d'un acheteur connecté (espace « Mon compte »). */
export async function fetchMyVouchersAction(): Promise<
  { success: true; data: VoucherView[] } | { success: false; error: string }
> {
  try {
    const user = await getSessionUser();
    if (!user) return { success: false, error: 'Non authentifié.' };
    const data = await loadBuyerVouchers({ userId: user.id, phone: null, limit: 20 });
    return { success: true, data };
  } catch (error) {
    console.error('[wallet] avoirs acheteur:', error);
    return { success: false, error: 'Impossible de charger vos avoirs.' };
  }
}

