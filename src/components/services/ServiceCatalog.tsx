'use client';

import { useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import {
  ArrowLeft,
  BadgeCheck,
  CalendarClock,
  Check,
  Clock,
  Eye,
  Home,
  MapPin,
  MessageSquareText,
  Sparkles,
  Video,
  X,
} from 'lucide-react';
import { createServiceRequestAction } from '@/app/actions/services';

export type PublicOffering = {
  terms_version: string;
  id: string;
  name: string;
  description: string;
  included: string;
  excluded: string;
  duration_minutes: number;
  venue: 'provider' | 'customer' | 'remote' | 'agreed';
  price_type: 'fixed' | 'from' | 'quote';
  price_xof: number | null;
  cancellation_policy: string;
};

export type PublicStore = {
  name: string;
  description: string | null;
  logo: string | null;
  verified: boolean;
  views: number;
};

const venueLabels: Record<PublicOffering['venue'], string> = {
  provider: 'Chez le prestataire',
  customer: 'À domicile',
  remote: 'À distance',
  agreed: 'Lieu à convenir',
};

const venueIcons = {
  provider: MapPin,
  customer: Home,
  remote: Video,
  agreed: MessageSquareText,
} as const;

const priceLabel = (offering: Pick<PublicOffering, 'price_type' | 'price_xof'>) => {
  if (offering.price_type === 'quote') return 'Sur devis';
  const amount = `${(offering.price_xof ?? 0).toLocaleString('fr-FR')} FCFA`;
  return offering.price_type === 'from' ? `dès ${amount}` : amount;
};

const durationLabel = (minutes: number) => {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest}` : `${hours} h`;
};

/**
 * Les prestations n'ont pas de visuel : la couverture est donc un aplat de
 * marque stable (dérivé du nom) avec l'icône du lieu de la prestation. Deux
 * prestations de même nom gardent toujours la même couverture.
 */
const COVERS = [
  'from-orange-100 via-orange-50 to-white text-orange-600',
  'from-amber-100 via-amber-50 to-white text-amber-600',
  'from-stone-200 via-stone-100 to-white text-stone-600',
  'from-rose-100 via-rose-50 to-white text-rose-600',
  'from-sky-100 via-sky-50 to-white text-sky-700',
  'from-emerald-100 via-emerald-50 to-white text-emerald-700',
];

function coverFor(name: string) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) % 997;
  return COVERS[hash % COVERS.length];
}

export default function ServiceCatalog({
  store,
  offerings,
  error,
}: {
  store: PublicStore;
  offerings: PublicOffering[];
  error?: string;
}) {
  const [selected, setSelected] = useState<PublicOffering | null>(null);
  const [date, setDate] = useState('');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(false);
  const [pending, startTransition] = useTransition();

  const sorted = useMemo(
    () => [...offerings].sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    [offerings],
  );

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const parsed = date ? new Date(date) : null;
    if (parsed && !Number.isFinite(parsed.getTime())) {
      setMessage('La date choisie est invalide.');
      return;
    }
    setMessage('');
    startTransition(async () => {
      const result = await createServiceRequestAction({
        serviceId: selected.id,
        termsVersion: selected.terms_version,
        requestedAt: parsed ? parsed.toISOString() : null,
        note,
      });
      if (result.success) {
        setSelected(null);
        setDate('');
        setNote('');
        setSent(true);
      } else {
        setMessage(result.error || 'Impossible d’envoyer la demande.');
      }
    });
  }

  return (
    <div className="min-h-screen bg-stone-50 pb-16">
      <div className="mx-auto w-full max-w-6xl px-3 pt-4 sm:px-6 sm:pt-6">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500 hover:text-orange-700"
        >
          <ArrowLeft size={14} /> Retour à l’accueil
        </Link>

        <header className="mt-3 overflow-hidden rounded-2xl border border-stone-200 bg-white">
          <div className="h-20 bg-gradient-to-r from-orange-500 via-orange-400 to-amber-300 sm:h-24" aria-hidden="true" />
          <div className="-mt-9 flex flex-col gap-3 px-4 pb-4 sm:-mt-10 sm:flex-row sm:items-end sm:gap-4 sm:px-6">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-4 border-white bg-stone-100 text-xl font-bold text-stone-500 shadow-sm sm:h-20 sm:w-20">
              {store.logo ? (
                <Image
                  src={store.logo}
                  alt={store.name}
                  width={80}
                  height={80}
                  unoptimized
                  className="h-full w-full object-cover"
                />
              ) : (
                store.name.slice(0, 1).toUpperCase()
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <h1 className="break-words text-lg font-bold leading-tight text-stone-900 sm:text-2xl">
                  {store.name}
                </h1>
                {store.verified && (
                  <BadgeCheck size={18} className="shrink-0 text-sky-600" aria-label="Boutique vérifiée" />
                )}
              </div>
              <p className="mt-1 text-xs font-semibold uppercase tracking-widest text-orange-600">
                Prestations & rendez-vous
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-stone-100 px-4 py-3 text-xs font-semibold text-stone-500 sm:px-6">
            <span className="inline-flex items-center gap-1.5">
              <Sparkles size={14} className="text-orange-500" />
              {sorted.length} prestation{sorted.length > 1 ? 's' : ''}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Eye size={14} /> {store.views.toLocaleString('fr-FR')} vues
            </span>
            <Link href="/mes-prestations" className="ml-auto text-orange-700 underline">
              Suivre mes demandes
            </Link>
          </div>
          {store.description && (
            <p className="whitespace-pre-wrap break-words border-t border-stone-100 px-4 py-3 text-sm text-stone-600 sm:px-6">
              {store.description}
            </p>
          )}
        </header>

        {sent && (
          <p className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">
            <Check size={16} className="mt-0.5 shrink-0" />
            Demande envoyée. Le prestataire doit la confirmer ; la date proposée n’est pas encore réservée.
          </p>
        )}

        <div className="mt-5 flex items-end justify-between gap-3">
          <h2 className="text-base font-bold uppercase tracking-tight text-stone-900 sm:text-lg">Prestations</h2>
          <p className="text-[11px] font-semibold text-stone-400">Aucun paiement demandé à cette étape</p>
        </div>

        {error ? (
          <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </p>
        ) : sorted.length === 0 ? (
          <p className="mt-3 rounded-xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
            Ce prestataire n’a pas encore publié de prestation.
          </p>
        ) : (
          <ul className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-3">
            {sorted.map((offering) => {
              const VenueIcon = venueIcons[offering.venue];
              return (
                <li key={offering.id}>
                  <article className="flex h-full flex-col overflow-hidden rounded-xl border border-stone-200 bg-white transition-shadow hover:shadow-md">
                    <div className={`relative flex h-28 items-center justify-center bg-gradient-to-br ${coverFor(offering.name)}`}>
                      <VenueIcon size={34} strokeWidth={1.5} aria-hidden="true" />
                      <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-stone-700">
                        <Clock size={11} /> {durationLabel(offering.duration_minutes)}
                      </span>
                    </div>
                    <div className="flex flex-1 flex-col p-3">
                      <h3 className="break-words text-sm font-bold leading-snug text-stone-900">{offering.name}</h3>
                      <p className="mt-1 line-clamp-2 break-words text-xs leading-relaxed text-stone-500">
                        {offering.description}
                      </p>
                      <p className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-stone-400">
                        <VenueIcon size={12} /> {venueLabels[offering.venue]}
                      </p>
                      <div className="mt-auto flex items-end justify-between gap-2 pt-3">
                        <p className="text-sm font-bold text-stone-900">{priceLabel(offering)}</p>
                        <button
                          type="button"
                          onClick={() => {
                            setSelected(offering);
                            setDate('');
                            setNote('');
                            setMessage('');
                          }}
                          className="rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-orange-700"
                        >
                          {offering.price_type === 'quote' ? 'Devis' : 'Demander'}
                        </button>
                      </div>
                    </div>
                  </article>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-stone-900/50 p-0 sm:items-center sm:p-4"
          onClick={() => !pending && setSelected(null)}
        >
          <form
            onSubmit={submit}
            onClick={(event) => event.stopPropagation()}
            className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white sm:rounded-2xl"
            aria-label={`Demande de prestation ${selected.name}`}
          >
            <div className="sticky top-0 flex items-start justify-between gap-3 border-b border-stone-100 bg-white px-4 py-3">
              <div className="min-w-0">
                <h2 className="break-words text-base font-bold text-stone-900">{selected.name}</h2>
                <p className="mt-0.5 text-xs font-semibold text-stone-500">
                  {priceLabel(selected)} · {durationLabel(selected.duration_minutes)} · {venueLabels[selected.venue]}
                </p>
              </div>
              <button
                type="button"
                disabled={pending}
                onClick={() => setSelected(null)}
                className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100"
                aria-label="Fermer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3 px-4 py-4">
              <section className="rounded-xl bg-stone-50 p-3 text-xs text-stone-600">
                <p className="whitespace-pre-wrap break-words">{selected.included}</p>
                {selected.excluded && (
                  <p className="mt-2 whitespace-pre-wrap break-words text-stone-500">
                    <span className="font-semibold text-stone-700">Non inclus : </span>
                    {selected.excluded}
                  </p>
                )}
              </section>

              <label className="block text-xs font-semibold text-stone-700">
                Date souhaitée <span className="font-normal text-stone-400">(facultatif)</span>
                <input
                  type="datetime-local"
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm font-normal text-stone-900 focus:border-orange-500 focus:outline-none"
                />
              </label>

              <label className="block text-xs font-semibold text-stone-700">
                Précisions
                <textarea
                  maxLength={2000}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="Adresse, besoin particulier, question sur le tarif"
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm font-normal text-stone-900 focus:border-orange-500 focus:outline-none"
                />
              </label>

              <p className="rounded-lg border border-stone-200 p-3 text-xs text-stone-600">
                <span className="font-semibold text-stone-800">Annulation : </span>
                <span className="whitespace-pre-wrap break-words">{selected.cancellation_policy}</span>
              </p>

              <p className="flex items-start gap-2 text-[11px] text-stone-500">
                <CalendarClock size={14} className="mt-0.5 shrink-0" />
                La date est une proposition : le prestataire confirme le rendez-vous. Aucun paiement n’est
                demandé ici.
              </p>

              {message && (
                <p role="alert" className="rounded-lg bg-red-50 p-2.5 text-xs font-semibold text-red-700">
                  {message}
                </p>
              )}
            </div>

            <div className="sticky bottom-0 flex gap-2 border-t border-stone-100 bg-white px-4 py-3">
              <button
                disabled={pending}
                className="flex-1 rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
              >
                {pending ? 'Envoi…' : 'Envoyer la demande'}
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => setSelected(null)}
                className="rounded-xl border border-stone-300 px-4 py-2.5 text-sm font-semibold text-stone-700"
              >
                Annuler
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
