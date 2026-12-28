'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { CalendarDays, Check, Clock, MapPin, MessageCircle, ShieldCheck, Store, Truck } from 'lucide-react';
import { needsNoOptimization } from '@/lib/imageOptimizer';
import { SocialIcon } from './SocialIcon';
import type { SocialNetwork } from '@/lib/social-links';
import {
  DEFAULT_APPEARANCE,
  normalizeAppearance,
  type StoreAppearance,
  type StoreBadgeKey,
  type StoreCoverHeight,
} from '@/lib/storeAppearance';

/**
 * En-tête de boutique public.
 *
 * Quatre gabarits, choisis par le vendeur depuis Réglages → Apparence :
 *  - `profile`   : couverture + logo rond à cheval, le gabarit historique ;
 *  - `banner`    : grande bannière, nom et logo posés dessus ;
 *  - `editorial` : pas de photo, nom en grand, ton magazine ;
 *  - `minimal`   : une bande compacte, logo + nom, tout au catalogue.
 *
 * Le poids typographique vient de l'apparence (`light` = 600, `subtle` = 500) :
 * aucun titre n'est en graisse 700 ici.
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
  return `Membre depuis ${JOINED_FORMAT.format(date)}`;
}

const COVER_HEIGHT: Record<StoreCoverHeight, string> = {
  low: 'h-16 sm:h-20 md:h-24',
  medium: 'h-20 sm:h-24 md:h-32',
  high: 'h-28 sm:h-36 md:h-48',
};

const BADGE_ICON: Record<StoreBadgeKey, typeof Truck | null> = {
  delivery: Truck,
  cod: ShieldCheck,
  returns: Clock,
  whatsapp: null,
  verified: Check,
};

const BADGE_LABEL: Record<StoreBadgeKey, string> = {
  delivery: 'Livraison rapide',
  cod: 'Paiement à la livraison',
  returns: 'Retour 7 jours',
  whatsapp: 'Contact WhatsApp',
  verified: 'Boutique vérifiée',
};

function Badges({ badges, light = false }: { badges: StoreBadgeKey[]; light?: boolean }) {
  if (!badges.length) return null;
  return (
    <ul className="mt-2 flex flex-wrap items-center gap-1.5">
      {badges.map((badge) => {
        const Icon = BADGE_ICON[badge];
        return (
          <li
            key={badge}
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
              light
                ? 'border-white/25 bg-white/10 text-white'
                : 'border-[#e6e6e6] bg-[#fafafa] text-[#4a4a4a]'
            }`}
          >
            {Icon ? <Icon size={11} strokeWidth={2} aria-hidden="true" className="shrink-0" /> : null}
            {BADGE_LABEL[badge]}
          </li>
        );
      })}
    </ul>
  );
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
  appearance: appearanceProp,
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
  /** Apparence choisie par le vendeur (facultative : défauts sinon). */
  appearance?: StoreAppearance | null;
}) {
  const appearance = appearanceProp ? normalizeAppearance(appearanceProp) : DEFAULT_APPEARANCE;
  const { template, coverHeight, tagline, badges } = appearance.header;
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

  const showAbout = appearance.layout.showAbout;
  const showStats = appearance.layout.showStats && stats.length > 0;
  const showSocials = appearance.layout.showSocials && socials.length > 0;
  const allBadges: StoreBadgeKey[] =
    verified && !badges.includes('verified') && template !== 'minimal'
      ? [...badges, 'verified']
      : badges;

  const coverBlock = (coverClass: string) => (
    <div className={`relative w-full overflow-hidden bg-[#e9e9e9] ${coverClass}`}>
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
        <div className="h-full w-full bg-gradient-to-br from-[#e9e9e9] via-[#f4f4f4] to-[#eeeeee]" />
      )}
    </div>
  );

  const nameNode = (
    <h1 className="flex min-w-0 items-center gap-1.5 text-[17px] leading-[1.25] tracking-[-0.01em] text-[#111111] md:text-[19px]">
      <span className="min-w-0 break-words">{name}</span>
      {verified && (
        <span
          role="img"
          aria-label="Boutique vérifiée"
          className="inline-flex h-[15px] w-[15px] shrink-0 items-center justify-center rounded-full bg-[#111111] md:h-[17px] md:w-[17px]"
        >
          <Check size={9} strokeWidth={4} className="text-white" aria-hidden="true" />
        </span>
      )}
    </h1>
  );

  const metaNode = (location || joinedLabel) && (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12.5px] leading-[17px] text-[#666666]">
      {location && (
        <span className="flex min-w-0 items-center gap-1">
          <MapPin size={13} aria-hidden="true" className="shrink-0" />
          <span className="min-w-0 break-words">{location}</span>
        </span>
      )}
      {joinedLabel && (
        <span className="flex items-center gap-1">
          <CalendarDays size={13} aria-hidden="true" className="shrink-0" />
          {joinedLabel}
        </span>
      )}
    </div>
  );

  const socialsNode = showSocials && (
    <div
      className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12.5px] leading-[17px]"
      aria-label={`Réseaux sociaux de ${name}`}
    >
      {socials.map((network) => (
        <a
          key={network.key}
          href={network.url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${network.label} de ${name} (nouvel onglet)`}
          className="flex items-center gap-1 text-[#333333] hover:underline"
        >
          <SocialIcon network={network.key} className="h-3.5 w-3.5 shrink-0" />
          {network.label}
        </a>
      ))}
    </div>
  );

  const statsNode = showStats && (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[12.5px] leading-[17px] text-[#666666]">
      {stats.map((stat) => (
        <span key={stat.label} className="flex items-center gap-1">
          <span className="font-medium text-[#111111]">{compactFormat.format(stat.value)}</span>
          {stat.label}
        </span>
      ))}
    </div>
  );

  const descriptionNode = showAbout && description && (
    <div className="mt-1.5">
      <p
        ref={descriptionRef}
        className={`whitespace-pre-line break-words text-[13px] leading-[19px] text-[#333333] ${
          expanded ? '' : 'line-clamp-2'
        }`}
      >
        {description}
      </p>
      {(clipped || expanded) && (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          className="mt-0.5 text-[13px] leading-[17px] font-normal text-[#666666] transition-colors hover:text-[#111111] hover:underline"
        >
          {expanded ? 'Voir moins' : 'Voir plus'}
        </button>
      )}
    </div>
  );

  const taglineNode = tagline && (
    <p className="mt-0.5 text-[12.5px] leading-[18px] text-[#666666]">{tagline}</p>
  );

  /*
   * WhatsApp : le canal de vente réel de la plupart des boutiques béninoises.
   * On n'affiche que des chiffres — jamais un texte libre — pour construire un
   * lien `wa.me` sûr.
   */
  const whatsappDigits = appearance.trust.whatsapp.replace(/[^\d]/g, '');
  const whatsappNode = whatsappDigits.length >= 8 && (
    <a
      href={`https://wa.me/${whatsappDigits}`}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Contacter ${name} sur WhatsApp (nouvel onglet)`}
      className="mt-2 inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[#e6e6e6] bg-white px-3 text-[12.5px] text-[#111111] transition-colors hover:border-[#111111]"
    >
      <MessageCircle size={13} aria-hidden="true" />
      WhatsApp
    </a>
  );

  const trustNode =
    appearance.trust.delivery || appearance.trust.delay || appearance.trust.returns ? (
      <div className="mt-1.5 space-y-0.5 text-[12px] leading-[17px] text-[#666666]">
        {(appearance.trust.delivery || appearance.trust.delay) && (
          <p className="flex flex-wrap items-center gap-x-3">
            {appearance.trust.delivery && <span>{appearance.trust.delivery}</span>}
            {appearance.trust.delay && <span>Délai : {appearance.trust.delay}</span>}
          </p>
        )}
        {appearance.trust.returns && <p className="break-words">{appearance.trust.returns}</p>}
      </div>
    ) : null;

  /* ---------------------------- Gabarit bannière --------------------------- */
  if (template === 'banner') {
    return (
      <section
        aria-label={`Profil de ${name}`}
        className={`store-surface relative overflow-hidden bg-white ${className}`}
      >
        {coverBlock(`${COVER_HEIGHT[coverHeight]} sm:h-40 md:h-56`)}
        <div className="relative px-3 pb-3 md:px-5 md:pb-4">
          <div className="-mt-7 flex items-end gap-3 md:-mt-9">
            <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-full bg-[#f2f2f2] ring-[3px] ring-white md:h-20 md:w-20 md:ring-4">
              {logo ? (
                <Image
                  src={logo}
                  alt={`Logo de ${name}`}
                  fill
                  sizes="(min-width: 768px) 80px, 56px"
                  className="object-cover"
                  unoptimized={needsNoOptimization(logo)}
                />
              ) : (
                <span className="flex h-full w-full items-center justify-center text-[#666666]">
                  <Store size={22} strokeWidth={1.5} aria-hidden="true" />
                </span>
              )}
            </div>
            <div className="min-w-0 flex-1 pb-1">{nameNode}</div>
          </div>
          {handle && <p className="mt-1 truncate text-[12.5px] leading-[17px] text-[#666666]">@{handle}</p>}
          {taglineNode}
          {allBadges.length > 0 && <Badges badges={allBadges} />}
          {descriptionNode}
          {metaNode}
          {trustNode}
          {whatsappNode}
          {socialsNode}
          {statsNode}
        </div>
      </section>
    );
  }

  /* ---------------------------- Gabarit éditorial -------------------------- */
  if (template === 'editorial') {
    return (
      <section
        aria-label={`Profil de ${name}`}
        className={`store-surface relative overflow-hidden bg-white px-4 py-5 md:px-6 md:py-7 ${className}`}
      >
        <div className="flex items-start gap-3">
          {logo && (
            <span className="relative mt-1 h-10 w-10 shrink-0 overflow-hidden rounded-full bg-[#f2f2f2] md:h-12 md:w-12">
              <Image
                src={logo}
                alt={`Logo de ${name}`}
                fill
                sizes="48px"
                className="object-cover"
                unoptimized={needsNoOptimization(logo)}
              />
            </span>
          )}
          <div className="min-w-0">
            {taglineNode}
            <h1 className="mt-0.5 flex min-w-0 flex-wrap items-center gap-2 text-[24px] leading-[1.15] tracking-[-0.02em] text-[#111111] md:text-[30px]">
              <span className="min-w-0 break-words">{name}</span>
              {verified && (
                <span
                  role="img"
                  aria-label="Boutique vérifiée"
                  className="inline-flex h-[15px] w-[15px] shrink-0 items-center justify-center rounded-full bg-[#111111]"
                >
                  <Check size={9} strokeWidth={4} className="text-white" aria-hidden="true" />
                </span>
              )}
            </h1>
            {handle && <p className="mt-1 truncate text-[12.5px] text-[#666666]">@{handle}</p>}
          </div>
        </div>
        {allBadges.length > 0 && <Badges badges={allBadges} />}
        {descriptionNode}
        {metaNode}
        {trustNode}
        {whatsappNode}
        {socialsNode}
        {statsNode}
      </section>
    );
  }

  /* ---------------------------- Gabarit minimal ---------------------------- */
  if (template === 'minimal') {
    return (
      <section
        aria-label={`Profil de ${name}`}
        className={`store-surface relative flex items-center gap-3 overflow-hidden bg-white px-3 py-3 md:px-4 ${className}`}
      >
        <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full bg-[#f2f2f2]">
          {logo ? (
            <Image
              src={logo}
              alt={`Logo de ${name}`}
              fill
              sizes="40px"
              className="object-cover"
              unoptimized={needsNoOptimization(logo)}
            />
          ) : (
            <span className="flex h-full w-full items-center justify-center text-[#666666]">
              <Store size={18} strokeWidth={1.5} aria-hidden="true" />
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          {nameNode}
          {tagline ? (
            <p className="truncate text-[12px] leading-[16px] text-[#666666]">{tagline}</p>
          ) : (
            handle && <p className="truncate text-[12px] leading-[16px] text-[#666666]">@{handle}</p>
          )}
        </div>
      </section>
    );
  }

  /* ----------------------------- Gabarit profil ---------------------------- */
  return (
    <section
      aria-label={`Profil de ${name}`}
      className={`store-surface relative overflow-hidden bg-white ${className}`}
    >
      {/* Photo de couverture plein cadre. */}
      {coverBlock(COVER_HEIGHT[coverHeight])}

      <div className="px-3 pb-3 md:px-5">
        {/* Avatar à cheval sur la couverture. */}
        <div className="-mt-6 md:-mt-8">
          <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-full bg-[#f2f2f2] ring-[3px] ring-white md:h-16 md:w-16 md:ring-4">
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
              <span className="flex h-full w-full items-center justify-center text-[#666666]">
                <Store size={20} strokeWidth={1.5} aria-hidden="true" />
              </span>
            )}
          </div>
        </div>

        <div className="mt-1.5">{nameNode}</div>
        {handle && <p className="mt-0.5 truncate text-[12.5px] leading-[17px] text-[#666666]">@{handle}</p>}
        {taglineNode}
        {allBadges.length > 0 && <Badges badges={allBadges} />}
        {descriptionNode}
        {metaNode}
        {trustNode}
        {whatsappNode}
        {socialsNode}
        {statsNode}
      </div>
    </section>
  );
}
