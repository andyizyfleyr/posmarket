'use client';

import { useEffect, useState } from 'react';
import {
  Banknote,
  Headphones,
  MapPin,
  Package,
  ShieldCheck,
  ShoppingCart,
  Store,
  Truck,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { HOME_CONTAINER } from './home-ui';

/**
 * Bandeau de confiance (40 px) au-dessus de l'en-tête.
 *
 * Neuf promesses vérifiables défilent toutes les 4,2 s. Plus de compte à
 * rebours : la phrase occupe toute la largeur, y compris la place qu'occupait
 * l'heure à droite.
 *
 * Les textes sont calibrés pour tenir sur UNE seule ligne, même sur un écran
 * de 320 px : au-delà d'environ 34 caractères, la ligne serait coupée. La
 * troncature reste en filet de sécurité (jamais de deuxième ligne, qui
 * ferait grandir le bandeau et pousserait l'en-tête).
 */

const TRUST_PHRASES: Array<{ icon: LucideIcon; text: string }> = [
  { icon: Banknote, text: 'Paiement à la livraison' },
  { icon: Truck, text: 'Livré le jour même à Cotonou' },
  { icon: ShieldCheck, text: 'Vendeurs vérifiés' },
  { icon: MapPin, text: 'Livraison Bénin, Togo, Côte d’Ivoire' },
  { icon: Package, text: 'Colis suivis de bout en bout' },
  { icon: Store, text: 'Retrait possible en boutique' },
  { icon: Headphones, text: 'Support client 7j/7' },
  { icon: ShoppingCart, text: 'Tout le marché, un seul panier' },
  { icon: Zap, text: 'Commandez en 2 minutes' },
];

/** Durée du fondu entre deux phrases, en millisecondes. */
const FADE_MS = 220;

export function HomeTopBar() {
  const [index, setIndex] = useState(0);
  /** Vrai pendant le fondu de sortie, avant l'échange de phrase. */
  const [fading, setFading] = useState(false);
  /** Les animations désactivées figent le bandeau sur la première phrase. */
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => setReduceMotion(query.matches);
    apply();
    query.addEventListener('change', apply);
    return () => query.removeEventListener('change', apply);
  }, []);

  useEffect(() => {
    if (reduceMotion) return;
    let swap: number | undefined;
    const rotate = window.setInterval(() => {
      setFading(true);
      swap = window.setTimeout(() => {
        setIndex((i) => (i + 1) % TRUST_PHRASES.length);
        setFading(false);
      }, FADE_MS);
    }, 4200);
    return () => {
      window.clearInterval(rotate);
      if (swap) window.clearTimeout(swap);
    };
  }, [reduceMotion]);

  const current = TRUST_PHRASES[index];
  const CurrentIcon = current.icon;

  return (
    <div
      className="relative z-[1100] bg-[#222222] text-white"
      // 40 px : c'est un bandeau, pas un bloc de contenu.
      style={{ minHeight: 40 }}
    >
      <div className={`${HOME_CONTAINER} flex min-h-10 items-center py-1.5`}>
        {/* Le texte change toutes les 4 s : pas de `aria-live`, sinon un lecteur
            d'écran relirait une promesse neuf fois par minute. */}
        <p className="flex min-w-0 flex-1 items-center gap-2 text-[12px] leading-none text-white/90">
          <CurrentIcon size={14} className="shrink-0 text-white/70" aria-hidden="true" />
          <span
            className={`truncate whitespace-nowrap transition-opacity motion-reduce:transition-none ${
              fading ? 'opacity-0' : 'opacity-100'
            }`}
            style={{ transitionDuration: `${FADE_MS}ms` }}
          >
            {current.text}
          </span>
        </p>
      </div>
    </div>
  );
}
