'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Banknote,
  ChevronLeft,
  ChevronRight,
  Headphones,
  Package,
  Pause,
  Play,
  Truck,
  Waypoints,
} from 'lucide-react';
import { HOME_CONTAINER } from './home-ui';
import {
  DeliveryArt,
  PaymentArt,
  SupportArt,
  TrackingArt,
  WholesaleArt,
} from './hero-illustrations';

export interface HeroSlide {
  id: string;
  /** Petit intitulé au-dessus du titre. */
  eyebrow: string;
  /** Première ligne du titre. */
  title: string;
  /** Fin de phrase mise en avant, en orange. */
  accent: string;
  /** Complément d'information, réservé aux écrans larges. */
  subtitle: string;
  cta: { label: string; href: string };
  /** Illustration vectorielle associée (aucune image bitmap). */
  art: 'livraison' | 'gros' | 'paiement' | 'suivi' | 'aide';
}

/** Illustration et pictogramme associés à chaque diapositive. */
const ART: Record<
  HeroSlide['art'],
  { Illustration: (props: { className?: string }) => React.JSX.Element; Icon: typeof Truck }
> = {
  livraison: { Illustration: DeliveryArt, Icon: Truck },
  gros: { Illustration: WholesaleArt, Icon: Package },
  paiement: { Illustration: PaymentArt, Icon: Banknote },
  suivi: { Illustration: TrackingArt, Icon: Waypoints },
  aide: { Illustration: SupportArt, Icon: Headphones },
};

interface HomeHeroProps {
  slides: HeroSlide[];
  onNavigate: (href: string) => void;
}

const AUTOPLAY_MS = 7000;

/**
 * Bandeau de tête de l'accueil — **entièrement vectoriel**.
 *
 * Le texte est du texte HTML et l'illustration est un SVG inline : plus rien
 * n'est peint dans une image, donc tout reste net, sélectionnable, traduisible
 * et cliquable, du petit téléphone à l'écran 4K.
 *
 * - hauteur maîtrisée (≈ 170 px sur mobile contre 280 px avant) : les premiers
 *   produits remontent au-dessus de la ligne de flottaison ;
 * - défilement automatique **uniquement sur écran large** et si l'utilisateur
 *   n'a pas désactivé les animations ; arrêté au survol, au focus et à la
 *   demande (bouton pause) ;
 * - balayage tactile, flèches clavier, puces de 32 px de haut.
 */
export function HomeHero({ slides, onNavigate }: HomeHeroProps) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [autoPlay, setAutoPlay] = useState(false);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);

  const go = useCallback(
    (next: number) => {
      if (slides.length === 0) return;
      setIndex(((next % slides.length) + slides.length) % slides.length);
    },
    [slides.length],
  );

  // Le défilement automatique n'est activé que sur grand écran, et jamais
  // contre la préférence système « réduire les animations ».
  useEffect(() => {
    const query = window.matchMedia('(min-width: 768px) and (prefers-reduced-motion: no-preference)');
    const apply = () => setAutoPlay(query.matches);
    apply();
    query.addEventListener('change', apply);
    return () => query.removeEventListener('change', apply);
  }, []);

  useEffect(() => {
    if (!autoPlay || paused || slides.length <= 1) return;
    const timer = window.setInterval(() => {
      setIndex((current) => (current + 1) % slides.length);
    }, AUTOPLAY_MS);
    return () => window.clearInterval(timer);
  }, [autoPlay, paused, slides.length]);

  if (slides.length === 0) return null;

  return (
    <section
      aria-roledescription="carrousel"
      aria-label="Offres du moment"
      className="bg-white"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          go(index + 1);
        }
        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          go(index - 1);
        }
      }}
    >
      <div className={`${HOME_CONTAINER} pt-2 pb-0.5 lg:pt-3`}>
        {/* Mobile : le bandeau couvre toute la largeur de l'écran, sans marge
            latérale ni coin arrondi ; à partir de sm il rentre dans la grille. */}
        <div className="-mx-4 sm:mx-0">
        <div
          className="relative overflow-hidden rounded-none border-b border-[#f6e3d8] sm:rounded-2xl sm:border"
          style={{ touchAction: 'pan-y' }}
          onTouchStart={(event) => {
            const touch = event.touches[0];
            touchStart.current = { x: touch.clientX, y: touch.clientY };
            swiped.current = false;
          }}
          onTouchMove={(event) => {
            const start = touchStart.current;
            if (!start) return;
            const touch = event.touches[0];
            const dx = touch.clientX - start.x;
            const dy = touch.clientY - start.y;
            if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) swiped.current = true;
          }}
          onTouchEnd={(event) => {
            const start = touchStart.current;
            touchStart.current = null;
            if (!start || !swiped.current) return;
            const delta = event.changedTouches[0].clientX - start.x;
            if (Math.abs(delta) < 40) return;
            go(index + (delta < 0 ? 1 : -1));
          }}
        >
          <div
            className="flex transition-transform duration-500 ease-out motion-reduce:transition-none"
            style={{ transform: `translateX(-${index * 100}%)` }}
          >
            {slides.map((slide, slideIndex) => {
              const active = slideIndex === index;
              const { Illustration, Icon: EyebrowIcon } = ART[slide.art];

              return (
                <div
                  key={slide.id}
                  className="min-w-full"
                  role="group"
                  aria-roledescription="diapositive"
                  aria-label={`${slideIndex + 1} sur ${slides.length}`}
                  aria-hidden={!active}
                >
                  <div className="relative overflow-hidden bg-[radial-gradient(125%_120%_at_100%_0%,#ffe9dc_0%,#fff8f3_52%,#ffffff_100%)]">
                    {/* Illustration vectorielle : posée à droite, elle ne
                        participe pas au flux du texte. */}
                    <div className="pointer-events-none absolute inset-y-0 right-0 flex w-[38%] items-center justify-end pr-1.5 sm:w-[34%] sm:pr-5">
                      <Illustration className="h-full max-h-[160px] w-full" />
                    </div>

                    <div className="relative z-10 flex min-h-[190px] flex-col justify-center px-4 py-4 sm:min-h-[212px] sm:px-8 sm:py-6">
                      <div className="max-w-[60%] sm:max-w-[56%]">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/85 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.07em] text-[#d64000]">
                          <EyebrowIcon size={11} strokeWidth={2.6} aria-hidden="true" />
                          {slide.eyebrow}
                        </span>

                        <p className="mt-2 text-[17px] font-extrabold leading-[1.15] tracking-[-0.01em] text-[#002f34] sm:text-[25px]">
                          {slide.title}
                          <br />
                          <span className="text-[#d64000]">{slide.accent}</span>
                        </p>

                        <p className="mt-1.5 line-clamp-2 text-[10.5px] font-medium leading-snug text-[#5b6b6e] sm:text-[12.5px]">
                          {slide.subtitle}
                        </p>

                        <button
                          type="button"
                          tabIndex={active ? 0 : -1}
                          onClick={() => {
                            if (swiped.current) {
                              swiped.current = false;
                              return;
                            }
                            onNavigate(slide.cta.href);
                          }}
                          className="mt-3 inline-flex h-10 items-center gap-1.5 rounded-full bg-[#d64000] px-4 text-[12.5px] font-bold text-white shadow-[0_8px_18px_-10px_rgba(214,64,0,0.95)] transition-colors hover:bg-[#cc3d00] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000] focus-visible:ring-offset-2 sm:h-11 sm:text-[13px]"
                        >
                          {slide.cta.label}
                          <ArrowRight size={14} strokeWidth={2.6} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {slides.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => go(index - 1)}
                aria-label="Diapositive précédente"
                className="absolute left-3 top-1/2 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/80 text-[#002f34] shadow-sm backdrop-blur transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000] lg:flex"
              >
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => go(index + 1)}
                aria-label="Diapositive suivante"
                className="absolute right-3 top-1/2 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/80 text-[#002f34] shadow-sm backdrop-blur transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000] lg:flex"
              >
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            </>
          )}
        </div>
        </div>

        {slides.length > 1 && (
          <div className="mt-0.5 flex items-center justify-center gap-0.5">
            {slides.map((slide, slideIndex) => (
              <button
                key={slide.id}
                type="button"
                onClick={() => go(slideIndex)}
                aria-label={`Aller à la diapositive ${slideIndex + 1}`}
                aria-current={slideIndex === index}
                className="flex h-8 items-center rounded-full px-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000]"
              >
                <span
                  className={`block rounded-full transition-all duration-300 ${
                    slideIndex === index ? 'h-1.5 w-6 bg-[#d64000]' : 'h-1.5 w-1.5 bg-[#cfcfcf]'
                  }`}
                />
              </button>
            ))}
            {autoPlay && (
              <button
                type="button"
                onClick={() => setPaused((value) => !value)}
                aria-label={paused ? 'Reprendre le défilement' : 'Mettre le carrousel en pause'}
                className="ml-1 flex h-8 w-8 items-center justify-center rounded-full text-[#8a8a8a] transition-colors hover:text-[#d64000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000]"
              >
                {paused ? <Play size={12} aria-hidden="true" /> : <Pause size={12} aria-hidden="true" />}
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
