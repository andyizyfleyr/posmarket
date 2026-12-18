'use client';
import { useState, useTransition } from 'react';
import { getServiceRequestHistoryAction } from '@/app/actions/services';

type Event = { from_status: string | null; to_status: string; reason: string | null; created_at: string; actor: string };
const labels: Record<string, string> = { pending: 'Demande envoyée', confirmed: 'Confirmée', declined: 'Refusée', cancelled_by_client: 'Annulée par le client', cancelled_by_provider: 'Annulée par le prestataire', completed: 'Terminée', disputed: 'Problème signalé' };
export default function RequestHistory({ requestId }: { requestId: string }) {
  const [events,setEvents]=useState<Event[] | null>(null);
  const [error,setError]=useState('');
  const [resolution,setResolution]=useState<{decision: string; created_at: string} | null>(null);
  const [pending,startTransition]=useTransition();
  function load() {
    if (events) { setEvents(null); return; }
    setError(''); startTransition(async () => { const result=await getServiceRequestHistoryAction(requestId); if (result.success) { setEvents((result.events || []) as unknown as Event[]); setResolution(result.resolution as {decision: string; created_at: string} | null); } else setError(result.error || 'Historique indisponible.'); });
  }
  return <div className="text-xs"><button type="button" onClick={load} disabled={pending} className="font-semibold text-stone-700 underline">{pending ? 'Chargement…' : events ? 'Masquer l’historique' : 'Voir l’historique'}</button>{error && <p role="alert" className="mt-1 text-red-700">{error}</p>}{events && <ol className="mt-2 space-y-2 border-l-2 border-stone-200 pl-3">{events.map((event,index) => <li key={`${event.created_at}-${index}`}><p className="text-stone-700">{labels[event.to_status] || event.to_status} · {event.actor} · {new Date(event.created_at).toLocaleString('fr-FR')}</p>{event.reason && <p className="mt-1 whitespace-pre-wrap break-words text-stone-600">Motif : {event.reason}</p>}</li>)}</ol>}{events && resolution && <p className="mt-2 whitespace-pre-wrap break-words text-stone-700"><strong>Réponse de l’administration :</strong> {resolution.decision}</p>}</div>;
}
