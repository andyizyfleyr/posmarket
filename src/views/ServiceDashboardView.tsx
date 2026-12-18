'use client';

import React from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CalendarClock,
  CalendarDays,
  Clock,
  ExternalLink,
  Eye,
  Home,
  MapPin,
  MessageSquareText,
  Plus,
  Sparkles,
  Video,
} from 'lucide-react';
import { formatNumber } from '@/utils';
import { durationLabel, priceLabel, statusLabels, statusTones, venueLabels } from '@/lib/services/ui';
import type { Appointment, ManagedOffering, ManagedRequest } from '@/components/services/ServicesManager';

/**
 * Tableau de bord d'une boutique Services.
 *
 * Les boutiques Shop et Resto gardent leur tableau de bord (ventes, panier
 * moyen, stock) : il n'est pas modifié. Une boutique Services n'a ni panier ni
 * stock, elle a des rendez-vous et des demandes — d'où cet écran séparé, monté
 * uniquement quand `business_type === 'service'`.
 */

interface ServiceDashboardViewProps {
  storeName?: string;
  storeSlug?: string;
  storeViews?: number;
  offerings: ManagedOffering[];
  requests: ManagedRequest[];
  agenda: Appointment[];
}

const panelClass =
  'min-w-0 rounded-xl border border-[#e4e6eb] bg-white p-3 shadow-[0_1px_2px_rgba(0,0,0,0.06)] sm:p-5';

const venueIcons = { provider: MapPin, customer: Home, remote: Video, agreed: MessageSquareText } as const;

const dayLabel = (value: string) =>
  new Date(value).toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: 'short' });

const timeLabel = (value: string) =>
  new Date(value).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

export default function ServiceDashboardView({
  storeName,
  storeSlug,
  storeViews = 0,
  offerings,
  requests,
  agenda,
}: ServiceDashboardViewProps) {
  const pending = requests.filter((request) => request.status === 'pending');
  const activeOfferings = offerings.filter((offering) => offering.active);
  const nextAppointments = agenda.slice(0, 5);
  const recentRequests = requests.slice(0, 5);
  const catalogue = offerings.slice(0, 6);

  const cards = [
    {
      title: 'Demandes à confirmer',
      value: formatNumber(pending.length),
      icon: CalendarClock,
      hint: pending.length ? 'À traiter' : 'Tout est à jour',
    },
    {
      title: 'Rendez-vous à venir',
      value: formatNumber(agenda.length),
      icon: CalendarDays,
      hint: agenda.length ? 'Confirmés' : 'Aucun planifié',
    },
    {
      title: 'Prestations en ligne',
      value: formatNumber(activeOfferings.length),
      icon: Sparkles,
      hint: offerings.length ? `${offerings.length} au total` : 'Catalogue vide',
    },
    {
      title: 'Vues de la vitrine',
      value: formatNumber(storeViews),
      icon: Eye,
      hint: 'Depuis l’ouverture',
    },
  ];

  return (
    <div className="min-h-0 flex-grow overflow-y-auto bg-gray-50/50 px-1 py-3 sm:px-6 sm:py-5 lg:px-8">
      <div className="mx-auto w-full max-w-[1250px] pb-16">
        <main className="space-y-5">
          <header className="flex flex-wrap items-end justify-between gap-3 px-3 sm:px-0">
            <div className="min-w-0">
              <p className="mb-2 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-orange-600">
                <span className="h-px w-5 bg-orange-400" /> Espace prestataire
              </p>
              <h1 className="break-words text-xl font-extrabold tracking-tight text-[#050505] sm:text-3xl">
                {storeName || 'Mes prestations'}
              </h1>
              <p className="mt-1.5 text-sm text-[#65676b]">
                Vos rendez-vous, vos demandes et votre catalogue au même endroit.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {storeSlug && (
                <a
                  href={`/store/${storeSlug}/services`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[#d8dadf] bg-white px-3.5 text-sm font-bold text-[#4b4f56] transition hover:border-orange-200 hover:text-orange-600"
                >
                  <ExternalLink size={15} /> Ma vitrine
                </a>
              )}
              <Link
                href="/services"
                className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-orange-600 px-3.5 text-sm font-bold text-white transition hover:bg-orange-700"
              >
                <Plus size={15} /> Gérer mes prestations
              </Link>
            </div>
          </header>

          <section aria-label="Indicateurs de l’activité">
            <div className="mb-3 px-3 sm:px-0">
              <h2 className="text-base font-bold text-[#050505] sm:text-lg">Vue d’ensemble</h2>
            </div>
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
              {cards.map((card) => (
                <article
                  key={card.title}
                  className="min-w-0 rounded-xl border border-[#e4e6eb] bg-white p-3 shadow-sm sm:p-5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#65676b] sm:text-sm">{card.title}</span>
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200/90 bg-gradient-to-b from-slate-50 via-zinc-100 to-slate-100 text-slate-800">
                      <card.icon size={14} />
                    </span>
                  </div>
                  <p className="mt-2 break-words text-base font-bold tracking-tight text-[#050505] sm:mt-4 sm:text-2xl">
                    {card.value}
                  </p>
                  <p className="mt-1 text-xs text-[#65676b]">{card.hint}</p>
                </article>
              ))}
            </div>
          </section>

          <div className="grid items-stretch gap-4 md:grid-cols-2">
            <section className={panelClass}>
              <div className="flex items-start justify-between gap-2 border-b border-[#e4e6eb] pb-3">
                <div>
                  <h2 className="text-base font-bold text-[#050505] sm:text-lg">Prochains rendez-vous</h2>
                  <p className="text-sm text-[#65676b]">Créneaux confirmés</p>
                </div>
                <CalendarDays size={20} className="shrink-0 text-[#e55a1b]" />
              </div>
              {nextAppointments.length ? (
                <ul className="mt-2 divide-y divide-[#f0f0f0]">
                  {nextAppointments.map((appointment) => (
                    <li key={appointment.id} className="flex items-start gap-3 py-2.5">
                      <span className="flex w-16 shrink-0 flex-col items-center justify-center rounded-lg border border-orange-100 bg-orange-50 px-1 py-1.5 text-orange-700">
                        <span className="text-[10px] font-bold uppercase">{dayLabel(appointment.requested_at)}</span>
                        <span className="text-xs font-extrabold tabular-nums">{timeLabel(appointment.requested_at)}</span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-xs font-semibold text-[#050505] sm:text-sm">
                          {appointment.snapshot?.name || 'Prestation'}
                        </span>
                        <span className="mt-0.5 block break-words text-xs text-[#65676b]">
                          {appointment.customer_name || 'Client'} ·{' '}
                          {durationLabel(Number(appointment.snapshot?.durationMinutes) || 0)}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="flex flex-col items-center py-8 text-center text-[#65676b]">
                  <Clock size={23} />
                  <p className="mt-2 text-sm">Aucun rendez-vous à venir.</p>
                </div>
              )}
              <Link
                href="/services/agenda"
                className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-[#e55a1b] hover:underline"
              >
                Voir l’agenda complet <ArrowRight size={13} />
              </Link>
            </section>

            <section className={panelClass}>
              <div className="flex items-start justify-between gap-2 border-b border-[#e4e6eb] pb-3">
                <div>
                  <h2 className="text-base font-bold text-[#050505] sm:text-lg">Demandes récentes</h2>
                  <p className="text-sm text-[#65676b]">Les dernières réservations reçues</p>
                </div>
                <CalendarClock size={20} className="shrink-0 text-blue-500" />
              </div>
              {recentRequests.length ? (
                <ul className="mt-2 divide-y divide-[#f0f0f0]">
                  {recentRequests.map((request) => (
                    <li key={request.id} className="flex items-start gap-3 py-2.5">
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-xs font-semibold text-[#050505] sm:text-sm">
                          {request.snapshot?.name || 'Prestation'}
                        </span>
                        <span className="mt-0.5 block break-words text-xs text-[#65676b]">
                          {request.customer_name || 'Client'} ·{' '}
                          {request.requested_at
                            ? new Date(request.requested_at).toLocaleDateString('fr-FR', {
                                day: '2-digit',
                                month: 'short',
                              })
                            : 'Date à convenir'}
                        </span>
                      </span>
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusTones[request.status]}`}
                      >
                        {statusLabels[request.status]}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="flex flex-col items-center py-8 text-center text-[#65676b]">
                  <CalendarClock size={23} />
                  <p className="mt-2 text-sm">Aucune demande pour le moment.</p>
                </div>
              )}
              <Link
                href="/services/demandes"
                className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-[#e55a1b] hover:underline"
              >
                Traiter les demandes <ArrowRight size={13} />
              </Link>
            </section>
          </div>

          <section className={panelClass}>
            <div className="flex items-start justify-between gap-2 border-b border-[#e4e6eb] pb-3">
              <div>
                <h2 className="text-base font-bold text-[#050505] sm:text-lg">Votre catalogue</h2>
                <p className="text-sm text-[#65676b]">Prestations visibles sur votre vitrine</p>
              </div>
              <Sparkles size={20} className="shrink-0 text-[#e55a1b]" />
            </div>
            {catalogue.length ? (
              <ul className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-3">
                {catalogue.map((offering) => {
                  const VenueIcon = venueIcons[offering.venue];
                  return (
                    <li
                      key={offering.id}
                      className="min-w-0 rounded-lg border border-[#e4e6eb] bg-white p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="min-w-0 break-words text-xs font-bold text-[#050505] sm:text-sm">
                          {offering.name}
                        </p>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            offering.active ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-100 text-stone-600'
                          }`}
                        >
                          {offering.active ? 'En ligne' : 'En pause'}
                        </span>
                      </div>
                      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-semibold text-[#65676b]">
                        <span className="inline-flex items-center gap-1">
                          <Clock size={11} /> {durationLabel(offering.duration_minutes)}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <VenueIcon size={11} /> {venueLabels[offering.venue]}
                        </span>
                      </p>
                      <p className="mt-2 text-sm font-bold text-[#050505]">
                        {priceLabel(offering.price_type, offering.price_xof)}
                      </p>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="flex flex-col items-center py-8 text-center text-[#65676b]">
                <Sparkles size={23} />
                <p className="mt-2 text-sm">Votre catalogue est vide.</p>
                <Link
                  href="/services"
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3 py-2 text-xs font-bold text-white"
                >
                  <Plus size={14} /> Créer une prestation
                </Link>
              </div>
            )}
          </section>
        </main>
      </div>
    </div>
  );
}
