'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
  Eye,
  EyeOff,
  Globe,
  ImagePlus,
  Info,
  LayoutGrid,
  Loader2,
  Palette,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Search,
  Store,
  Trash2,
  Undo2,
} from 'lucide-react';
import type { Product, StoreData } from '@/types';
import {
  DEFAULT_APPEARANCE,
  STORE_ACCENTS,
  STORE_CARD_CTAS,
  STORE_CARD_RATIOS,
  STORE_COVER_HEIGHTS,
  STORE_COVER_OVERLAYS,
  STORE_DENSITIES,
  STORE_FONTS,
  STORE_HEADER_TEMPLATES,
  STORE_IMAGE_MAX,
  STORE_LOGO_SHAPES,
  STORE_MENU_MAX,
  STORE_MOTIONS,
  STORE_PAYMENT_METHODS,
  STORE_RADII,
  STORE_STOCK_BADGES,
  STORE_SURFACES,
  STORE_TYPES,
  accentOf,
  appearanceChanges,
  appearanceIsReadable,
  normalizeAppearance,
  type StoreAppearance,
} from '@/lib/storeAppearance';
import { StoreAppearanceProvider } from '@/components/store/StoreAppearanceContext';
import StoreProfileHeader from '@/components/store/StoreProfileHeader';
import { StoreSections } from '@/components/store/StoreSections';
import { ProductTile } from '@/components/storefront/ProductTile';
import { optimizeImage } from '@/utils/image-optimization';
import { updateStoreSettingsAction } from '@/app/actions/settings';
import { COVER_HINT, inspectCoverFile, inspectCoverSize } from '@/lib/cover-image';
import type { StoreSettings } from '@/types';
import {
  publishStoreAppearanceAction,
  resetStoreAppearanceAction,
  saveStoreAppearanceDraftAction,
} from '@/app/actions/store';

/* ------------------------------------------------------------------ */
/* Contrôles de base                                                  */
/* ------------------------------------------------------------------ */

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[12.5px] font-medium text-[#2e3236]">{label}</p>
      {hint && <p className="mt-0.5 text-[11px] leading-4 text-[#8a8a8a]">{hint}</p>}
      <div className="mt-1.5">{children}</div>
    </div>
  );
}

function TextInput({
  value,
  onChange,
  placeholder,
  maxLength = 80,
  type = 'text',
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  maxLength?: number;
  type?: 'text' | 'url' | 'tel' | 'datetime-local';
}) {
  return (
    <input
      type={type}
      value={value}
      maxLength={type === 'datetime-local' ? undefined : maxLength}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      className="min-h-9 w-full rounded-lg border border-[#e6e6e6] px-2.5 text-[12.5px] text-[#2e3236] outline-none transition-colors focus:border-[#2e3236]"
    />
  );
}

function TextArea({
  value,
  onChange,
  rows = 3,
  maxLength = 400,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  maxLength?: number;
  placeholder?: string;
}) {
  return (
    <textarea
      rows={rows}
      value={value}
      maxLength={maxLength}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      className="w-full resize-none rounded-lg border border-[#e6e6e6] px-2.5 py-1.5 text-[12.5px] outline-none transition-colors focus:border-[#2e3236]"
    />
  );
}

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
    <Field label={label} hint={hint}>
      <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
        {options.map((option) => {
          const active = option.key === value;
          return (
            <button
              key={option.key}
              type="button"
              aria-pressed={active}
              title={option.hint}
              onClick={() => onChange(option.key)}
              className={`inline-flex min-h-8 items-center gap-1 rounded-lg border px-2.5 text-[12px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2e3236] ${
                active
                  ? 'border-[#2e3236] bg-[#2e3236] text-white'
                  : 'border-[#e6e6e6] bg-white text-[#333333] hover:border-[#c9c9c9]'
              }`}
            >
              {active && <Check size={11} strokeWidth={3} aria-hidden="true" />}
              {option.label}
            </button>
          );
        })}
      </div>
    </Field>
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
        <span className="block text-[12.5px] font-medium text-[#2e3236]">{label}</span>
        {hint && <span className="mt-0.5 block text-[11px] leading-4 text-[#8a8a8a]">{hint}</span>}
      </span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-[#2e3236]"
      />
    </label>
  );
}

/* ------------------------------------------------------------------ */
/* Éditeur                                                            */
/* ------------------------------------------------------------------ */

type NodeKey = 'identity' | 'header' | 'catalogue' | 'seo';

const NODES: { key: NodeKey; label: string; icon: React.ReactNode }[] = [
  { key: 'identity', label: 'Identité', icon: <Palette size={15} /> },
  { key: 'header', label: 'En-tête', icon: <Store size={15} /> },
  { key: 'catalogue', label: 'Catalogue', icon: <LayoutGrid size={15} /> },
  { key: 'seo', label: 'Partage', icon: <Globe size={15} /> },
];

interface StoreAppearanceEditorProps {
  store: StoreData;
  notify?: (message: string, type: 'success' | 'error' | 'info' | 'warning', title?: string) => void;
  onPublished?: () => void;
  /** Produits utilisés pour l'aperçu et les sections de démonstration. */
  previewProducts?: Product[];
}

export default function StoreAppearanceEditor({
  store,
  notify,
  onPublished,
  previewProducts = [],
}: StoreAppearanceEditorProps) {
  /* ---------------------------- État principal ---------------------------- */
  const published = useMemo(() => normalizeAppearance(store.appearance), [store.appearance]);

  const [appearance, setAppearance] = useState<StoreAppearance>(() => {
    const draft = store.appearanceDraft;
    const hasDraft = draft && typeof draft === 'object' && Object.keys(draft).length > 0;
    return normalizeAppearance(hasDraft ? draft : (store.appearance ?? DEFAULT_APPEARANCE));
  });
  const [node, setNode] = useState<NodeKey>('identity');
  const [device, setDevice] = useState<'mobile' | 'desktop'>('mobile');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [past, setPast] = useState<StoreAppearance[]>([]);
  const [future, setFuture] = useState<StoreAppearance[]>([]);
  const [uploading, setUploading] = useState(false);
  const seq = useRef(0);
  /** Couverture : valeur enregistrée localement après dépôt, sans rechargement. */
  const [coverDraft, setCoverDraft] = useState<string | null>(null);
  const [coverBusy, setCoverBusy] = useState(false);
  /** Couverture déjà en place mais hors format : on le dit, sans bloquer. */
  const [coverWarning, setCoverWarning] = useState<string | null>(null);

  const storeName = store.settings?.name || store.name || 'Votre boutique';
  // Même règle que la vitrine publique : jamais le logo en couverture (étiré,
  // il devient flou). Sans photo, l'aperçu montre le dégradé neutre.
  const coverImage =
    coverDraft ??
    ((typeof store.settings?.coverImage === 'string' && store.settings.coverImage.trim()) || null);

  /* ------------------------------- Mutations ------------------------------ */

  /*
   * Fusion simple, sans normalisation : `normalizeAppearance` compresse les
   * espaces et rogne les fins de chaîne, ce qui mangerait l'espace que le
   * vendeur vient de taper entre deux mots. La validation serveur reste la
   * seule autoritaire au moment d'enregistrer.
   */
  const commit = useCallback((next: StoreAppearance) => {
    setAppearance((current) => {
      setPast((stack) => [...stack.slice(-19), current]);
      setFuture([]);
      return next;
    });
    setDirty(true);
  }, []);

  const patch = useCallback(
    (partial: Partial<StoreAppearance>) => commit({ ...appearance, ...partial }),
    [appearance, commit],
  );

  const patchHeader = useCallback(
    (partial: Partial<StoreAppearance['header']>) =>
      commit({ ...appearance, header: { ...appearance.header, ...partial } }),
    [appearance, commit],
  );

  const patchLayout = useCallback(
    (partial: Partial<StoreAppearance['layout']>) =>
      commit({ ...appearance, layout: { ...appearance.layout, ...partial } }),
    [appearance, commit],
  );

  const patchCard = useCallback(
    (partial: Partial<StoreAppearance['card']>) => commit({ ...appearance, card: { ...appearance.card, ...partial } }),
    [appearance, commit],
  );

  const patchSeo = useCallback(
    (partial: Partial<StoreAppearance['seo']>) => commit({ ...appearance, seo: { ...appearance.seo, ...partial } }),
    [appearance, commit],
  );

  /* ------------------------------ Téléversement --------------------------- */

  const uploadImage = async (
    file: File,
    overrides?: { maxSizeMB?: number; maxWidthOrHeight?: number; initialQuality?: number },
  ): Promise<string | null> => {
    setUploading(true);
    try {
      const optimized = await optimizeImage(
        file,
        overrides ?? { maxSizeMB: 1.5, maxWidthOrHeight: 1600 },
      );
      const form = new FormData();
      form.append('file', optimized);
      const response = await fetch('/api/seller/image', { method: 'POST', body: form });
      const payload = (await response.json()) as { success?: boolean; url?: string; error?: string };
      if (!payload.success || !payload.url) {
        notify?.(payload.error || 'Envoi impossible', 'error');
        return null;
      }
      return payload.url;
    } catch (error) {
      console.error('[apparence] téléversement impossible', error);
      notify?.('Envoi impossible', 'error');
      return null;
    } finally {
      setUploading(false);
    }
  };

  /**
   * Couverture : dépôt en 2 400 px puis écriture dans les réglages de la
   * boutique. Une couverture nette demande de la définition (elle occupe toute
   * la largeur) ; 1 600 px suffisaient à une vignette, pas à une bannière.
   */
  const saveCover = async (file: File | null) => {
    setCoverBusy(true);
    try {
      let url: string | null = null;
      if (file) {
        // Même règle que dans « Infos boutique » : hors format, rien ne part.
        const verdict = await inspectCoverFile(file);
        if (!verdict.ok) {
          notify?.(verdict.message, 'error');
          return;
        }
        url = await uploadImage(file, {
          maxSizeMB: 2,
          maxWidthOrHeight: 2400,
          initialQuality: 0.95,
        });
        if (!url) return;
      }
      const settings = { ...(store.settings ?? {}), coverImage: url ?? '' } as StoreSettings;
      const result = await updateStoreSettingsAction(store.id, settings);
      if (!result.success) {
        notify?.(result.error || 'Couverture non enregistrée', 'error');
        return;
      }
      setCoverDraft(url ?? '');
      notify?.(url ? 'Couverture mise à jour' : 'Couverture retirée', 'success');
      onPublished?.();
    } finally {
      setCoverBusy(false);
    }
  };

  /*
   * Une couverture déjà enregistrée peut dater d'avant la règle (portrait,
   * vignette). On mesure ses dimensions dans le navigateur pour prévenir le
   * vendeur ; on ne la supprime jamais d'office.
   */
  useEffect(() => {
    let cancelled = false;
    if (!coverImage) {
      const clear = window.setTimeout(() => setCoverWarning(null), 0);
      return () => {
        cancelled = true;
        window.clearTimeout(clear);
      };
    }
    const image = new window.Image();
    image.onload = () => {
      if (cancelled) return;
      const verdict = inspectCoverSize(image.naturalWidth, image.naturalHeight);
      setCoverWarning(verdict.ok ? null : verdict.message);
    };
    image.onerror = () => {
      if (!cancelled) setCoverWarning(null);
    };
    image.src = coverImage;
    return () => {
      cancelled = true;
    };
  }, [coverImage]);

  /* ------------------------- Enregistrement auto -------------------------- */

  useEffect(() => {
    if (!dirty) return;
    const timer = window.setTimeout(() => {
      setSaving(true);
      saveStoreAppearanceDraftAction(store.id, appearance)
        .then((result) => {
          if (!result.success) notify?.(result.error || 'Brouillon non enregistré', 'error');
        })
        .finally(() => setSaving(false));
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [appearance, dirty, notify, store.id]);

  /* ------------------------------ Actions -------------------------------- */

  const changes = appearanceChanges(appearance, published);
  const readable = appearanceIsReadable(appearance);

  const publish = async () => {
    if (!readable) {
      notify?.('Contraste insuffisant : choisissez une autre couleur', 'warning');
      return;
    }
    setPublishing(true);
    const result = await publishStoreAppearanceAction(store.id, appearance);
    setPublishing(false);
    if (!result.success) {
      notify?.(result.error || 'Publication impossible', 'error');
      return;
    }
    if (result.appearance) setAppearance(result.appearance);
    setDirty(false);
    setPast([]);
    setFuture([]);
    notify?.('Votre boutique est à jour', 'success');
    onPublished?.();
  };

  const reset = async () => {
    setPublishing(true);
    const result = await resetStoreAppearanceAction(store.id);
    setPublishing(false);
    if (!result.success) {
      notify?.(result.error || 'Réinitialisation impossible', 'error');
      return;
    }
    setAppearance(DEFAULT_APPEARANCE);
    setDirty(false);
    notify?.('Apparence d\u2019origine restaurée', 'info');
    onPublished?.();
  };

  const undo = () => {
    setPast((stack) => {
      if (!stack.length) return stack;
      const previous = stack[stack.length - 1];
      setFuture((forward) => [appearance, ...forward].slice(0, 20));
      setAppearance(previous);
      setDirty(true);
      return stack.slice(0, -1);
    });
  };

  const redo = () => {
    setFuture((stack) => {
      if (!stack.length) return stack;
      const next = stack[0];
      setPast((back) => [...back, appearance].slice(-20));
      setAppearance(next);
      setDirty(true);
      return stack.slice(1);
    });
  };

  /* -------------------------------- Rendu -------------------------------- */

  const accent = accentOf(appearance);

  return (
    <div className="grid gap-3 xl:grid-cols-[190px_minmax(0,1fr)_300px] xl:items-start xl:gap-4">
      {/* --------------------------- Arborescence --------------------------- */}
      <nav
        aria-label="Réglages de l’apparence"
        className="flex gap-1 overflow-x-auto rounded-xl border border-[#ececec] bg-white p-1.5 xl:sticky xl:top-4 xl:flex-col xl:overflow-visible"
      >
        {NODES.map((entry) => {
          const active = node === entry.key;
          return (
            <button
              key={entry.key}
              type="button"
              aria-current={active ? 'true' : undefined}
              onClick={() => setNode(entry.key)}
              className={`flex shrink-0 items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2e3236] ${
                active ? 'bg-[#2e3236] text-white' : 'text-[#333333] hover:bg-[#f5f5f5]'
              }`}
            >
              <span aria-hidden="true">{entry.icon}</span>
              {entry.label}
            </button>
          );
        })}
      </nav>

      {/* ------------------------------ Aperçu ------------------------------ */}
      <div className="order-3 min-w-0 xl:order-2">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex gap-1">
              {(
                [
                  { key: 'mobile', label: 'Mobile' },
                  { key: 'desktop', label: 'Ordinateur' },
                ] as const
              ).map((entry) => (
                <button
                  key={entry.key}
                  type="button"
                  aria-pressed={device === entry.key}
                  onClick={() => setDevice(entry.key)}
                  className={`rounded-md px-2 py-1 text-[11px] transition-colors ${
                    device === entry.key ? 'bg-[#2e3236] text-white' : 'text-[#666666] hover:text-[#2e3236]'
                  }`}
                >
                  {entry.label}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-[#8a8a8a]">
              {device === 'mobile' ? '375 px' : '1024 px'}
            </span>
          </div>
        </div>

        {!readable && (
          <p role="status" className="mb-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11.5px] text-amber-800">
            Contraste accent / fond insuffisant ({accent.label}). Choisissez un accent plus sombre pour rester
            lisible.
          </p>
        )}

        <div
          className={`mx-auto overflow-hidden rounded-xl border border-[#e6e6e6] bg-white shadow-sm ${
            device === 'mobile' ? 'max-w-[375px]' : 'max-w-none'
          }`}
        >
          <div className="max-h-[680px] overflow-y-auto">
            <StoreAppearanceProvider value={appearance}>
                <>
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
                  <div className="space-y-2.5 p-2">
                    <StoreSections
                      sections={appearance.sections}
                      zone="top"
                      appearance={appearance}
                      slug={store.slug ?? ''}
                      products={previewProducts.slice(0, 12)}
                      reviews={[]}
                      categories={[]}
                    />
                    {previewProducts.length > 0 && (
                      <div
                        data-store-grid=""
                        className={`grid gap-2 ${
                          appearance.layout.mobileColumns === 1 ? 'grid-cols-1' : 'grid-cols-2'
                        } md:grid-cols-3`}
                      >
                        {previewProducts.slice(0, 6).map((product) => (
                          <div key={product.id} className="pointer-events-none">
                            <ProductTile product={product} onAddToCart={() => {}} />
                          </div>
                        ))}
                      </div>
                    )}
                    <StoreSections
                      sections={appearance.sections}
                      zone="bottom"
                      appearance={appearance}
                      slug={store.slug ?? ''}
                      products={previewProducts.slice(0, 12)}
                      reviews={[]}
                      categories={[]}
                    />
                  </div>
                </>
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
          <ChevronRight size={12} aria-hidden="true" />
        </a>
      </div>

      {/* ----------------------------- Inspecteur ---------------------------- */}
      <div className="order-2 min-w-0 space-y-3 xl:order-3">
        <section className="rounded-xl border border-[#ececec] bg-white p-3">
          {/* Identité */}
          {node === 'identity' && (
            <div className="space-y-3">
              <div>
                <p className="text-[12.5px] font-medium text-[#2e3236]">Couleur d’accent</p>
                <p className="mt-0.5 text-[11px] text-[#8a8a8a]">Contraste vérifié (AA) sur le fond choisi.</p>
                <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                  {STORE_ACCENTS.map((entry) => {
                    const active = appearance.accent === entry.key;
                    return (
                      <button
                        key={entry.key}
                        type="button"
                        aria-pressed={active}
                        aria-label={entry.label}
                        title={entry.label}
                        onClick={() => patch({ accent: entry.key })}
                        className={`flex flex-col items-center gap-1 rounded-lg border px-1 py-1.5 text-[10px] transition-colors ${
                          active ? 'border-[#2e3236] text-[#2e3236]' : 'border-[#ececec] text-[#666666]'
                        }`}
                      >
                        <span
                          className="h-5 w-5 rounded-full ring-1 ring-black/10"
                          style={{ backgroundColor: entry.key === 'custom' ? appearance.customAccent : entry.accent }}
                          aria-hidden="true"
                        />
                        <span className="w-full truncate text-center">{entry.label}</span>
                      </button>
                    );
                  })}
                </div>
                {appearance.accent === 'custom' && (
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      type="color"
                      aria-label="Couleur personnalisée"
                      value={appearance.customAccent}
                      onChange={(event) => patch({ customAccent: event.target.value })}
                      className="h-9 w-12 cursor-pointer rounded-md border border-[#e6e6e6] bg-white"
                    />
                    <TextInput
                      value={appearance.customAccent}
                      onChange={(value) => patch({ customAccent: value })}
                      maxLength={7}
                    />
                  </div>
                )}
              </div>

              <Choice
                label="Fond"
                value={appearance.surface}
                options={STORE_SURFACES.map((entry) => ({ key: entry.key, label: entry.label }))}
                onChange={(surface) => patch({ surface })}
              />
              <Choice
                label="Échelle typographique"
                value={appearance.type}
                options={STORE_TYPES.map((entry) => ({ key: entry.key, label: entry.label, hint: entry.hint }))}
                onChange={(type) => patch({ type })}
              />
              <Choice
                label="Police"
                hint="Aucun téléchargement : piles système."
                value={appearance.font}
                options={STORE_FONTS.map((entry) => ({ key: entry.key, label: entry.label, hint: entry.hint }))}
                onChange={(font) => patch({ font })}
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
              <Choice
                label="Animations"
                value={appearance.motion}
                options={STORE_MOTIONS.map((entry) => ({ key: entry.key, label: entry.label, hint: entry.hint }))}
                onChange={(motion) => patch({ motion })}
              />
            </div>
          )}

          {/* En-tête */}
          {node === 'header' && (
            <div className="space-y-3">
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
              <Choice
                label="Hauteur de couverture"
                value={appearance.header.coverHeight}
                options={STORE_COVER_HEIGHTS.map((entry) => ({ key: entry.key, label: entry.label }))}
                onChange={(coverHeight) => patchHeader({ coverHeight })}
              />
              <Choice
                label="Voile sur la couverture"
                value={appearance.header.coverOverlay}
                options={STORE_COVER_OVERLAYS.map((entry) => ({ key: entry.key, label: entry.label }))}
                onChange={(coverOverlay) => patchHeader({ coverOverlay })}
              />
              <Field
                label="Photo de couverture"
                hint={`${COVER_HINT} Une image hors format est refusée.`}
              >
                <div className="flex items-center gap-2">
                  <div className="relative h-14 w-24 shrink-0 overflow-hidden rounded-lg border border-[#ececec] bg-[#f4f4f4]">
                    {coverImage ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={coverImage} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center text-[10px] text-[#9a9a9a]">
                        Aucune
                      </span>
                    )}
                  </div>
                  <div className="flex flex-1 flex-wrap gap-1.5">
                    <label
                      className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[#e2e2e2] px-2.5 text-[12px] text-[#2e3236] ${
                        coverBusy || uploading ? 'pointer-events-none opacity-50' : 'hover:border-[#2e3236]'
                      }`}
                    >
                      {coverBusy ? <Loader2 size={13} className="animate-spin" /> : <ImagePlus size={13} />}
                      {coverImage ? 'Remplacer' : 'Choisir'}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          event.currentTarget.value = '';
                          if (file) void saveCover(file);
                        }}
                      />
                    </label>
                    {coverImage && (
                      <button
                        type="button"
                        onClick={() => void saveCover(null)}
                        disabled={coverBusy}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#e2e2e2] px-2.5 text-[12px] text-[#666666] hover:border-[#2e3236] disabled:opacity-50"
                      >
                        <Trash2 size={13} /> Retirer
                      </button>
                    )}
                  </div>
                </div>
                {coverWarning && (
                  <p
                    role="status"
                    className="mt-1.5 rounded-lg bg-amber-50 px-2 py-1.5 text-[11px] leading-4 text-amber-800"
                  >
                    {coverWarning}
                  </p>
                )}
              </Field>
              <Choice
                label="Forme du logo"
                value={appearance.header.logoShape}
                options={STORE_LOGO_SHAPES.map((entry) => ({ key: entry.key, label: entry.label }))}
                onChange={(logoShape) => patchHeader({ logoShape })}
              />
              <Field label="Menu de la boutique" hint={`${STORE_MENU_MAX} entrées : #catalogue, #sections ou une URL.`}>
                <div className="space-y-1.5">
                  {appearance.header.menu.map((item, index) => (
                    <div key={item.id} className="flex items-center gap-1.5">
                      <TextInput
                        value={item.label}
                        maxLength={20}
                        onChange={(label) => {
                          const next = appearance.header.menu.map((entry, position) =>
                            position === index ? { ...entry, label } : entry,
                          );
                          patchHeader({ menu: next });
                        }}
                        placeholder="Nouveautés"
                      />
                      <TextInput
                        value={item.href}
                        maxLength={200}
                        onChange={(href) => {
                          const next = appearance.header.menu.map((entry, position) =>
                            position === index ? { ...entry, href } : entry,
                          );
                          patchHeader({ menu: next });
                        }}
                        placeholder="#catalogue"
                      />
                      <button
                        type="button"
                        aria-label="Retirer cette entrée"
                        onClick={() => patchHeader({ menu: appearance.header.menu.filter((_, position) => position !== index) })}
                        className="rounded p-1 text-[#8a8a8a] hover:text-[#2e3236]"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                  {appearance.header.menu.length < STORE_MENU_MAX && (
                    <button
                      type="button"
                      onClick={() => {
                        seq.current += 1;
                        patchHeader({
                          menu: [
                            ...appearance.header.menu,
                            { id: `menu-${seq.current}`, label: 'Nouveautés', href: '#catalogue' },
                          ],
                        });
                      }}
                      className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-dashed border-[#c9c9c9] px-2.5 text-[11.5px] text-[#333333]"
                    >
                      <Plus size={12} /> Ajouter une entrée
                    </button>
                  )}
                </div>
              </Field>

              <Toggle
                label="Afficher la description"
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
            </div>
          )}

          {/* Catalogue */}
          {node === 'catalogue' && (
            <div className="space-y-3">
              <Choice
                label="Présentation"
                value={appearance.layout.catalogue}
                options={[
                  { key: 'grid' as const, label: 'Grille' },
                  { key: 'list' as const, label: 'Liste' },
                ]}
                onChange={(catalogue) => patchLayout({ catalogue })}
              />
              <Choice
                label="Colonnes sur ordinateur"
                value={String(appearance.layout.desktopColumns) as '3' | '4' | '5' | '6'}
                options={[
                  { key: '3' as const, label: '3' },
                  { key: '4' as const, label: '4' },
                  { key: '5' as const, label: '5' },
                  { key: '6' as const, label: '6' },
                ]}
                onChange={(value) => patchLayout({ desktopColumns: Number(value) as 3 | 4 | 5 | 6 })}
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
                label="Pastille de stock"
                value={appearance.card.stockBadge}
                options={STORE_STOCK_BADGES.map((entry) => ({
                  key: entry.key,
                  label: entry.label,
                  hint: entry.hint,
                }))}
                onChange={(stockBadge) => patchCard({ stockBadge })}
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
              <Toggle
                label="Filtre par catégorie"
                hint="Ajoute une rangée de pastilles au-dessus du catalogue."
                checked={appearance.layout.filters}
                onChange={(filters) => patchLayout({ filters })}
              />
              <Toggle
                label="Barre panier fixe"
                checked={appearance.layout.stickyCartBar}
                onChange={(stickyCartBar) => patchLayout({ stickyCartBar })}
              />
            </div>
          )}

          {/* Partage */}
          {node === 'seo' && (
            <div className="space-y-3">
              <Field label="Titre de partage" hint="60 caractères, prérempli avec le nom de la boutique.">
                <TextInput
                  value={appearance.seo.title}
                  onChange={(title) => patchSeo({ title })}
                  placeholder={storeName}
                  maxLength={60}
                />
              </Field>
              <Field label="Description de partage" hint="155 caractères.">
                <TextArea
                  value={appearance.seo.description}
                  onChange={(description) => patchSeo({ description })}
                  rows={3}
                  maxLength={155}
                  placeholder="Ce que vend la boutique, en une phrase."
                />
              </Field>
              <div className="rounded-xl border border-[#ececec] bg-[#fafafa] p-2.5">
                <p className="text-[10.5px] uppercase tracking-[0.12em] text-[#8a8a8a]">Aperçu du partage</p>
                <div className="mt-1.5 overflow-hidden rounded-lg bg-white">
                  {coverImage && (
                    <div className="relative aspect-[1.91/1] w-full bg-[#f0f0f0]">
                      <Image src={coverImage} alt="" fill sizes="280px" className="object-cover" />
                    </div>
                  )}
                  <div className="p-2">
                    <p className="text-[10px] uppercase text-[#8a8a8a]">posmarket</p>
                    <p className="mt-0.5 line-clamp-2 text-[12.5px] font-medium text-[#2e3236]">
                      {appearance.seo.title || storeName}
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-[11px] text-[#666666]">
                      {appearance.seo.description || store.settings?.description || 'Découvrez la boutique.'}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>

        <div className="sticky bottom-0 z-10 space-y-2 rounded-xl border border-[#ececec] bg-white/95 p-2.5 backdrop-blur">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={undo}
              disabled={past.length === 0}
              aria-label="Annuler"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#e6e6e6] text-[#333333] disabled:opacity-40"
            >
              <Undo2 size={14} />
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={future.length === 0}
              aria-label="Rétablir"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#e6e6e6] text-[#333333] disabled:opacity-40"
            >
              <Redo2 size={14} />
            </button>
            <span className="ml-1 text-[10.5px] text-[#8a8a8a]">
              {saving ? 'Enregistrement…' : dirty ? 'Brouillon en cours' : 'Brouillon à jour'}
            </span>
          </div>
          <button
            type="button"
            onClick={publish}
            disabled={publishing || uploading}
            className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#2e3236] px-3 text-[13px] font-medium text-white transition-colors hover:bg-[#454b52] disabled:opacity-60"
          >
            {publishing ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
            Publier
            {changes.length > 0 && (
              <span className="rounded-full bg-white/15 px-1.5 text-[10.5px]">{changes.length}</span>
            )}
          </button>
          {changes.length > 0 && (
            <p className="text-[10.5px] leading-4 text-[#8a8a8a]">Modifié : {changes.join(', ')}.</p>
          )}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={reset}
              disabled={publishing}
              className="inline-flex min-h-8 items-center gap-1 rounded-lg px-1.5 text-[11.5px] text-[#666666] hover:text-[#2e3236] disabled:opacity-50"
            >
              <RotateCcw size={12} /> Réinitialiser
            </button>
            <span className="inline-flex items-center gap-1 text-[10.5px] text-[#8a8a8a]">
              <Info size={11} /> Sauvegarde automatique
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
