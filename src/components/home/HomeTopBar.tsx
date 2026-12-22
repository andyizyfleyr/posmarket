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
 * Neuf promesses défilent toutes les 4,2 s. Pas de compte à rebours : la
 * phrase dispose de toute la largeur.
 *
 * Les textes sont volontairement longs (35 à 43 caractères) et composés en
 * capitales : les capitales occupent plus de largeur à taille égale, ce qui
 * permet aux phrases d'aller jusqu'au bout du bandeau noir, y compris sur un
 * téléphone, sans grossir la police. Chaque phrase est mesurée pour tenir sur
 * une seule ligne de 360 px à 12,5 px ; `truncate` reste en filet de sécurité,
 * jamais de deuxième ligne qui ferait grandir le bandeau.
 */

const TRUST_PHRASES: Array<{ icon: LucideIcon; text: string }> = [
  { icon: Banknote, text: 'Paiement à la livraison, sans avance' },
  { icon: Truck, text: 'Livré le jour même à Cotonou avant 18 h' },
  { icon: ShieldCheck, text: 'Vendeurs vérifiés et boutiques notées' },
  { icon: MapPin, text: 'Livrée au Bénin, Togo et Côte d’Ivoire' },
  { icon: Package, text: 'Colis suivis du vendeur à votre porte' },
  { icon: Store, text: 'Retrait en boutique, près de chez vous' },
  { icon: Headphones, text: 'Support 7j/7, réponse dans la journée' },
  { icon: ShoppingCart, text: 'Des milliers de produits, un seul panier' },
  { icon: Zap, text: 'Commandez en 2 minutes, payez après' },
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
      style={{ minHeight: 44 }}
    >
      <div className={`${HOME_CONTAINER} flex min-h-11 items-center py-1.5`}>
        {/* Le texte change toutes les 4 s : pas de `aria-live`, sinon un lecteur
            d'écran relirait une promesse neuf fois par minute. */}
        <p className="flex min-w-0 flex-1 items-center gap-2.5 text-[12.5px] uppercase leading-none tracking-[0.01em] text-white min-[360px]:text-[13.5px] sm:text-[15px]">
          <CurrentIcon
            size={17}
            strokeWidth={2}
            className="shrink-0 text-[#f56b2a]"
            aria-hidden="true"
          />
          <span
            className={`truncate whitespace-nowrap font-medium tracking-[0.01em] transition-opacity motion-reduce:transition-none ${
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
