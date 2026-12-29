'use server'

import { randomBytes, randomUUID } from 'node:crypto'
import { db } from '@/db'
import {
  stores,
  products,
  productStats,
  orders,
  orderItems,
  orderPayments,
  customers,
  coupons,
  checkoutIdempotency,
  digitalBuyerDevices,
  digitalAssets,
  digitalBookings,
  digitalEntitlements,
  digitalLicenseKeys,
  digitalPlans,
} from '@/db/schema'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'
import { cookies } from 'next/headers'
import { getCurrentSession } from '@/app/actions/session'
import { notify, getStorePhone, resolveVertical } from '@/lib/notifications'
import { normalizeVertical } from '@/lib/vertical-copy'
import { orderEmailProducts } from '@/lib/email'
import { digitalExpiryByStore, sendDigitalAccessEmail } from '@/lib/digital-delivery'
import { fulfilDigitalOrder } from '@/lib/digital-fulfilment'
import {
  normalizeDigitalCta,
  normalizeDigitalKind,
} from '@/lib/digital-cta'
import { validateBookingSlot } from '@/lib/digital-booking'
import { readDigitalQuestions, sanitizeDigitalAnswers } from '@/lib/digital-questions'
import { readDigitalVariants } from '@/lib/digital-variants'
import { detectClientCountry, isCountryAllowed, getSupportedCountriesLabel } from '@/lib/geo'
import { generateProductSlug } from '@/utils/slug'
import { getEffectiveWholesaleUnitPrice } from '@/utils/wholesale'
import { getClientIp, rateLimit, rateLimitMessage } from '@/lib/rate-limit'
import { ensureVisitorId, hashIpAddress, ipRecognitionEnabled } from '@/lib/visitor'
import { checkoutActionSchema } from '@/lib/schemas'
import { quoteDelivery } from '@/lib/delivery'
import {
  afterOrderPaid,
  loadAcceptedOfferForCart,
  loadBundles,
  loadFlashPrices,
  loadMarketingSettings,
  loadSubscriptionDiscounts,
  registerReferral,
  recordMarketingEvent,
  resolveRefereeWelcome,
} from '@/lib/marketing-server'
import { computeMarketingDiscount, flashUnitPrice, roundMoney as roundMarketing } from '@/lib/marketing'
import type { MarketingConfig } from '@/constants/marketing'
import { DEFAULT_DELIVERY_RULES, loadDeliveryConfigs } from '@/lib/delivery-server'
import { createTrackingToken } from '@/lib/delivery-tracking'
import type { FulfillmentMode } from '@/constants/delivery'
import {
  createOrderPaymentToken,
  describeStorePaymentForClient,
  getEnabledStorePaymentMethods,
  initializeStorePayment,
  isOnlineStorePayment,
  listStorePaymentsForOrders,
  normalizeStorePaymentProvider,
  requiresPrepaidProof,
  orderPaymentMethodLabel,
  verifyPrepaidStorePayment,
  STORE_PAYMENT_LABELS,
  type StorePaymentClientView,
  type StorePaymentProvider,
} from '@/lib/store-payments'
import type { Product, ProductOption, WholesaleTier } from '@/types'
import { refreshTag } from '@/lib/revalidate'

type CheckoutItemInput = {
  product?: { id?: string; price?: number | string } | null
  /** Prix indicatif du navigateur : jamais utilisé pour la facturation. */
  price?: number | string
  quantity?: number
  variantId?: string | null
  variantLabel?: string | null
  variantSku?: string | null
  selectedOptions?: Record<string, string> | null
  /**
   * Offre numérique choisie par l'acheteur : durée, créneau, montant libre.
   * Déclaration d'intention seulement — prix, place et borne du montant sont
   * revérifiés ici, à partir de la base.
   */
  digital?: {
    planId?: string | null
    slotAt?: string | null
    amount?: number | string
    durationDays?: number
    /** Location : date de début choisie par l'acheteur (AAAA-MM-JJ). */
    rentalStartAt?: string | null
    /** Réponses aux questions du vendeur. */
    answers?: Array<{ label?: string; answer?: string }>
    /** Version choisie parmi les variantes de contenu. */
    variantId?: string | null
  } | null
}

type CheckoutStoreOrder = {
  items?: CheckoutItemInput[]
  subtotal?: number | string
  discountAmount?: number | string
  shippingCost?: number | string
  total?: number | string
  promoCode?: string | null
  /** Lien tracé (`?s=CODE`) d'où vient le client, pour mesurer le canal. */
  shareCode?: string | null
  paymentMethod?: string
  /** Souhait de l'acheteur pour CETTE boutique (livraison ou retrait). */
  fulfillment?: 'PICKUP' | 'DELIVERY'
}

type CheckoutCustomer = {
  name?: string
  email?: string
  phone?: string
  address?: string
  city?: string
  zip?: string
  /** Souhait appliqué par défaut à toutes les boutiques du panier. */
  fulfillment?: 'PICKUP' | 'DELIVERY'
  district?: string
  landmark?: string
  instructions?: string
}

/**
 * Jeton de téléchargement : 32 octets aléatoires, non devinable, encodé en
 * base64url pour tenir dans une URL. Il identifie UN droit (commande + produit).
 */
function createDownloadToken(): string {
  return randomBytes(32).toString('base64url')
}

type PricedLine = {
  productId: string
  storeId: string
  quantity: number
  unitPrice: number
  expectedPrice: number
  expectedStock: number
  variantId: string | null
  variantLabel: string | null
  variantSku: string | null
  variantOptionValues: Record<string, string>
  productName: string
  productUnit: string | null
  productImage: string | null
  productOptions: ProductOption[]
  /** Verticale du produit : un digital ne consomme ni stock ni livraison. */
  businessType: string
  wholesaleApplied: boolean
  wholesaleTiers: WholesaleTier[]
  wholesalePrice: number | null
  wholesaleMinQty: number | null
  /* ── Offre numérique (V2) ─────────────────────────────────────────────── */
  digitalKind: string
  /** Ce que l'acheteur a choisi : formule, créneau, montant libre. */
  digitalContext: {
    planId?: string
    planLabel?: string
    durationDays?: number
    slotAt?: string
    slotEnd?: string
    /** Lien de visio d'un rendez-vous, recopié sur la réservation. */
    joinUrl?: string
    /** Location : début et fin réservés. */
    rentalStartAt?: string
    rentalEndAt?: string
    /** Réponses aux questions du vendeur. */
    answers?: Array<{ label: string; answer: string }>
    /** Variante livrée : son fichier prime sur le fichier principal. */
    variant?: {
      id: string
      label: string
      fileKey: string | null
      fileName: string | null
      fileSize: number | null
    }
    amount?: number
    depositPct?: number
  }
}

type StoreCheckout = {
  storeId: string
  storeName: string
  storeBusinessType: string
  orderId: string
  items: PricedLine[]
  subtotal: number
  discount: number
  /** Frais de livraison facturés sur cette commande (0 en retrait). */
  shipping: number
  total: number
  promoCode: string | null
  shareCode: string | null
  /** Remise marketing totale (hors coupon), et son détail par système. */
  marketingDiscount: number
  marketingLabels: string[]
  marketingBreakdown: Record<string, number>
  /** Palier à viser ensuite : sert la jauge du panier. */
  tierNext: { min: number; pct: number } | null
  tierMissing: number
  freeDeliveryFrom: number
  paymentProvider: StorePaymentProvider
  paymentToken: string
  paymentId: string
  customerCreated: boolean
  /** Mode retenu : retrait, livraison vendeur ou fichier numérique. */
  fulfillment: FulfillmentMode
  deliveryZoneId: string | null
  deliveryEtaMin: number | null
  deliveryEtaMax: number | null
}

type CheckoutOrderResponse = {
  id: string
  storeId: string
  storeName: string
  subtotal: number
  discount: number
  shipping: number
  total: number
  paymentMethod: string
  status: string
  fulfillment: FulfillmentMode
  deliveryEtaMin: number | null
  deliveryEtaMax: number | null
  items: Array<{
    id: string
    productId: string | null
    name: string
    image: string | null
    quantity: number
    unitPrice: number
    total: number
    variantId: string | null
    variantLabel: string | null
    variantOptionValues: Record<string, string>
  }>
}

class CheckoutValidationError extends Error {}

const MAX_STORES = 10
const MAX_ITEMS = 100
const MAX_QUANTITY = 999

const roundMoney = (value: number): number =>
  Math.round((Number(value) + Number.EPSILON) * 100) / 100

/*
 * Type explicite sur la constante : sans lui, TypeScript ne sait pas que
 * l'appel ne revient jamais et ne resserre pas les types après l'appel
 * (créneau validé, formule trouvée…).
 */
const reject: (message: string) => never = (message) => {
  throw new CheckoutValidationError(message)
}

const toText = (value: unknown, max: number): string =>
  String(value ?? '').trim().slice(0, max)

const toOptions = (raw: unknown): ProductOption[] => {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((option): option is ProductOption => {
      return Boolean(
        option &&
          typeof option === 'object' &&
          typeof (option as ProductOption).id === 'string' &&
          typeof (option as ProductOption).name === 'string' &&
          Array.isArray((option as ProductOption).values),
      )
    })
    .map((option) => ({
      id: String(option.id),
      name: String(option.name),
      values: option.values.map(String).filter(Boolean),
    }))
}

const toWholesaleTiers = (raw: unknown): WholesaleTier[] => {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((tier): tier is WholesaleTier => Boolean(tier && typeof tier === 'object'))
    .map((tier) => {
      const unitPrice = Number((tier as WholesaleTier).unitPrice)
      return {
        minQty: Math.max(1, Math.floor(Number((tier as WholesaleTier).minQty) || 1)),
        price: Math.max(0, Number((tier as WholesaleTier).price) || 0),
        ...(Number.isFinite(unitPrice) && unitPrice > 0 ? { unitPrice } : {}),
      }
    })
    .filter((tier) => Number.isFinite(tier.price) && tier.price > 0)
}

const loadCheckoutOrders = async (orderIds: string[]): Promise<CheckoutOrderResponse[]> => {
  if (orderIds.length === 0) return []

  const rows = await db
    .select({
      id: orders.id,
      storeId: orders.storeId,
      storeName: stores.name,
      subtotal: orders.subtotal,
      discount: orders.discountAmount,
      total: orders.total,
      paymentMethod: orders.paymentMethod,
      status: orders.status,
      fulfillment: orders.fulfillment,
      deliveryFee: orders.deliveryFee,
      deliveryEtaMin: orders.deliveryEtaMin,
      deliveryEtaMax: orders.deliveryEtaMax,
    })
    .from(orders)
    .innerJoin(stores, eq(orders.storeId, stores.id))
    .where(inArray(orders.id, orderIds))

  const items = await db
    .select({
      id: orderItems.id,
      orderId: orderItems.orderId,
      productId: orderItems.productId,
      name: orderItems.productName,
      image: orderItems.productImage,
      quantity: orderItems.quantity,
      unitPrice: orderItems.unitPrice,
      total: orderItems.total,
      variantId: orderItems.variantId,
      variantLabel: orderItems.variantLabel,
      variantOptionValues: orderItems.variantOptionValues,
    })
    .from(orderItems)
    .where(inArray(orderItems.orderId, orderIds))

  const itemsByOrder = new Map<string, CheckoutOrderResponse['items']>()
  for (const item of items) {
    const list = itemsByOrder.get(item.orderId) || []
    list.push({
      id: item.id,
      productId: item.productId,
      name: String(item.name || 'Article'),
      image: item.image || null,
      quantity: Number(item.quantity) || 0,
      unitPrice: Number(item.unitPrice) || 0,
      total: Number(item.total) || 0,
      variantId: item.variantId || null,
      variantLabel: item.variantLabel || null,
      variantOptionValues:
        item.variantOptionValues && typeof item.variantOptionValues === 'object'
          ? (item.variantOptionValues as Record<string, string>)
          : {},
    })
    itemsByOrder.set(item.orderId, list)
  }

  const orderMap = new Map(rows.map((row) => [row.id, row]))
  return orderIds
    .map((id) => orderMap.get(id))
    .filter((row): row is (typeof rows)[number] => Boolean(row))
    .map((row) => ({
      id: row.id,
      storeId: row.storeId,
      storeName: row.storeName,
      subtotal: Number(row.subtotal) || 0,
      discount: Number(row.discount) || 0,
      shipping: Number(row.deliveryFee) || 0,
      total: Number(row.total) || 0,
      paymentMethod: row.paymentMethod,
      status: row.status,
      fulfillment: (row.fulfillment as FulfillmentMode) || 'PICKUP',
      deliveryEtaMin: row.deliveryEtaMin === null ? null : Number(row.deliveryEtaMin),
      deliveryEtaMax: row.deliveryEtaMax === null ? null : Number(row.deliveryEtaMax),
      items: itemsByOrder.get(row.id) || [],
    }))
}

const loadCheckoutPayments = async (orderIds: string[]): Promise<StorePaymentClientView[]> => {
  if (orderIds.length === 0) return []
  const rows = await listStorePaymentsForOrders(orderIds)
  const orderIndex = new Map(orderIds.map((id, index) => [id, index]))
  rows.sort((a, b) => (orderIndex.get(a.orderId) ?? 0) - (orderIndex.get(b.orderId) ?? 0))
  return Promise.all(rows.map((row) => describeStorePaymentForClient(row)))
}

/**
 * Validation complète du panier (lecture seule, AUCUNE écriture) : prix,
 * stocks, variantes, minimums de gros, coupons — la même logique qui précède
 * l'insertion. Partagée par la cotation préalable (« paiement avant commande »)
 * et la création elle-même.
 */
type CheckoutDeliveryAddress = {
  name: string
  phone: string | null
  address: string | null
  city: string | null
  district: string | null
  landmark: string | null
  instructions: string | null
  zip: string | null
}

type ValidatedMarketplaceCheckout = {
  storeCheckouts: StoreCheckout[]
  customerName: string
  phone: string
  buyerEmail: string | null
  buyerPhone: string | null
  address: string | null
  /** Adresse figée sur les commandes livrées (copie, pas de lien vivant). */
  deliveryAddress: CheckoutDeliveryAddress
}

const buildMarketplaceCheckout = async (
  validatedOrder: Record<string, CheckoutStoreOrder>,
  validatedCustomer: CheckoutCustomer | undefined,
  user: { id?: string; email?: string | null } | null | undefined,
): Promise<ValidatedMarketplaceCheckout> => {
  const customer = validatedCustomer || {}
  const ordersData =
    validatedOrder && typeof validatedOrder === 'object' && !Array.isArray(validatedOrder)
      ? validatedOrder
      : {}
  const storeEntries = Object.entries(ordersData).filter(([, value]) => Boolean(value))
if (storeEntries.length === 0) {
  reject('Votre panier est vide.')
}
if (storeEntries.length > MAX_STORES) {
  reject(`Une commande ne peut pas contenir plus de ${MAX_STORES} boutiques.`)
}

let totalItemCount = 0
for (const [storeId, storeOrder] of storeEntries) {
  if (!storeId || typeof storeId !== 'string') reject('Boutique invalide.')
  const items = Array.isArray(storeOrder.items) ? storeOrder.items : []
  if (items.length === 0) continue
  totalItemCount += items.length
  const paymentMethod = normalizeStorePaymentProvider(storeOrder.paymentMethod)
  if (!paymentMethod) {
    reject('Mode de paiement non disponible pour cette boutique.')
  }
}
if (totalItemCount === 0) reject('Votre panier est vide.')
if (totalItemCount > MAX_ITEMS) {
  reject(`Une commande ne peut pas contenir plus de ${MAX_ITEMS} articles.`)
}

const storeIds = storeEntries.map(([storeId]) => storeId)
const storeRows = await db
  .select({
    id: stores.id,
    name: stores.name,
    businessType: stores.businessType,
    status: stores.status,
    settings: stores.settings,
  })
  .from(stores)
  .where(inArray(stores.id, storeIds))
const storeMap = new Map(storeRows.map((row) => [row.id, row]))

// Moyens réellement activés par chaque boutique. Le client ne peut choisir
// qu'un moyen présent dans cette liste ; une boutique non configurée garde
// le paiement à la livraison.
const enabledMethodsByStore = await getEnabledStorePaymentMethods(storeIds)
/*
 * Le moyen choisi est mémorisé ici mais validé plus bas, une fois le total
 * connu : une commande entièrement gratuite n'a aucun guichet à ouvrir, donc
 * elle ne doit exiger ni paiement en ligne configuré, ni moyen disponible.
 */
const requestedSelection = new Map<string, StorePaymentProvider>()
for (const [storeId, storeOrder] of storeEntries) {
  const items = Array.isArray(storeOrder.items) ? storeOrder.items : []
  if (items.length === 0) continue
  requestedSelection.set(
    storeId,
    normalizeStorePaymentProvider(storeOrder.paymentMethod) || 'cod',
  )
}

for (const storeId of storeIds) {
  const store = storeMap.get(storeId)
  if (!store) throw new CheckoutValidationError('Une boutique de votre panier n’existe plus.')
  if (store.status !== 'APPROVED') {
    throw new CheckoutValidationError(
      `La boutique « ${store.name} » n’accepte pas encore les commandes.`,
    )
  }
}

const allProductIds = Array.from(
  new Set(
    storeEntries.flatMap(([, storeOrder]) =>
      (Array.isArray(storeOrder.items) ? storeOrder.items : [])
        .map((item) => String(item?.product?.id || ''))
        .filter(Boolean),
    ),
  ),
)
if (allProductIds.length === 0) reject('Aucun article valide dans votre panier.')
if (allProductIds.length > MAX_ITEMS) reject('Trop d’articles dans votre panier.')

const productRows = await db
  .select({
    id: products.id,
    storeId: products.storeId,
    name: products.name,
    unit: products.unit,
    image: products.image,
    price: products.price,
    stock: products.stock,
    isOnline: products.isOnline,
    businessType: products.businessType,
    // Sert uniquement à refuser la vente d'un fichier qui n'existe pas
    // encore : mieux vaut bloquer la commande que livrer un lien mort.
    digitalFileKey: products.digitalFileKey,
    digitalKind: products.digitalKind,
    digitalCta: products.digitalCta,
    digitalMinPrice: products.digitalMinPrice,
    digitalReleaseAt: products.digitalReleaseAt,
    digitalDepositPct: products.digitalDepositPct,
    digitalCapacity: products.digitalCapacity,
    digitalJoinUrl: products.digitalJoinUrl,
    digitalLinks: products.digitalLinks,
    digitalQuestions: products.digitalQuestions,
    digitalVariants: products.digitalVariants,
    options: products.options,
    variants: products.variants,
    wholesalePrice: products.wholesalePrice,
    wholesaleMinQty: products.wholesaleMinQty,
    wholesaleTiers: products.wholesaleTiers,
  })
  .from(products)
  .where(inArray(products.id, allProductIds))
const catalog = new Map(productRows.map((row) => [row.id, row]))

/*
 * ── Offres numériques (V2) ────────────────────────────────────────────────
 * Tout ce qu'un type d'offre exige est chargé une fois, avant la boucle :
 * fichiers déposés, formules de durée, stock de clés, places déjà prises.
 * Le navigateur n'envoie qu'un choix ; le serveur le revérifie ici.
 */
const digitalProductIds = productRows
  .filter((row) => row.businessType === 'digital')
  .map((row) => row.id)

const assetProducts = new Set<string>()
const planById = new Map<
  string,
  { id: string; productId: string; label: string; durationDays: number; priceOverride: number | null; active: boolean }
>()
const licenseStock = new Map<string, number>()

if (digitalProductIds.length > 0) {
  const [assetRows, planRows, keyRows] = await Promise.all([
    db
      .select({ productId: digitalAssets.productId })
      .from(digitalAssets)
      .where(inArray(digitalAssets.productId, digitalProductIds))
      .catch(() => [] as Array<{ productId: string }>),
    db
      .select({
        id: digitalPlans.id,
        productId: digitalPlans.productId,
        label: digitalPlans.label,
        durationDays: digitalPlans.durationDays,
        priceOverride: digitalPlans.priceOverride,
        active: digitalPlans.active,
      })
      .from(digitalPlans)
      .where(inArray(digitalPlans.productId, digitalProductIds))
      .catch(() => []),
    db
      .select({ productId: digitalLicenseKeys.productId, total: sql<number>`COUNT(*)` })
      .from(digitalLicenseKeys)
      .where(
        and(
          inArray(digitalLicenseKeys.productId, digitalProductIds),
          eq(digitalLicenseKeys.status, 'available'),
        ),
      )
      .groupBy(digitalLicenseKeys.productId)
      .catch(() => [] as Array<{ productId: string; total: number }>),
  ])

  for (const row of assetRows) assetProducts.add(row.productId)
  for (const row of planRows) {
    planById.set(row.id, {
      id: row.id,
      productId: row.productId,
      label: row.label,
      durationDays: Number(row.durationDays) || 0,
      priceOverride: row.priceOverride != null ? Number(row.priceOverride) : null,
      active: row.active !== false,
    })
  }
  for (const row of keyRows) licenseStock.set(row.productId, Number(row.total) || 0)
}

const customerName = toText(
  customer.name || user?.email?.split('@')[0] || 'Client',
  120,
) || 'Client'
const phone = String(customer.phone || '').replace(/\D/g, '').slice(0, 20)
if (phone && (phone.length < 6 || phone.length > 20)) {
  reject('Le numéro de téléphone est invalide.')
}
const email = toText(customer.email || user?.email || '', 190)
if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  reject('L’adresse e-mail est invalide.')
}
const address = toText(customer.address, 300) || null
const buyerEmail = email || null
const buyerPhone = phone || null

/*
 * Livraison : l'acheteur n'envoie qu'un **souhait** (« livrez-moi » ou « je
 * retire »), jamais un prix. Les règles et les tarifs viennent de la base, le
 * calcul est fait ici, avant la moindre écriture. Le montant affiché au client
 * et le montant enregistré sortent donc de la même fonction.
 */
const deliveryCity = toText(customer.city, 120) || null
const defaultFulfillment: 'PICKUP' | 'DELIVERY' =
  customer.fulfillment === 'DELIVERY' ? 'DELIVERY' : 'PICKUP'
const fulfillmentByStore = new Map<string, 'PICKUP' | 'DELIVERY'>()
for (const [storeId, storeOrder] of storeEntries) {
  const requested = storeOrder.fulfillment
  fulfillmentByStore.set(
    storeId,
    requested === 'DELIVERY' || requested === 'PICKUP' ? requested : defaultFulfillment,
  )
}
const deliveryConfigs = await loadDeliveryConfigs(storeIds)

/** Adresse transmise au vendeur ; elle n'est écrite que pour une livraison. */
const deliveryAddressPayload: CheckoutDeliveryAddress = {
  name: customerName,
  phone: buyerPhone,
  address,
  city: deliveryCity,
  district: toText(customer.district, 120) || null,
  landmark: toText(customer.landmark, 200) || null,
  instructions: toText(customer.instructions, 300) || null,
  zip: toText(customer.zip, 20) || null,
}

const storeCheckouts: StoreCheckout[] = []

/*
 * Codes d'arrivée : le tracker de vitrine dépose `pm_share` (canal) et
 * `pm_ref` (parrainage) pour 60 jours. Le serveur seul décide de leur effet.
 */
const marketingCookies = await cookies().catch(() => null)
const sharedCode = marketingCookies?.get('pm_share')?.value || null

for (const [storeId, storeOrder] of storeEntries) {
  const items = Array.isArray(storeOrder.items) ? storeOrder.items : []
  if (items.length === 0) continue

  const store = storeMap.get(storeId)
  if (!store) throw new CheckoutValidationError('Boutique introuvable.')

  const settings =
    store.settings && typeof store.settings === 'object'
      ? (store.settings as Record<string, unknown>)
      : {}
  const wholesaleEnabled = settings.wholesaleEnabled !== false
  const wholesaleMinOrderAmount = Math.max(
    0,
    Number(settings.wholesaleMinOrderAmount) || 0,
  )
  const wholesaleAllowed =
    store.businessType === 'shopping' && wholesaleEnabled

  const pricedItems: PricedLine[] = []
  for (const item of items) {
    const productId = String(item?.product?.id || '')
    const row = catalog.get(productId)
    if (!row) {
      throw new CheckoutValidationError(
        'Un article de votre commande n’existe plus. Actualisez votre panier.',
      )
    }
    if (row.storeId !== storeId) {
      throw new CheckoutValidationError(
        'Un article de votre commande ne provient pas de cette boutique.',
      )
    }
    if (!row.isOnline) {
      reject(`« ${row.name} » n’est plus disponible à la vente.`)
    }
    if (
      row.businessType !== 'shopping' &&
      row.businessType !== 'food' &&
      row.businessType !== 'digital'
    ) {
      reject(`La catégorie de « ${row.name} » n’est pas supportée.`)
    }

    /* `let` : une offre numérique non-fichier est ramenée à une unité plus bas. */
    let quantity = Math.floor(Number(item?.quantity) || 0)
    if (!Number.isFinite(quantity) || quantity < 1) {
      reject(`Quantité invalide pour « ${row.name} ».`)
    }
    if (quantity > MAX_QUANTITY) {
      reject(`La quantité de « ${row.name} » dépasse la limite autorisée.`)
    }

    const options = toOptions(row.options)
    const variants = Array.isArray(row.variants)
      ? (row.variants as Array<{
          id?: string
          name?: string
          price?: number
          stock?: number
          sku?: string
          optionValues?: Record<string, string>
          enabled?: boolean
        }>)
      : []

    const variantId = item?.variantId ? String(item.variantId) : ''
    const variant = variantId ? variants.find((v) => String(v.id) === variantId) : undefined

    if (variants.length > 0 && options.length === 0) {
      reject(`« ${row.name} » a des variantes mais aucune option configurée. Contactez le vendeur.`)
    }
    if (variants.length > 0 && !variant) {
      reject(`Choisissez les options de « ${row.name} » avant de valider.`)
    }
    if (variant && variant.enabled === false) {
      reject(`La variante choisie pour « ${row.name} » n’est plus disponible.`)
    }

    let basePrice: number
    let expectedStock: number
    let variantLabel: string | null = null
    let variantSku: string | null = null
    let variantOptionValues: Record<string, string> = {}
    let effectiveVariantId: string | null = null

    if (variant) {
      basePrice = Number(variant.price)
      expectedStock = Number(variant.stock)
      effectiveVariantId = String(variant.id)
      variantLabel = variant.name ? String(variant.name) : null
      variantSku = variant.sku ? String(variant.sku) : null
      variantOptionValues =
        variant.optionValues && typeof variant.optionValues === 'object'
          ? variant.optionValues
          : {}
    } else if (options.length > 0) {
      const selected =
        item?.selectedOptions && typeof item.selectedOptions === 'object'
          ? item.selectedOptions
          : {}
      const missing = options.filter((option) => {
        const value = selected[option.id]
        return !value || !option.values.includes(String(value))
      })
      if (missing.length > 0) {
        reject(`Choisissez toutes les options de « ${row.name} » avant de valider.`)
      }
      variantLabel = options.map((option) => String(selected[option.id])).join(' / ')
      variantOptionValues = Object.fromEntries(
        options.map((option) => [option.id, String(selected[option.id])]),
      )
      basePrice = Number(row.price)
      expectedStock = Number(row.stock)
    } else {
      basePrice = Number(row.price)
      expectedStock = Number(row.stock)
    }

    /*
     * Un fichier peut être offert (prix 0). Hors numérique, un prix nul
     * laisserait la caisse encaisser 0 F : on refuse toujours.
     */
    const isDigitalLine = row.businessType === 'digital'
    if (!Number.isFinite(basePrice) || basePrice < 0 || (!isDigitalLine && basePrice <= 0)) {
      reject(`Le prix de « ${row.name} » est invalide.`)
    }
    /*
     * ── Le type d'offre numérique décide de tout ce qui suit ─────────────
     * On relit le type en base : un produit ne peut pas se faire passer pour
     * une réservation dans le seul but d'échapper aux contrôles du fichier.
     */
    const digitalKind = isDigitalLine ? normalizeDigitalKind(row.digitalKind) : 'file'
    const digitalChoice = (item as {
      digital?: {
        planId?: string | null
        slotAt?: string | null
        amount?: number | string
        durationDays?: number
        rentalStartAt?: string | null
        answers?: Array<{ label?: string; answer?: string }>
        variantId?: string | null
      } | null
    })?.digital ?? {}
    const digitalContext: PricedLine['digitalContext'] = {}

    /*
     * Une offre numérique non-fichier est unitaire : un rendez-vous, une place,
     * une clé ou une invitation par personne. Les droits sont uniques par
     * commande (`order_id`, `product_id`) : facturer 3 places pour n'en livrer
     * qu'une serait un vol silencieux.
     */
    if (isDigitalLine && digitalKind !== 'file' && quantity > 1) {
      quantity = 1
    }

    if (isDigitalLine) {
      /*
       * 0. Variante de contenu : le choix de l'acheteur doit exister sur le
       * produit, et c'est la base qui fixe son prix comme son fichier.
       */
      const variants = readDigitalVariants(row.digitalVariants)
      const chosenVariant =
        variants.length > 0
          ? variants.find((variant) => variant.id === String(digitalChoice.variantId || '')) || null
          : null
      if (variants.length > 0 && !chosenVariant) {
        reject(`Choisissez une version de « ${row.name} ».`)
      }
      if (chosenVariant) {
        digitalContext.variant = {
          id: chosenVariant.id,
          label: chosenVariant.label,
          fileKey: chosenVariant.fileKey,
          fileName: chosenVariant.fileName,
          fileSize: chosenVariant.fileSize,
        }
        if (chosenVariant.price != null && chosenVariant.price >= 0) {
          basePrice = chosenVariant.price
        }
      }

      /* 1. Le contenu livrable existe-t-il vraiment ? */
      /*
       * Le contenu livrable existe-t-il vraiment ? Un fichier pour la nature
       * `file` ; un fichier **ou** un lien pour un accès, une location et une
       * précommande — c'est le vendeur qui choisit son moyen de livraison.
       */
      const hasFile =
        assetProducts.has(productId) || !!row.digitalFileKey || !!chosenVariant?.fileKey
      const hasLink =
        (Array.isArray(row.digitalLinks) && row.digitalLinks.length > 0) ||
        !!String(row.digitalJoinUrl || '').trim()
      if (digitalKind === 'file' && !hasFile) {
        reject(
          `« ${row.name} » n'est pas encore téléchargeable : le vendeur doit déposer le fichier.`,
        )
      }
      /* Un accès se livre par un lien, jamais par un fichier. */
      if (digitalKind === 'access' && !hasLink) {
        reject(`« ${row.name} » n'a pas encore de lien : le vendeur doit l'ajouter.`)
      }
      if (['rental', 'preorder'].includes(digitalKind) && !hasFile && !hasLink) {
        reject(
          `« ${row.name} » n'a encore ni lien ni fichier : le vendeur doit ajouter le contenu livré.`,
        )
      }

      /* 2. Le créneau demandé est-il libre ? (rendez-vous) */
      if (digitalKind === 'booking') {
        const check = await validateBookingSlot(productId, String(digitalChoice.slotAt || ''))
        if (!check.ok) reject(`${check.error} (« ${row.name} »)`)
        digitalContext.slotAt = check.startsAt.toISOString()
        digitalContext.slotEnd = check.endsAt.toISOString()
        digitalContext.joinUrl = row.digitalJoinUrl || ''
      }

      /*
       * 2 bis. Une session n'a pas de créneaux à choisir : elle a une date,
       * fixée par le vendeur. La placer dans les disponibilités obligeait
       * l'acheteur à choisir une heure dans une grille de rendez-vous — et
       * refusait l'achat quand le vendeur n'avait coché aucun jour.
       */
      if (digitalKind === 'access' && row.digitalReleaseAt) {
        const startsAt = new Date(row.digitalReleaseAt)
        if (!startsAt || Number.isNaN(startsAt.getTime())) {
          reject(`« ${row.name} » n'a pas encore de date. Écrivez à la boutique.`)
        }
        if (startsAt.getTime() <= Date.now()) {
          reject(`« ${row.name} » : cette session est déjà passée.`)
        }
        digitalContext.slotAt = startsAt.toISOString()
        digitalContext.slotEnd = new Date(startsAt.getTime() + 90 * 60_000).toISOString()
        if (row.digitalCapacity) {
          const [booked] = await db
            .select({ seats: sql<number>`coalesce(sum(${digitalBookings.seats}), 0)::int` })
            .from(digitalBookings)
            .where(
              and(
                eq(digitalBookings.productId, productId),
                inArray(digitalBookings.status, ['held', 'confirmed']),
              ),
            )
            .catch(() => [{ seats: 0 }])
          if ((Number(booked?.seats) || 0) >= Number(row.digitalCapacity)) {
            reject(`« ${row.name} » affiche complet.`)
          }
        }
      }

      /* 3. Formule de durée : le prix vient de la base, jamais du navigateur. */
      if (digitalKind === 'access' || digitalKind === 'rental') {
        const plan = planById.get(String(digitalChoice.planId || ''))
        if (!plan || plan.productId !== productId || !plan.active) {
          reject(`Choisissez une formule pour « ${row.name} ».`)
        }
        digitalContext.planId = plan.id
        digitalContext.planLabel = plan.label
        digitalContext.durationDays = Number(plan.durationDays) || 30
        if (plan.priceOverride != null && Number.isFinite(plan.priceOverride)) {
          basePrice = plan.priceOverride
        }
      }

      /*
       * 3 bis. Location : l'acheteur choisit le début, la durée vient de la
       * formule. Deux locations du même bien ne peuvent pas se chevaucher.
       */
      if (digitalKind === 'rental') {
        const raw = String(digitalChoice.rentalStartAt || '').slice(0, 10)
        const start = raw ? new Date(`${raw}T00:00:00.000Z`) : null
        if (!start || Number.isNaN(start.getTime())) {
          reject(`Choisissez la date de début de la location (« ${row.name} »).`)
        }
        const today = new Date()
        today.setUTCHours(0, 0, 0, 0)
        if (start.getTime() < today.getTime()) {
          reject('La location ne peut pas commencer dans le passé.')
        }
        if (start.getTime() > today.getTime() + 180 * 86_400_000) {
          reject('La location ne peut pas être réservée plus de six mois à l’avance.')
        }
        const days = Math.max(1, Number(digitalContext.durationDays) || 1)
        const end = new Date(start.getTime() + days * 86_400_000)

        const rentals = await db
          .select({ context: digitalEntitlements.context, revokedAt: digitalEntitlements.revokedAt })
          .from(digitalEntitlements)
          .where(
            and(
              eq(digitalEntitlements.productId, productId),
              eq(digitalEntitlements.kind, 'rental'),
            ),
          )
          .limit(200)
          .catch(() => [] as Array<{ context: unknown; revokedAt: Date | null }>)
        const clash = rentals.some((rental) => {
          if (rental.revokedAt) return false
          const context = (rental.context || {}) as { rentalStartAt?: string; rentalEndAt?: string }
          if (!context.rentalStartAt || !context.rentalEndAt) return false
          const from = new Date(context.rentalStartAt).getTime()
          const to = new Date(context.rentalEndAt).getTime()
          return start.getTime() < to && end.getTime() > from
        })
        if (clash) {
          reject(`« ${row.name} » est déjà loué sur ces dates. Choisissez un autre jour.`)
        }

        digitalContext.rentalStartAt = start.toISOString()
        digitalContext.rentalEndAt = end.toISOString()
        digitalContext.slotAt = start.toISOString()
        digitalContext.slotEnd = end.toISOString()
      }

      /* 3 ter. Questions du vendeur : réponse obligatoire = réponse. */
      const questionCheck = sanitizeDigitalAnswers(
        digitalChoice.answers,
        readDigitalQuestions(row.digitalQuestions),
      )
      /* Le message nomme déjà la question : y accoler le produit donnait
         « Répondez à « X ». (« Produit ») », guillemets dans guillemets. */
      if (!questionCheck.ok) reject(questionCheck.error)
      if (questionCheck.answers.length > 0) digitalContext.answers = questionCheck.answers

      /* 4. Stock de clés : on ne vend pas une clé qu'on n'a pas. */
      if (digitalKind === 'license' && (licenseStock.get(productId) || 0) <= 0) {
        reject(`« ${row.name} » n’a plus de clé disponible. Écrivez à la boutique.`)
      }

      /*
       * 5. Places : un accès limité se compte sur les droits déjà ouverts.
       * L'ancien comptage passait par les invitations (Communauté) ; l'accès
       * n'a plus d'invitation, il a un lien et des places.
       */
      if (digitalKind === 'access' && row.digitalCapacity) {
        const [taken] = await db
          .select({ total: sql<number>`count(*)::int` })
          .from(digitalEntitlements)
          .where(
            and(
              eq(digitalEntitlements.productId, productId),
              isNull(digitalEntitlements.revokedAt),
              /* Une place rendue à l'expiration du droit : un accès terminé
                 ne doit pas bloquer une nouvelle place. */
              sql`(${digitalEntitlements.accessUntil} IS NULL OR ${digitalEntitlements.accessUntil} > now())`,
            ),
          )
          .catch(() => [{ total: 0 }])
        if ((Number(taken?.total) || 0) >= Number(row.digitalCapacity)) {
          reject(`« ${row.name} » est complet pour le moment.`)
        }
      }

      /* 6. Prix libre : l'acheteur propose, le serveur borne. */
      const cta = normalizeDigitalCta(row.digitalCta)
      if (digitalKind === 'file' && cta === 'pay_want') {
        const minimum = row.digitalMinPrice != null ? Number(row.digitalMinPrice) : 0
        const amount = Number(digitalChoice.amount)
        if (!Number.isFinite(amount) || amount <= 0) {
          reject('Indiquez le montant que vous souhaitez payer.')
        }
        if (minimum > 0 && amount < minimum) {
          reject(
            `Le montant minimum pour « ${row.name} » est de ${new Intl.NumberFormat('fr-FR').format(minimum)} FCFA.`,
          )
        }
        if (amount > basePrice && basePrice > 0) {
          /* Payer plus que le prix affiché reste possible : c'est un pourboire. */
          digitalContext.amount = amount
        } else {
          digitalContext.amount = amount
        }
        basePrice = amount
      }

      /*
       * 7. Précommande : un acompte éventuel est encaissé maintenant. Le solde
       *    est dû à la sortie, le vendeur le réclame depuis la commande.
       */
      if (digitalKind === 'preorder') {
        const depositPct = Number(row.digitalDepositPct) || 0
        if (depositPct > 0 && depositPct < 100) {
          digitalContext.depositPct = depositPct
          basePrice = Math.round(basePrice * depositPct) / 100
        }
      }
    }
    if (!isDigitalLine && (!Number.isFinite(expectedStock) || expectedStock < quantity)) {
      const detail = variantLabel ? ` (${variantLabel})` : ''
      reject(
        `Stock insuffisant pour « ${row.name}${detail} » : ${Math.max(
          0,
          Number.isFinite(expectedStock) ? expectedStock : 0,
        )} disponible(s).`,
      )
    }

    const tiers = wholesaleAllowed ? toWholesaleTiers(row.wholesaleTiers) : []
    const legacyWholesalePrice =
      row.wholesalePrice != null ? Number(row.wholesalePrice) : null
    const legacyWholesaleMinQty =
      row.wholesaleMinQty != null ? Number(row.wholesaleMinQty) : null

    const syntheticProduct = {
      price: basePrice,
      wholesalePrice:
        wholesaleAllowed && Number.isFinite(legacyWholesalePrice || NaN)
          ? (legacyWholesalePrice as number)
          : undefined,
      wholesaleMinQty:
        wholesaleAllowed && Number.isFinite(legacyWholesaleMinQty || NaN)
          ? (legacyWholesaleMinQty as number)
          : undefined,
      wholesaleTiers: tiers,
    } as unknown as Product

    const wholesaleUnitPrice = getEffectiveWholesaleUnitPrice(
      syntheticProduct,
      quantity,
      basePrice,
    )
    const unitPrice =
      Number.isFinite(wholesaleUnitPrice) && wholesaleUnitPrice > 0
        ? wholesaleUnitPrice
        : basePrice

    pricedItems.push({
      productId,
      storeId,
      quantity,
      unitPrice,
      expectedPrice: basePrice,
      expectedStock,
      variantId: effectiveVariantId,
      variantLabel,
      variantSku,
      variantOptionValues,
      productName: row.name,
      productUnit: row.unit,
      productImage: row.image,
      productOptions: options,
      businessType: row.businessType,
      wholesaleApplied: unitPrice < basePrice - 0.005,
      wholesaleTiers: tiers,
      wholesalePrice: legacyWholesalePrice,
      wholesaleMinQty: legacyWholesaleMinQty,
      digitalKind,
      digitalContext,
    })
  }

  const subtotal = roundMoney(
    pricedItems.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0),
  )
  const hasWholesaleLine = pricedItems.some((line) => line.wholesaleApplied)
  if (
    hasWholesaleLine &&
    wholesaleMinOrderAmount > 0 &&
    subtotal < wholesaleMinOrderAmount
  ) {
    reject(
      `Le minimum de commande en gros est de ${new Intl.NumberFormat('fr-FR').format(
        wholesaleMinOrderAmount,
      )} FCFA pour « ${store.name} ». Ajoutez des articles ou repassez au prix de détail.`,
    )
  }

  const requestedPromoCode = toText(storeOrder.promoCode, 64)
  let promoLabel: string | null = null
  let couponDiscount = 0
  if (requestedPromoCode) {
    const [coupon] = await db
      .select({
        code: coupons.code,
        discountPct: coupons.discountPct,
        discountAmount: coupons.discountAmount,
        active: coupons.active,
        expiresAt: coupons.expiresAt,
        ownerPhone: coupons.ownerPhone,
        singleUse: coupons.singleUse,
        usedCount: coupons.usedCount,
        maxUses: coupons.maxUses,
        minOrder: coupons.minOrder,
      })
      .from(coupons)
      .where(and(eq(coupons.storeId, storeId), eq(coupons.code, requestedPromoCode)))
      .limit(1)
    /*
     * Un coupon nominatif (parrainage, avis, VIP) n'est valable que pour le
     * client qui l'a reçu, une seule fois, au-dessus du panier minimum. Un code
     * recopié depuis le téléphone d'un ami ne passe pas.
     */
    const couponOwner = String(coupon?.ownerPhone || '').replace(/\D/g, '')
    const couponMaxUses =
      coupon?.singleUse || Number(coupon?.maxUses) === 1
        ? 1
        : Math.max(0, Number(coupon?.maxUses) || 0)
    const couponExhausted =
      Boolean(couponMaxUses > 0) && Number(coupon?.usedCount || 0) >= couponMaxUses
    if (coupon && couponOwner && couponOwner !== buyerPhone) {
      reject(
        'Ce code est personnel : il est réservé au numéro qui l’a reçu. Retirez-le pour continuer.',
      )
    }
    if (coupon && couponExhausted) {
      reject('Ce code a déjà été utilisé. Retirez-le pour continuer.')
    }
    const couponMinOrder = Math.max(0, Number(coupon?.minOrder) || 0)
    if (coupon && couponMinOrder > 0 && subtotal < couponMinOrder) {
      reject(
        `Ce code s’applique à partir de ${new Intl.NumberFormat('fr-FR').format(
          couponMinOrder,
        )} FCFA d’achat. Ajoutez des articles ou retirez le code.`,
      )
    }

    const usable =
      coupon &&
      coupon.active &&
      !couponExhausted &&
      (!coupon.expiresAt || new Date(coupon.expiresAt).getTime() > Date.now())
    if (usable && coupon) {
      const pct = Math.max(0, Math.min(Number(coupon.discountPct) || 0, 100))
      // Un coupon peut porter un pourcentage, un montant fixe (parrainage,
      // remerciement d'avis), ou les deux. Jamais plus que le panier.
      const fixed = Math.max(0, Number(coupon.discountAmount) || 0)
      couponDiscount = roundMoney(
        Math.min(subtotal, Math.round((subtotal * pct) / 100) + fixed),
      )
      promoLabel = coupon.code
    }
  }

  /*
   * Remise marketing — calculée après le sous-total, jamais reçue du navigateur.
   *
   * Chaque famille n'existe que si le vendeur a allumé son système. L'ordre est
   * fixe : prix flash et abonnement d'abord (ils touchent les articles), puis
   * paliers, pack, offre acceptée et parrainage.
   */
  const marketing = await loadMarketingSettings(storeId)
  const flashPrices = marketing.flash.enabled
    ? await loadFlashPrices(storeId, buyerPhone)
    : new Map<string, number>()
  const subscriptionDiscounts = marketing.subscription.enabled
    ? await loadSubscriptionDiscounts(storeId, buyerPhone)
    : new Map<string, number>()
  const acceptedOffer = marketing.offer.enabled
    ? await loadAcceptedOfferForCart(storeId, buyerPhone)
    : null
  const welcome = marketing.referral.enabled
    ? await resolveRefereeWelcome(storeId, buyerPhone)
    : null
  const bundleDefs = marketing.bundle.enabled
    ? (await loadBundles(storeId, true)).map((bundle) => ({
        id: bundle.id,
        name: bundle.name,
        price: Number(bundle.price) || 0,
        items: bundle.items.map((item) => ({
          productId: item.productId,
          quantity: Number(item.quantity) || 1,
        })),
      }))
    : []

  const cartLines = pricedItems.map((line) => ({
    productId: line.productId,
    unitPrice: line.unitPrice,
    quantity: line.quantity,
  }))

  let flashDiscount = 0
  let subscriptionDiscount = 0
  for (const line of cartLines) {
    const before = line.unitPrice * line.quantity
    const flashPct = flashPrices.get(line.productId) || 0
    if (flashPct > 0) {
      flashDiscount += before - flashUnitPrice(line.unitPrice, flashPct) * line.quantity
    }
    const subscriptionPct = subscriptionDiscounts.get(line.productId) || 0
    if (subscriptionPct > 0) {
      subscriptionDiscount +=
        before - flashUnitPrice(line.unitPrice, subscriptionPct) * line.quantity
    }
  }
  flashDiscount = roundMarketing(flashDiscount)
  subscriptionDiscount = roundMarketing(subscriptionDiscount)

  const priceAfterLineOffers = roundMarketing(
    Math.max(0, subtotal - flashDiscount - subscriptionDiscount),
  )
  const marketingResult = computeMarketingDiscount({
    lines: cartLines,
    subtotal: priceAfterLineOffers,
    tierConfig: marketing.tiers.enabled
      ? (marketing.tiers.config as MarketingConfig['tiers'])
      : undefined,
    bundles: bundleDefs,
    offer: acceptedOffer,
    referralWelcome: welcome?.amount || 0,
  })

  const marketingBreakdown: Record<string, number> = {}
  if (flashDiscount > 0) marketingBreakdown.flash = flashDiscount
  if (subscriptionDiscount > 0) marketingBreakdown.subscription = subscriptionDiscount
  if (marketingResult.tier?.amount) marketingBreakdown.tiers = marketingResult.tier.amount
  if (marketingResult.bundle?.discount) marketingBreakdown.bundle = marketingResult.bundle.discount
  if (marketingResult.offer > 0) marketingBreakdown.offer = marketingResult.offer
  if (marketingResult.referral > 0) marketingBreakdown.referral = marketingResult.referral

  const marketingDiscount = roundMarketing(
    Math.min(subtotal, flashDiscount + subscriptionDiscount + marketingResult.total),
  )
  const marketingLabels = [
    ...(flashDiscount > 0 ? ['Vente flash'] : []),
    ...(subscriptionDiscount > 0 ? ['Remise abonnement'] : []),
    ...marketingResult.labels,
  ]
  const discount = roundMarketing(Math.min(subtotal, marketingDiscount + couponDiscount))

  /*
   * Frais de livraison — calcul serveur, jamais celui du navigateur.
   * Le seuil de gratuité s'applique au sous-total **après remise** : un coupon
   * ne peut donc pas servir à payer la livraison d'un panier vide de marge.
   * Une boutique qui ne vend que des fichiers n'a rien à livrer.
   */
  const subtotalAfterDiscount = roundMoney(Math.max(0, subtotal - discount))
  const onlyDigital = pricedItems.every((line) => line.businessType === 'digital')
  const deliveryConfig =
    deliveryConfigs.get(storeId) ?? { rules: DEFAULT_DELIVERY_RULES, zones: [], cod: null }
  const wantsDelivery =
    !onlyDigital && fulfillmentByStore.get(storeId) === 'DELIVERY'
  const quote = quoteDelivery({
    rules: deliveryConfig.rules,
    zones: deliveryConfig.zones,
    city: deliveryCity,
    subtotal: subtotalAfterDiscount,
    wantsDelivery,
  })

  if (quote.refusal === 'disabled') {
    reject(
      `« ${store.name} » ne propose pas la livraison. Choisissez le retrait en boutique.`,
    )
  }
  if (quote.refusal === 'no-zone') {
    reject(
      deliveryCity
        ? `« ${store.name} » ne livre pas à ${deliveryCity} pour le moment. Choisissez le retrait ou une autre ville.`
        : `Indiquez votre ville pour être livré par « ${store.name} ».`,
    )
  }
  if (quote.refusal === 'min-order') {
    const missing = roundMoney(quote.missingForMinOrder || 0)
    const threshold = roundMoney(subtotalAfterDiscount + missing)
    reject(
      `« ${store.name} » livre à ${deliveryCity} à partir de ${new Intl.NumberFormat(
        'fr-FR',
      ).format(threshold)} FCFA d’achat. Il manque ${new Intl.NumberFormat('fr-FR').format(
        missing,
      )} FCFA, ou choisissez le retrait.`,
    )
  }

  const isDelivered = quote.mode === 'SELLER_DELIVERY'
  if (isDelivered) {
    // Sans adresse ni téléphone, le vendeur ne peut pas honorer la commande :
    // mieux vaut refuser ici que découvrir le problème au moment du départ.
    if (!address || address.trim().length < 5) {
      reject(
        `Indiquez une adresse précise pour la livraison de « ${store.name} ».`,
      )
    }
    if (!buyerPhone) {
      reject(
        `Un numéro de téléphone est nécessaire pour la livraison de « ${store.name} ».`,
      )
    }
  }

  const fulfillment: FulfillmentMode = onlyDigital
    ? 'DIGITAL'
    : isDelivered
      ? 'SELLER_DELIVERY'
      : 'PICKUP'
  /*
   * Palier « livraison offerte » : la livraison est due par la boutique, pas
   * par le client. Le vendeur l'annonce dans ses paliers ; on ne l'applique
   * jamais à un retrait, qui ne coûte rien de toute façon.
   */
  const freeDeliveryByTier = Boolean(marketingResult.freeDelivery) && isDelivered
  const shipping = isDelivered && !freeDeliveryByTier ? roundMoney(quote.fee) : 0
  const total = roundMoney(Math.max(0, subtotalAfterDiscount + shipping))

  const [existingCustomer] = phone
    ? await db
        .select({ id: customers.id })
        .from(customers)
        .where(and(eq(customers.storeId, storeId), eq(customers.phone, phone)))
        .limit(1)
    : [undefined]

  const requestedProvider = requestedSelection.get(storeId) || 'cod'
  const availableMethods = enabledMethodsByStore[storeId] || []
  let paymentProvider: StorePaymentProvider = requestedProvider
  if (total > 0) {
    /*
     * Une boutique de fichiers ne peut pas vendre « à la livraison » : il n'y
     * a pas de remise en main propre contre paiement, et le téléchargement
     * resterait fermé indéfiniment. Le paiement en ligne est donc obligatoire.
     */
    if (store.businessType === 'digital' && requestedProvider === 'cod') {
      reject(
        'Cette boutique vend des fichiers numériques : choisissez un paiement en ligne (mobile money ou carte).',
      )
    }
    if (!availableMethods.some((method) => method.provider === requestedProvider)) {
      reject(
        `Le moyen de paiement choisi n'est pas disponible pour « ${store.name} ».`,
      )
    }
  } else if (!availableMethods.some((method) => method.provider === requestedProvider)) {
    // Commande offerte : aucun encaissement, on garde simplement un libellé
    // neutre si le moyen choisi n'existe pas dans cette boutique.
    paymentProvider = availableMethods[0]?.provider || 'cod'
  }

  /*
   * Plafond du paiement à la livraison.
   *
   * Il n'est appliqué que si le vendeur a ouvert ses réglages de livraison
   * (`cod` non nul) : impossible de refuser une vente en espèces à une boutique
   * qui n'a jamais demandé ce réglage. Le message dit quoi faire, pas seulement
   * « refusé ».
   */
  if (total > 0 && paymentProvider === 'cod' && deliveryConfig.cod) {
    const { enabled, max } = deliveryConfig.cod;
    if (!enabled) {
      reject(
        `« ${store.name} » n’accepte pas le paiement à la livraison. Choisissez un paiement en ligne.`,
      )
    }
    if (max > 0 && total > max) {
      reject(
        `Au-delà de ${new Intl.NumberFormat('fr-FR').format(max)} F, « ${store.name} » demande un paiement en ligne. Choisissez mobile money ou carte, ou retirez la commande en boutique.`,
      )
    }
  }

  storeCheckouts.push({
    storeId,
    storeName: store.name,
    storeBusinessType: store.businessType,
    orderId: randomUUID(),
    items: pricedItems,
    subtotal,
    discount,
    shipping,
    total,
    promoCode: promoLabel,
    shareCode: toText(storeOrder.shareCode, 24) || sharedCode || null,
    marketingDiscount,
    marketingLabels,
    marketingBreakdown,
    tierNext: marketingResult.tier?.next
      ? { min: marketingResult.tier.next.min, pct: marketingResult.tier.next.pct }
      : null,
    tierMissing: marketingResult.tier?.missingForNext || 0,
    freeDeliveryFrom: marketing.tiers.enabled
      ? (marketing.tiers.config as MarketingConfig['tiers']).freeDeliveryFrom
      : 0,
    paymentProvider,
    paymentToken: createOrderPaymentToken(),
    paymentId: randomUUID(),
    customerCreated: Boolean(phone) && !existingCustomer,
    fulfillment,
    deliveryZoneId: isDelivered ? quote.zoneId : null,
    deliveryEtaMin: isDelivered ? quote.etaMin : null,
    deliveryEtaMax: isDelivered ? quote.etaMax : null,
  })
}

  if (storeCheckouts.length === 0) reject('Aucune commande n’a pu être enregistrée.')
  return {
    storeCheckouts,
    customerName,
    phone,
    buyerEmail,
    buyerPhone,
    address,
    deliveryAddress: deliveryAddressPayload,
  }
}

/** Preuve de paiement pré-encaissé (flux « paiement avant commande »). */
export type PrepaidStorePaymentProof = {
  storeId: string
  provider: string
  reference: string
}

export async function submitCheckoutAction(
  order: Record<string, CheckoutStoreOrder> = {},
  customerData?: CheckoutCustomer,
  idempotencyKey?: string,
  prepaidProofs?: PrepaidStorePaymentProof[],
) {
  // Validation Zod de l'entrée : le web comme le mobile passent par ici, on ne
  // fait donc confiance à aucun champ pour continuer le traitement.
  const parsed = checkoutActionSchema.safeParse({
    order: order ?? {},
    customer: customerData ?? undefined,
    idempotencyKey: idempotencyKey ?? undefined,
  })
  if (!parsed.success) {
    return {
      success: false as const,
      error: 'Données de commande invalides.',
    }
  }
  const validatedOrder = parsed.data.order as Record<string, CheckoutStoreOrder>
  const validatedCustomer = parsed.data.customer as CheckoutCustomer | undefined
  const validatedKey = parsed.data.idempotencyKey

  const ip = await getClientIp()
  const limit = rateLimit(`checkout:${ip}`, 12, 60_000)
  if (!limit.ok) {
    return { success: false as const, error: rateLimitMessage(limit.retryAfterSeconds) }
  }

  // Pays du client (IP) — blocage autoritaire : on ne crée aucune commande si
  // le pays détecté n'est pas desservi. Non bypassable côté navigateur.
  const countryGate = await detectClientCountry()
  if (countryGate.detected && countryGate.code && !isCountryAllowed(countryGate.code)) {
    return {
      success: false as const,
      error: `Commande impossible : nous livrons actuellement uniquement au ${getSupportedCountriesLabel()}. Votre connexion indique un autre pays.`,
    }
  }

  const rawKey = typeof validatedKey === 'string' ? validatedKey.trim() : ''
  if (rawKey.length > 128) {
    return { success: false as const, error: 'Clé de commande invalide. Rechargez la page et réessayez.' }
  }
  const key = rawKey || null
  let ownsKey = false
  let completed = false

  const { user } = await getCurrentSession()
  const customer = validatedCustomer || {}

  /*
   * Reconnaissance de l'acheteur invité : l'appareil qui paie est mémorisé avec
   * la commande (cookie opaque, aucun faux positif), et l'IP n'est conservée
   * que sous forme d'empreinte salée, pour retrouver l'achat depuis un autre
   * appareil du même réseau. Voir `src/lib/digital-ownership.ts`.
   */
  const visitorId = await ensureVisitorId()
  const buyerIpHash = ipRecognitionEnabled() ? hashIpAddress(ip) : null

  try {
    if (key) {
      // Purge les réservations orphelines (crash, coupure réseau) : une clé
      // bloquée ne doit pas empêcher un client de commander indéfiniment.
      await db
        .execute(
          sql`DELETE FROM checkout_idempotency
              WHERE (order_ids IS NULL AND created_at < NOW() - INTERVAL '15 minutes')
                 OR created_at < NOW() - INTERVAL '7 days'`,
        )
        .catch(() => undefined)

      const [reserved] = await db
        .insert(checkoutIdempotency)
        .values({ key, orderIds: null })
        .onConflictDoNothing()
        .returning({ key: checkoutIdempotency.key })

      if (!reserved) {
        const [existing] = await db
          .select()
          .from(checkoutIdempotency)
          .where(eq(checkoutIdempotency.key, key))
          .limit(1)

        if (existing?.orderIds) {
          const replayed = (existing.orderIds as string[]).filter(Boolean)
          return {
            success: true as const,
            orderId: replayed[0],
            orderIds: replayed,
            orders: await loadCheckoutOrders(replayed),
            /*
             * Une première tentative peut avoir échoué après la création de la
             * commande (guichet SasPay non ouvert). Sans reprise ici, l'acheteur
             * rejouait la même clé d'idempotence et retrouvait indéfiniment un
             * paiement mort, sans aucune URL de guichet. On rouvre donc la
             * session d'un paiement SasPay resté sans adresse.
             */
            payments: await (async () => {
              const payments = await loadCheckoutPayments(replayed)
              const needsGateway = payments.filter(
                (payment) =>
                  payment.provider === 'saspay' &&
                  !payment.checkoutUrl &&
                  String(payment.status || '').toUpperCase() !== 'PAID',
              )
              if (needsGateway.length === 0) return payments
              for (const payment of needsGateway) {
                await initializeStorePayment({
                  paymentId: payment.id,
                  orderId: payment.orderId,
                  storeId: payment.storeId,
                  provider: 'saspay',
                  amount: payment.amount,
                  customer: {
                    name: String(customer.name || ''),
                    email: String(customer.email || '').trim(),
                    phone: String(customer.phone || '').replace(/\D/g, ''),
                  },
                }).catch(() => undefined)
              }
              return loadCheckoutPayments(replayed)
            })(),
            // Même forme que la réponse nominale : le rejeu d'une clé
            // d'idempotence doit permettre au mobile d'enregistrer le jeton
            // push de l'invité, comme la première réponse.
            customer: {
              name: String(customer.name || ''),
              email: String(customer.email || '').trim() || null,
              phone: String(customer.phone || '').replace(/\D/g, '') || null,
            },
            error: undefined,
          }
        }
        return {
          success: false as const,
          error: 'Cette commande est déjà en cours de traitement. Merci de ne pas confirmer deux fois.',
        }
      }
      ownsKey = true
    }

    /*
     * Parrainage : un code présent dans le navigateur est enregistré AVANT le
     * calcul. La remise de bienvenue du filleul peut alors s'appliquer, tandis
     * que la récompense du parrain n'arrive qu'une fois la commande payée.
     */
    const referralCode = (await cookies().catch(() => null))?.get('pm_ref')?.value || ''
    const referralPhone = String(validatedCustomer?.phone || '').replace(/\D/g, '')
    if (referralCode && referralPhone) {
      await Promise.all(
        Object.keys(validatedOrder).map((storeId) =>
          registerReferral({
            storeId,
            code: referralCode,
            phone: referralPhone,
            userId: user?.id || null,
            email: validatedCustomer?.email || user?.email || null,
          }).catch(() => ({ ok: false as const })),
        ),
      )
    }

    const {
      storeCheckouts,
      customerName,
      phone,
      buyerEmail,
      buyerPhone,
      address,
      deliveryAddress: deliveryAddressPayload,
    } = await buildMarketplaceCheckout(validatedOrder, validatedCustomer, user)

    // ---------------------------------------------------------------------
    // Flux « paiement avant commande » : chaque boutique réglée en ligne est
    // vérifiée auprès du fournisseur AVANT la moindre écriture. Si une seule
    // vérification échoue, AUCUNE commande n'est créée.
    // ---------------------------------------------------------------------
    const prepaidAmounts = new Map<string, { reference: string }>()
    /*
     * Une commande offerte ne passe par aucun guichet : l'inclure ici ferait
     * réclamer une preuve de paiement pour un montant nul, et la commande
     * serait refusée.
     */
    /*
     * SasPay est un guichet hébergé : la session naît APRÈS la commande, le
     * client est redirigé puis revient. Il ne peut donc pas exister de preuve
     * de paiement avant l'écriture, contrairement aux widgets Kkiapay /
     * FedaPay / FeexPay. L'inclure ici ferait réclamer une preuve
     * impossible et bloquerait tout panier contenant une boutique SasPay.
     */
    const onlineCheckouts = storeCheckouts.filter(
      (sc) =>
        requiresPrepaidProof(sc.paymentProvider) &&
        isOnlineStorePayment(sc.paymentProvider) &&
        roundMoney(sc.total) > 0,
    )
    if (Array.isArray(prepaidProofs) && prepaidProofs.length > 0) {
      const proofs = new Map<string, { provider: StorePaymentProvider; reference: string }>()
      for (const raw of prepaidProofs.slice(0, MAX_STORES)) {
        const storeId = String(raw?.storeId || '').trim()
        const provider = normalizeStorePaymentProvider(raw?.provider)
        const reference = toText(raw?.reference, 200)
        if (storeId && provider && reference) proofs.set(storeId, { provider, reference })
      }
      for (const sc of onlineCheckouts) {
        const proof = proofs.get(sc.storeId)
        if (!proof) {
          throw new CheckoutValidationError(
            `Paiement manquant pour « ${sc.storeName} » : la commande n’a pas été créée.`,
          )
        }
        if (proof.provider !== sc.paymentProvider) {
          throw new CheckoutValidationError(
            `Moyen de paiement incohérent pour « ${sc.storeName} ».`,
          )
        }
        const verification = await verifyPrepaidStorePayment({
          storeId: sc.storeId,
          provider: proof.provider,
          amount: Math.round(sc.total),
          reference: proof.reference,
          partnerId: key,
        })
        if (!verification.ok) {
          console.error(
            `[checkout] paiement pré-encaissé non vérifié (boutique ${sc.storeId}, réf ${proof.reference}) : ${verification.error}`,
          )
          throw new CheckoutValidationError(
            `${verification.error} Si votre montant a été débité, contactez le support avec la référence ${proof.reference}.`,
          )
        }
        prepaidAmounts.set(sc.storeId, { reference: proof.reference })
      }
      // Les preuves étrangères aux boutiques réglées sont ignorées.
    } else if (onlineCheckouts.length > 0 && !prepaidProofs) {
      // Compatibilité mobile : sans preuves, la commande est créée puis le
      // guichet fournisseur est ouvert (flux historique). Le web envoie
      // toujours les preuves lorsque la sélection contient un moyen en ligne.
    }


    // ---------------------------------------------------------------------
    // Écriture atomique : toutes les boutiques, lignes, stocks et compteurs
    // sont envoyés dans une seule transaction Neon. Un stock insuffisant ou un
    // prix modifié entre la lecture et l'écriture fait échouer l'ensemble.
    // ---------------------------------------------------------------------
    const batch: BatchItem<'pg'>[] = []
    const variantOps = new Map<
      string,
      {
        productId: string
        storeId: string
        variantId: string
        quantity: number
        expectedPrice: number
        expectedStock: number
        optionValues: Record<string, string>
        wholesaleApplied: boolean
        wholesaleTiers: WholesaleTier[]
        wholesalePrice: number | null
        wholesaleMinQty: number | null
      }
    >()
    const simpleOps = new Map<
      string,
      {
        productId: string
        storeId: string
        quantity: number
        expectedPrice: number
        expectedStock: number
        options: ProductOption[]
        wholesaleApplied: boolean
        wholesaleTiers: WholesaleTier[]
        wholesalePrice: number | null
        wholesaleMinQty: number | null
      }
    >()

    for (const sc of storeCheckouts) {
      for (const line of sc.items) {
        // Un fichier n'a pas de stock : ni décrément, ni garde-fou de stock.
        if (line.businessType === 'digital') continue
        if (line.variantId) {
          const opKey = `${sc.storeId}:${line.productId}:${line.variantId}`
          const current = variantOps.get(opKey)
          if (current) {
            current.quantity += line.quantity
            current.wholesaleApplied = current.wholesaleApplied || line.wholesaleApplied
          } else {
            variantOps.set(opKey, {
              productId: line.productId,
              storeId: sc.storeId,
              variantId: line.variantId,
              quantity: line.quantity,
              expectedPrice: line.expectedPrice,
              expectedStock: line.expectedStock,
              optionValues: line.variantOptionValues,
              wholesaleApplied: line.wholesaleApplied,
              wholesaleTiers: line.wholesaleTiers,
              wholesalePrice: line.wholesalePrice,
              wholesaleMinQty: line.wholesaleMinQty,
            })
          }
        } else {
          const opKey = `${sc.storeId}:${line.productId}`
          const current = simpleOps.get(opKey)
          if (current) {
            current.quantity += line.quantity
            current.wholesaleApplied = current.wholesaleApplied || line.wholesaleApplied
          } else {
            simpleOps.set(opKey, {
              productId: line.productId,
              storeId: sc.storeId,
              quantity: line.quantity,
              expectedPrice: line.expectedPrice,
              expectedStock: line.expectedStock,
              options: line.productOptions,
              wholesaleApplied: line.wholesaleApplied,
              wholesaleTiers: line.wholesaleTiers,
              wholesalePrice: line.wholesalePrice,
              wholesaleMinQty: line.wholesaleMinQty,
            })
          }
        }
      }
    }

    const variantProductKeys = new Set<string>()
    for (const sc of storeCheckouts) {
      if (!phone) break
      const customerId = randomUUID()
      batch.push(
        db.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext(${`checkout:${sc.storeId}:${phone}`}))`,
        ),
        db.execute(
          sql`INSERT INTO customers (id, store_id, name, phone, email, address)
              SELECT ${customerId}::uuid, ${sc.storeId}::uuid, ${customerName}, ${phone}, ${buyerEmail}, ${address}
              WHERE NOT EXISTS (
                SELECT 1 FROM customers
                WHERE store_id = ${sc.storeId}::uuid AND phone = ${phone}
              )`,
        ),
      )
    }

    for (const op of simpleOps.values()) {
      batch.push(
        db.execute(
          sql`UPDATE products
              SET stock = GREATEST(stock - ${op.quantity}, 0)
              WHERE id = ${op.productId}
                AND store_id = ${op.storeId}
                AND stock >= ${op.quantity}`,
        ),
      )
    }

    for (const op of variantOps.values()) {
      variantProductKeys.add(`${op.storeId}:${op.productId}`)
      batch.push(
        db.execute(
          sql`UPDATE products
              SET variants = COALESCE((
                SELECT jsonb_agg(
                  CASE
                    WHEN v->>'id' = ${op.variantId}
                    THEN jsonb_set(
                      v,
                      '{stock}',
                      to_jsonb(GREATEST(COALESCE((v->>'stock')::int, 0) - ${op.quantity}, 0)),
                      true
                    )
                    ELSE v
                  END
                )
                FROM jsonb_array_elements(
                  CASE
                    WHEN jsonb_typeof(products.variants) = 'array' THEN products.variants
                    ELSE '[]'::jsonb
                  END
                ) AS v
              ), '[]'::jsonb)
              WHERE id = ${op.productId} AND store_id = ${op.storeId}`,
        ),
      )
    }

    // Le stock global d'un produit à variantes est recalculé à partir de la
    // matrice : il ne peut plus dériver après une vente ou une annulation.
    for (const key of variantProductKeys) {
      const [storeId, productId] = key.split(':')
      batch.push(
        db.execute(
          sql`UPDATE products
              SET stock = (
                SELECT COALESCE(SUM(GREATEST(COALESCE((v->>'stock')::int, 0), 0)), 0)
                FROM jsonb_array_elements(
                  CASE
                    WHEN jsonb_typeof(products.variants) = 'array' THEN products.variants
                    ELSE '[]'::jsonb
                  END
                ) AS v
              )
              WHERE id = ${productId} AND store_id = ${storeId}`,
        ),
      )
    }

    // Garde-fous post-décrément : si le stock ou le prix a changé entre la
    // lecture et la transaction, la division par zéro annule TOUTE la
    // transaction (Neon HTTP batch = une seule transaction).
    const wholesaleGuard = (
      applied: boolean,
      tiers: WholesaleTier[],
      price: number | null,
      minQty: number | null,
    ) => {
      if (!applied) return sql``
      return sql`AND COALESCE(p.wholesale_tiers, '[]'::jsonb) = ${JSON.stringify(tiers)}::jsonb
        AND p.wholesale_price IS NOT DISTINCT FROM ${price}
        AND p.wholesale_min_qty IS NOT DISTINCT FROM ${minQty}`
    }

    for (const op of simpleOps.values()) {
      batch.push(
        db.execute(
          sql`SELECT 1 / CASE WHEN EXISTS (
              SELECT 1 FROM products p
              WHERE p.id = ${op.productId}
                AND p.store_id = ${op.storeId}
                AND p.is_online = true
                AND p.price = ${op.expectedPrice}
                AND p.stock = ${op.expectedStock - op.quantity}
                AND COALESCE(p.options, '[]'::jsonb) = ${JSON.stringify(op.options)}::jsonb
                ${wholesaleGuard(op.wholesaleApplied, op.wholesaleTiers, op.wholesalePrice, op.wholesaleMinQty)}
            ) THEN 1 ELSE 0 END`,
        ),
      )
    }

    for (const op of variantOps.values()) {
      batch.push(
        db.execute(
          sql`SELECT 1 / CASE WHEN EXISTS (
              SELECT 1 FROM products p
              CROSS JOIN LATERAL jsonb_array_elements(
                CASE
                  WHEN jsonb_typeof(p.variants) = 'array' THEN p.variants
                  ELSE '[]'::jsonb
                END
              ) v
              WHERE p.id = ${op.productId}
                AND p.store_id = ${op.storeId}
                AND p.is_online = true
                AND v->>'id' = ${op.variantId}
                AND COALESCE((v->>'enabled')::boolean, true) = true
                AND (v->>'price')::numeric = ${op.expectedPrice}
                AND COALESCE((v->>'stock')::int, 0) = ${op.expectedStock - op.quantity}
                AND COALESCE(v->'optionValues', '{}'::jsonb) = ${JSON.stringify(op.optionValues)}::jsonb
                ${wholesaleGuard(op.wholesaleApplied, op.wholesaleTiers, op.wholesalePrice, op.wholesaleMinQty)}
            ) THEN 1 ELSE 0 END`,
        ),
      )
    }

    /*
     * Expiration des liens de téléchargement, lue une fois pour toutes les
     * boutiques concernées (réglage `stores.settings.digitalLinkExpiryDays`,
     * absent = sans expiration).
     */
    const digitalStores = storeCheckouts
      .filter((sc) => sc.items.some((line) => line.businessType === 'digital' && line.productId))
      .map((sc) => sc.storeId)
    const expiryByStore = digitalStores.length > 0
      ? await digitalExpiryByStore(digitalStores).catch(() => ({} as Record<string, Date | null>))
      : {}

    for (const sc of storeCheckouts) {
      /*
       * Un total nul est une commande offerte : elle est réglée d'emblée, sans
       * fournisseur. C'est ce qui ouvre le téléchargement du fichier, la route
       * de livraison exigeant une commande payée.
       */
      const isFreeOrder = roundMoney(sc.total) <= 0
      const isPrepaid = isFreeOrder || prepaidAmounts.has(sc.storeId)
      const customerIdSql = phone
        ? sql`(SELECT id FROM customers WHERE store_id = ${sc.storeId} AND phone = ${phone} ORDER BY created_at ASC LIMIT 1)`
        : null

      batch.push(
        db.execute(
          sql`INSERT INTO orders (
                id, store_id, customer_id, buyer_user_id, buyer_email, buyer_phone,
                total, subtotal, discount_amount, promo_code, payment_method,
                payment_status, payment_provider,
                status, type, date, buyer_ip_hash,
                fulfillment, delivery_zone_id, delivery_fee, delivery_address,
                delivery_eta_min, delivery_eta_max, delivery_status, tracking_token
              ) VALUES (
                ${sc.orderId}::uuid, ${sc.storeId}::uuid, ${customerIdSql}, ${user?.id || null}::uuid, ${buyerEmail}, ${buyerPhone},
                ${sc.total}, ${sc.subtotal}, ${sc.discount}, ${sc.promoCode}, ${orderPaymentMethodLabel(sc.paymentProvider)},
                ${isPrepaid ? 'PAID' : 'PENDING'}, ${sc.paymentProvider},
                'PENDING', 'ONLINE', ${new Date()}, ${buyerIpHash},
                ${sc.fulfillment}, ${sc.deliveryZoneId}::uuid,
                ${roundMoney(sc.shipping)},
                ${sc.fulfillment === 'SELLER_DELIVERY' ? JSON.stringify(deliveryAddressPayload) : null}::jsonb,
                ${sc.deliveryEtaMin}, ${sc.deliveryEtaMax}, 'PENDING',
                ${createTrackingToken()}
              )`,
        ),
      )

      batch.push(
        db.insert(orderPayments).values({
          id: sc.paymentId,
          orderId: sc.orderId,
          storeId: sc.storeId,
          provider: sc.paymentProvider,
          amount: String(roundMoney(sc.total)),
          currency: 'XOF',
          status: isPrepaid ? 'PAID' : 'PENDING',
          reference: isPrepaid ? (prepaidAmounts.get(sc.storeId)?.reference ?? null) : null,
          paidAt: isPrepaid ? new Date() : null,
          token: sc.paymentToken,
          updatedAt: new Date(),
        }),
      )

      if (sc.items.length > 0) {
        batch.push(
          db.insert(orderItems).values(
            sc.items.map((line) => ({
              orderId: sc.orderId,
              productId: line.productId,
              quantity: line.quantity,
              unitPrice: String(roundMoney(line.unitPrice)),
              total: String(roundMoney(line.unitPrice * line.quantity)),
              variantId: line.variantId,
              variantLabel: line.variantLabel,
              variantSku: line.variantSku,
              variantOptionValues: line.variantOptionValues,
              productName: line.productName,
              productUnit: line.productUnit,
              productImage: line.productImage,
            })),
          ),
        )
      }

      // Un fichier acheté ouvre un droit de téléchargement : le jeton est créé
      // avec la commande, mais l'accès reste soumis au paiement (voir
      // `/api/digital/[token]`). Aucune ligne « produit supprimé » n'ouvre de
      // droit : `productId` est obligatoire ici.
      const digitalLines = sc.items.filter(
        (line) => line.businessType === 'digital' && line.productId,
      )
      if (digitalLines.length > 0) {
        if (visitorId) {
          batch.push(
            db
              .insert(digitalBuyerDevices)
              .values({ visitorId, orderId: sc.orderId })
              .onConflictDoNothing(),
          )
        }
        /*
         * Un droit par ligne, avec son type et le choix de l'acheteur
         * (`context`). L'identifiant est généré ici pour pouvoir rattacher
         * immédiatement un rendez-vous au droit, sans relire la base.
         */
        const entitlementRows = digitalLines.map((line) => ({
          id: randomUUID(),
          token: createDownloadToken(),
          orderId: sc.orderId,
          productId: line.productId,
          storeId: sc.storeId,
          /*
           * L'expiration est une règle de **lien de téléchargement** : elle ne
           * vaut que pour les natures qui livrent un fichier figé. Appliquée à
           * un accès, elle tuait au bout de 30 jours un accès vendu comme
           * permanent ; un accès daté a sa propre fin (`access_until`), une
           * licence sa clé, un rendez-vous son créneau.
           */
          expiresAt:
            line.digitalKind === 'file' || line.digitalKind === 'preorder'
              ? expiryByStore[sc.storeId] || null
              : null,
          kind: line.digitalKind,
          /*
           * Deux natures naissent « pending », et pour deux raisons distinctes :
           * une précommande jusqu'à sa sortie, une licence jusqu'à ce qu'une
           * clé lui soit attribuée. Annoncer « actif » un droit sans clé
           * ferait lire « votre licence » à un acheteur qui n'en a pas encore.
           */
          status:
            line.digitalKind === 'preorder' || line.digitalKind === 'license'
              ? 'pending'
              : 'active',
          context: line.digitalContext as Record<string, unknown>,
        }))

        batch.push(
          db.insert(digitalEntitlements).values(entitlementRows).onConflictDoNothing(),
        )

        const bookingRows = digitalLines
          .filter(
            (line) =>
              (line.digitalKind === 'booking' ||
                (line.digitalKind === 'access' && !!line.digitalContext.slotAt)) &&
              !!line.digitalContext.slotAt,
          )
          .map((line) => {
            const entitlement = entitlementRows.find((row) => row.productId === line.productId)
            const startsAt = new Date(String(line.digitalContext.slotAt))
            const endsAt = line.digitalContext.slotEnd
              ? new Date(String(line.digitalContext.slotEnd))
              : new Date(startsAt.getTime() + 30 * 60_000)
            return {
              productId: line.productId,
              storeId: sc.storeId,
              orderId: sc.orderId,
              entitlementId: entitlement?.id || null,
              startsAt,
              endsAt,
              seats: 1,
              buyerName: customerName,
              buyerPhone: buyerPhone,
              buyerEmail: buyerEmail,
              /* Le lien de visio est recopié sur la réservation : un
                 rendez-vous payé se rejoint même si le produit change. */
              joinUrl: String(line.digitalContext.joinUrl || '') || null,
              /* « held » : la place est bloquée, pas encore confirmée. */
              status: 'held',
            }
          })

        if (bookingRows.length > 0) {
          batch.push(db.insert(digitalBookings).values(bookingRows))
        }
      }

      if (phone) {
        batch.push(
          db.execute(
            /*
             * Le chiffre d'affaires du client, c'est la marchandise : les
             * frais de livraison vont au vendeur mais ne sont pas du panier,
             * et gonfler `total_spent` fausserait les paliers de fidélité.
             */
            sql`UPDATE customers
                SET total_spent = COALESCE(total_spent, 0) + ${roundMoney(sc.subtotal - sc.discount)},
                    orders_count = COALESCE(orders_count, 0) + 1
                WHERE store_id = ${sc.storeId} AND phone = ${phone}`,
          ),
        )
      }

      const salesByProduct = new Map<string, number>()
      for (const line of sc.items) {
        salesByProduct.set(
          line.productId,
          (salesByProduct.get(line.productId) || 0) + line.quantity,
        )
      }
      for (const [productId, quantity] of salesByProduct) {
        batch.push(
          db
            .insert(productStats)
            .values({ storeId: sc.storeId, productId, totalSales: quantity })
            .onConflictDoUpdate({
              target: productStats.productId,
              set: { totalSales: sql`COALESCE(${productStats.totalSales}, 0) + ${quantity}` },
            }),
        )
      }
    }

    const createdOrderIds = storeCheckouts.map((sc) => sc.orderId)
    if (key) {
      batch.push(
        db
          .update(checkoutIdempotency)
          .set({ orderIds: createdOrderIds })
          .where(eq(checkoutIdempotency.key, key)),
      )
    }

    if (batch.length === 0) reject('Aucune commande n’a pu être enregistrée.')

    await db.batch(batch as [BatchItem<'pg'>, ...BatchItem<'pg'>[]])
    completed = true
    // Chaque boutique impactée : purge le bundle produits rendu en cache
    // (le stock vient d'être décrémenté atomiquement ci-dessus).
    for (const sc of storeCheckouts) {
      refreshTag(`products:${sc.storeId}`)
      refreshTag(`customers:${sc.storeId}`)
    }

    /*
     * Fichiers déjà réglés (offerts, ou payés avant la commande) : le lien est
     * ouvert immédiatement, mais aucun `markStorePaymentPaid` ne passera. Sans
     * cet envoi, l'acheteur n'aurait que l'e-mail de confirmation — et pour un
     * fichier offert, aucun e-mail ne serait jamais parti.
     */
    for (const sc of storeCheckouts) {
      const free = roundMoney(sc.total) <= 0
      if (!free && !prepaidAmounts.has(sc.storeId)) continue
      if (!sc.items.some((line) => line.businessType === 'digital' && line.productId)) continue
      await fulfilDigitalOrder(sc.orderId).catch((error) => {
        console.error('[checkout] livraison numérique impossible', error)
      })
      await sendDigitalAccessEmail(sc.orderId).catch((error) => {
        console.error('[checkout] envoi des fichiers impossible', error)
      })
    }

    /*
     * Marketing : une commande déjà réglée (offerte ou prépayée) déclenche
     * immédiatement ses conséquences — parrainage qualifié, lien de partage
     * crédité, offre et stock flash consommés. Les paiements ultérieurs
     * passent par `afterOrderPaidByOrderId` dans les webhooks.
     */
    for (const sc of storeCheckouts) {
      const paidNow = roundMoney(sc.total) <= 0 || prepaidAmounts.has(sc.storeId)
      if (!paidNow) continue
      await afterOrderPaid({
        storeId: sc.storeId,
        orderId: sc.orderId,
        phone: buyerPhone,
        userId: user?.id || null,
        total: sc.total,
        linkCode: sc.shareCode,
        promoCode: sc.promoCode,
        items: sc.items.map((line) => ({ productId: line.productId, quantity: line.quantity })),
      })
      for (const [system, amount] of Object.entries(sc.marketingBreakdown)) {
        if (amount <= 0) continue
        await recordMarketingEvent({
          storeId: sc.storeId,
          system: system as 'flash' | 'tiers' | 'bundle' | 'offer' | 'referral' | 'subscription',
          kind: 'order',
          amount,
          orderId: sc.orderId,
          channel: sc.shareCode,
        })
      }
    }

    // --- Ouverture des guichets fournisseurs (après le commit) -----------
    // Kkiapay/FedaPay s'ouvrent dans le navigateur avec leur clé publique ;
    // SasPay exige la création d'une session hébergée côté serveur.
    const paymentErrors = new Map<string, string>()
    for (const sc of storeCheckouts) {
      if (!isOnlineStorePayment(sc.paymentProvider)) continue
      if (prepaidAmounts.has(sc.storeId)) continue // déjà payé avant la commande
      if (roundMoney(sc.total) <= 0) continue // rien à encaisser
      const init = await initializeStorePayment({
        paymentId: sc.paymentId,
        orderId: sc.orderId,
        storeId: sc.storeId,
        provider: sc.paymentProvider,
        amount: sc.total,
        customer: { name: customerName, email: buyerEmail, phone: buyerPhone },
      })
      if (!init.ok && init.error) paymentErrors.set(sc.paymentId, init.error)
    }

    // --- Notifications (best-effort, après le commit) ---------------------
    for (const sc of storeCheckouts) {
      try {
        const storeInfo = await getStorePhone(sc.storeId)
        /*
         * Le type de boutique décide du mail de travail du vendeur : on
         * prépare un colis (shopping), on lance un plat en cuisine (food), ou
         * il n'y a rien à préparer du tout (digital, le fichier se débloque au
         * paiement). Avant, tout le monde recevait « Commande à préparer »…
         * qui n'était en fait jamais émis, et le vendeur recevait deux mails
         * pour la même commande.
         */
        const vertical = await resolveVertical({ storeSlug: storeInfo?.slug || '' })
        const sellerEvent = vertical === 'digital' ? 'NOUVELLE_COMMANDE' : 'COMMANDE_A_PREPARER'
        const shortId = sc.orderId.slice(0, 8).toUpperCase()
        const totalStr = new Intl.NumberFormat('fr-FR').format(sc.total || 0)
        const emailProducts = await orderEmailProducts(sc.orderId)
        // Une commande offerte n'a pas de moyen de paiement à annoncer.
        const paymentLabel =
          roundMoney(sc.total) <= 0
            ? 'Gratuit'
            : STORE_PAYMENT_LABELS[sc.paymentProvider]

        if (storeInfo) {
          await notify({
            userId: storeInfo.ownerId,
            phone: storeInfo.phone,
            email: storeInfo.email || '',
            eventType: sellerEvent,
            title: vertical === 'digital' ? 'Nouvelle commande' : 'Commande à préparer',
            body: `Nouvelle commande ${shortId}\nClient : ${customerName}\nTotal : ${totalStr} FCFA\nPaiement : ${paymentLabel}`,
            templateParams: [shortId, customerName, totalStr],
            emailData: {
              order: shortId,
              orderId: sc.orderId,
              buyer: customerName,
              phone: phone || undefined,
              total: totalStr,
              payment: orderPaymentMethodLabel(sc.paymentProvider),
              paymentLabel,
              items: emailProducts.length || undefined,
              store: storeInfo?.name || '',
              storeSlug: storeInfo?.slug || '',
              vertical,
              products: emailProducts,
            },
          })
          if (sc.customerCreated) {
            await notify({
              userId: storeInfo.ownerId,
              phone: storeInfo.phone,
              email: storeInfo.email || '',
              eventType: 'NOUVEAU_CLIENT',
              title: 'Nouveau client',
              body: `Nouveau client enregistré : ${customerName} (${phone})`,
              templateParams: [customerName, phone],
              emailData: {
                buyer: customerName,
                phone,
                store: storeInfo?.name || '',
                storeSlug: storeInfo?.slug || '',
              },
            })
          }
        }

        if (phone || buyerEmail || user?.id) {
          await notify({
            userId: user?.id || null,
            phone,
            email: buyerEmail || '',
            eventType: 'CONFIRMATION_COMMANDE',
            title: 'Commande confirmée',
            body: `Votre commande ${shortId} chez ${sc.storeName} est confirmée. Total : ${totalStr} FCFA.`,
            templateParams: [shortId, sc.storeName, totalStr],
            emailData: {
              order: shortId,
              orderId: sc.orderId,
              store: sc.storeName,
              storeSlug: storeInfo?.slug || '',
              vertical,
              total: totalStr,
              payment: orderPaymentMethodLabel(sc.paymentProvider),
              paymentLabel,
              items: emailProducts.length || undefined,
              products: emailProducts,
              // Commande de fichiers non réglée : le lien du mail ne s'ouvrira
              // qu'au paiement, et un second e-mail partira à ce moment-là.
              accessPending:
                roundMoney(sc.total) > 0 &&
                !prepaidAmounts.has(sc.storeId) &&
                sc.items.some((line) => line.businessType === 'digital' && !!line.productId)
                  ? '1'
                  : undefined,
            },
          })
        }

        const requestedProductIds = Array.from(
          new Set(sc.items.map((line) => line.productId)),
        )
        // Seuil par défaut de la boutique (12 unités historiques = 10),
        // surchargeable par produit ; les variantes suivent le seuil du produit.
        const [storeSettingsRow] = await db
          .select({ settings: stores.settings, businessType: stores.businessType })
          .from(stores)
          .where(eq(stores.id, sc.storeId))
          .limit(1)
        const stockVertical = normalizeVertical(storeSettingsRow?.businessType)
        /*
         * Un produit numérique ne s'épuise pas : « rupture de stock » sur un
         * fichier n'a aucun sens, et inquiétait le vendeur pour rien.
         */
        if (requestedProductIds.length > 0 && stockVertical !== 'digital') {
          const rawStoreThreshold = Number(
            (storeSettingsRow?.settings as { lowStockThreshold?: unknown } | null)?.lowStockThreshold,
          )
          const storeThreshold =
            Number.isFinite(rawStoreThreshold) && rawStoreThreshold >= 0
              ? Math.floor(rawStoreThreshold)
              : 10

          const lowProducts = await db
            .select({
              id: products.id,
              name: products.name,
              stock: products.stock,
              lowStockThreshold: products.lowStockThreshold,
              options: products.options,
              variants: products.variants,
              // Un fichier peut cohabiter avec des articles physiques dans une
              // boutique « shopping » : le stock ne le concerne pas non plus.
              businessType: products.businessType,
            })
            .from(products)
            .where(inArray(products.id, requestedProductIds))

          for (const p of lowProducts) {
            if (normalizeVertical(p.businessType) === 'digital') continue
            const threshold =
              typeof p.lowStockThreshold === 'number' && p.lowStockThreshold >= 0
                ? p.lowStockThreshold
                : storeThreshold
            const rawVariants = Array.isArray(p.variants)
              ? (p.variants as Array<{ name?: string; stock?: number; enabled?: boolean }>)
              : []
            const activeVariants = rawVariants.filter((v) => v.enabled !== false)
            const productSlug = generateProductSlug({ id: p.id, name: p.name })

            if (activeVariants.length > 0) {
              const lowVariants = activeVariants
                .map((v) => ({
                  name: String(v.name || 'Variante'),
                  stock: Math.max(0, Number(v.stock) || 0),
                }))
                .filter((v) => v.stock <= threshold)
              if (lowVariants.length === 0 || !storeInfo) continue

              const ruptures = lowVariants.filter((v) => v.stock === 0)
              const isRupture = ruptures.length > 0
              await notify({
                userId: storeInfo.ownerId,
                phone: storeInfo.phone,
                email: storeInfo.email || '',
                eventType: isRupture ? 'RUPTURE_STOCK' : 'ALERTE_STOCK_BAS',
                title: isRupture ? 'Rupture de stock' : 'Stock bas',
                body: isRupture
                  ? `Rupture de stock : « ${p.name} » — ${ruptures
                      .map((v) => `${v.name} (0)`)
                      .join(', ')}.`
                  : `Stock bas : « ${p.name} » — ${lowVariants
                      .map((v) => `${v.name} (${v.stock})`)
                      .join(', ')}.`,
                templateParams: [p.name, lowVariants.map((v) => v.name).join(', ')],
                emailData: {
                  product: p.name,
                  productSlug,
                  stock: lowVariants[0]?.stock,
                  vertical: 'shopping',
                },
              })
            } else {
              const stock = Math.max(0, Number(p.stock) || 0)
              if (stock > threshold || !storeInfo) continue
              await notify({
                userId: storeInfo.ownerId,
                phone: storeInfo.phone,
                email: storeInfo.email || '',
                eventType: stock === 0 ? 'RUPTURE_STOCK' : 'ALERTE_STOCK_BAS',
                title: stock === 0 ? 'Rupture de stock' : 'Stock bas',
                body:
                  stock === 0
                    ? `Rupture de stock : « ${p.name} » n’est plus disponible.`
                    : `Stock bas : « ${p.name} » — plus que ${stock} en stock.`,
                templateParams: [p.name, String(stock)],
                emailData: {
                  product: p.name,
                  productSlug,
                  stock,
                  vertical: stockVertical === 'food' ? 'food' : 'shopping',
                },
              })
            }
          }
        }
      } catch (error) {
        console.error('[checkout] notification error:', error)
      }
    }

    return {
      success: true as const,
      orderId: createdOrderIds[0],
      orderIds: createdOrderIds,
      orders: await loadCheckoutOrders(createdOrderIds),
      payments: await (async () => {
        const payments = await loadCheckoutPayments(createdOrderIds)
        for (const payment of payments) {
          const initError = paymentErrors.get(payment.id)
          if (initError) {
            payment.status = 'FAILED'
            payment.error = initError
          }
        }
        return payments
      })(),
      // Coordonnées réellement associées à la commande. Le mobile s'en sert
      // pour lier le jeton push de l'invité : sans ce champ, il lisait
      // `response.customer` (inexistant) et n'enregistrait jamais le jeton,
      // privant l'acheteur de tout suivi de commande.
      customer: { name: customerName, email: buyerEmail, phone: buyerPhone },
      /*
       * Fichiers achetés : le jeton de téléchargement est renvoyé pour que
       * l'écran de confirmation propose le lien tout de suite — mais
       * UNIQUEMENT pour une commande déjà encaissée. Avec un guichet hébergé
       * (SasPay), la commande naît PENDING : renvoyer son jeton faisait
       * afficher « Paiement confirmé » et un bouton de téléchargement alors
       * que rien n'avait été débité.
       */
      downloads: await (async () => {
        try {
          const paidOrders = await db
            .select({ id: orders.id })
            .from(orders)
            .where(
              and(
                inArray(orders.id, createdOrderIds),
                eq(orders.paymentStatus, 'PAID'),
              ),
            )
          const paidOrderIds = paidOrders.map((row) => row.id)
          if (paidOrderIds.length === 0) return []
          const rows = await db
            .select({
              token: digitalEntitlements.token,
              orderId: digitalEntitlements.orderId,
              storeId: digitalEntitlements.storeId,
              fileName: products.digitalFileName,
              productName: products.name,
            })
            .from(digitalEntitlements)
            .leftJoin(products, eq(products.id, digitalEntitlements.productId))
            .where(inArray(digitalEntitlements.orderId, paidOrderIds))
          return rows.map((row) => ({
            token: row.token,
            orderId: row.orderId,
            storeId: row.storeId,
            fileName: row.fileName || null,
            productName: row.productName || 'Fichier',
          }))
        } catch (error) {
          console.error('[checkout] téléchargements indisponibles:', error)
          return []
        }
      })(),
      error: undefined,
    }
  } catch (error) {
    console.error('Error persisting marketplace order:', error)
    const isConflict =
      String(error).includes('division by zero') ||
      String(error).includes('division_by_zero') ||
      String(error).includes('22012')
    return {
      success: false as const,
      error: isConflict
        ? 'Le stock ou le prix d’un article a changé pendant la validation. Actualisez votre panier et réessayez.'
        : error instanceof CheckoutValidationError
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Erreur lors de la validation de la commande',
    }
  } finally {
    if (ownsKey && !completed && key) {
      await db
        .delete(checkoutIdempotency)
        .where(eq(checkoutIdempotency.key, key))
        .catch(() => undefined)
    }
  }
}
/** Une ligne de devis par boutique — strictement ce que le tunnel affiche. */
export type CartTotalsQuote = {
  storeId: string
  storeName: string
  subtotal: number
  discount: number
  shipping: number
  total: number
  fulfillment: FulfillmentMode
  deliveryEtaMin: number | null
  deliveryEtaMax: number | null
  /** Remise marketing (hors coupon), son libellé et le palier à viser. */
  marketingDiscount: number
  marketingLabels: string[]
  tierNext: { min: number; pct: number } | null
  tierMissing: number
  freeDeliveryFrom: number
}

/**
 * Devis d'affichage du panier : « voilà ce que vous allez payer ».
 *
 * Même calcul que `submitCheckoutAction` (il appelle la même fonction), donc
 * l'écran et la commande enregistrée ne peuvent pas diverger. Aucune écriture,
 * aucun guichet : appelable à chaque changement de ville dans le tunnel.
 */
export async function quoteCartTotalsAction(
  order: Record<string, CheckoutStoreOrder> = {},
  customerData?: CheckoutCustomer,
): Promise<{
  success: boolean
  stores?: CartTotalsQuote[]
  error?: string
}> {
  const parsed = checkoutActionSchema.safeParse({
    order: order ?? {},
    customer: customerData ?? undefined,
  })
  if (!parsed.success) {
    return { success: false, error: 'Données de commande invalides.' }
  }
  const validatedOrder = parsed.data.order as Record<string, CheckoutStoreOrder>
  const validatedCustomer = parsed.data.customer as CheckoutCustomer | undefined

  const ip = await getClientIp()
  // Le tunnel recalcule à chaque frappe (différée de 350 ms) : le quota doit
  // laisser passer une saisie d'adresse normale sans jamais ouvrir la porte à
  // un balayage de villes.
  const limit = rateLimit(`checkout-totals:${ip}`, 300, 60_000)
  if (!limit.ok) {
    return { success: false, error: rateLimitMessage(limit.retryAfterSeconds) }
  }

  try {
    const { user } = await getCurrentSession()
    const { storeCheckouts } = await buildMarketplaceCheckout(
      validatedOrder,
      validatedCustomer,
      user,
    )
    return {
      success: true,
      stores: storeCheckouts.map((sc) => ({
        storeId: sc.storeId,
        storeName: sc.storeName,
        subtotal: sc.subtotal,
        discount: sc.discount,
        shipping: sc.shipping,
        total: sc.total,
        fulfillment: sc.fulfillment,
        deliveryEtaMin: sc.deliveryEtaMin,
        deliveryEtaMax: sc.deliveryEtaMax,
        marketingDiscount: sc.marketingDiscount,
        marketingLabels: sc.marketingLabels,
        tierNext: sc.tierNext,
        tierMissing: sc.tierMissing,
        freeDeliveryFrom: sc.freeDeliveryFrom,
      })),
    }
  } catch (error) {
    if (error instanceof CheckoutValidationError) {
      return { success: false, error: error.message }
    }
    console.error('[checkout] totals error:', error)
    return { success: false, error: 'Impossible de calculer le total. Merci de réessayer.' }
  }
}

/**
 * Devis lecture seule pour le flux « paiement avant commande ».
 *
 * Calcule les montants canoniques (prix serveur, coupon, livraison) et les
 * clés PUBLIQUES des boutiques réglables en ligne, SANS RIEN ÉCRIRE : ni
 * réservation d'idempotence, ni commande, ni stock. Le client enchaîne ensuite
 * les widgets fournisseurs et appelle `submitCheckoutAction` avec les preuves,
 * qui revérifie tout côté serveur avant la moindre écriture.
 *
 * Aucune clé secrète n'est exposée : la réponse ne contient que les clés
 * publiques et les montants arrondis que le fournisseur doit encaisser.
 */
export async function quoteCheckoutAction(
  order: Record<string, CheckoutStoreOrder> = {},
  customerData?: CheckoutCustomer,
  idempotencyKey?: string,
) {
  const parsed = checkoutActionSchema.safeParse({
    order: order ?? {},
    customer: customerData ?? undefined,
    idempotencyKey: idempotencyKey ?? undefined,
  })
  if (!parsed.success) {
    return { success: false as const, error: 'Données de commande invalides.' }
  }
  const validatedOrder = parsed.data.order as Record<string, CheckoutStoreOrder>
  const validatedCustomer = parsed.data.customer as CheckoutCustomer | undefined

  const ip = await getClientIp()
  const limit = rateLimit(`checkout-quote:${ip}`, 24, 60_000)
  if (!limit.ok) {
    return { success: false as const, error: rateLimitMessage(limit.retryAfterSeconds) }
  }

  const countryGate = await detectClientCountry()
  if (countryGate.detected && countryGate.code && !isCountryAllowed(countryGate.code)) {
    return {
      success: false as const,
      error: `Commande impossible : nous livrons actuellement uniquement au ${getSupportedCountriesLabel()}. Votre connexion indique un autre pays.`,
    }
  }

  const { user } = await getCurrentSession()

  try {
    const { storeCheckouts } = await buildMarketplaceCheckout(validatedOrder, validatedCustomer, user)
    const rawKey = typeof idempotencyKey === 'string' ? idempotencyKey.trim() : ''
    const partnerId = rawKey.slice(0, 128) || null
    const storesQuote: Array<{
      storeId: string
      provider: StorePaymentProvider
      amount: number
      publicKey: string
      /** Identifiant public de la boutique FeexPay (SDK officiel). */
      shopId?: string
      env: 'sandbox' | 'live'
    }> = []
    for (const sc of storeCheckouts) {
      // Uniquement les moyens facturés AVANT la commande, avec widget
      // (Kkiapay, FedaPay, FeexPay). Les autres sont réglés à la remise (COD).
      if (!isOnlineStorePayment(sc.paymentProvider)) continue
      // Commande gratuite : aucun guichet à ouvrir, donc aucune clé requise.
      if (Math.round(sc.total) <= 0) continue
      // initializeStorePayment ne fait AUCUNE écriture : il relit la
      // configuration publique et les identifiants, puis renvoie les
      // identifiants du guichet (ou une erreur si mal configurée / sandbox).
      const init = await initializeStorePayment({
        paymentId: sc.paymentId,
        orderId: sc.orderId,
        storeId: sc.storeId,
        provider: sc.paymentProvider,
        amount: Math.round(sc.total),
        customer: { name: undefined, email: undefined, phone: undefined },
      })
      if (!init.ok || !init.publicKey) {
        return {
          success: false as const,
          error:
            init.error ||
            'Le paiement en ligne de cette boutique est indisponible pour le moment.',
        }
      }
      storesQuote.push({
        storeId: sc.storeId,
        provider: sc.paymentProvider,
        amount: Math.round(sc.total),
        publicKey: init.publicKey,
        shopId: init.shopId,
        env: init.env === 'sandbox' ? 'sandbox' : 'live',
      })
    }
    return { success: true as const, stores: storesQuote, partnerId, error: undefined }
  } catch (error) {
    if (error instanceof CheckoutValidationError) {
      return { success: false as const, error: error.message }
    }
    console.error('[checkout] quote error:', error)
    return {
      success: false as const,
      error: 'Impossible de préparer le paiement. Merci de réessayer.',
    }
  }
}
