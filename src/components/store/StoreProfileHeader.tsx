'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import {
  CalendarDays,
  Check,
  Clock,
  MapPin,
  MessageCircle,
  Package,
  ShieldCheck,
  ShoppingBag,
  Store,
  Truck,
} from 'lucide-react';
import { needsNoOptimization } from '@/lib/imageOptimizer';
import { SocialIcon } from './SocialIcon';
import type { SocialNetwork } from '@/lib/social-links';
import {
  DEFAULT_APPEARANCE,
  normalizeAppearance,
  STORE_LOGO_SHAPES,
  type StoreAppearance,
  type StoreBadgeKey,
  type StoreCoverHeight,
} from '@/lib/storeAppearance';

/**
 * En-tête de boutique public — six gabarits.
 *
 *  - `profile`   : couverture + logo à cheval, le gabarit historique ;
 *  - `banner`    : grande image, nom et logo posés dessous ;
 *  - `editorial` : pas de photo, nom en grand, ton magazine ;
 *  - `minimal`   : une bande compacte, logo + nom, tout au catalogue ;
 *  - `split`     : logo à gauche, accroche à droite, sans photo ;
 *  - `showcase`  : visuel plein cadre, texte surimpressionné.
 *
 * Le poids typographique vient de l'apparence (`--store-heading-weight`) :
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
  xl: 'h-36 sm:h-48 md:h-64',
};

const BADGE_ICON: Record<StoreBadgeKey, typeof Truck | null> = {
  delivery: Truck,
  cod: ShieldCheck,
  returns: Clock,
  whatsapp: null,
  verified: Check,
  secure: ShieldCheck,
  pickup: ShoppingBag,
  preorder: Package,
};

const BADGE_LABEL: Record<StoreBadgeKey, string> = {
  delivery: 'Livraison rapide',
  cod: 'Paiement à la livraison',
  returns: 'Retour 7 jours',
  whatsapp: 'Contact WhatsApp',
  verified: 'Boutique vérifiée',
  secure: 'Paiement sécurisé',
  pickup: 'Retrait en boutique',
  preorder: 'Sur commande',
};

/**
 * Photo de couverture : nette, jamais étirée.
 *
 * Un vendeur peut avoir une couverture de 600 px de large ; l'étirer sur toute
 * la largeur de la vitrine (1 152 px sur ordinateur) la rend floue — c'était la
 * cause du flou signalé. Le composant mesure donc la largeur réelle de l'image
 * après chargement : assez large, elle remplit la bande (`object-cover`) ;
 * plus petite, elle est affichée à sa taille naturelle, centrée sur un fond
 * neutre, donc parfaitement nette. Aucune image n'est jamais agrandie.
 */
function CoverMedia({ src }: { src: string }) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  // Rendu initial : taille naturelle (aucun étirement possible avant mesure).
  const [fill, setFill] = useState(false);

  const measure = useCallback(() => {
    const image = imgRef.current;
    const box = boxRef.current;
    if (!image || !box) return;
    const natural = image.naturalWidth || 0;
    const width = box.clientWidth || 0;
    // En dessous de 1,2× la largeur affichée, l'étirement se voit à l'œil.
    setFill(natural > 0 && width > 0 && natural >= width * 1.2);
  }, []);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    // Première mesure dans un rappel (jamais pendant le rendu ni dans le corps
    // de l'effet : cela déclencherait un rendu en cascade) — utile aussi quand
    // l'image était déjà en cache et n'émet plus d'événement `load`.
    const initial = window.setTimeout(measure, 0);
    if (typeof ResizeObserver === 'undefined') {
      return () => window.clearTimeout(initial);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => {
      window.clearTimeout(initial);
      observer.disconnect();
    };
  }, [measure]);

  return (
    <div ref={boxRef} className="absolute inset-0 flex items-center justify-center bg-[#f1f1f1]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={imgRef}
        src={src}
        alt=""
        aria-hidden="true"
        fetchPriority="high"
        decoding="async"
        draggable={false}
        onLoad={measure}
        className={fill ? 'h-full w-full object-cover object-center' : 'max-h-full max-w-full object-contain'}
      />
    </div>
  );
}

/**
 * Couverture de repli : un dégradé flou, jamais une image inventée.
 *
 * Quand le vendeur n'a pas déposé de photo, l'en-tête affiche un mesh de
 * couleurs chaudes (orange dominant, relevé d'ambre, de rose ou de prune selon
 * la boutique) passé au flou gaussien. Deux raisons :
 *  — une bande grise donne l'impression d'un visuel manquant ;
 *  — le flou gaussien casse les arêtes du dégradé : le résultat se lit comme
 *    une lumière, pas comme un aplat de couleur.
 *
 * Le jeu de couleurs dépend du nom de la boutique (hachage déterministe) :
 * deux vitrines voisines ne se ressemblent pas, et le rendu est stable entre
 * le serveur et le client — aucun risque de divergence d'hydratation.
 */
const COVER_FALLBACKS = [
  {
    base: 'linear-gradient(135deg, #ffc48c 0%, #ff8a3d 48%, #c2410c 100%)',
    spots: [
      'radial-gradient(circle at 76% 18%, rgba(251, 191, 36, 0.9), transparent 58%)',
      'radial-gradient(circle at 16% 84%, rgba(244, 63, 94, 0.55), transparent 60%)',
    ],
  },
  {
    base: 'linear-gradient(140deg, #ffd0a8 0%, #ff9350 42%, #a83a12 100%)',
    spots: [
      'radial-gradient(circle at 22% 22%, rgba(253, 186, 116, 0.95), transparent 56%)',
      'radial-gradient(circle at 82% 78%, rgba(190, 24, 93, 0.45), transparent 62%)',
    ],
  },
  {
    base: 'linear-gradient(120deg, #ffbe7a 0%, #fb923c 45%, #7c2d12 100%)',
    spots: [
      'radial-gradient(circle at 70% 70%, rgba(234, 88, 12, 0.85), transparent 55%)',
      'radial-gradient(circle at 30% 12%, rgba(254, 215, 170, 0.9), transparent 58%)',
    ],
  },
  {
    base: 'linear-gradient(150deg, #fdba74 0%, #f97316 46%, #9a3412 100%)',
    spots: [
      'radial-gradient(circle at 84% 26%, rgba(168, 85, 247, 0.5), transparent 60%)',
      'radial-gradient(circle at 12% 68%, rgba(251, 113, 133, 0.6), transparent 58%)',
    ],
  },
] as const;

/** Hachage stable (FNV-1a 32 bits) : choisit un jeu de couleurs par boutique. */
function coverVariantIndex(seed: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return Math.abs(hash) % COVER_FALLBACKS.length;
}

function FallbackCover({ seed }: { seed: string }) {
  const variant = COVER_FALLBACKS[coverVariantIndex(seed)];
  return (
    <div className="absolute inset-0 overflow-hidden bg-[#f6ede4]" aria-hidden="true">
      {/* Débord volontaire : le flou gaussien ne doit pas laisser de bord net. */}
      <div
        className="absolute -inset-[18%]"
        style={{ background: variant.base, filter: 'blur(46px) saturate(1.15)' }}
      />
      {variant.spots.map((spot) => (
        <div
          key={spot}
          className="absolute -inset-[14%] mix-blend-soft-light"
          style={{ background: spot, filter: 'blur(56px)' }}
        />
      ))}
      {/* Voile bas : le nom de la boutique s'écrit en blanc sur les gabarits
          « Vitrine » et « Bannière », il doit rester lisible. */}
      <div className="absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-black/35 to-transparent" />
    </div>
  );
}

const OVERLAY: Record<string, string> = {
  none: '',
  light: 'bg-gradient-to-t from-black/45 via-black/10 to-transparent',
  dense: 'bg-gradient-to-t from-black/70 via-black/35 to-black/10',
};

function Badges({ badges, light = false }: { badges: string[]; light?: boolean }) {
  if (!badges.length) return null;
  return (
    <ul className="mt-2 flex flex-wrap items-center gap-1.5">
      {badges.map((badge) => {
        const icon = BADGE_ICON[badge as StoreBadgeKey];
        const Icon = icon ?? null;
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
            {BADGE_LABEL[badge as StoreBadgeKey] ?? badge}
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
  /** Photo de couverture choisie par le vendeur (sinon : dégradé de repli). */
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
  const { template, coverHeight, coverOverlay, logoShape, tagline, badges, customBadges, menu, announcement } =
    appearance.header;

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
  const logoShapeClass = STORE_LOGO_SHAPES.find((entry) => entry.key === logoShape)?.className ?? 'rounded-full';
  const badgeList: string[] =
    verified && !badges.includes('verified') && template !== 'minimal'
      ? [...badges, 'verified', ...customBadges]
      : [...badges, ...customBadges];

  /*
   * Couverture : un `<img>` simple, volontairement.
   *
   * Le loader du site ne redimensionne rien (les visuels sortent de R2 déjà
   * compressés). Passer par `next/image` avec `fill` et `sizes="100vw"` faisait
   * donc générer un `srcSet` de huit entrées pointant toutes vers la **même**
   * URL — et jusqu'à huit copies d'une couverture encodée en base64 dans le
   * HTML. Le navigateur ne gagnait aucune variante et la page devenait lourde :
   * sur téléphone, l'image s'affichait après un long décodage, molle et
   * retardée. Un seul `src` rend la même image, nette, tout de suite.
   */
  const coverBlock = (coverClass: string, children?: React.ReactNode) => (
    <div className={`relative w-full overflow-hidden bg-[#e9e9e9] ${coverClass}`}>
      {cover ? (
        <CoverMedia src={cover} />
      ) : (
        <FallbackCover seed={name} />
      )}
      {coverOverlay !== 'none' && <div className={`absolute inset-0 ${OVERLAY[coverOverlay]}`} aria-hidden="true" />}
      {children}
    </div>
  );

  const logoNode = (size: string) => (
    <div
      className={`relative shrink-0 overflow-hidden ${logoShapeClass} bg-[#f2f2f2] ${size}`}
      style={{ borderRadius: logoShape === 'circle' ? '9999px' : undefined }}
    >
      {logo ? (
        <Image
          src={logo}
          alt={`Logo de ${name}`}
          fill
          sizes="96px"
          className="object-cover"
          unoptimized={needsNoOptimization(logo)}
        />
      ) : (
        <span className="flex h-full w-full items-center justify-center text-[#666666]">
          <Store size={20} strokeWidth={1.5} aria-hidden="true" />
        </span>
      )}
    </div>
  );

  const nameNode = (light = false, large = false) => (
    <h1
      className={`flex min-w-0 items-center gap-1.5 leading-[1.25] tracking-[-0.01em] ${
        light ? 'text-white' : 'text-[#2e3236]'
      } ${large ? 'text-[24px] md:text-[30px]' : 'text-[17px] md:text-[19px]'}`}
    >
      <span className="min-w-0 break-words">{name}</span>
      {verified && (
        <span
          role="img"
          aria-label="Boutique vérifiée"
          className={`inline-flex h-[15px] w-[15px] shrink-0 items-center justify-center rounded-full ${
            light ? 'bg-white' : 'bg-[#2e3236]'
          }`}
        >
          <Check size={9} strokeWidth={4} className={light ? 'text-[#2e3236]' : 'text-white'} aria-hidden="true" />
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
          <span className="font-medium text-[#2e3236]">{compactFormat.format(stat.value)}</span>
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
          className="mt-0.5 text-[13px] leading-[17px] font-normal text-[#666666] transition-colors hover:text-[#2e3236] hover:underline"
        >
          {expanded ? 'Voir moins' : 'Voir plus'}
        </button>
      )}
    </div>
  );

  const taglineNode = tagline && <p className="mt-0.5 text-[12.5px] leading-[18px] text-[#666666]">{tagline}</p>;

  const whatsappDigits = appearance.trust.whatsapp.replace(/[^\d]/g, '');
  const whatsappNode = whatsappDigits.length >= 8 && (
    <a
      href={`https://wa.me/${whatsappDigits}`}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Contacter ${name} sur WhatsApp (nouvel onglet)`}
      className="mt-2 inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[#e6e6e6] bg-white px-3 text-[12.5px] text-[#2e3236] transition-colors hover:border-[#2e3236]"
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

  const menuNode = menu.length > 0 && (
    <nav aria-label={`Navigation de ${name}`} className="mt-2 flex flex-wrap items-center gap-1.5">
      {menu.map((item) => (
        <a
          key={item.id}
          href={item.href}
          {...(/^https?:/i.test(item.href) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
          className="inline-flex min-h-8 items-center rounded-full border border-[#e6e6e6] px-3 text-[12px] text-[#333333] transition-colors hover:border-[#2e3236] hover:text-[#2e3236]"
        >
          {item.label}
        </a>
      ))}
    </nav>
  );

  const announcementNode = announcement && (
    <div className="store-announcement flex min-h-8 items-center justify-center px-3 py-1.5 text-center text-[12px] leading-4">
      {announcement}
    </div>
  );

  /* ---------------------------- Gabarit vitrine --------------------------- */
  if (template === 'showcase') {
    return (
      <section aria-label={`Profil de ${name}`} className={`overflow-hidden ${className}`}>
        {announcementNode}
        {coverBlock(`${COVER_HEIGHT[coverHeight]} sm:h-56 md:h-72`, (
          <div className="absolute inset-x-0 bottom-0 flex items-end gap-3 p-3 md:p-5">
            {logoNode('h-12 w-12 md:h-16 md:w-16')}
            <div className="min-w-0 flex-1 pb-0.5">
              {tagline && <p className="text-[11px] uppercase tracking-[0.14em] text-white/80">{tagline}</p>}
              {nameNode(true, true)}
              <div className="flex flex-wrap items-center gap-2 text-[12px] text-white/85">
                {handle && <span>@{handle}</span>}
                {location && (
                  <span className="flex items-center gap-1">
                    <MapPin size={12} aria-hidden="true" />
                    {location}
                  </span>
                )}
              </div>
            </div>
          </div>
        ))}
        <div className="store-surface bg-white px-3 pb-3 md:px-5 md:pb-4">
          <Badges badges={badgeList} />
          {descriptionNode}
          {trustNode}
          {whatsappNode}
          {socialsNode}
          {statsNode}
          {menuNode}
        </div>
      </section>
    );
  }

  /* ---------------------------- Deux colonnes ----------------------------- */
  if (template === 'split') {
    return (
      <section
        aria-label={`Profil de ${name}`}
        className={`store-surface overflow-hidden bg-white ${className}`}
      >
        {announcementNode}
        <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center md:px-6">
          {logoNode('h-14 w-14 md:h-20 md:w-20')}
          <div className="min-w-0 flex-1">
            {tagline && <p className="text-[11px] uppercase tracking-[0.14em] text-[#8a8a8a]">{tagline}</p>}
            {nameNode(false, true)}
            {handle && <p className="mt-0.5 truncate text-[12.5px] text-[#666666]">@{handle}</p>}
            <Badges badges={badgeList} />
          </div>
          {whatsappDigits.length >= 8 && (
            <a
              href={`https://wa.me/${whatsappDigits}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-full bg-[#2e3236] px-4 text-[13px] text-[color:var(--store-on-accent,#fff)]"
              style={{ backgroundColor: 'var(--store-accent)' }}
            >
              <MessageCircle size={14} aria-hidden="true" />
              Discuter
            </a>
          )}
        </div>
        <div className="px-4 pb-3 md:px-6">
          {descriptionNode}
          {trustNode}
          {metaNode}
          {socialsNode}
          {statsNode}
          {menuNode}
        </div>
      </section>
    );
  }

  /* ---------------------------- Gabarit bannière --------------------------- */
  if (template === 'banner') {
    return (
      <section aria-label={`Profil de ${name}`} className={`store-surface overflow-hidden bg-white ${className}`}>
        {announcementNode}
        {coverBlock(`${COVER_HEIGHT[coverHeight]} sm:h-40 md:h-56`)}
        <div className="relative px-3 pb-3 md:px-5 md:pb-4">
          <div className="-mt-7 flex items-end gap-3 md:-mt-9">
            {logoNode('h-14 w-14 md:h-20 md:w-20 ring-[3px] ring-white md:ring-4')}
            <div className="min-w-0 flex-1 pb-1">{nameNode()}</div>
          </div>
          {handle && <p className="mt-1 truncate text-[12.5px] leading-[17px] text-[#666666]">@{handle}</p>}
          {taglineNode}
          <Badges badges={badgeList} />
          {descriptionNode}
          {metaNode}
          {trustNode}
          {whatsappNode}
          {socialsNode}
          {statsNode}
          {menuNode}
        </div>
      </section>
    );
  }

  /* ---------------------------- Gabarit éditorial -------------------------- */
  if (template === 'editorial') {
    return (
      <section
        aria-label={`Profil de ${name}`}
        className={`store-surface overflow-hidden bg-white px-4 py-5 md:px-6 md:py-7 ${className}`}
      >
        {announcementNode}
        <div className="flex items-start gap-3">
          {logo && logoNode('h-10 w-10 md:h-12 md:w-12 mt-1')}
          <div className="min-w-0">
            {tagline && <p className="text-[11px] uppercase tracking-[0.14em] text-[#8a8a8a]">{tagline}</p>}
            {nameNode(false, true)}
            {handle && <p className="mt-1 truncate text-[12.5px] text-[#666666]">@{handle}</p>}
          </div>
        </div>
        <Badges badges={badgeList} />
        {descriptionNode}
        {metaNode}
        {trustNode}
        {whatsappNode}
        {socialsNode}
        {statsNode}
        {menuNode}
      </section>
    );
  }

  /* ---------------------------- Gabarit minimal ---------------------------- */
  if (template === 'minimal') {
    return (
      <section
        aria-label={`Profil de ${name}`}
        className={`store-surface overflow-hidden bg-white ${className}`}
      >
        {announcementNode}
        <div className="flex items-center gap-3 px-3 py-3 md:px-4">
          {logoNode('h-10 w-10')}
          <div className="min-w-0 flex-1">
            {nameNode()}
            {tagline ? (
              <p className="truncate text-[12px] leading-[16px] text-[#666666]">{tagline}</p>
            ) : (
              handle && <p className="truncate text-[12px] leading-[16px] text-[#666666]">@{handle}</p>
            )}
          </div>
        </div>
        {menu.length > 0 && <div className="px-3 pb-2 md:px-4">{menuNode}</div>}
      </section>
    );
  }

  /* ----------------------------- Gabarit profil ---------------------------- */
  return (
    <section aria-label={`Profil de ${name}`} className={`store-surface overflow-hidden bg-white ${className}`}>
      {announcementNode}
      {coverBlock(COVER_HEIGHT[coverHeight])}

      <div className="px-3 pb-3 md:px-5">
        <div className="-mt-6 md:-mt-8">
          {logoNode('h-12 w-12 md:h-16 md:w-16 ring-[3px] ring-white md:ring-4')}
        </div>

        <div className="mt-1.5">{nameNode()}</div>
        {handle && <p className="mt-0.5 truncate text-[12.5px] leading-[17px] text-[#666666]">@{handle}</p>}
        {taglineNode}
        <Badges badges={badgeList} />
        {descriptionNode}
        {metaNode}
        {trustNode}
        {whatsappNode}
        {socialsNode}
        {statsNode}
        {menuNode}
      </div>
    </section>
  );
}
