'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BadgeCheck,
  Banknote,
  Check,
  Copy,
  Info,
  Loader2,
  RefreshCw,
  Ticket,
  Truck,
  Wallet,
} from 'lucide-react';
import { formatCurrency } from '@/utils';
import {
  PAYOUTS_DISABLED_NOTICE,
  REFUND_CHANNEL_LABELS,
  REFUND_STATUS_BUYER_LABELS,
  REFUND_STATUS_LABELS,
  VOUCHER_NOTICE,
  VOUCHER_STATUS_LABELS,
  WALLET_KIND_LABELS,
  type RefundStatus,
} from '@/constants/wallet';
import {
  answerRefundAction,
  fetchWalletSnapshotAction,
  issueStoreVoucherAction,
  requestPayoutAction,
  saveWalletDestinationAction,
  setWalletModeAction,
  type WalletSnapshot,
} from '@/app/actions/wallet';

type Tab = 'summary' | 'operations' | 'refunds' | 'vouchers';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'summary', label: 'Résumé' },
  { id: 'operations', label: 'Opérations' },
  { id: 'refunds', label: 'Remboursements' },
  { id: 'vouchers', label: 'Avoirs' },
];

const formatDate = (value: string | null) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
};

const statusTone: Record<string, string> = {
  REQUESTED: 'bg-amber-50 text-amber-700 border-amber-100',
  ACCEPTED: 'bg-sky-50 text-sky-700 border-sky-100',
  REFUNDED: 'bg-emerald-50 text-emerald-700 border-emerald-100',
  REFUSED: 'bg-stone-100 text-stone-600 border-stone-200',
  ESCALATED: 'bg-red-50 text-red-700 border-red-100',
  CANCELLED: 'bg-stone-100 text-stone-500 border-stone-200',
};

export default function WalletView({ initial }: { initial: WalletSnapshot }) {
  const [data, setData] = useState<WalletSnapshot>(initial);
  const [tab, setTab] = useState<Tab>('summary');
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'error' | 'info'; text: string } | null>(null);

  const [openRefundId, setOpenRefundId] = useState<string | null>(null);
  const [refundNote, setRefundNote] = useState('');
  const [refundRef, setRefundRef] = useState('');

  const [voucherAmount, setVoucherAmount] = useState('');
  const [voucherPhone, setVoucherPhone] = useState('');
  const [voucherReason, setVoucherReason] = useState('');
  const [lastVoucherCode, setLastVoucherCode] = useState<string | null>(null);

  const [payoutAmount, setPayoutAmount] = useState('');
  const [destination, setDestination] = useState({ number: '', operator: 'mtn', holder: '' });

  const refresh = async () => {
    const result = await fetchWalletSnapshotAction();
    if (result.success) setData(result.data);
  };

  const run = async (key: string, task: () => Promise<{ success: boolean; error?: string; message?: string }>) => {
    setBusy(key);
    setFeedback(null);
    try {
      const result = await task();
      setFeedback({
        tone: result.success ? 'ok' : 'error',
        text: result.success ? result.message || 'Enregistré.' : result.error || 'Action impossible.',
      });
      if (result.success) await refresh();
    } catch {
      setFeedback({ tone: 'error', text: 'Action impossible. Réessayez.' });
    } finally {
      setBusy(null);
    }
  };

  const summary = data.summary;
  const statement = summary.statement;
  const openRefunds = useMemo(
    () => data.refunds.filter((row) => ['REQUESTED', 'ACCEPTED', 'ESCALATED'].includes(row.status)),
    [data.refunds],
  );

  return (
    <div className="mx-auto w-full max-w-5xl px-3 py-4 sm:px-4 sm:py-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#8a8f96]">
            <Wallet size={13} /> Portefeuille
          </p>
          <h1 className="mt-0.5 truncate text-xl font-semibold text-[#2b2f33] sm:text-2xl">{data.storeName}</h1>
          <p className="mt-1 max-w-2xl text-[12px] leading-relaxed text-[#65676b]">
            {summary.mode === 'platform'
              ? 'Les paiements en ligne arrivent chez PosMarket. Votre solde est retenu 48 h après la vente, le temps qu’une réclamation se déclare.'
              : 'Vous encaissez directement : l’argent des ventes arrive sur votre compte de paiement. Ce portefeuille est un relevé, pas une caisse.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => run('refresh', async () => { await refresh(); return { success: true, message: 'Relevé à jour.' }; })}
          disabled={busy === 'refresh'}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#e4e6eb] bg-white px-3 text-xs font-semibold text-[#3c4043] transition hover:bg-[#f5f5f5] disabled:opacity-50"
        >
          {busy === 'refresh' ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
          Actualiser
        </button>
      </header>

      {feedback && (
        <div
          className={`mt-3 flex items-start gap-2 rounded-xl border px-3 py-2 text-[12px] font-medium ${
            feedback.tone === 'ok'
              ? 'border-emerald-100 bg-emerald-50 text-emerald-800'
              : feedback.tone === 'error'
                ? 'border-red-100 bg-red-50 text-red-700'
                : 'border-[#e4e6eb] bg-[#f7f8f8] text-[#3c4043]'
          }`}
          role="status"
        >
          {feedback.tone === 'ok' ? <Check size={14} className="mt-0.5 shrink-0" /> : <Info size={14} className="mt-0.5 shrink-0" />}
          <span className="break-words">{feedback.text}</span>
        </div>
      )}

      <nav className="mt-4 flex gap-1 overflow-x-auto rounded-xl border border-[#e4e6eb] bg-white p-1">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-[12px] font-semibold transition ${
              tab === item.id ? 'bg-[#2e3236] text-white' : 'text-[#5f6368] hover:bg-[#f2f2f2]'
            }`}
          >
            {item.label}
            {item.id === 'refunds' && openRefunds.length > 0 && (
              <span className="rounded-full bg-amber-400 px-1.5 text-[10px] font-bold text-[#2b2f33]">
                {openRefunds.length}
              </span>
            )}
          </button>
        ))}
      </nav>

      {tab === 'summary' && (
        <section className="mt-3 space-y-3">
          {summary.mode === 'platform' && summary.ledger && (
            <div className="grid gap-2 sm:grid-cols-3">
              <Card
                icon={<Wallet size={15} />}
                label="Disponible"
                value={formatCurrency(summary.ledger.available)}
                hint="Retirable"
              />
              <Card
                icon={<Truck size={15} />}
                label="En attente"
                value={formatCurrency(summary.ledger.pending)}
                hint="Retenu 48 h après la vente"
              />
              <Card
                icon={<BadgeCheck size={15} />}
                label="Solde total"
                value={formatCurrency(summary.ledger.balance)}
                hint="Disponible + en attente"
              />
            </div>
          )}

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <Card
              icon={<ArrowDownLeft size={15} />}
              label="Encaissé en ligne"
              value={formatCurrency(statement.onlineCollected)}
              hint={summary.mode === 'platform' ? 'Reçu par PosMarket' : 'Sur votre compte de paiement'}
            />
            <Card
              icon={<Banknote size={15} />}
              label="Espèces à recevoir"
              value={formatCurrency(statement.cashToCollect)}
              hint="Paiement à la livraison, non encore marqué payé"
            />
            <Card
              icon={<Truck size={15} />}
              label="Dont frais de livraison"
              value={formatCurrency(statement.deliveryCollected)}
              hint="Hors chiffre d’affaires"
            />
            <Card
              icon={<ArrowUpRight size={15} />}
              label="Dû à PosMarket"
              value={formatCurrency(summary.subscription.amount)}
              hint={
                summary.subscription.overdue
                  ? 'Abonnement à régler'
                  : summary.subscription.dueAt
                    ? `Prochaine échéance ${formatDate(summary.subscription.dueAt.toISOString())}`
                    : 'Abonnement'
              }
              tone={summary.subscription.overdue ? 'warn' : 'normal'}
            />
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <Card
              icon={<Ticket size={15} />}
              label="Avoirs émis par vous"
              value={formatCurrency(statement.voucherDebt)}
              hint="Encours utilisable par vos clients (à votre charge)"
            />
            <Card
              icon={<Banknote size={15} />}
              label="Remboursements en espèces"
              value={formatCurrency(statement.cashRefunded)}
              hint="Déjà rendus par vous (information)"
            />
          </div>

          {openRefunds.length > 0 && (
            <button
              type="button"
              onClick={() => setTab('refunds')}
              className="flex w-full items-center gap-2 rounded-xl border border-amber-100 bg-amber-50 px-3 py-2 text-left text-[12px] font-semibold text-amber-800"
            >
              <AlertTriangle size={14} className="shrink-0" />
              {openRefunds.length} demande{openRefunds.length > 1 ? 's' : ''} de remboursement à traiter — vous avez 48 h
            </button>
          )}

          {/* Retrait et mode d'encaissement */}
          <div className="rounded-xl border border-[#e4e6eb] bg-white p-3 sm:p-4">
            <h2 className="text-[13px] font-semibold text-[#2b2f33]">Retrait et encaissement</h2>

            {summary.mode === 'platform' ? (
              <div className="mt-2 space-y-3">
                <label className="block">
                  <span className="mb-1 block text-[11px] font-semibold text-[#65676b]">Numéro de retrait (mobile money)</span>
                  <div className="flex flex-wrap gap-2">
                    <input
                      value={destination.number}
                      onChange={(event) => setDestination((prev) => ({ ...prev, number: event.target.value }))}
                      placeholder="01 97 12 34 56"
                      inputMode="tel"
                      className="min-w-0 flex-1 rounded-xl border border-[#e4e6eb] px-3 py-2 text-sm outline-none focus:border-[#2e3236]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        run('destination', () =>
                          saveWalletDestinationAction({
                            number: destination.number,
                            operator: destination.operator,
                            holderName: destination.holder,
                          }),
                        )
                      }
                      disabled={busy === 'destination'}
                      className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#2e3236] px-3 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      Enregistrer
                    </button>
                  </div>
                </label>
                {data.destination && (
                  <p className="text-[11px] text-[#65676b]">
                    Numéro enregistré : <strong>{data.destination.number}</strong>
                    {data.destination.verified ? ' · vérifié' : ' · vérification à faire avant le premier retrait'}
                  </p>
                )}

                <div className="flex flex-wrap items-end gap-2">
                  <label className="min-w-0 flex-1">
                    <span className="mb-1 block text-[11px] font-semibold text-[#65676b]">Montant à retirer (FCFA)</span>
                    <input
                      value={payoutAmount}
                      onChange={(event) => setPayoutAmount(event.target.value)}
                      inputMode="numeric"
                      placeholder={String(summary.ledger?.available || 0)}
                      className="w-full rounded-xl border border-[#e4e6eb] px-3 py-2 text-sm outline-none focus:border-[#2e3236]"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => run('payout', () => requestPayoutAction(Number(payoutAmount) || 0))}
                    disabled={busy === 'payout' || !data.payoutsEnabled}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#2e3236] px-4 text-xs font-semibold text-white disabled:opacity-40"
                    title={data.payoutsEnabled ? undefined : PAYOUTS_DISABLED_NOTICE}
                  >
                    Demander un retrait
                  </button>
                </div>
                {!data.payoutsEnabled && (
                  <p className="text-[11px] leading-relaxed text-[#8a8f96]">{PAYOUTS_DISABLED_NOTICE}</p>
                )}

                {data.payouts.length > 0 && (
                  <ul className="divide-y divide-[#f0f1f2] text-[12px]">
                    {data.payouts.map((payout) => (
                      <li key={payout.id} className="flex items-center justify-between gap-2 py-1.5">
                        <span className="text-[#3c4043]">{formatCurrency(payout.amount)}</span>
                        <span className="text-[11px] text-[#65676b]">
                          {formatDate(payout.createdAt)} · {payout.status}
                          {payout.failureReason ? ` — ${payout.failureReason}` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <div className="mt-2 space-y-3">
                <p className="text-[12px] leading-relaxed text-[#65676b]">
                  Tant que l’encaissement est direct, PosMarket ne détient pas votre argent : il n’y a rien à retirer.
                  Vos ventes arrivent sur votre compte KKiaPay / FedaPay / FeexPay, sous 1 à 3 jours selon le moyen de paiement.
                </p>
                {data.isOwner ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        !window.confirm(
                          'Passer à l’encaissement PosMarket ? Les prochaines commandes payées en ligne arriveront sur le compte marchand PosMarket, puis seront versées sur votre mobile money (retenue de 48 h). Vos commandes déjà payées ne changent pas.',
                        )
                      ) {
                        return;
                      }
                      void run('mode', () => setWalletModeAction('platform'));
                    }}
                    disabled={busy === 'mode'}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[#e4e6eb] px-3 text-xs font-semibold text-[#3c4043] transition hover:bg-[#f5f5f5] disabled:opacity-50"
                  >
                    Activer l’encaissement par PosMarket
                  </button>
                ) : (
                  <p className="text-[11px] text-[#8a8f96]">Seul le propriétaire peut changer ce réglage.</p>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {tab === 'operations' && (
        <section className="mt-3 rounded-xl border border-[#e4e6eb] bg-white">
          {data.operations.length === 0 ? (
            <Empty text="Aucune opération pour le moment. Une vente, un remboursement ou un avoir apparaîtra ici." />
          ) : (
            <ul className="divide-y divide-[#f0f1f2]">
              {data.operations.map((operation) => (
                <li key={operation.id} className="flex items-start justify-between gap-3 px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="break-words text-[12.5px] font-semibold text-[#2b2f33]">{operation.label}</p>
                    <p className="text-[11px] text-[#8a8f96]">
                      {formatDate(operation.date)}
                      {operation.detail ? ` · ${operation.detail}` : ''}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 text-[12.5px] font-semibold tabular-nums ${
                      operation.tone === 'out' ? 'text-[#b45309]' : operation.tone === 'info' ? 'text-[#8a8f96]' : 'text-[#2b7a3f]'
                    }`}
                  >
                    {operation.tone === 'out' ? '−' : operation.tone === 'info' ? '' : '+'}
                    {formatCurrency(operation.amount)}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {data.ledger.length > 0 && (
            <div className="border-t border-[#e4e6eb] p-3">
              <h2 className="text-[12px] font-semibold text-[#2b2f33]">Écritures du grand livre</h2>
              <ul className="mt-2 divide-y divide-[#f0f1f2] text-[12px]">
                {data.ledger.map((entry) => (
                  <li key={entry.id} className="flex items-center justify-between gap-2 py-1.5">
                    <span className="min-w-0 break-words text-[#3c4043]">
                      {WALLET_KIND_LABELS[entry.kind] || entry.kind}
                      {entry.memo ? ` — ${entry.memo}` : ''}
                    </span>
                    <span className={`shrink-0 tabular-nums ${entry.side === 'DEBIT' ? 'text-[#b45309]' : 'text-[#2b7a3f]'}`}>
                      {entry.side === 'DEBIT' ? '−' : '+'}
                      {formatCurrency(entry.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {tab === 'refunds' && (
        <section className="mt-3 space-y-2">
          <p className="rounded-xl border border-[#e4e6eb] bg-[#f7f8f8] px-3 py-2 text-[11.5px] leading-relaxed text-[#3c4043]">
            Deux façons de rembourser : l’<strong>avoir</strong> (immédiat, à votre charge, utilisable par le client sur une
            prochaine commande) ou les <strong>espèces</strong> (vous rendez l’argent par mobile money et vous collez la
            référence — c’est la preuve). Sans réponse de votre part sous 48 h, PosMarket reprend le dossier.
          </p>

          {data.refunds.length === 0 ? (
            <div className="rounded-xl border border-[#e4e6eb] bg-white">
              <Empty text="Aucune demande de remboursement." />
            </div>
          ) : (
            <ul className="space-y-2">
              {data.refunds.map((refund) => {
                const status = refund.status as RefundStatus;
                const open = openRefundId === refund.id;
                return (
                  <li key={refund.id} className="rounded-xl border border-[#e4e6eb] bg-white p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold text-[#2b2f33]">
                          {refund.orderRef} · {formatCurrency(refund.amount)}
                        </p>
                        <p className="mt-0.5 break-words text-[11.5px] leading-relaxed text-[#5f6368]">{refund.reason}</p>
                        <p className="mt-1 text-[11px] text-[#8a8f96]">
                          {REFUND_CHANNEL_LABELS[refund.channel as 'CREDIT' | 'CASH'] || refund.channel} · demandé le{' '}
                          {formatDate(refund.createdAt)}
                        </p>
                        {refund.providerRef && (
                          <p className="mt-1 text-[11px] font-medium text-[#3c4043]">Référence : {refund.providerRef}</p>
                        )}
                        {refund.voucherCode && (
                          <p className="mt-1 text-[11px] font-medium text-[#3c4043]">Avoir émis : {refund.voucherCode}</p>
                        )}
                        {refund.sellerNote && (
                          <p className="mt-1 text-[11px] italic text-[#65676b]">« {refund.sellerNote} »</p>
                        )}
                      </div>
                      <span className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${statusTone[status] || 'bg-stone-100 text-stone-600 border-stone-200'}`}>
                        {REFUND_STATUS_LABELS[status] || refund.status}
                      </span>
                    </div>

                    {['REQUESTED', 'ACCEPTED', 'ESCALATED'].includes(refund.status) && (
                      <div className="mt-2 border-t border-[#f0f1f2] pt-2">
                        {!open ? (
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setOpenRefundId(refund.id);
                                setRefundNote('');
                                setRefundRef('');
                              }}
                              className="inline-flex h-8 items-center rounded-lg bg-[#2e3236] px-3 text-[11px] font-semibold text-white"
                            >
                              Traiter la demande
                            </button>
                            <a
                              href={`/orders?order=${refund.orderId}`}
                              className="inline-flex h-8 items-center rounded-lg border border-[#e4e6eb] px-3 text-[11px] font-semibold text-[#3c4043]"
                            >
                              Voir la commande
                            </a>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <input
                              value={refundNote}
                              onChange={(event) => setRefundNote(event.target.value)}
                              placeholder="Motif ou précision pour le client (obligatoire en cas de refus)"
                              className="w-full rounded-lg border border-[#e4e6eb] px-2.5 py-1.5 text-[12px] outline-none focus:border-[#2e3236]"
                            />
                            <input
                              value={refundRef}
                              onChange={(event) => setRefundRef(event.target.value)}
                              placeholder="Référence mobile money (si vous rendez les espèces)"
                              className="w-full rounded-lg border border-[#e4e6eb] px-2.5 py-1.5 text-[12px] outline-none focus:border-[#2e3236]"
                            />
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  run(`credit:${refund.id}`, () =>
                                    answerRefundAction({ refundId: refund.id, action: 'CREDIT', note: refundNote }),
                                  ).then(() => setOpenRefundId(null))
                                }
                                disabled={busy === `credit:${refund.id}`}
                                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#2e3236] px-3 text-[11px] font-semibold text-white disabled:opacity-50"
                              >
                                <Ticket size={12} /> Régler par avoir
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  run(`cash:${refund.id}`, () =>
                                    answerRefundAction({
                                      refundId: refund.id,
                                      action: 'CASH',
                                      note: refundNote,
                                      providerRef: refundRef,
                                    }),
                                  ).then(() => setOpenRefundId(null))
                                }
                                disabled={busy === `cash:${refund.id}`}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#e4e6eb] px-3 text-[11px] font-semibold text-[#3c4043] disabled:opacity-50"
                              >
                                <Banknote size={12} /> Espèces rendues
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  run(`refuse:${refund.id}`, () =>
                                    answerRefundAction({ refundId: refund.id, action: 'REFUSE', note: refundNote }),
                                  ).then(() => setOpenRefundId(null))
                                }
                                disabled={busy === `refuse:${refund.id}`}
                                className="inline-flex h-8 items-center rounded-lg border border-red-100 px-3 text-[11px] font-semibold text-red-600 disabled:opacity-50"
                              >
                                Refuser
                              </button>
                              <button
                                type="button"
                                onClick={() => setOpenRefundId(null)}
                                className="inline-flex h-8 items-center rounded-lg px-2 text-[11px] font-semibold text-[#8a8f96]"
                              >
                                Annuler
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {tab === 'vouchers' && (
        <section className="mt-3 space-y-2">
          <div className="rounded-xl border border-[#e4e6eb] bg-white p-3">
            <h2 className="text-[13px] font-semibold text-[#2b2f33]">Offrir un avoir à un client</h2>
            <p className="mt-0.5 text-[11px] leading-relaxed text-[#65676b]">
              L’avoir est à votre charge : il sera déduit de vos ventes quand le client l’utilisera. {VOUCHER_NOTICE}
            </p>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              <input
                value={voucherAmount}
                onChange={(event) => setVoucherAmount(event.target.value)}
                placeholder="Montant (FCFA)"
                inputMode="numeric"
                className="rounded-xl border border-[#e4e6eb] px-3 py-2 text-sm outline-none focus:border-[#2e3236]"
              />
              <input
                value={voucherPhone}
                onChange={(event) => setVoucherPhone(event.target.value)}
                placeholder="Téléphone du client"
                inputMode="tel"
                className="rounded-xl border border-[#e4e6eb] px-3 py-2 text-sm outline-none focus:border-[#2e3236]"
              />
              <input
                value={voucherReason}
                onChange={(event) => setVoucherReason(event.target.value)}
                placeholder="Motif (facultatif)"
                className="rounded-xl border border-[#e4e6eb] px-3 py-2 text-sm outline-none focus:border-[#2e3236]"
              />
            </div>
            <button
              type="button"
              onClick={async () => {
                setBusy('voucher');
                setFeedback(null);
                const result = await issueStoreVoucherAction({
                  amount: Number(voucherAmount) || 0,
                  phone: voucherPhone,
                  reason: voucherReason,
                });
                setBusy(null);
                if (result.success && result.code) {
                  setLastVoucherCode(result.code);
                  setVoucherAmount('');
                  setVoucherPhone('');
                  setVoucherReason('');
                  setFeedback({ tone: 'ok', text: `Avoir créé : ${result.code}` });
                  await refresh();
                } else {
                  setFeedback({ tone: 'error', text: result.error || 'Création impossible.' });
                }
              }}
              disabled={busy === 'voucher'}
              className="mt-2 inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#2e3236] px-3 text-xs font-semibold text-white disabled:opacity-50"
            >
              {busy === 'voucher' ? <Loader2 size={13} className="animate-spin" /> : <Ticket size={13} />}
              Créer l’avoir
            </button>
            {lastVoucherCode && (
              <button
                type="button"
                onClick={() => navigator.clipboard?.writeText(lastVoucherCode).catch(() => {})}
                className="ml-2 mt-2 inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#e4e6eb] px-3 text-xs font-semibold text-[#3c4043]"
              >
                <Copy size={13} /> {lastVoucherCode}
              </button>
            )}
          </div>

          {data.vouchers.length === 0 ? (
            <div className="rounded-xl border border-[#e4e6eb] bg-white">
              <Empty text="Aucun avoir émis pour l’instant." />
            </div>
          ) : (
            <ul className="divide-y divide-[#f0f1f2] overflow-hidden rounded-xl border border-[#e4e6eb] bg-white">
              {data.vouchers.map((voucher) => (
                <li key={voucher.id} className="flex items-start justify-between gap-3 px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-semibold text-[#2b2f33]">{voucher.code}</p>
                    <p className="text-[11px] text-[#8a8f96]">
                      {formatCurrency(voucher.remaining)} restants sur {formatCurrency(voucher.amount)}
                      {voucher.expiresAt ? ` · expire le ${formatDate(voucher.expiresAt)}` : ''}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-md bg-[#f2f2f2] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#5f6368]">
                    {VOUCHER_STATUS_LABELS[voucher.status as keyof typeof VOUCHER_STATUS_LABELS] || voucher.status}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <p className="mt-4 text-[11px] leading-relaxed text-[#8a8f96]">
        Les frais de livraison sont affichés à part : ce ne sont pas des ventes. Un avoir n’est pas de la monnaie : il ne se
        retire jamais en espèces. {openRefunds.length > 0 ? REFUND_STATUS_BUYER_LABELS.REQUESTED : ''}
      </p>
    </div>
  );
}

function Card({
  icon,
  label,
  value,
  hint,
  tone = 'normal',
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  hint?: string;
  tone?: 'normal' | 'warn';
}) {
  return (
    <article
      className={`min-w-0 rounded-xl border bg-white p-3 ${
        tone === 'warn' ? 'border-amber-200' : 'border-[#e4e6eb]'
      }`}
    >
      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#8a8f96]">
        <span className="text-[#5f6368]">{icon}</span>
        <span className="truncate">{label}</span>
      </div>
      <p className="mt-1.5 break-words text-lg font-semibold tabular-nums text-[#2b2f33]">{value}</p>
      {hint && <p className="mt-0.5 text-[11px] leading-snug text-[#8a8f96]">{hint}</p>}
    </article>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="px-3 py-6 text-center text-[12px] text-[#8a8f96]">{text}</p>;
}
