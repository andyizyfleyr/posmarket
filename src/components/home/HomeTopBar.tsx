'use client';

import { useEffect, useMemo, useState } from 'react';
import { HOME_CONTAINER } from './home-ui';

/**
 * Bandeau d'annonces (40 px) au-dessus de l'en-tête.
 *
 * Trois messages qui tournent toutes les 6 s, plus un compte à rebours sur la
 * fin de journée — « commandez avant 18 h, livraison express le jour même ».
 * Purement décoratif : il ne capture aucun clic en dehors de ses liens.
 */

const ANNOUNCEMENTS = [
  {
    emoji: '⚡',
    text: 'Livraison express à Cotonou — commandez avant 18 h, livré le jour même',
    href: null,
  },
  {
    emoji: '🏷️',
    text: 'Prix de gros dès 12 pièces sur les produits marqués « Vente en gros »',
    href: null,
  },
  {
    emoji: '🔒',
    text: 'Paiement Mobile Money sécurisé — Mobile Money, carte ou espèces à la livraison',
    href: null,
  },
] as const;

/** Secondes restantes avant 18 h (heure locale), plancher à 0. */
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
  const countdown = useMemo(
    () => (remaining === null ? null : formatCountdown(remaining)),
    [remaining],
  );

  return (
    <div
      className="relative z-[1100] bg-[#222222] text-white"
      // 40 px de haut, jamais plus : c'est un bandeau, pas un bloc de contenu.
      style={{ minHeight: 40 }}
    >
      <div className={`${HOME_CONTAINER} flex h-10 items-center justify-between gap-4`}>
        <p
          className="flex min-w-0 items-center gap-2 text-[12px] font-normal leading-none text-white/90"
          // Les annonces changent toutes les 6 s : on les annonce poliment pour
          // les lecteurs d'écran, sans interrompre la saisie en cours.
          aria-live="polite"
        >
          <span aria-hidden="true">{current.emoji}</span>
          <span className="truncate">{current.text}</span>
        </p>

        <div className="flex shrink-0 items-center gap-3 text-[12px] text-white/70">
          <span className="hidden items-center gap-1 sm:flex">
            <span className="text-white/50">Offres express&nbsp;:</span>
            {/* Largeur réservée : le compte à rebours apparaît après l'hydratation. */}
            <span className="min-w-[52px] font-semibold tabular-nums text-white">
              {countdown ?? '—'}
            </span>
          </span>
          <span className="hidden h-3 w-px bg-white/20 sm:block" aria-hidden="true" />
          <button
            type="button"
            className="rounded px-1 py-1 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            aria-label="Changer de langue — Français"
          >
            FR
          </button>
          <span className="h-3 w-px bg-white/20" aria-hidden="true" />
          <button
            type="button"
            className="rounded px-1 py-1 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            aria-label="Changer de devise — Franc CFA"
          >
            FCFA
          </button>
        </div>
      </div>
    </div>
  );
}
