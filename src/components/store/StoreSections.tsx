'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  MessageCircle,
  ShieldCheck,
  Star,
} from 'lucide-react';
import { needsNoOptimization } from '@/lib/imageOptimizer';
import {
  dayLabel,
  hoursInWeekOrder,
  type StoreAppearance,
  type StoreSection,
} from '@/lib/storeAppearance';
import { ProductTile } from '@/components/storefront/ProductTile';
import type { Product, Review } from '@/types';

/**
 * Sections de boutique — **composant en sommeil**.
 *
 * Depuis la tâche 75, la vitrine publique ne rend plus de sections : le
 * vendeur ne peut plus les créer ni les régler (panneau retiré de l'éditeur),
 * et `StorefrontView` enchaîne directement le catalogue sous l'en-tête. Le
 * fichier est conservé intact — les données `appearance.sections` restent en
 * base — pour pouvoir réactiver le rendu d'un simple import.
 *
 * Sections de boutique.
 *
 * Douze types, un seul rendu : chaque section est un document validé côté
 * serveur, jamais du HTML. Les sections sont rendues au-dessus (`top`) ou
 * au-dessous (`bottom`) du catalogue, dans l'ordre choisi par le vendeur.
 */
export interface StoreSectionsProps {
  sections: StoreSection[];
  zone: 'top' | 'bottom';
  appearance: StoreAppearance;
  slug: string;
  products: Product[];
  reviews: Review[];
  categories: string[];
  onAddToCart?: (product: Product) => void;
  onBuyNow?: (product: Product) => void;
  onOpenProduct?: (product: Product) => void;
  onSelectCategory?: (category: string) => void;
}

/* ------------------------------- Compte à rebours ------------------------------- */

function Countdown({ iso }: { iso: string }) {
  const [label, setLabel] = useState<string | null>(null);

  useEffect(() => {
    const target = Date.parse(iso);
    if (Number.isNaN(target)) return;

    const tick = () => {
      const remaining = target - Date.now();
      if (remaining <= 0) {
        setLabel(null);
        return;
      }
      const days = Math.floor(remaining / 86_400_000);
      const hours = Math.floor((remaining % 86_400_000) / 3_600_000);
      const minutes = Math.floor((remaining % 3_600_000) / 60_000);
      setLabel(days > 0 ? `${days} j ${hours} h` : hours > 0 ? `${hours} h ${minutes} min` : `${minutes} min`);
    };

    tick();
    const timer = window.setInterval(tick, 30_000);
    return () => window.clearInterval(timer);
  }, [iso]);

  if (!label) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 text-[11px] tabular-nums text-white">
      <Clock size={11} aria-hidden="true" />
      {label}
    </span>
  );
}

/* --------------------------------- Horaires --------------------------------- */

function HoursBlock({ appearance }: { appearance: StoreAppearance }) {
  const hours = hoursInWeekOrder(appearance.trust.hours);
  return (
    <ul className="mt-2 space-y-0.5 text-[12.5px] leading-[18px] text-[#444444]">
      {hours.map((entry) => (
        <li key={entry.day} className="flex items-center justify-between gap-3">
          <span className="text-[#666666]">{dayLabel(entry.day)}</span>
          <span className="tabular-nums">{entry.closed ? 'Fermé' : `${entry.open} – ${entry.close}`}</span>
        </li>
      ))}
    </ul>
  );
}

/* -------------------------------- Section ---------------------------------- */

function SectionShell({
  title,
  action,
  children,
}: {
  title?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="store-surface bg-white px-3 py-3 md:px-4 md:py-4">
      {(title || action) && (
        <header className="mb-2 flex items-baseline justify-between gap-3">
          {title && (
            <h2 className="text-[15px] leading-[20px] tracking-[-0.01em] text-[#2e3236] md:text-[16px]">{title}</h2>
          )}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

function HeroSection({ section }: { section: StoreSection }) {
  const slides = section.slides?.length ? section.slides : section.src ? [{ src: section.src, title: '' }] : [];
  const [index, setIndex] = useState(0);
  if (!slides.length) return null;
  const slide = slides[Math.min(index, slides.length - 1)];

  return (
    <section className="store-surface relative overflow-hidden bg-white">
      <div className="relative aspect-[16/9] w-full bg-[#ececec] md:aspect-[21/9]">
        <Image
          src={slide.src}
          alt={slide.title || ''}
          fill
          sizes="(min-width: 768px) 900px, 100vw"
          className="object-cover"
          unoptimized={needsNoOptimization(slide.src)}
          priority={false}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/15 to-transparent" aria-hidden="true" />
        <div className="absolute inset-x-0 bottom-0 p-3 md:p-5">
          {slide.title && (
            <p className="text-[20px] leading-[1.2] tracking-[-0.02em] text-white md:text-[26px]">{slide.title}</p>
          )}
          {section.body && <p className="mt-1 max-w-[46ch] text-[13px] leading-[18px] text-white/85">{section.body}</p>}
          {section.href && (
            <a
              href={section.href}
              className="mt-2.5 inline-flex min-h-9 items-center gap-1.5 rounded-full px-4 text-[13px] font-medium text-white"
              style={{ backgroundColor: 'var(--store-accent)' }}
            >
              Découvrir
              <ArrowRight size={13} aria-hidden="true" />
            </a>
          )}
        </div>
        {slides.length > 1 && (
          <div className="absolute inset-x-0 top-1/2 flex -translate-y-1/2 items-center justify-between px-2">
            <button
              type="button"
              aria-label="Visuel précédent"
              onClick={() => setIndex((value) => (value - 1 + slides.length) % slides.length)}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white/85 text-[#2e3236] shadow-sm"
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Visuel suivant"
              onClick={() => setIndex((value) => (value + 1) % slides.length)}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white/85 text-[#2e3236] shadow-sm"
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
      {slides.length > 1 && (
        <div className="flex justify-center gap-1 py-1.5">
          {slides.map((entry, position) => (
            <span
              key={entry.src}
              className={`h-1.5 rounded-full transition-all ${
                position === index ? 'w-4 bg-[#2e3236]' : 'w-1.5 bg-[#d4d4d4]'
              }`}
              aria-hidden="true"
            />
          ))}
        </div>
      )}
    </section>
  );
}

export function StoreSections({
  sections,
  zone,
  appearance,
  slug,
  products,
  reviews,
  categories,
  onAddToCart,
  onBuyNow,
  onOpenProduct,
  onSelectCategory,
}: StoreSectionsProps) {
  const visible = sections.filter((section) => section.visible && section.zone === zone);
  if (!visible.length) return null;

  return (
    <div className="store-sections space-y-2.5 md:space-y-3">
      {visible.map((section) => {
        switch (section.type) {
          case 'hero':
            return <HeroSection key={section.id} section={section} />;

          case 'selection': {
            const selected = (section.productIds ?? [])
              .map((id) => products.find((product) => product.id === id))
              .filter((product): product is Product => Boolean(product));
            if (!selected.length) return null;
            return (
              <SectionShell
                key={section.id}
                title={section.title || 'Notre sélection'}
                action={
                  <a href={`/${slug}`} className="text-[12px] text-[#666666] hover:text-[#2e3236]">
                    Tout voir
                  </a>
                }
              >
                <div
                  data-section-columns={section.columns ?? 4}
                  className="grid grid-cols-2 gap-2"
                >
                  {selected.map((product) => (
                    <ProductTile
                      key={product.id}
                      product={product}
                      onAddToCart={onAddToCart ? () => onAddToCart(product) : () => {}}
                      onBuyNow={onBuyNow ? () => onBuyNow(product) : undefined}
                      onClick={onOpenProduct ? () => onOpenProduct(product) : undefined}
                    />
                  ))}
                </div>
              </SectionShell>
            );
          }

          case 'categories': {
            if (!categories.length) return null;
            return (
              <SectionShell key={section.id} title={section.title || 'Catégories'}>
                <div className="flex flex-wrap gap-1.5">
                  {categories.slice(0, 12).map((category) => (
                    <button
                      key={category}
                      type="button"
                      onClick={() => onSelectCategory?.(category)}
                      className="inline-flex min-h-8 items-center rounded-full border border-[#e6e6e6] px-3 text-[12px] text-[#333333] transition-colors hover:border-[#2e3236]"
                    >
                      {category}
                    </button>
                  ))}
                </div>
              </SectionShell>
            );
          }

          case 'text':
            return (
              <SectionShell key={section.id} title={section.title}>
                {section.body && (
                  <p className="whitespace-pre-line text-[13px] leading-[19px] text-[#444444]">{section.body}</p>
                )}
              </SectionShell>
            );

          case 'image':
            return (
              <figure key={section.id} className="store-surface overflow-hidden bg-white">
                {section.src && (
                  <div className="relative aspect-[16/9] w-full bg-[#f4f4f4]">
                    <Image
                      src={section.src}
                      alt={section.title || ''}
                      fill
                      sizes="(min-width: 768px) 900px, 100vw"
                      className="object-cover"
                      unoptimized={needsNoOptimization(section.src)}
                    />
                  </div>
                )}
                {(section.title || section.body) && (
                  <figcaption className="px-3 py-2">
                    {section.title && (
                      <span className="block text-[13px] font-medium text-[#2e3236]">{section.title}</span>
                    )}
                    {section.body && <span className="block text-[12px] text-[#666666]">{section.body}</span>}
                  </figcaption>
                )}
              </figure>
            );

          case 'gallery':
            return (
              <SectionShell key={section.id} title={section.title}>
                <div className="grid grid-cols-3 gap-1.5">
                  {(section.images ?? []).map((src) => (
                    <div key={src} className="relative aspect-square overflow-hidden rounded-lg bg-[#f4f4f4]">
                      <Image
                        src={src}
                        alt=""
                        aria-hidden="true"
                        fill
                        sizes="(min-width: 768px) 300px, 33vw"
                        className="object-cover"
                        unoptimized={needsNoOptimization(src)}
                      />
                    </div>
                  ))}
                </div>
              </SectionShell>
            );

          case 'promo': {
            const content = (
              <>
                <span className="min-w-0">
                  {section.title && (
                    <span className="block text-[11px] font-medium uppercase tracking-[0.12em] text-white/70">
                      {section.title}
                    </span>
                  )}
                  <span className="block truncate text-[13px] font-medium">{section.body}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  {section.countdown && <Countdown iso={section.countdown} />}
                  <ArrowRight size={16} aria-hidden="true" />
                </span>
              </>
            );
            const className =
              'flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-white transition-opacity hover:opacity-90';
            const style = { backgroundColor: 'var(--store-accent)' } as const;
            return section.href ? (
              <a key={section.id} href={section.href} className={className} style={style}>
                {content}
              </a>
            ) : (
              <div key={section.id} className={className} style={style}>
                {content}
              </div>
            );
          }

          case 'testimonials': {
            const chosen = (section.reviewIds ?? [])
              .map((id) => reviews.find((review) => review.id === id))
              .filter((review): review is Review => Boolean(review));
            if (!chosen.length) return null;
            return (
              <SectionShell key={section.id} title={section.title || 'Ils ont acheté'}>
                <div className="grid gap-2 sm:grid-cols-3">
                  {chosen.map((review) => (
                    <blockquote key={review.id} className="rounded-xl border border-[#ededed] bg-[#fafafa] p-3">
                      <div className="flex items-center gap-0.5" aria-label={`${review.rating} sur 5`}>
                        {[1, 2, 3, 4, 5].map((star) => (
                          <Star
                            key={star}
                            size={11}
                            className={star <= review.rating ? 'fill-amber-400 text-amber-400' : 'text-[#d8d8d8]'}
                            aria-hidden="true"
                          />
                        ))}
                      </div>
                      <p className="mt-1.5 line-clamp-4 text-[12.5px] leading-[18px] text-[#444444]">{review.comment}</p>
                      <footer className="mt-1.5 text-[11px] text-[#8a8a8a]">{review.author}</footer>
                    </blockquote>
                  ))}
                </div>
              </SectionShell>
            );
          }

          case 'faq':
            return (
              <SectionShell key={section.id} title={section.title || 'Questions fréquentes'}>
                <div className="divide-y divide-[#ededed]">
                  {(section.items ?? []).map((item) => (
                    <details key={item.q} className="group py-2">
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[13px] text-[#2e3236]">
                        {item.q}
                        <ChevronRight
                          size={14}
                          aria-hidden="true"
                          className="shrink-0 text-[#8a8a8a] transition-transform group-open:rotate-90"
                        />
                      </summary>
                      <p className="mt-1 text-[12.5px] leading-[19px] text-[#555555]">{item.a}</p>
                    </details>
                  ))}
                </div>
              </SectionShell>
            );

          case 'payments':
            return (
              <SectionShell key={section.id} title={section.title || 'Moyens de paiement'}>
                <ul className="flex flex-wrap gap-1.5">
                  {(section.methods ?? []).map((method) => (
                    <li
                      key={method}
                      className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[#e6e6e6] px-2.5 text-[12px] text-[#333333]"
                    >
                      <ShieldCheck size={12} aria-hidden="true" className="text-[#8a8a8a]" />
                      {method}
                    </li>
                  ))}
                </ul>
              </SectionShell>
            );

          case 'hoursMap':
            return (
              <SectionShell key={section.id} title={section.title || 'Horaires et accès'}>
                <HoursBlock appearance={appearance} />
                {appearance.trust.mapUrl && (
                  <a
                    href={appearance.trust.mapUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[#e6e6e6] px-3 text-[12.5px] text-[#2e3236]"
                  >
                    <MapPin size={13} aria-hidden="true" />
                    Voir sur la carte
                  </a>
                )}
              </SectionShell>
            );

          case 'whatsappCta': {
            const digits = appearance.trust.whatsapp.replace(/[^\d]/g, '');
            if (digits.length < 8) return null;
            return (
              <SectionShell key={section.id} title={section.title || 'Une question ?'}>
                {section.body && <p className="text-[13px] leading-[19px] text-[#444444]">{section.body}</p>}
                <a
                  href={`https://wa.me/${digits}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-[13px] font-medium text-white"
                  style={{ backgroundColor: 'var(--store-accent)' }}
                >
                  <MessageCircle size={15} aria-hidden="true" />
                  Écrire sur WhatsApp
                </a>
              </SectionShell>
            );
          }

          default:
            return null;
        }
      })}
    </div>
  );
}

export default StoreSections;
