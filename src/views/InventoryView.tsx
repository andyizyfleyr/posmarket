'use client';
import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  Package,
  Search,
  Plus,
  Edit,
  PencilLine,
  Trash2,
  Download,
  FileText,
  Upload,
  ArrowRightLeft,
  AlertCircle,
  ScanLine,
  List,
  LayoutGrid,
  X,
  Image as ImageIcon,
  Globe,
  Monitor,
  Tag,
  Check,
  ChevronRight,
  ChevronLeft,
  Star,
  Loader2,
  Award,
  Clock,
  Sparkles,
  Info,
  CheckCircle2,
  Copy,
  Link2
} from 'lucide-react';
import { getSubscriptionPlan, CATEGORY_MAPPING, categoriesForVertical, asVertical } from '@/constants';
import { getProductCategoryTree } from '@/app/actions/categories';
import type { ProductCategoryNode } from '@/app/actions/categories';
import { Product, StaffPermissions, StaffRole, UserSubscription, BusinessVertical } from '@/types';
import { formatCurrency, formatNumber } from '@/utils';
import { generateProductSlug } from '@/utils/slug';
import { Skeleton } from '../components/Skeleton';
import ProductImage, { IMAGE_SIZES } from '@/components/ProductImage';
import Button from '../components/Button';
import { deleteProductAction, bulkDeleteProductsAction, getProductsAction, duplicateProductAction } from '@/app/actions/inventory';
import { saveProductRequest } from '@/lib/inventory-save';
import {
  DigitalKindDetails,
  DigitalKindPicker,
  DigitalLinksEditor,
  DigitalQuestionsEditor,
  DigitalVariantsEditor,
  type DigitalVariantDraft,
  type DigitalAvailabilityDraft,
  type DigitalOfferValue,
  type DigitalPlanDraft,
} from '@/components/inventory/DigitalOfferEditor';
import {
  generateLicenseKeysAction,
  loadDigitalOfferOptionsAction,
  saveDigitalOfferConfigAction,
} from '@/app/actions/digital';
import {
  DIGITAL_KINDS,
  ctaLabel,
  digitalDeliveryMissing,
  digitalDeliveryTakesFile,
  digitalDeliveryTakesLink,
  digitalQuestionsAllowed,
  normalizeDigitalKind,
  resolveDigitalCta,
  type DigitalCta,
} from '@/lib/digital-cta';
import {
  normalizeDigitalLinkUrl,
  sanitizeDigitalLinks,
  type DigitalLink,
} from '@/lib/digital-links';
import { DIGITAL_QUESTIONS_MAX, sanitizeDigitalQuestions, type DigitalQuestion } from '@/lib/digital-questions';
import { sanitizeDigitalVariants } from '@/lib/digital-variants';

/** Titre de l'étape 2 : le contenu attendu dépend de la nature vendue. */
function digitalKindStepTitle(kind: unknown): string {
  const k = normalizeDigitalKind(kind);
  const copy = DIGITAL_KINDS[k];
  switch (k) {
    case 'access':
      return 'Le prix et le contenu de l’accès';
    case 'rental':
      return 'Le prix et le contenu de la location';
    case 'booking':
      return 'Le prix et vos disponibilités';
    case 'preorder':
      return 'Le prix et la sortie';
    case 'license':
      return 'Le prix et les clés';
    default:
      return `Le prix et ${copy.unit === 'fichier' ? 'le fichier' : `le contenu`}`;
  }
}

/** Une ligne, sous le titre de la dernière étape. */
function digitalKindStepHint(kind: unknown): string {
  switch (normalizeDigitalKind(kind)) {
    case 'access':
      return 'Le prix, le lien qui ouvre la porte, puis — si vous voulez — une date, des places et des durées.';
    case 'rental':
      return 'Le prix par période, le contenu livré, puis les durées de location.';
    case 'booking':
      return 'Le prix de la séance, puis vos jours et horaires de disponibilité.';
    case 'preorder':
      return 'Le prix, la date de sortie et le contenu livré à cette date.';
    case 'license':
      return 'Le prix de la clé, puis les clés à distribuer.';
    default:
      return 'Le prix, puis le fichier que l’acheteur téléchargera après paiement.';
  }
}

/** Ce que l'aperçu promet, selon la nature réellement vendue. */
function digitalPromiseLabel(kind: unknown): string {
  const k = normalizeDigitalKind(kind);
  switch (k) {
    case 'access':
      return 'Lien après paiement';
    case 'rental':
      return 'Location à durée';
    case 'booking':
      return 'Créneau à choisir';
    case 'preorder':
      return 'Accès à la sortie';
    case 'license':
      return 'Clé après paiement';
    default:
      return 'Téléchargement immédiat';
  }
}

/** Le verbe réellement affiché sur la boutique, forcé dans la matrice du type. */
function resolveCtaForForm(kind: unknown, cta: unknown): DigitalCta {
  return resolveDigitalCta({
    digitalKind: normalizeDigitalKind(kind),
    digitalCta: typeof cta === 'string' ? cta : null,
  });
}

/** Libellé court affiché dans le fil d'étapes. */
function digitalKindDetailLabel(kind: unknown): string {
  switch (normalizeDigitalKind(kind)) {
    case 'access':
      return 'Lien et options';
    case 'rental':
      return 'Durées';
    case 'booking':
      return 'Horaires';
    case 'preorder':
      return 'Date';
    case 'license':
      return 'Clés';
    default:
      return 'Prix et fichier';
  }
}

/** Seules ces natures livrent un fichier : elles seules exigent un dépôt. */
function digitalKindDeliversFile(kind: unknown): boolean {
  return digitalDeliveryTakesFile(kind);
}

/**
 * Natures qui se livrent par une liste de liens.
 *
 * Session et communauté ont déjà leur champ unique (« lien d'invitation »),
 * branché sur les réservations : on ne leur ajoute pas une liste.
 */
function digitalLinksAllowed(kind: unknown): boolean {
  return digitalDeliveryTakesLink(kind);
}
import { DescriptionBlocksEditor } from '@/components/storefront/DescriptionBlocksEditor';
import { ProductDescription } from '@/components/storefront/ProductDescription';
import { decodeDescription, encodeDescription, validateDescriptionBlocks, type ProductDescriptionBlock } from '@/lib/product-description-blocks';
import { parseDescription } from '@/utils/product-description';
import { prepareProductImage } from '@/lib/image-upload';
import { uploadDigitalFile, formatFileSize } from '@/lib/digital-upload';
import { clearDigitalFileAction } from '@/app/actions/digital';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';

/*
 * Les quatre modales d'inventaire ne s'ouvrent QUE sur action de l'utilisateur
 * (export, import, transfert). En import statique, leurs 1 900 lignes de code
 * entraient dans le bundle de la page et étaient téléchargées à chaque visite,
 * y compris par un vendeur qui venait seulement consulter son stock.
 * `ssr: false` est sans risque : aucune n'est visible au premier rendu.
 */
const ExportProductsModal = dynamic(() => import('@/components/inventory/ExportProductsModal'), { ssr: false });
const ExportProductImagesModal = dynamic(() => import('@/components/inventory/ExportProductImagesModal'), { ssr: false });
const ImportProductsModal = dynamic(() => import('@/components/inventory/ImportProductsModal'), { ssr: false });
const TransferProductsModal = dynamic(() => import('@/components/inventory/TransferProductsModal'), { ssr: false });
const BulkEditProductsModal = dynamic(() => import('@/components/inventory/BulkEditProductsModal'), { ssr: false });
// L'éditeur de variantes n'apparaît que dans le formulaire produit, sur action
// de l'utilisateur : le sortir du bundle initial allège chaque visite du stock.
const VariantMatrixEditor = dynamic(() => import('@/components/inventory/VariantMatrixEditor'), { ssr: false });
import ConfirmationModal from '@/components/ConfirmationModal';
import { INVENTORY_COPY, isStockless, verticalFromStore } from '@/lib/vertical-copy';
import type { BulkUpdateSummary } from '@/utils/bulk-product-edit';
import {
  normalizeOptions,
  normalizeVariants,
  type ProductOptionDef,
  type ProductVariantDef,
} from '@/utils/variants';

interface InventoryViewProps {
  products: Product[];
  permissions: StaffPermissions;
  currentStoreId?: string;
  userRole?: StaffRole;
  subscription?: UserSubscription;
  businessType?: BusinessVertical;
  storeName?: string;
  /** Seuil d'alerte « stock bas » par défaut de la boutique (unités). */
  lowStockThreshold?: number;
  /** Nombre total de références (le rendu serveur ne charge que la première page). */
  totalProducts?: number;
  /** Droits et téléchargements par produit (boutique de fichiers uniquement). */
  digitalStats?: Record<string, { entitlements: number; downloads: number }>;
  /** Valeurs proposées par défaut sur une nouvelle fiche de fichier. */
  digitalDefaults?: { license?: string; maxDownloads?: number };
  formPage?: { product?: Product; type?: 'pos' | 'store' };
}

const InventoryView: React.FC<InventoryViewProps> = ({
  products: initialProducts,
  permissions,
  lowStockThreshold,
  currentStoreId,
  subscription,
  businessType = 'shopping',
  storeName = 'Boutique',
  totalProducts,
  digitalStats,
  digitalDefaults,
  formPage,
}) => {
  const router = useRouter();
  // Seuil effectif : produit → boutique → 10 unités.
  /*
   * Une boutique de fichiers n'a ni stock, ni seuil, ni transfert, ni caisse.
   * Le vocabulaire de l'écran vient d'un seul endroit, et les actions sans
   * objet sont retirées plutôt que grisées.
   */
  const vertical = verticalFromStore({ business_type: businessType });
  const catalogue = INVENTORY_COPY[vertical];
  const stockless = isStockless(vertical);

  const lowStockOf = (product: Product) =>
    typeof product.lowStockThreshold === 'number' && product.lowStockThreshold >= 0
      ? product.lowStockThreshold
      : typeof lowStockThreshold === 'number' && lowStockThreshold >= 0
        ? lowStockThreshold
        : 10;

  // Pas de `useDeferredValue` ici, contrairement au POS : le filtrage de
  // l'inventaire est fait côté serveur avec un débounce de 500 ms (voir l'effet
  // plus bas). Ajouter une valeur différée ne ferait que dupliquer le travail
  // sans rien retirer du chemin critique.
  const [searchTerm, setSearchTerm] = useState('');
  const [viewType, setViewType] = useState<'grid' | 'table'>('table');
  const [productType, setProductType] = useState<'all' | 'pos' | 'marketplace'>('all');
  const [editingProduct] = useState<Product | null>(formPage?.product || null);
  const [selectedVertical, setSelectedVertical] = useState<'all' | 'shopping' | 'food' | 'digital'>('all');
  const [isModalOpen, setIsModalOpen] = useState(!!formPage);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showLimitModal, setShowLimitModal] = useState(false);
  /**
   * Verticale numérique : un fichier n'a ni stock, ni livraison, ni
   * déclinaison. Le formulaire ne montre donc que ce qui a un sens, et
   * l'enregistrement impose ces règles côté données.
   */
  const digitalForm = businessType === 'digital';
  /* Trois étapes, numérique compris : la nature, la fiche, le contenu. */
  const lastStep = 3;
  const [currentStep, setCurrentStep] = useState(1);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [_variantNotice, setVariantNotice] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Taxonomie produit : lue en base (geree depuis /pam/categories), avec
  // repli sur les constantes historiques si la table est vide ou inaccessible.
  const [categoryTree, setCategoryTree] = useState<ProductCategoryNode[]>([]);
  const [useLiveCategories, setUseLiveCategories] = useState(false);

  useEffect(() => {
    let active = true;
    // La taxonomie dépend de la verticale : un resto ne doit voir que les
    // catégories de restauration, un shop seulement celles du commerce.
    getProductCategoryTree(businessType)
      .then((tree) => {
        if (active && tree.length > 0) {
          setCategoryTree(tree);
          setUseLiveCategories(true);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [businessType]);

  // Pagination states
  const [localProducts, setLocalProducts] = useState<Product[]>(initialProducts || []);
  const [offset, setOffset] = useState(initialProducts?.length || 0);
  const [hasMore, setHasMore] = useState(initialProducts?.length === 10); // Assume more if we got a full first page
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [showSuccessToast, setShowSuccessToast] = useState<string | null>(null);
  const [showErrorToast, setShowErrorToast] = useState<string | null>(null);

  // Modals state for export, import, transfer, images
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isImagesModalOpen, setIsImagesModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [isBulkEditModalOpen, setIsBulkEditModalOpen] = useState(false);
  const [totalProductsCount, setTotalProductsCount] = useState(totalProducts ?? initialProducts?.length ?? 0);

  // Sync local state when props change (after server re-render)
  useEffect(() => {
    setLocalProducts(initialProducts || []);
    setOffset(initialProducts?.length || 0);
    setHasMore(initialProducts?.length === 10);
    if (typeof totalProducts === 'number') {
      setTotalProductsCount(totalProducts);
    } else if (initialProducts?.length) {
      setTotalProductsCount((prev) => Math.max(prev, initialProducts.length));
    }
  }, [initialProducts, totalProducts]);

  const [descriptionBlocks, setDescriptionBlocks] = useState<ProductDescriptionBlock[] | null>(() => formPage?.product ? decodeDescription(formPage.product.description || '').blocks : null);
  /* Fichier du produit digital : envoyé après l'enregistrement du produit, car
     il faut son identifiant pour construire la clé R2. */
  const [pendingDigitalFile, setPendingDigitalFile] = useState<File | null>(null);
  const [digitalUploadProgress, setDigitalUploadProgress] = useState(0);
  const [variantUploadingId, setVariantUploadingId] = useState<string | null>(null);
  const [digitalFileBusy, setDigitalFileBusy] = useState(false);
  const [digitalFileMeta, setDigitalFileMeta] = useState<{ name: string; size?: number | null } | null>(
    formPage?.product?.digitalFileName
      ? { name: formPage.product.digitalFileName, size: formPage.product.digitalFileSize }
      : null,
  );
  const [showDescriptionPreview, setShowDescriptionPreview] = useState(false);
  /*
   * Brouillon de l'offre numérique : formules de durée, horaires de rendez-vous
   * et stock de clés. Enregistré par une action distincte, juste après le
   * produit — une offre se configure une fois que l'identifiant existe.
   */
  const [digitalPlansDraft, setDigitalPlansDraft] = useState<DigitalPlanDraft[]>([]);
  const [digitalAvailabilityDraft, setDigitalAvailabilityDraft] =
    useState<DigitalAvailabilityDraft>({
      weekdays: [1, 2, 3, 4, 5],
      startTime: '09:00',
      endTime: '17:00',
      slotMinutes: 30,
      capacity: 1,
    });
  const [licenseStock, setLicenseStock] = useState<number | null>(null);
  const [licenseBusy, setLicenseBusy] = useState(false);
  const [formData, setFormData] = useState<Partial<Product> & { isOnline: boolean, images: string[] }>(() => {
    const product = formPage?.product;
    if (product) {
      const options = normalizeOptions(product.options);
      return {
        name: product.name || '', price: product.price ?? undefined, stock: product.stock ?? undefined,
        lowStockThreshold: product.lowStockThreshold ?? undefined, barcode: product.barcode || '',
        category: product.category || 'Général', mainCategory: product.mainCategory || CATEGORY_MAPPING[product.category || ''] || 'Divers',
        image: product.image || '', images: Array.isArray(product.images) && product.images.length ? product.images : (product.image ? [product.image] : []),
        unit: product.unit || 'pièce', description: product.description || '', isOnline: product.isOnline ?? true,
        wholesalePrice: product.wholesalePrice, wholesaleMinQty: product.wholesaleMinQty,
        wholesaleTiers: product.wholesaleTiers?.length ? product.wholesaleTiers : (product.wholesalePrice && product.wholesaleMinQty ? [{ minQty: Number(product.wholesaleMinQty), price: Number(product.wholesalePrice) }] : []),
        deliveryTime: product.deliveryTime || '', preparationTime: product.preparationTime || '', businessType,
        options, variants: normalizeVariants(product.variants, options),
        digitalLicense: product.digitalLicense || '', digitalVersion: product.digitalVersion || '',
        digitalMaxDownloads: product.digitalMaxDownloads ?? undefined,
        digitalKind: product.digitalKind || 'file',
        digitalCta: product.digitalCta || undefined,
        digitalMinPrice: product.digitalMinPrice ?? undefined,
        digitalReleaseAt: product.digitalReleaseAt || undefined,
        digitalDepositPct: product.digitalDepositPct ?? undefined,
        digitalCapacity: product.digitalCapacity ?? undefined,
        digitalJoinUrl: product.digitalJoinUrl || '',
        digitalLinks: Array.isArray(product.digitalLinks) ? product.digitalLinks : [],
        digitalQuestions: Array.isArray(product.digitalQuestions) ? product.digitalQuestions : [],
        digitalMaxActivations: product.digitalMaxActivations ?? 1,
        digitalVariants: Array.isArray(product.digitalVariants) ? product.digitalVariants : [],
      };
    }
    return {
      name: '', price: undefined, stock: undefined, lowStockThreshold: undefined, barcode: '',
      category: businessType === 'food' ? 'Plats Cuisinés' : businessType === 'digital' ? 'Formations & E-books' : 'Général',
      mainCategory: businessType === 'food' ? 'Restauration & Livraison Rapide' : businessType === 'digital' ? 'Formations & E-books' : 'Divers',
      image: '', images: [], unit: 'pièce', description: '', isOnline: formPage?.type !== 'pos',
      wholesalePrice: undefined, wholesaleMinQty: undefined, wholesaleTiers: [], deliveryTime: '', preparationTime: '',
      businessType, options: [], variants: [],
      digitalLicense: digitalDefaults?.license || '', digitalVersion: '',
      digitalMaxDownloads: digitalDefaults?.maxDownloads,
      digitalKind: 'file', digitalCta: 'buy', digitalLinks: [], digitalQuestions: [],
      digitalMaxActivations: 1, digitalVariants: [],
    };
  });

  /*
   * Valeur consolidée de l'offre : une seule forme pour les deux composants
   * (choix en étape 1, détails en étape 2) et pour l'enregistrement.
   */
  const digitalOfferValue: DigitalOfferValue = {
    kind: normalizeDigitalKind(formData.digitalKind),
    cta: (formData.digitalCta || 'buy') as DigitalOfferValue['cta'],
    minPrice: formData.digitalMinPrice ?? undefined,
    releaseAt: formData.digitalReleaseAt || undefined,
    depositPct: formData.digitalDepositPct ?? undefined,
    capacity: formData.digitalCapacity ?? undefined,
    joinUrl: formData.digitalJoinUrl || '',
    maxActivations: formData.digitalMaxActivations ?? 1,
  };

  /* Questions telles qu'elles sont saisies (une ligne vide reste affichée). */
  const digitalQuestionsDraft: DigitalQuestion[] = (formData.digitalQuestions ?? []).map((q) => ({
    label: String(q?.label ?? ''),
    required: Boolean(q?.required),
  }));

  /* Versions du contenu, telles qu'elles sont saisies. */
  const digitalVariantsDraft: DigitalVariantDraft[] = (formData.digitalVariants ?? []).map((variant) => ({
    id: String(variant?.id ?? ''),
    label: String(variant?.label ?? ''),
    price: variant?.price == null ? '' : String(variant.price),
    fileKey: variant?.fileKey ?? null,
    fileName: variant?.fileName ?? null,
    fileSize: variant?.fileSize ?? null,
  }));

  /* Fichiers de version choisis avant l'enregistrement du produit : ils
     partiront juste après la création, sans obliger à rouvrir la fiche. */
  const pendingVariantFiles = useRef<Record<string, File>>({});

  const applyVariantFile = (variantId: string, file: File, saved?: { fileKey?: string | null; fileName?: string | null; fileSize?: number | null }) => {
    setFormData((previous) => ({
      ...previous,
      digitalVariants: (previous.digitalVariants ?? []).map((variant) =>
        variant.id === variantId
          ? {
              ...variant,
              fileKey: saved?.fileKey ?? variant.fileKey,
              fileName: saved?.fileName ?? file.name,
              fileSize: saved?.fileSize ?? file.size,
            }
          : variant,
      ),
    }));
  };

  /* Envoi d'un fichier de version : la clé revient du serveur, jamais du client. */
  const uploadVariantFile = async (variantId: string, file: File) => {
    const productId = editingProduct?.id;
    if (!productId) {
      /* Pas encore de produit : on garde le fichier en mémoire, il partira
         après l'enregistrement (même promesse que le fichier principal). */
      pendingVariantFiles.current[variantId] = file;
      applyVariantFile(variantId, file);
      return;
    }
    setVariantUploadingId(variantId);
    const uploaded = await uploadDigitalFile(productId, file, undefined, variantId);
    setVariantUploadingId(null);
    if (!uploaded.success) {
      setSubmitError(uploaded.error);
      return;
    }
    applyVariantFile(variantId, file, uploaded.file);
  };

  /* Après création du produit : les fichiers de version en attente partent. */
  const flushVariantFiles = async (productId?: string | null) => {
    if (!productId) return true;
    const queued = Object.entries(pendingVariantFiles.current);
    if (queued.length === 0) return true;
    for (const [variantId, file] of queued) {
      setVariantUploadingId(variantId);
      const uploaded = await uploadDigitalFile(productId, file, undefined, variantId);
      setVariantUploadingId(null);
      if (!uploaded.success) {
        setSubmitError(uploaded.error);
        return false;
      }
      applyVariantFile(variantId, file, uploaded.file);
      delete pendingVariantFiles.current[variantId];
    }
    return true;
  };

  /* Les liens tels qu'ils sont saisis (URL non encore validée comprise). */
  const digitalLinksDraft: DigitalLink[] = (formData.digitalLinks ?? []).map((link) => ({
    label: String(link?.label ?? ''),
    url: String(link?.url ?? ''),
  }));

  /*
   * Changement de nature : on écrit le champ, on remet le verbe dans le cadre
   * autorisé, et on pré-remplit les formules de durée la première fois — pour
   * que l'étape 2 ne s'ouvre jamais sur une liste vide sans explication.
   */
  const handleDigitalOfferChange = (patch: Partial<DigitalOfferValue>) => {
    setFormData((previous) => ({
      ...previous,
      ...(patch.kind !== undefined ? { digitalKind: patch.kind } : {}),
      ...(patch.cta !== undefined ? { digitalCta: patch.cta } : {}),
      ...('minPrice' in patch ? { digitalMinPrice: patch.minPrice } : {}),
      ...('releaseAt' in patch ? { digitalReleaseAt: patch.releaseAt } : {}),
      ...('depositPct' in patch ? { digitalDepositPct: patch.depositPct } : {}),
      ...('capacity' in patch ? { digitalCapacity: patch.capacity } : {}),
      ...('joinUrl' in patch ? { digitalJoinUrl: patch.joinUrl } : {}),
      ...('maxActivations' in patch ? { digitalMaxActivations: patch.maxActivations } : {}),
    }));

    /*
     * Un accès démarre sans durée : le cas courant est un lien permanent, et
     * trois formules pré-remplies noyaient le champ qui compte (le lien). La
     * location, elle, ne peut pas se vendre sans durée : une ligne suffit
     * comme point de départ.
     */
    if (patch.kind && digitalPlansDraft.length === 0) {
      if (patch.kind === 'rental') {
        setDigitalPlansDraft([{ label: '', durationDays: 2, price: '' }]);
      }
    }
  };

  /* Fiche numérique existante : on relit formules, horaires et stock de clés. */
  const digitalProductId = formPage?.product?.id;
  useEffect(() => {
    if (!digitalProductId || businessType !== 'digital') return;
    let cancelled = false;
    loadDigitalOfferOptionsAction(digitalProductId)
      .then((res) => {
        if (cancelled || !res?.success || !res.options) return;
        setLicenseStock(res.options.licenseStock);
        if (res.options.plans.length > 0) {
          setDigitalPlansDraft(
            res.options.plans.map((plan) => ({
              label: plan.label,
              durationDays: plan.durationDays,
              recurring: plan.recurring === true,
              price: plan.override != null ? String(plan.override) : '',
            })),
          );
        }
        if (res.options.availability) setDigitalAvailabilityDraft(res.options.availability);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [digitalProductId, businessType]);

  const filteredMainCategories = useMemo(() => {
    // Les catégories des trois verticales ne se mélangent jamais : un fichier
    // ne se range pas dans « Cosmétique & Emballage », et l'inverse non plus.
    if (useLiveCategories) {
      return categoryTree
        .filter((n) => asVertical(n.businessType) === businessType)
        .map((n) => n.name);
    }
    return categoriesForVertical(businessType);
  }, [businessType, categoryTree, useLiveCategories]);

  const filteredCategoryMapping = useMemo(() => {
    if (useLiveCategories) {
      const mapping: Record<string, string> = {};
      categoryTree.forEach((parent) => {
        parent.children.forEach((child) => {
          mapping[child.name] = parent.name;
        });
      });
      return mapping;
    }
    const mapping: Record<string, string> = {};
    Object.entries(CATEGORY_MAPPING).forEach(([sub, main]) => {
      if (filteredMainCategories.includes(main)) {
        mapping[sub] = main;
      }
    });
    return mapping;
  }, [filteredMainCategories, categoryTree, useLiveCategories]);

  const filteredProducts = useMemo(() => {
    return localProducts.filter(p => {
      // Filter by Channel
      const channelMatch = productType === 'all' ||
        (productType === 'pos' && p.isOnline === false) ||
        (productType === 'marketplace' && p.isOnline !== false);

      if (!channelMatch) return false;

      // Filter by Vertical
      const mainCat = p.mainCategory || '';
      const isFood = p.businessType === 'food' || mainCat.includes('Resto') || mainCat.includes('Alimentation');
      
      // Final categorization to prevent overlaps
      const actualVertical = isFood ? 'food' : 'shopping';

      if (selectedVertical === 'all') return true;
      return selectedVertical === actualVertical;
    });
  }, [localProducts, productType, selectedVertical]);

  const notifyError = useCallback((message: string) => {
    setShowErrorToast(message);
    setTimeout(() => setShowErrorToast(null), 4000);
  }, []);

  const refreshProducts = useCallback(async () => {
    if (!currentStoreId) return;
    setIsLoadingMore(true);
    try {
      const res = await getProductsAction(currentStoreId, 0, 10, searchTerm, {
        productType,
        businessType: selectedVertical as 'all' | 'shopping' | 'food'
      });
      if (res.success && res.products) {
        setLocalProducts(res.products as unknown as Product[]);
        setOffset(res.products.length);
        setHasMore(res.hasMore || false);
        if (typeof res.total === 'number') {
          setTotalProductsCount(res.total);
        }
      } else if (res.error) {
        notifyError(res.error);
      }
    } catch (err) {
      console.error('Error refreshing products:', err);
      notifyError('Erreur lors du chargement des produits');
    } finally {
      setIsLoadingMore(false);
    }
  }, [currentStoreId, searchTerm, productType, selectedVertical, notifyError]);

  const handleImportSuccess = (summary: { createdCount: number; updatedCount: number; skippedCount: number }) => {
    setShowSuccessToast(`Import terminé : ${summary.createdCount} crés, ${summary.updatedCount} mis à jour, ${summary.skippedCount} ignorés.`);
    setTimeout(() => setShowSuccessToast(null), 4500);
    refreshProducts();
  };

  const handleTransferSuccess = (summary: { createdCount: number; updatedCount: number; skippedCount: number }) => {
    setShowSuccessToast(`Transfert terminé : ${summary.createdCount} crés, ${summary.updatedCount} mis à jour.`);
    setTimeout(() => setShowSuccessToast(null), 4500);
  };

  /**
   * Fusionne les champs renvoyés par la modification en masse sans recharger la
   * page : la pagination et le filtre courants restent intacts.
   */
  const handleBulkEditSuccess = (summary: BulkUpdateSummary) => {
    if (summary.updates.length > 0) {
      const updatesById = new Map(summary.updates.map((update) => [update.id, update]));
      setLocalProducts((prev) =>
        prev.map((product) => {
          const update = updatesById.get(product.id);
          return update ? ({ ...product, ...update } as Product) : product;
        }),
      );
    }
    setSelectedIds(new Set());
    const updatedLabel = `${summary.updated} produit${summary.updated > 1 ? 's' : ''} modifié${summary.updated > 1 ? 's' : ''}`;
    const stockLabel = summary.stockSkipped > 0
      ? ` · ${summary.stockSkipped} stock${summary.stockSkipped > 1 ? 's' : ''} ignoré${summary.stockSkipped > 1 ? 's' : ''} (variantes)`
      : '';
    setShowSuccessToast(`${updatedLabel}${stockLabel}.`);
    setTimeout(() => setShowSuccessToast(null), 4000);
  };

  // Handle Search with debounce or simple effect
  // Le serveur a déjà rendu la première page : on ne rejoue pas la même requête
  // au montage. Les fetchs suivants (recherche, filtres) restent inchangés.
  const skipInitialFetchRef = useRef(true);
  useEffect(() => {
    if (formPage) return;
    if (skipInitialFetchRef.current) {
      skipInitialFetchRef.current = false;
      if (!searchTerm && productType === 'all' && selectedVertical === 'all') {
        return;
      }
    }
    const delayDebounceFn = setTimeout(async () => {
      setIsLoadingMore(true);
      try {
        const res = await getProductsAction(currentStoreId || '', 0, 10, searchTerm, { 
          productType,
          businessType: selectedVertical as 'all' | 'shopping' | 'food'
        });
        if (res.success) {
          setLocalProducts(res.products as unknown as Product[]);
          setOffset(res.products?.length || 0);
          setHasMore(res.hasMore || false);
          if (typeof res.total === 'number') {
            setTotalProductsCount(res.total);
          }
        } else if (res.error) {
          notifyError(res.error);
        }
      } catch (err) {
        console.error('Error searching products:', err);
        notifyError('Erreur lors de la recherche');
      } finally {
        setIsLoadingMore(false);
      }
    }, 500);

    return () => clearTimeout(delayDebounceFn);
  }, [searchTerm, currentStoreId, productType, selectedVertical, notifyError, formPage]);

  const handleLoadMore = async () => {
    if (isLoadingMore || !hasMore) return;
    setIsLoadingMore(true);
    try {
      const res = await getProductsAction(currentStoreId || '', offset, 10, searchTerm, { 
        productType,
        businessType: selectedVertical as 'all' | 'shopping' | 'food'
      });
      if (res.success && res.products) {
        setLocalProducts(prev => [...prev, ...(res.products as unknown as Product[])]);
        setOffset(prev => prev + (res.products?.length || 0));
        setHasMore(res.hasMore || false);
      } else if (res.error) {
        notifyError(res.error);
      }
    } catch (err) {
      console.error('Error loading more products:', err);
      notifyError('Erreur lors du chargement');
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleOpenModal = (product?: Product, type?: 'pos' | 'store') => {
    if (!product && subscription) {
      const plan = getSubscriptionPlan(subscription.tier);
      if (totalProductsCount >= (plan?.features.maxProducts || 6)) {
        setShowLimitModal(true);
        return;
      }
    }
    router.push(product ? `/inventory/${encodeURIComponent(product.id)}/edit` : `/inventory/new?type=${type === 'pos' ? 'pos' : 'store'}`);
  };

  const [deleteConfirmation, setDeleteConfirmation] = useState<{
    isOpen: boolean; title: string; message: string; onConfirm: () => Promise<void>;
  }>({ isOpen: false, title: '', message: '', onConfirm: async () => {} });

  /**
   * Dupliquer une fiche : le vendeur de fichiers décline un même contenu, et
   * la copie est le point de départ le plus fréquent. La copie reste hors
   * ligne jusqu'à relecture.
   */
  const handleDuplicate = async (product: Product) => {
    if (!currentStoreId) return;
    setDuplicatingId(product.id);
    try {
      const result = await duplicateProductAction(product.id, currentStoreId);
      if (result.success) {
        router.refresh();
      } else {
        setSubmitError(result.error || 'Duplication impossible');
      }
    } finally {
      setDuplicatingId(null);
    }
  };

  /** Lien public de la fiche, prêt à coller dans WhatsApp ou une bio. */
  const handleCopyProductLink = async (product: Product) => {
    const slug = generateProductSlug({ id: product.id, name: product.name });
    if (!slug || typeof window === 'undefined') return;
    const url = `${window.location.origin}/product/${slug}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(product.id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setSubmitError('Impossible de copier le lien');
    }
  };

  const handleDelete = (id: string, name?: string) => {
    setDeleteConfirmation({
      isOpen: true,
      title: 'Supprimer ce produit ?',
      message: `Êtes-vous sûr de vouloir supprimer définitivement ${name ? `"${name}"` : 'ce produit'} ? Cette action est irréversible.`,
      onConfirm: async () => {
        setIsSubmitting(true);
        try {
          const result = await deleteProductAction(id, currentStoreId || '');
          if (result.success) {
            setLocalProducts(prev => prev.filter(p => p.id !== id));
            setSelectedIds(prev => {
              const next = new Set(prev);
              next.delete(id);
              return next;
            });
            setShowSuccessToast('Produit supprimé avec succès.');
            setTimeout(() => setShowSuccessToast(null), 3000);
          } else {
            notifyError(result.error || 'Erreur lors de la suppression');
          }
        } catch (err) {
          console.error('Error deleting product:', err);
          notifyError('Erreur lors de la suppression');
        } finally {
          setIsSubmitting(false);
          setDeleteConfirmation(prev => ({ ...prev, isOpen: false }));
        }
      },
    });
  };

  const handleBulkDelete = () => {
    if (selectedIds.size === 0) return;
    const count = selectedIds.size;
    setDeleteConfirmation({
      isOpen: true,
      title: `Supprimer ${count} produit${count > 1 ? 's' : ''} ?`,
      message: `Êtes-vous sûr de vouloir supprimer définitivement les ${count} produits sélectionnés ? Cette action est irréversible.`,
      onConfirm: async () => {
        setIsSubmitting(true);
        try {
          const result = await bulkDeleteProductsAction(Array.from(selectedIds), currentStoreId || '');
          if (result.success) {
            setLocalProducts(prev => prev.filter(p => !selectedIds.has(p.id)));
            setSelectedIds(new Set());
            setShowSuccessToast(`${count} produit${count > 1 ? 's' : ''} supprimé${count > 1 ? 's' : ''} avec succès.`);
            setTimeout(() => setShowSuccessToast(null), 3000);
          } else {
            notifyError(result.error || 'Erreur lors de la suppression');
          }
        } catch (err) {
          console.error('Error bulk deleting products:', err);
          notifyError('Erreur lors de la suppression');
        } finally {
          setIsSubmitting(false);
          setDeleteConfirmation(prev => ({ ...prev, isOpen: false }));
        }
      },
    });
  };

  const toggleSelectAll = () => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      const allSelected = filteredProducts.every(product => next.has(product.id));
      filteredProducts.forEach(product => allSelected ? next.delete(product.id) : next.add(product.id));
      return next;
    });
  };

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      let description = formData.description || '';
      if (descriptionBlocks !== null) {
        const checked = validateDescriptionBlocks(descriptionBlocks, true);
        if (checked.error || descriptionBlocks.some(block => block.type === 'image' && !block.src)) {
          setSubmitError(checked.error || 'Ajoutez une image ou supprimez le bloc image vide.');
          setIsSubmitting(false);
          return;
        }
        description = encodeDescription(descriptionBlocks);
        if (description.length > 3_000_000) {
          setSubmitError('La description dépasse la taille totale autorisée. Réduisez la taille des images.');
          setIsSubmitting(false);
          return;
        }
      }
      const payload = editingProduct ? { ...editingProduct, ...formData, description } : { ...formData, description };
      /*
       * Les liens partent assainis : une ligne vide ou une URL `javascript:`
       * n'est jamais enregistrée, même si elle est encore à l'écran.
       */
      if (!digitalForm) {
        payload.digitalLinks = [];
        payload.digitalQuestions = [];
        payload.digitalVariants = [];
      } else {
        const kindForPayload = normalizeDigitalKind(formData.digitalKind);
        payload.digitalLinks = digitalLinksAllowed(kindForPayload)
          ? sanitizeDigitalLinks(formData.digitalLinks)
          : [];
        payload.digitalQuestions = digitalQuestionsAllowed(
          kindForPayload,
          !!formData.digitalReleaseAt,
        )
          ? sanitizeDigitalQuestions(formData.digitalQuestions)
          : [];
        payload.digitalVariants =
          normalizeDigitalKind(formData.digitalKind) === 'file'
            ? sanitizeDigitalVariants(formData.digitalVariants)
            : [];
      }

      if (digitalForm) {
        if (formData.price === undefined || formData.price === null || !Number.isFinite(Number(formData.price))) {
          setSubmitError('Renseignez un prix en FCFA (mettez 0 pour offrir le contenu).');
          setIsSubmitting(false);
          return;
        }
        /*
         * En ligne par définition, mais publié seulement si le vendeur le
         * décide : `isOnline = false` = brouillon, invisible sur la boutique.
         * Livraison immédiate, aucune déclinaison de couleur ou de taille.
         */
        payload.isOnline = formData.isOnline !== false;
        payload.deliveryTime = '';
        payload.preparationTime = '';
        payload.options = [];
        payload.variants = [];

        /*
         * Ce que le type choisi exige pour être vendable. Bloquer ici évite au
         * vendeur de publier une offre que le tunnel refusera de toute façon
         * (une réservation sans créneau, une licence sans clé, un prix libre
         * sans minimum).
         */
        const kind = normalizeDigitalKind(formData.digitalKind);
        /* Location : la durée est le prix, elle est obligatoire. Accès : la
           durée est une option (un groupe n'expire pas). */
        if (kind === 'rental' && digitalPlansDraft.length === 0) {
          setSubmitError('Ajoutez au moins une durée de location.');
          setIsSubmitting(false);
          return;
        }
        if (kind === 'access' || kind === 'rental') {
          const invalid = digitalPlansDraft.some(
            (plan) => !Number.isFinite(plan.durationDays) || plan.durationDays < 1,
          );
          if (invalid) {
            setSubmitError('Chaque formule doit avoir une durée en jours (1 minimum).');
            setIsSubmitting(false);
            return;
          }
        }
        if (kind === 'booking' && digitalAvailabilityDraft.weekdays.length === 0) {
          setSubmitError('Choisissez au moins un jour de disponibilité pour les rendez-vous.');
          setIsSubmitting(false);
          return;
        }
        /*
         * Le contenu livrable : un fichier, un lien, ou les deux selon la
         * nature. Sans lui, la vente est refusée par le tunnel — autant le dire
         * ici, sur l'écran qui permet de le corriger.
         */
        if (digitalLinksAllowed(kind)) {
          const links = sanitizeDigitalLinks(formData.digitalLinks);
          const hasFile = !!pendingDigitalFile || !!digitalFileMeta;
          /* Un accès ne se livre que par un lien : aucun fichier à déposer. */
          if (kind === 'access' && links.length === 0) {
            setSubmitError(digitalDeliveryMissing(kind));
            setIsSubmitting(false);
            return;
          }
          if (kind !== 'access' && links.length === 0 && !hasFile) {
            setSubmitError(digitalDeliveryMissing(kind));
            setIsSubmitting(false);
            return;
          }
          /*
           * On nomme le lien fautif. Comparer deux nombres — saisis contre
           * retenus — accusait « une adresse invalide » alors que le lien
           * pouvait être simplement en double, laissant le vendeur chercher
           * lequel des cinq était en cause.
           */
          const seenUrls = new Map<string, number>();
          for (let index = 0; index < digitalLinksDraft.length; index += 1) {
            const raw = digitalLinksDraft[index].url.trim();
            if (!raw) continue;
            const normalized = normalizeDigitalLinkUrl(raw);
            if (!normalized) {
              setSubmitError(
                `Le lien ${index + 1} n’est pas une adresse http ou https valide : ${raw}`,
              );
              setIsSubmitting(false);
              return;
            }
            const first = seenUrls.get(normalized);
            if (first !== undefined) {
              setSubmitError(
                `Le lien ${index + 1} reprend la même adresse que le lien ${first} : ${raw}`,
              );
              setIsSubmitting(false);
              return;
            }
            seenUrls.set(normalized, index + 1);
          }
        }
        if (kind === 'file' && !pendingDigitalFile && !digitalFileMeta) {
          setSubmitError(digitalDeliveryMissing(kind));
          setIsSubmitting(false);
          return;
        }
        if (kind === 'preorder' && !formData.digitalReleaseAt) {
          setSubmitError('Indiquez la date de sortie de la précommande.');
          setIsSubmitting(false);
          return;
        }
      }

      /**
       * Une fonction serverless refuse un corps d'environ 4,5 Mo. Au-delà, la
       * requête ne renvoie aucune erreur lisible : on prévient AVANT l'envoi
       * plutôt que de laisser le vendeur devant un message opaque.
       */
      const payloadSize = (() => {
        try {
          return JSON.stringify(payload).length;
        } catch {
          return 0;
        }
      })();
      if (payloadSize > 3_500_000) {
        setSubmitError(
          `Ce produit est trop lourd à envoyer (${Math.round(payloadSize / 1_000_000)} Mo). Retirez ou remplacez les photos, puis réessayez.`,
        );
        setIsSubmitting(false);
        return;
      }

      /**
       * HTTP et non Server Action : un onglet resté ouvert après un déploiement
       * envoyait l'ancien identifiant d'action, que le serveur ne reconnaissait
       * plus — d'où l'échec « connexion interrompue » sans la moindre écriture.
       */
      const result = await saveProductRequest(payload, currentStoreId || '');

      /**
       * Le fichier a besoin de l'identifiant du produit : il part une fois le
       * produit enregistré. Un échec d'envoi n'annule pas le produit — il est
       * déjà en base — mais il est signalé, et la navigation est bloquée.
       */
      const flushDigitalFile = async (productId?: string | null) => {
        if (!pendingDigitalFile || !productId) return true;
        setDigitalFileBusy(true);
        setDigitalUploadProgress(0);
        const uploaded = await uploadDigitalFile(productId, pendingDigitalFile, setDigitalUploadProgress);
        setDigitalFileBusy(false);
        if (!uploaded.success) {
          setSubmitError(uploaded.error);
          return false;
        }
        setDigitalFileMeta({ name: pendingDigitalFile.name, size: pendingDigitalFile.size });
        setPendingDigitalFile(null);
        setDigitalUploadProgress(0);
        return true;
      };

      /**
       * Formules et horaires vivent dans leurs propres tables : l'écriture part
       * après le produit, avec son identifiant. Un échec est signalé sans
       * annuler le produit, déjà enregistré.
       */
      const flushDigitalOffer = async (productId?: string | null) => {
        if (!digitalForm || !productId) return true;
        const kind = normalizeDigitalKind(formData.digitalKind);
        const result = await saveDigitalOfferConfigAction(productId, {
          plans:
            kind === 'access' || kind === 'rental'
              ? digitalPlansDraft.map((plan) => ({
                  label: plan.label,
                  durationDays: plan.durationDays,
                  recurring: plan.recurring === true,
                  price: plan.price === '' ? null : Number(plan.price),
                }))
              : [],
          availability: kind === 'booking' ? digitalAvailabilityDraft : null,
        }).catch(() => null);
        if (!result?.success) {
          setSubmitError(result?.error || 'Les formules n’ont pas pu être enregistrées.');
          return false;
        }
        return true;
      };

      if (result.success && formPage) {
        const saved = result.product as { id?: string } | undefined;
        const ok = await flushDigitalFile(saved?.id || editingProduct?.id);
        if (!ok) {
          setIsSubmitting(false);
          return;
        }
        const variantsOk = await flushVariantFiles(saved?.id || editingProduct?.id);
        if (!variantsOk) {
          setIsSubmitting(false);
          return;
        }
        const offersOk = await flushDigitalOffer(saved?.id || editingProduct?.id);
        if (!offersOk) {
          setIsSubmitting(false);
          return;
        }
        router.push('/inventory');
        router.refresh();
        return;
      }
      if (result.success && result.product) {
        const savedId = (result.product as { id?: string }).id || editingProduct?.id;
        const ok = await flushDigitalFile(savedId);
        if (!ok) {
          setIsSubmitting(false);
          return;
        }
        const offersOk = await flushDigitalOffer(savedId);
        if (!offersOk) {
          setIsSubmitting(false);
          return;
        }
        const saved = { ...result.product, price: Number(result.product.price) || 0, originalPrice: result.product.originalPrice ? Number(result.product.originalPrice) : undefined } as unknown as Product;
        if (pendingDigitalFile) {
          saved.digitalFileName = pendingDigitalFile.name;
          saved.digitalFileSize = pendingDigitalFile.size;
        }
        setLocalProducts(prev => {
          if (editingProduct?.id) {
            return prev.map(p => p.id === editingProduct.id ? { ...p, ...saved, id: p.id } : p);
          }
          return [saved, ...prev];
        });
        const warning = Array.isArray(result.warnings) ? result.warnings[0] : null;
        setShowSuccessToast(warning || (editingProduct ? 'Produit mis à jour avec succès !' : 'Produit ajouté avec succès !'));
        setTimeout(() => setShowSuccessToast(null), 3000);
        setIsModalOpen(false);
      } else if (result.success) {
        setShowSuccessToast(editingProduct ? 'Produit mis à jour avec succès !' : 'Produit ajouté avec succès !');
        setTimeout(() => setShowSuccessToast(null), 3000);
        setIsModalOpen(false);
      } else {
        setSubmitError(result.error || 'Impossible d\'enregistrer le produit');
      }
    } catch (err: unknown) {
      const raw = err instanceof Error ? err.message : String(err ?? '');
      /**
       * Un échec de la *réponse* de l'action — et non de l'écriture — arrive
       * ici sous la forme d'une erreur React minifiée (« Minified React error
       * #441 »). Dans ce cas le produit est très souvent déjà enregistré :
       * plutôt qu'un message technique incompréhensible, on amène le vendeur
       * sur la liste où il voit la vérité.
       */
      const opaqueResponse = /minified react error|server components render|server-side exception|unexpected response from the server/i.test(raw);
      if (opaqueResponse) {
        // La saisie est conservée : on ne navigue pas, sinon le vendeur perd
        // son formulaire sans savoir ce qui s'est passé.
        setSubmitError(
          'L’enregistrement n’a pas abouti (connexion interrompue ou envoi trop lourd). Vos saisies sont conservées : réessayez dans un instant.',
        );
        return;
      }
      setSubmitError(raw || 'Une erreur est survenue');
    } finally {
      setIsSubmitting(false);
    }
  };

  /**
   * Récapitulatif du produit, affiché sur la DERNIÈRE étape. Il vivait à
   * l'intérieur de l'étape 3 : un produit numérique n'ayant que deux étapes,
   * il n'en voyait jamais l'aperçu.
   */
  const previewCard = (
                  <div className="p-4 bg-gray-50 rounded-2xl border border-gray-200 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-gray-700 uppercase tracking-wider flex items-center gap-1.5">
                        <CheckCircle2 size={14} className="text-emerald-600" />
                        Aperçu avant enregistrement
                      </span>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">
                        À vérifier
                      </span>
                    </div>

                    <div className="flex items-center gap-3 bg-white p-3 rounded-xl border border-gray-100">
                      <div className="w-12 h-12 rounded-lg bg-gray-100 overflow-hidden border border-gray-200 shrink-0">
                        {formData.images && formData.images[0] ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={formData.images[0]} alt="Aperçu" className={`w-full h-full ${businessType === 'digital' ? 'object-contain' : 'object-cover'}`} loading="lazy" decoding="async" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-gray-300">
                            <Package size={20} />
                          </div>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <h5 className="text-sm font-semibold text-gray-900 truncate">
                          {formData.name || 'Sans titre'}
                        </h5>
                        <p className="text-xs text-gray-400 font-medium">
                          {digitalForm
                            ? `${DIGITAL_KINDS[normalizeDigitalKind(formData.digitalKind)].label} · ${ctaLabel({
                                cta: resolveCtaForForm(formData.digitalKind, formData.digitalCta),
                                price: Number(formData.price) || 0,
                              })}`
                            : `${formData.category} • ${formData.isOnline ? 'En ligne' : 'Caisse seule'}`}
                        </p>
                      </div>
                      <div className="text-right">
                        <div className="text-sm font-semibold text-brand">
                          {(() => {
                            /*
                             * Offre numérique : le prix affiché doit refléter ce
                             * que l'acheteur peut payer. Avec des formules moins
                             * chères que le prix de base, l'aperçu annonce « dès ».
                             */
                            if (digitalForm) {
                              const base = Number(formData.price) || 0;
                              const planPrices = digitalPlansDraft
                                .map((plan) => (plan.price === '' ? base : Number(plan.price) || 0))
                                .filter((value) => Number.isFinite(value) && value > 0);
                              const lowest = planPrices.length > 0 ? Math.min(base, ...planPrices) : base;
                              if (base === 0 && lowest === 0) return 'Gratuit';
                              return lowest < base ? `dès ${formatCurrency(lowest)}` : formatCurrency(base);
                            }
                            const variantPrices = (formData.variants || []).map(v => Number(v.price) || 0).filter(p => p > 0);
                            if (variantPrices.length > 0) {
                              const min = Math.min(...variantPrices);
                              const max = Math.max(...variantPrices);
                              return min === max ? formatCurrency(min) : `${formatCurrency(min)} - ${formatCurrency(max)}`;
                            }
                            if (formData.price === undefined) return '0 FCFA';
                            return Number(formData.price) === 0 ? 'Gratuit' : formatCurrency(formData.price);
                          })()}
                        </div>
                        <div className="text-[10px] font-semibold text-gray-500">
                          {(() => {
                            const count = (formData.variants || []).length;
                            if (stockless) {
                              if (count > 0) return `${count} variante${count > 1 ? 's' : ''}`;
                              return digitalPromiseLabel(formData.digitalKind);
                            }
                            if (count > 0) {
                              const totalStock = (formData.variants || []).reduce((acc, v) => acc + (Number(v.stock) || 0), 0);
                              return `${count} variante${count > 1 ? 's' : ''} (${totalStock} en stock)`;
                            }
                            return `${formData.stock ?? 0} en stock`;
                          })()}
                        </div>
                      </div>
                    </div>
                  </div>  );

  return (
    <div className={`flex-grow flex flex-col relative ${formPage ? "min-h-0 overflow-y-auto bg-[#f8f7f4] px-0 py-3 sm:p-6 xl:p-8" : "min-h-0 overflow-y-auto bg-[#f8f7f4] px-0 py-3 sm:p-6 xl:p-8"}`}>
      {/* Success Toast */}
      {showSuccessToast && (
        <div className="fixed top-4 right-4 z-[200] bg-green-600 text-white px-6 py-4 rounded-2xl shadow-2xl flex items-center gap-3 animate-in fade-in slide-in-from-top-4 duration-300">
          <div className="bg-white/20 p-1 rounded-full">
            <Check size={20} />
          </div>
          <span className="font-semibold text-sm">{showSuccessToast}</span>
        </div>
      )}

      {/* Error Toast */}
      {showErrorToast && (
        <div className="fixed top-4 right-4 z-[200] bg-red-600 text-white px-6 py-4 rounded-2xl shadow-2xl flex items-center gap-3 animate-in fade-in slide-in-from-top-4 duration-300">
          <div className="bg-white/20 p-1 rounded-full">
            <AlertCircle size={20} />
          </div>
          <span className="font-semibold text-sm">{showErrorToast}</span>
        </div>
      )}

      {!formPage && <>
      {/* Floating Bulk Action Bar */}
      {selectedIds.size > 0 && permissions.canManageInventory && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[100] w-auto max-w-[95vw] overflow-x-auto animate-in fade-in slide-in-from-bottom-6 duration-300">
          <div className="bg-slate-900/95 text-white backdrop-blur-xl px-4 py-2.5 md:px-5 md:py-3 rounded-2xl md:rounded-3xl shadow-2xl ring-1 ring-white/15 flex items-center gap-2 md:gap-4 flex-wrap sm:flex-nowrap">
            {/* Selection info & Clear */}
            <div className="flex items-center gap-2 pr-2 border-r border-white/10">
              <div className="w-6 h-6 rounded-full bg-brand text-white flex items-center justify-center text-xs font-semibold">
                {selectedIds.size}
              </div>
              <span className="text-xs font-semibold text-slate-200 hidden sm:inline">
                sélectionné{selectedIds.size > 1 ? 's' : ''}
              </span>
              <button
                onClick={() => setSelectedIds(new Set())}
                className="p-1 hover:bg-white/10 rounded-lg text-slate-400 hover:text-white transition-colors"
                title="Désélectionner tout"
              >
                <X size={14} />
              </button>
            </div>

            {/* Bulk actions */}
            <div className="flex items-center gap-1.5 md:gap-2">
              <button
                onClick={() => setIsBulkEditModalOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-brand hover:bg-brand-hover text-white rounded-xl text-xs font-semibold transition-all shadow-sm shadow-black/20"
                title={stockless ? 'Modifier le prix, la catégorie ou le canal des fichiers sélectionnés' : 'Modifier le prix, le stock, la catégorie ou le canal des produits sélectionnés'}
              >
                <PencilLine size={14} />
                <span>Modifier ({selectedIds.size})</span>
              </button>

              <button
                onClick={() => setIsExportModalOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-semibold transition-all"
              >
                <Download size={14} className="text-[#666666]" />
                <span>Exporter ({selectedIds.size})</span>
              </button>

              <button
                onClick={() => setIsImagesModalOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-semibold transition-all"
                title="Télécharger les images des produits sélectionnés"
              >
                <ImageIcon size={14} className="text-emerald-300" />
                <span>Images ({selectedIds.size})</span>
              </button>

              <button
                onClick={() => setIsTransferModalOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-semibold transition-all"
              >
                <ArrowRightLeft size={14} className="text-blue-400" />
                <span>Transférer ({selectedIds.size})</span>
              </button>

              <button
                onClick={handleBulkDelete}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-red-500/20 hover:bg-red-500/30 text-red-300 hover:text-red-200 border border-red-500/30 rounded-xl text-xs font-semibold transition-all"
              >
                <Trash2 size={14} />
                <span>Supprimer ({selectedIds.size})</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="mx-auto w-full max-w-[1440px] space-y-3 sm:space-y-5 pb-24">
        <header className="flex flex-col gap-3 px-3 sm:gap-5 sm:px-0 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <p className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#2e3236]"><span className="h-px w-5 bg-[#444444]" /> Gestion du catalogue</p>
            <h1 className="text-xl font-semibold tracking-tight text-stone-900 sm:text-3xl">{catalogue.title}</h1>
            <p className="mt-1.5 text-sm text-stone-500">{catalogue.subtitle}</p>
          </div>
          {permissions.canManageInventory && <div className="flex flex-wrap gap-2">
            {catalogue.showPos && <button onClick={() => handleOpenModal(undefined, 'pos')} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white px-4 text-sm font-semibold text-stone-700 transition hover:border-[#e5e5e5] hover:text-[#2e3236]"><Monitor size={16} /> Ajouter à la caisse</button>}
            <button onClick={() => handleOpenModal(undefined, 'store')} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#2e3236] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#454b52]"><Plus size={17} /> {catalogue.addLabel}</button>
          </div>}
        </header>

        <section className="rounded-2xl border border-stone-200/80 bg-white shadow-[0_8px_28px_rgba(41,37,36,0.04)] sm:rounded-3xl" aria-label="Catalogue de produits">
          <div className="flex flex-col gap-3 border-b border-stone-100 p-3 sm:gap-4 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div><h2 className="text-base font-semibold text-stone-900">Vos produits <span className="ml-1 rounded-full bg-stone-100 px-2 py-1 text-xs font-semibold text-stone-600">{totalProductsCount}</span></h2><p className="mt-1 text-xs text-stone-500">Retrouvez et gérez vos références.</p></div>
              <div className="flex flex-wrap gap-1.5" aria-label="Outils du catalogue">
                <button onClick={() => setIsExportModalOpen(true)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-stone-200 px-3 text-xs font-semibold text-stone-600 hover:bg-stone-50"><Download size={15} /> Exporter</button>
                <button onClick={() => setIsImagesModalOpen(true)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-stone-200 px-3 text-xs font-semibold text-stone-600 hover:bg-stone-50"><ImageIcon size={15} /> Images</button>
                {permissions.canManageInventory && <><button onClick={() => setIsImportModalOpen(true)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-stone-200 px-3 text-xs font-semibold text-stone-600 hover:bg-stone-50"><Upload size={15} /> Importer</button>{catalogue.showTransfer && <button onClick={() => setIsTransferModalOpen(true)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-stone-200 px-3 text-xs font-semibold text-stone-600 hover:bg-stone-50"><ArrowRightLeft size={15} /> Transférer</button>}</>}
              </div>
            </div>
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
              <div className="relative min-w-0 flex-1"><Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" /><input type="search" aria-label="Rechercher un produit" value={searchTerm} onChange={e => setSearchTerm(e.target.value)} placeholder={catalogue.searchPlaceholder} className="h-11 w-full rounded-xl border border-stone-200 bg-stone-50/70 pl-10 pr-10 text-sm text-stone-900 outline-none transition placeholder:text-stone-400 focus:border-[#d4d4d4] focus:ring-2 focus:ring-black/10" />{isLoadingMore && <Loader2 size={16} className="absolute right-3 top-3.5 animate-spin text-[#2e3236]" />}</div>
              <div className="flex flex-wrap items-center gap-2">
                {catalogue.showChannelFilter && (<><label className="sr-only" htmlFor="inventory-channel">Canal de vente</label><select id="inventory-channel" value={productType} onChange={e => setProductType(e.target.value as 'all' | 'pos' | 'marketplace')} className="h-11 min-w-0 flex-1 rounded-xl border border-stone-200 bg-white px-3 text-sm font-semibold text-stone-700 outline-none focus:border-[#d4d4d4] sm:flex-none"><option value="all">Tous les canaux</option><option value="pos">Caisse uniquement</option><option value="marketplace">En ligne</option></select></>)}
                <label className="sr-only" htmlFor="inventory-vertical">Type de catalogue</label><select id="inventory-vertical" value={selectedVertical} onChange={e => setSelectedVertical(e.target.value as 'all' | 'shopping' | 'food' | 'digital')} className="h-11 min-w-0 flex-1 rounded-xl border border-stone-200 bg-white px-3 text-sm font-semibold text-stone-700 outline-none focus:border-[#d4d4d4] sm:flex-none"><option value="all">Tous les flux</option><option value={businessType}>{businessType === 'food' ? 'Resto' : businessType === 'digital' ? 'Numérique' : 'Shop'}</option></select>
                <div className="flex rounded-xl border border-stone-200 bg-stone-50 p-1" aria-label="Mode d’affichage"><button type="button" aria-label="Afficher en liste" aria-pressed={viewType === 'table'} onClick={() => setViewType('table')} className={`rounded-lg p-2 ${viewType === 'table' ? 'bg-white text-[#2e3236] shadow-sm' : 'text-stone-400 hover:text-stone-700'}`}><List size={17} /></button><button type="button" aria-label="Afficher en grille" aria-pressed={viewType === 'grid'} onClick={() => setViewType('grid')} className={`rounded-lg p-2 ${viewType === 'grid' ? 'bg-white text-[#2e3236] shadow-sm' : 'text-stone-400 hover:text-stone-700'}`}><LayoutGrid size={17} /></button></div>
              </div>
            </div>
          </div>
          <div className="flex items-center justify-between gap-3 border-b border-stone-100 px-4 py-3 sm:px-6">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-500"><input type="checkbox" aria-label="Sélectionner les produits affichés" checked={filteredProducts.length > 0 && filteredProducts.every(p => selectedIds.has(p.id))} onChange={toggleSelectAll} className="h-4 w-4 rounded border-stone-300 accent-[#2e3236]" /> Sélectionner les produits affichés</label>
            <span className="text-xs text-stone-400">{filteredProducts.length} affiché{filteredProducts.length > 1 ? 's' : ''}</span>
          </div>
          {isLoadingMore && localProducts.length === 0 ? <div className="space-y-3 p-6">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20 w-full rounded-xl" />)}</div> : filteredProducts.length === 0 ? <div className="flex flex-col items-center px-6 py-20 text-center"><div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-stone-100 text-stone-400"><Package size={25} /></div><p className="mt-4 text-sm font-semibold text-stone-800">{catalogue.emptyTitle}</p><p className="mt-1 text-sm text-stone-500">Essayez une autre recherche ou modifiez vos filtres.</p></div> : (
            <div className={viewType === 'grid' ? 'grid grid-cols-2 gap-2 p-2 sm:grid-cols-3 sm:gap-3 sm:p-6 lg:grid-cols-4 xl:grid-cols-5' : 'divide-y divide-stone-100'}>
              {filteredProducts.map(product => {
                const isSelected = selectedIds.has(product.id);
                // Un fichier n'a pas de stock : aucune alerte à afficher.
                const lowStock = businessType !== 'digital' && product.stock < lowStockOf(product);
                return <article key={product.id} className={viewType === 'grid' ? `relative flex min-w-0 flex-col rounded-2xl border p-3 transition ${isSelected ? 'border-stone-400 bg-stone-50' : 'border-stone-200 hover:border-stone-300 hover:shadow-sm'}` : `grid grid-cols-[16px_48px_minmax(0,1fr)] items-start gap-x-2 gap-y-2 px-3 py-3 transition sm:flex sm:flex-wrap sm:items-center sm:gap-4 sm:px-6 sm:py-4 ${isSelected ? 'bg-stone-50' : 'hover:bg-stone-50/70'}`}>
                  <label className={viewType === 'grid' ? 'absolute left-4 top-4 z-10 rounded-md bg-white/90 p-1 shadow-sm' : 'shrink-0'}><span className="sr-only">Sélectionner {product.name}</span><input type="checkbox" checked={isSelected} onChange={() => toggleSelect(product.id)} className="h-4 w-4 rounded border-stone-300 accent-[#2e3236]" /></label>
                  <div className={viewType === 'grid' ? 'relative mb-3 aspect-square w-full' : 'relative h-12 w-12 shrink-0 sm:h-20 sm:w-20'}><ProductImage src={product.image} alt={product.name} sizes={IMAGE_SIZES.inventoryGrid} containerClassName="rounded-xl border border-stone-100 bg-stone-50" /></div>
                  <div className="min-w-0 flex-1"><h3 className="break-words text-xs font-semibold text-stone-900 sm:truncate sm:text-sm" title={product.name}>{product.name}</h3><p className="mt-1 break-words text-xs text-stone-500 sm:truncate">{product.category || 'Sans catégorie'}</p><div className="mt-2 flex flex-wrap items-center gap-2"><span className={`site-badge rounded-md text-[11px] font-semibold ${businessType === 'digital' ? 'bg-[#f5f5f5] text-[#2e3236]' : product.isOnline !== false ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-blue-700'}`}>{businessType === 'digital' ? DIGITAL_KINDS[normalizeDigitalKind(product.digitalKind)].label : product.isOnline !== false ? 'En ligne et caisse' : 'Caisse uniquement'}</span>{businessType === 'digital' && normalizeDigitalKind(product.digitalKind) === 'file' && !product.digitalFileName && <span className="site-badge rounded-md bg-rose-50 text-[11px] font-semibold text-rose-700">Fichier manquant</span>}{!!product.rating && <span className="inline-flex items-center gap-1 text-xs text-stone-500"><Star size={12} className="fill-amber-400 text-amber-400" /> {product.rating.toFixed(1)} ({formatNumber(product.reviewCount || 0)})</span>}</div></div>
                  <div className={viewType === 'grid' ? 'mt-3 flex flex-wrap items-end justify-between gap-2 sm:mt-4 sm:flex-nowrap' : 'col-start-3 flex w-full min-w-0 items-center justify-between gap-2 sm:ml-0 sm:w-auto sm:flex-none sm:justify-end sm:gap-4'}><div className="sm:min-w-28"><p className="text-sm font-semibold text-stone-900">{formatCurrency(product.price)}{product.unit && product.unit !== 'pièce' && <span className="text-xs font-normal text-stone-500"> / {product.unit}</span>}</p>{!!product.wholesalePrice && <p className="mt-1 text-[11px] text-stone-500">Gros : {formatCurrency(product.wholesalePrice)}</p>}<p className={`mt-1 flex flex-wrap items-center gap-x-2 text-xs font-semibold ${lowStock ? 'text-red-600' : 'text-stone-500'}`}>{businessType === 'digital' ? (
                          <>
                            <span className="inline-flex items-center gap-1"><Download size={12} />{formatNumber(digitalStats?.[product.id]?.downloads || 0)} téléchargement{(digitalStats?.[product.id]?.downloads || 0) > 1 ? 's' : ''}</span>
                            <span className="text-stone-400">·</span>
                            <span className="max-w-[160px] truncate text-stone-500" title={product.digitalFileName || (digitalKindDeliversFile(product.digitalKind) ? 'Aucun fichier' : 'Liens livrés après paiement')}>{product.digitalFileName ? `${product.digitalFileName}${product.digitalFileSize ? ` · ${formatFileSize(product.digitalFileSize)}` : ''}` : digitalKindDeliversFile(product.digitalKind) ? 'Aucun fichier' : 'Contenu livré après paiement'}</span>
                          </>
                        ) : <>{lowStock && <AlertCircle size={12} className="mr-1 inline" />}Stock : {product.stock}</>}</p></div>
                    {permissions.canManageInventory && <div className="flex shrink-0 gap-1"><button type="button" onClick={() => void handleCopyProductLink(product)} aria-label={`Copier le lien de ${product.name}`} title="Copier le lien de la fiche" className="rounded-lg p-2.5 text-stone-400 hover:bg-stone-100 hover:text-stone-900">{copiedId === product.id ? <Check size={16} className="text-emerald-600" /> : <Link2 size={16} />}</button><button type="button" onClick={() => void handleDuplicate(product)} disabled={duplicatingId === product.id} aria-label={`Dupliquer ${product.name}`} title="Dupliquer cette fiche (copie hors ligne)" className="rounded-lg p-2.5 text-stone-400 hover:bg-stone-100 hover:text-stone-900 disabled:opacity-50">{duplicatingId === product.id ? <Loader2 size={16} className="animate-spin spinner-always" /> : <Copy size={16} />}</button><button type="button" onClick={() => handleOpenModal(product)} aria-label={`Modifier ${product.name}`} className="rounded-lg p-2.5 text-stone-500 hover:bg-stone-100 hover:text-stone-900"><Edit size={16} /></button><button type="button" onClick={() => handleDelete(product.id, product.name)} aria-label={`Supprimer ${product.name}`} className="rounded-lg p-2.5 text-stone-400 hover:bg-red-50 hover:text-red-600"><Trash2 size={16} /></button></div>}</div>
                </article>;
              })}
            </div>
          )}
          {hasMore && <div className="flex justify-center border-t border-stone-100 p-5"><button onClick={handleLoadMore} disabled={isLoadingMore} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-200 bg-white px-5 text-sm font-semibold text-stone-700 hover:border-[#d4d4d4] hover:text-[#2e3236] disabled:opacity-50">{isLoadingMore ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}{isLoadingMore ? 'Chargement...' : 'Voir plus de produits'}</button></div>}
        </section>
      </div>
      </>}
      {/* Product form page */}
      {isModalOpen && (
        <div className="mx-auto w-full max-w-[1200px] pb-6">
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_285px] lg:gap-6">
            <div className="min-w-0 overflow-hidden rounded-2xl border border-stone-200/80 bg-white shadow-[0_8px_28px_rgba(41,37,36,0.04)] sm:rounded-3xl">
              <nav aria-label="Étapes du formulaire produit" className="border-b border-stone-100 px-4 py-4 sm:px-7 sm:py-5">
                <div className="grid grid-cols-3 gap-1 sm:gap-3">
                  {[
                    {
                      s: 1,
                      label: digitalForm ? 'Nature' : 'Informations',
                      detail: digitalForm ? 'Ce que vous vendez' : 'Identité et médias',
                    },
                    {
                      s: 2,
                      label: digitalForm ? 'Fiche' : 'Vente',
                      detail: digitalForm ? 'Nom, photos, description' : 'Prix et fichier',
                    },
                    {
                      s: 3,
                      label: digitalForm ? 'Contenu' : 'Variantes',
                      detail: digitalForm ? digitalKindDetailLabel(formData.digitalKind) : 'Options du produit',
                    },
                  ].map((step) => {
                    const isActive = currentStep === step.s;
                    const isCompleted = currentStep > step.s;
                    return <button key={step.s} type="button" aria-current={isActive ? 'step' : undefined}
                      onClick={() => {
                        if (step.s < currentStep || (step.s === 2 && formData.name?.trim()) || (step.s === 3 && formData.name?.trim() && formData.price !== undefined)) {
                          setCurrentStep(step.s); setSubmitError(null);
                        }
                      }}
                      className={`flex min-w-0 flex-col items-center gap-1 rounded-xl p-1.5 text-center sm:flex-row sm:text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2e3236] sm:gap-3 sm:p-2 ${isActive ? 'bg-stone-100' : 'hover:bg-stone-50'}`}>
                      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold sm:h-9 sm:w-9 ${isActive ? 'bg-[#2e3236] text-white' : isCompleted ? 'bg-emerald-100 text-emerald-700' : 'bg-stone-100 text-stone-400'}`}>{isCompleted ? <Check size={15} /> : String(step.s).padStart(2, '0')}</span>
                      <span className="min-w-0"><span className={`block break-words text-[10px] leading-tight font-semibold sm:truncate sm:text-sm ${isActive ? 'text-stone-900' : 'text-stone-500'}`}>{step.label}</span><span className="hidden truncate text-[11px] text-stone-400 sm:block">{step.detail}</span></span>
                    </button>;
                  })}
                </div>
              </nav>
              <div className="p-4 sm:p-7 md:p-8">
                <div className="mb-4 border-b border-stone-100 pb-3 sm:mb-7 sm:pb-5">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#2e3236]">Étape {currentStep} sur {lastStep}</p>
                  <h2 className="mt-1.5 text-lg font-semibold tracking-tight text-stone-900 sm:text-xl">{currentStep === 1 ? (digitalForm ? 'Ce que vous vendez' : 'Présentez votre produit') : currentStep === 2 ? (digitalForm ? 'Présentez votre offre' : 'Définissez vos conditions de vente') : digitalForm ? digitalKindStepTitle(formData.digitalKind) : 'Personnalisez vos variantes'}</h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-stone-500">{currentStep === 1 ? (digitalForm ? 'Une seule décision : la nature. Tous les champs suivants en découlent.' : 'Les informations essentielles qui permettront de le reconnaître.') : currentStep === 2 ? (digitalForm ? 'Un nom, une photo, une description. Ce que l’acheteur voit avant de payer.' : 'Renseignez le prix, le stock et les options de vente.') : digitalForm ? digitalKindStepHint(formData.digitalKind) : 'Ajoutez des options si votre produit existe en plusieurs versions.'}</p>
                </div>
              {/* ============================================================ */}
              {/* STEP 1: IDENTITÉ & MÉDIAS                                    */}
              {/* ============================================================ */}
              {/*
                Étape 1 numérique : uniquement la nature. Rien d'autre à
                l'écran — les champs de livraison, de prix et de conditions
                n'existent pas encore, puisque la nature les décide.
              */}
              {digitalForm && currentStep === 1 && (
                <div className="space-y-4 animate-in slide-in-from-right-4 duration-300">
                  <DigitalKindPicker
                    value={digitalOfferValue}
                    onChange={handleDigitalOfferChange}
                  />
                </div>
              )}

              {/* Étape 2 numérique / étape 1 ailleurs : la fiche. */}
              {(digitalForm ? currentStep === 2 : currentStep === 1) && (
                <div className="space-y-6 animate-in slide-in-from-right-4 duration-300">
                  {/* Nom du produit */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="text-xs font-semibold text-gray-700 uppercase tracking-wider flex items-center gap-1.5">
                        <Package size={14} className="text-brand" />
                        Nom du Produit <span className="text-brand">*</span>
                      </label>
                      <span className="text-[10px] text-[#2e3236] font-semibold bg-[#f5f5f5] px-2 py-0.5 rounded-full">Requis</span>
                    </div>
                    <input
                      required
                      type="text"
                      value={formData.name}
                      onChange={e => {
                        setFormData({ ...formData, name: e.target.value });
                        if (submitError) setSubmitError(null);
                      }}
                      placeholder="Ex : T-shirt Oversize Bio, Burger Double Fromage, Robe d'été…"
                      className="w-full px-4 md:px-5 py-3 md:py-3.5 bg-stone-50/60 border border-stone-200 rounded-xl text-sm md:text-base font-semibold text-gray-900 focus:bg-white focus:ring-4 focus:ring-black/10 focus:border-brand transition-all outline-none placeholder:text-gray-400"
                    />
                  </div>

                  {/* Catégorie */}
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                      <Tag size={14} className="text-brand" />
                      Catégorie & Rayon
                    </label>
                    <select
                      value={formData.category}
                      onChange={e => {
                        const newSub = e.target.value;
                        setFormData({
                          ...formData,
                          category: newSub,
                          mainCategory: filteredCategoryMapping[newSub] || filteredMainCategories[0] || 'Divers'
                        });
                      }}
                      className="w-full px-4 md:px-5 py-3 md:py-3.5 bg-stone-50/60 border border-stone-200 rounded-xl text-sm font-semibold text-gray-900 focus:bg-white focus:ring-4 focus:ring-black/10 focus:border-brand transition-all outline-none cursor-pointer"
                    >
                      {filteredMainCategories.map(mainCat => {
                        const subCats = Object.keys(filteredCategoryMapping).filter(sub => filteredCategoryMapping[sub] === mainCat);
                        if (subCats.length === 0) return <option key={mainCat} value={mainCat}>{mainCat}</option>;
                        return (
                          <optgroup key={mainCat} label={mainCat}>
                            {subCats.map(sub => (
                              <option key={sub} value={sub}>{sub}</option>
                            ))}
                          </optgroup>
                        );
                      })}
                    </select>
                  </div>

                  {/* Description */}
                  <div>
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-stone-100 text-stone-600"><PencilLine size={16} /></span>
                        <span className="text-sm font-semibold text-gray-800">Description détaillée</span>
                      </div>
                      <span className="site-badge rounded-full bg-[#f5f5f5] text-[11px] font-semibold text-[#2e3236]">Recommandé pour la boutique</span>
                    </div>
                    {descriptionBlocks === null ? <>
                      <textarea
                        value={decodeDescription(formData.description || '').plain}
                        onChange={e => setFormData({ ...formData, description: e.target.value })}
                        placeholder="Décrivez votre produit : matière, caractéristiques, ingrédients, conseils d'utilisation…"
                        rows={3}
                        className="w-full px-4 md:px-5 py-3 bg-stone-50/60 border border-stone-200 rounded-xl text-sm text-gray-800 focus:bg-white focus:ring-4 focus:ring-black/10 focus:border-brand transition-all outline-none resize-none placeholder:text-gray-400 leading-relaxed"
                      />
                      <button type="button" className="mt-3 inline-flex items-center gap-2 rounded-xl bg-[#2e3236] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#454b52]" onClick={() => {
                        const legacy = parseDescription(formData.description || '');
                        setDescriptionBlocks(legacy.map(block => block.type === 'label' ? { type: 'paragraph', text: `${block.label} : ${block.value}` } : block.type === 'list' ? { type: 'list', items: block.items } : block));
                      }}><Sparkles size={16} />Créer une présentation avec images</button>
                    </> : <>
                      <DescriptionBlocksEditor value={descriptionBlocks} onChange={setDescriptionBlocks} />
                      <button type="button" onClick={() => setShowDescriptionPreview(v => !v)} className="mt-4 w-full rounded-xl border border-stone-200 bg-white px-4 py-3 text-sm font-semibold text-stone-700 transition hover:bg-stone-50 sm:w-auto">{showDescriptionPreview ? 'Masquer l’aperçu' : 'Voir l’aperçu'}</button>
                      {showDescriptionPreview && <div className="mt-4 rounded-2xl border bg-white p-4"><ProductDescription text={encodeDescription(descriptionBlocks)} productName={formData.name || 'Produit'} isFood={businessType === 'food'} preview /></div>}
                    </>}

                  </div>

                  {/* Photos du produit */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-gray-700 uppercase tracking-wider flex items-center gap-1.5">
                        <ImageIcon size={14} className="text-brand" />
                        Photos du Produit
                      </label>
                      <span className="text-[10px] font-semibold text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full">
                        {(formData.images || []).length} photo{(formData.images || []).length > 1 ? 's' : ''}
                      </span>
                    </div>
                    <div className="space-y-3 rounded-2xl border border-dashed border-stone-300 bg-stone-50/60 p-4">
                      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3">
                        {(formData.images || []).map((img, idx) => (
                          <div key={idx} className="relative group aspect-square rounded-xl overflow-hidden border-2 border-gray-200 bg-white shadow-xs">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={img} alt={`Image ${idx + 1} du produit`} className="w-full h-full object-cover" loading="lazy" decoding="async" />
                            <button
                              type="button"
                              onClick={() => {
                                const newImages = formData.images.filter((_, i) => i !== idx);
                                setFormData({ ...formData, images: newImages, image: newImages[0] || '' });
                              }}
                              className="absolute top-1 right-1 p-1 bg-red-600 text-white rounded-lg opacity-90 md:opacity-0 group-hover:opacity-100 hover:scale-110 transition-all shadow-md"
                              title="Supprimer la photo"
                            >
                              <Trash2 size={12} />
                            </button>
                            {idx === 0 && (
                              <div className="absolute bottom-0 left-0 right-0 bg-brand text-[10px] text-white font-semibold text-center py-0.5 tracking-wider uppercase">
                                Principale
                              </div>
                            )}
                          </div>
                        ))}
                        <label className="aspect-square flex flex-col items-center justify-center border-2 border-dashed border-stone-300 bg-stone-50 hover:bg-stone-100 rounded-xl transition-all cursor-pointer group hover:border-brand">
                          <div className="p-2 bg-white rounded-xl shadow-xs text-brand group-hover:scale-110 transition-transform">
                            <Plus size={18} strokeWidth={2.5} />
                          </div>
                          <span className="text-[10px] font-semibold text-[#2e3236] mt-1.5 uppercase tracking-tight">Ajouter</span>
<input
    type="file"
    multiple
    accept="image/*"
    className="hidden"
    onChange={async (e) => {
      const files = Array.from(e.target.files || []) as File[];
      let added = 0;
      const available = Math.max(0, 8 - formData.images.length);
      const exceedsLimit = files.length > available;
      for (const file of files.slice(0, available)) {
        try {
          // L'image part sur R2 et seule son URL rejoint le formulaire :
          // sinon le corps de l'action dépasse la limite d'une fonction
          // serverless et l'enregistrement échoue sans message utile.
          const imageUrl = await prepareProductImage(file);
          setFormData(prev => {
            const newImages = [...prev.images, imageUrl];
            return {
              ...prev,
              images: newImages,
              image: prev.image || newImages[0]
            };
          });
          added++;
        } catch (err) {
          console.error("Erreur lors de l'optimisation:", err);
        }
      }
      if (exceedsLimit) {
        setSubmitError("Vous ne pouvez pas ajouter plus de 8 images.");
      } else if (added > 0) {
        setSubmitError(null);
      }
      e.target.value = '';
    }}
  />
                        </label>
                      </div>
                      <p className="flex items-start gap-2 pt-1 text-xs leading-relaxed text-stone-500">
                        <Info size={12} className="text-brand shrink-0" />
                        {digitalForm
                          ? 'La première photo est l’image principale de l’offre.'
                          : 'La première photo est l’image principale. Vous pourrez aussi assigner des photos par variante à l’étape 3.'}
                      </p>
                    </div>
                  </div>

                  {/* Publication d'une offre numérique : brouillon ou en
                      ligne. Un brouillon n'apparaît pas sur la boutique, mais
                      se configure et se complète sans pression. */}
                  {digitalForm && (
                    <div className="flex items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-stone-50 p-4">
                      <div className="flex items-center gap-3">
                        <div className={`flex h-10 w-10 items-center justify-center rounded-xl text-white ${formData.isOnline !== false ? 'bg-brand shadow-md shadow-black/10' : 'bg-gray-400'}`}>
                          {formData.isOnline !== false ? <Globe size={20} /> : <FileText size={20} />}
                        </div>
                        <div>
                          <div className="text-sm font-semibold leading-tight text-gray-900">
                            {formData.isOnline !== false ? 'Publié sur la boutique' : 'Brouillon — invisible sur la boutique'}
                          </div>
                          <p className="mt-0.5 text-xs font-medium text-gray-500">
                            {formData.isOnline !== false
                              ? 'Les clients peuvent voir et acheter cette offre.'
                              : 'Vous gardez la main : rien n’est vendable tant que vous ne publiez pas.'}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setFormData({ ...formData, isOnline: formData.isOnline === false })}
                        className={`relative h-6 w-12 shrink-0 rounded-full shadow-inner transition-all duration-300 ${formData.isOnline !== false ? 'bg-brand' : 'bg-gray-300'}`}
                        aria-label="Basculer entre brouillon et publié"
                        aria-pressed={formData.isOnline !== false}
                      >
                        <div className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow-sm transition-all duration-300 ${formData.isOnline !== false ? 'left-7' : 'left-1'}`} />
                      </button>
                    </div>
                  )}

                  {/* Canal & Visibilité — sans objet pour un fichier : il se
                      vend uniquement en ligne. */}
                  {!digitalForm && (
                  <div className="flex items-center justify-between p-4 bg-stone-50 rounded-2xl border border-stone-200">
                    <div className="flex items-center gap-3">
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-white transition-colors ${formData.isOnline ? 'bg-brand shadow-md shadow-black/10' : 'bg-gray-400'}`}>
                        {formData.isOnline ? <Globe size={20} /> : <Monitor size={20} />}
                      </div>
                      <div>
                        <div className="text-sm font-semibold text-gray-900 leading-tight">
                          {formData.isOnline ? 'Publier sur la boutique en ligne' : 'Disponible uniquement en Caisse (POS)'}
                        </div>
                        <p className="text-xs text-gray-500 font-medium mt-0.5">
                          {formData.isOnline ? 'Visible publiquement par vos clients sur votre catalogue web' : 'Usage interne : encaissement sur place uniquement'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, isOnline: !formData.isOnline })}
                      className={`w-12 h-6 rounded-full transition-all duration-300 relative shadow-inner shrink-0 ${formData.isOnline ? 'bg-brand' : 'bg-gray-300'}`}
                      aria-label="Basculer la visibilité boutique"
                    >
                      <div className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-all duration-300 shadow-sm ${formData.isOnline ? 'left-7' : 'left-1'}`} />
                    </button>
                  </div>
                  )}
                </div>
              )}

              {/* ============================================================ */}
              {/* STEP 2 (3 en numérique) : PRIX, CONTENU LIVRÉ, CONDITIONS    */}
              {/* ============================================================ */}
              {currentStep === (digitalForm ? 3 : 2) && (
                <div className="space-y-6 animate-in slide-in-from-right-4 duration-300">
                  {/* Prix & Stock Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
                    <div className={businessType === 'digital' ? 'md:col-span-2' : undefined}>
                      <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                        <Tag size={14} className="text-brand" /> Prix de Vente <span className="text-brand">*</span>
                      </label>
                      <div className="relative">
                        <input
                          required
                          type="number"
                          value={formData.price ?? ''}
                          onChange={e => {
                            setFormData({ ...formData, price: e.target.value ? parseInt(e.target.value) || 0 : undefined });
                            if (submitError) setSubmitError(null);
                          }}
                          min={0}
                          placeholder="0"
                          className="w-full pl-4 md:pl-5 pr-14 py-3 md:py-3.5 bg-stone-50/60 border border-stone-200 rounded-xl text-base md:text-lg font-semibold text-brand focus:bg-white focus:ring-4 focus:ring-black/10 focus:border-brand transition-all outline-none"
                        />
                        <span className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 font-semibold text-xs md:text-sm">XOF</span>
                      </div>
                      {businessType === 'digital' ? (
                        <div className="mt-1 flex items-center justify-between gap-2">
                          <p className="text-[10px] font-medium text-gray-400">
                            {Number(formData.price) === 0
                              ? 'Offert : l’acheteur obtient le contenu sans rien payer.'
                              : 'Mettez 0 pour offrir ce contenu gratuitement.'}
                          </p>
                          <div className="flex shrink-0 items-center gap-1">
                            {/*
                              Prix libre : l'acheteur propose, au-dessus d'un
                              minimum (Gumroad, Lemon Squeezy). C'est un mode de
                              prix, pas un second bouton sur la boutique.
                            */}
                            {normalizeDigitalKind(formData.digitalKind) === 'file' && (
                              <button
                                type="button"
                                onClick={() =>
                                  setFormData({
                                    ...formData,
                                    digitalCta: formData.digitalCta === 'pay_want' ? 'buy' : 'pay_want',
                                  })
                                }
                                className={`rounded-lg border px-2 py-1 text-[10px] font-semibold transition ${formData.digitalCta === 'pay_want' ? 'border-brand bg-[#f5f5f5] text-brand' : 'border-stone-200 bg-white text-stone-600 hover:border-brand hover:text-brand'}`}
                              >
                                {formData.digitalCta === 'pay_want' ? 'Prix libre ✓' : 'Prix libre'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setFormData({ ...formData, price: Number(formData.price) === 0 ? undefined : 0 })}
                              className={`rounded-lg border px-2 py-1 text-[10px] font-semibold transition ${Number(formData.price) === 0 ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-stone-200 bg-white text-stone-600 hover:border-brand hover:text-brand'}`}
                            >
                              {Number(formData.price) === 0 ? 'Gratuit ✓' : 'Rendre gratuit'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="text-[10px] text-gray-400 mt-1 font-medium">Prix de base unitaire standard</p>
                      )}
                    </div>

                    {/* Un fichier ne se stocke pas : ni quantité, ni seuil d'alerte. */}
                    {businessType !== 'digital' && (
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                        <Package size={14} className="text-brand" /> Stock Initial Disponible
                      </label>
                      <input
                        type="number"
                        value={formData.stock ?? ''}
                        onChange={e => setFormData({ ...formData, stock: e.target.value ? parseInt(e.target.value) || 0 : undefined })}
                        placeholder="0"
                        className="w-full px-4 md:px-5 py-3 md:py-3.5 bg-stone-50/60 border border-stone-200 rounded-xl text-base md:text-lg font-semibold text-gray-800 focus:bg-white focus:ring-4 focus:ring-black/10 focus:border-brand transition-all outline-none"
                      />
                      <p className="text-xs text-gray-500 mt-1.5 font-medium">
                        {(formData.variants || []).length > 0
                          ? 'Des variantes existent : le stock total sera calculé depuis vos déclinaisons.'
                          : 'Quantité totale disponible en réserve ou rayon.'}
                      </p>
                    </div>
                    )}
                  </div>

                  {/* Code-barres & seuil de stock bas */}
                  {businessType !== 'digital' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                        <ScanLine size={14} className="text-brand" /> Code-barres
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        value={formData.barcode ?? ''}
                        onChange={e => setFormData({ ...formData, barcode: e.target.value })}
                        placeholder="Ex : 6001234567890"
                        className="w-full px-4 md:px-5 py-3 bg-stone-50/60 border border-stone-200 rounded-xl text-sm md:text-base font-semibold text-gray-800 focus:bg-white focus:ring-4 focus:ring-black/10 focus:border-brand transition-all outline-none"
                      />
                      <p className="text-[10px] text-gray-400 mt-1 font-medium">Scannez avec une douchette sur ce champ. Facultatif.</p>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                        <AlertCircle size={14} className="text-brand" /> Alerte stock bas
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={formData.lowStockThreshold ?? ''}
                        onChange={e => setFormData({ ...formData, lowStockThreshold: e.target.value === '' ? undefined : Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
                        placeholder="Défaut boutique"
                        className="w-full px-4 md:px-5 py-3 bg-stone-50/60 border border-stone-200 rounded-xl text-sm md:text-base font-semibold text-gray-800 focus:bg-white focus:ring-4 focus:ring-black/10 focus:border-brand transition-all outline-none"
                      />
                      <p className="text-[10px] text-gray-400 mt-1 font-medium">Sous ce nombre d’unités, le produit est signalé « stock bas ». Vide = seuil de la boutique.</p>
                    </div>
                  </div>
                  )}

                  {/* Unité de vente */}
                  {formData.businessType === 'shopping' && (
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                        <Tag size={14} className="text-brand" /> Unité de vente
                      </label>
                      <div className="space-y-3">
                        <select
                          value={['pièce', 'unité', 'paquet', 'carton', 'boîte', 'sac', 'bouteille', 'lot', 'douzaine', 'kg', 'g', 'tonne', 'L', 'ml', 'cl', 'm', 'cm', 'm²', 'nuitée', 'heure', 'jour', 'service', 'ticket'].includes(formData.unit || '') ? formData.unit : (formData.unit ? 'custom' : 'pièce')}
                          onChange={e => {
                            if (e.target.value === 'custom') {
                              setFormData({ ...formData, unit: '' });
                            } else {
                              setFormData({ ...formData, unit: e.target.value });
                            }
                          }}
                          className="w-full px-4 md:px-5 py-3 md:py-3.5 bg-stone-50/60 border border-stone-200 rounded-xl text-sm font-semibold focus:bg-white focus:ring-4 focus:ring-black/10 focus:border-brand transition-all outline-none cursor-pointer"
                        >
                          <optgroup label="Standard">
                            <option value="pièce">Pièce</option>
                            <option value="unité">Unité (u)</option>
                            <option value="douzaine">Douzaine</option>
                            <option value="paquet">Paquet</option>
                            <option value="carton">Carton</option>
                            <option value="boîte">Boîte / Box</option>
                            <option value="sac">Sac</option>
                            <option value="bouteille">Bouteille</option>
                            <option value="lot">Lot</option>
                          </optgroup>
                          <optgroup label="Poids & Mesures">
                            <option value="kg">Kilogramme (kg)</option>
                            <option value="g">Gramme (g)</option>
                            <option value="L">Litre (L)</option>
                            <option value="m">Mètre (m)</option>
                            <option value="m²">Mètre Carré (m²)</option>
                          </optgroup>
                          <optgroup label="Services & Événements">
                            <option value="service">Service / Forfait</option>
                            <option value="ticket">Ticket / Entrée</option>
                            <option value="heure">Heure</option>
                            <option value="jour">Jour</option>
                          </optgroup>
                          <option value="custom">Autre (Saisie libre)...</option>
                        </select>

                        {(!['pièce', 'unité', 'paquet', 'carton', 'boîte', 'sac', 'bouteille', 'lot', 'douzaine', 'kg', 'g', 'tonne', 'L', 'ml', 'cl', 'm', 'cm', 'm²', 'nuitée', 'heure', 'jour', 'service', 'ticket'].includes(formData.unit || '') || formData.unit === '') && (
                          <div className="animate-in slide-in-from-top-2 duration-300">
                            <input
                              type="text"
                              placeholder="Ex: Pack de 100, Fagot, Palette, Flacon..."
                              value={formData.unit}
                              onChange={e => setFormData({ ...formData, unit: e.target.value })}
                              className="w-full px-4 md:px-5 py-3 bg-white border-2 border-[#e5e5e5] rounded-2xl text-sm font-semibold focus:border-brand outline-none shadow-xs"
                            />
                            <p className="text-[10px] text-brand mt-1 font-semibold">Tapez l&apos;unité personnalisée de votre choix</p>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Liens livrés : le contenu d'un accès, d'une location ou
                      d'une précommande. Une alternative au fichier, pas un
                      supplément — le vendeur choisit son moyen de livraison. */}
                  {digitalForm && digitalLinksAllowed(formData.digitalKind) && (
                    <DigitalLinksEditor
                      links={digitalLinksDraft}
                      onChange={(next) => setFormData((previous) => ({ ...previous, digitalLinks: next }))}
                    />
                  )}

                  {/* Questions à l'acheteur : 0 à 3, posées avant le paiement,
                      et seulement quand la nature a quelque chose à préparer. */}
                  {digitalForm &&
                    digitalQuestionsAllowed(
                      formData.digitalKind,
                      !!formData.digitalReleaseAt,
                    ) && (
                    <DigitalQuestionsEditor
                      questions={digitalQuestionsDraft}
                      onChange={(next) =>
                        setFormData((previous) => ({ ...previous, digitalQuestions: next }))
                      }
                    />
                  )}

                  {/* Versions du contenu : libellé, prix, fichier propre. */}
                  {digitalForm && normalizeDigitalKind(formData.digitalKind) === 'file' && (
                    <DigitalVariantsEditor
                      variants={digitalVariantsDraft}
                      price={formData.price}
                      canUpload
                      uploadingId={variantUploadingId}
                      onChange={(next) =>
                        setFormData((previous) => ({
                          ...previous,
                          /* Le brouillon garde le prix en texte ; le serveur
                             le convertit au moment d'enregistrer. */
                          digitalVariants: next as unknown as NonNullable<
                            typeof previous.digitalVariants
                          >,
                        }))
                      }
                      onUpload={uploadVariantFile}
                    />
                  )}

                  {/* Fichier du produit digital — même carte que les photos.
                      Inutile pour un rendez-vous, une licence ou une
                      communauté : ces offres n'ont rien à télécharger. */}
                  {businessType === 'digital' &&
                    digitalKindDeliversFile(formData.digitalKind) && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold text-gray-700 uppercase tracking-wider flex items-center gap-1.5">
                          <Download size={14} className="text-brand" />
                          Fichier du produit
                        </label>
                        <span className="text-[10px] font-semibold text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full">
                          {pendingDigitalFile || digitalFileMeta ? '1 fichier' : 'Aucun fichier'}
                        </span>
                      </div>
                      <div className="space-y-3 rounded-2xl border border-dashed border-stone-300 bg-stone-50/60 p-4">
                        {(pendingDigitalFile || digitalFileMeta) && (
                          <div className="flex items-center gap-3 rounded-xl border border-stone-200 bg-white p-3">
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f5f5f5] text-brand">
                              <Download size={18} />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-semibold text-gray-900">
                                {pendingDigitalFile?.name || digitalFileMeta?.name}
                              </span>
                              <span className="block text-[11px] font-semibold text-gray-500">
                                {formatFileSize(pendingDigitalFile?.size ?? digitalFileMeta?.size)}
                                {' · '}
                                {digitalFileBusy
                                  ? 'téléversement en cours'
                                  : pendingDigitalFile
                                    ? 'à envoyer à l’enregistrement'
                                    : 'en ligne'}
                              </span>
                              {digitalFileBusy && (
                                <span className="mt-2 block">
                                  <span className="flex items-center justify-between gap-2 text-[11px] font-semibold text-stone-700">
                                    <span className="text-brand">{digitalUploadProgress === 0 ? 'Préparation de l’envoi…' : 'Téléversement'}</span>
                                    <span className="tabular-nums text-stone-600">{digitalUploadProgress}%</span>
                                  </span>
                                  <span
                                    role="progressbar"
                                    aria-valuemin={0}
                                    aria-valuemax={100}
                                    aria-valuenow={digitalUploadProgress}
                                    aria-label="Progression du téléversement du fichier"
                                    className="mt-1 block h-2 w-full overflow-hidden rounded-full bg-stone-200"
                                  >
                                    <span
                                      className={`block h-full rounded-full bg-gradient-to-r from-[#2e3236] to-brand transition-[width] duration-300 ease-out ${digitalUploadProgress === 0 ? 'animate-pulse' : ''}`}
                                      style={{ width: `${Math.max(digitalUploadProgress, 4)}%` }}
                                    />
                                  </span>
                                </span>
                              )}
                            </span>
                            <button
                              type="button"
                              disabled={digitalFileBusy}
                              onClick={async () => {
                                if (pendingDigitalFile) {
                                  setPendingDigitalFile(null);
                                  setDigitalUploadProgress(0);
                                  return;
                                }
                                if (!editingProduct?.id) return;
                                setDigitalFileBusy(true);
                                const cleared = await clearDigitalFileAction(editingProduct.id);
                                setDigitalFileBusy(false);
                                if (cleared.success) setDigitalFileMeta(null);
                                else setSubmitError(cleared.error || 'Suppression impossible.');
                              }}
                              className="p-1 rounded-lg bg-red-600 text-white hover:brightness-110 transition-all shadow-sm disabled:opacity-50"
                              title="Retirer le fichier"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        )}
                        <label className={`flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-stone-300 bg-stone-50 px-4 py-4 text-xs font-semibold text-[#2e3236] transition-all ${digitalFileBusy ? 'opacity-60' : 'cursor-pointer hover:border-brand hover:bg-stone-100'}`}>
                          <Upload size={15} />
                          {pendingDigitalFile || digitalFileMeta ? 'Remplacer le fichier' : 'Déposer le fichier'}
                          <input
                            type="file"
                            className="hidden"
                            disabled={digitalFileBusy}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (!file) return;
                              if (file.size > 200 * 1024 * 1024) {
                                setSubmitError('Fichier trop volumineux (200 Mo maximum).');
                                return;
                              }
                              setSubmitError(null);
                              setPendingDigitalFile(file);
                            }}
                          />
                        </label>
                        {pendingDigitalFile || digitalFileMeta ? (
                          <p className="flex items-start gap-2 pt-1 text-xs leading-relaxed text-stone-500">
                            <Info size={12} className="text-brand shrink-0" />
                            PDF, ZIP, vidéo, audio… 200 Mo maximum. Le fichier reste privé : l’acheteur ne peut le télécharger qu’après le paiement de sa commande.
                          </p>
                        ) : digitalLinksDraft.some((link) => link.url.trim() !== '') ? (
                          /* Des liens suffisent : le fichier devient facultatif. */
                          <p className="flex items-start gap-2 pt-1 text-xs leading-relaxed text-stone-500">
                            <Info size={12} className="text-brand shrink-0" />
                            Facultatif : vos liens sont déjà livrés. Ajoutez un fichier seulement si l’offre en comporte un.
                          </p>
                        ) : (
                          <p className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold leading-relaxed text-rose-700">
                            <AlertCircle size={13} className="mt-0.5 shrink-0" />
                            Aucun contenu livré : déposez un fichier ou ajoutez un lien, sinon l’acheteur paierait pour rien.
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {/*
                    Champs propres à la nature choisie en étape 1. Rien
                    d'autre : ni créneau pour un fichier, ni licence
                    d'utilisation pour un rendez-vous.
                  */}
                  {digitalForm && (
                    <DigitalKindDetails
                      value={digitalOfferValue}
                      price={formData.price ?? undefined}
                      plans={digitalPlansDraft}
                      availability={digitalAvailabilityDraft}
                      licenseStock={licenseStock}
                      productId={formPage?.product?.id}
                      keysBusy={licenseBusy}
                      onChange={handleDigitalOfferChange}
                      onPlansChange={setDigitalPlansDraft}
                      onAvailabilityChange={setDigitalAvailabilityDraft}
                      onGenerateKeys={async () => {
                        const id = formPage?.product?.id || editingProduct?.id;
                        if (!id) return;
                        setLicenseBusy(true);
                        const generated = await generateLicenseKeysAction(id, 10, {
                          kind: formData.digitalKind,
                          maxActivations: formData.digitalMaxActivations,
                        }).catch(() => null);
                        setLicenseBusy(false);
                        if (generated?.success) {
                          setLicenseStock(generated.available ?? null);
                          setShowSuccessToast(`${generated.created ?? 0} clés ajoutées au stock.`);
                          setTimeout(() => setShowSuccessToast(null), 3000);
                        } else if (generated?.error) {
                          setSubmitError(generated.error);
                        }
                      }}
                    />
                  )}

                  {/* Conditions vendues avec un fichier : licence, version,
                      quota. Un accès ou une location n'ont rien à encadrer. */}
                  {businessType === 'digital' &&
                    ['file', 'preorder'].includes(normalizeDigitalKind(formData.digitalKind)) && (
                    <div className="space-y-4 rounded-2xl border border-stone-200 bg-stone-50/60 p-4">
                      <div className="flex items-center gap-2">
                        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-stone-600 shadow-sm"><FileText size={16} /></span>
                        <div>
                          <p className="text-sm font-semibold text-gray-800">Conditions du fichier</p>
                          <p className="text-[11px] font-medium text-stone-500">Ce que l’acheteur reçoit exactement : usage, version, nombre de téléchargements.</p>
                        </div>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label htmlFor="digital-version" className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-gray-600">Version</label>
                          <input
                            id="digital-version"
                            type="text"
                            value={formData.digitalVersion || ''}
                            onChange={e => setFormData({ ...formData, digitalVersion: e.target.value })}
                            placeholder="Ex : 1.0, édition 2026"
                            maxLength={40}
                            className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-sm font-semibold text-gray-900 outline-none transition focus:border-brand focus:ring-4 focus:ring-black/10"
                          />
                        </div>
                        <div>
                          <label htmlFor="digital-max-downloads" className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-gray-600">Téléchargements autorisés</label>
                          <input
                            id="digital-max-downloads"
                            type="number"
                            min={0}
                            max={1000}
                            inputMode="numeric"
                            value={formData.digitalMaxDownloads ?? ''}
                            onChange={e => {
                              const raw = e.target.value;
                              setFormData({ ...formData, digitalMaxDownloads: raw === '' ? undefined : Number(raw) });
                            }}
                            placeholder="Illimité"
                            className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-sm font-semibold text-gray-900 outline-none transition focus:border-brand focus:ring-4 focus:ring-black/10"
                          />
                          <p className="mt-1 text-[11px] text-stone-500">Vide ou 0 = sans limite.</p>
                        </div>
                      </div>

                      <div>
                        <label htmlFor="digital-license" className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-gray-600">Licence d’utilisation</label>
                        <textarea
                          id="digital-license"
                          value={formData.digitalLicense || ''}
                          onChange={e => setFormData({ ...formData, digitalLicense: e.target.value })}
                          rows={2}
                          maxLength={400}
                          placeholder="Ex : usage personnel et professionnel, modification autorisée, revente interdite."
                          className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-sm font-medium text-gray-900 outline-none transition focus:border-brand focus:ring-4 focus:ring-black/10"
                        />
                        <p className="mt-1 text-[11px] text-stone-500">Affichée sur la fiche produit et rappelée à l’acheteur.</p>
                      </div>
                    </div>
                  )}

                  {/* Délai de livraison / préparation — masqué pour un
                      fichier : le téléchargement est immédiat après paiement. */}
                  {!digitalForm && (
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                      <Clock size={14} className="text-brand" /> Durée de Livraison / Préparation
                    </label>
                    <select
                      value={formData.deliveryTime}
                      onChange={e => setFormData({ ...formData, deliveryTime: e.target.value })}
                      className="w-full px-4 md:px-5 py-3 md:py-3.5 bg-stone-50/60 border border-stone-200 rounded-xl text-sm font-semibold focus:bg-white focus:ring-4 focus:ring-black/10 focus:border-brand transition-all outline-none cursor-pointer"
                    >
                      <option value="">Sélectionnez une durée indicative...</option>
                      <optgroup label="Restauration & Immédiat">
                        <option value="15 min">15 minutes</option>
                        <option value="30 min">30 minutes</option>
                        <option value="45 min">45 minutes</option>
                        <option value="1h">1 heure</option>
                      </optgroup>
                      <optgroup label="Livraison Express & Rapide">
                        <option value="24h">24 heures (1 jour)</option>
                        <option value="48h">48 heures (2 jours)</option>
                        <option value="72h">72 heures (3 jours)</option>
                      </optgroup>
                      <optgroup label="Livraison Standard & Sur-Mesure">
                        <option value="3-5 jours">3 à 5 jours</option>
                        <option value="1 semaine">1 semaine</option>
                        <option value="2 semaines">2 semaines</option>
                        <option value="Sur commande">Sur commande / Fabrication sur-mesure</option>
                      </optgroup>
                    </select>
                  </div>
                  )}

                  {/* Wholesale Section (Vente en gros) */}
                  {formData.businessType === 'shopping' && (
                    <div className="pt-4 border-t border-gray-100">
                      <div className="flex items-center justify-between p-4 bg-stone-50 rounded-2xl border border-stone-200 mb-3">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-xl bg-[#2e3236] text-white flex items-center justify-center font-semibold text-xs shadow-xs">
                            B2B
                          </div>
                          <div>
                            <h4 className="text-xs md:text-sm font-semibold text-gray-900 leading-tight">
                              Tarifs de Gros & Vente B2B
                            </h4>
                            <p className="text-[10px] md:text-xs text-gray-500 font-medium">
                              Remises automatiques par quantité pour vos clients grossistes
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const isCurrentlyEnabled = (formData.wholesaleTiers && formData.wholesaleTiers.length > 0) || formData.wholesalePrice !== undefined;
                            if (isCurrentlyEnabled) {
                              setFormData({
                                ...formData,
                                wholesalePrice: undefined,
                                wholesaleMinQty: undefined,
                                wholesaleTiers: []
                              });
                            } else {
                              const baseP = Number(formData.price) || 0;
                              const initialTier = {
                                minQty: 50,
                                price: baseP > 0 ? Math.round(baseP * 50 * 0.85) : 0,
                                unitPrice: baseP > 0 ? Math.round(baseP * 0.85) : 0
                              };
                              setFormData({
                                ...formData,
                                wholesalePrice: initialTier.price,
                                wholesaleMinQty: initialTier.minQty,
                                wholesaleTiers: [initialTier]
                              });
                            }
                          }}
                          className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${((formData.wholesaleTiers && formData.wholesaleTiers.length > 0) || formData.wholesalePrice !== undefined) ? 'bg-brand text-white shadow-xs' : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'}`}
                        >
                          {((formData.wholesaleTiers && formData.wholesaleTiers.length > 0) || formData.wholesalePrice !== undefined) ? 'Actif' : 'Activer'}
                        </button>
                      </div>

                      {(((formData.wholesaleTiers && formData.wholesaleTiers.length > 0) || formData.wholesalePrice !== undefined)) && (
                        <div className="space-y-3 animate-in slide-in-from-top-3 duration-300 p-3 bg-gray-50/60 rounded-2xl border border-gray-200/80">
                          <div className="flex items-center justify-between px-1">
                            <span className="text-[10px] font-semibold text-gray-700 uppercase tracking-wider">
                              Paliers de gros configurés ({(formData.wholesaleTiers || []).length})
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const tiers = [...(formData.wholesaleTiers || [])];
                                const baseP = Number(formData.price) || 0;
                                const lastMinQty = tiers.length > 0 ? tiers[tiers.length - 1].minQty : 50;
                                const nextQty = lastMinQty >= 50 ? lastMinQty + 50 : lastMinQty * 2;
                                const unitRatio = tiers.length > 0 ? 0.75 : 0.85;
                                const nextPrice = baseP > 0 ? Math.round(baseP * nextQty * unitRatio) : 0;
                                
                                tiers.push({ minQty: nextQty, price: nextPrice, unitPrice: nextQty > 0 ? Math.round(nextPrice / nextQty) : 0 });
                                const sorted = [...tiers].sort((a, b) => a.minQty - b.minQty);
                                setFormData({
                                  ...formData,
                                  wholesaleTiers: sorted,
                                  wholesaleMinQty: sorted[0]?.minQty,
                                  wholesalePrice: sorted[0]?.price
                                });
                              }}
                              className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-[#f5f5f5] text-brand border border-[#e5e5e5] text-[11px] font-semibold hover:bg-[#ededed] transition-all"
                            >
                              <Plus size={12} strokeWidth={3} /> Ajouter un palier
                            </button>
                          </div>

                          <div className="space-y-2">
                            {(formData.wholesaleTiers || []).map((tier, idx) => {
                              const baseUnitPrice = Number(formData.price) || 0;
                              const minQty = Math.max(1, Number(tier.minQty) || 1);
                              const tierPrice = Number(tier.price) || 0;
                              
                              const effectiveUnit = tierPrice >= baseUnitPrice && minQty > 1
                                ? Math.round(tierPrice / minQty)
                                : (tierPrice > 0 ? tierPrice : baseUnitPrice);
                              const normalTotal = baseUnitPrice * minQty;
                              const packageTotal = tierPrice >= baseUnitPrice && minQty > 1 ? tierPrice : tierPrice * minQty;
                              const savings = normalTotal > packageTotal ? normalTotal - packageTotal : 0;
                              const savingsPct = normalTotal > 0 && savings > 0 ? Math.round((savings / normalTotal) * 100) : 0;

                              return (
                                <div key={idx} className="bg-white border border-gray-200 rounded-xl p-3 space-y-2 shadow-xs">
                                  <div className="flex items-center gap-2 md:gap-3">
                                    <div className="w-6 h-6 rounded-lg bg-[#ededed] text-[#2e3236] font-semibold text-xs flex items-center justify-center shrink-0">
                                      #{idx + 1}
                                    </div>
                                    <div className="w-28 md:w-36 shrink-0">
                                      <label className="block text-[10px] font-semibold text-gray-500 uppercase mb-0.5">Dès (qté min)</label>
                                      <input
                                        type="number"
                                        min="2"
                                        value={tier.minQty}
                                        onChange={e => {
                                          const tiers = [...(formData.wholesaleTiers || [])];
                                          const newQty = parseInt(e.target.value) || 1;
                                          tiers[idx] = {
                                            ...tiers[idx],
                                            minQty: newQty,
                                            unitPrice: newQty > 0 ? Math.round((tiers[idx].price || 0) / newQty) : 0
                                          };
                                          setFormData({
                                            ...formData,
                                            wholesaleTiers: tiers,
                                            wholesaleMinQty: tiers[0]?.minQty,
                                            wholesalePrice: tiers[0]?.price
                                          });
                                        }}
                                        className="w-full px-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-xs md:text-sm font-semibold text-gray-800 focus:bg-white outline-none"
                                        placeholder="50"
                                      />
                                    </div>

                                    <div className="flex-1 min-w-0">
                                      <label className="block text-[10px] font-semibold text-gray-500 uppercase mb-0.5">Prix total du lot (XOF)</label>
                                      <div className="relative">
                                        <input
                                          type="number"
                                          min="0"
                                          value={tier.price}
                                          onChange={e => {
                                            const tiers = [...(formData.wholesaleTiers || [])];
                                            const newPrice = parseInt(e.target.value) || 0;
                                            const q = Math.max(1, tiers[idx].minQty || 1);
                                            tiers[idx] = {
                                              ...tiers[idx],
                                              price: newPrice,
                                              unitPrice: q > 0 ? Math.round(newPrice / q) : 0
                                            };
                                            setFormData({
                                              ...formData,
                                              wholesaleTiers: tiers,
                                              wholesaleMinQty: tiers[0]?.minQty,
                                              wholesalePrice: tiers[0]?.price
                                            });
                                          }}
                                          className="w-full pl-2.5 pr-8 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-xs md:text-sm font-semibold text-brand focus:bg-white outline-none"
                                          placeholder="100000"
                                        />
                                        <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-gray-400">XOF</span>
                                      </div>
                                    </div>

                                    <button
                                      type="button"
                                      onClick={() => {
                                        const tiers = (formData.wholesaleTiers || []).filter((_, i) => i !== idx);
                                        setFormData({
                                          ...formData,
                                          wholesaleTiers: tiers,
                                          wholesaleMinQty: tiers[0]?.minQty,
                                          wholesalePrice: tiers[0]?.price
                                        });
                                      }}
                                      className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all self-end"
                                      title="Supprimer ce palier"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  </div>

                                  <div className="flex flex-wrap items-center justify-between text-[10px] font-semibold px-1 pt-1.5 border-t border-gray-100 text-gray-500">
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-gray-400">Soit :</span>
                                      <span className="text-gray-900 font-semibold">{formatCurrency(effectiveUnit)} / unité</span>
                                    </div>
                                    {savings > 0 && (
                                      <div className="flex items-center gap-1 text-emerald-600 font-semibold">
                                        <span>Économie : −{formatCurrency(savings)}</span>
                                        <span className="px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-700 text-[10px]">−{savingsPct}%</span>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* ============================================================ */}
              {/* STEP 3: VARIANTES & DÉCLINAISONS                             */}
              {/* ============================================================ */}
              {currentStep === 3 && !digitalForm && (
                <div className="space-y-6 animate-in slide-in-from-right-4 duration-300">
                  {/* Bannière d'introduction */}
                  <div className="flex items-start gap-3 p-4 bg-stone-50 rounded-2xl border border-stone-200">
                    <div className="w-9 h-9 rounded-xl bg-brand text-white flex items-center justify-center shrink-0 shadow-xs mt-0.5">
                      <Sparkles size={18} />
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold text-gray-900 leading-tight">
                        Options & Déclinaisons du Produit
                      </h4>
                      <p className="text-xs text-gray-600 font-normal mt-0.5 leading-relaxed">
                        Ajoutez des options (ex : <span className="font-semibold text-gray-900">Taille</span>, <span className="font-semibold text-gray-900">Couleur</span>, <span className="font-semibold text-gray-900">Format</span>) pour générer automatiquement vos variantes avec leur propre prix, stock et photo.
                      </p>
                    </div>
                  </div>

                  {/* Éditeur de Variantes — ouvert à tous les verticaux :
                      en restauration on peut décliner par format ou portion,
                      le réglage des cuissons/suppléments restant lui aussi
                      exprimé en options de produit. */}
                    <div className="rounded-2xl border-2 border-gray-200 bg-white p-4 md:p-6 shadow-xs">
                      <VariantMatrixEditor
                        stockless={stockless}
                        options={(formData.options || []) as ProductOptionDef[]}
                        variants={(formData.variants || []) as ProductVariantDef[]}
                        basePrice={Number(formData.price) || 0}
                        images={formData.images || []}
                        onChange={(options, variants, notice) => {
                          setFormData((prev) => ({ ...prev, options, variants }));
                          if (notice) setVariantNotice(notice);
                        }}
                      />
                    </div>

                </div>
              )}
            </div>

            {/* Sticky Navigation Footer */}
            <div className="flex flex-col gap-3 border-t border-stone-100 bg-stone-50/60 px-4 py-4 sm:px-7 sm:py-5">
              {currentStep === lastStep && previewCard}
              {submitError && (
                <div role="alert" className="flex w-full items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm font-semibold text-rose-700">
                  <AlertCircle size={14} className="shrink-0 mt-0.5" />
                  <span className="min-w-0 break-words">{submitError}</span>
                  <button
                    type="button"
                    onClick={() => setSubmitError(null)}
                    className="ml-auto p-0.5 text-rose-400 hover:text-rose-700 shrink-0"
                    aria-label="Fermer"
                  >
                    <X size={12} />
                  </button>
                </div>
              )}

              <div className="flex w-full items-center justify-between gap-3">
                <Button
                  type="button"
                  disabled={currentStep === 1 || isSubmitting}
                  onClick={() => {
                    setCurrentStep(prev => Math.max(1, prev - 1));
                    setSubmitError(null);
                  }}
                  variant="ghost"
                  size="md"
                  className="text-gray-500 hover:text-gray-900 font-semibold text-xs md:text-sm"
                  icon={<ChevronLeft size={16} className="md:size-5" />}
                >
                  Précédent
                </Button>

                <div className="flex gap-2 md:gap-3">
                  {currentStep < lastStep ? (
                    <Button
                      type="button"
                      onClick={() => {
                        if (currentStep === 1) {
                          /* Numérique : la nature est déjà choisie (défaut =
                             fichier). Rien à valider, on avance. */
                          if (!digitalForm && (!formData.name || !formData.name.trim())) {
                            setSubmitError('Veuillez renseigner le nom du produit avant de continuer.');
                            return;
                          }
                        } else if (currentStep === 2 && digitalForm) {
                          /* Étape « Fiche » : le nom est la seule chose qui
                             bloque, la photo et la description restent libres. */
                          if (!formData.name || !formData.name.trim()) {
                            setSubmitError('Donnez un nom à votre offre avant de continuer.');
                            return;
                          }
                        } else if (currentStep === 2) {
                          const priceValue = Number(formData.price);
                          /*
                           * Un fichier peut être offert : 0 est accepté pour la
                           * boutique numérique, jamais ailleurs.
                           */
                          const priceValid = digitalForm
                            ? Number.isFinite(priceValue) && priceValue >= 0
                            : Number.isFinite(priceValue) && priceValue > 0;
                          if (formData.price === undefined || formData.price === null || !priceValid) {
                            setSubmitError(
                              digitalForm
                                ? 'Renseignez un prix en FCFA (mettez 0 pour offrir le fichier).'
                                : 'Veuillez renseigner un prix de vente supérieur à zéro.',
                            );
                            return;
                          }
                        }
                        setSubmitError(null);
                        setCurrentStep(prev => prev + 1);
                      }}
                      variant="primary"
                      size="md"
                      className="min-h-11 px-5 text-sm font-semibold"
                      icon={<ChevronRight size={14} className="md:size-[18px]" />}
                      iconPosition="right"
                    >
                      Continuer
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      onClick={handleSubmit}
                      loading={isSubmitting}
                      loadingText="Enregistrement..."
                      variant="primary"
                      size="md"
                      className="font-semibold text-xs md:text-sm shadow-md shadow-black/10"
                    >
                      Enregistrer le produit
                    </Button>
                  )}
                </div>
              </div>
            </div>
            </div>
            <aside className="hidden space-y-4 lg:sticky lg:top-0 lg:block lg:max-h-[calc(100dvh-8rem)] lg:overflow-y-auto" aria-label="Résumé du produit">
              <div className="overflow-hidden rounded-2xl border border-stone-200/80 bg-white p-5 shadow-[0_8px_28px_rgba(41,37,36,0.04)]">
                <div className="flex items-center justify-between"><h2 className="text-sm font-semibold text-stone-900">Votre fiche</h2><span className="site-badge rounded-full bg-stone-100 text-[11px] font-semibold text-stone-500">Aperçu</span></div>
                <div className="mt-4 flex aspect-[4/3] items-center justify-center overflow-hidden rounded-xl bg-stone-50">
                  {formData.images?.[0] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={formData.images[0]} alt="Aperçu de la photo principale" className="h-full w-full object-cover" />
                  ) : <div className="text-center text-stone-300"><Package size={28} className="mx-auto" /><span className="mt-2 block text-xs font-medium text-stone-400">Photo du produit</span></div>}
                </div>
                <p className="mt-4 break-words text-sm font-semibold text-stone-900">{formData.name?.trim() || 'Nom du produit'}</p>
                <p className="mt-1 text-xs text-stone-500">{formData.category || 'Catégorie à choisir'}</p>
                <p className="mt-3 text-base font-semibold text-[#2e3236]">{formData.price === undefined ? 'Prix à renseigner' : Number(formData.price) === 0 ? 'Gratuit' : formatCurrency(formData.price)}</p>
                <div className="mt-4 space-y-2 border-t border-stone-100 pt-4 text-xs text-stone-500">
                  <div className="flex justify-between gap-2"><span>Visibilité</span><span className="font-semibold text-stone-700">{stockless ? 'Boutique en ligne' : formData.isOnline ? 'Boutique et caisse' : 'Caisse uniquement'}</span></div>
                  {/* Un fichier n'a pas de quantité : la ligne disparaît. */}
                  {!stockless && <div className="flex justify-between gap-2"><span>Stock</span><span className="font-semibold text-stone-700">{(formData.variants || []).length ? 'Selon les variantes' : formData.stock ?? 'Non renseigné'}</span></div>}
                </div>
              </div>
              <div className="rounded-2xl border border-stone-200 bg-stone-50 p-4"><div className="flex items-center gap-2 text-sm font-semibold text-stone-800"><Sparkles size={16} className="text-[#2e3236]" /> Un conseil</div><p className="mt-2 text-xs leading-relaxed text-stone-600">Une description précise et de belles photos aident vos clients à mieux découvrir votre produit.</p></div>
            </aside>
          </div>
        </div>
      )}
      {/* Barre de progression du téléversement — visible même quand la carte du
          fichier est sortie de l'écran au moment de l'enregistrement. */}
      {digitalFileBusy && pendingDigitalFile && (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[260] flex justify-center px-3 sm:bottom-6">
          <div className="pointer-events-auto w-full max-w-sm rounded-2xl border border-stone-200 bg-white/95 p-4 shadow-[0_18px_45px_rgba(41,37,36,0.18)] backdrop-blur">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#f5f5f5] text-brand">
                <Upload size={16} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-stone-900">{pendingDigitalFile.name}</p>
                <p className="mt-0.5 text-[11px] font-semibold text-stone-500">
                  {digitalUploadProgress === 0
                    ? 'Préparation de l’envoi…'
                    : `${formatFileSize(Math.round((pendingDigitalFile.size * digitalUploadProgress) / 100))} sur ${formatFileSize(pendingDigitalFile.size)}`}
                </p>
              </div>
              <span className="shrink-0 text-sm font-semibold tabular-nums text-brand">{digitalUploadProgress}%</span>
            </div>
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={digitalUploadProgress}
              aria-label="Progression du téléversement du fichier"
              className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-stone-200"
            >
              <div
                className={`h-full rounded-full bg-gradient-to-r from-[#2e3236] to-brand transition-[width] duration-300 ease-out ${digitalUploadProgress === 0 ? 'animate-pulse' : ''}`}
                style={{ width: `${Math.max(digitalUploadProgress, 3)}%` }}
              />
            </div>
            <p className="mt-2 text-[11px] font-semibold text-stone-500">Ne fermez pas cette page pendant l’envoi.</p>
          </div>
        </div>
      )}
      {/* Custom Product Limit Modal */}
      {showLimitModal && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 md:p-6 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-300">
          <div className="bg-white rounded-[32px] w-full max-w-md overflow-hidden shadow-2xl animate-in zoom-in-95 slide-in-from-bottom-8 duration-500 ring-1 ring-black/5">
            <div className="p-8 md:p-10 flex flex-col items-center text-center">
              <div className="w-20 h-20 bg-[#f5f5f5] rounded-3xl flex items-center justify-center text-brand mb-6 shadow-sm border border-[#e5e5e5] rotate-3">
                <Award size={40} className="-rotate-3" />
              </div>

              <h3 className="text-xl md:text-2xl font-semibold text-slate-900 mb-2 leading-tight">
                Limite de produits atteinte !
              </h3>

              <p className="text-sm md:text-base text-slate-500 font-normal leading-relaxed mb-8">
                Vous avez atteint la limite de <span className="text-brand font-semibold">{(subscription && getSubscriptionPlan(subscription.tier)?.features.maxProducts) || 6} produits</span> pour votre abonnement actuel.
                <br className="hidden md:block" />
                Passez à la formule <span className="font-semibold text-slate-900 underline underline-offset-4 decoration-brand/30">Pro</span> pour continuer à développer votre inventaire.
              </p>

              <div className="flex flex-col w-full gap-3">
                <button
                  onClick={() => {
                    // Navigate to subscription page
                    const subLink = document.querySelector('[data-view-id="subscription"]');
                    if (subLink) (subLink as HTMLElement).click();
                    else window.location.href = '/dashboard?view=subscription';
                    setShowLimitModal(false);
                  }}
                  className="w-full py-4 bg-brand text-white rounded-2xl font-semibold text-sm md:text-base hover:bg-brand-hover transition-all shadow-xl shadow-black/10 active:scale-95 flex items-center justify-center gap-2"
                >
                  Découvrir les Tarifs <ChevronRight size={18} />
                </button>
                <button
                  onClick={() => setShowLimitModal(false)}
                  className="w-full py-3 text-slate-400 font-semibold text-sm hover:text-slate-600 transition-colors"
                >
                  Plus tard
                </button>
              </div>
            </div>

            {/* Minimal Background Decoration */}
            <div className="absolute top-0 right-0 -translate-y-1/2 translate-x-1/2 w-48 h-48 bg-[#f5f5f5] rounded-full blur-3xl opacity-50 -z-10" />
            <div className="absolute bottom-0 left-0 translate-y-1/2 -translate-x-1/2 w-48 h-48 bg-purple-50 rounded-full blur-3xl opacity-50 -z-10" />
          </div>
        </div>
      )}

      {/* Export Modal — montée à l'ouverture seulement (voir commentaire des imports) */}
      {isExportModalOpen && <ExportProductsModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        currentStoreId={currentStoreId || ''}
        storeName={storeName}
        businessType={businessType}
        selectedProductsCount={selectedIds.size}
        selectedProductIds={Array.from(selectedIds)}
        totalProductsCount={totalProductsCount || localProducts.length}
        localProducts={localProducts}
      />}

      {/* Images Export Modal */}
      {isImagesModalOpen && <ExportProductImagesModal
        isOpen={isImagesModalOpen}
        onClose={() => setIsImagesModalOpen(false)}
        storeId={currentStoreId || ''}
        storeName={storeName}
        selectedProductIds={Array.from(selectedIds)}
        selectedProductsCount={selectedIds.size}
        totalProductsCount={totalProductsCount || localProducts.length}
      />}

      {/* Import Modal */}
      {isImportModalOpen && <ImportProductsModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        targetStoreId={currentStoreId || ''}
        targetStoreName={storeName}
        businessType={businessType}
        onImportSuccess={handleImportSuccess}
      />}

      {/* Inter-Store Transfer Modal */}
      {isTransferModalOpen && <TransferProductsModal
        isOpen={isTransferModalOpen}
        onClose={() => setIsTransferModalOpen(false)}
        sourceStoreId={currentStoreId || ''}
        sourceStoreName={storeName}
        businessType={businessType}
        selectedProductIds={Array.from(selectedIds)}
        selectedProductsCount={selectedIds.size}
        totalProductsCount={totalProductsCount || localProducts.length}
        localProducts={localProducts}
        onTransferSuccess={handleTransferSuccess}
      />}

      {/* Bulk Edit Modal — prix, stock, catégorie, unité et canal */}
      {isBulkEditModalOpen && <BulkEditProductsModal
        isOpen={isBulkEditModalOpen}
        onClose={() => setIsBulkEditModalOpen(false)}
        storeId={currentStoreId || ''}
        businessType={businessType}
        selectedProductIds={Array.from(selectedIds)}
        selectedProducts={localProducts.filter((product) => selectedIds.has(product.id))}
        mainCategories={filteredMainCategories}
        categoryMapping={filteredCategoryMapping}
        onSuccess={handleBulkEditSuccess}
      />}

      {/* Delete Product Confirmation Modal */}
      <ConfirmationModal
        isOpen={deleteConfirmation.isOpen}
        onClose={() => setDeleteConfirmation(prev => ({ ...prev, isOpen: false }))}
        onConfirm={deleteConfirmation.onConfirm}
        title={deleteConfirmation.title}
        message={deleteConfirmation.message}
        confirmText="Supprimer définitivement"
        type="danger"
        isLoading={isSubmitting}
      />
    </div>
  );
};

export default InventoryView;
