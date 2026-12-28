'use client';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Users, Search, Plus, Phone, Star, X, Edit, Trash2, ArrowUpDown, ArrowUp, ArrowDown, Loader2, Download, Mail, FileText } from 'lucide-react';
import { Customer, StaffRole, StaffPermissions } from '@/types';
import { formatCurrency, formatPhoneNumber } from '@/utils';
import { getCustomersAction, saveCustomerAction, deleteCustomerAction, bulkDeleteCustomersAction, loadDigitalBuyersAction } from '@/app/actions/customers';
import { exportCustomersCsvAction } from '@/app/actions/export';
import { downloadCsv } from '@/utils/csv-download';
import { PhoneInput } from '@/components/PhoneInput';
import ConfirmationModal from '@/components/ConfirmationModal';

interface CustomersViewProps {
  customers: Customer[];
  onSaveCustomer?: (customer: Customer) => Promise<{ success: boolean; error?: string }>;
  onDeleteCustomer?: (id: string) => Promise<{ success: boolean; error?: string }>;
  onBulkDeleteCustomers?: (ids: string[]) => Promise<{ success: boolean; error?: string }>;
  userRole?: StaffRole;
  permissions: StaffPermissions;
  currentStoreId?: string;
  /** Boutique de fichiers : on affiche aussi les acheteurs par e-mail. */
  isDigitalStore?: boolean;
}

const CustomersView: React.FC<CustomersViewProps> = ({
  customers: initialCustomers,
  onSaveCustomer,
  onDeleteCustomer,
  onBulkDeleteCustomers,
  userRole,
  permissions,
  currentStoreId,
  isDigitalStore = false
}) => {
  const segments: Array<{ id: 'all' | 'vip' | 'inactive'; label: string }> = [
    { id: 'all', label: 'Tous' },
    { id: 'vip', label: 'VIP' },
    { id: 'inactive', label: 'Inactifs' },
  ];
  const sortOptions: Array<{ key: 'name' | 'ordersCount' | 'totalSpent'; label: string }> = [
    { key: 'name', label: 'Nom' },
    { key: 'ordersCount', label: 'Commandes' },
    { key: 'totalSpent', label: 'Dépenses' },
  ];
  /*
   * Acheteurs de fichiers : ils n'existent pas dans `customers` (pas de
   * téléphone), donc ils n'apparaîtraient nulle part. On les charge à part,
   * une seule fois, et seulement pour une boutique numérique.
   */
  const [digitalBuyers, setDigitalBuyers] = useState<Array<{ email: string; name: string; ordersCount: number; totalSpent: number; filesCount: number; downloads: number; lastOrderDate: string | null }>>([]);
  const [loadingBuyers, setLoadingBuyers] = useState(false);
  const [buyerSearch, setBuyerSearch] = useState('');

  useEffect(() => {
    if (!isDigitalStore || !currentStoreId) return;
    let active = true;
    setLoadingBuyers(true);
    loadDigitalBuyersAction(currentStoreId)
      .then(result => { if (active && result.success && result.buyers) setDigitalBuyers(result.buyers); })
      .catch(() => undefined)
      .finally(() => { if (active) setLoadingBuyers(false); });
    return () => { active = false; };
  }, [isDigitalStore, currentStoreId]);

  const filteredBuyers = useMemo(() => {
    const term = buyerSearch.trim().toLowerCase();
    if (!term) return digitalBuyers;
    return digitalBuyers.filter(buyer => buyer.email.includes(term) || buyer.name.toLowerCase().includes(term));
  }, [digitalBuyers, buyerSearch]);

  const [searchTerm, setSearchTerm] = useState('');
  const [localCustomers, setLocalCustomers] = useState<Customer[]>(initialCustomers || []);
  const [offset, setOffset] = useState(initialCustomers?.length || 0);
  const [hasMore, setHasMore] = useState((initialCustomers?.length || 0) === 10);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isSearching, setIsSearching] = useState(false);

  const [activeSegment, setActiveSegment] = useState<'all' | 'vip' | 'inactive'>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sortConfig, setSortConfig] = useState<{ key: keyof Customer; direction: 'asc' | 'desc' }>({
    key: 'totalSpent',
    direction: 'desc'
  });
  const [deleteConfirm, setDeleteConfirm] = useState<{
    isOpen: boolean;
    id?: string;
    name?: string;
    isBulk?: boolean;
    count?: number;
    isLoading?: boolean;
  }>({ isOpen: false });
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' | null }>({ message: '', type: null });
  const [isExportingCsv, setIsExportingCsv] = useState(false);

  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast({ message: '', type: null }), 3000);
  };

  // Recherche serveur : anti-rebond + numéro de séquence.
  // Sans le numéro de séquence, la réponse d'une frappe ancienne pouvait
  // arriver APRÈS celle d'une frappe récente et réafficher des résultats qui ne
  // correspondaient plus au champ de recherche (réponses hors ordre).
  const searchSeqRef = useRef(0);
  // Le serveur rend déjà la première page : pas de refetch identique au montage.
  const skipInitialFetchRef = useRef(true);
  useEffect(() => {
    if (skipInitialFetchRef.current) {
      skipInitialFetchRef.current = false;
      if (!searchTerm) {
        return;
      }
    }
    const seq = ++searchSeqRef.current;
    const delayDebounceFn = setTimeout(async () => {
        if (!currentStoreId) return;
        if (seq !== searchSeqRef.current) return;
        setIsSearching(true);
        try {
            const res = await getCustomersAction(currentStoreId, 0, 10, searchTerm);
            if (seq !== searchSeqRef.current) return;
            if (res.success && res.customers) {
                setLocalCustomers(res.customers as unknown as Customer[]);
                setOffset(res.customers.length);
                setHasMore(res.hasMore || false);
            }
        } catch (err) {
            if (seq !== searchSeqRef.current) return;
            console.error('Error searching customers:', err);
            showToast('Erreur lors de la recherche', 'error');
        } finally {
            if (seq === searchSeqRef.current) setIsSearching(false);
        }
    }, 500);

    return () => clearTimeout(delayDebounceFn);
  }, [searchTerm, currentStoreId]);

  // Sync with server updates
  useEffect(() => {
    setLocalCustomers(initialCustomers);
    setOffset(initialCustomers.length);
    setHasMore((initialCustomers.length || 0) >= 10);
  }, [initialCustomers]);

  const handleLoadMore = async () => {
    if (isLoadingMore || !hasMore || !currentStoreId) return;
    setIsLoadingMore(true);
    try {
      const res = await getCustomersAction(currentStoreId, offset, 10, searchTerm);
      if (res.success && res.customers) {
          setLocalCustomers(prev => [...prev, ...(res.customers as unknown as Customer[])]);
          setOffset(prev => prev + (res.customers?.length || 0));
          setHasMore(res.hasMore || false);
      }
    } catch (err) {
      console.error('Error loading more customers:', err);
      showToast('Erreur lors du chargement', 'error');
    } finally {
      setIsLoadingMore(false);
    }
  };

  const isSeller = userRole === 'SELLER';

  const getSegment = (customer: Customer) => {
    const isVIP = (customer.totalSpent || 0) >= 500000;
    const lastOrder = customer.lastOrderDate ? new Date(customer.lastOrderDate) : null;
    const oneMonthAgo = new Date();
    oneMonthAgo.setMonth(oneMonthAgo.getMonth() - 1);
    const isInactive = lastOrder && lastOrder < oneMonthAgo;

    return { isVIP, isInactive };
  };

  // Form state
  const [formData, setFormData] = useState<Partial<Customer>>({
    id: '',
    name: '',
    phone: '',
    address: '',
    totalSpent: 0,
    ordersCount: 0
  });

  /** Export CSV des clients (dépenses décroissantes). */
  const handleExportCustomersCsv = async () => {
    if (!currentStoreId || isExportingCsv) return;
    setIsExportingCsv(true);
    try {
      const result = await exportCustomersCsvAction(currentStoreId);
      if (!result.success) {
        showToast(result.error || 'Export impossible pour le moment.', 'error');
        return;
      }
      downloadCsv(result.csv, result.filename);
      showToast(`${result.count} client${result.count > 1 ? 's' : ''} exporté${result.count > 1 ? 's' : ''} (CSV).`, 'success');
    } finally {
      setIsExportingCsv(false);
    }
  };

  const filteredCustomers = useMemo(() => {
    const result = [...localCustomers].filter(c => {
      if (activeSegment === 'all') return true;
      const { isVIP, isInactive } = getSegment(c);
      if (activeSegment === 'vip') return isVIP;
      if (activeSegment === 'inactive') return isInactive;
      return true;
    });

    // Client sorting on current page is OK for simple UI but maybe we should paginate on server with sorting?
    // For now keep client sorting for the loaded batch as requested.

    // Sorting logic
    result.sort((a, b) => {
      const aValue = a[sortConfig.key];
      const bValue = b[sortConfig.key];

      if (aValue === undefined || bValue === undefined) return 0;

      if (typeof aValue === 'string' && typeof bValue === 'string') {
        return sortConfig.direction === 'asc' 
          ? aValue.localeCompare(bValue) 
          : bValue.localeCompare(aValue);
      }

      const numA = Number(aValue) || 0;
      const numB = Number(bValue) || 0;

      return sortConfig.direction === 'asc' ? numA - numB : numB - numA;
    });

    return result;
  }, [localCustomers, activeSegment, sortConfig]);

  const handleSort = (key: keyof Customer) => {
    setSortConfig(prev => ({
      key,
      direction: prev.key === key && prev.direction === 'desc' ? 'asc' : 'desc'
    }));
  };

  const getSortIcon = (key: keyof Customer) => {
    if (sortConfig.key !== key) return <ArrowUpDown size={14} className="text-gray-300" />;
    return sortConfig.direction === 'asc' ? <ArrowUp size={14} className="text-brand" /> : <ArrowDown size={14} className="text-brand" />;
  };

  const handleOpenModal = (customer?: Customer) => {
    if (customer) {
      setEditingCustomer(customer);
      setFormData(customer);
    } else {
      setEditingCustomer(null);
      setFormData({
        name: '',
        phone: '',
        totalSpent: 0,
        ordersCount: 0
      });
    }
    setIsModalOpen(true);
  };

  const handleDelete = (id: string, name?: string) => {
    setDeleteConfirm({
      isOpen: true,
      id,
      name: name || 'ce client',
      isBulk: false,
    });
  };

  const handleBulkDelete = () => {
    if (selectedIds.size === 0) return;
    setDeleteConfirm({
      isOpen: true,
      count: selectedIds.size,
      isBulk: true,
    });
  };

  const confirmDelete = async () => {
    if (!deleteConfirm.isOpen) return;
    setDeleteConfirm(prev => ({ ...prev, isLoading: true }));
    try {
      if (deleteConfirm.isBulk) {
        const ids = Array.from(selectedIds);
        const res = onBulkDeleteCustomers
          ? await onBulkDeleteCustomers(ids)
          : await bulkDeleteCustomersAction(ids);
        if (res && !res.success) {
          showToast(res.error || "Erreur lors de la suppression", 'error');
          return;
        }
        showToast(`${selectedIds.size} clients supprimés`, 'info');
        setSelectedIds(new Set());
      } else if (deleteConfirm.id) {
        const id = deleteConfirm.id;
        const res = onDeleteCustomer
          ? await onDeleteCustomer(id)
          : await deleteCustomerAction(id);
        if (res && !res.success) {
          showToast(res.error || "Erreur lors de la suppression", 'error');
          return;
        }
        showToast("Client supprimé", 'info');
        setSelectedIds(prev => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }
    } catch (err) {
      console.error(err);
      showToast("Erreur lors de la suppression", 'error');
    } finally {
      setDeleteConfirm({ isOpen: false });
    }
  };

  const toggleSelectAll = () => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      const allSelected = filteredCustomers.every(customer => next.has(customer.id));
      filteredCustomers.forEach(customer => allSelected ? next.delete(customer.id) : next.add(customer.id));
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      const customerData = editingCustomer ? { ...editingCustomer, ...formData } : formData;

      if (onSaveCustomer) {
        const res = await onSaveCustomer(customerData as Customer);
        if (res && !res.success) {
          showToast(res.error || "Erreur lors de l'enregistrement", 'error');
          return;
        }
      } else {
        const storeId = currentStoreId || (localCustomers[0] as unknown as { store_id?: string })?.store_id;
        if (!storeId) {
          showToast("Boutique introuvable", 'error');
          return;
        }
        const res = await saveCustomerAction(customerData as Customer, storeId);
        if (!res.success) {
          showToast(res.error || "Erreur lors de l'enregistrement", 'error');
          return;
        }
      }
      showToast(editingCustomer ? "Client mis à jour" : "Client ajouté", 'success');
      setIsModalOpen(false);
    } catch (err) {
      console.error(err);
      showToast("Erreur lors de l'enregistrement", 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-grow flex-col overflow-y-auto bg-[#f8f7f4] px-0 py-3 sm:p-6 xl:p-8">
      <div className="mx-auto w-full max-w-[1440px] space-y-3 sm:space-y-5 pb-20">
        <header className="flex flex-wrap items-end justify-between gap-2 px-3 sm:gap-4 sm:px-0">
          <div><p className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#2e3236]"><span className="h-px w-5 bg-[#444444]" /> Votre clientèle</p><h1 className="text-xl font-semibold tracking-tight text-stone-900 sm:text-3xl">Clients</h1><p className="mt-1.5 text-sm text-stone-500">Retrouvez vos contacts et suivez leurs achats.</p></div>
          <div className="flex flex-wrap gap-2"><button onClick={handleExportCustomersCsv} disabled={isExportingCsv} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-200 bg-white px-4 text-sm font-semibold text-stone-700 shadow-sm hover:border-[#e5e5e5] hover:text-[#2e3236] disabled:opacity-50">{isExportingCsv ? <Loader2 size={16} className="animate-spin spinner-always" /> : <Download size={16} />} Exporter en CSV</button>{permissions.canManageCustomers && <button onClick={() => handleOpenModal()} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#2e3236] px-4 text-sm font-semibold text-white shadow-sm hover:bg-[#454b52]"><Plus size={17} /> Nouveau client</button>}</div>
        </header>
        <section aria-label="Liste des clients" className="overflow-hidden rounded-2xl border border-stone-200/80 bg-white shadow-[0_8px_28px_rgba(41,37,36,0.04)] sm:rounded-3xl">
          <div className="space-y-3 border-b border-stone-100 p-3 sm:space-y-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-base font-semibold text-stone-900">Vos clients</h2><p className="mt-1 text-xs text-stone-500">Gérez vos contacts et consultez leur activité. Les segments et le tri concernent les clients chargés.</p></div><span className="rounded-full bg-stone-100 px-3 py-1.5 text-xs font-semibold text-stone-600">{filteredCustomers.length} affiché{filteredCustomers.length > 1 ? 's' : ''}</span></div>
            <div className="relative"><Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" /><input type="search" aria-label="Rechercher un client" value={searchTerm} onChange={e => setSearchTerm(e.target.value)} placeholder="Rechercher par nom ou téléphone..." className="h-11 w-full rounded-xl border border-stone-200 bg-stone-50/70 pl-10 pr-10 text-sm text-stone-900 outline-none placeholder:text-stone-400 focus:border-[#d4d4d4] focus:ring-2 focus:ring-black/10" />{isSearching && <Loader2 size={16} className="absolute right-3 top-3.5 animate-spin spinner-always text-[#2e3236]" />}</div>
            <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex gap-2 overflow-x-auto" aria-label="Filtrer les clients">{segments.map(segment => <button key={segment.id} type="button" aria-pressed={activeSegment === segment.id} onClick={() => { setActiveSegment(segment.id); setSelectedIds(new Set()); }} className={`min-h-10 whitespace-nowrap rounded-xl px-4 text-xs font-semibold transition ${activeSegment === segment.id ? 'bg-stone-900 text-white' : 'bg-stone-50 text-stone-600 hover:bg-stone-100'}`}>{segment.label}</button>)}</div><div className="flex flex-wrap items-center gap-2"><span className="text-xs font-medium text-stone-400">Trier les clients chargés :</span>{sortOptions.map(sort => <button key={sort.key} onClick={() => handleSort(sort.key)} className={`inline-flex min-h-9 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold ${sortConfig.key === sort.key ? 'border-stone-300 bg-stone-100 text-stone-800' : 'border-stone-200 text-stone-600 hover:bg-stone-50'}`}>{sort.label} {getSortIcon(sort.key)}</button>)}</div></div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 px-4 py-3 sm:px-6"><label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-500"><input type="checkbox" aria-label="Sélectionner les clients affichés" checked={filteredCustomers.length > 0 && filteredCustomers.every(c => selectedIds.has(c.id))} onChange={toggleSelectAll} className="h-4 w-4 rounded border-stone-300 accent-[#2e3236]" />{selectedIds.size ? `${selectedIds.size} sélectionné${selectedIds.size > 1 ? 's' : ''}` : 'Sélectionner les clients affichés'}</label>{selectedIds.size > 0 && permissions.canManageCustomers && !isSeller && <button onClick={handleBulkDelete} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-red-100 bg-red-50 px-3 text-xs font-semibold text-red-600 hover:bg-red-100"><Trash2 size={14} /> Supprimer ({selectedIds.size})</button>}</div>
          {filteredCustomers.length === 0 ? <div className="flex flex-col items-center px-6 py-20 text-center"><div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-stone-100 text-stone-400">{isSearching ? <Loader2 size={24} className="animate-spin spinner-always" /> : <Users size={24} />}</div><p className="mt-4 text-sm font-semibold text-stone-800">{isSearching ? 'Recherche en cours…' : 'Aucun client trouvé'}</p><p className="mt-1 text-sm text-stone-500">{isSearching ? 'Chargement de vos clients.' : 'Essayez une autre recherche ou modifiez vos filtres.'}</p></div> : <div className="divide-y divide-stone-100">{filteredCustomers.map(customer => {
            const { isVIP, isInactive } = getSegment(customer);
            return <article key={customer.id} className={`flex items-start gap-3 px-3 py-3 sm:py-4 sm:items-center sm:gap-4 sm:px-6 ${selectedIds.has(customer.id) ? 'bg-stone-100/70' : 'hover:bg-stone-50/70'}`}>
              <label className="mt-1 shrink-0 sm:mt-0"><span className="sr-only">Sélectionner {customer.name}</span><input type="checkbox" checked={selectedIds.has(customer.id)} onChange={() => toggleSelect(customer.id)} className="h-4 w-4 rounded border-stone-300 accent-[#2e3236]" /></label>
              <div className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-stone-100 text-sm font-semibold text-stone-700 sm:flex">{customer.name.trim().split(/\s+/).slice(0, 2).map(n => n[0]).join('').toUpperCase()}</div>
              <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="break-words text-xs font-semibold text-stone-900 sm:text-sm">{customer.name}</h3>{isVIP && <span className="site-badge rounded-md bg-amber-50 text-[11px] font-semibold text-amber-700"><Star size={11} fill="currentColor" /> VIP</span>}{isInactive && <span className="site-badge rounded-md bg-stone-100 text-[11px] font-semibold text-stone-600">Inactif</span>}</div><p className="mt-1.5 flex items-center gap-1.5 text-xs text-stone-500"><Phone size={13} className="shrink-0 text-stone-400" /> {customer.phone ? formatPhoneNumber(customer.phone) : 'Téléphone non renseigné'}</p><div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-stone-500 sm:hidden"><span>{customer.ordersCount || 0} commande{(customer.ordersCount || 0) > 1 ? 's' : ''}</span><span className="font-semibold text-stone-800">{formatCurrency(customer.totalSpent || 0)} dépensés</span></div></div>
              <><div className="hidden w-24 shrink-0 text-left sm:block"><p className="text-[11px] text-stone-400">Commandes</p><p className="mt-1 text-sm font-semibold text-stone-800">{customer.ordersCount || 0}</p></div><div className="hidden w-32 shrink-0 text-right sm:block"><p className="text-[11px] text-stone-400">Total dépensé</p><p className="mt-1 whitespace-nowrap text-sm font-semibold text-stone-900">{formatCurrency(customer.totalSpent || 0)}</p></div></>
              {permissions.canManageCustomers && !isSeller && <div className="flex shrink-0 items-center gap-0.5 sm:ml-2"><button onClick={() => handleOpenModal(customer)} aria-label={`Modifier ${customer.name}`} className="rounded-lg p-2.5 text-stone-500 hover:bg-stone-100 hover:text-stone-900"><Edit size={16} /></button><button onClick={() => handleDelete(customer.id, customer.name)} aria-label={`Supprimer ${customer.name}`} className="rounded-lg p-2.5 text-stone-400 hover:bg-red-50 hover:text-red-600"><Trash2 size={16} /></button></div>}
            </article>;
          })}</div>}
          {hasMore && <div className="flex justify-center border-t border-stone-100 p-5"><button onClick={handleLoadMore} disabled={isLoadingMore} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-200 px-5 text-sm font-semibold text-stone-700 hover:border-[#d4d4d4] hover:text-[#2e3236] disabled:opacity-50">{isLoadingMore ? <Loader2 size={16} className="animate-spin spinner-always" /> : <Plus size={16} />}{isLoadingMore ? 'Chargement...' : 'Voir plus de clients'}</button></div>}
        </section>

        {isDigitalStore && (
          <section aria-label="Acheteurs de fichiers" className="overflow-hidden rounded-2xl border border-stone-200/80 bg-white shadow-[0_8px_28px_rgba(41,37,36,0.04)] sm:rounded-3xl">
            <div className="space-y-3 border-b border-stone-100 p-3 sm:space-y-4 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900"><FileText size={16} className="text-[#2e3236]" /> Acheteurs de fichiers</h2>
                  <p className="mt-1 text-xs text-stone-500">Reconstitués depuis les commandes : un acheteur de fichier laisse un e-mail, pas un téléphone.</p>
                </div>
                <span className="rounded-full bg-stone-100 px-3 py-1.5 text-xs font-semibold text-stone-600">{filteredBuyers.length}</span>
              </div>
              <div className="relative">
                <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" />
                <input
                  type="search"
                  aria-label="Rechercher un acheteur par e-mail"
                  value={buyerSearch}
                  onChange={e => setBuyerSearch(e.target.value)}
                  placeholder="Rechercher par e-mail ou par nom…"
                  className="h-11 w-full rounded-xl border border-stone-200 bg-stone-50/70 pl-10 pr-10 text-sm text-stone-900 outline-none placeholder:text-stone-400 focus:border-[#d4d4d4] focus:ring-2 focus:ring-black/10"
                />
                {loadingBuyers && <Loader2 size={16} className="absolute right-3 top-3.5 animate-spin spinner-always text-[#2e3236]" />}
              </div>
            </div>
            {filteredBuyers.length === 0 ? (
              <div className="flex flex-col items-center px-6 py-14 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-stone-100 text-stone-400">{loadingBuyers ? <Loader2 size={24} className="animate-spin spinner-always" /> : <Mail size={24} />}</div>
                <p className="mt-4 text-sm font-semibold text-stone-800">{loadingBuyers ? 'Chargement des acheteurs…' : 'Aucun acheteur de fichier pour le moment'}</p>
                <p className="mt-1 text-sm text-stone-500">Ils apparaîtront ici dès la première vente d’un fichier.</p>
              </div>
            ) : (
              <div className="divide-y divide-stone-100">
                {filteredBuyers.map(buyer => (
                  <article key={buyer.email} className="flex flex-wrap items-center gap-3 px-3 py-3 hover:bg-stone-50/70 sm:px-6 sm:py-4">
                    <div className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-stone-100 text-sm font-semibold text-stone-700 sm:flex">{buyer.name.trim().charAt(0).toUpperCase()}</div>
                    <div className="min-w-0 flex-1">
                      <h3 className="break-words text-xs font-semibold text-stone-900 sm:text-sm">{buyer.name}</h3>
                      <p className="mt-1 flex items-center gap-1.5 break-all text-xs text-stone-500"><Mail size={13} className="shrink-0 text-stone-400" /> {buyer.email}</p>
                    </div>
                    <div className="w-24 shrink-0 text-left">
                      <p className="text-[11px] text-stone-400">Fichiers</p>
                      <p className="mt-1 text-sm font-semibold text-stone-800">{buyer.filesCount}</p>
                    </div>
                    <div className="w-28 shrink-0 text-left">
                      <p className="text-[11px] text-stone-400">Téléchargés</p>
                      <p className="mt-1 text-sm font-semibold text-stone-800">{buyer.downloads}</p>
                    </div>
                    <div className="w-32 shrink-0 text-right">
                      <p className="text-[11px] text-stone-400">Total dépensé</p>
                      <p className="mt-1 whitespace-nowrap text-sm font-semibold text-stone-900">{formatCurrency(buyer.totalSpent)}</p>
                    </div>
                    <div className="w-28 shrink-0 text-right">
                      <p className="text-[11px] text-stone-400">Dernier achat</p>
                      <p className="mt-1 whitespace-nowrap text-xs font-semibold text-stone-700">{buyer.lastOrderDate ? new Date(buyer.lastOrderDate).toLocaleDateString('fr-FR') : '—'}</p>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
      </div>

      {/* Modal Client */}
      {isModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div role="dialog" aria-modal="true" aria-labelledby="customer-form-title" className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-y-auto rounded-3xl bg-white shadow-2xl">
            <div className="px-3 md:px-6 py-3 md:py-6 border-b border-gray-100 flex items-center justify-between bg-white">
              <h2 id="customer-form-title" className="text-base md:text-xl font-semibold text-gray-900 tracking-tight whitespace-nowrap">{editingCustomer ? 'Modifier Client' : 'Nouveau Client'}</h2>
              <button type="button" aria-label="Fermer" onClick={() => setIsModalOpen(false)} className="text-gray-400 hover:text-gray-600 transition-colors p-1.5 md:p-2 hover:bg-gray-50 rounded-full">
                <X size={18} className="md:size-6" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-3 md:p-6 space-y-4 md:space-y-5">
              <div>
                <label className="block text-[10px] font-semibold text-gray-400 uppercase tracking-widest mb-1.5">Nom Complet</label>
                <input
                  required
                  type="text"
                  value={formData.name}
                  onChange={e => setFormData({ ...formData, name: e.target.value })}
                  className="w-full px-3 md:px-4 py-2.5 md:py-3 bg-gray-50 border border-gray-100 rounded-xl md:rounded-2xl text-xs md:text-sm focus:ring-4 focus:ring-black/5 focus:border-brand focus:outline-none transition-all"
                />
              </div>
              <div className="grid grid-cols-1 gap-4">
                <div>
                  <label className="block text-[10px] font-semibold text-gray-400 uppercase tracking-widest mb-1.5">Téléphone</label>
                  <PhoneInput
                    required
                    value={formData.phone || ''}
                    onChange={(val) => setFormData({ ...formData, phone: val })}
                  />
                </div>
              </div>

              <div className="flex gap-2.5 pt-4">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="flex-grow py-2.5 md:py-4 border border-gray-100 rounded-xl md:rounded-2xl font-semibold text-[10px] md:text-sm text-gray-500 hover:bg-gray-50 transition-all active:scale-95 whitespace-nowrap"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex-grow py-2.5 md:py-4 bg-brand text-white font-semibold rounded-xl md:rounded-2xl text-[10px] md:text-sm hover:bg-brand-hover disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-xl shadow-black/10 active:scale-95 whitespace-nowrap flex items-center justify-center gap-2"
                >
                  {isSubmitting && <Loader2 size={16} className="animate-spin spinner-always" />}
                  {isSubmitting ? 'Enregistrement...' : (editingCustomer ? 'Actualiser' : 'Enregistrer')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Toast Notification */}
      {toast.type && (
        <div className={`fixed bottom-[88px] left-1/2 -translate-x-1/2 z-[200] px-5 py-3 rounded-2xl shadow-2xl animate-slide-up flex items-center gap-2.5 border max-w-[90vw] ${
          toast.type === 'success' ? 'bg-green-600 text-white border-green-500' : 
          toast.type === 'error' ? 'bg-red-600 text-white border-red-500' : 'bg-gray-800 text-white border-gray-700'
        }`}>
          <span className="text-xs md:text-sm font-semibold tracking-tight whitespace-nowrap">{toast.message}</span>
        </div>
      )}

      {/* Confirmation Modal */}
      <ConfirmationModal
        isOpen={deleteConfirm.isOpen}
        onClose={() => setDeleteConfirm({ isOpen: false })}
        onConfirm={confirmDelete}
        isLoading={deleteConfirm.isLoading}
        title={deleteConfirm.isBulk ? 'Supprimer les clients' : 'Supprimer ce client'}
        message={
          deleteConfirm.isBulk
            ? `Êtes-vous sûr de vouloir supprimer définitivement ${deleteConfirm.count || selectedIds.size} client${(deleteConfirm.count || selectedIds.size) > 1 ? 's' : ''} ? Cette action est irréversible.`
            : `Êtes-vous sûr de vouloir supprimer ${deleteConfirm.name || 'ce client'} ? Toutes les informations associées seront effacées.`
        }
        confirmText={deleteConfirm.isBulk ? `Supprimer (${deleteConfirm.count || selectedIds.size})` : 'Supprimer'}
        cancelText="Annuler"
        type="danger"
      />
    </div>
  );
};

export default CustomersView;

