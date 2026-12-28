'use client';

/**
 * Portefeuilles (vue plateforme).
 *
 * Cette page ne fait **pas** bouger d'argent : elle montre ce que le grand
 * livre contient, ce qui est engagé en avoirs, les dossiers de remboursement
 * en attente, et les anomalies détectées par le rapprochement. Les retraits
 * sont désactivés (mode ombre) : aucun bouton « payer » n'existe ici, et
 * c'est volontaire.
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  BadgeCheck,
  Banknote,
  RefreshCcw,
  Search,
  Ticket,
  Wallet,
  ShieldAlert,
  Store as StoreIcon,
} from 'lucide-react';
import Loader from '@/components/Loader';
import {
  adminRunWalletChecksAction,
  adminSetWalletModeAction,
  fetchAdminWalletAction,
  type AdminWalletData,
} from '@/app/actions/wallet';
import { formatMoney as formatCurrency } from '@/lib/wallet';

const CHANNEL_LABEL: Record<string, string> = {
  CREDIT: 'Avoir',
  CASH: 'Espèces',
};

const REFUND_STATUS_LABEL: Record<string, string> = {
  REQUESTED: 'Demandé',
  ACCEPTED: 'Accepté',
  REFUNDED: 'Remboursé',
  REJECTED: 'Refusé',
  ESCALATED: 'En retard',
  CANCELLED: 'Annulé',
};

export default function AdminWalletsPage() {
  const [data, setData] = useState<AdminWalletData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    const res = await fetchAdminWalletAction();
    if (res.success) {
      setData(res.data);
      setError(null);
    } else {
      setError(res.error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const runChecks = async () => {
    setBusy(true);
    const res = await adminRunWalletChecksAction();
    setBusy(false);
    if (!res.success) {
      setNotice(res.error || 'Contrôle impossible.');
      return;
    }
    setNotice(
      `Contrôle terminé : ${res.escalated || 0} dossier(s) relancé(s), ${res.drift || 0} anomalie(s).`,
    );
    await load();
  };

  const switchMode = async (storeId: string, mode: 'direct' | 'platform') => {
    setBusy(true);
    const res = await adminSetWalletModeAction(storeId, mode);
    setBusy(false);
    if (!res.success) {
      setNotice(res.error || 'Changement impossible.');
      return;
    }
    setNotice(
      mode === 'platform'
        ? 'Boutique basculée : PosMarket encaisse pour elle (mode ombre, aucun retrait).'
        : 'Boutique rebasculée : elle encaisse elle-même.',
    );
    await load();
  };

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center min-h-[60vh]">
        <Loader size="lg" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="max-w-xl mx-auto mt-16 rounded-2xl border border-rose-200 bg-rose-50 p-6 text-rose-700">
        <p className="font-semibold">Impossible d’ouvrir les portefeuilles.</p>
        <p className="text-sm mt-1">{error || 'Erreur inconnue.'}</p>
      </div>
    );
  }

  const driftCount =
    data.drift.missingEntries.length + data.drift.orphanEntries.length + data.drift.balanceDrift.length;
  const filteredStores = data.stores.filter((store) =>
    store.name.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-semibold text-gray-900 tracking-tight">
            Portefeuilles
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Grand livre en partie double, avoirs et dossiers de remboursement. Aucun retrait
            n’est possible : la caisse est en mode ombre.
          </p>
        </div>
        <button
          onClick={runChecks}
          disabled={busy}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white text-gray-700 text-sm font-semibold ring-1 ring-gray-200 hover:bg-gray-50 disabled:opacity-50"
        >
          <RefreshCcw size={16} className={busy ? 'animate-spin spinner-always' : ''} />
          Lancer les contrôles
        </button>
      </div>

      {notice && (
        <div className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-700">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        {[
          {
            label: 'Avoirs en circulation',
            value: formatCurrency(data.overview.vouchersOutstanding),
            icon: <Ticket size={18} />,
            tone: 'text-indigo-600 bg-indigo-50',
          },
          {
            label: 'Avoirs émis ce mois',
            value: formatCurrency(data.overview.vouchersIssuedThisMonth),
            icon: <BadgeCheck size={18} />,
            tone: 'text-emerald-600 bg-emerald-50',
          },
          {
            label: 'Espèces rendues (total)',
            value: formatCurrency(data.overview.cashRefundedTotal),
            icon: <Banknote size={18} />,
            tone: 'text-amber-600 bg-amber-50',
          },
          {
            label: 'Soldes du grand livre',
            value: formatCurrency(data.overview.accountsBalance),
            icon: <Wallet size={18} />,
            tone: 'text-slate-700 bg-slate-100',
          },
        ].map((card) => (
          <div
            key={card.label}
            className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 md:p-5"
          >
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${card.tone} mb-3`}>
              {card.icon}
            </div>
            <p className="text-lg md:text-xl font-semibold text-gray-900 tabular-nums">
              {card.value}
            </p>
            <p className="text-xs font-semibold text-gray-400 mt-1">{card.label}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-gray-100 bg-white p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">
            Dossiers en attente
          </p>
          <p className="text-2xl font-semibold text-gray-900 mt-1 tabular-nums">
            {data.overview.refundsPending}
          </p>
          <p className="text-xs text-gray-500 mt-1">dont {data.overview.refundsEscalated} en retard</p>
        </div>
        <div className="rounded-2xl border border-gray-100 bg-white p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">
            Boutiques encaissées par PosMarket
          </p>
          <p className="text-2xl font-semibold text-gray-900 mt-1 tabular-nums">
            {data.overview.storesInPlatformMode ?? 0}
          </p>
          <p className="text-xs text-gray-500 mt-1">les autres encaissent elles-mêmes</p>
        </div>
        <div
          className={`rounded-2xl border p-5 ${
            driftCount > 0 ? 'border-amber-200 bg-amber-50' : 'border-gray-100 bg-white'
          }`}
        >
          <p className="text-xs font-semibold uppercase tracking-wider text-gray-400 flex items-center gap-1.5">
            <ShieldAlert size={13} /> Anomalies
          </p>
          <p
            className={`text-2xl font-semibold mt-1 tabular-nums ${
              driftCount > 0 ? 'text-amber-700' : 'text-gray-900'
            }`}
          >
            {driftCount}
          </p>
          <p className="text-xs text-gray-500 mt-1">
            ventes manquantes, écritures orphelines, soldes incohérents
          </p>
        </div>
      </div>

      {driftCount > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-white p-5 space-y-3">
          <h2 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
            <AlertTriangle size={16} className="text-amber-600" /> Détail des anomalies
          </h2>
          {data.drift.missingEntries.length > 0 && (
            <div className="text-sm text-gray-700">
              <p className="font-semibold">Ventes payées sans écriture</p>
              <ul className="mt-1 space-y-0.5 text-xs text-gray-600 tabular-nums">
                {data.drift.missingEntries.map((row) => (
                  <li key={row.paymentId}>
                    Commande #{row.orderId.slice(-6).toUpperCase()} · {formatCurrency(row.amount)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {data.drift.balanceDrift.length > 0 && (
            <div className="text-sm text-gray-700">
              <p className="font-semibold">Soldes mémorisés ≠ somme des écritures</p>
              <ul className="mt-1 space-y-0.5 text-xs text-gray-600 tabular-nums">
                {data.drift.balanceDrift.map((row) => (
                  <li key={row.accountId}>
                    {row.accountId.slice(0, 8)} · affiché {formatCurrency(row.cached)} · recalculé{' '}
                    {formatCurrency(row.computed)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {data.drift.orphanEntries.length > 0 && (
            <div className="text-sm text-gray-700">
              <p className="font-semibold">Écritures sans paiement correspondant</p>
              <ul className="mt-1 space-y-0.5 text-xs text-gray-600">
                {data.drift.orphanEntries.map((row) => (
                  <li key={row.idempotencyKey}>{row.idempotencyKey}</li>
                ))}
              </ul>
              <p className="text-xs text-gray-500 mt-1">
                Une écriture ne se supprime jamais : ces lignes se corrigent par une écriture
                inverse motivée.
              </p>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-gray-100 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100">
            <h2 className="text-sm font-semibold text-gray-900">Derniers dossiers de remboursement</h2>
          </div>
          {data.refunds.length === 0 ? (
            <p className="px-5 py-6 text-sm text-gray-500">Aucun dossier pour le moment.</p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {data.refunds.slice(0, 10).map((refund) => (
                <li key={refund.id} className="px-5 py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-gray-900">
                      {refund.orderRef} · {refund.storeName}
                    </p>
                    <p className="text-xs text-gray-500">
                      {CHANNEL_LABEL[refund.channel] || refund.channel} ·{' '}
                      {new Date(refund.createdAt).toLocaleDateString('fr-FR')}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-semibold tabular-nums text-gray-900">
                      {formatCurrency(refund.amount)}
                    </p>
                    <p className="text-xs font-semibold text-gray-500">
                      {REFUND_STATUS_LABEL[refund.status] || refund.status}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-2xl border border-gray-100 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100">
            <h2 className="text-sm font-semibold text-gray-900">Derniers avoirs</h2>
          </div>
          {data.recentVouchers.length === 0 ? (
            <p className="px-5 py-6 text-sm text-gray-500">Aucun avoir émis.</p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {data.recentVouchers.map((voucher) => (
                <li key={voucher.code} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-gray-900 tabular-nums">{voucher.code}</p>
                    <p className="text-xs text-gray-500">
                      {voucher.issuerType === 'PLATFORM' ? 'PosMarket' : 'Boutique'} ·{' '}
                      {new Date(voucher.createdAt).toLocaleDateString('fr-FR')}
                    </p>
                  </div>
                  <p className="text-sm font-semibold tabular-nums text-gray-900 shrink-0">
                    {formatCurrency(voucher.remaining)}
                    <span className="text-xs text-gray-400 font-normal"> / {formatCurrency(voucher.amount)}</span>
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="rounded-2xl border border-gray-100 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
            <StoreIcon size={16} /> Réglage d’encaissement par boutique
          </h2>
          <label className="flex items-center gap-2 rounded-xl border border-gray-200 px-3 py-2">
            <Search size={15} className="text-gray-400" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Rechercher une boutique"
              className="text-sm outline-none bg-transparent w-48"
            />
          </label>
        </div>
        <ul className="divide-y divide-gray-100 max-h-[420px] overflow-y-auto">
          {filteredStores.map((store) => (
            <li key={store.id} className="px-5 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-gray-900 truncate">{store.name}</p>
                <p className="text-xs text-gray-500">
                  {store.mode === 'platform'
                    ? 'PosMarket encaisse (mode ombre)'
                    : 'La boutique encaisse elle-même'}
                </p>
              </div>
              <button
                onClick={() => switchMode(store.id, store.mode === 'platform' ? 'direct' : 'platform')}
                disabled={busy}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold ring-1 transition-colors disabled:opacity-50 ${
                  store.mode === 'platform'
                    ? 'bg-slate-50 text-slate-600 ring-slate-200 hover:bg-slate-100'
                    : 'bg-white text-gray-700 ring-gray-200 hover:bg-gray-50'
                }`}
              >
                <ArrowLeftRight size={14} />
                {store.mode === 'platform' ? 'Rendre l’encaissement' : 'Encaisser pour elle'}
              </button>
            </li>
          ))}
          {filteredStores.length === 0 && (
            <li className="px-5 py-6 text-sm text-gray-500">Aucune boutique ne correspond.</li>
          )}
        </ul>
      </div>
    </div>
  );
}
