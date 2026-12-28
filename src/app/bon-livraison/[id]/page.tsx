import type { Metadata } from 'next';
import Link from 'next/link';
import { eq } from 'drizzle-orm';
import { AlertTriangle } from 'lucide-react';
import { db } from '@/db';
import { orderItems, orders, stores } from '@/db/schema';
import { requireStoreAccess } from '@/lib/authorization';
import { PrintButton } from '@/components/delivery/PrintButton';
import { storeUrl } from '@/lib/store-url';

/**
 * Bon de livraison (A5).
 *
 * C'est le papier que le livreur emporte : il doit tenir dans une poche, se
 * lire au soleil et se signer. Deux colonnes d'informations (qui / où), la
 * liste des articles avec les quantités, **le montant à encaisser** et une
 * case de signature. Rien d'autre.
 *
 * Page hors espace vendeur (pas de menu, pas de barre latérale) pour que
 * l'impression ne contienne que le bon, mais protégée par la même garde
 * d'accès : seule la boutique propriétaire de la commande peut l'ouvrir.
 */

export const dynamic = 'force-dynamic';

type PageProps = { params: Promise<{ id: string }> };

export const metadata: Metadata = {
  title: 'Bon de livraison',
  robots: { index: false, follow: false, nocache: true },
};

const formatMoney = (value: unknown) =>
  `${new Intl.NumberFormat('fr-FR').format(Math.round(Number(value) || 0))} F`;

const formatDate = (value: Date | string | null | undefined) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export default async function DeliveryNotePage({ params }: PageProps) {
  const { id } = await params;

  const [row] = await db
    .select({
      order: orders,
      storeName: stores.name,
      storeSlug: stores.slug,
      storePhone: stores.phone,
      storeAddress: stores.address,
    })
    .from(orders)
    .innerJoin(stores, eq(orders.storeId, stores.id))
    .where(eq(orders.id, id))
    .limit(1);

  if (!row) {
    return <Shell><Blocked title="Commande introuvable" body="Ce bon ne correspond à aucune commande." /></Shell>;
  }

  // La garde est la même que pour l'espace vendeur : un identifiant de commande
  // ne doit jamais suffire à lire une adresse de livraison.
  const access = await requireStoreAccess(row.order.storeId);
  if (!access.ok) {
    return <Shell><Blocked title="Accès refusé" body="Ce bon appartient à une autre boutique." /></Shell>;
  }

  const items = await db
    .select({
      id: orderItems.id,
      name: orderItems.productName,
      quantity: orderItems.quantity,
      total: orderItems.total,
      variantLabel: orderItems.variantLabel,
    })
    .from(orderItems)
    .where(eq(orderItems.orderId, id));

  const order = row.order;
  const address = (order.deliveryAddress || {}) as {
    name?: string | null;
    phone?: string | null;
    address?: string | null;
    city?: string | null;
    district?: string | null;
    landmark?: string | null;
    instructions?: string | null;
  };
  const unpaid = String(order.paymentStatus || '').toUpperCase() !== 'PAID';
  const deliveryFee = Number(order.deliveryFee) || 0;
  const shortRef = order.id.slice(-6).toUpperCase();
  const articleCount = items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);

  return (
    <Shell>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href="/orders" className="text-[13px] font-semibold text-stone-600 hover:text-stone-900">
          ← Retour aux commandes
        </Link>
        <PrintButton />
      </div>

      <article className="mx-auto w-full max-w-[560px] rounded-xl border border-stone-200 bg-white p-5 text-stone-900 print:max-w-none print:rounded-none print:border-0 print:p-0">
        {/* En-tête */}
        <header className="flex items-start justify-between gap-4 border-b border-stone-200 pb-3">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-stone-400">
              Bon de livraison
            </p>
            <h1 className="mt-0.5 break-words text-[17px] font-semibold leading-tight">
              {row.storeName}
            </h1>
            {row.storeAddress && (
              <p className="mt-0.5 text-[11px] leading-4 text-stone-500">{row.storeAddress}</p>
            )}
            {row.storePhone && (
              <p className="text-[11px] leading-4 text-stone-500">{row.storePhone}</p>
            )}
          </div>
          <div className="shrink-0 text-right">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-stone-400">
              Commande
            </p>
            <p className="text-[15px] font-semibold tabular-nums">#{shortRef}</p>
            <p className="mt-0.5 text-[11px] text-stone-500">{formatDate(order.date)}</p>
          </div>
        </header>

        {/* Destinataire */}
        <section className="grid gap-3 border-b border-stone-200 py-3 sm:grid-cols-2">
          <div className="min-w-0">
            <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-stone-400">
              Livrer à
            </p>
            <p className="mt-0.5 break-words text-[13px] font-semibold leading-snug">
              {address.name || 'Client'}
            </p>
            {address.phone && (
              <p className="text-[12px] font-semibold tabular-nums">{address.phone}</p>
            )}
            <p className="mt-0.5 break-words text-[11px] leading-4 text-stone-600">
              {[address.address, address.district, address.city].filter(Boolean).join(', ') ||
                'Retrait en boutique'}
            </p>
            {address.landmark && (
              <p className="text-[11px] leading-4 text-stone-500">Repère : {address.landmark}</p>
            )}
          </div>
          <div className="min-w-0">
            <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-stone-400">
              Consignes
            </p>
            <p className="mt-0.5 break-words text-[11px] leading-4 text-stone-600">
              {address.instructions || '—'}
            </p>
            {order.deliveryEtaMin || order.deliveryEtaMax ? (
              <p className="mt-1 text-[11px] leading-4 text-stone-500">
                Délai annoncé : {order.deliveryEtaMin ?? '?'}–{order.deliveryEtaMax ?? '?'} min
              </p>
            ) : null}
            <p className="mt-1 text-[11px] leading-4 text-stone-500">
              {articleCount} article{articleCount > 1 ? 's' : ''}
            </p>
            <p className="mt-1 text-[11px] leading-4 text-stone-500">
              Livreur : {order.deliveryCourierName || 'vendeur'}
              {order.deliveryCourierPhone ? ` · ${order.deliveryCourierPhone}` : ''}
            </p>
          </div>
        </section>

        {/* Articles */}
        <section className="py-3">
          <table className="w-full border-collapse text-[11px]">
            <thead>
              <tr className="border-b border-stone-200 text-left text-[9px] uppercase tracking-[0.12em] text-stone-400">
                <th className="pb-1 font-semibold">Article</th>
                <th className="w-10 pb-1 text-center font-semibold">Qté</th>
                <th className="w-20 pb-1 text-right font-semibold">Montant</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id} className="border-b border-stone-100 last:border-0">
                  <td className="py-1.5 pr-2">
                    <span className="block break-words font-medium leading-snug">
                      {item.name || 'Article'}
                    </span>
                    {item.variantLabel && (
                      <span className="block text-[10px] leading-3 text-stone-500">
                        {item.variantLabel}
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 text-center tabular-nums">{item.quantity}</td>
                  <td className="py-1.5 text-right tabular-nums">{formatMoney(item.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {/* Montants */}
        <section className="border-t border-stone-200 pt-2">
          <div className="flex items-baseline justify-between text-[11px] text-stone-500">
            <span>Articles</span>
            <span className="tabular-nums">{formatMoney(order.subtotal)}</span>
          </div>
          {deliveryFee > 0 && (
            <div className="flex items-baseline justify-between text-[11px] text-stone-500">
              <span>Frais de livraison</span>
              <span className="tabular-nums">{formatMoney(deliveryFee)}</span>
            </div>
          )}
          <div className="mt-1 flex items-baseline justify-between border-t border-stone-200 pt-1.5">
            <span className="text-[12px] font-semibold">
              {unpaid ? 'À encaisser à la remise' : 'Déjà payé'}
            </span>
            <span className="text-[16px] font-semibold tabular-nums">
              {unpaid ? formatMoney(order.total) : '0 F'}
            </span>
          </div>
          {!unpaid && (
            <p className="mt-1 text-[10px] text-stone-500">
              Paiement reçu par la boutique ({order.paymentMethod}). Aucun montant à
              demander au client.
            </p>
          )}
        </section>

        {/* Signature */}
        <section className="mt-4 grid grid-cols-2 gap-4 border-t border-dashed border-stone-300 pt-3 text-[9px] uppercase tracking-[0.12em] text-stone-400">
          <div>
            <p>Signature du livreur</p>
            <div className="mt-6 border-t border-stone-300" />
          </div>
          <div>
            <p>Signature du client</p>
            <div className="mt-6 border-t border-stone-300" />
          </div>
        </section>

        <p className="mt-3 text-center text-[9px] text-stone-400">
          {storeUrl(row.storeSlug)} · PosMarket
        </p>
      </article>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-dvh bg-stone-100 px-3 py-6 print:bg-white print:p-0">
      <div className="mx-auto w-full max-w-[620px] print:max-w-none">{children}</div>
    </main>
  );
}

function Blocked({ title, body }: { title: string; body: string }) {
  return (
    <div className="mx-auto max-w-[420px] rounded-xl border border-stone-200 bg-white p-5">
      <span className="grid h-9 w-9 place-items-center rounded-lg bg-[#fff7ed] text-[#b45309]">
        <AlertTriangle size={16} aria-hidden="true" />
      </span>
      <h1 className="mt-3 text-[17px] font-semibold">{title}</h1>
      <p className="mt-1 text-[13px] leading-5 text-stone-500">{body}</p>
      <Link href="/orders" className="mt-4 inline-block text-[13px] font-semibold text-stone-700 underline">
        Retour aux commandes
      </Link>
    </div>
  );
}
