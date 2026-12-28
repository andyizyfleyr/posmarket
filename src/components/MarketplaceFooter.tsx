'use client';

import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ChevronDown, Globe, Mail, ShieldCheck } from 'lucide-react';
import { HOME_CONTAINER } from './home/home-ui';

interface FooterColumn {
  title: string;
  links: Array<{ label: string; href: string }>;
}

/**
 * Pied de page de la place de marché.
 *
 * Bloc marque + accroche, quatre colonnes de liens (Acheteurs, Vendeurs,
 * Support, Légal), sélecteur devise/langue et mention de copyright. Les liens
 * pointent vers les pages réelles du site (aucun lien mort).
 */
const COLUMNS: FooterColumn[] = [
  {
    title: 'Acheteurs',
    links: [
      { label: 'Tout le catalogue', href: '/' },
      { label: 'Vente en gros', href: '/' },
      { label: 'Suivre ma commande', href: '/mon-compte/commandes' },
      { label: 'Mon panier', href: '/cart' },
      { label: 'Mon compte', href: '/mon-compte/apercu' },
    ],
  },
  {
    title: 'Vendeurs',
    links: [
      { label: 'Vendre sur PosMarket', href: '/login' },
      { label: 'Ouvrir une boutique', href: '/login' },
      { label: 'Gérer mon catalogue', href: '/inventory' },
      { label: 'Mes commandes', href: '/orders' },
      { label: 'Tarifs et abonnements', href: '/subscription' },
    ],
  },
  {
    title: 'Support',
    links: [
      { label: 'Centre d’aide', href: '/docs' },
      { label: 'Livraison et délais', href: '/docs' },
      { label: 'Paiement Mobile Money', href: '/docs' },
      { label: 'Nous contacter', href: '/docs' },
    ],
  },
  {
    title: 'Légal',
    links: [
      { label: 'Conditions générales de vente', href: '/cgv' },
      { label: 'Politique de confidentialité', href: '/confidentialite' },
      { label: 'Politique de retour', href: '/cgv' },
      { label: 'Mentions légales', href: '/cgv' },
    ],
  },
];

export const MarketplaceFooter: React.FC<{ reserveCartBar?: boolean }> = ({
  reserveCartBar = true,
}) => {
  return (
    <footer className="mt-2 border-t border-[#ececec] bg-white">
      <div
        className={`${HOME_CONTAINER} pt-8 lg:pt-10 ${
          reserveCartBar
            ? 'pb-[calc(80px+env(safe-area-inset-bottom,0px))]'
            : 'pb-[calc(24px+env(safe-area-inset-bottom,0px))]'
        }`}
      >
        <div className="grid grid-cols-2 gap-x-6 gap-y-7 sm:gap-x-8 lg:grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(0,1fr))]">
          {/* Bloc marque */}
          <div className="col-span-2 max-w-sm lg:col-span-1">
            <Link
              href="/"
              className="inline-flex items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
              aria-label="PosMarket — retour à l'accueil"
            >
              <Image
                src="/logo-trimmed.png"
                alt="PosMarket"
                width={1767}
                height={401}
                unoptimized
                className="h-7 w-auto"
              />
            </Link>
            <p className="mt-3 text-[14px] leading-relaxed text-[#666666]">
              Place de marché reliant les vendeurs et les acheteurs.
            </p>
            <p className="mt-2 flex items-center gap-1.5 text-[12px] text-[#767676]">
              <ShieldCheck size={14} className="shrink-0 text-[#111111]" aria-hidden="true" />
              Paiements Mobile Money sécurisés · Livraison express au Bénin et dans la sous-région
            </p>
            <a
              href="mailto:contact@posmarket.app"
              className="mt-3 inline-flex items-center gap-1.5 rounded text-[12px] text-[#333333] transition-colors hover:text-[#111111] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
            >
              <Mail size={14} aria-hidden="true" />
              contact@posmarket.app
            </a>
          </div>

          {/* Colonnes de liens */}
          {COLUMNS.map((column) => (
            <nav key={column.title} aria-labelledby={`footer-${column.title}`}>
              <h2
                id={`footer-${column.title}`}
                className="mb-2.5 text-[12px] font-semibold uppercase tracking-wide text-[#222222]"
              >
                {column.title}
              </h2>
              <ul className="space-y-1.5">
                {column.links.map((link) => (
                  <li key={`${column.title}-${link.label}`}>
                    <Link
                      href={link.href}
                      className="inline-block rounded text-[13px] leading-snug text-[#666666] transition-colors hover:text-[#111111] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        {/* Sélecteurs + copyright */}
        <div className="mt-8 flex flex-col gap-3 border-t border-[#efefef] pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <span className="sr-only" id="footer-preference-label">
              Devise et langue
            </span>
            <button
              type="button"
              aria-labelledby="footer-preference-label"
              className="flex items-center gap-1.5 rounded-md border border-[#e2e5e9] px-2.5 py-1.5 text-[12px] font-medium text-[#333333] transition-colors hover:border-[#111111] hover:text-[#111111] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111]"
            >
              <Globe size={13} aria-hidden="true" />
              FCFA · FR
              <ChevronDown size={12} aria-hidden="true" className="text-[#767676]" />
            </button>
          </div>

          <p className="text-[12px] text-[#767676]">
            © {new Date().getFullYear()} PosMarket — Tous droits réservés
          </p>
        </div>
      </div>
    </footer>
  );
};
