'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { createServiceRequestAction } from '@/app/actions/services';

export type PublicOffering = { terms_version: string; id: string; name: string; description: string; included: string; excluded: string; duration_minutes: number; venue: 'provider' | 'customer' | 'remote' | 'agreed'; price_type: 'fixed' | 'from' | 'quote'; price_xof: number | null; cancellation_policy: string };
const venues: Record<PublicOffering['venue'], string> = { provider: 'Chez le prestataire', customer: 'Chez le client', remote: 'À distance', agreed: 'Lieu à convenir' };

export default function ServiceCatalog({ storeName, offerings, error }: { storeName: string; offerings: PublicOffering[]; error?: string }) {
  const [selected, setSelected] = useState<PublicOffering | null>(null);
  const [date, setDate] = useState('');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState('');
  const [pending, startTransition] = useTransition();
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const parsed = date ? new Date(date) : null;
    if (parsed && !Number.isFinite(parsed.getTime())) { setMessage('La date choisie est invalide.'); return; }
    setMessage('');
    startTransition(async () => {
      const result = await createServiceRequestAction({ serviceId: selected.id, termsVersion: selected.terms_version, requestedAt: parsed ? parsed.toISOString() : null, note });
      if (result.success) { setSelected(null); setDate(''); setNote(''); setMessage('Votre demande a été envoyée. Elle doit encore être confirmée par le prestataire.'); }
      else setMessage(result.error || 'Impossible d’envoyer la demande.');
    });
  }
  return <main className="min-h-screen bg-stone-50 px-3 py-6"><div className="mx-auto max-w-3xl space-y-4"><header><p className="text-xs font-semibold text-orange-700">Posmarket · Services</p><h1 className="mt-1 break-words text-2xl font-bold">{storeName}</h1><p className="mt-1 text-sm text-stone-600">Envoyez une demande : le prestataire devra la confirmer.</p><Link href="/mes-prestations" className="mt-2 inline-block text-xs font-semibold text-orange-700 underline">Suivre mes demandes</Link></header>
    {message && <p role="status" className="rounded-lg bg-stone-100 p-3 text-sm">{message}</p>}
    {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : offerings.length === 0 ? <p className="text-sm text-stone-500">Aucune prestation disponible.</p> : <div className="space-y-3">{offerings.map(o => <article key={o.id} className="rounded-xl border border-stone-200 bg-white p-4"><h2 className="break-words font-bold">{o.name}</h2><p className="mt-1 whitespace-pre-wrap break-words text-sm text-stone-600">{o.description}</p><p className="mt-3 text-sm font-bold">{o.price_type === 'quote' ? 'Sur devis' : `${o.price_type === 'from' ? 'À partir de ' : ''}${(o.price_xof ?? 0).toLocaleString('fr-FR')} FCFA`}</p><p className="mt-1 text-xs text-stone-500">{o.duration_minutes} min · {venues[o.venue]}</p><details className="mt-3 text-xs text-stone-600"><summary className="cursor-pointer font-semibold">Voir les conditions</summary><p className="mt-2 whitespace-pre-wrap break-words"><strong>Inclus :</strong> {o.included}</p>{o.excluded && <p className="mt-1 whitespace-pre-wrap break-words"><strong>Non inclus :</strong> {o.excluded}</p>}<p className="mt-1 whitespace-pre-wrap break-words"><strong>Annulation :</strong> {o.cancellation_policy}</p></details><button type="button" onClick={() => { setSelected(o); setDate(''); setNote(''); setMessage(''); }} className="mt-4 rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white">{o.price_type === 'quote' ? 'Demander un devis' : 'Demander un rendez-vous'}</button></article>)}</div>}
    {selected && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3" onClick={() => !pending && setSelected(null)}><form onSubmit={submit} onClick={e => e.stopPropagation()} className="max-h-[90vh] w-full max-w-md space-y-3 overflow-y-auto rounded-xl bg-white p-4" aria-label="Demande de prestation"><h2 className="font-bold">{selected.name}</h2><p className="text-xs text-stone-600">La date est une proposition, pas un créneau garanti. Aucun paiement n’est demandé ici.</p><p className="text-xs text-stone-700"><strong>Tarif annoncé :</strong> {selected.price_type === 'quote' ? 'Sur devis' : `${selected.price_type === 'from' ? 'À partir de ' : ''}${(selected.price_xof ?? 0).toLocaleString('fr-FR')} FCFA`} · {selected.duration_minutes} min · {venues[selected.venue]}</p><p className="whitespace-pre-wrap break-words text-xs text-stone-600"><strong>Inclus :</strong> {selected.included}</p>{selected.excluded && <p className="whitespace-pre-wrap break-words text-xs text-stone-600"><strong>Non inclus :</strong> {selected.excluded}</p>}<label className="block text-xs font-semibold">Date souhaitée (facultatif)<input type="datetime-local" value={date} onChange={e => setDate(e.target.value)} className="mt-1 w-full rounded-lg border border-stone-300 p-2 text-sm" /></label><label className="block text-xs font-semibold">Précisions<textarea maxLength={2000} value={note} onChange={e => setNote(e.target.value)} className="mt-1 w-full rounded-lg border border-stone-300 p-2 text-sm" /></label><p className="whitespace-pre-wrap break-words text-xs text-stone-600"><strong>Annulation :</strong> {selected.cancellation_policy}</p><div className="flex gap-2"><button disabled={pending} className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{pending ? 'Envoi…' : 'Envoyer la demande'}</button><button type="button" disabled={pending} onClick={() => setSelected(null)} className="rounded-lg border border-stone-300 px-4 py-2 text-sm">Fermer</button></div>{message && <p role="alert" className="text-xs text-red-700">{message}</p>}</form></div>}
  </div></main>;
}
