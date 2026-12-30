'use client';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { ShoppingBag, Search, ChevronRight, Clock, CheckCircle2, CreditCard, ArrowLeft, X, AlertCircle, Loader2, Trash2, Calendar, Download, FileDown, Link2, Mail, RefreshCw, Ban, RotateCcw, FileText, Truck, MapPin } from 'lucide-react';
import { Order, CartItem, StaffPermissions, StaffRole } from '@/types';
import { formatCurrency, formatPaymentMethod } from '@/utils';
import { getEffectiveWholesaleUnitPrice } from '@/utils/wholesale';
import { updateOrderStatusAction, deleteOrderAction, bulkUpdateOrderStatusAction, bulkDeleteOrdersAction, getOrdersAction, setOrderDeliveryStatusAction, assignOrderCourierAction } from '@/app/actions/orders';
import { DELIVERY_STATUS_LABELS, formatEtaRange, type DeliveryStatus } from '@/constants/delivery';
import { exportOrdersCsvAction, exportDigitalAccessCsvAction } from '@/app/actions/export';
import { SELLER_STEPS, verticalFromStore } from '@/lib/vertical-copy';
import { resendDigitalAccessAction, setDigitalAccessRevokedAction, rotateDigitalTokenAction, extendDigitalAccessAction } from '@/app/actions/digital';
import { downloadCsv } from '@/utils/csv-download';
import { useRouter } from '@/components/RouterPolyfill';
import { Plus } from 'lucide-react';
import ConfirmationModal from '@/components/ConfirmationModal';
import { digitalDownloadPath } from '@/lib/digital-link';
import { DIGITAL_DEADLINE_REACHED, DIGITAL_KINDS, digitalSellerCopy, displayedOpens, type DigitalKind } from '@/lib/digital-cta';

interface OrdersViewProps {
    orders: Order[];
    currentStoreId?: string;
    permissions?: StaffPermissions;
    userRole?: StaffRole;
    store?: {
        id: string;
        name?: string | null;
        /** `shopping` | `food` | `digital` — décide des libellés d'étapes. */
        business_type?: string | null;
        businessType?: string | null;
        settings?: { [key: string]: unknown } | null;
    } | null;
}

/** Libellés des moyens d'encaissement propres à une boutique. */
const PAYMENT_PROVIDER_LABELS: Record<string, string> = {
    cod: 'Paiement à la livraison',
    kkiapay: 'Kkiapay',
    fedapay: 'FedaPay',
    feexpay: 'FeexPay',
    saspay: 'SasPay',
    ussd: 'USSD',
};

/**
 * Pastille « encaissement » d'une commande en ligne. Rien n'est affiché pour
 * les ventes en magasin (aucun moyen de paiement boutique associé).
 */
const PaymentStatusBadge: React.FC<{ status?: string | null; provider?: string | null }> = ({ status, provider }) => {
    if (!provider) return null;
    const s = String(status || 'PENDING').toUpperCase();
    const offline = provider === 'cod' || provider === 'ussd';
    let cls = 'bg-amber-50 text-amber-700 border-amber-200';
    let label = 'En attente';
    if (s === 'PAID') {
        cls = 'bg-green-50 text-green-700 border-green-200';
        label = 'Payée';
    } else if (s === 'FAILED') {
        cls = 'bg-red-50 text-red-600 border-red-200';
        label = 'Échec paiement';
    } else if (offline) {
        cls = 'bg-blue-50 text-blue-700 border-blue-200';
        label = 'À encaisser';
    }
    return (
        <span className={`inline-flex min-h-6 w-fit max-w-full items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold leading-tight ${cls}`}>
            {label}
        </span>
    );
};

/**
 * Les libellés de nature viennent de `DIGITAL_KINDS` : une table locale
 * finissait par diverger (elle gardait « Session » et « Communauté », deux
 * natures fusionnées dans « Accès »).
 */
const normalizeKind = (kind?: string | null): DigitalKind => {
const value = String(kind || 'file');
if (value === 'community' || value === 'event' || value === 'session') return 'access';
return (value in DIGITAL_KINDS ? value : 'file') as DigitalKind;
};

const digitalKindLabel = (kind?: string | null) => DIGITAL_KINDS[normalizeKind(kind)].label;

/** Une nature de fichier : ce qui se télécharge réellement. */
const isFileKind = (kind: DigitalKind) => kind === 'file' || kind === 'preorder';

/** Une nature à durée d'accès (le jeton s'ouvre, la date de fin compte). */
const isTimedKind = (kind: DigitalKind) => kind === 'access' || kind === 'rental';

/** Date lisible d'une échéance, d'un créneau ou d'un dernier accès. */
const formatDigitalMoment = (value?: string | Date | null, withTime = false): string | null => {
    if (!value) return null;
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    const options: Intl.DateTimeFormatOptions = withTime
        ? { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }
        : { day: '2-digit', month: 'short', year: 'numeric' };
    return date.toLocaleString('fr-FR', options);
};

/**
 * État de livraison d'un fichier, du point de vue du vendeur.
 *
 * « Jamais téléchargé » est le seul état qui demande une action : l'acheteur a
 * payé, le lien existe, mais il ne l'a pas ouvert (e-mail en spam, adresse
 * fautive). C'est exactement ce que la relance doit cibler.
 */
type DigitalAccessState = 'paid' | 'pending' | 'revoked' | 'expired' | 'downloaded' | 'not-downloaded'

const digitalState = (
    access: {
        kind?: string | null;
        downloadCount?: number;
        openCount?: number | null;
        revokedAt?: string | null;
        expiresAt?: string | null;
        accessUntil?: string | null;
        bookingStartsAt?: string | null;
    },
    paymentStatus?: string | null,
): DigitalAccessState => {
    if (access.revokedAt) return 'revoked';
    if (String(paymentStatus || '').toUpperCase() !== 'PAID') return 'pending';
    const now = Date.now();
    const kind = normalizeKind(access.kind);
    // Le créneau d'un rendez-vous est sa vraie échéance : passé, il n'y a plus
    // rien à ouvrir même si le jeton reste valable.
    if (kind === 'booking' && access.bookingStartsAt && new Date(access.bookingStartsAt).getTime() < now) return 'expired';
    if (isTimedKind(kind)) {
        if (access.accessUntil && new Date(access.accessUntil).getTime() < now) return 'expired';
    } else if (access.expiresAt && new Date(access.expiresAt).getTime() < now) {
        return 'expired';
    }
    /*
     * « Récupéré » ne veut pas dire la même chose selon la nature : un fichier
     * est récupéré quand il est retiré (le quota le prouve), un accès quand son
     * lien est ouvert — il n'a aucun octet à transférer, il ne pouvait donc
     * jamais sortir de « jamais ouvert » malgré ses visites.
     */
    const recovered = isFileKind(kind)
        ? Number(access.downloadCount) > 0
        : Number(access.openCount) > 0 || Number(access.downloadCount) > 0;
    return recovered ? 'downloaded' : 'not-downloaded';
};

const DIGITAL_STATE_STYLE: Record<DigitalAccessState, { cls: string }> = {
    paid: { cls: 'bg-green-50 text-green-700 border-green-200' },
    pending: { cls: 'bg-amber-50 text-amber-700 border-amber-200' },
    revoked: { cls: 'bg-red-50 text-red-600 border-red-200' },
    expired: { cls: 'bg-stone-100 text-stone-600 border-stone-200' },
    downloaded: { cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
    'not-downloaded': { cls: 'bg-[#f5f5f5] text-[#2e3236] border-[#e5e5e5]' },
};

/**
 * Même état, mot différent selon la nature : on ne « télécharge » pas un
 * rendez-vous, et une clé de licence se « consulte ».
 */
const digitalStateLabel = (state: DigitalAccessState, kind: DigitalKind): string => {
    switch (state) {
        case 'paid':
            return 'Payé';
        case 'pending':
            return 'En attente';
        case 'revoked':
            return 'Révoqué';
        case 'expired':
            /* Le même mot que dans la bibliothèque de l'acheteur. */
            return DIGITAL_DEADLINE_REACHED[kind];
        case 'downloaded':
            if (isFileKind(kind)) return 'Téléchargé';
            return kind === 'license' ? 'Clé consultée' : 'Ouvert';
        default:
            if (isFileKind(kind)) return 'Jamais ouvert';
            return kind === 'booking' ? 'Pas encore venu' : 'Pas encore ouvert';
    }
};

const DigitalStateBadge: React.FC<{ state: DigitalAccessState; kind?: string | null }> = ({ state, kind }) => {
    const style = DIGITAL_STATE_STYLE[state];
    return (
        <span className={`inline-flex min-h-6 w-fit max-w-full items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold leading-tight ${style.cls}`}>
            {digitalStateLabel(state, normalizeKind(kind))}
        </span>
    );
};

const OrdersView: React.FC<OrdersViewProps> = ({ 
    orders: initialOrders, 
    currentStoreId,
    store,
}) => {
    const router = useRouter();
    /*
     * Les étapes d'une commande ne s'appellent pas pareil selon le métier :
     * on n'« emballe » pas un plat, et un fichier n'a rien à préparer. Les
     * libellés viennent d'un seul endroit (`SELLER_STEPS`).
     */
    const vertical = verticalFromStore({
        business_type: store?.business_type ?? store?.businessType ?? null,
    });
    const steps = SELLER_STEPS[vertical];
    const [searchTerm, setSearchTerm] = useState('');
    const [localOrders, setLocalOrders] = useState<Order[]>(initialOrders || []);
    const [offset, setOffset] = useState(initialOrders?.length || 0);
    const [hasMore, setHasMore] = useState((initialOrders?.length || 0) === 10);
    const [isLoadingMore, setIsLoadingMore] = useState(false);
    
    const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
    const [selectedOrderItems, setSelectedOrderItems] = useState<CartItem[]>([]);
    const [loadingOrderItems, setLoadingOrderItems] = useState(false);
    const [filterStatus, setFilterStatus] = useState<'ALL' | 'COMPLETED' | 'PENDING' | 'READY'>('ALL');
    const [updatingDeliveryId, setUpdatingDeliveryId] = useState<string | null>(null);
    /*
     * Brouillon du livreur pour la commande ouverte. Il est réalimenté quand on
     * change de commande (ou après enregistrement), jamais à chaque frappe :
     * sinon le curseur sauterait en plein milieu du nom.
     */
    const [courierDraft, setCourierDraft] = useState({ name: '', phone: '' });
    const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
    const [isExportingCsv, setIsExportingCsv] = useState(false);
    const [isExportingAccess, setIsExportingAccess] = useState(false);
    // Filtre « uniquement les fichiers » : sur une boutique numérique, c'est la
    // vue de travail par défaut du vendeur.
    const [onlyDigital, setOnlyDigital] = useState(false);
    /**
     * Retouches locales après une action (renvoi, révocation, nouveau lien) :
     * la liste vient du serveur, on n'attend pas un `router.refresh()` pour
     * voir l'effet du bouton qu'on vient de cliquer.
     */
    const [accessPatches, setAccessPatches] = useState<Record<string, { revokedAt?: string | null; expiresAt?: string | null; accessUntil?: string | null; token?: string; downloadCount?: number }>>({});
    const [busyAccessId, setBusyAccessId] = useState<string | null>(null);

const accessOf = (order: Order) => (order.digitalAccess || []).map(entry => ({
        ...entry,
        ...(accessPatches[entry.id] || {}),
    }));

    // Verticale bloquante de la boutique courante : une boutique « shop »
    // ne doit pas proposer le filtre « Resto » (et inversement).
    const storeVertical = store?.business_type === 'food'
        ? 'food' as const
        : store?.business_type === 'shopping'
            ? 'shopping' as const
            : null;
    const [selectedVertical, setSelectedVertical] = useState<'all' | 'shopping' | 'food' | 'digital'>('all');
    const [isSearching, setIsSearching] = useState(false);
    const [toast, setToast] = useState<{ message: string, type: 'success' | 'error' | 'info' | null }>({ message: '', type: null });
    const [isBulkDeleteModalOpen, setIsBulkDeleteModalOpen] = useState(false);
    const [isDeletingBulk, setIsDeletingBulk] = useState(false);
    const [orderToDelete, setOrderToDelete] = useState<Order | null>(null);
    const [isDeletingSingle, setIsDeletingSingle] = useState(false);
    const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
    const [bulkUpdatingStatus, setBulkUpdatingStatus] = useState<string | null>(null);

    const showToast = (message: string, type: 'success' | 'error' | 'info' = 'success') => {
        setToast({ message, type });
        setTimeout(() => setToast({ message: '', type: null }), 3000);
    };

    // Search and filter effect
    // La première page est déjà rendue par le serveur : inutile de rejouer la
    // même requête au montage. On ne refetch qu'au changement de filtre/recherche.
    const skipInitialFetchRef = useRef(true);
    useEffect(() => {
        if (skipInitialFetchRef.current) {
            skipInitialFetchRef.current = false;
            if (!searchTerm && filterStatus === 'ALL') {
                return;
            }
        }
        const delayDebounceFn = setTimeout(async () => {
            if (currentStoreId) {
                setIsSearching(true);
                try {
                    const res = await getOrdersAction(currentStoreId, 0, 10, searchTerm, filterStatus);
                    if (res.success && res.orders) {
                        setLocalOrders(res.orders as unknown as Order[]);
                        setOffset(res.orders.length);
                        setHasMore(res.hasMore || false);
                        setSelectedOrderIds([]); // Reset selection when filter changes
                    } else if (res.error) {
                        showToast(res.error, 'error');
                    }
                } catch (err) {
                    console.error('Error searching orders:', err);
                    showToast("Erreur lors de la recherche", 'error');
                } finally {
                    setIsSearching(false);
                }
            }
        }, 500);

        return () => clearTimeout(delayDebounceFn);
    }, [searchTerm, filterStatus, currentStoreId]);

    // Sync with server-side refresh
    useEffect(() => {
        const timer = setTimeout(() => {
            setLocalOrders(initialOrders);
            setOffset(initialOrders.length);
            setHasMore((initialOrders.length || 0) >= 10);
        }, 0);
        return () => clearTimeout(timer);
    }, [initialOrders]);

    const handleLoadMore = async () => {
        if (isLoadingMore || !hasMore || !currentStoreId) return;
        setIsLoadingMore(true);
        try {
            const res = await getOrdersAction(currentStoreId, offset, 10, searchTerm, filterStatus);
            if (res.success && res.orders) {
                setLocalOrders(prev => [...prev, ...(res.orders as unknown as Order[])]);
                setOffset(prev => prev + (res.orders?.length || 0));
                setHasMore(res.hasMore || false);
            } else if (res.error) {
                showToast(res.error, 'error');
            }
        } catch (err) {
            console.error('Error loading more orders:', err);
            showToast("Erreur lors du chargement", 'error');
        } finally {
            setIsLoadingMore(false);
        }
    };

    /*
     * Lien profond `?order=<id>` : le tableau de bord pointe vers la commande
     * exacte (« paiement en attente », « aucun lien ») plutôt que vers une
     * liste où il faut la retrouver à la main. Le paramètre est lu au montage
     * (et non par `useSearchParams`) pour ne pas imposer une frontière Suspense
     * à cette page déjà rendue côté serveur.
     */
    useEffect(() => {
        if (typeof window === 'undefined') return;
        const wanted = new URLSearchParams(window.location.search).get('order');
        if (!wanted) return;
        const key = wanted.trim().toUpperCase();
        const match = localOrders.find(order =>
            order.id === wanted || order.id.slice(-6).toUpperCase() === key,
        );
        if (match) setSelectedOrder(match);
    }, [localOrders]);

    useEffect(() => {
        if (!selectedOrder) {
            setSelectedOrderItems([]);
            return;
        }
        // Les lignes sont déjà jointes à la commande par le rendu serveur :
        // plus de requête Supabase (polyfill) à chaque ouverture du détail.
        setSelectedOrderItems((selectedOrder.items || []) as unknown as CartItem[]);
        setLoadingOrderItems(false);
        // Le livreur enregistré sur cette commande pré-remplit le formulaire.
        setCourierDraft({
            name: selectedOrder.deliveryCourierName || '',
            phone: selectedOrder.deliveryCourierPhone || '',
        });
    }, [selectedOrder]);

    /** Export CSV des 500 dernières ventes (côté serveur). */
    const handleExportOrdersCsv = async () => {
        if (!currentStoreId || isExportingCsv) return;
        setIsExportingCsv(true);
        try {
            const result = await exportOrdersCsvAction(currentStoreId);
            if (!result.success) {
                setToast({ message: result.error || 'Export impossible pour le moment.', type: 'error' });
                return;
            }
            downloadCsv(result.csv, result.filename);
            setToast({ message: `${result.count} commande${result.count > 1 ? 's' : ''} exportée${result.count > 1 ? 's' : ''} (CSV).`, type: 'success' });
        } finally {
            setIsExportingCsv(false);
        }
    };

    /** Export CSV des accès numériques (qui a acheté quel fichier, téléchargé ou non). */
    const handleExportAccessCsv = async () => {
        if (!currentStoreId || isExportingAccess) return;
        setIsExportingAccess(true);
        try {
            const result = await exportDigitalAccessCsvAction(currentStoreId);
            if (!result.success) {
                setToast({ message: result.error || 'Export impossible pour le moment.', type: 'error' });
                return;
            }
            downloadCsv(result.csv, result.filename);
            setToast({ message: `${result.count} accès exporté${result.count > 1 ? 's' : ''} (CSV).`, type: 'success' });
        } finally {
            setIsExportingAccess(false);
        }
    };

    const downloadUrlFor = (token: string) =>
        `${typeof window !== 'undefined' ? window.location.origin : ''}${digitalDownloadPath(token)}`;

    /** Copie le lien d'accès (le même jeton pour les six natures). */
    const handleCopyLink = async (token: string) => {
        const url = downloadUrlFor(token);
        try {
            await navigator.clipboard.writeText(url);
            showToast('Lien copié.', 'success');
        } catch {
            // Navigateur sans presse-papiers (ou contexte non sécurisé) :
            // on affiche le lien pour qu'il puisse être sélectionné.
            setToast({ message: url, type: 'info' });
        }
    };

    const patchAccess = (id: string, patch: { revokedAt?: string | null; expiresAt?: string | null; accessUntil?: string | null; token?: string; downloadCount?: number }) =>
        setAccessPatches(prev => ({ ...prev, [id]: { ...(prev[id] || {}), ...patch } }));

    /** Renvoie l'e-mail d'accès à l'acheteur, avec le mot de la nature. */
    const handleResendAccess = async (accessId: string) => {
        if (busyAccessId) return;
        setBusyAccessId(accessId);
        try {
            const result = await resendDigitalAccessAction(accessId);
            if (!result.success) {
                showToast(result.error, 'error');
                return;
            }
            showToast(result.message || 'Envoi relancé.', 'success');
        } finally {
            setBusyAccessId(null);
        }
    };

    /** Coupe ou rétablit l'accès, sans toucher à la vente. */
    const handleToggleRevoked = async (accessId: string, revoked: boolean) => {
        if (busyAccessId) return;
        setBusyAccessId(accessId);
        try {
            const result = await setDigitalAccessRevokedAction(accessId, revoked);
            if (!result.success) {
                showToast(result.error, 'error');
                return;
            }
            patchAccess(accessId, { revokedAt: revoked ? new Date().toISOString() : null });
            showToast(result.message || 'Accès mis à jour.', 'success');
        } finally {
            setBusyAccessId(null);
        }
    };

    /** Nouveau jeton : l'ancien lien cesse immédiatement de fonctionner. */
    const handleRotateToken = async (accessId: string) => {
        if (busyAccessId) return;
        setBusyAccessId(accessId);
        try {
            const result = await rotateDigitalTokenAction(accessId);
            if (!result.success) {
                showToast(result.error, 'error');
                return;
            }
            if (result.token) patchAccess(accessId, { token: result.token, revokedAt: null });
            showToast(result.message || 'Nouveau lien généré.', 'success');
        } finally {
            setBusyAccessId(null);
        }
    };

    /**
     * Repousse l'échéance utile du droit (0 = sans échéance).
     *
     * `target` suit la nature : la durée d'accès d'une offre « Accès » ou d'une
     * location, la fenêtre de retrait d'un fichier ou d'une précommande. On
     * reprend la date renvoyée par le serveur plutôt que de la recalculer ici.
     */
    const handleExtendAccess = async (accessId: string, days: number, target: 'access' | 'file') => {
        if (busyAccessId) return;
        setBusyAccessId(accessId);
        try {
            const result = await extendDigitalAccessAction(accessId, days, target);
            if (!result.success) {
                showToast(result.error, 'error');
                return;
            }
            if (target === 'access') {
                patchAccess(accessId, { accessUntil: result.accessUntil ?? null });
            } else {
                patchAccess(accessId, { expiresAt: result.expiresAt ?? null });
            }
            showToast(result.message || 'Échéance mise à jour.', 'success');
        } finally {
            setBusyAccessId(null);
        }
    };

    const filteredOrders = useMemo(() => {
        return localOrders.filter(order => {
            if (onlyDigital && (order.digitalAccess?.length || 0) === 0) return false;
            if (selectedVertical === 'all') return true;
            
            // Infer vertical from items if not present on order
            const items = order.items || [];
            if (items.length === 0) return true;
            
            // Check the first item's product businessType
            const vertical = items[0]?.product?.businessType || 
                            (items[0]?.product?.mainCategory === 'Restauration & Livraison Rapide' ? 'food' : 'shopping');
                             
            return vertical === selectedVertical;
        });
    }, [localOrders, selectedVertical, onlyDigital]);

    const getStatusColor = (status?: string) => {
        switch (status) {
            case 'COMPLETED': return 'bg-green-500 text-white';
            case 'PENDING': return 'bg-amber-500 text-white';
            case 'READY': return 'bg-blue-500 text-white';
            default: return 'bg-gray-100 text-gray-700';
        }
    };

    /**
     * Libellé court de l'avancement logistique, pour la colonne d'état de la
     * liste : le vendeur voit « En route » sans ouvrir la commande.
     */
    const getDeliveryLabel = (status?: string) => {
        switch (status) {
            case 'PREPARING': return vertical === 'food' ? 'En cuisine' : 'Préparation';
            case 'READY': return 'Prête';
            case 'ASSIGNED': return 'En route';
            case 'PICKED_UP': return 'En route';
            case 'IN_TRANSIT': return 'En route';
            case 'DELIVERED': return 'Livrée';
            case 'FAILED': return 'Échec';
            case 'RETURNED': return 'Retour';
            case 'CANCELLED': return 'Annulée';
            default: return steps.idle;
        }
    };

    const getDeliveryColor = (status?: string) => {
        switch (status) {
            case 'DELIVERED': return 'bg-green-500 text-white';
            case 'IN_TRANSIT':
            case 'PICKED_UP':
            case 'ASSIGNED': return 'bg-blue-500 text-white';
            case 'FAILED': return 'bg-red-500 text-white';
            case 'RETURNED':
            case 'CANCELLED': return 'bg-stone-200 text-stone-700';
            default: return 'bg-amber-500 text-white';
        }
    };

    /** Étape suivante proposée au vendeur (une seule, pour aller vite). */
    const nextDeliveryStep = (status?: string): DeliveryStatus | null => {
        switch (status) {
            case 'PENDING': return 'PREPARING';
            case 'PREPARING': return 'READY';
            case 'READY': return 'IN_TRANSIT';
            case 'ASSIGNED': return 'IN_TRANSIT';
            case 'PICKED_UP': return 'IN_TRANSIT';
            case 'IN_TRANSIT': return 'DELIVERED';
            case 'FAILED': return 'IN_TRANSIT';
            default: return null;
        }
    };

    const handleDeliveryStatus = async (orderId: string, status: DeliveryStatus) => {
        if (updatingDeliveryId) return;
        setUpdatingDeliveryId(orderId);
        try {
            const result = await setOrderDeliveryStatusAction(orderId, status);
            if (result.success) {
                router.refresh();
                showToast(`Livraison : ${DELIVERY_STATUS_LABELS[status]}`, 'success');
                setSelectedOrder(prev =>
                    prev && prev.id === orderId ? { ...prev, deliveryStatus: status } : prev,
                );
            } else {
                showToast(result.error || 'Mise à jour impossible', 'error');
            }
        } catch {
            showToast('Mise à jour impossible', 'error');
        } finally {
            setUpdatingDeliveryId(null);
        }
    };

    const handleAssignCourier = async (orderId: string) => {
        if (updatingDeliveryId) return;
        setUpdatingDeliveryId(orderId);
        try {
            const result = await assignOrderCourierAction(
                orderId,
                courierDraft.name,
                courierDraft.phone,
            );
            if (result.success) {
                router.refresh();
                showToast(
                    courierDraft.name.trim() ? 'Livreur enregistré' : 'Livreur retiré',
                    'success',
                );
                setSelectedOrder(prev =>
                    prev && prev.id === orderId
                        ? {
                            ...prev,
                            deliveryCourierName: courierDraft.name.trim() || null,
                            deliveryCourierPhone: courierDraft.phone.trim() || null,
                        }
                        : prev,
                );
            } else {
                showToast(result.error || 'Enregistrement impossible', 'error');
            }
        } catch {
            showToast('Enregistrement impossible', 'error');
        } finally {
            setUpdatingDeliveryId(null);
        }
    };

    const getStatusLabel = (status?: string) => {
        switch (status) {
            case 'COMPLETED': return 'Livrée';
            case 'PENDING': return 'Commandée';
            case 'READY': return 'En cours';
            default: return 'Payée';
        }
    };

    const renderOrderBadges = (order: Order) => {
        const digital = accessOf(order);
        if (digital.length > 0) {
            // Une commande de fichier : la livraison remplace le statut logistique.
            const worst = digital.some(entry => digitalState(entry, order.paymentStatus) === 'not-downloaded')
                ? 'not-downloaded'
                : digitalState(digital[0], order.paymentStatus);
            const kinds = Array.from(new Set(digital.map(entry => normalizeKind(entry.kind))));
            return (
                <div className="ml-auto grid w-[264px] max-w-full grid-cols-[minmax(0,64fr)_minmax(0,82fr)_minmax(0,106fr)] items-center gap-1.5 text-left">
                    <span className="inline-flex min-h-6 w-fit max-w-full items-center gap-1 truncate rounded-md bg-[#f5f5f5] px-2 py-0.5 text-[11px] font-semibold leading-tight text-[#2e3236]">
                        <FileText size={11} className="shrink-0" />
                        <span className="truncate">{kinds.map(kind => digitalKindLabel(kind)).join(' · ')}</span>
                    </span>
                    <DigitalStateBadge state={worst} kind={digital[0].kind} />
                    <div className="min-w-0"><PaymentStatusBadge status={order.paymentStatus} provider={order.paymentProvider} /></div>
                </div>
            );
        }
        return (
            <div className="ml-auto grid w-[264px] max-w-full grid-cols-[minmax(0,64fr)_minmax(0,82fr)_minmax(0,106fr)] items-center gap-1.5 text-left">
                <span className={`inline-flex min-h-6 w-fit max-w-full items-center rounded-md px-2 py-0.5 text-[11px] font-semibold leading-tight ${order.type === 'PICKUP' ? 'bg-blue-50 text-blue-700' : 'bg-stone-100 text-stone-600'}`}>{order.type === 'PICKUP' ? 'En ligne' : 'Caisse'}</span>
                {order.fulfillment === 'SELLER_DELIVERY' ? (
                    <span className={`inline-flex min-h-6 w-fit max-w-full items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold leading-tight ${getDeliveryColor(order.deliveryStatus)}`}><Truck size={11} />{getDeliveryLabel(order.deliveryStatus)}</span>
                ) : (
                    <span className={`inline-flex min-h-6 w-fit max-w-full items-center rounded-md px-2 py-0.5 text-[11px] font-semibold leading-tight ${getStatusColor(order.status || 'READY')}`}>{getStatusLabel(order.status || 'READY')}</span>
                )}
                <div className="min-w-0"><PaymentStatusBadge status={order.paymentStatus} provider={order.paymentProvider} /></div>
            </div>
        );
    };

    const renderMobileOrderStatus = (order: Order) => {
        const digital = accessOf(order);
        if (digital.length > 0) {
            const worst = digital.some(entry => digitalState(entry, order.paymentStatus) === 'not-downloaded')
                ? 'not-downloaded'
                : digitalState(digital[0], order.paymentStatus);
            const style = DIGITAL_STATE_STYLE[worst];
            const kinds = Array.from(new Set(digital.map(entry => normalizeKind(entry.kind))));
            return <div className="grid w-full max-w-[300px] grid-cols-[minmax(0,64fr)_minmax(0,94fr)_minmax(0,130fr)] items-start gap-1 text-[11px] leading-4">
                <span className="truncate text-[#2e3236]">{kinds.map(kind => digitalKindLabel(kind)).join(' · ')}</span>
                <span className={`font-semibold ${style.cls.split(' ').filter(c => c.startsWith('text-')).join(' ')}`}>{digitalStateLabel(worst, normalizeKind(digital[0].kind))}</span>
                <span className={String(order.paymentStatus || '').toUpperCase() === 'PAID' ? 'text-green-700' : 'text-amber-700'}>{String(order.paymentStatus || '').toUpperCase() === 'PAID' ? 'Payée' : 'En attente'}</span>
            </div>;
        }
        const payment = String(order.paymentStatus || 'PENDING').toUpperCase();
        const offline = order.paymentProvider === 'cod' || order.paymentProvider === 'ussd';
        const paymentLabel = payment === 'PAID' ? 'Payée' : payment === 'FAILED' ? 'Échec paiement' : offline ? 'À encaisser' : 'En attente';
        const paymentColor = payment === 'PAID' ? 'text-green-700' : payment === 'FAILED' ? 'text-red-600' : offline ? 'text-blue-700' : 'text-amber-700';
        const statusColor = order.status === 'COMPLETED' ? 'text-green-700' : order.status === 'PENDING' ? 'text-amber-700' : 'text-blue-700';
        return <div className="grid w-full max-w-[300px] grid-cols-[minmax(0,64fr)_minmax(0,94fr)_minmax(0,130fr)] items-start gap-1 text-[11px] leading-4">
            <span className="text-stone-600">{order.type === 'PICKUP' ? 'En ligne' : 'Caisse'}</span>
            <span className={`flex min-w-0 items-baseline gap-1 ${statusColor}`}><span>{getStatusLabel(order.status || 'READY')}</span></span>
            <span className={`flex min-w-0 items-baseline gap-1 ${paymentColor}`}>{order.paymentProvider && <span>{paymentLabel}</span>}</span>
        </div>;
    };

    const handleUpdateStatus = async (orderId: string, status?: Order['status']) => {
        if (!status || updatingOrderId) return;
        setUpdatingOrderId(orderId);
        try {
            const result = await updateOrderStatusAction(orderId, status);
            if (result.success) {
                router.refresh();
                showToast(`Statut mis à jour en "${getStatusLabel(status)}"`, 'success');
                if (selectedOrder?.id === orderId) {
                    setSelectedOrder(prev => prev ? { ...prev, status: status as Order['status'] } : null);
                }
            } else {
                showToast(result.error || "Erreur de mise à jour", 'error');
            }
        } catch (err) {
            console.error('Error updating order status:', err);
            showToast("Erreur de mise à jour du statut", 'error');
        } finally {
            setUpdatingOrderId(null);
        }
    };

    const confirmDeleteSingleOrder = async () => {
        if (!orderToDelete) return;
        setIsDeletingSingle(true);
        try {
            const result = await deleteOrderAction(orderToDelete.id);
            if (result.success) {
                router.refresh();
                showToast("Commande supprimée", 'info');
                if (selectedOrder?.id === orderToDelete.id) setSelectedOrder(null);
            } else {
                showToast(result.error || "Erreur de suppression", 'error');
            }
        } catch (err) {
            console.error('Error deleting order:', err);
            showToast("Erreur de suppression de la commande", 'error');
        } finally {
            setIsDeletingSingle(false);
            setOrderToDelete(null);
        }
    };

    const handleBulkUpdateStatus = async (status: string) => {
        if (bulkUpdatingStatus) return;
        setBulkUpdatingStatus(status);
        try {
            const result = await bulkUpdateOrderStatusAction(selectedOrderIds, status);
            if (result.success) {
                router.refresh();
                showToast(`${selectedOrderIds.length} commandes mises à jour`, 'success');
                setSelectedOrderIds([]);
            } else {
                showToast(result.error || "Erreur lors de la mise à jour groupée", 'error');
            }
        } catch (err) {
            console.error('Error bulk updating order status:', err);
            showToast("Erreur lors de la mise à jour groupée", 'error');
        } finally {
            setBulkUpdatingStatus(null);
        }
    };

    const handleBulkDelete = () => {
        if (selectedOrderIds.length > 0) {
            setIsBulkDeleteModalOpen(true);
        }
    };

    const confirmBulkDelete = async () => {
        setIsDeletingBulk(true);
        try {
            const result = await bulkDeleteOrdersAction(selectedOrderIds);
            if (result.success) {
                router.refresh();
                showToast(`${selectedOrderIds.length} commandes supprimées`, 'info');
                setSelectedOrderIds([]);
            } else {
                showToast(result.error || "Erreur lors de la suppression groupée", 'error');
            }
        } catch (err) {
            console.error('Error bulk deleting orders:', err);
            showToast("Erreur lors de la suppression groupée", 'error');
        } finally {
            setIsDeletingBulk(false);
            setIsBulkDeleteModalOpen(false);
        }
    };

    return (
        <div className="flex flex-grow min-h-0 flex-col overflow-y-auto bg-[#f8f7f4] px-0 py-0 sm:p-6 xl:p-8">
            <div className="mx-auto w-full max-w-[1440px] space-y-3 sm:space-y-5 pb-20">
                <header className="hidden sm:flex sm:flex-wrap sm:items-end sm:justify-between sm:gap-4">
                    <div><p className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#2e3236]"><span className="h-px w-5 bg-[#444444]" /> Gestion des ventes</p><h1 className="text-xl font-semibold tracking-tight text-stone-900 sm:text-3xl">Commandes</h1><p className="mt-1.5 text-sm text-stone-500">Suivez vos ventes et leur progression au même endroit.</p></div>
                    <div className="flex flex-wrap gap-2">
                        <button onClick={handleExportAccessCsv} disabled={isExportingAccess} title="Liste des ventes numériques : nature, échéance et lien" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-200 bg-white px-4 text-sm font-semibold text-stone-700 shadow-sm transition hover:border-[#e5e5e5] hover:text-[#2e3236] disabled:opacity-50">{isExportingAccess ? <Loader2 size={16} className="animate-spin spinner-always" /> : <FileDown size={16} />} Accès numériques</button>
                        <button onClick={handleExportOrdersCsv} disabled={isExportingCsv} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-200 bg-white px-4 text-sm font-semibold text-stone-700 shadow-sm transition hover:border-[#e5e5e5] hover:text-[#2e3236] disabled:opacity-50">{isExportingCsv ? <Loader2 size={16} className="animate-spin spinner-always" /> : <Download size={16} />} Exporter en CSV</button>
                    </div>
                </header>
                <section aria-label="Liste des commandes" className="overflow-hidden bg-[#f8f7f4] sm:bg-white sm:rounded-3xl sm:border sm:border-stone-200/80 sm:shadow-[0_8px_28px_rgba(41,37,36,0.04)]">
                    <div className="space-y-2 border-0 bg-[#f8f7f4] px-3 pb-1 pt-3 sm:space-y-4 sm:border-b sm:border-stone-100 sm:bg-white sm:p-6">
                        <div className="hidden flex-wrap items-center justify-between gap-3 sm:flex"><div><h2 className="text-base font-semibold text-stone-900">Vos commandes</h2><p className="mt-1 text-xs text-stone-500">Consultez les détails et mettez à jour leur statut.</p></div><span className="rounded-full bg-stone-100 px-3 py-1.5 text-xs font-semibold text-stone-600">{filteredOrders.length} affichée{filteredOrders.length > 1 ? 's' : ''}</span></div>
                        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                            <div className="relative min-w-0 flex-1"><Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" /><input type="search" aria-label="Rechercher une commande" value={searchTerm} onChange={e => setSearchTerm(e.target.value)} placeholder="Rechercher une commande" className="h-11 w-full rounded-full border-0 bg-white pl-10 pr-10 text-xs sm:rounded-xl sm:border sm:border-stone-200 sm:bg-stone-50 sm:text-sm text-stone-900 outline-none placeholder:text-stone-400 focus:border-[#d4d4d4] focus:ring-2 focus:ring-black/10" />{isSearching && <Loader2 size={16} className="absolute right-3 top-3.5 animate-spin spinner-always text-[#2e3236]" />}</div>
                            {!storeVertical && <><label htmlFor="orders-vertical" className="sr-only">Type de catalogue</label><select id="orders-vertical" value={selectedVertical} onChange={e => setSelectedVertical(e.target.value as 'all' | 'shopping' | 'food' | 'digital')} className="h-11 rounded-xl border border-stone-200 bg-white px-3 text-sm font-semibold text-stone-700 outline-none focus:border-[#d4d4d4]"><option value="all">Tous les flux</option><option value="shopping">Shop</option><option value="food">Resto</option><option value="digital">Numérique</option></select></>}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <button type="button" aria-pressed={onlyDigital} onClick={() => setOnlyDigital(value => !value)} className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-[11px] font-semibold transition sm:min-h-10 sm:rounded-xl sm:text-xs ${onlyDigital ? 'bg-[#2e3236] text-white' : 'bg-white text-stone-600 ring-1 ring-stone-200 hover:text-stone-800 sm:bg-stone-50'}`}>
                                <FileText size={13} /> Numérique
                            </button>
                        </div>
                        <div className="grid grid-cols-4 gap-1 rounded-full bg-white p-1 sm:flex sm:gap-2 sm:overflow-x-auto sm:rounded-none sm:bg-transparent sm:p-0 sm:pb-1" aria-label="Filtrer par statut">{([{ id: 'ALL', label: 'Toutes' }, { id: 'PENDING', label: 'Commandées' }, { id: 'READY', label: 'En cours' }, { id: 'COMPLETED', label: 'Livrées' }] as const).map(filter => <button key={filter.id} type="button" aria-pressed={filterStatus === filter.id} onClick={() => setFilterStatus(filter.id)} className={`min-h-9 min-w-0 rounded-full px-1 text-[11px] font-semibold leading-tight transition sm:min-h-10 sm:whitespace-nowrap sm:rounded-xl sm:px-4 sm:text-xs ${filterStatus === filter.id ? 'bg-[#2e3236] text-white sm:bg-stone-900' : 'text-stone-600 hover:text-stone-800 sm:bg-stone-50 sm:hover:bg-stone-100'}`}>{filter.label}</button>)}</div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-[#f8f7f4] px-4 py-2 sm:gap-3 sm:border-b sm:border-stone-100 sm:bg-white sm:px-6 sm:py-3">
                        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-500"><input type="checkbox" aria-label="Sélectionner les commandes affichées" checked={filteredOrders.length > 0 && filteredOrders.every(order => selectedOrderIds.includes(order.id))} onChange={e => setSelectedOrderIds(prev => e.target.checked ? Array.from(new Set([...prev, ...filteredOrders.map(o => o.id)])) : prev.filter(id => !filteredOrders.some(order => order.id === id)))} className="h-4 w-4 rounded border-stone-300 accent-[#2e3236]" />{selectedOrderIds.length ? `${selectedOrderIds.length} sélectionnée${selectedOrderIds.length > 1 ? 's' : ''}` : 'Sélectionner les commandes affichées'}</label>
                        {selectedOrderIds.length > 0 && <div className="flex flex-wrap gap-1.5">{([{ id: 'PENDING', label: 'Commandées' }, { id: 'READY', label: 'En cours' }, { id: 'COMPLETED', label: 'Livrées' }] as const).map(action => <button key={action.id} onClick={() => handleBulkUpdateStatus(action.id)} disabled={!!bulkUpdatingStatus} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-stone-200 px-3 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50">{bulkUpdatingStatus === action.id && <Loader2 size={12} className="animate-spin spinner-always" />}{action.label}</button>)}<button onClick={handleBulkDelete} disabled={!!bulkUpdatingStatus} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-red-100 bg-red-50 px-3 text-xs font-semibold text-red-600 hover:bg-red-100 disabled:opacity-50"><Trash2 size={14} /> Supprimer</button></div>}
                    </div>
                    {filteredOrders.length === 0 ? <div className="flex flex-col items-center px-6 py-20 text-center"><div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-stone-100 text-stone-400">{isSearching ? <Loader2 size={24} className="animate-spin spinner-always" /> : <ShoppingBag size={24} />}</div><p className="mt-4 text-sm font-semibold text-stone-800">{isSearching ? 'Recherche en cours…' : 'Aucune commande trouvée'}</p><p className="mt-1 text-sm text-stone-500">{isSearching ? 'Chargement de vos commandes.' : 'Essayez une autre recherche ou modifiez vos filtres.'}</p></div> : <div className="space-y-2 bg-[#f8f7f4] px-3 pb-3 sm:space-y-0 sm:px-0 sm:divide-y sm:divide-stone-100 sm:bg-white sm:pb-0">{filteredOrders.map(order => <div key={order.id} className={`relative flex items-start gap-0 rounded-2xl px-3 py-3 transition sm:items-center sm:gap-4 sm:rounded-none sm:px-6 sm:py-4 ${selectedOrderIds.includes(order.id) ? 'bg-stone-100/70' : 'bg-white hover:bg-stone-50/70'}`}>
                        <label className="absolute left-3 top-4 z-10 shrink-0 sm:static sm:mt-0"><span className="sr-only">Sélectionner la commande {order.id.slice(-6).toUpperCase()}</span><input type="checkbox" checked={selectedOrderIds.includes(order.id)} onChange={e => setSelectedOrderIds(prev => e.target.checked ? [...prev, order.id] : prev.filter(id => id !== order.id))} className="h-4 w-4 rounded border-stone-300 accent-[#2e3236]" /></label>
                        <button type="button" onClick={() => setSelectedOrder(order)} className="min-w-0 flex-1 text-left sm:hidden" aria-label={`Voir la commande ${order.id.slice(-6).toUpperCase()}`}>
                            <div className="flex items-start justify-between gap-2 pl-7">
                                <div className="min-w-0 flex-1">
                                    <p className="break-words text-[13px] font-semibold leading-5 text-stone-900">{order.items?.[0]?.product?.name || order.customer?.name || 'Acheteur invité'}</p>
                                    <p className="mt-0.5 text-[11px] leading-4 text-stone-500">#{order.id.slice(-6).toUpperCase()} · {new Date(order.date).toLocaleDateString('fr-FR')} à {new Date(order.date).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</p>
                                </div>
                                <div className="shrink-0 text-right"><p className="text-[13px] font-semibold leading-5 text-stone-900">{formatCurrency(order.total)}</p><p className="mt-0.5 text-[11px] leading-4 text-stone-500">{formatPaymentMethod(order.paymentMethod)}</p></div>
                            </div>
                            <div className="mt-2.5">{renderMobileOrderStatus(order)}</div>
                            <span className="mt-2.5 flex min-h-9 w-full items-center justify-center rounded-lg bg-stone-100 text-xs font-semibold text-stone-700">Voir les détails</span>
                        </button>
                        <button type="button" onClick={() => setSelectedOrder(order)} className="group hidden min-w-0 flex-1 items-start justify-between gap-2 text-left sm:flex sm:items-center sm:gap-4" aria-label={`Voir la commande ${order.id.slice(-6).toUpperCase()}`}>
                            <div className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-stone-100 text-stone-600 sm:flex"><ShoppingBag size={20} /></div>
                            <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1"><span className="text-sm font-semibold text-stone-900">#{order.id.slice(-6).toUpperCase()}</span><span className="break-words text-xs text-stone-600 sm:truncate sm:text-sm">{order.customer?.name || 'Acheteur invité'}</span></div>
                                <p className="mt-1 flex items-center gap-1 text-xs text-stone-400"><Calendar size={12} /> {new Date(order.date).toLocaleDateString('fr-FR')} · {new Date(order.date).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</p>
                            </div>
                            <div className="flex w-[44%] min-w-0 shrink-0 items-start justify-end gap-1 sm:w-[310px] sm:items-center sm:gap-3 lg:w-[360px]">
                                <div className="flex min-w-0 flex-1 flex-col items-end gap-2 text-right">
                                    <div><p className="break-words text-xs font-semibold text-stone-900 sm:whitespace-nowrap sm:text-sm">{formatCurrency(order.total)}</p><p className="mt-1 text-xs text-stone-400">{formatPaymentMethod(order.paymentMethod)}</p></div>
                                    {renderOrderBadges(order)}
                                </div>
                                <ChevronRight size={18} className="mt-0.5 shrink-0 text-stone-300 group-hover:text-[#2e3236] sm:mt-0" />
                            </div>
                        </button>
                    </div>)}</div>}
                    {hasMore && <div className="flex justify-center border-t border-stone-100 p-5"><button onClick={handleLoadMore} disabled={isLoadingMore} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-200 px-5 text-sm font-semibold text-stone-700 hover:border-[#d4d4d4] hover:text-[#2e3236] disabled:opacity-50">{isLoadingMore ? <Loader2 size={16} className="animate-spin spinner-always" /> : <Plus size={16} />}{isLoadingMore ? 'Chargement...' : 'Voir plus de commandes'}</button></div>}
                </section>
            </div>

            {/* Détails de commande sidebar/modal style */}
            {selectedOrder && (
                <div className="fixed inset-0 z-[100] flex items-end md:items-center justify-center p-0 md:p-4 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-300">
                    <div className="bg-white h-[85vh] md:h-auto md:max-h-[85vh] w-full md:max-w-xl md:rounded-3xl shadow-2xl flex flex-col animate-slide-up md:animate-in md:zoom-in-95 md:duration-500 overflow-hidden rounded-t-3xl md:rounded-3xl">
                        <div className="p-4 md:p-6 border-b border-gray-100 flex items-center justify-between sticky top-0 bg-white z-10">
                            {/* Mobile drag handle */}
                            <div className="md:hidden absolute top-2 left-1/2 -translate-x-1/2 w-10 h-1 bg-gray-200 rounded-full" />
                            <div className="flex items-center gap-3 md:gap-4 mt-2 md:mt-0">
                                <button onClick={() => setSelectedOrder(null)} className="md:hidden p-1.5 -ml-1 text-gray-400 hover:text-gray-600"><ArrowLeft size={20} /></button>
                                <div>
                                    <h2 className="text-lg md:text-xl font-semibold text-gray-900 tracking-tight whitespace-nowrap">Commande #{selectedOrder.id.slice(-6).toUpperCase()}</h2>
                                    <div className="flex items-center flex-wrap gap-1.5 md:gap-2 mt-1">
                                        <div className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] md:text-[10px] font-semibold uppercase tracking-wider whitespace-nowrap ${getStatusColor(selectedOrder.status || 'READY')}`}>
                                            {getStatusLabel(selectedOrder.status || 'READY')}
                                        </div>
                                        <div className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] md:text-[10px] font-semibold uppercase tracking-wider whitespace-nowrap ${selectedOrder.type === 'PICKUP' ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-600'}`}>
                                            {selectedOrder.type === 'PICKUP' ? 'Marketplace' : 'Boutique'}
                                        </div>
                                        <div className="flex items-center gap-1 text-[10px] md:text-xs font-semibold text-gray-500 whitespace-nowrap">
                                            <Clock size={10} className="md:w-3 md:h-3" />
                                            {new Date(selectedOrder.date).toLocaleDateString('fr-FR')} à {new Date(selectedOrder.date).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                                        </div>
                                    </div>
                                </div>
                            </div>
                            <div className="flex items-center gap-1">
                                <button
                                    onClick={() => setOrderToDelete(selectedOrder)}
                                    className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-xl transition-all"
                                    title="Supprimer cette commande"
                                >
                                    <Trash2 size={20} />
                                </button>
                                <button onClick={() => setSelectedOrder(null)} className="hidden md:block p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-xl transition-colors">
                                    <X size={24} />
                                </button>
                            </div>
                        </div>

                        <div className="flex-grow overflow-y-auto p-4 md:p-8 custom-scrollbar">
                            <div className="space-y-6 md:space-y-8">
                                {/* Client Info */}
                                <div className="space-y-3 md:space-y-4">
                                    <h3 className="text-[10px] font-semibold text-gray-400 uppercase tracking-widest">Client</h3>
                                    <div className="flex items-center gap-3 md:gap-4 p-3 md:p-4 bg-gray-50 rounded-2xl border border-gray-100">
                                        <div className="w-10 h-10 md:w-12 md:h-12 rounded-xl md:rounded-2xl bg-brand text-white flex items-center justify-center font-semibold text-lg md:text-xl">
                                            {selectedOrder.customer?.name?.charAt(0) || '?'}
                                        </div>
                                        <div className="min-w-0">
                                            <div className="font-semibold text-gray-900 break-words sm:truncate">{selectedOrder.customer?.name || 'Acheteur invité'}</div>
                                            <div className="text-[10px] md:text-xs text-gray-500 break-all sm:truncate">{selectedOrder.customer?.email || 'Sans email'}</div>
                                            {selectedOrder.customer?.phone && <div className="text-[10px] md:text-xs text-gray-500 mt-0.5">{selectedOrder.customer.phone}</div>}
                                        </div>
                                    </div>
                                </div>
 
                                {/* Livraison : où livrer, combien, et où en est la course */}
                                {selectedOrder.fulfillment === 'SELLER_DELIVERY' && (() => {
                                    const address = selectedOrder.deliveryAddress || {};
                                    const current = (selectedOrder.deliveryStatus || 'PENDING') as DeliveryStatus;
                                    const next = nextDeliveryStep(current);
                                    const eta = formatEtaRange(
                                        selectedOrder.deliveryEtaMin,
                                        selectedOrder.deliveryEtaMax,
                                    );
                                    const fee = Number(selectedOrder.deliveryFee) || 0;
                                    const canReportFailure = !['DELIVERED', 'FAILED', 'RETURNED', 'CANCELLED'].includes(current);
                                    return (
                                        <div className="space-y-3 md:space-y-4">
                                            <h3 className="text-[10px] font-semibold text-gray-400 uppercase tracking-widest">
                                                {vertical === 'food' ? 'Livraison / retrait' : 'Livraison'}
                                            </h3>
                                            <div className="space-y-2 rounded-2xl border border-gray-100 bg-gray-50 p-3 md:p-4">
                                                <div className="flex items-start justify-between gap-2">
                                                    <div className="min-w-0 space-y-0.5">
                                                        <p className="flex items-start gap-1.5 break-words text-sm font-semibold text-gray-900">
                                                            <MapPin size={14} className="mt-0.5 shrink-0 text-brand" />
                                                            <span>{address.address || address.district || 'Adresse non renseignée'}</span>
                                                        </p>
                                                        {(address.city || address.district) && (
                                                            <p className="break-words text-xs text-gray-500">
                                                                {[address.district, address.city].filter(Boolean).join(' · ')}
                                                            </p>
                                                        )}
                                                        {address.landmark && (
                                                            <p className="break-words text-xs text-gray-500">Repère : {address.landmark}</p>
                                                        )}
                                                        {address.phone && (
                                                            <a href={`tel:${address.phone}`} className="inline-block text-xs font-semibold text-brand">
                                                                {address.phone}
                                                            </a>
                                                        )}
                                                    </div>
                                                    <span className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${getDeliveryColor(current)}`}>
                                                        <Truck size={10} /> {getDeliveryLabel(current)}
                                                    </span>
                                                </div>
                                                <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-gray-200/70 pt-2 text-[11px] text-gray-600">
                                                    <span>
                                                        Frais : <strong>{fee > 0 ? formatCurrency(fee) : 'Offerte'}</strong>
                                                        {fee > 0 ? ' — à encaisser à la remise' : ''}
                                                    </span>
                                                    {eta && <span>Délai annoncé : {eta}</span>}
                                                </div>
                                                {address.instructions && (
                                                    <p className="text-[11px] leading-snug text-gray-500">Consigne : {address.instructions}</p>
                                                )}
                                                {/*
                                                 * « Qui part avec le colis ? » Le vendeur livre
                                                 * lui-même ou confie le colis à un coursier : le
                                                 * nom et le numéro s'affichent sur la page de
                                                 * suivi de l'acheteur. Vide = on retire.
                                                 */}
                                                <div className="flex flex-wrap items-center gap-2 border-t border-gray-200/70 pt-2">
                                                    <input
                                                        value={courierDraft.name}
                                                        onChange={event => setCourierDraft(draft => ({ ...draft, name: event.target.value }))}
                                                        placeholder="Nom du livreur (ex. Koffi)"
                                                        maxLength={80}
                                                        className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-gray-800 outline-none focus:border-gray-400"
                                                    />
                                                    <input
                                                        value={courierDraft.phone}
                                                        onChange={event => setCourierDraft(draft => ({ ...draft, phone: event.target.value }))}
                                                        placeholder="Téléphone"
                                                        inputMode="tel"
                                                        className="w-32 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-[11px] font-medium tabular-nums text-gray-800 outline-none focus:border-gray-400"
                                                    />
                                                    <button
                                                        onClick={() => handleAssignCourier(selectedOrder.id)}
                                                        disabled={updatingDeliveryId === selectedOrder.id}
                                                        className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 text-[11px] font-semibold text-gray-700 transition hover:bg-gray-100 disabled:opacity-50"
                                                    >
                                                        Enregistrer
                                                    </button>
                                                </div>
                                                {(next || canReportFailure) && (
                                                    <div className="flex flex-wrap gap-2 pt-1">
                                                        {next && (
                                                            <button
                                                                onClick={() => handleDeliveryStatus(selectedOrder.id, next)}
                                                                disabled={updatingDeliveryId === selectedOrder.id}
                                                                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[#2e3236] px-3 text-xs font-semibold text-white transition hover:bg-[#454b52] disabled:opacity-50"
                                                            >
                                                                {updatingDeliveryId === selectedOrder.id ? (
                                                                    <Loader2 size={13} className="animate-spin spinner-always" />
                                                                ) : (
                                                                    <Truck size={13} />
                                                                )}
                                                                {DELIVERY_STATUS_LABELS[next]}
                                                            </button>
                                                        )}
                                                        {canReportFailure && (
                                                            <button
                                                                onClick={() => handleDeliveryStatus(selectedOrder.id, 'FAILED')}
                                                                disabled={updatingDeliveryId === selectedOrder.id}
                                                                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-red-100 bg-white px-3 text-xs font-semibold text-red-600 transition hover:bg-red-50 disabled:opacity-50"
                                                            >
                                                                <AlertCircle size={13} /> Client absent / échec
                                                            </button>
                                                        )}
                                                        {/*
                                                         * Le livreur part avec un papier : le bon A5 se
                                                         * règle sur une imprimante thermique, et le lien
                                                         * de suivi se colle dans WhatsApp pour le client.
                                                         */}
                                                        <a
                                                            href={`/bon-livraison/${selectedOrder.id}`}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 text-xs font-semibold text-stone-700 transition hover:bg-stone-50"
                                                        >
                                                            <FileText size={13} /> Bon de livraison
                                                        </a>
                                                        {selectedOrder.trackingToken && (
                                                            <button
                                                                onClick={async () => {
                                                                    const url = `${window.location.origin}/suivi/${selectedOrder.trackingToken}`;
                                                                    try {
                                                                        await navigator.clipboard.writeText(url);
                                                                        showToast('Lien de suivi copié', 'success');
                                                                    } catch {
                                                                        showToast(url, 'info');
                                                                    }
                                                                }}
                                                                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 text-xs font-semibold text-stone-700 transition hover:bg-stone-50"
                                                            >
                                                                <Link2 size={13} /> Copier le suivi
                                                            </button>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })()}

                                {/* Accès numérique : ce que l'acheteur peut télécharger, et ce qu'il a fait */}
                                {accessOf(selectedOrder).length > 0 && (
                                    <div className="space-y-3 md:space-y-4">
                                        <div className="flex items-center justify-between gap-2">
                                            <h3 className="text-[10px] font-semibold text-gray-400 uppercase tracking-widest">Accès numérique</h3>
                                            <span className="text-[10px] font-semibold text-stone-500">{accessOf(selectedOrder).length} droit{accessOf(selectedOrder).length > 1 ? 's' : ''} numérique{accessOf(selectedOrder).length > 1 ? 's' : ''}</span>
                                        </div>
                                        <div className="space-y-2">
                                            {accessOf(selectedOrder).map(entry => {
                                                const kind = normalizeKind(entry.kind);
                                                const state = digitalState(entry, selectedOrder.paymentStatus);
                                                const busy = busyAccessId === entry.id;
                                                const fileKind = isFileKind(kind);
                                                const timed = isTimedKind(kind);
                                                const slot = formatDigitalMoment(entry.bookingStartsAt, true);
                                                const untilMoment = formatDigitalMoment(entry.accessUntil, true);
                                                const expiryMoment = formatDigitalMoment(entry.expiresAt, true);
                                                /*
                                                 * « Dernier accès » date l'ouverture du lien, le
                                                 * retrait date le fichier : deux moments distincts
                                                 * depuis que les ouvertures sont comptées.
                                                 */
                                                const lastOpened = formatDigitalMoment(entry.lastOpenAt, true);
                                                const lastSeen = formatDigitalMoment(entry.lastDownloadAt, true);
                                                const detail = fileKind
                                                    ? (entry.fileName || 'Fichier retiré du produit')
                                                    : kind === 'booking' && slot
                                                        ? slot
                                                        : '';
                                                return (
                                                    <div key={entry.id} className="space-y-2.5 rounded-2xl border border-stone-200 bg-stone-50/70 p-3 md:p-4">
                                                        <div className="flex items-start justify-between gap-2">
                                                            <div className="min-w-0">
                                                                <p className="break-words text-xs font-semibold text-stone-900 md:text-sm">{entry.productName}</p>
                                                                <p className="break-all text-[10px] text-stone-500 md:text-xs">
                                                                    {digitalKindLabel(kind)}
                                                                    {detail ? ` · ${detail}` : ''}
                                                                    {fileKind && entry.fileSize ? ` · ${(Number(entry.fileSize) / 1048576).toFixed(1)} Mo` : ''}
                                                                </p>
                                                            </div>
                                                            <DigitalStateBadge state={state} kind={kind} />
                                                        </div>
                                                        <div className="grid grid-cols-2 gap-1.5 text-[10px] text-stone-600 md:text-xs">
                                                            {/* Fichier et précommande : ce qui compte est le retrait du fichier. */}
                                                            {fileKind && (
                                                                <>
                                                                    <p>Retraits : <span className="font-semibold text-stone-900">{entry.downloadCount}{entry.maxDownloads ? ` / ${entry.maxDownloads}` : ''}</span></p>
                                                                    <p>Dernier retrait : <span className="font-semibold text-stone-900">{lastSeen || 'jamais'}</span></p>
                                                                    <p className="col-span-2">Retrait jusqu’au : <span className="font-semibold text-stone-900">{expiryMoment || 'sans limite'}</span></p>
                                                                </>
                                                            )}
                                                            {/* Accès et location : la durée vendue, pas un quota. */}
                                                            {timed && (
                                                                <>
                                                                    <p>Ouvertures : <span className="font-semibold text-stone-900">{displayedOpens(entry)}</span></p>
                                                                    <p>Dernier accès : <span className="font-semibold text-stone-900">{lastOpened || lastSeen || 'jamais'}</span></p>
                                                                    <p className="col-span-2">Accès jusqu’au : <span className="font-semibold text-stone-900">{untilMoment || 'sans échéance'}</span></p>
                                                                </>
                                                            )}
                                                            {/* Rendez-vous : le créneau est l’information utile. */}
                                                            {kind === 'booking' && (
                                                                <>
                                                                    <p className="col-span-2">Créneau : <span className="font-semibold text-stone-900">{slot || 'à convenir avec le client'}</span></p>
                                                                    <p className="col-span-2">Réservation : <span className="font-semibold text-stone-900">
                                                                        {entry.bookingStatus === 'cancelled'
                                                                            ? 'annulée'
                                                                            : entry.bookingStatus === 'confirmed' || entry.bookingStatus === 'booked'
                                                                                ? 'confirmée'
                                                                                : entry.bookingStatus || 'en attente'}
                                                                    </span></p>
                                                                </>
                                                            )}
                                                            {/* Licence : la clé et le nombre de postes. */}
                                                            {kind === 'license' && (
                                                                <>
                                                                    <p className="col-span-2">Clé : <span className="select-all break-all font-mono font-semibold text-stone-900">{entry.licenseKey || 'aucune'}</span></p>
                                                                    {entry.seats ? <p className="col-span-2">Postes : <span className="font-semibold text-stone-900">{entry.seats}</span></p> : null}
                                                                    {!entry.licenseKey && (
                                                                        <p className="col-span-2 font-semibold text-amber-700">Aucune clé en stock — le client a payé sans recevoir sa clé.</p>
                                                                    )}
                                                                </>
                                                            )}
                                                            {entry.revokedAt && (
                                                                <p className="col-span-2">Accès fermé le <span className="font-semibold text-stone-900">{formatDigitalMoment(entry.revokedAt)}</span></p>
                                                            )}
                                                        </div>
                                                        <div className="flex flex-wrap gap-1.5">
                                                            <button type="button" onClick={() => handleCopyLink(entry.token)} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 text-[11px] font-semibold text-stone-700 hover:border-[#d4d4d4] hover:text-[#2e3236]">
                                                                <Link2 size={13} /> Copier le lien
                                                            </button>
                                                            <button type="button" onClick={() => handleResendAccess(entry.id)} disabled={busy} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[#e5e5e5] bg-[#f5f5f5] px-2.5 text-[11px] font-semibold text-[#2e3236] hover:bg-[#ededed] disabled:opacity-50">
                                                                {busy ? <Loader2 size={13} className="animate-spin spinner-always" /> : <Mail size={13} />} Renvoyer
                                                            </button>
                                                            <button type="button" onClick={() => handleRotateToken(entry.id)} disabled={busy} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 text-[11px] font-semibold text-stone-700 hover:border-stone-300 disabled:opacity-50">
                                                                <RefreshCw size={13} /> Nouveau lien
                                                            </button>
                                                            {/*
                                                             * « Prolonger » agit sur la date qui compte vraiment :
                                                             * la durée d’accès d’une offre Accès ou d’une location,
                                                             * la fenêtre de retrait d’un fichier.
                                                             */}
                                                            {timed && (
                                                                <button type="button" onClick={() => handleExtendAccess(entry.id, 90, 'access')} disabled={busy} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 text-[11px] font-semibold text-stone-700 hover:border-stone-300 disabled:opacity-50">
                                                                    <Clock size={13} /> Prolonger 90 j
                                                                </button>
                                                            )}
                                                            {timed && entry.accessUntil && (
                                                                <button type="button" onClick={() => handleExtendAccess(entry.id, 0, 'access')} disabled={busy} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 text-[11px] font-semibold text-stone-700 hover:border-stone-300 disabled:opacity-50">
                                                                    <Clock size={13} /> Sans échéance
                                                                </button>
                                                            )}
                                                            {fileKind && (
                                                                <button type="button" onClick={() => handleExtendAccess(entry.id, entry.expiresAt ? 0 : 90, 'file')} disabled={busy} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 text-[11px] font-semibold text-stone-700 hover:border-stone-300 disabled:opacity-50">
                                                                    <Clock size={13} /> {entry.expiresAt ? 'Retrait sans limite' : 'Retrait + 90 j'}
                                                                </button>
                                                            )}
                                                            <button type="button" onClick={() => handleToggleRevoked(entry.id, !entry.revokedAt)} disabled={busy} className={`inline-flex min-h-9 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold disabled:opacity-50 ${entry.revokedAt ? 'border-stone-200 bg-white text-stone-700 hover:border-stone-300' : 'border-red-100 bg-red-50 text-red-600 hover:bg-red-100'}`}>
                                                                {entry.revokedAt ? <RotateCcw size={13} /> : <Ban size={13} />} {entry.revokedAt ? 'Rétablir' : 'Révoquer'}
                                                            </button>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                        <p className="text-[10px] leading-relaxed text-stone-400">Le lien est personnel. « Nouveau lien » invalide immédiatement l’ancien ; « Révoquer » ferme l’accès du client sans annuler la vente.</p>
                                    </div>
                                )}

                                {/* Items */}
                                <div className="space-y-3 md:space-y-4">
                                    <div className="flex items-center justify-between">
                                        <h3 className="text-[10px] font-semibold text-gray-400 uppercase tracking-widest">Articles ({loadingOrderItems ? '...' : selectedOrderItems.length})</h3>
                                    </div>
                                    {loadingOrderItems ? (
                                        <div className="flex items-center justify-center py-8">
                                            <Loader2 className="animate-spin spinner-always text-brand spinner-always" size={20} />
                                        </div>
                                    ) : (
                                    <div className="space-y-2 md:space-y-3">
{selectedOrderItems.map((item, idx) => {
                                            const product = item.product;
                                            const baseUnit = Number(product?.price || 0);
                                            const unitQty = Number(item.quantity || 1);
                                            const effUnit = product ? getEffectiveWholesaleUnitPrice(product, unitQty) : baseUnit;
                                            const isWholesale = effUnit > 0 && effUnit < baseUnit;
                                            const lineTotal = effUnit * unitQty;
                                            return (
                                            <div key={idx} className="flex items-center gap-3 md:gap-4 p-2 md:p-3 border border-gray-50 rounded-xl md:rounded-2xl hover:bg-gray-50/50 transition-colors">
                                                <div className="w-10 h-10 md:w-14 md:h-14 rounded-lg md:rounded-2xl overflow-hidden border border-gray-100 flex-shrink-0">
                                                    {product?.image ? <img src={product.image} alt="" className="w-full h-full object-cover" loading="lazy" decoding="async" /> : <div className="w-full h-full bg-gray-100" />}
                                                </div>
                                                <div className="flex-grow min-w-0">
                                                    <div className="text-xs md:text-sm font-semibold text-gray-900 break-words sm:truncate">{product?.name || 'Article'}</div>
                                                    {item.variantLabel && (
                                                        <div className="text-[10px] md:text-[10px] text-gray-500 italic break-words sm:truncate">
                                                            {item.variantLabel}
                                                            {item.variantSku ? ` · SKU ${item.variantSku}` : ''}
                                                        </div>
                                                    )}
                                                    <div className="text-[10px] md:text-[10px] text-gray-400 font-semibold uppercase mt-0.5 flex items-center flex-wrap gap-1">
                                                        {unitQty} {product?.unit || 'unité(s)'}
                                                        {isWholesale && (
                                                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] md:text-[10px] font-semibold uppercase">
                                                                Gros
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="text-[10px] md:text-[10px] text-gray-500 font-semibold mt-0.5">
                                                        {formatCurrency(effUnit)} / {product?.unit || 'unité'}
                                                    </div>
                                                </div>
                                                <div className="text-right">
                                                    <div className="text-xs md:text-sm font-semibold text-gray-900">{formatCurrency(lineTotal)}</div>
                                                    {isWholesale && (
                                                        <div className="text-[10px] md:text-[10px] font-semibold text-gray-400 line-through">{formatCurrency(baseUnit * unitQty)}</div>
                                                    )}
                                                </div>
                                            </div>
                                            );
                                        })}
                                    </div>
                                    )}
                                </div>

                                {/* Payment Info */}
                                <div className="space-y-3 md:space-y-4">
                                    <h3 className="text-[10px] font-semibold text-gray-400 uppercase tracking-widest">Paiement</h3>
                                    <div className="bg-gray-50 p-4 md:p-6 rounded-2xl border border-gray-100 space-y-3 md:space-y-4">
                                        <div className="flex justify-between items-center text-xs md:text-sm pt-3 md:pt-4 border-t border-gray-200">
                                            <span className="font-semibold text-gray-400 uppercase tracking-widest text-[10px]">Total</span>
                                            <span className="text-xl md:text-2xl font-semibold text-brand">{formatCurrency(selectedOrder.total)}</span>
                                        </div>
                                        { (selectedOrder.discountAmount || 0) > 0 && (
                                            <div className="flex justify-between items-center text-xs md:text-sm text-green-600 bg-green-50/50 p-2 rounded-lg">
                                                <span className="font-semibold text-[10px] uppercase">Remise appliquée</span>
                                                <span className="font-semibold">-{formatCurrency(selectedOrder.discountAmount || 0)}</span>
                                            </div>
                                        )}
                                        <div className="flex items-center gap-1.5 mt-3 md:mt-4 text-[10px] md:text-[10px] font-semibold text-gray-400 uppercase tracking-wider">
                                            <CreditCard size={12} className="md:w-[14px] md:h-[14px]" /> Mode: <span className="text-gray-900">{formatPaymentMethod(selectedOrder.paymentMethod)}</span>
                                        </div>
                                        {selectedOrder.paymentProvider && (
                                            <div className="mt-3 md:mt-4 pt-3 md:pt-4 border-t border-gray-200 space-y-2">
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-[10px] font-semibold text-gray-400 uppercase tracking-widest">
                                                        {PAYMENT_PROVIDER_LABELS[selectedOrder.paymentProvider] || selectedOrder.paymentProvider}
                                                    </span>
                                                    <PaymentStatusBadge status={selectedOrder.paymentStatus} provider={selectedOrder.paymentProvider} />
                                                </div>
                                                {selectedOrder.paymentReference && (
                                                    <p className="text-[10px] md:text-[10px] text-gray-400 font-mono break-all">
                                                        Réf. : {selectedOrder.paymentReference}
                                                    </p>
                                                )}
                                                {String(selectedOrder.paymentStatus || '').toUpperCase() !== 'PAID' && (selectedOrder.paymentProvider === 'kkiapay' || selectedOrder.paymentProvider === 'fedapay' || selectedOrder.paymentProvider === 'feexpay' || selectedOrder.paymentProvider === 'saspay') && (
                                                    <p className="text-[10px] md:text-[10px] text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-2 py-1.5 font-semibold leading-snug">
                                                        Ne remettez pas la commande tant que le paiement n’est pas confirmé par le fournisseur.
                                                    </p>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>
 
                        <div className="p-4 md:p-6 bg-white border-t border-gray-100 grid grid-cols-2 gap-3 md:gap-4">
                            <button
                                onClick={() => setSelectedOrder(null)}
                                className="py-3 md:py-4 px-4 md:px-6 bg-white border border-gray-200 rounded-xl md:rounded-2xl font-semibold text-gray-600 hover:bg-gray-50 transition-all flex items-center justify-center gap-2 text-xs md:text-sm shadow-sm whitespace-nowrap"
                            >
                                <AlertCircle size={16} className="md:w-[18px] md:h-[18px]" /> Fermer
                            </button>
                            {accessOf(selectedOrder).length > 0 ? (
                                <button
                                    disabled={!!busyAccessId}
                                    onClick={() => handleResendAccess(accessOf(selectedOrder)[0].id)}
                                    className="py-3 md:py-4 px-4 md:px-6 flex items-center justify-center gap-2 text-xs md:text-sm font-semibold rounded-xl md:rounded-2xl bg-brand text-white shadow-xl shadow-black/10 hover:bg-brand-hover transition-all whitespace-nowrap disabled:opacity-50"
                                >
                                    {busyAccessId ? <Loader2 size={16} className="animate-spin spinner-always md:w-[18px] md:h-[18px]" /> : <Mail size={16} className="md:w-[18px] md:h-[18px]" />}
                                    {/* Le bouton dit ce qu'il renvoie : un lien, un accès, une clé. */}
                                    {digitalSellerCopy(accessOf(selectedOrder)[0].kind).resendCta}
                                </button>
                            ) : (
                            <button
                                disabled={
                                    (selectedOrder.fulfillment === 'SELLER_DELIVERY'
                                        ? selectedOrder.deliveryStatus === 'DELIVERED'
                                        : selectedOrder.status === 'COMPLETED') ||
                                    updatingOrderId === selectedOrder.id
                                }
                                onClick={() => {
                                    /*
                                     * Commande livrée : c'est le statut logistique qui
                                     * fait foi. On le passe donc par l'action de
                                     * livraison, qui termine aussi la commande et
                                     * marque le paiement à la livraison encaissé.
                                     */
                                    if (selectedOrder.fulfillment === 'SELLER_DELIVERY') {
                                        handleDeliveryStatus(selectedOrder.id, 'DELIVERED');
                                        setSelectedOrder(null);
                                        return;
                                    }
                                    const nextStatus = selectedOrder.status === 'PENDING' ? 'READY' : 'COMPLETED';
                                    handleUpdateStatus(selectedOrder.id, nextStatus as Order['status']);
                                    if (nextStatus === 'COMPLETED') setSelectedOrder(null);
                                }}
                                className={`py-3 md:py-4 px-4 md:px-6 flex items-center justify-center gap-2 text-xs md:text-sm font-semibold rounded-xl md:rounded-2xl shadow-xl shadow-black/10 transition-all whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed ${
                                    selectedOrder.status === 'PENDING'
                                        ? 'bg-blue-500 text-white hover:bg-blue-600 shadow-blue-100'
                                        : selectedOrder.status === 'READY'
                                        ? 'bg-brand text-white hover:bg-brand-hover shadow-black/10'
                                        : 'bg-gray-100 text-gray-400'
                                }`}
                            >
                                {updatingOrderId === selectedOrder.id ? (
                                    <Loader2 size={16} className="animate-spin spinner-always md:w-[18px] md:h-[18px] spinner-always" />
                                ) : (
                                    <CheckCircle2 size={16} className="md:w-[18px] md:h-[18px]" />
                                )}
                                {updatingOrderId === selectedOrder.id
                                    ? 'Mise à jour...'
                                    : selectedOrder.status === 'PENDING'
                                    ? steps.start
                                    : selectedOrder.status === 'READY'
                                    ? steps.finish
                                    : steps.done}
                            </button>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Custom Toast Notification */}
            {toast.type && (
                <div className={`fixed bottom-[88px] left-1/2 -translate-x-1/2 z-[200] px-5 py-3 rounded-2xl shadow-2xl animate-slide-up flex items-center gap-2.5 border max-w-[90vw] ${
                    toast.type === 'success' ? 'bg-green-600 text-white border-green-500' : 
                    toast.type === 'error' ? 'bg-red-600 text-white border-red-500' : 'bg-gray-800 text-white border-gray-700'
                }`}>
                    {toast.type === 'success' ? <CheckCircle2 size={16} /> : toast.type === 'error' ? <AlertCircle size={16} /> : <ShoppingBag size={16} />}
                    <span className="text-xs md:text-sm font-semibold tracking-tight whitespace-nowrap">{toast.message}</span>
                </div>
            )}

            <ConfirmationModal
                isOpen={isBulkDeleteModalOpen}
                onClose={() => setIsBulkDeleteModalOpen(false)}
                onConfirm={confirmBulkDelete}
                isLoading={isDeletingBulk}
                title="Supprimer les commandes"
                message={`Êtes-vous sûr de vouloir supprimer définitivement ${selectedOrderIds.length} commande${selectedOrderIds.length > 1 ? 's' : ''} ? Cette action est irréversible.`}
                confirmText={`Supprimer (${selectedOrderIds.length})`}
                cancelText="Annuler"
                type="danger"
            />

            <ConfirmationModal
                isOpen={!!orderToDelete}
                onClose={() => setOrderToDelete(null)}
                onConfirm={confirmDeleteSingleOrder}
                isLoading={isDeletingSingle}
                title="Supprimer la commande"
                message={`Êtes-vous sûr de vouloir supprimer définitivement la commande #${orderToDelete?.id.slice(-6).toUpperCase()} ? Cette action est irréversible.`}
                confirmText="Supprimer"
                cancelText="Annuler"
                type="danger"
            />
        </div>
    );
};

export default OrdersView;
