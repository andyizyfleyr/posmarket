'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  CalendarClock,
  Check,
  ChevronRight,
  Clock,
  Copy,
  Home,
  MapPin,
  MessageSquareText,
  Share2,
  ShieldCheck,
  Star,
  Video,
} from 'lucide-react';
import ProductCard from '@/components/ProductCard';
import StoreProfileHeader from '@/components/store/StoreProfileHeader';
import { ProductDescription } from '@/components/storefront/ProductDescription';
import { createServiceRequestAction } from '@/app/actions/services';
import { listServiceSlotsAction } from '@/app/actions/service-availability';
import type { PublicOffering, PublicStore, ServiceReviewItem } from '@/components/services/ServiceCatalog';
import type { Product } from '@/types';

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

const durationLabel = (minutes: number) => {
  if (!minutes) return 'Durée libre';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest}` : `${hours} h`;
};

const priceLabel = (offering: Pick<PublicOffering, 'price_type' | 'price_xof'>) => {
  if (offering.price_type === 'quote') return 'Sur devis';
  const amount = (offering.price_xof ?? 0).toLocaleString('fr-FR');
  if (!offering.price_xof) return 'Gratuit';
  return offering.price_type === 'from' ? `dès ${amount} FCFA` : `${amount} FCFA`;
};

/**
 * Page d'une prestation.
 *
 * Elle reprend la présentation d'une page produit : même en-tête de boutique,
 * même fil d'Ariane, mêmes cartes pour les autres prestations, et surtout le
 * même composant de description (`ProductDescription`) — une description riche
 * saisie avec l'éditeur des produits s'affiche donc ici sans adaptation.
 */
export default function ServiceDetail({
  store,
  offering,
  others,
  reviews,
}: {
  store: PublicStore;
  offering: PublicOffering;
  others: PublicOffering[];
  reviews: { average: number | null; count: number; items: ServiceReviewItem[] };
}) {
  const VenueIcon = venueIcons[offering.venue];
  const [slotDate, setSlotDate] = useState('');
  const [slot, setSlot] = useState('');
  const [slots, setSlots] = useState<{ start: string; end: string }[]>([]);
  const [hasAvailability, setHasAvailability] = useState<boolean | null>(null);
  const [freeDate, setFreeDate] = useState('');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(false);
  const [pending, startTransition] = useTransition();
  const [copied, setCopied] = useState(false);

  /**
   * Partage sans paramètre de suivi : l'adresse publique de la prestation, qui
   * s'ouvre sans session. Elle est lue au clic, jamais au rendu — sinon le
   * serveur et le navigateur ne produiraient pas le même lien.
   */
  function shareOnWhatsApp() {
    if (typeof window === 'undefined') return;
    const text = `${offering.name} — ${store.name} sur PosMarket\n${window.location.href}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  }

  async function copyLink() {
    if (typeof window === 'undefined') return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Presse-papiers refusé par le navigateur : le lien reste dans la barre
      // d'adresse, aucun message trompeur n'est affiché.
    }
  }

  function loadSlots(value: string) {
    setSlotDate(value);
    setSlot('');
    if (!value) {
      setSlots([]);
      setHasAvailability(null);
      return;
    }
    startTransition(async () => {
      const result = await listServiceSlotsAction(offering.id, value);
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
    const requested = slot || freeDate;
    const parsed = requested ? new Date(requested) : null;
    if (parsed && !Number.isFinite(parsed.getTime())) {
      setMessage('La date choisie est invalide.');
      return;
    }
    setMessage('');
    startTransition(async () => {
      const result = await createServiceRequestAction({
        serviceId: offering.id,
        termsVersion: offering.terms_version,
        requestedAt: parsed ? parsed.toISOString() : null,
        note,
      });
      if (result.success) {
        setSent(true);
        setMessage('');
      } else {
        setMessage(result.error || 'Impossible d’envoyer la demande.');
      }
    });
  }

  return (
    <div className="min-h-screen bg-white pb-16">
      <div className="mx-auto w-full max-w-[1100px] px-4 pt-3 sm:px-6 sm:pt-4">
        <nav aria-label="Fil d’Ariane" className="flex flex-wrap items-center gap-1 text-[11px] font-semibold text-gray-500">
          <Link href="/" className="hover:text-brand">
            Accueil
          </Link>
          <ChevronRight size={11} aria-hidden="true" />
          <Link href={`/store/${store.slug}/services`} className="break-words hover:text-brand">
            {store.name}
          </Link>
          <ChevronRight size={11} aria-hidden="true" />
          <span className="break-words text-gray-700">{offering.name}</span>
        </nav>

        <StoreProfileHeader
          className="mt-2 md:mt-3"
          name={store.name}
          logo={store.logo}
          verified={store.verified}
          description={store.description}
        />

        <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
          <div className="min-w-0">
            <div
              className={`relative flex h-40 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br sm:h-52 ${coverFor(offering.name)}`}
            >
              {offering.image_url ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={offering.image_url}
                  alt={offering.name}
                  className="absolute inset-0 h-full w-full object-cover"
                />
              ) : (
                <VenueIcon size={64} strokeWidth={1.1} aria-hidden="true" />
              )}
              <span className="absolute bottom-2 left-2 rounded-md bg-white/90 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-gray-700 shadow-sm">
                {durationLabel(offering.duration_minutes)}
              </span>
            </div>

            <h1 className="mt-3 break-words text-xl font-bold tracking-tight text-gray-950 sm:text-2xl">
              {offering.name}
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold text-gray-500">
              <span className="inline-flex items-center gap-1">
                <Clock size={12} /> {durationLabel(offering.duration_minutes)}
              </span>
              <span className="inline-flex items-center gap-1">
                <VenueIcon size={12} /> {venueLabels[offering.venue]}
              </span>
              {reviews.average !== null && (
                <span className="inline-flex items-center gap-1 text-amber-600">
                  <Star size={12} fill="currentColor" strokeWidth={0} /> {reviews.average.toFixed(1)}/5 ·{' '}
                  {reviews.count} avis
                </span>
              )}
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={shareOnWhatsApp}
                className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
              >
                <Share2 size={11} /> Partager sur WhatsApp
              </button>
              <button
                type="button"
                onClick={copyLink}
                className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-bold text-gray-600 hover:border-orange-300"
              >
                {copied ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
                {copied ? 'Lien copié' : 'Copier le lien'}
              </button>
            </div>

            <div className="mt-4">
              <ProductDescription
                text={offering.description_rich || offering.description}
                productName={offering.name}
                heading="Description de la prestation"
              />
            </div>

            <section className="mt-5 rounded-xl border border-gray-200 bg-white p-3 sm:p-4">
              <h2 className="text-sm font-bold text-gray-900">Ce qui est inclus</h2>
              <p className="mt-1.5 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-gray-600">
                {offering.included}
              </p>
              {offering.excluded && (
                <>
                  <h2 className="mt-4 text-sm font-bold text-gray-900">Non inclus</h2>
                  <p className="mt-1.5 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-gray-600">
                    {offering.excluded}
                  </p>
                </>
              )}
              <h2 className="mt-4 text-sm font-bold text-gray-900">Conditions d’annulation</h2>
              <p className="mt-1.5 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-gray-600">
                {offering.cancellation_policy}
              </p>
            </section>

            {reviews.count > 0 && (
              <section className="mt-4 rounded-xl border border-gray-200 bg-white p-3 sm:p-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-gray-900">Avis clients</h2>
                  <p className="inline-flex items-center gap-1 text-[11px] font-bold text-gray-700">
                    {reviews.average !== null ? `${reviews.average.toFixed(1)}/5` : ''} · {reviews.count} avis
                  </p>
                </div>
                <ul className="mt-2 space-y-2">
                  {reviews.items.slice(0, 6).map((review) => (
                    <li key={review.request_id} className="rounded-lg border border-gray-100 bg-gray-50/60 p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-bold text-gray-800">
                          {review.customer_name || 'Client'} · {review.service_name || 'Prestation'}
                        </p>
                        <p className="shrink-0 text-[11px] font-bold text-amber-600">{'★'.repeat(review.rating)}</p>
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
          </div>

          <aside className="lg:sticky lg:top-4">
            <div className="rounded-xl border border-gray-200 bg-white p-3 sm:p-4">
              <p className="text-lg font-bold text-gray-950">{priceLabel(offering)}</p>
              <p className="mt-0.5 text-[11px] font-semibold text-gray-500">
                {durationLabel(offering.duration_minutes)} · {venueLabels[offering.venue]}
              </p>
              {offering.deposit_pct && offering.price_xof ? (
                <p className="mt-1.5 rounded-lg border border-orange-200 bg-orange-50 px-2 py-1.5 text-[11px] font-semibold leading-snug text-orange-900">
                  Acompte de {offering.deposit_pct} % à la confirmation (
                  {Math.ceil((offering.price_xof * offering.deposit_pct) / 100).toLocaleString('fr-FR')} FCFA), si le
                  prestataire active le paiement en ligne. Le solde se règle directement auprès du prestataire.
                </p>
              ) : (
                <p className="mt-1.5 text-[11px] leading-snug text-gray-500">
                  Aucun paiement en ligne : le règlement se fait directement auprès du prestataire.
                </p>
              )}

              {sent ? (
                <p role="status" className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
                  Demande envoyée. Le prestataire confirme ou propose une autre date — suivez-la dans « Mes prestations ».
                </p>
              ) : (
                <form onSubmit={submit} className="mt-3 space-y-2.5">
                  <label className="block text-[11px] font-bold text-gray-700">
                    Jour souhaité <span className="font-normal text-gray-400">(facultatif)</span>
                    <input
                      type="date"
                      value={slotDate}
                      min={new Date().toISOString().slice(0, 10)}
                      onChange={(event) => loadSlots(event.target.value)}
                      className="mt-1 w-full rounded-lg border border-gray-300 px-2.5 py-2 text-sm font-normal focus:border-orange-500 focus:outline-none"
                    />
                  </label>

                  {hasAvailability && slots.length > 0 && (
                    <fieldset>
                      <legend className="text-[11px] font-bold text-gray-700">Créneau libre</legend>
                      <div className="mt-1 grid grid-cols-3 gap-1.5">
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
                              className={`rounded-lg border px-2 py-1.5 text-xs font-bold ${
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
                    </fieldset>
                  )}

                  {hasAvailability && slots.length === 0 && slotDate && (
                    <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-800">
                      Aucun créneau libre ce jour-là.
                    </p>
                  )}

                  {hasAvailability === false && (
                    <label className="block text-[11px] font-bold text-gray-700">
                      Heure souhaitée
                      <input
                        type="datetime-local"
                        value={freeDate}
                        onChange={(event) => setFreeDate(event.target.value)}
                        className="mt-1 w-full rounded-lg border border-gray-300 px-2.5 py-2 text-sm font-normal focus:border-orange-500 focus:outline-none"
                      />
                    </label>
                  )}

                  <label className="block text-[11px] font-bold text-gray-700">
                    Précisions
                    <textarea
                      maxLength={2000}
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                      placeholder="Adresse, besoin particulier, question sur le tarif"
                      className="mt-1 w-full rounded-lg border border-gray-300 px-2.5 py-2 text-sm font-normal focus:border-orange-500 focus:outline-none"
                    />
                  </label>

                  {message && (
                    <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-semibold text-red-700">
                      {message}
                    </p>
                  )}

                  <button
                    disabled={pending}
                    className="w-full rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-orange-700 disabled:opacity-50"
                  >
                    {pending ? 'Envoi…' : 'Demander cette prestation'}
                  </button>
                  <p className="flex items-start gap-1.5 text-[10px] leading-relaxed text-gray-500">
                    <CalendarClock size={12} className="mt-0.5 shrink-0 text-orange-500" />
                    La date est une proposition : le prestataire confirme le rendez-vous.
                  </p>
                </form>
              )}

              <Link
                href="/mes-prestations"
                className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-gray-600 hover:text-orange-700"
              >
                <ShieldCheck size={12} /> Suivre mes demandes
              </Link>
            </div>
          </aside>
        </div>

        {others.length > 0 && (
          <section className="mt-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-widest text-gray-400">Autres prestations</h2>
              <span className="flex items-center gap-2">
                <Link
                  href="/prestations"
                  className="text-[11px] font-bold text-gray-500 hover:text-orange-700"
                >
                  Autres prestataires
                </Link>
                <Link
                  href={`/store/${store.slug}/services`}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-gray-500 hover:text-orange-700"
                >
                  <ArrowLeft size={12} /> Toutes les prestations
                </Link>
              </span>
            </div>
            <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {others.map((item) => {
                const Icon = venueIcons[item.venue];
                const asProduct = {
                  id: item.id,
                  name: item.name,
                  price: item.price_xof ?? 0,
                  image: '',
                  stock: 999,
                  storeId: '',
                  storeSlug: store.slug,
                  salesCount: 0,
                  rating: 0,
                  reviewCount: 0,
                } as unknown as Product;
                return (
                  <ProductCard
                    key={item.id}
                    product={asProduct}
                    href={`/store/${store.slug}/services/${item.id}`}
                    onAddToCart={() => undefined}
                    linkAriaLabel={`${item.name}, ${priceLabel(item)}`}
                    actionAriaLabel={`Voir la prestation ${item.name}`}
                    priceLabel={priceLabel(item)}
                    secondaryLine={
                      <span className="flex min-w-0 items-center gap-1 truncate text-[9.5px] text-gray-500">
                        <Icon size={9} strokeWidth={2.6} className="shrink-0" />
                        <span className="truncate">{venueLabels[item.venue]}</span>
                      </span>
                    }
                    mediaOverlay={
                      <span
                        className={`pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden bg-gradient-to-br ${coverFor(item.name)}`}
                        aria-hidden="true"
                      >
                        {item.image_url ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={item.image_url}
                            alt=""
                            loading="lazy"
                            className="absolute inset-0 h-full w-full object-cover"
                          />
                        ) : (
                          <Icon size={40} strokeWidth={1.25} />
                        )}
                      </span>
                    }
                    className="rounded-lg border border-gray-100 bg-white p-2 md:rounded-xl"
                  />
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
