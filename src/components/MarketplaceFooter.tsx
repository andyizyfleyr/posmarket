'use client';

import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ChevronDown, Globe } from 'lucide-react';
import { HOME_CONTAINER } from './home/home-ui';

interface FooterColumn {
  title: string;
  links: Array<{ label: string; href: string }>;
}

/**
 * Pied de page de la place de marché — version sobre.
 *
 * Bloc marque discret et trois colonnes de liens réels (aucun lien mort),
 * séparés par un filet. Pas de slogans empilés ni de bandeau de réassurance :
 * le pied de page sert à naviguer, pas à convaincre.
 */
const COLUMNS: FooterColumn[] = [
  {
    title: 'Acheter',
    links: [
      { label: 'Tout le catalogue', href: '/' },
      { label: 'Vente en gros', href: '/' },
      { label: 'Mon panier', href: '/cart' },
      { label: 'Mes commandes', href: '/mon-compte/commandes' },
    ],
  },
  {
    title: 'Vendre',
    links: [
      { label: 'Vendre sur PosMarket', href: '/login' },
      { label: 'Gérer mon catalogue', href: '/inventory' },
      { label: 'Commandes reçues', href: '/orders' },
      { label: 'Abonnement', href: '/subscription' },
    ],
  },
  {
    title: 'Aide & légal',
    links: [
      { label: 'Centre d’aide', href: '/docs' },
      { label: 'Conditions de vente', href: '/cgv' },
      { label: 'Confidentialité', href: '/confidentialite' },
      { label: 'Nous contacter', href: 'mailto:contact@posmarket.app' },
    ],
  },
];

export const MarketplaceFooter: React.FC<{ reserveCartBar?: boolean }> = ({
  reserveCartBar = true,
}) => {
  return (
    <footer className="border-t border-line bg-white">
      <div
        className={`${HOME_CONTAINER} pt-8 ${
          reserveCartBar
            ? 'pb-[calc(80px+env(safe-area-inset-bottom,0px))]'
            : 'pb-[calc(24px+env(safe-area-inset-bottom,0px))]'
        }`}
      >
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))]">
          <div className="max-w-xs">
            <Link
              href="/"
              className="inline-flex items-center rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              aria-label="PosMarket — retour à l'accueil"
            >
              <Image
                src="/logo-trimmed.png"
                alt="PosMarket"
                width={1767}
                height={401}
                unoptimized
                className="h-6 w-auto"
              />
            </Link>
            <p className="mt-2.5 text-[13px] leading-relaxed text-ink/55">
              La place de marché des vendeurs et des acheteurs au Bénin.
            </p>
            <a
              href="mailto:contact@posmarket.app"
              className="mt-2 inline-block rounded text-[13px] text-ink-soft transition-colors hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              contact@posmarket.app
            </a>
          </div>

          {COLUMNS.map((column) => (
            <nav key={column.title} aria-labelledby={`footer-${column.title}`}>
              <h2
                id={`footer-${column.title}`}
                className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-ink/40"
              >
                {column.title}
              </h2>
              <ul className="space-y-1.5">
                {column.links.map((link) => (
                  <li key={`${column.title}-${link.label}`}>
                    <Link
                      href={link.href}
                      className="inline-block rounded text-[13px] leading-snug text-ink-soft transition-colors hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="mt-8 flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            aria-label="Devise et langue : FCFA, français"
            className="flex w-fit items-center gap-1.5 rounded-full border border-line px-2.5 py-1.5 text-[12px] text-ink-soft transition-colors hover:border-brand/40 hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <Globe size={13} aria-hidden="true" />
            FCFA · FR
            <ChevronDown size={12} aria-hidden="true" className="text-ink/35" />
          </button>

          <p className="text-[12px] text-ink/40">
            © {new Date().getFullYear()} PosMarket
          </p>
        </div>
      </div>
    </footer>
  );
};
