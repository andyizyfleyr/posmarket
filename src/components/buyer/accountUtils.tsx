'use client';

import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { generateProductSlug } from '@/utils/slug';
import {
  CheckCircle2,
  Clock,
  X,
  AlertCircle,
  Package,
  Star,
} from 'lucide-react';

export const normalizeImage = (uri?: string | null): string => {
  if (!uri) return '';
  if (uri.startsWith('data:')) return '';
  return uri;
};

export const getStatusInfo = (status: string, _businessType?: string) => {
  switch (status) {
    case 'COMPLETED':
      return {
        label: 'Livré',
        color: 'bg-green-100 text-green-700',
        icon: <CheckCircle2 size={12} />,
      };
    case 'READY':
    case 'SHIPPED':
      return {
        label: 'En cours',
        color: 'bg-blue-100 text-blue-700',
        icon: <Clock size={12} />,
      };
    case 'PENDING':
      return {
        label: 'Commandé',
        color: 'bg-amber-100 text-amber-700',
        icon: <Clock size={12} />,
      };
    case 'CANCELLED':
      return {
        label: 'Annulé',
        color: 'bg-red-100 text-red-700',
        icon: <X size={12} />,
      };
    default:
      return {
        label: 'Statut inconnu',
        color: 'bg-gray-100 text-gray-700',
        icon: <AlertCircle size={12} />,
      };
  }
};

export const StatusBadge: React.FC<{
  status: string;
  businessType?: string;
}> = ({ status, businessType }) => {
  const info = getStatusInfo(status, businessType);
  return (
    <span
      className={`site-badge rounded-full text-[10px] font-semibold ${info.color}`}
    >
      {info.icon}
      {info.label}
    </span>
  );
};

/** Libellés courts des moyens d'encaissement d'une boutique. */
export const PAYMENT_PROVIDER_LABELS: Record<string, string> = {
  cod: 'Paiement à la livraison',
  kkiapay: 'Kkiapay',
  fedapay: 'FedaPay',
  saspay: 'SasPay',
  ussd: 'USSD',
};

/**
 * Pastille « encaissement » d'une commande passée en ligne. Rien n'est affiché
 * sans moyen connu (ventes en magasin ou commandes historiques).
 */
export const PaymentBadge: React.FC<{
  status?: string | null;
  provider?: string | null;
}> = ({ status, provider }) => {
  if (!provider) return null;
  const s = String(status || 'PENDING').toUpperCase();
  const offline = provider === 'cod' || provider === 'ussd';
  let cls = 'bg-amber-100 text-amber-700';
  let label = 'Paiement en attente';
  if (s === 'PAID') {
    cls = 'bg-green-100 text-green-700';
    label = 'Paiement effectué';
  } else if (s === 'FAILED') {
    cls = 'bg-red-100 text-red-700';
    label = 'Paiement échoué';
  } else if (offline) {
    cls = 'bg-blue-100 text-blue-700';
    label = 'À régler à la livraison';
  }
  return (
    <span
      className={`site-badge rounded-full text-[10px] font-semibold ${cls}`}
    >
      {label}
    </span>
  );
};

export const ProductThumb: React.FC<{
  src?: string | null;
  alt?: string;
  className?: string;
  sizes?: string;
  iconSize?: number;
}> = ({ src, alt, className = 'w-12 h-12', sizes = '48px', iconSize = 20 }) => {
  const image = normalizeImage(src);
  if (!image) {
    return (
      <div
        className={`${className} bg-gray-100 rounded-xl flex items-center justify-center text-gray-300 shrink-0`}
      >
        <Package size={iconSize} />
      </div>
    );
  }
  return (
    <div
      className={`${className} bg-gray-100 rounded-xl overflow-hidden relative shrink-0 border border-gray-50`}
    >
      <Image
        src={image}
        alt={alt || 'Produit'}
        fill
        className="object-cover"
        sizes={sizes}
      />
    </div>
  );
};

/**
 * Nom de produit cliquable vers la page produit.
 * Rend un simple texte si l'identifiant est absent (produit supprimé, ligne
 * de commande orpheline) afin de ne jamais proposer un lien mort.
 */
export const ProductNameLink: React.FC<{
  product?: { id?: string | null; name?: string | null } | null;
  fallback?: string;
  className?: string;
  titleClassName?: string;
}> = ({ product, fallback = 'Produit', className = '', titleClassName = '' }) => {
  const name = product?.name || fallback;
  const id = product?.id;
  if (!id) return <p className={`block truncate ${className}`}>{name}</p>;
  return (
    <Link
      href={`/product/${generateProductSlug({ id, name: product?.name || undefined })}`}
      className={`block truncate hover:underline decoration-dotted underline-offset-4 transition-all ${titleClassName} ${className}`}
    >
      {name}
    </Link>
  );
};

export const StarRating: React.FC<{ value: number; size?: number }> = ({
  value,
  size = 14,
}) => (
  <div className="flex gap-0.5">
    {[...Array(5)].map((_, i) => (
      <Star
        key={i}
        size={size}
        fill={i < value ? '#fbbf24' : 'none'}
        className={i < value ? 'text-amber-400' : 'text-gray-200'}
        strokeWidth={i < value ? 0 : 2.5}
      />
    ))}
  </div>
);

export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}> = ({ icon, title, subtitle, action }) => (
  <div className="flex flex-col items-center justify-center py-16 px-6 text-center bg-white rounded-[28px] border border-gray-100 shadow-sm">
    <div className="w-20 h-20 bg-gray-50 rounded-full flex items-center justify-center mb-5 text-gray-300">
      {icon}
    </div>
    <p className="text-sm font-semibold text-gray-600 tracking-tight">{title}</p>
    {subtitle && (
      <p className="text-[11px] font-normal text-gray-400 mt-1.5 max-w-[260px] leading-relaxed">
        {subtitle}
      </p>
    )}
    {action && <div className="mt-6">{action}</div>}
  </div>
);

/**
 * Squelette des panneaux de l'espace acheteur (commandes, adresses, avis,
 * boutiques suivies).
 *
 * Chaque ligne dessine une carte réelle (`OrderCard` et ses voisines) :
 * en-tête de 14 px de marge avec référence + date et une pastille de statut,
 * deux lignes d'articles avec vignette de 26 px, puis la bande de pied grise
 * qui porte le total et le bouton. La carte garde ses 28 px de rayon et son
 * ombre : le panneau ne change pas de hauteur quand les données arrivent.
 */
export const PanelSkeleton: React.FC<{ rows?: number }> = ({ rows = 3 }) => (
  <div className="space-y-3" aria-hidden="true">
    {[...Array(rows)].map((_, i) => (
      <div
        key={i}
        className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm"
      >
        <div className="p-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="skeleton h-[13px] w-28 rounded" />
              <div className="skeleton h-2.5 w-20 rounded" />
            </div>
            <div className="skeleton h-6 w-24 shrink-0 rounded-full" />
          </div>

          <div className="mt-3 space-y-2 border-t border-gray-100 pt-3">
            {[0, 1].map((item) => (
              <div key={item} className="flex items-center gap-2">
                <div className="skeleton h-[26px] w-[26px] shrink-0 rounded-[8px]" />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="skeleton h-2.5 w-2/5 rounded" />
                </div>
                <div className="skeleton h-2.5 w-10 shrink-0 rounded" />
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 bg-gray-50/60 px-3.5 py-3">
          <div className="space-y-1">
            <div className="skeleton h-2.5 w-10 rounded" />
            <div className="skeleton h-3.5 w-24 rounded" />
          </div>
          <div className="skeleton h-[26px] w-24 shrink-0 rounded-full" />
        </div>
      </div>
    ))}
  </div>
);
