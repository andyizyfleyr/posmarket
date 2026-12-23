'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { CalendarDays, Check, MapPin, Store } from 'lucide-react';
import { needsNoOptimization } from '@/lib/imageOptimizer';
import { SocialIcon } from './SocialIcon';
import type { SocialNetwork } from '@/lib/social-links';

/**
 * En-tête de boutique public, calqué sur le profil X (Twitter) mais compact :
 * photo de couverture plein cadre, avatar rond à cheval sur la couverture,
 * nom en gras avec badge bleu, @identifiant, bio limitée à deux lignes
 * (« Voir plus »), lieu et date d'arrivée, puis les compteurs de la boutique.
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
  // « A rejoint » seul n'a pas d'objet : on garde la même information
  // (mois + année) sous une formulation française correcte.
  return `Membre depuis ${JOINED_FORMAT.format(date)}`;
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
  /** Photo de couverture (couverture choisie, sinon produit, sinon logo). */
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
  const joinedLabel = formatJoined(joinedAt);
  const [expanded, setExpanded] = useState(false);
  const [clipped, setClipped] = useState(false);
  const descriptionRef = useRef<HTMLParagraphElement | null>(null);

  // « Voir plus » n'apparaît que si la bio dépasse réellement deux lignes.
  useEffect(() => {
    const element = descriptionRef.current;
    if (!element || expanded) return;
    setClipped(element.scrollHeight - element.clientHeight > 1);
  }, [description, expanded]);

  return (
    <section
      aria-label={`Profil de ${name}`}
      className={`relative overflow-hidden bg-white md:rounded-2xl md:border md:border-[#eff3f4] ${className}`}
    >
      {/* Photo de couverture plein cadre, comme sur un profil X. */}
      <div className="relative h-20 w-full overflow-hidden bg-[#cfd9de] sm:h-24 md:h-32">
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

      <div className="px-3 pb-3 md:px-5">
        {/* Avatar à cheval sur la couverture. */}
        <div className="-mt-6 md:-mt-8">
          <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-full bg-[#eff3f4] ring-[3px] ring-white md:h-16 md:w-16 md:ring-4">
            {logo ? (
              <Image
                src={logo}
                alt={`Logo de ${name}`}
                fill
                sizes="(min-width: 768px) 64px, 48px"
                className="object-cover"
                unoptimized={needsNoOptimization(logo)}
              />
            ) : (
              <span className="flex h-full w-full items-center justify-center text-[#536471]">
                <Store size={20} strokeWidth={1.5} aria-hidden="true" />
              </span>
            )}
          </div>
        </div>

        <h1 className="mt-1.5 flex min-w-0 items-center gap-1 text-[17px] font-extrabold leading-[1.2] tracking-[-0.01em] text-[#0f1419] md:text-[19px]">
          <span className="min-w-0 break-words">{name}</span>
          {verified && (
            <span
              role="img"
              aria-label="Boutique vérifiée"
              className="inline-flex h-[15px] w-[15px] shrink-0 items-center justify-center rounded-full bg-[#1d9bf0] md:h-[17px] md:w-[17px]"
            >
              <Check size={9} strokeWidth={4} className="text-white" aria-hidden="true" />
            </span>
          )}
        </h1>

        {handle && (
          <p className="mt-0.5 truncate text-[13px] leading-[17px] text-[#536471]">@{handle}</p>
        )}

        {description && (
          <div className="mt-1.5">
            <p
              ref={descriptionRef}
              className={`whitespace-pre-line break-words text-[13px] leading-[17px] text-[#0f1419] ${
                expanded ? '' : 'line-clamp-2'
              }`}
            >
              {description}
            </p>
            {(clipped || expanded) && (
              <button
                type="button"
                onClick={() => setExpanded((value) => !value)}
                className="mt-0.5 text-[13px] leading-[17px] font-normal text-[#536471] transition-colors hover:text-[#0f1419] hover:underline"
              >
                {expanded ? 'Voir moins' : 'Voir plus'}
              </button>
            )}
          </div>
        )}

        {(location || joinedLabel) && (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] leading-[17px] text-[#536471]">
            {location && (
              <span className="flex min-w-0 items-center gap-1">
                <MapPin size={14} aria-hidden="true" className="shrink-0" />
                <span className="min-w-0 break-words">{location}</span>
              </span>
            )}
            {joinedLabel && (
              <span className="flex items-center gap-1">
                <CalendarDays size={14} aria-hidden="true" className="shrink-0" />
                {joinedLabel}
              </span>
            )}
          </div>
        )}

        {socials.length > 0 && (
          <div
            className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] leading-[17px]"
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
                <SocialIcon network={network.key} className="h-3.5 w-3.5 shrink-0" />
                {network.label}
              </a>
            ))}
          </div>
        )}

        {stats.length > 0 && (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[13px] leading-[17px] text-[#536471]">
            {stats.map((stat) => (
              <span key={stat.label} className="flex items-center gap-1">
                <span className="font-bold text-[#0f1419]">{compactFormat.format(stat.value)}</span>
                {stat.label}
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
