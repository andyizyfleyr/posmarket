'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from '@/components/RouterPolyfill';
import { ArrowDownRight, ArrowRight, ArrowUpRight, BarChart2, CalendarDays, Eye, Flame, Package, ShoppingBag, TriangleAlert, Wallet, Zap } from 'lucide-react';
import ProductImage from '@/components/ProductImage';
import { Order, Product, StaffRole, StaffPermissions } from '@/types';
import { formatCurrency, formatNumber } from '@/utils';

interface DashboardViewProps {
  orders: Order[];
  products: Product[];
  userRole?: StaffRole;
  permissions: StaffPermissions;
  userName?: string;
  userAvatarUrl?: string | null;
  store?: { id: string; name?: string; business_type?: 'shopping' | 'food'; views?: number; [key: string]: unknown };
}

const localDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const fromLocalDate = (value: string) => { const [year, month, day] = value.split('-').map(Number); return new Date(year, month - 1, day); };
const productVertical = (product?: Product | null) => {
  const raw = product as (Product & { business_type?: string; main_category?: string }) | null | undefined;
  return raw?.businessType || raw?.business_type || ((raw?.mainCategory || raw?.main_category) === 'Restauration & Livraison Rapide' ? 'food' : 'shopping');
};

const DashboardView: React.FC<DashboardViewProps> = ({ orders, products, permissions, userName, store }) => {
  const router = useRouter();
  const [startDate, setStartDate] = useState(() => { const date = new Date(); date.setDate(date.getDate() - 89); return localDate(date); });
  const [endDate, setEndDate] = useState(() => localDate(new Date()));
  const [selectedVertical, setSelectedVertical] = useState<'all' | 'shopping' | 'food'>(store?.business_type || 'all');
  const [preset, setPreset] = useState('90');
  React.useEffect(() => { setSelectedVertical(store?.business_type || 'all'); }, [store?.business_type]);

  const applyPreset = (days: number) => {
    const end = new Date();
    const start = new Date(end);
    start.setDate(start.getDate() - (days - 1));
    setStartDate(localDate(start)); setEndDate(localDate(end)); setPreset(String(days));
  };

  const data = useMemo(() => {
    const start = fromLocalDate(startDate);
    const endExclusive = fromLocalDate(endDate);
    endExclusive.setDate(endExclusive.getDate() + 1);
    const length = Math.max(1, endExclusive.getTime() - start.getTime());
    const prevStart = new Date(start.getTime() - length);
    const matches = (order: Order) => selectedVertical === 'all' || (order.items || []).some(item => productVertical(item.product) === selectedVertical);
    const current = orders.filter(order => { const date = new Date(order.date); return date >= start && date < endExclusive && matches(order); });
    const previous = orders.filter(order => { const date = new Date(order.date); return date >= prevStart && date < start && matches(order); });
    const sum = (list: Order[]) => list.reduce((total, order) => total + (Number(order.total) || 0), 0);
    const revenue = sum(current), prevRevenue = sum(previous);
    const basket = current.length ? revenue / current.length : 0;
    const prevBasket = previous.length ? prevRevenue / previous.length : 0;
    const trend = (value: number, before: number) => before ? Math.round((value - before) / before * 100) : null;
    const buckets = Math.min(10, Math.max(1, Math.ceil(length / 86400000)));
    const chart = Array.from({ length: buckets }, (_, index) => {
      const from = start.getTime() + length * index / buckets;
      const to = start.getTime() + length * (index + 1) / buckets;
      return { label: new Date(from).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }), value: current.reduce((total, order) => { const date = new Date(order.date).getTime(); return date >= from && date < to ? total + (Number(order.total) || 0) : total; }, 0) };
    });
    const sales: Record<string, number> = {};
    current.forEach(order => (order.items || []).forEach(item => { if (item.product?.id && (selectedVertical === 'all' || productVertical(item.product) === selectedVertical)) sales[item.product.id] = (sales[item.product.id] || 0) + (item.quantity || 0); }));
    const matchingProducts = products.filter(product => selectedVertical === 'all' || productVertical(product) === selectedVertical);
    const topSelling = matchingProducts.map(product => ({ ...product, sold: sales[product.id] || 0 })).filter(product => product.sold > 0).sort((a, b) => b.sold - a.sold).slice(0, 5);
    const mostVisited = [...matchingProducts].filter(product => (product.views || 0) > 0).sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 5);
    const settings = store?.settings as { lowStockThreshold?: number } | undefined;
    const defaultThreshold = typeof settings?.lowStockThreshold === 'number' && settings.lowStockThreshold >= 0 ? settings.lowStockThreshold : 10;
    const lowStock = matchingProducts.filter(product => store?.business_type === 'food' ? product.stock === 0 : product.stock < (typeof product.lowStockThreshold === 'number' && product.lowStockThreshold >= 0 ? product.lowStockThreshold : defaultThreshold)).sort((a, b) => a.stock - b.stock).slice(0, 5);
    return { revenue, count: current.length, basket, revenueTrend: trend(revenue, prevRevenue), countTrend: trend(current.length, previous.length), basketTrend: trend(basket, prevBasket), chart, topSelling, mostVisited, lowStock, traffic: (store?.views || 0) + products.reduce((total, product) => total + (product.views || 0), 0) };
  }, [orders, products, startDate, endDate, selectedVertical, store]);

  const cards = [
    { title: 'Ventes', value: formatCurrency(data.revenue), icon: Wallet, trend: data.revenueTrend, note: 'sur la période' },
    { title: 'Commandes', value: formatNumber(data.count), icon: ShoppingBag, trend: data.countTrend, note: 'sur la période' },
    { title: 'Panier moyen', value: formatCurrency(data.basket), icon: Zap, trend: data.basketTrend, note: 'sur la période' },
    { title: 'Vues boutique et produits', value: formatNumber(data.traffic), icon: Eye, trend: null, note: 'cumulées' },
  ];
  const chartMax = Math.max(...data.chart.map(point => point.value), 0);
  const panelClass = 'min-w-0 rounded-2xl border border-stone-200/80 bg-white p-4 shadow-[0_8px_28px_rgba(41,37,36,0.04)] sm:p-6';

  return <div className="min-h-0 flex-grow overflow-y-auto bg-[#f8f7f4] p-4 sm:p-6 xl:p-8">
    <div className="mx-auto w-full max-w-[1440px] space-y-5 pb-16">
      <header className="flex flex-wrap items-end justify-between gap-4"><div><p className="mb-2 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-orange-600"><span className="h-px w-5 bg-orange-400" /> Vue d’ensemble</p><h1 className="break-words text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">Bonjour, {userName || 'bienvenue'}</h1><p className="mt-1.5 text-sm text-stone-500">Suivez l’activité de votre commerce en un coup d’œil.</p></div><button type="button" onClick={() => router.push('/orders')} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-200 bg-white px-4 text-sm font-bold text-stone-700 hover:border-orange-200 hover:text-orange-600">Voir les commandes <ArrowRight size={16} /></button></header>
      <section aria-label="Période d’analyse" className="rounded-2xl border border-stone-200/80 bg-white p-4 shadow-sm sm:p-5"><div className="flex flex-wrap items-end justify-between gap-4"><div><div className="flex items-center gap-2 text-sm font-bold text-stone-900"><CalendarDays size={17} className="text-orange-600" /> Période d’analyse</div><p className="mt-1 text-xs text-stone-500">Les ventes et commandes concernent la période sélectionnée.</p></div><div className="flex flex-wrap gap-1.5">{[{ days: 1, label: 'Aujourd’hui' }, { days: 7, label: '7 jours' }, { days: 30, label: '30 jours' }, { days: 90, label: '90 jours' }].map(option => <button key={option.days} type="button" aria-pressed={preset === String(option.days)} onClick={() => applyPreset(option.days)} className={`min-h-9 rounded-lg px-3 text-xs font-bold ${preset === String(option.days) ? 'bg-stone-900 text-white' : 'bg-stone-50 text-stone-600 hover:bg-stone-100'}`}>{option.label}</button>)}</div></div><div className="mt-4 flex flex-wrap items-end gap-3"><label className="flex min-w-0 flex-1 flex-col gap-1.5 text-xs font-semibold text-stone-600 sm:flex-none">Du<input type="date" value={startDate} max={endDate} onChange={event => { if (event.target.value) { setStartDate(event.target.value); setPreset('custom'); } }} className="h-10 min-w-0 rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-700 outline-none focus:border-orange-400" /></label><label className="flex min-w-0 flex-1 flex-col gap-1.5 text-xs font-semibold text-stone-600 sm:flex-none">Au<input type="date" value={endDate} min={startDate} max={localDate(new Date())} onChange={event => { if (event.target.value) { setEndDate(event.target.value); setPreset('custom'); } }} className="h-10 min-w-0 rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-700 outline-none focus:border-orange-400" /></label>{!store?.business_type && <label className="flex flex-col gap-1.5 text-xs font-semibold text-stone-600">Flux<select value={selectedVertical} onChange={event => setSelectedVertical(event.target.value as 'all' | 'shopping' | 'food')} className="h-10 rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-700"><option value="all">Tous</option><option value="shopping">Shop</option><option value="food">Resto</option></select></label>}</div><p className="mt-3 text-xs leading-relaxed text-stone-400">Calculs établis à partir des 100 dernières commandes chargées, tous statuts confondus. Les vues sont cumulées. Pour un flux, les commandes mixtes sont comptées en totalité.</p></section>
      <section id="tour-dashboard-stats" aria-label="Indicateurs clés" className="grid grid-cols-2 gap-3 xl:grid-cols-4">{cards.map(card => <article key={card.title} className="min-w-0 rounded-2xl border border-stone-200/80 bg-white p-4 shadow-sm sm:p-5"><div className="flex items-start justify-between gap-2"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-600"><card.icon size={19} /></span>{card.trend !== null && <span title="Comparaison avec la période précédente" className={`inline-flex items-center gap-0.5 rounded-lg px-1.5 py-1 text-[11px] font-bold ${card.trend >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>{card.trend >= 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}{Math.abs(card.trend)}%</span>}</div><p className="mt-4 text-xs font-semibold text-stone-500">{card.title}</p><p className="mt-1 break-words text-lg font-extrabold tracking-tight text-stone-900 sm:text-2xl">{card.value}</p><p className="mt-1 text-[11px] text-stone-400">{card.note}</p></article>)}</section>
      {permissions.canViewReports && <section className={panelClass}><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="flex items-center gap-2 text-base font-extrabold text-stone-900"><BarChart2 size={19} className="text-orange-600" /> Évolution des ventes</h2><p className="mt-1 text-xs text-stone-500">Montant des commandes par intervalle sur la période choisie.</p></div><span className="rounded-lg bg-stone-50 px-3 py-1.5 text-xs font-semibold text-stone-500">Total : {formatCurrency(data.revenue)}</span></div><div className="mt-6 flex h-48 items-end gap-2 border-b border-stone-200 sm:h-56 sm:gap-4" role="img" aria-label={`Évolution des ventes, total ${formatCurrency(data.revenue)}`}>
        {data.chart.map((point, index) => <div key={`${point.label}-${index}`} className="group flex h-full min-w-0 flex-1 flex-col justify-end" title={`${point.label} : ${formatCurrency(point.value)}`}><div className="flex min-h-0 flex-1 items-end"><div className={`w-full rounded-t-md ${point.value > 0 ? 'bg-orange-400 group-hover:bg-orange-600' : 'bg-stone-100'}`} style={{ height: point.value > 0 ? `${Math.max(3, point.value / chartMax * 100)}%` : '3px' }} /></div><span className="mt-2 truncate text-center text-[10px] text-stone-400 sm:text-xs">{point.label}</span></div>)}
      </div>{!chartMax && <p className="mt-3 text-xs text-stone-400">Aucune vente sur cette période.</p>}</section>}
      <div className="grid gap-4 lg:grid-cols-3"><section className={panelClass}><div className="mb-4 flex items-center justify-between gap-2"><div><h2 className="flex items-center gap-2 text-base font-extrabold text-stone-900"><Flame size={18} className="text-orange-600" /> Meilleures ventes</h2><p className="mt-1 text-xs text-stone-500">Quantités sur la période</p></div></div>{data.topSelling.length ? <div className="space-y-3">{data.topSelling.map(product => <button key={product.id} onClick={() => router.push(`/product/${product.id}`)} className="flex w-full items-center gap-3 rounded-xl text-left hover:bg-stone-50"><span className="h-10 w-10 shrink-0"><ProductImage src={product.image} alt={product.name} sizes="40px" containerClassName="rounded-lg" /></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-stone-800">{product.name}</span><span className="block truncate text-xs text-stone-400">{product.category}</span></span><span className="shrink-0 text-xs font-bold text-orange-700">{formatNumber(product.sold)} vendus</span></button>)}</div> : <p className="py-8 text-center text-sm text-stone-400">Aucune vente sur cette période.</p>}</section>
      <section className={panelClass}><div className="mb-4"><h2 className="flex items-center gap-2 text-base font-extrabold text-stone-900"><Eye size={18} className="text-blue-600" /> Produits les plus vus</h2><p className="mt-1 text-xs text-stone-500">Vues cumulées</p></div>{data.mostVisited.length ? <div className="space-y-3">{data.mostVisited.map(product => <button key={product.id} onClick={() => router.push(`/product/${product.id}`)} className="flex w-full items-center gap-3 rounded-xl text-left hover:bg-stone-50"><span className="h-10 w-10 shrink-0"><ProductImage src={product.image} alt={product.name} sizes="40px" containerClassName="rounded-lg" /></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-stone-800">{product.name}</span><span className="block text-xs text-stone-400">{formatCurrency(product.price)}</span></span><span className="shrink-0 text-xs font-bold text-blue-700">{formatNumber(product.views || 0)} vues</span></button>)}</div> : <p className="py-8 text-center text-sm text-stone-400">Aucune visite enregistrée.</p>}</section>
      <section className={panelClass}><div className="mb-4 flex items-start justify-between gap-2"><div><h2 className="flex items-center gap-2 text-base font-extrabold text-stone-900"><TriangleAlert size={18} className="text-amber-600" /> {store?.business_type === 'food' ? 'Plats en pause' : 'Alertes de stock'}</h2><p className="mt-1 text-xs text-stone-500">{store?.business_type === 'food' ? 'Articles indisponibles' : 'Selon vos seuils d’alerte'}</p></div><button type="button" onClick={() => router.push('/inventory')} aria-label="Voir l’inventaire" className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-50 hover:text-orange-600"><ArrowRight size={17} /></button></div>{data.lowStock.length ? <div className="space-y-3">{data.lowStock.map(product => <div key={product.id} className="flex items-center gap-3"><span className="h-10 w-10 shrink-0"><ProductImage src={product.image} alt={product.name} sizes="40px" containerClassName="rounded-lg" /></span><span className="min-w-0 flex-1 truncate text-sm font-semibold text-stone-800">{product.name}</span><span className="shrink-0 rounded-lg bg-amber-50 px-2 py-1 text-xs font-bold text-amber-700">{store?.business_type === 'food' ? 'En pause' : `${product.stock} en stock`}</span></div>)}</div> : <div className="flex flex-col items-center py-7 text-center text-stone-400"><Package size={23} /><p className="mt-2 text-sm">{store?.business_type === 'food' ? 'Aucun plat en pause.' : 'Aucune alerte de stock.'}</p></div>}</section></div>
    </div>
  </div>;
};

export default DashboardView;
