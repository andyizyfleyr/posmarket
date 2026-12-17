'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from '@/components/RouterPolyfill';
import { ArrowDownRight, ArrowRight, ArrowUpRight, CalendarDays, Eye, Flame, Package, ShoppingBag, TriangleAlert, Wallet, Zap } from 'lucide-react';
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
  const panelClass = 'min-w-0 rounded-xl border border-[#e4e6eb] bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.06)] sm:p-6';
  const listButton = 'flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-[#f2f2f2] focus-visible:outline-2 focus-visible:outline-[#0866ff]';

  return <div className="min-h-0 flex-grow overflow-y-auto bg-[#f0f2f5] px-3 py-5 sm:px-6 lg:px-8">
    <div className="mx-auto w-full max-w-[1250px] pb-16">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-4 sm:mb-7">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#050505] sm:text-[28px]">Tableau de bord</h1>
          <p className="mt-1 text-sm text-[#65676b]">Bienvenue {userName || ''} · Votre activité en un coup d’œil</p>
        </div>
        <button type="button" onClick={() => router.push('/orders')} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#1877f2] px-4 text-sm font-semibold text-white hover:bg-[#0866ff]">Voir les commandes <ArrowRight size={16} /></button>
      </header>
      <main className="space-y-5">
        <section aria-label="Période d’analyse" className="rounded-xl border border-[#e4e6eb] bg-white px-4 py-3 shadow-sm sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#e7f3ff] text-[#1877f2]"><CalendarDays size={19} /></span><div><h2 className="text-sm font-bold text-[#050505]">Période d’analyse</h2><p className="text-xs text-[#65676b]">{fromLocalDate(startDate).toLocaleDateString('fr-FR')} – {fromLocalDate(endDate).toLocaleDateString('fr-FR')}{selectedVertical !== 'all' ? ` · ${selectedVertical === 'food' ? 'Resto' : 'Shop'}` : ''}</p></div></div>
            <div className="flex flex-wrap gap-1 rounded-lg bg-[#f0f2f5] p-1">{[{ days: 1, label: 'Aujourd’hui' }, { days: 7, label: '7 jours' }, { days: 30, label: '30 jours' }, { days: 90, label: '90 jours' }].map(option => <button key={option.days} type="button" aria-pressed={preset === String(option.days)} onClick={() => applyPreset(option.days)} className={`min-h-9 rounded-md px-3 text-xs font-semibold sm:text-sm ${preset === String(option.days) ? 'bg-white text-[#1877f2] shadow-sm' : 'text-[#65676b] hover:bg-[#e4e6eb]'}`}>{option.label}</button>)}</div>
          </div>
          <details className="mt-2"><summary className="w-fit cursor-pointer text-xs font-semibold text-[#1877f2]">Dates et filtres personnalisés</summary><div className="mt-3 flex flex-wrap items-end gap-3 border-t border-[#e4e6eb] pt-3"><label className="flex min-w-[125px] flex-1 flex-col gap-1.5 text-xs font-semibold text-[#65676b] sm:flex-none">Du<input type="date" value={startDate} max={endDate} onChange={event => { if (event.target.value) { setStartDate(event.target.value); setPreset('custom'); } }} className="h-10 min-w-0 rounded-md border border-[#ccd0d5] px-3 text-sm text-[#050505] focus:border-[#1877f2]" /></label><label className="flex min-w-[125px] flex-1 flex-col gap-1.5 text-xs font-semibold text-[#65676b] sm:flex-none">Au<input type="date" value={endDate} min={startDate} max={localDate(new Date())} onChange={event => { if (event.target.value) { setEndDate(event.target.value); setPreset('custom'); } }} className="h-10 min-w-0 rounded-md border border-[#ccd0d5] px-3 text-sm text-[#050505] focus:border-[#1877f2]" /></label>{!store?.business_type && <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#65676b]">Flux<select value={selectedVertical} onChange={event => setSelectedVertical(event.target.value as 'all' | 'shopping' | 'food')} className="h-10 rounded-md border border-[#ccd0d5] bg-white px-3 text-sm text-[#050505]"><option value="all">Tous</option><option value="shopping">Shop</option><option value="food">Resto</option></select></label>}</div></details>
        </section>
        <section id="tour-dashboard-stats" aria-label="Indicateurs clés">
          <div className="mb-3 flex items-baseline justify-between gap-3"><h2 className="text-lg font-bold text-[#050505]">Vue d’ensemble</h2><span className="text-xs text-[#65676b]">Période sélectionnée</span></div>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{cards.map(card => <article key={card.title} className="min-w-0 rounded-xl border border-[#e4e6eb] bg-white p-4 shadow-sm sm:p-5"><div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-[#65676b] sm:text-sm">{card.title}</span><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#e7f3ff] text-[#1877f2]"><card.icon size={17} /></span></div><p className="mt-4 break-words text-xl font-bold tracking-tight text-[#050505] sm:text-2xl">{card.value}</p><div className="mt-2 flex min-h-4 flex-wrap items-center gap-1 text-xs text-[#65676b]">{card.trend !== null && <span title="Comparaison avec la période précédente" className={`inline-flex items-center font-semibold ${card.trend >= 0 ? 'text-[#24823b]' : 'text-[#c83c3c]'}`}>{card.trend >= 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}{Math.abs(card.trend)}%</span>}<span>{card.trend !== null ? 'vs période précédente' : card.note}</span></div></article>)}</div>
        </section>
        <div className={`grid items-stretch gap-4 ${permissions.canViewReports ? 'lg:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)]' : ''}`}>
{permissions.canViewReports && <section className={`${panelClass} min-h-[300px]`}><div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-lg font-bold text-[#050505]">Évolution des ventes</h2><p className="mt-0.5 text-sm text-[#65676b]">Montant des commandes sur la période</p></div><span className="rounded-md bg-[#f0f2f5] px-3 py-2 text-xs font-semibold text-[#65676b]">Total : {formatCurrency(data.revenue)}</span></div><div className="mt-6 flex h-48 items-end gap-2 border-b border-[#e4e6eb] sm:h-56 sm:gap-4" role="img" aria-label={`Évolution des ventes, total ${formatCurrency(data.revenue)}`}>
            {data.chart.map((point, index) => <div key={`${point.label}-${index}`} className="group flex h-full min-w-0 flex-1 flex-col justify-end" title={`${point.label} : ${formatCurrency(point.value)}`}><div className="flex min-h-0 flex-1 items-end"><div className={`w-full rounded-t ${point.value > 0 ? 'bg-[#1877f2] group-hover:bg-[#0866ff]' : 'bg-[#e4e6eb]'}`} style={{ height: point.value > 0 ? `${Math.max(3, point.value / chartMax * 100)}%` : '3px' }} /></div><span className="mt-2 truncate text-center text-[10px] text-[#65676b] sm:text-xs">{point.label}</span></div>)}
          </div>{!chartMax && <p className="mt-3 text-xs text-[#65676b]">Aucune vente sur cette période.</p>}</section>}
<section className={panelClass}><div className="flex items-start justify-between gap-2 border-b border-[#e4e6eb] pb-3"><div><h2 className="text-lg font-bold text-[#050505]">{store?.business_type === 'food' ? 'Plats en pause' : 'Alertes de stock'}</h2><p className="text-sm text-[#65676b]">{store?.business_type === 'food' ? 'Articles indisponibles' : 'Selon vos seuils d’alerte'}</p></div><TriangleAlert size={20} className="shrink-0 text-[#f7b928]" /></div>{data.lowStock.length ? <div className="mt-2">{data.lowStock.map(product => <div key={product.id} className="flex items-center gap-3 rounded-lg p-2"><span className="h-11 w-11 shrink-0"><ProductImage src={product.image} alt={product.name} sizes="44px" containerClassName="rounded-md" /></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-[#050505]">{product.name}</span><span className="block text-xs font-semibold text-[#9a6700]">{store?.business_type === 'food' ? 'En pause' : `${product.stock} en stock`}</span></span></div>)}</div> : <div className="flex flex-col items-center py-7 text-center text-[#65676b]"><Package size={23} /><p className="mt-2 text-sm">{store?.business_type === 'food' ? 'Aucun plat en pause.' : 'Aucune alerte de stock.'}</p></div>}<button type="button" onClick={() => router.push('/inventory')} className="mt-2 w-full rounded-md bg-[#e4e6eb] px-4 py-2 text-sm font-semibold text-[#050505] hover:bg-[#d8dadf]">Voir l’inventaire</button></section>
        </div>
        <div><div className="mb-3"><h2 className="text-lg font-bold text-[#050505]">Vos produits</h2><p className="text-sm text-[#65676b]">Les produits qui attirent l’attention</p></div><div className="grid items-stretch gap-4 md:grid-cols-2">
<section className={panelClass}><div className="flex items-center justify-between gap-2 border-b border-[#e4e6eb] pb-3"><div><h2 className="text-lg font-bold text-[#050505]">Meilleures ventes</h2><p className="text-sm text-[#65676b]">Quantités vendues sur la période</p></div><Flame size={20} className="text-[#0866ff]" /></div>{data.topSelling.length ? <div className="mt-2">{data.topSelling.map(product => <button key={product.id} onClick={() => router.push(`/product/${product.id}`)} className={listButton}><span className="h-12 w-12 shrink-0"><ProductImage src={product.image} alt={product.name} sizes="48px" containerClassName="rounded-md" /></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-[#050505]">{product.name}</span><span className="block truncate text-xs text-[#65676b]">{product.category}</span></span><span className="shrink-0 text-sm font-semibold text-[#0866ff]">{formatNumber(product.sold)} vendus</span></button>)}</div> : <p className="py-8 text-center text-sm text-[#65676b]">Aucune vente sur cette période.</p>}</section>
<section className={panelClass}><div className="flex items-center justify-between gap-2 border-b border-[#e4e6eb] pb-3"><div><h2 className="text-lg font-bold text-[#050505]">Produits les plus vus</h2><p className="text-sm text-[#65676b]">Vues cumulées</p></div><Eye size={20} className="text-[#0866ff]" /></div>{data.mostVisited.length ? <div className="mt-2">{data.mostVisited.map(product => <button key={product.id} onClick={() => router.push(`/product/${product.id}`)} className={listButton}><span className="h-11 w-11 shrink-0"><ProductImage src={product.image} alt={product.name} sizes="44px" containerClassName="rounded-md" /></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-[#050505]">{product.name}</span><span className="block text-xs text-[#65676b]">{formatNumber(product.views || 0)} vues</span></span><ArrowRight size={16} className="shrink-0 text-[#65676b]" /></button>)}</div> : <p className="py-8 text-center text-sm text-[#65676b]">Aucune visite enregistrée.</p>}</section>
        </div></div>
        <p className="px-1 text-xs leading-relaxed text-[#65676b]">Calculs établis à partir des 100 dernières commandes chargées, tous statuts confondus. Les vues sont cumulées. Pour un flux, les commandes mixtes sont comptées en totalité.</p>
      </main>
    </div>
  </div>;
};

export default DashboardView;
