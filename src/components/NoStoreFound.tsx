'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CircleAlert,
  Download,
  Loader2,
  ShoppingBag,
  Store,
  UtensilsCrossed,
} from 'lucide-react';
import { quickCreateStoreAction } from '@/app/actions/store';

type Vertical = 'shopping' | 'food' | 'digital';

type Template = {
  id: Vertical;
  /** Un mot, sous l'icône : lisible sur trois colonnes, même à 320 px. */
  label: string;
  icon: typeof ShoppingBag;
  /** Une ligne, jamais deux : c'est tout ce que le choix doit dire. */
  promise: string;
  placeholder: string;
  /** Deux mots-clés, pas une liste de fonctionnalités. */
  keywords: [string, string];
};

/**
 * Textes de la page de création.
 *
 * Volontairement courts : le vendeur est là pour nommer une boutique et
 * choisir un métier, pas pour lire une brochure. Chaque type n'annonce donc
 * qu'une promesse d'une ligne et deux mots-clés — le reste se découvre dans
 * l'application.
 */
const TEMPLATES: Template[] = [
  {
    id: 'shopping',
    label: 'Commerce',
    icon: ShoppingBag,
    promise: 'Produits, stock et ventes au comptoir.',
    placeholder: 'Ex : Ma Boutique Pro',
    keywords: ['Catalogue et stock', 'Livraison ou retrait'],
  },
  {
    id: 'food',
    label: 'Restauration',
    icon: UtensilsCrossed,
    promise: 'Carte, commandes et livraison.',
    placeholder: 'Ex : Le Baobab',
    keywords: ['Carte et portions', 'À préparer ou livrer'],
  },
  {
    /*
     * Troisième verticale : mêmes écrans, mêmes composants, mais un produit
     * sans stock ni livraison — un contenu qui s'ouvre après paiement.
     */
    id: 'digital',
    label: 'Numérique',
    icon: Download,
    promise: 'Contenus vendus sans stock.',
    placeholder: 'Ex : Studio Kréa',
    keywords: ['Fichiers, accès, rendez-vous', 'Livraison automatique après paiement'],
  },
];

export default function NoStoreFound() {
  const [storeName, setStoreName] = useState('');
  const [businessType, setBusinessType] = useState<Vertical>('shopping');
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nameRef = useRef<HTMLInputElement>(null);
  const active = TEMPLATES.find((template) => template.id === businessType) ?? TEMPLATES[0];

  /*
   * Pas d'`autoFocus` brut : sur téléphone, il ouvre le clavier et masque la
   * moitié de l'écran avant même que le vendeur ait vu les choix. On ne place
   * le curseur que sur grand écran, où le clavier ne coûte rien.
   */
  useEffect(() => {
    try {
      if (window.matchMedia('(min-width: 768px)').matches) nameRef.current?.focus();
    } catch {
      /* environnement sans matchMedia : on laisse le focus au document */
    }
  }, []);

  const canSubmit = storeName.trim().length > 0 && !isCreating;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setIsCreating(true);
    setError(null);

    try {
      const result = await quickCreateStoreAction(storeName.trim(), businessType);
      if (result.success) {
        window.location.href = '/dashboard';
      } else {
        setError(result.error || 'Une erreur est survenue');
      }
    } catch {
      setError('Erreur de connexion serveur');
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <div className="relative flex min-h-full w-full items-center justify-center bg-background px-3 py-5 sm:px-6 sm:py-10">
      {/* Décor : une seule lueur d'encre, très discrète. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="absolute -top-40 right-[-10%] h-[360px] w-[360px] rounded-full blur-[90px]"
          style={{ background: 'radial-gradient(circle, rgba(46,50,54,.09), transparent 66%)' }}
        />
      </div>

      <div className="relative w-full max-w-[440px] animate-in fade-in slide-in-from-bottom-3 duration-500">
        <div
          className="rounded-[24px] border border-line bg-white p-4 sm:p-6"
          style={{ boxShadow: '0 1px 2px rgba(16,24,40,.04), 0 24px 48px -30px rgba(16,24,40,.24)' }}
        >
          <h1 className="text-[20px] font-semibold leading-tight tracking-[-0.02em] text-ink sm:text-[23px]">
            Créer une boutique
          </h1>

          {/* La promesse suit le métier choisi, en une ligne. */}
          <p
            key={active.id}
            aria-live="polite"
            className="mt-1 animate-in fade-in duration-300 text-[12.5px] leading-snug text-slate-500 sm:text-[13px]"
          >
            {active.promise}
          </p>

          <form onSubmit={handleCreate} className="mt-4 space-y-3.5">
            {/* Nom */}
            <div>
              <label htmlFor="storeName" className="mb-1.5 block text-[12px] font-semibold text-ink">
                Nom de la boutique
              </label>
              <div className="relative">
                <Store
                  size={16}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  ref={nameRef}
                  id="storeName"
                  type="text"
                  name="storeName"
                  autoComplete="organization"
                  maxLength={120}
                  placeholder={active.placeholder}
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  className="w-full rounded-xl border border-line-strong bg-white py-3 pl-10 pr-3 text-[15px] font-medium text-ink transition-all placeholder:font-normal placeholder:text-slate-400 focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10"
                  required
                  disabled={isCreating}
                />
              </div>
            </div>

            {/* Type de boutique : trois tuiles, une seule ligne même sur mobile */}
            <div>
              <p id="type-label" className="mb-1.5 text-[12px] font-semibold text-ink">
                Type
              </p>
              <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-labelledby="type-label">
                {TEMPLATES.map((template) => {
                  const Icon = template.icon;
                  const selected = businessType === template.id;
                  return (
                    <button
                      key={template.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setBusinessType(template.id)}
                      disabled={isCreating}
                      className={`group relative flex flex-col items-center gap-1.5 rounded-xl border px-1.5 py-2.5 transition-all focus:outline-none focus-visible:ring-4 focus-visible:ring-brand/15 disabled:cursor-not-allowed ${
                        selected
                          ? 'border-brand bg-brand-soft'
                          : 'border-line-strong bg-white hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`flex h-8 w-8 items-center justify-center rounded-[9px] transition-colors ${
                          selected
                            ? 'bg-brand text-white'
                            : 'bg-slate-100 text-slate-500 group-hover:bg-slate-200'
                        }`}
                      >
                        <Icon size={16} strokeWidth={2.2} />
                      </span>
                      <span
                        className={`text-[10.5px] font-semibold leading-none sm:text-[11.5px] ${
                          selected ? 'text-ink' : 'text-slate-600'
                        }`}
                      >
                        {template.label}
                      </span>
                      {selected && (
                        <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-brand text-white">
                          <Check size={10} strokeWidth={4} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Deux mots-clés, sur une ligne : le détail des écrans viendra plus tard. */}
              <p
                aria-live="polite"
                className="mt-2 text-[11px] leading-snug text-slate-500 sm:text-[11.5px]"
              >
                {active.keywords[0]}
                <span aria-hidden="true" className="px-1 text-slate-300">
                  ·
                </span>
                {active.keywords[1]}
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-100 bg-red-50 p-2.5 text-[12px] font-medium text-red-600"
              >
                <CircleAlert size={14} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={!canSubmit}
              className={`group flex w-full items-center justify-center gap-2 rounded-full px-5 py-3 text-[14px] font-semibold transition-all active:scale-[0.99] sm:py-3.5 sm:text-[14.5px] ${
                canSubmit
                  ? 'bg-brand text-white shadow-[0_12px_24px_-14px_rgba(46,50,54,.7)] hover:bg-brand-hover hover:shadow-[0_16px_30px_-14px_rgba(46,50,54,.85)]'
                  : 'cursor-not-allowed bg-slate-200 text-slate-500'
              }`}
            >
              {isCreating ? (
                <>
                  <Loader2 size={16} className="spinner-always animate-spin" />
                  <span>Création…</span>
                </>
              ) : (
                <>
                  <span>Créer</span>
                  <ArrowRight size={15} className="transition-transform group-hover:translate-x-1" />
                </>
              )}
            </button>
          </form>

          <p className="mt-2.5 text-center text-[10.5px] leading-snug text-slate-400">
            Le type ne se change plus ensuite.
          </p>
        </div>
      </div>
    </div>
  );
}
