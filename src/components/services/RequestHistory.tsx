'use client';

import { useState, useTransition } from 'react';
import { History } from 'lucide-react';
import { getServiceRequestHistoryAction } from '@/app/actions/services';

type Event = { from_status: string | null; to_status: string; reason: string | null; kind?: string | null; created_at: string; actor: string };

/** Un événement se lit selon sa nature, pas seulement selon le statut atteint. */
function eventLabel(event: Event): string {
  if (event.kind === 'proposal') return 'Nouvelle date proposée';
  if (event.kind === 'proposal_accepted') return 'Date proposée acceptée';
  if (event.kind === 'cancel') return labels[event.to_status] || 'Annulation';
  return labels[event.to_status] || event.to_status;
}

const labels: Record<string, string> = {
  pending: 'Demande envoyée',
  confirmed: 'Confirmée',
  declined: 'Refusée',
  cancelled_by_client: 'Annulée par le client',
  cancelled_by_provider: 'Annulée par le prestataire',
  completed: 'Terminée',
  disputed: 'Problème signalé',
};

export default function RequestHistory({ requestId }: { requestId: string }) {
  const [events, setEvents] = useState<Event[] | null>(null);
  const [error, setError] = useState('');
  const [resolution, setResolution] = useState<{ decision: string; created_at: string } | null>(null);
  const [pending, startTransition] = useTransition();

  function load() {
    if (events) {
      setEvents(null);
      return;
    }
    setError('');
    startTransition(async () => {
      const result = await getServiceRequestHistoryAction(requestId);
      if (result.success) {
        setEvents((result.events || []) as unknown as Event[]);
        setResolution(result.resolution as { decision: string; created_at: string } | null);
      } else setError(result.error || 'Historique indisponible.');
    });
  }

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={load}
        disabled={pending}
        className="inline-flex items-center gap-1.5 rounded-lg px-1 py-1 text-[11px] font-bold text-stone-500 transition-colors hover:text-orange-700 disabled:opacity-50"
      >
        <History size={12} />
        {pending ? 'Chargement…' : events ? 'Masquer l’historique' : 'Voir l’historique'}
      </button>
      {error && (
        <p role="alert" className="mt-1 text-[11px] font-semibold text-red-700">
          {error}
        </p>
      )}
      {events && (
        <ol className="mt-2 space-y-2 border-l-2 border-stone-200 pl-3">
          {events.map((event, index) => (
            <li key={`${event.created_at}-${index}`}>
              <p className="break-words text-[11px] font-semibold text-stone-700">
                {eventLabel(event)}
              </p>
              <p className="break-words text-[11px] text-stone-500">
                {event.actor} · {new Date(event.created_at).toLocaleString('fr-FR')}
              </p>
              {event.reason && (
                <p className="mt-0.5 whitespace-pre-wrap break-words text-[11px] text-stone-600">
                  Motif : {event.reason}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
      {events && resolution && (
        <p className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-stone-50 p-2 text-[11px] text-stone-700">
          <span className="font-bold">Réponse de l’administration :</span> {resolution.decision}
        </p>
      )}
    </div>
  );
}
