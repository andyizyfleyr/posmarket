'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CalendarClock, ChevronDown, Flag, ShieldCheck, Star, Store, Wallet, X } from 'lucide-react';
import { transitionServiceRequestAction, reportServiceDisputeAction, acceptProposedDateAction } from '@/app/actions/services';
import { createServiceReviewAction } from '@/app/actions/service-reviews';
import type { ServiceRequestStatus } from '@/lib/services/domain';
import RequestHistory from './RequestHistory';
import { startServicePaymentAction, refreshServicePaymentAction } from '@/app/actions/service-payments';

export type ClientRequest = {
  payment_status: 'creating' | 'pending' | 'paid' | 'failed' | 'cancelled' | null;
  id: string;
  store_name: string;
  requested_at: string | null;
  proposed_at: string | null;
  cancellation_reason: string | null;
  my_rating: number | null;
  my_comment: string | null;
  note: string;
  status: ServiceRequestStatus;
  snapshot: {
    name?: string;
    priceType?: string;
    priceXof?: number | null;
    depositPct?: number | null;
    durationMinutes?: number;
    cancellationPolicy?: string;
    included?: string;
    excluded?: string;
  };
  created_at: string;
};

const labels: Record<ServiceRequestStatus, string> = {
  pending: 'À confirmer',
  confirmed: 'Confirmée',
  declined: 'Refusée',
  cancelled_by_client: 'Annulée par vous',
  cancelled_by_provider: 'Annulée par le prestataire',
  completed: 'Terminée',
  disputed: 'Problème signalé',
};

const tones: Record<ServiceRequestStatus, string> = {
  pending: 'border-amber-200 bg-amber-50 text-amber-700',
  confirmed: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  declined: 'border-red-200 bg-red-50 text-red-700',
  cancelled_by_client: 'border-stone-200 bg-stone-50 text-stone-500',
  cancelled_by_provider: 'border-stone-200 bg-stone-50 text-stone-500',
  completed: 'border-sky-200 bg-sky-50 text-sky-700',
  disputed: 'border-red-200 bg-red-50 text-red-700',
};

const paymentLabels: Record<NonNullable<ClientRequest['payment_status']>, string> = {
  creating: 'Initialisation à vérifier avec le support',
  pending: 'En attente de vérification',
  paid: 'Vérifié',
  failed: 'Refusé par FedaPay, nouvel essai possible',
  cancelled: 'Annulé avec la demande',
};

const dateLabel = (value: string | null) =>
  value ? new Date(value).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) : 'Date à convenir';

const priceLabel = (request: ClientRequest) => {
  if (request.snapshot.priceType === 'quote') return 'Sur devis';
  const amount = `${(request.snapshot.priceXof ?? 0).toLocaleString('fr-FR')} FCFA`;
  return request.snapshot.priceType === 'from' ? `dès ${amount}` : amount;
};

export default function MyServiceRequests({
  requests,
  paymentsEnabled,
}: {
  requests: ClientRequest[];
  paymentsEnabled: boolean;
}) {
  const router = useRouter();
  const [message, setMessage] = useState('');
  const [report, setReport] = useState<ClientRequest | null>(null);
  const [reason, setReason] = useState('');
  const [cancelTarget, setCancelTarget] = useState<ClientRequest | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [reviewTarget, setReviewTarget] = useState<ClientRequest | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [pending, startTransition] = useTransition();

  function perform(action: () => Promise<{ success: boolean; error?: string }>) {
    setMessage('');
    startTransition(async () => {
      const result = await action();
      setMessage(result.success ? 'Votre demande a été mise à jour.' : result.error || 'Une erreur est survenue.');
      if (result.success) {
        setReport(null);
        setReason('');
        setCancelTarget(null);
        setCancelReason('');
        setReviewTarget(null);
        setReviewComment('');
        router.refresh();
      }
    });
  }

  function pay(id: string) {
    setMessage('');
    startTransition(async () => {
      const result = await startServicePaymentAction(id);
      if (result.success && result.url) window.location.assign(result.url);
      else {
        setMessage(result.error || 'Paiement indisponible.');
        router.refresh();
      }
    });
  }

  function refreshPayment(id: string) {
    setMessage('');
    startTransition(async () => {
      const result = await refreshServicePaymentAction(id);
      setMessage(
        result.success
          ? result.status === 'paid'
            ? 'Paiement vérifié auprès de FedaPay.'
            : 'Paiement en attente de confirmation.'
          : result.error || 'Vérification impossible.',
      );
      router.refresh();
    });
  }

  if (requests.length === 0) {
    return (
      <div className="mt-4 rounded-xl border border-dashed border-stone-300 bg-white p-8 text-center">
        <CalendarClock className="mx-auto text-stone-300" size={28} strokeWidth={1.5} />
        <p className="mt-2 text-sm font-semibold text-stone-700">Aucune demande pour le moment</p>
        <p className="mt-1 text-xs text-stone-500">Vos demandes de prestation et leurs rendez-vous apparaîtront ici.</p>
      </div>
    );
  }

  return (
    <div className="mt-4 space-y-3">
      {message && (
        <p role="status" className="rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-xs font-semibold text-stone-700">
          {message}
        </p>
      )}

      {requests.map((request) => {
        const showPayment =
          request.payment_status ||
          (paymentsEnabled &&
            request.status === 'confirmed' &&
            request.snapshot.priceType === 'fixed' &&
            (request.snapshot.priceXof || 0) > 0);
        return (
          <article key={request.id} className="overflow-hidden rounded-xl border border-stone-200 bg-white">
            <div className="p-3 sm:p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="break-words text-sm font-bold leading-snug text-stone-900 sm:text-base">
                    {request.snapshot.name || 'Prestation'}
                  </h2>
                  <p className="mt-0.5 flex items-center gap-1 break-words text-xs font-semibold text-stone-500">
                    <Store size={12} /> {request.store_name}
                  </p>
                </div>
                <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${tones[request.status]}`}>
                  {labels[request.status]}
                </span>
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] font-semibold text-stone-500">
                <span className="inline-flex items-center gap-1">
                  <CalendarClock size={12} /> {dateLabel(request.requested_at)}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Wallet size={12} /> {priceLabel(request)}
                </span>
                {request.payment_status === 'paid' && (
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">Payé</span>
                )}
              </div>

              {request.proposed_at && request.status === 'pending' && (
                <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5">
                  <p className="text-[11px] font-bold text-amber-800">
                    Le prestataire propose{' '}
                    {new Date(request.proposed_at).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })}
                  </p>
                  <p className="mt-0.5 text-[11px] text-amber-700">
                    Acceptez cette date, ou annulez la demande si elle ne vous convient pas.
                  </p>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => perform(() => acceptProposedDateAction(request.id))}
                    className="mt-2 rounded-lg bg-orange-600 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50"
                  >
                    Accepter cette date
                  </button>
                </div>
              )}

              {request.cancellation_reason && (
                <p className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-stone-50 p-2 text-[11px] text-stone-600">
                  <span className="font-bold">Motif d’annulation :</span> {request.cancellation_reason}
                </p>
              )}

              {request.note && (
                <p className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-stone-50 p-2 text-xs text-stone-600">
                  {request.note}
                </p>
              )}

              <details className="group mt-2 rounded-lg border border-stone-200">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-2.5 py-2 text-[11px] font-bold text-stone-600">
                  Conditions enregistrées à la demande
                  <ChevronDown size={13} className="transition-transform group-open:rotate-180" />
                </summary>
                <div className="space-y-1.5 border-t border-stone-100 px-2.5 py-2 text-xs text-stone-600">
                  <p className="whitespace-pre-wrap break-words">
                    <span className="font-semibold text-stone-800">Inclus :</span> {request.snapshot.included}
                  </p>
                  {request.snapshot.excluded && (
                    <p className="whitespace-pre-wrap break-words">
                      <span className="font-semibold text-stone-800">Non inclus :</span> {request.snapshot.excluded}
                    </p>
                  )}
                  <p className="whitespace-pre-wrap break-words">
                    <span className="font-semibold text-stone-800">Annulation :</span>{' '}
                    {request.snapshot.cancellationPolicy}
                  </p>
                </div>
              </details>

              {showPayment && (
                <div className="mt-2 rounded-lg border border-stone-200 bg-stone-50 p-2.5">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold text-stone-700">
                    <ShieldCheck size={13} className="text-orange-500" /> Paiement FedaPay :{' '}
                    {request.payment_status ? paymentLabels[request.payment_status] : 'non effectué'}
                  </p>
                  <p className="mt-1 text-[11px] text-stone-500">
                    {request.snapshot.depositPct && request.snapshot.priceXof
                      ? `Acompte de ${request.snapshot.depositPct} % (${Math.ceil(
                          (request.snapshot.priceXof * request.snapshot.depositPct) / 100,
                        ).toLocaleString('fr-FR')} FCFA) ; le solde se règle directement au prestataire.`
                      : 'Paiement directement à la boutique, sans séquestre ni remboursement automatique.'}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {paymentsEnabled &&
                      request.status === 'confirmed' &&
                      request.payment_status !== 'paid' &&
                      request.payment_status !== 'creating' && (
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => pay(request.id)}
                          className="rounded-lg bg-orange-600 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50"
                        >
                          Payer avec FedaPay
                        </button>
                      )}
                    {request.payment_status === 'paid' && (
                      <a
                        href={`/api/services/${request.id}/recu`}
                        className="rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-[11px] font-bold text-emerald-800"
                      >
                        Télécharger le reçu (PDF)
                      </a>
                    )}
                    {(request.payment_status === 'pending' || request.payment_status === 'cancelled') && (
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => refreshPayment(request.id)}
                        className="rounded-lg border border-stone-300 px-3 py-1.5 text-[11px] font-bold text-stone-700 disabled:opacity-50"
                      >
                        Vérifier le paiement
                      </button>
                    )}
                  </div>
                </div>
              )}

              {request.my_rating ? (
                <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] font-semibold text-amber-800">
                  Votre avis : {'★'.repeat(request.my_rating)}
                  {request.my_comment ? ` — ${request.my_comment}` : ''}
                </p>
              ) : request.status === 'completed' ? (
                <div className="mt-2 rounded-lg border border-stone-200 bg-stone-50 p-2.5">
                  <p className="text-[11px] font-bold text-stone-700">Comment s’est passée cette prestation ?</p>
                  <div className="mt-1.5 flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((value) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setReviewRating(value)}
                        aria-label={`${value} étoile${value > 1 ? 's' : ''}`}
                        aria-pressed={reviewRating === value}
                        className={value <= reviewRating ? 'text-amber-500' : 'text-stone-300'}
                      >
                        <Star size={18} fill="currentColor" strokeWidth={0} />
                      </button>
                    ))}
                    <span className="ml-1 text-[11px] font-semibold text-stone-500">{reviewRating}/5</span>
                  </div>
                  <textarea
                    maxLength={2000}
                    value={reviewTarget?.id === request.id ? reviewComment : ''}
                    onFocus={() => setReviewTarget(request)}
                    onChange={(event) => {
                      setReviewTarget(request);
                      setReviewComment(event.target.value);
                    }}
                    placeholder="Un mot sur la prestation (facultatif)"
                    className="mt-1.5 w-full rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs font-normal focus:border-orange-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() =>
                      perform(() =>
                        createServiceReviewAction(request.id, {
                          rating: reviewRating,
                          comment: reviewTarget?.id === request.id ? reviewComment : '',
                        }),
                      )
                    }
                    className="mt-2 rounded-lg bg-orange-600 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50"
                  >
                    Publier mon avis
                  </button>
                </div>
              ) : null}

              <RequestHistory requestId={request.id} />
            </div>

            <div className="flex flex-wrap gap-2 border-t border-stone-100 px-3 py-2.5 sm:px-4">
              {(request.status === 'pending' || request.status === 'confirmed') && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    setCancelReason('');
                    setCancelTarget(request);
                  }}
                  className="rounded-lg border border-stone-300 px-3 py-1.5 text-[11px] font-bold text-stone-700 disabled:opacity-50"
                >
                  Annuler la demande
                </button>
              )}
              {(request.status === 'confirmed' || request.status === 'completed') && (
                <button
                  type="button"
                  onClick={() => {
                    setReport(request);
                    setReason('');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-1.5 text-[11px] font-bold text-red-700"
                >
                  <Flag size={12} /> Signaler un problème
                </button>
              )}
            </div>
          </article>
        );
      })}

      {cancelTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-stone-900/50 sm:items-center sm:p-4"
          onClick={() => !pending && setCancelTarget(null)}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              perform(() =>
                transitionServiceRequestAction(cancelTarget.id, cancelTarget.status, 'cancelled_by_client', cancelReason),
              );
            }}
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-lg rounded-t-2xl bg-white sm:rounded-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-stone-100 px-4 py-3">
              <div>
                <h2 className="text-base font-bold text-stone-900">Annuler la demande</h2>
                <p className="mt-0.5 text-xs text-stone-500">
                  Le motif est transmis au prestataire. Un paiement éventuel n’est pas remboursé automatiquement.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                disabled={pending}
                className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100"
                aria-label="Fermer"
              >
                <X size={18} />
              </button>
            </div>
            <label className="block px-4 py-3 text-xs font-semibold text-stone-700">
              Motif de l’annulation
              <textarea
                required
                minLength={5}
                maxLength={2000}
                value={cancelReason}
                onChange={(event) => setCancelReason(event.target.value)}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm font-normal focus:border-orange-500 focus:outline-none"
              />
            </label>
            <div className="flex gap-2 border-t border-stone-100 px-4 py-3">
              <button
                disabled={pending}
                className="flex-1 rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
              >
                Annuler la demande
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => setCancelTarget(null)}
                className="rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-semibold text-stone-700"
              >
                Fermer
              </button>
            </div>
          </form>
        </div>
      )}

      {report && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-stone-900/50 sm:items-center sm:p-4"
          onClick={() => !pending && setReport(null)}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              perform(() => reportServiceDisputeAction(report.id, report.status, reason));
            }}
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-lg rounded-t-2xl bg-white sm:rounded-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-stone-100 px-4 py-3">
              <div>
                <h2 className="text-base font-bold text-stone-900">Signaler un problème</h2>
                <p className="mt-0.5 text-xs text-stone-500">
                  Expliquez ce qui s’est passé. Ce signalement ne déclenche pas de remboursement automatique.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReport(null)}
                className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100"
                aria-label="Fermer"
              >
                <X size={18} />
              </button>
            </div>
            <label className="block px-4 py-3 text-xs font-semibold text-stone-700">
              Motif
              <textarea
                required
                minLength={10}
                maxLength={2000}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm font-normal focus:border-orange-500 focus:outline-none"
              />
            </label>
            <div className="flex gap-2 border-t border-stone-100 px-4 py-3">
              <button
                disabled={pending}
                className="flex-1 rounded-xl bg-red-700 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
              >
                Envoyer le signalement
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => setReport(null)}
                className="rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-semibold text-stone-700"
              >
                Fermer
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
