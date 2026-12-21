'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { HOME_CONTAINER } from './home-ui';

export interface HeroSlide {
  id: string;
  /** Texte lu par les lecteurs d'écran (l'affiche porte déjà son message). */
  alt: string;
  mobile: { src: string; srcSet?: string };
  desktop: { src: string; srcSet?: string };
  /** Destination au clic (interne à la place de marché). */
  href: string;
}

interface HomeHeroProps {
  slides: HeroSlide[];
  onNavigate: (href: string) => void;
}

const AUTOPLAY_MS = 6500;

/**
 * Bandeau carrousel pleine largeur (ratio ≈ 22 %, 320 px maximum).
 *
 * - défilement automatique toutes les 6,5 s, **arrêté** au survol, au focus
 *   clavier et sur demande explicite (bouton pause) — exigence WCAG 2.2.2 ;
 * - flèches et puces accessibles, navigation au clavier (flèches gauche/droite) ;
 * - balayage tactile horizontal sur mobile, sans bloquer le défilement vertical.
 */
export function HomeHero({ slides, onNavigate }: HomeHeroProps) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);

  const go = useCallback(
    (next: number) => {
      if (slides.length === 0) return;
      setIndex(((next % slides.length) + slides.length) % slides.length);
    },
    [slides.length],
  );

  useEffect(() => {
    if (paused || slides.length <= 1) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    const timer = window.setInterval(() => {
      setIndex((current) => (current + 1) % slides.length);
    }, AUTOPLAY_MS);
    return () => window.clearInterval(timer);
  }, [paused, slides.length, index]);

  if (slides.length === 0) return null;

  return (
    <section
      aria-roledescription="carrousel"
      aria-label="Campagnes et offres du moment"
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
      <div className={`${HOME_CONTAINER} py-3 lg:py-4`}>
        <div
          className="relative overflow-hidden rounded-xl bg-[#f5f5f5]"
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
            if (Math.abs(touch.clientX - start.x) > 12 && Math.abs(touch.clientX - start.x) > Math.abs(touch.clientY - start.y)) {
              swiped.current = true;
            }
          }}
          onTouchEnd={(event) => {
            const start = touchStart.current;
            touchStart.current = null;
            if (!start || !swiped.current) return;
            const endX = event.changedTouches[0].clientX;
            const delta = endX - start.x;
            if (Math.abs(delta) < 40) return;
            go(index + (delta < 0 ? 1 : -1));
          }}
        >
          <div
            className="flex transition-transform duration-500 ease-out"
            style={{ transform: `translateX(-${index * 100}%)` }}
          >
            {slides.map((slide, slideIndex) => (
              <div
                key={slide.id}
                className="min-w-full"
                role="group"
                aria-roledescription="diapositive"
                aria-label={`${slideIndex + 1} sur ${slides.length}`}
                aria-hidden={slideIndex !== index}
              >
                <button
                  type="button"
                  tabIndex={slideIndex === index ? 0 : -1}
                  onClick={() => {
                    if (swiped.current) {
                      swiped.current = false;
                      return;
                    }
                    onNavigate(slide.href);
                  }}
                  className="block w-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#d64000]"
                  aria-label={slide.alt}
                >
                  <picture>
                    <source media="(min-width: 1024px)" srcSet={slide.desktop.srcSet || slide.desktop.src} />
                    {/* Le cadre épouse le ratio réel de l'affiche servie : 720 × 560
                        sur mobile et tablette, 1504 × 340 au-delà. Un 16/9 forcé
                        rognait 28 % de la hauteur de l'affiche mobile — le texte
                        du haut et du bas disparaissait. */}
                    <img
                      src={slide.mobile.src}
                      srcSet={slide.mobile.srcSet}
                      alt=""
                      width={720}
                      height={560}
                      loading={slideIndex === 0 ? 'eager' : 'lazy'}
                      fetchPriority={slideIndex === 0 ? 'high' : 'auto'}
                      decoding="async"
                      className="block aspect-[720/560] h-auto w-full object-cover lg:aspect-[1504/340] lg:max-h-[320px]"
                    />
                  </picture>
                </button>
              </div>
            ))}
          </div>

          {slides.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => go(index - 1)}
                aria-label="Campagne précédente"
                className="absolute left-3 top-1/2 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur transition-colors hover:bg-black/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white lg:flex"
              >
                <ChevronLeft size={20} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => go(index + 1)}
                aria-label="Campagne suivante"
                className="absolute right-3 top-1/2 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur transition-colors hover:bg-black/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white lg:flex"
              >
                <ChevronRight size={20} aria-hidden="true" />
              </button>

              {/* Sur mobile, les puces sont sous l'affiche : posées dessus, elles
                  masquaient la dernière ligne de l'affiche. */}
              <div className="mt-2 flex items-center justify-center gap-2 lg:absolute lg:bottom-2.5 lg:left-1/2 lg:mt-0 lg:-translate-x-1/2 lg:rounded-full lg:bg-black/25 lg:px-2.5 lg:py-1 lg:backdrop-blur-sm">
                {slides.map((slide, slideIndex) => (
                  <button
                    key={slide.id}
                    type="button"
                    onClick={() => go(slideIndex)}
                    aria-label={`Aller à la campagne ${slideIndex + 1}`}
                    aria-current={slideIndex === index}
                    className={`h-1.5 rounded-full transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000] lg:focus-visible:ring-white ${
                      slideIndex === index
                        ? 'w-5 bg-[#d64000] lg:bg-white'
                        : 'w-1.5 bg-[#c9c9c9] hover:bg-[#b0b0b0] lg:bg-white/55 lg:hover:bg-white/80'
                    }`}
                  />
                ))}
                <button
                  type="button"
                  onClick={() => setPaused((value) => !value)}
                  aria-label={paused ? 'Reprendre le défilement' : 'Mettre le carrousel en pause'}
                  className="ml-1 flex h-5 w-5 items-center justify-center text-[#767676] transition-colors hover:text-[#d64000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d64000] lg:text-white/80 lg:hover:text-white lg:focus-visible:ring-white"
                >
                  {paused ? <Play size={10} aria-hidden="true" /> : <Pause size={10} aria-hidden="true" />}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
