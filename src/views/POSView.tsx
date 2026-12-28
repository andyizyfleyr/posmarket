'use client';

import React, { useState, useMemo, useCallback, useRef, useEffect, useDeferredValue } from 'react';
import { useRouter } from '@/components/RouterPolyfill';
import { createOrderAction } from '@/app/actions/orders';
import { getStockCountsAction } from '@/app/actions/inventory';
import {
  Search,
  Plus,
  Minus,
  Trash2,
  Receipt,
  CreditCard,
  Banknote,
  Smartphone,
  Download,
  Printer,
  X,
  CheckCircle2,
  User,
  ShoppingBasket,
  Clock,
  ArrowRight,
  ChevronDown,
  Store,
  AlertTriangle,
  Package,
  Sparkles,
  BadgePercent,
  Tag,
} from 'lucide-react';
import { playSuccessSound, formatCurrency, isDigitalProduct } from '@/utils';
import { cartNoun } from '@/constants';
import { getEffectiveWholesaleUnitPrice, getNormalizedWholesaleTiers } from '@/utils/wholesale';
import { printPosReceipt, downloadPosReceiptPdf, ReceiptData } from '@/utils/receipt';
import ProductImage, { IMAGE_SIZES } from '@/components/ProductImage';
import { Product, CartItem as ICartItem, Customer, PaymentMethod, Order, StoreSettings, StaffPermissions, NotificationType, ToastNotification, Coupon } from '@/types';
import Loader from '../components/Loader';
import Toast from '@/components/Toast';
interface POSViewProps {
  products: Product[];
  customers: Customer[];
  currentStoreId?: string;
  storeSettings: StoreSettings;
  permissions: StaffPermissions;
  notify?: (message: string, type: NotificationType, title?: string) => void;
  businessType?: string;
  /** Coupons actifs chargés côté serveur (évite une requête au montage). */
  coupons?: Coupon[];
}

/* ─── POS Product Card (inline, compact, no links) ─── */
const POSProductCard = React.memo(({
  product,
  stock,
  onAdd,
  onAddBulk,
  onOpenBulkPicker,
  notify,
  bulkMode,
  stockless,
}: {
  product: Product;
  stock: number;
  onAdd: (p: Product) => void;
  onAddBulk?: (p: Product) => void;
  onOpenBulkPicker?: (p: Product) => void;
  notify?: (message: string, type: NotificationType, title?: string) => void;
  bulkMode?: boolean;
  /** Un fichier se vend sans stock : ni rupture, ni badge de quantité. */
  stockless?: boolean;
}) => {
  const [tapped, setTapped] = useState(false);
  const isOutOfStock = !stockless && stock === 0;
  const isLowStock = !stockless && stock > 0 && stock <= 5;
  const hasVariants = Array.isArray(product.variants) && product.variants.length > 0;
  const wholesaleTiers = getNormalizedWholesaleTiers(product);
  const hasWholesale = wholesaleTiers.length > 0;
  const firstWholesaleTier = hasWholesale ? wholesaleTiers[0] : null;
  const bulkAdd = bulkMode && hasWholesale && firstWholesaleTier;

  const handleTap = useCallback(() => {
    if (isOutOfStock) {
      if (notify) notify(`${product.name} est en rupture de stock`, 'error', 'Produit indisponible');
      return;
    }
    if (bulkAdd) {
      if (wholesaleTiers.length > 1 && onOpenBulkPicker) {
        onOpenBulkPicker(product);
      } else if (onAddBulk) {
        onAddBulk(product);
      } else {
        onAdd(product);
      }
    } else {
      onAdd(product);
    }
    setTapped(true);
    setTimeout(() => setTapped(false), 300);
  }, [product, onAdd, onAddBulk, onOpenBulkPicker, isOutOfStock, notify, bulkAdd, wholesaleTiers.length]);

  return (
    <button
      type="button"
      onClick={handleTap}
      className={`relative flex flex-col bg-white rounded-2xl border overflow-hidden text-left transition-all duration-150 active:scale-[0.96] focus:outline-none
        ${tapped ? 'border-brand ring-2 ring-brand/20 shadow-lg shadow-black/10' : 'border-gray-100 shadow-sm hover:shadow-md hover:border-gray-200'}
        ${isOutOfStock ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}
      `}
    >
      {/* Image */}
      <div className="relative aspect-square w-full overflow-hidden bg-gray-50">
        <ProductImage
          src={product.image}
          alt={product.name}
          containerClassName="w-full h-full"
          objectFit="cover"
          showZoomEffect={false}
          sizes={IMAGE_SIZES.posGrid}
        />
        {/* Tap feedback overlay */}
        <div className={`absolute inset-0 bg-brand/10 transition-opacity duration-200 pointer-events-none ${tapped ? 'opacity-100' : 'opacity-0'}`} />
        {/* Add icon overlay */}
        <div className={`absolute bottom-1.5 right-1.5 w-7 h-7 md:w-8 md:h-8 rounded-full flex items-center justify-center transition-all duration-200 shadow-lg
          ${tapped ? 'bg-brand text-white scale-110' : bulkAdd ? 'bg-brand text-white border border-[#e5e5e5]' : 'bg-white/90 backdrop-blur-sm text-gray-600 border border-gray-100'}
          ${isOutOfStock ? 'hidden' : ''}
        `}>
          {bulkAdd ? (
            <span className="flex items-center gap-0.5 text-[7px] md:text-[10px] font-semibold leading-none">
              <BadgePercent size={11} strokeWidth={2.5} /> {firstWholesaleTier?.minQty}
            </span>
          ) : (
            <Plus size={14} strokeWidth={3} />
          )}
        </div>
        {/* Low stock badge (top-left) */}
        {isLowStock && (
          <div className="absolute top-1.5 left-1.5 bg-amber-500 text-white px-1.5 py-0.5 rounded-md text-[7px] md:text-[10px] font-semibold uppercase flex items-center gap-0.5 shadow-md">
            <AlertTriangle size={8} /> {stock} restant{stock > 1 ? 's' : ''}
          </div>
        )}
        {/* Remaining stock badge (top-right, synced) */}
        {!stockless && (
          <>
            <div className={`absolute top-1.5 right-1.5 z-10 flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[7px] md:text-[10px] font-semibold text-white shadow-md
              ${stock === 0 ? 'bg-red-500' : isLowStock ? 'bg-amber-500' : 'bg-gray-900/70'}`}>
              <Package size={8} /> {stock}
            </div>
            {isOutOfStock && (
              <div className="absolute inset-0 bg-white/60 backdrop-blur-[1px] flex items-center justify-center">
                <span className="bg-gray-900/80 text-white px-3 py-1 rounded-lg text-[10px] font-semibold uppercase tracking-wider">Rupture</span>
              </div>
            )}
          </>
        )}
      </div>
      {/* Info */}
      <div className="p-1.5 md:p-2 flex-1 flex flex-col justify-between min-h-0">
        <h4 className="text-[10px] md:text-[11px] font-semibold text-gray-800 leading-tight line-clamp-1 mb-0.5">{product.name}</h4>
        <span className="text-[11px] md:text-sm font-semibold text-gray-900">{formatCurrency(product.price)}</span>
        {hasVariants && (
          <span className="text-[7px] md:text-[10px] font-semibold text-gray-400 uppercase tracking-wide">
            {(product.variants?.length ?? 0)} variante{(product.variants?.length ?? 0) > 1 ? 's' : ''}
          </span>
        )}
        {hasWholesale && firstWholesaleTier && (
          <span className={`flex items-center gap-1 mt-0.5 text-[7px] md:text-[10px] font-semibold ${bulkAdd ? 'text-[#2e3236]' : 'text-brand'}`}>
            <BadgePercent size={8} /> Dès {firstWholesaleTier.minQty} : {formatCurrency(firstWholesaleTier.unitPrice)}
          </span>
        )}
      </div>
    </button>
  );
});
POSProductCard.displayName = 'POSProductCard';

/* ─── POS Cart Item (compact) ─── */
const POSCartItem = React.memo(({
  item,
  onUpdate,
  onRemove,
}: {
  item: ICartItem;
  onUpdate: (id: string, delta: number) => void;
  onRemove: (id: string) => void;
}) => {
  // Une ligne = un couple (produit, variante) : la clé doit refléter les deux,
  // sinon deux variantes du même produit seraient fusionnées.
  const lineKey = `${item.product.id}::${item.variantId ?? 'base'}`;
  // Le prix de la varianteprime sur le prix de base ; le palier de gros
  // s'applique ensuite sur ce prix.
  const variant = item.variantId
    ? item.product.variants?.find((v) => v.id === item.variantId)
    : undefined;
  const basePrice = variant ? Number(variant.price) : item.product.price;
  const unitPrice = Math.min(getEffectiveWholesaleUnitPrice({ ...item.product, price: basePrice }, item.quantity), basePrice);
  const isWholesale = unitPrice < basePrice;

  return (
    <div className="flex items-center gap-2.5 py-2 border-b border-gray-50 last:border-0 group">
      <div className="w-10 h-10 md:w-11 md:h-11 rounded-xl overflow-hidden flex-shrink-0 border border-gray-100 bg-gray-50">
        <ProductImage
          src={variant?.image || item.product.image}
          alt={item.product.name}
          sizes={IMAGE_SIZES.cartThumb}
          containerClassName="w-full h-full"
          objectFit="cover"
          showZoomEffect={false}
        />
      </div>
      <div className="flex-1 min-w-0">
        <h4 className="text-[11px] md:text-xs font-semibold text-gray-800 truncate leading-tight">{item.product.name}</h4>
        {item.variantLabel && (
          <p className="text-[10px] md:text-[10px] text-gray-500 italic truncate leading-tight">{item.variantLabel}</p>
        )}
        <div className="flex items-center gap-1.5 mt-0.5">
          <span className={`text-[10px] ${isWholesale ? 'text-brand font-semibold' : 'text-gray-400 font-medium'}`}>
            {formatCurrency(unitPrice)}
          </span>
          {isWholesale && (
            <span className="text-[7.5px] bg-[#ededed] text-brand font-semibold px-1 rounded uppercase">Gros</span>
          )}
          <span className="text-[10px] text-gray-300">×</span>
          <span className="text-[10px] font-semibold text-gray-600">{item.quantity}</span>
        </div>
      </div>
      {/* Qty controls */}
      <div className="flex items-center gap-0.5 bg-gray-50 rounded-lg p-0.5 border border-gray-100">
        <button
          onClick={() => onUpdate(lineKey, -1)}
          className="w-6 h-6 flex items-center justify-center rounded-md bg-white text-gray-500 shadow-sm active:scale-90 transition-transform hover:text-gray-800"
        >
          <Minus size={10} strokeWidth={2.5} />
        </button>
        <span className="px-1.5 text-[11px] font-semibold text-gray-800 min-w-[1.2rem] text-center tabular-nums">{item.quantity}</span>
        <button
          onClick={() => onUpdate(lineKey, 1)}
          className="w-6 h-6 flex items-center justify-center rounded-md bg-white text-gray-500 shadow-sm active:scale-90 transition-transform hover:text-gray-800"
        >
          <Plus size={10} strokeWidth={2.5} />
        </button>
      </div>
      {/* Total + remove */}
      <div className="flex flex-col items-end gap-0.5 flex-shrink-0">
        <span className="text-xs font-semibold text-gray-900 tabular-nums">{formatCurrency(unitPrice * item.quantity)}</span>
        <button
          onClick={() => onRemove(lineKey)}
          className="text-gray-300 hover:text-red-500 transition-colors p-0.5"
          title="Supprimer"
        >
          <Trash2 size={11} />
        </button>
      </div>
    </div>
  );
});
POSCartItem.displayName = 'POSCartItem';

/* ─── MAIN POS VIEW ─── */
const POSView: React.FC<POSViewProps> = ({ products, customers, currentStoreId, storeSettings, permissions, notify, businessType, coupons = [] }) => {
  const router = useRouter();
  // Un resto parle de « commande », pas de « panier ».
  const cartWord = cartNoun(
    businessType === 'food' || businessType === 'digital' ? businessType : 'shopping',
  );
  const [searchTerm, setSearchTerm] = useState('');
  /*
   * La saisie met à jour l'état immédiatement (le champ reste synchrone), mais
   * le filtrage des ~200 produits utilise une valeur différée : React peut
   * abandonner un filtrage intermédiaire si une frappe arrive avant qu'il ne
   * soit terminé. Sur un catalogue fourni, la frappe cesse de saccader.
   */
  const deferredSearchTerm = useDeferredValue(searchTerm);
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkPickerProduct, setBulkPickerProduct] = useState<Product | null>(null);
  const [variantPickerProduct, setVariantPickerProduct] = useState<Product | null>(null);
  const [variantPickerVariantId, setVariantPickerVariantId] = useState<string | null>(null);
  const [cart, setCart] = useState<ICartItem[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [customerSearch, setCustomerSearch] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(PaymentMethod.CASH);
  const [tendered, setTendered] = useState('');
  const [showCheckoutModal, setShowCheckoutModal] = useState(false);
  const [showCartSheet, setShowCartSheet] = useState(false);
  const [currentOrderId, setCurrentOrderId] = useState('');
  const [orderType, setOrderType] = useState<'IN_STORE' | 'PICKUP'>('IN_STORE');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [promoApplied, setPromoApplied] = useState<{ code: string, discountPct: number } | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [liveTime, setLiveTime] = useState('');
  const [promoInput, setPromoInput] = useState('');
  const [stockMap, setStockMap] = useState<Record<string, number>>({});

  // Live clock
  useEffect(() => {
    const tick = () => setLiveTime(new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }));
    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, []);

  // Stock syncing (badges on product cards) — polling léger, sans refresh
  const refreshStock = useCallback(async () => {
    if (!currentStoreId) return;
    try {
      const res = await getStockCountsAction(currentStoreId);
      if (res.ok && res.stock) setStockMap(res.stock);
    } catch {}
  }, [currentStoreId]);

  useEffect(() => {
    refreshStock();
    const id = setInterval(() => {
      // Onglet caché = aucun compteur de stock à rafraîchir (économie réseau).
      if (typeof document !== 'undefined' && document.hidden) return;
      refreshStock();
    }, 60000);
    return () => clearInterval(id);
  }, [refreshStock]);

  // Load coupons
  // (chargés côté serveur : plus aucune requête au montage)

  const categoriesRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // Horizontal scroll on categories
  useEffect(() => {
    const el = categoriesRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      if (e.deltaY !== 0 && el.scrollWidth > el.clientWidth) {
        const canScrollLeft = el.scrollLeft > 0;
        const canScrollRight = el.scrollLeft < el.scrollWidth - el.clientWidth;
        if ((e.deltaY > 0 && canScrollRight) || (e.deltaY < 0 && canScrollLeft)) {
          e.preventDefault();
          el.scrollLeft += e.deltaY;
        }
      }
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  /* ─── Data ─── */
  const categories = useMemo(() => {
    const cats = new Set<string>();
    products.forEach(p => {
      if (p.mainCategory?.trim()) cats.add(p.mainCategory.trim());
      else if (p.category?.trim()) cats.add(p.category.trim());
    });
    return ['all', ...Array.from(cats)];
  }, [products]);

  const filteredProducts = useMemo(() => {
    return products.filter(p => {
      const term = deferredSearchTerm.toLowerCase();
      const matchesSearch = (p.name || '').toLowerCase().includes(term) ||
        (p.category || '').toLowerCase().includes(term.toLowerCase());
      const matchesCategory = selectedCategory === 'all' ||
        (p.category?.trim() === selectedCategory) ||
        (p.mainCategory?.trim() === selectedCategory);
      return matchesSearch && matchesCategory;
    });
  }, [deferredSearchTerm, selectedCategory, products]);

  const filteredCustomers = useMemo(() => {
    if (!customerSearch) return [];
    return customers.filter(c =>
      c.name.toLowerCase().includes(customerSearch.toLowerCase()) ||
      c.phone.includes(customerSearch)
    );
  }, [customerSearch, customers]);

  /* ─── Cart logic ─── */
  const stockOf = useCallback((p: Product): number => {
    // Un produit à matrice n'est vendable que si au moins une variante l'est :
    // le stock global peut être positif alors que tout est épuisé.
    if (Array.isArray(p.variants) && p.variants.length > 0) {
      const total = p.variants.reduce((sum, v) => sum + (Math.max(0, Number(v.stock) || 0)), 0);
      const live = stockMap[p.id];
      if (live != null && total <= 0) return live;
      return total;
    }
    return stockMap[p.id] ?? Number(p.stock ?? 0);
  }, [stockMap]);

  // Le stock d'une ligne vient de la variante sélectionnée : le stock global du
  // produit ne dit rien de la disponibilité d'un « Rouge / M ».
  const stockOfLine = useCallback((product: Product, variantId?: string | null): number => {
    if (variantId) {
      const variant = product.variants?.find((v) => v.id === variantId);
      if (variant) return Math.max(0, Number(variant.stock) || 0);
      return 0;
    }
    return stockOf(product);
  }, [stockOf]);

  const lineKeyOf = (productId: string, variantId?: string | null) => `${productId}::${variantId ?? 'base'}`;

  // Toasts locaux POS (message clair à l'écran, même sans prop notify)
  const [posToasts, setPosToasts] = useState<ToastNotification[]>([]);
  const localNotify = useCallback((message: string, type: NotificationType = 'info', title?: string) => {
    const id = Math.random().toString(36).substr(2, 9);
    setPosToasts((prev) => [...prev.slice(-2), { id, message, type, title }]);
  }, []);

const addToCartQty = useCallback((
    product: Product,
    qty: number,
    variant?: {
      id: string;
      name: string;
      sku?: string;
      price?: number;
      optionValues?: Record<string, string>;
    }
  ) => {
    const toAdd = Math.max(1, Math.floor(qty) || 1);
    const variantId = variant?.id ?? null;
    const key = lineKeyOf(product.id, variantId);
    // Un fichier se vend en illimité : ni rupture, ni plafond de quantité.
    const stock = isDigitalProduct(product) ? Number.POSITIVE_INFINITY : stockOfLine(product, variantId);
    if (stock <= 0) {
      localNotify('Rupture de stock sur cette variante.', 'error', product.name);
      return;
    }
    const currentQty = cart.filter((i) => lineKeyOf(i.product.id, i.variantId) === key).reduce((s, i) => s + i.quantity, 0);
    if (currentQty + toAdd > stock) {
      localNotify(`Stock insuffisant : ${stock} restant${stock > 1 ? 's' : ''}.`, 'error', product.name);
      return;
    }
    setCart(prev => {
      const existing = prev.find(item => lineKeyOf(item.product.id, item.variantId) === key);
      if (existing) {
        return prev.map(item =>
          lineKeyOf(item.product.id, item.variantId) === key
            ? { ...item, quantity: item.quantity + toAdd }
            : item
        );
      }
return [...prev, {
        product,
        quantity: toAdd,
        variantId,
        variantLabel: variant?.name ?? null,
        variantSku: variant?.sku ?? null,
        variantOptionValues: variant?.optionValues ?? null,
      }];
    });
  }, [cart, stockOfLine, localNotify]);

  // Un produit avec variantes exige un choix explicite : on ouvre le sélecteur
  // plutôt que de vendre « au hasard » la première variante.
  const addToCart = useCallback((product: Product) => {
    if (Array.isArray(product.variants) && product.variants.length > 0) {
      setVariantPickerProduct(product);
      setVariantPickerVariantId(null);
      return;
    }
    addToCartQty(product, 1);
  }, [addToCartQty]);

  /**
   * Lecture d'un code (douchette USB/BT) : correspondance exacte sur le
   * code-barres produit, ou sur le SKU d'une variante ; sinon ajout direct
   * de la variante, sinon ouverture du sélecteur de déclinaison.
   */
  const handleBarcodeScan = useCallback(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) return;
    for (const p of products) {
      if ((p.barcode || '').trim().toLowerCase() === term) {
        addToCart(p);
        setSearchTerm('');
        searchRef.current?.focus();
        return;
      }
      const variants = Array.isArray(p.variants) ? p.variants : [];
      const variant = variants.find((v) => (v.sku || '').trim().toLowerCase() === term);
      if (variant) {
        addToCartQty(p, 1, {
          id: variant.id,
          name: variant.name,
          sku: variant.sku,
          price: Number(variant.price) || 0,
        });
        setSearchTerm('');
        searchRef.current?.focus();
        return;
      }
    }
    if (notify) notify(`Aucun produit ne correspond au code « ${term} »`, 'error', 'Scan');
  }, [searchTerm, products, addToCart, addToCartQty, notify]);

  const addToCartBulk = useCallback((product: Product) => {
    const tiers = getNormalizedWholesaleTiers(product);
    addToCartQty(product, tiers.length > 0 ? tiers[0].minQty : 1);
  }, [addToCartQty]);

  const openBulkPicker = useCallback((product: Product) => {
    setBulkPickerProduct(product);
  }, []);

  const confirmVariantAdd = useCallback((product: Product, variantId: string) => {
    const variant = product.variants?.find((v) => v.id === variantId);
    if (!variant) return;
    addToCartQty(product, 1, {
      id: variant.id,
      name: variant.name,
      sku: variant.sku,
      price: Number(variant.price) || 0,
    });
    setVariantPickerProduct(null);
    setVariantPickerVariantId(null);
  }, [addToCartQty]);

  const updateQuantity = useCallback((key: string, delta: number) => {
    const target = cart.find(item => lineKeyOf(item.product.id, item.variantId) === key);
    if (!target) return;
    if (delta > 0 && !isDigitalProduct(target.product)) {
      const stock = stockOfLine(target.product, target.variantId);
      if (stock <= 0 || target.quantity + delta > stock) {
        localNotify(`Stock insuffisant : ${stock} restant${stock > 1 ? 's' : ''}.`, 'error', target.product.name);
        return;
      }
    }
    setCart(prev => prev.map(item => {
      if (lineKeyOf(item.product.id, item.variantId) === key) {
        const newQty = Math.max(1, item.quantity + delta);
        return { ...item, quantity: newQty };
      }
      return item;
    }));
  }, [cart, stockOfLine, localNotify]);

  const removeFromCart = useCallback((key: string) => {
    setCart(prev => prev.filter(item => lineKeyOf(item.product.id, item.variantId) !== key));
  }, []);

  const clearCart = useCallback(() => {
    setCart([]);
    setSelectedCustomer(null);
    setPromoApplied(null);
  }, []);

  // Le total doit refléter le prix réellement vendu (variante), pas le prix
  // de base du produit.
  const unitPriceOf = useCallback((item: ICartItem): number => {
    const variant = item.variantId
      ? item.product.variants?.find((v) => v.id === item.variantId)
      : undefined;
    const basePrice = variant ? Number(variant.price) || item.product.price : item.product.price;
    return Math.min(getEffectiveWholesaleUnitPrice({ ...item.product, price: basePrice }, item.quantity), basePrice);
  }, []);

  const totals = useMemo(() => {
    const baseSubtotal = cart.reduce((sum, item) => sum + (unitPriceOf(item) * item.quantity), 0);
    const discountAmount = promoApplied ? baseSubtotal * (promoApplied.discountPct / 100) : 0;
    const subtotal = baseSubtotal - discountAmount;
    const total = subtotal;
    return { baseSubtotal, discountAmount, subtotal, total };
  }, [cart, promoApplied, unitPriceOf]);

  const totalItems = useMemo(() => cart.reduce((s, i) => s + i.quantity, 0), [cart]);

  const handlePromoApply = (code: string) => {
    const normalizedCode = code.trim().toUpperCase();
    const matchedCoupon = coupons.find(c => c.code === normalizedCode && c.active);
    if (matchedCoupon) {
      setPromoApplied({ code: matchedCoupon.code, discountPct: matchedCoupon.discount_pct });
      setPromoInput('');
      if (notify) notify(`Code promo "${matchedCoupon.code}" appliqué: ${matchedCoupon.discount_pct}% de réduction!`, 'success');
    } else {
      if (notify) notify('Code non valide ou expiré.', 'error');
    }
  };

  /* ─── Checkout ─── */
  const tenderedNumber = Number(tendered) || 0;
  const changeDue = tenderedNumber - totals.total;
  const cashReady = paymentMethod !== PaymentMethod.CASH || tenderedNumber >= totals.total;

  const handleCheckout = () => {
    if (!cashReady) {
      if (notify) notify(`Montant reçu insuffisant : il manque ${formatCurrency(totals.total - tenderedNumber)}.`, 'error', 'Encaissement');
      return;
    }
    const newOrderId = 'CMD-' + Math.random().toString(36).substr(2, 9).toUpperCase();
    setCurrentOrderId(newOrderId);
    setIsProcessing(true);
    setTimeout(async () => {
      try {
        const order: Order = {
          id: '',
          date: new Date().toISOString(),
          // Le prix porté par la ligne doit être celui réellement facturé
          // (variante + palier de gros) : l'action le recopie dans `order_items`.
          items: cart.map((item) => ({
            ...item,
            product: { ...item.product, price: unitPriceOf(item) },
          })),
          subtotal: totals.subtotal,
          total: totals.total,
          discountAmount: totals.discountAmount,
          promoCode: promoApplied ? promoApplied.code : undefined,
          paymentMethod,
          customer: selectedCustomer || undefined,
          type: orderType,
          status: orderType === 'PICKUP' ? 'PENDING' : 'COMPLETED'
        };
        const result = await createOrderAction(order, currentStoreId!);
        if (!result.success) throw new Error(result.error);
        if (result.order?.id) setCurrentOrderId(result.order.id);
        playSuccessSound();
        setShowCheckoutModal(true);
        setShowCartSheet(false);
        refreshStock();
        router.refresh();
      } catch (err: unknown) {
        console.error(err);
        if (notify) notify(err instanceof Error ? err.message : "Erreur lors de l'enregistrement du paiement", 'error');
      } finally {
        setIsProcessing(false);
      }
    }, 600);
  };

  const getReceiptData = useCallback((): ReceiptData => {
    return {
      orderId: currentOrderId ? currentOrderId.slice(-8).toUpperCase() : 'CMD',
      date: new Date().toLocaleDateString('fr-FR'),
      storeName: storeSettings?.name || 'Point de Vente',
      storeAddress: storeSettings?.address || undefined,
      storePhone: storeSettings?.phone || undefined,
      storeEmail: storeSettings?.email || undefined,
      orderType,
      paymentMethod: paymentMethod === PaymentMethod.CASH ? 'Espèces' : 'Mobile Money',
      customerName: selectedCustomer ? selectedCustomer.name : undefined,
      items: cart.map(item => {
        const unitPrice = unitPriceOf(item);
        return {
          name: item.product.name,
          quantity: item.quantity,
          unit: item.product.unit,
          unitPrice,
          total: unitPrice * item.quantity,
          variantLabel: item.variantLabel ?? null,
        };
      }),
      subtotal: totals.baseSubtotal,
      discount: promoApplied ? {
        code: promoApplied.code,
        amount: totals.discountAmount
      } : undefined,
      total: totals.total,
      tendered: paymentMethod === PaymentMethod.CASH && tenderedNumber > 0 ? tenderedNumber : undefined,
      change: paymentMethod === PaymentMethod.CASH && tenderedNumber > 0 ? tenderedNumber - totals.total : undefined,
    };
  }, [currentOrderId, storeSettings, orderType, paymentMethod, selectedCustomer, cart, totals, promoApplied, unitPriceOf, tenderedNumber]);

  const handlePrint = useCallback(() => {
    try {
      const data = getReceiptData();
      printPosReceipt(data);
      if (notify) notify("Impression du reçu lancée", 'info');
    } catch (err) {
      console.error('Print error:', err);
      if (notify) notify("Erreur lors de l'impression du reçu", 'error');
    }
  }, [getReceiptData, notify]);

  const handleDownloadPDF = useCallback(async () => {
    if (isDownloadingPdf) return;
    setIsDownloadingPdf(true);
    try {
      const data = getReceiptData();
      await downloadPosReceiptPdf(data);
      if (notify) notify('Reçu PDF téléchargé avec succès !', 'success');
    } catch (err) {
      console.error('PDF error:', err);
      if (notify) notify('Erreur lors du téléchargement du PDF', 'error');
    } finally {
      setIsDownloadingPdf(false);
    }
  }, [isDownloadingPdf, getReceiptData, notify]);

  const closeCheckout = () => {
    setShowCheckoutModal(false);
    setTendered('');
    setCart([]);
    setSelectedCustomer(null);
    setShowCartSheet(false);
    setPromoApplied(null);
    setOrderType('IN_STORE');
  };

  /* ─── Cart Panel Content (shared between desktop sidebar & mobile bottom sheet) ─── */
  const renderCartContent = () => (
    <>
      {/* Cart header */}
      <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between bg-white sticky top-0 z-10">
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => setShowCartSheet(false)}
            className="md:hidden p-1 -ml-1 text-gray-400 hover:text-gray-700 transition-colors"
          >
            <ChevronDown size={20} />
          </button>
          <div className="bg-gradient-to-br from-brand to-[#454b52] p-1.5 rounded-xl text-white shadow-md shadow-black/50">
            <Receipt size={16} />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-gray-900 leading-none">{cartWord}</h2>
            <span className="text-[10px] font-semibold text-gray-400 uppercase tracking-widest">{totalItems} article{totalItems > 1 ? 's' : ''}</span>
          </div>
        </div>
        {cart.length > 0 && (
          <button
            onClick={clearCart}
            className="text-[10px] font-semibold text-gray-400 hover:text-red-500 px-2 py-1 hover:bg-red-50 rounded-lg transition-all uppercase tracking-wider"
          >
            Vider
          </button>
        )}
      </div>

      {/* Scrollable content */}
      <div className="flex-1 overflow-y-auto px-4 custom-scrollbar">
        {/* Customer section */}
        <div className="py-3 border-b border-gray-50">
          <label className="text-[10px] font-semibold text-gray-400 uppercase tracking-widest mb-1.5 block">Client</label>
          {!selectedCustomer ? (
            <div className="relative">
              <input
                type="text"
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                className="w-full pl-8 pr-3 py-2 bg-gray-50 border border-gray-100 rounded-xl text-xs font-normal focus:ring-2 focus:ring-brand/20 focus:border-brand/30 focus:outline-none transition-all"
                placeholder="Nom ou téléphone..."
              />
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-300" />
              {filteredCustomers.length > 0 && (
                <div className="absolute top-full left-0 w-full bg-white border border-gray-100 rounded-xl shadow-2xl z-50 mt-1 max-h-36 overflow-y-auto">
                  {filteredCustomers.map(c => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => { setSelectedCustomer(c); setCustomerSearch(''); }}
                      className="w-full p-2.5 hover:bg-[#f5f5f5] text-left text-xs border-b border-gray-50 last:border-0 transition-colors"
                    >
                      <div className="font-semibold text-gray-800">{c.name}</div>
                      <div className="text-[10px] text-gray-400">{c.phone}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between p-2 bg-[#f5f5f5]/60 border border-[#e5e5e5]/50 rounded-xl">
              <div className="flex items-center gap-2">
                <div className="bg-gradient-to-br from-brand to-[#454b52] w-7 h-7 rounded-lg text-white flex items-center justify-center text-[10px] font-semibold shadow-sm">
                  {selectedCustomer.name[0].toUpperCase()}
                </div>
                <div>
                  <div className="text-[11px] font-semibold text-gray-800">{selectedCustomer.name}</div>
                  <div className="text-[10px] text-brand font-medium">{selectedCustomer.phone}</div>
                </div>
              </div>
              <button onClick={() => setSelectedCustomer(null)} className="p-1 hover:bg-[#ededed] rounded-lg transition-colors">
                <X size={14} className="text-[#666666]" />
              </button>
            </div>
          )}
        </div>

        {/* Items */}
        <div className="py-2">
          {cart.length === 0 ? (
            <div className="py-10 text-center">
              <div className="bg-gray-50 w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-3 text-gray-200">
                <ShoppingBasket size={28} />
              </div>
              <p className="text-gray-300 text-xs font-semibold">{cartWord} vide</p>
              <p className="text-gray-200 text-[10px] mt-1">Appuyez sur un produit pour l&apos;ajouter</p>
            </div>
          ) : (
            <div>
              {cart.map(item => (
                <POSCartItem
                  key={item.product.id}
                  item={item}
                  onUpdate={updateQuantity}
                  onRemove={removeFromCart}
                />
              ))}
            </div>
          )}
        </div>

        {/* Order type & payment (compact, side by side) */}
        {cart.length > 0 && (
          <div className="pb-3 space-y-2.5">
            {/* Order type */}
            <div>
              <label className="text-[10px] font-semibold text-gray-400 uppercase tracking-widest mb-1.5 block">Commande</label>
              <div className="grid grid-cols-2 gap-1.5">
                {([
                  { id: 'IN_STORE' as const, label: 'Magasin', icon: <Store size={13} /> },
                  { id: 'PICKUP' as const, label: 'À récupérer', icon: <Clock size={13} /> }
                ]).map(t => (
                  <button
                    key={t.id}
                    onClick={() => setOrderType(t.id)}
                    className={`flex items-center justify-center gap-1.5 py-2 rounded-xl text-[10px] font-semibold transition-all border active:scale-95
                      ${orderType === t.id
                        ? 'bg-brand border-brand text-white shadow-md shadow-black/50'
                        : 'bg-white border-gray-100 text-gray-500 hover:border-gray-200'
                      }`}
                  >
                    {t.icon} {t.label}
                  </button>
                ))}
              </div>
            </div>
            {/* Payment */}
            <div>
              <label className="text-[10px] font-semibold text-gray-400 uppercase tracking-widest mb-1.5 block">Paiement</label>
              <div className="grid grid-cols-2 gap-1.5">
                {([
                  { id: PaymentMethod.CASH, label: 'Espèces', icon: <Banknote size={13} /> },
                  { id: PaymentMethod.MOBILE_MONEY, label: 'Mobile Money', icon: <Smartphone size={13} /> }
                ]).map(pm => (
                  <button
                    key={pm.id}
                    onClick={() => {
                      setPaymentMethod(pm.id);
                      if (pm.id !== PaymentMethod.CASH) setTendered('');
                    }}
                    className={`flex items-center justify-center gap-1.5 py-2 rounded-xl text-[10px] font-semibold transition-all border active:scale-95
                      ${paymentMethod === pm.id
                        ? 'bg-brand border-brand text-white shadow-md shadow-black/50'
                        : 'bg-white border-gray-100 text-gray-500 hover:border-gray-200'
                      }`}
                  >
                    {pm.icon} {pm.label}
                  </button>
                ))}
              </div>
            </div>
            {/* Promo */}
            {!promoApplied && (
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={promoInput}
                  onChange={(e) => setPromoInput(e.target.value)}
                  placeholder="Code promo..."
                  className="flex-1 bg-gray-50 border border-gray-100 rounded-xl px-3 py-1.5 text-[10px] font-semibold focus:outline-none focus:border-brand/30 focus:ring-2 focus:ring-brand/10 transition-all"
                  onKeyDown={(e) => { if (e.key === 'Enter' && promoInput) handlePromoApply(promoInput); }}
                />
                <button
                  onClick={() => promoInput && handlePromoApply(promoInput)}
                  className="px-3 py-1.5 bg-gray-50 border border-gray-100 rounded-xl text-[10px] font-semibold text-gray-500 hover:bg-gray-100 transition-all active:scale-95"
                >
                  OK
                </button>
              </div>
            )}
            {promoApplied && (
              <div className="flex items-center justify-between bg-green-50 border border-green-100 rounded-xl px-3 py-1.5">
                <span className="flex items-center gap-1 text-xs font-semibold text-green-700"><Tag size={12} aria-hidden="true" /> {promoApplied.code} (−{promoApplied.discountPct}%)</span>
                <button onClick={() => setPromoApplied(null)} className="text-green-400 hover:text-red-500 transition-colors"><X size={12} /></button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Totals & checkout button - sticky bottom */}
      <div className="px-4 py-3 md:py-4 bg-white border-t border-gray-100 shadow-[0_-4px_20px_rgba(0,0,0,0.03)]">
        {cart.length > 0 && paymentMethod === PaymentMethod.CASH && (
          <div className="mb-2.5 bg-[#f5f5f5]/60 border border-[#e5e5e5] rounded-2xl p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="tendered-input" className="text-[10px] font-semibold text-gray-500 uppercase tracking-widest">Montant reçu</label>
              <div className="flex items-center gap-1.5">
                <input
                  id="tendered-input"
                  inputMode="numeric"
                  autoComplete="off"
                  value={tendered}
                  onChange={(e) => setTendered(e.target.value.replace(/\D/g, ''))}
                  placeholder="0"
                  className="w-28 md:w-32 text-right px-2 py-1.5 bg-white border-2 border-[#e5e5e5] focus:border-brand rounded-xl text-base md:text-lg font-semibold text-gray-900 tabular-nums outline-none transition-colors"
                />
                <span className="text-[10px] font-semibold text-gray-400">XOF</span>
              </div>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setTendered(String(totals.total))}
                className="px-2.5 py-1 rounded-lg bg-brand/10 border border-brand/30 text-[10px] font-semibold text-brand hover:bg-brand hover:text-white active:scale-95 transition-all"
              >
                Exact
              </button>
              {[500, 1000, 2000, 5000, 10000, 20000, 50000].map((billet) => (
                <button
                  key={billet}
                  type="button"
                  onClick={() => setTendered(String(billet))}
                  className="px-2.5 py-1 rounded-lg bg-white border border-gray-200 text-[10px] font-semibold text-gray-600 hover:border-brand hover:text-brand active:scale-95 transition-all tabular-nums"
                >
                  {billet >= 1000 ? `${billet / 1000}k` : billet}
                </button>
              ))}
            </div>
            {tenderedNumber > 0 && (
              <div className="flex items-center justify-between border-t border-[#e5e5e5] pt-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">
                  {changeDue >= 0 ? 'Monnaie à rendre' : 'Manque'}
                </span>
                <span className={`text-lg md:text-xl font-semibold tabular-nums ${changeDue >= 0 ? 'text-green-600' : 'text-red-500'}`}>
                  {changeDue >= 0 ? formatCurrency(changeDue) : `−${formatCurrency(-changeDue)}`}
                </span>
              </div>
            )}
          </div>
        )}
        {cart.length > 0 && (
          <>
            <div className="space-y-1 mb-3">
              <div className="flex justify-between text-[11px]">
                <span className="text-gray-400 font-normal">Sous-total</span>
                <span className="font-semibold text-gray-600 tabular-nums">{formatCurrency(totals.baseSubtotal)}</span>
              </div>
              {promoApplied && (
                <div className="flex justify-between text-[11px] text-green-600 font-semibold">
                  <span>Remise ({promoApplied.code})</span>
                  <span>−{formatCurrency(totals.discountAmount)}</span>
                </div>
              )}
              <div className="flex justify-between items-baseline pt-1.5 border-t border-gray-50">
                <span className="text-sm font-semibold text-gray-900">Total</span>
                <span className="text-xl md:text-2xl font-semibold text-brand tabular-nums">{formatCurrency(totals.total)}</span>
              </div>
            </div>
          </>
        )}
        {permissions.canManageOrders ? (
          <>
          {paymentMethod === PaymentMethod.CASH && !cashReady && cart.length > 0 && (
            <p className="text-center text-[10px] font-semibold text-red-500 mb-1.5">
              Montant reçu insuffisant : il manque {formatCurrency(totals.total - tenderedNumber)}
            </p>
          )}
          <button
            onClick={handleCheckout}
            disabled={cart.length === 0 || isProcessing || !cashReady}
            className="w-full bg-gradient-to-r from-brand to-[#454b52] text-white font-semibold text-sm md:text-base py-3.5 md:py-4 rounded-2xl flex items-center justify-center gap-2.5 disabled:from-gray-200 disabled:to-gray-200 disabled:text-gray-400 shadow-xl shadow-black/40 transition-all active:scale-[0.98] hover:shadow-2xl hover:shadow-black/60"
          >
            {isProcessing ? (
              <Loader color="text-white" size="sm" />
            ) : (
              <CreditCard size={18} />
            )}
            {isProcessing ? 'Envoi...' : cart.length === 0 ? `${cartWord} vide` : 'Encaisser'}
          </button>
          </>
        ) : (
          <div className="p-3 bg-red-50 text-red-500 rounded-xl text-[10px] font-semibold text-center border border-red-100 flex items-center justify-center gap-2">
            <X size={13} /> Permission insuffisante
          </div>
        )}
      </div>
    </>
  );

  return (
    <div className="flex flex-grow overflow-hidden h-full relative bg-gray-50/30">
      {/* ─── LEFT: Product Grid ─── */}
      <div className={`flex-grow flex flex-col overflow-hidden ${showCartSheet ? 'hidden md:flex' : 'flex'}`}>
        {/* POS Header */}
        <div className="px-3 md:px-5 py-2.5 md:py-3 bg-white border-b border-gray-100 flex items-center gap-3">
          <div className="flex items-center gap-2 flex-shrink-0">
            <div className="bg-gradient-to-br from-brand to-[#454b52] p-1.5 md:p-2 rounded-xl text-white shadow-md shadow-black/30">
              <Sparkles size={16} className="md:w-[18px] md:h-[18px]" />
            </div>
            <div className="hidden sm:block">
              <h1 className="text-sm md:text-base font-semibold text-gray-900 leading-none">{storeSettings?.name || 'Point de Vente'}</h1>
              <span className="text-[10px] font-semibold text-gray-400 uppercase tracking-widest">{liveTime} • POS</span>
            </div>
          </div>

          {/* Search */}
          <div className="flex-grow relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-300" />
            <input
              ref={searchRef}
              type="text"
              value={searchTerm}
              placeholder="Rechercher ou scanner un code-barres..."
              onChange={(e) => setSearchTerm(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleBarcodeScan();
                }
              }}
              className="w-full pl-9 pr-4 py-2 md:py-2.5 bg-gray-50 border border-gray-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand/30 text-xs md:text-sm font-normal transition-all"
            />
            {searchTerm && (
              <button onClick={() => setSearchTerm('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-300 hover:text-gray-500">
                <X size={14} />
              </button>
            )}
          </div>

          {/* Mode gros toggle */}
          <button
            onClick={() => setBulkMode(v => !v)}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl font-semibold text-[10px] transition-all border flex-shrink-0 active:scale-95
              ${bulkMode
                ? 'bg-brand border-brand text-white shadow-md shadow-black/10'
                : 'bg-gray-50 border-gray-100 text-gray-500 hover:text-brand hover:border-[#e5e5e5]'
              }`}
            title="Ajouter directement la quantité du palier de gros (dès) en un tap"
          >
            <BadgePercent size={14} />
            Gros
          </button>

          {/* Product count badge */}
          <div className="hidden md:flex items-center gap-1.5 bg-gray-50 rounded-xl px-3 py-2 border border-gray-100 flex-shrink-0">
            <Package size={14} className="text-gray-400" />
            <span className="text-xs font-semibold text-gray-600">{filteredProducts.length}</span>
          </div>
        </div>

        {/* Categories */}
        <div className="px-3 md:px-5 py-2 md:py-2.5 bg-white border-b border-gray-50">
          <div
            ref={categoriesRef}
            className="flex flex-row flex-nowrap items-center gap-1.5 md:gap-2 overflow-x-auto no-scrollbar scroll-smooth"
          >
            {categories.map(cat => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`flex-shrink-0 px-3 md:px-4 py-1.5 md:py-2 rounded-xl font-semibold text-[10px] md:text-[10px] uppercase tracking-wider transition-all border active:scale-95 whitespace-nowrap
                  ${selectedCategory === cat
                    ? 'bg-brand border-brand text-white shadow-md shadow-black/10'
                    : 'bg-gray-50 border-gray-100 text-gray-500 hover:bg-gray-100 hover:text-gray-700'
                  }`}
              >
                {cat === 'all' ? 'Tout' : cat}
              </button>
            ))}
          </div>
        </div>

        {/* Product Grid */}
        <div className="flex-grow overflow-y-auto px-3 md:px-5 py-3 md:py-4 pb-28 md:pb-4 custom-scrollbar">
          {bulkMode && (
            <div className="mb-2.5 flex items-center gap-2 bg-[#f5f5f5] border border-[#e5e5e5] rounded-xl px-3 py-2">
              <BadgePercent size={14} className="text-brand flex-shrink-0" />
              <p className="text-[10px] font-semibold text-[#7a3c14] leading-snug">
                Mode gros actif : un tap ajoute la quantité du palier « Dès N », ou ouvre le choix des paliers si le produit en a plusieurs.
              </p>
            </div>
          )}
          {filteredProducts.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <div className="bg-gray-100 w-16 h-16 rounded-2xl flex items-center justify-center mb-4 text-gray-300">
                <Search size={28} />
              </div>
              <p className="text-sm font-semibold text-gray-400">Aucun produit trouvé</p>
              <p className="text-[10px] text-gray-300 mt-1">Essayez un autre terme de recherche</p>
            </div>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 gap-2 md:gap-3">
              {filteredProducts.map(product => (
                <POSProductCard key={product.id} product={product} stock={stockOf(product)} stockless={isDigitalProduct(product)} onAdd={addToCart} onAddBulk={addToCartBulk} onOpenBulkPicker={openBulkPicker} notify={localNotify} bulkMode={bulkMode} />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ─── RIGHT: Cart Sidebar (Desktop) ─── */}
      <div className="hidden md:flex w-[360px] lg:w-[400px] xl:w-[420px] flex-shrink-0 flex-col h-full bg-white border-l border-gray-100 shadow-[-4px_0_20px_rgba(0,0,0,0.02)]">
        {renderCartContent()}
      </div>

      {/* ─── MOBILE: Bottom Cart Bar ─── */}
      {cart.length > 0 && !showCartSheet && (
        <button
          onClick={() => setShowCartSheet(true)}
          className="md:hidden fixed bottom-[68px] left-3 right-3 z-40 bg-gradient-to-r from-brand to-[#454b52] text-white px-4 py-3 rounded-2xl shadow-brand/40 flex items-center justify-between active:scale-[0.98] transition-transform"
        >
          <div className="flex items-center gap-2.5">
            <div className="relative">
              <ShoppingBasket size={18} />
              <span className="absolute -top-1.5 -right-2 bg-white text-brand text-[10px] font-semibold w-4 h-4 rounded-full flex items-center justify-center shadow-sm">
                {totalItems}
              </span>
            </div>
            <span className="font-semibold text-sm">{formatCurrency(totals.total)}</span>
          </div>
          <div className="flex items-center gap-1.5 text-sm font-semibold">
            Voir le panier <ArrowRight size={16} />
          </div>
        </button>
      )}

      {/* ─── MOBILE: Cart Bottom Sheet ─── */}
      {showCartSheet && (
        <div className="md:hidden fixed inset-0 z-[60] flex flex-col">
          {/* Backdrop */}
          <div
            className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
            onClick={() => setShowCartSheet(false)}
          />
          {/* Sheet */}
          <div className="relative mt-auto bg-white rounded-t-3xl shadow-2xl flex flex-col max-h-[92vh] animate-slide-up">
            {/* Drag handle */}
            <div className="flex justify-center py-2">
              <div className="w-10 h-1 bg-gray-200 rounded-full" />
            </div>
            {renderCartContent()}
          </div>
        </div>
      )}

      {/* ─── SUCCESS MODAL ─── */}
      {showCheckoutModal && (
        <div className="fixed inset-0 z-[100] flex items-end md:items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="bg-white w-full md:max-w-md md:rounded-3xl rounded-t-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] animate-slide-up md:animate-in md:zoom-in-95 md:duration-300">
            {/* Header */}
            <div className="p-6 md:p-8 text-center bg-gradient-to-b from-green-50 to-white">
              <div className="md:hidden w-10 h-1 bg-gray-200 rounded-full mx-auto mb-4" />
              <div className="w-16 h-16 bg-green-100 text-green-600 rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-lg shadow-green-100/50" style={{ animation: 'bounceIn 0.5s cubic-bezier(0.36, 0.07, 0.19, 0.97)' }}>
                <CheckCircle2 size={36} />
              </div>
              <h2 className="text-xl md:text-2xl font-semibold text-gray-900">Vente enregistrée !</h2>
              <p className="text-xs text-gray-400 font-semibold mt-1 uppercase tracking-wider">#{currentOrderId.slice(-8).toUpperCase()}</p>
            </div>

            {/* Summary card */}
            <div className="px-6 pb-4">
              <div className="bg-gray-50 rounded-2xl p-4 space-y-2.5 border border-gray-100">
                <div className="flex justify-between text-xs">
                  <span className="text-gray-500 font-normal">{totalItems} article{totalItems > 1 ? 's' : ''}</span>
                  <span className="font-semibold text-gray-700">{formatCurrency(totals.baseSubtotal)}</span>
                </div>
                {promoApplied && (
                  <div className="flex justify-between text-xs text-green-600 font-semibold">
                    <span>Remise ({promoApplied.code})</span>
                    <span>−{formatCurrency(totals.discountAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between items-baseline pt-2 border-t border-gray-200">
                  <span className="text-sm font-semibold text-gray-900">Total payé</span>
                  <span className="text-xl font-semibold text-brand">{formatCurrency(totals.total)}</span>
                </div>
                {paymentMethod === PaymentMethod.CASH && tenderedNumber > 0 && (
                  <>
                    <div className="flex justify-between text-xs">
                      <span className="text-gray-500 font-normal">Montant reçu</span>
                      <span className="font-semibold text-gray-700 tabular-nums">{formatCurrency(tenderedNumber)}</span>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-gray-500 font-normal">Monnaie rendue</span>
                      <span className="font-semibold text-green-600 tabular-nums">{formatCurrency(tenderedNumber - totals.total)}</span>
                    </div>
                  </>
                )}
                <div className="flex items-center gap-3 pt-2 border-t border-gray-200 text-[10px] text-gray-400 font-semibold uppercase tracking-wider">
                  <span className="flex items-center gap-1">
                    {paymentMethod === PaymentMethod.CASH ? <Banknote size={12} /> : <Smartphone size={12} />}
                    {paymentMethod === PaymentMethod.CASH ? 'Espèces' : 'Mobile Money'}
                  </span>
                  <span>•</span>
                  <span className="flex items-center gap-1">
                    {orderType === 'IN_STORE' ? <Store size={12} /> : <Clock size={12} />}
                    {orderType === 'IN_STORE' ? 'En magasin' : 'À récupérer'}
                  </span>
                  {selectedCustomer && (
                    <>
                      <span>•</span>
                      <span className="flex items-center gap-1"><User size={12} /> {selectedCustomer.name}</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Actions */}
            <div className="p-5 pt-2 flex flex-col gap-2.5">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handlePrint}
                  className="flex items-center justify-center gap-2 py-2.5 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 hover:bg-gray-50 active:scale-[0.98] transition-all shadow-sm"
                >
                  <Printer size={16} className="text-brand" /> Imprimer
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPDF}
                  disabled={isDownloadingPdf}
                  className="flex items-center justify-center gap-2 py-2.5 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 hover:bg-gray-50 active:scale-[0.98] transition-all shadow-sm disabled:opacity-50"
                >
                  {isDownloadingPdf ? (
                    <Loader size="sm" color="text-brand" />
                  ) : (
                    <>
                      <Download size={16} className="text-brand" /> PDF
                    </>
                  )}
                </button>
              </div>
              <button
                type="button"
                onClick={closeCheckout}
                className="w-full py-3.5 bg-gradient-to-r from-brand to-[#454b52] text-white font-semibold text-sm rounded-2xl active:scale-[0.98] transition-transform shadow-lg shadow-black/30"
              >
                Nouvelle Vente
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sélecteur de paliers de gros (mode Gros, produits multi-paliers) */}
      {bulkPickerProduct && (() => {
        const p = bulkPickerProduct;
        const tiers = getNormalizedWholesaleTiers(p);
        // Un produit à variantes passe d'abord par le choix de variante :
        // la quantité de gros s'applique ensuite sur la variante retenue.
        const hasVariants = Array.isArray(p.variants) && p.variants.length > 0;
        const inCart = (variantId?: string | null) => cart
          .filter((i) => i.product.id === p.id && (i.variantId ?? null) === (variantId ?? null))
          .reduce((s, i) => s + i.quantity, 0);
        const room = (variantId?: string | null) => {
          if (isDigitalProduct(p)) return Number.MAX_SAFE_INTEGER;
          const stock = hasVariants
            ? (p.variants?.find((v) => v.id === variantId)?.stock ?? 0)
            : stockOf(p);
          if (stock <= 0) return 0;
          return Math.max(0, stock - inCart(variantId));
        };
        const bulkQty = tiers.length > 0 ? tiers[0].minQty : 1;
        return (
          <div className="fixed inset-0 z-[9000] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm" onClick={() => setBulkPickerProduct(null)}>
            <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
              <div className="p-3.5 border-b border-gray-100 flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl overflow-hidden bg-gray-50 flex-shrink-0">
                  <ProductImage
                    src={p.image}
                    alt={p.name}
                    containerClassName="w-full h-full"
                    objectFit="cover"
                    showZoomEffect={false}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-semibold text-gray-800 truncate">{p.name}</h3>
                  <p className="text-[10px] text-gray-400 font-medium">Prix unitaire : {formatCurrency(p.price)}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setBulkPickerProduct(null)}
                  className="p-1.5 -m-1 rounded-full hover:bg-gray-100 text-gray-400"
                  aria-label="Fermer"
                >
                  <X size={16} />
                </button>
              </div>
              <div className="p-3.5">
                {hasVariants ? (
                  <>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 mb-2.5">
                      Choisir la variante · {bulkQty} u
                    </p>
                    <div className="flex flex-col gap-1.5">
                      {(p.variants || []).map((v) => {
                        const canAdd = room(v.id) >= bulkQty;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            disabled={!canAdd}
                            onClick={() => {
                              addToCartQty(p, bulkQty, { id: v.id, name: v.name, sku: v.sku, price: Number(v.price) || 0 });
                              setBulkPickerProduct(null);
                            }}
                            className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-left transition-all active:scale-[0.98]
                              ${canAdd
                                ? 'bg-[#f5f5f5]/60 border-[#e5e5e5] hover:border-brand hover:shadow-sm'
                                : 'bg-gray-50 border-gray-100 opacity-60 cursor-not-allowed'
                              }`}
                          >
                            <div className="min-w-0">
                              <p className="text-[11px] font-semibold text-gray-800 truncate">{v.name}</p>
                              {v.sku && <p className="text-[10px] text-gray-400 font-medium">SKU {v.sku}</p>}
                            </div>
                            <div className="text-right flex-shrink-0">
                              <p className="text-[11px] font-semibold text-brand">{formatCurrency(Number(v.price) || 0)}</p>
                              {!canAdd && (
                                <p className="text-[10px] font-semibold text-gray-400 uppercase">Stock insuffisant</p>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 mb-2.5">Choisir la quantité gros</p>
                    <div className="flex flex-col gap-1.5">
                      {tiers.map((tier) => {
                        const available = room(null);
                        const canAdd = available >= tier.minQty;
                        return (
                          <button
                            key={tier.minQty}
                            type="button"
                            disabled={!canAdd}
                            onClick={() => {
                              addToCartQty(p, tier.minQty);
                              setBulkPickerProduct(null);
                            }}
                            className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-left transition-all active:scale-[0.98]
                              ${canAdd
                                ? 'bg-[#f5f5f5]/60 border-[#e5e5e5] hover:border-brand hover:shadow-sm'
                                : 'bg-gray-50 border-gray-100 opacity-60 cursor-not-allowed'
                              }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="bg-brand text-white text-[10px] font-semibold px-2 py-1 rounded-lg flex-shrink-0">Dès {tier.minQty}</span>
                              <div className="min-w-0">
                                <p className="text-[11px] font-semibold text-gray-800">
                                  {formatCurrency(tier.unitPrice)}
                                  <span className="text-[10px] text-gray-400 font-semibold ml-1">/u (total {formatCurrency(tier.packagePrice)})</span>
                                </p>
                                {tier.discountPct > 0 && (
                                  <p className="text-[10px] font-semibold text-green-600">Économie {formatCurrency(tier.savings)} (-{tier.discountPct}%)</p>
                                )}
                              </div>
                            </div>
                            {!canAdd && (
                              <span className="text-[10px] font-semibold text-gray-400 uppercase">
                                {available === 0 ? 'Rupture' : 'Stock insuffisant'}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setBulkPickerProduct(null)}
                  className="mt-3 w-full py-2 rounded-xl border border-gray-200 text-[11px] font-semibold text-gray-500 hover:bg-gray-50 active:scale-[0.98] transition-all"
                >
                  Annuler
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Sélecteur de variante (produits à matrice) */}
      {variantPickerProduct && (() => {
        const p = variantPickerProduct;
        const list = Array.isArray(p.variants) ? p.variants : [];
        const selected = list.find((v) => v.id === variantPickerVariantId) || null;
        return (
          <div className="fixed inset-0 z-[9000] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm" onClick={() => setVariantPickerProduct(null)}>
            <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
              <div className="p-3.5 border-b border-gray-100 flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl overflow-hidden bg-gray-50 flex-shrink-0">
                  <ProductImage
                    src={selected?.image || p.image}
                    alt={p.name}
                    containerClassName="w-full h-full"
                    objectFit="cover"
                    showZoomEffect={false}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-semibold text-gray-800 truncate">{p.name}</h3>
                  <p className="text-[10px] text-gray-400 font-medium">
                    Prix unitaire : {formatCurrency(selected ? Number(selected.price) || 0 : p.price)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setVariantPickerProduct(null)}
                  className="p-1.5 -m-1 rounded-full hover:bg-gray-100 text-gray-400"
                  aria-label="Fermer"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="p-3.5 max-h-[55vh] overflow-y-auto">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 mb-2.5">Choisir la variante</p>
                <div className="flex flex-col gap-1.5">
                  {list.map((v) => {
                    const vStock = Math.max(0, Number(v.stock) || 0);
                    const out = vStock === 0;
                    const isSelected = selected?.id === v.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        disabled={out}
                        onClick={() => setVariantPickerVariantId(v.id)}
                        className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-left transition-all active:scale-[0.98]
                          ${out
                            ? 'bg-gray-50 border-gray-100 opacity-60 cursor-not-allowed'
                            : isSelected
                              ? 'bg-[#f5f5f5] border-brand shadow-sm'
                              : 'bg-white border-gray-200 hover:border-brand hover:shadow-sm'
                          }`}
                      >
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold text-gray-800 truncate">{v.name}</p>
                          {v.sku && <p className="text-[10px] text-gray-400 font-medium">SKU {v.sku}</p>}
                        </div>
                        <div className="text-right flex-shrink-0">
                          <p className="text-[11px] font-semibold text-brand">{formatCurrency(Number(v.price) || 0)}</p>
                          <p className={`text-[10px] font-semibold uppercase ${out ? 'text-red-500' : vStock <= 5 ? 'text-amber-600' : 'text-gray-400'}`}>
                            {out ? 'Rupture' : `${vStock} en stock`}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  disabled={!selected || (Number(selected.stock) || 0) === 0}
                  onClick={() => selected && confirmVariantAdd(p, selected.id)}
                  className={`mt-3 w-full py-2.5 rounded-xl text-[12px] font-semibold transition-all active:scale-[0.98]
                    ${selected && (Number(selected.stock) || 0) > 0
                      ? 'bg-brand text-white shadow-md shadow-black/10 hover:bg-brand-hover'
                      : 'bg-gray-100 text-gray-400 cursor-not-allowed'
                    }`}
                >
                  {selected ? `Ajouter — ${formatCurrency(Number(selected.price) || 0)}` : 'Choisissez une variante'}
                </button>
                <button
                  type="button"
                  onClick={() => setVariantPickerProduct(null)}
                  className="mt-1.5 w-full py-2 rounded-xl border border-gray-200 text-[11px] font-semibold text-gray-500 hover:bg-gray-50 active:scale-[0.98] transition-all"
                >
                  Annuler
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Toasts POS (stock insuffisant, etc.) */}
      {posToasts.length > 0 && (
        <div className="fixed top-16 md:top-24 right-3 md:right-8 z-[9999] flex flex-col gap-3 pointer-events-none items-end max-w-[90vw]">
          {posToasts.map((t) => (
            <Toast key={t.id} notification={t} onRemove={(id) => setPosToasts((prev) => prev.filter((n) => n.id !== id))} />
          ))}
        </div>
      )}
    </div>
  );
};

export default POSView;
