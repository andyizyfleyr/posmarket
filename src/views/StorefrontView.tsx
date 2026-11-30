"use client";
import React, {
  useState,
  useMemo,
  useEffect,
  useCallback,
  useRef,
} from "react";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";
import { highlightSegments, normalizeSearchTerm } from "@/utils/search";
import dynamic from "next/dynamic";

// Chargé uniquement au moment du paiement (pay-first) : le SDK FeexPay et sa
// feuille de style injectée ne pèsent pas sur la page d'accueil.
const FeexPayWidget = dynamic(() => import("@/components/payments/FeexPayWidget"), {
  ssr: false,
});
import Image from "next/image";
import { ProductSkeleton } from "@/components/Skeleton";
import { ShoppingCart, Search, Store, MapPin, ChevronLeft, Star, X, CheckCircle2, User, ShieldCheck, Zap, ArrowRight, Loader2, ChevronRight, ShoppingBasketIcon, AlertCircle, RotateCcw, Mail, MailCheck, AlertTriangle } from "lucide-react";
import {
  StoreData,
  Product,
  NotificationType,
  Review,
  Coupon,
  ToastNotification,
} from "@/types";
import { generateProductSlug } from "@/utils/slug";
import { MAIN_CATEGORIES, verticalOfProduct } from "@/constants";
import { buildHomeSections } from "@/lib/home-sections";
import { DEFAULT_HOMEPAGE_LAYOUT, type HomepageLayout } from "@/lib/homepage-layout";
import { formatCurrency, formatNumber, formatPhoneNumber, isValidPhoneNumber, formatPhoneSN, isValidPhoneSN, playSuccessSound, maskName } from "@/utils";
import { detectCountryAction } from "@/app/actions/geo";
import { fetchStorePaymentMethodsAction } from "@/app/actions/storePayments";
import { type StoreCheckoutPaymentView } from "@/components/storefront/StorePaymentPanel";
import { quoteCheckoutAction } from "@/app/actions/checkout";
import { useKkiapay } from "@/hooks/useKkiapay";
import { useFedapay } from "@/hooks/useFedapay";
import type { FeexPayWidgetAttempt } from "@/components/payments/FeexPayWidget";
import { widgetErrorReason } from "@/lib/widget-errors";
import { COUNTRIES, parsePhoneNumber } from "@/constants/countries";
import { getTierUnitPrice } from "@/utils/wholesale";
import { PRODUCT_BLUR_DATA_URL } from "../components/ProductImage";
import { needsNoOptimization } from "@/lib/imageOptimizer";
import { PartnerStoreCard } from "@/components/PartnerStoreCard";
import {
  clearLocalCache,
  readLocalCache,
  writeLocalCache,
} from "@/lib/localCache";
import ProductCard from "../components/ProductCard";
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
const VIEWED_STORES_KEY = "storefront_viewed_stores_v1";
const VIEWED_PRODUCTS_KEY = "storefront_viewed_products_v1";
/** Nombre maximum d'identifiants mémorisés par liste (mémoire bornée). */
const VIEWED_MAX_ENTRIES = 300;

/**
 * Cache du catalogue (localStorage) : versionné et périmé au bout de 12 h.
 * Il ne sert que de secours instantané quand les données serveur n'arrivent
 * pas (réseau lent, hors-ligne) — il ne doit donc jamais être trop vieux.
 */
const MARKETPLACE_CACHE_KEY = "marketplace_data_cache";
const MARKETPLACE_CACHE_VERSION = 2;
const MARKETPLACE_CACHE_MAX_AGE_MS = 12 * 60 * 60 * 1000;

/**
 * `true` si `id` n'a pas encore été compté pendant cette session d'onglet.
 *
 * Le storefront est remonté à chaque navigation : un simple `useRef` était
 * réinitialisé au retour sur une page, ce qui recomptait les vues. On garde donc
 * la mémoire dans `sessionStorage` (par onglet, survit à un rechargement).
 */
function trackOnceForSession(storageKey: string, id: string): boolean {
  try {
    const raw = sessionStorage.getItem(storageKey);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    const seen: string[] = Array.isArray(parsed) ? (parsed as string[]) : [];
    if (seen.includes(id)) return false;
    seen.push(id);
    const trimmed =
      seen.length > VIEWED_MAX_ENTRIES
        ? seen.slice(seen.length - VIEWED_MAX_ENTRIES)
        : seen;
    sessionStorage.setItem(storageKey, JSON.stringify(trimmed));
    return true;
  } catch {
    // sessionStorage indisponible (mode privé strict) : on ne bloque pas.
    return true;
  }
}

export type CheckoutStoreOrderDraft = {
  items: Array<{
    product: StorefrontProduct;
    quantity: number;
    price?: number;
    variantId?: string | null;
    selectedOptions?: Record<string, string> | null;
  }>;
  subtotal: number;
  discountAmount?: number;
  promoCode?: string | null;
  shippingCost?: number;
  paymentMethod?: string;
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
}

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
  });
  const [promoApplied, setPromoApplied] = useState<Coupon | null>(null);
  // Le sélecteur de verticale n'est pas exposé dans l'UI marketplace :
  // la valeur reste sur "all" et le code de filtrage est conservé pour le jour où
  // le sélecteur est réintroduit (une seule source de vérité, pas de useState fantôme).
  const selectedVertical: "all" | "shopping" | "food" = "all";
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
  const selectedStoreParam = storeMatch?.params.storeParam || null;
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
    return stores && stores.length > 0 ? stores : cachedStores;
  }, [stores, cachedStores]);

  // Resolve store ID from param using ALL available stores (props + cache) for instant filtering
  // Also use initialStoreId passed from server for instant SSR filtering
  const selectedStoreId = useMemo(() => {
    // First priority: initialStoreId from server (available immediately in SSR)
    if (initialStoreId) return initialStoreId;
    // Second priority: resolve from URL param using available store data
    if (!selectedStoreParam) return null;
    const store = activeStores.find(
      (s) => s.id === selectedStoreParam || s.slug === selectedStoreParam,
    );
    if (store) return store.id;
    return null;
  }, [initialStoreId, selectedStoreParam, activeStores]);

  const selectedStore = useMemo(() => {
    return activeStores.find((s) => s.id === selectedStoreId) || null;
  }, [selectedStoreId, activeStores]);

  // Autocomplete suggestions (fast, lightweight — fires at 150ms)
  const [suggestions, setSuggestions] = useState<Array<{ id: string; name: string; category: string; storeName: string }>>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const suggestionsRef = useRef<{ abort: () => void } | null>(null);

  useEffect(() => {
    const normalized = searchTerm.trim().replace(/\s+/g, ' ');
    if (!normalized || normalized.length < 2) {
      setSuggestions([]);
      setShowSuggestions(false);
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
          setShowSuggestions(res.suggestions.length > 0);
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
      setShowSuggestions(false);
      return;
    }

    // La recherche est « en cours » dès la frappe : on affiche des squelettes
    // au lieu de laisser l'écran vide (ou d'afficher un faux « aucun résultat »)
    // pendant le debounce + l'aller-retour serveur.
    setIsSearchPending(true);
    setFtsResults([]);

    // Clear the client-side cache so results come exclusively from the server.
    // This prevents stale cached products from leaking into the search display.
    clearLocalCache(MARKETPLACE_CACHE_KEY);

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
        const res = await searchProductsAction(normalized, 30);

        if (aborted) return;

        if (res.success && res.products) {
          setFtsResults(res.products);
          setShowSuggestions(false); // dismiss autocomplete when full results arrive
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
  }, [searchTerm]);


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
            setCart(data);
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

  const handleGoBack = useCallback(
    (fallback: string, fallbackAction?: () => void) => {
      const key = `${location.pathname}${location.search}`;
      let prevKey: string | null = null;
      try {
        prevKey = sessionStorage.getItem(PREV_PAGE_KEY);
      } catch {}
      if (prevKey && prevKey !== key) {
        navigate(prevKey);
      } else {
        fallbackAction?.();
        navigate(fallback);
      }
    },
    [navigate, location.pathname, location.search],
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
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({});

  // Carousel auto-play du bandeau d'affiches (accueil) : défile toutes les
  // 5 s, en pause au survol et quand l'onglet est masqué.
  const [currentSlide, setCurrentSlide] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  React.useEffect(() => {
    if (location.pathname !== "/" || heroPaused || document.hidden) return;
    const timer = setInterval(() => {
      setCurrentSlide((prev) => (prev + 1) % 3);
    }, 5000);
    return () => clearInterval(timer);
  }, [location.pathname, heroPaused]);

  // Swipe tactile du bandeau d'affiches : on suit le premier contact pour
  // distinguer un glissement horizontal d'un simple tap (qui doit continuer
  // à ouvrir le lien de l'affiche). Aucun indicateur n'est affiché.
  const HERO_SLIDES = 3;
  const heroTouchRef = React.useRef({
    x: 0,
    y: 0,
    active: false,
    horizontal: false,
  });
  const heroSwipedRef = React.useRef(false);

  const onHeroTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    heroTouchRef.current = {
      x: t.clientX,
      y: t.clientY,
      active: true,
      horizontal: false,
    };
    heroSwipedRef.current = false;
  };

  const onHeroTouchMove = (e: React.TouchEvent) => {
    const s = heroTouchRef.current;
    if (!s.active) return;
    const t = e.touches[0];
    const dx = t.clientX - s.x;
    const dy = t.clientY - s.y;
    // Le glissement est horizontale : on met l'auto-play en pause le temps
    // du geste (et on n'agit pas sur un scroll vertical de la page).
    if (!s.horizontal && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
      s.horizontal = true;
      setHeroPaused(true);
    }
  };

  const onHeroTouchEnd = (e: React.TouchEvent) => {
    const s = heroTouchRef.current;
    s.active = false;
    if (!s.horizontal) return;
    const dx = e.changedTouches[0].clientX - s.x;
    const SWIPE_THRESHOLD = 40;
    if (dx <= -SWIPE_THRESHOLD) {
      setCurrentSlide((prev) => (prev + 1) % HERO_SLIDES);
      heroSwipedRef.current = true;
    } else if (dx >= SWIPE_THRESHOLD) {
      setCurrentSlide((prev) => (prev - 1 + HERO_SLIDES) % HERO_SLIDES);
      heroSwipedRef.current = true;
    }
    setHeroPaused(false);
  };

  // Après un swipe, le navigateur émet quand même un clic sur l'affiche :
  // on l'annule pour ne pas déclencher la navigation.
  const onHeroClickCapture = (e: React.MouseEvent) => {
    if (heroSwipedRef.current) {
      heroSwipedRef.current = false;
      e.preventDefault();
      e.stopPropagation();
    }
  };

  // Header compact au scroll (mobile) : recherche + catégories se replient
  // pour rendre le contenu accessible plus vite sur petits écrans.
  const [headerCompact, setHeaderCompact] = useState(false);
  React.useEffect(() => {
    const onScroll = () => setHeaderCompact(window.scrollY > 120);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // ⌨️ Décalage clavier : la barre checkout remonte au-dessus du clavier
  const keyboardOffset = useKeyboardOffset();

  // 📉 Onglets boutique : se replient quand on scrolle vers le bas
  const [tabsHidden, setTabsHidden] = useState(false);
  const lastScrollYRef = useRef(0);
  React.useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      const prev = lastScrollYRef.current;
      lastScrollYRef.current = y;
      if (y < 120) {
        setTabsHidden(false);
        return;
      }
      if (y - prev > 10) setTabsHidden(true);
      else if (prev - y > 10) setTabsHidden(false);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // 🔎 Recherches récentes (localStorage)
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  React.useEffect(() => {
    if (isSearchOpen) setRecentSearches(loadRecentSearches());
  }, [isSearchOpen]);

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

  // Charge les moyens activés par les boutiques du panier (clés publiques seulement).
  const paymentCartStoreIdsKey = useMemo(
    () =>
      Array.from(new Set(cart.map((i) => i.product?.storeId).filter(Boolean))).sort().join(","),
    [cart],
  );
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
    (location.pathname === "/" || location.pathname.startsWith("/store/")) &&
      !isSearchOpen &&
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
    const locked =
      showAuthModal || isSearchOpen || isImageModalOpen;
    if (!locked) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [showAuthModal, isSearchOpen, isImageModalOpen]);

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
    setCustomerInfo({ name: "", phone: "", address: "", city: "", zip: "" });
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

    const ordered = MAIN_CATEGORIES.filter((cat) => present.has(cat));
    const extras = [...present].filter((cat) => !MAIN_CATEGORIES.includes(cat));
    const tabs = [...ordered, ...extras];

    const hasWholesale = allProducts.some(
      (p) => p.wholesalePrice || (p.wholesaleTiers && p.wholesaleTiers.length > 0),
    );
    return ["all", ...(hasWholesale ? [WHOLESALE_FILTER] : []), ...tabs];
  }, [allProducts]);

  const filteredProducts = useMemo(() => {
    const normalized = searchTerm.trim().replace(/\s+/g, ' ');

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
          const idxA = MAIN_CATEGORIES.indexOf(catA);
          const idxB = MAIN_CATEGORIES.indexOf(catB);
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
    location.pathname,
    loadPagedProducts,
  ]);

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
    if (variantId && product.variants) {
      const v = product.variants.find((x) => x.id === variantId);
      if (v && typeof v.stock === "number") return v.stock;
    }
    const s = (product as unknown as { stock?: number | null }).stock;
    return typeof s === "number" ? s : null;
  };

  const addToCart = (
    product: StorefrontProduct,
    variantId?: string,
  ) => {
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
    const stock = getStockFor(product, variantId);
    if (stock !== null && stock < 1) {
      showStockNotice(`« ${product.name} » est en rupture de stock.`);
      return;
    }
    // Achat direct : remplace le panier et ouvre le checkout (livraison)
    safeNavigate("/cart", {
      action: () => {
        setCart([
          {
            product,
            quantity: 1,
            variantId: variantId || undefined,
            selectedOptions: options,
          },
        ]);
        setCheckoutStage("shipping");
        setIsAccountView(false);
      },
    });
  };

  const handleCardAddToCart = (p: Product) => addToCart(p as StorefrontProduct);

  const handleCardBuyNow = (p: Product) => buyNow(p as StorefrontProduct);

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

  const shippingCost = 0;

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

  const wholesaleSavings = cart.reduce((sum, item) => {
    const saved =
      (referenceItemPrice(item) - getEffectiveItemPrice(item)) *
      (item.quantity || 1);
    return sum + (saved > 0 ? saved : 0);
  }, 0);
  // Sous-total au prix de détail : les remises (gros puis coupon) s'affichent
  // ensuite et l'arithmétique du récapitulatif reste exacte.
  const retailCartTotal = baseCartTotal + wholesaleSavings;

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
      handleStageChange("payment");
    } else if (checkoutStage === "payment") {
      if (!countryGate.allowed) {
        setCheckoutStage("blocked");
        return;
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
      const ordersData: Record<string, CheckoutStoreOrderDraft> = {};
      cart.forEach((item) => {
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
          promoApplied && promoApplied.store_id === storeId
            ? storeOrder.subtotal * (promoApplied.discount_pct / 100)
            : 0;
        storeOrder.promoCode =
          promoApplied && promoApplied.store_id === storeId
            ? promoApplied.code
            : undefined;
        const discountedSubtotal =
          storeOrder.subtotal - storeOrder.discountAmount;
        const proportionalShipping =
          baseCartTotal > 0
            ? (storeOrder.subtotal / baseCartTotal) * shippingCost
            : 0;
        storeOrder.shippingCost = proportionalShipping;
        storeOrder.total = discountedSubtotal + proportionalShipping;
        // Un moyen de paiement par boutique (choix de l'étape paiement).
        storeOrder.paymentMethod = storePaymentSelections[storeId] || "cod";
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
        widgetProviders.has(storePaymentSelections[storeId] || "cod"),
      );
      const customerPayload = {
        ...customerInfo,
        phone: (customerInfo.phone || "").replace(/\s/g, ""),
        address: [customerInfo.address, customerInfo.city]
          .filter(Boolean)
          .join(", "),
      };
      const widgetEmail = (user?.email || "").trim() || "client@posmarket.com";
      const widgetNameParts = (customerInfo.name || "").trim().split(/\s+/).filter(Boolean);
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
              name: (customerInfo.name || "").trim() || "Client PosMarket",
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

      (async () => {
          // Tant que l'appel serveur n'a pas rendu la main, le bouton de
          // confirmation reste en chargement : sans cela le client pouvait
          // appuyer plusieurs fois et ne voir aucun retour.
          setIsCheckoutSubmitting(true);
          try {
            let response: Awaited<ReturnType<typeof onMarketplaceCheckout>>;
            if (onlineStoreIds.length > 0) {
              // Le module du fournisseur doit être chargé AVANT d'ouvrir le
              // widget : sinon il ne s'ouvre pas et le paiement échoue en silence.
              const needsKkiapay = onlineStoreIds.some(
                (storeId) =>
                  (storePaymentSelections[storeId] || "cod") === "kkiapay" &&
                  !kkiapay.ready,
              );
              const needsFedapay = onlineStoreIds.some(
                (storeId) =>
                  (storePaymentSelections[storeId] || "cod") === "fedapay" &&
                  !fedapay.ready,
              );
              if (needsKkiapay || needsFedapay) {
                localNotify(
                  "Le module de paiement se charge encore. Réessayez dans un instant.",
                  "error",
                );
                return;
              }
              // Devis serveur : montants canoniques et clés publiques, sans
              // aucune écriture. C'est exactement ce devis qui est facturé.
              const quote = await quoteCheckoutAction(
                ordersData,
                customerPayload,
                checkoutIdempotencyKey,
              );
              if (!quote?.success) {
                localNotify(
                  quote?.error || "Impossible de préparer le paiement.",
                  "error",
                );
                return;
              }
              const proofs: Array<{
                storeId: string;
                provider: string;
                reference: string;
              }> = [];
              for (const storeQuote of quote.stores) {
                const reference = await openProviderWidget(
                  storeQuote,
                  quote.partnerId || checkoutIdempotencyKey,
                );
                if (!reference) {
                  // Aucun enregistrement n'a eu lieu : le panier est conservé.
                  localNotify(
                    widgetFailureReason ||
                      "Paiement non finalisé — aucune commande n'a été créée.",
                    "error",
                  );
                  return;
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
                checkoutIdempotencyKey,
                proofs,
              );
            } else {
              response = await onMarketplaceCheckout(
                ordersData,
                customerPayload,
                checkoutIdempotencyKey,
              );
            }
            if (response?.success) {
              const serverPayments: StoreCheckoutPaymentView[] = Array.isArray(
                response.payments,
              )
                ? response.payments
                : [];
              setStorePayments(serverPayments);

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
                setCompletedOrderTotal(cartTotal);
              }
              setPromoApplied(null);
              setPromoCodeInput("");
              // Tout est confirmé à ce stade (paiement en ligne vérifié avant
              // création, COD constaté à la livraison) : on passe directement
              // à la confirmation.
              playSuccessSound();
              setCheckoutStage("success");
              setCart([]);
              onNotifyPostCheckout(ordersData);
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
      if (!isInitialLoading && activeStores.length > 0) {
        return (
          <div className="flex flex-col items-center justify-center py-24 px-4 text-center">
            <div className="w-16 h-16 bg-gray-50 rounded-full flex items-center justify-center mb-4 text-gray-400">
              <Store size={30} />
            </div>
            <p className="text-base font-bold text-gray-900">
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
        <div className="mb-5 md:mb-6 -mx-4 md:mx-0">
          <div className="bg-white rounded-none md:rounded-[32px] overflow-hidden ring-1 ring-gray-100">
            <div className="h-14 md:h-24 skeleton" />
            <div className="px-4 md:px-8 pb-4">
              <div className="flex items-end gap-3 -mt-6 md:-mt-8">
                <div className="w-12 h-12 md:w-20 md:h-20 rounded-2xl skeleton ring-4 ring-white" />
                <div className="flex-grow space-y-2 pb-1">
                  <div className="h-4 w-1/3 skeleton rounded" />
                  <div className="h-3 w-1/4 skeleton rounded" />
                </div>
              </div>
              <div className="h-3 w-2/3 skeleton rounded mt-3" />
            </div>
          </div>
        </div>
      );
    }
    // Pas de texte de repli : la boutique n'a pas saisi de description, on
    // n'invente donc pas de promesse commerciale à sa place.
    const descriptionText =
      selectedStore.description ||
      selectedStore.settings?.description ||
      "";
    const waDigits = (
      selectedStore.phone ||
      selectedStore.settings?.phone ||
      ""
    ).replace(/[^0-9]/g, "");
    const productReviewTotal =
      selectedStore.products?.reduce(
        (sum, p) => sum + (p.reviewCount || 0),
        0,
      ) || 0;
    const reviewCountTotal = selectedStore.reviewCount ?? productReviewTotal;
    const onlineProductsCount =
      selectedStore.products?.filter((p) => p.isOnline !== false).length || 0;
    const countryValue =
      selectedStore.address || selectedStore.settings?.address || "";
    return (
      <div className="mb-5 md:mb-6 -mx-4 md:mx-0">
        <div className="bg-white rounded-none md:rounded-[32px] overflow-hidden shadow-sm ring-1 ring-gray-100">
          {/* Cover : bandeau de couleur de la marque, sans décor */}
          <div className="h-14 md:h-24 bg-gradient-to-r from-brand via-[#ff8a50] to-[#ffb26b]" />

          {/* Body */}
          <div className="px-4 md:px-8 pb-3.5 md:pb-4 relative">
            {/* Logo + name */}
            <div className="flex flex-col items-center -mt-6 md:-mt-8">
              <div className="w-12 h-12 md:w-20 md:h-20 rounded-2xl bg-white ring-4 ring-white shadow-sm overflow-hidden flex-shrink-0 flex items-center justify-center z-10 relative">
                {selectedStore.settings?.logo ? (
                  <Image
                    src={selectedStore.settings.logo}
                    alt={selectedStore.name || "Boutique"}
                    fill
                    sizes="80px"
                    className="object-cover"
                  unoptimized={needsNoOptimization(selectedStore.settings.logo)}
                  />
                ) : (
                  <Store size={24} className="text-brand md:w-7 md:h-7" />
                )}
              </div>
              <div className="mt-1.5 md:mt-3 text-center min-w-0">
                <h1 className="text-base md:text-2xl font-semibold tracking-[-0.01em] text-gray-900 max-w-full flex items-center justify-center gap-1.5 min-w-0 leading-tight">
                  <span className="inline-block min-w-0 break-words">{selectedStore.settings.name}</span>
                  <ShieldCheck
                    size={14}
                    strokeWidth={3}
                    className="text-green-500 flex-shrink-0 md:w-4 md:h-4"
                  />
                </h1>
                <div className="flex flex-wrap items-center justify-center gap-x-1 gap-y-0.5 mt-1 text-[11px] md:text-xs font-medium text-gray-400">
                  <Star size={11} fill="currentColor" className="text-yellow-400 md:w-3 md:h-3" />
                  <span className="font-bold text-brand">
                    {(selectedStore.rating || 0).toFixed(1)}
                  </span>
                  <span className="text-gray-400">({formatNumber(reviewCountTotal)} avis)</span>
                  <span className="text-gray-300">·</span>
                  <span>{onlineProductsCount} produits en ligne</span>
                </div>
              </div>
            </div>

            {/* Meta : adresse complète, jamais tronquée */}
            {countryValue && (
              <p className="mt-1.5 flex items-start justify-center gap-1.5 text-[10px] md:text-[11px] font-medium text-gray-400">
                <MapPin size={11} className="text-brand/70 shrink-0 mt-0.5 md:w-3 md:h-3" />
                <span className="break-words text-center">{countryValue}</span>
              </p>
            )}

            {/* Description : entièrement affichée */}
            {descriptionText && (
              <p className="mt-2 text-[11px] md:text-sm text-gray-500 leading-relaxed text-center break-words whitespace-pre-line">
                {descriptionText}
              </p>
            )}

            {/* CTAs */}
            {waDigits && (
              <a
                href={`https://wa.me/${waDigits}?text=${encodeURIComponent(`Bonjour ${selectedStore.settings.name}, je vous contacte depuis PosMarket.`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full h-10 md:h-11 mt-3 rounded-full border border-gray-200 bg-white text-[13px] md:text-sm font-semibold text-gray-800 flex items-center justify-center gap-2 transition-all hover:bg-gray-50 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/20"
              >
                <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" className="text-[#25D366]" aria-hidden="true">
                  <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z" />
                </svg>
                Contacter sur WhatsApp
              </a>
            )}
          </div>

          {/* Stats strip */}
          <div className="grid grid-cols-3 divide-x divide-gray-200/60 border-t border-gray-100 bg-gray-50/60">
            <div className="py-2.5 px-2 flex flex-col items-center">
              <span className="text-sm md:text-xl font-bold text-gray-900 leading-none">
                {selectedStore.products?.filter((p) => p.isOnline !== false && p.image).length || 0}
              </span>
              <span className="text-[8px] md:text-[9px] font-semibold text-gray-400 uppercase tracking-wider mt-1">
                Produits
              </span>
            </div>
            <div className="py-2.5 px-2 flex flex-col items-center">
              <span className="text-sm md:text-xl font-bold text-gray-900 leading-none">
                {formatNumber((selectedStore.views || 0) + (selectedStore.products?.filter((p) => p.isOnline !== false).reduce((sum, p) => sum + (p.views || 0), 0) || 0))}
              </span>
              <span className="text-[8px] md:text-[9px] font-semibold text-gray-400 uppercase tracking-wider mt-1">
                Visiteurs
              </span>
            </div>
            <div className="py-2.5 px-2 flex flex-col items-center">
              <span className="text-sm md:text-xl font-bold text-gray-900 leading-none">
                {(selectedStore.rating || 0).toFixed(1)}/5
              </span>
              <span className="text-[8px] md:text-[9px] font-semibold text-gray-400 uppercase tracking-wider mt-1">
                Note
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderCart = () => (
    <CartCheckoutView
      checkoutStage={checkoutStage}
      countryGate={countryGate}
      cart={cart}
      cartItemsCount={cartItemsCount}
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
      baseCartTotal={baseCartTotal}
      retailCartTotal={retailCartTotal}
      wholesaleSavings={wholesaleSavings}
      discountAmount={discountAmount}
      cartTotal={cartTotal}
      completedOrderStores={completedOrderStores}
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
    />
  );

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
      location.pathname.startsWith("/store/"));

  /**
   * Accueil : la seule page qui porte le footer. Sa réserve d'espace bas
   * (`reserveCartBar`) suffit à dégager la barre panier fixe ; ajouter en plus
   * le rembourrage de `main` laissait une bande grise vide sous la dernière
   * catégorie, juste avant le footer.
   */
  const isMarketplaceHomePath =
    location.pathname === "/" || location.pathname === "";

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
      buyNow={buyNow}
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
        <div className="bg-red-500 text-white text-[10px] font-bold uppercase tracking-widest py-2 text-center   duration-300 z-[10001]">
          Vous êtes hors ligne • Reconnexion en cours...
        </div>
      )}
      {/* Country Gate Banner — pays non desservi : navigation libre, achat bloqué */}
      {!countryGate.allowed && (
        <div className="bg-amber-500 text-white text-[9px] md:text-[10px] font-bold uppercase tracking-widest py-2 px-3 text-center z-[10001]">
          Livraison & commande indisponibles depuis votre pays
          {countryGate.countryName ? ` (${countryGate.countryName})` : ""}. Nous
          livrons uniquement au {COUNTRIES.map((c) => c.name).join(", ")}.
        </div>
      )}
      {/* Account Loading Skeleton if loading account page without cached session */}
      {isAccountViewUrl && !user && isSessionChecking && (
        <div className="fixed inset-0 z-[900] bg-[#fafafa] flex flex-col items-center justify-center p-6">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-brand to-orange-400 flex items-center justify-center shadow-lg shadow-brand/20 mb-4 animate-pulse">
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
              <span className="text-[11px] font-bold text-gray-900 uppercase tracking-[0.3em] animate-pulse">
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

      {/* Premium Sticky Header */}
      {(location.pathname === "/" ||
        !location.pathname ||
        location.pathname === "") && (
        <header className="bg-gray-50 border-b border-gray-100 sticky top-0 z-[100] [overflow-anchor:none]" style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}>
          <div className="container mx-auto px-4">
            {/* Top Utility Bar - Hidden on scroll or simplified for mobile */}

            {/* Main Interaction Bar */}
            <div className="flex items-center justify-between py-4">
              {/* Logo with modern typography */}
              <Link
                to="/"
                className="flex items-center cursor-pointer group flex-shrink-0"
                aria-label="PosMarket - Retour à l'accueil"
                onClick={() => {
                  setSearchTerm("");
                  setSelectedCategory("all");
                }}
              >
                <Image
                  src="/logo-trimmed.png"
                  alt="PosMarket - Local & Express"
                  width={1767}
                  height={401}
                  priority
                  className="h-7 md:h-9 w-auto group-hover:opacity-80 transition-opacity"
                />
              </Link>

              {/* Search Bar - Desktop Only version */}
              <form
                className="hidden md:block flex-grow max-w-[600px] mx-8 relative"
                onSubmit={(e) => {
                  e.preventDefault();
                  // La recherche est live : on amène l'utilisateur sur la
                  // grille de résultats (accueil) si nécessaire.
                  if (!location.pathname.startsWith("/store/")) {
                    safeNavigate("/");
                  }
                }}
              >
                <div className="flex items-center bg-white rounded-2xl overflow-hidden border-[1.5px] border-line hover:border-brand focus-within:border-brand focus-within:shadow-xl focus-within:shadow-orange-100/20 transition-all group">
                  <div className="pl-4 text-gray-600 group-focus-within:text-brand">
                    <Search size={18} strokeWidth={2.5} />
                  </div>
                  <input
                    id="desktop-search-input"
                    type="text"
                    aria-label="Rechercher un produit ou une boutique"
                    placeholder="Chercher un produit, une boutique..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full bg-transparent py-3 px-3 text-sm font-semibold text-gray-800 focus:outline-none placeholder-gray-400 no-global-border border-none"
                  />
                  <button
                    type="submit"
                    aria-label="Lancer la recherche"
                    className="bg-brand hover:bg-[#d55a20] active:bg-[#c04e15] text-white px-6 py-3 font-bold text-sm transition-all cursor-pointer select-none"
                  >
                    Rechercher
                  </button>
                </div>
              </form>

              {/* Action Buttons */}
              <div className="flex items-center gap-2">
                <div className="relative group">
                  <Link
                    to="/cart"
                    aria-label={`Panier${cartItemsCount > 0 ? ` (${cartItemsCount} articles)` : ""}`}
                    onClick={() => {
                      if (checkoutStage === "success") {
                        setCheckoutStage("cart");
                        setCompletedOrderStores([]);
                        setCompletedOrderItems([]);
                        setCompletedOrderTotal(0);
                      }
                    }}
                    className="w-11 h-11 md:w-12 md:h-12 bg-gray-50 rounded-2xl flex items-center justify-center text-gray-900 group-hover:bg-brand group-hover:text-white transition-all active:scale-90"
                  >
                    <ShoppingCart
                      size={20}
                      className="md:hidden"
                      strokeWidth={2.5}
                    />
                    <ShoppingCart
                      size={22}
                      className="hidden md:block"
                      strokeWidth={2.5}
                    />
                    {cartItemsCount > 0 && (
                      <div key={cartItemsCount} className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-brand border-2 border-white rounded-full flex items-center justify-center text-[10px] font-bold text-white animate-pop">
                        {cartItemsCount}
                      </div>
                    )}
                  </Link>
                </div>

                {/* User Profile Button */}
                <div className="ml-1 md:ml-3">
                  <button
                    onClick={() => {
                      if (user) {
                        safeNavigate("/mon-compte/apercu");
                      } else {
                        setAuthMode("login");
                        setShowAuthModal(true);
                      }
                    }}
                    className={`flex items-center gap-2.5 p-2 md:px-4 md:py-2.5 rounded-2xl transition-all active:scale-[0.98] group/auth border-[1.5px] ${user ? "bg-brand/5 border-brand/20 text-brand" : "bg-gray-50 border-gray-100 text-gray-700 hover:bg-brand/10 hover:text-brand hover:border-brand/20"}`}
                  >
                    <div
                      className={`w-7 h-7 md:w-8 md:h-8 rounded-xl flex items-center justify-center shadow-sm transition-all overflow-hidden ${user ? "bg-brand text-white" : "bg-white text-gray-400 group-hover/auth:bg-brand group-hover/auth:text-white"}`}
                    >
                      {user?.avatarUrl ? (
                        <img
                          src={user.avatarUrl}
                          alt=""
                          className="w-full h-full object-cover" loading="lazy" decoding="async" />
                      ) : (
                        <User size={18} strokeWidth={3} />
                      )}
                    </div>
                    <div className="hidden md:flex flex-col items-start leading-none pr-1">
                      <span className="text-[9px] font-bold uppercase tracking-wider opacity-60 mb-0.5">
                        {user ? "Mon Compte" : "Bienvenue"}
                      </span>
                      <span className="text-xs font-bold truncate max-w-[100px]">
                        {user ? user.name : "Se connecter"}
                      </span>
                    </div>
                  </button>
                </div>
              </div>
            </div>

            {/* Full Width Search Bar - Mobile Only (se replie au scroll) */}
            <div
              className={`md:hidden overflow-hidden ${headerCompact ? "h-0 opacity-0" : "opacity-100"}`}
            >
              <div className="flex items-center bg-white rounded-xl overflow-hidden border-[1.5px] border-line hover:border-brand focus-within:border-brand focus-within:shadow-xl transition-all group">
                <div className="pl-3 text-gray-600 group-focus-within:text-brand">
                  <Search size={16} strokeWidth={2.5} />
                </div>
                <input
                  id="mobile-search-input"
                  type="text"
                  aria-label="Rechercher un produit ou une boutique"
                  placeholder="Je cherche..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  onFocus={() => setIsSearchOpen(true)}
                  className="w-full bg-transparent py-2 px-3 text-[11px] font-semibold text-gray-800 focus:outline-none placeholder-gray-400 no-global-border border-none cursor-pointer"
                />
              </div>
            </div>

            {/* Dynamic Horizontal Categories - Desktop only (causes jitter on mobile sticky header) */}
            <div
              className={`relative overflow-hidden hidden md:block ${headerCompact ? "h-0 opacity-0 md:h-auto md:opacity-100" : "opacity-100"}`}
            >
              {/* En vue catégorie (?cat=), le header de page affiche déjà le
                  titre : pas de rangée de chips en doublon (mobile ET desktop). */}
              <div className={`items-center gap-2 py-2 overflow-x-auto no-scrollbar mask-fade-right -mx-4 px-4 whitespace-nowrap scroll-smooth ${!searchTerm && activeHomeCategory ? "hidden" : "flex"}`}>
                {categories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => {
                    setSelectedCategory(cat);
                    if (
                      location.pathname.includes("/product/") ||
                      location.pathname.includes("/cart")
                    ) {
                      safeNavigate("/");
                    }
                  }}
                  className={`flex items-center gap-2 px-4 py-2 rounded-xl font-bold text-[10px] uppercase tracking-wider transition-all border-2 active:scale-95 whitespace-nowrap ${
                    selectedCategory === cat
                      ? cat === WHOLESALE_FILTER
                        ? "bg-gradient-to-r from-brand to-orange-500 border-brand text-white shadow-md shadow-orange-500/20"
                        : "bg-brand border-brand text-white shadow-md"
                      : cat === WHOLESALE_FILTER
                        ? "bg-orange-50 border-orange-200 text-[#d55a20] hover:border-brand"
                        : "bg-white border-gray-100 text-gray-600 hover:border-gray-200"
                  }`}
                >
                  {cat === WHOLESALE_FILTER ? (
                    <Zap size={11} fill="currentColor" className="flex-shrink-0" />
                  ) : (
                    <div
                      className={`w-1.5 h-1.5 rounded-full ${selectedCategory === cat ? "bg-white" : "bg-gray-200"}`}
                    />
                  )}
                  {cat === "all" ? "Tout voir" : cat === WHOLESALE_FILTER ? "Vente en gros" : cat}
                </button>
              ))}
                <button
                  onClick={() => setIsBulkOrderOpen(true)}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-bold text-[10px] uppercase tracking-wider transition-all shadow-sm active:scale-95 whitespace-nowrap ml-1 flex-shrink-0"
                >
                  <Zap size={12} fill="currentColor" className="flex-shrink-0" />
                  Commande rapide
                </button>
              </div>
            </div>
          </div>
        </header>
      )}

      {stockNotice && (
        <div className="fixed top-4 right-4 left-4 md:left-auto md:w-[340px] z-[1200] px-2 md:px-0">
          <div className="bg-amber-500/95 backdrop-blur-xl rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.18)] border border-amber-400 overflow-hidden">
            <div className="p-3 flex items-start gap-2.5">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <AlertTriangle size={15} className="text-white flex-shrink-0" />
                <div className="min-w-0">
                  <p className="text-[11px] font-bold text-white leading-snug">{stockNotice.message}</p>
                  <p className="text-[9px] font-semibold text-amber-100 mt-0.5">Quantité limitée par le stock disponible.</p>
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
                    <span className="text-[9px] font-bold text-green-600 uppercase tracking-widest leading-none">
                      Ajouté au panier
                    </span>
                  </div>
                  <p className="text-[11px] font-semibold text-gray-900 truncate leading-snug">
                    {lastAddedProduct.name}
                  </p>
                  <p className="text-[11px] font-bold text-brand mt-0.5">
                    {formatCurrency(Number(lastAddedProduct.price) || 0)}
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

      {/* Global Search Overlay */}
      {isSearchOpen && (
        <div className="fixed inset-0 z-[1000] bg-white   duration-300 flex flex-col">
          <div className="p-4 border-b border-gray-100 flex items-center gap-3">
            <button
              onClick={() => {
                // Fermer = abandon : on ne garde pas un filtre fantôme qui
                // fausserait la grille d'accueil au retour.
                setIsSearchOpen(false);
                setSearchTerm("");
                setShowSuggestions(false);
              }}
              className="p-2 hover:bg-gray-100 rounded-full transition-colors text-gray-500"
              aria-label="Fermer la recherche"
            >
              <ChevronLeft size={24} />
            </button>
            <div className="flex-grow relative">
              <Search
                className="absolute left-3 top-1/2 -translate-y-1/2 text-brand"
                size={18}
              />
              <input
                autoFocus
                type="text"
                placeholder="Chercher un produit, une boutique..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full bg-gray-50 pl-10 pr-4 py-3 rounded-2xl font-semibold text-sm focus:outline-none focus:ring-2 focus:ring-orange-100 no-global-border border-none"
              />
              {searchTerm && (
                <button
                  onClick={() => { setSearchTerm(""); setSuggestions([]); setShowSuggestions(false); }}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-600 hover:text-gray-600"
                >
                  <X size={16} />
                </button>
              )}
            </div>
          </div>

          {/* Autocomplete suggestions — closes when results arrive or user taps outside */}
          {showSuggestions && !isSearching && ftsResults.length === 0 && suggestions.length > 0 && (
            <div className="mx-3 mb-1 bg-white rounded-2xl overflow-hidden"
              style={{ boxShadow: '0 4px 24px rgba(0,0,0,0.10)', border: '1px solid #fff3ed' }}>
              {suggestions.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onMouseDown={(e) => {
                    // Use mousedown to fire before onBlur of input
                    e.preventDefault();
                    setSearchTerm(s.name);
                    setShowSuggestions(false);
                  }}
                  className="w-full flex items-center gap-3 px-4 py-3.5 text-left transition-colors border-b border-gray-50/80 last:border-0 active:bg-orange-50"
                  style={{ WebkitTapHighlightColor: 'transparent' }}
                >
                  {/* Search icon */}
                  <svg className="shrink-0 opacity-40" width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="#f56b2a" strokeWidth={2.5}>
                    <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
                  </svg>

                  <div className="flex-1 min-w-0">
                    <p className="text-[12px] font-medium text-gray-800 truncate leading-tight">
                      {highlightSegments(s.name, searchTerm).map((seg, j) =>
                        seg.highlight
                          ? <mark key={j} style={{ background: '#fff3ed', color: '#f56b2a', borderRadius: 3, padding: '0 2px', fontWeight: 800, fontStyle: 'normal' }}>{seg.text}</mark>
                          : <span key={j}>{seg.text}</span>
                      )}
                    </p>
                    {s.category && (
                      <p className="text-[10px] text-gray-400 mt-0.5 leading-none">{s.category}</p>
                    )}
                  </div>

                  {/* Arrow up-left to fill in search */}
                  <svg className="shrink-0 opacity-25" width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                    <path d="M7 17 17 7M7 7h10v10"/>
                  </svg>
                </button>
              ))}
            </div>
          )}

          <div className="flex-grow overflow-y-auto px-4 py-6">
            {searchTerm ? (
              <div className="space-y-8">
                {/* Stores Results */}
                {globalSearchStores.length > 0 && (
                  <div className="  duration-500">
                    <h3 className="text-[10px] font-bold text-gray-600 uppercase tracking-widest mb-4 flex items-center gap-2">
                      <Store size={12} /> Boutiques ({globalSearchStores.length}
                      )
                    </h3>
                    <div className="grid grid-cols-2 gap-3 pb-4">
                      {globalSearchStores.map((store) => (
                        <div
                          key={store.id}
                          onClick={() => {
                            safeNavigate(`/store/${store.slug || store.id}`, {
                              action: () => {
                                setIsSearchOpen(false);
                                setSearchTerm("");
                              },
                            });
                          }}
                          className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm hover:shadow-md transition-all cursor-pointer flex flex-col items-center text-center group active:scale-[0.98]"
                        >
                          <div className="w-14 h-14 rounded-full bg-gray-50 flex items-center justify-center mb-3 group-hover:scale-110 transition-transform shadow-inner overflow-hidden border-2 border-orange-50 relative">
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
                            <p className="text-[9px] text-gray-600 font-bold uppercase tracking-tighter">
                              {
                                (store.products || []).filter(
                                  (p) => p.isOnline !== false && p.image,
                                ).length
                              }{" "}
                              PROD.
                            </p>
                            <p className="text-[9px] text-brand font-bold tracking-wider">
                              @{(store.slug || "boutique").toLowerCase()}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Products Results (FTS Powered) */}
                {(isSearching || ftsResults.length > 0) ? (
                  <div className="  duration-500 ">
                    <h3 className="text-[10px] font-bold text-gray-600 uppercase tracking-widest mb-4 flex items-center gap-2">
                      <ShoppingCart size={12} />
                      {isSearching ? (
                        <span className="flex items-center gap-1.5">
                          Recherche
                          <span className="flex gap-0.5">
                            {[0,1,2].map(i => (
                              <span key={i} className="w-1 h-1 rounded-full bg-orange-400 animate-bounce"
                                style={{ animationDelay: `${i * 0.15}s` }} />
                            ))}
                          </span>
                        </span>
                      ) : (
                        <span>{ftsResults.length > 0 ? `Produits (${ftsResults.length})` : 'Produits'}</span>
                      )}
                    </h3>
                    <div className="grid grid-cols-2 gap-2">
                      {isSearching ? (
                        Array.from({ length: 4 }).map((_, i) => <ProductSkeleton key={i} />)
                      ) : (
                        ftsResults.map((product) => (
                          <div
                            key={product.id}
                            onClick={() => {
                              if (searchTerm.trim().length >= 2) setRecentSearches(saveRecentSearch(searchTerm));
                              setShowSuggestions(false);
                              safeNavigate(
                                `/product/${generateProductSlug(product)}`,
                                {
                                  action: () => {
                                    setIsSearchOpen(false);
                                    setSearchTerm("");
                                  },
                                },
                              );
                            }}
                            className="cursor-pointer"
                          >
                            <ProductCard
                              product={product}
                              onClick={() =>
                                safeNavigate(
                                  `/store/${product.storeSlug || product.storeId}`,
                                  {
                                    action: () => {
                                      setIsSearchOpen(false);
                                      setSearchTerm("");
                                    },
                                  },
                                )
                              }
                              onPrefetch={() => warmProduct({ id: product.id, image: product.image })}
                              onAddToCart={handleCardAddToCart}
                            />
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                ) : (
                   !isSearching && globalSearchStores.length === 0 && searchTerm.trim().length >= 2 && (
                    <div className="flex flex-col items-center justify-center py-16 text-center px-6">
                      <div className="w-16 h-16 rounded-full flex items-center justify-center mb-4"
                        style={{ background: 'linear-gradient(135deg, #fff3ed, #ffe8d6)' }}>
                        <Search size={26} className="text-orange-400" />
                      </div>
                      <p className="text-gray-800 font-bold text-[15px] mb-2">
                        Aucun résultat pour « {searchTerm} »
                      </p>
                      <p className="text-gray-500 text-[12px] font-normal leading-relaxed">
                        Essayez un autre mot, vérifiez l&apos;orthographe ou cherchez par catégorie.
                      </p>
                    </div>
                  )
                )}
              </div>
            ) : (
              <div className="space-y-6">
                {/* Recherches récentes */}
                {recentSearches.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-[10px] font-bold text-gray-600 uppercase tracking-widest flex items-center gap-1.5">
                        <RotateCcw size={12} /> Recherches récentes
                      </h3>
                      <button
                        onClick={() => {
                          localStorage.removeItem(RECENT_SEARCHES_KEY);
                          setRecentSearches([]);
                        }}
                        className="text-[9px] font-bold uppercase tracking-widest text-gray-400 hover:text-red-500 transition-colors"
                      >
                        Effacer
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {recentSearches.map((term) => (
                        <button
                          key={term}
                          onClick={() => {
                            setSearchTerm(term);
                            setRecentSearches(saveRecentSearch(term));
                          }}
                          className="px-3.5 py-2 bg-white hover:bg-orange-50 hover:text-brand rounded-full text-xs font-semibold text-gray-600 border border-gray-100 transition-all active:scale-95"
                        >
                          {term}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <h3 className="text-[10px] font-bold text-gray-600 uppercase tracking-widest flex items-center gap-2">
                  <Zap
                    size={12}
                    className="text-orange-500"
                    fill="currentColor"
                  />{" "}
                  Recherches Populaires
                </h3>
                <div className="flex flex-wrap gap-2">
                  {[
                    "iPhone",
                    "Samsung",
                    "Mode",
                    "Sneakers",
                    "Parfums",
                    "High-Tech",
                  ].map((tag) => (
                    <button
                      key={tag}
                      onClick={() => {
                        setSearchTerm(tag);
                        setRecentSearches(saveRecentSearch(tag));
                      }}
                      className="px-4 py-2 bg-gray-50 hover:bg-orange-50 hover:text-brand rounded-full text-xs font-semibold text-gray-600 border border-gray-100 transition-all active:scale-95"
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <main
        className={`container mx-auto ${selectedProductId ? "px-0" : isCartView ? "px-2 md:px-4" : "px-4"} ${selectedStoreParam || selectedProductId ? "pt-0 pb-4" : "py-4"} md:py-8 ${showStickyCartBar && !isMarketplaceHomePath ? "pb-28 md:pb-8" : ""}`}
      >
        <Routes>
          <Route
            index
            element={
              <>
                <h1 className="sr-only">PosMarket — acheter et vendre en ligne</h1>

                {!searchTerm && selectedCategory === "all" && homepageLayout.hero && (
                  <div
                    className="mb-6 mt-1 md:mb-10 md:mt-6 relative group overflow-hidden border border-brand-tint rounded-[24px] md:rounded-[32px]"
                    style={{ touchAction: "pan-y" }}
                    onMouseEnter={() => setHeroPaused(true)}
                    onMouseLeave={() => setHeroPaused(false)}
                    onTouchStart={onHeroTouchStart}
                    onTouchMove={onHeroTouchMove}
                    onTouchEnd={onHeroTouchEnd}
                    onClickCapture={onHeroClickCapture}
                  >
                    <div
                      className="relative w-full flex transition-transform duration-700 ease-in-out"
                      style={{ transform: `translateX(-${currentSlide * 100}%)` }}
                    >
                      {/* Slide 1 : Offre commerçant */}
                      <button
                        type="button"
                        onClick={() => safeNavigate("/login")}
                        aria-label="Commencer maintenant — offre commerçant"
                        className="min-w-full cursor-pointer"
                      >
                        <picture>
                          <source
                            media="(min-width: 768px)"
                            srcSet="/affiches/affiche_desktop_1x.webp 1x, /affiches/affiche_desktop_2x.webp 2x"
                          />
                          <img
                            src="/affiches/affiche_mobile_1x.webp"
                            srcSet="/affiches/affiche_mobile_1x.webp 1x, /affiches/affiche_mobile_2x.webp 2x"
                            alt="Offre commerçant — C'est le moment de vendre : boostez votre visibilité et attirez plus de clients dès aujourd'hui."
                            width={720}
                            height={560}
                            fetchPriority="high"
                            className="block w-full h-auto aspect-[720/560] md:aspect-[1504/340] object-cover" loading="lazy" decoding="async" />
                        </picture>
                      </button>

                      {/* Slide 2 : Acheteurs / offre achats */}
                      <button
                        type="button"
                        onClick={() => safeNavigate("/login")}
                        aria-label="Commencer maintenant — pour les acheteurs"
                        className="min-w-full cursor-pointer"
                      >
                        <picture>
                          <source
                            media="(min-width: 768px)"
                            srcSet="/affiches/affiche_acheteurs_desktop_1x.webp 1x, /affiches/affiche_acheteurs_desktop_2x.webp 2x"
                          />
                          <img
                            src="/affiches/affiche_acheteurs_mobile_1x.webp"
                            srcSet="/affiches/affiche_acheteurs_mobile_1x.webp 1x, /affiches/affiche_acheteurs_mobile_2x.webp 2x"
                            alt="Offre acheteurs — C'est le moment d'acheter : trouvez vos produits au meilleur prix."
                            width={720}
                            height={560}
                            className="block w-full h-auto aspect-[720/560] md:aspect-[1504/340] object-cover" loading="lazy" decoding="async" />
                        </picture>
                      </button>

                      {/* Slide 3 : Vente en gros */}
                      <button
                        type="button"
                        onClick={() => safeNavigate("/products/wholesale")}
                        aria-label="Voir les produits disponibles à la vente en gros"
                        className="min-w-full cursor-pointer"
                      >
                        <picture>
                          <source
                            media="(min-width: 768px)"
                            srcSet="/affiches/affiche_vente_gros_desktop_1x.webp 1x, /affiches/affiche_vente_gros_desktop_2x.webp 2x"
                          />
                          <img
                            src="/affiches/affiche_vente_gros_mobile_1x.webp"
                            srcSet="/affiches/affiche_vente_gros_mobile_1x.webp 1x, /affiches/affiche_vente_gros_mobile_2x.webp 2x"
                            alt="Vente en gros — produits à acheter directement aux commerçants"
                            width={720}
                            height={560}
                            className="block w-full h-auto aspect-[720/560] md:aspect-[1504/340] object-cover" loading="lazy" decoding="async" />
                        </picture>
                      </button>
                    </div>
                  </div>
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
                            <h2 className="text-[16px] font-extrabold tracking-[-0.35px] text-gray-900 md:text-xl">
                              Boutiques partenaires
                            </h2>
                            <span className="overflow-hidden rounded-full bg-brand-soft px-[7px] py-0.5 text-[9px] font-bold text-brand">
                              {partnerStores.length}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[10.5px] font-medium tracking-[0.05px] text-gray-500">
                            Des commerçants vérifiés à découvrir
                          </p>
                        </div>
                      </div>
                      <div className="flex gap-3 overflow-x-auto no-scrollbar pb-2 md:pb-3 -mx-4 px-4 snap-x snap-mandatory">
                        {partnerStores.slice(0, 6).map(({ store, salesCount, viewsCount }) => (
                          <PartnerStoreCard
                            key={store.id}
                            store={store}
                            stats={{ salesCount, viewsCount }}
                            onOpen={(target) =>
                              safeNavigate(`/store/${target.slug || target.id}`)
                            }
                          />
                        ))}
                      </div>
                    </div>
                  )}

                {/* Résultats boutiques (Mode recherche) */}
                {searchTerm && globalSearchStores.length > 0 && (
                  <div className="mb-12    duration-500">
                    <h2 className="text-lg font-bold text-gray-900 mb-6 tracking-tight flex items-center gap-2">
                      <Store className="text-brand" size={20} /> Boutiques
                      trouvées ({globalSearchStores.length})
                    </h2>
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 md:gap-3">
                      {globalSearchStores.slice(0, 12).map((store) => (
                        <div
                          key={store.id}
                          onClick={() =>
                            safeNavigate(`/store/${store.slug || store.id}`)
                          }
                          className="bg-white p-4 rounded-2xl border border-gray-100 shadow-sm hover:shadow-md transition-all cursor-pointer flex flex-col items-center text-center group active:scale-[0.98]"
                        >
                          <div className="w-14 h-14 rounded-full bg-gray-50 flex items-center justify-center mb-3 group-hover:scale-110 transition-transform shadow-inner overflow-hidden border-2 border-orange-50 relative">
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
                            <p className="text-[9px] text-gray-600 font-bold uppercase tracking-tighter">
                              {
                                (store.products || []).filter(
                                  (p) => p.isOnline !== false && p.image,
                                ).length
                              }{" "}
                              PROD.
                            </p>
                            <p className="text-[9px] text-brand font-bold tracking-wider">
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
                    <h2 className="text-lg font-bold text-gray-900 tracking-tight flex items-center gap-2">
                      {searchTerm ? (
                        <>
                          <ShoppingCart className="text-brand" size={20} />{" "}
                          Résultats produits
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
                            <div
                              key={i}
                              className="bg-white rounded-2xl border border-gray-100 overflow-hidden h-64 flex flex-col"
                            >
                              <div className="aspect-square skeleton" />
                              <div className="p-3 space-y-2">
                                <div className="h-3 w-3/4 skeleton rounded" />
                                <div className="h-4 w-1/2 skeleton rounded" />
                                <div className="h-8 w-full skeleton rounded-xl mt-2" />
                              </div>
                            </div>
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
                          <span className="text-base md:text-xl font-bold text-gray-900 truncate max-w-[55vw]">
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
                        <div className="bg-gradient-to-r from-orange-500 via-brand to-amber-600 rounded-3xl p-5 md:p-6 text-white shadow-xl shadow-orange-500/15 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                          <div className="flex items-center gap-4">
                            <div className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center shrink-0">
                              <Zap size={24} className="text-white fill-white" />
                            </div>
                            <div>
                              <h3 className="text-base md:text-lg font-bold tracking-tight">Espace Vente en Gros & Dégressif</h3>
                              <p className="text-xs text-orange-100 font-normal">Tarifs dégressifs automatiques dès les quantités minimales atteintes</p>
                            </div>
                          </div>
                          <button
                            onClick={() => setIsBulkOrderOpen(true)}
                            className="px-4 py-2.5 bg-white text-orange-600 hover:bg-orange-50 rounded-xl text-xs font-bold uppercase tracking-wider shadow-md active:scale-95 transition-all flex items-center gap-2 shrink-0"
                          >
                            <Zap size={14} fill="currentColor" />
                            Tableau Commande Rapide
                          </button>
                        </div>
                      )}
                      {(() => {
                        const renderCard = (product: StorefrontProduct) => (
                          <ProductCard
                            key={`${product.storeId}-${product.id}`}
                            product={product}
                            onClick={() =>
                              safeNavigate(
                                `/product/${generateProductSlug(product)}`,
                              )
                            }
                            onPrefetch={() =>
                              warmProduct({ id: product.id, image: product.image })
                            }
                            onAddToCart={handleCardAddToCart}
                            className="w-full"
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
                                    <h3 className="text-sm md:text-base font-bold text-gray-900 truncate">
                                      {section.title}
                                      {section.vertical === "food" && (
                                        <span className="ml-2 align-middle text-[10px] font-bold uppercase tracking-wide text-brand">
                                          Restauration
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
                                              `/store/${selectedStoreParam}?cat=${encodeURIComponent(cat)}`,
                                            );
                                            window.scrollTo({ top: 0 });
                                          } else {
                                            navigate(`/category/${categoryToSlug(cat)}`);
                                          }
                                        }}
                                        onMouseEnter={() => {
                                          const catUrl = selectedStoreParam
                                            ? `/store/${selectedStoreParam}?cat=${encodeURIComponent(cat)}`
                                            : `/category/${categoryToSlug(cat)}`;
                                          const link = document.createElement("link");
                                          link.rel = "prefetch";
                                          link.href = catUrl;
                                          document.head.appendChild(link);
                                        }}
                                        className="flex-shrink-0 flex items-center gap-0.5 text-[11px] md:text-xs font-bold text-brand active:opacity-60 transition-opacity"
                                      >
                                        Voir tout
                                        <ChevronRight size={13} strokeWidth={3} />
                                      </button>
                                    )}
                                  </div>
                                  {/* 6 produits par section ; « Voir tout »
                                      ouvre la section complete. */}
                                  <div className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6 md:gap-3">
                                    {section.preview.map(renderCard)}
                                  </div>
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
                      {!hasMore && pagedProducts.length > 0 && (
                        <p className="text-xs font-medium text-gray-400">
                          Vous avez vu tous les produits de cette sélection.
                        </p>
                      )}
                    </div>
                  </>
                ) : activeStores.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-20 text-gray-600">
                    <AlertCircle size={64} className="opacity-20 mb-4" aria-hidden="true" />
                    <p className="text-xl font-bold text-gray-600 text-center">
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
                        <p className="text-xl font-bold text-gray-600">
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
                      <p className="text-xl font-bold text-gray-600">
                        Aucune boutique ne publie encore de produit.
                      </p>
                    )}
                  </div>
                )}
              </>
            }
          />
          <Route
            path="store/:storeParam"
            element={
              <>
                {renderStoreProfile()}

                {/* Tabs Switcher - Native App Style */}
                <div className={`grid grid-cols-2 gap-1 p-1 bg-white rounded-[20px] mb-5 max-w-full md:max-w-fit md:flex md:items-center md:mx-0 border border-gray-100/60 sticky top-0 md:static z-30 shadow-sm md:shadow-none ${tabsHidden ? "-translate-y-full opacity-0 pointer-events-none" : "translate-y-0 opacity-100"} transition-all duration-300`}>
                  <button
                    onClick={() => setStoreTab("products")}
                    className={`px-6 py-3 rounded-[16px] font-bold text-[13px] md:text-sm transition-all flex items-center justify-center gap-2 ${storeTab === "products" ? "bg-white text-gray-900 shadow-md shadow-gray-200/50" : "text-gray-500 active:bg-gray-200/50"}`}
                  >
                    <ShoppingBasketIcon size={14} /> Produits
                  </button>
                  <button
                    onClick={() => setStoreTab("reviews")}
                    className={`px-6 py-3 rounded-[16px] font-bold text-[13px] md:text-sm transition-all flex items-center justify-center gap-2 ${storeTab === "reviews" ? "bg-white text-gray-900 shadow-md shadow-gray-200/50" : "text-gray-500 active:bg-gray-200/50"}`}
                  >
                    <Star
                      size={14}
                      className={
                        storeTab === "reviews" ? "text-yellow-500" : ""
                      }
                      fill={storeTab === "reviews" ? "currentColor" : "none"}
                    />{" "}
                    Avis
                  </button>
                </div>

                {storeTab === "products" ? (
                  <>
                    {/* Store search */}
                    <div className="relative group mb-4">
                      <div className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-brand transition-colors">
                        <Search size={16} strokeWidth={2.5} />
                      </div>
                      <input
                        type="text"
                        placeholder="Chercher dans cette boutique..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full pl-11 pr-4 py-3 bg-gray-50 border border-transparent rounded-full font-semibold text-xs md:text-sm text-gray-700 focus:bg-white focus:border-brand focus:shadow-lg focus:shadow-orange-100/40 transition-all no-global-border placeholder:text-gray-400"
                      />
                    </div>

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
                          <span className="text-base md:text-xl font-bold text-gray-900 truncate max-w-[55vw]">
                            {activeStoreCategory}
                          </span>
                        </a>
                        <span className="text-[11px] font-semibold text-gray-400 flex-shrink-0">
                          {filteredProducts.length} produits
                        </span>
                      </div>
                    )}

                    <div className="relative space-y-7 md:space-y-12">
                      {searchActive && pagedProducts.length === 0 && (isSearchPending || filteredProducts.length > 0) ? (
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
                          <div className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6 md:gap-3">
                            {pagedProducts.map((product) => (
                              <ProductCard
                                key={`${product.storeId}-${product.id}`}
                                product={product}
                                onClick={() =>
                                  safeNavigate(
                                    `/product/${generateProductSlug(product)}`,
                                  )
                                }
                                onPrefetch={() => warmProduct({ id: product.id, image: product.image })}
                                onAddToCart={handleCardAddToCart}
                                className="w-full"
                              />
                            ))}
                          </div>
                        ) : (
                          /* Grouped sections - 4 products per category on mobile */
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
                              if (va !== vb) return va === "shopping" ? -1 : 1;
                              const idxA = MAIN_CATEGORIES.indexOf(ca);
                              const idxB = MAIN_CATEGORIES.indexOf(cb);
                              return (
                                (idxA === -1 ? 999 : idxA) -
                                (idxB === -1 ? 999 : idxB)
                              );
                            },
                          );

                            const renderCard = (product: StorefrontProduct) => (
                              <ProductCard
                                key={`${product.storeId}-${product.id}`}
                                product={product}
                                onAddToCart={handleCardAddToCart}
                                onClick={() =>
                                  safeNavigate(
                                    `/product/${generateProductSlug(product)}`,
                                  )
                                }
                                onPrefetch={() => warmProduct({ id: product.id, image: product.image })}
                                className="w-full"
                              />
                            );

                                                      return sortedCats.map((groupKey) => {
                            const sectionItems = groups[groupKey].slice(0, SECTION_PREVIEW_COUNT);
                            // La clef porte la verticale ; seul le nom de la categorie est
                            // affiche et utilise pour le filtre, sinon le titre afficherait
                            // un libelle technique.
                            const cat = groupKey.slice(groupKey.indexOf("::") + 2);
                            const vertical = groupKey.slice(0, groupKey.indexOf("::")) as "shopping" | "food";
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
                                    <h3 className="text-sm md:text-base font-bold text-gray-900 truncate">
                                        {cat}
                                        {vertical === "food" && (
                                          <span className="ml-2 align-middle text-[10px] font-bold uppercase tracking-wide text-brand">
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
                                      className="flex-shrink-0 flex items-center gap-0.5 text-[11px] md:text-xs font-bold text-brand active:opacity-60 transition-opacity"
                                    >
                                      Voir tout
                                      <ChevronRight size={13} strokeWidth={3} />
                                    </button>
                                  </div>
                                )}
                                <div className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6 md:gap-3">
                                  {sectionItems.map(renderCard)}
                                </div>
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
                          <p className="text-[10px] font-bold text-gray-600 uppercase tracking-widest">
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
                        <p className="text-xs font-bold text-gray-600 uppercase tracking-widest">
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
                                <p className="text-3xl md:text-4xl font-bold text-gray-900 leading-none">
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
                                <p className="text-[9px] font-bold text-gray-400 uppercase tracking-wider mt-1">
                                  {storeReviews.length} avis
                                </p>
                              </div>
                              <div className="flex-grow space-y-1">
                                {dist.map(({ n, count }) => (
                                  <div
                                    key={n}
                                    className="flex items-center gap-2"
                                  >
                                    <span className="text-[9px] font-bold text-gray-400 w-6 text-right flex items-center justify-end gap-0.5">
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
                                    <span className="text-[9px] font-semibold text-gray-400 w-4">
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
                                    <p className="font-bold text-gray-900 text-xs leading-none mb-1 truncate max-w-[120px]">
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
                                  <span className="text-[9px] font-semibold text-gray-400">
                                    {new Date(review.date).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" })}
                                  </span>
                                  <div className="flex items-center gap-1 text-[9px] text-emerald-600 font-medium">
                                    <CheckCircle2 size={9} className="text-emerald-500" />
                                    <span>Avis vérifié</span>
                                  </div>
                                </div>
                              </div>
                              <p className="text-gray-500 text-[11px] leading-relaxed mb-3 line-clamp-3">
                                {review.comment}
                              </p>
                              {review.sellerReply && (
                                <div className="mb-3 ml-3 pl-2.5 border-l-2 border-brand/40 bg-orange-50/40 rounded-r-lg px-2.5 py-1.5">
                                  <p className="text-[9px] font-bold uppercase tracking-widest text-brand mb-0.5">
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
                                    <p className="text-[10px] font-bold text-gray-900 truncate">
                                      {allProducts.find(
                                        (p) => p.id === review.productId,
                                      )?.name || "Produit"}
                                    </p>
                                    <p className="text-[9px] font-semibold text-gray-600 uppercase tracking-wider">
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
                            className="w-full py-4 bg-gray-900 text-white rounded-2xl font-bold text-sm shadow-xl transition-all hover:bg-brand flex items-center justify-center gap-2"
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
                        <p className="text-sm font-bold text-gray-600 uppercase tracking-widest text-center">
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
            }
          />
          <Route path="product/:productId" element={renderProductDetailsView(selectedProductDetails)} />
          <Route path="cart" element={renderCart()} />
        </Routes>
      </main>

      {/* Footer - Home only */}
      {(location.pathname === "/" ||
        !location.pathname ||
        location.pathname === "") && (
        <MarketplaceFooter reserveCartBar={showStickyCartBar} />
      )}

      {/* Barre panier fixe : visible sur les pages de decouverte uniquement.
          La fiche produit a sa propre barre d'action. La condition est
          factorisee dans `showStickyCartBar` pour que la barre et la reserve
          d'espace en bas de page ne puissent jamais diverger.

          Même habillage que la barre de la fiche produit : bandeau blanc,
          filet superieur, ombre discrete, bouton orange en pilule de 48px.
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
            className="pointer-events-auto w-full h-12 px-4 rounded-full bg-brand active:bg-[#e04e0f] text-white font-bold text-[13px] shadow-sm shadow-orange-500/25 flex items-center justify-center gap-1.5 transition-colors disabled:opacity-70 disabled:active:bg-brand"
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
                    className="absolute -top-2 -right-2.5 bg-gray-900 text-white text-[9px] min-w-[18px] h-[18px] px-1 flex items-center justify-center rounded-full border-2 border-brand font-bold tabular-nums"
                  >
                    {cartItemsCount > 99 ? "99+" : cartItemsCount}
                  </span>
                </span>
                <span className="truncate">
                  Voir mon panier <span className="opacity-40 mx-1">•</span>{" "}
                  {formatCurrency(Number(cartTotal) || 0)}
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
                  <h2 className="text-xl md:text-2xl font-bold text-gray-900 mb-1 leading-tight">
                    Vérifiez votre email
                  </h2>
                  <p className="text-gray-500 font-normal text-sm mb-6 leading-relaxed">
                    Un lien {authMode === "login" ? "de connexion" : "d’activation"} a été
                    envoyé à{" "}
                    <span className="font-bold text-gray-700">{authForm.email}</span>. Cliquez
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
                          className={`flex-1 py-2.5 rounded-xl text-sm font-bold transition-all ${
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
                    <h2 className="text-xl md:text-2xl font-bold text-gray-900 mb-1 leading-tight">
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
                        <label className="block text-xs font-bold text-gray-600 mb-1.5 uppercase tracking-wide">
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
                      <label className="block text-xs font-bold text-gray-600 mb-1.5 uppercase tracking-wide">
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
                    <span className="absolute bottom-3 left-1/2 -translate-x-1/2 bg-black/50 text-white text-[10px] font-bold px-2.5 py-1 rounded-full tabular-nums">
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
              <p className="text-xs font-bold">Installer PosMarket</p>
              <p className="text-[10px] text-white/60 font-semibold">
                Accès rapide depuis ton écran d&apos;accueil
              </p>
            </div>
            <button
              onClick={installPwa}
              className="px-3 py-2 bg-white text-gray-900 rounded-xl text-[10px] font-bold uppercase shrink-0 active:scale-95 transition-transform"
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
            <div className="grid grid-cols-2 gap-x-2 gap-y-4">
              {sheetCategoryProducts.map((product) => (
                <ProductCard
                  key={`${product.storeId}-${product.id}`}
                  product={product}
                  onAddToCart={handleCardAddToCart}
                  onClick={() =>
                    safeNavigate(
                      `/product/${generateProductSlug(product)}`,
                    )
                  }
                  onPrefetch={() => warmProduct({ id: product.id, image: product.image })}
                  className="w-full"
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
              <div className="mb-2 grid h-12 w-12 place-items-center rounded-full bg-orange-50 text-brand">
                <Store size={22} />
              </div>
              <h3 id="store-switch-title" className="text-base font-extrabold text-gray-900">
                Une seule boutique par panier
              </h3>
              <p className="mt-1 text-[12px] font-medium leading-snug text-gray-500">
                Votre panier contient déjà des articles de la boutique{" "}
                <span className="font-bold text-gray-800">{pendingStoreSwitch.currentStore}</span>.
                Le vider pour ajouter des articles de{" "}
                <span className="font-bold text-gray-800">{pendingStoreSwitch.targetStore}</span> ?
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
                className="h-11 w-full rounded-2xl bg-brand text-[13px] font-extrabold uppercase tracking-wide text-white transition-all hover:bg-[#e55a1d] active:scale-[0.98]"
              >
                Vider et ajouter
              </button>
              <button
                type="button"
                onClick={() => setPendingStoreSwitch(null)}
                className="h-11 w-full rounded-2xl border border-gray-200 bg-white text-[13px] font-bold text-gray-700 transition-all hover:bg-gray-50 active:scale-[0.98]"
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
