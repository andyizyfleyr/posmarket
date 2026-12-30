import type { Metadata } from 'next';
import Link from 'next/link';
import {
  AlertTriangle,
  Check,
  Clock,
  Download,
  KeyRound,
  MapPin,
  Phone,
  Store,
  Truck,
} from 'lucide-react';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import {
  deliveryEvents,
  digitalEntitlements,
  orderItems,
  orderPayments,
  orders,
  products,
  stores,
} from '@/db/schema';
import {
  DELIVERY_BUYER_LABELS,
  formatEtaRange,
  isDeliveryStatus,
  type DeliveryStatus,
} from '@/constants/delivery';
import { storeUrl } from '@/lib/store-url';
import { saspayCheckoutHostAllowed } from '@/lib/saspay';
import { confirmStorePaymentByTrackingToken, paymentMethodDisplayLabel } from '@/lib/store-payments';
import { digitalDownloadPath } from '@/lib/digital-link';
import { DIGITAL_KINDS, digitalTrackingCopy, normalizeDigitalKind, type DigitalKind } from '@/lib/digital-cta';
import PaymentConfirmationWatcher from '@/components/storefront/PaymentConfirmationWatcher';
import CopyReference from '@/components/storefront/CopyReference';

/**
 * Page publique de suivi : `/suivi/<jeton>`.
 *
 * C'est le lien qu'on envoie par WhatsApp ou par e-mail, souvent avant que
 * l'acheteur n'ait un compte. Elle répond à trois questions, dans cet ordre :
 * « où en est ma commande ? », « quand arrive-t-elle ? », « combien je dois
 * régler ? ».
 *
 * Mise en page : **une seule colonne, un seul verdict**. En haut, un bloc teinté
 * qui donne l'état et l'unique action utile ; en dessous, les faits horodatés,
 * le récapitulatif de paiement, puis les articles. Aucune carte ne s'affiche
 * vide : une section sans ligne n'existe pas.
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

/* ------------------------------------------------------------------ *
 * Mise en forme
 * ------------------------------------------------------------------ */

const formatMoney = (value: unknown) =>
  `${new Intl.NumberFormat('fr-FR').format(Math.round(Number(value) || 0))} F`;

/** Heure seule dans la journée, date + heure au-delà : la timeline reste dense. */
function formatMoment(value: Date | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const sameDay = new Date().toDateString() === date.toDateString();
  return date.toLocaleString('fr-FR', {
    ...(sameDay ? {} : { day: 'numeric', month: 'short' }),
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** `+229 01 97 12 34 56` → `••• •• 12 34 56` : de quoi reconnaître, pas de quoi collecter. */
function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 6) return '•••';
  return `••• •• ${digits.slice(-2)} ${digits.slice(-4, -2)} ${digits.slice(-6, -4)}`;
}

/* ------------------------------------------------------------------ *
 * Chronologie
 * ------------------------------------------------------------------ */

type Step = { key: string; label: string; at: Date | null; state: 'done' | 'current' | 'todo' };

/** Ramène les dix statuts de livraison à quatre jalons lisibles. */
function deliveryStepKey(status: string): string {
  if (['PREPARING', 'READY'].includes(status)) return 'prepared';
  if (['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].includes(status)) return 'route';
  if (status === 'DELIVERED') return 'delivered';
  return 'received';
}

/**
 * Un jalon n'invente jamais d'heure.
 *
 * Le vendeur ne date pas toujours ses étapes : on préfère un tiret à une heure
 * fausse. Les faits viennent de la commande quand elle en porte (création,
 * paiement) et des événements de livraison sinon.
 */
function buildTimeline(input: {
  isDigital: boolean;
  isPickup: boolean;
  status: DeliveryStatus;
  orderCreatedAt: Date | null;
  paidAt: Date | null;
  deliveredAt: Date | null;
  downloadsCount: number;
  events: Array<{ status: string; createdAt: Date }>;
}): Step[] {
  const firstEvent = (key: string) =>
    input.events.find((event) => deliveryStepKey(event.status) === key)?.createdAt ?? null;

  const raw: Array<{ key: string; label: string; at: Date | null }> = input.isDigital
    ? [
        { key: 'received', label: 'Commande reçue', at: input.orderCreatedAt },
        { key: 'paid', label: 'Paiement reçu', at: input.paidAt },
        {
          key: 'ready',
          label: input.downloadsCount > 1 ? 'Fichiers ouverts' : 'Fichier ouvert',
          at: input.paidAt,
        },
      ]
    : input.isPickup
      ? [
          { key: 'received', label: 'Commande reçue', at: input.orderCreatedAt },
          { key: 'paid', label: 'Paiement reçu', at: input.paidAt },
          { key: 'prepared', label: 'Prête en boutique', at: firstEvent('prepared') },
          { key: 'delivered', label: 'Retirée', at: input.deliveredAt },
        ]
      : [
          { key: 'received', label: 'Commande reçue', at: input.orderCreatedAt },
          { key: 'paid', label: 'Paiement reçu', at: input.paidAt },
          { key: 'prepared', label: 'Préparée', at: firstEvent('prepared') },
          { key: 'route', label: 'En route', at: firstEvent('route') },
          { key: 'delivered', label: 'Livrée', at: input.deliveredAt },
        ];

  const reached = raw.map((step) => Boolean(step.at));
  const nextIndex = reached.findIndex((done) => !done);

  return raw.map((step, index) => ({
    ...step,
    state:
      reached[index]
        ? 'done'
        : index === nextIndex
          ? 'current'
          : 'todo',
  }));
}

/* ------------------------------------------------------------------ *
 * Page
 * ------------------------------------------------------------------ */

export default async function DeliveryTrackingPage({ params }: PageProps) {
  const { token } = await params;

  if (!token || token.length < 8) {
    return (
      <Shell>
        <Notice
          title="Lien incomplet"
          body="Ce lien de suivi est incomplet. Demandez-le à nouveau à la boutique."
        />
      </Shell>
    );
  }

  type TrackingRow = {
    order: typeof orders.$inferSelect;
    storeName: string;
    storeSlug: string;
    storePhone: string | null;
    items: Array<{ id: string; name: string | null; quantity: number; total: string | null }>;
    events: Array<{ id: string; status: string; createdAt: Date }>;
    /** Natures vendues : elles décident du vocabulaire affiché. */
    kinds: Array<{ kind: string | null }>;
    /** Fichiers, accès, clés : de quoi ouvrir ce qui a été acheté. */
    downloads: Array<{ token: string; name: string; kind: string }>;
    /** Guichet ouvert : sans ce lien, qui ferme l'onglet ne peut plus payer. */
    payUrl: string | null;
    /** Paiement en ligne à revérifier auprès du fournisseur. */
    pendingOnline: { provider: string; updatedAt: Date | null } | null;
    /** Preuve d'encaissement : moyen, heure, référence. */
    payment: { provider: string; paidAt: Date | null; reference: string | null } | null;
  };

  /**
   * Une lecture unique de la commande.
   *
   * Extraite en fonction parce que la page la rejoue : un paiement mobile money
   * peut avoir abouti sans que le webhook soit arrivé, et il faut alors relire
   * la commande **après** l'avoir fait confirmer. Sans cette seconde lecture,
   * l'acheteur qui venait de payer relisait « Payer maintenant ».
   */
  const load = async (): Promise<TrackingRow | null> => {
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
    if (!order) return null;

    const [items, events, kinds, payments, downloads] = await Promise.all([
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
      db
        .select({ kind: digitalEntitlements.kind })
        .from(digitalEntitlements)
        .where(eq(digitalEntitlements.orderId, order.order.id)),
      db
        .select({
          provider: orderPayments.provider,
          status: orderPayments.status,
          checkoutUrl: orderPayments.checkoutUrl,
          paidAt: orderPayments.paidAt,
          reference: orderPayments.reference,
          providerCheckoutId: orderPayments.providerCheckoutId,
          updatedAt: orderPayments.updatedAt,
        })
        .from(orderPayments)
        .where(eq(orderPayments.orderId, order.order.id))
        .limit(1),
      db
        .select({
          token: digitalEntitlements.token,
          status: digitalEntitlements.status,
          expiresAt: digitalEntitlements.expiresAt,
          revokedAt: digitalEntitlements.revokedAt,
          kind: digitalEntitlements.kind,
          productName: products.name,
        })
        .from(digitalEntitlements)
        .leftJoin(products, eq(products.id, digitalEntitlements.productId))
        .where(eq(digitalEntitlements.orderId, order.order.id)),
    ]);

    /*
     * Un lien n'est proposé que s'il peut réellement ouvrir quelque chose :
     * révoqué, expiré ou en précommande, il mènerait à une page d'excuse. La
     * page de téléchargement reste seule juge du quota.
     */
    const now = Date.now();
    const usable = downloads
      .filter(
        (item) =>
          item.status === 'active' &&
          !item.revokedAt &&
          (!item.expiresAt || new Date(item.expiresAt).getTime() > now),
      )
      .map((item) => ({
        token: item.token,
        name: item.productName || 'Votre achat',
        kind: item.kind,
      }));

    /*
     * Le lien de guichet vient de la base : on le rend uniquement pour SasPay,
     * en attente, et sur un hôte de confiance — jamais une URL arbitraire qui
     * transformerait la page publique en redirection ouverte.
     */
    const pending = payments[0];
    let payUrl: string | null = null;
    if (pending?.provider === 'saspay' && pending.status === 'PENDING' && pending.checkoutUrl) {
      try {
        const url = new URL(pending.checkoutUrl);
        if (url.protocol === 'https:' && saspayCheckoutHostAllowed(url.hostname)) payUrl = url.toString();
      } catch {
        payUrl = null;
      }
    }

    const gatewayOpen = Boolean(
      pending &&
        pending.status === 'PENDING' &&
        pending.provider !== 'cod' &&
        pending.provider !== 'ussd' &&
        pending.providerCheckoutId,
    );

    return {
      ...order,
      items,
      events,
      kinds,
      downloads: usable,
      payUrl,
      pendingOnline: gatewayOpen
        ? { provider: pending!.provider, updatedAt: pending!.updatedAt ?? null }
        : null,
      payment:
        pending && pending.status === 'PAID'
          ? {
              provider: pending.provider,
              paidAt: pending.paidAt ?? null,
              reference: pending.reference ?? null,
            }
          : null,
    };
  };

  let row: TrackingRow | null = null;

  try {
    row = await load();
    /*
     * Le webhook d'un fournisseur ne vient pas toujours (URL non déclarée chez
     * lui, panne réseau, redéploiement) et le retour du guichet n'est pas
     * garanti : on redemande donc l'état réel à la source, une fois, à
     * l'ouverture. Borné dans le temps — un guichet lent ne doit pas retarder
     * l'affichage, le navigateur réessaiera tout seul.
     */
    const recent =
      row?.pendingOnline?.updatedAt != null &&
      Date.now() - new Date(row.pendingOnline.updatedAt).getTime() < 5_000;
    if (row && row.pendingOnline && !recent && String(row.order.paymentStatus).toUpperCase() !== 'PAID') {
      const confirmed = await Promise.race([
        confirmStorePaymentByTrackingToken({ orderId: row.order.id, trackingToken: token }).catch(
          (error) => {
            console.error('[suivi] confirmation du paiement impossible:', error);
            return { success: false as const };
          },
        ),
        new Promise<{ success: false }>((resolve) => setTimeout(() => resolve({ success: false }), 4_000)),
      ]);
      if (confirmed.success && String((confirmed as { status?: string }).status || '').toUpperCase() === 'PAID') {
        row = await load();
      }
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
  /*
   * Trois remises, trois histoires. Un achat de fichier n'est ni un retrait ni
   * une livraison : il n'a pas de chronologie de transport parce que rien ne
   * se déplace.
   */
  const isDigital = order.fulfillment === 'DIGITAL';
  const isPickup = order.fulfillment === 'PICKUP';
  const digitalKinds = Array.from(
    new Set((row.kinds || []).map((k) => normalizeDigitalKind(k.kind))),
  ) as DigitalKind[];
  const primaryKind: DigitalKind = digitalKinds[0] ?? 'file';
  const digitalCopy = digitalTrackingCopy(primaryKind);
  const digitalLabel =
    digitalKinds.length > 1 ? 'Achats numériques' : DIGITAL_KINDS[primaryKind].label;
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
  const discount = Number(order.discountAmount) || 0;
  const total = Number(order.total) || 0;
  const addressLine = [address.district, address.city].filter(Boolean).join(' · ');
  const telHref = row.storePhone ? `tel:${row.storePhone.replace(/[^\d+]/g, '')}` : null;

  /* Un seul bouton plein sur la page : celui du bloc de tête. */
  const primaryDownload = !unpaid && isDigital ? (row.downloads[0] ?? null) : null;

  const hero = (() => {
    if (failed) {
      return {
        tone: 'failed' as const,
        icon: <AlertTriangle size={20} aria-hidden="true" />,
        title:
          status === 'CANCELLED'
            ? 'Commande annulée'
            : status === 'RETURNED'
              ? 'Colis retourné en boutique'
              : 'Livraison à reprogrammer',
        facts: [
          status === 'CANCELLED'
            ? 'Aucun paiement ne sera prélevé.'
            : 'La boutique vous recontacte pour un nouveau passage.',
        ],
      };
    }
    if (isDigital) {
      return unpaid
        ? {
            tone: 'wait' as const,
            icon: <Clock size={20} aria-hidden="true" />,
            // Le montant est répété par le bouton : ici, on nomme la situation.
            title: digitalCopy.waiting,
            facts: [digitalCopy.note],
          }
        : {
            tone: 'paid' as const,
            icon:
              primaryKind === 'license' ? (
                <KeyRound size={20} aria-hidden="true" />
              ) : (
                <Check size={20} strokeWidth={3} aria-hidden="true" />
              ),
            title: digitalCopy.ready,
            facts: row.downloads.length > 0 ? [digitalCopy.note] : ['Votre accès arrive dans un instant.'],
          };
    }
    return unpaid
      ? {
          tone: 'wait' as const,
          icon: <Clock size={20} aria-hidden="true" />,
          title: isPickup ? `À régler au retrait · ${formatMoney(total)}` : `À régler · ${formatMoney(total)}`,
          facts: [
            isPickup
              ? 'La boutique vous remet la commande contre paiement.'
              : 'Le livreur encaisse à la remise, ou réglez en ligne.',
          ],
        }
      : {
          tone: status === 'DELIVERED' ? ('paid' as const) : ('moving' as const),
          icon: status === 'DELIVERED' ? <Check size={20} strokeWidth={3} aria-hidden="true" /> : <Truck size={20} aria-hidden="true" />,
          title: DELIVERY_BUYER_LABELS[status],
          facts: [
            eta && status !== 'DELIVERED' ? eta : null,
            isPickup ? 'Retrait en boutique' : addressLine || null,
          ].filter((fact): fact is string => Boolean(fact)),
        };
  })();

  const timeline = failed
    ? []
    : buildTimeline({
        isDigital,
        isPickup,
        status,
        orderCreatedAt: order.createdAt ?? null,
        paidAt: row.payment?.paidAt ?? null,
        deliveredAt: order.deliveredAt ?? null,
        downloadsCount: row.downloads.length,
        events: row.events,
      });

  /* Faits de paiement : on n'affiche que ce qui est vrai. */
  const paidFacts = [
    row.payment ? paymentMethodDisplayLabel(row.payment.provider) : null,
    row.payment?.paidAt ? formatMoment(row.payment.paidAt) : null,
  ].filter((fact): fact is string => Boolean(fact));

  const toneStyles = {
    paid: 'border-emerald-100 bg-emerald-50/70',
    wait: 'border-amber-100 bg-amber-50/70',
    moving: 'border-line bg-white',
    failed: 'border-rose-100 bg-rose-50/60',
  } as const;

  const toneIconStyles = {
    paid: 'text-emerald-600',
    wait: 'text-amber-700',
    moving: 'text-ink',
    failed: 'text-rose-600',
  } as const;

  return (
    <Shell>
      {/* Contexte : où, quoi, quel numéro. Une seule ligne, jamais coupée. */}
      <div className="flex items-baseline gap-1.5 text-[11px] font-semibold text-market-muted">
        <Link href={storeUrl(row.storeSlug)} className="min-w-0 truncate hover:text-ink hover:underline">
          {row.storeName}
        </Link>
        <span aria-hidden="true" className="text-line-strong">·</span>
        <span className="shrink-0 tabular-nums">Commande #{shortRef}</span>
      </div>

      {/* Verdict + action unique */}
      <section
        className={`mt-2 rounded-2xl border p-4 ${toneStyles[hero.tone]}`}
        aria-live="polite"
      >
        <div className="flex items-start gap-3">
          <span className={`mt-0.5 shrink-0 ${toneIconStyles[hero.tone]}`}>{hero.icon}</span>
          <div className="min-w-0 flex-1">
            <h1 className="text-[19px] font-semibold leading-[1.25] tracking-[-0.02em] text-ink">
              {hero.title}
            </h1>
            {hero.facts.length > 0 && (
              <p className="mt-1 text-[12px] leading-5 text-market-muted">{hero.facts.join(' · ')}</p>
            )}
          </div>
        </div>

        {primaryDownload && (
          <Link
            href={digitalDownloadPath(primaryDownload.token)}
            className="mt-3.5 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-ink text-[14px] font-semibold text-white transition-colors hover:bg-brand-hover"
          >
            <Download size={16} aria-hidden="true" />
            {row.downloads.length > 1 ? 'Ouvrir mes achats' : 'Ouvrir mon achat'}
          </Link>
        )}

        {unpaid && row.payUrl && (
          <a
            href={row.payUrl}
            rel="noopener noreferrer"
            className="mt-3.5 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-ink text-[14px] font-semibold text-white transition-colors hover:bg-brand-hover"
          >
            Payer {formatMoney(total)}
          </a>
        )}

        {/* Un guichet ouvert se surveille : le paiement se confirme tout seul. */}
        {unpaid && row.pendingOnline && (
          <PaymentConfirmationWatcher orderId={order.id} trackingToken={token} />
        )}
      </section>

      {/* Les faits, horodatés. Aucun jalon futur cliquable : c'est un relevé. */}
      {timeline.length > 0 && (
        <Section label="Suivi">
          <ol role="list" className="mt-1">
            {timeline.map((step, index) => (
              <li key={step.key} className="relative flex gap-3 pb-3.5 last:pb-0">
                {index < timeline.length - 1 && (
                  <span
                    aria-hidden="true"
                    className="absolute left-[5px] top-2.5 -bottom-1 w-px bg-line-strong"
                  />
                )}
                <span
                  aria-hidden="true"
                  className={`relative mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${
                    step.state === 'done'
                      ? 'bg-ink'
                      : step.state === 'current'
                        ? 'bg-white ring-2 ring-ink'
                        : 'bg-white ring-1 ring-line-strong'
                  }`}
                />
                <div className="flex min-w-0 flex-1 items-baseline justify-between gap-3">
                  <span
                    className={`min-w-0 truncate text-[13px] ${
                      step.state === 'todo' ? 'text-market-muted-soft' : 'font-semibold text-ink'
                    }`}
                  >
                    {step.label}
                  </span>
                  <span className="shrink-0 text-[11px] tabular-nums text-market-muted-soft">
                    {step.at ? formatMoment(step.at) : '—'}
                  </span>
                </div>
              </li>
            ))}
          </ol>
        </Section>
      )}

      {/* Récapitulatif : les chiffres et la preuve de paiement, au même endroit. */}
      <Section label="Récapitulatif">
        <ReceiptRow label="Articles" value={formatMoney(order.subtotal)} />
        {deliveryFee > 0 && !isDigital && (
          <ReceiptRow label="Livraison" value={formatMoney(deliveryFee)} />
        )}
        {discount > 0 && <ReceiptRow label="Remise" value={`− ${formatMoney(discount)}`} />}
        <div className="mt-2 flex items-baseline justify-between gap-3 border-t border-line pt-2.5">
          <span className="text-[12px] font-semibold text-ink">
            {unpaid ? (isDigital ? 'À payer' : 'À régler à la remise') : 'Total payé'}
          </span>
          <span className="text-[16px] font-semibold tabular-nums text-ink">
            {formatMoney(total)}
          </span>
        </div>

        {!unpaid && paidFacts.length > 0 && (
          <p className="mt-1 flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
            <Check size={12} strokeWidth={3} aria-hidden="true" />
            {paidFacts.join(' · ')}
          </p>
        )}

        {row.payment?.reference && (
          <div className="mt-2.5 flex items-center justify-between gap-3 border-t border-line pt-2.5">
            <span className="text-[11px] text-market-muted">Référence</span>
            <span className="flex min-w-0 items-center">
              <span className="truncate font-mono text-[11px] text-ink">{row.payment.reference}</span>
              <CopyReference value={row.payment.reference} />
            </span>
          </div>
        )}

        {unpaid && row.payUrl && (
          <p className="mt-2 text-[11px] leading-4 text-market-muted">
            Le guichet reste ouvert : le paiement se confirme tout seul dès qu’il aboutit.
          </p>
        )}
        {unpaid && !row.payUrl && (
          <p className="mt-2 text-[11px] leading-4 text-market-muted">
            {isDigital
              ? digitalCopy.note
              : 'Le paiement se fait en espèces ou par mobile money, directement au vendeur.'}
          </p>
        )}
      </Section>

      {/* Où et quand — seulement s'il y a quelque chose à dire. */}
      {!isDigital &&
        !isPickup &&
        (addressLine ||
          address.landmark ||
          eta ||
          order.deliveryCourierName ||
          order.buyerPhone) && (
          <Section label={failed ? 'Adresse' : 'Où et quand'}>
            {addressLine && (
              <FactRow
                icon={<MapPin size={13} aria-hidden="true" />}
                value={addressLine}
                hint={address.landmark ? `Repère : ${address.landmark}` : undefined}
              />
            )}
            {eta && status !== 'DELIVERED' && (
              <FactRow icon={<Clock size={13} aria-hidden="true" />} value={eta} />
            )}
            {order.deliveryCourierName && (
              <FactRow
                icon={<Truck size={13} aria-hidden="true" />}
                value={order.deliveryCourierName}
                hint={
                  order.deliveryCourierPhone
                    ? `Téléphone : ${order.deliveryCourierPhone}`
                    : undefined
                }
              />
            )}
            {order.buyerPhone && (
              <FactRow
                icon={<Phone size={13} aria-hidden="true" />}
                value={maskPhone(order.buyerPhone)}
                hint="Le livreur vous appelle à l’arrivée."
              />
            )}
          </Section>
        )}

      {isPickup && !failed && (
        <Section label="Retrait">
          <FactRow
            icon={<Store size={13} aria-hidden="true" />}
            value={row.storeName}
            hint={row.storePhone ? `Téléphone : ${row.storePhone}` : undefined}
          />
        </Section>
      )}

      {/* Fichiers supplémentaires : la même liste, quand il y en a plusieurs. */}
      {!unpaid && isDigital && row.downloads.length > 1 && (
        <Section label={digitalLabel}>
          <ul className="space-y-1.5">
            {row.downloads.map((item) => (
              <li key={item.token}>
                <Link
                  href={digitalDownloadPath(item.token)}
                  className="flex items-center justify-between gap-3 rounded-xl border border-line px-3 py-2.5 text-[12.5px] font-semibold text-ink transition-colors hover:bg-brand-soft"
                >
                  <span className="min-w-0 truncate">{item.name}</span>
                  <span className="shrink-0 text-[11px] text-market-muted">Ouvrir</span>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {row.items.length > 0 && (
        <Section label={row.items.length > 1 ? `${row.items.length} articles` : 'Article'}>
          <ul className="space-y-2">
            {row.items.map((item) => (
              <li key={item.id} className="flex items-baseline justify-between gap-3">
                <span className="min-w-0">
                  <span className="block truncate text-[12.5px] font-semibold text-ink">
                    {item.name || 'Article'}
                  </span>
                  <span className="text-[11px] text-market-muted">×{item.quantity}</span>
                </span>
                {item.total && (
                  <span className="shrink-0 text-[12.5px] tabular-nums text-ink">
                    {formatMoney(item.total)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {/* Deux actions, une seule mise en avant : parler au vendeur d'abord. */}
      <div className="mt-5 space-y-2">
        {telHref ? (
          <a
            href={telHref}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-line-strong bg-white text-[13px] font-semibold text-ink transition-colors hover:bg-brand-soft"
          >
            <Phone size={14} aria-hidden="true" />
            Appeler la boutique
          </a>
        ) : null}
        <Link
          href={storeUrl(row.storeSlug)}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-[13px] font-semibold text-market-muted transition-colors hover:text-ink"
        >
          Voir la boutique
        </Link>
      </div>

      <p className="mt-4 text-center text-[10.5px] leading-4 text-market-muted-soft">
        Lien personnel : il n’ouvre que cette commande. Ne le partagez pas.
      </p>
    </Shell>
  );
}

/* ------------------------------------------------------------------ *
 * Briques
 * ------------------------------------------------------------------ */

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section className="mt-3 rounded-2xl border border-line bg-white p-4">
      <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-market-muted-soft">
        {label}
      </p>
      {children}
    </section>
  );
}

function ReceiptRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-[12px] text-market-muted">
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

function FactRow({
  icon,
  value,
  hint,
}: {
  icon: React.ReactNode;
  value: string;
  hint?: string;
}) {
  return (
    <div className="flex items-start gap-2.5 py-0.5">
      <span className="mt-0.5 shrink-0 text-market-muted">{icon}</span>
      <div className="min-w-0">
        <p className="break-words text-[12.5px] font-semibold leading-5 text-ink">{value}</p>
        {hint && <p className="text-[11px] leading-4 text-market-muted">{hint}</p>}
      </div>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-dvh bg-background">
      <div className="mx-auto w-full max-w-[430px] px-4 pb-10 pt-5 sm:px-5">
        <Link
          href="/"
          className="inline-block text-[15px] font-semibold tracking-tight text-ink"
          aria-label="PosMarket, accueil"
        >
          Pos<span className="text-market">Market</span>
        </Link>
        <div className="pt-5">{children}</div>
      </div>
    </main>
  );
}

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <div>
      <span className="grid h-10 w-10 place-items-center rounded-xl bg-amber-50 text-amber-700">
        <AlertTriangle size={18} aria-hidden="true" />
      </span>
      <h1 className="mt-4 text-[19px] font-semibold leading-tight tracking-[-0.01em] text-ink">
        {title}
      </h1>
      <p className="mt-1.5 text-[13px] leading-5 text-market-muted">{body}</p>
    </div>
  );
}
