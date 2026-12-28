import type { Metadata } from 'next';
import Link from 'next/link';
import { eq } from 'drizzle-orm';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  MapPin,
  PackageCheck,
  Phone,
  Truck,
} from 'lucide-react';
import { db } from '@/db';
import { RefundRequestForm } from '@/components/buyer/RefundRequestForm';
import { listOrderRefunds, loadBuyerVouchers } from '@/lib/wallet-server';
import { REFUND_CHANNEL_LABELS, REFUND_STATUS_BUYER_LABELS } from '@/constants/wallet';
import { deliveryEvents, orderItems, orders, stores } from '@/db/schema';
import {
  DELIVERY_BUYER_LABELS,
  formatEtaRange,
  isDeliveryStatus,
  type DeliveryStatus,
} from '@/constants/delivery';
import { storeUrl } from '@/lib/store-url';

/**
 * Page publique de suivi : `/suivi/<jeton>`.
 *
 * C'est le lien qu'on envoie par WhatsApp ou par e-mail, souvent avant que
 * l'acheteur n'ait un compte. Elle répond à trois questions, dans cet ordre :
 * « où en est ma commande ? », « quand arrive-t-elle ? », « combien je dois
 * régler ? ».
 *
 * Ce qu'elle ne montre **jamais** : le numéro de rue, le téléphone de
 * l'acheteur, ni aucune autre commande. Le jeton n'ouvre que cette commande.
 */

export const dynamic = 'force-dynamic';

type PageProps = { params: Promise<{ token: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { token } = await params;
  return {
    title: 'Suivi de ma commande',
    // Un lien de commande n'a rien à faire dans un moteur de recherche.
    robots: { index: false, follow: false, nocache: true },
    other: { 'x-robots-tag': 'noindex' },
    openGraph: { title: 'Suivi de ma commande', url: `/suivi/${token}` },
  };
}

/** Progression affichée : quatre étapes lisibles, pas dix statuts internes. */
const STEPS = [
  { key: 'received', label: 'Reçue', icon: CheckCircle2 },
  { key: 'preparing', label: 'En préparation', icon: Clock },
  { key: 'route', label: 'En route', icon: Truck },
  { key: 'delivered', label: 'Livrée', icon: PackageCheck },
] as const;

function progressIndex(status: DeliveryStatus): number {
  switch (status) {
    case 'PENDING':
      return 0;
    case 'PREPARING':
    case 'READY':
      return 1;
    case 'ASSIGNED':
    case 'PICKED_UP':
    case 'IN_TRANSIT':
      return 2;
    case 'DELIVERED':
      return 3;
    default:
      return 1;
  }
}

const formatMoney = (value: unknown) =>
  `${new Intl.NumberFormat('fr-FR').format(Math.round(Number(value) || 0))} F`;

const formatDateTime = (value: Date | null | undefined) => {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString('fr-FR', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export default async function DeliveryTrackingPage({ params }: PageProps) {
  const { token } = await params;

  if (!token || token.length < 8) {
    return <Shell><Notice title="Lien incomplet" body="Ce lien de suivi est incomplet. Demandez-le à nouveau à la boutique." /></Shell>;
  }

  let row:
    | {
        order: typeof orders.$inferSelect;
        storeName: string;
        storeSlug: string;
        storePhone: string | null;
        items: Array<{ id: string; name: string | null; quantity: number; total: string | null }>;
        events: Array<{ id: string; status: string; createdAt: Date }>;
        refunds: Awaited<ReturnType<typeof listOrderRefunds>>;
        vouchers: Awaited<ReturnType<typeof loadBuyerVouchers>>;
      }
    | null = null;

  try {
    const [order] = await db
      .select({
        order: orders,
        storeName: stores.name,
        storeSlug: stores.slug,
        storePhone: stores.phone,
      })
      .from(orders)
      .innerJoin(stores, eq(orders.storeId, stores.id))
      .where(eq(orders.trackingToken, token))
      .limit(1);

    if (order) {
      const [items, events] = await Promise.all([
        db
          .select({
            id: orderItems.id,
            name: orderItems.productName,
            quantity: orderItems.quantity,
            total: orderItems.total,
          })
          .from(orderItems)
          .where(eq(orderItems.orderId, order.order.id)),
        db
          .select({
            id: deliveryEvents.id,
            status: deliveryEvents.status,
            createdAt: deliveryEvents.createdAt,
          })
          .from(deliveryEvents)
          .where(eq(deliveryEvents.orderId, order.order.id)),
      ]);
      /*
       * Remboursements et avoirs de l'acheteur. En cas d'échec (migration pas
       * encore jouée), la page de suivi doit rester utilisable : on dégrade au
       * lieu de renvoyer une erreur.
       */
      const [refunds, vouchers] = await Promise.all([
        listOrderRefunds(order.order.id).catch(() => []),
        loadBuyerVouchers({ phone: order.order.buyerPhone, limit: 10 }).catch(() => []),
      ]);
      row = { ...order, items, events, refunds, vouchers };
    }
  } catch (error) {
    console.error('[suivi] lecture impossible:', error);
    return (
      <Shell>
        <Notice
          title="Réessayez dans un instant"
          body="Nous n’arrivons pas à lire cette commande pour le moment."
        />
      </Shell>
    );
  }

  if (!row) {
    return (
      <Shell>
        <Notice
          title="Commande introuvable"
          body="Ce lien ne correspond à aucune commande. Il a peut-être été tronqué en le copiant."
        />
      </Shell>
    );
  }

  const order = row.order;
  const status: DeliveryStatus = isDeliveryStatus(order.deliveryStatus)
    ? (order.deliveryStatus as DeliveryStatus)
    : 'PENDING';
  const isPickup = order.fulfillment === 'PICKUP' || order.fulfillment === 'DIGITAL';
  const activeIndex = progressIndex(status);
  const failed = status === 'FAILED' || status === 'RETURNED' || status === 'CANCELLED';
  const address = (order.deliveryAddress || {}) as {
    city?: string | null;
    district?: string | null;
    landmark?: string | null;
  };
  const eta = formatEtaRange(order.deliveryEtaMin, order.deliveryEtaMax);
  const shortRef = order.id.slice(-6).toUpperCase();
  const unpaid = String(order.paymentStatus || '').toUpperCase() !== 'PAID';
  const deliveryFee = Number(order.deliveryFee) || 0;

  /* Un appel direct au vendeur : c'est le canal qui règle 90 % des questions. */
  const telHref = row.storePhone ? `tel:${row.storePhone.replace(/[^\d+]/g, '')}` : null;

  return (
    <Shell>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-market-muted-soft">
            {isPickup ? 'Retrait en boutique' : 'Livraison'}
          </p>
          <h1 className="mt-1 break-words text-[21px] font-semibold leading-[1.25] tracking-[-0.02em] text-ink">
            {DELIVERY_BUYER_LABELS[status]}
          </h1>
          <p className="mt-1 text-[12px] leading-4 text-market-muted">
            <Link href={storeUrl(row.storeSlug)} className="hover:text-ink hover:underline">
              {row.storeName}
            </Link>
            <span aria-hidden="true" className="px-1.5 text-line-strong">
              ·
            </span>
            Commande #{shortRef}
          </p>
        </div>
        <span
          className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${
            status === 'DELIVERED'
              ? 'bg-[#f1fbf3] text-emerald-600'
              : failed
                ? 'bg-[#fff7ed] text-[#b45309]'
                : 'bg-[#f5f5f5] text-ink'
          }`}
        >
          {status === 'DELIVERED' ? <Check size={18} strokeWidth={3} /> : <Truck size={18} />}
        </span>
      </div>

      {/* Progression : quatre étapes, la dernière franchie reste verte. */}
      {!isPickup && !failed && (
        <ol className="mt-6 flex items-center gap-1.5">
          {STEPS.map((step, index) => {
            const reached = index <= activeIndex;
            const Icon = step.icon;
            return (
              <li key={step.key} className="min-w-0 flex-1">
                <div
                  className={`h-1 w-full rounded-full ${reached ? 'bg-emerald-500' : 'bg-[#efefef]'}`}
                />
                <span
                  className={`mt-1.5 flex items-center gap-1 text-[10px] font-semibold ${
                    reached ? 'text-ink' : 'text-market-muted-soft'
                  }`}
                >
                  <Icon size={11} aria-hidden="true" />
                  <span className="truncate">{step.label}</span>
                </span>
              </li>
            );
          })}
        </ol>
      )}

      {failed && (
        <div className="mt-5 rounded-xl border border-[#fde3c3] bg-[#fffbf4] p-3">
          <p className="flex items-start gap-2 text-[12px] font-semibold leading-5 text-[#8a5300]">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
            {status === 'FAILED'
              ? 'La livraison n’a pas pu être remise. La boutique vous recontacte pour un nouveau passage.'
              : status === 'RETURNED'
                ? 'La commande est retournée en boutique. Contactez le vendeur pour la récupérer.'
                : 'Cette commande a été annulée.'}
          </p>
        </div>
      )}

      {/* Où et quand */}
      <div className="mt-5 space-y-2 rounded-2xl border border-line-soft bg-white p-3.5">
        {!isPickup && (
          <Row
            icon={<MapPin size={14} />}
            label="Adresse"
            value={
              [address.district, address.city].filter(Boolean).join(' · ') ||
              'Adresse communiquée à la boutique'
            }
            hint={address.landmark ? `Repère : ${address.landmark}` : undefined}
          />
        )}
        {eta && status !== 'DELIVERED' && (
          <Row
            icon={<Clock size={14} />}
            label="Délai annoncé"
            value={eta}
            hint="Le vendeur peut ajuster selon la circulation."
          />
        )}
        {status === 'DELIVERED' && order.deliveredAt && (
          <Row
            icon={<CheckCircle2 size={14} />}
            label="Livrée le"
            value={formatDateTime(order.deliveredAt) || '—'}
          />
        )}
        {/*
         * « Qui sonne à ma porte ? » Le nom du livreur rassure et évite les
         * mauvaises surprises à l'arrivée. Rien n'est affiché si le vendeur
         * livre lui-même sans l'avoir inscrit.
         */}
        {order.deliveryCourierName && (
          <Row
            icon={<Truck size={14} />}
            label="Livreur"
            value={order.deliveryCourierName}
            hint={
              order.deliveryCourierPhone
                ? `Téléphone : ${order.deliveryCourierPhone}`
                : undefined
            }
          />
        )}
        {order.buyerPhone && (
          <Row
            icon={<Phone size={14} />}
            label="Téléphone"
            value={maskPhone(order.buyerPhone)}
            hint="Le livreur vous appelle à l’arrivée."
          />
        )}
      </div>

      {/* Ce qu'il reste à régler */}
      <div className="mt-3 rounded-2xl border border-line-soft bg-white p-3.5">
        <div className="flex items-baseline justify-between gap-3 text-[12px] text-market-muted">
          <span>Articles</span>
          <span className="tabular-nums">{formatMoney(order.subtotal)}</span>
        </div>
        {deliveryFee > 0 && (
          <div className="mt-1 flex items-baseline justify-between gap-3 text-[12px] text-market-muted">
            <span>Livraison</span>
            <span className="tabular-nums">{formatMoney(deliveryFee)}</span>
          </div>
        )}
        <div className="mt-2 flex items-baseline justify-between gap-3 border-t border-line-soft pt-2">
          <span className="text-[12px] font-semibold text-ink">
            {unpaid ? 'À régler à la remise' : 'Total payé'}
          </span>
          <span className="text-[15px] font-semibold tabular-nums text-ink">
            {formatMoney(order.total)}
          </span>
        </div>
        {unpaid && (
          <p className="mt-1.5 text-[11px] leading-4 text-market-muted">
            Le paiement se fait en espèces ou par mobile money, directement au vendeur.
          </p>
        )}
      </div>

      {/*
       * Avoirs et remboursements.
       *
       * Le client voit d'abord ses avoirs (utilisables tout de suite), puis
       * l'état de sa demande s'il en a fait une. Le formulaire n'apparaît que
       * si la commande est payée et qu'aucune demande n'est ouverte : on ne
       * propose pas de rembourser deux fois la même chose.
       */}
      {!unpaid && row.vouchers.length > 0 && (
        <div className="mt-3 rounded-2xl border border-line-soft bg-white p-3.5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-market-muted-soft">
            Vos avoirs
          </p>
          <ul className="mt-1.5 space-y-1.5">
            {row.vouchers.map((voucher) => (
              <li key={voucher.id} className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold tabular-nums text-ink">{voucher.code}</p>
                  <p className="text-[11px] leading-4 text-market-muted">
                    {formatMoney(voucher.remaining)} utilisables
                    {voucher.expiresAt
                      ? ` · expire le ${new Date(voucher.expiresAt).toLocaleDateString('fr-FR')}`
                      : ''}
                  </p>
                </div>
                <span className="shrink-0 rounded-md bg-[#f2f2f2] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#5f6368]">
                  Avoir
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-[11px] leading-4 text-market-muted">
            Saisissez ce code au moment de payer (« J’ai un code »). Un avoir ne se retire pas en espèces.
          </p>
        </div>
      )}

      {row.refunds.length > 0 && (
        <div className="mt-3 rounded-2xl border border-line-soft bg-white p-3.5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-market-muted-soft">
            Remboursement
          </p>
          <ul className="mt-1.5 space-y-2">
            {row.refunds.map((refund) => (
              <li key={refund.id}>
                <p className="text-[12.5px] font-semibold text-ink">
                  {formatMoney(refund.amount)} ·{' '}
                  {REFUND_CHANNEL_LABELS[refund.channel as 'CREDIT' | 'CASH'] || refund.channel}
                </p>
                <p className="text-[11px] leading-4 text-market-muted">
                  {REFUND_STATUS_BUYER_LABELS[refund.status as keyof typeof REFUND_STATUS_BUYER_LABELS] ||
                    refund.status}
                </p>
                {refund.providerRef && (
                  <p className="text-[11px] font-medium text-ink">Référence : {refund.providerRef}</p>
                )}
                {refund.voucherCode && (
                  <p className="text-[11px] font-medium text-ink">Avoir : {refund.voucherCode}</p>
                )}
                {refund.sellerNote && (
                  <p className="text-[11px] italic leading-4 text-market-muted">« {refund.sellerNote} »</p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {!unpaid &&
        !row.refunds.some((refund) =>
          ['REQUESTED', 'ACCEPTED', 'ESCALATED'].includes(String(refund.status)),
        ) &&
        !row.refunds.some((refund) => String(refund.status) === 'REFUNDED') && (
          <RefundRequestForm token={token} amount={Number(order.total) || 0} />
        )}

      {/* Articles : la quantité suffit, le prix unitaire n'apporte rien ici. */}
      {row.items.length > 0 && (
        <div className="mt-3 rounded-2xl border border-line-soft bg-white p-3.5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-market-muted-soft">
            {row.items.length} article{row.items.length > 1 ? 's' : ''}
          </p>
          <ul className="mt-2 space-y-1.5">
            {row.items.map((item) => (
              <li key={item.id} className="flex items-baseline justify-between gap-3 text-[12px]">
                <span className="min-w-0 truncate text-ink">{item.name || 'Article'}</span>
                <span className="shrink-0 tabular-nums text-market-muted">×{item.quantity}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-5 flex flex-wrap gap-2">
        {telHref && (
          <a
            href={telHref}
            className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-ink px-4 text-[13px] font-semibold text-white transition-colors hover:bg-[#454b52]"
          >
            <Phone size={14} /> Appeler la boutique
          </a>
        )}
        <Link
          href={storeUrl(row.storeSlug)}
          className="flex h-11 flex-1 items-center justify-center rounded-xl border border-line-soft px-4 text-[13px] font-semibold text-ink transition-colors hover:bg-[#fafafa]"
        >
          Voir la boutique
        </Link>
      </div>

      <p className="mt-6 text-center text-[11px] leading-4 text-market-muted-soft">
        Lien personnel : il n’ouvre que cette commande. Ne le partagez pas.
      </p>
    </Shell>
  );
}

function Row({
  icon,
  label,
  value,
  hint,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="mt-0.5 shrink-0 text-market-muted">{icon}</span>
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-market-muted-soft">
          {label}
        </p>
        <p className="break-words text-[13px] font-semibold leading-5 text-ink">{value}</p>
        {hint && <p className="text-[11px] leading-4 text-market-muted">{hint}</p>}
      </div>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-dvh bg-[#fafafa]">
      <div className="mx-auto flex min-h-dvh w-full max-w-[460px] flex-col px-4 pb-10 pt-6 sm:px-5">
        <Link href="/" className="text-[15px] font-semibold tracking-tight text-ink">
          Pos<span className="text-market">Market</span>
        </Link>
        <div className="pt-6">{children}</div>
      </div>
    </main>
  );
}

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <div>
      <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#fff7ed] text-[#b45309]">
        <AlertTriangle size={18} aria-hidden="true" />
      </span>
      <h1 className="mt-4 text-[19px] font-semibold leading-tight tracking-[-0.01em] text-ink">
        {title}
      </h1>
      <p className="mt-1.5 text-[13px] leading-5 text-market-muted">{body}</p>
    </div>
  );
}

/** `+229 01 97 12 34 56` → `•• •• 12 34 56` : de quoi reconnaître, pas de quoi collecter. */
function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 6) return '•••';
  return `••• •• ${digits.slice(-2)} ${digits.slice(-4, -2)} ${digits.slice(-6, -4)}`;
}
