'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { createServiceOfferingAction, updateServiceOfferingAction, setServiceOfferingActiveAction, transitionServiceRequestAction, reportServiceDisputeAction } from '@/app/actions/services';
import type { ServiceOffering, ServiceRequestStatus } from '@/lib/services/domain';
import RequestHistory from './RequestHistory';

export type ManagedOffering = { id: string; name: string; description: string; included: string; excluded: string; duration_minutes: number; booking_mode: 'request' | 'quote'; venue: 'provider' | 'customer' | 'remote' | 'agreed'; price_type: 'fixed' | 'from' | 'quote'; price_xof: number | null; cancellation_policy: string; active: boolean };
export type Appointment = { id: string; requested_at: string; customer_name: string | null; snapshot: { name?: string; durationMinutes?: number } };
export type ManagedRequest = { payment_status: 'creating' | 'pending' | 'paid' | 'failed' | 'cancelled' | null; id: string; customer_name: string | null; requested_at: string | null; note: string; status: ServiceRequestStatus; snapshot: { name?: string; priceXof?: number | null; priceType?: string }; created_at: string };
const empty: ServiceOffering = { name: '', description: '', included: '', excluded: '', durationMinutes: 60, bookingMode: 'request', venue: 'provider', priceType: 'fixed', priceXof: 0, cancellationPolicy: '', active: true };
const labels: Record<ServiceRequestStatus, string> = { pending: 'À confirmer', confirmed: 'Confirmée', declined: 'Refusée', cancelled_by_client: 'Annulée par le client', cancelled_by_provider: 'Annulée par le prestataire', completed: 'Terminée', disputed: 'Litige signalé' };
const control = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:outline-orange-500';
const button = 'rounded-lg bg-stone-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50';

export default function ServicesManager({ storeId, offerings, requests, offeringsError, requestsError, agenda, agendaError, agendaHasMore }: { storeId: string; offerings: ManagedOffering[]; requests: ManagedRequest[]; offeringsError?: string; requestsError?: string; agenda: Appointment[]; agendaError?: string; agendaHasMore: boolean }) {
  const router = useRouter();
  const [form, setForm] = useState<ServiceOffering>(empty);
  const [editing, setEditing] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [message, setMessage] = useState('');
  const [disputeId, setDisputeId] = useState<string | null>(null);
  const [disputeReason, setDisputeReason] = useState('');
  const [pending, startTransition] = useTransition();
  const field = <K extends keyof ServiceOffering>(key: K, value: ServiceOffering[K]) => setForm(prev => ({ ...prev, [key]: value }));
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setMessage('');
    startTransition(async () => {
      const result = editing ? await updateServiceOfferingAction(storeId, editing, form) : await createServiceOfferingAction(storeId, form);
      if (!result.success) { setMessage(result.error || 'Une erreur est survenue.'); return; }
      setMessage('Prestation enregistrée.'); setShowForm(false); setEditing(null); setForm(empty); router.refresh();
    });
  }
  function run(action: () => Promise<{ success: boolean; error?: string }>) {
    setMessage(''); startTransition(async () => { const result = await action(); setMessage(result.success ? 'Modification enregistrée.' : result.error || 'Une erreur est survenue.'); if (result.success) router.refresh(); });
  }
  function edit(o: ManagedOffering) {
    setForm({ name: o.name, description: o.description, included: o.included, excluded: o.excluded, durationMinutes: o.duration_minutes, bookingMode: o.booking_mode, venue: o.venue, priceType: o.price_type, priceXof: o.price_xof, cancellationPolicy: o.cancellation_policy, active: o.active });
    setEditing(o.id); setShowForm(true); setMessage('');
  }
  return <div className="flex-grow overflow-y-auto bg-stone-50 p-3 sm:p-6"><main className="mx-auto max-w-5xl space-y-4 pb-20">
    <header><h1 className="text-xl font-bold text-stone-900">Prestations et demandes</h1><p className="mt-1 text-sm text-stone-600">Les demandes sont confirmées manuellement. Aucun paiement ni créneau automatique n’est proposé ici.</p></header>
    {message && <p role="status" className="rounded-lg bg-stone-100 p-3 text-sm text-stone-800">{message}</p>}
    <section className="rounded-xl border border-stone-200 bg-white p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">Prestations</h2><button type="button" className={button} onClick={() => { setEditing(null); setForm(empty); setShowForm(!showForm); }}>Ajouter une prestation</button></div>
      {showForm && <form onSubmit={submit} className="mt-4 grid gap-3 border-t border-stone-100 pt-4 sm:grid-cols-2">
        <label className="text-xs font-semibold">Nom<input className={control} required maxLength={120} value={form.name} onChange={e => field('name', e.target.value)} /></label>
        <label className="text-xs font-semibold">Durée (minutes)<input className={control} type="number" required min={5} max={1440} value={form.durationMinutes} onChange={e => field('durationMinutes', Number(e.target.value))} /></label>
        <label className="text-xs font-semibold sm:col-span-2">Description<textarea className={control} required maxLength={4000} value={form.description} onChange={e => field('description', e.target.value)} /></label>
        <label className="text-xs font-semibold">Inclus<textarea className={control} required maxLength={4000} value={form.included} onChange={e => field('included', e.target.value)} /></label>
        <label className="text-xs font-semibold">Non inclus<textarea className={control} maxLength={4000} value={form.excluded} onChange={e => field('excluded', e.target.value)} /></label>
        <label className="text-xs font-semibold">Lieu<select className={control} value={form.venue} onChange={e => field('venue', e.target.value as ServiceOffering['venue'])}><option value="provider">Chez le prestataire</option><option value="customer">Chez le client</option><option value="remote">À distance</option><option value="agreed">À convenir</option></select></label>
        <label className="text-xs font-semibold">Tarif<select className={control} value={form.priceType} onChange={e => { const priceType = e.target.value as ServiceOffering['priceType']; setForm(prev => ({ ...prev, priceType, bookingMode: priceType === 'quote' ? 'quote' : 'request', priceXof: priceType === 'quote' ? null : 0 })); }}><option value="fixed">Prix fixe</option><option value="from">À partir de</option><option value="quote">Sur devis</option></select></label>
        {form.priceType !== 'quote' && <label className="text-xs font-semibold">Prix (FCFA)<input className={control} type="number" min={0} max={100000000} step={1} required value={form.priceXof ?? ''} onChange={e => field('priceXof', e.target.value === '' ? null : Number(e.target.value))} /></label>}
        <label className="text-xs font-semibold sm:col-span-2">Conditions d’annulation<textarea className={control} required maxLength={4000} value={form.cancellationPolicy} onChange={e => field('cancellationPolicy', e.target.value)} /></label>
        <div className="flex gap-2 sm:col-span-2"><button className={button} disabled={pending}>Enregistrer</button><button type="button" className="rounded-lg border border-stone-300 px-3 py-2 text-xs" onClick={() => setShowForm(false)}>Annuler</button></div>
      </form>}
      {offeringsError ? <p role="alert" className="mt-3 text-sm text-red-700">{offeringsError}</p> : offerings.length === 0 ? <p className="mt-3 text-sm text-stone-500">Aucune prestation pour le moment.</p> : <ul className="mt-3 divide-y divide-stone-100">{offerings.map(o => <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-3"><div><p className="break-words text-sm font-semibold">{o.name}</p><p className="text-xs text-stone-500">{o.duration_minutes} min · {o.price_type === 'quote' ? 'Sur devis' : `${o.price_type === 'from' ? 'À partir de ' : ''}${(o.price_xof ?? 0).toLocaleString('fr-FR')} FCFA`} · {o.active ? 'Active' : 'En pause'}</p></div><div className="flex gap-2"><button type="button" className="text-xs font-semibold text-stone-700" onClick={() => edit(o)}>Modifier</button><button type="button" disabled={pending} className="text-xs font-semibold text-stone-700" onClick={() => run(() => setServiceOfferingActiveAction(storeId,o.id,!o.active))}>{o.active ? 'Mettre en pause' : 'Réactiver'}</button></div></li>)}</ul>}
    </section>
    <section className="rounded-xl border border-stone-200 bg-white p-4"><h2 className="font-bold">Agenda · prochains rendez-vous confirmés</h2><p className="mt-1 text-xs text-stone-500">Les dates proposées en attente ne sont pas des réservations confirmées. Heures dans le fuseau de votre appareil.</p>{agendaError ? <p role="alert" className="mt-3 text-sm text-red-700">{agendaError}</p> : agenda.length === 0 ? <p className="mt-3 text-sm text-stone-500">Aucun rendez-vous à venir.</p> : <ul className="mt-3 divide-y divide-stone-100">{agenda.map(item => <li key={item.id} className="py-3 text-sm"><p className="font-semibold">{new Date(item.requested_at).toLocaleString('fr-FR')} · {item.snapshot.name || 'Prestation'}</p><p className="text-xs text-stone-500">{item.customer_name || 'Client'} · {item.snapshot.durationMinutes || 0} min</p></li>)}</ul>}{agendaHasMore && <p className="mt-2 text-xs text-amber-700">Seuls les 500 prochains rendez-vous sont affichés.</p>}</section>
    <section className="rounded-xl border border-stone-200 bg-white p-4"><h2 className="font-bold">Demandes récentes</h2>{requestsError ? <p role="alert" className="mt-3 text-sm text-red-700">{requestsError}</p> : requests.length === 0 ? <p className="mt-3 text-sm text-stone-500">Aucune demande pour le moment.</p> : <ul className="mt-3 divide-y divide-stone-100">{requests.map(r => <li key={r.id} className="space-y-2 py-3"><div className="flex flex-wrap justify-between gap-2"><div><p className="break-words text-sm font-semibold">{r.snapshot.name || 'Prestation'} · {r.customer_name || 'Client'}</p><p className="text-xs text-stone-500">{r.requested_at ? new Date(r.requested_at).toLocaleString('fr-FR') : 'Date à convenir'} · {labels[r.status]}{r.payment_status === 'paid' ? ' · Paiement vérifié' : r.payment_status === 'pending' ? ' · Paiement en attente' : r.payment_status === 'failed' ? ' · Paiement refusé' : r.payment_status === 'cancelled' ? ' · Paiement annulé' : ''}</p></div></div>{r.note && <p className="break-words text-xs text-stone-600">{r.note}</p>}<RequestHistory requestId={r.id} />{(r.status === 'confirmed' || r.status === 'completed') && <div className="space-y-2"><button type="button" className="text-xs font-semibold text-stone-700 underline" onClick={() => { setDisputeId(disputeId === r.id ? null : r.id); setDisputeReason(''); }}>Signaler un problème</button>{disputeId === r.id && <form className="space-y-2" onSubmit={e => { e.preventDefault(); run(async () => { const result = await reportServiceDisputeAction(r.id,r.status,disputeReason); if (result.success) { setDisputeId(null); setDisputeReason(''); } return result; }); }}><label className="block text-xs font-semibold">Motif du signalement<textarea className={control} required minLength={10} maxLength={2000} value={disputeReason} onChange={e => setDisputeReason(e.target.value)} /></label><button className={button} disabled={pending}>Envoyer le signalement</button></form>}</div>}<div className="flex flex-wrap gap-2">{(r.status === 'pending' ? [['confirmed','Confirmer'],['declined','Refuser']] : r.status === 'confirmed' ? [['completed','Marquer terminée'],['cancelled_by_provider','Annuler']] : []).map(([status,label]) => <button key={status} type="button" className={button} disabled={pending} onClick={() => run(() => transitionServiceRequestAction(r.id,r.status,status))}>{label}</button>)}</div></li>)}</ul>}</section>
  </main></div>;
}
