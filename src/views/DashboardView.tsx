'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from '@/components/RouterPolyfill';
import { ArrowDownRight, ArrowUpRight, CalendarDays, ChevronRight, Clock, CreditCard, Download, Eye, FileText, Flame, Loader2, Mail, Package, Percent, ShieldAlert, ShoppingBag, TriangleAlert, Wallet, Zap } from 'lucide-react';
import ProductImage from '@/components/ProductImage';
import { Order, Product, StaffRole, StaffPermissions } from '@/types';
import { formatCurrency, formatNumber } from '@/utils';
import {
  extendDigitalAccessAction,
  grantDigitalDownloadsAction,
  grantMissingDigitalAccessAction,
  resendDigitalAccessAction,
} from '@/app/actions/digital';
import { DIGITAL_ALERT_ACTION_LABEL } from '@/lib/digital-alert-copy';
import type { DigitalAlert, DigitalAlertKind, DigitalAlerts } from '@/lib/digital-delivery';
import type { DigitalAuditReport } from '@/lib/digital-audit';
import { DIGITAL_KINDS } from '@/lib/digital-cta';
import { awaitsOnlinePayment, countsAsSale } from '@/lib/sale-truth';

/*
 * Une icône et un libellé par cause : le vendeur doit reconnaître d'un coup
 * d'œil s'il s'agit d'un lien jamais parti, d'un fichier absent ou d'un quota
 * épuisé — et le bouton doit dire exactement ce qu'il va faire.
 */
const ALERT_ICON: Record<DigitalAlertKind, React.ElementType> = {
  'no-rights': ShieldAlert,
  'missing-delivery': FileText,
  'email-pending': Mail,
  expired: Clock,
  quota: Download,
  unpaid: CreditCard,
};

const ALERT_ACTION_LABEL = DIGITAL_ALERT_ACTION_LABEL;

interface DashboardViewProps {
  orders: Order[];
  products: Product[];
  userRole?: StaffRole;
  permissions: StaffPermissions;
  userName?: string;
  userAvatarUrl?: string | null;
  store?: { id: string; name?: string; business_type?: 'shopping' | 'food' | 'digital'; views?: number; [key: string]: unknown };
  /** État de livraison calculé côté serveur (boutique de fichiers). */
  digitalAlerts?: DigitalAlerts | null;
  /**
   * Cohérence des droits vendus : un droit peut être payé et pourtant promettre
   * autre chose que ce qu'il contient (licence sans clé, créneau annulé,
   * contenu retiré). Calculé côté serveur, par nature.
   */
  digitalAudit?: DigitalAuditReport | null;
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
        <div aria-hidden="true" className="flex h-52 shrink-0 flex-col justify-between whitespace-nowrap pb-[20px] pt-[10px] text-left text-[10px] tabular-nums text-gray-400 sm:h-60 sm:text-xs">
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
            {selected && active !== null && <div role="tooltip" className="pointer-events-none absolute z-20 -translate-x-1/2 rounded-lg bg-gray-900 px-3 py-2 text-xs text-white shadow-lg" style={{ left: `${Math.max(18, Math.min(82, x(active)))}%`, top: `${Math.max(0, chartPoints[active].y - 24)}%` }}><span className="block whitespace-nowrap text-gray-300">{selected.range}</span><span className="mt-0.5 block whitespace-nowrap font-semibold">{formatCurrency(selected.value)}</span></div>}
          </div>
          <div className="mt-1 flex justify-between gap-1 text-[10px] text-gray-400 sm:text-xs" aria-hidden="true">{points.map((point, index) => <span key={index} className={`${index !== 0 && index !== points.length - 1 ? 'hidden sm:block' : ''} truncate`}>{point.label}</span>)}</div>
        </div>
      </div>
      {highest === 0 && lowest === 0 && <p className="mt-4 text-center text-xs text-gray-400">Aucune vente sur cette période.</p>}
    </div>
  );
}

const DashboardView: React.FC<DashboardViewProps> = ({ orders, products, permissions, store, digitalAlerts, digitalAudit }) => {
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
    /*
     * Chiffre d'affaires = marchandise. Les frais de livraison sont encaissés
     * par le vendeur mais ce ne sont pas des ventes : les compter gonflerait le
     * CA, le panier moyen et la courbe, et fausserait la comparaison avec les
     * périodes où la livraison n'existait pas.
     */
    const net = (order: Order) =>
      Math.max(0, (Number(order.total) || 0) - (Number(order.deliveryFee) || 0));
    /*
     * Une commande en attente de guichet (SasPay) n'est pas une vente : la
     * compter ici gonflait le CA, le panier moyen et la courbe avec des paniers
     * abandonnés — le vendeur ne retrouvait pas cet argent sur son compte.
     * `countsAsSale` garde les commandes payées et celles à encaisser à la
     * livraison (réelles, l'argent arrive à la remise), et écarte les autres.
     */
    const sold = current.filter(countsAsSale);
    const soldPrevious = previous.filter(countsAsSale);
    const sum = (list: Order[]) => list.reduce((total, order) => total + net(order), 0);
    const revenue = sum(sold), prevRevenue = sum(soldPrevious);
    /** Frais de livraison encaissés sur la période (affichés à part). */
    const deliveryCollected = sold.reduce(
      (total, order) => total + (Number(order.deliveryFee) || 0),
      0,
    );
    const basket = sold.length ? revenue / sold.length : 0;
    const prevBasket = soldPrevious.length ? prevRevenue / soldPrevious.length : 0;
    /*
     * Ce qui attend encore d'être encaissé : montré au vendeur, jamais additionné
     * aux ventes. Un paiement abandonné n'est pas une erreur à corriger, c'est
     * une information — le lien de paiement reste d'ailleurs joignable.
     */
    const awaitingPayment = current.filter(awaitsOnlinePayment);
    const awaitingAmount = awaitingPayment.reduce((total, order) => total + net(order), 0);
    const trend = (value: number, before: number) => before ? Math.round((value - before) / before * 100) : null;
    const buckets = Math.min(10, Math.max(1, Math.ceil(length / 86400000)));
    const chart = Array.from({ length: buckets }, (_, index) => {
      const from = start.getTime() + length * index / buckets;
      const to = start.getTime() + length * (index + 1) / buckets;
      return { label: new Date(from).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }), range: `${new Date(from).toLocaleDateString('fr-FR')} – ${new Date(to - 1).toLocaleDateString('fr-FR')}`, value: sold.reduce((total, order) => { const date = new Date(order.date).getTime(); return date >= from && date < to ? total + net(order) : total; }, 0) };
    });
    const sales: Record<string, number> = {};
    sold.forEach(order => (order.items || []).forEach(item => { if (item.product?.id && (selectedVertical === 'all' || productVertical(item.product) === selectedVertical)) sales[item.product.id] = (sales[item.product.id] || 0) + (item.quantity || 0); }));
    const matchingProducts = products.filter(product => selectedVertical === 'all' || productVertical(product) === selectedVertical);
    const topSelling = matchingProducts.map(product => ({ ...product, sold: sales[product.id] || 0 })).filter(product => product.sold > 0).sort((a, b) => b.sold - a.sold).slice(0, 5);
    const mostVisited = [...matchingProducts].filter(product => (product.views || 0) > 0).sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 5);
    const settings = store?.settings as { lowStockThreshold?: number } | undefined;
    const defaultThreshold = typeof settings?.lowStockThreshold === 'number' && settings.lowStockThreshold >= 0 ? settings.lowStockThreshold : 10;
    const lowStock = matchingProducts.filter(product => product.businessType === 'digital' ? false : store?.business_type === 'food' ? product.stock === 0 : product.stock < (typeof product.lowStockThreshold === 'number' && product.lowStockThreshold >= 0 ? product.lowStockThreshold : defaultThreshold)).sort((a, b) => a.stock - b.stock).slice(0, 5);
    /*
     * ------------------------------------------------------------------
     * Fichiers : ce qui se vend, ce qui a été récupéré, ce qui dort.
     *
     * Le tableau de bord historique raisonne en quantités et en stock — deux
     * notions qui n'existent pas pour un fichier. Ces agrégats alimentent les
     * cartes et les panneaux propres à une boutique numérique.
     * ------------------------------------------------------------------
     */
    const isDigitalOrder = (order: Order) =>
      (order.items || []).some(item => productVertical(item.product) === 'digital') ||
      (order.digitalAccess?.length || 0) > 0;
    const isPaid = (order: Order) => String(order.paymentStatus || '').toUpperCase() === 'PAID';
    const lineTotal = (item: Order['items'][number]) => {
      const raw = item as unknown as { total?: string | number | null };
      const stored = Number(raw.total);
      if (Number.isFinite(stored) && stored > 0) return stored;
      return (Number(item.product?.price) || 0) * (Number(item.quantity) || 0);
    };

    const digitalCurrent = current.filter(isDigitalOrder);
    const digitalPrevious = previous.filter(isDigitalOrder);
    const paidDigital = digitalCurrent.filter(isPaid);
    const paidDigitalPrevious = digitalPrevious.filter(isPaid);

    const digitalRevenue = paidDigital.reduce((total, order) => total + (Number(order.total) || 0), 0);
    const digitalRevenuePrevious = paidDigitalPrevious.reduce((total, order) => total + (Number(order.total) || 0), 0);

    const countFiles = (list: Order[]) => list.reduce(
      (total, order) => total + (order.items || [])
        .filter(item => productVertical(item.product) === 'digital')
        .reduce((sum, item) => sum + (Number(item.quantity) || 0), 0),
      0,
    );
    const filesSold = countFiles(paidDigital);
    const filesSoldPrevious = countFiles(paidDigitalPrevious);

    const accessOf = (list: Order[]) => list.flatMap(order => order.digitalAccess || []);
    const accessCurrent = accessOf(paidDigital);
    const accessPrevious = accessOf(paidDigitalPrevious);
    const sumDownloads = (list: ReturnType<typeof accessOf>) => list.reduce((total, entry) => total + (Number(entry.downloadCount) || 0), 0);
    const rateOf = (list: ReturnType<typeof accessOf>) => list.length === 0
      ? 0
      : Math.round(list.filter(entry => (Number(entry.downloadCount) || 0) > 0).length / list.length * 100);

    const downloads = sumDownloads(accessCurrent);
    const downloadsPrevious = sumDownloads(accessPrevious);
    const recoveryRate = rateOf(accessCurrent);
    const recoveryRatePrevious = rateOf(accessPrevious);

    /** Chiffre d'affaires et quantités par fichier, sur la période. */
    const perProduct = new Map<string, { revenue: number; sold: number }>();
    for (const order of paidDigital) {
      for (const item of order.items || []) {
        if (productVertical(item.product) !== 'digital' || !item.product?.id) continue;
        const entry = perProduct.get(item.product.id) || { revenue: 0, sold: 0 };
        entry.revenue += lineTotal(item);
        entry.sold += Number(item.quantity) || 0;
        perProduct.set(item.product.id, entry);
      }
    }
    const digitalProducts = matchingProducts.filter(product => productVertical(product) === 'digital');
    const topEarning = digitalProducts
      .map(product => ({ ...product, revenue: perProduct.get(product.id)?.revenue || 0, sold: perProduct.get(product.id)?.sold || 0 }))
      .filter(product => product.revenue > 0)
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);

    /*
     * « Les plus vus » : le classement ne peut pas reposer sur les seules vues.
     * Un fichier qui a déjà vendu doit garder sa ligne même si son compteur est
     * à zéro (compteur réparé récemment, bootstrap d'une boutique), sinon le
     * panneau n'affiche qu'un fichier alors que la boutique en vend plusieurs.
     */
    const mostSeen = digitalProducts
      .map(product => ({ ...product, sold: perProduct.get(product.id)?.sold || 0 }))
      .filter(product => (product.views || 0) > 0 || product.sold > 0)
      .sort((a, b) => (b.views || 0) - (a.views || 0) || b.sold - a.sold)
      .slice(0, 5);

    /*
     * « Fichiers dormants » : publiés, en ligne, aucune vente payée depuis 30
     * jours, et sortis du four depuis plus d'une semaine (un fichier publié hier
     * n'est pas en sommeil, il démarre). La vente compte ici **payée** : une
     * commande abandonnée ne doit pas blanchir un fichier.
     */
    const monthAgo = Date.now() - 30 * 86400000;
    const weekAgo = Date.now() - 7 * 86400000;
    const soldRecently = new Set<string>();
    for (const order of orders) {
      const date = new Date(order.date).getTime();
      if (Number.isNaN(date) || date < monthAgo || !isPaid(order)) continue;
      for (const item of order.items || []) {
        if (item.product?.id) soldRecently.add(item.product.id);
      }
    }
    const dormant = digitalProducts
      .filter(product => product.isOnline !== false)
      .filter(product => !soldRecently.has(product.id))
      .filter(product => {
        const created = product.createdAt ? new Date(product.createdAt).getTime() : 0;
        return !created || created < weekAgo;
      })
      .sort((a, b) => (b.views || 0) - (a.views || 0))
      .slice(0, 5);

    return {
      revenue,
      deliveryCollected,
      awaiting: { count: awaitingPayment.length, amount: awaitingAmount },
      count: sold.length,
      basket,
      revenueTrend: trend(revenue, prevRevenue),
      countTrend: trend(sold.length, soldPrevious.length),
      basketTrend: trend(basket, prevBasket),
      chart,
      topSelling,
      mostVisited,
      lowStock,
      traffic: (store?.views || 0) + products.reduce((total, product) => total + (product.views || 0), 0),
      digital: {
        orders: digitalCurrent.length,
        ordersTrend: trend(digitalCurrent.length, digitalPrevious.length),
        revenue: digitalRevenue,
        revenueTrend: trend(digitalRevenue, digitalRevenuePrevious),
        filesSold,
        filesSoldTrend: trend(filesSold, filesSoldPrevious),
        downloads,
        downloadsTrend: trend(downloads, downloadsPrevious),
        recoveryRate,
        recoveryRateTrend: trend(recoveryRate, recoveryRatePrevious),
        customers: new Set(digitalCurrent.map(order => (order.buyerEmail || order.customer?.email || order.id))).size,
        topEarning,
        mostSeen,
        dormant,
      },
    };
  }, [orders, products, startDate, endDate, selectedVertical, store]);

  const isDigitalStore = store?.business_type === 'digital';
  const [busyAccess, setBusyAccess] = useState<string | null>(null);
  const [busyAlert, setBusyAlert] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  /** Renvoie le lien d'un acheteur qui n'a jamais ouvert son fichier. */
  /**
   * Une action par cause de blocage, exécutée depuis la liste elle-même.
   * C'est la différence avec la version précédente : signaler un problème
   * sans offrir le geste qui le règle ne servait à rien.
   */
  const runAlert = async (alert: DigitalAlert) => {
    if (busyAlert) return;
    setNotice(null);
    if (alert.action === 'upload') {
      if (alert.productId) router.push(`/inventory/${encodeURIComponent(alert.productId)}/edit`);
      return;
    }
    if (alert.action === 'order') {
      router.push(`/orders?order=${encodeURIComponent(alert.orderId || '')}`);
      return;
    }
    setBusyAlert(alert.id);
    try {
      const result =
        alert.action === 'resend' && alert.entitlementId
          ? await resendDigitalAccessAction(alert.entitlementId)
          : alert.action === 'grant' && alert.orderId
            ? await grantMissingDigitalAccessAction(alert.orderId)
            : alert.action === 'extend' && alert.entitlementId
              ? await extendDigitalAccessAction(alert.entitlementId, 30)
              : alert.action === 'quota' && alert.entitlementId
                ? await grantDigitalDownloadsAction(alert.entitlementId, 5)
                : { success: false as const, error: 'Action indisponible.' };
      setNotice(result.success ? (result.message || 'Fait.') : result.error);
      if (result.success) router.refresh();
    } catch {
      setNotice('Action impossible pour le moment. Réessayez.');
    } finally {
      setBusyAlert(null);
    }
  };

  const resendAccess = async (accessId: string) => {
    if (busyAccess) return;
    setBusyAccess(accessId);
    setNotice(null);
    try {
      const result = await resendDigitalAccessAction(accessId);
      setNotice(result.success ? (result.message || 'Envoi relancé.') : result.error);
    } finally {
      setBusyAccess(null);
    }
  };

  /*
   * Quatre nombres, et rien d'autre : ce que la période a rapporté, combien de
   * fichiers sont partis, combien ont été réellement récupérés, et quelle part
   * des acheteurs a ouvert son fichier. C'est la seule mesure qui révèle un
   * problème de livraison (adresse erronée, mail en spam) plutôt que de vente.
   */
  const cards = isDigitalStore
    ? [
        { title: 'Revenus numériques', value: formatCurrency(data.digital.revenue), icon: Wallet, trend: data.digital.revenueTrend },
        { title: 'Offres vendues', value: formatNumber(data.digital.filesSold), icon: FileText, trend: data.digital.filesSoldTrend },
        { title: 'Ouvertures', value: formatNumber(data.digital.downloads), icon: Download, trend: data.digital.downloadsTrend },
        { title: 'Taux de récupération', value: `${data.digital.recoveryRate} %`, icon: Percent, trend: data.digital.recoveryRateTrend },
      ]
    : [
        { title: 'Ventes', value: formatCurrency(data.revenue), icon: Wallet, trend: data.revenueTrend },
        { title: 'Commandes', value: formatNumber(data.count), icon: ShoppingBag, trend: data.countTrend },
        { title: 'Panier moyen', value: formatCurrency(data.basket), icon: Zap, trend: data.basketTrend },
        { title: 'Vues globales', value: formatNumber(data.traffic), icon: Eye, trend: null },
      ];

  /*
   * Les frais de livraison sont de l'argent réellement encaissé par le vendeur,
   * mais hors chiffre d'affaires. Une ligne suffit : le vendeur les retrouve
   * sans que le CA soit gonflé.
   */
  const deliveryNote = !isDigitalStore && data.deliveryCollected > 0
    ? `Dont ${formatCurrency(data.deliveryCollected)} de frais de livraison encaissés (hors ventes)`
    : null;

  /*
   * Un panier qui s'est arrêté sur le guichet n'est pas une vente. On le dit à
   * voix haute plutôt que de le fondre dans le chiffre d'affaires : le vendeur
   * comprend l'écart avec son compte Mobile Money, et sait que l'acheteur peut
   * encore payer (le lien reste valable).
   */
  const awaitingNote = data.awaiting.count > 0
    ? `${formatNumber(data.awaiting.count)} commande${data.awaiting.count > 1 ? 's' : ''} en attente de paiement (${formatCurrency(data.awaiting.amount)}) — non comptée${data.awaiting.count > 1 ? 's' : ''} dans les ventes`
    : null;

  const alerts = digitalAlerts || null;
  const audit = digitalAudit || null;
  const attentionCount = isDigitalStore ? alerts?.total || 0 : 0;
  const relance = alerts?.relance || [];
  const panelClass = 'min-w-0 rounded-xl border border-[#e4e6eb] bg-white p-3 sm:p-5 shadow-[0_1px_2px_rgba(0,0,0,0.06)] sm:p-6';
  const listButton = 'flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-[#f2f2f2] focus-visible:outline-2 focus-visible:outline-[#2e3236]';

  return <div className="min-h-0 flex-grow overflow-y-auto bg-gray-50/50 px-1 py-3 sm:py-5 sm:px-6 lg:px-8">
    <div className="mx-auto w-full max-w-[1250px] pb-16">
      <main className="space-y-5">
        <section id="tour-dashboard-stats" aria-label="Indicateurs clés">
          <div className="mb-3 flex items-center justify-between gap-3 px-3 sm:px-0"><h2 className="text-base font-semibold text-[#2b2f33] sm:text-lg">Vue d’ensemble</h2>
            <details ref={periodRef} className="relative z-20"><summary className="flex min-h-9 cursor-pointer list-none items-center gap-1.5 rounded-lg border border-[#d8dadf] bg-white px-2 py-1 text-xs font-semibold sm:gap-2 sm:px-3 sm:py-2 sm:text-sm text-[#4b4f56] hover:bg-[#f7f8fa] [&::-webkit-details-marker]:hidden"><CalendarDays size={14} className="text-[#2e3236]" /><span>Période</span></summary>
              <div className="absolute right-0 top-full mt-2 w-[min(340px,calc(100vw-32px))] rounded-xl border border-[#e4e6eb] bg-white p-4 shadow-xl">
                <p className="text-sm font-semibold text-[#2b2f33]">Période d’analyse</p><p className="mt-1 text-xs text-[#65676b]">{fromLocalDate(startDate).toLocaleDateString('fr-FR')} – {fromLocalDate(endDate).toLocaleDateString('fr-FR')}{selectedVertical !== 'all' ? ` · ${selectedVertical === 'food' ? 'Resto' : selectedVertical === 'digital' ? 'Numérique' : 'Shop'}` : ''}</p>
                <div className="mt-3 grid grid-cols-2 gap-2">{[{ days: 1, label: 'Aujourd’hui' }, { days: 7, label: '7 jours' }, { days: 30, label: '30 jours' }, { days: 90, label: '90 jours' }].map(option => <button key={option.days} type="button" aria-pressed={preset === String(option.days)} onClick={() => { applyPreset(option.days); if (periodRef.current) periodRef.current.open = false; }} className={`min-h-9 rounded-md px-3 text-sm font-semibold ${preset === String(option.days) ? 'bg-[#f5f5f5] text-[#2e3236]' : 'bg-[#f8f7f5] text-[#65676b] hover:bg-[#e4e6eb]'}`}>{option.label}</button>)}</div>
                <div className="mt-4 grid grid-cols-2 gap-3 border-t border-[#e4e6eb] pt-3"><label className="flex min-w-0 flex-col gap-1.5 text-xs font-semibold text-[#65676b]">Du<input type="date" value={startDate} max={endDate} onChange={event => { if (event.target.value) { setStartDate(event.target.value); setPreset('custom'); } }} className="h-10 min-w-0 rounded-md border border-[#ccd0d5] px-2 text-sm text-[#2b2f33] focus:border-[#2e3236]" /></label><label className="flex min-w-0 flex-col gap-1.5 text-xs font-semibold text-[#65676b]">Au<input type="date" value={endDate} min={startDate} max={localDate(new Date())} onChange={event => { if (event.target.value) { setEndDate(event.target.value); setPreset('custom'); if (periodRef.current) periodRef.current.open = false; } }} className="h-10 min-w-0 rounded-md border border-[#ccd0d5] px-2 text-sm text-[#2b2f33] focus:border-[#2e3236]" /></label>{!store?.business_type && <label className="col-span-2 flex flex-col gap-1.5 text-xs font-semibold text-[#65676b]">Flux<select value={selectedVertical} onChange={event => setSelectedVertical(event.target.value as 'all' | 'shopping' | 'food' | 'digital')} className="h-10 rounded-md border border-[#ccd0d5] bg-white px-3 text-sm text-[#2b2f33]"><option value="all">Tous</option><option value="shopping">Shop</option><option value="food">Resto</option><option value="digital">Numérique</option></select></label>}</div>
                <button type="button" onClick={() => { if (periodRef.current) periodRef.current.open = false; }} className="mt-3 w-full rounded-md bg-[#f5f5f5] px-3 py-2 text-xs font-semibold text-[#2e3236]">Terminé</button>
              </div>
            </details></div>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{cards.map(card => <article key={card.title} className="min-w-0 rounded-xl border border-[#e4e6eb] bg-white p-3 shadow-sm sm:p-5"><div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-[#65676b] sm:text-sm">{card.title}</span><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200/90 bg-gradient-to-b from-slate-50 via-zinc-100 to-slate-100 text-slate-800"><card.icon size={14} /></span></div><p className="mt-2 break-words text-base sm:mt-4 sm:text-xl font-semibold tracking-tight text-[#2b2f33] sm:text-2xl">{card.value}</p>{card.trend !== null && <div className="mt-1 flex items-center text-xs text-[#65676b]"><span title="Comparaison avec la période précédente" className={`inline-flex items-center font-semibold ${card.trend >= 0 ? 'text-[#24823b]' : 'text-[#c83c3c]'}`}>{card.trend >= 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}{Math.abs(card.trend)}%</span></div>}</article>)}</div>
          {deliveryNote && <p className="mt-2 px-1 text-[11px] text-[#65676b] sm:text-xs">{deliveryNote}</p>}
          {awaitingNote && <p className="mt-1 px-1 text-[11px] text-[#65676b] sm:text-xs">{awaitingNote}</p>}
        </section>
        {/*
          La carte n'apparaît que s'il reste un blocage : elle sert à voir ce qui
          empêche un acheteur de recevoir son achat, pas à féliciter. Une fois
          tout traité, elle disparaît et rend la place aux chiffres.
        */}
        {isDigitalStore && attentionCount > 0 && (
          <section
            aria-label="À traiter maintenant"
            className="rounded-2xl border border-amber-200 bg-amber-50 p-3 sm:p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="flex items-center gap-2 text-base font-semibold text-[#2b2f33] sm:text-lg">
                  <TriangleAlert size={18} className="text-amber-600" aria-hidden="true" />
                  À traiter maintenant
                  <span className="rounded-full bg-amber-600 px-2 py-0.5 text-[11px] font-semibold text-white">{attentionCount}</span>
                </h2>
                <p className="text-sm text-amber-800">Ce qui empêche un acheteur de recevoir son achat.</p>
              </div>
              <button
                type="button"
                onClick={() => router.push('/orders')}
                className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-amber-200 bg-white px-3 text-xs font-semibold text-amber-800 hover:bg-amber-100"
              >
                Voir les commandes <ChevronRight size={14} aria-hidden="true" />
              </button>
            </div>

            {notice && <p role="status" className="mt-3 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-[#4b4f56]">{notice}</p>}

            <ul className="mt-3 space-y-2">
              {alerts?.items.map((alert) => {
                const Icon = ALERT_ICON[alert.kind];
                const label = alert.actionLabel || ALERT_ACTION_LABEL[alert.action];
                const busy = busyAlert === alert.id;
                return (
                  <li key={alert.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2">
                    <div className="flex min-w-0 flex-1 items-start gap-2">
                      <Icon size={15} className="mt-0.5 shrink-0 text-amber-600" aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="break-words text-xs font-semibold text-[#2b2f33]">{alert.title}</p>
                        <p className="break-words text-[11px] text-[#65676b]">{alert.detail}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void runAlert(alert)}
                      disabled={!!busyAlert}
                      className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg bg-amber-600 px-3 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                    >
                      {busy ? <Loader2 size={14} className="animate-spin spinner-always" aria-hidden="true" /> : null}
                      {label}
                    </button>
                  </li>
                );
              })}
            </ul>
            {alerts && attentionCount > (alerts.items.length || 0) && (
              <p className="mt-2 text-[11px] font-semibold text-amber-800">
                {attentionCount - alerts.items.length} autre{attentionCount - alerts.items.length > 1 ? 's' : ''} cas — ouvrez les commandes pour tout voir.
              </p>
            )}
          </section>
        )}

        {/* Le dernier cas réglé fait disparaître la carte : on garde la
            confirmation de l'action, sinon le clic semble sans effet. */}
        {isDigitalStore && attentionCount === 0 && notice && (
          <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-semibold text-emerald-800">
            {notice}
          </p>
        )}

        {/*
          La cohérence ne double pas les alertes : celles-ci disent « on ne
          peut pas servir », celle-ci dit « on a servi autre chose que ce qui a
          été vendu ». Elle n'apparaît que s'il reste un cas.
        */}
        {isDigitalStore && audit && (
          <section aria-label="Cohérence des droits" className="rounded-2xl border border-[#e4e6eb] bg-white p-3 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="flex items-center gap-2 text-base font-semibold text-[#2b2f33] sm:text-lg">
                  <ShieldAlert size={18} className="text-[#2e3236]" aria-hidden="true" />
                  Cohérence des droits
                  <span className="rounded-full bg-[#2e3236] px-2 py-0.5 text-[11px] font-semibold text-white">{audit.total}</span>
                </h2>
                <p className="text-sm text-[#65676b]">
                  Ce que le droit promet ne correspond pas à ce qu’il contient — sur {audit.scanned} droit{audit.scanned > 1 ? 's' : ''} lu{audit.scanned > 1 ? 's' : ''}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => router.push('/sante-numerique')}
                className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#d8dadf] bg-white px-3 text-xs font-semibold text-[#2b2f33] hover:bg-[#f7f8fa]"
              >
                Santé numérique <ChevronRight size={14} aria-hidden="true" />
              </button>
            </div>
            {audit.total === 0 && (
              <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                Aucune incohérence : ce qui a été vendu est ce qui est servi.
              </p>
            )}
            <ul className="mt-3 space-y-2">
              {audit.causes.map((cause) => (
                <li key={cause.code} className="flex flex-wrap items-start justify-between gap-2 rounded-lg bg-[#f8f7f5] px-3 py-2">
                  <div className="min-w-0">
                    <p className="break-words text-xs font-semibold text-[#2b2f33]">
                      <span className="font-mono text-[11px] text-[#65676b]">{cause.count} ×</span> {cause.label}
                    </p>
                    <p className="break-words text-[11px] text-[#65676b]">{cause.fix}</p>
                  </div>
                </li>
              ))}
            </ul>
            {audit.total > 0 && audit.sample.length > 0 && (
              <ul className="mt-2 space-y-1.5">
                {audit.sample.map((item) => (
                  <li key={`${item.code}-${item.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e4e6eb] px-3 py-2">
                    <div className="min-w-0">
                      <p className="break-words text-xs font-semibold text-[#2b2f33]">{item.productName || 'Produit supprimé'}</p>
                      <p className="break-words text-[11px] text-[#65676b]">
                        {DIGITAL_KINDS[item.kind].label} · {item.message}
                      </p>
                    </div>
                    {item.orderId && (
                      <button
                        type="button"
                        onClick={() => router.push(`/orders?order=${encodeURIComponent(String(item.orderId))}`)}
                        className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#d8dadf] bg-white px-3 text-xs font-semibold text-[#2b2f33] hover:bg-[#f7f8fa]"
                      >
                        Ouvrir la commande <ChevronRight size={14} aria-hidden="true" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {audit.total > audit.sample.length && (
              <p className="mt-2 text-[11px] font-semibold text-[#65676b]">
                {audit.total - audit.sample.length} autre{audit.total - audit.sample.length > 1 ? 's' : ''} cas — le diagnostic complet passe par{' '}
                <code className="rounded bg-[#f2f2f2] px-1 py-0.5 font-mono text-[10px]">npm run db:audit:digital</code>.
              </p>
            )}
          </section>
        )}

        {isDigitalStore && relance.length > 0 && (
          <section aria-label="Acheteurs à relancer" className="rounded-2xl border border-[#e4e6eb] bg-white p-3 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-[#2b2f33] sm:text-lg">Acheteurs à relancer</h2>
                <p className="text-sm text-[#65676b]">Envoi reçu, jamais ouvert après 48 h. Un rappel suffit souvent.</p>
              </div>
              <span className="rounded-full bg-[#f2f2f2] px-2 py-0.5 text-[11px] font-semibold text-[#4b4f56]">{alerts?.relanceTotal || relance.length}</span>
            </div>
            <ul className="mt-3 space-y-2">
              {relance.map((entry) => (
                <li key={entry.entitlementId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#f8f7f5] px-3 py-2">
                  <div className="min-w-0">
                    <p className="break-words text-xs font-semibold text-[#2b2f33]">{entry.productName}</p>
                    <p className="break-all text-[11px] text-[#65676b]">{entry.email || 'acheteur sans e-mail'} · {entry.days} j</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void resendAccess(entry.entitlementId)}
                    disabled={!!busyAccess}
                    className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#e4e6eb] bg-white px-3 text-xs font-semibold text-[#4b4f56] hover:bg-[#f2f2f2] disabled:opacity-50"
                  >
                    {busyAccess === entry.entitlementId ? <Loader2 size={14} className="animate-spin spinner-always" aria-hidden="true" /> : <Mail size={14} aria-hidden="true" />}
                    Renvoyer
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div>
{permissions.canViewReports && <section className={`${panelClass} min-h-[300px]`}><div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-base font-semibold text-[#2b2f33] sm:text-lg">Évolution des ventes</h2><p className="mt-0.5 text-sm text-[#65676b]">Montant des commandes sur la période</p></div></div><SalesChart points={data.chart} total={data.revenue} /></section>}

        </div>
        <div><div className="mb-3 px-3 sm:px-0"><h2 className="text-base font-semibold text-[#2b2f33] sm:text-lg">{isDigitalStore ? 'Vos offres' : 'Vos produits'}</h2></div><div className="grid items-stretch gap-4 md:grid-cols-2 xl:grid-cols-3">
{!isDigitalStore && (<>
<section className={panelClass}><div className="flex items-center justify-between gap-2 border-b border-[#e4e6eb] pb-3"><div><h2 className="text-base font-semibold text-[#2b2f33] sm:text-lg">Meilleures ventes</h2><p className="text-sm text-[#65676b]">Quantités vendues sur la période</p></div><Flame size={20} className="text-[#2e3236]" /></div>{data.topSelling.length ? <div className="mt-2">{data.topSelling.map(product => <button key={product.id} onClick={() => router.push(`/product/${product.id}`)} className={listButton}><span className="h-12 w-12 shrink-0"><ProductImage src={product.image} alt={product.name} sizes="48px" containerClassName="rounded-md" /></span><span className="min-w-0 flex-1"><span className="block break-words text-xs font-semibold text-[#2b2f33] sm:truncate sm:text-sm">{product.name}</span><span className="block break-words text-xs text-[#65676b] sm:truncate">{product.category}</span></span><span className="shrink-0 text-sm font-semibold text-[#2e3236]">x{formatNumber(product.sold)}</span></button>)}</div> : <p className="py-8 text-center text-sm text-[#65676b]">Aucune vente sur cette période.</p>}</section>
<section className={panelClass}><div className="flex items-center justify-between gap-2 border-b border-[#e4e6eb] pb-3"><div><h2 className="text-base font-semibold text-[#2b2f33] sm:text-lg">Produits les plus vus</h2><p className="text-sm text-[#65676b]">Vues cumulées</p></div><Eye size={20} className="text-blue-500" /></div>{data.mostVisited.length ? <div className="mt-2">{data.mostVisited.map(product => <button key={product.id} onClick={() => router.push(`/product/${product.id}`)} className={listButton}><span className="h-11 w-11 shrink-0"><ProductImage src={product.image} alt={product.name} sizes="44px" containerClassName="rounded-md" /></span><span className="min-w-0 flex-1"><span className="block break-words text-xs font-semibold text-[#2b2f33] sm:truncate sm:text-sm">{product.name}</span></span><span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-blue-600" aria-label={`${formatNumber(product.views || 0)} vues`}><Eye size={15} aria-hidden="true" />{formatNumber(product.views || 0)}</span></button>)}</div> : <p className="py-8 text-center text-sm text-[#65676b]">Aucune visite enregistrée.</p>}</section>
<section className={panelClass}><div className="flex items-start justify-between gap-2 border-b border-[#e4e6eb] pb-3"><div><h2 className="text-base font-semibold text-[#2b2f33] sm:text-lg">{store?.business_type === 'digital' ? 'Catalogue numérique' : store?.business_type === 'food' ? 'Plats en pause' : 'Alertes de stock'}</h2><p className="text-sm text-[#65676b]">{store?.business_type === 'digital' ? 'Vente sans stock' : store?.business_type === 'food' ? 'Articles indisponibles' : 'Selon vos seuils d’alerte'}</p></div><TriangleAlert size={20} className="shrink-0 text-amber-500" /></div>{data.lowStock.length ? <div className="mt-2">{data.lowStock.map(product => <div key={product.id} className="flex items-center gap-3 rounded-lg p-2"><span className="h-11 w-11 shrink-0"><ProductImage src={product.image} alt={product.name} sizes="44px" containerClassName="rounded-md" /></span><span className="min-w-0 flex-1 break-words text-xs font-semibold text-[#2b2f33] sm:truncate sm:text-sm">{product.name}</span><span className={`shrink-0 text-xs font-semibold ${store?.business_type === 'food' || product.stock < 5 ? 'text-red-500' : 'text-[#333333]'}`} aria-label={store?.business_type === 'food' ? 'En pause' : `${product.stock} en stock`}>{store?.business_type === 'food' ? 'En pause' : product.stock}</span></div>)}</div> : <div className="flex flex-col items-center py-7 text-center text-[#65676b]"><Package size={23} /><p className="mt-2 text-sm">{store?.business_type === 'digital' ? 'Vos offres se vendent sans limite : rien à réapprovisionner.' : store?.business_type === 'food' ? 'Aucun plat en pause.' : 'Aucune alerte de stock.'}</p></div>}</section>
</>)}
{isDigitalStore && (<>
<section className={panelClass}>
  <div className="flex items-center justify-between gap-2 border-b border-[#e4e6eb] pb-3">
    <h2 className="text-base font-semibold text-[#2b2f33] sm:text-lg">Offres qui rapportent</h2>
    <Wallet size={20} className="shrink-0 text-[#2e3236]" />
  </div>
  {data.digital.topEarning.length ? (
    <div className="mt-2">
      {data.digital.topEarning.map(product => (
        <button key={product.id} onClick={() => router.push(`/product/${product.id}`)} className={listButton}>
          <span className="h-12 w-12 shrink-0"><ProductImage src={product.image} alt={product.name} sizes="48px" containerClassName="rounded-md" /></span>
          <span className="min-w-0 flex-1">
            <span className="block break-words text-xs font-semibold text-[#2b2f33] sm:truncate sm:text-sm">{product.name}</span>
            <span className="block break-words text-xs text-[#65676b] sm:truncate">{formatNumber(product.sold)} vente{product.sold > 1 ? 's' : ''}</span>
          </span>
          <span className="shrink-0 text-sm font-semibold text-[#2e3236]">{formatCurrency(product.revenue)}</span>
        </button>
      ))}
    </div>
  ) : <p className="py-8 text-center text-sm text-[#65676b]">Aucune vente numérique sur cette période.</p>}
</section>
<section className={panelClass}>
  <div className="flex items-center justify-between gap-2 border-b border-[#e4e6eb] pb-3">
    <h2 className="text-base font-semibold text-[#2b2f33] sm:text-lg">Les plus vus</h2>
    <Eye size={20} className="shrink-0 text-blue-500" />
  </div>
  {data.digital.mostSeen.length ? (
    <div className="mt-2">
      {data.digital.mostSeen.map(product => (
        <button key={product.id} onClick={() => router.push(`/product/${product.id}`)} className={listButton}>
          <span className="h-11 w-11 shrink-0"><ProductImage src={product.image} alt={product.name} sizes="44px" containerClassName="rounded-md" /></span>
          <span className="min-w-0 flex-1">
            <span className="block break-words text-xs font-semibold text-[#2b2f33] sm:truncate sm:text-sm">{product.name}</span>
            <span className="block text-xs text-[#65676b]">{formatNumber(product.sold)} vente{product.sold > 1 ? 's' : ''}</span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-blue-600" aria-label={`${formatNumber(product.views || 0)} vues`}>
            <Eye size={15} aria-hidden="true" />{formatNumber(product.views || 0)}
          </span>
        </button>
      ))}
    </div>
  ) : <p className="py-8 text-center text-sm text-[#65676b]">Aucune vue ni vente pour l’instant.</p>}
</section>
<section className={panelClass}>
  <div className="flex items-center justify-between gap-2 border-b border-[#e4e6eb] pb-3">
    <h2 className="text-base font-semibold text-[#2b2f33] sm:text-lg">Offres dormantes</h2>
    <Package size={20} className="shrink-0 text-[#2e3236]" />
  </div>
  {data.digital.dormant.length ? (
    <div className="mt-2">
      {data.digital.dormant.map(product => (
        <button key={product.id} onClick={() => router.push(`/product/${product.id}`)} className={listButton}>
          <span className="h-11 w-11 shrink-0"><ProductImage src={product.image} alt={product.name} sizes="44px" containerClassName="rounded-md" /></span>
          <span className="min-w-0 flex-1 break-words text-xs font-semibold text-[#2b2f33] sm:truncate sm:text-sm">{product.name}</span>
          {(product.views || 0) > 0 && (
            <span className="shrink-0 text-xs font-semibold text-blue-600"><Eye size={13} className="mr-1 inline" aria-hidden="true" />{formatNumber(product.views || 0)}</span>
          )}
        </button>
      ))}
    </div>
  ) : (
    <div className="flex flex-col items-center py-7 text-center text-[#65676b]">
      <Package size={23} aria-hidden="true" />
      <p className="mt-2 text-sm">Aucune offre en sommeil.</p>
    </div>
  )}
</section>

</>)}
        </div></div>
      </main>
    </div>
  </div>;
};

export default DashboardView;
