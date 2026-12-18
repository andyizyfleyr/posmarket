import Image from 'next/image';
import { Eye, MapPin, MessageCircle, ShieldCheck, ShoppingBasketIcon, Store } from 'lucide-react';
import { needsNoOptimization } from '@/lib/imageOptimizer';
import { formatNumber } from '@/utils';
import { SocialIcon } from './SocialIcon';
import type { SocialNetwork } from '@/lib/social-links';

/**
 * En-tête de boutique public.
 *
 * Extrait de `StorefrontView` pour être partagé tel quel entre la boutique
 * (produits) et le catalogue de prestations (type Service) : même photo, même
 * badge de vérification, même description, mêmes compteurs. Une seule source
 * de vérité, donc aucun risque de voir les deux pages diverger.
 */
export type StoreProfileStat = {
  label: string;
  value: number;
  icon: 'basket' | 'eye' | 'chat';
};

export type StoreProfileSocial = {
  key: SocialNetwork;
  label: string;
  url: string;
};

const STAT_ICONS = {
  basket: ShoppingBasketIcon,
  eye: Eye,
  chat: MessageCircle,
} as const;

export default function StoreProfileHeader({
  name,
  logo,
  verified = false,
  description,
  country,
  socials = [],
  stats = [],
  className = '',
}: {
  name: string;
  logo?: string | null;
  verified?: boolean;
  description?: string | null;
  country?: string | null;
  socials?: StoreProfileSocial[];
  stats?: StoreProfileStat[];
  className?: string;
}) {
  return (
    <section
      aria-label={`Profil de ${name}`}
      className={`relative overflow-hidden border-b border-gray-100 bg-white md:rounded-2xl md:border md:shadow-sm ${className}`}
    >
      <div className="relative px-4 py-4 sm:px-6 md:px-8 md:py-5">
        <div className="mx-auto grid max-w-[880px] grid-cols-[64px_minmax(0,1fr)] items-center gap-x-4 gap-y-3 sm:grid-cols-[80px_minmax(0,1fr)] md:grid-cols-[100px_minmax(0,1fr)] md:items-start md:gap-x-6 md:gap-y-3">
          {/* Photo de profil : pas de cercle de story sans story disponible. */}
          <div className="flex justify-center md:row-span-3 md:pt-1">
            <div className="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-white bg-brand-soft shadow-[0_0_0_1px_#e5e7eb] sm:h-20 sm:w-20 md:h-24 md:w-24">
              {logo ? (
                <Image
                  src={logo}
                  alt={`Logo de ${name}`}
                  fill
                  sizes="(min-width: 768px) 96px, (min-width: 640px) 80px, 64px"
                  className="object-cover"
                  unoptimized={needsNoOptimization(logo)}
                />
              ) : (
                <Store size={32} strokeWidth={1.5} className="text-brand md:h-9 md:w-9" aria-hidden="true" />
              )}
            </div>
          </div>

          <div className="min-w-0 md:pt-1">
            <h1 className="flex min-w-0 items-center gap-1.5 text-lg font-semibold leading-tight tracking-tight text-gray-950 md:text-xl">
              <span className="min-w-0 break-words">{name}</span>
              {verified && (
                <ShieldCheck size={17} className="shrink-0 text-[#0095f6]" aria-label="Boutique vérifiée" />
              )}
            </h1>
          </div>

          {(description || country) && (
            <div className="col-span-2 min-w-0 text-sm leading-5 text-gray-900 md:col-span-1 md:col-start-2">
              {description && (
                <div>
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-gray-500">Description</h2>
                  <p className="mt-1 max-w-prose whitespace-pre-line break-words leading-relaxed text-gray-700">
                    {description}
                  </p>
                </div>
              )}
              {country && (
                <p className="mt-2 flex items-start gap-2 text-gray-600">
                  <MapPin size={14} className="mt-0.5 shrink-0 text-brand" aria-hidden="true" />
                  <span className="break-words">
                    <span className="font-semibold text-gray-900">Pays :</span> {country}
                  </span>
                </p>
              )}
            </div>
          )}

          {socials.length > 0 && (
            <div className="col-span-2 flex flex-wrap gap-2 md:col-span-1 md:col-start-2" aria-label={`Réseaux sociaux de ${name}`}>
              {socials.map((network) => (
                <a
                  key={network.key}
                  href={network.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${network.label} de ${name} (nouvel onglet)`}
                  title={network.label}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/90 ring-1 ring-gray-200 transition-colors hover:bg-gray-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                >
                  <SocialIcon network={network.key} className="h-4 w-4" />
                </a>
              ))}
            </div>
          )}

          {/* Les chiffres restent ceux de la boutique, sans abonnés fictifs. */}
          {stats.length > 0 && (
            <dl className="col-span-2 flex flex-wrap items-center gap-2 border-t border-gray-100 pt-3 text-xs md:col-span-1 md:col-start-2">
              {stats.map((stat) => {
                const Icon = STAT_ICONS[stat.icon];
                return (
                  <div
                    key={stat.label}
                    className="flex items-center gap-1.5 whitespace-nowrap rounded-full bg-gray-50 px-2.5 py-1.5"
                  >
                    <dt className="flex items-center gap-1 text-gray-600">
                      <Icon size={15} className="text-brand" aria-hidden="true" />
                      {stat.label}
                    </dt>
                    <dd className="font-semibold text-gray-950">{formatNumber(stat.value)}</dd>
                  </div>
                );
              })}
            </dl>
          )}
        </div>
      </div>
    </section>
  );
}
