'use client';

import { useEffect, useMemo, useState } from 'react';
import { ShieldCheck, Tag, Truck, type LucideIcon } from 'lucide-react';
import { HOME_CONTAINER } from './home-ui';

/**
 * Bandeau d'annonces (40 px au minimum) au-dessus de l'en-tête.
 *
 * Trois messages qui tournent toutes les 6 s, plus un compte à rebours sur la
 * fin de journée — « commandez avant 18 h, livraison express le jour même ».
 * Purement décoratif : il ne capture aucun clic.
 *
 * Les messages n'ont pas de version « courte » distincte : sur un écran
 * étroit, le texte passe simplement à la ligne (deux lignes au maximum) au
 * lieu d'être tronqué, pour ne jamais cacher une information.
 */

const ANNOUNCEMENTS: Array<{ icon: LucideIcon; text: string }> = [
  {
    icon: Truck,
    text: 'Livraison express à Cotonou avant 18 h, livré le jour même',
  },
  {
    icon: Tag,
    text: 'Prix de gros dès 12 pièces sur les produits marqués',
  },
  {
    icon: ShieldCheck,
    text: 'Paiement Mobile Money sécurisé, espèces à la livraison',
  },
];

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
  /**
   * `null` au premier rendu : la valeur dépend de l'heure et du fuseau du
   * visiteur, donc du client seulement. La calculer pendant le rendu serveur
   * produisait un écart d'hydratation (le serveur est en UTC, Cotonou en UTC+1).
   */
  const [remaining, setRemaining] = useState<number | null>(null);

  useEffect(() => {
    const rotate = window.setInterval(() => {
      setIndex((i) => (i + 1) % ANNOUNCEMENTS.length);
    }, 6000);
    return () => window.clearInterval(rotate);
  }, []);

  useEffect(() => {
    const update = () => setRemaining(msUntilCutoff());
    update();
    const tick = window.setInterval(update, 30_000);
    return () => window.clearInterval(tick);
  }, []);

  const current = ANNOUNCEMENTS[index];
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
        <p
          className="flex min-w-0 items-start gap-2 text-[12px] leading-snug text-white/90"
          // Les annonces changent toutes les 6 s : on les annonce poliment pour
          // les lecteurs d'écran, sans interrompre la saisie en cours.
          aria-live="polite"
        >
          <CurrentIcon size={14} className="mt-[1px] shrink-0 text-white/70" aria-hidden="true" />
          <span className="line-clamp-2 sm:line-clamp-1">{current.text}</span>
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
