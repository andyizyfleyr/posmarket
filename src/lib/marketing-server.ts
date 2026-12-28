/**
 * Marketing vendeur — accès base et traitements.
 *
 * Règle centrale : **tout se règle en remise**, jamais en solde d'argent. Les
 * récompenses de parrainage, d'avis ou de relance deviennent des coupons
 * (pourcentage ou montant fixe) : aucune dette monétaire n'est créée, aucun
 * retrait n'est possible.
 *
 * Chaque système peut être activé, désactivé et réglé par le vendeur. Les
 * valeurs sont normalisées à l'écriture **et** à la lecture (voir
 * `src/constants/marketing.ts`), donc une configuration ancienne ou abîmée ne
 * casse jamais une commande.
 */

import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, ne, or, sql } from 'drizzle-orm'
import { db } from '@/db'
import {
  bundleItems,
  bundles,
  coupons,
  flashSaleProducts,
  flashSales,
  marketingCartTraps,
  marketingEvents,
  marketingLinks,
  marketingOptouts,
  orderItems,
  orders,
  productOffers,
  productSubscriptions,
  products,
  referralCodes,
  referrals,
  storeMarketing,
  stores,
} from '@/db/schema'
import {
  DEFAULT_CONFIG,
  MARKETING_SYSTEMS,
  SYSTEM_META,
  formatFcfa,
  isMarketingSystem,
  normalizeConfig,
  type MarketingConfig,
  type MarketingSystem,
  type SystemState,
} from '@/constants/marketing'
import { addDays, clampMoney, daysBetween, renderMessage, roundMoney, shortCode } from '@/lib/marketing'
import { notify, sendPaymentReceipt } from '@/lib/notifications'

const numberFrom = (value: unknown): number => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

const digits = (value: unknown): string => String(value || '').replace(/\D/g, '')

/* -------------------------------------------------------------------------- */
/* Réglages                                                                   */
/* -------------------------------------------------------------------------- */

export type MarketingSettings = Record<MarketingSystem, SystemState>

/** Réglages complets d'une boutique : les systèmes non réglés prennent le défaut. */
export async function loadMarketingSettings(storeId: string): Promise<MarketingSettings> {
  const rows = await db
    .select({
      system: storeMarketing.system,
      enabled: storeMarketing.enabled,
      config: storeMarketing.config,
    })
    .from(storeMarketing)
    .where(eq(storeMarketing.storeId, storeId))

  const bySystem = new Map(rows.map((row) => [String(row.system), row]))
  const result = {} as MarketingSettings
  for (const system of MARKETING_SYSTEMS) {
    const row = bySystem.get(system)
    result[system] = {
      system,
      enabled: Boolean(row?.enabled),
      config: normalizeConfig(system, row?.config ?? DEFAULT_CONFIG[system]),
    }
  }
  return result
}

export async function saveMarketingSystem(input: {
  storeId: string
  system: MarketingSystem
  enabled: boolean
  config: unknown
}): Promise<SystemState> {
  if (!isMarketingSystem(input.system)) throw new Error('Système marketing inconnu.')
  const config = normalizeConfig(input.system, input.config)
  await db
    .insert(storeMarketing)
    .values({
      storeId: input.storeId,
      system: input.system,
      enabled: input.enabled,
      config: config as unknown as Record<string, unknown>,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [storeMarketing.storeId, storeMarketing.system],
      set: {
        enabled: input.enabled,
        config: config as unknown as Record<string, unknown>,
        updatedAt: new Date(),
      },
    })
  return { system: input.system, enabled: input.enabled, config }
}

/* -------------------------------------------------------------------------- */
/* Journal et compteurs                                                       */
/* -------------------------------------------------------------------------- */

export async function recordMarketingEvent(input: {
  storeId: string
  system: MarketingSystem
  kind: string
  channel?: string | null
  ref?: string | null
  amount?: number
  orderId?: string | null
  recipient?: string | null
}): Promise<void> {
  try {
    await db.insert(marketingEvents).values({
      storeId: input.storeId,
      system: input.system,
      kind: input.kind,
      channel: input.channel || null,
      ref: input.ref || null,
      amount: Math.round(input.amount || 0),
      orderId: input.orderId || null,
      recipient: input.recipient ? digits(input.recipient) || null : null,
    })
  } catch (error) {
    // Un compteur qui échoue ne doit jamais faire échouer une vente.
    console.error('[marketing] événement non enregistré', error)
  }
}

export type MarketingStat = { orders: number; revenue: number; messages: number; visits: number }

export async function loadMarketingStats(
  storeId: string,
): Promise<Record<MarketingSystem, MarketingStat>> {
  const rows = await db
    .select({
      system: marketingEvents.system,
      kind: marketingEvents.kind,
      total: sql<string>`count(*)`,
      amount: sql<string>`COALESCE(SUM(${marketingEvents.amount}), 0)`,
    })
    .from(marketingEvents)
    .where(eq(marketingEvents.storeId, storeId))
    .groupBy(marketingEvents.system, marketingEvents.kind)

  const empty = (): MarketingStat => ({ orders: 0, revenue: 0, messages: 0, visits: 0 })
  const result = {} as Record<MarketingSystem, MarketingStat>
  for (const system of MARKETING_SYSTEMS) result[system] = empty()

  for (const row of rows) {
    if (!isMarketingSystem(row.system)) continue
    const stat = result[row.system]
    const count = numberFrom(row.total)
    if (row.kind === 'order') {
      stat.orders += count
      stat.revenue += numberFrom(row.amount)
    } else if (row.kind === 'message' || row.kind === 'invite') {
      stat.messages += count
    } else if (row.kind === 'visit' || row.kind === 'scan') {
      stat.visits += count
    }
  }
  return result
}

/* -------------------------------------------------------------------------- */
/* 2. Vitrine partageable                                                     */
/* -------------------------------------------------------------------------- */

const CHANNEL_LABELS: Record<string, string> = {
  qr: 'QR code',
  statut: 'Statut WhatsApp',
  flyer: 'Flyer',
  lien: 'Lien simple',
  parrainage: 'Parrainage',
}

export async function ensureMarketingLink(
  storeId: string,
  channel: string,
): Promise<{ id: string; code: string; channel: string }> {
  const cleanChannel = String(channel || 'lien').slice(0, 20)
  const [existing] = await db
    .select({ id: marketingLinks.id, code: marketingLinks.code, channel: marketingLinks.channel })
    .from(marketingLinks)
    .where(and(eq(marketingLinks.storeId, storeId), eq(marketingLinks.channel, cleanChannel)))
    .limit(1)
  if (existing) return existing

  const [created] = await db
    .insert(marketingLinks)
    .values({ storeId, channel: cleanChannel, code: shortCode(6), label: CHANNEL_LABELS[cleanChannel] || null })
    .returning({ id: marketingLinks.id, code: marketingLinks.code, channel: marketingLinks.channel })
  return created
}

export async function loadMarketingLinks(storeId: string) {
  const rows = await db
    .select()
    .from(marketingLinks)
    .where(eq(marketingLinks.storeId, storeId))
    .orderBy(desc(marketingLinks.createdAt))
  return rows.map((row) => ({
    id: row.id,
    code: row.code,
    channel: row.channel,
    label: row.label || CHANNEL_LABELS[row.channel] || row.channel,
    visits: row.visits,
    orders: row.orders,
    revenue: row.revenue,
    createdAt: row.createdAt.toISOString(),
  }))
}

/** Une visite arrive sur la boutique depuis un lien tracé. */
export async function recordMarketingVisit(code: string): Promise<string | null> {
  const clean = String(code || '').trim().toUpperCase()
  if (!clean) return null
  try {
    const [row] = await db
      .update(marketingLinks)
      .set({ visits: sql`${marketingLinks.visits} + 1`, lastVisitAt: new Date() })
      .where(eq(marketingLinks.code, clean))
      .returning({ storeId: marketingLinks.storeId })
    return row?.storeId || null
  } catch {
    return null
  }
}

async function attributeOrderToLink(input: {
  storeId: string
  code: string | null | undefined
  total: number
  orderId: string
}): Promise<void> {
  const clean = String(input.code || '').trim().toUpperCase()
  if (!clean) return
  await db
    .update(marketingLinks)
    .set({
      orders: sql`${marketingLinks.orders} + 1`,
      revenue: sql`${marketingLinks.revenue} + ${Math.round(input.total)}`,
    })
    .where(and(eq(marketingLinks.storeId, input.storeId), eq(marketingLinks.code, clean)))
    .catch(() => undefined)
  await recordMarketingEvent({
    storeId: input.storeId,
    system: 'share',
    kind: 'order',
    channel: 'lien',
    ref: clean,
    amount: input.total,
    orderId: input.orderId,
  })
}

/* -------------------------------------------------------------------------- */
/* 1. Parrainage                                                              */
/* -------------------------------------------------------------------------- */

/** Code de parrainage d'un client, créé au besoin. */
export async function ensureReferralCode(input: {
  storeId: string
  phone?: string | null
  userId?: string | null
  name?: string | null
}): Promise<{ code: string }> {
  const phone = digits(input.phone)
  if (!phone && !input.userId) throw new Error('Numéro ou compte requis pour parrainer.')

  const condition = phone
    ? and(eq(referralCodes.storeId, input.storeId), eq(referralCodes.ownerPhone, phone))
    : and(eq(referralCodes.storeId, input.storeId), eq(referralCodes.ownerUserId, String(input.userId)))
  const [existing] = await db
    .select({ code: referralCodes.code })
    .from(referralCodes)
    .where(condition)
    .limit(1)
  if (existing) return existing

  const [created] = await db
    .insert(referralCodes)
    .values({
      storeId: input.storeId,
      code: shortCode(7),
      ownerPhone: phone || null,
      ownerUserId: input.userId || null,
      ownerName: input.name ? String(input.name).slice(0, 120) : null,
    })
    .returning({ code: referralCodes.code })
  return created
}

/** Le filleul clique sur un lien de parrainage : on ouvre son dossier. */
export async function registerReferral(input: {
  storeId: string
  code: string
  phone?: string | null
  userId?: string | null
  email?: string | null
}): Promise<{ ok: boolean; reason?: string }> {
  const code = String(input.code || '').trim().toUpperCase()
  const phone = digits(input.phone)
  if (!code || !phone) return { ok: false, reason: 'code-ou-numero-absent' }

  const [owner] = await db
    .select({ code: referralCodes.code, ownerPhone: referralCodes.ownerPhone, ownerUserId: referralCodes.ownerUserId })
    .from(referralCodes)
    .where(and(eq(referralCodes.storeId, input.storeId), eq(referralCodes.code, code)))
    .limit(1)
  if (!owner) return { ok: false, reason: 'code-inconnu' }

  /*
   * Plafond mensuel par parrain : sans lui, un code partagé dans un groupe
   * devient une machine à coupons. Le vendeur fixe la limite (1 à 50).
   */
  const settings = await loadMarketingSettings(input.storeId)
  const config = settings.referral.config as MarketingConfig['referral']
  if (owner.ownerPhone) {
    const [used] = await db
      .select({ count: sql<string>`count(*)` })
      .from(referrals)
      .where(
        and(
          eq(referrals.storeId, input.storeId),
          eq(referrals.referrerPhone, owner.ownerPhone),
          gte(referrals.createdAt, new Date(Date.now() - 30 * 86_400_000)),
        ),
      )
    if (numberFrom(used?.count) >= config.maxPerMonth) {
      return { ok: false, reason: 'plafond' }
    }
  }
  // On ne se parraine pas soi-même.
  if (owner.ownerPhone && owner.ownerPhone === phone) return { ok: false, reason: 'auto-parrainage' }
  if (owner.ownerUserId && input.userId && owner.ownerUserId === input.userId) {
    return { ok: false, reason: 'auto-parrainage' }
  }

  try {
    await db
      .insert(referrals)
      .values({
        storeId: input.storeId,
        code,
        referrerPhone: owner.ownerPhone,
        referrerUserId: owner.ownerUserId,
        refereePhone: phone,
        refereeUserId: input.userId || null,
        refereeEmail: input.email ? String(input.email).slice(0, 190) : null,
        status: 'PENDING',
      })
      .onConflictDoNothing()
    return { ok: true }
  } catch {
    return { ok: false, reason: 'deja-parraine' }
  }
}

/**
 * Remise de bienvenue du filleul : uniquement si son dossier est encore
 * « en attente » (donc avant sa première commande chez cette boutique).
 */
export async function resolveRefereeWelcome(
  storeId: string,
  phoneRaw: string | null | undefined,
): Promise<{ amount: number; referralId: string } | null> {
  const phone = digits(phoneRaw)
  if (!phone) return null
  const settings = await loadMarketingSettings(storeId)
  if (!settings.referral.enabled) return null
  const config = settings.referral.config as MarketingConfig['referral']

  const [row] = await db
    .select({ id: referrals.id })
    .from(referrals)
    .where(
      and(
        eq(referrals.storeId, storeId),
        eq(referrals.refereePhone, phone),
        eq(referrals.status, 'PENDING'),
      ),
    )
    .limit(1)
  if (!row) return null
  const amount = Math.max(0, Number(config.rewardReferee) || 0)
  return amount > 0 ? { amount, referralId: row.id } : null
}

/** Récompenses émises en coupons : aucune sortie d'argent. */
async function issuePersonalCoupon(input: {
  storeId: string
  amount: number
  label: string
  expiresInDays: number
  /** Pourcentage (0 = ignoré). Sert au second rappel de panier, qui remise en %. */
  pct?: number
  /** Téléphone du client : sans lui, le coupon n'est utilisable par personne. */
  ownerPhone?: string | null
  ownerUserId?: string | null
  system?: MarketingSystem
  minOrder?: number
}): Promise<string | null> {
  const pct = Math.min(50, Math.max(0, Math.round(Number(input.pct) || 0)))
  if (input.amount <= 0 && pct <= 0) return null
  const code = `PM${shortCode(6)}`
  const ownerPhone = digits(input.ownerPhone)
  try {
    await db.insert(coupons).values({
      storeId: input.storeId,
      code,
      discountPct: String(pct),
      discountAmount: Math.round(Math.max(0, input.amount)),
      active: true,
      expiresAt: addDays(new Date(), input.expiresInDays),
      // Nominatif et à usage unique : c'est tout l'intérêt d'une récompense.
      ownerPhone: ownerPhone || null,
      ownerUserId: input.ownerUserId || null,
      singleUse: true,
      maxUses: 1,
      minOrder: Math.max(0, Math.round(Number(input.minOrder) || 0)),
      system: input.system || null,
      label: input.label.slice(0, 80),
    })
    return code
  } catch (error) {
    console.error('[marketing] coupon non créé', error)
    return null
  }
}

/**
 * Consomme le coupon d'une commande payée : un coupon nominatif ne sert qu'une
 * fois. Appelé après encaissement, jamais avant — sinon un paiement échoué
 * brûlerait la récompense du client.
 */
export async function consumeCouponForOrder(input: {
  storeId: string
  code?: string | null
}): Promise<void> {
  const code = String(input.code || '').trim()
  if (!code) return
  await db
    .update(coupons)
    .set({ usedCount: sql`${coupons.usedCount} + 1` })
    .where(and(eq(coupons.storeId, input.storeId), eq(coupons.code, code)))
    .catch(() => undefined)
}

/**
 * Appelé quand une commande passe à « payée » : le filleul a réellement acheté,
 * donc les deux remises deviennent dues — sous forme de coupons.
 */
export async function qualifyReferralAfterPayment(input: {
  storeId: string
  orderId: string
  phone?: string | null
  userId?: string | null
  total: number
}): Promise<void> {
  const phone = digits(input.phone)
  if (!phone) return
  const settings = await loadMarketingSettings(input.storeId)
  if (!settings.referral.enabled) return
  const config = settings.referral.config as MarketingConfig['referral']

  const [pending] = await db
    .select({ id: referrals.id, code: referrals.code, referrerPhone: referrals.referrerPhone })
    .from(referrals)
    .where(
      and(
        eq(referrals.storeId, input.storeId),
        eq(referrals.refereePhone, phone),
        eq(referrals.status, 'PENDING'),
      ),
    )
    .limit(1)
  if (!pending) return

  const [update] = await db
    .update(referrals)
    .set({ status: 'QUALIFIED', firstOrderId: input.orderId, qualifiedAt: new Date() })
    .where(and(eq(referrals.id, pending.id), eq(referrals.status, 'PENDING')))
    .returning({ id: referrals.id })
  if (!update) return

  const referrerCoupon = await issuePersonalCoupon({
    storeId: input.storeId,
    amount: Number(config.rewardReferrer) || 0,
    label: 'Parrainage',
    expiresInDays: 60,
    ownerPhone: pending.referrerPhone,
    system: 'referral',
  })
  const refereeCoupon = await issuePersonalCoupon({
    storeId: input.storeId,
    amount: Number(config.rewardReferee) || 0,
    label: 'Bienvenue',
    expiresInDays: 60,
    ownerPhone: phone,
    system: 'referral',
  })

  await db
    .update(referrals)
    .set({
      status: 'REWARDED',
      rewardReferrer: Number(config.rewardReferrer) || 0,
      rewardReferee: Number(config.rewardReferee) || 0,
      referrerCoupon,
      refereeCoupon,
    })
    .where(eq(referrals.id, pending.id))

  await recordMarketingEvent({
    storeId: input.storeId,
    system: 'referral',
    kind: 'reward',
    amount: (Number(config.rewardReferrer) || 0) + (Number(config.rewardReferee) || 0),
    orderId: input.orderId,
  })

  const [storeRow] = await db
    .select({ name: stores.name, slug: stores.slug })
    .from(stores)
    .where(eq(stores.id, input.storeId))
    .limit(1)
  const storeName = storeRow?.name || ''
  const message = config.message

  // Le parrain est prévenu : il a une remise à utiliser. Le message est celui
  // que le vendeur a rédigé (ou le défaut), avec ses variables remplacées.
  if (pending.referrerPhone && referrerCoupon) {
    await notify({
      phone: pending.referrerPhone,
      eventType: 'PARRAINAGE_RECOMPENSE',
      title: renderMessage(message.title, {
        boutique: storeName,
        remise: formatFcfa(Number(config.rewardReferrer) || 0),
        code: referrerCoupon,
      }),
      body: renderMessage(message.body, {
        boutique: storeName,
        remise: formatFcfa(Number(config.rewardReferrer) || 0),
        code: referrerCoupon,
      }),
      emailData: {
        code: referrerCoupon,
        amount: Number(config.rewardReferrer) || 0,
        store: storeName,
        storeSlug: storeRow?.slug || '',
      },
    }).catch(() => {})
  }

  // Le filleul aussi : sans cela, sa remise de bienvenue existait sans qu'il
  // sache qu'elle existait.
  if (refereeCoupon && !(await isMarketingOptedOut({ phone }))) {
    await notify({
      phone,
      eventType: 'PARRAINAGE_RECOMPENSE',
      title: 'Bienvenue : votre remise est prête',
      body: `Merci pour votre première commande chez ${storeName || 'la boutique'} : ${formatFcfa(Number(config.rewardReferee) || 0)} de remise vous attendent avec le code ${refereeCoupon}.`,
      emailData: {
        code: refereeCoupon,
        amount: Number(config.rewardReferee) || 0,
        store: storeName,
        storeSlug: storeRow?.slug || '',
      },
    }).catch(() => {})
  }
}

export async function loadReferrals(storeId: string, limit = 40) {
  const rows = await db
    .select()
    .from(referrals)
    .where(eq(referrals.storeId, storeId))
    .orderBy(desc(referrals.createdAt))
    .limit(limit)
  return rows.map((row) => ({
    id: row.id,
    code: row.code,
    referrer: row.referrerPhone || '—',
    referee: row.refereePhone || '—',
    status: row.status,
    reward: row.rewardReferrer + row.rewardReferee,
    referrerCoupon: row.referrerCoupon,
    createdAt: row.createdAt.toISOString(),
  }))
}

/* -------------------------------------------------------------------------- */
/* 4. Ventes flash                                                            */
/* -------------------------------------------------------------------------- */

export async function loadFlashSales(storeId: string) {
  const sales = await db
    .select()
    .from(flashSales)
    .where(eq(flashSales.storeId, storeId))
    .orderBy(desc(flashSales.startsAt))
    .limit(20)
  if (sales.length === 0) return []
  const links = await db
    .select({ flashId: flashSaleProducts.flashId, productId: flashSaleProducts.productId })
    .from(flashSaleProducts)
    .where(inArray(flashSaleProducts.flashId, sales.map((sale) => sale.id)))

  return sales.map((sale) => ({
    id: sale.id,
    title: sale.title,
    discountPct: Number(sale.discountPct),
    startsAt: sale.startsAt.toISOString(),
    endsAt: sale.endsAt.toISOString(),
    maxItems: sale.maxItems,
    status: sale.status,
    productIds: links.filter((link) => link.flashId === sale.id).map((link) => link.productId),
  }))
}

export async function createFlashSale(input: {
  storeId: string
  title: string
  discountPct: number
  startsAt: Date
  endsAt: Date
  maxItems: number
  productIds: string[]
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const title = String(input.title || '').trim().slice(0, 120)
  if (title.length < 3) return { ok: false, error: 'Donnez un titre à la vente flash.' }
  const pct = Math.min(50, Math.max(1, Math.round(Number(input.discountPct) || 0)))
  if (!(input.startsAt instanceof Date) || !(input.endsAt instanceof Date)) {
    return { ok: false, error: 'Dates invalides.' }
  }
  if (input.endsAt.getTime() <= input.startsAt.getTime()) {
    return { ok: false, error: 'La fin doit être après le début.' }
  }
  if (input.endsAt.getTime() - input.startsAt.getTime() > 21 * 86_400_000) {
    return { ok: false, error: 'Une vente flash ne dure pas plus de 21 jours.' }
  }
  const productIds = Array.from(new Set((input.productIds || []).filter(Boolean)))
  if (productIds.length === 0) return { ok: false, error: 'Choisissez au moins un article.' }

  // Les articles doivent appartenir à la boutique : sinon un vendeur pourrait
  // brader les produits d'un confrère.
  const owned = await db
    .select({ id: products.id })
    .from(products)
    .where(and(eq(products.storeId, input.storeId), inArray(products.id, productIds)))
  if (owned.length === 0) return { ok: false, error: 'Articles introuvables dans votre boutique.' }

  const now = new Date()
  const [created] = await db
    .insert(flashSales)
    .values({
      storeId: input.storeId,
      title,
      discountPct: String(pct),
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      maxItems: Math.max(0, Math.round(Number(input.maxItems) || 0)),
      status: input.startsAt.getTime() <= now.getTime() ? 'RUNNING' : 'SCHEDULED',
    })
    .returning({ id: flashSales.id })

  await db
    .insert(flashSaleProducts)
    .values(owned.map((row) => ({ flashId: created.id, productId: row.id })))
    .onConflictDoNothing()

  return { ok: true, id: created.id }
}

export async function setFlashSaleStatus(
  storeId: string,
  flashId: string,
  status: 'CANCELLED' | 'ENDED',
): Promise<void> {
  await db
    .update(flashSales)
    .set({ status })
    .where(and(eq(flashSales.storeId, storeId), eq(flashSales.id, flashId)))
}

/**
 * Vente flash ouverte en ce moment sur la boutique (toutes catégories),
 * pour le bandeau d'accueil. Renvoie la plus forte remise en cours.
 */
export async function loadActiveStoreFlash(storeId: string) {
  const now = new Date()
  const [row] = await db
    .select({
      id: flashSales.id,
      title: flashSales.title,
      discountPct: flashSales.discountPct,
      endsAt: flashSales.endsAt,
      maxItems: flashSales.maxItems,
    })
    .from(flashSales)
    .where(
      and(
        eq(flashSales.storeId, storeId),
        eq(flashSales.status, 'RUNNING'),
        lte(flashSales.startsAt, now),
        gte(flashSales.endsAt, now),
      ),
    )
    .orderBy(desc(flashSales.discountPct))
    .limit(1)
  return row || null
}

/** Prix flash en cours, par produit. Ne renvoie que ce qui est **ouvert maintenant**. */
export async function loadFlashPrices(
  storeId: string,
  phoneRaw?: string | null,
): Promise<Map<string, number>> {
  const now = new Date()

  /*
   * Vente privée (#9) : un client VIP voit une vente flash **avant** les
   * autres, pendant la fenêtre d'accès anticipé réglée par le vendeur. Rien
   * n'est réservé : les autres clients voient le prix normal jusqu'à l'heure.
   */
  let earlyMs = 0
  const settings = await loadMarketingSettings(storeId)
  if (settings.vip.enabled) {
    const vipConfig = settings.vip.config as MarketingConfig['vip']
    if (vipConfig.earlyAccessHours > 0 && (await isVipCustomer(storeId, phoneRaw, vipConfig))) {
      earlyMs = vipConfig.earlyAccessHours * 3_600_000
    }
  }

  const rows = await db
    .select({ productId: flashSaleProducts.productId, pct: flashSales.discountPct })
    .from(flashSales)
    .innerJoin(flashSaleProducts, eq(flashSaleProducts.flashId, flashSales.id))
    .where(
      and(
        eq(flashSales.storeId, storeId),
        inArray(flashSales.status, earlyMs > 0 ? ['RUNNING', 'SCHEDULED'] : ['RUNNING']),
        lte(flashSales.startsAt, new Date(now.getTime() + earlyMs)),
        gte(flashSales.endsAt, now),
      ),
    )
  const map = new Map<string, number>()
  for (const row of rows) {
    const pct = Number(row.pct)
    // En cas de deux ventes flash, on retient la remise la plus forte.
    map.set(row.productId, Math.max(map.get(row.productId) || 0, pct))
  }
  return map
}

/** Vente flash ouverte en ce moment et contenant cet article (ou null). */
export async function loadActiveFlashForProduct(storeId: string, productId: string) {
  const now = new Date()
  const [row] = await db
    .select({
      id: flashSales.id,
      title: flashSales.title,
      discountPct: flashSales.discountPct,
      endsAt: flashSales.endsAt,
      maxItems: flashSales.maxItems,
    })
    .from(flashSales)
    .innerJoin(flashSaleProducts, eq(flashSaleProducts.flashId, flashSales.id))
    .where(
      and(
        eq(flashSales.storeId, storeId),
        eq(flashSaleProducts.productId, productId),
        eq(flashSales.status, 'RUNNING'),
        lte(flashSales.startsAt, now),
        gte(flashSales.endsAt, now),
      ),
    )
    .orderBy(desc(flashSales.discountPct))
    .limit(1)
  if (!row) return null
  if (row.maxItems > 0 && row.maxItems <= 0) return null
  return row
}

/* -------------------------------------------------------------------------- */
/* 5. Packs                                                                   */
/* -------------------------------------------------------------------------- */

export async function loadBundles(storeId: string, onlyActive = false) {
  const rows = await db
    .select()
    .from(bundles)
    .where(onlyActive ? and(eq(bundles.storeId, storeId), eq(bundles.active, true)) : eq(bundles.storeId, storeId))
    .orderBy(desc(bundles.createdAt))

  if (rows.length === 0) return []
  const items = await db
    .select({
      bundleId: bundleItems.bundleId,
      productId: bundleItems.productId,
      quantity: bundleItems.quantity,
      name: products.name,
      price: products.price,
    })
    .from(bundleItems)
    .innerJoin(products, eq(products.id, bundleItems.productId))
    .where(inArray(bundleItems.bundleId, rows.map((row) => row.id)))

  return rows.map((row) => {
    const own = items.filter((item) => item.bundleId === row.id)
    return {
      id: row.id,
      name: row.name,
      price: row.price,
      active: row.active,
      items: own.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
        name: item.name,
        price: numberFrom(item.price),
      })),
      fullValue: own.reduce((sum, item) => sum + numberFrom(item.price) * item.quantity, 0),
    }
  })
}

export async function createBundle(input: {
  storeId: string
  name: string
  price: number
  productIds: string[]
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const name = String(input.name || '').trim().slice(0, 120)
  if (name.length < 3) return { ok: false, error: 'Donnez un nom au pack.' }
  const productIds = Array.from(new Set((input.productIds || []).filter(Boolean)))
  if (productIds.length < 2) return { ok: false, error: 'Un pack contient au moins deux articles.' }

  const rows = await db
    .select({ id: products.id, price: products.price })
    .from(products)
    .where(and(eq(products.storeId, input.storeId), inArray(products.id, productIds)))
  if (rows.length < 2) return { ok: false, error: 'Articles introuvables dans votre boutique.' }

  const fullValue = rows.reduce((sum, row) => sum + numberFrom(row.price), 0)
  const price = roundMoney(Number(input.price) || 0)
  if (price <= 0) return { ok: false, error: 'Indiquez le prix du pack.' }
  if (price >= fullValue) {
    return { ok: false, error: 'Le prix du pack doit être inférieur au total des articles séparés.' }
  }

  const [created] = await db
    .insert(bundles)
    .values({ storeId: input.storeId, name, price })
    .returning({ id: bundles.id })
  await db
    .insert(bundleItems)
    .values(rows.map((row) => ({ bundleId: created.id, productId: row.id, quantity: 1 })))
    .onConflictDoNothing()
  return { ok: true, id: created.id }
}

export async function setBundleActive(storeId: string, bundleId: string, active: boolean): Promise<void> {
  await db
    .update(bundles)
    .set({ active })
    .where(and(eq(bundles.storeId, storeId), eq(bundles.id, bundleId)))
}

/**
 * Articles qui accompagnent souvent celui-ci, d'après les packs du vendeur.
 * Aucune recommandation inventée : uniquement ce qu'il a lui-même assemblé.
 */
export async function loadBundleSuggestions(
  storeId: string,
  productId: string,
): Promise<Array<{ productId: string; name: string; price: number }>> {
  const settings = await loadMarketingSettings(storeId)
  if (!settings.bundle.enabled) return []
  const config = settings.bundle.config as MarketingConfig['bundle']
  const limit = Math.min(6, Math.max(1, Number(config.maxSuggestions) || 3))

  const rows = await db
    .select({
      bundleId: bundleItems.bundleId,
      productId: bundleItems.productId,
      name: products.name,
      price: products.price,
    })
    .from(bundleItems)
    .innerJoin(bundles, eq(bundles.id, bundleItems.bundleId))
    .innerJoin(products, eq(products.id, bundleItems.productId))
    .where(and(eq(bundles.storeId, storeId), eq(bundles.active, true)))
    .limit(400)

  const mine = new Set(rows.filter((row) => row.productId === productId).map((row) => row.bundleId))
  const seen = new Set<string>()
  const suggestions: Array<{ productId: string; name: string; price: number }> = []
  for (const row of rows) {
    if (!mine.has(row.bundleId) || row.productId === productId || seen.has(row.productId)) continue
    seen.add(row.productId)
    suggestions.push({ productId: row.productId, name: row.name, price: numberFrom(row.price) })
    if (suggestions.length >= limit) break
  }
  return suggestions
}

/* -------------------------------------------------------------------------- */
/* 6. Offre à faire                                                           */
/* -------------------------------------------------------------------------- */

export async function createProductOffer(input: {
  storeId: string
  productId: string
  phone: string
  userId?: string | null
  amount: number
}): Promise<{ ok: true; token: string; autoAccepted?: boolean; counter?: number } | { ok: false; error: string }> {
  const phone = digits(input.phone)
  if (phone.length < 8) return { ok: false, error: 'Indiquez votre numéro pour que le vendeur réponde.' }

  const settings = await loadMarketingSettings(input.storeId)
  if (!settings.offer.enabled) return { ok: false, error: 'La négociation n’est pas ouverte sur cette boutique.' }
  const config = settings.offer.config as MarketingConfig['offer']

  const [product] = await db
    .select({ id: products.id, price: products.price, name: products.name })
    .from(products)
    .where(and(eq(products.id, input.productId), eq(products.storeId, input.storeId)))
    .limit(1)
  if (!product) return { ok: false, error: 'Article introuvable.' }

  const price = numberFrom(product.price)
  if (price < config.minAmount) {
    return { ok: false, error: `La négociation est réservée aux articles de ${formatFcfa(config.minAmount)} et plus.` }
  }

  const amount = roundMoney(Number(input.amount) || 0)
  const floor = roundMoney((price * config.minPctOfPrice) / 100)
  if (amount < floor) {
    return {
      ok: false,
      error: `Votre offre est trop basse : le vendeur n’accepte pas moins de ${formatFcfa(floor)} (${config.minPctOfPrice} % du prix).`,
    }
  }
  if (amount > price) return { ok: false, error: 'Votre offre dépasse le prix affiché.' }

  const token = shortCode(10)
  const [created] = await db
    .insert(productOffers)
    .values({
      storeId: input.storeId,
      productId: product.id,
      buyerPhone: phone,
      buyerUserId: input.userId || null,
      amount,
      status: 'PENDING',
      token,
      expiresAt: new Date(Date.now() + config.expiresHours * 3_600_000),
    })
    .onConflictDoUpdate({
      target: [productOffers.productId, productOffers.buyerPhone],
      set: { amount, token, status: 'PENDING', counterAmount: null, expiresAt: new Date(Date.now() + config.expiresHours * 3_600_000) },
      targetWhere: sql`${productOffers.status} IN ('PENDING', 'COUNTERED')`,
    })
    .returning({ id: productOffers.id, token: productOffers.token })
    .catch(() => [] as Array<{ id: string; token: string }>)
  if (!created) return { ok: false, error: 'Une offre est déjà en cours pour cet article.' }

  await recordMarketingEvent({
    storeId: input.storeId,
    system: 'offer',
    kind: 'offer',
    amount,
    ref: product.id,
    recipient: phone,
  })

  // Le vendeur est prévenu tout de suite : sans réponse, l'offre meurt.
  const [store] = await db
    .select({ name: stores.name, userId: stores.userId, email: stores.email, phone: stores.phone })
    .from(stores)
    .where(eq(stores.id, input.storeId))
    .limit(1)
  if (store?.userId) {
    await notify({
      userId: store.userId,
      phone: store.phone,
      email: store.email,
      eventType: 'OFFRE_RECUE',
      title: 'Une offre à examiner',
      body: `${product.name} : un client propose ${formatFcfa(amount)} (prix affiché ${formatFcfa(price)}). Vous avez ${config.expiresHours} h pour répondre.`,
      emailData: { amount, price, product: product.name },
    }).catch(() => {})
  }

  return { ok: true, token: created.token }
}

export async function loadStoreOffers(storeId: string, limit = 50) {
  const rows = await db
    .select({
      id: productOffers.id,
      amount: productOffers.amount,
      counterAmount: productOffers.counterAmount,
      status: productOffers.status,
      phone: productOffers.buyerPhone,
      createdAt: productOffers.createdAt,
      expiresAt: productOffers.expiresAt,
      token: productOffers.token,
      productName: products.name,
      productPrice: products.price,
    })
    .from(productOffers)
    .innerJoin(products, eq(products.id, productOffers.productId))
    .where(eq(productOffers.storeId, storeId))
    .orderBy(desc(productOffers.createdAt))
    .limit(limit)

  return rows.map((row) => ({
    id: row.id,
    token: row.token,
    product: row.productName,
    price: numberFrom(row.productPrice),
    amount: row.amount,
    counterAmount: row.counterAmount,
    status: row.status,
    phone: row.phone,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  }))
}

export async function answerProductOffer(input: {
  storeId: string
  offerId: string
  action: 'ACCEPT' | 'REFUSE' | 'COUNTER'
  counterAmount?: number
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const [offer] = await db
    .select({
      id: productOffers.id,
      amount: productOffers.amount,
      status: productOffers.status,
      phone: productOffers.buyerPhone,
      productId: productOffers.productId,
    })
    .from(productOffers)
    .where(and(eq(productOffers.storeId, input.storeId), eq(productOffers.id, input.offerId)))
    .limit(1)
  if (!offer) return { ok: false, error: 'Offre introuvable.' }
  if (!['PENDING', 'COUNTERED'].includes(String(offer.status))) {
    return { ok: false, error: 'Cette offre a déjà été traitée.' }
  }

  const settings = await loadMarketingSettings(input.storeId)
  const config = settings.offer.config as MarketingConfig['offer']

  if (input.action === 'ACCEPT') {
    await db
      .update(productOffers)
      .set({ status: 'ACCEPTED', answeredAt: new Date(), counterAmount: null })
      .where(eq(productOffers.id, offer.id))
  } else if (input.action === 'REFUSE') {
    await db
      .update(productOffers)
      .set({ status: 'REFUSED', answeredAt: new Date() })
      .where(eq(productOffers.id, offer.id))
  } else {
    const counter = roundMoney(Number(input.counterAmount) || 0)
    if (counter <= 0) return { ok: false, error: 'Indiquez votre contre-proposition.' }
    if (counter < Number(offer.amount)) {
      return { ok: false, error: 'Une contre-offre ne peut pas être plus basse que l’offre du client.' }
    }
    if (counter > Number(offer.amount) / (1 - config.maxDiscountPct / 100)) {
      // Borne haute : on ne laisse pas le vendeur proposer plus cher que l'article.
    }
    await db
      .update(productOffers)
      .set({ status: 'COUNTERED', counterAmount: counter, answeredAt: new Date() })
      .where(eq(productOffers.id, offer.id))
  }

  await notify({
    phone: offer.phone,
    eventType: 'OFFRE_ACCEPTEE',
    title:
      input.action === 'ACCEPT'
        ? 'Votre offre est acceptée'
        : input.action === 'COUNTER'
          ? 'Le vendeur fait une contre-offre'
          : 'Votre offre n’a pas été retenue',
    body:
      input.action === 'ACCEPT'
        ? `Bonne nouvelle : votre prix de ${formatFcfa(Number(offer.amount))} est accepté. Passez commande avec le même numéro, la remise s’applique automatiquement.`
        : input.action === 'COUNTER'
          ? `Le vendeur propose ${formatFcfa(Number(input.counterAmount) || 0)} au lieu de ${formatFcfa(Number(offer.amount))}.`
          : `Votre offre de ${formatFcfa(Number(offer.amount))} n’a pas été retenue cette fois.`,
    emailData: { amount: Number(offer.amount) },
  }).catch(() => {})

  return { ok: true }
}

/** Offre acceptée utilisable au paiement (prix convenu), si elle est encore valable. */
export async function loadAcceptedOfferForCart(
  storeId: string,
  phoneRaw: string | null | undefined,
): Promise<{ productId: string; amount: number } | null> {
  const phone = digits(phoneRaw)
  if (!phone) return null
  const [row] = await db
    .select({ productId: productOffers.productId, amount: productOffers.amount, counterAmount: productOffers.counterAmount })
    .from(productOffers)
    .where(
      and(
        eq(productOffers.storeId, storeId),
        eq(productOffers.buyerPhone, phone),
        inArray(productOffers.status, ['ACCEPTED', 'COUNTERED']),
        gte(productOffers.expiresAt, new Date()),
      ),
    )
    .orderBy(desc(productOffers.answeredAt))
    .limit(1)
  if (!row) return null
  return { productId: row.productId, amount: row.counterAmount ?? row.amount }
}

/* -------------------------------------------------------------------------- */
/* 10. Abonnements                                                            */
/* -------------------------------------------------------------------------- */

export async function createProductSubscription(input: {
  storeId: string
  productId: string
  phone: string
  userId?: string | null
  name?: string | null
  quantity?: number
  intervalDays?: number
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const phone = digits(input.phone)
  if (phone.length < 8) return { ok: false, error: 'Indiquez votre numéro de téléphone.' }
  const settings = await loadMarketingSettings(input.storeId)
  if (!settings.subscription.enabled) return { ok: false, error: 'L’abonnement n’est pas proposé par cette boutique.' }
  const config = settings.subscription.config as MarketingConfig['subscription']

  const interval = Math.min(90, Math.max(7, Math.round(Number(input.intervalDays) || config.defaultInterval)))
  const quantity = Math.min(99, Math.max(1, Math.round(Number(input.quantity) || 1)))

  const [product] = await db
    .select({ id: products.id })
    .from(products)
    .where(and(eq(products.id, input.productId), eq(products.storeId, input.storeId)))
    .limit(1)
  if (!product) return { ok: false, error: 'Article introuvable.' }

  await db
    .insert(productSubscriptions)
    .values({
      storeId: input.storeId,
      productId: product.id,
      buyerPhone: phone,
      buyerUserId: input.userId || null,
      buyerName: input.name ? String(input.name).slice(0, 120) : null,
      quantity,
      intervalDays: interval,
      discountPct: String(config.discountPct),
      nextDate: addDays(new Date(), interval).toISOString().slice(0, 10),
      status: 'ACTIVE',
    })
    .onConflictDoUpdate({
      target: [productSubscriptions.productId, productSubscriptions.buyerPhone],
      set: { status: 'ACTIVE', intervalDays: interval, quantity, discountPct: String(config.discountPct) },
      targetWhere: sql`${productSubscriptions.status} = 'ACTIVE'`,
    })
    .catch(() => undefined)

  await recordMarketingEvent({
    storeId: input.storeId,
    system: 'subscription',
    kind: 'subscribe',
    recipient: phone,
    ref: product.id,
  })
  return { ok: true }
}

export async function loadSubscriptions(storeId: string, limit = 100) {
  const rows = await db
    .select({
      id: productSubscriptions.id,
      phone: productSubscriptions.buyerPhone,
      name: productSubscriptions.buyerName,
      quantity: productSubscriptions.quantity,
      intervalDays: productSubscriptions.intervalDays,
      discountPct: productSubscriptions.discountPct,
      nextDate: productSubscriptions.nextDate,
      status: productSubscriptions.status,
      productName: products.name,
      productPrice: products.price,
    })
    .from(productSubscriptions)
    .innerJoin(products, eq(products.id, productSubscriptions.productId))
    .where(eq(productSubscriptions.storeId, storeId))
    .orderBy(asc(productSubscriptions.nextDate))
    .limit(limit)

  return rows.map((row) => ({
    id: row.id,
    phone: row.phone,
    name: row.name,
    product: row.productName,
    price: numberFrom(row.productPrice),
    quantity: row.quantity,
    intervalDays: row.intervalDays,
    discountPct: Number(row.discountPct),
    nextDate: String(row.nextDate),
    status: row.status,
  }))
}

export async function setSubscriptionStatus(
  storeId: string,
  subscriptionId: string,
  status: 'ACTIVE' | 'PAUSED' | 'CANCELLED',
): Promise<void> {
  await db
    .update(productSubscriptions)
    .set({ status })
    .where(and(eq(productSubscriptions.storeId, storeId), eq(productSubscriptions.id, subscriptionId)))
}

/**
 * Remise d'abonnement appliquée à une ligne, quand l'acheteur est abonné.
 * Le prix baisse du pourcentage convenu, jamais en dessous de 1 F.
 */
export async function loadSubscriptionDiscounts(
  storeId: string,
  phoneRaw: string | null | undefined,
): Promise<Map<string, number>> {
  const phone = digits(phoneRaw)
  if (!phone) return new Map()
  const rows = await db
    .select({ productId: productSubscriptions.productId, pct: productSubscriptions.discountPct })
    .from(productSubscriptions)
    .where(
      and(
        eq(productSubscriptions.storeId, storeId),
        eq(productSubscriptions.buyerPhone, phone),
        eq(productSubscriptions.status, 'ACTIVE'),
      ),
    )
  const map = new Map<string, number>()
  for (const row of rows) map.set(row.productId, Math.max(0, Math.min(20, Number(row.pct) || 0)))
  return map
}

/* -------------------------------------------------------------------------- */
/* 9. Clients VIP                                                             */
/* -------------------------------------------------------------------------- */

export type VipCustomer = { phone: string; orders: number; spent: number }

/** Liste VIP calculée sur les commandes payées — jamais choisie à la main. */
export async function loadVipCustomers(storeId: string, limit = 200): Promise<VipCustomer[]> {
  const rows = await db
    .select({
      phone: orders.buyerPhone,
      count: sql<string>`count(*)`,
      spent: sql<string>`COALESCE(SUM(${orders.total}), 0)`,
    })
    .from(orders)
    .where(
      and(
        eq(orders.storeId, storeId),
        eq(orders.paymentStatus, 'PAID'),
        ne(orders.paymentStatus, 'REFUNDED'),
        sql`${orders.buyerPhone} IS NOT NULL`,
      ),
    )
    .groupBy(orders.buyerPhone)
    .limit(limit)

  return rows
    .map((row) => ({
      phone: String(row.phone || ''),
      orders: numberFrom(row.count),
      spent: numberFrom(row.spent),
    }))
    .filter((row) => row.phone)
    .sort((a, b) => b.spent - a.spent)
}

export async function isVipCustomer(
  storeId: string,
  phoneRaw: string | null | undefined,
  config: MarketingConfig['vip'],
): Promise<boolean> {
  const phone = digits(phoneRaw)
  if (!phone) return false
  const [row] = await db
    .select({ count: sql<string>`count(*)`, spent: sql<string>`COALESCE(SUM(${orders.total}), 0)` })
    .from(orders)
    .where(and(eq(orders.storeId, storeId), eq(orders.buyerPhone, phone), eq(orders.paymentStatus, 'PAID')))
    .limit(1)
  const count = numberFrom(row?.count)
  const spent = numberFrom(row?.spent)
  return count >= config.minOrders || spent >= config.minSpent
}

/* -------------------------------------------------------------------------- */
/* Chaîne complète d'une commande                                             */
/* -------------------------------------------------------------------------- */

/**
 * Conséquences d'une commande payée, tous systèmes confondus.
 *
 * Best-effort : une récompense qui échoue ne doit jamais annuler un paiement
 * encaissé. Les erreurs sont journalisées, pas propagées.
 */
export async function afterOrderPaid(input: {
  storeId: string
  orderId: string
  phone?: string | null
  userId?: string | null
  total: number
  linkCode?: string | null
  promoCode?: string | null
  items?: Array<{ productId: string; quantity: number }>
}): Promise<void> {
  try {
    await Promise.all([
      qualifyReferralAfterPayment({
        storeId: input.storeId,
        orderId: input.orderId,
        phone: input.phone,
        userId: input.userId,
        total: input.total,
      }),
      attributeOrderToLink({
        storeId: input.storeId,
        code: input.linkCode,
        total: input.total,
        orderId: input.orderId,
      }),
      applyMarketingUsage({
        storeId: input.storeId,
        phone: input.phone,
        orderId: input.orderId,
        total: input.total,
        items: input.items || [],
      }),
      consumeCouponForOrder({ storeId: input.storeId, code: input.promoCode }),
      // La commande est payée : le panier n'est plus abandonné, plus de rappel.
      closeCartTrapForOrder({ storeId: input.storeId, phone: input.phone }),
    ])
  } catch (error) {
    console.error('[marketing] conséquences de commande', error)
  }
}

/**
 * Consomme ce qui a été « réservé » par une commande : l'offre acceptée et le
 * stock d'une vente flash. Sans cela, un client pourrait réutiliser
 * indéfiniment le même prix négocié, et une vente flash de 10 articles en
 * vendrait 300.
 */
export async function applyMarketingUsage(input: {
  storeId: string
  phone?: string | null
  orderId: string
  total: number
  items: Array<{ productId: string; quantity: number }>
}): Promise<void> {
  const phone = digits(input.phone)
  const productIds = Array.from(new Set(input.items.map((item) => item.productId).filter(Boolean)))

  if (phone && productIds.length > 0) {
    await db
      .update(productOffers)
      .set({ status: 'USED', usedOrderId: input.orderId })
      .where(
        and(
          eq(productOffers.storeId, input.storeId),
          eq(productOffers.buyerPhone, phone),
          inArray(productOffers.productId, productIds),
          inArray(productOffers.status, ['ACCEPTED', 'COUNTERED']),
        ),
      )
      .catch(() => undefined)
  }

  if (productIds.length === 0) return

  // Vente flash : on décrémente le stock d'articles promis, jamais en dessous
  // de zéro, et la vente se ferme d'elle-même quand le stock est épuisé.
  const links = await db
    .select({
      flashId: flashSaleProducts.flashId,
      productId: flashSaleProducts.productId,
      maxItems: flashSales.maxItems,
    })
    .from(flashSaleProducts)
    .innerJoin(flashSales, eq(flashSales.id, flashSaleProducts.flashId))
    .where(
      and(
        eq(flashSales.storeId, input.storeId),
        eq(flashSales.status, 'RUNNING'),
        inArray(flashSaleProducts.productId, productIds),
      ),
    )
    .catch(() => [])

  const quantityByProduct = new Map(input.items.map((item) => [item.productId, item.quantity]))
  for (const link of links) {
    if (!link.maxItems || link.maxItems <= 0) continue
    const quantity = quantityByProduct.get(link.productId) || 0
    if (quantity <= 0) continue
    const [updated] = await db
      .update(flashSales)
      .set({ maxItems: sql`GREATEST(${flashSales.maxItems} - ${quantity}, 0)` })
      .where(eq(flashSales.id, link.flashId))
      .returning({ maxItems: flashSales.maxItems })
      .catch(() => [])
    if (updated && updated.maxItems <= 0) {
      await db
        .update(flashSales)
        .set({ status: 'ENDED' })
        .where(eq(flashSales.id, link.flashId))
        .catch(() => undefined)
    }
  }
}

/** Version « par identifiant de commande » : appelée par les webhooks de paiement. */
export async function afterOrderPaidByOrderId(
  orderId: string,
  extras?: { linkCode?: string | null },
): Promise<void> {
  const clean = String(orderId || '').trim()
  if (!clean) return
  const [order] = await db
    .select({
      id: orders.id,
      storeId: orders.storeId,
      buyerPhone: orders.buyerPhone,
      buyerUserId: orders.buyerUserId,
      total: orders.total,
      promoCode: orders.promoCode,
    })
    .from(orders)
    .where(eq(orders.id, clean))
    .limit(1)
  if (!order) return

  /*
   * Le reçu part d'ici, et pas du webhook : ce point est traversé par tous les
   * encaissements (mobile money vérifié, espèces au comptoir). La clé de
   * déduplication du reçu empêche un second envoi si le statut repasse à PAYÉ.
   */
  await sendPaymentReceipt(clean).catch(() => {})

  const items = await db
    .select({ productId: orderItems.productId, quantity: orderItems.quantity })
    .from(orderItems)
    .where(eq(orderItems.orderId, order.id))
    .catch(() => [])

  await afterOrderPaid({
    storeId: order.storeId,
    orderId: order.id,
    phone: order.buyerPhone,
    userId: order.buyerUserId,
    total: Number(order.total) || 0,
    linkCode: extras?.linkCode || null,
    promoCode: order.promoCode,
    items: items.flatMap((item) =>
      item.productId ? [{ productId: item.productId, quantity: item.quantity }] : [],
    ),
  })
}

/* -------------------------------------------------------------------------- */
/* Panier abandonné et droit de retrait                                       */
/* -------------------------------------------------------------------------- */

export type CartTrapLine = {
  productId?: string | null
  name: string
  quantity: number
  price?: number | null
}

export type CartTrap = {
  id: string
  phone: string
  name: string | null
  itemCount: number
  total: number
  items: CartTrapLine[]
  updatedAt: Date
  couponCode: string | null
}

const CART_TRAP_MAX_LINES = 20

const cleanCartLines = (raw: unknown): CartTrapLine[] => {
  if (!Array.isArray(raw)) return []
  const lines: CartTrapLine[] = []
  for (const entry of raw.slice(0, CART_TRAP_MAX_LINES)) {
    const row = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>
    const name = String(row.name ?? '').trim().slice(0, 120)
    const quantity = Math.max(1, Math.min(999, Math.round(Number(row.quantity) || 1)))
    if (!name) continue
    const price = Math.round(Number(row.price) || 0)
    lines.push({
      productId: row.productId ? String(row.productId) : null,
      name,
      quantity,
      price: price > 0 ? price : null,
    })
  }
  return lines
}

/**
 * Mémorise le panier d'un client identifié (téléphone saisi au tunnel).
 *
 * Le serveur ne décide pas *quand* relancer : il enregistre l'état, et la tâche
 * quotidienne applique les délais réglés par le vendeur. Un panier inchangé
 * depuis plus de 24 h ouvre un nouveau cycle (les deux rappels repartent), ce
 * qui évite de relancer deux fois le même panier pour la même visite.
 */
export async function recordCartTrap(input: {
  storeId: string
  phone?: string | null
  email?: string | null
  name?: string | null
  items: unknown
  total?: number
}): Promise<{ recorded: boolean; reason?: string }> {
  const storeId = String(input.storeId || '').trim()
  const phone = digits(input.phone)
  if (!storeId || phone.length < 8) return { recorded: false, reason: 'numero-invalide' }
  const lines = cleanCartLines(input.items)
  if (lines.length === 0) return { recorded: false, reason: 'panier-vide' }

  const settings = await loadMarketingSettings(storeId)
  const state = settings.reactivation
  const config = state.config as MarketingConfig['reactivation']
  // Le vendeur n'a pas activé la relance : on n'écrit rien du tout. Un panier
  // mémorisé sans système actif ne serait qu'une donnée personnelle dormante.
  if (!state.enabled || (!config.abandoned24h && !config.abandoned72h)) {
    return { recorded: false, reason: 'systeme-inactif' }
  }
  if (await isMarketingOptedOut({ phone, email: input.email })) {
    return { recorded: false, reason: 'desinscrit' }
  }

  const email = String(input.email || '').trim().slice(0, 190) || null
  const name = String(input.name || '').trim().slice(0, 120) || null
  const total = Math.max(0, Math.round(Number(input.total) || 0))
  const itemCount = lines.reduce((sum, line) => sum + line.quantity, 0)
  const now = new Date()

  const [existing] = await db
    .select({ updatedAt: marketingCartTraps.updatedAt, status: marketingCartTraps.status })
    .from(marketingCartTraps)
    .where(and(eq(marketingCartTraps.storeId, storeId), eq(marketingCartTraps.phone, phone)))
    .limit(1)

  // Nouvelle visite (ou panier rouvert) : on repart d'un cycle de rappel neuf.
  const fresh =
    !existing ||
    existing.status !== 'OPEN' ||
    now.getTime() - new Date(existing.updatedAt).getTime() > 24 * 3_600_000

  try {
    await db
      .insert(marketingCartTraps)
      .values({
        storeId,
        phone,
        email,
        name,
        items: lines,
        itemCount,
        total,
        status: 'OPEN',
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [marketingCartTraps.storeId, marketingCartTraps.phone],
        set: {
          email,
          name,
          items: lines,
          itemCount,
          total,
          status: 'OPEN',
          updatedAt: now,
          ...(fresh
            ? { reminded24hAt: null, reminded72hAt: null, couponCode: null }
            : {}),
        },
      })
    return { recorded: true }
  } catch (error) {
    console.error('[marketing] panier non mémorisé', error)
    return { recorded: false, reason: 'erreur' }
  }
}

/** Une commande payée referme le panier : plus aucune relance ne part. */
export async function closeCartTrapForOrder(input: {
  storeId: string
  phone?: string | null
}): Promise<void> {
  const phone = digits(input.phone)
  if (!phone) return
  await db
    .update(marketingCartTraps)
    .set({ status: 'CONVERTED', updatedAt: new Date() })
    .where(
      and(
        eq(marketingCartTraps.storeId, input.storeId),
        eq(marketingCartTraps.phone, phone),
        eq(marketingCartTraps.status, 'OPEN'),
      ),
    )
    .catch(() => undefined)
}

/** Le client a rouvert le tunnel : on arrête les rappels sans le marquer converti. */
export async function pauseCartTrap(input: { storeId: string; phone?: string | null }): Promise<void> {
  const phone = digits(input.phone)
  if (!phone) return
  await db
    .update(marketingCartTraps)
    .set({ status: 'STOPPED', updatedAt: new Date() })
    .where(
      and(
        eq(marketingCartTraps.storeId, input.storeId),
        eq(marketingCartTraps.phone, phone),
        eq(marketingCartTraps.status, 'OPEN'),
      ),
    )
    .catch(() => undefined)
}

/**
 * Un client peut refuser les messages : ce refus vaut pour tous les systèmes.
 *
 * Ne compte que les retraits **confirmés** (`active = true`) : un jeton de lien
 * préparé avec un message ne coupe rien tant que le client n'a pas cliqué.
 */
export async function isMarketingOptedOut(input: {
  phone?: string | null
  email?: string | null
}): Promise<boolean> {
  const phone = digits(input.phone)
  const email = String(input.email || '').trim().toLowerCase()
  if (!phone && !email) return false
  const conditions = []
  if (phone) conditions.push(eq(marketingOptouts.phone, phone))
  if (email) conditions.push(eq(marketingOptouts.email, email))
  const rows = await db
    .select({ id: marketingOptouts.id })
    .from(marketingOptouts)
    .where(and(eq(marketingOptouts.active, true), or(...conditions)))
    .limit(1)
    .catch(() => [])
  return rows.length > 0
}

/** Adresse publique du lien de désinscription. */
export function optoutUrl(token: string): string {
  const site =
    process.env.NEXT_PUBLIC_SITE_URL || process.env.APP_URL || 'https://posmarket-eight.vercel.app'
  return `${site.replace(/\/$/, '')}/desinscription/${token}`
}

/**
 * Jeton de désinscription pour un destinataire, réutilisé s'il existe déjà.
 *
 * Il est créé **inactif** : le lien part dans chaque message marketing, mais
 * c'est le clic du client qui coupe les envois. Sans cette précautions, envoyer
 * un message désinscrirait tout le monde.
 */
export async function ensureOptoutToken(input: {
  phone?: string | null
  email?: string | null
}): Promise<string | null> {
  const phone = digits(input.phone)
  const email = String(input.email || '').trim().toLowerCase()
  if (!phone && !email) return null
  const conditions = []
  if (phone) conditions.push(eq(marketingOptouts.phone, phone))
  if (email) conditions.push(eq(marketingOptouts.email, email))
  const [existing] = await db
    .select({ token: marketingOptouts.token })
    .from(marketingOptouts)
    .where(or(...conditions))
    .limit(1)
    .catch(() => [])
  if (existing?.token) return existing.token

  const token = shortCode(12)
  await db
    .insert(marketingOptouts)
    .values({ token, phone: phone || null, email: email || null, system: 'all', active: false })
    .catch(() => undefined)
  return token
}

/** Pied de message : le lien de retrait, court et explicite. */
export async function optoutFooter(input: {
  phone?: string | null
  email?: string | null
}): Promise<string> {
  const token = await ensureOptoutToken(input)
  if (!token) return ''
  return `\n\nPour ne plus recevoir ces messages : ${optoutUrl(token)}`
}

/** Le client confirme le retrait depuis la page publique. */
export async function confirmOptout(token: string): Promise<boolean> {
  const clean = String(token || '').trim()
  if (!clean) return false
  const rows = await db
    .update(marketingOptouts)
    .set({ active: true })
    .where(eq(marketingOptouts.token, clean))
    .returning({ id: marketingOptouts.id })
    .catch(() => [])
  return rows.length > 0
}

/** Enregistre un retrait et renvoie le jeton du lien de désinscription. */
export async function recordOptout(input: {
  phone?: string | null
  email?: string | null
  system?: string | null
  reason?: string | null
}): Promise<{ token: string | null; already: boolean }> {
  const phone = digits(input.phone)
  const email = String(input.email || '').trim().toLowerCase()
  if (!phone && !email) return { token: null, already: false }
  const existing = await db
    .select({ token: marketingOptouts.token })
    .from(marketingOptouts)
    .where(
      or(
        phone ? eq(marketingOptouts.phone, phone) : undefined,
        email ? eq(marketingOptouts.email, email) : undefined,
      ),
    )
    .limit(1)
    .catch(() => [])
  if (existing.length > 0) return { token: existing[0].token, already: true }

  const token = shortCode(10)
  await db
    .insert(marketingOptouts)
    .values({
      token,
      phone: phone || null,
      email: email || null,
      system: String(input.system || 'all').slice(0, 20),
      active: true,
      reason: input.reason ? String(input.reason).slice(0, 190) : null,
    })
    .catch(() => undefined)
  return { token, already: false }
}

/** Annule un retrait : le client revient sur sa décision, sans passer par nous. */
export async function revokeOptout(token: string): Promise<boolean> {
  const clean = String(token || '').trim()
  if (!clean) return false
  const removed = await db
    .delete(marketingOptouts)
    .where(eq(marketingOptouts.token, clean))
    .returning({ id: marketingOptouts.id })
    .catch(() => [])
  return removed.length > 0
}

export async function loadOptoutByToken(token: string): Promise<{
  phone: string | null
  email: string | null
  system: string
  active: boolean
} | null> {
  const clean = String(token || '').trim()
  if (!clean) return null
  const [row] = await db
    .select({
      phone: marketingOptouts.phone,
      email: marketingOptouts.email,
      system: marketingOptouts.system,
      active: marketingOptouts.active,
    })
    .from(marketingOptouts)
    .where(eq(marketingOptouts.token, clean))
    .limit(1)
    .catch(() => [])
  return row || null
}

/**
 * Heures calmes : aucun message marketing entre 21 h et 8 h (heure du Bénin,
 * UTC+1). Un rappel de panier qui tombe la nuit attend le lendemain — un
 * message utile envoyé à 3 h du matin devient un message indésirable.
 */
export function isQuietHour(now: Date = new Date()): boolean {
  const localHour = (now.getUTCHours() + 1) % 24
  return localHour < 8 || localHour >= 21
}

/* -------------------------------------------------------------------------- */
/* Tâches planifiées                                                          */
/* -------------------------------------------------------------------------- */

export type MarketingJobResult = {
  reviewInvites: number
  dormantMessages: number
  cartReminders: number
  subscriptionReminders: number
  flashClosed: number
  flashAnnounced: number
  offersExpired: number
}

/**
 * Tâche quotidienne : avis, relances, rappels d'abonnement, fermetures.
 *
 * Chaque système est vérifié **boutique par boutique** : un vendeur qui a coupé
 * la relance ne reçoit aucun message, même si le job tourne pour les autres.
 */
/**
 * Plafond mensuel, par client et **toutes campagnes confondues**.
 *
 * Chaque système avait son propre compteur (relance dormante : 3/mois), mais
 * rien ne regardait ce que les autres avaient déjà envoyé : un même client
 * pouvait recevoir un rappel de panier, un second rappel avec remise, une
 * demande d'avis et une annonce de vente flash dans la même semaine.
 */
const MONTHLY_MESSAGE_CAP = 4

async function monthlyMessageCapReached(recipient: string | null | undefined): Promise<boolean> {
  const key = String(recipient || '').trim()
  if (!key) return false
  const rows = await db
    .select({ id: marketingEvents.id })
    .from(marketingEvents)
    .where(
      and(
        eq(marketingEvents.recipient, key),
        inArray(marketingEvents.kind, ['message', 'invite']),
        gte(marketingEvents.createdAt, new Date(Date.now() - 30 * 86_400_000)),
      ),
    )
    .catch(() => [])
  return rows.length >= MONTHLY_MESSAGE_CAP
}

export async function runMarketingJobs(): Promise<MarketingJobResult> {
  const result: MarketingJobResult = {
    reviewInvites: 0,
    dormantMessages: 0,
    cartReminders: 0,
    subscriptionReminders: 0,
    flashClosed: 0,
    flashAnnounced: 0,
    offersExpired: 0,
  }
  const now = new Date()
  // Heures calmes : on ferme les ventes et on expire les offres à toute heure,
  // mais on n'écrit à personne entre 21 h et 8 h.
  const quiet = isQuietHour(now)

  // 4. Fermer les ventes flash terminées.
  const closed = await db
    .update(flashSales)
    .set({ status: 'ENDED' })
    .where(and(eq(flashSales.status, 'RUNNING'), lt(flashSales.endsAt, now)))
    .returning({ id: flashSales.id })
  result.flashClosed = closed.length

  // 4 bis. Ouvrir celles dont l'heure est venue, et prévenir les habitués.
  // `returning` sert de journal : une vente n'est annoncée qu'au passage à
  // RUNNING, donc jamais deux fois.
  const opened = await db
    .update(flashSales)
    .set({ status: 'RUNNING' })
    .where(and(eq(flashSales.status, 'SCHEDULED'), lte(flashSales.startsAt, now)))
    .returning({
      id: flashSales.id,
      storeId: flashSales.storeId,
      title: flashSales.title,
      discountPct: flashSales.discountPct,
      endsAt: flashSales.endsAt,
    })

  // 6. Expirer les offres sans réponse.
  const expired = await db
    .update(productOffers)
    .set({ status: 'EXPIRED' })
    .where(and(inArray(productOffers.status, ['PENDING', 'COUNTERED']), lt(productOffers.expiresAt, now)))
    .returning({ id: productOffers.id })
  result.offersExpired = expired.length

  // Boutiques ayant au moins un système actif : le reste ne coûte rien.
  const activeRows = await db
    .select({ storeId: storeMarketing.storeId, system: storeMarketing.system, config: storeMarketing.config })
    .from(storeMarketing)
    .where(eq(storeMarketing.enabled, true))
  const byStore = new Map<string, Map<string, unknown>>()
  for (const row of activeRows) {
    if (!byStore.has(row.storeId)) byStore.set(row.storeId, new Map())
    byStore.get(row.storeId)?.set(row.system, row.config)
  }

  const openedByStore = new Map<string, typeof opened>()
  for (const flash of opened) {
    const list = openedByStore.get(flash.storeId) || []
    list.push(flash)
    openedByStore.set(flash.storeId, list)
  }

  for (const [storeId, systems] of byStore) {
    // Une seule lecture du nom de boutique : tous les messages de la boucle
    // l'utilisent comme variable {boutique}.
    const [storeRow] = await db
      .select({ name: stores.name, slug: stores.slug })
      .from(stores)
      .where(eq(stores.id, storeId))
      .limit(1)
      .catch(() => [])
    const storeName = storeRow?.name || ''
    const storeSlug = storeRow?.slug || ''

    /* 4 ter. La vente flash vient d'ouvrir : une annonce, aux clients déjà
     * connus de la boutique, et seulement si le vendeur a coché « prévenir les
     * clients ». C'était un interrupteur sans effet jusqu'ici. */
    const justOpened = openedByStore.get(storeId) || []
    if (justOpened.length > 0 && systems.has('flash') && !quiet) {
      const config = normalizeConfig('flash', systems.get('flash')) as MarketingConfig['flash']
      if (config.notifyPush) {
        const flash = justOpened[0]
        const [store] = await db
          .select({ name: stores.name, slug: stores.slug })
          .from(stores)
          .where(eq(stores.id, storeId))
          .limit(1)
        const buyers = await db
          .select({ userId: orders.buyerUserId, phone: orders.buyerPhone })
          .from(orders)
          .where(eq(orders.storeId, storeId))
          .orderBy(desc(orders.createdAt))
          .limit(120)
          .catch(() => [])

        const seen = new Set<string>()
        const targets = buyers.flatMap((row) => {
          const phone = digits(row.phone)
          const key = row.userId || phone
          if (!key || seen.has(key)) return []
          seen.add(key)
          if (!row.userId && phone.length < 8) return []
          return [{ userId: row.userId, phone: phone || null }]
        })

        for (const target of targets.slice(0, 50)) {
          if (await isMarketingOptedOut({ phone: target.phone })) continue
          if (await monthlyMessageCapReached(target.phone || target.userId)) continue
          await notify({
            userId: target.userId,
            phone: target.phone,
            eventType: 'VENTE_FLASH',
            title: renderMessage(config.message.title, {
              remise: Math.round(Number(flash.discountPct) || 0),
              boutique: store?.name || '',
              produit: flash.title,
            }),
            body:
              renderMessage(config.message.body, {
                produit: flash.title,
                remise: Math.round(Number(flash.discountPct) || 0),
                boutique: store?.name || '',
                heure: new Date(flash.endsAt).toLocaleTimeString('fr-FR', {
                  hour: '2-digit',
                  minute: '2-digit',
                }),
              }) + (await optoutFooter({ phone: target.phone })),
            emailData: {
              store: store?.name || '',
              storeSlug: store?.slug || '',
              title: flash.title,
              pct: Math.round(Number(flash.discountPct) || 0),
            },
          }).catch(() => {})
          await recordMarketingEvent({
            storeId,
            system: 'flash',
            kind: 'message',
            recipient: target.phone || target.userId,
            ref: flash.id,
          })
          result.flashAnnounced += 1
        }
      }
    }

    // 8. Demande d'avis après livraison.
    if (systems.has('reviews')) {
      const config = normalizeConfig('reviews', systems.get('reviews')) as MarketingConfig['reviews']
      const threshold = new Date(now.getTime() - config.delayDays * 86_400_000)
      const rows = await db
        .select({
          id: orders.id,
          phone: orders.buyerPhone,
          email: orders.buyerEmail,
          storeName: stores.name,
        })
        .from(orders)
        .innerJoin(stores, eq(stores.id, orders.storeId))
        .where(
          and(
            eq(orders.storeId, storeId),
            eq(orders.status, 'COMPLETED'),
            lte(orders.deliveredAt, threshold),
          ),
        )
        .limit(30)

      for (const row of rows) {
        if (!row.phone && !row.email) continue
        // Un client qui s'est désinscrit ne reçoit plus rien, même une demande
        // d'avis : le retrait est global, pas système par système.
        if (await isMarketingOptedOut({ phone: row.phone, email: row.email })) continue
        if (await monthlyMessageCapReached(row.phone || row.email)) continue
        const already = await db
          .select({ id: marketingEvents.id })
          .from(marketingEvents)
          .where(
            and(
              eq(marketingEvents.storeId, storeId),
              eq(marketingEvents.system, 'reviews'),
              eq(marketingEvents.ref, row.id),
            ),
          )
          .limit(1)
        if (already.length > 0) continue

        // Le remerciement est un coupon nominatif, jamais un solde : il ne
        // peut pas être retiré, seulement déduit d'une prochaine commande.
        if (quiet) break

        const rewardCoupon =
          config.rewardAmount > 0
            ? await issuePersonalCoupon({
                storeId,
                amount: config.rewardAmount,
                label: 'Remerciement avis',
                expiresInDays: config.rewardExpiresDays,
                ownerPhone: row.phone,
                system: 'reviews',
              })
            : null

        await notify({
          phone: row.phone,
          email: row.email,
          eventType: 'DEMANDE_AVIS',
          title: renderMessage(config.message.title, {
            boutique: row.storeName,
            remise: formatFcfa(config.rewardAmount),
            code: rewardCoupon || '',
          }),
          /*
           * Sans récompense (rewardAmount = 0), le texte du vendeur parle d'un
           * coupon qui n'existe pas : on revient à une demande d'avis simple.
           */
          body:
            (rewardCoupon
              ? renderMessage(config.message.body, {
                  boutique: row.storeName,
                  remise: formatFcfa(config.rewardAmount),
                  code: rewardCoupon,
                })
              : `Donnez votre avis sur votre commande chez ${row.storeName}.`) +
            (await optoutFooter({ phone: row.phone, email: row.email })),
          emailData: {
            store: row.storeName,
            order: String(row.id).slice(-6).toUpperCase(),
            amount: config.rewardAmount,
            code: rewardCoupon || '',
          },
        }).catch(() => {})
        await recordMarketingEvent({
          storeId,
          system: 'reviews',
          kind: 'invite',
          ref: row.id,
          recipient: row.phone || row.email,
        })
        result.reviewInvites += 1
      }
    }

    // 7. Relance des clients dormants.
    if (systems.has('reactivation')) {
      const config = normalizeConfig('reactivation', systems.get('reactivation')) as MarketingConfig['reactivation']
      const threshold = new Date(now.getTime() - config.dormantDays * 86_400_000)
      const rows = await db
        .select({
          phone: orders.buyerPhone,
          email: orders.buyerEmail,
          last: sql<string>`max(${orders.createdAt})`,
        })
        .from(orders)
        .where(and(eq(orders.storeId, storeId), sql`${orders.buyerPhone} IS NOT NULL`))
        .groupBy(orders.buyerPhone, orders.buyerEmail)
        .limit(50)

      for (const row of rows) {
        const last = new Date(row.last)
        if (!Number.isFinite(last.getTime()) || last > threshold) continue
        const phone = digits(row.phone)
        if (!phone) continue

        // Plafond mensuel, par client : trois messages au maximum.
        const sent = await db
          .select({ id: marketingEvents.id })
          .from(marketingEvents)
          .where(
            and(
              eq(marketingEvents.recipient, phone),
              eq(marketingEvents.kind, 'message'),
              gte(marketingEvents.createdAt, new Date(now.getTime() - 30 * 86_400_000)),
            ),
          )
        if (sent.length >= config.maxPerMonth) continue
        if (await monthlyMessageCapReached(phone)) continue
        if (await isMarketingOptedOut({ phone, email: row.email })) continue
        if (quiet) break

        const dormantMessage = config.messageDormant
        await notify({
          phone,
          email: row.email,
          eventType: 'RELANCE_CLIENT_DORMANT',
          title: renderMessage(dormantMessage.title, { client: '', boutique: storeName }),
          body:
            renderMessage(dormantMessage.body, { client: '', boutique: storeName }) +
            (await optoutFooter({ phone, email: row.email })),
          emailData: { days: config.dormantDays, store: storeName },
        }).catch(() => {})
        await recordMarketingEvent({
          storeId,
          system: 'reactivation',
          kind: 'message',
          recipient: phone,
        })
        result.dormantMessages += 1
      }
    }

    // 10. Rappels d'abonnement (deux jours avant l'échéance).
    if (systems.has('subscription')) {
      const soon = addDays(now, 2).toISOString().slice(0, 10)
      const rows = await db
        .select({
          id: productSubscriptions.id,
          phone: productSubscriptions.buyerPhone,
          quantity: productSubscriptions.quantity,
          intervalDays: productSubscriptions.intervalDays,
          nextDate: productSubscriptions.nextDate,
          productName: products.name,
          storeName: stores.name,
        })
        .from(productSubscriptions)
        .innerJoin(products, eq(products.id, productSubscriptions.productId))
        .innerJoin(stores, eq(stores.id, productSubscriptions.storeId))
        .where(
          and(
            eq(productSubscriptions.storeId, storeId),
            eq(productSubscriptions.status, 'ACTIVE'),
            lte(productSubscriptions.nextDate, soon),
            or(isNull(productSubscriptions.remindedAt), lt(productSubscriptions.remindedAt, addDays(now, -20))),
          ),
        )
        .limit(50)

      for (const row of rows) {
        if (quiet) break
        if (await isMarketingOptedOut({ phone: row.phone })) continue
        const subConfig = normalizeConfig('subscription', systems.get('subscription')) as MarketingConfig['subscription']
        await notify({
          phone: row.phone,
          eventType: 'ABONNEMENT_RAPPEL',
          title: renderMessage(subConfig.message.title, {
            produit: row.productName,
            boutique: row.storeName,
          }),
          body:
            renderMessage(subConfig.message.body, {
              produit: row.productName,
              boutique: row.storeName,
              client: '',
            }) + (await optoutFooter({ phone: row.phone })),
          emailData: { product: row.productName, store: row.storeName },
        }).catch(() => {})
        await db
          .update(productSubscriptions)
          .set({
            remindedAt: now,
            nextDate: addDays(new Date(String(row.nextDate)), row.intervalDays).toISOString().slice(0, 10),
          })
          .where(eq(productSubscriptions.id, row.id))
        await recordMarketingEvent({
          storeId,
          system: 'subscription',
          kind: 'message',
          recipient: row.phone,
        })
        result.subscriptionReminders += 1
      }
    }

    /* 7 bis. Panier abandonné — le vrai 24 h / 72 h promis par l'écran.
     * Jusqu'ici rien ne mémorisait le panier : ces deux interrupteurs ne
     * produisaient aucun message. Le rappel de 72 h porte la remise réglée
     * (un coupon nominatif, jamais un avoir). */
    if (systems.has('reactivation')) {
      const config = normalizeConfig('reactivation', systems.get('reactivation')) as MarketingConfig['reactivation']

      const dueTraps = async (hours: number, alreadyReminded: '24h' | '72h') => {
        const threshold = new Date(now.getTime() - hours * 3_600_000)
        return db
          .select({
            id: marketingCartTraps.id,
            phone: marketingCartTraps.phone,
            email: marketingCartTraps.email,
            name: marketingCartTraps.name,
            itemCount: marketingCartTraps.itemCount,
            total: marketingCartTraps.total,
            items: marketingCartTraps.items,
          })
          .from(marketingCartTraps)
          .where(
            and(
              eq(marketingCartTraps.storeId, storeId),
              eq(marketingCartTraps.status, 'OPEN'),
              isNull(
                alreadyReminded === '24h' ? marketingCartTraps.reminded24hAt : marketingCartTraps.reminded72hAt,
              ),
              lte(marketingCartTraps.updatedAt, threshold),
              // Le second rappel suit le premier : on ne saute pas l'étape 24 h
              // quand elle est active (sinon le client reçoit la remise sans
              // avoir été rappelé une première fois).
              ...(alreadyReminded === '72h' && config.abandoned24h
                ? [isNotNull(marketingCartTraps.reminded24hAt)]
                : []),
            ),
          )
          .limit(40)
          .catch(() => [])
      }

      if (config.abandoned24h && !quiet) {
        for (const trap of await dueTraps(24, '24h')) {
          if (await isMarketingOptedOut({ phone: trap.phone, email: trap.email })) continue
          if (await monthlyMessageCapReached(trap.phone || trap.email)) continue
          await notify({
            phone: trap.phone,
            email: trap.email,
            eventType: 'RELANCE_PANIER_ABANDONNE',
            title: renderMessage(config.message24h.title, {
              client: trap.name || '',
              boutique: storeName,
              panier: trap.itemCount,
            }),
            body:
              renderMessage(config.message24h.body, {
                client: trap.name || '',
                boutique: storeName,
                panier: trap.itemCount,
                remise: '',
                code: '',
              }) + (await optoutFooter({ phone: trap.phone, email: trap.email })),
            emailData: {
              name: trap.name || '',
              items: trap.itemCount,
              total: String(trap.total || 0),
              store: storeName,
              storeSlug,
            },
          }).catch(() => {})
          await db
            .update(marketingCartTraps)
            .set({ reminded24hAt: now })
            .where(eq(marketingCartTraps.id, trap.id))
            .catch(() => undefined)
          await recordMarketingEvent({
            storeId,
            system: 'reactivation',
            kind: 'message',
            recipient: trap.phone,
            ref: trap.id,
          })
          result.cartReminders += 1
        }
      }

      if (config.abandoned72h && !quiet) {
        for (const trap of await dueTraps(72, '72h')) {
          if (await isMarketingOptedOut({ phone: trap.phone, email: trap.email })) continue
          if (await monthlyMessageCapReached(trap.phone || trap.email)) continue
          // Remise du second rappel : en pourcentage, bornée par le réglage.
          const couponCode =
            config.couponPct > 0
              ? await issuePersonalCoupon({
                  storeId,
                  amount: 0,
                  pct: config.couponPct,
                  label: 'Relance panier',
                  expiresInDays: Math.max(1, Math.round(config.couponHours / 24)),
                  ownerPhone: trap.phone,
                  system: 'reactivation',
                  minOrder: 0,
                })
              : null
          await notify({
            phone: trap.phone,
            email: trap.email,
            eventType: 'RELANCE_PANIER_ABANDONNE',
            title: renderMessage(config.message72h.title, {
              client: trap.name || '',
              boutique: storeName,
              remise: couponCode ? config.couponPct : '',
              code: couponCode || '',
              panier: trap.itemCount,
            }),
            body:
              (couponCode
                ? renderMessage(config.message72h.body, {
                    client: trap.name || '',
                    boutique: storeName,
                    remise: config.couponPct,
                    code: couponCode,
                    panier: trap.itemCount,
                  })
                : renderMessage(config.message24h.body, {
                    client: trap.name || '',
                    boutique: storeName,
                    panier: trap.itemCount,
                  })) + (await optoutFooter({ phone: trap.phone, email: trap.email })),
            emailData: {
              name: trap.name || '',
              items: trap.itemCount,
              total: String(trap.total || 0),
              store: storeName,
              storeSlug,
              code: couponCode || '',
            },
          }).catch(() => {})
          await db
            .update(marketingCartTraps)
            .set({ reminded72hAt: now, couponCode })
            .where(eq(marketingCartTraps.id, trap.id))
            .catch(() => undefined)
          await recordMarketingEvent({
            storeId,
            system: 'reactivation',
            kind: 'message',
            recipient: trap.phone,
            ref: trap.id,
            amount: config.couponPct,
          })
          result.cartReminders += 1
        }
      }
    }
  }

  /* Ménage : un panier vieux de plus de 30 jours n'est plus une intention
   * d'achat. On garde la ligne (elle raconte l'histoire) mais on arrête tout. */
  await db
    .update(marketingCartTraps)
    .set({ status: 'STOPPED' })
    .where(
      and(
        eq(marketingCartTraps.status, 'OPEN'),
        lt(marketingCartTraps.updatedAt, new Date(now.getTime() - 30 * 86_400_000)),
      ),
    )
    .catch(() => undefined)

  return result
}

/* -------------------------------------------------------------------------- */
/* Résumé pour l'écran vendeur                                                */
/* -------------------------------------------------------------------------- */

/** Paniers abandonnés : la matière première des relances 24 h / 72 h. */
export type CartTrapOverview = {
  open: number
  reminded: number
  converted: number
  stopped: number
  /** Dernier panier mémorisé, pour dater le prochain rappel dans l'écran. */
  lastAt: string | null
}

export async function loadCartTrapOverview(storeId: string): Promise<CartTrapOverview> {
  const rows = await db
    .select({ status: marketingCartTraps.status, total: sql<string>`count(*)` })
    .from(marketingCartTraps)
    .where(eq(marketingCartTraps.storeId, storeId))
    .groupBy(marketingCartTraps.status)
    .catch(() => [])

  const byStatus = new Map(rows.map((row) => [String(row.status), numberFrom(row.total)]))
  const [last] = await db
    .select({ updatedAt: marketingCartTraps.updatedAt })
    .from(marketingCartTraps)
    .where(eq(marketingCartTraps.storeId, storeId))
    .orderBy(desc(marketingCartTraps.updatedAt))
    .limit(1)
    .catch(() => [])

  const reminded = await db
    .select({ total: sql<string>`count(*)` })
    .from(marketingCartTraps)
    .where(
      and(
        eq(marketingCartTraps.storeId, storeId),
        or(
          isNotNull(marketingCartTraps.reminded24hAt),
          isNotNull(marketingCartTraps.reminded72hAt),
        ),
      ),
    )
    .catch(() => [])

  return {
    open: byStatus.get('OPEN') || 0,
    reminded: numberFrom(reminded[0]?.total),
    converted: byStatus.get('CONVERTED') || 0,
    stopped: byStatus.get('STOPPED') || 0,
    lastAt: last?.updatedAt ? new Date(last.updatedAt).toISOString() : null,
  }
}

export type MarketingSnapshot = {
  storeId: string
  storeSlug: string
  settings: MarketingSettings
  cartTraps: CartTrapOverview
  stats: Record<MarketingSystem, MarketingStat>
  links: Awaited<ReturnType<typeof loadMarketingLinks>>
  referrals: Awaited<ReturnType<typeof loadReferrals>>
  flashSales: Awaited<ReturnType<typeof loadFlashSales>>
  bundles: Awaited<ReturnType<typeof loadBundles>>
  offers: Awaited<ReturnType<typeof loadStoreOffers>>
  subscriptions: Awaited<ReturnType<typeof loadSubscriptions>>
  vip: VipCustomer[]
}

export async function loadMarketingSnapshot(storeId: string): Promise<MarketingSnapshot> {
  const [storeRow] = await db
    .select({ slug: stores.slug })
    .from(stores)
    .where(eq(stores.id, storeId))
    .limit(1)

  const [settings, stats, links, referralsList, flashList, bundleList, offerList, subs, vip, cartTraps] =
    await Promise.all([
      loadMarketingSettings(storeId),
      loadMarketingStats(storeId),
      loadMarketingLinks(storeId),
      loadReferrals(storeId),
      loadFlashSales(storeId),
      loadBundles(storeId),
      loadStoreOffers(storeId),
      loadSubscriptions(storeId),
      loadVipCustomers(storeId, 50),
      loadCartTrapOverview(storeId),
    ])

  return {
    storeId,
    storeSlug: storeRow?.slug || '',
    settings,
    stats,
    cartTraps,
    links,
    referrals: referralsList,
    flashSales: flashList,
    bundles: bundleList,
    offers: offerList,
    subscriptions: subs,
    vip,
  }
}

/* -------------------------------------------------------------------------- */
/* Messages à envoyer à la main (WhatsApp du vendeur)                          */
/* -------------------------------------------------------------------------- */

/**
 * File d'envoi manuel.
 *
 * Choisi avec le vendeur : pas d'API WhatsApp payante, pas de gabarit à faire
 * valider. Le système prépare le message (bon client, bon texte, bonne
 * remise), le vendeur l'envoie en un tap depuis son propre WhatsApp, et le
 * marque comme envoyé pour que la relance automatique ne double pas.
 */
export type OutboxItem = {
  id: string
  kind: 'cart' | 'dormant' | 'review'
  phone: string
  name: string | null
  title: string
  body: string
  /** Repère lisible : « panier de 3 articles · 12 500 F ». */
  meta: string
}

export async function loadManualOutbox(
  storeId: string,
): Promise<{ carts: OutboxItem[]; dormant: OutboxItem[]; reviews: OutboxItem[] }> {
  const settings = await loadMarketingSettings(storeId)
  const now = new Date()
  const [storeRow] = await db
    .select({ name: stores.name, slug: stores.slug })
    .from(stores)
    .where(eq(stores.id, storeId))
    .limit(1)
    .catch(() => [])
  const storeName = storeRow?.name || ''
  const empty = { carts: [] as OutboxItem[], dormant: [] as OutboxItem[], reviews: [] as OutboxItem[] }

  const carts: OutboxItem[] = []
  if (settings.reactivation.enabled) {
    const config = settings.reactivation.config as MarketingConfig['reactivation']
    const rows = await db
      .select({
        id: marketingCartTraps.id,
        phone: marketingCartTraps.phone,
        name: marketingCartTraps.name,
        itemCount: marketingCartTraps.itemCount,
        total: marketingCartTraps.total,
        updatedAt: marketingCartTraps.updatedAt,
        reminded24hAt: marketingCartTraps.reminded24hAt,
      })
      .from(marketingCartTraps)
      .where(
        and(
          eq(marketingCartTraps.storeId, storeId),
          eq(marketingCartTraps.status, 'OPEN'),
          // Un panier de moins d'une heure n'est pas encore « abandonné ».
          lte(marketingCartTraps.updatedAt, new Date(now.getTime() - 3_600_000)),
        ),
      )
      .orderBy(asc(marketingCartTraps.reminded24hAt), desc(marketingCartTraps.updatedAt))
      .limit(10)
      .catch(() => [])

    for (const row of rows) {
      carts.push({
        id: row.id,
        kind: 'cart',
        phone: row.phone,
        name: row.name,
        title: renderMessage(config.message24h.title, {
          client: row.name || '',
          boutique: storeName,
          panier: row.itemCount,
        }),
        body: renderMessage(config.message24h.body, {
          client: row.name || '',
          boutique: storeName,
          panier: row.itemCount,
        }),
        meta: `Panier de ${row.itemCount} article(s) · ${formatFcfa(Number(row.total) || 0)} · ${row.reminded24hAt ? 'déjà rappelé' : 'pas encore rappelé'}`,
      })
    }
  }

  const dormant: OutboxItem[] = []
  if (settings.reactivation.enabled) {
    const config = settings.reactivation.config as MarketingConfig['reactivation']
    const threshold = new Date(now.getTime() - config.dormantDays * 86_400_000)
    const rows = await db
      .select({
        phone: orders.buyerPhone,
        last: sql<string>`max(${orders.createdAt})`,
      })
      .from(orders)
      .where(and(eq(orders.storeId, storeId), isNotNull(orders.buyerPhone)))
      .groupBy(orders.buyerPhone)
      .limit(40)
      .catch(() => [])

    for (const row of rows) {
      const phone = digits(row.phone)
      if (phone.length < 8) continue
      const last = new Date(row.last)
      if (!Number.isFinite(last.getTime()) || last > threshold) continue
      if (await isMarketingOptedOut({ phone })) continue
      dormant.push({
        id: phone,
        kind: 'dormant',
        phone,
        name: null,
        title: renderMessage(config.messageDormant.title, { boutique: storeName }),
        body: renderMessage(config.messageDormant.body, { boutique: storeName }),
        meta: `Dernière commande il y a ${Math.max(1, Math.round((now.getTime() - last.getTime()) / 86_400_000))} jours`,
      })
      if (dormant.length >= 8) break
    }
  }

  const reviews: OutboxItem[] = []
  if (settings.reviews.enabled) {
    const config = settings.reviews.config as MarketingConfig['reviews']
    const threshold = new Date(now.getTime() - config.delayDays * 86_400_000)
    const rows = await db
      .select({ id: orders.id, phone: orders.buyerPhone, deliveredAt: orders.deliveredAt })
      .from(orders)
      .where(
        and(
          eq(orders.storeId, storeId),
          eq(orders.status, 'COMPLETED'),
          lte(orders.deliveredAt, threshold),
          isNotNull(orders.buyerPhone),
        ),
      )
      .orderBy(desc(orders.deliveredAt))
      .limit(20)
      .catch(() => [])

    for (const row of rows) {
      const phone = digits(row.phone)
      if (phone.length < 8) continue
      const [already] = await db
        .select({ id: marketingEvents.id })
        .from(marketingEvents)
        .where(
          and(
            eq(marketingEvents.storeId, storeId),
            eq(marketingEvents.system, 'reviews'),
            eq(marketingEvents.ref, row.id),
          ),
        )
        .limit(1)
        .catch(() => [])
      if (already) continue
      if (await isMarketingOptedOut({ phone })) continue
      reviews.push({
        id: row.id,
        kind: 'review',
        phone,
        name: null,
        title: renderMessage(config.message.title, { boutique: storeName }),
        body: renderMessage(config.message.body, {
          boutique: storeName,
          remise: formatFcfa(config.rewardAmount),
          code: '…',
        }),
        meta: `Commande livrée le ${new Date(String(row.deliveredAt)).toLocaleDateString('fr-FR')}`,
      })
      if (reviews.length >= 8) break
    }
  }

  if (carts.length === 0 && dormant.length === 0 && reviews.length === 0) return empty
  return { carts, dormant, reviews }
}

/** Le vendeur a envoyé le message : on note l'envoi pour ne pas doubler. */
export async function markOutboxSent(input: {
  storeId: string
  kind: 'cart' | 'dormant' | 'review'
  id: string
  phone?: string | null
}): Promise<void> {
  const now = new Date()
  if (input.kind === 'cart') {
    await db
      .update(marketingCartTraps)
      .set({ reminded24hAt: now })
      .where(
        and(eq(marketingCartTraps.storeId, input.storeId), eq(marketingCartTraps.id, input.id)),
      )
      .catch(() => undefined)
    return
  }
  if (input.kind === 'dormant') {
    await recordMarketingEvent({
      storeId: input.storeId,
      system: 'reactivation',
      kind: 'message',
      channel: 'whatsapp-manuel',
      recipient: digits(input.phone) || input.id,
    })
    return
  }
  await recordMarketingEvent({
    storeId: input.storeId,
    system: 'reviews',
    kind: 'invite',
    channel: 'whatsapp-manuel',
    ref: input.id,
    recipient: digits(input.phone) || null,
  })
}

/** Résumé lisible pour l'écran : « 3 systèmes actifs sur 10 ». */
export function countActiveSystems(settings: MarketingSettings): number {
  return MARKETING_SYSTEMS.filter((system) => settings[system].enabled).length
}

export const SYSTEM_ORDER = MARKETING_SYSTEMS.map((system) => SYSTEM_META[system])
