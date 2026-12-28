'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import {
  ArrowDown,
  ArrowUp,
  Blocks,
  Check,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Globe,
  History,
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
  Settings2,
  ShoppingBag,
  Sparkles,
  Store,
  Trash2,
  Undo2,
} from 'lucide-react';
import type { Product, StoreData } from '@/types';
import {
  DEFAULT_APPEARANCE,
  STORE_ACCENTS,
  STORE_BADGES,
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
  STORE_RECIPES,
  STORE_SECTION_MAX,
  STORE_SECTION_TYPES,
  STORE_STOCK_BADGES,
  STORE_SURFACES,
  STORE_TYPES,
  accentOf,
  appearanceChanges,
  appearanceIsReadable,
  applyRecipe,
  dayLabel,
  normalizeAppearance,
  STORE_HOURS_DEFAULT,
  type StoreAppearance,
  type StoreHour,
  type StoreSection,
  type StoreSectionType,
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
  fetchAppearanceProductsAction,
  fetchAppearanceReviewsAction,
  listStoreAppearanceVersionsAction,
  publishStoreAppearanceAction,
  resetStoreAppearanceAction,
  restoreStoreAppearanceVersionAction,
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

type NodeKey = 'identity' | 'header' | 'sections' | 'catalogue' | 'product' | 'trust' | 'seo' | 'history';

const NODES: { key: NodeKey; label: string; icon: React.ReactNode }[] = [
  { key: 'identity', label: 'Identité', icon: <Palette size={15} /> },
  { key: 'header', label: 'En-tête', icon: <Store size={15} /> },
  { key: 'sections', label: 'Sections', icon: <Blocks size={15} /> },
  { key: 'catalogue', label: 'Catalogue', icon: <LayoutGrid size={15} /> },
  { key: 'product', label: 'Fiche produit', icon: <ShoppingBag size={15} /> },
  { key: 'trust', label: 'Confiance', icon: <Check size={15} /> },
  { key: 'seo', label: 'Partage', icon: <Globe size={15} /> },
  { key: 'history', label: 'Historique', icon: <History size={15} /> },
];

interface ProductOption {
  id: string;
  name: string;
  image: string | null;
  price: number;
}

interface ReviewOption {
  id: string;
  author: string;
  rating: number;
  comment: string;
}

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
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(null);
  const [device, setDevice] = useState<'mobile' | 'desktop'>('mobile');
  const [previewPage, setPreviewPage] = useState<'store' | 'product'>('store');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [past, setPast] = useState<StoreAppearance[]>([]);
  const [future, setFuture] = useState<StoreAppearance[]>([]);
  const [uploading, setUploading] = useState(false);
  const [publishAt, setPublishAt] = useState('');
  const [versions, setVersions] = useState<{ id: string; label: string; createdAt: string }[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [productOptions, setProductOptions] = useState<ProductOption[] | null>(null);
  const [reviewOptions, setReviewOptions] = useState<ReviewOption[] | null>(null);
  const [productQuery, setProductQuery] = useState('');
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

  const patchProductPage = useCallback(
    (partial: Partial<StoreAppearance['productPage']>) =>
      commit({ ...appearance, productPage: { ...appearance.productPage, ...partial } }),
    [appearance, commit],
  );

  const patchTrust = useCallback(
    (partial: Partial<StoreAppearance['trust']>) =>
      commit({ ...appearance, trust: { ...appearance.trust, ...partial } }),
    [appearance, commit],
  );

  const patchSeo = useCallback(
    (partial: Partial<StoreAppearance['seo']>) => commit({ ...appearance, seo: { ...appearance.seo, ...partial } }),
    [appearance, commit],
  );

  const setSections = useCallback(
    (sections: StoreSection[]) => commit({ ...appearance, sections }),
    [appearance, commit],
  );

  const updateSection = useCallback(
    (id: string, partial: Partial<StoreSection>) =>
      setSections(appearance.sections.map((section) => (section.id === id ? { ...section, ...partial } : section))),
    [appearance.sections, setSections],
  );

  /* ------------------------------- Sections ------------------------------- */

  const addSection = (type: StoreSectionType) => {
    if (appearance.sections.length >= STORE_SECTION_MAX) {
      notify?.(`${STORE_SECTION_MAX} sections maximum`, 'warning');
      return;
    }
    seq.current += 1;
    const id = `section-${Date.now().toString(36)}-${seq.current}`;
    const base: StoreSection = { id, type, zone: 'top', visible: true };

    const payload: Partial<StoreSection> =
      type === 'text'
        ? { title: 'Notre histoire', body: 'Deux phrases suffisent pour donner envie.' }
        : type === 'promo'
          ? { body: 'Livraison offerte cette semaine', title: 'Offre' }
          : type === 'faq'
            ? { items: [{ q: 'Quels sont les délais de livraison ?', a: '24 à 48 h selon la zone.' }] }
            : type === 'payments'
              ? { methods: ['Mobile Money'] }
              : type === 'selection'
                ? { productIds: previewProducts.slice(0, 4).map((product) => product.id), columns: 4 }
                : type === 'gallery'
                  ? { images: [] }
                  : type === 'hero'
                    ? { slides: [] }
                    : {};

    setSections([...appearance.sections, { ...base, ...payload }]);
    setSelectedSectionId(id);
    setNode('sections');
  };

  const moveSection = (id: string, direction: -1 | 1) => {
    const index = appearance.sections.findIndex((section) => section.id === id);
    if (index < 0) return;
    const target = index + direction;
    if (target < 0 || target >= appearance.sections.length) return;
    const next = [...appearance.sections];
    [next[index], next[target]] = [next[target], next[index]];
    setSections(next);
  };

  const duplicateSection = (id: string) => {
    const source = appearance.sections.find((section) => section.id === id);
    if (!source || appearance.sections.length >= STORE_SECTION_MAX) return;
    seq.current += 1;
    const copy: StoreSection = { ...source, id: `section-${Date.now().toString(36)}-${seq.current}` };
    setSections([...appearance.sections, copy]);
    setSelectedSectionId(copy.id);
  };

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

  /* ------------------------------- Données -------------------------------- */

  useEffect(() => {
    if (!selectedSectionId) return;
    const section = appearance.sections.find((entry) => entry.id === selectedSectionId);
    if (!section) return;
    if (section.type === 'selection' && productOptions === null) {
      fetchAppearanceProductsAction(store.id).then((result) => {
        if (result.success) setProductOptions(result.products);
      });
    }
    if (section.type === 'testimonials' && reviewOptions === null) {
      fetchAppearanceReviewsAction(store.id).then((result) => {
        if (result.success) setReviewOptions(result.reviews);
      });
    }
  }, [selectedSectionId, appearance.sections, productOptions, reviewOptions, store.id]);

  const loadVersions = useCallback(() => {
    setLoadingVersions(true);
    listStoreAppearanceVersionsAction(store.id)
      .then((result) => {
        if (result.success) setVersions(result.versions);
      })
      .finally(() => setLoadingVersions(false));
  }, [store.id]);

  useEffect(() => {
    if (node === 'history') loadVersions();
  }, [node, loadVersions]);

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
    const result = await publishStoreAppearanceAction(store.id, appearance, {
      publishAt: publishAt ? new Date(publishAt).toISOString() : null,
    });
    setPublishing(false);
    if (!result.success) {
      notify?.(result.error || 'Publication impossible', 'error');
      return;
    }
    if ('scheduledFor' in result && result.scheduledFor) {
      notify?.(
        `Publication programmée le ${new Date(result.scheduledFor).toLocaleString('fr-FR')}`,
        'success',
      );
    } else {
      if (result.appearance) setAppearance(result.appearance);
      setDirty(false);
      setPast([]);
      setFuture([]);
      notify?.('Votre boutique est à jour', 'success');
      onPublished?.();
    }
    loadVersions();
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
    loadVersions();
  };

  const restore = async (versionId: string) => {
    setPublishing(true);
    const result = await restoreStoreAppearanceVersionAction(store.id, versionId);
    setPublishing(false);
    if (!result.success) {
      notify?.(result.error || 'Restauration impossible', 'error');
      return;
    }
    if (result.appearance) setAppearance(result.appearance);
    setDirty(false);
    notify?.('Version restaurée', 'success');
    onPublished?.();
    loadVersions();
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

  const selectedSection = appearance.sections.find((section) => section.id === selectedSectionId) ?? null;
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
              onClick={() => {
                setNode(entry.key);
                if (entry.key !== 'sections') setSelectedSectionId(null);
              }}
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
          <div className="flex gap-1">
            {(
              [
                { key: 'store', label: 'Boutique' },
                { key: 'product', label: 'Fiche produit' },
              ] as const
            ).map((entry) => (
              <button
                key={entry.key}
                type="button"
                aria-pressed={previewPage === entry.key}
                onClick={() => setPreviewPage(entry.key)}
                className={`rounded-md px-2 py-1 text-[11px] transition-colors ${
                  previewPage === entry.key ? 'bg-[#2e3236] text-white' : 'text-[#666666] hover:text-[#2e3236]'
                }`}
              >
                {entry.label}
              </button>
            ))}
          </div>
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
              {previewPage === 'store' ? (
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
              ) : (
                <div className="p-3">
                  <div className="flex items-start gap-3">
                    <div
                      className="aspect-square w-1/2 shrink-0 overflow-hidden bg-[#f4f4f4]"
                      style={{ borderRadius: 'calc(var(--store-radius) * 0.75)' }}
                    >
                      {previewProducts[0] ? (
                        <div className="relative h-full w-full">
                          <Image
                            src={
                              (typeof previewProducts[0].image === 'string' && previewProducts[0].image) ||
                              previewProducts[0].images?.[0] ||
                              '/placeholder.png'
                            }
                            alt=""
                            fill
                            sizes="240px"
                            className="object-cover"
                          />
                        </div>
                      ) : null}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] leading-[20px] text-[#2e3236]">
                        {previewProducts[0]?.name ?? 'Nom du produit'}
                      </p>
                      <p className="mt-1 text-[17px] leading-[22px] text-[#2e3236]">
                        {new Intl.NumberFormat('fr-FR').format(Math.round(Number(previewProducts[0]?.price ?? 0)))}{' '}
                        FCFA
                      </p>
                      <button
                        type="button"
                        className="mt-2 inline-flex min-h-9 w-full items-center justify-center rounded-full text-[13px] font-medium text-white"
                        style={{ backgroundColor: 'var(--store-accent)' }}
                      >
                        Ajouter au panier
                      </button>
                      {appearance.productPage.trustBlock && (
                        <p className="mt-2 text-[11.5px] leading-4 text-[#666666]">
                          {appearance.trust.delivery || 'Livraison annoncée par la boutique'}
                          {appearance.trust.delay ? ` · ${appearance.trust.delay}` : ''}
                        </p>
                      )}
                    </div>
                  </div>
                  {appearance.productPage.related !== 'none' && previewProducts.length > 2 && (
                    <div className="mt-3">
                      <p className="mb-1.5 text-[13px] text-[#2e3236]">Vous aimerez aussi</p>
                      <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
                        {previewProducts.slice(1, 4).map((product) => (
                          <div key={product.id} className="pointer-events-none">
                            <ProductTile product={product} onAddToCart={() => {}} />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {appearance.productPage.stickyCta && (
                    <div className="sticky bottom-0 mt-3 flex items-center gap-2 border-t border-[#ededed] bg-white/95 py-2 backdrop-blur">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[11px] text-[#8a8a8a]">Barre d’achat collante</p>
                        <p className="text-[13px] text-[#2e3236]">
                          {new Intl.NumberFormat('fr-FR').format(Math.round(Number(previewProducts[0]?.price ?? 0)))}{' '}
                          FCFA
                        </p>
                      </div>
                      <span
                        className="inline-flex min-h-9 items-center rounded-full px-3 text-[13px] font-medium text-white"
                        style={{ backgroundColor: 'var(--store-accent)' }}
                      >
                        Acheter
                      </span>
                    </div>
                  )}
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
              <Field label="Accroche" hint="Une ligne, 60 caractères.">
                <TextInput
                  value={appearance.header.tagline}
                  onChange={(tagline) => patchHeader({ tagline })}
                  placeholder="Cosmétiques naturels, faits à Cotonou"
                  maxLength={60}
                />
              </Field>
              <Field label="Bandeau d’annonce" hint="Facultatif, une ligne, 80 caractères.">
                <TextInput
                  value={appearance.header.announcement}
                  onChange={(announcement) => patchHeader({ announcement })}
                  placeholder="Livraison gratuite dès 15 000 FCFA"
                  maxLength={80}
                />
              </Field>

              <Field label="Badges de réassurance" hint="Trois au maximum, plus deux libres.">
                <div className="flex flex-wrap gap-1.5">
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
                        className={`inline-flex min-h-8 items-center gap-1 rounded-lg border px-2 text-[11.5px] ${
                          active ? 'border-[#2e3236] bg-[#2e3236] text-white' : 'border-[#e6e6e6] text-[#333333]'
                        }`}
                      >
                        {active && <Check size={10} strokeWidth={3} aria-hidden="true" />}
                        {badge.label}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                  {[0, 1].map((index) => (
                    <TextInput
                      key={index}
                      value={appearance.header.customBadges[index] ?? ''}
                      onChange={(value) => {
                        const next = [...appearance.header.customBadges];
                        next[index] = value;
                        patchHeader({ customBadges: next.filter(Boolean).slice(0, 2) });
                      }}
                      placeholder={index === 0 ? 'Fabriqué au Bénin' : 'Sur commande'}
                      maxLength={16}
                    />
                  ))}
                </div>
              </Field>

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

          {/* Sections */}
          {node === 'sections' && (
            <div className="space-y-3">
              {!selectedSection && (
                <>
                  <p className="text-[12.5px] leading-[18px] text-[#444444]">
                    {appearance.sections.length}/{STORE_SECTION_MAX} sections. Elles s’affichent au-dessus ou
                    au-dessous du catalogue.
                  </p>
                  <div className="space-y-1.5">
                    {appearance.sections.map((section, index) => (
                      <div
                        key={section.id}
                        className="flex items-center gap-1.5 rounded-lg border border-[#ececec] px-2 py-1.5"
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedSectionId(section.id)}
                          className="min-w-0 flex-1 text-left text-[12px] text-[#2e3236]"
                        >
                          <span className="block truncate">
                            {section.title ||
                              STORE_SECTION_TYPES.find((entry) => entry.key === section.type)?.label}
                          </span>
                          <span className="block text-[10.5px] text-[#8a8a8a]">
                            {section.zone === 'top' ? 'Au-dessus' : 'En dessous'} · {section.type}
                          </span>
                        </button>
                        <button
                          type="button"
                          aria-label={section.visible ? 'Masquer' : 'Afficher'}
                          onClick={() => updateSection(section.id, { visible: !section.visible })}
                          className="rounded p-1 text-[#8a8a8a] hover:text-[#2e3236]"
                        >
                          {section.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                        </button>
                        <button
                          type="button"
                          aria-label="Monter"
                          disabled={index === 0}
                          onClick={() => moveSection(section.id, -1)}
                          className="rounded p-1 text-[#8a8a8a] disabled:opacity-30 hover:text-[#2e3236]"
                        >
                          <ArrowUp size={13} />
                        </button>
                        <button
                          type="button"
                          aria-label="Descendre"
                          disabled={index === appearance.sections.length - 1}
                          onClick={() => moveSection(section.id, 1)}
                          className="rounded p-1 text-[#8a8a8a] disabled:opacity-30 hover:text-[#2e3236]"
                        >
                          <ArrowDown size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                  <Field label="Ajouter une section">
                    <div className="grid grid-cols-2 gap-1.5">
                      {STORE_SECTION_TYPES.map((entry) => (
                        <button
                          key={entry.key}
                          type="button"
                          title={entry.hint}
                          onClick={() => addSection(entry.key)}
                          className="rounded-lg border border-dashed border-[#c9c9c9] px-2 py-1.5 text-left text-[11.5px] text-[#333333] transition-colors hover:border-[#2e3236]"
                        >
                          {entry.label}
                        </button>
                      ))}
                    </div>
                  </Field>
                </>
              )}

              {selectedSection && (
                <SectionInspector
                  section={selectedSection}
                  onChange={(partial) => updateSection(selectedSection.id, partial)}
                  onClose={() => setSelectedSectionId(null)}
                  onDelete={() => {
                    setSections(appearance.sections.filter((entry) => entry.id !== selectedSection.id));
                    setSelectedSectionId(null);
                  }}
                  onDuplicate={() => duplicateSection(selectedSection.id)}
                  uploading={uploading}
                  uploadImage={uploadImage}
                  productOptions={productOptions}
                  productQuery={productQuery}
                  setProductQuery={setProductQuery}
                  reviewOptions={reviewOptions}
                />
              )}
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

          {/* Fiche produit */}
          {node === 'product' && (
            <div className="space-y-3">
              <Choice
                label="Galerie"
                value={appearance.productPage.gallery}
                options={[
                  { key: 'stacked' as const, label: 'Empilée' },
                  { key: 'carousel' as const, label: 'Carrousel' },
                ]}
                onChange={(gallery) => patchProductPage({ gallery })}
              />
              <Choice
                label="Description"
                value={appearance.productPage.descriptionPosition}
                options={[
                  { key: 'stacked' as const, label: 'Empilée' },
                  { key: 'tabs' as const, label: 'Onglets' },
                ]}
                onChange={(descriptionPosition) => patchProductPage({ descriptionPosition })}
              />
              <Choice
                label="Produits liés"
                value={appearance.productPage.related}
                options={[
                  { key: 'none' as const, label: 'Aucun' },
                  { key: 'category' as const, label: 'Même catégorie' },
                  { key: 'store' as const, label: 'Même boutique' },
                ]}
                onChange={(related) => patchProductPage({ related })}
              />
              <Toggle
                label="Barre d’achat collante"
                hint="Sur téléphone, le prix et le bouton restent visibles."
                checked={appearance.productPage.stickyCta}
                onChange={(stickyCta) => patchProductPage({ stickyCta })}
              />
              <Toggle
                label="Bloc de réassurance sous le prix"
                checked={appearance.productPage.trustBlock}
                onChange={(trustBlock) => patchProductPage({ trustBlock })}
              />
            </div>
          )}

          {/* Confiance */}
          {node === 'trust' && (
            <div className="space-y-3">
              <Field label="WhatsApp" hint="Un lien wa.me est créé si le numéro a 8 chiffres ou plus.">
                <TextInput
                  value={appearance.trust.whatsapp}
                  onChange={(whatsapp) => patchTrust({ whatsapp })}
                  placeholder="+229 01 23 45 67 89"
                  type="tel"
                  maxLength={24}
                />
              </Field>
              <Field label="Livraison">
                <TextInput
                  value={appearance.trust.delivery}
                  onChange={(delivery) => patchTrust({ delivery })}
                  placeholder="Cotonou et environs"
                />
              </Field>
              <Field label="Délai">
                <TextInput
                  value={appearance.trust.delay}
                  onChange={(delay) => patchTrust({ delay })}
                  placeholder="24 à 48 h"
                  maxLength={40}
                />
              </Field>
              <Field label="Politique de retour">
                <TextArea
                  value={appearance.trust.returns}
                  onChange={(returns) => patchTrust({ returns })}
                  rows={2}
                  maxLength={300}
                />
              </Field>
              <Field label="Moyens de paiement">
                <div className="flex flex-wrap gap-1.5">
                  {STORE_PAYMENT_METHODS.map((method) => {
                    const active = appearance.trust.payments.includes(method);
                    return (
                      <button
                        key={method}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          patchTrust({
                            payments: active
                              ? appearance.trust.payments.filter((entry) => entry !== method)
                              : [...appearance.trust.payments, method],
                          })
                        }
                        className={`inline-flex min-h-8 items-center rounded-lg border px-2 text-[11.5px] ${
                          active ? 'border-[#2e3236] bg-[#2e3236] text-white' : 'border-[#e6e6e6] text-[#333333]'
                        }`}
                      >
                        {method}
                      </button>
                    );
                  })}
                </div>
              </Field>
              <Field label="Horaires" hint="Un jour fermé n’affiche pas d’heure.">
                <div className="space-y-1">
                  {STORE_HOURS_DEFAULT.map((fallback) => {
                    const hour =
                      appearance.trust.hours.find((entry) => entry.day === fallback.day) ?? { ...fallback };
                    const update = (partial: Partial<StoreHour>) =>
                      patchTrust({
                        hours: appearance.trust.hours.map((entry) =>
                          entry.day === hour.day ? { ...entry, ...partial } : entry,
                        ),
                      });
                    return (
                      <div key={hour.day} className="flex items-center gap-1.5 text-[11.5px]">
                        <span className="w-9 shrink-0 text-[#666666]">{dayLabel(hour.day, true)}</span>
                        <label className="flex items-center gap-1 text-[10.5px] text-[#8a8a8a]">
                          <input
                            type="checkbox"
                            checked={hour.closed}
                            onChange={(event) => update({ closed: event.target.checked })}
                            className="h-3.5 w-3.5 accent-[#2e3236]"
                          />
                          fermé
                        </label>
                        <input
                          type="time"
                          value={hour.open}
                          disabled={hour.closed}
                          onChange={(event) => update({ open: event.target.value })}
                          className="min-h-7 flex-1 rounded-md border border-[#e6e6e6] px-1 text-[11.5px] disabled:opacity-40"
                        />
                        <input
                          type="time"
                          value={hour.close}
                          disabled={hour.closed}
                          onChange={(event) => update({ close: event.target.value })}
                          className="min-h-7 flex-1 rounded-md border border-[#e6e6e6] px-1 text-[11.5px] disabled:opacity-40"
                        />
                      </div>
                    );
                  })}
                </div>
              </Field>
              <Field label="Lien vers la carte" hint="Google Maps, OpenStreetMap… (https).">
                <TextInput
                  value={appearance.trust.mapUrl}
                  onChange={(mapUrl) => patchTrust({ mapUrl })}
                  placeholder="https://maps.google.com/…"
                  type="url"
                  maxLength={300}
                />
              </Field>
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

          {/* Historique */}
          {node === 'history' && (
            <div className="space-y-3">
              <Field label="Publication programmée" hint="Le brouillon actuel deviendra public à cette heure.">
                <TextInput type="datetime-local" value={publishAt} onChange={setPublishAt} />
              </Field>
              <div>
                <p className="text-[12.5px] font-medium text-[#2e3236]">Dernières publications</p>
                {loadingVersions ? (
                  <p className="mt-2 flex items-center gap-2 text-[11.5px] text-[#8a8a8a]">
                    <Loader2 size={12} className="animate-spin" /> Chargement…
                  </p>
                ) : versions.length === 0 ? (
                  <p className="mt-1 text-[11.5px] text-[#8a8a8a]">Aucune publication enregistrée.</p>
                ) : (
                  <ul className="mt-1.5 space-y-1.5">
                    {versions.map((version) => (
                      <li
                        key={version.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[#ececec] px-2 py-1.5"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-[12px] text-[#2e3236]">{version.label}</span>
                          <span className="block text-[10.5px] text-[#8a8a8a]">
                            {new Date(version.createdAt).toLocaleString('fr-FR')}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => restore(version.id)}
                          disabled={publishing}
                          className="inline-flex min-h-7 shrink-0 items-center gap-1 rounded-md border border-[#e6e6e6] px-2 text-[11px] text-[#333333] disabled:opacity-50"
                        >
                          <RotateCcw size={11} /> Restaurer
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Recettes + actions */}
        <section className="rounded-xl border border-[#ececec] bg-white p-3">
          <p className="flex items-center gap-1.5 text-[12px] font-medium text-[#2e3236]">
            <Sparkles size={13} aria-hidden="true" /> Partir d’une base
          </p>
          <p className="mt-0.5 text-[11px] text-[#8a8a8a]">Vos sections, textes et avis sont conservés.</p>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            {STORE_RECIPES.map((recipe) => (
              <button
                key={recipe.key}
                type="button"
                onClick={() => commit(applyRecipe(appearance, recipe))}
                className="rounded-lg border border-[#e6e6e6] p-2 text-left transition-colors hover:border-[#c9c9c9]"
              >
                <span className="block text-[11.5px] font-medium text-[#2e3236]">{recipe.label}</span>
                <span className="mt-0.5 block text-[10.5px] leading-4 text-[#8a8a8a]">{recipe.hint}</span>
              </button>
            ))}
          </div>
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
            {publishAt ? 'Programmer la publication' : 'Publier'}
            {changes.length > 0 && !publishAt && (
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

/* ------------------------------------------------------------------ */
/* Inspecteur de section                                              */
/* ------------------------------------------------------------------ */

function SectionInspector({
  section,
  onChange,
  onClose,
  onDelete,
  onDuplicate,
  uploading,
  uploadImage,
  productOptions,
  productQuery,
  setProductQuery,
  reviewOptions,
}: {
  section: StoreSection;
  onChange: (partial: Partial<StoreSection>) => void;
  onClose: () => void;
  onDelete: () => void;
  onDuplicate: () => void;
  uploading: boolean;
  uploadImage: (file: File) => Promise<string | null>;
  productOptions: ProductOption[] | null;
  productQuery: string;
  setProductQuery: (value: string) => void;
  reviewOptions: ReviewOption[] | null;
}) {
  const label = STORE_SECTION_TYPES.find((entry) => entry.key === section.type)?.label ?? section.type;

  const uploadInto = async (file: File, onUrl: (url: string) => void) => {
    const url = await uploadImage(file);
    if (url) onUrl(url);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={onClose} className="text-[11.5px] text-[#666666] hover:text-[#2e3236]">
          ← Toutes les sections
        </button>
        <span className="text-[10.5px] uppercase tracking-[0.1em] text-[#8a8a8a]">{label}</span>
      </div>

      <Field label="Titre">
        <TextInput value={section.title ?? ''} onChange={(title) => onChange({ title })} maxLength={80} />
      </Field>

      <Choice
        label="Emplacement"
        value={section.zone}
        options={[
          { key: 'top' as const, label: 'Au-dessus' },
          { key: 'bottom' as const, label: 'En dessous' },
        ]}
        onChange={(zone) => onChange({ zone })}
      />

      {(section.type === 'text' || section.type === 'promo' || section.type === 'image') && (
        <Field label={section.type === 'promo' ? 'Message' : 'Texte'}>
          <TextArea
            value={section.body ?? ''}
            onChange={(body) => onChange({ body })}
            rows={3}
            maxLength={section.type === 'text' ? 400 : 160}
          />
        </Field>
      )}

      {section.type === 'promo' && (
        <>
          <Field label="Lien du bandeau">
            <TextInput
              type="url"
              value={section.href ?? ''}
              onChange={(href) => onChange({ href })}
              placeholder="https://…"
              maxLength={300}
            />
          </Field>
          <Field label="Compte à rebours" hint="Laisser vide pour aucun.">
            <TextInput
              type="datetime-local"
              value={section.countdown ? section.countdown.slice(0, 16) : ''}
              onChange={(value) =>
                onChange({ countdown: value ? new Date(value).toISOString() : undefined })
              }
            />
          </Field>
        </>
      )}

      {(section.type === 'image' || section.type === 'hero') && (
        <Field label={section.type === 'hero' ? 'Premier visuel' : 'Image'} hint="1600 px maximum, WebP conseillé.">
          <div className="space-y-1.5">
            {section.type === 'image' ? (
              <TextInput
                type="url"
                value={section.src ?? ''}
                onChange={(src) => onChange({ src })}
                placeholder="https://…"
                maxLength={300}
              />
            ) : null}
            <label className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-[#c9c9c9] px-2.5 text-[11.5px] text-[#333333]">
              {uploading ? <Loader2 size={12} className="animate-spin" /> : <ImagePlus size={12} />}
              Téléverser
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  void uploadInto(file, (url) => {
                    if (section.type === 'image') onChange({ src: url });
                    else onChange({ slides: [{ src: url, title: section.title ?? '' }] });
                  });
                  event.target.value = '';
                }}
              />
            </label>
          </div>
        </Field>
      )}

      {section.type === 'hero' && (
        <Field label="Visuels du bandeau" hint="Jusqu’à 5, dans l’ordre.">
          <div className="space-y-1">
            {(section.slides ?? []).map((slide, index) => (
              <div key={`${slide.src}-${index}`} className="flex items-center gap-1.5">
                <span className="min-w-0 flex-1 truncate text-[11px] text-[#666666]">{slide.src}</span>
                <button
                  type="button"
                  aria-label="Retirer ce visuel"
                  onClick={() => onChange({ slides: (section.slides ?? []).filter((_, position) => position !== index) })}
                  className="rounded p-1 text-[#8a8a8a] hover:text-[#2e3236]"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
            {(section.slides ?? []).length < 5 && (
              <label className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-[#c9c9c9] px-2.5 text-[11.5px] text-[#333333]">
                <Plus size={12} /> Ajouter un visuel
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    void uploadInto(file, (url) =>
                      onChange({ slides: [...(section.slides ?? []), { src: url, title: '' }] }),
                    );
                    event.target.value = '';
                  }}
                />
              </label>
            )}
          </div>
        </Field>
      )}

      {section.type === 'gallery' && (
        <Field label="Visuels" hint={`${STORE_IMAGE_MAX} maximum.`}>
          <div className="space-y-1">
            {(section.images ?? []).map((src, index) => (
              <div key={`${src}-${index}`} className="flex items-center gap-1.5">
                <span className="min-w-0 flex-1 truncate text-[11px] text-[#666666]">{src}</span>
                <button
                  type="button"
                  aria-label="Retirer ce visuel"
                  onClick={() => onChange({ images: (section.images ?? []).filter((_, position) => position !== index) })}
                  className="rounded p-1 text-[#8a8a8a] hover:text-[#2e3236]"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
            {(section.images ?? []).length < STORE_IMAGE_MAX && (
              <label className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-[#c9c9c9] px-2.5 text-[11.5px] text-[#333333]">
                <Plus size={12} /> Ajouter
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    void uploadInto(file, (url) =>
                      onChange({ images: [...(section.images ?? []), url].slice(0, STORE_IMAGE_MAX) }),
                    );
                    event.target.value = '';
                  }}
                />
              </label>
            )}
          </div>
        </Field>
      )}

      {section.type === 'selection' && (
        <>
          <Choice
            label="Colonnes"
            value={String(section.columns ?? 4) as '2' | '3' | '4' | '6'}
            options={[
              { key: '2' as const, label: '2' },
              { key: '3' as const, label: '3' },
              { key: '4' as const, label: '4' },
              { key: '6' as const, label: '6' },
            ]}
            onChange={(value) => onChange({ columns: Number(value) as 2 | 3 | 4 | 6 })}
          />
          <Field label={`Produits (${(section.productIds ?? []).length}/12)`}>
            <div className="flex items-center gap-1.5 rounded-lg border border-[#e6e6e6] px-2">
              <Search size={12} className="text-[#8a8a8a]" aria-hidden="true" />
              <input
                value={productQuery}
                onChange={(event) => setProductQuery(event.target.value)}
                placeholder="Rechercher un produit"
                className="min-h-8 w-full text-[12px] outline-none"
              />
            </div>
            <div className="mt-1.5 max-h-56 space-y-1 overflow-y-auto">
              {productOptions === null ? (
                <p className="text-[11px] text-[#8a8a8a]">Chargement…</p>
              ) : (
                productOptions
                  .filter((product) => product.name.toLowerCase().includes(productQuery.toLowerCase()))
                  .slice(0, 60)
                  .map((product) => {
                    const active = (section.productIds ?? []).includes(product.id);
                    return (
                      <button
                        key={product.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          const current = section.productIds ?? [];
                          const next = active
                            ? current.filter((id) => id !== product.id)
                            : [...current, product.id].slice(0, 12);
                          onChange({ productIds: next });
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2 py-1 text-left text-[11.5px] ${
                          active ? 'border-[#2e3236] bg-[#f5f5f5] text-[#2e3236]' : 'border-[#ececec] text-[#333333]'
                        }`}
                      >
                        <span className="min-w-0 truncate">{product.name}</span>
                        <span className="shrink-0 text-[10.5px] text-[#8a8a8a]">
                          {new Intl.NumberFormat('fr-FR').format(product.price)}
                        </span>
                      </button>
                    );
                  })
              )}
            </div>
          </Field>
        </>
      )}

      {section.type === 'testimonials' && (
        <Field label={`Avis (${(section.reviewIds ?? []).length}/3)`} hint="Uniquement de vrais avis de la boutique.">
          <div className="mt-1 max-h-56 space-y-1 overflow-y-auto">
            {reviewOptions === null ? (
              <p className="text-[11px] text-[#8a8a8a]">Chargement…</p>
            ) : reviewOptions.length === 0 ? (
              <p className="text-[11px] text-[#8a8a8a]">Aucun avis pour le moment.</p>
            ) : (
              reviewOptions.map((review) => {
                const active = (section.reviewIds ?? []).includes(review.id);
                return (
                  <button
                    key={review.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      const current = section.reviewIds ?? [];
                      const next = active
                        ? current.filter((id) => id !== review.id)
                        : [...current, review.id].slice(0, 3);
                      onChange({ reviewIds: next });
                    }}
                    className={`block w-full rounded-lg border px-2 py-1 text-left text-[11.5px] ${
                      active ? 'border-[#2e3236] bg-[#f5f5f5]' : 'border-[#ececec]'
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-[#2e3236]">{review.author}</span>
                      <span className="shrink-0 text-amber-500">{'★'.repeat(Math.round(review.rating))}</span>
                    </span>
                    <span className="mt-0.5 line-clamp-2 block text-[10.5px] text-[#666666]">{review.comment}</span>
                  </button>
                );
              })
            )}
          </div>
        </Field>
      )}

      {section.type === 'faq' && (
        <Field label="Questions" hint="5 maximum.">
          <div className="space-y-1.5">
            {(section.items ?? []).map((item, index) => (
              <div key={index} className="rounded-lg border border-[#ececec] p-1.5">
                <TextInput
                  value={item.q ?? ''}
                  maxLength={120}
                  onChange={(q) => {
                    const next = [...(section.items ?? [])];
                    next[index] = { ...next[index], q };
                    onChange({ items: next });
                  }}
                  placeholder="Question"
                />
                <div className="mt-1">
                  <TextArea
                    value={item.a ?? ''}
                    rows={2}
                    maxLength={400}
                    onChange={(a) => {
                      const next = [...(section.items ?? [])];
                      next[index] = { ...next[index], a };
                      onChange({ items: next });
                    }}
                    placeholder="Réponse"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => onChange({ items: (section.items ?? []).filter((_, position) => position !== index) })}
                  className="mt-1 inline-flex items-center gap-1 text-[10.5px] text-[#8a8a8a] hover:text-[#2e3236]"
                >
                  <Trash2 size={11} /> Retirer
                </button>
              </div>
            ))}
            {(section.items ?? []).length < 5 && (
              <button
                type="button"
                onClick={() => onChange({ items: [...(section.items ?? []), { q: '', a: '' }] })}
                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-dashed border-[#c9c9c9] px-2.5 text-[11.5px] text-[#333333]"
              >
                <Plus size={12} /> Ajouter une question
              </button>
            )}
          </div>
        </Field>
      )}

      {section.type === 'payments' && (
        <Field label="Moyens acceptés">
          <div className="flex flex-wrap gap-1.5">
            {STORE_PAYMENT_METHODS.map((method) => {
              const active = (section.methods ?? []).includes(method);
              return (
                <button
                  key={method}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    onChange({
                      methods: active
                        ? (section.methods ?? []).filter((entry) => entry !== method)
                        : [...(section.methods ?? []), method],
                    })
                  }
                  className={`inline-flex min-h-8 items-center rounded-lg border px-2 text-[11.5px] ${
                    active ? 'border-[#2e3236] bg-[#2e3236] text-white' : 'border-[#e6e6e6] text-[#333333]'
                  }`}
                >
                  {method}
                </button>
              );
            })}
          </div>
        </Field>
      )}

      <div className="flex items-center gap-1.5 pt-1">
        <button
          type="button"
          onClick={onDuplicate}
          className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[#e6e6e6] px-2 text-[11.5px] text-[#333333]"
        >
          <Copy size={12} /> Dupliquer
        </button>
        <button
          type="button"
          onClick={onDelete}
          className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[#e6e6e6] px-2 text-[11.5px] text-[#8a8a8a] hover:text-[#2e3236]"
        >
          <Trash2 size={12} /> Supprimer
        </button>
        <span className="ml-auto inline-flex items-center gap-1 text-[10.5px] text-[#8a8a8a]">
          <Settings2 size={11} /> {section.visible ? 'Visible' : 'Masquée'}
        </span>
      </div>
    </div>
  );
}
