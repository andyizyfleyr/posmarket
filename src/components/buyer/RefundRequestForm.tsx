'use client';

import { useState } from 'react';
import { Banknote, Check, Loader2, Ticket } from 'lucide-react';
import { requestRefundAction } from '@/app/actions/wallet';
import { formatCurrency } from '@/utils';

/**
 * Demande de remboursement depuis la page de suivi publique.
 *
 * Aucun compte n'est nécessaire : le jeton de l'URL est la preuve que le client
 * a bien cette commande sous les yeux, et il ne donne accès à rien d'autre.
 *
 * Le choix est volontairement binaire : **avoir immédiat** (réglé en quelques
 * secondes, c'est PosMarket ou le vendeur qui l'émet) ou **espèces** (le
 * vendeur rend l'argent, avec une référence d'opération comme preuve).
 */
export function RefundRequestForm({
  token,
  amount,
  label = 'Un problème avec cette commande ?',
}: {
  token: string;
  amount: number;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [channel, setChannel] = useState<'CREDIT' | 'CASH'>('CREDIT');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  if (feedback?.tone === 'ok') {
    return (
      <div className="mt-3 rounded-2xl border border-emerald-100 bg-emerald-50 p-3.5">
        <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-emerald-900">
          <Check size={14} /> Demande envoyée
        </p>
        <p className="mt-1 text-[11.5px] leading-relaxed text-emerald-800">{feedback.text}</p>
      </div>
    );
  }

  if (!open) {
    return (
      <div className="mt-3 rounded-2xl border border-line-soft bg-white p-3.5">
        <p className="text-[12.5px] font-semibold text-ink">{label}</p>
        <p className="mt-0.5 text-[11.5px] leading-relaxed text-market-muted">
          Article non conforme, colis incomplet, retard : vous pouvez demander un remboursement de{' '}
          {formatCurrency(amount)}.
        </p>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="mt-2 inline-flex h-9 items-center rounded-xl border border-line-soft px-3 text-[12px] font-semibold text-ink transition hover:bg-[#f5f5f5]"
        >
          Demander un remboursement
        </button>
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-2xl border border-line-soft bg-white p-3.5">
      <p className="text-[12.5px] font-semibold text-ink">Comment souhaitez-vous être remboursé ?</p>

      <div className="mt-2 grid gap-2">
        <button
          type="button"
          onClick={() => setChannel('CREDIT')}
          aria-pressed={channel === 'CREDIT'}
          className={`flex items-start gap-2 rounded-xl border-2 p-2.5 text-left transition ${
            channel === 'CREDIT' ? 'border-[#2e3236] bg-[#f7f8f8]' : 'border-line-soft hover:border-[#cfd3d6]'
          }`}
        >
          <Ticket size={15} className="mt-0.5 shrink-0 text-[#2e3236]" />
          <span className="min-w-0">
            <span className="block text-[12px] font-semibold text-ink">
              Avoir de {formatCurrency(amount)}
            </span>
            <span className="mt-0.5 block text-[11px] leading-relaxed text-market-muted">
              Utilisable tout de suite sur une prochaine commande, valable 90 jours. Aucune attente.
            </span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => setChannel('CASH')}
          aria-pressed={channel === 'CASH'}
          className={`flex items-start gap-2 rounded-xl border-2 p-2.5 text-left transition ${
            channel === 'CASH' ? 'border-[#2e3236] bg-[#f7f8f8]' : 'border-line-soft hover:border-[#cfd3d6]'
          }`}
        >
          <Banknote size={15} className="mt-0.5 shrink-0 text-[#2e3236]" />
          <span className="min-w-0">
            <span className="block text-[12px] font-semibold text-ink">Remboursement en espèces</span>
            <span className="mt-0.5 block text-[11px] leading-relaxed text-market-muted">
              La boutique vous répond sous 48 h. Passé ce délai, PosMarket reprend le dossier.
            </span>
          </span>
        </button>
      </div>

      <label className="mt-2 block">
        <span className="mb-1 block text-[11px] font-semibold text-market-muted">Que s’est-il passé ?</span>
        <textarea
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          rows={3}
          maxLength={500}
          placeholder="Ex. le sac reçu n’est pas la couleur commandée"
          className="w-full resize-none rounded-xl border border-line-soft px-2.5 py-2 text-[12px] leading-relaxed text-ink outline-none focus:border-[#2e3236]"
        />
      </label>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy || reason.trim().length < 5}
          onClick={async () => {
            setBusy(true);
            const result = await requestRefundAction({ token, channel, reason });
            setBusy(false);
            if (result.success) {
              setFeedback({ tone: 'ok', text: result.message || 'Votre demande a été transmise.' });
            } else {
              setFeedback({ tone: 'error', text: result.error || 'Envoi impossible.' });
            }
          }}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#2e3236] px-3 text-[12px] font-semibold text-white disabled:opacity-40"
        >
          {busy ? <Loader2 size={13} className="animate-spin" /> : null}
          Envoyer la demande
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="inline-flex h-9 items-center rounded-xl px-2 text-[12px] font-semibold text-market-muted"
        >
          Annuler
        </button>
      </div>

      {feedback?.tone === 'error' && (
        <p className="mt-2 rounded-lg bg-red-50 px-2.5 py-1.5 text-[11.5px] font-medium text-red-700">{feedback.text}</p>
      )}
    </div>
  );
}
