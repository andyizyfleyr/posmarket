"use client";
import { storeProfileFields } from '@/lib/store-profile';
import { fetchMarketplaceData } from '@/app/actions/marketplace';
import { loadOwnedDigitalAction } from '@/app/actions/digital';
import {
  isClientRootSegment,
  isReservedRootSegment,
  storeUrl,
} from '@/lib/store-url';
import { SOCIAL_NETWORKS, normalizeSocialUrl } from '@/lib/social-links';
import React, {
  useState,
  useMemo,
  useEffect,
  useCallback,
  useRef,
} from "react";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { normalizeSearchTerm } from "@/utils/search";
import dynamic from "next/dynamic";

// Chargé uniquement au moment du paiement (pay-first) : le SDK FeexPay et sa
// feuille de style injectée ne pèsent pas sur la page d'accueil.
const FeexPayWidget = dynamic(() => import("@/components/payments/FeexPayWidget"), {
  ssr: false,
});
import Image from "next/image";
import { ProductSkeleton } from "@/components/Skeleton";
import { ShoppingCart, Search, Store, ChevronLeft, Star, X, CheckCircle2, User, Zap, ArrowRight, Loader2, ChevronRight, ShoppingBasketIcon, AlertCircle, RotateCcw, Mail, MailCheck, AlertTriangle, Download, CreditCard } from "lucide-react";
import {
  StoreData,
  Product,
  NotificationType,
  Review,
  Coupon,
  ToastNotification,
} from "@/types";
import { generateProductSlug } from "@/utils/slug";
import { MAIN_CATEGORIES, DIGITAL_MAIN_CATEGORIES, verticalOfProduct } from "@/constants";
import { buildHomeSections } from "@/lib/home-sections";
import { DEFAULT_HOMEPAGE_LAYOUT, type HomepageLayout } from "@/lib/homepage-layout";
import { HomeHeader } from "@/components/home/HomeHeader";
import { MarketplaceHome, buildMenuSections } from "@/components/home/MarketplaceHome";
import { HomeHero, type HeroSlide } from "@/components/home/HomeHero";
import { AllStoresPage } from "@/components/home/AllStoresPage";
import { ProductListPage } from "@/components/home/ProductListPage";
import type { HomeProduct, SearchScope } from "@/components/home/home-ui";
import { formatCurrency, formatNumber, formatPhoneNumber, formatPriceLabel, isValidPhoneNumber, formatPhoneSN, isValidPhoneSN, playSuccessSound, maskName, isDigitalProduct } from "@/utils";
import { detectCountryAction } from "@/app/actions/geo";
import {
  loadDigitalOfferOptionsAction,
  type DigitalOfferOptions,
} from '@/app/actions/digital';
import {
  DIGITAL_KINDS,
  digitalDeliveryPending,
  digitalSheetCopy,
  accessHeadline,
  ctaLabel,
  durationLabel,
  normalizeDigitalKind,
} from '@/lib/digital-cta';
import {
  canEmbedSaspayCheckoutAction,
  fetchStorePaymentMethodsAction,
  refreshStorePaymentAction,
} from "@/app/actions/storePayments";
import { type StoreCheckoutPaymentView } from "@/components/storefront/StorePaymentPanel";
import { unsettledStorePayments } from "@/lib/store-payment-status";
import { quoteCartTotalsAction, quoteCheckoutAction } from "@/app/actions/checkout";
import {
  fetchCartDeliveryOptionsAction,
  type PublicStoreDeliveryOption,
} from "@/app/actions/delivery";
import { useKkiapay } from "@/hooks/useKkiapay";
import { useFedapay } from "@/hooks/useFedapay";
import type { FeexPayWidgetAttempt } from "@/components/payments/FeexPayWidget";
import { widgetErrorReason } from "@/lib/widget-errors";
import { COUNTRIES, parsePhoneNumber } from "@/constants/countries";
import { getTierUnitPrice } from "@/utils/wholesale";
import { PRODUCT_BLUR_DATA_URL } from "../components/ProductImage";
import { needsNoOptimization } from "@/lib/imageOptimizer";
import { PartnerStoreCard } from "@/components/PartnerStoreCard";
import { readLocalCache, writeLocalCache } from "@/lib/localCache";
import { ProductTile } from "@/components/storefront/ProductTile";
import { ProductRail } from "@/components/storefront/ProductRail";
import { trackOnceForSession, VIEWED_PRODUCTS_KEY, VIEWED_STORES_KEY } from "@/lib/view-tracking";
import StoreProfileHeader from "@/components/store/StoreProfileHeader";
import StorePromoStrip from "@/components/storefront/StorePromoStrip";
import { StoreAppearanceProvider } from "@/components/store/StoreAppearanceContext";
import { normalizeAppearance } from "@/lib/storeAppearance";
import Toast from "../components/Toast";
import Button from "../components/Button";
import { BottomSheet } from "../components/BottomSheet";
const MarketplaceFooter = dynamic(
  () => import("@/components/MarketplaceFooter").then((m) => m.MarketplaceFooter),
  { ssr: true },
);
import type { BuyerAddress } from "@/components/buyer/accountTypes";
import {
  Routes,
  Route,
  useNavigate,
  useParams,
  Link,
  useLocation,
  useMatch,
} from "@/components/RouterPolyfill";
import {
  incrementProductViews,
  incrementStoreViews,
} from "@/supabase-api";
import {
  fetchProductReviews,
} from "@/hooks/useSupabaseData";
import { useCoupons, useStoreReviews, useProductReviews } from "@/hooks/useMarketplaceData";
import { supabase } from "@/supabase";
const BuyerView = dynamic(
  () => import("./BuyerView").then((m) => m.BuyerView),
  { ssr: true },
);
const CartCheckoutView = dynamic(
  () => import("./storefront/CartCheckoutView").then((m) => m.CartCheckoutView),
  { ssr: true },
);
const ProductDetailsView = dynamic(
  () => import("./storefront/ProductDetailsView").then((m) => m.ProductDetailsView),
  { ssr: true },
);
const BulkOrderModal = dynamic(
  () => import("@/components/storefront/BulkOrderModal").then((m) => m.BulkOrderModal),
  { ssr: false },
);
import { fetchBuyerAddressesAction } from "@/app/actions/marketplace";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { useKeyboardOffset } from "@/hooks/useKeyboardOffset";
import { digitalDownloadPath } from '@/lib/digital-link';

export interface StorefrontProduct extends Product {
  storeId: string;
  storeName: string;
  storeSlug?: string;
  /** Weighted relevance score from server search (ts_rank + pg_trgm similarity) */
  rankScore?: number;
}


/** Clé de mémorisation de la feuille « Voir tout » ouverte (par onglet). */
const SHEET_STATE_KEY = "storefront_sheet_v1";
/** Durée pendant laquelle une feuille s'ouvre à nouveau après un rechargement subi. */
const SHEET_RESTORE_WINDOW_MS = 20_000;
/** Sécurité : un loader de navigation ne doit jamais rester bloqué plus longtemps. */
const NAV_LOADER_MAX_MS = 8_000;
/** Identifiants déjà comptés (vues) pour la session en cours. */

/**
 * Cache du catalogue (localStorage) : versionné et périmé au bout de 12 h.
 * Il ne sert que de secours instantané quand les données serveur n'arrivent
 * pas (réseau lent, hors-ligne) — il ne doit donc jamais être trop vieux.
 */
const MARKETPLACE_CACHE_KEY = "marketplace_data_cache";
const MARKETPLACE_CACHE_VERSION = 4;
const MARKETPLACE_CACHE_MAX_AGE_MS = 12 * 60 * 60 * 1000;

export type CheckoutStoreOrderDraft = {
  items: Array<{
    product: StorefrontProduct;
    quantity: number;
    price?: number;
    variantId?: string | null;
    selectedOptions?: Record<string, string> | null;
    /** Offre numérique choisie (durée, créneau, montant libre). */
    digital?: {
      planId?: string | null;
      slotAt?: string | null;
      amount?: number;
      durationDays?: number;
      /** Location : date de début choisie par l'acheteur. */
      rentalStartAt?: string;
      /** Réponses aux questions du vendeur. */
      answers?: Array<{ label: string; answer: string }>;
      /** Version choisie parmi les variantes de contenu. */
      variantId?: string | null;
    } | null;
  }>;
  subtotal: number;
  discountAmount?: number;
  promoCode?: string | null;
  shippingCost?: number;
  paymentMethod?: string;
  /** Livraison ou retrait pour cette boutique (le serveur décide du prix). */
  fulfillment?: "PICKUP" | "DELIVERY";
  total: number;
};

/** Moyen de paiement activé par une boutique, renvoyé par le serveur. */
export type CheckoutPaymentMethodOption = {
  provider: string;
  label: string;
  isOnline: boolean;
  config: {
    instructions?: string;
    ussdCode?: string;
    publicKey?: string;
    env?: "live";
  };
};

export type CheckoutCustomerDraft = {
  name?: string;
  email?: string;
  phone?: string;
  address?: string;
  city?: string;
  zip?: string;
};

const getOptimizedImageUrl = (url: string, isSlow: boolean) => {
  if (!url || !url.includes("unsplash.com")) return url;
  const size = isSlow ? "150" : "400";
  const quality = isSlow ? "50" : "80";
  return url.replace(/w=\d+/, `w=${size}`).replace(/q=\d+/, `q=${quality}`);
};

interface CartItem {
  product: StorefrontProduct;
  quantity: number;
  variantId?: string;
  selectedOptions?: Record<string, string>;
  /** Offre numérique choisie (durée, créneau, montant libre). */
  digital?: {
    planId?: string | null;
    slotAt?: string | null;
    amount?: number;
    durationDays?: number;
    /** Location : date de début choisie par l'acheteur. */
    rentalStartAt?: string;
    /** Réponses aux questions du vendeur. */
    answers?: Array<{ label: string; answer: string }>;
    /** Version choisie parmi les variantes de contenu. */
    variantId?: string | null;
  } | null;
}

/**
 * Clé d'idempotence : une tentative de commande = au plus une commande créée.
 * Un rejeu (double appui, réponse perdue) renvoie la même commande.
 */
/** Adresse e-mail proposée d'un achat de fichier à l'autre. */
const DIGITAL_BUY_EMAIL_KEY = "posmarket_digital_email";

const newIdempotencyKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `chk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

// Compare deux ensembles d'options sans tenir compte de l'ordre des clés
// (JSON.stringify dépend de l'ordre d'insertion -> fausses non-correspondances)
const sameSelectedOptions = (
  a?: Record<string, string> | null,
  b?: Record<string, string> | null,
): boolean => {
  if (!a || !b) return !a && !b;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((k) => a[k] === b[k]);
};

// Recherches récentes (max 6, dédupliquées)
const RECENT_SEARCHES_KEY = "storefront_recent_searches";
const loadRecentSearches = (): string[] => {
  try {
    const parsed = JSON.parse(
      localStorage.getItem(RECENT_SEARCHES_KEY) || "[]",
    ) as unknown;
    return Array.isArray(parsed) ? (parsed as string[]) : [];
  } catch {
    return [];
  }
};
const saveRecentSearch = (term: string): string[] => {
  const t = term.trim();
  if (t.length < 2) return loadRecentSearches();
  const list = [
    t,
    ...loadRecentSearches().filter((s) => s.toLowerCase() !== t.toLowerCase()),
  ].slice(0, 6);
  localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(list));
  return list;
};

interface StorefrontViewProps {
  stores: StoreData[];
  /** Mise en page de l'accueil choisie par l'admin (défauts = tout visible). */
  homepageLayout?: HomepageLayout;
  initialCategory?: string;
  initialStoreId?: string;
  /**
   * Slug de la boutique lu dans l'URL racine (`/mbc-dekoungbe`). La page
   * serveur le fournit : le chemin ne contient plus de préfixe `/store/`
   * permettant de le déduire côté client.
   */
  initialStoreSlug?: string;
  /**
   * Apparence publiée de la boutique ciblée, lue par le serveur sur sa fiche
   * (fraîche : purgée à chaque publication). Prioritaire sur l'apparence du
   * catalogue, qui peut avoir une heure de retard.
   */
  initialAppearance?: unknown;
  onMarketplaceCheckout: (
    ordersData: Record<string, CheckoutStoreOrderDraft>,
    customerData: CheckoutCustomerDraft,
    /** Clé d'idempotence : évite qu'un rejeu ne duplique la commande. */
    idempotencyKey?: string,
    /**
     * Flux « paiement avant commande » : justificatifs confirmés par le
     * fournisseur pour chaque boutique réglée en ligne. Quand ces preuves sont
     * fournies, le serveur crée les commandes directement en PAID.
     */
    prepaidProofs?: Array<{ storeId: string; provider: string; reference: string }>,
  ) => Promise<{
    success: boolean;
    error?: string | undefined;
    /** Références des commandes créées, renvoyées par l'action serveur. */
    orderId?: string;
    orderIds?: string[];
    /** Paiements par boutique (en ligne, COD). */
    payments?: StoreCheckoutPaymentView[];
    /**
     * Montants et lignes canoniques calculés par le serveur. Ils font foi pour
     * l'écran de succès et le message WhatsApp (prix, coupon, livraison).
     */
    orders?: Array<{
      id: string;
      storeId: string;
      storeName: string;
      subtotal: number;
      discount: number;
      shipping: number;
      total: number;
      paymentMethod: string;
      status: string;
      items: Array<{
        id: string;
        productId: string | null;
        name: string;
        image: string | null;
        quantity: number;
        unitPrice: number;
        total: number;
        variantId: string | null;
        variantLabel: string | null;
        variantOptionValues: Record<string, string>;
      }>;
    }>;
    /** Fichiers achetés, avec leur jeton de téléchargement (produits digitaux). */
    downloads?: Array<{
      token: string;
      orderId: string;
      storeId: string;
      fileName: string | null;
      productName: string;
    }>;
  }>;
  onNotifyCartInterest: (
    storeId: string,
    productName: string,
  ) => Promise<{ success: boolean; error?: string | undefined }>;
  onNotifyPostCheckout: (
    ordersData: Record<string, CheckoutStoreOrderDraft>,
  ) => Promise<{ success: boolean; error?: string | undefined }>;
  notify: (message: string, type: NotificationType, title?: string) => void;
}


function categoryToSlug(cat: string): string {
  return encodeURIComponent(cat);
}




export const StorefrontView: React.FC<StorefrontViewProps> = ({
  stores,
  homepageLayout = DEFAULT_HOMEPAGE_LAYOUT,
  initialCategory,
  initialStoreId,
  initialStoreSlug,
  initialAppearance,
  onMarketplaceCheckout,
  onNotifyCartInterest,
  onNotifyPostCheckout,
  notify,
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { isOnline, isSlow } = useNetworkStatus();

  // 🏛️ Notification State
  const [toastNotifications, setToastNotifications] = useState<
    ToastNotification[]
  >([]);

  const localNotify = useCallback(
    (message: string, type: NotificationType = "info", title?: string) => {
      const id = Math.random().toString(36).substr(2, 9);
      setToastNotifications((prev) => [...prev, { id, message, type, title }]);
    },
    [],
  );

  const removeToast = useCallback((id: string) => {
    setToastNotifications((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const [searchTerm, setSearchTerm] = useState("");
  /** Portée réellement transmise au moteur (produit / fournisseur / unité). */
  const [searchScope, setSearchScope] = useState<SearchScope>("produit");
  /**
   * Nombre de résultats demandés au serveur. Incrémenté par « Charger plus de
   * résultats » : la recherche n'est plus plafonnée silencieusement à 30.
   */
  const [searchLimit, setSearchLimit] = useState(30);
  /**
   * Recherche interne à une boutique. Séparée du terme global : taper dans la
   * boutique ne doit ni lancer la recherche du marché, ni laisser un terme
   * fantôme en revenant à l'accueil.
   */
  const [storeSearchTerm, setStoreSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>(initialCategory || "all");
  const prefetchedProducts = useRef<Set<string>>(new Set());

  // ⚡ Helpers defined early for use in effects

  const [cart, setCart] = useState<CartItem[]>([]);
  /**
   * Dernière valeur connue du panier. Un effet de sauvegarde en attente peut
   * être nettoyé (navigation, démontage) alors que sa fermeture porte encore
   * l'ancienne valeur : on écrit toujours la valeur courante, jamais une copie
   * périmée qui écraserait un panier plus récent.
   */
  const cartRef = useRef(cart);
  cartRef.current = cart;

  /**
   * Panier mono-boutique : toute tentative d'ajout d'un article d'une autre
   * boutique est interceptée et confirmée (garder son panier, ou le vider
   * pour adopter la nouvelle boutique).
   */
  const [pendingStoreSwitch, setPendingStoreSwitch] = useState<{
    currentStore: string;
    targetStore: string;
    apply: () => void;
  } | null>(null);

  const gateStoreSwitch = useCallback(
    (
      targetStoreId: string | undefined,
      targetStoreName: string | undefined,
      apply: () => void,
    ) => {
      const other = targetStoreId
        ? cartRef.current.find(
            (i) => i.product.storeId && i.product.storeId !== targetStoreId,
          )
        : undefined;
      if (other) {
        setPendingStoreSwitch({
          currentStore: other.product.storeName || "une autre boutique",
          targetStore: targetStoreName || "cette boutique",
          apply: () => {
            setCart([]);
            apply();
          },
        });
        return;
      }
      apply();
    },
    [],
  );

  /**
   * Ajouts de panier demandés depuis une autre vue (espace client, bouton
   * « Recommander »). L'événement porte les lignes prêtes à être fusionnées :
   * le panier en mémoire reste la source de vérité, sinon la sauvegarde
   * différée écraserait les lignes ajoutées depuis l'espace client.
   */
  React.useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ items?: CartItem[] }>).detail;
      const incoming = detail?.items;
      if (!Array.isArray(incoming) || incoming.length === 0) return;
      setCart((prev) => {
        let next = prev;
        for (const line of incoming) {
          const existing = next.find(
            (item) =>
              item.product.id === line.product.id &&
              item.product.storeId === line.product.storeId &&
              (item.variantId === line.variantId ||
                (!item.variantId && !line.variantId)) &&
              sameSelectedOptions(item.selectedOptions, line.selectedOptions),
          );
          next = existing
            ? next.map((item) =>
                item === existing
                  ? { ...item, quantity: item.quantity + (line.quantity || 1) }
                  : item,
              )
            : [...next, line];
        }
        return next;
      });
    };
    window.addEventListener('posmarket:cart-add', handler);
    return () => window.removeEventListener('posmarket:cart-add', handler);
  }, []);

  const [customerInfo, setCustomerInfo] = useState({
    name: "",
    phone: "",
    address: "",
    city: "",
    zip: "",
    // Repères utiles au livreur : quartier et point de repère. Facultatifs,
    // mais ce sont eux qui font gagner dix minutes sur le terrain.
    district: "",
    landmark: "",
  });
  /*
   * Livraison : un choix **par boutique**, car une boutique peut livrer et
   * l'autre non (ou ne pas desservir la même ville). Les frais ne sont jamais
   * calculés ici : le serveur renvoie les montants, l'écran les affiche.
   */
  const [storeFulfillment, setStoreFulfillment] = useState<
    Record<string, "PICKUP" | "DELIVERY">
  >({});
  const [storeDeliveryOptions, setStoreDeliveryOptions] = useState<
    Record<string, PublicStoreDeliveryOption>
  >({});
  const [deliveryFees, setDeliveryFees] = useState<Record<string, number>>({});
  const [promoApplied, setPromoApplied] = useState<Coupon | null>(null);
  // Le sélecteur de verticale n'est pas exposé dans l'UI marketplace :
  // la valeur reste sur "all" et le code de filtrage est conservé pour le jour où
  // le sélecteur est réintroduit (une seule source de vérité, pas de useState fantôme).
  const selectedVertical: "all" | "shopping" | "food" | "digital" = "all";
  const [isMounted, setIsMounted] = useState(false);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [countryGate, setCountryGate] = useState<{
    allowed: boolean;
    countryCode: string | null;
    countryName: string | null;
  }>({ allowed: true, countryCode: null, countryName: null });
  const [ftsResults, setFtsResults] = useState<StorefrontProduct[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  // Vrai dès la frappe (debounce inclus) jusqu'à la réponse serveur : sert à
  // afficher des squelettes au lieu d'un écran vide ou d'un faux « aucun résultat ».
  const [isSearchPending, setIsSearchPending] = useState(false);
  const [cachedStores, setCachedStores] = useState<StoreData[]>([]);
  /**
   * Liste relue côté client quand la boutique demandée manque dans les données
   * reçues du serveur (liste en retard après une activation, par exemple).
   */
  const [refreshedStores, setRefreshedStores] = useState<StoreData[]>([]);
  const storeRefreshRef = useRef(false);
  const [productSwipeIdx, setProductSwipeIdx] = useState(0);

  // 0. Détection du pays par IP (garde UX) — le pays non desservi ne peut pas commander.
  useEffect(() => {
    let mounted = true;
    detectCountryAction()
      .then((res) => {
        if (!mounted) return;
        setCountryGate({
          allowed: res.allowed,
          countryCode: res.countryCode,
          countryName: res.countryName,
        });
      })
      .catch(() => {
        if (mounted) setCountryGate({ allowed: true, countryCode: null, countryName: null });
      });
    return () => {
      mounted = false;
    };
  }, []);

  // 0. URL Change Listener - Only re-render on navigation popstate
  useEffect(() => {
    const handlePopstate = () => {
      // Sync selectedCategory with URL on back/forward (pushState pages).
      // Le setState suffit à déclencher le rendu, pas de compteurArtificial.
      const c = new URLSearchParams(window.location.search).get("cat");
      setSelectedCategory(c && c !== "all" ? c : "all");
    };
    window.addEventListener('popstate', handlePopstate);
    return () => window.removeEventListener('popstate', handlePopstate);
  }, []);

  // 0. URL Params Detection
  const storeMatch = useMatch("/store/:storeParam");
  const productMatch = useMatch("/product/:productId");
  const isCartView = location.pathname.includes("/cart");
  const isFeedView = location.pathname.includes("/feed");
  const isAccountViewUrl = location.pathname.startsWith("/mon-compte");
  // Adresse racine (`/mbc-dekoungbe`) : le slug vient de la page serveur.
  // Ancienne adresse (`/store/mbc-dekoungbe`) : il vient du chemin.
  const selectedStoreParam =
    storeMatch?.params.storeParam || initialStoreSlug || null;
  /** Page boutique, quelle que soit son adresse (racine ou ancienne `/store/`). */
  const isStoreRoutePath =
    Boolean(selectedStoreParam) || location.pathname.startsWith("/store/");
  const { "*": splatParam } = useParams();
  const splat = Array.isArray(splatParam) ? splatParam[0] : splatParam;
  const isProductDetailPath = splat?.startsWith("product/");
  const rawUrlProductId = (() => {
    const fromMatch = productMatch?.params.productId;
    const fromSplat = isProductDetailPath ? splat?.replace("product/", "") : null;
    const candidate = fromMatch || fromSplat;
    if (candidate && typeof candidate === "string" && candidate.length > 0 && candidate.length < 200) {
      return candidate;
    }
    return null;
  })();

  // ⚡ Derive active data from props or cache
  const activeStores = useMemo(() => {
    if (refreshedStores.length > 0) return refreshedStores;
    return stores && stores.length > 0 ? stores : cachedStores;
  }, [stores, cachedStores, refreshedStores]);

  // Resolve store ID from param using ALL available stores (props + cache) for instant filtering
  // Also use initialStoreId passed from server for instant SSR filtering
  const selectedStoreId = useMemo(() => {
    // First priority: initialStoreId from server (available immediately in SSR)
    if (initialStoreId) return initialStoreId;
    // Second priority: resolve from URL param using available store data
    if (!selectedStoreParam) return null;
    const wanted = selectedStoreParam.trim().toLowerCase();
    const store = activeStores.find(
      (s) =>
        s.id === selectedStoreParam ||
        s.slug === selectedStoreParam ||
        (typeof s.slug === "string" && s.slug.trim().toLowerCase() === wanted),
    );
    if (store) return store.id;
    return null;
  }, [initialStoreId, selectedStoreParam, activeStores]);

  const selectedStore = useMemo(() => {
    return activeStores.find((s) => s.id === selectedStoreId) || null;
  }, [selectedStoreId, activeStores]);

  /**
   * Apparence de la boutique courante : couleur d'accent, gabarit d'en-tête,
   * ratio des cartes, blocs de contenu. Normalisée une seule fois — un objet
   * enregistré par une version antérieure reste toujours affichable.
   */
  const storeAppearance = useMemo(() => {
    // La fiche serveur de la boutique ciblée fait foi : elle est purgée à
    // chaque publication, alors que la même apparence arrive aussi dans le
    // catalogue, servi depuis un cache d'une heure. Sans cette priorité, une
    // couleur fraîchement publiée n'apparaissait qu'au bout d'un moment.
    const fromServer =
      initialAppearance !== undefined && initialAppearance !== null &&
      (!selectedStore || selectedStore.id === initialStoreId)
        ? initialAppearance
        : null;
    return normalizeAppearance(fromServer ?? selectedStore?.appearance);
  }, [initialAppearance, initialStoreId, selectedStore?.id, selectedStore?.appearance]);

  /**
   * Accent de la boutique.
   *
   * Les onglets Produits / Avis portent la couleur du vendeur : le filet prend
   * la teinte exacte (`--color-brand`), le libellé prend sa déclinaison lisible
   * (`--store-accent-text`, calculée par `appearanceStyle`). Un accent clair
   * reste donc utilisable : l'aplat garde la couleur choisie, le texte est
   * assombri juste ce qu'il faut pour rester lisible sur le fond de la vitrine.
   */

  /**
   * Barre de panier collante de la vitrine (téléphone).
   *
   * Le panier est mono-boutique : la barre n'apparaît que s'il contient des
   * articles et si le vendeur l'a laissée activée. Sur ordinateur, l'accès au
   * panier est déjà dans l'en-tête.
   */
  const storeStickyCart = storeAppearance.layout.stickyCartBar;


  /**
   * Le serveur a résolu la boutique (`initialStoreId`) mais la liste reçue ne
   * la contient pas encore : une seule relecture du catalogue, puis on s'arrête.
   * Sans cela, une liste en retard affichait « Boutique introuvable » alors que
   * la page venait d'être rendue par le serveur pour cette boutique.
   */
  useEffect(() => {
    if (!initialStoreId || storeRefreshRef.current) return;
    if (activeStores.length === 0) return; // premier chargement en cours
    if (activeStores.some((s) => s.id === initialStoreId)) return;
    storeRefreshRef.current = true;
    fetchMarketplaceData()
      .then((fresh) => {
        if (Array.isArray(fresh) && fresh.length > 0) setRefreshedStores(fresh);
      })
      .catch((error) => {
        console.error('[Boutique] nouvelle lecture du catalogue en échec', error);
      });
  }, [initialStoreId, activeStores]);

  // Autocomplete suggestions (fast, lightweight — fires at 150ms)
  const [suggestions, setSuggestions] = useState<Array<{ id: string; name: string; category: string; storeName: string }>>([]);
  const suggestionsRef = useRef<{ abort: () => void } | null>(null);

  useEffect(() => {
    const normalized = searchTerm.trim().replace(/\s+/g, ' ');
    if (!normalized || normalized.length < 2) {
      setSuggestions([]);
      return;
    }
    const t = setTimeout(async () => {
      if (suggestionsRef.current) suggestionsRef.current.abort();
      let aborted = false;
      suggestionsRef.current = { abort: () => { aborted = true; } };
      try {
        const { searchSuggestionsAction } = await import('@/app/actions/marketplace');
        const res = await searchSuggestionsAction(normalized);
        if (!aborted && res.success) {
          setSuggestions(res.suggestions);
        }
      } catch {}
    }, 150);
    return () => {
      clearTimeout(t);
      if (suggestionsRef.current) suggestionsRef.current.abort();
    };
  }, [searchTerm]);

  // 🔍 DEBOUNCED SERVER SEARCH (pg_trgm + FTS + weighted ts_rank ranking)
  const ftsRequestRef = useRef<{ term: string; abort: () => void } | null>(null);

  useEffect(() => {
    // Normalize: trim + collapse whitespace (ignore case/space differences)
    const normalized = searchTerm.trim().replace(/\s+/g, ' ');

    if (!normalized || normalized.length < 2) {
      setFtsResults([]);
      setIsSearching(false);
      setIsSearchPending(false);
      return;
    }

    // La recherche est « en cours » dès la frappe : on affiche des squelettes
    // au lieu de laisser l'écran vide (ou d'afficher un faux « aucun résultat »)
    // pendant le debounce + l'aller-retour serveur.
    setIsSearchPending(true);
    setFtsResults([]);

    // Le cache du catalogue n'est plus vidé ici : les résultats de recherche
    // viennent exclusivement de `ftsResults` (voir `filteredProducts`), donc
    // aucun produit périmé ne peut s'y glisser. Vider le cache à chaque frappe
    // obligeait l'accueil à tout re-télécharger au retour.

    const delayDebounceFn = setTimeout(async () => {
      if (ftsRequestRef.current) {
        ftsRequestRef.current.abort();
      }

      let aborted = false;
      const abort = () => { aborted = true; };
      ftsRequestRef.current = { term: normalized, abort };
      setIsSearching(true);

      try {
        const { searchProductsAction } = await import('@/app/actions/marketplace');
        // Pass normalized term — server action also normalizes, double-safe
        const res = await searchProductsAction(normalized, searchLimit, searchScope);

        if (aborted) return;

        if (res.success && res.products) {
          setFtsResults(res.products);
        } else {
          setFtsResults([]);
        }
      } catch (err) {
        if (!aborted) {
          console.error('[Search] Server error:', err);
          setFtsResults([]);
        }
      } finally {
        if (!aborted) {
          setIsSearching(false);
          setIsSearchPending(false);
        }
      }
    }, 150);

    return () => {
      clearTimeout(delayDebounceFn);
      if (ftsRequestRef.current) {
        ftsRequestRef.current.abort();
      }
    };
  }, [searchLimit, searchScope, searchTerm]);


  // ⚡ Performance: Loading state for Skeletons

  // 1. Load cache ASYNC on mount (non-blocking)
  React.useEffect(() => {
    setIsMounted(true);

    // Defer localStorage reads to next tick (non-blocking)
    const timer = setTimeout(() => {
      // Catalogue : cache versionné, périmé au bout de 12 h (et purgé s'il est
      // d'une ancienne version ou corrompu).
      try {
        const cached = readLocalCache<{ stores?: StoreData[] }>(
          MARKETPLACE_CACHE_KEY,
          MARKETPLACE_CACHE_VERSION,
          MARKETPLACE_CACHE_MAX_AGE_MS,
          (data) =>
            !!data && Array.isArray((data as { stores?: unknown }).stores),
        );
        if (cached?.stores && cached.stores.length > 0) {
          setCachedStores(cached.stores);
          setIsInitialLoading(false);
        }
      } catch {}

      try {
        const savedCart = localStorage.getItem("storefront_cart");
        if (savedCart) {
          const { data, timestamp } = JSON.parse(savedCart);
          if (Date.now() - timestamp < 24 * 60 * 60 * 1000 && data?.length > 0) {
            /*
             * Un fichier ne s'achète pas par le panier : les lignes numériques
             * enregistrées par une version précédente sont écartées.
             */
            const physicalOnly = (data as CartItem[]).filter(
              (item) => !isDigitalProduct(item?.product),
            );
            if (physicalOnly.length > 0) setCart(physicalOnly);
          }
        }
      } catch {}

      try {
        const savedCustomer = localStorage.getItem("storefront_customer");
        if (savedCustomer) {
          const { data, timestamp } = JSON.parse(savedCustomer);
          if (Date.now() - timestamp < 24 * 60 * 60 * 1000 && data?.name) {
            setCustomerInfo(data);
          }
        }
      } catch {}

      try {
        const savedPromo = localStorage.getItem("storefront_promo");
        if (savedPromo) {
          const { data, timestamp } = JSON.parse(savedPromo);
          if (Date.now() - timestamp < 24 * 60 * 60 * 1000 && data) {
            setPromoApplied(data);
          }
        }
      } catch {}
    }, 0);

    return () => clearTimeout(timer);
  }, []);

  // Handle initial loading finish when props arrive
  useEffect(() => {
    if (stores && stores.length > 0) {
      setIsInitialLoading(false);
    }
  }, [stores]);

  // Safety timeout - only active if we have NO cache AND no stores
  useEffect(() => {
    if (cachedStores.length > 0 || (stores && stores.length > 0)) return;
    const timer = setTimeout(() => {
      setIsInitialLoading(false);
    }, 3000);
    return () => clearTimeout(timer);
  }, [cachedStores.length, stores]);

  const allProducts = useMemo(() => {
    const products: StorefrontProduct[] = [];
    activeStores.forEach((store) => {
      if (store.products) {
        store.products.forEach((product) => {
          // Only include products that are marked as online
          if (product.isOnline !== false) {
            products.push({
              ...product,
              image: getOptimizedImageUrl(product.image, isSlow),
              images: product.images?.map((img: string) =>
                getOptimizedImageUrl(img, isSlow),
              ),
              storeId: store.id || "",
              storeName: store.settings?.name || store.name || "Boutique",
              storeSlug: store.slug || undefined,
            });
          }
        });
      }
    });
    return products;
  }, [activeStores, isSlow]);

  /*
   * Fichiers déjà payés par ce visiteur.
   *
   * Un acheteur invité n'a pas de compte, mais il lui reste l'appareil qui a
   * payé (ou, à défaut, le réseau). Le serveur seul en décide : le navigateur
   * n'envoie que des identifiants de produits, jamais une preuve d'achat.
   * La fiche produit remplace alors « Acheter » par « Télécharger ».
   */
  const digitalProductIdsKey = useMemo(
    () =>
      Array.from(new Set(allProducts.filter((product) => isDigitalProduct(product)).map((product) => product.id)))
        .sort()
        .join(","),
    [allProducts],
  );
  const [ownedDigital, setOwnedDigital] = useState<Record<string, string>>({});

  useEffect(() => {
    const ids = digitalProductIdsKey ? digitalProductIdsKey.split(",") : [];
    if (ids.length === 0) return;
    let alive = true;
    loadOwnedDigitalAction(ids)
      .then((result) => {
        if (alive && result?.success && result.owned) setOwnedDigital(result.owned);
      })
      .catch(() => {
        // Sans rapprochement, la fiche propose simplement l'achat.
      });
    return () => {
      alive = false;
    };
  }, [digitalProductIdsKey]);

  // 2. Update Data Cache when fresh props arrive (Data Cache)
  React.useEffect(() => {
    if (!isMounted) return;
    // On ne mémorise que des données serveur réellement présentes : écrire un
    // tableau vide écraserait un cache valide (et le lecteur l'ignorerait).
    if (!stores || stores.length === 0) return;

    writeLocalCache(MARKETPLACE_CACHE_KEY, MARKETPLACE_CACHE_VERSION, {
      stores,
    });
  }, [stores, isMounted]);

  // 3. Save cart to localStorage when it changes (throttled, only after mounting)
  React.useEffect(() => {
    if (!isMounted) return;

    const persist = () => {
      try {
        localStorage.setItem(
          "storefront_cart",
          JSON.stringify({
            data: cartRef.current,
            timestamp: Date.now(),
          }),
        );
      } catch (e) {
        console.warn("Could not save cart to localStorage (Quota exceeded?)", e);
      }
    };

    if (cartSaveTimeoutRef.current) clearTimeout(cartSaveTimeoutRef.current);
    cartSaveTimeoutRef.current = setTimeout(() => {
      cartSaveTimeoutRef.current = null;
      persist();
    }, 500);

    // Une écriture différée ne doit jamais être perdue : si l'onglet part en
    // arrière-plan ou est fermé pendant les 500 ms, on écrit tout de suite.
    const flushIfHidden = () => {
      if (document.visibilityState !== "hidden") return;
      if (cartSaveTimeoutRef.current) {
        clearTimeout(cartSaveTimeoutRef.current);
        cartSaveTimeoutRef.current = null;
      }
      persist();
    };
    document.addEventListener("visibilitychange", flushIfHidden);
    window.addEventListener("pagehide", flushIfHidden);

    return () => {
      document.removeEventListener("visibilitychange", flushIfHidden);
      window.removeEventListener("pagehide", flushIfHidden);
      // Écriture encore en attente au démontage (changement de page juste
      // après un ajout au panier) : on l'écrit au lieu de la perdre.
      if (cartSaveTimeoutRef.current) {
        clearTimeout(cartSaveTimeoutRef.current);
        cartSaveTimeoutRef.current = null;
        persist();
      }
    };
  }, [cart, isMounted]);

  const kkiapay = useKkiapay();
  const fedapay = useFedapay();
  const [feexpayAttempt, setFeexpayAttempt] = useState<FeexPayWidgetAttempt | null>(null);

  const [checkoutStage, setCheckoutStage] = useState<
    "cart" | "shipping" | "payment" | "success" | "blocked"
  >("cart");

  const [isNavigating, setIsNavigating] = useState(false);
  const [isCheckoutSubmitting, setIsCheckoutSubmitting] = useState(false);
  /**
   * Clé d'idempotence de la tentative en cours.
   *
   * Générée à l'entrée dans le tunnel et réutilisée pour tous les essais de
   * la même commande : si le premier envoi a abouti mais que la réponse a été
   * perdue, le rejeu renvoie les mêmes commandes au lieu d'en créer de
   * nouvelles. Une nouvelle clé est tirée après chaque commande réussie.
   */
  const [checkoutIdempotencyKey, setCheckoutIdempotencyKey] = useState(
    () =>
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `chk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
  );
  const [isCheckoutTransitioning, setIsCheckoutTransitioning] = useState(false);
  const [isCartButtonLoading, setIsCartButtonLoading] = useState(false);
  const [isWhatsAppLoading, setIsWhatsAppLoading] = useState(false);
  const [navigationKey, setNavigationKey] = useState(0);
  const navStartTimeRef = useRef<number>(0);
  const navTargetPathRef = useRef<string>('');
  const navCompletedRef = useRef<boolean>(false);
  const stageTargetRef = useRef<string | null>(null);
  const cartSaveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 🚀 Navigation Directe
  const safeNavigate = useCallback(
    (path: string, options?: { action?: () => void }) => {
      const targetPathname = path.split('?')[0];
      
      // Si déjà sur la page, ne rien faire
      if (location.pathname === targetPathname || location.pathname === path) {
        return;
      }

      // Afficher le loader
      navCompletedRef.current = false;
      navTargetPathRef.current = targetPathname;
      navStartTimeRef.current = performance.now();
      if (process.env.NODE_ENV !== 'production') console.log(`[Navigation] Started → "${path}"`);
      setNavigationKey(prev => prev + 1);
      setIsNavigating(true);

      // Lancer l'action optionnelle
      if (options?.action) options.action();

      // Naviguer
      navigate(path);
    },
    [navigate, location.pathname],
  );

  // ⬅️ Retour fiable : mémorise la page précédente (survit au reload via
  // sessionStorage) pour y revenir immédiatement, sans overlay, au lieu
  // d'aller n'importe où ou de quitter l'app.
  const PREV_PAGE_KEY = "posmarket_prev_page";
  const CURRENT_PAGE_KEY = "posmarket_current_page";

  useEffect(() => {
    const key = `${location.pathname}${location.search}`;
    try {
      const currentKey = sessionStorage.getItem(CURRENT_PAGE_KEY);
      if (currentKey !== key) {
        sessionStorage.setItem(PREV_PAGE_KEY, currentKey || "");
        sessionStorage.setItem(CURRENT_PAGE_KEY, key);
      }
    } catch {}
  }, [location.pathname, location.search]);

  /**
   * Adresse de retour utilisable, ou `null` si elle ne mène nulle part de sûr.
   *
   * Trois cas écartés : une valeur vide ou externe, la page courante
   * elle-même (retour sans effet), et l'ancienne adresse `/store/{slug}` —
   * elle fonctionne encore (308) mais on préfère naviguer directement vers
   * l'adresse canonique `/{slug}`, pour ne pas dépendre d'une redirection
   * serveur supplémentaire au moment du retour.
   */
  const resolvePreviousLocation = useCallback(
    (raw: string | null, currentKey: string): string | null => {
      const value = (raw || "").trim();
      if (!value.startsWith("/") || value.startsWith("//")) return null;
      if (value === currentKey) return null;
      const [rawPath, ...rest] = value.split("?");
      const search = rest.length > 0 ? `?${rest.join("?")}` : "";
      const legacy = /^\/store\/([^/]+)\/?$/.exec(rawPath);
      if (legacy) {
        const slug = decodeURIComponent(legacy[1]);
        if (!isReservedRootSegment(slug)) {
          return `${storeUrl(slug)}${search}`;
        }
      }
      return value;
    },
    [],
  );

  const handleGoBack = useCallback(
    (fallback: string, fallbackAction?: () => void) => {
      const key = `${location.pathname}${location.search}`;
      let prevKey: string | null = null;
      try {
        prevKey = sessionStorage.getItem(PREV_PAGE_KEY);
      } catch {}
      const target = resolvePreviousLocation(prevKey, key);
      if (target) {
        navigate(target);
      } else {
        fallbackAction?.();
        navigate(fallback);
      }
    },
    [navigate, location.pathname, location.search, resolvePreviousLocation],
  );

  // 🔄 Dynamique: Couper le loader quand pathname change ET contenu visible
  useEffect(() => {
    if (!isNavigating || navCompletedRef.current) return;

    const currentPath = location.pathname;
    const targetPath = navTargetPathRef.current;

    // Vérifier si on a atteint la destination
    if (currentPath !== targetPath) return;

    // pathname a changé! Attendre que le contenu soit visible.
    // Timer tracé pour être nettoyé au unmount, et nombre de retries plafonné
    // (pas de boucle infinie de setTimeout).
    let timer: ReturnType<typeof setTimeout>;
    let retries = 0;
    const checkContentVisible = () => {
      const mainContent = document.querySelector('main');
      const hasContent = mainContent && mainContent.children.length > 0;
      const duration = performance.now() - navStartTimeRef.current;

      if (hasContent || ++retries > 20) {
        navCompletedRef.current = true;
        if (process.env.NODE_ENV !== 'production') console.log(`[Navigation] Content ready → ${duration.toFixed(0)}ms (${(duration / 1000).toFixed(2)}s)`);
        setIsNavigating(false);
      } else {
        timer = setTimeout(checkContentVisible, 50);
      }
    };

    // Commencer à vérifier après 100ms minimum
    timer = setTimeout(checkContentVisible, 100);
    return () => clearTimeout(timer);
  }, [location.pathname, isNavigating]);

  // 🛡️ Sécurité : une navigation qui n'aboutit pas (réseau coupé, route
  // inattendue, redirection) ne doit jamais laisser l'écran de chargement
  // blanc affiché indéfiniment.
  useEffect(() => {
    if (!isNavigating) return;
    const timer = setTimeout(() => {
      if (!navCompletedRef.current) {
        navCompletedRef.current = true;
        setIsNavigating(false);
      }
    }, NAV_LOADER_MAX_MS);
    return () => clearTimeout(timer);
  }, [isNavigating]);

  // 🔄 Smooth Checkout Stage Transitions
  const handleStageChange = useCallback(
    (newStage: typeof checkoutStage) => {
      setCheckoutStage(newStage);
      stageTargetRef.current = newStage;
    },
    [],
  );

  // 🔄 Couper le loader quand l'étape de checkout a changé
  useEffect(() => {
    if (stageTargetRef.current && checkoutStage === stageTargetRef.current) {
      setTimeout(() => {
        stageTargetRef.current = null;
      }, 200);
    }
  }, [checkoutStage]);
  const [lastAddedProduct, setLastAddedProduct] =
    useState<StorefrontProduct | null>(null);
  const [cartNotif, setCartNotif] = useState(false);
  const [stockNotice, setStockNotice] = useState<{ message: string } | null>(null);
  /** Timers des notifications éphémères : un seul actif à la fois. */
  const cartNotifTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stockNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Fermeture automatique des notifications : le timer précédent est remplacé.
  // Sans cela, trois ajouts rapprochés créaient trois timers et la notification
  // s'effaçait au bout du timer du PREMIER ajout (durée perçue aléatoire).
  const showCartNotif = useCallback(() => {
    setCartNotif(true);
    if (cartNotifTimerRef.current) clearTimeout(cartNotifTimerRef.current);
    cartNotifTimerRef.current = setTimeout(() => {
      cartNotifTimerRef.current = null;
      setCartNotif(false);
    }, 4000);
  }, []);

  const showStockNotice = useCallback((message: string) => {
    setStockNotice({ message });
    if (stockNoticeTimerRef.current) clearTimeout(stockNoticeTimerRef.current);
    stockNoticeTimerRef.current = setTimeout(() => {
      stockNoticeTimerRef.current = null;
      setStockNotice(null);
    }, 4000);
  }, []);

  // Aucun timer de notification ne doit survivre au démontage du composant.
  useEffect(() => {
    return () => {
      if (cartNotifTimerRef.current) clearTimeout(cartNotifTimerRef.current);
      if (stockNoticeTimerRef.current) clearTimeout(stockNoticeTimerRef.current);
    };
  }, []);
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({});

  // ⌨️ Décalage clavier : la barre checkout remonte au-dessus du clavier
  const keyboardOffset = useKeyboardOffset();

  // 📉 Onglets boutique : se replient quand on scrolle vers le bas
  const [tabsHidden, setTabsHidden] = useState(false);
  const lastScrollYRef = useRef(0);
  React.useEffect(() => {
    /*
     * Ces onglets n'existent que sur la vitrine d'une boutique : sur l'accueil
     * de la place de marché, l'écouteur ne faisait que réveiller React à
     * chaque image de défilement pour rien. On ne l'installe que là où il sert,
     * et on regroupe les événements sur une image d'animation (un seul calcul
     * par image, même quand le navigateur en émet plusieurs).
     */
    if (!selectedStoreParam) return;
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const y = window.scrollY;
        const prev = lastScrollYRef.current;
        lastScrollYRef.current = y;
        if (y < 120) {
          setTabsHidden(false);
          return;
        }
        if (y - prev > 10) setTabsHidden(true);
        else if (prev - y > 10) setTabsHidden(false);
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
    };
  }, [selectedStoreParam]);

  // 🔎 Recherches récentes (localStorage)
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  // Les recherches récentes alimentent le panneau de suggestions de l'en-tête :
  // elles sont lues une fois au montage (localStorage indisponible au SSR).
  React.useEffect(() => {
    setRecentSearches(loadRecentSearches());
  }, []);

  // 📲 Bannière d'installation PWA
  const [canInstallPwa, setCanInstallPwa] = useState(false);
  React.useEffect(() => {
    const check = () => {
      const w = window as unknown as { __pwaInstallPrompt?: unknown };
      const dismissed = localStorage.getItem("pwa_install_dismissed") === "1";
      const standalone = window.matchMedia("(display-mode: standalone)").matches;
      setCanInstallPwa(!!w.__pwaInstallPrompt && !dismissed && !standalone);
    };
    check();
    window.addEventListener("pwa:install-available", check);
    return () => window.removeEventListener("pwa:install-available", check);
  }, []);

  const installPwa = async () => {
    const w = window as unknown as {
      __pwaInstallPrompt?: { prompt: () => Promise<void> };
    };
    if (!w.__pwaInstallPrompt) return;
    try {
      await w.__pwaInstallPrompt.prompt();
    } catch {}
    (window as unknown as { __pwaInstallPrompt?: unknown }).__pwaInstallPrompt = null;
    setCanInstallPwa(false);
  };

  const dismissInstall = () => {
    localStorage.setItem("pwa_install_dismissed", "1");
    setCanInstallPwa(false);
  };

  // 👉 Swipe-to-delete panier
  const [swipeState, setSwipeState] = useState<{ key: string; dx: number } | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);

  // Params logic moved to top

  // Post-order review state
  const [completedDownloads, setCompletedDownloads] = useState<
    Array<{
      token: string;
      orderId: string;
      storeId: string;
      fileName: string | null;
      productName: string;
    }>
  >([]);
  const [completedOrderStores, setCompletedOrderStores] = useState<
    Array<{
      storeId: string;
      storeName: string;
      orderId?: string;
      products: Array<{ id: string; name: string; image: string }>;
    }>
  >([]);
  const [completedOrderItems, setCompletedOrderItems] = useState<
    Array<{
      name: string;
      quantity: number;
      price: number;
      total?: number;
      variantLabel?: string | null;
      orderId?: string;
    }>
  >([]);
  const [completedOrderTotal, setCompletedOrderTotal] = useState<number>(0);

  // User Accounts State
  const [isAccountView, setIsAccountView] = useState(false);
  const [user, setUser] = useState<{
    id?: string;
    name: string;
    email: string;
    avatarUrl?: string | null;
  } | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const raw = localStorage.getItem('posmarket_buyer_user');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [isSessionChecking, setIsSessionChecking] = useState(true);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authForm, setAuthForm] = useState({
    name: "",
    email: "",
  });
  const [authSent, setAuthSent] = useState(false);
  const [isBulkOrderOpen, setIsBulkOrderOpen] = useState(false);

  // RESTORE USER SESSION
  useEffect(() => {
    let active = true;
    const checkSession = async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!active) return;
        if (session?.user) {
          const u = {
            id: session.user.id,
            name: session.user.user_metadata?.full_name || "Utilisateur",
            email: session.user.email || "",
            avatarUrl:
              (session.user as { avatarUrl?: string | null }).avatarUrl ||
              ((session.user.user_metadata as Record<string, string | undefined>)
                ?.avatar_url as string | undefined) ||
              ((session.user.user_metadata as Record<string, string | undefined>)
                ?.picture as string | undefined) ||
              null,
          };
          setUser(u);
          try {
            localStorage.setItem('posmarket_buyer_user', JSON.stringify(u));
          } catch {}
        } else {
          setUser(null);
          try {
            localStorage.removeItem('posmarket_buyer_user');
          } catch {}
        }
      } catch {
        // Ignorer les erreurs silencieuses
      } finally {
        if (active) {
          setIsSessionChecking(false);
        }
      }
    };
    checkSession();
    return () => {
      active = false;
    };
  }, []);

  // Fetch buyer addresses when user is set
  const [buyerAddresses, setBuyerAddresses] = useState<BuyerAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  useEffect(() => {
    const loadAddresses = async () => {
      if (user?.id) {
        const res = await fetchBuyerAddressesAction();
        if (res.success && res.addresses) {
          setBuyerAddresses(res.addresses);
        }
      }
    };
    loadAddresses();
  }, [user?.id]);

  // 🏠 Pré-remplissage automatique de l'adresse par défaut à l'étape livraison
  const addressAutoFilledRef = useRef(false);
  useEffect(() => {
    if (
      checkoutStage === "shipping" &&
      user?.id &&
      !addressAutoFilledRef.current &&
      buyerAddresses.length > 0 &&
      !customerInfo.address
    ) {
      const def =
        buyerAddresses.find((a) => a.is_default) || buyerAddresses[0];
      addressAutoFilledRef.current = true;
      setSelectedAddressId(def.id);
      setCustomerInfo((ci) => ({
        ...ci,
        name: ci.name || def.full_name || "",
        phone: ci.phone || formatPhoneNumber(def.phone || ""),
        address: def.address || "",
        city: def.city || "",
      }));
      localNotify("Adresse enregistrée pré-remplie", "info");
    }
  }, [checkoutStage, user?.id, buyerAddresses, customerInfo.address, localNotify]);

  // Auto-redirect to home if hitting /mon-compte without session
  useEffect(() => {
    if (isAccountViewUrl && user === null && isMounted && !isSessionChecking) {
      const timer = setTimeout(() => {
        if (!user && (location.pathname === "/mon-compte" || location.pathname === "/account" || location.pathname.startsWith("/mon-compte/"))) {
          safeNavigate("/");
          setShowAuthModal(true);
        }
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [isAccountViewUrl, user, isMounted, isSessionChecking, location.pathname, safeNavigate]);

  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<"cod" | "card">("cod");
  // Moyens de paiement activés par chaque boutique du panier + choix par boutique.
  const [storePaymentMethods, setStorePaymentMethods] = useState<Record<string, CheckoutPaymentMethodOption[]>>({});
  const [storePaymentSelections, setStorePaymentSelections] = useState<Record<string, string>>({});
  const [storePayments, setStorePayments] = useState<StoreCheckoutPaymentView[]>([]);
  /*
   * Achat direct d'un fichier : la feuille ne sert qu'à choisir le moyen de
   * paiement de la boutique. Aucun panier n'est ouvert au passage.
   */
  const [digitalBuyTarget, setDigitalBuyTarget] = useState<StorefrontProduct | null>(null);
  const [digitalBuyMethods, setDigitalBuyMethods] = useState<CheckoutPaymentMethodOption[]>([]);
  const [digitalBuySelection, setDigitalBuySelection] = useState<string>("");
  const [digitalBuyLoading, setDigitalBuyLoading] = useState(false);
  /** E-mail de livraison du fichier : c'est là que part le lien de téléchargement. */
  const [digitalBuyEmail, setDigitalBuyEmail] = useState("");
  const [digitalBuyPhase, setDigitalBuyPhase] = useState<
    "form" | "paying" | "gateway" | "success" | "error"
  >("form");
  /**
   * Guichet hébergé (SasPay) : la commande existe mais rien n'a été payé.
   * L'URL vient du serveur, on ne peut pas la reconstruire ici.
   */
  const [digitalBuyGatewayUrl, setDigitalBuyGatewayUrl] = useState<string | null>(null);
  /*
   * Guichets laissés ouverts, par produit. Fermer la feuille sans payer ne
   * doit pas obliger à recommencer un achat : on rouvre le même guichet au
   * lieu de créer une seconde commande pour la même chose.
   */
  const pendingDigitalGatewaysRef = useRef<
    Record<string, { url: string; amount: number; orderId: string; token: string }>
  >({});
  const [digitalBuyGatewayAmount, setDigitalBuyGatewayAmount] = useState<number | null>(null);
  /**
   * Guichet affiché **dans** la feuille (iframe). Tant qu'il est là, la
   * feuille se met à jour toute seule : l'acheteur ne perd ni sa fiche ni
   * son achat en changeant d'onglet.
   */
  const [digitalBuyEmbedUrl, setDigitalBuyEmbedUrl] = useState<string | null>(null);
  const [digitalBuyGatewayLoading, setDigitalBuyGatewayLoading] = useState(false);
  /** Raison du repli en fenêtre dédiée (en-têtes du guichet, réseau…). */
  const [digitalBuyFrameBlocked, setDigitalBuyFrameBlocked] = useState<string | null>(null);
  const [digitalBuyError, setDigitalBuyError] = useState<string | null>(null);
  const [digitalBuyDownloads, setDigitalBuyDownloads] = useState<
    Array<{
      token: string;
      orderId: string;
      storeId: string;
      fileName: string | null;
      productName: string;
    }>
  >([]);
  /** Une clé par feuille : un rejeu ne crée jamais une seconde commande. */
  const directBuyKeyRef = useRef(newIdempotencyKey());
  /*
   * Options de l'offre numérique ouverte dans la feuille : formules de durée,
   * créneaux libres, montant minimum. Chargées à l'ouverture, elles ne
   * contiennent aucun secret (ni clé de stockage, ni prix de gros) et servent
   * uniquement à l'affichage : le serveur revérifie tout au paiement.
   */
  const [digitalOffer, setDigitalOffer] = useState<DigitalOfferOptions | null>(null);
  const [digitalPlanId, setDigitalPlanId] = useState<string>("");
  /* Début de location choisi par l'acheteur (location à durée fixe). */
  const [digitalRentStart, setDigitalRentStart] = useState<string>("");
  /* Réponses aux questions du vendeur, par libellé. */
  const [digitalAnswers, setDigitalAnswers] = useState<Record<string, string>>({});
  /* Version choisie parmi les variantes de contenu. */
  const [digitalVariantId, setDigitalVariantId] = useState<string>("");
  const [digitalSlot, setDigitalSlot] = useState<string>("");
  const [digitalAmount, setDigitalAmount] = useState<string>("");

  // Charge les moyens activés par les boutiques du panier (clés publiques seulement).
  const paymentCartStoreIdsKey = useMemo(() => {
    /*
     * Les moyens de paiement doivent être chargés aussi pour un achat direct
     * d'un fichier : ce panier-là ne contient rien, le tunnel vit à part.
     */
    return Array.from(new Set(cart.map((i) => i.product?.storeId).filter(Boolean)))
      .sort()
      .join(",");
  }, [cart]);
  useEffect(() => {
    const ids = paymentCartStoreIdsKey ? paymentCartStoreIdsKey.split(",") : [];
    if (ids.length === 0) return;
    let active = true;
    fetchStorePaymentMethodsAction(ids)
      .then((res) => {
        if (!active || !res.success || !res.methods) return;
        const methods = res.methods as Record<string, CheckoutPaymentMethodOption[]>;
        setStorePaymentMethods(methods);
        setStorePaymentSelections((prev) => {
          const next: Record<string, string> = {};
          for (const id of ids) {
            const options = methods[id] || [];
            const current = prev[id];
            // Conserve le choix si le moyen est toujours proposé, sinon le premier.
            next[id] =
              current && options.some((o) => o.provider === current)
                ? current
                : options[0]?.provider || "cod";
          }
          return next;
        });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [paymentCartStoreIdsKey]);
  const [promoCodeInput, setPromoCodeInput] = useState("");
  const [isPromoOpen, setIsPromoOpen] = useState(false);
  const [expandedCartStores, setExpandedCartStores] = useState<Set<string>>(
    new Set(),
  );

  // Save customer info to localStorage when it changes
  React.useEffect(() => {
    if (!isMounted) return;
    try {
      localStorage.setItem(
        "storefront_customer",
        JSON.stringify({
          data: customerInfo,
          timestamp: Date.now(),
        }),
      );
    } catch (e) {
      console.warn("Could not save customer info to localStorage", e);
    }
  }, [customerInfo, isMounted]);

  // Save promo to localStorage when it changes
  React.useEffect(() => {
    if (!isMounted) return;
    try {
      if (promoApplied) {
        localStorage.setItem(
          "storefront_promo",
          JSON.stringify({
            data: promoApplied,
            timestamp: Date.now(),
          }),
        );
      } else {
        localStorage.removeItem("storefront_promo");
      }
    } catch (e) {
      console.warn("Could not save promo to localStorage", e);
    }
  }, [promoApplied, isMounted]);
  // Load coupons from Supabase - for all stores in cart or current store.
  // Dépend des boutiques du PANIER (clé stable) : ajouter un produit d'une
  // nouvelle boutique recharge les coupons même si on est déjà sur /cart.
  const cartStoreIdsKey = useMemo(
    () =>
      isCartView
        ? [
            ...new Set(
              cart
                .map((item) => item.product?.storeId)
                .filter(Boolean) as string[],
            ),
          ]
            .sort()
            .join("|")
        : "",
    [isCartView, cart],
  );

  // 💾 Coupons (React Query) - for all stores in cart or current store.
  // Dépend des boutiques du PANIER (clé stable) : ajouter un produit d'une
  // nouvelle boutique recharge les coupons même si on est déjà sur /cart.
  const couponStoreIds = useMemo(() => {
    if (isCartView && cartStoreIdsKey) {
      return cartStoreIdsKey.split("|");
    } else if (selectedStoreParam) {
      const currentStore = stores.find(
        (s) => s.id === selectedStoreParam || s.slug === selectedStoreParam,
      );
      return currentStore ? [currentStore.id] : [];
    }
    return [];
  }, [isCartView, cartStoreIdsKey, selectedStoreParam, stores]);

  const couponsQuery = useCoupons(couponStoreIds);

  React.useEffect(() => {
    setCoupons((couponsQuery.data || []) as unknown as Coupon[]);
  }, [couponsQuery.data]);

  React.useEffect(() => {
    if (couponStoreIds.length === 0) setCoupons([]);
  }, [couponStoreIds.length]);

  // Un coupon restauré depuis localStorage peut avoir été désactivé ou
  // supprimé entre-temps : on le retire s'il n'est plus valide.
  React.useEffect(() => {
    if (!promoApplied || coupons.length === 0) return;
    const stillValid = coupons.some(
      (c) => c.id === promoApplied.id && c.active,
    );
    if (!stillValid) {
      setPromoApplied(null);
      localNotify(
        "Code promo expiré ou désactivé : il a été retiré de votre commande.",
        "info",
      );
    }
  }, [coupons, promoApplied, localNotify]);
const [selectedDetailImage, setSelectedDetailImage] = useState<string | null>(
    null
  );
  const [storeTab, setStoreTab] = useState<"products" | "reviews">("products");
  const [storeReviews, setStoreReviews] = useState<Review[]>([]);
  const storeReviewsCacheRef = useRef<Record<string, Review[]>>({});
  const [loadingStoreReviews, setLoadingStoreReviews] = useState(false);
  const [showAllProductReviews, setShowAllProductReviews] = useState(false);
  const [showAllStoreReviews, setShowAllStoreReviews] = useState(false);
  const [isImageModalOpen, setIsImageModalOpen] = useState(false);

  // 📳 Pull-to-refresh (accueil + boutiques)
  const handlePtrRefresh = useCallback(() => {
    window.location.reload();
  }, []);
  usePullToRefresh(
    (location.pathname === "/" || isStoreRoutePath) &&
      !showAuthModal &&
      !isImageModalOpen &&
      !isBulkOrderOpen,
    handlePtrRefresh,
  );
  const [currentZoomImage, setCurrentZoomImage] = useState<string | null>(null);
  // Galerie snapshot pour la navigation ‹ › dans le modal plein écran
  const [zoomGallery, setZoomGallery] = useState<string[]>([]);

  // Verrouille le scroll de la page quand un modal/overlay plein écran est
  // ouvert (sinon la page défile derrière sur iOS).
  React.useEffect(() => {
    const locked = showAuthModal || isImageModalOpen;
    if (!locked) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [showAuthModal, isImageModalOpen]);

  // Pagination & Infinite Scroll State
  const [hasMore, setHasMore] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const observerRef = useRef<IntersectionObserver | null>(null);
  /** Déverrouillage différé de la pagination (annulé si un nouveau lot part). */
  const paginationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Identifie le lot courant : un ancien timer ne peut plus relâcher le verrou. */
  const paginationTokenRef = useRef(0);
  const PAGE_LIMIT = 20;

  // ⚡ Navigation Transition Orchestrator - Feedback Visuel Immédiat

  const [isApplyingPromo, setIsApplyingPromo] = useState(false);
  const [isProcessingAuth, setIsProcessingAuth] = useState(false);

  // Reset checkout stage based on navigation (but NOT when success is set)
  const successStageRef = useRef(false);
  
  // Track when success is shown
  useEffect(() => {
    const stage = checkoutStage as string;
    if (stage === "success") {
      successStageRef.current = true;
    }
  }, [checkoutStage]);
  
  useEffect(() => {
    // Reset ONLY when leaving cart view AND we're not on success
    if (!isCartView && !successStageRef.current) {
      if (checkoutStage !== "cart") {
        setCheckoutStage("cart");
      }
    }
    // When entering cart view, clear success ref (allow resets now)
    if (isCartView) {
      successStageRef.current = false;
    }
  }, [isCartView, checkoutStage]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsProcessingAuth(true);

    try {
      const email = authForm.email.trim().toLowerCase();
      if (!email || !email.includes("@")) {
        throw new Error("Veuillez saisir une adresse email valide");
      }

      if (authMode === "register") {
        if (!authForm.name.trim()) throw new Error("Veuillez saisir votre nom complet");
        const { error } = await supabase.auth.signUp({
          email,
          options: { data: { full_name: authForm.name.trim() } },
        });
        if (error) throw error;
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email });
        if (error) throw error;
      }

      // Le lien de connexion a été envoyé ; l'utilisateur finalisera en cliquant dessus.
      setAuthSent(true);
      notify(
        "Un lien de connexion a été envoyé à votre email. Cliquez dessus pour terminer.",
        "success",
      );
    } catch (err) {
      setAuthSent(false);
      notify(
        (err instanceof Error
          ? err.message
          : (err as { message?: string } | null)?.message) ||
          "Erreur d'authentification",
        "error",
      );
    } finally {
      setIsProcessingAuth(false);
    }
  };

  const handleLogout = async () => {
    // La confirmation est gérée par la modale de l'espace compte (BuyerView).
    try {
      await supabase.auth.signOut();
    } catch {}
    setUser(null);
    try { localStorage.removeItem('posmarket_buyer_user'); } catch {}
    try { localStorage.removeItem('buyer_data_cache_v2'); } catch {}
    try { localStorage.removeItem('buyer_profile_cache'); } catch {}
    setCustomerInfo({
      name: "",
      phone: "",
      address: "",
      city: "",
      zip: "",
      district: "",
      landmark: "",
    });
    setIsAccountView(false);
    safeNavigate("/");
    localNotify("Déconnexion réussie", "info");
  };

  const handleUserUpdate = (updates: { name: string; avatarUrl?: string | null }) => {
    setUser((prev) => {
      if (!prev) return prev;
      const updated = {
        ...prev,
        name: updates.name || prev.name,
        avatarUrl:
          typeof updates.avatarUrl !== 'undefined'
            ? updates.avatarUrl
            : prev.avatarUrl,
      };
      try { localStorage.setItem('posmarket_buyer_user', JSON.stringify(updated)); } catch {}
      return updated;
    });
  };

  const globalSearchStores = useMemo(() => {
    if (!searchTerm) return [];
    const term = normalizeSearchTerm(searchTerm);
    return stores.filter((s) => {
      const name = normalizeSearchTerm(s.name || s.settings?.name || "");
      const slug = normalizeSearchTerm(s.slug || "");
      return name.includes(term) || slug.includes(term);
    });
  }, [searchTerm, stores]);

  const [productReviews, setProductReviews] = useState<
    Record<string, Review[]>
  >({});
  const [loadingReviews, setLoadingReviews] = useState<Record<string, boolean>>(
    {},
  );

  // ===== Bottom sheet mobile : « Voir tout » d'une catégorie =====
  // Sur mobile, le dépliage d'une catégorie s'ouvre par-dessus le catalogue
  // au lieu de changer de page. La fiche produit, elle, reste une vraie page.
  const [sheetCategory, setSheetCategory] = useState<{
    cat: string;
    vertical: string;
  } | null>(null);

  // Barre panier fixe : on mesure sa hauteur réelle à l'ouverture de la feuille
  // pour que celle-ci s'arrête juste au-dessus (la barre reste visible et
  // cliquable, et aucun produit n'est masqué par le bouton).
  const cartBarRef = useRef<HTMLDivElement>(null);
  const [cartBarInset, setCartBarInset] = useState(0);

  /** Ferme la feuille « Voir tout » et oublie l'état mémorisé. */
  const closeCategorySheet = useCallback(() => {
    setSheetCategory(null);
    try {
      sessionStorage.removeItem(SHEET_STATE_KEY);
    } catch {}
  }, []);

  /** Ouvre la feuille d'une catégorie en réservant la place de la barre panier. */
  const openCategorySheet = useCallback(
    (cat: string, vertical: string) => {
      setCartBarInset(cartBarRef.current?.getBoundingClientRect().height || 0);
      setSheetCategory({ cat, vertical });
      // Mémorisé pour l'onglet courant : si la page se recharge malgré tout
      // (mise à jour navigateur, geste système, panne réseau…), la feuille se
      // rouvre au lieu de disparaître « toute seule ».
      try {
        sessionStorage.setItem(
          SHEET_STATE_KEY,
          JSON.stringify({
            cat,
            vertical,
            path: location.pathname,
            at: Date.now(),
          }),
        );
      } catch {}
    },
    [location.pathname],
  );

  // Réouverture d'une feuille après un rechargement subi : uniquement sur la
  // même page, sur mobile, et si le rechargement vient d'avoir lieu.
  const sheetRestoredRef = useRef(false);
  useEffect(() => {
    if (sheetRestoredRef.current) return;
    sheetRestoredRef.current = true;
    if (!isMobileSheetViewport()) return;
    try {
      const raw = sessionStorage.getItem(SHEET_STATE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as {
        cat?: string;
        vertical?: string;
        path?: string;
        at?: number;
      };
      const fresh =
        typeof saved?.at === "number" &&
        Date.now() - saved.at < SHEET_RESTORE_WINDOW_MS;
      if (!saved?.cat || !fresh || saved.path !== location.pathname) {
        sessionStorage.removeItem(SHEET_STATE_KEY);
        return;
      }
      setSheetCategory({ cat: saved.cat, vertical: saved.vertical || "all" });
    } catch {}
  }, [location.pathname]);

  // Redimensionnement / rotation pendant que la feuille est ouverte : on
  // remesure la barre pour garder l'alignement (une fois après montage aussi,
  // le temps que la barre panier soit rendue avec le panier restauré).
  useEffect(() => {
    if (!sheetCategory) return;
    const measure = () =>
      setCartBarInset(cartBarRef.current?.getBoundingClientRect().height || 0);
    measure();
    window.addEventListener("resize", measure);
    const timer = window.setTimeout(measure, 400);
    return () => {
      window.removeEventListener("resize", measure);
      window.clearTimeout(timer);
    };
  }, [sheetCategory]);

  const selectedProductDetails = useMemo(() => {
    if (!rawUrlProductId) return null;

    const list = Array.isArray(allProducts) ? allProducts : [];
    const targetSlug = decodeURIComponent(rawUrlProductId);
    const shortPrefix = targetSlug.split("-").pop() || "";

    const matched = list.find((p) => {
      if (!p || !p.id) return false;
      const pid = String(p.id);
      if (pid === targetSlug || pid === rawUrlProductId) return true;
      if (generateProductSlug(p) === targetSlug || generateProductSlug(p) === rawUrlProductId) return true;
      if (shortPrefix && shortPrefix.length >= 4 && pid.startsWith(shortPrefix)) return true;
      return false;
    });
    if (!matched) return null;

    const product = matched;
    const resolvedId = product.id;

    if (productReviews[resolvedId]) {
      const reviews = productReviews[resolvedId];
      const avgRating =
        reviews.length > 0
          ? reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length
          : 0;
      return {
        ...product,
        reviews,
        rating: avgRating,
        reviewCount: reviews.length,
      };
    }
    return product;
  }, [allProducts, rawUrlProductId, productReviews]);

  const selectedProductId = selectedProductDetails?.id || null;

  // Ferme la feuille dès qu'une navigation change réellement la page
  // sous-jacente (lien boutique, retour navigateur, changement de catégorie…).
  // Le garde-fou sur le pathname précédent évite de refermer la feuille que
  // l'on vient de rouvrir après un rechargement (montage initial).
  const previousPathRef = useRef(location.pathname);
  useEffect(() => {
    if (previousPathRef.current === location.pathname) return;
    previousPathRef.current = location.pathname;
    closeCategorySheet();
  }, [location.pathname, closeCategorySheet]);

  // La feuille ne sert que sous le breakpoint `md` (768px).
  const isMobileSheetViewport = () =>
    typeof window !== "undefined" &&
    window.matchMedia("(max-width: 767px)").matches;

  /** Produits de la catégorie affichée dans le bottom sheet « Voir tout ». */
  const sheetCategoryProducts = useMemo(() => {
    if (!sheetCategory) return [];
    return (Array.isArray(allProducts) ? allProducts : []).filter((p) => {
      const category = p.category || "";
      const mCategory = p.mainCategory || "";
      const matchesCategory =
        category === sheetCategory.cat || mCategory === sheetCategory.cat;
      const matchesVertical =
        sheetCategory.vertical === "all" ||
        verticalOfProduct(p) === sheetCategory.vertical;
      const isFromStore = !selectedStoreParam || p.storeId === selectedStoreId;
      return isFromStore && matchesCategory && matchesVertical;
    });
  }, [allProducts, sheetCategory, selectedStoreParam, selectedStoreId]);

  // 💾 Product reviews (React Query) - deduped + cached across navigation
  const productReviewsQuery = useProductReviews(selectedProductId);

  React.useEffect(() => {
    if (!selectedProductId) return;
    if (productReviewsQuery.data) {
      setProductReviews((prev) => {
        if (prev[selectedProductId]) return prev;
        return {
          ...prev,
          [selectedProductId]: productReviewsQuery.data as unknown as Review[],
        };
      });
    }
  }, [selectedProductId, productReviewsQuery.data]);

  React.useEffect(() => {
    if (!selectedProductId) return;
    if (productReviewsQuery.isFetching) {
      setLoadingReviews((prev) => ({ ...prev, [selectedProductId]: true }));
    } else {
      setLoadingReviews((prev) => ({ ...prev, [selectedProductId]: false }));
    }
  }, [selectedProductId, productReviewsQuery.isFetching]);

  // Track product views - only increment once per product per session
  React.useEffect(() => {
    if (!selectedProductId || !selectedProductDetails) return;
    setSelectedDetailImage(null); // Reset selected image on new product
    setProductSwipeIdx(0);
    // Compté une seule fois par session : le composant est remonté à chaque
    // navigation, un simple ref se réinitialisait et regonflait les vues.
    if (trackOnceForSession(VIEWED_PRODUCTS_KEY, selectedProductId)) {
      incrementProductViews(selectedProductId);
    }
  }, [selectedProductId, selectedProductDetails]);

  // Update selectedOptions when selectedProductDetails changes
  React.useEffect(() => {
    if (selectedProductDetails) {
      setSelectedDetailImage(
        selectedProductDetails.image ||
          (selectedProductDetails.images && selectedProductDetails.images[0]) ||
          null,
      );
      setSelectedOptions({}); // Reset selections
    }
  }, [selectedProductDetails]);

  // 🔮 Predictive Cache Utility
  const prefetchProduct = useCallback(async (productId: string) => {
    if (!productId || prefetchedProducts.current.has(productId)) return;
    prefetchedProducts.current.add(productId);

    // Fetch reviews early as they are the most expensive dynamic part of product view
    // Our Service Worker already handles image caching, so we focus on data/reviews
    fetchProductReviews(productId)
      .then((reviews) => {
        if (reviews && reviews.length > 0) {
          setProductReviews((prev) => ({ ...prev, [productId]: reviews as unknown as Review[] }));
        }
      })
      .catch(() => {});
  }, []);

  // 🖼️ Précharge données + image (touchstart / hover sur ProductCard)
  const warmProduct = useCallback(
    (p: { id: string; image?: string }) => {
      prefetchProduct(p.id);
      if (p.image) {
        try {
          const img = document.createElement("img");
          img.src = p.image;
        } catch {}
      }
    },
    [prefetchProduct],
  );

  // 🚀 Predictive Init: Prefetch top recommendations (only once, only if online)
  const prefetchDoneRef = React.useRef(false);
  useEffect(() => {
    if (!isMounted || allProducts.length === 0 || prefetchDoneRef.current || !navigator.onLine) return;
    prefetchDoneRef.current = true;
    const timer = setTimeout(() => {
      allProducts.slice(0, 6).forEach((p) => prefetchProduct(p.id));
    }, 2000);
    return () => clearTimeout(timer);
  }, [isMounted, allProducts.length, allProducts, prefetchProduct]);

  // Track store views - only increment once per store per session
  const lastVisitedStoreRef = useRef<string | null>(null);
  useEffect(() => {
    if (!selectedStoreId) return;
    // Mémorise la boutique pour un retour intelligent depuis une fiche produit
    if (selectedStoreParam) {
      lastVisitedStoreRef.current = selectedStoreParam;
    }
    setStoreTab("products"); // Reset to products tab on navigation
    setShowAllStoreReviews(false); // Reset see more
    // Compté une seule fois par session (voir `trackOnceForSession`) : sinon
    // revenir sur la boutique regonflait le compteur de visiteurs.
    if (trackOnceForSession(VIEWED_STORES_KEY, selectedStoreId)) {
      incrementStoreViews(selectedStoreId);
    }
  }, [selectedStoreId, selectedStoreParam]);

  useEffect(() => {
    setShowAllProductReviews(false); // Reset see more on product change
  }, [selectedProductId]);

  // 💾 Store-wide reviews (React Query) - deduped + cached across navigation
  const storeReviewsQuery = useStoreReviews(
    selectedStoreId,
    storeTab === "reviews",
  );

  React.useEffect(() => {
    if (storeReviewsQuery.data) {
      setStoreReviews(storeReviewsQuery.data as unknown as Review[]);
    }
  }, [storeReviewsQuery.data]);

  React.useEffect(() => {
    if (storeReviewsQuery.isFetching) {
      setLoadingStoreReviews(true);
    } else {
      setLoadingStoreReviews(false);
    }
  }, [storeReviewsQuery.isFetching, storeReviewsQuery.isPending]);

  React.useEffect(() => {
    if (selectedStoreId && storeReviewsQuery.isFetching) {
      storeReviewsCacheRef.current[selectedStoreId] =
        storeReviewsQuery.data as unknown as Review[];
    }
  }, [selectedStoreId, storeReviewsQuery.isFetching, storeReviewsQuery.data]);

  /** Nombre de produits affiches par defaut dans une section. */
const SECTION_PREVIEW_COUNT = 6;
/**
 * Page boutique, téléphone : une seule rangée horizontale par catégorie, assez
 * longue pour parcourir le catalogue du doigt. À partir de `sm`, la rangée
 * redevient une grille limitée à `SECTION_PREVIEW_COUNT` (cf. `limitFromSm`).
 */
const STORE_MOBILE_SECTION_COUNT = 20;

const WHOLESALE_FILTER = "wholesale";
  const categories = useMemo(() => {
    // Les onglets ne doivent proposer que des catégories effectivement
    // présentes dans le catalogue affiché, et la Restauration (grossiste)
    // n'a de sens que pour une boutique de commerce.
    const present = new Set<string>();
    allProducts.forEach((p) => {
      const m = p.mainCategory || p.category;
      if (m) present.add(m);
    });

    // Ordre d'affichage : commerce, restauration, puis numérique — les trois
    // verticales gardent leur ordre historique dans leurs propres onglets.
    const order = [...MAIN_CATEGORIES, ...DIGITAL_MAIN_CATEGORIES];
    const ordered = order.filter((cat) => present.has(cat));
    const extras = [...present].filter((cat) => !order.includes(cat));
    const tabs = [...ordered, ...extras];

    const hasWholesale = allProducts.some(
      (p) => p.wholesalePrice || (p.wholesaleTiers && p.wholesaleTiers.length > 0),
    );
    return ["all", ...(hasWholesale ? [WHOLESALE_FILTER] : []), ...tabs];
  }, [allProducts]);

  /**
   * Produits de la boutique courante : sert aux sections « sélection » et aux
   * pastilles de filtre. Même source que le catalogue, donc jamais désynchronisé.
   */
  const storeCatalogue = useMemo(() => {
    if (!selectedStore?.id) return [] as StorefrontProduct[];
    return allProducts.filter(
      (product) => product.storeId === selectedStore.id && product.isOnline !== false,
    );
  }, [allProducts, selectedStore?.id]);

  const storeCatalogueCategories = useMemo(() => {
    const set = new Set<string>();
    for (const product of storeCatalogue) {
      const name = product.mainCategory || product.category;
      if (name) set.add(name);
    }
    return [...set].slice(0, 12);
  }, [storeCatalogue]);

  const filteredProducts = useMemo(() => {
    const normalized = searchTerm.trim().replace(/\s+/g, ' ');
    const storeNormalized = normalizeSearchTerm(storeSearchTerm);

    /**
     * Recherche interne à une boutique : elle reste locale (nom du produit dans
     * les fiches de cette boutique). Elle ne déclenche ni la recherche serveur
     * du marché, ni le plancher de 30 résultats, et ne laisse aucun terme
     * fantôme sur l'accueil.
     */
    if (selectedStoreId && storeNormalized.length >= 2) {
      const term = normalizeSearchTerm(storeSearchTerm);
      return allProducts.filter(
        (p) =>
          p.storeId === selectedStoreId &&
          normalizeSearchTerm(p.name).includes(term),
      );
    }

    // 🔍 SEARCH MODE: results come exclusively from the server (ftsResults).
    // The server already applied pg_trgm + FTS + weighted ranking — no client-side
    // text filtering to avoid overriding or polluting server relevance order.
    if (normalized && normalized.length >= 2) {
      if (!selectedStoreId) {
        // Global search: return server results as-is (already ranked by ts_rank + similarity)
        return ftsResults;
      }
      // Store-scoped search: restrict to the current store only
      return ftsResults.filter((p) => p.storeId === selectedStoreId);
    }

    // 📦 BROWSE MODE: no search active → filter by category/store/vertical from cache
    return allProducts
      .filter((p) => {
        const isFromStore = !selectedStoreParam || p.storeId === selectedStoreId;
        const category = p.category || "";
        const mCategory = p.mainCategory || "";
        const hasWholesale = !!(p.wholesalePrice || (p.wholesaleTiers && p.wholesaleTiers.length > 0));
        const matchesCategory =
          selectedCategory === "all" ||
          (selectedCategory === WHOLESALE_FILTER ? hasWholesale : false) ||
          category === selectedCategory ||
          mCategory === selectedCategory;

        // Vertical Filtering
        // Le filtre historique était inactif (`selectedVertical` valait
        // toujours "all") : des plats pouvaient donc apparaître dans les
        // sections d'un shop. La verticale du produit est désormais comparée à
        // celle du contexte, et un produit sans verticale explicite est
        // rattaché d'après sa catégorie.
        const matchesVertical =
          selectedVertical === "all" || verticalOfProduct(p) === selectedVertical;

        // Le filtrage « commercialisable » (image, prix, stock) ne concerne
        // que l'accueil : la recherche et les pages boutique/catégorie
        // affichent aussi les produits en rupture (badge « Rupture »).
        return isFromStore && matchesCategory && matchesVertical;
      })
      .sort((a, b) => {
        // 1. Group by Category for Home sections
        const catA = a.mainCategory || a.category || "Autre";
        const catB = b.mainCategory || b.category || "Autre";
        if (catA !== catB) {
          const catOrder = [...MAIN_CATEGORIES, ...DIGITAL_MAIN_CATEGORIES];
          const idxA = catOrder.indexOf(catA);
          const idxB = catOrder.indexOf(catB);
          return (idxA === -1 ? 999 : idxA) - (idxB === -1 ? 999 : idxB);
        }

        // 2. Within category: Top performers first
        const salesDiff = (b.salesCount || 0) - (a.salesCount || 0);
        if (salesDiff !== 0) return salesDiff;

        const ratingDiff = (b.rating || 0) - (a.rating || 0);
        if (ratingDiff !== 0) return ratingDiff;

        return (b.views || 0) - (a.views || 0);
      });
  }, [
    allProducts,
    ftsResults,
    searchTerm,
    storeSearchTerm,
    selectedCategory,
    selectedStoreParam,
    selectedStoreId,
  ]);

  /**
   * Sections de l'accueil — même algorithme que l'app mobile : sections
   * éditoriales (meilleures ventes, promotions, nouveautés) puis sections par
   * catégorie, avec un aperçu de six produits triés et diversifiés.
   */
  const homeSections = useMemo(
    () =>
      buildHomeSections(allProducts, undefined, {
        editorial: {
          bestSellers: homepageLayout.bestSellers,
          promotions: homepageLayout.promotions,
          newArrivals: homepageLayout.newArrivals,
        },
        categoriesEnabled: homepageLayout.categoriesEnabled,
        categoryHidden: homepageLayout.categoryHidden,
        categoryOrder: homepageLayout.categoryOrder,
      }),
    [allProducts, homepageLayout],
  );

  // Un terme de recherche « actif » est un terme d'au moins 2 caractères :
  // c'est la condition utilisée par le moteur de recherche serveur.
  const searchActive = searchTerm.trim().replace(/\s+/g, ' ').length >= 2;
  /** Recherche interne à la boutique courante (locale, sans appel serveur). */
  const storeSearchActive = normalizeSearchTerm(storeSearchTerm).length >= 2;

  // First batch computed synchronously on server AND client (identical output
  // => products are present in the SSR HTML, hydration-safe).
  const [pagedProducts, setPagedProducts] = useState<StorefrontProduct[]>(() =>
    filteredProducts.slice(0, PAGE_LIMIT),
  );

  const loadingRef = useRef(false);
  const currentPageRef = useRef(0);

  // Active store category from ?cat= query param OR selectedCategory state
  // (category page mode). We also check selectedCategory so that clicking
  // "Voir tout" (which uses pushState + setSelectedCategory) switches to
  // full-grid mode instantly without waiting for useSearchParams to sync.
  const activeStoreCategory = useMemo(() => {
    if (!selectedStoreParam) return null;
    const c = location.search ? new URLSearchParams(location.search).get("cat") : null;
    const fromUrl = c && c !== "all" ? c : null;
    const fromState = selectedCategory !== "all" ? selectedCategory : null;
    return fromUrl || fromState || (initialCategory && selectedStoreParam ? initialCategory : null);
  }, [selectedStoreParam, location.search, initialCategory, selectedCategory]);

  // Active category page on home (?cat= or /category/[slug])
  const activeHomeCategory = useMemo(() => {
    if (location.pathname !== "/" && !location.pathname.startsWith("/category")) return null;
    const c = location.search ? new URLSearchParams(location.search || "").get("cat") : null;
    return (c && c !== "all" ? c : null) || initialCategory || null;
  }, [location.pathname, location.search, initialCategory]);

  // Document title per page
  useEffect(() => {
    const cat = activeStoreCategory || activeHomeCategory;
    if (cat) {
      document.title = `${cat} · PosMarket`;
    } else if (selectedStore?.settings?.name) {
      document.title = `${selectedStore.settings.name} · PosMarket`;
    }
  }, [activeStoreCategory, activeHomeCategory, selectedStore]);

  // Keep selectedCategory in sync with the URL (back/forward support)
  useEffect(() => {
    const c = new URLSearchParams(location.search || "").get("cat");
    setSelectedCategory((c && c !== "all" ? c : null) || initialCategory || "all");
  }, [location.search, initialCategory]);

  // 🔥 Infinite Scroll (Client-Side from Cache) - Instant & Bug-free
  // filteredProducts est lu via une ref : un simple rafraîchissement des
  // données (nouvelles props stores) ne réinitialise plus la pagination.
  const filteredProductsRef = useRef(filteredProducts);
  filteredProductsRef.current = filteredProducts;

  const loadPagedProducts = useCallback(async (reset: boolean = false) => {
    if (loadingRef.current && !reset) return;

    // Toute nouvelle pagination invalide la précédente : on annule son
    // déverrouillage différé, sinon un ancien timer relâchait le verrou du
    // chargement en cours et laissait repartir un lot en double.
    if (paginationTimerRef.current !== null) {
      clearTimeout(paginationTimerRef.current);
      paginationTimerRef.current = null;
    }
    const token = (paginationTokenRef.current += 1);

    loadingRef.current = true;
    setIsLoadingMore(true);

    if (reset) {
      currentPageRef.current = 0;
    }

    const source = filteredProductsRef.current;
    const start = currentPageRef.current * PAGE_LIMIT;
    const end = start + PAGE_LIMIT;
    const nextBatch = source.slice(start, end);

    setPagedProducts((prev) => {
      if (reset) return nextBatch;
      // Si la source a changé entre deux lots (rafraîchissement de données),
      // les index peuvent se recouvrir : on ne montre jamais deux fois le
      // même produit.
      const known = new Set(prev.map((p) => p.id));
      return [...prev, ...nextBatch.filter((p) => !known.has(p.id))];
    });
    setHasMore(end < source.length);

    currentPageRef.current += 1;

    // Small delay to allow DOM to update and avoid instant double-trigger
    paginationTimerRef.current = setTimeout(() => {
      paginationTimerRef.current = null;
      if (token !== paginationTokenRef.current) return; // lot dépassé
      setIsLoadingMore(false);
      loadingRef.current = false;
    }, 100);
  }, []);

  // Un déverrouillage différé ne doit pas survivre au démontage du composant.
  useEffect(() => {
    return () => {
      if (paginationTimerRef.current !== null) {
        clearTimeout(paginationTimerRef.current);
        paginationTimerRef.current = null;
      }
    };
  }, []);

  // Reset pagination ONLY when a real filter changes (pas sur refresh data)
  useEffect(() => {
    loadPagedProducts(true);
  }, [
    selectedStoreId,
    selectedCategory,
    searchTerm,
    storeSearchTerm,
    location.pathname,
    loadPagedProducts,
  ]);

  // Changer de boutique abandonne la recherche de la précédente.
  useEffect(() => {
    setStoreSearchTerm("");
  }, [selectedStoreId]);

  // Synchronisation des résultats de recherche : la pagination ne se recalcule
  // qu'au changement de filtre, or la réponse serveur arrive après coup. Sans
  // cet effet, l'écran restait vide (ou affichait les résultats de la recherche
  // précédente) une fois les données reçues.
  useEffect(() => {
    if (ftsResults && searchTerm.trim().replace(/\s+/g, ' ').length >= 2) {
      loadPagedProducts(true);
    }
  }, [ftsResults, searchTerm, loadPagedProducts]);

  // Rattrapage : si la liste vient d'arriver alors que la page affichée est
  // vide (ex: premier chargement sans cache), on charge le premier lot.
  useEffect(() => {
    if (pagedProducts.length === 0 && filteredProducts.length > 0) {
      loadPagedProducts(true);
    }
  }, [pagedProducts.length, filteredProducts.length, loadPagedProducts]);

  // Intersection Observer for Infinite Scroll (stable ref)
  useEffect(() => {
    if (!loadMoreRef.current) return;

    // Cleanup previous observer
    if (observerRef.current) {
      observerRef.current.disconnect();
    }

    observerRef.current = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && !loadingRef.current && hasMore) {
          loadPagedProducts();
        }
      },
      { threshold: 0.1 },
    );

    observerRef.current.observe(loadMoreRef.current);

    return () => {
      if (observerRef.current) {
        observerRef.current.disconnect();
      }
    };
  }, [loadPagedProducts, hasMore]); // Re-run when products appear or path changes

  const partnerStores = useMemo(() => {
    return stores
      .filter((s) => {
        // On ne propose que les boutiques ayant des produits de la verticale
        // demandée : une boutique resto ne doit pas apparaître dans un shop.
        if (selectedVertical === "all") return true;
        const storeProducts = (s.products || []).filter((p) => p.isOnline !== false);
        if (storeProducts.length === 0) return false;
        return storeProducts.some((p) => verticalOfProduct(p) === selectedVertical);
      })
      .map((store) => {
        const onlineProducts = (store.products || []).filter(
          (p) => p.isOnline !== false && p.image,
        );
        const salesCount = onlineProducts.reduce(
          (sum, product) => sum + (product.salesCount ?? 0),
          0,
        );
        const viewsCount =
          (store.views ?? 0) +
          onlineProducts.reduce((sum, product) => sum + (product.views ?? 0), 0);
        return { store, productCount: onlineProducts.length, salesCount, viewsCount };
      })
      // Seules les vitrines qui ont au moins un produit en ligne sont listées.
      .filter(({ productCount }) => productCount > 0)
      .sort(
        (a, b) =>
          (b.store.rating ?? 0) - (a.store.rating ?? 0) ||
          b.productCount - a.productCount,
      );
  }, [stores]);

  const buzz = () => {
    try {
      navigator.vibrate?.(12);
    } catch {}
  };

  const getStockFor = (
    product: StorefrontProduct,
    variantId?: string,
  ): number | null => {
    /*
     * Un fichier se vend sans stock : renvoyer « inconnu » (null) évite de
     * bloquer l'achat avec « rupture de stock » et de plafonner la quantité
     * dans le panier. La vente est illimitée par nature.
     */
    if (isDigitalProduct(product)) return null;
    if (variantId && product.variants) {
      const v = product.variants.find((x) => x.id === variantId);
      if (v && typeof v.stock === "number") return v.stock;
    }
    const s = (product as unknown as { stock?: number | null }).stock;
    return typeof s === "number" ? s : null;
  };

  /**
   * Fichier numérique pas encore déposé : la vente reste fermée. L'acheteur
   * n'a pas à payer pour un lien mort (« le vendeur n'a pas encore déposé le
   * fichier »), et le vendeur voit « Fichier manquant » dans son inventaire.
   */
  const digitalFilePending = (product: StorefrontProduct): boolean => {
    if (!isDigitalProduct(product)) return false;
    /*
     * Le moyen de livraison dépend de la nature (`DIGITAL_DELIVERY`) : un
     * fichier attend un dépôt, un accès attend un lien, une licence et un
     * rendez-vous n'attendent rien. La règle était recopiée ici à la main, et
     * un accès sans lien restait vendable jusqu'au refus du serveur.
     */
    const kind = normalizeDigitalKind(
      (product as unknown as { digitalKind?: string | null }).digitalKind,
    );
    return digitalDeliveryPending(kind, {
      file: !!(product as unknown as { digitalFileName?: string | null }).digitalFileName,
      links: !!(product as unknown as { digitalHasLinks?: boolean | null }).digitalHasLinks,
    });
  };

  const addToCart = (
    product: StorefrontProduct,
    variantId?: string,
  ) => {
    /*
     * Un fichier ne s'empile pas dans un panier : tout appel résiduel bascule
     * sur l'achat direct.
     */
    if (isDigitalProduct(product)) {
      openDigitalBuySheet(product);
      return;
    }
    if (digitalFilePending(product)) {
      showStockNotice(`« ${product.name} » : le fichier est en préparation, bientôt disponible.`);
      return;
    }
    const stock = getStockFor(product, variantId);
    if (stock !== null && stock > 0) {
      const vid = variantId || null;
      const currentQty = cart
        .filter(
          (i) =>
            i.product.id === product.id &&
            i.product.storeId === product.storeId &&
            (i.variantId === vid || (!i.variantId && !vid)) &&
            sameSelectedOptions(i.selectedOptions, selectedOptions),
        )
        .reduce((s, i) => s + i.quantity, 0);
      if (currentQty + 1 > stock) {
        showStockNotice(
          `Stock insuffisant pour « ${product.name} » : ${stock} restant${stock > 1 ? "s" : ""}.`,
        );
        return;
      }
    }
    const applyAdd = () => {
      setCart((prev) => {
      const vid = variantId || null;

      const existing = prev.find(
        (item) =>
          item.product.id === product.id &&
          item.product.storeId === product.storeId &&
          (item.variantId === vid || (!item.variantId && !vid)) &&
          sameSelectedOptions(item.selectedOptions, selectedOptions),
      );
      if (existing) {
        return prev.map((item) =>
          item.product.id === product.id &&
          item.product.storeId === product.storeId &&
          (item.variantId === vid || (!item.variantId && !vid)) &&
          sameSelectedOptions(item.selectedOptions, selectedOptions)
            ? { ...item, quantity: item.quantity + 1 }
            : item,
        );
      }

      return [
        ...prev,
        {
          product,
          quantity: 1,
          variantId: vid || undefined,
          selectedOptions,
        },
      ];
    });
    // Le toast affiche le prix réellement ajouté (variante > base)
    const addedVariant =
      variantId && product.variants
        ? product.variants.find((v) => v.id === variantId)
        : null;
      setLastAddedProduct(
        addedVariant ? { ...product, price: addedVariant.price } : product,
      );
      buzz();
      showCartNotif();
      onNotifyCartInterest(product.storeId, product.name);
    };
    // Une seule boutique par panier : toute autre boutique est interceptée et confirmée.
    gateStoreSwitch(product.storeId, product.storeName, applyAdd);
  };

  const buyNow = (
    product: StorefrontProduct,
    variantId?: string,
    options?: Record<string, string>,
  ) => {
    /*
     * Un fichier ne traverse ni panier ni page de coordonnées : la feuille
     * d'achat direct (moyen de paiement + e-mail) règle tout d'un seul geste.
     */
    if (isDigitalProduct(product)) {
      openDigitalBuySheet(product);
      return;
    }
    if (digitalFilePending(product)) {
      showStockNotice(`« ${product.name} » : le fichier est en préparation, bientôt disponible.`);
      return;
    }
    const stock = getStockFor(product, variantId);
    if (stock !== null && stock < 1) {
      showStockNotice(`« ${product.name} » est en rupture de stock.`);
      return;
    }
    const directItem: CartItem = {
      product,
      quantity: 1,
      variantId: variantId || undefined,
      selectedOptions: options,
    };
    /* Achat immédiat d'un produit physique : le panier ne garde que lui. */
    safeNavigate("/cart", {
      action: () => {
        setCart([directItem]);
        setCheckoutStage("shipping");
        setIsAccountView(false);
      },
    });
  };

  /**
   * « Acheter » un fichier : on demande d'abord le moyen de paiement de la
   * boutique. Un fichier offert (0 F) n'a rien à encaisser, il part direct.
   */
  const openDigitalBuySheet = (product: StorefrontProduct) => {
    if (digitalFilePending(product)) {
      showStockNotice(`« ${product.name} » : le fichier est en préparation, bientôt disponible.`);
      return;
    }
    setDigitalBuyTarget(product);
    setDigitalBuyMethods([]);
    setDigitalBuySelection("");
    setDigitalBuyPhase("form");
    setDigitalBuyError(null);
    setDigitalBuyDownloads([]);
    const pendingGateway = pendingDigitalGatewaysRef.current[product.id];
    setDigitalBuyGatewayUrl(pendingGateway?.url || null);
    setDigitalBuyGatewayAmount(pendingGateway?.amount ?? null);
    setDigitalBuyEmbedUrl(null);
    setDigitalBuyFrameBlocked(null);
    setDigitalBuyGatewayLoading(false);
    if (pendingGateway) {
      /*
       * Guichet déjà ouvert : on reprend le paiement au lieu de racheter — et
       * on le réaffiche dans la feuille, sans redemander de clic.
       */
      setDigitalBuyPhase("gateway");
      void embedDigitalGateway(pendingGateway.url);
    }
    directBuyKeyRef.current = newIdempotencyKey();
    /* L'e-mail déjà utilisé est proposé : il ne se ressaisit pas à chaque achat. */
    let remembered = (user?.email || "").trim();
    try {
      remembered =
        (localStorage.getItem(DIGITAL_BUY_EMAIL_KEY) || "").trim() || remembered;
    } catch {}
    if (remembered && !digitalBuyEmail.trim()) setDigitalBuyEmail(remembered);
    /* Fichier offert : rien à encaisser, donc aucun moyen de paiement à charger. */
    /*
     * Les options de l'offre (durées, créneaux, montant libre) sont chargées en
     * même temps que les moyens de paiement : une seule attente pour l'acheteur,
     * et la feuille s'ouvre déjà complète.
     */
    setDigitalOffer(null);
    setDigitalPlanId("");
    setDigitalSlot("");
    setDigitalAmount("");
    setDigitalRentStart("");
    setDigitalAnswers({});
    setDigitalVariantId("");
    loadDigitalOfferOptionsAction(product.id)
      .then((res) => {
        if (!res?.success || !res.options) return;
        setDigitalOffer(res.options);
        const firstPlan = res.options.plans[0];
        if (firstPlan) setDigitalPlanId(firstPlan.id);
        if (res.options.cta === "pay_want") {
          const suggested = Math.max(
            res.options.minPrice,
            Number(product.price) || 0,
          );
          setDigitalAmount(suggested > 0 ? String(suggested) : "");
        }
      })
      .catch(() => undefined);

    /* Offert : rien à encaisser. Un prix libre, lui, demande toujours un
       montant — même quand le prix de référence est à zéro. */
    if ((Number(product.price) || 0) <= 0) {
      setDigitalBuyLoading(false);
      return;
    }
    setDigitalBuyLoading(true);
    fetchStorePaymentMethodsAction([product.storeId])
      .then((res) => {
        const methods = res?.success
          ? (res.methods as Record<string, CheckoutPaymentMethodOption[]>)?.[product.storeId] || []
          : [];
        // Une boutique de fichiers ne vend pas « à la livraison » : le
        // téléchargement resterait fermé.
        const online = methods.filter((method) => method.provider !== "cod");
        setDigitalBuyMethods(online);
        setDigitalBuySelection(online[0]?.provider || "");
      })
      .catch(() => setDigitalBuyMethods([]))
      .finally(() => setDigitalBuyLoading(false));
  };

  /**
   * Affiche le guichet SasPay **dans** la feuille.
   *
   * Appelée automatiquement dans la foulée du premier « Payer » : la commande
   * et la session naissent au même clic, le guichet prend la place du
   * formulaire. Il n'y a donc plus d'écran « Paiement à finaliser » avec un
   * second bouton à presser — un clic, un paiement.
   *
   * Le seul repli est une fenêtre dédiée, et elle s'ouvre **sur un geste** :
   * après deux appels réseau (commande, puis lecture des en-têtes du guichet),
   * un `window.open` automatique serait bloqué par le navigateur. D'où le
   * bouton, qui n'apparaît que si le fournisseur interdit l'encadrement.
   */
  const embedDigitalGateway = async (url: string) => {
    if (!url) return;
    setDigitalBuyGatewayLoading(true);
    setDigitalBuyFrameBlocked(null);
    try {
      const policy = await canEmbedSaspayCheckoutAction(url);
      if (policy.success && policy.frameable) {
        setDigitalBuyEmbedUrl(url);
        return;
      }
      setDigitalBuyFrameBlocked(policy.reason || "encadrement refusé par le guichet");
    } catch {
      setDigitalBuyFrameBlocked("vérification impossible");
    } finally {
      setDigitalBuyGatewayLoading(false);
    }
  };

  /** Repli : fenêtre dédiée ouverte depuis un vrai clic (donc non bloquée). */
  const openDigitalGatewayExternally = () => {
    const target = digitalBuyTarget;
    const url =
      digitalBuyGatewayUrl || (target ? pendingDigitalGatewaysRef.current[target.id]?.url : "") || "";
    if (!url) return;
    const popup = window.open(url, "saspay-checkout", "popup=yes,width=480,height=780");
    if (popup) {
      popup.focus();
      return;
    }
    window.location.assign(url);
  };

  /*
   * Pendant que le guichet est ouvert (dans la feuille ou dans sa fenêtre),
   * on demande au serveur si le paiement est arrivé. Dès qu'il est confirmé,
   * la feuille passe au succès et affiche le fichier — sans que l'acheteur
   * ait à chercher son e-mail.
   */
  useEffect(() => {
    /*
     * Le suivi continue même si l'acheteur revient au résumé : le paiement peut
     * aboutir pendant qu'il relit sa commande, et la feuille doit basculer sur
     * le fichier sans qu'il ait à rouvrir le guichet.
     */
    if (digitalBuyPhase === "success" || digitalBuyPhase === "paying" || digitalBuyPhase === "error") return;
    const target = digitalBuyTarget;
    const gateway = target ? pendingDigitalGatewaysRef.current[target.id] : undefined;
    if (!target || !gateway?.orderId || !gateway?.token) return;
    let cancelled = false;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = async () => {
      if (cancelled) return;
      attempts += 1;
      try {
        const res = await refreshStorePaymentAction(gateway.orderId, gateway.token);
        if (cancelled) return;
        if (res.success && String(res.status || "").toUpperCase() === "PAID") {
          const owned = await loadOwnedDigitalAction([target.id]).catch(() => null);
          if (cancelled) return;
          const token = owned?.owned?.[target.id];
          if (token) {
            setOwnedDigital((previous) => ({ ...previous, [target.id]: token }));
            setDigitalBuyDownloads([
              {
                token,
                orderId: gateway.orderId,
                storeId: target.storeId,
                fileName: null,
                productName: target.name,
              },
            ]);
          }
          delete pendingDigitalGatewaysRef.current[target.id];
          setDigitalBuyEmbedUrl(null);
          setDigitalBuyGatewayUrl(null);
          setDigitalBuyGatewayAmount(null);
          setDigitalBuyPhase("success");
          playSuccessSound();
          return;
        }
      } catch {
        // Un échec ponctuel (réseau, guichet lent) ne doit pas arrêter le suivi.
      }
      if (!cancelled && attempts < 150) timer = setTimeout(tick, 4000);
    };

    timer = setTimeout(tick, 2500);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [digitalBuyPhase, digitalBuyTarget]);

  const confirmDigitalBuy = async () => {
    const target = digitalBuyTarget;
    if (!target) return;
    if (digitalBuyPhase === "paying") return;

    const email = digitalBuyEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setDigitalBuyError(
        "Saisissez l’adresse e-mail qui recevra votre accès.",
      );
      return;
    }
    /*
     * Prix réellement dû : celui de la formule choisie, ou le montant libre
     * saisi. Le serveur le recalcule de toute façon — ici, c'est pour savoir
     * s'il y a quelque chose à encaisser (et pour l'afficher juste).
     */
    const kind = normalizeDigitalKind(digitalOffer?.kind);
    const selectedPlan = digitalOffer?.plans.find((plan) => plan.id === digitalPlanId) || null;
    const freeWanted = digitalOffer?.cta === "pay_want";
    const amountValue = Number(digitalAmount);
    const chosenVariant =
      digitalOffer?.variants.find((variant) => variant.id === digitalVariantId) || null;
    const price = freeWanted
      ? Number.isFinite(amountValue)
        ? amountValue
        : 0
      : selectedPlan
        ? selectedPlan.price
        : chosenVariant
          ? chosenVariant.price
          : Number(target.price) || 0;

    if (freeWanted) {
      const minimum = digitalOffer?.minPrice || 0;
      if (!Number.isFinite(amountValue) || amountValue <= 0) {
        setDigitalBuyError("Indiquez le montant que vous souhaitez payer.");
        return;
      }
      if (minimum > 0 && amountValue < minimum) {
        setDigitalBuyError(
          `Le montant minimum est de ${formatPriceLabel(minimum)}.`,
        );
        return;
      }
    }
    if (digitalOffer?.variants.length && !digitalVariantId) {
      setDigitalBuyError("Choisissez une version pour continuer.");
      return;
    }
    if (kind === "booking" && digitalOffer?.slots.length && !digitalSlot) {
      setDigitalBuyError("Choisissez un créneau pour continuer.");
      return;
    }
    if (
      (kind === "access" || kind === "rental") &&
      digitalOffer?.plans.length &&
      !digitalPlanId
    ) {
      setDigitalBuyError("Choisissez une formule pour continuer.");
      return;
    }
    if (kind === "rental" && !digitalRentStart) {
      setDigitalBuyError("Choisissez la date de début de la location.");
      return;
    }
    if (kind === "rental" && digitalRentStart < new Date().toISOString().slice(0, 10)) {
      setDigitalBuyError("La location ne peut pas commencer dans le passé.");
      return;
    }
    const missingQuestion = (digitalOffer?.questions || []).find(
      (question) => question.required && !(digitalAnswers[question.label] || "").trim(),
    );
    if (missingQuestion) {
      setDigitalBuyError(`Répondez à « ${missingQuestion.label} ».`);
      return;
    }
    if (kind === "license" && digitalOffer && digitalOffer.licenseStock <= 0) {
      setDigitalBuyError(
        "Aucune clé n’est disponible pour le moment. Écrivez à la boutique.",
      );
      return;
    }

    const free = price <= 0 && !freeWanted;
    const provider = free ? "" : digitalBuySelection;
    if (!free && !provider) {
      setDigitalBuyError("Choisissez un moyen de paiement pour continuer.");
      return;
    }
    if (!countryGate.allowed) {
      setDigitalBuyError(
        "Le paiement n’est pas disponible depuis votre pays. Aucune somme n’a été prélevée.",
      );
      return;
    }

    setDigitalBuyPhase("paying");
    setDigitalBuyError(null);

    /*
     * Le paiement est demandé ici même, dans la feuille : le guichet du
     * fournisseur s'ouvre sur ce geste, sans page de coordonnées ni écran
     * récapitulatif. L'e-mail fourni part avec la commande, c'est lui qui
     * reçoit le lien de téléchargement.
     */
    const result = await placeOrder({
      items: [
        {
          product: target,
          quantity: 1,
          digital: {
            planId: digitalPlanId || null,
            slotAt: digitalSlot || null,
            amount: freeWanted ? amountValue : undefined,
            rentalStartAt: kind === "rental" && digitalRentStart ? digitalRentStart : undefined,
            variantId: digitalVariantId || null,
            answers: Object.entries(digitalAnswers)
              .filter(([, answer]) => answer.trim() !== "")
              .map(([label, answer]) => ({ label, answer: answer.trim() })),
          },
        },
      ],
      customer: {
        name: (customerInfo.name || "").trim() || email.split("@")[0],
        email,
        phone: (customerInfo.phone || "").replace(/\s/g, ""),
      },
      selections: provider ? { [target.storeId]: provider } : {},
      promo: null,
      baseTotal: price,
      shipping: 0,
      idempotencyKey: directBuyKeyRef.current,
    });

    if (!result.success) {
      setDigitalBuyPhase("error");
      setDigitalBuyError(result.error);
      /*
       * « Répondez à… » alors que la réponse est là : la feuille travaille sur
       * une liste de questions plus ancienne que celle enregistrée. On recharge
       * les options pour afficher les questions réelles, au lieu de laisser
       * l'acheteur devant un refus qu'il ne peut pas corriger.
       */
      if (result.error?.includes("Répondez à")) {
        loadDigitalOfferOptionsAction(target.id)
          .then((res) => {
            if (res?.success && res.options) setDigitalOffer(res.options);
          })
          .catch(() => undefined);
      }
      return;
    }

    const downloads = Array.isArray(result.response?.downloads)
      ? result.response.downloads
      : [];
    const payments = Array.isArray(result.response?.payments)
      ? result.response.payments
      : [];
    /*
     * SasPay (et tout guichet hébergé) ne passe pas par un widget : la
     * commande est créée puis l'acheteur est envoyé sur le guichet. Sans ce
     * contrôle, l'écran annonçait « Paiement confirmé » — et proposait le
     * téléchargement — alors qu'aucun franc n'avait été débité.
     *
     * Seul un paiement effectivement encaissé ouvre la phase de succès.
     */
    const unpaidPayment = unsettledStorePayments(payments)[0];
    if (unpaidPayment) {
      setDigitalBuyPhase(unpaidPayment.checkoutUrl ? "gateway" : "error");
      setDigitalBuyGatewayUrl(unpaidPayment.checkoutUrl || null);
      if (unpaidPayment.checkoutUrl) {
        pendingDigitalGatewaysRef.current[target.id] = {
          url: unpaidPayment.checkoutUrl,
          amount: Number(unpaidPayment.amount) || price,
          // Nécessaires pour interroger le guichet pendant le paiement.
          orderId: unpaidPayment.orderId,
          token: unpaidPayment.token,
        };
        setDigitalBuyGatewayAmount(Number(unpaidPayment.amount) || price);
        /*
         * Le clic sur « Payer » vaut ouverture du guichet : la feuille bascule
         * directement sur le paiement, sans étape intermédiaire.
         */
        setDigitalBuyEmbedUrl(null);
        void embedDigitalGateway(unpaidPayment.checkoutUrl);
      }
      setDigitalBuyError(
        unpaidPayment.checkoutUrl
          ? null
          : unpaidPayment.error ||
            "Le paiement n’a pas abouti : rien n’a été débité. Réessayez ou choisissez un autre moyen de paiement.",
      );
      return;
    }

    const paidDownloads = downloads;
    setDigitalBuyDownloads(paidDownloads);
    /*
     * Le fichier vient d'être payé sur cet appareil : la fiche passe tout de
     * suite en « Télécharger » (même si la confirmation du fournisseur arrive
     * par webhook un peu plus tard, le jeton est déjà créé).
     */
    const purchasedToken = paidDownloads.find((download) => download?.token)?.token;
    if (purchasedToken) setOwnedDigital((previous) => ({ ...previous, [target.id]: purchasedToken }));
    delete pendingDigitalGatewaysRef.current[target.id];
    setDigitalBuyGatewayAmount(null);
    setDigitalBuyPhase("success");
    playSuccessSound();
    /* Commande enregistrée : l'achat suivant repart sur une clé neuve. */
    directBuyKeyRef.current = newIdempotencyKey();
    try {
      localStorage.setItem(DIGITAL_BUY_EMAIL_KEY, email);
    } catch {}
  };

  /** Achat direct depuis une vignette : la feuille s'ouvre pour un fichier. */
  const requestPurchase = (
    product: StorefrontProduct,
    variantId?: string,
    options?: Record<string, string>,
  ) => {
    if (isDigitalProduct(product)) {
      openDigitalBuySheet(product);
      return;
    }
    buyNow(product, variantId, options);
  };

  const handleCardAddToCart = (p: Product) => addToCart(p as StorefrontProduct);

  /** Achat direct depuis l'accueil classé (vignettes `HomeProduct`). */
  const handleHomeBuyNow = (product: HomeProduct) =>
    handleCardBuyNow(product as unknown as Product);

  const handleCardBuyNow = (p: Product) => {
    const product = p as StorefrontProduct;
    if (isDigitalProduct(product)) {
      // Un fichier déjà payé par ce visiteur ne se rachète pas.
      const ownedToken = ownedDigital[product.id];
      if (ownedToken) {
        safeNavigate(`${digitalDownloadPath(ownedToken)}?telecharger=1`);
        return;
      }
      openDigitalBuySheet(product);
      return;
    }
    buyNow(product);
  };

  const addWholesaleToCart = (
    product: StorefrontProduct,
    minQty?: number,
    variantId?: string | null,
  ) => {
    const qty =
      minQty ||
      (product.wholesaleTiers && product.wholesaleTiers.length > 0
        ? Math.min(...product.wholesaleTiers.map((t) => t.minQty))
        : Number(product.wholesaleMinQty)) ||
      1;
    // Le stock doit être lu sur la variante choisie : sinon on autorise
    // l'achat d'un gros lot à partir du stock global du produit.
    const stock = getStockFor(product, variantId ?? undefined);
    if (stock !== null && stock < 1) {
      showStockNotice(`« ${product.name} » est en rupture de stock.`);
      return;
    }
    if (stock !== null && qty > stock) {
      showStockNotice(
        `Stock insuffisant pour « ${product.name} » : ${stock} disponible${stock > 1 ? "s" : ""} pour ce palier de ${qty}.`,
      );
      return;
    }
    const effectiveQty = qty;
    const applyAdd = () => {
    setCart((prev) => {
      const lineKey = (item: CartItem) =>
        `${item.product.id}::${item.product.storeId}::${item.variantId ?? 'base'}::${JSON.stringify(item.selectedOptions ?? {})}`;
      const key = `${product.id}::${product.storeId}::${variantId ?? 'base'}::${JSON.stringify(selectedOptions ?? {})}`;
      const existing = prev.find((item) => lineKey(item) === key);
      if (existing) {
        return prev.map((item) =>
          lineKey(item) === key
            ? {
                ...item,
                quantity: Math.max(item.quantity, effectiveQty),
              }
            : item,
        );
      }
      return [
        ...prev,
        {
          product,
          quantity: effectiveQty,
          variantId: variantId ?? undefined,
          selectedOptions,
        },
      ];
    });
    setLastAddedProduct(product);
    buzz();
    showCartNotif();
    setCheckoutStage("cart"); // Go straight to cart to see savings
    // Alert the store owner
    onNotifyCartInterest(product.storeId, product.name);
    };
    gateStoreSwitch(product.storeId, product.storeName, applyAdd);
  };

  const handleBulkAddToCart = useCallback(
    (items: Array<{ product: Product & { storeId: string; storeName: string; storeSlug?: string }; quantity: number }>) => {
      const clippedItems = items.map((item, idx) => {
        const sp = item.product as StorefrontProduct;
        const stock = getStockFor(sp);
        const original = items[idx].quantity;
        const effective = stock !== null && stock > 0 ? Math.min(original, stock) : stock === 0 ? 0 : original;
        return { ...item, product: sp, quantity: effective, clipped: stock !== null && effective < original };
      });
      const firstClipped = clippedItems.find((i) => i.clipped);
      if (firstClipped) {
        const stock = getStockFor(firstClipped.product as StorefrontProduct);
        showStockNotice(
          `Quantité limitée pour « ${firstClipped.product.name} » : ${stock} restant${(stock ?? 0) > 1 ? "s" : ""}.`,
        );
      }
      // Une seule boutique par panier : on ne fusionne que la boutique
      // la plus représentée des articles bulk (les autres sont écartées).
      const storeCounts = new Map<string, number>();
      for (const item of clippedItems) {
        const sid = item.product.storeId;
        if (sid) storeCounts.set(sid, (storeCounts.get(sid) ?? 0) + 1);
      }
      let dominantStoreId: string | undefined;
      let dominantCount = 0;
      for (const [sid, n] of storeCounts) {
        if (n > dominantCount) {
          dominantCount = n;
          dominantStoreId = sid;
        }
      }
      const scoped = dominantStoreId
        ? clippedItems.filter((item) => item.product.storeId === dominantStoreId)
        : clippedItems;
      if (scoped.length !== clippedItems.length) {
        showStockNotice(
          "Une seule boutique par panier — les articles des autres boutiques ont été ignorés.",
        );
      }
      const dominantStoreName = scoped[0]?.product.storeName;
      const applyBulk = () => {
        setCart((prev) => {
          const next = [...prev];
          for (const item of scoped) {
            if (item.quantity <= 0) continue;
            const sp = item.product as StorefrontProduct;
            const idx = next.findIndex(
              (i) =>
                i.product.id === sp.id &&
                i.product.storeId === sp.storeId &&
                !i.variantId,
            );
            if (idx >= 0) {
              next[idx] = {
                ...next[idx],
                quantity: Math.min(next[idx].quantity + item.quantity, getStockFor(sp) ?? Infinity),
              };
            } else {
              next.push({
                product: sp,
                quantity: item.quantity,
              });
            }
          }
          return next;
        });
        if (items.length > 0) {
          setLastAddedProduct(items[0].product as StorefrontProduct);
          buzz();
          showCartNotif();
        }
      };
      gateStoreSwitch(dominantStoreId, dominantStoreName, applyBulk);
    },
    // `showStockNotice` est utilisé dans la branche d'alerte de stock : sans
    // lui, une fermeture de `showCartNotif` obsolète restait capturée.
    [buzz, showCartNotif, showStockNotice, gateStoreSwitch],
  );

  const removeFromCart = (
    productId: string,
    storeId: string,
    variantId?: string,
  ) => {
    setCart((prev) =>
      prev.filter(
        (item) =>
          !(
            item.product.id === productId &&
            item.product.storeId === storeId &&
            item.variantId === variantId
          ),
      ),
    );
  };

  const updateQuantity = (
    productId: string,
    storeId: string,
    delta: number,
    variantId?: string,
  ) => {
    const target = cart.find(
      (item) =>
        item.product.id === productId &&
        item.product.storeId === storeId &&
        item.variantId === variantId,
    );
    if (target && delta > 0) {
      const stock = getStockFor(target.product, target.variantId);
      // La garde doit porter sur `stock === 0` aussi. Avec `stock > 0` dans la
      // condition, un article tombé en rupture n'était plus bloqué et le client
      // pouvait monter la quantité au-dessus du stock disponible.
      if (stock !== null && target.quantity + delta > stock) {
        showStockNotice(
          stock <= 0
            ? `« ${target.product.name} » n'est plus disponible.`
            : `Stock insuffisant pour « ${target.product.name} » : ${stock} restant${stock > 1 ? "s" : ""}.`,
        );
        return;
      }
    }
    setCart((prev) =>
      prev.map((item) => {
        if (
          item.product.id === productId &&
          item.product.storeId === storeId &&
          item.variantId === variantId
        ) {
          const newQ = Math.max(1, item.quantity + delta);
          return { ...item, quantity: newQ };
        }
        return item;
      }),
    );
  };

  /*
   * Frais de livraison affichés : la somme de ce que le serveur a chiffré pour
   * chaque boutique du panier. Tant que le devis n'est pas revenu, on affiche
   * 0 — le total envoyé au paiement est de toute façon recalculé côté serveur.
   */
  const shippingCost = useMemo(
    () =>
      Object.values(deliveryFees).reduce(
        (sum, fee) => sum + (Number.isFinite(Number(fee)) ? Number(fee) : 0),
        0,
      ),
    [deliveryFees],
  );
  const [deliveryQuoteError, setDeliveryQuoteError] = useState("");

  const getEffectiveItemPrice = useCallback((item: CartItem) => {
    const { product, quantity, variantId } = item;

    // If variant selected, use its price
    let basePrice = Number(product.price);
    if (variantId && product.variants) {
      const variant = product.variants.find((v) => v.id === variantId);
      if (variant) basePrice = Number(variant.price);
    }

    // Tiered wholesale pricing
    if (product.wholesaleTiers && product.wholesaleTiers.length > 0) {
      const sortedTiers = [...product.wholesaleTiers].sort((a, b) => b.minQty - a.minQty);
      const matched = sortedTiers.find((t) => quantity >= t.minQty);
      if (matched) return getTierUnitPrice(matched, basePrice);
    }

    // Legacy single wholesale tier
    if (
      product.wholesalePrice &&
      product.wholesaleMinQty &&
      quantity >= product.wholesaleMinQty
    ) {
      return getTierUnitPrice({ minQty: product.wholesaleMinQty, price: Number(product.wholesalePrice) }, basePrice);
    }
    return basePrice;
  }, []);

  /** Articles réellement en cours de commande. */
  const checkoutCart = cart;

  const baseCartTotal = Math.max(
    0,
    cart.reduce(
      (sum, item) => sum + getEffectiveItemPrice(item) * (item.quantity || 1),
      0,
    ),
  );

  // Calculate discount only for products from the store that has the coupon
  const discountAmount = promoApplied
    ? cart
        .filter((item) => item.product.storeId === promoApplied.store_id)
        .reduce(
          (sum, item) =>
            sum + getEffectiveItemPrice(item) * (item.quantity || 1),
          0,
        ) *
      (promoApplied.discount_pct / 100)
    : 0;
  const cartTotal = baseCartTotal - discountAmount + shippingCost;
  const cartItemsCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  /** Mêmes calculs, sur les articles réellement en cours de commande. */
  const checkoutBaseTotal = Math.max(
    0,
    checkoutCart.reduce(
      (sum, item) => sum + getEffectiveItemPrice(item) * (item.quantity || 1),
      0,
    ),
  );
  const checkoutDiscountAmount = promoApplied
    ? checkoutCart
        .filter((item) => item.product.storeId === promoApplied.store_id)
        .reduce(
          (sum, item) => sum + getEffectiveItemPrice(item) * (item.quantity || 1),
          0,
        ) *
      (promoApplied.discount_pct / 100)
    : 0;
  const checkoutTotal = checkoutBaseTotal - checkoutDiscountAmount + shippingCost;
  const checkoutItemsCount = checkoutCart.reduce((sum, item) => sum + (item.quantity || 1), 0);

  /** Boutiques réellement présentes dans le panier. */
  const cartStoreIds = useMemo(
    () =>
      Array.from(
        new Set(checkoutCart.map((item) => item.product?.storeId).filter(Boolean)),
      ) as string[],
    [checkoutCart],
  );

  /*
   * Options de livraison des boutiques du panier (villes, tarifs, délais).
   * Chargées une fois par panier : ce sont des données publiques et rarement
   * modifiées. La première fois, on présélectionne la livraison pour les
   * boutiques qui la proposent, sinon le retrait.
   */
  useEffect(() => {
    if (cartStoreIds.length === 0) return;
    let cancelled = false;
    void (async () => {
      const result = await fetchCartDeliveryOptionsAction(cartStoreIds);
      if (cancelled || !result.success || !result.options) return;
      const options = result.options;
      setStoreDeliveryOptions(options);
      setStoreFulfillment((previous) => {
        const next = { ...previous };
        for (const storeId of cartStoreIds) {
          if (next[storeId]) continue;
          const option = options[storeId];
          next[storeId] =
            option?.deliveryEnabled && option.cities.length > 0 ? "DELIVERY" : "PICKUP";
        }
        return next;
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [cartStoreIds]);

  /*
   * Devis serveur des frais. On ne calcule RIEN ici : le serveur applique la
   * zone, le seuil de gratuité et les minimums de panier. Un léger différé
   * évite un appel par frappe pendant la saisie de la ville.
   */
  useEffect(() => {
    if (checkoutStage !== "shipping" && checkoutStage !== "payment") return;
    if (checkoutCart.length === 0) return;

    let cancelled = false;
    const order: Record<
      string,
      {
        items: Array<Record<string, unknown>>;
        subtotal: number;
        total: number;
        fulfillment?: "PICKUP" | "DELIVERY";
      }
    > = {};
    for (const item of checkoutCart) {
      const storeId = item.product?.storeId;
      if (!storeId) continue;
      if (!order[storeId]) {
        order[storeId] = {
          items: [],
          subtotal: 0,
          total: 0,
          fulfillment: storeFulfillment[storeId] || "PICKUP",
        };
      }
      order[storeId].items.push({
        product: { id: item.product.id, price: Number(item.product.price) },
        price: getEffectiveItemPrice(item),
        quantity: item.quantity,
        variantId: item.variantId ?? null,
        selectedOptions: item.selectedOptions ?? null,
      });
    }

    const timer = setTimeout(() => {
      void (async () => {
        const result = await quoteCartTotalsAction(order, customerInfo);
        if (cancelled) return;
        if (!result.success || !result.stores) {
          setDeliveryQuoteError(result.error || "");
          return;
        }
        setDeliveryQuoteError("");
        setDeliveryFees(
          Object.fromEntries(result.stores.map((entry) => [entry.storeId, entry.shipping])),
        );
      })();
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [checkoutStage, checkoutCart, customerInfo, storeFulfillment, getEffectiveItemPrice]);

  // Économies réalisées grâce aux tarifs de gros (hors coupon).
  // La référence est le prix de la variante si elle est choisie : sinon une
  // ligne à variante afficherait un « gain » négatif (prix de variante plus
  // bas que le prix de base du produit) et serait exclue du calcul.
  const referenceItemPrice = useCallback((item: CartItem) => {
    if (item.variantId && item.product.variants) {
      const variant = item.product.variants.find((v) => v.id === item.variantId);
      if (variant) return Number(variant.price);
    }
    return Number(item.product.price);
  }, []);

  const checkoutWholesaleSavings = checkoutCart.reduce((sum, item) => {
    const saved =
      (referenceItemPrice(item) - getEffectiveItemPrice(item)) *
      (item.quantity || 1);
    return sum + (saved > 0 ? saved : 0);
  }, 0);
  // Sous-total au prix de détail : les remises (gros puis coupon) s'affichent
  // ensuite et l'arithmétique du récapitulatif reste exacte.
  const checkoutRetailTotal = checkoutBaseTotal + checkoutWholesaleSavings;

  const handlePromoApply = async () => {
    const inputCode = promoCodeInput.trim().toUpperCase();
    setIsApplyingPromo(true);

    try {
      await new Promise((r) => setTimeout(r, 600)); // Dynamic feel
      const matchedCoupon = coupons.find(
        (c) => c.code === inputCode && c.active,
      );

        if (matchedCoupon) {
          // La remise ne porte que sur les lignes de la boutique du coupon.
          // Sans cette vérification, un code valide mais absent du panier est
          // annoncé « appliqué » alors que le total ne bouge pas.
          const eligible = cart.some(
            (item) => item.product.storeId === matchedCoupon.store_id,
          );
          if (!eligible) {
            setPromoCodeInput("");
            localNotify(
              "Ce code promo s'applique à une boutique qui n'est pas dans votre panier.",
              "error",
            );
            return;
          }
          setPromoApplied({ ...matchedCoupon });
          setPromoCodeInput("");
          localNotify(
            `Code promo appliqué: ${matchedCoupon.discount_pct}% de réduction!`,
            "success",
          );
        } else if (coupons.length === 0) {
        localNotify(
          "Aucun code promo disponible pour cette boutique.",
          "error",
        );
      } else {
        localNotify("Ce code promo n'existe pas pour cette boutique.", "error");
      }
    } catch {
      localNotify("Erreur lors de l'application du code promo.", "error");
    } finally {
      setIsApplyingPromo(false);
    }
  };

  /**
   * Cœur commun des deux tunnels : devis serveur, guichet du fournisseur, puis
   * création de la commande avec la preuve de paiement.
   *
   * Aucun écran ici : le panier et l'achat direct d'un fichier posent leur
   * propre confirmation. Rien n'est enregistré si un paiement échoue.
   */
  const placeOrder = async (params: {
    items: CartItem[];
    customer: {
      name?: string;
      email?: string;
      phone?: string;
      address?: string;
      city?: string;
    };
    selections: Record<string, string>;
    promo: Coupon | null;
    baseTotal: number;
    shipping: number;
    idempotencyKey: string;
  }): Promise<
    | {
        success: true;
        response: Awaited<ReturnType<typeof onMarketplaceCheckout>>;
        ordersData: Record<string, CheckoutStoreOrderDraft>;
      }
    | { success: false; error: string }
  > => {
    const { items, customer, selections, promo, baseTotal, shipping } = params;
    if (!isOnline) {
      return {
        success: false,
        error:
          "Pas de connexion Internet : la commande n'a pas été envoyée. Réessayez une fois reconnecté.",
      };
    }

    const ordersData: Record<string, CheckoutStoreOrderDraft> = {};
    items.forEach((item) => {
      if (!ordersData[item.product.storeId]) {
        ordersData[item.product.storeId] = {
          items: [],
          subtotal: 0,
          total: 0,
        };
      }
      ordersData[item.product.storeId].items.push({
        product: item.product,
        quantity: item.quantity,
        price: getEffectiveItemPrice(item),
        variantId: item.variantId ?? null,
        selectedOptions: item.selectedOptions ?? null,
        digital: item.digital ?? null,
      });
    });
    Object.keys(ordersData).forEach((storeId) => {
      const storeOrder = ordersData[storeId];
      storeOrder.subtotal = storeOrder.items.reduce((sum, i) => {
        const price = getEffectiveItemPrice(i as CartItem);
        return sum + price * i.quantity;
      }, 0);
      // Only apply discount to the store that has the coupon
      storeOrder.discountAmount =
        promo && promo.store_id === storeId
          ? storeOrder.subtotal * (promo.discount_pct / 100)
          : 0;
      storeOrder.promoCode =
        promo && promo.store_id === storeId
          ? promo.code
          : undefined;
      const discountedSubtotal =
        storeOrder.subtotal - storeOrder.discountAmount;
      const proportionalShipping =
        baseTotal > 0
          ? (storeOrder.subtotal / baseTotal) * shipping
          : 0;
      storeOrder.shippingCost = proportionalShipping;
      storeOrder.total = discountedSubtotal + proportionalShipping;
      // Un moyen de paiement par boutique (choix de l'étape paiement).
      storeOrder.paymentMethod = selections[storeId] || "cod";
      /*
       * Livraison ou retrait, boutique par boutique. C'est un **souhait** : le
       * serveur vérifie la zone, recalcule les frais et refuse la commande si
       * la ville n'est pas desservie. L'écran n'envoie jamais de montant.
       */
      storeOrder.fulfillment = storeFulfillment[storeId] || "PICKUP";
    });

    // ------------------------------------------------------------------
    // Flux « paiement avant commande »
    // Un panier 100 % paiement à la livraison part tel quel. Si au moins
    // une boutique est réglée en ligne, le client paie AVANT la création :
    // devis serveur (montants canoniques), widgets fournisseurs, puis envoi
    // des preuves revérifiées côté serveur avant toute écriture. Rien
    // n'est enregistré si un paiement échoue ou est annulé.
    // ------------------------------------------------------------------
    // Motif concret d'échec du guichet, remonté tel quel dans le message
    // affiché (sans lui, l'acheteur ne voit qu'un message générique).
    let widgetFailureReason: string | null = null;
    const widgetProviders = new Set(["kkiapay", "fedapay", "feexpay"]);
    const onlineStoreIds = Object.keys(ordersData).filter((storeId) =>
      widgetProviders.has(selections[storeId] || "cod"),
    );
    const customerPayload = {
      ...customer,
      phone: (customer.phone || "").replace(/\s/g, ""),
      address: [customer.address, customer.city]
        .filter(Boolean)
        .join(", "),
    };
    const widgetEmail =
      (customer.email || user?.email || "").trim() || "client@posmarket.com";
    const widgetNameParts = (customer.name || "").trim().split(/\s+/).filter(Boolean);
    const widgetFirstName = widgetNameParts[0] || "Client";
    const widgetLastName = widgetNameParts.slice(1).join(" ") || "PosMarket";

    const openProviderWidget = (
      storeQuote: {
        provider: string;
        amount: number;
        publicKey: string;
        shopId?: string;
        env?: "sandbox" | "live";
      },
      partnerId: string,
    ): Promise<string | null> =>
      new Promise((resolve) => {
        if (storeQuote.provider === "kkiapay") {
          kkiapay.openWidget({
            amount: storeQuote.amount,
            key: storeQuote.publicKey,
            sandbox: storeQuote.env === "sandbox",
            partnerId,
            name: (customer.name || "").trim() || "Client PosMarket",
            email: widgetEmail,
            phone: customerPayload.phone,
            onSuccess: (transactionId) =>
              resolve(String(transactionId || "").trim() || null),
            onFailed: (err) => {
              widgetFailureReason = widgetErrorReason(
                err,
                "Paiement Kkiapay non finalisé — aucune commande n'a été créée.",
              );
              resolve(null);
            },
          });
          return;
        }
        if (storeQuote.provider === "fedapay") {
          fedapay.openWidget({
            publicKey: storeQuote.publicKey,
            amount: storeQuote.amount,
            description: "Commande PosMarket",
            environment: storeQuote.env === "sandbox" ? "sandbox" : "live",
            customer: {
              email: widgetEmail,
              firstname: widgetFirstName,
              lastname: widgetLastName,
            },
            onSuccess: (tx) => {
              const reference = tx?.id
                ? String(tx.id)
                : String(tx?.reference || "");
              resolve(reference.trim() || null);
            },
            onFailed: (err) => {
              widgetFailureReason = widgetErrorReason(
                err,
                "Paiement FedaPay non finalisé — aucune commande n'a été créée.",
              );
              resolve(null);
            },
          });
          return;
        }
        if (storeQuote.provider === "feexpay") {
          // Monté hors écran, le guichet s'ouvre via l'événement
          // `feexpay:trigger` (React SDK officiel v2 : l'hôte suit le mode —
          // sandbox-api.feexpay.me en SANDBOX, api-v2.feexpay.me en LIVE).
          setFeexpayAttempt({
            key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            shopId: storeQuote.shopId || "",
            token: storeQuote.publicKey,
            amount: storeQuote.amount,
            mode: storeQuote.env === "sandbox" ? "SANDBOX" : "LIVE",
            description: "Commande PosMarket",
            callbackInfo: partnerId,
            firstName: widgetFirstName,
            email: widgetEmail,
            onSettled: (reference, reason) => {
              // Laisser le SDK refermer ses fenêtres avant de le démonter :
              // le désinstaller en plein setState interne casse l'écran.
              window.setTimeout(() => setFeexpayAttempt(null), 120);
              if (!reference) {
                if (reason === "dismissed") {
                  widgetFailureReason =
                    "Paiement FeexPay annulé — aucune commande n'a été créée.";
                } else if (reason === "open_timeout") {
                  widgetFailureReason =
                    "Impossible d'ouvrir le guichet FeexPay — vérifiez l'identifiant boutique et la clé API (et leur mode LIVE/SANDBOX).";
                } else {
                  widgetFailureReason = reason
                    ? `Paiement FeexPay non abouti — ${reason}`
                    : "Paiement FeexPay non finalisé — aucune commande n'a été créée.";
                }
              }
              resolve(reference);
            },
          });
          return;
        }
        resolve(null);
      });

    let response: Awaited<ReturnType<typeof onMarketplaceCheckout>>;
          if (onlineStoreIds.length > 0) {
            // Le module du fournisseur doit être chargé AVANT d'ouvrir le
            // widget : sinon il ne s'ouvre pas et le paiement échoue en silence.
            const needsKkiapay = onlineStoreIds.some(
              (storeId) =>
                (selections[storeId] || "cod") === "kkiapay" &&
                !kkiapay.ready,
            );
            const needsFedapay = onlineStoreIds.some(
              (storeId) =>
                (selections[storeId] || "cod") === "fedapay" &&
                !fedapay.ready,
            );
            if (needsKkiapay || needsFedapay) {
              return {
                success: false,
                error:
                  "Le module de paiement se charge encore. Réessayez dans un instant.",
              };
            }
            // Devis serveur : montants canoniques et clés publiques, sans
            // aucune écriture. C'est exactement ce devis qui est facturé.
            const quote = await quoteCheckoutAction(
              ordersData,
              customerPayload,
              params.idempotencyKey,
            );
            if (!quote?.success) {
              return {
                success: false,
                error: quote?.error || "Impossible de préparer le paiement.",
              };
            }
            const proofs: Array<{
              storeId: string;
              provider: string;
              reference: string;
            }> = [];
            for (const storeQuote of quote.stores) {
              const reference = await openProviderWidget(
                storeQuote,
                quote.partnerId || params.idempotencyKey,
              );
              if (!reference) {
                // Aucun enregistrement n'a eu lieu : le panier est conservé.
                return {
                  success: false,
                  error:
                    widgetFailureReason ||
                    "Paiement non finalisé — aucune commande n'a été créée.",
                };
              }
              proofs.push({
                storeId: storeQuote.storeId,
                provider: storeQuote.provider,
                reference,
              });
            }
            // Les preuves sont renvoyées puis revérifiées côté serveur
            // (fournisseur, montant, référence) AVANT la moindre écriture :
            // en cas d'échec, aucune commande n'est créée.
            response = await onMarketplaceCheckout(
              ordersData,
              customerPayload,
              params.idempotencyKey,
              proofs,
            );
          } else {
            response = await onMarketplaceCheckout(
              ordersData,
              customerPayload,
              params.idempotencyKey,
            );
          }

    return { success: true, response, ordersData };
  };

  const handleCheckoutSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // Double appui / double envoi : on ignore tout envoi déjà en cours (le
    // serveur déduplique aussi, mais mieux vaut ne rien renvoyer du tout).
    if (isCheckoutSubmitting) return;
    if (checkoutStage === "shipping") {
      if (!countryGate.allowed) {
        setCheckoutStage("blocked");
        return;
      }
      const nameValid = Boolean(customerInfo.name?.trim());
      const phoneFilled = Boolean(customerInfo.phone);
      const phoneValid = phoneFilled && isValidPhoneNumber(customerInfo.phone);
      if (!nameValid) {
        localNotify("Veuillez renseigner votre nom complet avant de continuer.", "error");
        return;
      }
      if (!phoneValid) {
        const example = phoneFilled
          ? `Numéro invalide. Ex : ${parsePhoneNumber(customerInfo.phone).country.placeholder}.`
          : "Veuillez saisir votre numéro de téléphone.";
        localNotify(example, "error");
        return;
      }
      /*
       * Livraison : sans adresse ni ville, le vendeur ne peut pas partir. On
       * bloque ici plutôt que de laisser le serveur refuser la commande après
       * une attente de plusieurs secondes.
       */
      const deliveringStores = cartStoreIds.filter(
        (storeId) => (storeFulfillment[storeId] || "PICKUP") === "DELIVERY",
      );
      if (deliveringStores.length > 0) {
        if ((customerInfo.address || "").trim().length < 5) {
          localNotify("Indiquez votre adresse de livraison.", "error");
          return;
        }
        if (!(customerInfo.city || "").trim()) {
          localNotify("Indiquez votre ville pour la livraison.", "error");
          return;
        }
      }
      handleStageChange("payment");
    } else if (checkoutStage === "payment") {
      if (!countryGate.allowed) {
        setCheckoutStage("blocked");
        return;
      }
      /*
       * Plafond du paiement à la livraison : vérifié ici, boutique par
       * boutique, avant l'envoi. Le serveur applique la même règle ; ce
       * contrôle évite juste au client d'attendre pour un refus prévisible.
       */
      for (const storeId of cartStoreIds) {
        const provider = storePaymentSelections[storeId] || "cod";
        if (provider !== "cod") continue;
        const cap = Number(
          (storeDeliveryOptions[storeId] as { codMax?: number | null } | undefined)
            ?.codMax || 0,
        );
        if (cap <= 0) continue;
        const goods = checkoutCart
          .filter((line) => line.product?.storeId === storeId)
          .reduce(
            (sum, line) =>
              sum + Number(line.product?.price || 0) * (line.quantity || 1),
            0,
          );
        const goodsAfterPromo =
          promoApplied?.store_id === storeId
            ? goods * (1 - (promoApplied?.discount_pct || 0) / 100)
            : goods;
        if (goodsAfterPromo + (deliveryFees[storeId] || 0) > cap) {
          const name =
            cart.find((line) => line.product?.storeId === storeId)?.product
              ?.storeName || "Cette boutique";
          localNotify(
            `Au-delà de ${Math.round(cap).toLocaleString("fr-FR")} F, ${name} demande un paiement en ligne. Choisissez mobile money ou carte.`,
            "error",
          );
          return;
        }
      }
      // Inutile de construire puis d'envoyer la commande hors connexion :
      // l'échec serait générique et le client ne saurait pas quoi faire.
      if (!isOnline) {
        localNotify(
          "Pas de connexion Internet : la commande n'a pas été envoyée. Votre panier est conservé, réessayez une fois reconnecté.",
          "error",
        );
        return;
      }
      (async () => {
          setIsCheckoutSubmitting(true);
          try {
            const result = await placeOrder({
              items: checkoutCart,
              customer: customerInfo,
              selections: storePaymentSelections,
              promo: promoApplied,
              baseTotal: checkoutBaseTotal,
              shipping: shippingCost,
              idempotencyKey: checkoutIdempotencyKey,
            });
            if (!result.success) {
              localNotify(result.error, "error");
              return;
            }
            const response = result.response;
            if (response?.success) {
              const serverPayments: StoreCheckoutPaymentView[] = Array.isArray(
                response.payments,
              )
                ? response.payments
                : [];
              setStorePayments(serverPayments);

              // Fichiers achetés : liens de téléchargement immédiats.
              setCompletedDownloads(
                Array.isArray(response.downloads) ? response.downloads : [],
              );

              const serverOrders =
                Array.isArray(response.orders) && response.orders.length > 0
                  ? response.orders
                  : null;

              if (serverOrders) {
                // Les montants serveur font foi : un coupon expiré ou un prix
                // modifié entre-temps ne doit jamais produire un reçu faux.
                setCompletedOrderStores(
                  serverOrders.map((order) => ({
                    storeId: order.storeId,
                    storeName: order.storeName,
                    orderId: order.id,
                    products: Array.from(
                      new Map(
                        order.items.map((item) => [
                          item.productId || item.name,
                          {
                            id: item.productId || item.name,
                            name: item.name,
                            image: item.image || "",
                          },
                        ]),
                      ).values(),
                    ),
                  })),
                );
                setCompletedOrderItems(
                  serverOrders.flatMap((order) =>
                    order.items.map((item) => ({
                      name: item.name,
                      quantity: item.quantity,
                      price: item.unitPrice,
                      total: item.total,
                      variantLabel: item.variantLabel,
                      orderId: order.id,
                    })),
                  ),
                );
                setCompletedOrderTotal(
                  serverOrders.reduce(
                    (sum, order) => sum + Number(order.total || 0),
                    0,
                  ),
                );
              } else {
                // Compatibilité avec un serveur plus ancien qui ne renvoie que
                // les identifiants.
                const storeMap: Record<
                  string,
                  {
                    storeId: string;
                    storeName: string;
                    products: Array<{ id: string; name: string; image: string }>;
                  }
                > = {};
                cart.forEach((item) => {
                  const sid = item.product.storeId;
                  if (!storeMap[sid]) {
                    storeMap[sid] = {
                      storeId: sid,
                      storeName: item.product.storeName,
                      products: [],
                    };
                  }
                  if (
                    !storeMap[sid].products.find((p) => p.id === item.product.id)
                  ) {
                    storeMap[sid].products.push({
                      id: item.product.id,
                      name: item.product.name,
                      image: item.product.image,
                    });
                  }
                });
                setCompletedOrderStores(Object.values(storeMap));
                setCompletedOrderItems(
                  cart.map((item) => ({
                    name: item.product.name,
                    quantity: item.quantity,
                    price: getEffectiveItemPrice(item),
                    total: getEffectiveItemPrice(item) * item.quantity,
                    variantLabel: item.selectedOptions
                      ? Object.values(item.selectedOptions).join(" / ")
                      : null,
                  })),
                );
                setCompletedOrderTotal(checkoutTotal);
              }
              setPromoApplied(null);
              setPromoCodeInput("");
              // Tout est confirmé à ce stade (paiement en ligne vérifié avant
              // création, COD constaté à la livraison) : on passe directement
              // à la confirmation.
              playSuccessSound();
              setCheckoutStage("success");
              setCart([]);
              onNotifyPostCheckout(result.ordersData);
              // Commande enregistrée : la tentative suivante est un nouvel
              // achat, il faut donc une clé neuve.
              setCheckoutIdempotencyKey(
                typeof crypto !== "undefined" && "randomUUID" in crypto
                  ? crypto.randomUUID()
                  : `chk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
              );
            } else {
              localNotify(
                response?.error ||
                  "Erreur lors de la validation de la commande",
                "error",
              );
            }
          } catch (error) {
            console.error("Checkout error:", error);
            localNotify(
              isOnline
                ? "Une erreur est survenue lors de la validation. Votre panier est conservé : vous pouvez réessayer sans risque de doublon."
                : "Connexion perdue pendant l'envoi. Votre panier est conservé : réessayez une fois reconnecté (aucun doublon ne sera créé).",
              "error",
            );
          } finally {
            setIsCheckoutSubmitting(false);
          }
        })();
    }
  };

  const renderStoreProfile = () => {
    if (!selectedStore) {
      // Catalogue chargé mais boutique inconnue -> 404 explicite (au lieu
      // d'une page blanche silencieuse)
      if (!isInitialLoading && activeStores.length > 0 && !initialStoreId && !initialStoreSlug) {
        return (
          <div className="flex flex-col items-center justify-center py-24 px-4 text-center">
            <div className="w-16 h-16 bg-gray-50 rounded-full flex items-center justify-center mb-4 text-gray-400">
              <Store size={30} />
            </div>
            <p className="text-base font-semibold text-gray-900">
              Boutique introuvable
            </p>
            <p className="text-xs text-gray-500 font-semibold mt-1 max-w-[280px]">
              Cette boutique n&apos;existe pas ou n&apos;est plus disponible.
            </p>
            <Button
              onClick={() => safeNavigate("/")}
              loading={isNavigating}
              loadingText="Chargement..."
              variant="primary"
              size="md"
              className="mt-6"
              icon={<ArrowRight size={14} />}
              iconPosition="right"
            >
              Découvrir d&apos;autres boutiques
            </Button>
          </div>
        );
      }
      return (
        <div
          className="-mx-4 mb-5 overflow-hidden bg-white md:mx-0 md:mb-6 md:rounded-2xl md:border md:border-[#eff3f4]"
          role="status"
          aria-label="Chargement du profil de la boutique"
        >
          <div className="skeleton h-20 w-full sm:h-24 md:h-32" />
          <div className="px-3 pb-3 md:px-5">
            <div className="-mt-6 md:-mt-8">
              <div className="skeleton h-12 w-12 rounded-full ring-[3px] ring-white md:h-16 md:w-16 md:ring-4" />
            </div>
            <div className="mt-1.5 space-y-1.5">
              <div className="skeleton h-5 w-32 rounded-md" />
              <div className="skeleton h-3.5 w-24 rounded" />
              <div className="skeleton mt-2 h-3.5 w-full max-w-[320px] rounded" />
              <div className="skeleton h-3.5 w-3/5 max-w-[220px] rounded" />
              <div className="skeleton mt-2 h-3.5 w-2/3 max-w-[260px] rounded" />
            </div>
          </div>
        </div>
      );
    }
    // Pas de texte de repli : la boutique n'a pas saisi de description, on
    // n'invente donc pas de promesse commerciale à sa place.
    const { description: descriptionText, country: countryValue } = storeProfileFields(
      selectedStore.settings || {},
      { description: selectedStore.description, address: selectedStore.address ?? selectedStore.settings?.address },
    );
    const productReviewTotal =
      selectedStore.products?.reduce(
        (sum, p) => sum + (p.reviewCount || 0),
        0,
      ) || 0;
    const reviewCountTotal = selectedStore.reviewCount ?? productReviewTotal;
    const onlineProductsCount =
      selectedStore.products?.filter((p) => p.isOnline !== false).length || 0;
    const totalViews =
      (selectedStore.views || 0) +
      (selectedStore.products?.filter((p) => p.isOnline !== false).reduce((sum, p) => sum + (p.views || 0), 0) || 0);
    const storeName = selectedStore.settings.name || selectedStore.name || "Boutique";
    const logo = selectedStore.settings?.logo ?? null;
    // Photo de couverture : réglage dédié, jamais une image détournée.
    const settingsCover = typeof selectedStore.settings?.coverImage === 'string'
      ? selectedStore.settings.coverImage.trim()
      : '';
    /*
     * Couverture : **uniquement** la photo de couverture réglée par le vendeur.
     *
     * Le repli précédent (première photo de fiche, puis logo) étirait une image
     * carrée de 500 à 1 600 px sur une bande de 1 152 px de large : c'est la
     * source exacte du flou signalé sur les vitrines. Une photo de produit n'a
     * ni le cadrage ni la définition d'une bannière ; sans couverture, le
     * dégradé neutre de l'en-tête est plus propre qu'une image brouillée.
     */
    const coverImage = settingsCover || null;
    const locationValue = countryValue || selectedStore.address || '';

    return (
      <>
      <StoreProfileHeader
        className="-mx-4 mb-5 md:mx-0 md:mb-6"
        name={storeName}
        handle={selectedStore.slug ?? null}
        cover={coverImage}
        logo={logo}
        verified={selectedStore.isVerified}
        description={descriptionText}
        location={locationValue}
        joinedAt={selectedStore.createdAt ?? null}
        socials={SOCIAL_NETWORKS.flatMap((network) => {
          const url = normalizeSocialUrl(network.key, selectedStore.settings.socialLinks?.[network.key] ?? '');
          return url ? [{ key: network.key, label: network.label, url }] : [];
        })}
        appearance={storeAppearance}
        stats={[
          { label: `Produit${onlineProductsCount > 1 ? 's' : ''}`, value: onlineProductsCount },
          { label: 'Vues', value: totalViews },
          { label: 'Avis', value: reviewCountTotal },
        ]}
      />
      {/*
        Bandeau d'offres et partage : c'est ici que l'acheteur comprend, en deux
        secondes, qu'il y a une vente flash en cours et que la boutique se
        partage. Muet si le vendeur n'a rien activé.
      */}
      {selectedStore.id ? (
        <StorePromoStrip storeId={selectedStore.id} />
      ) : null}
      </>
    );
  };

  const renderCart = () => (
    <CartCheckoutView
      checkoutStage={checkoutStage}
      countryGate={countryGate}
      cart={checkoutCart}
      cartItemsCount={checkoutItemsCount}
      isNavigating={isNavigating}
      expandedCartStores={expandedCartStores}
      swipeState={swipeState}
      swipeStartRef={swipeStartRef}
      customerInfo={customerInfo}
      user={user}
      buyerAddresses={buyerAddresses}
      selectedAddressId={selectedAddressId}
      paymentMethod={paymentMethod}
      isCheckoutTransitioning={isCheckoutTransitioning}
      keyboardOffset={keyboardOffset}
      isWhatsAppLoading={isWhatsAppLoading}
      stores={stores}
      setCheckoutStage={setCheckoutStage}
      setCompletedOrderStores={setCompletedOrderStores}
      setCompletedOrderItems={setCompletedOrderItems}
      setCompletedOrderTotal={setCompletedOrderTotal}
      setExpandedCartStores={setExpandedCartStores}
      setSwipeState={setSwipeState}
      setCustomerInfo={setCustomerInfo}
      setSelectedAddressId={setSelectedAddressId}
      setPaymentMethod={setPaymentMethod}
      setIsCheckoutTransitioning={setIsCheckoutTransitioning}
      setIsWhatsAppLoading={setIsWhatsAppLoading}
      safeNavigate={safeNavigate}
      localNotify={localNotify}
      formatCurrency={formatCurrency}
      formatPhoneSN={formatPhoneSN}
      isValidPhoneSN={isValidPhoneSN}
      getEffectiveItemPrice={getEffectiveItemPrice}
      handleCheckoutSubmit={handleCheckoutSubmit}
      handleStageChange={handleStageChange}
      removeFromCart={removeFromCart}
      updateQuantity={updateQuantity}
      handlePromoApply={handlePromoApply}
      promoApplied={promoApplied}
      setPromoApplied={setPromoApplied}
      promoCodeInput={promoCodeInput}
      setPromoCodeInput={setPromoCodeInput}
      isPromoOpen={isPromoOpen}
      setIsPromoOpen={setIsPromoOpen}
      isApplyingPromo={isApplyingPromo}
      setIsApplyingPromo={setIsApplyingPromo}
      baseCartTotal={checkoutBaseTotal}
      retailCartTotal={checkoutRetailTotal}
      wholesaleSavings={checkoutWholesaleSavings}
      discountAmount={checkoutDiscountAmount}
      cartTotal={checkoutTotal}
      completedOrderStores={completedOrderStores}
      completedDownloads={completedDownloads}
      completedOrderItems={completedOrderItems}
            completedOrderTotal={completedOrderTotal}
            isCheckoutSubmitting={isCheckoutSubmitting}
            storePaymentMethods={storePaymentMethods}
            storePaymentSelections={storePaymentSelections}
            setStorePaymentSelection={(storeId, provider) =>
              setStorePaymentSelections((prev) => ({ ...prev, [storeId]: provider }))
            }
            storePayments={storePayments}
            setStorePayments={setStorePayments}
            shippingCost={shippingCost}
            deliveryFees={deliveryFees}
            deliveryQuoteError={deliveryQuoteError}
            storeDeliveryOptions={storeDeliveryOptions}
            storeFulfillment={storeFulfillment}
            setStoreFulfillmentForStore={(storeId, value) =>
              setStoreFulfillment((previous) => ({ ...previous, [storeId]: value }))
            }
    />
  );

  const homeMenu = useMemo(() => buildMenuSections(allProducts as HomeProduct[]), [allProducts]);

  const homeQuickSuggestions = useMemo(() => {
    const counts = new Map<string, number>();
    allProducts.forEach((product) => {
      const label = (product.mainCategory || product.category || '').trim();
      if (label) counts.set(label, (counts.get(label) || 0) + 1);
    });
    const fromCategories = [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([label]) => label)
      .slice(0, 4);
    const fallback = ['Huile essentielle', 'Poudre de nila', 'Boîte 50 g', 'Vente en gros'];
    return (fromCategories.length > 0 ? fromCategories : fallback).slice(0, 5);
  }, [allProducts]);

  /**
   * Diapositives du bandeau d'accueil — données, pas d'affiche.
   *
   * Le texte et le bouton sont rendus en HTML, l'illustration est un SVG :
   * rien n'est peint dans une image. Deux diapositives acheteurs suffisent ;
   * l'offre vendeur vit sur sa page dédiée, pas en tête d'un accueil d'achat.
   */
  const homeHeroSlides = useMemo<HeroSlide[]>(
    () => [
      {
        id: 'livraison',
        title: 'Livré le jour même',
        accent: 'à Cotonou',
        subtitle: 'Commandez avant 18 h : votre colis part le jour même.',
        href: '/docs/utilisation/acheteur',
        art: 'livraison',
      },
      {
        id: 'gros',
        title: 'Prix dégressifs',
        accent: 'dès 12 pièces',
        subtitle: 'Pour les revendeurs, boutiques et hôtels du Bénin.',
        href: '/products/wholesale',
        art: 'gros',
      },
      {
        id: 'paiement',
        title: 'Vous payez',
        accent: 'à la réception',
        subtitle: 'Aucun acompte : espèces ou Mobile Money à la remise du colis.',
        href: '/docs/utilisation/fonctionnalites',
        art: 'paiement',
      },
      {
        id: 'suivi',
        title: 'Chaque commande',
        accent: 'suivie jusqu’à vous',
        subtitle: 'Le vendeur expédie, vous suivez chaque étape jusqu’à la remise.',
        href: '/mon-compte',
        art: 'suivi',
      },
      {
        id: 'aide',
        title: 'Un souci ?',
        accent: 'on s’en occupe',
        subtitle: 'Retard, article différent, remboursement : on tranche avec vous.',
        href: '/docs/utilisation/problemes',
        art: 'aide',
      },
    ],
    [],
  );

  const openHomeProduct = useCallback(
    (product: HomeProduct) => {
      safeNavigate(`/product/${generateProductSlug(product as StorefrontProduct)}`);
    },
    [safeNavigate],
  );

  /**
   * Ajout rapide : un produit à variantes se choisit sur sa fiche (taille,
   * couleur, format), un produit simple part directement au panier.
   */
  const quickAddHomeProduct = (product: HomeProduct) => {
    const hasChoices =
      (product.variants?.length || 0) > 0 || (product.options?.length || 0) > 0;
    if (hasChoices) {
      openHomeProduct(product);
      return;
    }
    addToCart(product as StorefrontProduct);
  };

  /** Toute sélection de catégorie quitte l'accueil éditorial. */
  const selectHomeCategory = useCallback(
    (category: string) => {
      setSelectedCategory(category);
      if (location.pathname.includes('/product/') || location.pathname.includes('/cart')) {
        safeNavigate('/');
      }
      if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [location.pathname, safeNavigate],
  );

  const selectHomeSubCategory = useCallback(
    (_parent: string, child: string) => {
      selectHomeCategory(child);
    },
    [selectHomeCategory],
  );

  /**
   * Écrit la recherche dans l'URL (`/?q=…&scope=…`) sans recharger : un lien
   * partagé et un F5 retrouvent les mêmes résultats, et le bouton retour
   * défait la recherche au lieu de quitter la page.
   */
  const writeSearchToUrl = useCallback((term: string, scope: SearchScope) => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (term) {
      params.set('q', term);
      if (scope !== 'produit') params.set('scope', scope);
      else params.delete('scope');
    } else {
      params.delete('q');
      params.delete('scope');
    }
    const query = params.toString();
    const target = `${window.location.pathname}${query ? `?${query}` : ''}`;
    // `history.state` est conservé : un state nul sortait du routeur Next.
    window.history.replaceState(window.history.state, '', target);
  }, []);

  /** Recherche lancée depuis l'en-tête : elle pilote la liste du marché. */
  const submitHomeSearch = useCallback(
    (term: string) => {
      const clean = term.trim().replace(/\s+/g, ' ');
      if (clean.length < 2) return;
      // La barre n'expose plus de portée : une saisie manuelle cherche des
      // produits. `?scope=` reste lu au chargement pour les liens existants.
      const scope: SearchScope = 'produit';
      setSearchScope(scope);
      setSearchLimit(30);
      setSearchTerm(clean);
      setSelectedCategory('all');
      setRecentSearches(saveRecentSearch(clean));
      const onMarketplace = location.pathname === '/' || location.pathname === '';
      if (!onMarketplace) {
        // On part d'une page produit/boutique : la recherche appartient à la
        // liste du marché, on y retourne avec le terme déjà dans l'URL.
        const params = new URLSearchParams({ q: clean });
        if (scope !== 'produit') params.set('scope', scope);
        safeNavigate(`/?${params.toString()}`);
        return;
      }
      writeSearchToUrl(clean, scope);
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [location.pathname, safeNavigate, writeSearchToUrl],
  );

  /** Vide le champ, les résultats et le paramètre d'URL. */
  const clearHomeSearch = useCallback(() => {
    setSearchTerm('');
    setSearchLimit(30);
    writeSearchToUrl('', 'produit');
  }, [writeSearchToUrl]);

  /**
   * Relecture de l'URL au premier rendu : une recherche partagée ou rechargée
   * repart de `?q=`. Fait après montage pour ne pas casser l'hydratation
   * (le serveur rend toujours un champ vide).
   */
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const fromUrl = (params.get('q') || '').trim();
    if (fromUrl.length < 2) return;
    const scope = params.get('scope');
    setSearchTerm(fromUrl);
    setSearchScope(
      scope === 'fournisseur' || scope === 'unite' ? (scope as SearchScope) : 'produit',
    );
  }, []);


  const openHomeAccount = useCallback(() => {
    if (user) {
      safeNavigate('/mon-compte/apercu');
    } else {
      setAuthMode('login');
      setShowAuthModal(true);
    }
  }, [safeNavigate, user]);

  const openHomeCart = useCallback(() => {
    if (checkoutStage === 'success') {
      setCheckoutStage('cart');
      setCompletedOrderStores([]);
      setCompletedDownloads([]);
      setCompletedOrderItems([]);
      setCompletedOrderTotal(0);
    }
    safeNavigate('/cart');
  }, [checkoutStage, safeNavigate]);

  const openHomeSeller = useCallback(() => safeNavigate('/login'), [safeNavigate]);
  const openHomeHelp = useCallback(() => safeNavigate('/docs'), [safeNavigate]);

  const showEditorialHome =
    !searchTerm.trim() &&
    selectedCategory === 'all' &&
    !activeHomeCategory;

  /**
   * La barre panier fixe ne s'affiche que sur les pages de découverte
   * (accueil, boutique), quand le panier contient quelque chose et qu'aucun
   * autre écran de paiement n'a la main. La fiche produit a sa propre barre.
   *
   * Une seule condition pour l'affichage ET pour la réserve d'espace en bas
   * de page : sans cela, le contenu pouvait être masqué par la barre.
   */
  const showStickyCartBar =
    cartItemsCount > 0 &&
    !isCartView &&
    !isFeedView &&
    checkoutStage !== "success" &&
    (location.pathname === "/" ||
      location.pathname === "" ||
      isStoreRoutePath);

  /**
   * Accueil : la seule page qui porte le footer. Sa réserve d'espace bas
   * (`reserveCartBar`) suffit à dégager la barre panier fixe ; ajouter en plus
   * le rembourrage de `main` laissait une bande grise vide sous la dernière
   * catégorie, juste avant le footer.
   */
  const isMarketplaceHomePath =
    location.pathname === "/" || location.pathname === "";

  /**
   * Répertoire des boutiques : page à part entière, avec sa propre mise en
   * page (chapeau blanc + grille). Elle ne doit pas hériter du `container`
   * étroit de `main`, sinon les marges intérieures seraient doublées.
   */
  const isStoresDirectory = location.pathname === "/boutiques";

  /**
   * Classements de l'accueil (`/liste/plus-vendus`, `/liste/promotions`…).
   * Le slug est lu dans l'URL : le lien est partageable, le bouton Retour du
   * navigateur fait ce qu'il annonce, et F5 retombe sur la même liste.
   */
  const listKind = (() => {
    const match = /^\/liste\/([^/]+)\/?$/.exec(location.pathname || "");
    return match ? decodeURIComponent(match[1]) : null;
  })();

  /** Pages à part entière : pleine largeur, sans le `container` de `main`. */
  const isStandalonePage = isStoresDirectory || Boolean(listKind);

  /**
   * Fiche produit : rendue par la route `/product/…` (toujours une vraie page,
   * sur mobile comme sur desktop).
   */
  const renderProductDetailsView = (product: StorefrontProduct | null) => (
    <ProductDetailsView
      selectedProductDetails={product}
      isInitialLoading={isInitialLoading}
      allProducts={allProducts}
      isNavigating={isNavigating}
      selectedOptions={selectedOptions}
      setSelectedOptions={setSelectedOptions}
      sameSelectedOptions={sameSelectedOptions}
      selectedDetailImage={selectedDetailImage}
      setSelectedDetailImage={setSelectedDetailImage}
      setProductSwipeIdx={setProductSwipeIdx}
      productSwipeIdx={productSwipeIdx}
      setCurrentZoomImage={setCurrentZoomImage}
      setZoomGallery={setZoomGallery}
      setIsImageModalOpen={setIsImageModalOpen}
      lastVisitedStoreRef={lastVisitedStoreRef}
      handleGoBack={handleGoBack}
      addToCart={addToCart}
      buyNow={requestPurchase}
      localNotify={localNotify}
      user={user}
      setAuthMode={setAuthMode}
      setShowAuthModal={setShowAuthModal}
      loadingReviews={loadingReviews}
      selectedProductId={product?.id || null}
      showAllProductReviews={showAllProductReviews}
      setShowAllProductReviews={setShowAllProductReviews}
      handleCardAddToCart={handleCardAddToCart}
      handleCardBuyNow={handleCardBuyNow}
      ownedDigitalToken={product ? ownedDigital[product.id] : undefined}
      warmProduct={warmProduct}
      safeNavigate={safeNavigate}
      setSelectedCategory={setSelectedCategory}
      addWholesaleToCart={addWholesaleToCart}
      stores={stores}
      cartItemsCount={cartItemsCount}
      cartTotal={cartTotal}
      isVariantInCart={(variantId, options) =>
        cart.some(
          (item) =>
            item.product.id === product?.id &&
            item.product.storeId === product?.storeId &&
            (item.variantId ?? null) === (variantId ?? null) &&
            sameSelectedOptions(item.selectedOptions, options),
        )
      }
    />
  );

  return (
    <div className="flex flex-col bg-gray-50 font-sans md:min-h-screen md:pb-0 overflow-x-hidden w-full max-w-[100vw]">
      {/* Global Connectivity Banner */}
      {!isOnline && (
        <div className="bg-red-500 text-white text-[10px] font-semibold uppercase tracking-widest py-2 text-center   duration-300 z-[10001]">
          Vous êtes hors ligne • Reconnexion en cours...
        </div>
      )}
      {/* Country Gate Banner — pays non desservi : navigation libre, achat bloqué */}
      {!countryGate.allowed && (
        <div className="bg-amber-500 text-white text-[10px] md:text-[10px] font-semibold uppercase tracking-widest py-2 px-3 text-center z-[10001]">
          Livraison & commande indisponibles depuis votre pays
          {countryGate.countryName ? ` (${countryGate.countryName})` : ""}. Nous
          livrons uniquement au {COUNTRIES.map((c) => c.name).join(", ")}.
        </div>
      )}
      {/* Account Loading Skeleton if loading account page without cached session */}
      {isAccountViewUrl && !user && isSessionChecking && (
        <div className="fixed inset-0 z-[900] bg-[#fafafa] flex flex-col items-center justify-center p-6">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-brand to-[#444444] flex items-center justify-center shadow-lg shadow-brand/20 mb-4 animate-pulse">
            <User className="text-white w-6 h-6" />
          </div>
          <div className="h-4 w-32 bg-gray-200 rounded-full animate-pulse mb-2" />
          <div className="h-3 w-48 bg-gray-100 rounded-full animate-pulse" />
        </div>
      )}

      {/* BuyerView Overlay (Full screen for mobile/desktop) */}
      {(isAccountView || isAccountViewUrl) && user && (
        <div className="fixed inset-0 z-[900] bg-white overflow-y-auto">
          <BuyerView
            user={{ id: user.id, name: user.name, email: user.email, avatarUrl: user.avatarUrl }}
            accountTab={location.pathname.split('/mon-compte/')[1]?.split('?')[0]?.split('/')[0] || 'apercu'}
            onBack={() => {
              if (isAccountViewUrl) handleGoBack("/");
              else setIsAccountView(false);
            }}
            notify={localNotify}
            onLogout={handleLogout}
            onUserUpdate={handleUserUpdate}
          />
        </div>
      )}

      {/* Global Notifications (Toasts) — contraintes mobile : pleine largeur
          bornée + respect de l'encoche (safe-area-top) */}
      <div className="fixed z-[99999] flex flex-col gap-3 sm:gap-4 pointer-events-none items-end left-3 right-3 sm:left-auto sm:right-6 top-[calc(env(safe-area-inset-top,0px)+14px)] sm:top-6">
        {toastNotifications.map((notif) => (
          <Toast key={notif.id} notification={notif} onRemove={removeToast} />
        ))}
      </div>

      {/* 🌀 Global Navigation Loading Overlay - With unique key for clean re-renders */}
      {isNavigating && (
        <div 
          key={`loader-${navigationKey}`}
          className="fixed inset-0 z-[9999] bg-white/95 backdrop-blur-xl flex items-center justify-center   duration-300"
        >
          <div className="flex flex-col items-center gap-6   duration-500">
            <div className="relative">
              <div className="w-20 h-20 border-[4px] border-gray-100 border-t-brand rounded-full animate-spin shadow-inner spinner-always" />
              <div className="absolute inset-0 flex items-center justify-center">
                <ShoppingBasketIcon
                  size={32}
                  className="text-brand/20 animate-pulse"
                />
              </div>
            </div>
            <div className="flex flex-col items-center gap-2">
              <span className="text-[11px] font-semibold text-gray-900 uppercase tracking-[0.3em] animate-pulse">
                Chargement
              </span>
              <div className="flex gap-1.5">
                <div className="w-1.5 h-1.5 bg-brand rounded-full animate-bounce [animation-delay:-0.3s]" />
                <div className="w-1.5 h-1.5 bg-brand rounded-full animate-bounce [animation-delay:-0.15s]" />
                <div className="w-1.5 h-1.5 bg-brand rounded-full animate-bounce" />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* En-tête du marché : uniquement sur l'accueil. Les fiches produit, le
          panier, les boutiques, le répertoire et les classements ont leur
          propre en-tête ; y superposer celui de l'accueil doublait la barre de
          recherche et repoussait le contenu de 116 px. */}
      {isMarketplaceHomePath && (
      <HomeHeader
        categories={categories.filter(
          (category) => category !== "all" && category !== WHOLESALE_FILTER,
        )}
        menu={homeMenu}
        quickSuggestions={homeQuickSuggestions}
        searchTerm={searchTerm}
        onSearchTermChange={setSearchTerm}
        onSearchSubmit={submitHomeSearch}
        onClearSearch={clearHomeSearch}
        searching={isSearching || isSearchPending}
        suggestions={suggestions}
        recentSearches={recentSearches}
        onClearRecentSearches={() => {
          try {
            localStorage.removeItem(RECENT_SEARCHES_KEY);
          } catch {}
          setRecentSearches([]);
        }}
        onSelectCategory={selectHomeCategory}
        onSelectSubCategory={selectHomeSubCategory}
        onOpenAccount={openHomeAccount}
        onOpenCart={openHomeCart}
        onOpenSeller={openHomeSeller}
        onOpenHelp={openHomeHelp}
        onOpenWholesale={() => safeNavigate("/products/wholesale")}
        cartCount={cartItemsCount}
        user={user}
        loading={isInitialLoading}
      />
      )}

      {stockNotice && (
        <div className="fixed top-4 right-4 left-4 md:left-auto md:w-[340px] z-[1200] px-2 md:px-0">
          <div className="bg-amber-500/95 backdrop-blur-xl rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.18)] border border-amber-400 overflow-hidden">
            <div className="p-3 flex items-start gap-2.5">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <AlertTriangle size={15} className="text-white flex-shrink-0" />
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-white leading-snug">{stockNotice.message}</p>
                  <p className="text-[10px] font-semibold text-amber-100 mt-0.5">Quantité limitée par le stock disponible.</p>
                </div>
              </div>
              <button
                onClick={() => setStockNotice(null)}
                className="p-1.5 -m-1 hover:bg-white/10 rounded-full transition-colors text-white flex-shrink-0"
                aria-label="Fermer"
              >
                <X size={15} />
              </button>
            </div>
            <div className="h-0.5 bg-amber-600/60 w-full">
              <div className="h-full bg-white/50" style={{ animation: "shrink 4s linear forwards" }} />
            </div>
          </div>
        </div>
      )}

      {cartNotif && lastAddedProduct && (
        <div className="fixed top-4 right-4 left-4 md:left-auto md:w-[340px] z-[1100] duration-300 px-2 md:px-0">
          <div className="bg-white/95 backdrop-blur-xl rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.15)] border border-white/20 overflow-hidden">
            {/* Progress bar at the bottom for top-toasts feels better or keep top */}
            <div className="p-3">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-xl overflow-hidden bg-white flex-shrink-0 border border-gray-100 shadow-sm relative">
                  <Image
                    src={lastAddedProduct.image}
                    alt={lastAddedProduct.name}
                    fill
                    className="object-cover"
                    sizes="48px"
                    placeholder="blur"
                    blurDataURL={PRODUCT_BLUR_DATA_URL}
                  unoptimized={needsNoOptimization(lastAddedProduct.image)}
                  />
                </div>
                <div className="flex-grow min-w-0">
                  <div className="flex items-center gap-1.5 mb-0.5">
                    <CheckCircle2
                      size={12}
                      className="text-green-500"
                      strokeWidth={3}
                    />
                    <span className="text-[10px] font-semibold text-green-600 uppercase tracking-widest leading-none">
                      Ajouté au panier
                    </span>
                  </div>
                  <p className="text-[11px] font-semibold text-gray-900 truncate leading-snug">
                    {lastAddedProduct.name}
                  </p>
                  <p className="text-[11px] font-semibold text-brand mt-0.5">
                    {formatPriceLabel(Number(lastAddedProduct.price) || 0)}
                  </p>
                </div>
                <button
                  onClick={() => setCartNotif(false)}
                  className="p-1.5 hover:bg-gray-100 rounded-full transition-colors text-gray-600 self-start"
                >
                  <X size={16} />
                </button>
              </div>
            </div>
            {/* Tiny progress line at the very bottom */}
            <div className="h-0.5 bg-gray-100 w-full overflow-hidden">
              <div
                className="h-full bg-green-500/50"
                style={{ animation: "shrink 4s linear forwards" }}
              />
            </div>
          </div>
        </div>
      )}

      <main
        className={
          (showEditorialHome && isMarketplaceHomePath) || isStandalonePage
            ? "w-full"
            : `container mx-auto ${selectedProductId ? "px-0" : isCartView ? "px-2 md:px-4" : "px-4"} ${selectedStoreParam || selectedProductId ? "pt-0 pb-4" : "py-4"} md:py-8 ${showStickyCartBar && !isMarketplaceHomePath ? "pb-28 md:pb-8" : ""}`
        }
      >
        <Routes>
          <Route
            index
            element={
              <>
                <h1 className="sr-only">PosMarket — acheter et vendre en ligne</h1>

                {showEditorialHome ? (
                  <MarketplaceHome
                    products={allProducts as HomeProduct[]}
                    stores={activeStores}
                    layout={homepageLayout}
                    loading={isInitialLoading}
                    slides={homeHeroSlides}
                    onOpenProduct={openHomeProduct}
                    onQuickAdd={quickAddHomeProduct}
                    onBuyNow={handleHomeBuyNow}
                    onSelectStore={(slug) => safeNavigate(storeUrl(slug))}
                    onNavigate={(href) => safeNavigate(href)}
                  />
                ) : (
                  <>
                {!searchTerm && selectedCategory === "all" && homepageLayout.hero && (
                  <HomeHero slides={homeHeroSlides} onNavigate={safeNavigate} />
                )}

                {/* Partners */}
                {!searchTerm &&
                  selectedCategory === "all" &&
                  homepageLayout.partners &&
                  partnerStores.length > 0 && (
                    <div className="mb-7 md:mb-12">
                      <div className="mb-3 flex items-center gap-2.5 md:mb-5">
                        <span className="mr-1 h-6 w-[3px] shrink-0 rounded-full bg-brand" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <h2 className="text-[16px] font-semibold tracking-[-0.35px] text-gray-900 md:text-xl">
                              Boutiques partenaires
                            </h2>
                            <span className="overflow-hidden rounded-full bg-brand-soft px-[7px] py-0.5 text-[10px] font-semibold text-brand">
                              {partnerStores.length}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[10.5px] font-medium tracking-[0.05px] text-gray-500">
                            Des commerçants vérifiés à découvrir
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => safeNavigate("/boutiques")}
                          className="flex shrink-0 items-center gap-0.5 rounded px-1 py-1 text-[12px] font-medium text-[#666666] transition-colors hover:text-[#2e3236] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2e3236]"
                        >
                          Voir tout
                          <ChevronRight size={15} aria-hidden="true" />
                        </button>
                      </div>
                      <div className="flex gap-3 overflow-x-auto no-scrollbar pb-2 md:pb-3 -mx-4 px-4 snap-x snap-mandatory scroll-pl-4 md:scroll-pl-0">
                        {partnerStores.slice(0, 6).map(({ store, salesCount, viewsCount }) => (
                          <PartnerStoreCard
                            key={store.id}
                            store={store}
                            stats={{ salesCount, viewsCount }}
                            onOpen={(target) =>
                              safeNavigate(storeUrl(target.slug || target.id))
                            }
                          />
                        ))}
                      </div>
                    </div>
                  )}

                {/* Résultats boutiques (Mode recherche) */}
                {searchTerm && globalSearchStores.length > 0 && (
                  <div className="mb-12    duration-500">
                    <h2 className="text-lg font-semibold text-gray-900 mb-6 tracking-tight flex items-center gap-2">
                      <Store className="text-brand" size={20} /> Boutiques
                      trouvées ({globalSearchStores.length})
                    </h2>
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 md:gap-3">
                      {globalSearchStores.slice(0, 12).map((store) => (
                        <div
                          key={store.id}
                          onClick={() =>
                            safeNavigate(storeUrl(store.slug || store.id))
                          }
                          className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm hover:shadow-md transition-all cursor-pointer flex flex-col items-center text-center group active:scale-[0.98]"
                        >
                          <div className="w-14 h-14 rounded-full bg-gray-50 flex items-center justify-center mb-3 group-hover:scale-110 transition-transform shadow-inner overflow-hidden border-2 border-[#f0f0f0] relative">
                            {store.settings?.logo ? (
                              <Image
                                src={store.settings.logo ?? ""}
                                alt={store.name || "Boutique"}
                                fill
                                sizes="56px"
                                className="object-cover"
                              unoptimized={needsNoOptimization(store.settings.logo)}
                              />
                            ) : (
                              <Store className="text-brand" size={28} />
                            )}
                          </div>
                          <h3 className="font-semibold text-gray-800 text-[11px] mb-1 leading-tight line-clamp-1">
                            {store.settings?.name || "Boutique"}
                          </h3>
                          <div className="flex flex-col gap-0.5">
                            <p className="text-[10px] text-gray-600 font-semibold uppercase tracking-tight">
                              {
                                (store.products || []).filter(
                                  (p) => p.isOnline !== false && p.image,
                                ).length
                              }{" "}
                              PROD.
                            </p>
                            <p className="text-[10px] text-brand font-semibold tracking-wider">
                              @{(store.slug || "boutique").toLowerCase()}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Titre de section — masqué en page catégorie dédiée (?cat=)
                    car le header « ← Catégorie · N produits » fait déjà foi */}
                {!activeHomeCategory && (searchTerm || selectedCategory !== "all") && (
                  <div className="flex items-center justify-between mb-6">
                    <h2 className="text-lg font-semibold text-gray-900 tracking-tight flex items-center gap-2">
                      {searchTerm ? (
                        <>
                          <ShoppingCart className="text-brand" size={20} />{" "}
                          Résultats produits
                          {searchActive && ftsResults.length > 0 && (
                            <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-semibold text-brand">
                              {formatNumber(ftsResults.length)}
                              {ftsResults.length >= searchLimit ? '+' : ''}
                            </span>
                          )}
                        </>
                      ) : (
                        <>
                          <Zap className="text-yellow-500" /> {selectedCategory}
                        </>
                      )}
                    </h2>
                  </div>
                )}

                {/* Skeleton Grid when loading and no data */}
                {isInitialLoading && pagedProducts.length === 0 && (
                  <div className="space-y-12">
                    {[1, 2].map((row) => (
                      <div key={row}>
                        <div className="flex items-center gap-3 mb-6">
                          <div className="h-0.5 w-8 skeleton rounded" />
                          <div className="h-4 w-32 skeleton rounded" />
                          <div className="flex-grow h-px skeleton" />
                        </div>
                        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2 md:gap-3">
                          {[1, 2, 3, 4, 5, 6].map((i) => (
                            <ProductSkeleton key={i} />
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Grid (Grouped by Category if no search) */}
                {searchActive && pagedProducts.length === 0 && (isSearchPending || filteredProducts.length > 0) ? (
                  /* Recherche en cours : on montre des squelettes pour ne pas
                     laisser un écran vide ni afficher un faux « aucun produit ». */
                  <div
                    className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2 md:gap-3"
                    role="status"
                    aria-live="polite"
                    aria-label="Recherche en cours"
                  >
                    {Array.from({ length: 10 }).map((_, i) => (
                      <ProductSkeleton key={`search-skeleton-${i}`} />
                    ))}
                  </div>
                ) : pagedProducts.length > 0 ? (
                  <>
                    {/* Home category page header */}
                    {!searchTerm && activeHomeCategory && (
                      <div className="flex items-center justify-between mb-5">
                        <Link
                          to="/"
                          className="flex items-center gap-2.5 min-w-0 active:opacity-60 transition-opacity"
                        >
                          <span className="w-9 h-9 rounded-full bg-gray-50 border border-gray-100 flex items-center justify-center flex-shrink-0">
                            <ChevronLeft size={18} strokeWidth={3} />
                          </span>
                          <span className="text-base md:text-xl font-semibold text-gray-900 truncate max-w-[55vw]">
                            {activeHomeCategory}
                          </span>
                        </Link>
                        <span className="text-[11px] font-semibold text-gray-400 flex-shrink-0">
                          {filteredProducts.length} produits
                        </span>
                      </div>
                    )}

                    <div className="relative space-y-7 md:space-y-12">
                      {selectedCategory === WHOLESALE_FILTER && (
                        <div className="bg-gradient-to-r from-[#2e3236] via-[#3a4046] to-[#3a3a3a] rounded-3xl p-5 md:p-6 text-white shadow-xl shadow-black/15 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                          <div className="flex items-center gap-4">
                            <div className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center shrink-0">
                              <Zap size={24} className="text-white fill-white" />
                            </div>
                            <div>
                              <h3 className="text-base md:text-lg font-semibold tracking-tight">Espace Vente en Gros & Dégressif</h3>
                              <p className="text-xs text-[#f5f5f5] font-normal">Tarifs dégressifs automatiques dès les quantités minimales atteintes</p>
                            </div>
                          </div>
                          <button
                            onClick={() => setIsBulkOrderOpen(true)}
                            className="px-4 py-2.5 bg-white text-[#2e3236] hover:bg-[#f5f5f5] rounded-xl text-xs font-semibold uppercase tracking-wider shadow-md active:scale-95 transition-all flex items-center gap-2 shrink-0"
                          >
                            <Zap size={14} fill="currentColor" />
                            Tableau Commande Rapide
                          </button>
                        </div>
                      )}
                      {(() => {
                        const renderCard = (product: StorefrontProduct, index = 0) => (
                          <ProductTile
                            key={`${product.storeId}-${product.id}`}
                            product={product}
                            eager={index < 3}
                            onClick={() =>
                              safeNavigate(
                                `/product/${generateProductSlug(product)}`,
                              )
                            }
                            onPrefetch={() =>
                              warmProduct({ id: product.id, image: product.image })
                            }
                            onAddToCart={handleCardAddToCart}
                            onBuyNow={handleCardBuyNow}
                          />
                        );

                        return searchTerm ||
                          activeHomeCategory ||
                          selectedCategory === WHOLESALE_FILTER ? (
                          /* Grille simple : recherche, categorie, vente en gros */
                          <>
                            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2 md:gap-3">
                              {pagedProducts.map(renderCard)}
                            </div>
                            {!isInitialLoading && pagedProducts.length === 0 && (
                              <div className="flex flex-col items-center justify-center py-20 bg-white rounded-3xl border border-dashed border-gray-200">
                                <ShoppingBasketIcon size={48} className="text-gray-200 mb-4" aria-hidden="true" />
                                <p className="text-base font-semibold text-gray-600 text-center">
                                  {selectedCategory === WHOLESALE_FILTER
                                    ? "Aucun produit disponible en vente en gros pour le moment."
                                    : "Aucun produit à afficher pour le moment."}
                                </p>
                              </div>
                            )}
                          </>
                        ) : (
                          /* Accueil : sections editoriales puis sections par
                             categorie — meme algorithme que l'app mobile. */
                          homeSections.length === 0 ? (
                            <div className="flex flex-col items-center justify-center py-20 bg-white rounded-3xl border border-dashed border-gray-200">
                              <ShoppingBasketIcon size={48} className="text-gray-200 mb-4" aria-hidden="true" />
                              <p className="text-base font-semibold text-gray-600 text-center">
                                Aucune boutique ne publie encore de produit.
                              </p>
                            </div>
                          ) : (
                            homeSections.map((section) => {
                              const cat = section.key.includes("::")
                                ? section.key.slice(section.key.indexOf("::") + 2)
                                : section.title;
                              return (
                                <div key={section.key} className="duration-500">
                                  <div className="flex items-center justify-between gap-3 mb-4">
                                    <h3 className="text-sm md:text-base font-semibold text-gray-900 truncate">
                                      {section.title}
                                      {section.vertical === "food" && (
                                        <span className="ml-2 align-middle text-[10px] font-semibold uppercase tracking-wide text-[color:var(--store-accent-text,var(--color-brand))]">
                                          Restauration
                                        </span>
                                      )}
                                      {section.vertical === "digital" && (
                                        <span className="ml-2 align-middle text-[10px] font-semibold uppercase tracking-wide text-[color:var(--store-accent-text,var(--color-brand))]">
                                          Numérique
                                        </span>
                                      )}
                                    </h3>
                                    {section.canSeeAll && (
                                      <button
                                        onClick={() => {
                                          // Mobile : on deplie la categorie dans un
                                          // bottom sheet plutot que de changer de page.
                                          if (isMobileSheetViewport()) {
                                            openCategorySheet(
                                              cat,
                                              section.vertical || "shopping",
                                            );
                                            return;
                                          }
                                          if (selectedStoreParam) {
                                            setSelectedCategory(cat);
                                            // On met à jour l'URL sans créer une
                                            // entrée d'historique « nue » : un
                                            // pushState(null) sortait du routeur
                                            // Next et un retour/avant pouvait
                                            // déclencher un rechargement complet.
                                            window.history.replaceState(
                                              window.history.state,
                                              "",
                                              `${storeUrl(selectedStoreParam)}?cat=${encodeURIComponent(cat)}`,
                                            );
                                            window.scrollTo({ top: 0 });
                                          } else {
                                            navigate(`/category/${categoryToSlug(cat)}`);
                                          }
                                        }}
                                        onMouseEnter={() => {
                                          const catUrl = selectedStoreParam
                                            ? `${storeUrl(selectedStoreParam)}?cat=${encodeURIComponent(cat)}`
                                            : `/category/${categoryToSlug(cat)}`;
                                          const link = document.createElement("link");
                                          link.rel = "prefetch";
                                          link.href = catUrl;
                                          document.head.appendChild(link);
                                        }}
                                        className="flex-shrink-0 flex items-center gap-0.5 text-[11px] md:text-xs font-semibold text-[color:var(--store-accent-text,var(--color-brand))] active:opacity-60 transition-opacity"
                                      >
                                        Voir tout
                                        <ChevronRight size={13} strokeWidth={3} />
                                      </button>
                                    )}
                                  </div>
                                  {/* 6 produits par section ; « Voir tout »
                                      ouvre la section complete. */}
                                  <ProductRail
                                    items={section.preview}
                                    ariaLabel={section.title}
                                    desktopColumns={6}
                                    keyOf={(product) => `${product.storeId}-${product.id}`}
                                    renderItem={(product, index) => renderCard(product, index)}
                                    fullWidthItem={(product) => isDigitalProduct(product)}
                                  />
                                </div>
                              );
                            })
                          )
                        );
                      })()}
                    </div>

                    {/* Load More Trigger
                        Le rembourrage est réduit une fois le catalogue épuisé :
                        sinon `py-20` laissait un grand vide sous la dernière
                        catégorie. Réduit aussi pendant le scroll (sentinel).
                        L'accueil affiche toutes ses sections d'un coup : le
                        sentinel reste dans le DOM (il porte l'observateur) mais
                        il est masqué. */}
                    <div
                      ref={loadMoreRef}
                      className={`${
                        isLoadingMore ? "py-16" : "pt-3 pb-0"
                      } flex flex-col items-center justify-center ${
                        searchTerm ||
                        activeHomeCategory ||
                        selectedCategory === WHOLESALE_FILTER
                          ? ""
                          : "hidden"
                      }`}
                    >
                      {isLoadingMore && (
                        <div className="flex flex-col items-center gap-3" role="status" aria-live="polite">
                          <Loader2 size={22} className="animate-spin text-brand spinner-always" aria-hidden="true" />
                          <p className="text-sm font-medium text-gray-500">
                            Chargement des produits…
                          </p>
                        </div>
                      )}
                      {/* Recherche : le serveur renvoie `searchLimit` résultats.
                          Tant qu'il en renvoie autant, il peut y en avoir plus —
                          on propose d'en charger davantage au lieu d'affirmer
                          faussement que tout a été vu. */}
                      {!hasMore && searchActive && ftsResults.length >= searchLimit && searchLimit < 120 && (
                        <button
                          type="button"
                          onClick={() => {
                            setSearchLimit((limit) => Math.min(limit + 30, 120));
                            currentPageRef.current = 0;
                          }}
                          className="rounded-full border border-gray-200 bg-white px-5 py-2.5 text-sm font-semibold text-gray-700 transition-colors hover:border-brand hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                        >
                          Charger plus de résultats
                        </button>
                      )}
                      {!hasMore && pagedProducts.length > 0 && !(searchActive && ftsResults.length >= searchLimit && searchLimit < 120) && (
                        <p className="text-xs font-medium text-gray-400">
                          {searchActive
                            ? 'Tous les résultats correspondants ont été affichés.'
                            : 'Vous avez vu tous les produits de cette sélection.'}
                        </p>
                      )}
                    </div>
                  </>
                ) : activeStores.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-20 text-gray-600">
                    <AlertCircle size={64} className="opacity-20 mb-4" aria-hidden="true" />
                    <p className="text-xl font-semibold text-gray-600 text-center">
                      Aucune boutique à afficher pour le moment.
                    </p>
                    <p className="text-sm text-gray-500 mt-2 mb-6">
                      Vérifiez votre connexion internet puis réessayez.
                    </p>
                    <Button
                      onClick={() => void loadPagedProducts(true)}
                      variant="primary"
                      size="md"
                      icon={<RotateCcw size={14} aria-hidden="true" />}
                    >
                      Réessayer
                    </Button>
                  </div>
                ) : isLoadingMore ? (
                  <div
                    className="flex flex-col items-center justify-center py-20"
                    role="status"
                    aria-live="polite"
                  >
                    <Loader2 size={40} className="text-brand animate-spin spinner-always" aria-hidden="true" />
                    <p className="text-sm font-medium text-gray-500 mt-4">
                      Chargement du catalogue…
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center py-20 text-gray-600">
                    <Search size={64} className="opacity-20 mb-4" aria-hidden="true" />
                    {searchTerm || selectedCategory !== "all" ? (
                      <>
                        <p className="text-xl font-semibold text-gray-600">
                          Aucun produit ne correspond à cette recherche.
                        </p>
                        <p className="text-sm text-gray-500 mt-2 mb-6">
                          Essayez un autre terme ou élargissez vos filtres.
                        </p>
                        <Button
                          onClick={() => {
                            setSearchTerm("");
                            setSelectedCategory("all");
                          }}
                          variant="outline"
                          size="md"
                        >
                          Voir tout le catalogue
                        </Button>
                      </>
                    ) : (
                      <p className="text-xl font-semibold text-gray-600">
                        Aucune boutique ne publie encore de produit.
                      </p>
                    )}
                  </div>
                )}
                  </>
                )}
              </>
            }
          />
          <Route
            path={["store/:storeParam", ":storeParam"]}
            /*
             * À la racine, un segment unique n'est une boutique que s'il ne
             * recouvre ni une route applicative (`/product`, `/login`…) ni une
             * vue cliente (`/cart`, `/feed`, `/boutiques`…). Sans ce filtre,
             * `/feed` aurait affiché une boutique fantôme nommée « feed ».
             */
            match={(pathname: string) => {
              /*
               * Une adresse n'est une boutique que si le serveur y a reconnu
               * une boutique (`initialStoreSlug`). Sans cette condition,
               * `/xyz-inconnu` comme `/store/login` tombaient dans la vue
               * boutique et affichaient « Boutique introuvable » au-dessus du
               * catalogue ; la place de marché prend maintenant le relais.
               */
              if (!initialStoreSlug) return false;
              const segments = pathname.split("/").filter(Boolean);
              if (segments.length !== 1) return true;
              const [segment] = segments;
              return (
                segment === initialStoreSlug ||
                (!isReservedRootSegment(segment) &&
                  !isClientRootSegment(segment))
              );
            }}
            element={
              <StoreAppearanceProvider
                /*
                 * `storeAppearance` (et non `selectedStore.appearance`) : la
                 * valeur tient compte de l'apparence lue sur la fiche de la
                 * boutique par le serveur, donc d'une publication qui vient
                 * d'être faite — le catalogue, lui, peut avoir une heure de
                 * retard.
                 */
                value={storeAppearance}
                className={
                  storeStickyCart && cartItemsCount > 0
                    ? "min-h-full pb-24 lg:pb-0"
                    : "min-h-full"
                }
              >
              <>
                {renderStoreProfile()}
                {/*
                 * Les sections de vitrine (hero, sélection, texte, FAQ,
                 * horaires, paiements…) ne sont plus rendues : la fonction a
                 * été retirée de l'éditeur d'apparence (tâche 74) et le
                 * catalogue enchaîne directement sur les onglets. Les données
                 * restent en base, simplement plus affichées.
                 */}

                {/* Navigation de la boutique : onglets sobres comme un profil. */}
                <div className={`sticky top-0 z-30 -mx-4 mb-5 grid grid-cols-2 border-b border-gray-200 bg-white md:static md:mx-0 ${tabsHidden ? "-translate-y-full opacity-0 pointer-events-none" : "translate-y-0 opacity-100"} transition-all duration-300`}>
                  <button
                    type="button"
                    onClick={() => setStoreTab("products")}
                    aria-pressed={storeTab === "products"}
                    className={`flex min-h-12 items-center justify-center gap-2 border-b-2 px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/40 ${storeTab === "products" ? "border-brand text-gray-900" : "border-transparent text-gray-500 hover:text-gray-900"}`}
                    style={storeTab === "products" ? { color: "var(--store-accent-text)" } : undefined}
                  >
                    <ShoppingBasketIcon size={16} aria-hidden="true" /> Produits
                  </button>
                  <button
                    type="button"
                    onClick={() => setStoreTab("reviews")}
                    aria-pressed={storeTab === "reviews"}
                    className={`flex min-h-12 items-center justify-center gap-2 border-b-2 px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/40 ${storeTab === "reviews" ? "border-brand text-gray-900" : "border-transparent text-gray-500 hover:text-gray-900"}`}
                    style={storeTab === "reviews" ? { color: "var(--store-accent-text)" } : undefined}
                  >
                    <Star size={16} aria-hidden="true" /> Avis
                  </button>
                </div>

                {storeTab === "products" ? (
                  <>
                    {/* Recherche dans la boutique : même habillage que la
                        barre de l'accueil — une capsule bordée d'encre, la croix
                        pour vider et le bouton d'encre à droite. Le filtrage
                        reste instantané ; valider referme seulement le clavier
                        du téléphone. */}
                    <form
                      role="search"
                      className="mb-4"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const input =
                          event.currentTarget.querySelector("input");
                        input?.blur();
                      }}
                    >
                      <div className="flex h-11 items-stretch overflow-hidden rounded-full border-[1.5px] border-brand bg-white transition-shadow focus-within:shadow-[0_0_0_3px_var(--color-brand-tint)]">
                        <label
                          htmlFor="store-search-input"
                          className="sr-only"
                        >
                          Chercher dans cette boutique
                        </label>
                        <input
                          id="store-search-input"
                          type="search"
                          placeholder="Chercher dans cette boutique…"
                          value={storeSearchTerm}
                          onChange={(e) => setStoreSearchTerm(e.target.value)}
                          autoComplete="off"
                          autoCorrect="off"
                          spellCheck={false}
                          enterKeyHint="search"
                          className="no-global-border min-w-0 flex-1 appearance-none rounded-none border-0 bg-transparent py-0 pl-4 pr-3 text-[14px] text-[#3a4046] shadow-none outline-none placeholder:text-[#767676] [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
                        />
                        {storeSearchTerm.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setStoreSearchTerm("")}
                            className="flex shrink-0 items-center justify-center px-1.5 text-[#767676] transition-colors hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                            aria-label="Effacer la recherche dans la boutique"
                          >
                            <X size={16} aria-hidden="true" />
                          </button>
                        )}
                        <button
                          type="submit"
                          className="text-[color:var(--store-on-accent,#fff)] flex shrink-0 items-center justify-center gap-2 rounded-r-full bg-brand px-4 text-[13px] font-semibold transition-colors hover:bg-brand-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/70 sm:px-6 sm:text-[14px]"
                          aria-label="Rechercher dans cette boutique"
                        >
                          <Search
                            size={16}
                            strokeWidth={2.5}
                            aria-hidden="true"
                          />
                          <span className="hidden sm:inline">Rechercher</span>
                        </button>
                      </div>
                    </form>

                    {/* Category page header */}
                    {activeStoreCategory && (
                      <div className="flex items-center justify-between mb-5">
                        <a
                          href={location.pathname}
                          onClick={(e) => {
                            e.preventDefault();
                            handleGoBack(location.pathname);
                          }}
                          className="flex items-center gap-2.5 min-w-0 active:opacity-60 transition-opacity"
                        >
                          <span className="w-9 h-9 rounded-full bg-gray-50 border border-gray-100 flex items-center justify-center flex-shrink-0">
                            <ChevronLeft size={18} strokeWidth={3} />
                          </span>
                          <span className="text-base md:text-xl font-semibold text-gray-900 truncate max-w-[55vw]">
                            {activeStoreCategory}
                          </span>
                        </a>
                        <span className="text-[11px] font-semibold text-gray-400 flex-shrink-0">
                          {filteredProducts.length} produits
                        </span>
                      </div>
                    )}

                    {storeAppearance.layout.filters && storeCatalogueCategories.length > 1 && (
                      <div className="-mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
                        {["all", ...storeCatalogueCategories].map((category) => {
                          const active = selectedCategory === category;
                          return (
                            <button
                              key={category}
                              type="button"
                              aria-pressed={active}
                              onClick={() => {
                                setSelectedCategory(category);
                                window.scrollTo({ top: 0 });
                              }}
                              className={`shrink-0 rounded-full border px-3 py-1.5 text-[12px] transition-colors ${
                                active
                                  ? "border-[#2e3236] bg-[#2e3236] text-white"
                                  : "border-[#e6e6e6] bg-white text-[#333333]"
                              }`}
                              style={active ? { backgroundColor: "var(--store-accent)", borderColor: "var(--store-accent)" } : undefined}
                            >
                              {category === "all" ? "Tout" : category}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <div className="relative space-y-7 md:space-y-12">
                      {storeSearchActive && pagedProducts.length === 0 && filteredProducts.length > 0 ? (
                        /* Recherche en cours dans la boutique : squelettes. */
                        <div
                          className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 md:gap-3"
                          role="status"
                          aria-live="polite"
                          aria-label="Recherche en cours"
                        >
                          {Array.from({ length: 10 }).map((_, i) => (
                            <ProductSkeleton key={`store-search-skeleton-${i}`} />
                          ))}
                        </div>
                      ) : pagedProducts.length > 0 ? (
                        activeStoreCategory ? (
                          /* Full category grid */
                          <div data-store-grid="" className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6 md:gap-3">
                            {pagedProducts.map((product, index) => (
                              <ProductTile
                                key={`${product.storeId}-${product.id}`}
                                product={product}
                                eager={index < 3}
                                onClick={() =>
                                  safeNavigate(
                                    `/product/${generateProductSlug(product)}`,
                                  )
                                }
                                onPrefetch={() => warmProduct({ id: product.id, image: product.image })}
                                onAddToCart={handleCardAddToCart}
                              />
                            ))}
                          </div>
                        ) : (
                          /* Sections groupées : 20 produits par catégorie dans la
                             rangée du téléphone, 6 dans la grille au-delà. */
                          (() => {
                            // La verticale entre dans la clef : une section ne doit jamais
                          // regrouper un plat et un produit de commerce sous la
                          // meme categorie.
                          // Toute la liste filtrée est groupée (pas seulement
                          // le premier lot de 20 de la pagination paresseuse) :
                          // sinon certaines sections n'affichaient un seul
                          // produit tant que l'utilisateur ne défilait pas.
                          // Chaque section reste plafonnée à SECTION_PREVIEW_COUNT.
                          const groups: Record<string, typeof filteredProducts> = {};
                          filteredProducts.forEach((p) => {
                            const cat = p.mainCategory || p.category || "Autre";
                            const key = `${verticalOfProduct(p)}::${cat}`;
                            if (!groups[key]) groups[key] = [];
                            groups[key].push(p);
                          });

                            // Commerce d'abord, puis restauration ; a l'interieur de chaque
                          // verticale on garde l'ordre historique.
                          const sortedCats = Object.keys(groups).sort(
                            (a: string, b: string) => {
                              const [va, ca] = a.split("::");
                              const [vb, cb] = b.split("::");
                              const rank = (v: string) => (v === "shopping" ? 0 : v === "food" ? 1 : 2);
                              if (va !== vb) return rank(va) - rank(vb);
                              const catOrder = [...MAIN_CATEGORIES, ...DIGITAL_MAIN_CATEGORIES];
                              const idxA = catOrder.indexOf(ca);
                              const idxB = catOrder.indexOf(cb);
                              return (
                                (idxA === -1 ? 999 : idxA) -
                                (idxB === -1 ? 999 : idxB)
                              );
                            },
                          );

                            const renderCard = (product: StorefrontProduct, index = 0) => (
                              <ProductTile
                                key={`${product.storeId}-${product.id}`}
                                product={product}
                                eager={index < 3}
                                onAddToCart={handleCardAddToCart}
                                onClick={() =>
                                  safeNavigate(
                                    `/product/${generateProductSlug(product)}`,
                                  )
                                }
                                onPrefetch={() => warmProduct({ id: product.id, image: product.image })}
                              />
                            );

                                                      return sortedCats.map((groupKey) => {
                            const sectionItems = groups[groupKey].slice(
                              0,
                              STORE_MOBILE_SECTION_COUNT,
                            );
                            // La clef porte la verticale ; seul le nom de la categorie est
                            // affiche et utilise pour le filtre, sinon le titre afficherait
                            // un libelle technique.
                            const cat = groupKey.slice(groupKey.indexOf("::") + 2);
                            const vertical = groupKey.slice(0, groupKey.indexOf("::")) as "shopping" | "food" | "digital";
                              // Pas de titre de groupe redondant avec la
                              // catégorie déjà filtrée via les chips.
                              const showGroupHeader =
                                selectedCategory === "all" ||
                                cat !== selectedCategory;
                              return (
                              <div
                                key={groupKey}
                                className="   duration-500"
                              >
                                {showGroupHeader && (
                                  <div className={`flex items-center justify-between gap-3 mb-4`}>
                                    <h3 className="text-sm md:text-base font-semibold text-gray-900 truncate">
                                        {cat}
                                        {vertical === "food" && (
                                          <span className="ml-2 align-middle text-[10px] font-semibold uppercase tracking-wide text-[color:var(--store-accent-text,var(--color-brand))]">
                                            Restauration
                                          </span>
                                        )}
                                      </h3>
                                    <button
                                      onClick={() => {
                                        if (isMobileSheetViewport()) {
                                          openCategorySheet(cat, vertical);
                                          return;
                                        }
                                        setSelectedCategory(cat);
                                        // Même raison que plus haut : on garde
                                        // l'état d'historique posé par Next pour
                                        // éviter une navigation dure au retour.
                                        window.history.replaceState(
                                          window.history.state,
                                          "",
                                          `${location.pathname}?cat=${encodeURIComponent(cat)}`,
                                        );
                                        window.scrollTo({ top: 0 });
                                      }}
                                      onMouseEnter={() => {
                                        const catUrl = `${location.pathname}?cat=${encodeURIComponent(cat)}`;
                                        const link = document.createElement("link");
                                        link.rel = "prefetch";
                                        link.href = catUrl;
                                        document.head.appendChild(link);
                                      }}
                                      className="flex-shrink-0 flex items-center gap-0.5 text-[11px] md:text-xs font-semibold text-[color:var(--store-accent-text,var(--color-brand))] active:opacity-60 transition-opacity"
                                    >
                                      Voir tout
                                      <ChevronRight size={13} strokeWidth={3} />
                                    </button>
                                  </div>
                                )}
                                <ProductRail
                                  items={sectionItems}
                                  ariaLabel={cat}
                                  desktopColumns={storeAppearance.layout.desktopColumns}
                                  keyOf={(product) => `${product.storeId}-${product.id}`}
                                  renderItem={(product, index) => renderCard(product, index)}
                                  fullWidthItem={(product) => isDigitalProduct(product)}
                                  /* Pas de puces de pagination sur la boutique :
                                     la rangée se parcourt au doigt, sans
                                     pagination à dix points. */
                                  showDots={false}
                                  limitFromSm={SECTION_PREVIEW_COUNT}
                                />
                              </div>
                              );
                            });
                          })()
                        )
                      ) : !isLoadingMore ? (
                        <div className="col-span-full flex flex-col items-center justify-center py-20 bg-white rounded-3xl border border-dashed border-gray-200">
                          <Search size={48} className="text-gray-200 mb-4" aria-hidden="true" />
                          <p className="text-base font-semibold text-gray-600 text-center">
                            Aucun produit dans cette sélection
                          </p>
                        </div>
                      ) : null}
                    </div>

                    {/* Load More Trigger */}
                    <div
                      ref={loadMoreRef}
                      className={`${
                        isLoadingMore ? "py-10" : "py-4"
                      } flex flex-col items-center justify-center`}
                    >
                      {isLoadingMore && (
                        <div className="flex flex-col items-center gap-3">
                          <Loader2
                            size={32}
                            className="text-brand animate-spin spinner-always"
                          />
                          <p className="text-[10px] font-semibold text-gray-600 uppercase tracking-widest">
                            Chargement des produits...
                          </p>
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="   duration-500">
                    {loadingStoreReviews ? (
                      <div className="flex flex-col items-center justify-center py-20">
                        <Loader2
                          size={32}
                          className="text-brand animate-spin mb-4 spinner-always"
                        />
                        <p className="text-xs font-semibold text-gray-600 uppercase tracking-widest">
                          Chargement des avis...
                        </p>
                      </div>
                    ) : storeReviews.length > 0 ? (
                      <div className="flex flex-col gap-4">
                        {/* Rating Summary */}
                        {(() => {
                          const avg =
                            storeReviews.reduce(
                              (s, r) => s + (r.rating || 0),
                              0,
                            ) / storeReviews.length;
                          const dist = [5, 4, 3, 2, 1].map((n) => ({
                            n,
                            count: storeReviews.filter(
                              (r) => Math.round(r.rating) === n,
                            ).length,
                          }));
                          return (
                            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 md:p-5 flex items-center gap-5">
                              <div className="text-center flex-shrink-0">
                                <p className="text-3xl md:text-4xl font-semibold text-gray-900 leading-none">
                                  {avg.toFixed(1)}
                                </p>
                                <div className="flex gap-0.5 justify-center mt-1.5">
                                  {[...Array(5)].map((_, i) => (
                                    <Star
                                      key={i}
                                      size={12}
                                      fill={
                                        i < Math.round(avg)
                                          ? "currentColor"
                                          : "none"
                                      }
                                      className={
                                        i < Math.round(avg)
                                          ? "text-yellow-400"
                                          : "text-gray-200"
                                      }
                                    />
                                  ))}
                                </div>
                                <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider mt-1">
                                  {storeReviews.length} avis
                                </p>
                              </div>
                              <div className="flex-grow space-y-1">
                                {dist.map(({ n, count }) => (
                                  <div
                                    key={n}
                                    className="flex items-center gap-2"
                                  >
                                    <span className="text-[10px] font-semibold text-gray-400 w-6 text-right flex items-center justify-end gap-0.5">
                                      {n}<Star size={8} fill="currentColor" />
                                    </span>
                                    <div className="flex-grow h-1.5 bg-gray-100 rounded-full overflow-hidden">
                                      <div
                                        className="h-full bg-yellow-400 rounded-full transition-all duration-500"
                                        style={{
                                          width: `${storeReviews.length ? (count / storeReviews.length) * 100 : 0}%`,
                                        }}
                                      />
                                    </div>
                                    <span className="text-[10px] font-semibold text-gray-400 w-4">
                                      {count}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          );
                        })()}

                        <div className="flex flex-col gap-3 md:grid md:grid-cols-2 md:gap-4">
                          {(showAllStoreReviews
                            ? storeReviews
                            : storeReviews.slice(0, 5)
                          ).map((review) => (
                            <div
                              key={review.id}
                              className="w-full bg-white p-4 rounded-2xl border border-gray-100 shadow-sm transition-all hover:shadow-md"
                            >
                              <div className="flex justify-between items-start mb-3">
                                <div className="min-w-0 overflow-hidden">
                                    <p className="font-semibold text-gray-900 text-xs leading-none mb-1 truncate max-w-[120px]">
                                      {maskName(review.author)}
                                    </p>
                                    <div className="flex gap-0.5">
                                      {[...Array(5)].map((_, i) => (
                                        <Star
                                          key={i}
                                          size={8}
                                          fill={
                                            i < review.rating
                                              ? "currentColor"
                                              : "none"
                                          }
                                          className={
                                            i < review.rating
                                              ? "text-yellow-400"
                                              : "text-gray-200"
                                          }
                                        />
                                      ))}
                                    </div>
                                </div>
                                <div className="text-right flex flex-col items-end gap-0.5 shrink-0">
                                  <span className="text-[10px] font-semibold text-gray-400">
                                    {new Date(review.date).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" })}
                                  </span>
                                  <div className="flex items-center gap-1 text-[10px] text-emerald-600 font-medium">
                                    <CheckCircle2 size={9} className="text-emerald-500" />
                                    <span>Avis vérifié</span>
                                  </div>
                                </div>
                              </div>
                              <p className="text-gray-500 text-[11px] leading-relaxed mb-3 line-clamp-3">
                                {review.comment}
                              </p>
                              {review.sellerReply && (
                                <div className="mb-3 ml-3 pl-2.5 border-l-2 border-brand/40 bg-[#f5f5f5]/40 rounded-r-lg px-2.5 py-1.5">
                                  <p className="text-[10px] font-semibold uppercase tracking-widest text-[color:var(--store-accent-text,var(--color-brand))] mb-0.5">
                                    Réponse du vendeur
                                  </p>
                                  <p className="text-[11px] text-gray-600 leading-relaxed">
                                    {review.sellerReply}
                                  </p>
                                </div>
                              )}
                              {review.productId && (
                                <div
                                  onClick={() =>
                                    safeNavigate(`/product/${review.productId}`)
                                  }
                                  className="flex items-center gap-3 bg-gray-50/50 p-2 rounded-xl border border-gray-100 cursor-pointer hover:bg-gray-100 transition-all"
                                >
                                  <div className="w-10 h-10 rounded-lg overflow-hidden flex-shrink-0 bg-white border border-gray-100 relative">
                                    <Image
                                      src={
                                        allProducts.find(
                                          (p) => p.id === review.productId,
                                        )?.image || ""
                                      }
                                      alt="Product"
                                      fill
                                      className="object-cover"
                                      sizes="40px"
                                    unoptimized={needsNoOptimization(allProducts.find((p) => p.id === review.productId)?.image || "")}
                                    />
                                  </div>
                                  <div className="flex-grow min-w-0">
                                    <p className="text-[10px] font-semibold text-gray-900 truncate">
                                      {allProducts.find(
                                        (p) => p.id === review.productId,
                                      )?.name || "Produit"}
                                    </p>
                                    <p className="text-[10px] font-semibold text-gray-600 uppercase tracking-wider">
                                      Voir le produit
                                    </p>
                                  </div>
                                  <ChevronRight
                                    size={14}
                                    className="text-gray-500 mr-1"
                                  />
                                </div>
                              )}
                            </div>
                          ))}
                        </div>

                        {storeReviews.length > 5 && !showAllStoreReviews && (
                          <button
                            onClick={() => setShowAllStoreReviews(true)}
                            className="w-full py-4 bg-gray-900 text-white rounded-2xl font-semibold text-sm shadow-xl transition-all hover:bg-brand flex items-center justify-center gap-2"
                          >
                            Voir plus d&apos;avis ({storeReviews.length - 5})
                            <ChevronRight size={16} className="rotate-90" />
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-col items-center justify-center py-20 bg-white rounded-3xl border border-dashed border-gray-200">
                        <div className="w-16 h-16 rounded-2xl bg-gray-50 flex items-center justify-center mb-6">
                          <Star size={32} className="text-gray-200" />
                        </div>
                        <p className="text-sm font-semibold text-gray-600 uppercase tracking-widest text-center">
                          Aucun avis pour le moment
                        </p>
                        <p className="text-[11px] text-gray-500 mt-2 text-center max-w-[200px]">
                          Les avis des clients sur les produits s&apos;afficheront
                          ici.
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </>
                {storeStickyCart && cartItemsCount > 0 && (
                  <div
                    className="lg:hidden fixed inset-x-0 bottom-0 z-[70] border-t border-gray-100 bg-white px-3 pt-2.5"
                    style={{ paddingBottom: "calc(10px + env(safe-area-inset-bottom, 0px))" }}
                  >
                    <button
                      type="button"
                      onClick={() => safeNavigate("/cart")}
                      className="flex h-12 w-full items-center justify-between rounded-full bg-brand px-4 text-[color:var(--store-on-accent,#fff)] active:brightness-95 transition-[filter]"
                    >
                      <span className="flex items-center gap-2 text-[13px] font-medium">
                        <ShoppingCart size={15} strokeWidth={2.5} />
                        {cartItemsCount > 99 ? "99+" : cartItemsCount} article{cartItemsCount > 1 ? "s" : ""}
                      </span>
                      <span className="text-[13px] font-semibold tabular-nums">
                        {formatCurrency(Math.max(0, baseCartTotal - discountAmount))}
                      </span>
                    </button>
                  </div>
                )}
              </StoreAppearanceProvider>
            }
          />
          <Route
            path="liste/:kind"
            element={
              <ProductListPage
                kind={listKind ?? ""}
                products={allProducts as HomeProduct[]}
                stores={activeStores}
                loading={isInitialLoading}
                onOpenProduct={openHomeProduct}
                onQuickAdd={quickAddHomeProduct}
                onBuyNow={handleHomeBuyNow}
                onBack={() => safeNavigate("/")}
                onOpenList={(slug) => safeNavigate(`/liste/${slug}`)}
              />
            }
          />
          <Route
            path="boutiques"
            element={
              <AllStoresPage
                stores={activeStores}
                loading={isInitialLoading}
                onOpenStore={(slug) => safeNavigate(storeUrl(slug))}
                onBack={() => safeNavigate("/")}
              />
            }
          />
          <Route
            path="product/:productId"
            element={
              <StoreAppearanceProvider
                value={
                  activeStores.find((entry) => entry.id === selectedProductDetails?.storeId)?.appearance
                }
                className="min-h-full"
              >
                {renderProductDetailsView(selectedProductDetails)}
              </StoreAppearanceProvider>
            }
          />
          <Route path="cart" element={renderCart()} />
        </Routes>
      </main>

      {/* Footer - Home only */}
      {(location.pathname === "/" ||
        !location.pathname ||
        location.pathname === "" ||
        isStandalonePage) && (
        <MarketplaceFooter reserveCartBar={showStickyCartBar && !isStandalonePage} />
      )}

      {/* Barre panier fixe : visible sur les pages de decouverte uniquement.
          La fiche produit a sa propre barre d'action. La condition est
          factorisee dans `showStickyCartBar` pour que la barre et la reserve
          d'espace en bas de page ne puissent jamais diverger.

          Même habillage que la barre de la fiche produit : bandeau blanc,
          filet superieur, ombre discrete, bouton d'encre en pilule de 48px.
          Le decalage au clavier est conserve (la barre reste au-dessus des
          champs de la page panier). */}
      {showStickyCartBar && (
        <div
          ref={cartBarRef}
          className="fixed left-0 right-0 z-[3000] bg-white border-t border-gray-100 shadow-[0_-4px_16px_rgba(0,0,0,0.07)] px-3 pt-2.5"
          style={{
            bottom: keyboardOffset || 0,
            paddingBottom: "calc(10px + env(safe-area-inset-bottom, 0px))",
          }}
        >
          <button
            onClick={() => {
              setIsCartButtonLoading(true);
              safeNavigate("/cart");
            }}
            disabled={isCartButtonLoading}
            className="pointer-events-auto w-full h-12 px-4 rounded-full bg-brand active:bg-brand-hover text-[color:var(--store-on-accent,#fff)] font-semibold text-[13px] shadow-sm shadow-black/25 flex items-center justify-center gap-1.5 transition-colors disabled:opacity-70 disabled:active:bg-brand"
          >
            {isCartButtonLoading ? (
              <>
                <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin spinner-always" />
                <span className="whitespace-nowrap">Chargement...</span>
              </>
            ) : (
              <>
                <span className="relative flex-shrink-0">
                  <ShoppingCart size={15} strokeWidth={2.5} />
                  <span
                    key={cartItemsCount}
                    className="absolute -top-2 -right-2.5 bg-gray-900 text-white text-[10px] min-w-[18px] h-[18px] px-1 flex items-center justify-center rounded-full border-2 border-brand font-semibold tabular-nums"
                  >
                    {cartItemsCount > 99 ? "99+" : cartItemsCount}
                  </span>
                </span>
                <span className="truncate">
                  Voir mon panier <span className="opacity-40 mx-1">•</span>{" "}
                  {Number(cartTotal) > 0 ? formatCurrency(Number(cartTotal) || 0) : "Gratuit"}
                </span>
              </>
            )}
          </button>
        </div>
      )}

      {showAuthModal && (
        <div className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center">
          <div
            className="fixed inset-0 bg-ink/60 backdrop-blur-md"
            onClick={() => setShowAuthModal(false)}
          />
          <div className="relative w-full sm:max-w-sm bg-white rounded-t-[28px] sm:rounded-[32px] shadow-2xl overflow-hidden sm:my-auto animate-in slide-in-from-bottom-4 fade-in duration-200 sm:slide-in-from-bottom-0 sm:zoom-in-95">
            <div className="sm:hidden flex justify-center pt-3 pb-0">
              <div className="w-10 h-1 rounded-full bg-gray-200" />
            </div>

            <button
              onClick={() => setShowAuthModal(false)}
              className="absolute top-4 right-4 z-10 w-9 h-9 flex items-center justify-center rounded-full bg-gray-100/80 hover:bg-gray-200 text-gray-600 transition-colors"
              aria-label="Fermer"
            >
              <X size={18} />
            </button>

            <div className="px-6 pt-1 sm:pt-2 pb-[max(env(safe-area-inset-bottom),24px)] sm:pb-8 max-h-[92dvh] overflow-y-auto no-scrollbar">
              {authSent ? (
                <div className="text-center pt-6 sm:pt-2">
                  <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-green-100 text-green-600 mb-4">
                    <MailCheck size={28} />
                  </div>
                  <h2 className="text-xl md:text-2xl font-semibold text-gray-900 mb-1 leading-tight">
                    Vérifiez votre email
                  </h2>
                  <p className="text-gray-500 font-normal text-sm mb-6 leading-relaxed">
                    Un lien {authMode === "login" ? "de connexion" : "d’activation"} a été
                    envoyé à{" "}
                    <span className="font-semibold text-gray-700">{authForm.email}</span>. Cliquez
                    dessus pour{" "}
                    {authMode === "login" ? "vous connecter" : "activer votre compte"}.
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setAuthSent(false)}
                    fullWidth
                    size="lg"
                    className="mb-3"
                  >
                    Envoyer un autre lien
                  </Button>
                  <Button
                    type="button"
                    onClick={() => {
                      setShowAuthModal(false);
                      setAuthSent(false);
                      setAuthForm({ name: "", email: "" });
                    }}
                    fullWidth
                    size="lg"
                  >
                    Fermer
                  </Button>
                </div>
              ) : (
                <>
                  <div className="mt-3 sm:mt-1 mb-6">
                    <div className="bg-gray-100 rounded-2xl p-1 flex">
                      {(["login", "register"] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => {
                            setAuthMode(mode);
                            setAuthSent(false);
                          }}
                          className={`flex-1 py-2.5 rounded-xl text-sm font-semibold transition-all ${
                            authMode === mode
                              ? "bg-white text-ink shadow-sm"
                              : "text-gray-500 hover:text-gray-700"
                          }`}
                        >
                          {mode === "login" ? "Connexion" : "Inscription"}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="text-center mb-6">
                    <h2 className="text-xl md:text-2xl font-semibold text-gray-900 mb-1 leading-tight">
                      {authMode === "login"
                        ? "Ravi de vous revoir !"
                        : "Bienvenue parmi nous"}
                    </h2>
                    <p className="text-gray-500 font-normal text-xs md:text-sm">
                      {authMode === "login"
                        ? "Connectez-vous pour continuer vos achats."
                        : "Créez votre compte en quelques secondes."}
                    </p>
                  </div>

                  <form onSubmit={handleAuthSubmit} className="space-y-4">
                    {authMode === "register" && (
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1.5 uppercase tracking-wide">
                          Nom complet
                        </label>
                        <div className="relative">
                          <User
                            size={18}
                            className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                          />
                          <input
                            required
                            type="text"
                            autoComplete="name"
                            value={authForm.name}
                            onChange={(e) =>
                              setAuthForm({ ...authForm, name: e.target.value })
                            }
                            placeholder="Votre nom et prénom"
                            className="w-full pl-11 pr-4 py-3.5 bg-gray-50 border border-gray-100 rounded-2xl text-base text-gray-700 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-brand/20 focus:bg-white focus:border-brand transition-all"
                          />
                        </div>
                      </div>
                    )}
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1.5 uppercase tracking-wide">
                        Adresse email
                      </label>
                      <div className="relative">
                        <Mail
                          size={18}
                          className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                        />
                        <input
                          required
                          type="email"
                          autoComplete="email"
                          value={authForm.email}
                          onChange={(e) =>
                            setAuthForm({ ...authForm, email: e.target.value })
                          }
                          placeholder="exemple@email.com"
                          className="w-full pl-11 pr-4 py-3.5 bg-gray-50 border border-gray-100 rounded-2xl text-base text-gray-700 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-brand/20 focus:bg-white focus:border-brand transition-all"
                        />
                      </div>
                    </div>

                    <Button
                      type="submit"
                      loading={isProcessingAuth}
                      loadingText={
                        authMode === "login" ? "Envoi du lien..." : "Envoi du lien..."
                      }
                      fullWidth
                      size="lg"
                      className="mt-2 rounded-2xl"
                    >
                      {authMode === "login"
                        ? "Recevoir le lien de connexion"
                        : "Créer mon compte"}
                    </Button>

                    <p className="text-center text-[11px] text-gray-400 leading-relaxed">
                      En continuant, vous acceptez nos conditions d’utilisation et notre
                      politique de confidentialité.
                    </p>
                  </form>
                </>
              )}
            </div>
          </div>
        </div>
      )}
      {/* Image Full-Size Modal */}
      {isImageModalOpen && (() => {
        const zoomSrc =
          currentZoomImage ||
          selectedDetailImage ||
          selectedProductDetails?.image ||
          "";
        const zoomIdx = zoomGallery.indexOf(zoomSrc);
        const canNavigate = zoomGallery.length > 1;
        const step = (dir: 1 | -1) => {
          if (!canNavigate || zoomIdx === -1) return;
          const next =
            (zoomIdx + dir + zoomGallery.length) % zoomGallery.length;
          setCurrentZoomImage(zoomGallery[next]);
        };
        return (
          <div
            className="fixed inset-0 z-[1200] bg-black/95 backdrop-blur-xl flex items-center justify-center duration-300"
            onClick={() => setIsImageModalOpen(false)}
          >
            <button
              onClick={() => setIsImageModalOpen(false)}
              className="absolute top-5 right-5 w-11 h-11 bg-white/10 hover:bg-white/20 rounded-full text-white transition-all active:scale-95 z-50 flex items-center justify-center"
              aria-label="Fermer l'image"
            >
              <X size={22} />
            </button>
            <div
              className="w-full h-full p-4 md:p-14 flex items-center justify-center"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="relative w-full h-full">
                <Image
                  src={zoomSrc}
                  fill
                  quality={95}
                  sizes="100vw"
                  className="object-contain shadow-2xl rounded-2xl select-none"
                  style={{ touchAction: "pinch-zoom" }}
                  alt="Full Size Product"
                unoptimized={needsNoOptimization(zoomSrc)}
                />
                {canNavigate && (
                  <>
                    <button
                      onClick={() => step(-1)}
                      aria-label="Image précédente"
                      className="absolute left-1 top-1/2 -translate-y-1/2 w-11 h-11 bg-white/10 hover:bg-white/25 rounded-full text-white flex items-center justify-center transition-all active:scale-90"
                    >
                      <ChevronLeft size={22} strokeWidth={2.5} />
                    </button>
                    <button
                      onClick={() => step(1)}
                      aria-label="Image suivante"
                      className="absolute right-1 top-1/2 -translate-y-1/2 w-11 h-11 bg-white/10 hover:bg-white/25 rounded-full text-white flex items-center justify-center transition-all active:scale-90"
                    >
                      <ChevronRight size={22} strokeWidth={2.5} />
                    </button>
                    <span className="absolute bottom-3 left-1/2 -translate-x-1/2 bg-black/50 text-white text-[10px] font-semibold px-2.5 py-1 rounded-full tabular-nums">
                      {zoomIdx + 1}/{zoomGallery.length}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* 📲 Bannière installation PWA (mobile, accueil uniquement) */}
      {canInstallPwa && location.pathname === "/" && (
        <div
          className="md:hidden fixed left-3 right-3 z-[880]"
          style={{
            bottom: "calc(76px + env(safe-area-inset-bottom, 0px))",
          }}
        >
          <div className="bg-gray-900 text-white rounded-2xl p-3 flex items-center gap-3 shadow-2xl">
            <div className="w-9 h-9 bg-brand rounded-xl grid place-items-center shrink-0">
              <ShoppingBasketIcon size={18} />
            </div>
            <div className="flex-grow min-w-0">
              <p className="text-xs font-semibold">Installer PosMarket</p>
              <p className="text-[10px] text-white/60 font-semibold">
                Accès rapide depuis ton écran d&apos;accueil
              </p>
            </div>
            <button
              onClick={installPwa}
              className="px-3 py-2 bg-white text-gray-900 rounded-xl text-[10px] font-semibold uppercase shrink-0 active:scale-95 transition-transform"
            >
              Installer
            </button>
            <button
              onClick={dismissInstall}
              aria-label="Fermer"
              className="p-1.5 -m-1 text-white/50 hover:text-white shrink-0"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}
      {isBulkOrderOpen && (
        <BulkOrderModal
          isOpen={isBulkOrderOpen}
          onClose={() => setIsBulkOrderOpen(false)}
          products={allProducts as Array<StorefrontProduct>}
          onAddToCart={handleBulkAddToCart}
          formatCurrency={formatCurrency}
        />
      )}

      {/* Liste complète d'une catégorie en bottom sheet (mobile), ouverte par
          les boutons « Voir tout » des sections de l'accueil et des boutiques. */}
      <BottomSheet
        open={Boolean(sheetCategory)}
        onClose={closeCategorySheet}
        bottomInset={cartBarInset}
        title={sheetCategory?.cat}
        subtitle={
          sheetCategory
            ? `${formatNumber(sheetCategoryProducts.length)} produit${
                sheetCategoryProducts.length > 1 ? "s" : ""
              }`
            : undefined
        }
      >
        <div className="px-4 pt-4 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]">
          {sheetCategoryProducts.length > 0 ? (
            <div className="grid grid-cols-2 gap-2">
              {sheetCategoryProducts.map((product, index) => (
                <ProductTile
                  key={`${product.storeId}-${product.id}`}
                  product={product}
                  eager={index < 4}
                  onAddToCart={handleCardAddToCart}
                  onBuyNow={handleCardBuyNow}
                  onClick={() =>
                    safeNavigate(
                      `/product/${generateProductSlug(product)}`,
                    )
                  }
                  onPrefetch={() => warmProduct({ id: product.id, image: product.image })}
                />
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-16">
              <ShoppingBasketIcon size={44} className="text-gray-200 mb-3" aria-hidden="true" />
              <p className="text-sm font-semibold text-gray-600 text-center">
                Aucun produit dans cette catégorie pour le moment.
              </p>
            </div>
          )}
        </div>
      </BottomSheet>

      {/* Choix du moyen de paiement — achat direct d'un fichier numérique.
          Feuille collée en bas sur mobile, panneau centré sur grand écran. */}
      {digitalBuyTarget && (() => {
        /*
         * Achat direct d'un fichier : tout se règle ici — moyen de paiement,
         * e-mail de livraison, guichet du fournisseur, puis téléchargement.
         * Aucune page intermédiaire (ni coordonnées, ni récapitulatif).
         */
        /*
         * Une seule feuille pour les six natures d'offre : la ligne d'en-tête,
         * le prix affiché et les champs au-dessus de l'e-mail changent, le
         * reste (e-mail, moyen de paiement, succès) est commun.
         */
        const offerKind = normalizeDigitalKind(digitalOffer?.kind);
        /* Textes de la feuille : une offre de créneau ne parle pas de fichier. */
        const sheetCopy = digitalSheetCopy(offerKind);
        const chosenPlan =
          digitalOffer?.plans.find((plan) => plan.id === digitalPlanId) || null;
        const wantsAmount = digitalOffer?.cta === "pay_want";
        const typedAmount = Number(digitalAmount);
        const chosenVariant =
          digitalOffer?.variants.find((variant) => variant.id === digitalVariantId) || null;
        const price = wantsAmount
          ? Number.isFinite(typedAmount)
            ? typedAmount
            : 0
          : chosenPlan
            ? chosenPlan.price
            : chosenVariant
              ? chosenVariant.price
              : Number(digitalBuyTarget.price) || 0;
        const free = price <= 0 && !wantsAmount;
        const paying = digitalBuyPhase === "paying";
        const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(digitalBuyEmail.trim());
        const needsSlot = offerKind === "booking" && !!digitalOffer?.slots.length && !digitalSlot;
        const needsRentStart = offerKind === "rental" && !digitalRentStart;
        const needsVariant = !!digitalOffer?.variants.length && !digitalVariantId;
        /*
         * Une phrase, jamais un paragraphe : ce que l'acheteur doit savoir
         * avant de payer, selon la nature de l'offre. Les promesses creuses
         * (« accès illimité ! ») n'ont pas leur place ici.
         */
        const releaseLabel = digitalOffer?.releaseAt
          ? new Date(digitalOffer.releaseAt).toLocaleDateString("fr-FR", {
              day: "numeric",
              month: "long",
              year: "numeric",
            })
          : "";
        const offerNote =
          offerKind === "preorder"
            ? releaseLabel
              ? `Sortie le ${releaseLabel}${
                  digitalOffer && digitalOffer.depositPct > 0 && digitalOffer.depositPct < 100
                    ? ` · acompte de ${digitalOffer.depositPct} % encaissé aujourd’hui`
                    : ""
                }.`
              : "Le vendeur confirmera la date de sortie."
            : offerKind === "license"
              ? digitalOffer && digitalOffer.licenseStock > 0
                ? "Une clé vous est attribuée dès le paiement."
                : "Aucune clé disponible pour le moment."
              : offerKind === "access"
                ? releaseLabel
                  ? `Session le ${releaseLabel}${digitalOffer?.capacity ? ` · ${digitalOffer.capacity} places` : ""}. Le lien s’affiche dès le paiement.`
                  : "Le lien s’affiche dès le paiement."
                : offerKind === "booking"
                  ? "La place est réservée dès le paiement."
                  : "";
        const canPay =
          emailOk &&
          !needsSlot &&
          !needsRentStart &&
          !needsVariant &&
          (free || (digitalBuyMethods.length > 0 && !!digitalBuySelection));
        return (
        <div
          className="fixed inset-0 z-[4000] flex items-end justify-center md:items-center md:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="digital-buy-title"
        >
          <button
            type="button"
            aria-label="Fermer"
            onClick={() => setDigitalBuyTarget(null)}
            className="absolute inset-0 bg-black/50"
          />
          <div
            className={`relative w-full max-w-md rounded-t-3xl bg-white p-4 shadow-2xl md:rounded-3xl md:p-5 ${
              digitalBuyEmbedUrl
                ? "flex h-[96vh] max-h-[96vh] flex-col overflow-hidden md:h-[92vh]"
                : "max-h-[92vh] overflow-y-auto"
            }`}
            style={{ paddingBottom: "calc(1rem + env(safe-area-inset-bottom, 0px))" }}
          >
            <div className="mb-3 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-widest text-brand">
                  Achat direct
                </p>
                <h2
                  id="digital-buy-title"
                  className="mt-0.5 truncate text-[15px] font-semibold text-gray-900"
                >
                  {digitalBuyTarget.name}
                </h2>
                <p className="mt-0.5 text-xs font-semibold text-gray-500">
                  {formatPriceLabel(price)}
                  {" · "}
                  {DIGITAL_KINDS[offerKind].label}
                </p>
                <p className="mt-1 text-[11px] font-medium leading-snug text-gray-500">
                  {DIGITAL_KINDS[offerKind].receive}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDigitalBuyTarget(null)}
                aria-label="Fermer"
                className="shrink-0 rounded-full bg-gray-100 p-1.5 text-gray-500 active:bg-gray-200"
              >
                <X size={16} />
              </button>
            </div>

            {digitalBuyPhase === "gateway" ? (
              digitalBuyEmbedUrl ? (
                /*
                 * Guichet encadré : le paiement SasPay se déroule ici, la
                 * feuille reste ouverte derrière et se met à jour dès que le
                 * serveur confirme. Aucun onglet à retrouver.
                 */
                <div className="flex min-h-0 flex-1 flex-col">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="text-[11px] font-semibold uppercase tracking-widest text-gray-400">
                      Paiement sécurisé SasPay
                    </p>
                    <a
                      href={digitalBuyEmbedUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[10px] font-semibold text-gray-500 underline decoration-gray-300 underline-offset-2"
                    >
                      Ouvrir en grand
                    </a>
                  </div>
                  <iframe
                    src={digitalBuyEmbedUrl}
                    title="Paiement SasPay"
                    className="min-h-0 w-full flex-1 rounded-2xl border border-gray-100 bg-white"
                    allow="payment; clipboard-write"
                    referrerPolicy="strict-origin-when-cross-origin"
                  />
                  <p className="mt-2 text-center text-[10px] font-semibold leading-relaxed text-gray-400">
                    Validez sur votre téléphone : cette feuille se met à jour
                    dès que le paiement est confirmé.
                  </p>
                  <Button
                    onClick={() => {
                      setDigitalBuyEmbedUrl(null);
                      setDigitalBuyFrameBlocked(null);
                      setDigitalBuyPhase("form");
                    }}
                    variant="ghost"
                    size="sm"
                    fullWidth
                    className="mt-1"
                  >
                    Revenir au résumé
                  </Button>
                </div>
              ) : digitalBuyGatewayLoading ? (
              /*
               * Le guichet s'ouvre : un instant de lecture des en-têtes du
               * fournisseur, puis l'iframe (ou son repli). Rien à cliquer.
               */
              <div className="py-6 text-center" role="status" aria-live="polite">
                <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-gray-50 text-gray-500">
                  <Loader2 size={22} className="animate-spin spinner-always" />
                </div>
                <p className="text-[15px] font-semibold text-gray-900">
                  Ouverture du paiement sécurisé…
                </p>
                <p className="mt-1 text-[11px] font-semibold leading-relaxed text-gray-500">
                  {formatPriceLabel(digitalBuyGatewayAmount ?? price)} · SasPay.
                  Ne fermez pas cette fenêtre.
                </p>
              </div>
              ) : (
              <div className="text-center">
                <div className="mx-auto mb-2 grid h-12 w-12 place-items-center rounded-full bg-amber-50 text-amber-600">
                  <CreditCard size={24} />
                </div>
                <p className="text-[15px] font-semibold text-gray-900">
                  Le guichet ne s’affiche pas ici
                </p>
                <p className="mt-1 text-[11px] font-semibold leading-relaxed text-gray-500">
                  Votre commande est enregistrée, mais rien n’a encore été
                  débité. SasPay refuse d’être affiché dans cette fenêtre
                  {digitalBuyFrameBlocked ? ` (${digitalBuyFrameBlocked})` : ""} :
                  ouvrez-le pour payer{" "}
                  {formatPriceLabel(digitalBuyGatewayAmount ?? price)}.
                </p>
                {digitalBuyGatewayUrl && (
                  <Button
                    onClick={openDigitalGatewayExternally}
                    fullWidth
                    size="lg"
                    className="mt-3"
                    icon={<ArrowRight size={14} />}
                    iconPosition="right"
                  >
                    Ouvrir le paiement
                  </Button>
                )}
                <Button
                  onClick={() => setDigitalBuyTarget(null)}
                  variant="ghost"
                  size="sm"
                  fullWidth
                  className="mt-1.5"
                >
                  Payer plus tard
                </Button>
                <button
                  type="button"
                  onClick={() => {
                    /*
                     * Changer de moyen : nouvelle clé d'idempotence, sinon le
                     * serveur rejouerait la commande SasPay déjà créée.
                     * La commande abandonnée reste en attente, comme toute
                     * commande dont le guichet n'est jamais réglé.
                     */
                    delete pendingDigitalGatewaysRef.current[
                      digitalBuyTarget.id
                    ];
                    setDigitalBuyGatewayUrl(null);
                    setDigitalBuyGatewayAmount(null);
                    setDigitalBuyEmbedUrl(null);
                    setDigitalBuyFrameBlocked(null);
                    setDigitalBuyGatewayLoading(false);
                    directBuyKeyRef.current = newIdempotencyKey();
                    setDigitalBuyPhase("form");
                  }}
                  className="mt-2 text-[11px] font-semibold text-gray-500 underline decoration-gray-300 underline-offset-2"
                >
                  Choisir un autre moyen de paiement
                </button>
                <p className="mt-2 text-[10px] font-semibold leading-relaxed text-gray-400">
                  Vous pouvez aussi fermer cette fenêtre : le lien reste
                  disponible dans « Mes commandes » et sur la page de suivi de
                  la commande.
                </p>
              </div>
              )
            ) : digitalBuyPhase === "success" ? (
              <div className="text-center">
                <div className="mx-auto mb-2 grid h-12 w-12 place-items-center rounded-full bg-emerald-50 text-emerald-600">
                  <CheckCircle2 size={26} />
                </div>
                <p className="text-[15px] font-semibold text-gray-900">
                  {free
                    ? offerKind === "file"
                      ? "Fichier obtenu"
                      : "C’est confirmé"
                    : "Paiement confirmé"}
                </p>
                <p className="mt-1 text-[11px] font-semibold leading-relaxed text-gray-500">
                  {offerKind === "file"
                    ? "Le lien de téléchargement a été envoyé à"
                    : offerKind === "booking"
                      ? "Le rendez-vous et votre lien d’accès ont été envoyés à"
                      : "Votre lien d’accès a été envoyé à"}{" "}
                  <span className="font-semibold text-gray-800">
                    {digitalBuyEmail.trim()}
                  </span>
                  .
                </p>
                <div className="mt-3 space-y-1.5 text-left">
                  {digitalBuyDownloads.map((download) => (
                    <a
                      key={download.token}
                      href={digitalDownloadPath(download.token)}
                      className="flex items-center gap-2 rounded-xl border border-gray-100 bg-gray-50/70 px-2.5 py-2 transition-colors hover:border-brand/40 hover:bg-[#f5f5f5]/40"
                    >
                      <Download size={14} className="shrink-0 text-brand" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12px] font-semibold text-gray-900">
                          {download.productName}
                        </span>
                        {download.fileName && (
                          <span className="block truncate text-[10px] font-semibold text-gray-500">
                            {download.fileName}
                          </span>
                        )}
                      </span>
                      <ArrowRight size={13} className="shrink-0 text-gray-400" />
                    </a>
                  ))}
                </div>
                <Button
                  onClick={() => setDigitalBuyTarget(null)}
                  fullWidth
                  size="lg"
                  className="mt-3"
                >
                  Terminer
                </Button>
              </div>
            ) : (
              <>
                {/* ── Ce que la nature de l'offre exige en plus ─────────── */}
                {/*
                  Variantes de contenu : « PDF seul », « PDF + vidéo ». Chacune
                  son prix ; celle qui a son propre fichier le mentionne.
                */}
                {digitalOffer && digitalOffer.variants.length > 0 && (
                  <div className="mb-3">
                    <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-widest text-gray-400">
                      Version
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {digitalOffer.variants.map((variant) => {
                        const active = variant.id === digitalVariantId;
                        return (
                          <button
                            key={variant.id}
                            type="button"
                            onClick={() => {
                              setDigitalVariantId(variant.id);
                              if (digitalBuyError) setDigitalBuyError(null);
                            }}
                            aria-pressed={active}
                            className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                              active
                                ? "border-brand bg-brand/5"
                                : "border-gray-200 active:bg-gray-50"
                            }`}
                          >
                            <span className="min-w-0">
                              <span className="block truncate text-[12.5px] font-semibold text-gray-900">
                                {variant.label}
                              </span>
                              {variant.hasFile && (
                                <span className="block text-[10px] font-semibold text-gray-500">
                                  Contenu dédié
                                </span>
                              )}
                            </span>
                            <span className="shrink-0 text-[12.5px] font-bold text-gray-900">
                              {formatPriceLabel(variant.price)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {digitalOffer && (offerKind === "access" || offerKind === "rental") &&
                  digitalOffer.plans.length > 0 && (
                    <div className="mb-3">
                      <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-widest text-gray-400">
                        {offerKind === "rental" ? "Durée de location" : "Formule"}
                      </p>
                      <div className="grid gap-1.5">
                        {digitalOffer.plans.map((plan) => {
                          const active = plan.id === digitalPlanId;
                          return (
                            <button
                              key={plan.id}
                              type="button"
                              onClick={() => setDigitalPlanId(plan.id)}
                              aria-pressed={active}
                              className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                                active
                                  ? "border-brand bg-brand/5"
                                  : "border-gray-200 active:bg-gray-50"
                              }`}
                            >
                              <span className="min-w-0">
                                <span className="block truncate text-[12.5px] font-semibold text-gray-900">
                                  {plan.label || durationLabel(plan.durationDays)}
                                </span>
                                {plan.label && plan.label !== durationLabel(plan.durationDays) && (
                                  <span className="block text-[10px] font-semibold text-gray-500">
                                    {durationLabel(plan.durationDays)}
                                  </span>
                                )}
                                {plan.recurring && (
                                  <span className="block text-[10px] font-semibold text-brand">
                                    Abonnement · se renouvelle
                                  </span>
                                )}
                              </span>
                              <span className="shrink-0 text-[12.5px] font-bold text-gray-900">
                                {formatPriceLabel(plan.price)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                )}

                {digitalOffer && offerKind === "booking" && (
                  <div className="mb-3">
                    <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-widest text-gray-400">
                      Créneau
                    </p>
                    {digitalOffer.slots.length === 0 ? (
                      <p className="rounded-xl bg-amber-50 px-3 py-2 text-[11px] font-semibold leading-relaxed text-amber-800">
                        Aucun créneau libre pour le moment. Écrivez à la boutique
                        pour convenir d’un autre moment.
                      </p>
                    ) : (
                      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
                        {digitalOffer.slots.map((slot) => {
                          const active = slot.startsAt === digitalSlot;
                          return (
                            <button
                              key={slot.startsAt}
                              type="button"
                              onClick={() => setDigitalSlot(slot.startsAt)}
                              aria-pressed={active}
                              className={`shrink-0 rounded-xl border px-2.5 py-2 text-[11px] font-semibold transition-colors ${
                                active
                                  ? "border-brand bg-brand/5 text-gray-900"
                                  : "border-gray-200 text-gray-600 active:bg-gray-50"
                              }`}
                            >
                              {slot.label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {digitalOffer?.cta === "pay_want" && (
                  <div className="mb-3">
                    <label
                      htmlFor="digital-buy-amount"
                      className="mb-1.5 block text-[10px] font-semibold uppercase tracking-widest text-gray-400"
                    >
                      Montant
                    </label>
                    <div className="flex items-center gap-2 rounded-xl border border-gray-200 px-3 focus-within:border-brand">
                      <input
                        id="digital-buy-amount"
                        type="number"
                        inputMode="numeric"
                        min={digitalOffer.minPrice || 0}
                        value={digitalAmount}
                        onChange={(event) => {
                          setDigitalAmount(event.target.value);
                          if (digitalBuyError) setDigitalBuyError(null);
                        }}
                        className="h-11 w-full bg-transparent text-[15px] font-semibold text-gray-900 outline-none"
                      />
                      <span className="text-[11px] font-semibold text-gray-400">FCFA</span>
                    </div>
                    {digitalOffer.minPrice > 0 && (
                      <p className="mt-1 text-[10.5px] font-semibold text-gray-400">
                        Minimum {formatPriceLabel(digitalOffer.minPrice)}
                      </p>
                    )}
                  </div>
                )}

                {/*
                  Location : l'acheteur choisit la date de début, comme chez
                  les apps de location Shopify. La durée vient de la formule.
                */}
                {digitalOffer && offerKind === "rental" && (
                  <div className="mb-3">
                    <label
                      htmlFor="digital-rent-start"
                      className="mb-1.5 block text-[10px] font-semibold uppercase tracking-widest text-gray-400"
                    >
                      Début de la location
                    </label>
                    <input
                      id="digital-rent-start"
                      type="date"
                      value={digitalRentStart}
                      min={new Date().toISOString().slice(0, 10)}
                      onChange={(event) => {
                        setDigitalRentStart(event.target.value);
                        if (digitalBuyError) setDigitalBuyError(null);
                      }}
                      className="h-11 w-full rounded-xl border border-gray-200 bg-gray-50/60 px-3 text-[13px] font-semibold text-gray-800 outline-none transition-colors focus:border-brand focus:bg-white"
                    />
                    {!digitalRentStart && (
                      <p className="mt-1 text-[10px] font-medium text-gray-400">
                        L’accès s’ouvre à cette date, pour la durée choisie.
                      </p>
                    )}
                  </div>
                )}

                {/*
                  Questions du vendeur (Calendly, Gumroad) : 0 à 3, affichées
                  juste avant l'e-mail. Une réponse obligatoire bloque l'achat.
                */}
                {digitalOffer && digitalOffer.questions.length > 0 && (
                  <div className="mb-3 space-y-2">
                    {digitalOffer.questions.map((question) => (
                      <div key={question.label}>
                        <label
                          htmlFor={`digital-q-${question.label}`}
                          className="mb-1 block text-[10px] font-semibold uppercase tracking-widest text-gray-400"
                        >
                          {question.label}
                          {question.required ? " *" : ""}
                        </label>
                        <input
                          id={`digital-q-${question.label}`}
                          type="text"
                          value={digitalAnswers[question.label] || ""}
                          onChange={(event) => {
                            const next = { ...digitalAnswers, [question.label]: event.target.value };
                            setDigitalAnswers(next);
                            if (digitalBuyError) setDigitalBuyError(null);
                          }}
                          maxLength={300}
                          className="h-11 w-full rounded-xl border border-gray-200 bg-gray-50/60 px-3 text-[13px] font-semibold text-gray-800 outline-none transition-colors focus:border-brand focus:bg-white"
                        />
                      </div>
                    ))}
                  </div>
                )}

                {offerNote && (
                  <p className="mb-3 rounded-xl bg-gray-50 px-3 py-2 text-[11px] font-medium leading-relaxed text-gray-600">
                    {offerNote}
                  </p>
                )}

                <label
                  htmlFor="digital-buy-email"
                  className="mb-1.5 block text-[10px] font-semibold uppercase tracking-widest text-gray-400"
                >
                  {sheetCopy.emailLabel}
                </label>
                <div className="relative">
                  <Mail
                    size={15}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
                  />
                  <input
                    id="digital-buy-email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    value={digitalBuyEmail}
                    onChange={(event) => {
                      setDigitalBuyEmail(event.target.value);
                      if (digitalBuyError) setDigitalBuyError(null);
                    }}
                    placeholder="vous@exemple.com"
                    className="h-11 w-full rounded-xl border border-gray-200 bg-gray-50/60 pl-9 pr-3 text-[13px] font-semibold text-gray-800 outline-none transition-colors focus:border-brand focus:bg-white"
                  />
                </div>
                <p className="mt-1 text-[10px] font-medium leading-relaxed text-gray-400">
                  {sheetCopy.emailLead}{" "}
                  {free ? "la commande validée" : "le paiement confirmé"}.
                </p>

                {!free && (
                  <>
                    <p className="mb-1.5 mt-3 text-[10px] font-semibold uppercase tracking-widest text-gray-400">
                      Moyen de paiement
                    </p>
                    {digitalBuyLoading ? (
                      <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50 px-3 py-4 text-center text-xs font-semibold text-gray-500">
                        Chargement des moyens de paiement…
                      </div>
                    ) : digitalBuyMethods.length === 0 ? (
                      <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-[11px] font-semibold leading-relaxed text-amber-800">
                        Cette boutique n’a pas encore activé de paiement en ligne :{" "}
                        {sheetCopy.unavailable}
                      </p>
                    ) : (
                      <div className="grid gap-2">
                        {digitalBuyMethods.map((method) => {
                          const selected = digitalBuySelection === method.provider;
                          return (
                            <button
                              key={method.provider}
                              type="button"
                              onClick={() => setDigitalBuySelection(method.provider)}
                              aria-pressed={selected}
                              className={`flex items-center gap-3 rounded-xl border-2 p-2.5 text-left transition-colors ${
                                selected ? "border-brand bg-[#f5f5f5]" : "border-gray-100 bg-white"
                              }`}
                            >
                              <span className="min-w-0 flex-1">
                                <span className="block text-[12px] font-semibold text-gray-900">
                                  {method.label}
                                </span>
                                <span className="block text-[10px] font-semibold text-gray-500">
                                  Paiement depuis votre mobile money ou votre carte
                                </span>
                              </span>
                              <span
                                className={`grid h-4 w-4 shrink-0 place-items-center rounded-full border-2 ${
                                  selected ? "border-brand bg-brand text-[color:var(--store-on-accent,#fff)]" : "border-gray-200"
                                }`}
                              >
                                {selected && <CheckCircle2 size={11} />}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}

                {digitalBuyError && (
                  <p className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[11px] font-semibold leading-relaxed text-red-700">
                    {digitalBuyError}
                  </p>
                )}

                <Button
                  onClick={confirmDigitalBuy}
                  loading={paying}
                  loadingText="Paiement en cours…"
                  disabled={!canPay}
                  fullWidth
                  size="lg"
                  className="mt-3"
                >
                  {free ? sheetCopy.freeCta : `Payer ${formatPriceLabel(price)}`}
                </Button>
                <p className="mt-2 text-center text-[10px] font-medium text-gray-400">
                  {free
                    ? "Aucun paiement ne vous sera demandé."
                    : sheetCopy.payNote}
                </p>
              </>
            )}
          </div>
        </div>
        );
      })()}

      {/* Confirmation : panier mono-boutique */}
      {pendingStoreSwitch && (
        <div
          className="fixed inset-0 z-[4000] flex items-end justify-center md:items-center md:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="store-switch-title"
        >
          <button
            type="button"
            className="absolute inset-0 cursor-default bg-black/45 backdrop-blur-[2px]"
            aria-label="Fermer"
            onClick={() => setPendingStoreSwitch(null)}
          />
          <div className="relative w-full rounded-t-3xl bg-white px-5 pb-[calc(16px+env(safe-area-inset-bottom))] pt-4 shadow-2xl md:max-w-sm md:rounded-3xl md:pb-5">
            <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-gray-200 md:hidden" aria-hidden="true" />
            <div className="flex flex-col items-center text-center">
              <div className="mb-2 grid h-12 w-12 place-items-center rounded-full bg-[#f5f5f5] text-brand">
                <Store size={22} />
              </div>
              <h3 id="store-switch-title" className="text-base font-semibold text-gray-900">
                Une seule boutique par panier
              </h3>
              <p className="mt-1 text-[12px] font-medium leading-snug text-gray-500">
                Votre panier contient déjà des articles de la boutique{" "}
                <span className="font-semibold text-gray-800">{pendingStoreSwitch.currentStore}</span>.
                Le vider pour ajouter des articles de{" "}
                <span className="font-semibold text-gray-800">{pendingStoreSwitch.targetStore}</span> ?
              </p>
            </div>
            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => {
                  const apply = pendingStoreSwitch.apply;
                  setPendingStoreSwitch(null);
                  apply();
                }}
                className="h-11 w-full rounded-2xl bg-brand text-[13px] font-semibold uppercase tracking-wide text-[color:var(--store-on-accent,#fff)] transition-all hover:bg-brand-hover active:scale-[0.98]"
              >
                Vider et ajouter
              </button>
              <button
                type="button"
                onClick={() => setPendingStoreSwitch(null)}
                className="h-11 w-full rounded-2xl border border-gray-200 bg-white text-[13px] font-semibold text-gray-700 transition-all hover:bg-gray-50 active:scale-[0.98]"
              >
                Garder mon panier
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Guichet FeexPay v2 — monté hors écran, s'auto-ouvre (pay-first). */}
      {feexpayAttempt && <FeexPayWidget attempt={feexpayAttempt} />}

    </div>
  );
}
