import React from "react";
import MarketingCartHints from '@/components/storefront/MarketingCartHints';
import { ShoppingCart, ShieldCheck, ChevronLeft, Store, MapPin, CreditCard, User, Truck, Zap, CheckCircle2, ArrowRight, X, Check, ChevronUp, ChevronDown, Trash2, Tag, AlertTriangle, Loader2, Globe, Copy, Download } from "lucide-react";
import SuccessCheckLottie from "@/components/storefront/SuccessCheckLottie";
import { PAYMENT_PROVIDER_LOGOS } from "@/lib/payment-logos";
import { isOnlineProvider, type StoreCheckoutPaymentView } from "@/components/storefront/StorePaymentPanel";
import { pendingGatewayPayments } from "@/lib/store-payment-status";
import ProductImage from "@/components/ProductImage";
import Button from "@/components/Button";
import { PhoneInput } from "@/components/PhoneInput";
import { recordCartTrapAction } from "@/app/actions/marketing";
import { isValidPhoneNumber } from "@/utils";
import { COUNTRIES, parsePhoneNumber } from "@/constants/countries";
import { generateProductSlug } from "@/utils/slug";
import { cartNoun, cartNounLower, verticalOfProduct } from "@/constants";
import type { Coupon, NotificationType, StoreData } from "@/types";
import type { StorefrontProduct } from "../StorefrontView";
import { digitalDownloadPath } from '@/lib/digital-link';
import { DIGITAL_KINDS, normalizeDigitalKind, type DigitalKind } from '@/lib/digital-cta';
import { normalizePlaceName } from '@/constants/delivery';
import type { PublicStoreDeliveryOption } from '@/app/actions/delivery';

const SUPPORTED_COUNTRIES_LABEL = COUNTRIES.map((c) => c.name).join(", ");



/** Ligne de panier acheteur — même forme que l'état `cart` de StorefrontView. */
type CartLine = {
  product: StorefrontProduct;
  quantity: number;
  variantId?: string;
  selectedOptions?: Record<string, string>;
};

/** Étapes du tunnel, alignées sur l'union de `StorefrontView`. */
type CheckoutStage = "cart" | "shipping" | "payment" | "success" | "blocked";

type CustomerInfo = {
  name: string;
  phone: string;
  address: string;
  city: string;
  zip: string;
  /** Quartier / point de repère : sert au livreur, jamais au calcul du prix. */
  district: string;
  landmark: string;
};

type SwipeState = { key: string; dx: number } | null;

type CompletedOrderStore = {
  storeId: string;
  storeName: string;
  orderId?: string;
  products: Array<{ id: string; name: string; image: string }>;
};

type CompletedOrderItem = {
  name: string;
  quantity: number;
  price: number;
  total?: number;
  variantLabel?: string | null;
  orderId?: string;
};

export interface CartCheckoutViewBundle {
  checkoutStage: CheckoutStage;
  countryGate?: {
    allowed: boolean;
    countryCode: string | null;
    countryName: string | null;
  } | null;
  cart: CartLine[];
  cartItemsCount: number;
  isNavigating: boolean;
  expandedCartStores: Set<string>;
  swipeState: SwipeState;
  swipeStartRef: React.MutableRefObject<{ x: number; y: number } | null>;
  customerInfo: CustomerInfo;
  user: { name?: string | null; email?: string | null } | null;
  buyerAddresses: Array<{ id: string; [key: string]: unknown }>;
  selectedAddressId: string | null;
  paymentMethod: string;
  isCheckoutTransitioning: boolean;
  keyboardOffset: number;
  isWhatsAppLoading: boolean;
  stores: StoreData[];
  setCheckoutStage: (s: CheckoutStage) => void;
  setCompletedOrderStores: (s: CompletedOrderStore[]) => void;
  setCompletedOrderItems: (s: CompletedOrderItem[]) => void;
  setCompletedOrderTotal: (n: number) => void;
  setExpandedCartStores: React.Dispatch<React.SetStateAction<Set<string>>>;
  setSwipeState: React.Dispatch<React.SetStateAction<SwipeState>>;
  setCustomerInfo: React.Dispatch<React.SetStateAction<CustomerInfo>>;
  setSelectedAddressId: (id: string | null) => void;
  setPaymentMethod: React.Dispatch<React.SetStateAction<"cod" | "card">>;
  setIsCheckoutTransitioning: (b: boolean) => void;
  setIsWhatsAppLoading: (b: boolean) => void;
  safeNavigate: (path: string, opts?: { action?: () => void }) => void;
  localNotify: (msg: string, type?: NotificationType, title?: string) => void;
  formatCurrency: (n: number) => string;
  formatPhoneSN: (s: string) => string;
  isValidPhoneSN: (s: string) => boolean;
  getEffectiveItemPrice: (item: CartLine) => number;
  handleCheckoutSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  handleStageChange: (stage: CheckoutStage) => void;
  removeFromCart: (productId: string, storeId: string, variantId?: string) => void;
  updateQuantity: (productId: string, storeId: string, delta: number, variantId?: string) => void;
  handlePromoApply: () => void;
  promoApplied: Coupon | null;
  setPromoApplied: React.Dispatch<React.SetStateAction<Coupon | null>>;
  promoCodeInput: string;
  setPromoCodeInput: (s: string) => void;
  isPromoOpen: boolean;
  setIsPromoOpen: (b: boolean) => void;
  isApplyingPromo: boolean;
  setIsApplyingPromo: (b: boolean) => void;
  baseCartTotal: number;
  retailCartTotal: number;
  wholesaleSavings: number;
  discountAmount: number;
  cartTotal: number;
  completedOrderStores: CompletedOrderStore[];
  /** Fichiers achetés (produits digitaux) : jeton de téléchargement + libellé. */
  completedDownloads?: Array<{
    token: string;
    orderId: string;
    storeId: string;
    fileName: string | null;
    productName: string;
  }>;
  completedOrderItems: CompletedOrderItem[];
  completedOrderTotal: number;
  /** Appel serveur de commande en cours : pilote le spinner de confirmation. */
  isCheckoutSubmitting: boolean;
  /** Moyens de paiement activés par boutique (un choix par boutique). */
  storePaymentMethods: Record<string, Array<{ provider: string; label: string; isOnline: boolean; config: { instructions?: string; ussdCode?: string } }>>;
  storePaymentSelections: Record<string, string>;
  setStorePaymentSelection: (storeId: string, provider: string) => void;
  storePayments: StoreCheckoutPaymentView[];
  setStorePayments: (payments: StoreCheckoutPaymentView[]) => void;
  /** Somme des frais de livraison renvoyés par le serveur pour ce panier. */
  shippingCost: number;
  /** Frais par boutique, tels que le serveur les a chiffrés. */
  deliveryFees: Record<string, number>;
  /** Devis impossible (ville non desservie, panier trop petit…) : à afficher. */
  deliveryQuoteError?: string;
  /** Ce que chaque boutique propose : retrait, villes livrées, tarifs. */
  storeDeliveryOptions: Record<string, PublicStoreDeliveryOption>;
  /** Choix de l'acheteur, boutique par boutique. */
  storeFulfillment: Record<string, "PICKUP" | "DELIVERY">;
  setStoreFulfillmentForStore: (storeId: string, value: "PICKUP" | "DELIVERY") => void;
}

export function CartCheckoutView(props: CartCheckoutViewBundle) {
  /**
   * Panier 100 % numérique : le tunnel garde les mêmes étapes et les mêmes
   * composants, mais ne parle ni de livraison ni de téléchargement — la nature
   * vendue décide. Un panier de rendez-vous ne se « télécharge » pas.
   */
  const digitalOnly =
    props.cart.length > 0 &&
    props.cart.every((line) => line.product?.businessType === 'digital');
  const cartKinds: DigitalKind[] = Array.from(
    new Set(
      props.cart.map((line) => normalizeDigitalKind((line.product as { digitalKind?: string | null } | undefined)?.digitalKind)),
    ),
  );
  /** Ce qui se passe après paiement, dit avec les mots de la nature vendue. */
  const digitalReady = cartKinds.length === 1
    ? DIGITAL_KINDS[cartKinds[0]].reassurance
    : 'Tout s’ouvre dès la confirmation du paiement.';
  const fulfillmentWord = 'Livraison';

  const {
    checkoutStage, countryGate, cart, cartItemsCount, isNavigating, expandedCartStores,
    swipeState, swipeStartRef, customerInfo,
    paymentMethod, isCheckoutTransitioning,
    keyboardOffset, isWhatsAppLoading, stores,
    setCheckoutStage, setCompletedOrderStores, setCompletedOrderItems,
    setCompletedOrderTotal, setExpandedCartStores, setSwipeState, setCustomerInfo,
    setIsCheckoutTransitioning,
    setIsWhatsAppLoading,
    safeNavigate, localNotify, formatCurrency,
    getEffectiveItemPrice, handleCheckoutSubmit, handleStageChange, removeFromCart,
    updateQuantity, handlePromoApply, promoApplied, setPromoApplied, promoCodeInput, setPromoCodeInput,
    isPromoOpen, setIsPromoOpen, isApplyingPromo,
    retailCartTotal, wholesaleSavings, discountAmount, cartTotal,
    completedOrderStores, completedOrderItems, completedOrderTotal,
    isCheckoutSubmitting,
    storePaymentMethods, storePaymentSelections, setStorePaymentSelection,
    storePayments, setStorePayments,
    shippingCost, deliveryFees, deliveryQuoteError, storeDeliveryOptions, storeFulfillment,
    setStoreFulfillmentForStore,
  } = props;

  /**
   * Panier abandonné : dès qu'un numéro valide est saisi, le serveur mémorise
   * le panier de chaque boutique. C'est ce qui déclenche les rappels 24 h et
   * 72 h réglés par le vendeur — sans cette ligne, ces deux interrupteurs
   * n'envoyaient jamais rien. Le serveur décide seul s'il doit enregistrer
   * (système actif, client non désinscrit) : ici on ne fait que prévenir.
   */
  React.useEffect(() => {
    if (checkoutStage === 'success' || cart.length === 0) return;
    if (!isValidPhoneNumber(customerInfo.phone)) return;
    const phone = customerInfo.phone;
    const timer = setTimeout(() => {
      const byStore = new Map<string, { items: Array<{ productId: string; name: string; quantity: number; price: number }>; total: number }>();
      for (const line of cart) {
        const storeId = line.product?.storeId;
        if (!storeId) continue;
        const entry = byStore.get(storeId) || { items: [], total: 0 };
        const price = Number(getEffectiveItemPrice(line)) || 0;
        entry.items.push({
          productId: line.product.id,
          name: line.product.name,
          quantity: line.quantity,
          price,
        });
        entry.total += price * line.quantity;
        byStore.set(storeId, entry);
      }
      for (const [storeId, entry] of byStore) {
        void recordCartTrapAction({
          storeId,
          phone,
          name: customerInfo.name,
          email: props.user?.email || null,
          items: entry.items,
          total: entry.total,
        }).catch(() => undefined);
      }
    }, 2500);
    return () => clearTimeout(timer);
  }, [cart, customerInfo.phone, customerInfo.name, checkoutStage, getEffectiveItemPrice, props.user?.email]);

  /** Boutiques du panier, dans l'ordre d'apparition. */
  const cartStoreIds = React.useMemo(
    () =>
      Array.from(
        new Set(cart.map((line) => line.product?.storeId).filter(Boolean)),
      ) as string[],
    [cart],
  );
  const isDeliveringSomewhere = cartStoreIds.some(
    (storeId) => (storeFulfillment[storeId] || "PICKUP") === "DELIVERY",
  );
  const deliveryZoneOf = (storeId: string) => {
    const option = storeDeliveryOptions[storeId];
    if (!option) return null;
    const wanted = normalizePlaceName(customerInfo.city);
    if (!wanted) return null;
    return option.cities.find((city) => normalizePlaceName(city.city) === wanted) || null;
  };
  const deliveryFeeOf = (storeId: string) => {
    const quoted = Number(deliveryFees?.[storeId]);
    if (Number.isFinite(quoted) && quoted > 0) return quoted;
    const zone = deliveryZoneOf(storeId);
    return zone ? Number(zone.fee) || 0 : 0;
  };

  /*
   * Panier entièrement offert (produits numériques à 0 F) : aucun guichet à
   * ouvrir, la commande est validée directement.
   */
  const isFreeCart = Number(cartTotal) <= 0;

  // Écran « Commande réussie » : copie de la référence de commande.
  const [referenceCopiee, setReferenceCopiee] = React.useState(false);
  const copierReferenceCommande = React.useCallback(
    (reference: string) => {
      void (async () => {
        try {
          await navigator.clipboard.writeText(reference);
          setReferenceCopiee(true);
          window.setTimeout(() => setReferenceCopiee(false), 1800);
        } catch {
          localNotify("Référence impossible à copier sur cet appareil", "info");
        }
      })();
    },
    [localNotify],
  );

  // La verticale se déduit du panier : les produits sont désormais forcés au
  // type de leur boutique, donc le panier est homogène. Un resto parle de
  // « commande », un shop de « panier ».
  const cartVertical = verticalOfProduct(
    cart.find((i) => i.product)?.product || {},
  );
  const cartWord = cartNoun(cartVertical);
  const cartWordLower = cartNounLower(cartVertical);

  // Le panier contient-il au moins un moyen de paiement en ligne ?
  const hasOnlineSelection = React.useMemo(
    () =>
      Object.entries(storePaymentSelections).some(([storeId, provider]) => {
        if (!provider) return false;
        const match = (storePaymentMethods[storeId] || []).find(
          (m) => m.provider === provider,
        );
        return match ? match.isOnline : isOnlineProvider(provider);
      }),
    [storePaymentSelections, storePaymentMethods],
  );
  /** Prix de référence (variante choisie sinon produit) d'une ligne. */
  const referencePrice = (item: CartLine): number => {
    if (item.variantId && item.product?.variants) {
      const variant = item.product.variants.find((v) => v.id === item.variantId);
      if (variant) return Number(variant.price) || 0;
    }
    return Number(item.product?.price) || 0;
  };
  const hasWholesalePrice = (item: CartLine): boolean =>
    getEffectiveItemPrice(item) < referencePrice(item) - 0.005;

  const handleProceedToShipping = () => {
    // Vérifier les MOQ (Minimum Order Quantity / Amount) par boutique
    const storeIds = Array.from(
      new Set(cart.filter((i) => i.product?.storeId).map((item) => item.product.storeId))
    );
    for (const sId of storeIds) {
      const sObj = stores.find((s) => s.id === sId);
      const wholesaleEnabled =
        sObj?.settings?.wholesaleEnabled !== false &&
        sObj?.business_type !== "food";
      const sItems = cart.filter((i) => i.product?.storeId === sId);
      const minAmount =
        wholesaleEnabled && sItems.some(hasWholesalePrice)
          ? Number(sObj?.settings?.wholesaleMinOrderAmount || 0)
          : 0;
      if (minAmount > 0) {
        const subtotal = sItems.reduce((sum, i) => sum + getEffectiveItemPrice(i) * (i.quantity || 1), 0);
        if (subtotal < minAmount) {
          const sName = sItems[0]?.product?.storeName || sObj?.name || "Boutique";
          localNotify(
            `Minimum de commande requis pour "${sName}" : ${formatCurrency(minAmount)} (actuel: ${formatCurrency(subtotal)})`,
            "warning"
          );
          return;
        }
      }
    }

    setIsCheckoutTransitioning(true);
    setTimeout(() => {
      setCheckoutStage("shipping");
      setIsCheckoutTransitioning(false);
    }, 500);
  };

  return (
﻿      <div className="max-w-4xl mx-auto bg-white w-full rounded-2xl shadow-md md:shadow-xl border border-gray-100 md:border-0 overflow-hidden flex flex-col">
        <div className="px-2 py-1.5 md:px-3 md:py-2 border-b border-gray-100 flex items-center justify-between bg-white text-gray-900 z-10 shrink-0">
          <h2 className="text-[12px] md:text-sm font-semibold flex items-center gap-1.5 leading-tight min-w-0">
            {checkoutStage === "cart" ? (
              <ShoppingCart className="text-brand shrink-0" size={16} />
            ) : (
              <ShieldCheck className="text-green-500 shrink-0" size={16} />
            )}
            <span className="truncate">
              {checkoutStage === "cart"
                ? `Mon ${cartWord}`
                : checkoutStage === "shipping"
                  ? digitalOnly
                    ? "Vos coordonnées"
                    : fulfillmentWord
                  : checkoutStage === "payment"
                    ? "Paiement"
                    : checkoutStage === "blocked"
                      ? "Commande indisponible"
                      : "Commande Validée"}
            </span>
            {checkoutStage === "cart" && cartItemsCount > 0 && (
              <span className="shrink-0 px-2 py-0.5 rounded-full bg-[#f5f5f5] text-brand text-[10px] font-semibold tabular-nums">
                {cartItemsCount}
              </span>
            )}
          </h2>
          <button
            onClick={() => {
              safeNavigate("/", {
                action: () => {
                  setCheckoutStage("cart");
                  setCompletedOrderStores([]);
                  setCompletedOrderItems([]);
                  setCompletedOrderTotal(0);
                  setStorePayments([]);
                },
              });
            }}
            className="px-2 py-1 md:px-3 md:py-1.5 -mr-1 hover:bg-gray-100 rounded-full transition-colors text-gray-500 font-semibold text-[10px] uppercase tracking-tight flex items-center gap-1 whitespace-nowrap"
          >
            <ChevronLeft size={12} /> Continuer les achats
          </button>
        </div>

        {/* Step Indicator */}
        {checkoutStage !== "success" && (
          <div className="bg-gray-50/50 px-2 md:px-6 py-1 border-b border-gray-100">
            <div className="flex items-center justify-between max-w-2xl mx-auto">
              {[
                /* Un fichier s'achète directement : pas d'étape panier. */
                ...(digitalOnly
                  ? []
                  : [{ id: "cart", label: cartWord, icon: ShoppingCart }]),
                {
                  id: "shipping",
                  label: digitalOnly ? 'Coordonnées' : fulfillmentWord,
                  icon: digitalOnly ? Download : MapPin,
                },
                { id: "payment", label: "Paiement", icon: CreditCard },
              ].map((stage, idx, array) => {
                const Icon = stage.icon;
                const isActive = stage.id === checkoutStage;
                const isPast =
                  array.findIndex((s) => s.id === checkoutStage) > idx;
                return (
                  <React.Fragment key={stage.id}>
                    <div className="flex flex-col items-center gap-1 shrink-0">
                      <div
                        className={`w-6 h-6 md:w-7 md:h-7 rounded-full flex items-center justify-center transition-all ${isActive ? "bg-brand text-[color:var(--store-on-accent,#fff)] shadow-lg shadow-black/10 scale-110" : isPast ? "bg-green-100 text-green-600" : "bg-white border-2 border-gray-100 text-gray-500"}`}
                      >
                        {isPast ? (
                          <CheckCircle2 size={15} />
                        ) : (
                          <Icon size={isActive ? 16 : 14} />
                        )}
                      </div>
                      <span
                        className={`text-[10px] md:text-[10px] font-semibold uppercase tracking-widest ${isActive ? "text-gray-900" : isPast ? "text-green-600" : "text-gray-500"}`}
                      >
                        {stage.label}
                      </span>
                    </div>
                    {idx < array.length - 1 && (
                      <div className="flex-grow h-[2px] mx-2 md:mx-4 bg-gray-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full bg-brand transition-all duration-700 ${isPast ? "w-full" : "w-0"}`}
                        />
                      </div>
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex-grow overflow-y-auto custom-scrollbar bg-gray-50/50 p-1.5 sm:p-2 md:p-4">
          {(checkoutStage === "cart" && cart.length > 0) && (
            <div className="space-y-2">
              {Array.from(
                new Set(
                  cart
                    .filter((i) => i.product?.storeId)
                    .map((item) => item.product.storeId),
                ),
              ).map((storeId) => {
                const storeItems = cart.filter(
                  (i) => i.product?.storeId === storeId,
                );
                const storeObj = stores.find((s) => s.id === storeId);
                const storeSettings = storeObj?.settings;
                const storeWholesaleEnabled =
                  storeSettings?.wholesaleEnabled !== false &&
                  storeObj?.business_type !== "food";
                const storeMinOrder =
                  storeWholesaleEnabled && storeItems.some(hasWholesalePrice)
                    ? Number(storeSettings?.wholesaleMinOrderAmount || 0)
                    : 0;
                const storeSubtotal = storeItems.reduce(
                  (sum, item) => sum + getEffectiveItemPrice(item) * (item.quantity || 1),
                  0,
                );
                const isBelowMinOrder = storeMinOrder > 0 && storeSubtotal < storeMinOrder;
                const missingForMinOrder = Math.max(0, storeMinOrder - storeSubtotal);
                const storeName = storeItems[0]?.product.storeName || storeObj?.name || "Boutique";
                const storeCount = storeItems.reduce(
                  (sum, i) => sum + (i.quantity || 1),
                  0,
                );
                const isStoreExpanded =
                  expandedCartStores.has(storeId);
                const visibleItems = isStoreExpanded
                  ? storeItems
                  : storeItems.slice(0, 3);
                return (
                  <div
                    key={storeId}
                    className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden"
                  >
                    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-gray-50/70 border-b border-gray-100">
                      <div className="flex items-center gap-2 min-w-0">
                        <Store size={12} className="text-brand shrink-0" />
                        <span className="text-[10px] md:text-[11px] font-semibold text-gray-900 truncate">
                          {storeName}
                        </span>
                      </div>
                      <span className="shrink-0 text-[10px] font-semibold text-gray-400 uppercase tracking-widest">
                        {storeCount} article{storeCount > 1 ? "s" : ""}
                      </span>
                    </div>
                    <div className="divide-y divide-gray-50">
                      {visibleItems.map((item) => {
                        const unitPrice = getEffectiveItemPrice(item);
                        const qty = item.quantity || 1;
                        const hasWholesale = !!(
                          item.product.wholesalePrice &&
                          Number(item.product.wholesaleMinQty) > 0
                        );
                        const wholesaleActive =
                          hasWholesale &&
                          qty >= Number(item.product.wholesaleMinQty);
                        const wholesaleLeft = hasWholesale
                          ? Math.max(
                              0,
                              Number(item.product.wholesaleMinQty) - qty,
                            )
                          : 0;
                        const itemKey = `${item.product.id}-${item.variantId || "base"}`;
                        const isSwipeOpen = swipeState?.key === itemKey;
                        const swipeDx = isSwipeOpen ? Math.min(swipeState.dx, 0) : 0;
                        return (
                          <div
                            key={itemKey}
                            className="relative bg-white overflow-hidden"
                          >
                                {/* Couche supprimable (cachée derrière) */}
                                <div className="absolute inset-y-0 right-0 w-20 bg-red-500 flex items-center justify-center">
                                  <button
                                    onClick={() => {
                                      removeFromCart(
                                        item.product.id,
                                        item.product.storeId,
                                        item.variantId,
                                      );
                                      setSwipeState(null);
                                      localNotify(`Article retiré du ${cartWordLower}`, "info");
                                    }}
                                    className="text-white flex flex-col items-center gap-1 p-2"
                                    aria-label="Supprimer"
                                  >
                                    <Trash2 size={16} />
                                    <span className="text-[10px] font-semibold uppercase">Retirer</span>
                                  </button>
                                </div>
                                {/* Contenu glissant */}
                                <div
                                  className="relative p-1.5 flex gap-1.5 bg-white"
                                  style={{ transform: `translateX(${swipeDx}px)`, transition: swipeDx !== 0 ? 'none' : 'transform 0.25s ease' }}
                                  onTouchStart={(e) => {
                                    swipeStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
                                  }}
                                  onTouchMove={(e) => {
                                    const st = swipeStartRef.current;
                                    if (!st) return;
                                    const dy = e.touches[0].clientY - st.y;
                                    const ddx = e.touches[0].clientX - st.x;
                                    if (Math.abs(dy) > Math.abs(ddx)) return;
                                    e.preventDefault();
                                    setSwipeState({ key: itemKey, dx: Math.max(-96, Math.min(0, ddx)) });
                                  }}
                                  onTouchEnd={() => {
                                    setSwipeState((s) => (s && s.dx < -56 ? { key: s.key, dx: -80 } : null));
                                    swipeStartRef.current = null;
                                  }}
                                >
                            <div className="w-12 h-12 md:w-14 md:h-14 shrink-0">
                              <ProductImage
                                src={item.product.image}
                                alt={item.product.name || "Product Image"}
                                containerClassName="rounded-lg border border-gray-100 shadow-sm"
                                showZoomEffect={false}
                              />
                            </div>
                            <div className="flex-grow min-w-0 flex flex-col">
                              <div className="flex items-start justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    item.product.id &&
                                    safeNavigate(
                                      `/product/${generateProductSlug(item.product)}`,
                                    )
                                  }
                                  disabled={!item.product.id}
                                  className="text-left text-[11px] md:text-[12px] font-semibold text-gray-900 leading-tight line-clamp-1 hover:underline decoration-dotted underline-offset-4 transition-all"
                                >
                                  {item.product.name || "Unknown Product"}
                                </button>
                                <button
                                  onClick={() =>
                                    removeFromCart(
                                      item.product.id,
                                      item.product.storeId,
                                      item.variantId,
                                    )
                                  }
                                  aria-label={`Retirer ${item.product.name || "le produit"} du ${cartWordLower}`}
                                  className="shrink-0 p-1.5 -m-0.5 text-gray-300 hover:text-red-500 active:text-red-500 transition-colors"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                              <div className="mt-1 flex items-center justify-between gap-3">
                                <div className="flex items-center bg-gray-100/70 border border-gray-200/80 rounded-full p-[2px]">
                                  <button
                                    onClick={() =>
                                      updateQuantity(
                                        item.product.id,
                                        item.product.storeId,
                                        -1,
                                        item.variantId,
                                      )
                                    }
                                    aria-label="Diminuer la quantité"
                                    className="w-6 h-6 grid place-items-center rounded-full font-semibold text-[13px] leading-none text-gray-500 hover:bg-white hover:text-gray-900 hover:shadow-sm transition-all"
                                  >
                                    −
                                  </button>
                                  <span className="w-5 text-center text-[10px] font-semibold text-gray-900 tabular-nums">
                                    {qty}
                                  </span>
                                  <button
                                    onClick={() =>
                                      updateQuantity(
                                        item.product.id,
                                        item.product.storeId,
                                        1,
                                        item.variantId,
                                      )
                                    }
                                    aria-label="Augmenter la quantité"
                                    className="w-6 h-6 grid place-items-center rounded-full font-semibold text-[13px] leading-none text-brand hover:bg-[#f5f5f5] active:bg-[#ededed] transition-all"
                                  >
                                    +
                                  </button>
                                </div>
                                <div className="flex flex-col items-end gap-0.5">
                                  <span className="text-[11px] font-semibold text-gray-900 whitespace-nowrap tabular-nums">
                                    {unitPrice * qty > 0 ? formatCurrency(unitPrice * qty) : "Gratuit"}
                                  </span>
                                  {hasWholesale && (
                                    <span
                                      className={`flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide ${wholesaleActive ? "text-green-600" : "text-brand"}`}
                                    >
                                      {wholesaleActive ? (
                                        <>
                                          <CheckCircle2 size={9} /> Prix de gros
                                        </>
                                      ) : (
                                        <>
                                          <Zap size={9} fill="currentColor" />{" "}
                                          +{wholesaleLeft} = prix de gros
                                        </>
                                      )}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 mt-1.5 flex-wrap min-h-[18px]">
                                {item.variantId && item.product.variants && (
                                  <span className="inline-flex items-center gap-1 bg-gray-50 border border-gray-100 rounded-full px-2 py-px text-[10px] font-semibold text-gray-500 uppercase tracking-tight">
                                    <Tag size={9} />
                                    {
                                      item.product.variants.find(
                                        (v) => v.id === item.variantId,
                                      )?.name
                                    }
                                  </span>
                                )}
                                {promoApplied &&
                                  promoApplied.store_id ===
                                    item.product.storeId && (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-green-600 uppercase tracking-wider">
                                      <CheckCircle2 size={9} /> Coupon
                                    </span>
                                  )}
                              </div>
                            </div>
                          </div>
                        </div>
                        );
                      })}
                    </div>
                    {storeItems.length > 3 && (
                      <button
                        onClick={() =>
                          setExpandedCartStores((prev) => {
                            const next = new Set(prev);
                            if (next.has(storeId)) next.delete(storeId);
                            else next.add(storeId);
                            return next;
                          })
                        }
                        aria-expanded={isStoreExpanded}
                        className="w-full flex items-center justify-center gap-1 py-1.5 border-t border-gray-50 text-[10px] font-semibold uppercase tracking-widest text-brand hover:bg-[#f5f5f5]/50 active:bg-[#ededed]/60 transition-colors"
                      >
                        {isStoreExpanded ? (
                          <>
                            Réduire <ChevronUp size={12} />
                          </>
                        ) : (
                          <>
                            Voir tout ({storeItems.length})
                            <ChevronDown size={12} />
                          </>
                        )}
                      </button>
                    )}

                    {/* Alerte Minimum de Commande B2B */}
                    {isBelowMinOrder && (
                      <div className="p-2 bg-amber-50 border-t border-amber-200/60 flex items-start gap-2">
                        <AlertTriangle size={13} className="text-amber-600 shrink-0 mt-0.5" />
                        <div className="text-[11px] text-amber-800 leading-tight">
                          <span className="font-semibold">Minimum de commande de gros :</span> {formatCurrency(storeMinOrder)}.
                          <span className="block text-amber-700 mt-0.5">
                            Il vous manque <strong className="font-semibold text-amber-900">{formatCurrency(missingForMinOrder)}</strong> pour atteindre le seuil de commande auprès de {storeName}.
                          </span>
                        </div>
                      </div>
                    )}

                  </div>
                );
              })}
            </div>
          )}
          {(checkoutStage === "cart" && cart.length === 0) && (
            <div className="h-full flex flex-col items-center justify-center py-8 px-4 text-center">
              <div className="relative mb-5">
                <div className="absolute inset-0 bg-[#ededed] rounded-full blur-2xl opacity-60 scale-125" />
                <div className="relative w-16 h-16 bg-white border border-gray-100 rounded-2xl grid place-items-center shadow-sm">
                  <ShoppingCart size={26} className="text-brand/60" />
                </div>
              </div>
              <p className="text-lg font-semibold text-gray-900">
                Votre {cartWordLower} est vide
              </p>
              <p className="text-xs font-semibold text-gray-500 mt-1 max-w-[240px] leading-relaxed">
                Parcourez les boutiques et ajoutez vos produits favoris.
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
                Découvrir la boutique
              </Button>
            </div>
          )}
          {checkoutStage === "blocked" && (
            <div className="h-full flex flex-col items-center justify-center py-8 px-4 text-center">
              <div className="relative mb-5">
                <div className="absolute inset-0 bg-amber-100 rounded-full blur-2xl opacity-60 scale-125" />
                <div className="relative w-20 h-20 bg-white border border-amber-200 rounded-3xl grid place-items-center shadow-sm">
                  <Globe size={30} className="text-amber-500" />
                </div>
              </div>
              <p className="text-lg font-semibold text-gray-900">
                Commande indisponible
              </p>
              <p className="text-xs font-semibold text-gray-500 mt-1 max-w-[280px] leading-relaxed">
                Les commandes sont réservées aux clients situés dans :{" "}
                <span className="text-gray-700 font-semibold">
                  {SUPPORTED_COUNTRIES_LABEL}
                </span>
                {countryGate?.countryName
                  ? ` Votre connexion indique ${countryGate.countryName}.`
                  : ""}
              </p>
              <p className="text-[10px] font-semibold text-gray-400 mt-2 leading-relaxed">
                Vous pouvez continuer à parcourir la boutique, mais la
                commande restera bloquée depuis votre pays.
              </p>
              <Button
                onClick={() => {
                  handleStageChange("cart");
                  safeNavigate("/");
                }}
                loading={isNavigating}
                loadingText="Chargement..."
                variant="primary"
                size="md"
                className="mt-6"
                icon={<ArrowRight size={14} />}
                iconPosition="right"
              >
                Parcourir la boutique
              </Button>
            </div>
          )}
          {(checkoutStage === "shipping" || checkoutStage === "payment") && (
            <form
              id="checkout-form"
              onSubmit={handleCheckoutSubmit}
              className="space-y-3"
            >
              {checkoutStage === "shipping" && (
                <div className="space-y-3">
                  {/* Section 1: Informations Personnelles */}
                  <div className="bg-white rounded-2xl p-3 md:p-4 shadow-sm border border-gray-100">
                    <div className="flex items-center gap-1.5 mb-2">
                      <div className="w-6 h-6 rounded-md bg-[#f5f5f5] text-brand flex items-center justify-center font-semibold text-[10px]">
                        1
                      </div>
                      <h3 className="text-[11px] md:text-xs font-semibold text-gray-900 uppercase tracking-widest">
                        {digitalOnly ? 'Vos coordonnées' : 'Contact à livrer'}
                      </h3>
                    </div>

                    <div className="grid grid-cols-1 min-[520px]:grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label className="text-[10px] font-semibold text-gray-500 uppercase ml-0.5">
                          Nom Complet
                        </label>
                        <div className="relative group">
                          <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-600 group-focus-within:text-brand transition-colors">
                            <User size={14} />
                          </div>
                          <input
                            required
                            type="text"
                            value={customerInfo.name}
                            placeholder="Nom et prénom"
                            onChange={(e) =>
                              setCustomerInfo({
                                ...customerInfo,
                                name: e.target.value,
                              })
                            }
                            className="w-full h-10 md:h-11 pl-9 pr-3 text-[13px] md:text-sm bg-gray-50/50 border border-gray-100 rounded-xl font-semibold text-gray-700 focus:bg-white transition-all no-global-border placeholder-gray-400"
                          />
                        </div>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-semibold text-gray-500 uppercase ml-0.5">
                          Téléphone Mobile
                        </label>
                        <PhoneInput
                          required
                          showSearch={false}
                          value={customerInfo.phone}
                          onChange={(phone) =>
                            setCustomerInfo({
                              ...customerInfo,
                              phone,
                            })
                          }
                          error={
                            customerInfo.phone && !isValidPhoneNumber(customerInfo.phone)
                              ? `Numéro de téléphone invalide. Ex : ${parsePhoneNumber(customerInfo.phone).country.placeholder}.`
                              : undefined
                          }
                        />
                      </div>
                    </div>
                  </div>

                  {/* Section 2 : comment le client reçoit sa commande */}
                  {!digitalOnly && cartStoreIds.length > 0 && (
                    <div className="bg-white rounded-2xl p-3 md:p-4 shadow-sm border border-gray-100 space-y-3">
                      <div className="flex items-center gap-1.5">
                        <div className="w-6 h-6 rounded-md bg-[#f5f5f5] text-brand flex items-center justify-center font-semibold text-[10px]">
                          2
                        </div>
                        <h3 className="text-[11px] md:text-xs font-semibold text-gray-900 uppercase tracking-widest">
                          Réception
                        </h3>
                      </div>

                      {cartStoreIds.map((storeId) => {
                        const option = storeDeliveryOptions[storeId];
                        const storeName =
                          cart.find((line) => line.product?.storeId === storeId)?.product
                            ?.storeName ||
                          stores.find((store) => store.id === storeId)?.name ||
                          "Boutique";
                        const canDeliver = Boolean(
                          option?.deliveryEnabled && option.cities.length > 0,
                        );
                        const canPickup = option ? option.pickupEnabled !== false : true;
                        const choice = canDeliver
                          ? storeFulfillment[storeId] || "PICKUP"
                          : "PICKUP";
                        const zone = deliveryZoneOf(storeId);
                        const fee = deliveryFeeOf(storeId);
                        const etaMin = zone?.etaMin ?? option?.etaMin ?? 60;
                        const etaMax = zone?.etaMax ?? option?.etaMax ?? 120;
                        return (
                          <div key={storeId} className="space-y-1.5">
                            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-widest text-gray-500">
                              <Store size={11} className="text-brand" />
                              <span className="truncate">{storeName}</span>
                            </div>

                            {canDeliver ? (
                              <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setStoreFulfillmentForStore(storeId, "PICKUP")
                                  }
                                  aria-pressed={choice === "PICKUP"}
                                  className={`rounded-xl border-2 p-2.5 text-left transition ${
                                    choice === "PICKUP"
                                      ? "border-brand bg-[#f5f5f5]"
                                      : "border-gray-100 bg-white hover:border-gray-200"
                                  }`}
                                >
                                  <span className="flex items-center gap-1.5 text-[12px] font-semibold text-gray-900">
                                    <Store size={13} /> Retrait
                                  </span>
                                  <span className="mt-0.5 block text-[10px] font-semibold text-gray-500">
                                    Gratuit · en boutique
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setStoreFulfillmentForStore(storeId, "DELIVERY")
                                  }
                                  aria-pressed={choice === "DELIVERY"}
                                  className={`rounded-xl border-2 p-2.5 text-left transition ${
                                    choice === "DELIVERY"
                                      ? "border-brand bg-[#f5f5f5]"
                                      : "border-gray-100 bg-white hover:border-gray-200"
                                  }`}
                                >
                                  <span className="flex items-center gap-1.5 text-[12px] font-semibold text-gray-900">
                                    <Truck size={13} /> Livraison
                                  </span>
                                  <span className="mt-0.5 block text-[10px] font-semibold text-gray-500">
                                    {zone
                                      ? `${fee > 0 ? formatCurrency(fee) : "Offerte"} · ${etaMin}–${etaMax} min`
                                      : `Saisissez votre ville · ${etaMin}–${etaMax} min`}
                                  </span>
                                </button>
                              </div>
                            ) : (
                              <p className="rounded-xl border border-dashed border-gray-200 bg-gray-50/70 px-3 py-2 text-[10px] font-semibold leading-relaxed text-gray-500">
                                {canPickup
                                  ? "Cette boutique ne propose que le retrait en boutique."
                                  : "Cette boutique n’a pas encore ouvert la commande en ligne."}
                              </p>
                            )}
                          </div>
                        );
                      })}

                      {isDeliveringSomewhere && (
                        <div className="space-y-2 rounded-xl border border-gray-100 bg-gray-50/50 p-2.5">
                          <p className="text-[10px] font-semibold uppercase tracking-widest text-gray-500">
                            Adresse de livraison
                          </p>
                          <input
                            required
                            type="text"
                            value={customerInfo.address}
                            placeholder="Rue, maison, immeuble…"
                            onChange={(event) =>
                              setCustomerInfo({
                                ...customerInfo,
                                address: event.target.value,
                              })
                            }
                            className="w-full h-10 px-3 text-[13px] bg-white border border-gray-200 rounded-xl font-semibold text-gray-700 placeholder-gray-400 outline-none focus:border-brand"
                          />
                          <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-2">
                            <input
                              required
                              type="text"
                              value={customerInfo.city}
                              placeholder="Ville (ex. Cotonou)"
                              onChange={(event) =>
                                setCustomerInfo({
                                  ...customerInfo,
                                  city: event.target.value,
                                })
                              }
                              className="w-full h-10 px-3 text-[13px] bg-white border border-gray-200 rounded-xl font-semibold text-gray-700 placeholder-gray-400 outline-none focus:border-brand"
                            />
                            <input
                              type="text"
                              value={customerInfo.district || ""}
                              placeholder="Quartier (ex. Fidjrossè)"
                              onChange={(event) =>
                                setCustomerInfo({
                                  ...customerInfo,
                                  district: event.target.value,
                                })
                              }
                              className="w-full h-10 px-3 text-[13px] bg-white border border-gray-200 rounded-xl font-semibold text-gray-700 placeholder-gray-400 outline-none focus:border-brand"
                            />
                          </div>
                          <input
                            type="text"
                            value={customerInfo.landmark || ""}
                            placeholder="Point de repère pour le livreur (facultatif)"
                            onChange={(event) =>
                              setCustomerInfo({
                                ...customerInfo,
                                landmark: event.target.value,
                              })
                            }
                            className="w-full h-10 px-3 text-[13px] bg-white border border-gray-200 rounded-xl font-semibold text-gray-700 placeholder-gray-400 outline-none focus:border-brand"
                          />
                          <p className="flex items-start gap-1.5 text-[10px] leading-snug text-gray-500">
                            <MapPin size={11} className="mt-0.5 shrink-0" />
                            Les frais de livraison sont réglés directement au vendeur, à la
                            remise de votre commande.
                          </p>
                        </div>
                      )}

                      {deliveryQuoteError && (customerInfo.city || '').trim().length >= 3 && (
                        <p className="flex items-start gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[10px] font-semibold leading-relaxed text-amber-800">
                          <AlertTriangle size={12} className="mt-0.5 shrink-0" />
                          {deliveryQuoteError}
                        </p>
                      )}
                    </div>
                  )}
                  </div>
                )}
              {checkoutStage === "payment" && (
                <div className="space-y-4   ">
                  {isFreeCart && (
                    <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
                      <div className="flex items-start gap-2.5">
                        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
                          <Check size={14} strokeWidth={3} />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold text-emerald-900">
                            Commande gratuite
                          </p>
                          <p className="mt-0.5 text-[11px] font-medium leading-relaxed text-emerald-800">
                            Ces produits sont offerts : aucun paiement ne vous sera demandé.
                            Validez votre commande. {digitalReady}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                  {Array.from(
                    new Set(
                      cart
                        .filter((i) => i.product?.storeId)
                        .map((item) => item.product.storeId),
                    ),
                  ).map((storeId) => {
                    const storeObj = stores.find((s) => s.id === storeId);
                    const storeName =
                      cart.find((i) => i.product?.storeId === storeId)?.product?.storeName ||
                      storeObj?.name ||
                      "Boutique";
                    /*
                     * Une boutique qui ne vend que des fichiers n'a pas de
                     * « paiement à la livraison » : rien n'est remis en main
                     * propre, et le téléchargement resterait fermé. On ne
                     * propose donc que les moyens en ligne.
                     */
                    const storeIsDigital = cart
                      .filter((i) => i.product?.storeId === storeId)
                      .every((i) => i.product?.businessType === "digital");
                    const methods = isFreeCart
                      ? []
                      : (
                          storePaymentMethods[storeId] ||
                          [{ provider: "cod", label: "Paiement à la livraison", isOnline: false, config: {} }]
                        ).filter((method) => !(storeIsDigital && method.provider === "cod"));
                    const selected = storePaymentSelections[storeId] || methods[0]?.provider || "cod";
                    /*
                     * Plafond du paiement à la livraison : on l'annonce au lieu
                     * de laisser le serveur refuser la commande à la fin. Le
                     * montant comparé est celui que le livreur encaisse
                     * (articles remisés + frais de livraison).
                     */
                    const codCap = Number(
                      (storeDeliveryOptions[storeId] as { codMax?: number | null } | undefined)
                        ?.codMax || 0,
                    );
                    const storeGoods = cart
                      .filter((i) => i.product?.storeId === storeId)
                      .reduce(
                        (sum, item) =>
                          sum + getEffectiveItemPrice(item) * (item.quantity || 1),
                        0,
                      );
                    const storeGoodsAfterPromo =
                      promoApplied?.store_id === storeId
                        ? storeGoods * (1 - (promoApplied?.discount_pct || 0) / 100)
                        : storeGoods;
                    const storeCashTotal =
                      storeGoodsAfterPromo + (deliveryFees[storeId] || 0);
                    const isOverCodCap = codCap > 0 && storeCashTotal > codCap;
                    return (
                      <div key={storeId} className="bg-white rounded-2xl p-3.5 md:p-4 shadow-sm border border-gray-100">
                        <div className="flex items-center gap-2 mb-3">
                          <Store size={12} className="text-brand" />
                          <h3 className="text-xs font-semibold text-gray-900 uppercase tracking-widest">
                            Paiement · {storeName}
                          </h3>
                        </div>
                        <div className="grid gap-3">
                          {methods.length === 0 && !isFreeCart && (
                            <p className="rounded-xl border border-dashed border-gray-200 bg-gray-50/70 px-3 py-2.5 text-[11px] font-semibold leading-relaxed text-gray-500">
                              Cette boutique n’a pas encore activé de paiement en
                              ligne. Le contenu s’ouvre après paiement : choisissez
                              une autre boutique ou revenez plus tard.
                            </p>
                          )}
                          {methods.map((method) => {
                            const isSelected = selected === method.provider;
                            const logo = PAYMENT_PROVIDER_LOGOS[method.provider];
                            return (
                              <div
                                key={method.provider}
                                role="radio"
                                aria-checked={isSelected}
                                tabIndex={0}
                                onClick={() => setStorePaymentSelection(storeId, method.provider)}
                                onKeyDown={(event) => {
                                  if (event.key === "Enter" || event.key === " ") {
                                    event.preventDefault();
                                    setStorePaymentSelection(storeId, method.provider);
                                  }
                                }}
                                className={`p-2.5 rounded-xl border-2 cursor-pointer transition-all ${isSelected ? "border-brand bg-[#f5f5f5] shadow-sm" : "border-gray-100 bg-white hover:border-gray-200"}`}
                              >
                                <div className="flex items-center gap-3">
                                  {logo ? (
                                    <span className="flex h-8 w-14 shrink-0 items-center justify-center rounded-lg border border-gray-100 bg-white px-2 shadow-sm">
                                      {/* Logo officiel du fournisseur (assets locaux) */}
                                      {/* eslint-disable-next-line @next/next/no-img-element */}
                                      <img
                                        src={logo.src}
                                        alt={logo.alt}
                                        draggable={false}
                                        className="max-h-4 max-w-full object-contain"
                                      />
                                    </span>
                                  ) : (
                                    <span
                                      className={`flex h-8 w-14 shrink-0 items-center justify-center rounded-lg border transition-colors ${isSelected ? "border-[#e5e5e5] bg-[#ededed] text-brand" : "border-gray-100 bg-gray-50 text-gray-500"}`}
                                    >
                                      <Truck size={17} strokeWidth={2} />
                                    </span>
                                  )}
                                  <div className="min-w-0">
                                    <div className="font-semibold text-[12px] text-gray-900">
                                      {method.label}
                                    </div>
                                    {method.isOnline && (
                                      <div className="text-[10px] font-semibold leading-snug text-gray-500">
                                        Paiement depuis votre mobile money ou votre carte de crédit.
                                      </div>
                                    )}
                                    {method.provider === "cod" && isOverCodCap && (
                                      <div className="mt-0.5 text-[10px] font-semibold leading-snug text-amber-700">
                                        Au-delà de {formatCurrency(codCap)}, cette boutique
                                        demande un paiement en ligne.
                                      </div>
                                    )}
                                  </div>
                                  <span
                                    className={`ml-auto w-4 h-4 rounded-full border-2 grid place-items-center shrink-0 ${isSelected ? "border-brand bg-brand text-[color:var(--store-on-accent,#fff)]" : "border-gray-200"}`}
                                  >
                                    {isSelected && <Check size={12} />}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </form>
          )}
          {checkoutStage === "success" && (() => {
            const referenceCommande =
              completedOrderStores[0]?.orderId?.slice(0, 8).toUpperCase() || null;
            /*
             * Guichet hébergé : la commande existe mais rien n'est encaissé.
             * L'écran ne doit donc pas dire « Merci pour votre achat » ni
             * proposer un téléchargement avant le paiement.
             */
            const pendingGateways = pendingGatewayPayments(props.storePayments);
            return (
            <div className="relative flex min-h-[40vh] flex-col items-center justify-center px-4 py-4 text-center md:py-8">
              {/* Halo décoratif derrière l'animation */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute left-1/2 top-12 h-44 w-44 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(34,197,94,0.18)_0%,rgba(34,197,94,0)_70%)] md:h-56 md:w-56"
              />

              {/* Animation de confirmation — Lottie, jouée une fois */}
              <SuccessCheckLottie className="relative h-24 w-24 md:h-28 md:w-28" />

              <h3 className="relative mt-1 text-xl md:text-2xl font-semibold tracking-tight text-gray-900">
                {pendingGateways.length > 0
                  ? "Commande enregistrée !"
                  : "Commande réussie !"}
              </h3>
              <p className="relative mt-1 text-xs font-semibold text-gray-500 md:text-sm">
                {pendingGateways.length > 0
                  ? "Il reste à finaliser le paiement."
                  : "Merci pour votre achat !"}
              </p>

              {referenceCommande && (
                <button
                  type="button"
                  onClick={() => copierReferenceCommande(referenceCommande)}
                  title="Copier la référence"
                  className="relative mt-3 inline-flex items-center gap-2 rounded-full border border-gray-200/80 bg-white px-4 py-2 text-[11px] font-semibold tabular-nums tracking-[0.14em] text-gray-500 transition-all hover:border-gray-300 hover:text-gray-800 active:scale-[0.98]"
                >
                  RÉF. {referenceCommande}
                  {referenceCopiee ? (
                    <Check size={12} strokeWidth={3} className="text-green-600" />
                  ) : (
                    <Copy size={12} className="text-gray-400" />
                  )}
                </button>
              )}

              {/* Achats numériques : le contenu s'ouvre depuis cet écran dès
                  que le paiement est confirmé. */}
              {/*
                SasPay est un guichet hébergé : la commande existe, le
                paiement pas encore. Sans ce bouton, l'acheteur qui ne
                revient pas sur son suivi n'a aucun chemin vers le paiement.
              */}
              {pendingGateways.length > 0 && (
                <div className="relative mt-4 w-full max-w-sm rounded-2xl border border-amber-200 bg-amber-50/60 p-3 text-left">
                  <p className="text-[11px] font-semibold uppercase tracking-widest text-amber-800">
                    Paiement à finaliser
                  </p>
                  <div className="mt-2 space-y-1.5">
                    {pendingGateways.map((payment) => (
                        <a
                          key={payment.id}
                          href={payment.checkoutUrl || "#"}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-white px-2.5 py-2 transition-colors hover:border-amber-400"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-[12px] font-semibold text-gray-900">
                              {payment.providerLabel}
                            </span>
                            <span className="block text-[10px] font-semibold text-gray-500">
                              {formatCurrency(payment.amount)}
                            </span>
                          </span>
                          <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-amber-700">
                            Payer
                          </span>
                        </a>
                      ))}
                  </div>
                  <p className="mt-2 text-[10px] font-semibold leading-relaxed text-gray-500">
                    Le lien reste valable ; la commande se confirme toute seule
                    dès que le paiement aboutit.
                  </p>
                </div>
              )}

              {pendingGateways.length === 0 &&
                (props.completedDownloads?.length ?? 0) > 0 && (
                <div className="relative mt-4 w-full max-w-sm rounded-2xl border border-gray-100 bg-white p-3 text-left shadow-sm">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-widest text-gray-900">
                    <Download size={13} className="text-brand" />
                    Vos achats
                  </p>
                  <div className="mt-2 space-y-1.5">
                    {props.completedDownloads!.map((download) => (
                      <a
                        key={download.token}
                        href={digitalDownloadPath(download.token)}
                        className="flex items-center gap-2 rounded-xl border border-gray-100 bg-gray-50/70 px-2.5 py-2 transition-colors hover:border-brand/40 hover:bg-[#f5f5f5]/40"
                      >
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
                        <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-brand">
                          Ouvrir
                        </span>
                      </a>
                    ))}
                  </div>
                  <p className="mt-2 text-[10px] font-semibold leading-relaxed text-gray-400">
                    {digitalReady} Conservez cette page ou votre reçu : le lien
                    reste valable.
                  </p>
                </div>
              )}

              <div className="relative mt-4 flex w-full max-w-xs gap-2 sm:max-w-sm">
                  <Button
                    onClick={() => safeNavigate("/")}
                    loading={isNavigating}
                    loadingText="Chargement..."
                    variant="secondary"
                    size="md"
                    fullWidth
                    className="flex-1"
                    icon={<ArrowRight size={14} />}
                    iconPosition="right"
                  >
                    Accueil
                  </Button>
                  {(() => {
                    const firstStore = completedOrderStores[0];
                    if (!firstStore) return null;
                    const store = stores.find(
                      (s) => s.id === firstStore.storeId,
                    );
                    const storePhone = store?.phone || store?.settings?.phone;
                    if (completedOrderStores.length === 1 && storePhone && completedOrderItems.length > 0) {
                      return (
                        <Button
                          onClick={() => {
                            // La référence est générée au clic : le message doit
                            // refléter la commande qui vient d'être validée,
                            // pas l'instant de rendu de l'écran.
                            const orderRef =
                              referenceCommande ||
                              Date.now().toString().slice(-6);
                            const waMsg = `NOUVELLE COMMANDE ${orderRef}\n\nClient: ${customerInfo.name || "Anonyme"}\nTelephone: ${customerInfo.phone || "Non fourni"}\n\nArticles:\n${completedOrderItems
                              .map((item) => {
                                const variant = item.variantLabel
                                  ? ` (${item.variantLabel})`
                                  : "";
                                return `${item.quantity}x ${item.name}${variant} - ${formatCurrency(item.total ?? item.price * item.quantity)}`;
                              })
                              .join("\n")}\n\nTotal: ${formatCurrency(completedOrderTotal)}\nMode de paiement: ${storePayments[0]?.providerLabel || (paymentMethod === "cod" ? "Especes" : "Carte")}`;
                            const waUrl = `https://wa.me/${storePhone.replace(/\D/g, "")}?text=${encodeURIComponent(waMsg)}`;
                            setIsWhatsAppLoading(true);
                            window.open(waUrl, "_blank");
                            setTimeout(() => setIsWhatsAppLoading(false), 1500);
                          }}
                          loading={isWhatsAppLoading}
                          loadingText="Ouverture..."
                          variant="primary"
                          size="md"
                          fullWidth
                          className="flex-1 !bg-green-500 hover:!bg-green-600"
                          icon={
                            <svg
                              viewBox="0 0 24 24"
                              className="w-4 h-4 flex-shrink-0"
                              fill="currentColor"
                            >
                              <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.162-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
                            </svg>
                          }
                        >
                          WhatsApp
                        </Button>
                      );
                    }
                    return null;
                  })()}
                </div>
            </div>
            );
          })()}
        </div>
        {checkoutStage !== "success" && cart.length > 0 && (
          <>
            <div className="px-2 pt-2 pb-[calc(60px+env(safe-area-inset-bottom))] md:px-3 md:pt-3 md:pb-3 bg-white border-t border-gray-100">
              {/* Marketing vendeur : palier à atteindre, remises en cours.
                  Les montants viennent du serveur (devis), jamais du panier. */}
              <div className="mb-2">
                <MarketingCartHints
                  cart={cart}
                  customerInfo={customerInfo}
                  storeFulfillment={storeFulfillment}
                  getEffectiveItemPrice={getEffectiveItemPrice}
                  formatCurrency={formatCurrency}
                />
              </div>
              {/* Récapitulatif */}
              <div className="rounded-xl bg-gray-50/80 border border-gray-100 px-2.5 py-2 space-y-0.5 mb-2">
                <div className="flex justify-between items-center text-[10px] md:text-[11px] font-semibold text-gray-500">
                  <span>
                    Sous-total · {cartItemsCount} article
                    {cartItemsCount > 1 ? "s" : ""}
                  </span>
                  <span className="font-semibold text-gray-700 tabular-nums">
                    {formatCurrency(Number(retailCartTotal) || 0)}
                  </span>
                </div>
                {wholesaleSavings > 0 && (
                  <div className="flex justify-between items-center text-[10px] md:text-[11px] font-semibold text-green-600">
                    <span>Économies prix de gros</span>
                    <span className="tabular-nums">
                      -{formatCurrency(wholesaleSavings)}
                    </span>
                  </div>
                )}
                {promoApplied && (
                  <div className="flex justify-between items-center text-[10px] md:text-[11px] font-semibold text-green-600">
                    <span className="flex items-center gap-1">
                      <CheckCircle2 size={11} /> Code {promoApplied.code}
                    </span>
                    <span className="tabular-nums">
                      -{formatCurrency(Number(discountAmount) || 0)}
                    </span>
                  </div>
                )}
                {(shippingCost > 0 || isDeliveringSomewhere) && (
                  <div className="flex justify-between items-center text-[10px] md:text-[11px] font-semibold text-gray-500">
                    <span className="flex items-center gap-1">
                      <Truck size={11} />
                      {shippingCost > 0
                        ? "Livraison"
                        : isDeliveringSomewhere
                          ? "Livraison"
                          : "Retrait en boutique"}
                    </span>
                    <span className="tabular-nums">
                      {shippingCost > 0 ? formatCurrency(shippingCost) : "Incluse"}
                    </span>
                  </div>
                )}
                <div className="flex justify-between items-center pt-1 border-t border-gray-200/70 text-[13px] md:text-sm font-semibold text-gray-900">
                  <span>Total</span>
                  <span className="text-brand tabular-nums">
                    {isFreeCart ? "Gratuit" : formatCurrency(Number(cartTotal) || 0)}
                  </span>
                </div>
              </div>

              {/* Code promo */}
              {checkoutStage === "cart" && !promoApplied && (
                <div className="mb-2.5">
                  {isPromoOpen ? (
                    <div>
                      <div className="flex items-center h-11 bg-gray-50/70 border border-gray-200/80 rounded-2xl overflow-hidden focus-within:bg-white focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/15 transition-all">
                        <Tag size={14} className="ml-4 shrink-0 text-gray-400" />
                        <input
                          type="text"
                          value={promoCodeInput}
                          onChange={(e) => setPromoCodeInput(e.target.value)}
                          placeholder="Entrez votre code promo"
                          autoFocus
                          className="flex-1 min-w-0 bg-transparent px-3 text-sm font-semibold uppercase text-gray-800 placeholder-gray-400 placeholder:normal-case outline-none no-global-border"
                        />
                        <button
                          onClick={handlePromoApply}
                          disabled={!promoCodeInput.trim() || isApplyingPromo}
                          className="m-1.5 flex items-center justify-center w-9 h-9 shrink-0 rounded-lg bg-brand text-[color:var(--store-on-accent,#fff)] shadow-sm hover:bg-brand-hover active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                          aria-label="Appliquer le code promo"
                        >
                          {isApplyingPromo ? <Loader2 size={15} className="animate-spin spinner-always" /> : <Check size={15} />}
                        </button>
                      </div>
                      {!isApplyingPromo && (
                        <button
                          onClick={() => setIsPromoOpen(false)}
                          className="mt-1.5 ml-1 text-[10px] font-semibold uppercase tracking-widest text-gray-400 hover:text-gray-600 transition-colors"
                        >
                          Annuler
                        </button>
                      )}
                    </div>
                  ) : (
                    <button
                      onClick={() => setIsPromoOpen(true)}
                      className="w-full flex items-center justify-center gap-2 py-2 rounded-xl border border-dashed border-gray-300/80 bg-gray-50/50 text-[10px] font-semibold uppercase tracking-widest text-gray-500 hover:text-brand hover:border-brand/40 hover:bg-[#f5f5f5]/30 transition-colors"
                    >
                      <Tag size={11} /> Ajouter un code promo
                    </button>
                  )}
                </div>
              )}

              {promoApplied && (
                <div className="mb-2.5 flex items-center justify-between gap-2 bg-green-50 px-3.5 py-2 rounded-xl border border-green-100">
                  <span className="flex items-center gap-1.5 text-green-700 font-semibold text-xs">
                    <CheckCircle2 size={12} /> Code {promoApplied.code} appliqué
                  </span>
                  <button
                    onClick={() => setPromoApplied(null)}
                    aria-label="Retirer le code promo"
                    className="p-2 -m-1 text-green-600/60 hover:text-red-500 transition-colors"
                  >
                    <X size={14} />
                  </button>
                </div>
              )}

              <div className="hidden md:flex flex-col gap-2">
                {checkoutStage === "cart" && (
                  <Button
                    onClick={handleProceedToShipping}
                    loading={isCheckoutTransitioning}
                    loadingText="Chargement..."
                    fullWidth
                    size="lg"
                    icon={<ArrowRight size={16} />}
                    iconPosition="right"
                  >
                    {digitalOnly ? 'Continuer' : 'Passer à la livraison'}
                  </Button>
                )}
                {(checkoutStage === "shipping" ||
                  checkoutStage === "payment") && (
                  <Button
                    form="checkout-form"
                    type="submit"
                    loading={isCheckoutSubmitting}
                    loadingText={
                      checkoutStage === "payment"
                        ? isFreeCart
                          ? "Ouverture de la commande..."
                          : hasOnlineSelection
                            ? "Paiement en cours..."
                            : "Traitement en cours..."
                        : "Passage au paiement..."
                    }
                    fullWidth
                    size="lg"
                    variant="secondary"
                  >
                    {checkoutStage === "shipping"
                      ? isFreeCart
                        ? "Valider la commande"
                        : "Passer au paiement"
                      : isFreeCart
                        ? "Obtenir gratuitement"
                        : hasOnlineSelection
                          ? "Payer"
                          : "Confirmer la commande"}
                  </Button>
                )}
              </div>

              {(checkoutStage === "shipping" ||
                checkoutStage === "payment") && (
                <div className="mt-3 md:mt-0">
                  <Button
                    onClick={() =>
                      handleStageChange(
                        checkoutStage === "shipping" ? "cart" : "shipping",
                      )
                    }
                    loading={isNavigating}
                    variant="ghost"
                    size="sm"
                    fullWidth
                  >
                    ← Retour à l&apos;étape précédente
                  </Button>
                </div>
              )}
            </div>

            {/* Barre fixe mobile : Total + action principale */}
            <div
              className="md:hidden fixed left-0 right-0 bottom-0 z-[3000] bg-white/95 backdrop-blur-xl border-t border-gray-100"
              style={{
                paddingBottom: "calc(10px + env(safe-area-inset-bottom, 0px))",
                bottom: keyboardOffset || 0,
              }}
            >
              <div className="px-2.5 pt-2">
                {checkoutStage === "cart" && (
                  <Button
                    onClick={handleProceedToShipping}
                    loading={isCheckoutTransitioning}
                    loadingText="Chargement..."
                    fullWidth
                    size="lg"
                    className="!py-3 !text-[13px] uppercase tracking-wide"
                    icon={<ArrowRight size={16} />}
                    iconPosition="right"
                  >
                    {digitalOnly ? 'Continuer' : 'Passer à la livraison'}
                  </Button>
                )}
                {(checkoutStage === "shipping" ||
                  checkoutStage === "payment") && (
                  <Button
                    form="checkout-form"
                    type="submit"
                    loading={isCheckoutSubmitting}
                    loadingText="Chargement..."
                    fullWidth
                    size="lg"
                    className="!py-3 !text-[13px] uppercase tracking-wide"
                    icon={<ArrowRight size={16} />}
                    iconPosition="right"
                  >
                    {checkoutStage === "shipping"
                      ? isFreeCart
                        ? "Valider la commande"
                        : "Passer au paiement"
                      : isFreeCart
                        ? "Obtenir gratuitement"
                        : hasOnlineSelection
                          ? "Payer"
                          : "Confirmer la commande"}
                  </Button>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    );

}
