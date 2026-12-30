import { unstable_cache } from 'next/cache';
import { db } from './index';
import { products, customers, orders, orderItems, stores, profiles, productStats, invoices, digitalEntitlements, digitalBookings } from './schema';
import { lightweightProductFields } from './lightweight-product';
import { eq, desc, inArray, sql, and } from 'drizzle-orm';
import { readDigitalOpenStats } from '@/lib/digital-opens';
import { resyncVariantsFromJson } from './variants';
import { Product, Customer } from '@/types';

type StoreRow = typeof stores.$inferSelect;
type ProductRow = typeof products.$inferSelect;
type CustomerRow = typeof customers.$inferSelect;
type ProductStatsRow = typeof productStats.$inferSelect;
type ProfileRow = typeof profiles.$inferSelect;
type InvoiceRow = typeof invoices.$inferSelect;

type OrderRes = {
  id: string;
  storeId: string;
  customerId: string | null;
  date: Date;
  status: string;
  type: string;
  paymentMethod: string;
  paymentStatus: string;
  paymentProvider: string | null;
  paymentReference: string | null;
  subtotal: string | null;
  total: string | null;
  discountAmount: string | null;
  promoCode: string | null;
  buyerEmail: string | null;
  buyerPhone: string | null;
  /* Livraison : `orders.fulfillment` (retrait / livraison) et son axe
     logistique séparé du statut commercial. */
  fulfillment: string;
  deliveryStatus: string;
  deliveryFee: string | null;
  deliveryAddress: unknown;
  deliveryEtaMin: number | null;
  deliveryEtaMax: number | null;
  trackingToken: string | null;
  /**
   * Toujours défini : un achat de fichier n'a ni téléphone ni fiche client, et
   * l'e-mail saisi par l'acheteur (`orders.buyer_email`) est alors la seule
   * coordonnée disponible. Sans ce repli, le vendeur voyait « Client de
   * passage / Sans email » et ne pouvait joindre personne.
   */
  customer: {
    id: string;
    name: string | null;
    email: string;
    phone: string;
    address: string;
    totalSpent: string | null;
    ordersCount: number | null;
  };
};

/** Droit de téléchargement tel que transporté jusqu'à l'écran vendeur. */
type DigitalAccessRes = {
  id: string;
  orderId: string;
  productId: string | null;
  productName: string;
  fileName: string | null;
  fileSize: number | null;
  token: string;
  downloadCount: number;
  lastDownloadAt: Date | null;
  /** Ouvertures du lien d'achat : la mesure des offres sans fichier. */
  openCount: number;
  lastOpenAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  accessEmailSentAt: Date | null;
  maxDownloads: number | null;
  /* V2 : le droit n'est pas toujours un fichier. */
  kind: string | null;
  status: string | null;
  accessUntil: Date | null;
  licenseKey: string | null;
  seats: number | null;
  /** Créneau réservé (rendez-vous, session datée). */
  bookingStartsAt: Date | null;
  bookingStatus: string | null;
};

type OrderItemBundle = {
  product: {
    id: string;
    name: string | null;
    price: number;
    image: string | null;
    storeId: string | null;
    businessType?: string;
    unit?: string;
    mainCategory: string | null;
  } | null;
  quantity: number | null;
  unitPrice: string | null;
  total: string | null;
  /** Instantané de la variante vendue (« Rouge / M »), figé à la commande. */
  variantLabel?: string | null;
  variantSku?: string | null;
};



type OrdersCacheData = {
  ordersRes: OrderRes[];
  itemsByOrder: Record<string, OrderItemBundle[]>;
  /** Droits de téléchargement, groupés par commande (vide pour le physique). */
  accessByOrder: Record<string, DigitalAccessRes[]>;
};

export async function dbFetchStores() {
  return await db.select().from(stores);
}

function toSnakeStore(store: StoreRow | null) {
  if (!store) return store;
  return {
    id: store.id,
    user_id: store.userId,
    name: store.name,
    slug: store.slug,
    email: store.email,
    phone: store.phone,
    address: store.address,
    ninea: store.ninea,
    description: store.description,
    logo: store.logo,
    theme: store.theme,
    business_type: store.businessType,
    status: store.status,
    views: store.views,
    settings: store.settings || {},
    // Apparence publiée : lue par la vitrine, jamais le brouillon.
    appearance: store.appearance || {},
    appearance_updated_at: store.appearanceUpdatedAt ?? null,
    created_at: store.createdAt,
  };
}

export interface StoreDataFields {
  products?: boolean;
  orders?: boolean;
  customers?: boolean;
  invoices?: boolean;
  /** false : saute product_stats + l'agrégat order_items (compteurs de ventes/avis). Défaut : true. */
  productStats?: boolean;
  /** Nombre de produits chargés au rendu serveur (défaut : 200). */
  productsLimit?: number;
  /** Nombre de clients chargés au rendu serveur (défaut : 100). */
  customersLimit?: number;
  /** Nombre de commandes chargées au rendu serveur (défaut : 100). */
  ordersLimit?: number;
}

// ---- Bundle produits mis en cache (par boutique) -------------------------
//
// Sans ce cache, chaque ouverture de page vendeur rejouait trois requêtes
// (dont un GROUP BY order_items ⋈ products très coûteux pour les grosses
// boutiques). Le bundle est mis en cache 2 minutes et invalidé via
// `refreshTag('products:<storeId>')` sur chaque écriture vendeur (produits,
// import, transfert, commande en ligne / POS, annulation → restock).
const PRODUCTS_BUNDLE_REVALIDATE_S = 120;

type SalesRow = { productId: string | null; qty: number | string };
type ProductsBundle = {
  productsRows: ProductRow[];
  statsRows: ProductStatsRow[];
  salesRows: SalesRow[];
  total: number;
};

async function fetchProductsBundle(storeId: string, withStats: boolean, limit: number): Promise<ProductsBundle> {
  /*
   * `digitalHasLinks` : un booléen, jamais les URL. La boutique publique a
   * besoin de savoir si le contenu existe pour fermer la vente d'une offre
   * vide ; les liens, eux, ne sortent qu'après paiement.
   */
  const productsSel = db
    .select({
      ...lightweightProductFields,
      /*
       * Un accès peut aussi porter un lien unique hérité (`digital_join_url`,
       * ex-Communauté / Session) : la fiche doit le compter comme un contenu
       * livrable, sinon elle annonce « bientôt disponible » sur une offre
       * parfaitement vendable.
       */
      digitalHasLinks: sql<boolean>`(coalesce(jsonb_array_length(${products.digitalLinks}), 0) > 0 OR coalesce(${products.digitalJoinUrl}, '') <> '')`.as('digital_has_links'),
    })
    .from(products)
    .where(eq(products.storeId, storeId))
    .limit(limit) as unknown as Promise<ProductRow[]>;
  const totalSel = db
    .select({ count: sql<number>`count(*)::int` })
    .from(products)
    .where(eq(products.storeId, storeId))
    .then((rows) => Number(rows[0]?.count) || 0)
    .catch(() => 0);
  const statsSel = withStats
    ? db.select().from(productStats).where(eq(productStats.storeId, storeId)).catch(() => [] as ProductStatsRow[])
    : Promise.resolve([] as ProductStatsRow[]);
  const salesSel = withStats
    ? db
        .select({
          productId: orderItems.productId,
          qty: sql<number>`COALESCE(SUM(${orderItems.quantity}), 0)::int`,
        })
        .from(orderItems)
        .innerJoin(products, eq(orderItems.productId, products.id))
        .where(eq(products.storeId, storeId))
        .groupBy(orderItems.productId)
        .catch(() => [] as SalesRow[])
    : Promise.resolve([] as SalesRow[]);
  const [productsRows, statsRows, salesRows, total] = await Promise.all([
    productsSel,
    statsSel,
    salesSel,
    totalSel,
  ]);
  return { productsRows, statsRows, salesRows, total };
}

const getCachedProductsBundle = (
  storeId: string,
  withStats: boolean,
  limit = 200,
): Promise<ProductsBundle> =>
  unstable_cache(
    () => fetchProductsBundle(storeId, withStats, limit),
    ['store-products-bundle', storeId, withStats ? 'stats' : 'light', String(limit)],
    { tags: [`products:${storeId}`], revalidate: PRODUCTS_BUNDLE_REVALIDATE_S },
  )();

// ---- Orders cache (per store, short TTL, invalidated on writes) ----
const ORDER_CACHE_TTL = 20_000;
const ordersCache = new Map<string, { ts: number; data: OrdersCacheData }>();

export function invalidateOrdersCache(storeId: string | null) {
  if (storeId) ordersCache.delete(`orders:${storeId}`);
}

export async function getStoreIdForOrder(orderId: string): Promise<string | null> {
  const [row] = await db.select({ storeId: orders.storeId }).from(orders).where(eq(orders.id, orderId)).limit(1);
  return row?.storeId || null;
}

export async function incrementProductSales(
  storeId: string,
  items: Array<{ productId?: string | null; quantity?: number | null }>
) {
  const totals = new Map<string, number>();
  for (const item of items || []) {
    const pid = item?.productId;
    if (!pid) continue;
    const qty = Math.floor(Number(item.quantity) || 0);
    if (qty <= 0) continue;
    totals.set(pid, (totals.get(pid) || 0) + qty);
  }
  for (const [productId, qty] of totals) {
    await db
      .insert(productStats)
      .values({ storeId, productId, totalSales: qty })
      .onConflictDoUpdate({
        target: productStats.productId,
        set: { totalSales: sql`${productStats.totalSales} + ${qty}` },
      });
  }
}

/**
 * Annule `incrementProductSales` : à utiliser quand une commande (réelle ou
 * boostée) est annulée ou supprimée. Sans cela `total_sales` était monotone et
 * continuait d'alimenter les classements « best-sellers » après un retrait.
 * Le compteur ne descend jamais sous 0.
 */
export async function decrementProductSales(
  storeId: string,
  items: Array<{ productId?: string | null; quantity?: number | null }>
) {
  const totals = new Map<string, number>();
  for (const item of items || []) {
    const pid = item?.productId;
    if (!pid) continue;
    const qty = Math.floor(Number(item.quantity) || 0);
    if (qty <= 0) continue;
    totals.set(pid, (totals.get(pid) || 0) + qty);
  }
  for (const [productId, qty] of totals) {
    await db
      .update(productStats)
      .set({ totalSales: sql`greatest(0, ${productStats.totalSales} - ${qty})` })
      .where(eq(productStats.productId, productId));
  }
}

const CANCELLED_STATUSES = new Set(['CANCELLED', 'ANNULEE']);

export function isCancelledOrderStatus(status?: string | null): boolean {
  return CANCELLED_STATUSES.has(String(status || '').toUpperCase());
}

export async function getOrderItemsForStock(orderId: string) {
  // `variantId` est indispensable : sans lui, une annulation rétablirait le
  // stock global sans jamais réintégrer la variante vendue.
  return db
    .select({
      productId: orderItems.productId,
      quantity: orderItems.quantity,
      variantId: orderItems.variantId,
    })
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId));
}

/**
 * Décrémente (sale) ou rétablit (restore) le stock des produits d'une vente.
 *
 * - Sans variante : `products.stock` uniquement.
 * - Avec variante : le stock de la variante dans `products.variants` (JSONB) est
 *   décrémenté sous garde `stock >= quantité` pour absorber les commandes
 *   simultanées, et le stock global du produit suit la même variation.
 *
 * Le stock ne descend jamais sous 0.
 */
export async function adjustProductStock(
  storeId: string,
  items: Array<{ productId?: string | null; quantity?: number | null; variantId?: string | null }>,
  mode: 'sale' | 'restore'
) {
  const simpleTotals = new Map<string, number>();
  const variantLines: Array<{ productId: string; variantId: string; quantity: number }> = [];
  const variantProductIds = new Set<string>();

  for (const item of items || []) {
    const pid = item?.productId;
    if (!pid) continue;
    const qty = Math.floor(Number(item.quantity) || 0);
    if (qty <= 0) continue;
    const variantId = item.variantId ? String(item.variantId) : null;
    if (variantId) {
      variantLines.push({ productId: pid, variantId, quantity: qty });
      variantProductIds.add(pid);
    } else {
      simpleTotals.set(pid, (simpleTotals.get(pid) || 0) + qty);
    }
  }

  for (const line of variantLines) {
    if (mode === 'sale') {
      // WHERE ... EXISTS (stock suffisant) : décrément atomique par variante.
      await db.execute(sql`
        UPDATE products
        SET variants = (
              SELECT jsonb_agg(
                CASE WHEN v->>'id' = ${line.variantId}
                  THEN jsonb_set(v, '{stock}', to_jsonb(GREATEST(COALESCE((v->>'stock')::int, 0) - ${line.quantity}, 0)))
                  ELSE v
                END
              )
              FROM jsonb_array_elements(COALESCE(products.variants, '[]'::jsonb)) AS v
            )
        WHERE products.id = ${line.productId}
          AND products.store_id = ${storeId}
          AND EXISTS (
            SELECT 1 FROM jsonb_array_elements(COALESCE(products.variants, '[]'::jsonb)) AS v
            WHERE v->>'id' = ${line.variantId}
              AND COALESCE((v->>'stock')::int, 0) >= ${line.quantity}
          )
      `);
    } else {
      await db.execute(sql`
        UPDATE products
        SET variants = (
              SELECT jsonb_agg(
                CASE WHEN v->>'id' = ${line.variantId}
                  THEN jsonb_set(v, '{stock}', to_jsonb(COALESCE((v->>'stock')::int, 0) + ${line.quantity}))
                  ELSE v
                END
              )
              FROM jsonb_array_elements(COALESCE(products.variants, '[]'::jsonb)) AS v
            )
        WHERE products.id = ${line.productId}
          AND products.store_id = ${storeId}
      `);
    }
  }

  // Le stock global d'un produit à variantes est TOUJOURS la somme des stocks
  // de ses variantes. L'incrémenter en plus de la variante (ancien comportement)
  // gonflait le stock à chaque annulation.
  for (const productId of variantProductIds) {
    await db.execute(sql`
      UPDATE products
      SET stock = (
        SELECT COALESCE(SUM(GREATEST(COALESCE((v->>'stock')::int, 0), 0)), 0)
        FROM jsonb_array_elements(
          CASE
            WHEN jsonb_typeof(products.variants) = 'array' THEN products.variants
            ELSE '[]'::jsonb
          END
        ) AS v
      )
      WHERE products.id = ${productId} AND products.store_id = ${storeId}
    `);
  }

  for (const [productId, qty] of simpleTotals) {
    if (mode === 'sale') {
      await db
        .update(products)
        .set({ stock: sql`GREATEST(${products.stock} - ${qty}, 0)` })
        .where(and(eq(products.id, productId), eq(products.storeId, storeId)));
    } else {
      await db
        .update(products)
        .set({ stock: sql`${products.stock} + ${qty}` })
        .where(and(eq(products.id, productId), eq(products.storeId, storeId)));
    }
  }

  // --- V2 (B1) : garder la table relationnelle synchronisée avec le JSONB ---
  await resyncVariantsFromJson(
    db,
    Array.from(simpleTotals.keys()).concat(Array.from(variantProductIds))
  );
}

async function getOrdersForStore(storeId: string, limit: number | null = 100) {
  const key = `orders:${storeId}:${limit}`;
  const hit = ordersCache.get(key);
  if (hit && Date.now() - hit.ts < ORDER_CACHE_TTL) return hit.data;

  const ordersQuery = db
    .select({
      id: orders.id,
      storeId: orders.storeId,
      customerId: orders.customerId,
      date: orders.date,
      status: orders.status,
      type: orders.type,
      paymentMethod: orders.paymentMethod,
      paymentStatus: orders.paymentStatus,
      paymentProvider: orders.paymentProvider,
      paymentReference: orders.paymentReference,
      subtotal: orders.subtotal,
      total: orders.total,
      discountAmount: orders.discountAmount,
      promoCode: orders.promoCode,
      buyerEmail: orders.buyerEmail,
      buyerPhone: orders.buyerPhone,
      fulfillment: orders.fulfillment,
      deliveryStatus: orders.deliveryStatus,
      deliveryFee: orders.deliveryFee,
      deliveryAddress: orders.deliveryAddress,
      deliveryEtaMin: orders.deliveryEtaMin,
      deliveryEtaMax: orders.deliveryEtaMax,
      trackingToken: orders.trackingToken,
      deliveryCourierName: orders.deliveryCourierName,
      deliveryCourierPhone: orders.deliveryCourierPhone,
      customerName: customers.name,
      customerEmail: customers.email,
      customerPhone: customers.phone,
      customerAddress: customers.address,
      customerTotalSpent: customers.totalSpent,
      customerOrdersCount: customers.ordersCount,
    })
    .from(orders)
    .leftJoin(customers, eq(orders.customerId, customers.id))
    .where(eq(orders.storeId, storeId))
    .orderBy(desc(orders.date));
  const rows = await (limit === null ? ordersQuery : ordersQuery.limit(limit));

  const ordersRes: OrderRes[] = (rows || []).map((o) => ({
    id: o.id,
    storeId: o.storeId,
    customerId: o.customerId,
    date: o.date,
    status: o.status,
    type: o.type,
    paymentMethod: o.paymentMethod,
    paymentStatus: o.paymentStatus,
    paymentProvider: o.paymentProvider,
    paymentReference: o.paymentReference,
    subtotal: o.subtotal,
    total: o.total,
    discountAmount: o.discountAmount,
    promoCode: o.promoCode,
    buyerEmail: o.buyerEmail,
    buyerPhone: o.buyerPhone,
    fulfillment: o.fulfillment,
    deliveryStatus: o.deliveryStatus,
    deliveryFee: o.deliveryFee,
    deliveryAddress: o.deliveryAddress,
    deliveryEtaMin: o.deliveryEtaMin,
    deliveryEtaMax: o.deliveryEtaMax,
    trackingToken: o.trackingToken,
    deliveryCourierName: o.deliveryCourierName,
    deliveryCourierPhone: o.deliveryCourierPhone,
    // Repli sur les coordonnées portées par la commande elle-même : c'est le
    // seul cas d'un achat de fichier (pas de téléphone → pas de fiche client).
    customer: o.customerId
      ? {
          id: o.customerId,
          name: o.customerName,
          email: o.customerEmail || o.buyerEmail || '',
          phone: o.customerPhone || o.buyerPhone || '',
          address: o.customerAddress || '',
          totalSpent: o.customerTotalSpent,
          ordersCount: o.customerOrdersCount,
        }
      : {
          id: '',
          name: o.buyerEmail ? o.buyerEmail.split('@')[0] : null,
          email: o.buyerEmail || '',
          phone: o.buyerPhone || '',
          address: '',
          totalSpent: null,
          ordersCount: 0,
        },
  }));

  const orderIds = ordersRes.map((o) => o.id);

  let itemsByOrder: Record<string, OrderItemBundle[]> = {};
  if (orderIds.length > 0) {
    const chunks = Array.from({ length: Math.ceil(orderIds.length / 1000) }, (_, index) => orderIds.slice(index * 1000, (index + 1) * 1000));
    const joinedRows = (await Promise.all(chunks.map(ids => db
      .select({
        orderId: orderItems.orderId,
        quantity: orderItems.quantity,
        unitPrice: orderItems.unitPrice,
        total: orderItems.total,
        productId: orderItems.productId,
        variantId: orderItems.variantId,
        variantLabel: orderItems.variantLabel,
        variantSku: orderItems.variantSku,
        productName: products.name,
        productPrice: products.price,
        productImage: products.image,
        productStoreId: products.storeId,
        productBusinessType: products.businessType,
        productMainCategory: products.mainCategory,
        productUnit: products.unit,
      })
      .from(orderItems)
      .leftJoin(products, eq(orderItems.productId, products.id))
      .where(inArray(orderItems.orderId, ids))))).flat();

    itemsByOrder = (joinedRows || []).reduce((acc: Record<string, OrderItemBundle[]>, item) => {
      if (!acc[item.orderId]) acc[item.orderId] = [];
      acc[item.orderId].push({
        product: item.productId
          ? {
              id: item.productId,
              name: item.productName,
              price: item.productPrice != null ? parseFloat(item.productPrice) : 0,
              image: item.productImage,
              storeId: item.productStoreId,
              businessType: item.productBusinessType ?? undefined,
              mainCategory: item.productMainCategory,
              unit: item.productUnit ?? undefined,
            }
          : null,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        total: item.total,
        variantLabel: item.variantLabel ?? null,
        variantSku: item.variantSku ?? null,
      });
      return acc;
    }, {});
  }

  /*
   * Droits de téléchargement des fichiers vendus dans ces commandes.
   *
   * Une seule requête supplémentaire par page (aucune pour une boutique sans
   * fichier : le résultat est vide), pour que l'écran vendeur puisse afficher
   * « téléchargé / jamais ouvert » et proposer copie, renvoi ou révocation
   * sans aller-retour au moment du clic.
   */
  let accessByOrder: Record<string, DigitalAccessRes[]> = {};
  if (orderIds.length > 0) {
    try {
      const chunks = Array.from({ length: Math.ceil(orderIds.length / 500) }, (_, index) => orderIds.slice(index * 500, (index + 1) * 500));
      const granted = (await Promise.all(chunks.map(ids => db
        .select({
          id: digitalEntitlements.id,
          orderId: digitalEntitlements.orderId,
          productId: digitalEntitlements.productId,
          token: digitalEntitlements.token,
          downloadCount: digitalEntitlements.downloadCount,
          lastDownloadAt: digitalEntitlements.lastDownloadAt,
          context: digitalEntitlements.context,
          expiresAt: digitalEntitlements.expiresAt,
          revokedAt: digitalEntitlements.revokedAt,
          accessEmailSentAt: digitalEntitlements.accessEmailSentAt,
          productName: products.name,
          fileName: products.digitalFileName,
          fileSize: products.digitalFileSize,
          maxDownloads: products.digitalMaxDownloads,
          kind: digitalEntitlements.kind,
          status: digitalEntitlements.status,
          accessUntil: digitalEntitlements.accessUntil,
          licenseKey: digitalEntitlements.licenseKey,
          seats: digitalEntitlements.seats,
          bookingStartsAt: digitalBookings.startsAt,
          bookingStatus: digitalBookings.status,
        })
        .from(digitalEntitlements)
        .leftJoin(products, eq(products.id, digitalEntitlements.productId))
        .leftJoin(digitalBookings, eq(digitalBookings.id, digitalEntitlements.bookingId))
        .where(inArray(digitalEntitlements.orderId, ids))))).flat();

      accessByOrder = (granted || []).reduce((acc: Record<string, DigitalAccessRes[]>, row) => {
        const list = acc[row.orderId] || (acc[row.orderId] = []);
        list.push({
          id: row.id,
          orderId: row.orderId,
          productId: row.productId,
          productName: row.productName || 'Fichier',
          fileName: row.fileName,
          fileSize: row.fileSize,
          token: row.token,
          downloadCount: Number(row.downloadCount) || 0,
          lastDownloadAt: row.lastDownloadAt,
          openCount: readDigitalOpenStats(row.context).opens,
          lastOpenAt: readDigitalOpenStats(row.context).lastOpenAt,
          expiresAt: row.expiresAt,
          revokedAt: row.revokedAt,
          accessEmailSentAt: row.accessEmailSentAt,
          maxDownloads: row.maxDownloads,
          kind: row.kind,
          status: row.status,
          accessUntil: row.accessUntil,
          licenseKey: row.licenseKey,
          seats: row.seats == null ? null : Number(row.seats),
          bookingStartsAt: row.bookingStartsAt ?? null,
          bookingStatus: row.bookingStatus ?? null,
        });
        return acc;
      }, {});
    } catch (error) {
      // Table absente (base antérieure à 0060) : la boutique reste utilisable.
      console.error('[orders] droits numériques indisponibles', error);
    }
  }

  const data = { ordersRes, itemsByOrder, accessByOrder };
  ordersCache.set(key, { ts: Date.now(), data });
  return data;
}

function formatOrder(
  o: OrderRes,
  itemsByOrder: Record<string, OrderItemBundle[]>,
  accessByOrder: Record<string, DigitalAccessRes[]> = {},
) {
  return {
    id: o.id,
    date: o.date,
    status: o.status,
    type: o.type,
    paymentMethod: o.paymentMethod,
    paymentStatus: o.paymentStatus,
    paymentProvider: o.paymentProvider,
    paymentReference: o.paymentReference,
    subtotal: parseFloat(o.subtotal ?? '') || 0,
    total: parseFloat(o.total ?? '') || 0,
    discountAmount: o.discountAmount ? parseFloat(o.discountAmount) : 0,
    promoCode: o.promoCode,
    customer: o.customer,
    buyerEmail: o.buyerEmail,
    buyerPhone: o.buyerPhone,
    fulfillment: o.fulfillment,
    deliveryStatus: o.deliveryStatus,
    deliveryFee: o.deliveryFee ? parseFloat(o.deliveryFee) || 0 : 0,
    deliveryAddress: (o.deliveryAddress || null) as {
      name?: string;
      phone?: string | null;
      address?: string | null;
      city?: string | null;
      district?: string | null;
      landmark?: string | null;
      instructions?: string | null;
      zip?: string | null;
    } | null,
    deliveryEtaMin: o.deliveryEtaMin,
    deliveryEtaMax: o.deliveryEtaMax,
    trackingToken: o.trackingToken ?? null,
    digitalAccess: accessByOrder[o.id] || [],
    items: itemsByOrder[o.id] || [],
        // Ajoute les informations de variante (label, sku) afin que l'UI puisse les afficher
        // dans le format d'item existant pour éviter de toucher le reste du code.
        // Les propriétés sont déjà présentes sur chaque `item` grâce à la SELECT ci‑dessus.
        // Si elles sont null, la consommation côté UI les ignore.
        // Les champs `variantLabel`/`variantSku` sont désormais inclus dans OrderItemBundle.

    // dans le détail de chaque ligne de commande.
    // Toutes les autres propriétés restent identiques à la version précédente.
    // La présence de `variantLabel`/`variantSku` est conditionnée à la présence de ces champs
    // dans `itemsByOrder` – les anciennes commandes sans variante conservent simplement undefined.
    variantInfo: itemsByOrder[o.id]?.map((i) => ({
      variantLabel: i.variantLabel ?? null,
      variantSku: i.variantSku ?? null,
    })),
  };
}

export async function fetchFormattedOrders(storeId: string, limit: number | null = 100) {
  const { ordersRes, itemsByOrder, accessByOrder } = await getOrdersForStore(storeId, limit);
  return (ordersRes || []).map((o) => formatOrder(o, itemsByOrder, accessByOrder));
}

export async function dbFetchStoreData(storeId: string, ownerId?: string, fields?: StoreDataFields) {
  const needs = {
    products: fields?.products !== false,
    orders: fields?.orders !== false,
    customers: fields?.customers !== false,
    invoices: fields?.invoices !== false,
    productStats: fields?.productStats !== false,
  };

  const productsLimit = fields?.productsLimit ?? 200;
  const customersLimit = fields?.customersLimit ?? 100;
  const ordersLimit = fields?.ordersLimit ?? 100;

  // Liste clients de la boutique (onglet « Clients » / POS / page dédiée),
  // 5 minutes en cache, invalidée par `customers:<storeId>` sur chaque écriture.
  const CUSTOMERS_BUNDLE_REVALIDATE_S = 300;
  async function fetchCustomersBundle(storeIdInner: string, limit: number) {
    return db
      .select()
      .from(customers)
      .where(eq(customers.storeId, storeIdInner))
      .orderBy(desc(customers.createdAt))
      .limit(limit);
  }
  const getCachedCustomersBundle = (storeIdInner: string, limit: number) =>
    unstable_cache(
      () => fetchCustomersBundle(storeIdInner, limit),
      ['store-customers-bundle', storeIdInner, String(limit)],
      { tags: [`customers:${storeIdInner}`], revalidate: CUSTOMERS_BUNDLE_REVALIDATE_S },
    )();

  const getCachedStore = (id: string) =>
    unstable_cache(
      () => db.select().from(stores).where(eq(stores.id, id)).limit(1),
      ['store-by-id', id],
      { tags: [`store:${id}`], revalidate: 300 },
    )();

  const getCachedInvoices = (id: string) =>
    unstable_cache(
      () => db.select().from(invoices).where(eq(invoices.storeId, id)).limit(100).catch(() => [] as InvoiceRow[]),
      ['store-invoices', id],
      { tags: [`invoices:${id}`], revalidate: 300 },
    )();

  const emptyBundle: ProductsBundle = { productsRows: [], statsRows: [], salesRows: [], total: 0 };
  const tasks = [
    getCachedStore(storeId),
    needs.products
      ? getCachedProductsBundle(storeId, needs.productStats, productsLimit)
      : Promise.resolve(emptyBundle),
    needs.orders ? getOrdersForStore(storeId, ordersLimit) : Promise.resolve({ ordersRes: [], itemsByOrder: {} }),
    needs.customers ? getCachedCustomersBundle(storeId, customersLimit) : Promise.resolve([]),
    needs.invoices ? getCachedInvoices(storeId) : Promise.resolve([]),
    ownerId ? db.select().from(profiles).where(eq(profiles.id, ownerId)).limit(1) : Promise.resolve([])
  ];

  const [
    storeRes,
    bundle,
    ordersData,
    customersRes,
    invoicesRes,
    profileRes
  ] = (await Promise.all(tasks)) as [
    StoreRow[],
    ProductsBundle,
    OrdersCacheData,
    CustomerRow[],
    InvoiceRow[],
    ProfileRow[]
  ];
  const productsRes = bundle.productsRows;
  const statsRes = bundle.statsRows;
  const orderSalesRes = bundle.salesRows;

  const store = storeRes[0] || null;
  const { ordersRes, itemsByOrder, accessByOrder } = ordersData;
  let profile = profileRes[0] || null;

  if (!profile && ownerId && store?.userId) {
    const [fallbackProfile] = await db.select().from(profiles).where(eq(profiles.id, store.userId)).limit(1);
    profile = fallbackProfile || null;
  }

  const statsMap = Object.fromEntries((statsRes || []).map((s) => [s.productId, s]));
  const orderSalesMap = Object.fromEntries(
    (orderSalesRes || [])
      .filter((s) => s.productId)
      .map((s) => [s.productId as string, Number(s.qty) || 0])
  );

  const formattedProducts = (productsRes || []).map((p) => {
    const stats: ProductStatsRow | null | undefined = statsMap[p.id] || null;
    return {
      ...p,
      price: parseFloat(p.price ?? '') || 0,
      originalPrice: p.originalPrice ? parseFloat(p.originalPrice) : undefined,
      isOnline: p.isOnline !== false,
      salesCount: Math.max(Number(stats?.totalSales) || 0, Number(orderSalesMap[p.id]) || 0),
      reviewCount: Number(stats?.reviewCount) || 0,
      rating: Number(stats?.averageRating) || 0,
      views: Number(p.views) || 0,
      wholesalePrice: p.wholesalePrice ? parseFloat(p.wholesalePrice) : undefined,
      wholesaleMinQty: p.wholesaleMinQty,
      wholesaleTiers: Array.isArray(p.wholesaleTiers) ? (p.wholesaleTiers as Array<{ minQty: number; price: number }>) : [],
      mainCategory: p.mainCategory,
      businessType: p.businessType,
      options: p.options || [],
      variants: p.variants || [],
    };
  });

  // Order items are already joined (with customer via LEFT JOIN) in getOrdersForStore
  const formattedOrders = (ordersRes || []).map((o) => formatOrder(o, itemsByOrder, accessByOrder));

  const formattedCustomers = (customersRes || []).map((c) => ({
    ...c,
    totalSpent: parseFloat(c.totalSpent ?? '') || 0,
    ordersCount: Number(c.ordersCount) || 0,
  }));

  return {
    store: toSnakeStore(store),
    products: formattedProducts,
    productsTotal: bundle.total,
    orders: formattedOrders,
    customers: formattedCustomers,
    invoices: invoicesRes || [],
    profile,
  };
}

export async function dbCreateStore(userId: string, name: string, businessType: string) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  const [newStore] = await db
    .insert(stores)
    .values({
      userId,
      name,
      slug,
      email: '',
      phone: '',
      address: '',
      ninea: '',
      businessType: businessType === 'food' || businessType === 'digital' ? businessType : 'shopping',
      settings: {},
    })
    .returning();
  return newStore;
}

export async function dbSaveProduct(product: Partial<Product>, storeId: string) {
  const dataToSave: Partial<typeof products.$inferInsert> = {
    storeId,
    name: product.name || '',
    price: product.price?.toString() || '0',
    originalPrice: product.originalPrice?.toString(),
    image: product.image,
    stock: product.stock ?? 0,
    mainCategory: product.mainCategory,
    description: product.description,
    businessType: product.businessType || 'shopping',
    options: product.options || [],
    variants: product.variants || [],
  };

  if (product.isOnline !== undefined) {
    dataToSave.isOnline = product.isOnline;
  }

  if (product.id && !product.id.startsWith('temp-')) {
    const [updated] = await db
      .update(products)
      .set(dataToSave)
      .where(eq(products.id, product.id))
      .returning();
    return updated;
  } else {
    const [inserted] = await db
      .insert(products)
      .values(dataToSave as typeof products.$inferInsert)
      .returning();
    return inserted;
  }
}

export async function dbDeleteProduct(id: string) {
  await db.delete(products).where(eq(products.id, id));
}

export async function dbSaveCustomer(customer: Partial<Customer>, storeId: string) {
  const dataToSave = {
    storeId,
    name: customer.name || '',
    phone: customer.phone,
    email: customer.email,
    address: customer.address,
    totalSpent: customer.totalSpent?.toString() || '0',
    ordersCount: customer.ordersCount ?? 0,
  };

  if (customer.id && !customer.id.startsWith('temp-')) {
    const [updated] = await db
      .update(customers)
      .set(dataToSave)
      .where(eq(customers.id, customer.id))
      .returning();
    return updated;
  } else {
    const [inserted] = await db
      .insert(customers)
      .values(dataToSave)
      .returning();
    return inserted;
  }
}

export async function dbDeleteCustomer(id: string) {
  await db.delete(customers).where(eq(customers.id, id));
}
