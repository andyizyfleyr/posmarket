'use client';

import { useCallback, useEffect, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  CalendarClock,
  CalendarPlus,
  Check,
  Clock,
  Download,
  Users,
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
import { replyServiceReviewAction } from '@/app/actions/service-reviews';
import {
  createServiceOfferingAction,
  updateServiceOfferingAction,
  setServiceOfferingActiveAction,
  transitionServiceRequestAction,
  reportServiceDisputeAction,
  proposeServiceDateAction,
  uploadServiceImageAction,
  listServiceCategoryOptionsAction,
} from '@/app/actions/services';
import {
  assignServiceStaffAction,
  createServiceStaffAction,
  listServiceStaffAction,
  setServiceStaffActiveAction,
  type ServiceStaff,
} from '@/app/actions/service-staff';
import { servicePerformanceAction, type ServicePerformance } from '@/app/actions/service-stats';
import Link from 'next/link';
import type { ServiceOffering, ServiceRequestStatus } from '@/lib/services/domain';
import { durationLabel, priceLabel, statusLabels, statusTones, venueLabels } from '@/lib/services/ui';
import RequestHistory from './RequestHistory';
import AvailabilityPanel from './AvailabilityPanel';
import { DescriptionBlocksEditor } from '@/components/storefront/DescriptionBlocksEditor';
import { decodeDescription, type ProductDescriptionBlock } from '@/lib/product-description-blocks';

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
  description_rich: string | null;
  image_url: string | null;
  category_id: string | null;
  deposit_pct: number | null;
  active: boolean;
};
export type Appointment = {
  id: string;
  requested_at: string;
  staff_name: string | null;
  customer_name: string | null;
  snapshot: { name?: string; durationMinutes?: number };
};
export type ManagedRequest = {
  staff_id: string | null;
  staff_name: string | null;
  payment_status: 'creating' | 'pending' | 'paid' | 'failed' | 'cancelled' | null;
  id: string;
  customer_name: string | null;
  requested_at: string | null;
  proposed_at: string | null;
  cancellation_reason: string | null;
  review_rating: number | null;
  review_comment: string | null;
  review_reply: string | null;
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
  imageUrl: null,
  categoryId: null,
  depositPct: null,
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

const fieldClass =
  'mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm font-normal text-stone-900 focus:border-orange-500 focus:outline-none';

export type ServiceSection = 'catalogue' | 'demandes' | 'agenda' | 'disponibilites';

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
  const [descriptionBlocks, setDescriptionBlocks] = useState<ProductDescriptionBlock[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [message, setMessage] = useState('');
  const [disputeId, setDisputeId] = useState<string | null>(null);
  const [disputeReason, setDisputeReason] = useState('');
  const [proposeId, setProposeId] = useState<string | null>(null);
  const [proposeDate, setProposeDate] = useState('');
  const [cancelTarget, setCancelTarget] = useState<
    { id: string; status: ServiceRequestStatus; next: 'declined' | 'cancelled_by_provider' | 'cancelled_by_client'; action: string } | null
  >(null);
  const [cancelReason, setCancelReason] = useState('');
  const [filter, setFilter] = useState<'all' | 'pending' | 'confirmed' | 'completed' | 'closed'>('all');
  const [replyTarget, setReplyTarget] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [pending, startTransition] = useTransition();
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
  const [imageBusy, setImageBusy] = useState(false);
  const [staff, setStaff] = useState<ServiceStaff[]>([]);
  const [newStaffName, setNewStaffName] = useState('');
  const [performance, setPerformance] = useState<ServicePerformance | null>(null);
  const [performanceError, setPerformanceError] = useState('');
  const [performanceDays, setPerformanceDays] = useState<30 | 90>(30);

  // Les catégories et l'équipe sont chargées à la demande : la page reste
  // utilisable même si ces appels échouent, ils n'ont rien d'obligatoire.
  useEffect(() => {
    void listServiceCategoryOptionsAction(storeId).then((result) => {
      if (result.success) setCategories((result.categories || []).map((c) => ({ id: c.id, name: c.name })));
    });
  }, [storeId]);

  const loadStaff = useCallback(() => {
    void listServiceStaffAction(storeId).then((result) => {
      if (result.success) setStaff(result.staff || []);
    });
  }, [storeId]);
  useEffect(loadStaff, [loadStaff]);

  useEffect(() => {
    let cancelled = false;
    // Les états ne sont touchés que dans la réponse asynchrone : un `setState`
    // synchrone dans le corps de l'effet provoquerait un rendu en cascade.
    void servicePerformanceAction(storeId, performanceDays).then((result) => {
      if (cancelled) return;
      if (result.success && result.performance) {
        setPerformance(result.performance);
        setPerformanceError('');
      } else {
        setPerformanceError(result.error || 'Statistiques indisponibles.');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [storeId, performanceDays]);

  function pickImage(file: File) {
    if (file.size > 5 * 1024 * 1024) {
      setMessage('Image trop lourde (5 Mo maximum).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const uri = String(reader.result || '');
      setImageBusy(true);
      startTransition(async () => {
        const result = await uploadServiceImageAction(storeId, uri);
        setImageBusy(false);
        if (!result.success || !result.url) {
          setMessage(result.error || 'Téléversement impossible.');
          return;
        }
        setForm((prev) => ({ ...prev, imageUrl: result.url }));
        setMessage('Image téléversée.');
      });
    };
    reader.readAsDataURL(file);
  }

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
      { key: 'disponibilites' as const, href: '/services/disponibilites', label: 'Horaires', count: null },
    ],
    [offerings.length, requests, agenda.length],
  );

  function openNew() {
    setEditing(null);
    setForm(empty);
    setDescriptionBlocks([]);
    setMessage('');
    setShowForm(true);
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    startTransition(async () => {
      const payload = { ...form, descriptionBlocks: descriptionBlocks.length ? descriptionBlocks : null };
      const result = editing
        ? await updateServiceOfferingAction(storeId, editing, payload)
        : await createServiceOfferingAction(storeId, payload);
      if (!result.success) {
        setMessage(result.error || 'Une erreur est survenue.');
        return;
      }
      setMessage(editing ? 'Prestation mise à jour.' : 'Prestation créée.');
      setShowForm(false);
      setEditing(null);
      setForm(empty);
      setDescriptionBlocks([]);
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
      imageUrl: offering.image_url,
      categoryId: offering.category_id,
      depositPct: offering.deposit_pct,
      active: offering.active,
    });
    setDescriptionBlocks(decodeDescription(offering.description_rich || '').blocks || []);
    setEditing(offering.id);
    setMessage('');
    setShowForm(true);
  }

  const filteredRequests = useMemo(() => {
    if (filter === 'all') return requests;
    if (filter === 'closed') {
      return requests.filter((r) => ['declined', 'cancelled_by_client', 'cancelled_by_provider'].includes(r.status));
    }
    return requests.filter((r) => r.status === filter);
  }, [filter, requests]);

  return (
    <div className="min-h-full bg-stone-50 pb-16">
      <div className="mx-auto w-full max-w-6xl px-3 py-4 sm:px-6 sm:py-6">
        <nav aria-label="Sections des prestations" className="flex gap-1 overflow-x-auto rounded-xl border border-stone-200 bg-white p-1">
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
              {tab.count !== null && (
                <span
                  className={`rounded-full px-1.5 text-[10px] font-bold tabular-nums ${
                    tab.key === section ? 'bg-white/20' : 'bg-stone-100 text-stone-500'
                  }`}
                >
                  {tab.count}
                </span>
              )}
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

        {section === 'catalogue' && (
          <section className="mt-4 rounded-xl border border-stone-200 bg-white p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-widest text-stone-400">Activité</h2>
              <div className="flex gap-1">
                {([30, 90] as const).map((days) => (
                  <button
                    key={days}
                    type="button"
                    onClick={() => setPerformanceDays(days)}
                    aria-pressed={performanceDays === days}
                    className={`rounded-full border px-2.5 py-1 text-[10px] font-bold ${
                      performanceDays === days
                        ? 'border-orange-600 bg-orange-600 text-white'
                        : 'border-stone-200 bg-white text-stone-500'
                    }`}
                  >
                    {days} jours
                  </button>
                ))}
              </div>
            </div>
            {performanceError ? (
              <p className="mt-2 text-[11px] font-semibold text-stone-400">{performanceError}</p>
            ) : !performance ? (
              <p className="mt-2 text-[11px] font-semibold text-stone-400">Chargement…</p>
            ) : (
              <>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    { label: 'Demandes', value: performance.requests },
                    { label: 'Confirmation', value: performance.confirmationRate === null ? '—' : `${performance.confirmationRate} %` },
                    { label: 'Annulées client', value: performance.cancellationRate === null ? '—' : `${performance.cancellationRate} %` },
                    {
                      label: 'Encaissé',
                      value: `${performance.revenueXof.toLocaleString('fr-FR')} F`,
                    },
                  ].map((metric) => (
                    <div key={metric.label} className="rounded-lg bg-stone-50 px-2.5 py-2">
                      <p className="text-sm font-bold leading-none text-stone-900">{metric.value}</p>
                      <p className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-stone-400">{metric.label}</p>
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-[10px] leading-relaxed text-stone-400">
                  {performance.views.toLocaleString('fr-FR')} vues de vitrine cumulées
                  {performance.conversionRate !== null ? ` · ${performance.conversionRate} demandes pour 100 vues` : ''} ·{' '}
                  {performance.paidCount} paiement{performance.paidCount > 1 ? 's' : ''} encaissé
                  {performance.paidCount > 1 ? 's' : ''} sur la période.
                </p>
              </>
            )}
          </section>
        )}

        {section === 'catalogue' && <section className="mt-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-widest text-stone-400">Catalogue</h2>
            <button
              type="button"
              onClick={openNew}
              className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3 py-2 text-[11px] font-bold text-white transition-colors hover:bg-orange-700"
            >
              <Plus size={14} /> Nouvelle prestation
            </button>
          </div>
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
                      <div className={`relative flex h-24 items-center justify-center overflow-hidden bg-gradient-to-br ${coverFor(offering.name)}`}>
                        {offering.image_url ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={offering.image_url}
                            alt=""
                            loading="lazy"
                            className="absolute inset-0 h-full w-full object-cover"
                          />
                        ) : (
                          <VenueIcon size={30} strokeWidth={1.5} aria-hidden="true" />
                        )}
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

        {section === 'demandes' && <section className="mt-4">
          <div className="flex items-end justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-widest text-stone-400">Demandes</h2>
            <p className="text-[11px] font-semibold text-stone-400">Les 100 plus récentes</p>
          </div>

          <div className="mt-2 flex gap-1 overflow-x-auto rounded-xl border border-stone-200 bg-white p-1">
            {([
              ['all', 'Toutes', requests.length],
              ['pending', 'À confirmer', requests.filter((r) => r.status === 'pending').length],
              ['confirmed', 'Confirmées', requests.filter((r) => r.status === 'confirmed').length],
              ['completed', 'Terminées', requests.filter((r) => r.status === 'completed').length],
              ['closed', 'Annulées', requests.filter((r) => ['declined', 'cancelled_by_client', 'cancelled_by_provider'].includes(r.status)).length],
            ] as const).map(([key, label, total]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                aria-pressed={filter === key}
                className={`inline-flex min-h-8 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 text-[11px] font-bold transition-colors ${
                  filter === key ? 'bg-orange-600 text-white' : 'text-stone-600 hover:bg-stone-50'
                }`}
              >
                {label}
                <span className={`rounded-full px-1.5 text-[10px] font-bold tabular-nums ${filter === key ? 'bg-white/20' : 'bg-stone-100 text-stone-500'}`}>
                  {total}
                </span>
              </button>
            ))}
          </div>

          {requestsError ? (
            <p role="alert" className="mt-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              {requestsError}
            </p>
          ) : requests.length === 0 ? (
            <p className="mt-2 rounded-xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-500">
              Aucune demande pour le moment.
            </p>
          ) : filteredRequests.length === 0 ? (
            <p className="mt-2 rounded-xl border border-dashed border-stone-300 bg-white p-5 text-center text-xs font-semibold text-stone-500">
              Aucune demande dans cette catégorie.
            </p>
          ) : (
            <ul className="mt-2 space-y-2">
              {filteredRequests.map((request) => (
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

                  {staff.length > 0 && (
                    <label className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-stone-600">
                      <Users size={12} className="text-orange-500" /> Collaborateur
                      <select
                        value={request.staff_id || ''}
                        disabled={pending}
                        onChange={(event) =>
                          run(() => assignServiceStaffAction(storeId, request.id, event.target.value || null))
                        }
                        className="rounded-lg border border-stone-300 bg-white px-2 py-1 text-[11px] font-bold text-stone-700 disabled:opacity-50"
                      >
                        <option value="">Non assigné</option>
                        {staff
                          .filter((member) => member.active || member.id === request.staff_id)
                          .map((member) => (
                            <option key={member.id} value={member.id}>
                              {member.name}
                            </option>
                          ))}
                      </select>
                      {request.staff_name && (
                        <span className="text-[10px] font-semibold text-stone-400">assigné à {request.staff_name}</span>
                      )}
                    </label>
                  )}

                  {request.proposed_at && request.status === 'pending' && (
                    <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] font-semibold text-amber-800">
                      Autre date proposée au client :{' '}
                      {new Date(request.proposed_at).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })}
                      <span className="ml-1 font-normal">En attente de sa réponse.</span>
                    </p>
                  )}

                  {request.cancellation_reason && (
                    <p className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-stone-50 p-2 text-[11px] text-stone-600">
                      <span className="font-bold">Motif :</span> {request.cancellation_reason}
                    </p>
                  )}

                  {request.note && (
                    <p className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-stone-50 p-2 text-xs text-stone-600">
                      {request.note}
                    </p>
                  )}

                  {request.review_rating && (
                    <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5">
                      <p className="text-[11px] font-bold text-amber-800">
                        Avis du client : {request.review_rating}/5
                      </p>
                      {request.review_comment && (
                        <p className="mt-0.5 whitespace-pre-wrap break-words text-[11px] text-amber-800">
                          {request.review_comment}
                        </p>
                      )}
                      {request.review_reply ? (
                        <p className="mt-1 whitespace-pre-wrap break-words rounded-lg bg-white/70 p-2 text-[11px] text-stone-700">
                          <span className="font-bold">Votre réponse :</span> {request.review_reply}
                        </p>
                      ) : replyTarget === request.id ? (
                        <form
                          className="mt-1.5 space-y-1.5"
                          onSubmit={(event) => {
                            event.preventDefault();
                            run(async () => {
                              const result = await replyServiceReviewAction(storeId, request.id, replyText);
                              if (result.success) {
                                setReplyTarget(null);
                                setReplyText('');
                              }
                              return result;
                            });
                          }}
                        >
                          <textarea
                            required
                            minLength={2}
                            maxLength={2000}
                            value={replyText}
                            onChange={(event) => setReplyText(event.target.value)}
                            placeholder="Réponse publique à cet avis"
                            className={fieldClass}
                          />
                          <div className="flex gap-2">
                            <button
                              disabled={pending}
                              className="rounded-lg bg-orange-600 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50"
                            >
                              Publier la réponse
                            </button>
                            <button
                              type="button"
                              onClick={() => setReplyTarget(null)}
                              className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-[11px] font-bold text-stone-600"
                            >
                              Fermer
                            </button>
                          </div>
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setReplyTarget(request.id);
                            setReplyText('');
                          }}
                          className="mt-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-[11px] font-bold text-amber-800"
                        >
                          Répondre à cet avis
                        </button>
                      )}
                    </div>
                  )}

                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {request.status === 'pending' && (
                      <>
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => run(() => transitionServiceRequestAction(request.id, request.status, 'confirmed'))}
                          className="rounded-lg bg-orange-600 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50"
                        >
                          Confirmer
                        </button>
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => {
                            setCancelReason('');
                            setCancelTarget({ id: request.id, status: request.status, next: 'declined', action: 'Refuser la demande' });
                          }}
                          className="rounded-lg border border-stone-300 px-3 py-1.5 text-[11px] font-bold text-stone-600 disabled:opacity-50"
                        >
                          Refuser
                        </button>
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => {
                            setProposeId(proposeId === request.id ? null : request.id);
                            setProposeDate('');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-3 py-1.5 text-[11px] font-bold text-stone-600 disabled:opacity-50"
                        >
                          <CalendarPlus size={12} /> Proposer une date
                        </button>
                      </>
                    )}
                    {request.status === 'confirmed' && (
                      <>
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => run(() => transitionServiceRequestAction(request.id, request.status, 'completed'))}
                          className="rounded-lg bg-orange-600 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50"
                        >
                          Terminer
                        </button>
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => {
                            setCancelReason('');
                            setCancelTarget({ id: request.id, status: request.status, next: 'cancelled_by_provider', action: 'Annuler le rendez-vous' });
                          }}
                          className="rounded-lg border border-stone-300 px-3 py-1.5 text-[11px] font-bold text-stone-600 disabled:opacity-50"
                        >
                          Annuler
                        </button>
                      </>
                    )}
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

                  {proposeId === request.id && (
                    <form
                      className="mt-2 space-y-2 rounded-lg border border-stone-200 bg-stone-50 p-2.5"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const value = proposeDate ? new Date(proposeDate).toISOString() : '';
                        run(async () => {
                          const result = await proposeServiceDateAction(request.id, request.status, value);
                          if (result.success) {
                            setProposeId(null);
                            setProposeDate('');
                          }
                          return result;
                        });
                      }}
                    >
                      <label className="block text-[11px] font-bold text-stone-700">
                        Autre date à proposer
                        <input
                          type="datetime-local"
                          required
                          value={proposeDate}
                          onChange={(event) => setProposeDate(event.target.value)}
                          className={fieldClass}
                        />
                      </label>
                      <p className="text-[11px] text-stone-500">
                        La demande reste à confirmer : le client accepte la date, puis vous confirmez le créneau.
                      </p>
                      <div className="flex gap-2">
                        <button
                          disabled={pending}
                          className="rounded-lg bg-orange-600 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50"
                        >
                          Envoyer la proposition
                        </button>
                        <button
                          type="button"
                          onClick={() => setProposeId(null)}
                          className="rounded-lg border border-stone-300 px-3 py-1.5 text-[11px] font-bold text-stone-600"
                        >
                          Fermer
                        </button>
                      </div>
                    </form>
                  )}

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

        {section === 'disponibilites' && (
          <>
            <AvailabilityPanel storeId={storeId} />
            <section className="mt-4 rounded-xl border border-stone-200 bg-white p-3">
              <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-stone-400">
                <Users size={13} /> Équipe
              </h2>
              <p className="mt-1 text-[11px] leading-relaxed text-stone-500">
                Ajoutez les personnes qui tiennent les rendez-vous. Sans collaborateur, la boutique reste une seule
                ressource : le comportement ne change pas.
              </p>
              {staff.length === 0 ? (
                <p className="mt-2 rounded-lg bg-stone-50 p-2.5 text-[11px] font-semibold text-stone-500">
                  Aucun collaborateur déclaré.
                </p>
              ) : (
                <ul className="mt-2 space-y-1.5">
                  {staff.map((member) => (
                    <li
                      key={member.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-100 bg-stone-50/60 px-2.5 py-2"
                    >
                      <span className="text-[12px] font-bold text-stone-800">
                        {member.name}
                        <span className="ml-2 text-[10px] font-semibold uppercase tracking-wide text-stone-400">
                          {member.active ? 'actif' : 'en pause'} · {member.appointments} à venir
                        </span>
                      </span>
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() =>
                          run(async () => {
                            const result = await setServiceStaffActiveAction(storeId, member.id, !member.active);
                            if (result.success) loadStaff();
                            return result;
                          })
                        }
                        className="rounded-lg border border-stone-300 px-2.5 py-1 text-[10px] font-bold text-stone-600 disabled:opacity-50"
                      >
                        {member.active ? 'Mettre en pause' : 'Réactiver'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <form
                className="mt-2 flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  run(async () => {
                    const result = await createServiceStaffAction(storeId, newStaffName);
                    if (result.success) {
                      setNewStaffName('');
                      loadStaff();
                    }
                    return result;
                  });
                }}
              >
                <input
                  required
                  maxLength={60}
                  value={newStaffName}
                  onChange={(event) => setNewStaffName(event.target.value)}
                  placeholder="Prénom du collaborateur"
                  className="min-w-0 flex-1 rounded-lg border border-stone-300 px-2.5 py-1.5 text-sm focus:border-orange-500 focus:outline-none"
                />
                <button
                  disabled={pending}
                  className="rounded-lg bg-orange-600 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50"
                >
                  Ajouter
                </button>
              </form>
            </section>
          </>
        )}

        {section === 'agenda' && <section className="mt-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-widest text-stone-400">Agenda</h2>
            <a
              href="/api/services/agenda.ics"
              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-stone-700 transition-colors hover:border-orange-300 hover:text-orange-700"
            >
              <Download size={13} /> Exporter .ics
            </a>
          </div>
          <p className="mt-1 text-[11px] font-semibold text-stone-400">Rendez-vous confirmés à venir</p>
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
                      {item.staff_name ? ` · ${item.staff_name}` : ''}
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

      {cancelTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-stone-900/50 sm:items-center sm:p-4"
          onClick={() => !pending && setCancelTarget(null)}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              run(async () => {
                const result = await transitionServiceRequestAction(
                  cancelTarget.id,
                  cancelTarget.status,
                  cancelTarget.next,
                  cancelReason,
                );
                if (result.success) {
                  setCancelTarget(null);
                  setCancelReason('');
                }
                return result;
              });
            }}
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-lg rounded-t-2xl bg-white sm:rounded-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-stone-100 px-4 py-3">
              <div>
                <h2 className="text-base font-bold text-stone-900">{cancelTarget.action}</h2>
                <p className="mt-0.5 text-xs text-stone-500">
                  Le motif est enregistré dans l’historique et reste visible par le client.
                </p>
              </div>
              <button
                type="button"
                disabled={pending}
                onClick={() => setCancelTarget(null)}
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
                minLength={5}
                maxLength={2000}
                value={cancelReason}
                onChange={(event) => setCancelReason(event.target.value)}
                className={fieldClass}
              />
            </label>
            <div className="flex gap-2 border-t border-stone-100 px-4 py-3">
              <button
                disabled={pending}
                className="flex-1 rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
              >
                Confirmer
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
                  Catégorie (facultatif)
                  <select
                    className={fieldClass}
                    value={form.categoryId || ''}
                    onChange={(event) => field('categoryId', event.target.value || null)}
                  >
                    <option value="">Sans catégorie</option>
                    {categories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-semibold text-stone-700">
                  Acompte (facultatif)
                  <input
                    className={fieldClass}
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    value={form.depositPct ?? ''}
                    onChange={(event) =>
                      field('depositPct', event.target.value === '' ? null : Number(event.target.value))
                    }
                    placeholder="0 = aucun paiement en ligne"
                  />
                  <span className="mt-1 block text-[10px] font-normal leading-relaxed text-stone-500">
                    Part du prix réglée en ligne à la confirmation. Le solde se règle directement auprès du
                    prestataire ; aucun remboursement automatique n’est promis.
                  </span>
                </label>

                <div className="sm:col-span-2 rounded-xl border border-stone-200 bg-stone-50/60 p-2.5">
                  <p className="text-xs font-semibold text-stone-700">Visuel de la prestation (facultatif)</p>
                  <p className="mt-0.5 text-[11px] text-stone-500">PNG, JPEG, WebP ou GIF · 5 Mo maximum.</p>
                  <div className="mt-2 flex items-center gap-2">
                    {form.imageUrl ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={form.imageUrl}
                          alt=""
                          className="h-14 w-20 rounded-lg border border-stone-200 object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => field('imageUrl', null)}
                          className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-[11px] font-bold text-stone-600"
                        >
                          Retirer
                        </button>
                      </>
                    ) : null}
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-stone-700">
                      {imageBusy ? 'Envoi…' : form.imageUrl ? 'Remplacer' : 'Choisir une image'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="hidden"
                        disabled={imageBusy}
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          if (file) pickImage(file);
                          event.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>

                <div className="sm:col-span-2 rounded-xl border border-stone-200 bg-stone-50/60 p-2.5">
                  <p className="text-xs font-semibold text-stone-700">Description riche (facultatif)</p>
                  <p className="mt-0.5 text-[11px] text-stone-500">
                    Mêmes blocs que les produits : titres, paragraphes, listes et images, affichés sur la page de la
                    prestation.
                  </p>
                  <div className="mt-2">
                    <DescriptionBlocksEditor value={descriptionBlocks} onChange={setDescriptionBlocks} />
                  </div>
                </div>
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
