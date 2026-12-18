'use client';

import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  CalendarClock,
  Check,
  Clock,
  Home,
  MapPin,
  MessageSquareText,
  Pause,
  Pencil,
  Plus,
  Sparkles,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import {
  createServiceOfferingAction,
  updateServiceOfferingAction,
  setServiceOfferingActiveAction,
  transitionServiceRequestAction,
  reportServiceDisputeAction,
} from '@/app/actions/services';
import Link from 'next/link';
import type { ServiceOffering, ServiceRequestStatus } from '@/lib/services/domain';
import { durationLabel, priceLabel, statusLabels, statusTones, venueLabels } from '@/lib/services/ui';
import RequestHistory from './RequestHistory';

export type ManagedOffering = {
  id: string;
  name: string;
  description: string;
  included: string;
  excluded: string;
  duration_minutes: number;
  booking_mode: 'request' | 'quote';
  venue: 'provider' | 'customer' | 'remote' | 'agreed';
  price_type: 'fixed' | 'from' | 'quote';
  price_xof: number | null;
  cancellation_policy: string;
  active: boolean;
};
export type Appointment = {
  id: string;
  requested_at: string;
  customer_name: string | null;
  snapshot: { name?: string; durationMinutes?: number };
};
export type ManagedRequest = {
  payment_status: 'creating' | 'pending' | 'paid' | 'failed' | 'cancelled' | null;
  id: string;
  customer_name: string | null;
  requested_at: string | null;
  note: string;
  status: ServiceRequestStatus;
  snapshot: { name?: string; priceXof?: number | null; priceType?: string };
  created_at: string;
};

const empty: ServiceOffering = {
  name: '',
  description: '',
  included: '',
  excluded: '',
  durationMinutes: 60,
  bookingMode: 'request',
  venue: 'provider',
  priceType: 'fixed',
  priceXof: 0,
  cancellationPolicy: '',
  active: true,
};

const venueIcons = { provider: MapPin, customer: Home, remote: Video, agreed: MessageSquareText } as const;

const COVERS = [
  'from-orange-100 to-white text-orange-600',
  'from-amber-100 to-white text-amber-600',
  'from-stone-200 to-white text-stone-600',
  'from-rose-100 to-white text-rose-600',
  'from-sky-100 to-white text-sky-700',
  'from-emerald-100 to-white text-emerald-700',
];
function coverFor(name: string) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) % 997;
  return COVERS[hash % COVERS.length];
}

const headings: Record<ServiceSection, { title: string; subtitle: string }> = {
  catalogue: {
    title: 'Mes prestations',
    subtitle: 'Ce que vos clients peuvent réserver sur votre vitrine',
  },
  demandes: {
    title: 'Demandes reçues',
    subtitle: 'Confirmez, refusez ou terminez les réservations de vos clients',
  },
  agenda: {
    title: 'Mon agenda',
    subtitle: 'Les rendez-vous confirmés à venir',
  },
};

const fieldClass =
  'mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm font-normal text-stone-900 focus:border-orange-500 focus:outline-none';

export type ServiceSection = 'catalogue' | 'demandes' | 'agenda';

export default function ServicesManager({
  storeId,
  offerings,
  requests,
  offeringsError,
  requestsError,
  agenda,
  agendaError,
  agendaHasMore,
  section = 'catalogue',
}: {
  storeId: string;
  section?: ServiceSection;
  offerings: ManagedOffering[];
  requests: ManagedRequest[];
  offeringsError?: string;
  requestsError?: string;
  agenda: Appointment[];
  agendaError?: string;
  agendaHasMore: boolean;
}) {
  const router = useRouter();
  const [form, setForm] = useState<ServiceOffering>(empty);
  const [editing, setEditing] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [message, setMessage] = useState('');
  const [disputeId, setDisputeId] = useState<string | null>(null);
  const [disputeReason, setDisputeReason] = useState('');
  const [pending, startTransition] = useTransition();

  const field = <K extends keyof ServiceOffering>(key: K, value: ServiceOffering[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const stats = useMemo(
    () => [
      { label: 'Prestations actives', value: offerings.filter((o) => o.active).length, icon: Sparkles },
      { label: 'Demandes à confirmer', value: requests.filter((r) => r.status === 'pending').length, icon: CalendarClock },
      { label: 'Rendez-vous à venir', value: agenda.length, icon: Clock },
    ],
    [offerings, requests, agenda],
  );

  const tabs = useMemo(
    () => [
      { key: 'catalogue' as const, href: '/services', label: 'Prestations', count: offerings.length },
      {
        key: 'demandes' as const,
        href: '/services/demandes',
        label: 'Demandes',
        count: requests.filter((r) => r.status === 'pending').length,
      },
      { key: 'agenda' as const, href: '/services/agenda', label: 'Agenda', count: agenda.length },
    ],
    [offerings.length, requests, agenda.length],
  );

  function openNew() {
    setEditing(null);
    setForm(empty);
    setMessage('');
    setShowForm(true);
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    startTransition(async () => {
      const result = editing
        ? await updateServiceOfferingAction(storeId, editing, form)
        : await createServiceOfferingAction(storeId, form);
      if (!result.success) {
        setMessage(result.error || 'Une erreur est survenue.');
        return;
      }
      setMessage(editing ? 'Prestation mise à jour.' : 'Prestation créée.');
      setShowForm(false);
      setEditing(null);
      setForm(empty);
      router.refresh();
    });
  }

  function run(action: () => Promise<{ success: boolean; error?: string }>) {
    setMessage('');
    startTransition(async () => {
      const result = await action();
      setMessage(result.success ? 'Modification enregistrée.' : result.error || 'Une erreur est survenue.');
      if (result.success) router.refresh();
    });
  }

  function edit(offering: ManagedOffering) {
    setForm({
      name: offering.name,
      description: offering.description,
      included: offering.included,
      excluded: offering.excluded,
      durationMinutes: offering.duration_minutes,
      bookingMode: offering.booking_mode,
      venue: offering.venue,
      priceType: offering.price_type,
      priceXof: offering.price_xof,
      cancellationPolicy: offering.cancellation_policy,
      active: offering.active,
    });
    setEditing(offering.id);
    setMessage('');
    setShowForm(true);
  }

  return (
    <div className="min-h-full bg-stone-50 pb-16">
      <div className="mx-auto w-full max-w-6xl px-3 py-4 sm:px-6 sm:py-6">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="mb-1.5 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.16em] text-orange-600">
              <span className="h-px w-4 bg-orange-400" /> Espace prestataire
            </p>
            <h1 className="text-lg font-bold uppercase tracking-tight text-stone-900 sm:text-xl">{headings[section].title}</h1>
            <p className="mt-0.5 text-xs font-semibold text-stone-500">{headings[section].subtitle}</p>
          </div>
          {section === 'catalogue' && (
            <button
              type="button"
              onClick={openNew}
              className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-orange-700"
            >
              <Plus size={15} /> Nouvelle prestation
            </button>
          )}
        </header>

        <nav aria-label="Sections des prestations" className="mt-4 flex gap-1 overflow-x-auto rounded-xl border border-stone-200 bg-white p-1">
          {tabs.map((tab) => (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={tab.key === section ? 'page' : undefined}
              className={`inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[11px] font-bold transition-colors ${
                tab.key === section ? 'bg-orange-600 text-white' : 'text-stone-600 hover:bg-stone-50'
              }`}
            >
              {tab.label}
              <span
                className={`rounded-full px-1.5 text-[10px] font-bold tabular-nums ${
                  tab.key === section ? 'bg-white/20' : 'bg-stone-100 text-stone-500'
                }`}
              >
                {tab.count}
              </span>
            </Link>
          ))}
        </nav>

        {message && (
          <p role="status" className="mt-3 rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-xs font-semibold text-stone-700">
            {message}
          </p>
        )}

        <div className="mt-4 grid grid-cols-3 gap-2 sm:gap-3">
          {stats.map((stat) => (
            <div key={stat.label} className="rounded-xl border border-stone-200 bg-white px-3 py-2.5">
              <stat.icon size={15} className="text-orange-500" />
              <p className="mt-1.5 text-lg font-bold leading-none text-stone-900">{stat.value}</p>
              <p className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-stone-400">{stat.label}</p>
            </div>
          ))}
        </div>

        {section === 'catalogue' && <section className="mt-5">
          {offeringsError ? (
            <p role="alert" className="mt-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              {offeringsError}
            </p>
          ) : offerings.length === 0 ? (
            <div className="mt-2 rounded-xl border border-dashed border-stone-300 bg-white p-6 text-center">
              <p className="text-sm font-semibold text-stone-700">Aucune prestation publiée</p>
              <p className="mt-1 text-xs text-stone-500">Créez votre première prestation pour ouvrir votre vitrine.</p>
              <button
                type="button"
                onClick={openNew}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3 py-2 text-xs font-bold text-white"
              >
                <Plus size={14} /> Créer une prestation
              </button>
            </div>
          ) : (
            <ul className="mt-2 grid grid-cols-1 gap-3 lg:grid-cols-3">
              {offerings.map((offering) => {
                const VenueIcon = venueIcons[offering.venue];
                return (
                  <li key={offering.id}>
                    <article className="flex h-full flex-col overflow-hidden rounded-xl border border-stone-200 bg-white">
                      <div className={`relative flex h-24 items-center justify-center bg-gradient-to-br ${coverFor(offering.name)}`}>
                        <VenueIcon size={30} strokeWidth={1.5} aria-hidden="true" />
                        <span
                          className={`absolute right-2 top-2 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            offering.active ? 'bg-emerald-600 text-white' : 'bg-stone-600 text-white'
                          }`}
                        >
                          {offering.active ? 'Active' : 'En pause'}
                        </span>
                      </div>
                      <div className="flex flex-1 flex-col p-3">
                        <h3 className="break-words text-sm font-bold leading-snug text-stone-900">{offering.name}</h3>
                        <p className="mt-1 line-clamp-2 break-words text-xs leading-relaxed text-stone-500">
                          {offering.description}
                        </p>
                        <p className="mt-2 inline-flex items-center gap-2 text-[11px] font-semibold text-stone-400">
                          <span className="inline-flex items-center gap-1">
                            <Clock size={11} /> {durationLabel(offering.duration_minutes)}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <VenueIcon size={11} /> {venueLabels[offering.venue]}
                          </span>
                        </p>
                        <p className="mt-2 text-sm font-bold text-stone-900">
                          {priceLabel(offering.price_type, offering.price_xof)}
                        </p>
                        <div className="mt-auto flex items-center gap-2 pt-3">
                          <button
                            type="button"
                            onClick={() => edit(offering)}
                            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-stone-300 px-2.5 py-1.5 text-[11px] font-bold text-stone-700"
                          >
                            <Pencil size={12} /> Modifier
                          </button>
                          <button
                            type="button"
                            disabled={pending}
                            onClick={() => run(() => setServiceOfferingActiveAction(storeId, offering.id, !offering.active))}
                            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-[11px] font-bold text-stone-600 disabled:opacity-50"
                          >
                            {offering.active ? <Pause size={12} /> : <Check size={12} />}
                            {offering.active ? 'Pause' : 'Activer'}
                          </button>
                        </div>
                      </div>
                    </article>
                  </li>
                );
              })}
            </ul>
          )}
        </section>}

        {section === 'demandes' && <section className="mt-5">
          <div className="flex items-end justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-widest text-stone-400">Demandes</h2>
            <p className="text-[11px] font-semibold text-stone-400">Les 100 plus récentes</p>
          </div>
          {requestsError ? (
            <p role="alert" className="mt-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              {requestsError}
            </p>
          ) : requests.length === 0 ? (
            <p className="mt-2 rounded-xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
              Aucune demande pour le moment.
            </p>
          ) : (
            <ul className="mt-2 space-y-2">
              {requests.map((request) => (
                <li key={request.id} className="rounded-xl border border-stone-200 bg-white p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-words text-sm font-bold text-stone-900">
                        {request.snapshot.name || 'Prestation'}
                      </p>
                      <p className="mt-0.5 break-words text-xs text-stone-500">
                        {request.customer_name || 'Client'} ·{' '}
                        {request.requested_at
                          ? new Date(request.requested_at).toLocaleString('fr-FR')
                          : 'Date à convenir'}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusTones[request.status]}`}
                    >
                      {statusLabels[request.status]}
                    </span>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-semibold text-stone-500">
                    <span className="inline-flex items-center gap-1">
                      <Wallet size={12} /> {priceLabel(request.snapshot.priceType || 'fixed', request.snapshot.priceXof)}
                    </span>
                    {request.payment_status === 'paid' && (
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">Payé</span>
                    )}
                    {request.payment_status === 'pending' && (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-700">Paiement en attente</span>
                    )}
                    {request.payment_status === 'failed' && (
                      <span className="rounded-full bg-red-50 px-2 py-0.5 text-red-700">Paiement refusé</span>
                    )}
                    {request.payment_status === 'cancelled' && (
                      <span className="rounded-full bg-stone-100 px-2 py-0.5 text-stone-600">Paiement annulé</span>
                    )}
                  </div>

                  {request.note && (
                    <p className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-stone-50 p-2 text-xs text-stone-600">
                      {request.note}
                    </p>
                  )}

                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {(request.status === 'pending'
                      ? ([
                          ['confirmed', 'Confirmer'],
                          ['declined', 'Refuser'],
                        ] as const)
                      : request.status === 'confirmed'
                        ? ([
                            ['completed', 'Terminer'],
                            ['cancelled_by_provider', 'Annuler'],
                          ] as const)
                        : []
                    ).map(([status, label]) => (
                      <button
                        key={status}
                        type="button"
                        disabled={pending}
                        onClick={() => run(() => transitionServiceRequestAction(request.id, request.status, status))}
                        className={
                          status === 'confirmed' || status === 'completed'
                            ? 'rounded-lg bg-orange-600 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50'
                            : 'rounded-lg border border-stone-300 px-3 py-1.5 text-[11px] font-bold text-stone-600 disabled:opacity-50'
                        }
                      >
                        {label}
                      </button>
                    ))}
                    {(request.status === 'confirmed' || request.status === 'completed') && (
                      <button
                        type="button"
                        onClick={() => {
                          setDisputeId(disputeId === request.id ? null : request.id);
                          setDisputeReason('');
                        }}
                        className="rounded-lg border border-red-200 px-3 py-1.5 text-[11px] font-bold text-red-700"
                      >
                        Signaler
                      </button>
                    )}
                  </div>

                  {disputeId === request.id && (
                    <form
                      className="mt-2 space-y-2 rounded-lg border border-red-200 bg-red-50/50 p-2.5"
                      onSubmit={(event) => {
                        event.preventDefault();
                        run(async () => {
                          const result = await reportServiceDisputeAction(
                            request.id,
                            request.status,
                            disputeReason,
                          );
                          if (result.success) {
                            setDisputeId(null);
                            setDisputeReason('');
                          }
                          return result;
                        });
                      }}
                    >
                      <label className="block text-[11px] font-bold text-stone-700">
                        Motif du signalement
                        <textarea
                          className={fieldClass}
                          required
                          minLength={10}
                          maxLength={2000}
                          value={disputeReason}
                          onChange={(event) => setDisputeReason(event.target.value)}
                        />
                      </label>
                      <button
                        className="rounded-lg bg-red-700 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50"
                        disabled={pending}
                      >
                        Envoyer le signalement
                      </button>
                    </form>
                  )}

                  <RequestHistory requestId={request.id} />
                </li>
              ))}
            </ul>
          )}
        </section>}

        {section === 'agenda' && <section className="mt-5">
          <div className="flex items-end justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-widest text-stone-400">Agenda</h2>
            <p className="text-[11px] font-semibold text-stone-400">Rendez-vous confirmés à venir</p>
          </div>
          {agendaError ? (
            <p role="alert" className="mt-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              {agendaError}
            </p>
          ) : agenda.length === 0 ? (
            <p className="mt-2 rounded-xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
              Aucun rendez-vous à venir.
            </p>
          ) : (
            <ul className="mt-2 space-y-2">
              {agenda.map((item) => (
                <li key={item.id} className="flex items-start gap-3 rounded-xl border border-stone-200 bg-white p-3">
                  <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-orange-50 text-orange-600">
                    <CalendarClock size={17} />
                  </span>
                  <div className="min-w-0">
                    <p className="break-words text-sm font-bold text-stone-900">
                      {new Date(item.requested_at).toLocaleString('fr-FR', {
                        weekday: 'short',
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                    <p className="mt-0.5 break-words text-xs text-stone-500">
                      {item.snapshot.name || 'Prestation'} · {item.customer_name || 'Client'} ·{' '}
                      {durationLabel(Number(item.snapshot.durationMinutes) || 0)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {agendaHasMore && (
            <p className="mt-2 text-[11px] font-semibold text-amber-700">
              Seuls les 500 prochains rendez-vous sont affichés.
            </p>
          )}
        </section>}
      </div>

      {showForm && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-stone-900/50 sm:items-center sm:p-4"
          onClick={() => !pending && setShowForm(false)}
        >
          <form
            onSubmit={submit}
            onClick={(event) => event.stopPropagation()}
            className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-white sm:rounded-2xl"
            aria-label="Prestation"
          >
            <div className="sticky top-0 flex items-start justify-between gap-3 border-b border-stone-100 bg-white px-4 py-3">
              <div>
                <h2 className="text-base font-bold text-stone-900">
                  {editing ? 'Modifier la prestation' : 'Nouvelle prestation'}
                </h2>
                <p className="mt-0.5 text-xs text-stone-500">
                  Les conditions enregistrées restent figées sur les demandes déjà reçues.
                </p>
              </div>
              <button
                type="button"
                disabled={pending}
                onClick={() => setShowForm(false)}
                className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100"
                aria-label="Fermer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-4 px-4 py-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-semibold text-stone-700 sm:col-span-2">
                  Nom de la prestation
                  <input
                    className={fieldClass}
                    required
                    maxLength={120}
                    value={form.name}
                    onChange={(event) => field('name', event.target.value)}
                    placeholder="Coupe + brushing"
                  />
                </label>
                <label className="text-xs font-semibold text-stone-700">
                  Durée (minutes)
                  <input
                    className={fieldClass}
                    type="number"
                    required
                    min={5}
                    max={1440}
                    value={form.durationMinutes}
                    onChange={(event) => field('durationMinutes', Number(event.target.value))}
                  />
                </label>
                <label className="text-xs font-semibold text-stone-700">
                  Lieu
                  <select
                    className={fieldClass}
                    value={form.venue}
                    onChange={(event) => field('venue', event.target.value as ServiceOffering['venue'])}
                  >
                    <option value="provider">Chez le prestataire</option>
                    <option value="customer">Chez le client</option>
                    <option value="remote">À distance</option>
                    <option value="agreed">À convenir</option>
                  </select>
                </label>
                <label className="text-xs font-semibold text-stone-700">
                  Tarif
                  <select
                    className={fieldClass}
                    value={form.priceType}
                    onChange={(event) => {
                      const priceType = event.target.value as ServiceOffering['priceType'];
                      setForm((prev) => ({
                        ...prev,
                        priceType,
                        bookingMode: priceType === 'quote' ? 'quote' : 'request',
                        priceXof: priceType === 'quote' ? null : 0,
                      }));
                    }}
                  >
                    <option value="fixed">Prix fixe</option>
                    <option value="from">À partir de</option>
                    <option value="quote">Sur devis</option>
                  </select>
                </label>
                {form.priceType !== 'quote' && (
                  <label className="text-xs font-semibold text-stone-700">
                    Prix (FCFA)
                    <input
                      className={fieldClass}
                      type="number"
                      min={0}
                      max={100000000}
                      step={1}
                      required
                      value={form.priceXof ?? ''}
                      onChange={(event) =>
                        field('priceXof', event.target.value === '' ? null : Number(event.target.value))
                      }
                    />
                  </label>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-semibold text-stone-700 sm:col-span-2">
                  Description
                  <textarea
                    className={fieldClass}
                    required
                    maxLength={4000}
                    value={form.description}
                    onChange={(event) => field('description', event.target.value)}
                  />
                </label>
                <label className="text-xs font-semibold text-stone-700">
                  Ce qui est inclus
                  <textarea
                    className={fieldClass}
                    required
                    maxLength={4000}
                    value={form.included}
                    onChange={(event) => field('included', event.target.value)}
                  />
                </label>
                <label className="text-xs font-semibold text-stone-700">
                  Ce qui n’est pas inclus
                  <textarea
                    className={fieldClass}
                    maxLength={4000}
                    value={form.excluded}
                    onChange={(event) => field('excluded', event.target.value)}
                  />
                </label>
                <label className="text-xs font-semibold text-stone-700 sm:col-span-2">
                  Conditions d’annulation
                  <textarea
                    className={fieldClass}
                    required
                    maxLength={4000}
                    value={form.cancellationPolicy}
                    onChange={(event) => field('cancellationPolicy', event.target.value)}
                    placeholder="Annulation gratuite jusqu’à 24 h avant le rendez-vous."
                  />
                </label>
              </div>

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
                {pending ? 'Enregistrement…' : editing ? 'Enregistrer' : 'Créer la prestation'}
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => setShowForm(false)}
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
