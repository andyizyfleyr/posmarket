'use client';

import { useEffect, useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  CalendarClock,
  Check,
  Home,
  MapPin,
  MessageSquareText,
  Star,
  Video,
  X,
} from 'lucide-react';
import { createServiceRequestAction } from '@/app/actions/services';
import { listServiceSlotsAction } from '@/app/actions/service-availability';
import ProductCard from '@/components/ProductCard';
import StoreProfileHeader from '@/components/store/StoreProfileHeader';
import type { Product } from '@/types';
import { trackOnceForSession, VIEWED_STORES_KEY } from '@/lib/view-tracking';

export type PublicOffering = {
  terms_version: string;
  id: string;
  name: string;
  description: string;
  description_rich: string | null;
  included: string;
  excluded: string;
  duration_minutes: number;
  venue: 'provider' | 'customer' | 'remote' | 'agreed';
  price_type: 'fixed' | 'from' | 'quote';
  price_xof: number | null;
  cancellation_policy: string;
  image_url?: string | null;
  category_id?: string | null;
  deposit_pct?: number | null;
};

export type ServiceReviewItem = {
  request_id: string;
  rating: number;
  comment: string;
  provider_reply: string | null;
  created_at: string;
  customer_name: string | null;
  service_name: string | null;
};

export type PublicStore = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  country?: string | null;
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
  // Prix 0 : la prestation est offerte, on ne laisse pas « 0 FCFA » à l'écran.
  if (!offering.price_xof) return 'Gratuit';
  const amount = `${offering.price_xof.toLocaleString('fr-FR')} FCFA`;
  return offering.price_type === 'from' ? `dès ${amount}` : amount;
};

const durationLabel = (minutes: number) => {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest}` : `${hours} h`;
};

/**
 * Les prestations n'ont pas de visuel : la couverture est un aplat de marque
 * stable (dérivé du nom) avec l'icône du lieu. Elle est passée comme contenu
 * superposé de la carte produit, qui reste le composant unique d'affichage.
 */
const COVERS = [
  'from-orange-200/70 via-orange-50 to-white text-orange-600',
  'from-amber-200/70 via-amber-50 to-white text-amber-600',
  'from-stone-200 via-stone-100 to-white text-stone-600',
  'from-rose-200/70 via-rose-50 to-white text-rose-600',
  'from-sky-200/70 via-sky-50 to-white text-sky-700',
  'from-emerald-200/70 via-emerald-50 to-white text-emerald-700',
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
  reviews,
  categories = [],
  activeCategory = '',
}: {
  store: PublicStore;
  offerings: PublicOffering[];
  error?: string;
  reviews?: { average: number | null; count: number; items: ServiceReviewItem[] };
  /** Catégories réellement utilisées par les prestations de la boutique. */
  categories?: { slug: string; name: string }[];
  activeCategory?: string;
}) {
  const [selected, setSelected] = useState<PublicOffering | null>(null);
  const [date, setDate] = useState('');
  const [slotDate, setSlotDate] = useState('');
  const [slot, setSlot] = useState('');
  const [slots, setSlots] = useState<{ start: string; end: string }[]>([]);
  const [hasAvailability, setHasAvailability] = useState<boolean | null>(null);
  const [slotLoading, setSlotLoading] = useState(false);
  const [note, setNote] = useState('');
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(false);
  const [pending, startTransition] = useTransition();

  // Même comptage de vues que la boutique publique : une visite comptée par
  // onglet, sinon le compteur affiché restait figé à zéro côté prestations.
  useEffect(() => {
    if (!store.id || !trackOnceForSession(VIEWED_STORES_KEY, store.id)) return;
    // Import à la demande : le module de comptage n'entre pas dans le bundle
    // initial de la page prestations.
    void import('@/supabase-api').then((mod) => mod.incrementStoreViews(store.id));
  }, [store.id]);

  const sorted = useMemo(
    () => [...offerings].sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    [offerings],
  );

  function openRequest(offering: PublicOffering) {
    setSelected(offering);
    setDate('');
    setSlotDate('');
    setSlot('');
    setSlots([]);
    setHasAvailability(null);
    setNote('');
    setMessage('');
  }

  /**
   * Charge les créneaux libres du jour choisi.
   *
   * Tant que le prestataire n'a publié aucun horaire, la vitrine garde le
   * champ date libre de la V1 : le client n'est jamais bloqué par un agenda
   * vide, il propose simplement un moment.
   */
  function loadSlots(offeringId: string, value: string) {
    setSlotDate(value);
    setSlot('');
    if (!value) {
      setSlots([]);
      setHasAvailability(null);
      return;
    }
    setSlotLoading(true);
    void listServiceSlotsAction(offeringId, value).then((result) => {
      setSlotLoading(false);
      if (!result.success) {
        setMessage(result.error || 'Créneaux indisponibles.');
        setSlots([]);
        setHasAvailability(null);
        return;
      }
      setMessage('');
      setSlots(result.slots || []);
      setHasAvailability(result.hasAvailability);
    });
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const parsed = slot ? new Date(slot) : date ? new Date(date) : null;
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
        setSlotDate('');
        setSlot('');
        setSlots([]);
        setHasAvailability(null);
        setNote('');
        setSent(true);
      } else {
        setMessage(result.error || 'Impossible d’envoyer la demande.');
      }
    });
  }

  return (
    <div className="min-h-screen bg-white pb-16">
      <div className="mx-auto w-full max-w-[1000px] px-4 pt-3 sm:px-6 sm:pt-4">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-500 hover:text-brand"
        >
          <ArrowLeft size={14} /> Retour à l’accueil
        </Link>

        <div className="mt-2 md:mt-3">
          <StoreProfileHeader
            className="-mx-4 md:mx-0"
            name={store.name}
            logo={store.logo}
            verified={store.verified}
            description={store.description}
            country={store.country ?? null}
            stats={[
              { label: `Prestation${sorted.length > 1 ? 's' : ''}`, value: sorted.length, icon: 'basket' },
              { label: 'Vues', value: store.views, icon: 'eye' },
            ]}
          />
        </div>

        {sent && (
          <p className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">
            <Check size={16} className="mt-0.5 shrink-0" />
            Demande envoyée. Le prestataire doit la confirmer ; la date proposée n’est pas encore réservée.
          </p>
        )}

        <div className="mt-4 flex items-center justify-between gap-3 border-b-2 border-gray-900 pb-2">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-gray-900">
            <CalendarClock size={16} aria-hidden="true" /> Prestations
          </h2>
          <Link
            href="/mes-prestations"
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand hover:underline"
          >
            Suivre mes demandes
          </Link>
        </div>

        {categories.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Link
              href={`/store/${store.slug}/services`}
              aria-current={!activeCategory ? 'page' : undefined}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                !activeCategory
                  ? 'border-orange-600 bg-orange-600 text-white'
                  : 'border-gray-200 bg-white text-gray-600 hover:border-orange-300'
              }`}
            >
              Toutes
            </Link>
            {categories.map((category) => (
              <Link
                key={category.slug}
                href={`/store/${store.slug}/services?categorie=${encodeURIComponent(category.slug)}`}
                aria-current={activeCategory === category.slug ? 'page' : undefined}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                  activeCategory === category.slug
                    ? 'border-orange-600 bg-orange-600 text-white'
                    : 'border-gray-200 bg-white text-gray-600 hover:border-orange-300'
                }`}
              >
                {category.name}
              </Link>
            ))}
          </div>
        )}

        {error ? (
          <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </p>
        ) : sorted.length === 0 ? (
          <p className="mt-4 rounded-xl border border-gray-200 bg-white p-6 text-center text-sm text-gray-500">
            Ce prestataire n’a pas encore publié de prestation.
          </p>
        ) : (
          /* Une prestation par ligne sur mobile, trois sur desktop. */
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {sorted.map((offering) => {
              const VenueIcon = venueIcons[offering.venue];
              // La carte produit est réutilisée telle quelle : seule la source
              // des données change (prestation au lieu d'article).
              const asProduct = {
                id: offering.id,
                name: offering.name,
                price: offering.price_xof ?? 0,
                image: '',
                // Stock élevé : la carte produit n'affiche ainsi aucun badge
                // de rupture ou de stock faible, hors sujet pour une prestation.
                stock: 999,
                storeId: '',
                storeSlug: store.slug,
                salesCount: 0,
                rating: 0,
                reviewCount: 0,
              } as unknown as Product;
              return (
                <ProductCard
                  key={offering.id}
                  product={asProduct}
                  /* Comme un produit : la carte mène à la page de la
                     prestation, le bouton ouvre la demande rapide. */
                  href={`/store/${store.slug}/services/${offering.id}`}
                  onAddToCart={() => openRequest(offering)}
                  actionAriaLabel={`Demander la prestation ${offering.name}`}
                  linkAriaLabel={`${offering.name}, ${priceLabel(offering)}`}
                  priceLabel={priceLabel(offering)}
                  secondaryLine={
                    <span className="flex min-w-0 items-center gap-1 truncate text-[9.5px] text-gray-500">
                      <VenueIcon size={9} strokeWidth={2.6} className="shrink-0" />
                      <span className="truncate">{venueLabels[offering.venue]}</span>
                      <span className="mx-0.5 h-[9px] w-px shrink-0 bg-gray-300" />
                      <span className="shrink-0">
                        {offering.price_type === 'quote' ? 'Devis sur mesure' : 'Sur rendez-vous'}
                      </span>
                    </span>
                  }
                  mediaOverlay={
                    <span
                      className={`pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden bg-gradient-to-br ${coverFor(offering.name)}`}
                      aria-hidden="true"
                    >
                      {offering.image_url ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={offering.image_url}
                          alt=""
                          loading="lazy"
                          className="absolute inset-0 h-full w-full object-cover"
                        />
                      ) : (
                        <VenueIcon size={44} strokeWidth={1.25} />
                      )}
                      <span className="absolute bottom-1.5 left-1.5 rounded-md bg-white/90 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-gray-700 shadow-sm">
                        {durationLabel(offering.duration_minutes)}
                      </span>
                    </span>
                  }
                  className="rounded-lg border border-gray-100 bg-white p-2 md:rounded-xl"
                />
              );
            })}
          </div>
        )}

        {reviews && reviews.count > 0 && (
          <section className="mt-4 rounded-xl border border-gray-200 bg-white p-3 sm:p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-widest text-gray-400">Avis clients</h2>
              <p className="inline-flex items-center gap-1 text-[11px] font-bold text-gray-700">
                {reviews.average !== null ? (
                  <>
                    <Star size={12} className="text-amber-500" fill="currentColor" strokeWidth={0} />
                    {reviews.average.toFixed(1)}/5 · {reviews.count} avis
                  </>
                ) : (
                  `${reviews.count} avis`
                )}
              </p>
            </div>
            <ul className="mt-2 space-y-2">
              {reviews.items.slice(0, 8).map((review) => (
                <li key={review.request_id} className="rounded-lg border border-gray-100 bg-gray-50/60 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-bold text-gray-800">
                      {review.customer_name || 'Client'} · {review.service_name || 'Prestation'}
                    </p>
                    <p className="shrink-0 text-[11px] font-bold text-amber-600">
                      {'★'.repeat(review.rating)}
                    </p>
                  </div>
                  {review.comment && (
                    <p className="mt-1 whitespace-pre-wrap break-words text-xs text-gray-600">{review.comment}</p>
                  )}
                  {review.provider_reply && (
                    <p className="mt-1 whitespace-pre-wrap break-words rounded-md bg-white p-2 text-[11px] text-gray-700">
                      <span className="font-bold">Réponse du prestataire :</span> {review.provider_reply}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        <p className="mt-4 flex items-start gap-2 rounded-xl bg-gray-50 p-3 text-[11px] leading-relaxed text-gray-600">
          <CalendarClock size={14} className="mt-0.5 shrink-0 text-brand" />
          La date est une proposition : le prestataire confirme le rendez-vous. Aucun paiement n’est demandé sur
          cette page.
        </p>
      </div>

      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-gray-900/50 p-0 sm:items-center sm:p-4"
          onClick={() => !pending && setSelected(null)}
        >
          <form
            onSubmit={submit}
            onClick={(event) => event.stopPropagation()}
            className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white sm:rounded-2xl"
            aria-label={`Demande de prestation ${selected.name}`}
          >
            <div className="sticky top-0 flex items-start justify-between gap-3 border-b border-gray-100 bg-white px-4 py-3">
              <div className="min-w-0">
                <h2 className="break-words text-base font-bold text-gray-950">{selected.name}</h2>
                <p className="mt-0.5 text-xs font-semibold text-gray-500">
                  {priceLabel(selected)} · {durationLabel(selected.duration_minutes)} · {venueLabels[selected.venue]}
                </p>
              </div>
              <button
                type="button"
                disabled={pending}
                onClick={() => setSelected(null)}
                className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100"
                aria-label="Fermer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3 px-4 py-4">
              <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-gray-600">
                {selected.description}
              </p>

              <section className="rounded-xl bg-gray-50 p-3 text-xs text-gray-600">
                <p className="whitespace-pre-wrap break-words">{selected.included}</p>
                {selected.excluded && (
                  <p className="mt-2 whitespace-pre-wrap break-words text-gray-500">
                    <span className="font-semibold text-gray-700">Non inclus : </span>
                    {selected.excluded}
                  </p>
                )}
              </section>

              <label className="block text-xs font-semibold text-gray-700">
                Jour souhaité <span className="font-normal text-gray-400">(facultatif)</span>
                <input
                  type="date"
                  value={slotDate}
                  min={new Date().toISOString().slice(0, 10)}
                  onChange={(event) => loadSlots(selected.id, event.target.value)}
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-normal text-gray-900 focus:border-brand focus:outline-none"
                />
              </label>

              {slotLoading && <p className="text-xs font-semibold text-gray-500">Recherche des créneaux libres…</p>}

              {!slotLoading && hasAvailability && slots.length > 0 && (
                <fieldset>
                  <legend className="text-xs font-semibold text-gray-700">Créneau libre</legend>
                  <div className="mt-1 grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                    {slots.map((item) => {
                      const label = new Date(item.start).toLocaleTimeString('fr-FR', {
                        hour: '2-digit',
                        minute: '2-digit',
                      });
                      const active = slot === item.start;
                      return (
                        <button
                          key={item.start}
                          type="button"
                          onClick={() => setSlot(item.start)}
                          aria-pressed={active}
                          className={`rounded-lg border px-2 py-2 text-xs font-bold transition-colors ${
                            active
                              ? 'border-orange-600 bg-orange-600 text-white'
                              : 'border-gray-300 bg-white text-gray-700 hover:border-orange-300'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-1 text-[11px] text-gray-500">
                    Créneaux calculés sur les horaires du prestataire, hors rendez-vous déjà pris.
                  </p>
                </fieldset>
              )}

              {!slotLoading && hasAvailability && slots.length === 0 && slotDate && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
                  Aucun créneau libre ce jour-là. Choisissez une autre date.
                </p>
              )}

              {!slotLoading && hasAvailability === false && (
                <label className="block text-xs font-semibold text-gray-700">
                  Heure souhaitée <span className="font-normal text-gray-400">(le prestataire confirmera)</span>
                  <input
                    type="datetime-local"
                    value={date}
                    onChange={(event) => setDate(event.target.value)}
                    className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-normal text-gray-900 focus:border-brand focus:outline-none"
                  />
                </label>
              )}

              <label className="block text-xs font-semibold text-gray-700">
                Précisions
                <textarea
                  maxLength={2000}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="Adresse, besoin particulier, question sur le tarif"
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-normal text-gray-900 focus:border-brand focus:outline-none"
                />
              </label>

              {!!selected.deposit_pct && selected.price_xof ? (
                <p className="rounded-lg border border-orange-200 bg-orange-50 p-3 text-xs text-orange-900">
                  <span className="font-semibold">Acompte de {selected.deposit_pct} % à la confirmation :</span>{' '}
                  {Math.ceil((selected.price_xof * selected.deposit_pct) / 100).toLocaleString('fr-FR')} FCFA en
                  ligne si le prestataire active le paiement. Le solde se règle directement auprès du prestataire.
                </p>
              ) : (
                <p className="rounded-lg border border-gray-200 p-3 text-xs text-gray-600">
                  Aucun paiement en ligne n’est demandé : le règlement se fait directement auprès du prestataire.
                </p>
              )}

              <p className="rounded-lg border border-gray-200 p-3 text-xs text-gray-600">
                <span className="font-semibold text-gray-800">Annulation : </span>
                <span className="whitespace-pre-wrap break-words">{selected.cancellation_policy}</span>
              </p>

              {message && (
                <p role="alert" className="rounded-lg bg-red-50 p-2.5 text-xs font-semibold text-red-700">
                  {message}
                </p>
              )}
            </div>

            <div className="sticky bottom-0 flex gap-2 border-t border-gray-100 bg-white px-4 py-3">
              <button
                disabled={pending}
                className="flex-1 rounded-xl bg-brand px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
              >
                {pending ? 'Envoi…' : selected.price_type === 'quote' ? 'Demander un devis' : 'Envoyer la demande'}
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => setSelected(null)}
                className="rounded-xl border border-gray-300 px-4 py-2.5 text-sm font-semibold text-gray-700"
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
