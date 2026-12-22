'use client';

import { useEffect, useMemo, useState } from 'react';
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
 * Bandeau de confiance (40 px au minimum) au-dessus de l'en-tête.
 *
 * Neuf phrases courtes défilent toutes les 4,2 s : ce sont des promesses
 * vérifiables du service (paiement, livraison, vendeurs, support), pas des
 * slogans. Le compte à rebours de droite reste celui du départ de 18 h.
 *
 * Purement décoratif côté navigation : il ne capture aucun clic. Les textes
 * n'ont pas de version « courte » : sur un écran étroit ils passent à la ligne
 * (deux lignes au maximum) plutôt que d'être tronqués.
 */

const TRUST_PHRASES: Array<{ icon: LucideIcon; text: string }> = [
  { icon: Banknote, text: 'Paiement à la livraison' },
  { icon: Truck, text: 'Livraison le jour même à Cotonou' },
  { icon: ShieldCheck, text: 'Vendeurs vérifiés' },
  { icon: MapPin, text: 'Livraison Bénin, Togo, Côte d’Ivoire' },
  { icon: Package, text: 'Colis suivis de bout en bout' },
  { icon: Store, text: 'Retrait possible en boutique' },
  { icon: Headphones, text: 'Support client 7j/7' },
  { icon: ShoppingCart, text: 'Des milliers de produits, un seul panier' },
  { icon: Zap, text: 'Commandez en 2 minutes' },
];

/** Durée du fondu entre deux phrases, en millisecondes. */
const FADE_MS = 220;

/** Millisecondes restantes avant 18 h (heure locale), plancher à 0. */
function msUntilCutoff(): number {
  const now = new Date();
  const cutoff = new Date(now);
  cutoff.setHours(18, 0, 0, 0);
  const diff = cutoff.getTime() - now.getTime();
  return diff > 0 ? diff : 0;
}

function formatCountdown(ms: number): string {
  if (ms <= 0) return 'offre clôturée';
  const totalMinutes = Math.floor(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${hours} h ${minutes.toString().padStart(2, '0')}`;
}

export function HomeTopBar() {
  const [index, setIndex] = useState(0);
  /** Vrai pendant le fondu de sortie, avant l'échange de phrase. */
  const [fading, setFading] = useState(false);
  /** Les animations désactivées figent le bandeau sur la première phrase. */
  const [reduceMotion, setReduceMotion] = useState(false);
  /**
   * `null` au premier rendu : la valeur dépend de l'heure et du fuseau du
   * visiteur, donc du client seulement. La calculer pendant le rendu serveur
   * produisait un écart d'hydratation (le serveur est en UTC, Cotonou en UTC+1).
   */
  const [remaining, setRemaining] = useState<number | null>(null);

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

  useEffect(() => {
    const update = () => setRemaining(msUntilCutoff());
    update();
    const tick = window.setInterval(update, 30_000);
    return () => window.clearInterval(tick);
  }, []);

  const current = TRUST_PHRASES[index];
  const CurrentIcon = current.icon;
  const countdown = useMemo(
    () => (remaining === null ? null : formatCountdown(remaining)),
    [remaining],
  );

  return (
    <div
      className="relative z-[1100] bg-[#222222] text-white"
      // 40 px au minimum : c'est un bandeau, pas un bloc de contenu. S'il doit
      // passer à deux lignes sur un écran étroit, il grandit au lieu de couper.
      style={{ minHeight: 40 }}
    >
      <div className={`${HOME_CONTAINER} flex min-h-10 items-center justify-between gap-3 py-1.5`}>
        {/* Le texte change toutes les 4 s : pas de `aria-live`, sinon un lecteur
            d'écran relirait une promesse publicitaire neuf fois par minute. */}
        {/* Hauteur réservée sur mobile : une phrase longue passe sur deux
            lignes, la suivante sur une seule — sans réserver, le bandeau
            changerait de hauteur toutes les 4 s et pousserait l'en-tête. */}
        <p className="flex min-h-8 min-w-0 items-center gap-2 text-[12px] leading-snug text-white/90 sm:min-h-0">
          <CurrentIcon size={14} className="shrink-0 text-white/70" aria-hidden="true" />
          <span
            className={`line-clamp-2 transition-opacity sm:line-clamp-1 motion-reduce:transition-none ${
              fading ? 'opacity-0' : 'opacity-100'
            }`}
            style={{ transitionDuration: `${FADE_MS}ms` }}
          >
            {current.text}
          </span>
        </p>

        <div className="flex shrink-0 items-center gap-1.5 text-[12px] text-white/70">
          <span className="hidden whitespace-nowrap sm:inline">Offres express&nbsp;:</span>
          {/* Largeur réservée : le compte à rebours apparaît après l'hydratation. */}
          <span className="whitespace-nowrap font-semibold tabular-nums text-white">
            {countdown ?? '—'}
          </span>
        </div>
      </div>
    </div>
  );
}
