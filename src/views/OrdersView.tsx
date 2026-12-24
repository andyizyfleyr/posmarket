'use client';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { ShoppingBag, Search, ChevronRight, Clock, CheckCircle2, CreditCard, ArrowLeft, X, AlertCircle, Loader2, Trash2, Calendar, Download } from 'lucide-react';
import { Order, CartItem, StaffPermissions, StaffRole } from '@/types';
import { formatCurrency, formatPaymentMethod } from '@/utils';
import { getEffectiveWholesaleUnitPrice } from '@/utils/wholesale';
import { updateOrderStatusAction, deleteOrderAction, bulkUpdateOrderStatusAction, bulkDeleteOrdersAction, getOrdersAction } from '@/app/actions/orders';
import { exportOrdersCsvAction } from '@/app/actions/export';
import { downloadCsv } from '@/utils/csv-download';
import { useRouter } from '@/components/RouterPolyfill';
import { Plus } from 'lucide-react';
import ConfirmationModal from '@/components/ConfirmationModal';

interface OrdersViewProps {
    orders: Order[];
    currentStoreId?: string;
    permissions?: StaffPermissions;
    userRole?: StaffRole;
    store?: { id: string; name?: string | null; business_type?: string | null; settings?: { [key: string]: unknown } | null } | null;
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

const OrdersView: React.FC<OrdersViewProps> = ({ 
    orders: initialOrders, 
    currentStoreId,
    store,
}) => {
    const router = useRouter();
    const [searchTerm, setSearchTerm] = useState('');
    const [localOrders, setLocalOrders] = useState<Order[]>(initialOrders || []);
    const [offset, setOffset] = useState(initialOrders?.length || 0);
    const [hasMore, setHasMore] = useState((initialOrders?.length || 0) === 10);
    const [isLoadingMore, setIsLoadingMore] = useState(false);
    
    const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
    const [selectedOrderItems, setSelectedOrderItems] = useState<CartItem[]>([]);
    const [loadingOrderItems, setLoadingOrderItems] = useState(false);
    const [filterStatus, setFilterStatus] = useState<'ALL' | 'COMPLETED' | 'PENDING' | 'READY'>('ALL');
    const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
    const [isExportingCsv, setIsExportingCsv] = useState(false);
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

    useEffect(() => {
        if (!selectedOrder) {
            setSelectedOrderItems([]);
            return;
        }
        // Les lignes sont déjà jointes à la commande par le rendu serveur :
        // plus de requête Supabase (polyfill) à chaque ouverture du détail.
        setSelectedOrderItems((selectedOrder.items || []) as unknown as CartItem[]);
        setLoadingOrderItems(false);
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

    const filteredOrders = useMemo(() => {
        return localOrders.filter(order => {
            if (selectedVertical === 'all') return true;
            
            // Infer vertical from items if not present on order
            const items = order.items || [];
            if (items.length === 0) return true;
            
            // Check the first item's product businessType
            const vertical = items[0]?.product?.businessType || 
                            (items[0]?.product?.mainCategory === 'Restauration & Livraison Rapide' ? 'food' : 'shopping');
                             
            return vertical === selectedVertical;
        });
    }, [localOrders, selectedVertical]);

    const getStatusColor = (status?: string) => {
        switch (status) {
            case 'COMPLETED': return 'bg-green-500 text-white';
            case 'PENDING': return 'bg-amber-500 text-white';
            case 'READY': return 'bg-blue-500 text-white';
            default: return 'bg-gray-100 text-gray-700';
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

    const renderOrderBadges = (order: Order) => (
        <div className="ml-auto grid w-[264px] max-w-full grid-cols-[minmax(0,64fr)_minmax(0,82fr)_minmax(0,106fr)] items-center gap-1.5 text-left">
            <span className={`inline-flex min-h-6 w-fit max-w-full items-center rounded-md px-2 py-0.5 text-[11px] font-semibold leading-tight ${order.type === 'PICKUP' ? 'bg-blue-50 text-blue-700' : 'bg-stone-100 text-stone-600'}`}>{order.type === 'PICKUP' ? 'En ligne' : 'Caisse'}</span>
            <span className={`inline-flex min-h-6 w-fit max-w-full items-center rounded-md px-2 py-0.5 text-[11px] font-semibold leading-tight ${getStatusColor(order.status || 'READY')}`}>{getStatusLabel(order.status || 'READY')}</span>
            <div className="min-w-0"><PaymentStatusBadge status={order.paymentStatus} provider={order.paymentProvider} /></div>
        </div>
    );

    const renderMobileOrderStatus = (order: Order) => {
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
                    <div><p className="mb-2 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-orange-600"><span className="h-px w-5 bg-orange-400" /> Gestion des ventes</p><h1 className="text-xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">Commandes</h1><p className="mt-1.5 text-sm text-stone-500">Suivez vos ventes et leur progression au même endroit.</p></div>
                    <button onClick={handleExportOrdersCsv} disabled={isExportingCsv} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-200 bg-white px-4 text-sm font-bold text-stone-700 shadow-sm transition hover:border-orange-200 hover:text-orange-600 disabled:opacity-50">{isExportingCsv ? <Loader2 size={16} className="animate-spin spinner-always" /> : <Download size={16} />} Exporter en CSV</button>
                </header>
                <section aria-label="Liste des commandes" className="overflow-hidden bg-[#f8f7f4] sm:bg-white sm:rounded-3xl sm:border sm:border-stone-200/80 sm:shadow-[0_8px_28px_rgba(41,37,36,0.04)]">
                    <div className="space-y-2 border-0 bg-[#f8f7f4] px-3 pb-1 pt-3 sm:space-y-4 sm:border-b sm:border-stone-100 sm:bg-white sm:p-6">
                        <div className="hidden flex-wrap items-center justify-between gap-3 sm:flex"><div><h2 className="text-base font-extrabold text-stone-900">Vos commandes</h2><p className="mt-1 text-xs text-stone-500">Consultez les détails et mettez à jour leur statut.</p></div><span className="rounded-full bg-stone-100 px-3 py-1.5 text-xs font-semibold text-stone-600">{filteredOrders.length} affichée{filteredOrders.length > 1 ? 's' : ''}</span></div>
                        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                            <div className="relative min-w-0 flex-1"><Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" /><input type="search" aria-label="Rechercher une commande" value={searchTerm} onChange={e => setSearchTerm(e.target.value)} placeholder="Rechercher une commande" className="h-11 w-full rounded-full border-0 bg-white pl-10 pr-10 text-xs sm:rounded-xl sm:border sm:border-stone-200 sm:bg-stone-50 sm:text-sm text-stone-900 outline-none placeholder:text-stone-400 focus:border-orange-400 focus:ring-2 focus:ring-orange-100" />{isSearching && <Loader2 size={16} className="absolute right-3 top-3.5 animate-spin spinner-always text-orange-600" />}</div>
                            {!storeVertical && <><label htmlFor="orders-vertical" className="sr-only">Type de catalogue</label><select id="orders-vertical" value={selectedVertical} onChange={e => setSelectedVertical(e.target.value as 'all' | 'shopping' | 'food' | 'digital')} className="h-11 rounded-xl border border-stone-200 bg-white px-3 text-sm font-semibold text-stone-700 outline-none focus:border-orange-400"><option value="all">Tous les flux</option><option value="shopping">Shop</option><option value="food">Resto</option><option value="digital">Numérique</option></select></>}
                        </div>
                        <div className="grid grid-cols-4 gap-1 rounded-full bg-white p-1 sm:flex sm:gap-2 sm:overflow-x-auto sm:rounded-none sm:bg-transparent sm:p-0 sm:pb-1" aria-label="Filtrer par statut">{([{ id: 'ALL', label: 'Toutes' }, { id: 'PENDING', label: 'Commandées' }, { id: 'READY', label: 'En cours' }, { id: 'COMPLETED', label: 'Livrées' }] as const).map(filter => <button key={filter.id} type="button" aria-pressed={filterStatus === filter.id} onClick={() => setFilterStatus(filter.id)} className={`min-h-9 min-w-0 rounded-full px-1 text-[11px] font-bold leading-tight transition sm:min-h-10 sm:whitespace-nowrap sm:rounded-xl sm:px-4 sm:text-xs ${filterStatus === filter.id ? 'bg-orange-600 text-white sm:bg-stone-900' : 'text-stone-600 hover:text-stone-800 sm:bg-stone-50 sm:hover:bg-stone-100'}`}>{filter.label}</button>)}</div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-[#f8f7f4] px-4 py-2 sm:gap-3 sm:border-b sm:border-stone-100 sm:bg-white sm:px-6 sm:py-3">
                        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-500"><input type="checkbox" aria-label="Sélectionner les commandes affichées" checked={filteredOrders.length > 0 && filteredOrders.every(order => selectedOrderIds.includes(order.id))} onChange={e => setSelectedOrderIds(prev => e.target.checked ? Array.from(new Set([...prev, ...filteredOrders.map(o => o.id)])) : prev.filter(id => !filteredOrders.some(order => order.id === id)))} className="h-4 w-4 rounded border-stone-300 accent-orange-600" />{selectedOrderIds.length ? `${selectedOrderIds.length} sélectionnée${selectedOrderIds.length > 1 ? 's' : ''}` : 'Sélectionner les commandes affichées'}</label>
                        {selectedOrderIds.length > 0 && <div className="flex flex-wrap gap-1.5">{([{ id: 'PENDING', label: 'Commandées' }, { id: 'READY', label: 'En cours' }, { id: 'COMPLETED', label: 'Livrées' }] as const).map(action => <button key={action.id} onClick={() => handleBulkUpdateStatus(action.id)} disabled={!!bulkUpdatingStatus} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-stone-200 px-3 text-xs font-bold text-stone-700 hover:bg-stone-50 disabled:opacity-50">{bulkUpdatingStatus === action.id && <Loader2 size={12} className="animate-spin spinner-always" />}{action.label}</button>)}<button onClick={handleBulkDelete} disabled={!!bulkUpdatingStatus} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-red-100 bg-red-50 px-3 text-xs font-bold text-red-600 hover:bg-red-100 disabled:opacity-50"><Trash2 size={14} /> Supprimer</button></div>}
                    </div>
                    {filteredOrders.length === 0 ? <div className="flex flex-col items-center px-6 py-20 text-center"><div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-stone-100 text-stone-400">{isSearching ? <Loader2 size={24} className="animate-spin spinner-always" /> : <ShoppingBag size={24} />}</div><p className="mt-4 text-sm font-bold text-stone-800">{isSearching ? 'Recherche en cours…' : 'Aucune commande trouvée'}</p><p className="mt-1 text-sm text-stone-500">{isSearching ? 'Chargement de vos commandes.' : 'Essayez une autre recherche ou modifiez vos filtres.'}</p></div> : <div className="space-y-2 bg-[#f8f7f4] px-3 pb-3 sm:space-y-0 sm:px-0 sm:divide-y sm:divide-stone-100 sm:bg-white sm:pb-0">{filteredOrders.map(order => <div key={order.id} className={`relative flex items-start gap-0 rounded-2xl px-3 py-3 transition sm:items-center sm:gap-4 sm:rounded-none sm:px-6 sm:py-4 ${selectedOrderIds.includes(order.id) ? 'bg-stone-100/70' : 'bg-white hover:bg-stone-50/70'}`}>
                        <label className="absolute left-3 top-4 z-10 shrink-0 sm:static sm:mt-0"><span className="sr-only">Sélectionner la commande {order.id.slice(-6).toUpperCase()}</span><input type="checkbox" checked={selectedOrderIds.includes(order.id)} onChange={e => setSelectedOrderIds(prev => e.target.checked ? [...prev, order.id] : prev.filter(id => id !== order.id))} className="h-4 w-4 rounded border-stone-300 accent-orange-600" /></label>
                        <button type="button" onClick={() => setSelectedOrder(order)} className="min-w-0 flex-1 text-left sm:hidden" aria-label={`Voir la commande ${order.id.slice(-6).toUpperCase()}`}>
                            <div className="flex items-start justify-between gap-2 pl-7">
                                <div className="min-w-0 flex-1">
                                    <p className="break-words text-[13px] font-bold leading-5 text-stone-900">{order.items?.[0]?.product?.name || order.customer?.name || 'Client de passage'}</p>
                                    <p className="mt-0.5 text-[11px] leading-4 text-stone-500">#{order.id.slice(-6).toUpperCase()} · {new Date(order.date).toLocaleDateString('fr-FR')} à {new Date(order.date).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</p>
                                </div>
                                <div className="shrink-0 text-right"><p className="text-[13px] font-extrabold leading-5 text-stone-900">{formatCurrency(order.total)}</p><p className="mt-0.5 text-[11px] leading-4 text-stone-500">{formatPaymentMethod(order.paymentMethod)}</p></div>
                            </div>
                            <div className="mt-2.5">{renderMobileOrderStatus(order)}</div>
                            <span className="mt-2.5 flex min-h-9 w-full items-center justify-center rounded-lg bg-stone-100 text-xs font-bold text-stone-700">Voir les détails</span>
                        </button>
                        <button type="button" onClick={() => setSelectedOrder(order)} className="group hidden min-w-0 flex-1 items-start justify-between gap-2 text-left sm:flex sm:items-center sm:gap-4" aria-label={`Voir la commande ${order.id.slice(-6).toUpperCase()}`}>
                            <div className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-stone-100 text-stone-600 sm:flex"><ShoppingBag size={20} /></div>
                            <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1"><span className="text-sm font-extrabold text-stone-900">#{order.id.slice(-6).toUpperCase()}</span><span className="break-words text-xs text-stone-600 sm:truncate sm:text-sm">{order.customer?.name || 'Client de passage'}</span></div>
                                <p className="mt-1 flex items-center gap-1 text-xs text-stone-400"><Calendar size={12} /> {new Date(order.date).toLocaleDateString('fr-FR')} · {new Date(order.date).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</p>
                            </div>
                            <div className="flex w-[44%] min-w-0 shrink-0 items-start justify-end gap-1 sm:w-[310px] sm:items-center sm:gap-3 lg:w-[360px]">
                                <div className="flex min-w-0 flex-1 flex-col items-end gap-2 text-right">
                                    <div><p className="break-words text-xs font-extrabold text-stone-900 sm:whitespace-nowrap sm:text-sm">{formatCurrency(order.total)}</p><p className="mt-1 text-xs text-stone-400">{formatPaymentMethod(order.paymentMethod)}</p></div>
                                    {renderOrderBadges(order)}
                                </div>
                                <ChevronRight size={18} className="mt-0.5 shrink-0 text-stone-300 group-hover:text-orange-600 sm:mt-0" />
                            </div>
                        </button>
                    </div>)}</div>}
                    {hasMore && <div className="flex justify-center border-t border-stone-100 p-5"><button onClick={handleLoadMore} disabled={isLoadingMore} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-200 px-5 text-sm font-bold text-stone-700 hover:border-orange-300 hover:text-orange-600 disabled:opacity-50">{isLoadingMore ? <Loader2 size={16} className="animate-spin spinner-always" /> : <Plus size={16} />}{isLoadingMore ? 'Chargement...' : 'Voir plus de commandes'}</button></div>}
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
                                    <h2 className="text-lg md:text-xl font-bold text-gray-900 tracking-tight whitespace-nowrap">Commande #{selectedOrder.id.slice(-6).toUpperCase()}</h2>
                                    <div className="flex items-center flex-wrap gap-1.5 md:gap-2 mt-1">
                                        <div className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] md:text-[10px] font-bold uppercase tracking-wider whitespace-nowrap ${getStatusColor(selectedOrder.status || 'READY')}`}>
                                            {getStatusLabel(selectedOrder.status || 'READY')}
                                        </div>
                                        <div className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] md:text-[10px] font-bold uppercase tracking-wider whitespace-nowrap ${selectedOrder.type === 'PICKUP' ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-600'}`}>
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
                                    <h3 className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Client</h3>
                                    <div className="flex items-center gap-3 md:gap-4 p-3 md:p-4 bg-gray-50 rounded-2xl border border-gray-100">
                                        <div className="w-10 h-10 md:w-12 md:h-12 rounded-xl md:rounded-2xl bg-brand text-white flex items-center justify-center font-bold text-lg md:text-xl">
                                            {selectedOrder.customer?.name?.charAt(0) || '?'}
                                        </div>
                                        <div className="min-w-0">
                                            <div className="font-bold text-gray-900 break-words sm:truncate">{selectedOrder.customer?.name || 'Client de passage'}</div>
                                            <div className="text-[10px] md:text-xs text-gray-500 break-all sm:truncate">{selectedOrder.customer?.email || 'Sans email'}</div>
                                            {selectedOrder.customer?.phone && <div className="text-[10px] md:text-xs text-gray-500 mt-0.5">{selectedOrder.customer.phone}</div>}
                                        </div>
                                    </div>
                                </div>
 
                                {/* Items */}
                                <div className="space-y-3 md:space-y-4">
                                    <div className="flex items-center justify-between">
                                        <h3 className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Articles ({loadingOrderItems ? '...' : selectedOrderItems.length})</h3>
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
                                                    <div className="text-xs md:text-sm font-bold text-gray-900 break-words sm:truncate">{product?.name || 'Article'}</div>
                                                    {item.variantLabel && (
                                                        <div className="text-[9px] md:text-[10px] text-gray-500 italic break-words sm:truncate">
                                                            {item.variantLabel}
                                                            {item.variantSku ? ` · SKU ${item.variantSku}` : ''}
                                                        </div>
                                                    )}
                                                    <div className="text-[9px] md:text-[10px] text-gray-400 font-semibold uppercase mt-0.5 flex items-center flex-wrap gap-1">
                                                        {unitQty} {product?.unit || 'unité(s)'}
                                                        {isWholesale && (
                                                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[8px] md:text-[9px] font-bold uppercase">
                                                                Gros
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="text-[9px] md:text-[10px] text-gray-500 font-semibold mt-0.5">
                                                        {formatCurrency(effUnit)} / {product?.unit || 'unité'}
                                                    </div>
                                                </div>
                                                <div className="text-right">
                                                    <div className="text-xs md:text-sm font-bold text-gray-900">{formatCurrency(lineTotal)}</div>
                                                    {isWholesale && (
                                                        <div className="text-[9px] md:text-[10px] font-semibold text-gray-400 line-through">{formatCurrency(baseUnit * unitQty)}</div>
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
                                    <h3 className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Paiement</h3>
                                    <div className="bg-gray-50 p-4 md:p-6 rounded-2xl border border-gray-100 space-y-3 md:space-y-4">
                                        <div className="flex justify-between items-center text-xs md:text-sm pt-3 md:pt-4 border-t border-gray-200">
                                            <span className="font-semibold text-gray-400 uppercase tracking-widest text-[10px]">Total</span>
                                            <span className="text-xl md:text-2xl font-bold text-brand">{formatCurrency(selectedOrder.total)}</span>
                                        </div>
                                        { (selectedOrder.discountAmount || 0) > 0 && (
                                            <div className="flex justify-between items-center text-xs md:text-sm text-green-600 bg-green-50/50 p-2 rounded-lg">
                                                <span className="font-semibold text-[10px] uppercase">Remise appliquée</span>
                                                <span className="font-bold">-{formatCurrency(selectedOrder.discountAmount || 0)}</span>
                                            </div>
                                        )}
                                        <div className="flex items-center gap-1.5 mt-3 md:mt-4 text-[9px] md:text-[10px] font-bold text-gray-400 uppercase tracking-wider">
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
                                                    <p className="text-[9px] md:text-[10px] text-gray-400 font-mono break-all">
                                                        Réf. : {selectedOrder.paymentReference}
                                                    </p>
                                                )}
                                                {String(selectedOrder.paymentStatus || '').toUpperCase() !== 'PAID' && (selectedOrder.paymentProvider === 'kkiapay' || selectedOrder.paymentProvider === 'fedapay' || selectedOrder.paymentProvider === 'feexpay' || selectedOrder.paymentProvider === 'saspay') && (
                                                    <p className="text-[9px] md:text-[10px] text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-2 py-1.5 font-semibold leading-snug">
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
                                className="py-3 md:py-4 px-4 md:px-6 bg-white border border-gray-200 rounded-xl md:rounded-2xl font-bold text-gray-600 hover:bg-gray-50 transition-all flex items-center justify-center gap-2 text-xs md:text-sm shadow-sm whitespace-nowrap"
                            >
                                <AlertCircle size={16} className="md:w-[18px] md:h-[18px]" /> Fermer
                            </button>
                            <button
                                disabled={selectedOrder.status === 'COMPLETED' || updatingOrderId === selectedOrder.id}
                                onClick={() => {
                                    const nextStatus = selectedOrder.status === 'PENDING' ? 'READY' : 'COMPLETED';
                                    handleUpdateStatus(selectedOrder.id, nextStatus as Order['status']);
                                    if (nextStatus === 'COMPLETED') setSelectedOrder(null);
                                }}
                                className={`py-3 md:py-4 px-4 md:px-6 flex items-center justify-center gap-2 text-xs md:text-sm font-bold rounded-xl md:rounded-2xl shadow-xl shadow-orange-100 transition-all whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed ${
                                    selectedOrder.status === 'PENDING'
                                        ? 'bg-blue-500 text-white hover:bg-blue-600 shadow-blue-100'
                                        : selectedOrder.status === 'READY'
                                        ? 'bg-brand text-white hover:bg-[#d55a20] shadow-orange-100'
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
                                    ? 'Passer en cours'
                                    : selectedOrder.status === 'READY'
                                    ? 'Marquer livrée'
                                    : 'Livrée'}
                            </button>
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
                    <span className="text-xs md:text-sm font-bold tracking-tight whitespace-nowrap">{toast.message}</span>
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
