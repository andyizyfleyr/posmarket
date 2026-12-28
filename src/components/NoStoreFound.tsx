'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CircleAlert,
  Download,
  Loader2,
  ShoppingBag,
  Sparkles,
  Store,
  UtensilsCrossed,
} from 'lucide-react';
import { quickCreateStoreAction } from '@/app/actions/store';

type Vertical = 'shopping' | 'food' | 'digital';

type Template = {
  id: Vertical;
  /** Libellé court affiché sous l'icône (tient sur trois colonnes, mobile compris). */
  label: string;
  icon: typeof ShoppingBag;
  /** Phrase d'accroche : elle change de métier, pas seulement de vocabulaire. */
  promise: string;
  placeholder: string;
  /** Trois lignes maximum : au-delà, le mobile scrolle pour un formulaire d'une étape. */
  benefits: string[];
  tip: string;
};

/**
 * Textes de la page de création — un jeu complet par métier.
 *
 * Le vendeur qui ouvre cette page ne sait pas encore ce que l'outil fait pour
 * lui : afficher « Shopping », « Restauration », « Digital » à côté d'un picto
 * l'oblige à deviner. Chaque type annonce donc sa promesse, ce qu'il donne
 * concrètement, et une astuce de mise en route propre à son métier.
 */
const TEMPLATES: Template[] = [
  {
    id: 'shopping',
    label: 'Commerce',
    icon: ShoppingBag,
    promise:
      'Votre catalogue, votre stock et vos ventes — en ligne comme au comptoir.',
    placeholder: 'Ex : Ma Boutique Pro, Chez Awa…',
    benefits: [
      'Catalogue avec photos, variantes, prix et stock',
      'Ventes en ligne et au comptoir (caisse)',
      'Livraison par zones ou retrait en boutique',
    ],
    tip: 'Vous pourrez importer votre catalogue depuis un fichier CSV.',
  },
  {
    id: 'food',
    label: 'Restauration',
    icon: UtensilsCrossed,
    promise:
      'Votre carte en ligne, les commandes à préparer, la livraison à domicile.',
    placeholder: 'Ex : Le Baobab, Chez Tantie…',
    benefits: [
      'Carte de plats, portions et options',
      'Commandes à préparer, puis retrait au comptoir',
      'Livraison par zones, frais réglés une fois',
    ],
    tip: 'La caisse est faite pour le comptoir : un plat, une addition, c’est encaissé.',
  },
  {
    /*
     * Troisième verticale : mêmes écrans, mêmes composants, mais un produit
     * sans stock ni livraison — un fichier que l'acheteur télécharge.
     */
    id: 'digital',
    label: 'Fichiers',
    icon: Download,
    promise:
      'Vos fichiers vendus une fois, téléchargés autant de fois qu’il le faut.',
    placeholder: 'Ex : Studio Kréa, Mes Templates…',
    benefits: [
      'Dépôt de fichiers jusqu’à 200 Mo, stockés en privé',
      'Lien de téléchargement envoyé à l’acheteur dès le paiement',
      'Vente illimitée : aucun stock, aucun réassort',
    ],
    tip: 'Le réglage « Fichiers » fixe la durée des liens et le nombre de téléchargements.',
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
    <div className="relative flex min-h-full w-full items-center justify-center overflow-hidden bg-background px-3 py-5 sm:px-6 sm:py-10">
      {/* Décor : une seule lueur d'encre, très discrète, et une trame fine. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div
          className="absolute -top-40 right-[-10%] h-[380px] w-[380px] rounded-full blur-[90px]"
          style={{ background: 'radial-gradient(circle, rgba(46,50,54,.10), transparent 66%)' }}
        />
        <div
          className="absolute inset-0"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(16,24,40,.045) 1px, transparent 1px), linear-gradient(to bottom, rgba(16,24,40,.045) 1px, transparent 1px)',
            backgroundSize: '52px 52px',
            maskImage: 'radial-gradient(ellipse at 50% 30%, black 10%, transparent 72%)',
            WebkitMaskImage: 'radial-gradient(ellipse at 50% 30%, black 10%, transparent 72%)',
          }}
        />
      </div>

      <div className="relative w-full max-w-[520px] animate-in fade-in slide-in-from-bottom-3 duration-500">
        <div
          className="rounded-[26px] border border-line bg-white p-4 sm:p-7"
          style={{ boxShadow: '0 1px 2px rgba(16,24,40,.04), 0 24px 48px -30px rgba(16,24,40,.26)' }}
        >
          {/* Marque + contexte */}
          <div className="mb-4 flex items-center gap-2 sm:mb-6">
            <span
              className="flex h-8 w-8 items-center justify-center rounded-[10px] text-white sm:h-9 sm:w-9"
              style={{ background: 'linear-gradient(135deg, #2e3236, #4b5158)' }}
            >
              <Store size={16} strokeWidth={2.5} />
            </span>
            <span className="text-[12.5px] font-semibold tracking-[-0.01em] text-ink">PosMarket</span>
            <span className="ml-auto rounded-full border border-line bg-white px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.12em] text-slate-400">
              Nouvelle boutique
            </span>
          </div>

          <h1 className="text-[21px] font-semibold leading-[1.15] tracking-[-0.03em] text-ink sm:text-[26px]">
            Créez votre boutique
          </h1>

          {/*
            Annonce vocale du métier choisi. Elle vit hors des blocs animés :
            un élément remonté par `key` n'est pas relu par les lecteurs
            d'écran, alors que ce texte-ci ne bouge jamais.
          */}
          <p className="sr-only" aria-live="polite">
            {active.label} : {active.promise}
          </p>

          {/* La promesse change avec le métier choisi — texte vivant, pas un libellé. */}
          <p
            key={active.id}
            className="mt-1.5 max-w-[430px] animate-in fade-in duration-300 text-[13px] leading-relaxed text-slate-500 sm:text-[14px]"
          >
            {active.promise}
          </p>

          <form onSubmit={handleCreate} className="mt-4 space-y-3.5 sm:mt-6 sm:space-y-5">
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
                  className="w-full rounded-xl border border-line-strong bg-white py-3 pl-10 pr-3 text-[15px] font-medium text-ink transition-all placeholder:font-normal placeholder:text-slate-400 focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10 sm:py-3.5"
                  required
                  disabled={isCreating}
                />
              </div>
            </div>

            {/* Type de boutique : trois tuiles, une seule ligne même sur mobile */}
            <div>
              <p id="type-label" className="mb-1.5 text-[12px] font-semibold text-ink">
                Type de boutique
              </p>
              <div
                className="grid grid-cols-3 gap-2"
                role="radiogroup"
                aria-labelledby="type-label"
              >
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
                      className={`group relative flex flex-col items-center gap-1.5 rounded-xl border px-1.5 py-2.5 text-center transition-all focus:outline-none focus-visible:ring-4 focus-visible:ring-brand/15 disabled:cursor-not-allowed sm:py-3.5 ${
                        selected
                          ? 'border-brand bg-brand-soft'
                          : 'border-line-strong bg-white hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`flex h-8 w-8 items-center justify-center rounded-[9px] transition-colors sm:h-9 sm:w-9 ${
                          selected
                            ? 'bg-brand text-white'
                            : 'bg-slate-100 text-slate-500 group-hover:bg-slate-200'
                        }`}
                      >
                        <Icon size={17} strokeWidth={2.2} />
                      </span>
                      <span
                        className={`text-[10.5px] font-semibold leading-none sm:text-[12px] ${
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

              {/* Détail du métier choisi : trois lignes, une astuce, rien de plus. */}
              <div
                key={`${active.id}-detail`}
                className="mt-2 animate-in fade-in slide-in-from-bottom-1 duration-300 rounded-xl border border-line bg-slate-50/80 p-2.5 sm:p-3.5"
              >
                <ul className="space-y-1 sm:space-y-1.5">
                  {active.benefits.map((benefit) => (
                    <li
                      key={benefit}
                      className="flex items-start gap-1.5 text-[12px] leading-snug text-slate-600 sm:text-[12.5px]"
                    >
                      <Check
                        size={12}
                        strokeWidth={3.5}
                        className="mt-[3px] shrink-0 text-brand"
                      />
                      <span>{benefit}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 flex items-start gap-1.5 border-t border-line pt-2 text-[11px] leading-snug text-slate-500 sm:text-[11.5px]">
                  <Sparkles size={12} className="mt-[2px] shrink-0 text-brand" />
                  <span>{active.tip}</span>
                </p>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-100 bg-red-50 p-3 text-[12.5px] font-medium text-red-600"
              >
                <CircleAlert size={15} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={!canSubmit}
              className={`group flex w-full items-center justify-center gap-2 rounded-full px-5 py-3.5 text-[14.5px] font-semibold transition-all active:scale-[0.99] sm:py-4 sm:text-[15px] ${
                canSubmit
                  ? 'bg-brand text-white shadow-[0_12px_24px_-14px_rgba(46,50,54,.7)] hover:bg-brand-hover hover:shadow-[0_16px_30px_-14px_rgba(46,50,54,.85)]'
                  : 'cursor-not-allowed bg-slate-200 text-slate-500'
              }`}
            >
              {isCreating ? (
                <>
                  <Loader2 size={17} className="spinner-always animate-spin" />
                  <span>Création en cours…</span>
                </>
              ) : (
                <>
                  <span>Créer ma boutique</span>
                  <ArrowRight
                    size={16}
                    className="transition-transform group-hover:translate-x-1"
                  />
                </>
              )}
            </button>
          </form>

          <p className="mt-3 text-center text-[10.5px] leading-relaxed text-slate-400 sm:text-[11px]">
            Le type façonne le catalogue, les commandes et les réglages — il ne se change pas
            ensuite.
          </p>
        </div>
      </div>
    </div>
  );
}
