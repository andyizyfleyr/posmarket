'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from '@/components/RouterPolyfill';
import { ArrowDownRight, ArrowUpRight, CalendarDays, Eye, Flame, Package, ShoppingBag, TriangleAlert, Wallet, Zap } from 'lucide-react';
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
  store?: { id: string; name?: string; business_type?: 'shopping' | 'food' | 'digital'; views?: number; [key: string]: unknown };
}

const localDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const fromLocalDate = (value: string) => { const [year, month, day] = value.split('-').map(Number); return new Date(year, month - 1, day); };
const productVertical = (product?: Product | null) => {
  const raw = product as (Product & { business_type?: string; main_category?: string }) | null | undefined;
  return raw?.businessType || raw?.business_type || ((raw?.mainCategory || raw?.main_category) === 'Restauration & Livraison Rapide' ? 'food' : 'shopping');
};

interface SalesChartProps {
  points: { label: string; range: string; value: number }[];
  total: number;
}

function SalesChart({ points, total }: SalesChartProps) {
  const [active, setActive] = useState<number | null>(null);
  const highest = Math.max(0, ...points.map(point => point.value));
  const lowest = Math.min(0, ...points.map(point => point.value));
  const range = highest - lowest || 1;
  const x = (index: number) => points.length === 1 ? 50 : 2 + index * 96 / (points.length - 1);
  const y = (value: number) => highest === lowest ? 90 : 8 + (highest - value) / range * 82;
  const baseline = y(0);
  const target = useMemo(() => {
    const high = Math.max(0, ...points.map(point => point.value));
    const low = Math.min(0, ...points.map(point => point.value));
    const span = high - low || 1;
    return points.map((point, index) => ({
      x: points.length === 1 ? 50 : 2 + index * 96 / (points.length - 1),
      y: high === low ? 90 : 8 + (high - point.value) / span * 82,
    }));
  }, [points]);
  const [display, setDisplay] = useState(() => target.map(point => ({ ...point, y: baseline })));
  const current = React.useRef(display);

  React.useEffect(() => {
    const previous = current.current;
    // Sample the visible curve at each new horizontal position, even when the bucket count changes.
    const sample = (position: number) => {
      if (!previous.length) return baseline;
      if (previous.length === 1 || position <= previous[0].x) return previous[0].y;
      const last = previous[previous.length - 1];
      if (position >= last.x) return last.y;
      const right = previous.findIndex(point => point.x >= position);
      const a = previous[right - 1], b = previous[right];
      return a.y + (b.y - a.y) * (position - a.x) / (b.x - a.x);
    };
    const from = target.map(point => ({ x: point.x, y: sample(point.x) }));
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame = 0;
    let start: number | null = null;
    const animate = (time: number) => {
      if (start === null) start = time;
      const progress = reducedMotion ? 1 : Math.min((time - start) / 1800, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = target.map((point, index) => ({ x: point.x, y: from[index].y + (point.y - from[index].y) * eased }));
      current.current = next;
      setDisplay(next);
      if (progress < 1) frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [target, baseline]);

  const chartPoints = target.map((point, index) => display[index] ?? { ...point, y: baseline });
  const line = chartPoints.map(point => `${point.x},${point.y}`).join(' ');
  const area = chartPoints.length ? `${chartPoints[0].x},${baseline} ${line} ${chartPoints[chartPoints.length - 1].x},${baseline}` : '';
  const selected = active === null ? null : points[active];

  return (
    <div className="mt-6" aria-label={`Évolution des ventes, total ${formatCurrency(total)}`}>
      <div className="flex gap-2 sm:gap-5">
        <div aria-hidden="true" className="flex h-52 shrink-0 flex-col justify-between whitespace-nowrap pb-[20px] pt-[10px] text-left text-[8px] tabular-nums text-gray-400 sm:h-60 sm:text-xs">
          {[highest, highest - (highest - lowest) / 3, highest - 2 * (highest - lowest) / 3, lowest].map((value, index) => <span key={index}>{formatCurrency(Math.round(value))}</span>)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative h-52 sm:h-60" onMouseLeave={() => setActive(null)}>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-full w-full overflow-visible" aria-hidden="true">
              <defs><linearGradient id="dashboard-sales-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#10b981" stopOpacity="0.2" /><stop offset="100%" stopColor="#10b981" stopOpacity="0.01" /></linearGradient></defs>
              {[8, 35.33, 62.67, 90].map(position => <line key={position} x1="0" x2="100" y1={position} y2={position} stroke="#e7e5e4" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />)}
              {points.length > 1 && <polygon points={area} fill="url(#dashboard-sales-fill)" />}
              {points.length > 1 && <polyline points={line} fill="none" stroke="#10b981" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
              {active !== null && <line x1={x(active)} x2={x(active)} y1="8" y2="90" stroke="#d6d3d1" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />}
            </svg>
            {points.map((point, index) => <button key={index} type="button" onMouseEnter={() => setActive(index)} onFocus={() => setActive(index)} onBlur={() => setActive(null)} aria-label={`${point.range} : ${formatCurrency(point.value)}`} className="group absolute z-10 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500" style={{ left: `${x(index)}%`, top: `${chartPoints[index].y}%` }}><span className={`h-2.5 w-2.5 rounded-full border-2 border-white bg-emerald-500 shadow-sm transition-transform ${active === index ? 'scale-150' : ''}`} /></button>)}
            {selected && active !== null && <div role="tooltip" className="pointer-events-none absolute z-20 -translate-x-1/2 rounded-lg bg-gray-900 px-3 py-2 text-xs text-white shadow-lg" style={{ left: `${Math.max(18, Math.min(82, x(active)))}%`, top: `${Math.max(0, chartPoints[active].y - 24)}%` }}><span className="block whitespace-nowrap text-gray-300">{selected.range}</span><span className="mt-0.5 block whitespace-nowrap font-bold">{formatCurrency(selected.value)}</span></div>}
          </div>
          <div className="mt-1 flex justify-between gap-1 text-[10px] text-gray-400 sm:text-xs" aria-hidden="true">{points.map((point, index) => <span key={index} className={`${index !== 0 && index !== points.length - 1 ? 'hidden sm:block' : ''} truncate`}>{point.label}</span>)}</div>
        </div>
      </div>
      {highest === 0 && lowest === 0 && <p className="mt-4 text-center text-xs text-gray-400">Aucune vente sur cette période.</p>}
    </div>
  );
}

const DashboardView: React.FC<DashboardViewProps> = ({ orders, products, permissions, store }) => {
  const router = useRouter();
  const [startDate, setStartDate] = useState(() => { const date = new Date(); date.setDate(date.getDate() - 89); return localDate(date); });
  const [endDate, setEndDate] = useState(() => localDate(new Date()));
  const [selectedVertical, setSelectedVertical] = useState<'all' | 'shopping' | 'food' | 'digital'>(store?.business_type || 'all');
  const [preset, setPreset] = useState('90');
  const periodRef = React.useRef<HTMLDetailsElement>(null);
  React.useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      if (periodRef.current?.open && !periodRef.current.contains(event.target as Node)) periodRef.current.open = false;
    };
    const closeEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && periodRef.current?.open) periodRef.current.open = false;
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeEscape);
    return () => { document.removeEventListener('pointerdown', closeOutside); document.removeEventListener('keydown', closeEscape); };
  }, []);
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
      return { label: new Date(from).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }), range: `${new Date(from).toLocaleDateString('fr-FR')} – ${new Date(to - 1).toLocaleDateString('fr-FR')}`, value: current.reduce((total, order) => { const date = new Date(order.date).getTime(); return date >= from && date < to ? total + (Number(order.total) || 0) : total; }, 0) };
    });
    const sales: Record<string, number> = {};
    current.forEach(order => (order.items || []).forEach(item => { if (item.product?.id && (selectedVertical === 'all' || productVertical(item.product) === selectedVertical)) sales[item.product.id] = (sales[item.product.id] || 0) + (item.quantity || 0); }));
    const matchingProducts = products.filter(product => selectedVertical === 'all' || productVertical(product) === selectedVertical);
    const topSelling = matchingProducts.map(product => ({ ...product, sold: sales[product.id] || 0 })).filter(product => product.sold > 0).sort((a, b) => b.sold - a.sold).slice(0, 5);
    const mostVisited = [...matchingProducts].filter(product => (product.views || 0) > 0).sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 5);
    const settings = store?.settings as { lowStockThreshold?: number } | undefined;
    const defaultThreshold = typeof settings?.lowStockThreshold === 'number' && settings.lowStockThreshold >= 0 ? settings.lowStockThreshold : 10;
    const lowStock = matchingProducts.filter(product => product.businessType === 'digital' ? false : store?.business_type === 'food' ? product.stock === 0 : product.stock < (typeof product.lowStockThreshold === 'number' && product.lowStockThreshold >= 0 ? product.lowStockThreshold : defaultThreshold)).sort((a, b) => a.stock - b.stock).slice(0, 5);
    return { revenue, count: current.length, basket, revenueTrend: trend(revenue, prevRevenue), countTrend: trend(current.length, previous.length), basketTrend: trend(basket, prevBasket), chart, topSelling, mostVisited, lowStock, traffic: (store?.views || 0) + products.reduce((total, product) => total + (product.views || 0), 0) };
  }, [orders, products, startDate, endDate, selectedVertical, store]);

  const cards = [
    { title: 'Ventes', value: formatCurrency(data.revenue), icon: Wallet, trend: data.revenueTrend },
    { title: 'Commandes', value: formatNumber(data.count), icon: ShoppingBag, trend: data.countTrend },
    { title: 'Panier moyen', value: formatCurrency(data.basket), icon: Zap, trend: data.basketTrend },
    { title: 'Vues globales', value: formatNumber(data.traffic), icon: Eye, trend: null },
  ];
  const panelClass = 'min-w-0 rounded-xl border border-[#e4e6eb] bg-white p-3 sm:p-5 shadow-[0_1px_2px_rgba(0,0,0,0.06)] sm:p-6';
  const listButton = 'flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-[#f2f2f2] focus-visible:outline-2 focus-visible:outline-[#e55a1b]';

  return <div className="min-h-0 flex-grow overflow-y-auto bg-gray-50/50 px-1 py-3 sm:py-5 sm:px-6 lg:px-8">
    <div className="mx-auto w-full max-w-[1250px] pb-16">
      <main className="space-y-5">
        <section id="tour-dashboard-stats" aria-label="Indicateurs clés">
          <div className="mb-3 flex items-center justify-between gap-3 px-3 sm:px-0"><h2 className="text-base font-bold text-[#050505] sm:text-lg">Vue d’ensemble</h2>
            <details ref={periodRef} className="relative z-20"><summary className="flex min-h-9 cursor-pointer list-none items-center gap-1.5 rounded-lg border border-[#d8dadf] bg-white px-2 py-1 text-xs font-semibold sm:gap-2 sm:px-3 sm:py-2 sm:text-sm text-[#4b4f56] hover:bg-[#f7f8fa] [&::-webkit-details-marker]:hidden"><CalendarDays size={14} className="text-[#f56b2a]" /><span>Période</span></summary>
              <div className="absolute right-0 top-full mt-2 w-[min(340px,calc(100vw-32px))] rounded-xl border border-[#e4e6eb] bg-white p-4 shadow-xl">
                <p className="text-sm font-bold text-[#050505]">Période d’analyse</p><p className="mt-1 text-xs text-[#65676b]">{fromLocalDate(startDate).toLocaleDateString('fr-FR')} – {fromLocalDate(endDate).toLocaleDateString('fr-FR')}{selectedVertical !== 'all' ? ` · ${selectedVertical === 'food' ? 'Resto' : 'Shop'}` : ''}</p>
                <div className="mt-3 grid grid-cols-2 gap-2">{[{ days: 1, label: 'Aujourd’hui' }, { days: 7, label: '7 jours' }, { days: 30, label: '30 jours' }, { days: 90, label: '90 jours' }].map(option => <button key={option.days} type="button" aria-pressed={preset === String(option.days)} onClick={() => { applyPreset(option.days); if (periodRef.current) periodRef.current.open = false; }} className={`min-h-9 rounded-md px-3 text-sm font-semibold ${preset === String(option.days) ? 'bg-[#fff3ed] text-[#f56b2a]' : 'bg-[#f8f7f5] text-[#65676b] hover:bg-[#e4e6eb]'}`}>{option.label}</button>)}</div>
                <div className="mt-4 grid grid-cols-2 gap-3 border-t border-[#e4e6eb] pt-3"><label className="flex min-w-0 flex-col gap-1.5 text-xs font-semibold text-[#65676b]">Du<input type="date" value={startDate} max={endDate} onChange={event => { if (event.target.value) { setStartDate(event.target.value); setPreset('custom'); } }} className="h-10 min-w-0 rounded-md border border-[#ccd0d5] px-2 text-sm text-[#050505] focus:border-[#f56b2a]" /></label><label className="flex min-w-0 flex-col gap-1.5 text-xs font-semibold text-[#65676b]">Au<input type="date" value={endDate} min={startDate} max={localDate(new Date())} onChange={event => { if (event.target.value) { setEndDate(event.target.value); setPreset('custom'); if (periodRef.current) periodRef.current.open = false; } }} className="h-10 min-w-0 rounded-md border border-[#ccd0d5] px-2 text-sm text-[#050505] focus:border-[#f56b2a]" /></label>{!store?.business_type && <label className="col-span-2 flex flex-col gap-1.5 text-xs font-semibold text-[#65676b]">Flux<select value={selectedVertical} onChange={event => setSelectedVertical(event.target.value as 'all' | 'shopping' | 'food' | 'digital')} className="h-10 rounded-md border border-[#ccd0d5] bg-white px-3 text-sm text-[#050505]"><option value="all">Tous</option><option value="shopping">Shop</option><option value="food">Resto</option><option value="digital">Numérique</option></select></label>}</div>
                <button type="button" onClick={() => { if (periodRef.current) periodRef.current.open = false; }} className="mt-3 w-full rounded-md bg-[#fff3ed] px-3 py-2 text-xs font-semibold text-[#e55a1b]">Terminé</button>
              </div>
            </details></div>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{cards.map(card => <article key={card.title} className="min-w-0 rounded-xl border border-[#e4e6eb] bg-white p-3 shadow-sm sm:p-5"><div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-[#65676b] sm:text-sm">{card.title}</span><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200/90 bg-gradient-to-b from-slate-50 via-zinc-100 to-slate-100 text-slate-800"><card.icon size={14} /></span></div><p className="mt-2 break-words text-base sm:mt-4 sm:text-xl font-bold tracking-tight text-[#050505] sm:text-2xl">{card.value}</p>{card.trend !== null && <div className="mt-1 flex items-center text-xs text-[#65676b]"><span title="Comparaison avec la période précédente" className={`inline-flex items-center font-semibold ${card.trend >= 0 ? 'text-[#24823b]' : 'text-[#c83c3c]'}`}>{card.trend >= 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}{Math.abs(card.trend)}%</span></div>}</article>)}</div>
        </section>
        <div>
{permissions.canViewReports && <section className={`${panelClass} min-h-[300px]`}><div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-base font-bold text-[#050505] sm:text-lg">Évolution des ventes</h2><p className="mt-0.5 text-sm text-[#65676b]">Montant des commandes sur la période</p></div></div><SalesChart points={data.chart} total={data.revenue} /></section>}

        </div>
        <div><div className="mb-3 px-3 sm:px-0"><h2 className="text-base font-bold text-[#050505] sm:text-lg">Vos produits</h2><p className="text-sm text-[#65676b]">Les produits qui attirent l’attention</p></div><div className="grid items-stretch gap-4 md:grid-cols-2 xl:grid-cols-3">
<section className={panelClass}><div className="flex items-center justify-between gap-2 border-b border-[#e4e6eb] pb-3"><div><h2 className="text-base font-bold text-[#050505] sm:text-lg">Meilleures ventes</h2><p className="text-sm text-[#65676b]">Quantités vendues sur la période</p></div><Flame size={20} className="text-[#e55a1b]" /></div>{data.topSelling.length ? <div className="mt-2">{data.topSelling.map(product => <button key={product.id} onClick={() => router.push(`/product/${product.id}`)} className={listButton}><span className="h-12 w-12 shrink-0"><ProductImage src={product.image} alt={product.name} sizes="48px" containerClassName="rounded-md" /></span><span className="min-w-0 flex-1"><span className="block break-words text-xs font-semibold text-[#050505] sm:truncate sm:text-sm">{product.name}</span><span className="block break-words text-xs text-[#65676b] sm:truncate">{product.category}</span></span><span className="shrink-0 text-sm font-semibold text-[#e55a1b]">x{formatNumber(product.sold)}</span></button>)}</div> : <p className="py-8 text-center text-sm text-[#65676b]">Aucune vente sur cette période.</p>}</section>
<section className={panelClass}><div className="flex items-center justify-between gap-2 border-b border-[#e4e6eb] pb-3"><div><h2 className="text-base font-bold text-[#050505] sm:text-lg">Produits les plus vus</h2><p className="text-sm text-[#65676b]">Vues cumulées</p></div><Eye size={20} className="text-blue-500" /></div>{data.mostVisited.length ? <div className="mt-2">{data.mostVisited.map(product => <button key={product.id} onClick={() => router.push(`/product/${product.id}`)} className={listButton}><span className="h-11 w-11 shrink-0"><ProductImage src={product.image} alt={product.name} sizes="44px" containerClassName="rounded-md" /></span><span className="min-w-0 flex-1"><span className="block break-words text-xs font-semibold text-[#050505] sm:truncate sm:text-sm">{product.name}</span></span><span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-blue-600" aria-label={`${formatNumber(product.views || 0)} vues`}><Eye size={15} aria-hidden="true" />{formatNumber(product.views || 0)}</span></button>)}</div> : <p className="py-8 text-center text-sm text-[#65676b]">Aucune visite enregistrée.</p>}</section>
<section className={panelClass}><div className="flex items-start justify-between gap-2 border-b border-[#e4e6eb] pb-3"><div><h2 className="text-base font-bold text-[#050505] sm:text-lg">{store?.business_type === 'digital' ? 'Catalogue numérique' : store?.business_type === 'food' ? 'Plats en pause' : 'Alertes de stock'}</h2><p className="text-sm text-[#65676b]">{store?.business_type === 'digital' ? 'Vente sans stock' : store?.business_type === 'food' ? 'Articles indisponibles' : 'Selon vos seuils d’alerte'}</p></div><TriangleAlert size={20} className="shrink-0 text-orange-500" /></div>{data.lowStock.length ? <div className="mt-2">{data.lowStock.map(product => <div key={product.id} className="flex items-center gap-3 rounded-lg p-2"><span className="h-11 w-11 shrink-0"><ProductImage src={product.image} alt={product.name} sizes="44px" containerClassName="rounded-md" /></span><span className="min-w-0 flex-1 break-words text-xs font-semibold text-[#050505] sm:truncate sm:text-sm">{product.name}</span><span className={`shrink-0 text-xs font-semibold ${store?.business_type === 'food' || product.stock < 5 ? 'text-red-500' : 'text-orange-500'}`} aria-label={store?.business_type === 'food' ? 'En pause' : `${product.stock} en stock`}>{store?.business_type === 'food' ? 'En pause' : product.stock}</span></div>)}</div> : <div className="flex flex-col items-center py-7 text-center text-[#65676b]"><Package size={23} /><p className="mt-2 text-sm">{store?.business_type === 'digital' ? 'Vos fichiers se vendent sans limite : rien à réapprovisionner.' : store?.business_type === 'food' ? 'Aucun plat en pause.' : 'Aucune alerte de stock.'}</p></div>}</section>
        </div></div>
      </main>
    </div>
  </div>;
};

export default DashboardView;
