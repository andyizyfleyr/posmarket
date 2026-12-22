'use client';

import { useState } from 'react';
import Image from 'next/image';
import { CalendarDays, Check, MapPin, Share, Store } from 'lucide-react';
import { needsNoOptimization } from '@/lib/imageOptimizer';
import { SocialIcon } from './SocialIcon';
import type { SocialNetwork } from '@/lib/social-links';

/**
 * En-tête de boutique public, calqué sur le profil X (Twitter) :
 * photo de couverture plein cadre, avatar rond à cheval sur la couverture,
 * bouton Partager, nom en gras avec badge bleu, @identifiant, bio, lieu et
 * date d'arrivée, puis les compteurs de la boutique.
 *
 * Source unique : la boutique (produits) et les pages publiques de la boutique
 * affichent exactement le même en-tête.
 */
export type StoreProfileStat = {
  label: string;
  value: number;
};

export type StoreProfileSocial = {
  key: SocialNetwork;
  label: string;
  url: string;
};

/** 39 000 → « 39 k », comme les compteurs compacts d'un réseau social. */
const compactFormat = new Intl.NumberFormat('fr-FR', {
  notation: 'compact',
  maximumFractionDigits: 1,
});

const JOINED_FORMAT = new Intl.DateTimeFormat('fr-FR', {
  month: 'long',
  year: 'numeric',
});

function formatJoined(value?: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return `A rejoint PosMarket en ${JOINED_FORMAT.format(date)}`;
}

export default function StoreProfileHeader({
  name,
  handle,
  logo,
  cover,
  verified = false,
  description,
  location,
  joinedAt,
  socials = [],
  stats = [],
  className = '',
}: {
  name: string;
  /** Identifiant public de la boutique, affiché « @slug ». */
  handle?: string | null;
  logo?: string | null;
  /** Photo de couverture (photo de la boutique, sinon produit, sinon logo). */
  cover?: string | null;
  verified?: boolean;
  description?: string | null;
  location?: string | null;
  /** Date d'ouverture de la boutique, au format ISO. */
  joinedAt?: string | null;
  socials?: StoreProfileSocial[];
  stats?: StoreProfileStat[];
  className?: string;
}) {
  const [shareNote, setShareNote] = useState<string | null>(null);
  const joinedLabel = formatJoined(joinedAt);

  async function handleShare() {
    const url = typeof window === 'undefined' ? '' : window.location.href;
    if (!url) return;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({ title: name, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setShareNote('Lien copié');
      setTimeout(() => setShareNote(null), 2000);
    } catch {
      /* Partage annulé par la personne : rien à signaler. */
    }
  }

  return (
    <section
      aria-label={`Profil de ${name}`}
      className={`relative overflow-hidden bg-white md:rounded-2xl md:border md:border-[#eff3f4] ${className}`}
    >
      {/* Photo de couverture plein cadre, comme sur un profil X. */}
      <div className="relative h-[160px] w-full overflow-hidden bg-[#cfd9de] sm:h-[200px] md:h-[240px]">
        {cover ? (
          <Image
            src={cover}
            alt=""
            aria-hidden="true"
            fill
            priority
            sizes="100vw"
            className="object-cover object-center"
            unoptimized={needsNoOptimization(cover)}
          />
        ) : (
          <div className="h-full w-full bg-gradient-to-br from-[#ffd9c7] via-[#ffe9df] to-[#e6f2f5]" />
        )}
      </div>

      <div className="px-4 md:px-6">
        {/* Avatar à cheval sur la couverture + bouton Partager à droite. */}
        <div className="-mt-[38px] flex items-end justify-between gap-3 md:-mt-[50px]">
          <div className="relative h-[76px] w-[76px] shrink-0 overflow-hidden rounded-full bg-[#eff3f4] ring-4 ring-white md:h-[100px] md:w-[100px]">
            {logo ? (
              <Image
                src={logo}
                alt={`Logo de ${name}`}
                fill
                sizes="(min-width: 768px) 100px, 76px"
                className="object-cover"
                unoptimized={needsNoOptimization(logo)}
              />
            ) : (
              <span className="flex h-full w-full items-center justify-center text-[#536471]">
                <Store size={30} strokeWidth={1.5} aria-hidden="true" />
              </span>
            )}
          </div>

          <div className="relative mb-1 shrink-0">
            <button
              type="button"
              onClick={handleShare}
              aria-label={`Partager la boutique ${name}`}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[#cfd9de] bg-white text-[#0f1419] transition-colors hover:bg-[#f7f9f9] active:bg-[#eff3f4] md:h-10 md:w-10"
            >
              <Share size={18} strokeWidth={2} aria-hidden="true" />
            </button>
            {shareNote && (
              <span
                role="status"
                className="absolute right-0 top-11 whitespace-nowrap rounded-md bg-[#0f1419] px-2 py-1 text-[12px] font-medium text-white"
              >
                {shareNote}
              </span>
            )}
          </div>
        </div>

        <h1 className="mt-2.5 flex min-w-0 items-center gap-1.5 text-[26px] font-extrabold leading-[1.15] tracking-[-0.01em] text-[#0f1419] md:text-[28px]">
          <span className="min-w-0 break-words">{name}</span>
          {verified && (
            <span
              role="img"
              aria-label="Boutique vérifiée"
              className="inline-flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-full bg-[#1d9bf0] md:h-5 md:w-5"
            >
              <Check size={12} strokeWidth={4} className="text-white" aria-hidden="true" />
            </span>
          )}
        </h1>

        {handle && (
          <p className="mt-0.5 truncate text-[15px] leading-5 text-[#536471]">@{handle}</p>
        )}

        {description && (
          <p className="mt-3 max-w-[640px] whitespace-pre-line break-words text-[15px] leading-5 text-[#0f1419]">
            {description}
          </p>
        )}

        {(location || joinedLabel) && (
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[15px] leading-5 text-[#536471]">
            {location && (
              <span className="flex min-w-0 items-center gap-1">
                <MapPin size={18} aria-hidden="true" className="shrink-0" />
                <span className="min-w-0 break-words">{location}</span>
              </span>
            )}
            {joinedLabel && (
              <span className="flex items-center gap-1">
                <CalendarDays size={18} aria-hidden="true" className="shrink-0" />
                {joinedLabel}
              </span>
            )}
          </div>
        )}

        {socials.length > 0 && (
          <div
            className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[15px] leading-5"
            aria-label={`Réseaux sociaux de ${name}`}
          >
            {socials.map((network) => (
              <a
                key={network.key}
                href={network.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${network.label} de ${name} (nouvel onglet)`}
                className="flex items-center gap-1 text-[#1d9bf0] hover:underline"
              >
                <SocialIcon network={network.key} className="h-[18px] w-[18px] shrink-0" />
                {network.label}
              </a>
            ))}
          </div>
        )}

        {stats.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 pb-4 text-[15px] leading-5 text-[#536471]">
            {stats.map((stat) => (
              <span key={stat.label} className="flex items-center gap-1">
                <span className="font-bold text-[#0f1419]">{compactFormat.format(stat.value)}</span>
                {stat.label}
              </span>
            ))}
          </div>
        )}

        {stats.length === 0 && <div className="pb-4" />}
      </div>
    </section>
  );
}
