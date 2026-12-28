'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Blocks,
  Check,
  Loader2,
  Palette,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type { Product, StoreData } from '@/types';
import {
  DEFAULT_APPEARANCE,
  STORE_ACCENTS,
  STORE_BADGES,
  STORE_CARD_CTAS,
  STORE_CARD_RATIOS,
  STORE_COVER_HEIGHTS,
  STORE_DENSITIES,
  STORE_HEADER_TEMPLATES,
  STORE_RADII,
  STORE_RECIPES,
  STORE_SURFACES,
  STORE_TYPES,
  appearanceIsReadable,
  applyRecipe,
  normalizeAppearance,
  type StoreAppearance,
  type StoreBlock,
} from '@/lib/storeAppearance';
import { StoreAppearanceProvider } from '@/components/store/StoreAppearanceContext';
import StoreProfileHeader from '@/components/store/StoreProfileHeader';
import { ProductTile } from '@/components/storefront/ProductTile';
import {
  publishStoreAppearanceAction,
  resetStoreAppearanceAction,
  saveStoreAppearanceDraftAction,
} from '@/app/actions/store';

/* ------------------------------------------------------------------ */
/* Contrôles                                                          */
/* ------------------------------------------------------------------ */

function Choice<T extends string>({
  label,
  hint,
  value,
  options,
  onChange,
}: {
  label: string;
  hint?: string;
  value: T;
  options: { key: T; label: string; hint?: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[13px] font-medium text-[#111111]">{label}</p>
        {hint && <p className="text-[11px] text-[#8a8a8a]">{hint}</p>}
      </div>
      <div role="group" aria-label={label} className="mt-1.5 flex flex-wrap gap-1.5">
        {options.map((option) => {
          const active = option.key === value;
          return (
            <button
              key={option.key}
              type="button"
              aria-pressed={active}
              title={option.hint}
              onClick={() => onChange(option.key)}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 text-[12.5px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111111] ${
                active
                  ? 'border-[#111111] bg-[#111111] text-white'
                  : 'border-[#e6e6e6] bg-white text-[#333333] hover:border-[#c9c9c9]'
              }`}
            >
              {active && <Check size={12} strokeWidth={3} aria-hidden="true" />}
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-3">
      <span className="min-w-0">
        <span className="block text-[13px] font-medium text-[#111111]">{label}</span>
        {hint && <span className="mt-0.5 block text-[11px] leading-4 text-[#8a8a8a]">{hint}</span>}
      </span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-[#111111]"
      />
    </label>
  );
}

function Section({
  title,
  description,
  children,
  icon,
}: {
  title: string;
  description: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-[#ececec] bg-white p-3.5 sm:p-4">
      <header className="mb-3 flex items-start gap-2">
        <span className="mt-0.5 text-[#555555]" aria-hidden="true">{icon}</span>
        <div>
          <h3 className="text-[13.5px] font-semibold tracking-[-0.01em] text-[#111111]">{title}</h3>
          <p className="mt-0.5 text-[11.5px] leading-4 text-[#8a8a8a]">{description}</p>
        </div>
      </header>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Éditeur                                                            */
/* ------------------------------------------------------------------ */

interface StoreAppearanceEditorProps {
  store: StoreData;
  notify?: (message: string, type: 'success' | 'error' | 'info' | 'warning', title?: string) => void;
  onPublished?: () => void;
  /** Produits utilisés pour l'aperçu (3 à 6 suffisent). */
  previewProducts?: Product[];
}

export default function StoreAppearanceEditor({
  store,
  notify,
  onPublished,
  previewProducts = [],
}: StoreAppearanceEditorProps) {
  // L'éditeur reprend le brouillon s'il existe (un `{}` ou un objet vide ne
  // doit pas écraser une apparence publiée), sinon l'apparence en ligne.
  const [appearance, setAppearance] = useState<StoreAppearance>(() => {
    const draft = store.appearanceDraft;
    const hasDraft = draft && typeof draft === 'object' && Object.keys(draft).length > 0;
    return normalizeAppearance(hasDraft ? draft : (store.appearance ?? DEFAULT_APPEARANCE));
  });
  const [device, setDevice] = useState<'mobile' | 'desktop'>('mobile');
  const [busy, setBusy] = useState<'draft' | 'publish' | 'reset' | null>(null);
  const [dirty, setDirty] = useState(false);
  // Compteur d'identifiants de blocs : stable, sans `Date.now` au rendu.
  const blockSeq = useRef(0);

  /*
   * Fusion simple, sans normalisation : `normalizeAppearance` compresse les
   * espaces et rogne les fins de chaîne, ce qui mangerait l'espace que le
   * vendeur vient de taper entre deux mots. Les valeurs des contrôles sont
   * déjà des presets valides ; la validation serveur reste la seule
   * autoritaire au moment d'enregistrer.
   */
  const patch = useCallback((next: Partial<StoreAppearance>) => {
    setAppearance((current) => ({ ...current, ...next }));
    setDirty(true);
  }, []);

  const patchHeader = useCallback((next: Partial<StoreAppearance['header']>) => {
    setAppearance((current) => ({ ...current, header: { ...current.header, ...next } }));
    setDirty(true);
  }, []);

  const patchLayout = useCallback((next: Partial<StoreAppearance['layout']>) => {
    setAppearance((current) => ({ ...current, layout: { ...current.layout, ...next } }));
    setDirty(true);
  }, []);

  const patchCard = useCallback((next: Partial<StoreAppearance['card']>) => {
    setAppearance((current) => ({ ...current, card: { ...current.card, ...next } }));
    setDirty(true);
  }, []);

  const patchTrust = useCallback((next: Partial<StoreAppearance['trust']>) => {
    setAppearance((current) => ({ ...current, trust: { ...current.trust, ...next } }));
    setDirty(true);
  }, []);

  const readable = useMemo(() => appearanceIsReadable(appearance), [appearance]);
  const storeName = store.settings?.name || store.name || 'Votre boutique';

  const addBlock = (type: StoreBlock['type']) => {
    if (appearance.blocks.length >= 6) {
      notify?.('Six blocs maximum', 'warning');
      return;
    }
    blockSeq.current += 1;
    const id = `bloc-n${blockSeq.current}`;
    const block: StoreBlock =
      type === 'text'
        ? { id, type, title: 'Notre histoire', body: 'Deux lignes suffisent pour donner envie.' }
        : type === 'image'
          ? { id, type, src: '', title: '' }
          : type === 'gallery'
            ? { id, type, images: [], title: 'Galerie' }
            : { id, type, body: 'Livraison offerte cette semaine', href: '' };
    // Pas de normalisation ici : un bloc image sans URL encore saisie doit
    // rester visible dans l'éditeur. Le serveur écarte les blocs incomplets à
    // l'enregistrement.
    setAppearance((current) => ({ ...current, blocks: [...current.blocks, block] }));
    setDirty(true);
  };

  const updateBlock = (id: string, next: Partial<StoreBlock>) => {
    setAppearance((current) => ({
      ...current,
      blocks: current.blocks.map((block) => (block.id === id ? { ...block, ...next } : block)),
    }));
    setDirty(true);
  };

  const removeBlock = (id: string) => {
    setAppearance((current) => ({
      ...current,
      blocks: current.blocks.filter((block) => block.id !== id),
    }));
    setDirty(true);
  };

  const saveDraft = async () => {
    setBusy('draft');
    const result = await saveStoreAppearanceDraftAction(store.id, appearance);
    setBusy(null);
    if (result.success) {
      if (result.appearance) setAppearance(result.appearance);
      setDirty(false);
      notify?.('Brouillon enregistré', 'success');
    } else {
      notify?.(result.error || 'Enregistrement impossible', 'error');
    }
  };

  const publish = async () => {
    setBusy('publish');
    const result = await publishStoreAppearanceAction(store.id, appearance);
    setBusy(null);
    if (result.success) {
      if (result.appearance) setAppearance(result.appearance);
      setDirty(false);
      notify?.('Votre boutique est à jour', 'success');
      onPublished?.();
    } else {
      notify?.(result.error || 'Publication impossible', 'error');
    }
  };

  const reset = async () => {
    setBusy('reset');
    const result = await resetStoreAppearanceAction(store.id);
    setBusy(null);
    if (result.success) {
      setAppearance(DEFAULT_APPEARANCE);
      setDirty(false);
      notify?.('Apparence d’origine restaurée', 'info');
      onPublished?.();
    } else {
      notify?.(result.error || 'Réinitialisation impossible', 'error');
    }
  };

  const coverImage =
    (typeof store.settings?.coverImage === 'string' && store.settings.coverImage.trim()) ||
    (typeof store.settings?.logo === 'string' && store.settings.logo.trim()) ||
    null;

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:items-start lg:gap-5">
      {/* ------------------------------ Options ------------------------------ */}
      <div className="min-w-0 space-y-3">
        {/* Recettes */}
        <Section
          title="Partir d’une base"
          description="Une combinaison cohérente en un clic. Vos textes et vos blocs sont conservés."
          icon={<Sparkles size={15} />}
        >
          <div className="grid gap-1.5 sm:grid-cols-2">
            {STORE_RECIPES.map((recipe) => (
              <button
                key={recipe.key}
                type="button"
                onClick={() => {
                  setAppearance((current) => applyRecipe(current, recipe));
                  setDirty(true);
                }}
                className="rounded-lg border border-[#e6e6e6] bg-white p-2.5 text-left transition-colors hover:border-[#c9c9c9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111111]"
              >
                <span className="block text-[12.5px] font-medium text-[#111111]">{recipe.label}</span>
                <span className="mt-0.5 block text-[11px] leading-4 text-[#8a8a8a]">{recipe.hint}</span>
              </button>
            ))}
          </div>
        </Section>

        {/* Identité */}
        <Section
          title="Identité"
          description="La couleur d’action, le fond, la typographie et les angles de toute la boutique."
          icon={<Palette size={15} />}
        >
          <div>
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-[13px] font-medium text-[#111111]">Couleur d’accent</p>
              <p className="text-[11px] text-[#8a8a8a]">Contraste vérifié</p>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {STORE_ACCENTS.map((accent) => {
                const active = appearance.accent === accent.key;
                return (
                  <button
                    key={accent.key}
                    type="button"
                    aria-pressed={active}
                    aria-label={accent.label}
                    title={accent.label}
                    onClick={() => patch({ accent: accent.key })}
                    className={`flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111111] ${
                      active ? 'border-[#111111] text-[#111111]' : 'border-[#e6e6e6] text-[#555555] hover:border-[#c9c9c9]'
                    }`}
                  >
                    <span
                      className="h-3.5 w-3.5 shrink-0 rounded-full"
                      style={{ backgroundColor: accent.accent }}
                      aria-hidden="true"
                    />
                    {accent.label}
                  </button>
                );
              })}
            </div>
            {!readable && (
              <p role="status" className="mt-1.5 rounded-lg bg-amber-50 px-2 py-1.5 text-[11px] text-amber-800">
                Ce duo serait difficile à lire. Choisissez une autre combinaison.
              </p>
            )}
          </div>

          <Choice
            label="Fond de la boutique"
            value={appearance.surface}
            options={STORE_SURFACES.map((entry) => ({ key: entry.key, label: entry.label }))}
            onChange={(surface) => patch({ surface })}
          />
          <Choice
            label="Typographie"
            value={appearance.type}
            options={STORE_TYPES.map((entry) => ({ key: entry.key, label: entry.label, hint: entry.hint }))}
            onChange={(type) => patch({ type })}
          />
          <Choice
            label="Angles"
            value={appearance.radius}
            options={STORE_RADII.map((entry) => ({ key: entry.key, label: entry.label }))}
            onChange={(radius) => patch({ radius })}
          />
          <Choice
            label="Densité"
            value={appearance.density}
            options={STORE_DENSITIES.map((entry) => ({ key: entry.key, label: entry.label }))}
            onChange={(density) => patch({ density })}
          />
        </Section>

        {/* En-tête */}
        <Section
          title="En-tête"
          description="La première chose que voit un acheteur en arrivant."
          icon={<Blocks size={15} />}
        >
          <Choice
            label="Gabarit"
            value={appearance.header.template}
            options={STORE_HEADER_TEMPLATES.map((entry) => ({
              key: entry.key,
              label: entry.label,
              hint: entry.hint,
            }))}
            onChange={(template) => patchHeader({ template })}
          />
          {appearance.header.template !== 'editorial' && appearance.header.template !== 'minimal' && (
            <Choice
              label="Hauteur de la couverture"
              value={appearance.header.coverHeight}
              options={STORE_COVER_HEIGHTS.map((entry) => ({ key: entry.key, label: entry.label }))}
              onChange={(coverHeight) => patchHeader({ coverHeight })}
            />
          )}
          <div>
            <label className="block text-[13px] font-medium text-[#111111]" htmlFor="store-tagline">
              Accroche
            </label>
            <p className="mt-0.5 text-[11px] text-[#8a8a8a]">Une ligne, 60 caractères.</p>
            <input
              id="store-tagline"
              type="text"
              maxLength={60}
              value={appearance.header.tagline}
              onChange={(event) => patchHeader({ tagline: event.target.value })}
              placeholder="Cosmétiques naturels, faits à Cotonou"
              className="mt-1.5 min-h-9 w-full rounded-lg border border-[#e6e6e6] px-3 text-[13px] text-[#111111] outline-none transition-colors focus:border-[#111111]"
            />
          </div>
          <div>
            <p className="text-[13px] font-medium text-[#111111]">Badges de réassurance</p>
            <p className="mt-0.5 text-[11px] text-[#8a8a8a]">Trois au maximum.</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {STORE_BADGES.map((badge) => {
                const active = appearance.header.badges.includes(badge.key);
                return (
                  <button
                    key={badge.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      const next = active
                        ? appearance.header.badges.filter((key) => key !== badge.key)
                        : [...appearance.header.badges, badge.key];
                      patchHeader({ badges: next.slice(0, 3) });
                    }}
                    className={`inline-flex min-h-8 items-center gap-1 rounded-lg border px-2.5 text-[12px] transition-colors ${
                      active ? 'border-[#111111] bg-[#111111] text-white' : 'border-[#e6e6e6] bg-white text-[#333333]'
                    }`}
                  >
                    {active && <Check size={11} strokeWidth={3} aria-hidden="true" />}
                    {badge.label}
                  </button>
                );
              })}
            </div>
          </div>
          <Toggle
            label="Afficher la description"
            hint="Deux lignes sous le nom, avec « Voir plus »."
            checked={appearance.layout.showAbout}
            onChange={(showAbout) => patchLayout({ showAbout })}
          />
          <Toggle
            label="Afficher les compteurs"
            checked={appearance.layout.showStats}
            onChange={(showStats) => patchLayout({ showStats })}
          />
          <Toggle
            label="Afficher les réseaux sociaux"
            checked={appearance.layout.showSocials}
            onChange={(showSocials) => patchLayout({ showSocials })}
          />
        </Section>

        {/* Cartes produit */}
        <Section
          title="Cartes produit"
          description="Le format des vignettes dans le catalogue."
          icon={<Upload size={15} />}
        >
          <Choice
            label="Format du visuel"
            value={appearance.card.ratio}
            options={STORE_CARD_RATIOS.map((entry) => ({ key: entry.key, label: entry.label }))}
            onChange={(ratio) => patchCard({ ratio })}
          />
          <Choice
            label="Bouton d’ajout"
            value={appearance.card.cta}
            options={STORE_CARD_CTAS.map((entry) => ({ key: entry.key, label: entry.label, hint: entry.hint }))}
            onChange={(cta) => patchCard({ cta })}
          />
          <Choice
            label="Colonnes sur ordinateur"
            value={String(appearance.layout.desktopColumns) as '3' | '4' | '5'}
            options={[
              { key: '3' as const, label: '3' },
              { key: '4' as const, label: '4' },
              { key: '5' as const, label: '5' },
            ]}
            onChange={(value) => patchLayout({ desktopColumns: Number(value) as 3 | 4 | 5 })}
          />
          <Choice
            label="Colonnes sur téléphone"
            value={String(appearance.layout.mobileColumns) as '1' | '2'}
            options={[
              { key: '1' as const, label: '1' },
              { key: '2' as const, label: '2' },
            ]}
            onChange={(value) => patchLayout({ mobileColumns: Number(value) as 1 | 2 })}
          />
          <Toggle
            label="Prix barré en promotion"
            checked={appearance.card.strikePrice}
            onChange={(strikePrice) => patchCard({ strikePrice })}
          />
          <Toggle
            label="Note et ventes sous le titre"
            checked={appearance.card.meta}
            onChange={(meta) => patchCard({ meta })}
          />
        </Section>

        {/* Confiance */}
        <Section
          title="Confiance et contact"
          description="Ce qui rassure avant l’achat. Facultatif."
          icon={<Check size={15} />}
        >
          <div>
            <label className="block text-[13px] font-medium text-[#111111]" htmlFor="store-whatsapp">
              WhatsApp
            </label>
            <input
              id="store-whatsapp"
              type="text"
              inputMode="tel"
              maxLength={24}
              value={appearance.trust.whatsapp}
              onChange={(event) => patchTrust({ whatsapp: event.target.value })}
              placeholder="+229 01 23 45 67 89"
              className="mt-1.5 min-h-9 w-full rounded-lg border border-[#e6e6e6] px-3 text-[13px] outline-none transition-colors focus:border-[#111111]"
            />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label className="block text-[13px] font-medium text-[#111111]" htmlFor="store-delivery">
                Livraison
              </label>
              <input
                id="store-delivery"
                type="text"
                maxLength={80}
                value={appearance.trust.delivery}
                onChange={(event) => patchTrust({ delivery: event.target.value })}
                placeholder="Cotonou et environs"
                className="mt-1.5 min-h-9 w-full rounded-lg border border-[#e6e6e6] px-3 text-[13px] outline-none transition-colors focus:border-[#111111]"
              />
            </div>
            <div>
              <label className="block text-[13px] font-medium text-[#111111]" htmlFor="store-delay">
                Délai
              </label>
              <input
                id="store-delay"
                type="text"
                maxLength={40}
                value={appearance.trust.delay}
                onChange={(event) => patchTrust({ delay: event.target.value })}
                placeholder="24 à 48 h"
                className="mt-1.5 min-h-9 w-full rounded-lg border border-[#e6e6e6] px-3 text-[13px] outline-none transition-colors focus:border-[#111111]"
              />
            </div>
          </div>
          <div>
            <label className="block text-[13px] font-medium text-[#111111]" htmlFor="store-returns">
              Politique de retour
            </label>
            <textarea
              id="store-returns"
              rows={2}
              maxLength={300}
              value={appearance.trust.returns}
              onChange={(event) => patchTrust({ returns: event.target.value })}
              className="mt-1.5 w-full resize-none rounded-lg border border-[#e6e6e6] px-3 py-2 text-[13px] outline-none transition-colors focus:border-[#111111]"
            />
          </div>
        </Section>

        {/* Blocs */}
        <Section
          title="Blocs de contenu"
          description="Six blocs maximum, en tête de boutique. Aucun HTML : que du texte et des images."
          icon={<Blocks size={15} />}
        >
          <div className="flex flex-wrap gap-1.5">
            {(['text', 'image', 'gallery', 'promo'] as StoreBlock['type'][]).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => addBlock(type)}
                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-dashed border-[#c9c9c9] px-2.5 text-[12px] text-[#333333] transition-colors hover:border-[#111111]"
              >
                + {type === 'text' ? 'Texte' : type === 'image' ? 'Image' : type === 'gallery' ? 'Galerie' : 'Bandeau'}
              </button>
            ))}
          </div>

          {appearance.blocks.map((block) => (
            <div key={block.id} className="rounded-lg border border-[#ededed] bg-[#fafafa] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-[#8a8a8a]">
                  {block.type}
                </span>
                <button
                  type="button"
                  onClick={() => removeBlock(block.id)}
                  aria-label="Supprimer ce bloc"
                  className="rounded p-1 text-[#8a8a8a] transition-colors hover:text-[#111111]"
                >
                  <Trash2 size={13} />
                </button>
              </div>
              {block.type !== 'gallery' && (
                <input
                  type="text"
                  value={block.title ?? ''}
                  maxLength={80}
                  onChange={(event) => updateBlock(block.id, { title: event.target.value })}
                  placeholder="Titre"
                  className="mt-1.5 min-h-8 w-full rounded-md border border-[#e6e6e6] bg-white px-2 text-[12.5px] outline-none focus:border-[#111111]"
                />
              )}
              {(block.type === 'text' || block.type === 'promo') && (
                <textarea
                  rows={2}
                  value={block.body ?? ''}
                  maxLength={block.type === 'promo' ? 80 : 400}
                  onChange={(event) => updateBlock(block.id, { body: event.target.value })}
                  placeholder={block.type === 'promo' ? 'Message du bandeau' : 'Votre texte'}
                  className="mt-1.5 w-full resize-none rounded-md border border-[#e6e6e6] bg-white px-2 py-1.5 text-[12.5px] outline-none focus:border-[#111111]"
                />
              )}
              {block.type === 'gallery' ? (
                <>
                  <textarea
                    rows={3}
                    value={(block.images ?? []).join('\n')}
                    onChange={(event) =>
                      updateBlock(block.id, {
                        images: event.target.value
                          .split('\n')
                          .map((line) => line.trim())
                          .filter(Boolean)
                          .slice(0, 6),
                      })
                    }
                    placeholder="Une adresse d’image par ligne (6 maximum)"
                    className="mt-1.5 w-full resize-none rounded-md border border-[#e6e6e6] bg-white px-2 py-1.5 text-[12.5px] outline-none focus:border-[#111111]"
                  />
                  <p className="mt-1 text-[11px] text-[#8a8a8a]">
                    {(block.images ?? []).length}/6 image{(block.images ?? []).length > 1 ? 's' : ''}
                  </p>
                </>
              ) : (block.type === 'image' || block.type === 'promo') ? (
                <input
                  type="url"
                  value={block.type === 'image' ? (block.src ?? '') : (block.href ?? '')}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (block.type === 'image') updateBlock(block.id, { src: value });
                    else updateBlock(block.id, { href: value });
                  }}
                  placeholder={
                    block.type === 'promo' ? 'Lien du bandeau (https://…)' : 'Adresse de l’image (https://…)'
                  }
                  className="mt-1.5 min-h-8 w-full rounded-md border border-[#e6e6e6] bg-white px-2 text-[12.5px] outline-none focus:border-[#111111]"
                />
              ) : null}
            </div>
          ))}
        </Section>

        {/* Actions */}
        <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-[#ececec] bg-white/95 p-2.5 backdrop-blur">
          <button
            type="button"
            onClick={publish}
            disabled={busy !== null}
            className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-[#111111] px-4 text-[13px] font-medium text-white transition-colors hover:bg-black disabled:opacity-60"
          >
            {busy === 'publish' ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
            Publier
          </button>
          <button
            type="button"
            onClick={saveDraft}
            disabled={busy !== null}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[#e6e6e6] px-3 text-[13px] text-[#333333] transition-colors hover:border-[#c9c9c9] disabled:opacity-60"
          >
            {busy === 'draft' ? <Loader2 size={15} className="animate-spin" /> : null}
            Brouillon
          </button>
          <button
            type="button"
            onClick={reset}
            disabled={busy !== null}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-2.5 text-[13px] text-[#666666] transition-colors hover:text-[#111111] disabled:opacity-60"
          >
            <RotateCcw size={14} />
            Réinitialiser
          </button>
          {dirty && <span className="text-[11px] text-[#8a8a8a]">Modifications non publiées</span>}
        </div>
      </div>

      {/* ----------------------------- Aperçu ----------------------------- */}
      <div className="min-w-0 lg:sticky lg:top-4">
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#8a8a8a]">Aperçu</p>
          <div className="flex gap-1">
            {(['mobile', 'desktop'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={device === value}
                onClick={() => setDevice(value)}
                className={`rounded-md px-2 py-1 text-[11px] transition-colors ${
                  device === value ? 'bg-[#111111] text-white' : 'text-[#666666] hover:text-[#111111]'
                }`}
              >
                {value === 'mobile' ? 'Mobile' : 'Ordinateur'}
              </button>
            ))}
          </div>
        </div>

        <div
          className={`mx-auto overflow-hidden rounded-xl border border-[#e6e6e6] bg-white shadow-sm transition-all ${
            device === 'mobile' ? 'max-w-[375px]' : 'max-w-none'
          }`}
        >
          <div className="max-h-[620px] overflow-y-auto">
            <StoreAppearanceProvider value={appearance}>
              <StoreProfileHeader
                name={storeName}
                handle={store.slug ?? null}
                logo={(store.settings?.logo as string) ?? null}
                cover={coverImage}
                verified={store.isVerified}
                description={store.settings?.description || store.description}
                location={store.settings?.address || store.address}
                joinedAt={store.createdAt ?? null}
                appearance={appearance}
                stats={[{ label: 'Produits', value: previewProducts.length || 0 }]}
              />
              {previewProducts.length > 0 && (
                <div data-store-grid="" className="grid grid-cols-2 gap-2 p-2 md:grid-cols-3">
                  {previewProducts.slice(0, 6).map((product) => (
                    <ProductTile key={product.id} product={product} onAddToCart={() => {}} />
                  ))}
                </div>
              )}
            </StoreAppearanceProvider>
          </div>
        </div>

        <a
          href={`/${store.slug}`}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 inline-flex items-center gap-1 text-[12px] text-[#333333] underline-offset-2 hover:underline"
        >
          Voir la boutique en vrai
          <ArrowRight size={12} aria-hidden="true" />
        </a>
      </div>
    </div>
  );
}
