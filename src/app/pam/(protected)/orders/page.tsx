'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  Wallet,
  Search,
  Eye
} from 'lucide-react';
import { getGlobalOrders, getAllStores } from '@/app/actions/admin';
import Loader from '@/components/Loader';
import Pagination from '@/components/Pagination';
import { formatCurrency } from '@/utils';

interface OrderRow {
  id: string;
  store_id?: string | null;
  total?: string | null;
  subtotal?: string | null;
  status?: string | null;
  type?: string | null;
  payment_method?: string | null;
  date?: string | Date | null;
  created_at?: string | Date | null;
  buyer_email?: string | null;
  boosted?: boolean | null;
}

interface StoreRow {
  id: string;
  name?: string | null;
  slug?: string | null;
}

export default function AdminOrdersPage() {
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [stores, setStores] = useState<StoreRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [originFilter, setOriginFilter] = useState<'ALL' | 'REAL' | 'BOOSTED'>('ALL');
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 12;

  const fetchData = async () => {
    const [ordersData, storesData] = await Promise.all([getGlobalOrders(), getAllStores()]);
    setOrders(ordersData);
    setStores(storesData);
    setLoading(false);
  };

  useEffect(() => {
    // Premier chargement : etchData est aussi appelé par les actions.
    // On le décale d'un tick pour que le rendu initial ne soit pas suivi
    // d'un setState synchrone dans le même effet.
    void Promise.resolve().then(fetchData);
  }, []);

  const storeMap = new Map(stores.map(s => [s.id, s]));

  const filtered = orders.filter(o => {
    const term = search.toLowerCase();
    const store = o.store_id ? storeMap.get(o.store_id) : undefined;
    const matchesSearch = !term ||
      o.id?.toLowerCase().includes(term) ||
      store?.name?.toLowerCase().includes(term) ||
      o.buyer_email?.toLowerCase().includes(term);
    const matchesStatus = statusFilter === 'ALL' || o.status === statusFilter;
    const matchesOrigin =
      originFilter === 'ALL' ||
      (originFilter === 'BOOSTED' ? !!o.boosted : !o.boosted);
    return matchesSearch && matchesStatus && matchesOrigin;
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const statusBadge = (status?: string | null) => {
    switch (status) {
      case 'PENDING': return <span className="px-2 py-0.5 bg-yellow-50 text-yellow-600 text-[10px] font-semibold rounded-md border border-yellow-100 uppercase">En attente</span>;
      case 'READY': return <span className="px-2 py-0.5 bg-blue-50 text-blue-600 text-[10px] font-semibold rounded-md border border-blue-100 uppercase">Prête</span>;
      case 'COMPLETED': return <span className="px-2 py-0.5 bg-emerald-50 text-emerald-600 text-[10px] font-semibold rounded-md border border-emerald-100 uppercase">Validée</span>;
      default: return <span className="px-2 py-0.5 bg-gray-50 text-gray-500 text-[10px] font-semibold rounded-md border border-gray-100 uppercase">{status || '—'}</span>;
    }
  };

  if (loading) {
    return <div className="flex-1 flex items-center justify-center min-h-[60vh]"><Loader size="lg" /></div>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl md:text-3xl font-semibold text-gray-900 uppercase tracking-tight">Transactions</h1>
        <p className="text-xs text-gray-400 font-semibold uppercase tracking-widest mt-1">Toutes les commandes de la plateforme ({orders.length})</p>
      </div>

      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
          <input
            type="text"
            placeholder="Chercher une commande, une boutique, un client..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="w-full pl-12 pr-6 py-3 bg-white border border-gray-100 rounded-2xl outline-none focus:ring-2 focus:ring-[#2e3236]/20 placeholder:text-gray-300 text-sm font-semibold text-gray-900 shadow-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
          className="px-4 py-3 bg-white border border-gray-100 rounded-2xl outline-none text-xs font-semibold uppercase tracking-widest text-gray-600 cursor-pointer shadow-sm"
        >
          <option value="ALL">Tous les statuts</option>
          <option value="PENDING">En attente</option>
          <option value="READY">Prête</option>
          <option value="COMPLETED">Validée</option>
        </select>
        <select
          value={originFilter}
          onChange={(e) => { setOriginFilter(e.target.value as 'ALL' | 'REAL' | 'BOOSTED'); setPage(1); }}
          className="px-4 py-3 bg-white border border-gray-100 rounded-2xl outline-none text-xs font-semibold uppercase tracking-widest text-gray-600 cursor-pointer shadow-sm"
        >
          <option value="ALL">Toutes origines</option>
          <option value="REAL">Réelles</option>
          <option value="BOOSTED">Boostées</option>
        </select>
      </div>

      <div className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden">
        {filtered.length === 0 && (
          <div className="p-12 text-center text-gray-400 text-sm font-semibold">Aucune commande trouvée</div>
        )}
        <div className="space-y-4 p-6">
          {paginated.map((o) => {
            const store = o.store_id ? storeMap.get(o.store_id) : undefined;
            const date = o.date || o.created_at;
            return (
              <Link
                key={o.id}
                href={`/pam/orders/${o.id}`}
                className="flex items-center justify-between p-4 bg-gray-50/50 rounded-2xl border border-gray-100 hover:bg-[#f5f5f5]/30 transition-all group"
              >
                <div className="flex items-center gap-4">
                  <div className="w-10 h-10 bg-white rounded-xl flex items-center justify-center text-brand border border-gray-100 shadow-sm">
                    <Wallet size={18} />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-gray-900">#{o.id.split('-')[0]?.toUpperCase()}</p>
                    <p className="text-[10px] font-semibold text-gray-400 uppercase mt-0.5">
                      {store?.name || 'Boutique inconnue'} • {date && new Date(date).toLocaleDateString('fr-FR')}
                    </p>
                    {o.buyer_email && (
                      <p className="text-[10px] font-semibold text-gray-300 lowercase mt-0.5">{o.buyer_email}</p>
                    )}
                  </div>
                </div>
                <div className="text-right space-y-1">
                  <p className="text-xs font-semibold text-gray-900">{formatCurrency(parseFloat(o.total ?? '') || 0)}</p>
                  <div className="flex items-center justify-end gap-1.5">
                    {o.boosted && (
                      <span className="px-2 py-0.5 bg-purple-50 text-purple-600 text-[10px] font-semibold rounded-md border border-purple-100 uppercase">Boostée</span>
                    )}
                    {statusBadge(o.status)}
                  </div>
                </div>
                <Eye size={16} className="text-gray-300 group-hover:text-brand transition-colors" />
              </Link>
            );
          })}
        </div>
      </div>

      <Pagination total={filtered.length} page={safePage} pageSize={PAGE_SIZE} onPageChange={setPage} />
    </div>
  );
}
