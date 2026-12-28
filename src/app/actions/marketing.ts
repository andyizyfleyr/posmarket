'use server'

/**
 * Marketing vendeur — actions serveur.
 *
 * Deux familles :
 *  - côté vendeur : réglages, ventes flash, packs, réponses aux offres,
 *    abonnements, liens de partage (toutes derrière `requireStoreAccess`) ;
 *  - côté acheteur : proposer un prix, s'abonner, venir d'un lien de parrainage
 *    (publiques, mais limitées en débit et bornées côté serveur).
 *
 * Aucune action n'accepte un montant de remise venant du navigateur : les
 * valeurs sont des **paramètres de règle** (pourcentage, seuil), relus et
 * bornés par `normalizeConfig`.
 */

import { revalidatePath } from 'next/cache'
import { and, eq, inArray } from 'drizzle-orm'
import { db } from '@/db'
import { products, stores } from '@/db/schema'
import { requireStoreAccess } from '@/lib/authorization'
import { getCurrentSession } from '@/app/actions/session'
import { getClientIp, rateLimit } from '@/lib/rate-limit'
import {
  answerProductOffer,
  createBundle,
  ensureOptoutToken,
  loadManualOutbox,
  markOutboxSent,
  optoutUrl,
  confirmOptout,
  recordCartTrap,
  recordOptout,
  revokeOptout,
  loadOptoutByToken,
  createFlashSale,
  createProductOffer,
  createProductSubscription,
  ensureMarketingLink,
  ensureReferralCode,
  loadMarketingSettings,
  loadMarketingSnapshot,
  recordMarketingEvent,
  recordMarketingVisit,
  registerReferral,
  saveMarketingSystem,
  setBundleActive,
  setFlashSaleStatus,
  setSubscriptionStatus,
  loadActiveFlashForProduct,
  loadActiveStoreFlash,
  loadBundleSuggestions,
} from '@/lib/marketing-server'
import {
  isMarketingSystem,
  normalizeConfig,
  type MarketingConfig,
  type MarketingSystem,
} from '@/constants/marketing'
import { resolveCurrentStoreId } from '@/lib/current-store'

const refresh = (storeId: string) => {
  try {
    revalidatePath('/settings')
    revalidatePath('/dashboard')
    revalidatePath('/orders')
    revalidatePath(`/store`, 'page')
    if (storeId) revalidatePath('/store', 'layout')
  } catch {
    // Un cache non purgé ne doit pas faire échouer un enregistrement réussi.
  }
}

/* -------------------------------------------------------------------------- */
/* Vendeur : lecture                                                          */
/* -------------------------------------------------------------------------- */

export async function getMarketingSnapshotAction(storeId?: string) {
  const targetStoreId = storeId || (await resolveCurrentStoreId())
  if (!targetStoreId) return { success: false as const, error: 'Aucune boutique sélectionnée.' }
  const access = await requireStoreAccess(targetStoreId)
  if (!access.ok) return { success: false as const, error: access.error }
  const snapshot = await loadMarketingSnapshot(targetStoreId)
  return { success: true as const, snapshot }
}

export async function getMarketingProductsAction(storeId?: string) {
  const targetStoreId = storeId || (await resolveCurrentStoreId())
  if (!targetStoreId) return { success: false as const, error: 'Aucune boutique sélectionnée.' }
  const access = await requireStoreAccess(targetStoreId)
  if (!access.ok) return { success: false as const, error: access.error }
  const rows = await db
    .select({ id: products.id, name: products.name, price: products.price })
    .from(products)
    .where(eq(products.storeId, targetStoreId))
    .limit(200)
  return {
    success: true as const,
    products: rows.map((row) => ({
      id: row.id,
      name: row.name,
      price: Number(row.price) || 0,
    })),
  }
}

/* -------------------------------------------------------------------------- */
/* Vendeur : réglages                                                         */
/* -------------------------------------------------------------------------- */

export async function saveMarketingSystemAction(input: {
  storeId?: string
  system: MarketingSystem
  enabled: boolean
  config: unknown
}) {
  const storeId = input.storeId || (await resolveCurrentStoreId())
  if (!storeId) return { success: false as const, error: 'Aucune boutique sélectionnée.' }
  if (!isMarketingSystem(input.system)) return { success: false as const, error: 'Système inconnu.' }
  const access = await requireStoreAccess(storeId)
  if (!access.ok) return { success: false as const, error: access.error }

  try {
    const state = await saveMarketingSystem({
      storeId,
      system: input.system,
      enabled: Boolean(input.enabled),
      config: normalizeConfig(input.system, input.config),
    })
    await recordMarketingEvent({
      storeId,
      system: input.system,
      kind: input.enabled ? 'enabled' : 'disabled',
    })
    refresh(storeId)
    return { success: true as const, state }
  } catch (error) {
    console.error('[marketing] enregistrement du réglage', error)
    return { success: false as const, error: 'Impossible d’enregistrer ce réglage.' }
  }
}

/* -------------------------------------------------------------------------- */
/* Vendeur : vitrine partageable                                              */
/* -------------------------------------------------------------------------- */

export async function createShareLinkAction(input: { storeId?: string; channel: string }) {
  const storeId = input.storeId || (await resolveCurrentStoreId())
  if (!storeId) return { success: false as const, error: 'Aucune boutique sélectionnée.' }
  const access = await requireStoreAccess(storeId)
  if (!access.ok) return { success: false as const, error: access.error }

  const [store] = await db
    .select({ slug: stores.slug })
    .from(stores)
    .where(eq(stores.id, storeId))
    .limit(1)
  if (!store?.slug) return { success: false as const, error: 'Votre boutique n’a pas encore d’adresse.' }

  try {
    const link = await ensureMarketingLink(storeId, input.channel)
    refresh(storeId)
    return { success: true as const, link: { ...link, url: `/store/${store.slug}?s=${link.code}` } }
  } catch {
    return { success: false as const, error: 'Impossible de créer ce lien.' }
  }
}

/** Lien de parrainage du client connecté (ou d'un numéro donné). */
export async function createReferralLinkAction(input: { storeId?: string; phone?: string }) {
  const storeId = input.storeId || (await resolveCurrentStoreId())
  if (!storeId) return { success: false as const, error: 'Aucune boutique sélectionnée.' }
  const access = await requireStoreAccess(storeId)
  if (!access.ok) return { success: false as const, error: access.error }

  const { user } = await getCurrentSession()
  const [store] = await db
    .select({ slug: stores.slug })
    .from(stores)
    .where(eq(stores.id, storeId))
    .limit(1)
  if (!store?.slug) return { success: false as const, error: 'Votre boutique n’a pas encore d’adresse.' }

  try {
    const code = await ensureReferralCode({
      storeId,
      phone: input.phone,
      userId: user?.id || null,
      name: null,
    })
    return {
      success: true as const,
      code: code.code,
      url: `/store/${store.slug}?p=${code.code}`,
    }
  } catch (error) {
    return {
      success: false as const,
      error: error instanceof Error ? error.message : 'Impossible de créer le code de parrainage.',
    }
  }
}

/** QR code de la vitrine, rendu côté serveur (aucun service externe). */
export async function getShareQrAction(text: string) {
  const { user } = await getCurrentSession()
  if (!user) return { success: false as const, error: 'Session expirée.' }
  const value = String(text || '').trim().slice(0, 400)
  if (!value) return { success: false as const, error: 'Adresse manquante.' }
  try {
    const QRCode = (await import('qrcode')).default
    const dataUrl = await QRCode.toDataURL(value, {
      margin: 1,
      width: 512,
      color: { dark: '#1c1917', light: '#ffffff' },
    })
    return { success: true as const, dataUrl }
  } catch (error) {
    console.error('[marketing] QR code', error)
    return { success: false as const, error: 'Impossible de générer le QR code.' }
  }
}

/* -------------------------------------------------------------------------- */
/* Vendeur : ventes flash                                                     */
/* -------------------------------------------------------------------------- */

export async function createFlashSaleAction(input: {
  storeId?: string
  title: string
  discountPct: number
  startsAt: string
  endsAt: string
  maxItems: number
  productIds: string[]
}) {
  const storeId = input.storeId || (await resolveCurrentStoreId())
  if (!storeId) return { success: false as const, error: 'Aucune boutique sélectionnée.' }
  const access = await requireStoreAccess(storeId)
  if (!access.ok) return { success: false as const, error: access.error }

  const result = await createFlashSale({
    storeId,
    title: input.title,
    discountPct: input.discountPct,
    startsAt: new Date(input.startsAt),
    endsAt: new Date(input.endsAt),
    maxItems: input.maxItems,
    productIds: input.productIds,
  })
  if (!result.ok) return { success: false as const, error: result.error }
  refresh(storeId)
  return { success: true as const, id: result.id }
}

export async function stopFlashSaleAction(input: { storeId?: string; flashId: string }) {
  const storeId = input.storeId || (await resolveCurrentStoreId())
  if (!storeId) return { success: false as const, error: 'Aucune boutique sélectionnée.' }
  const access = await requireStoreAccess(storeId)
  if (!access.ok) return { success: false as const, error: access.error }
  await setFlashSaleStatus(storeId, input.flashId, 'ENDED')
  refresh(storeId)
  return { success: true as const }
}

/* -------------------------------------------------------------------------- */
/* Vendeur : packs                                                            */
/* -------------------------------------------------------------------------- */

export async function createBundleAction(input: {
  storeId?: string
  name: string
  price: number
  productIds: string[]
}) {
  const storeId = input.storeId || (await resolveCurrentStoreId())
  if (!storeId) return { success: false as const, error: 'Aucune boutique sélectionnée.' }
  const access = await requireStoreAccess(storeId)
  if (!access.ok) return { success: false as const, error: access.error }

  const result = await createBundle({
    storeId,
    name: input.name,
    price: input.price,
    productIds: input.productIds,
  })
  if (!result.ok) return { success: false as const, error: result.error }
  refresh(storeId)
  return { success: true as const, id: result.id }
}

export async function toggleBundleAction(input: {
  storeId?: string
  bundleId: string
  active: boolean
}) {
  const storeId = input.storeId || (await resolveCurrentStoreId())
  if (!storeId) return { success: false as const, error: 'Aucune boutique sélectionnée.' }
  const access = await requireStoreAccess(storeId)
  if (!access.ok) return { success: false as const, error: access.error }
  await setBundleActive(storeId, input.bundleId, Boolean(input.active))
  refresh(storeId)
  return { success: true as const }
}

/* -------------------------------------------------------------------------- */
/* Vendeur : offres reçues                                                    */
/* -------------------------------------------------------------------------- */

export async function answerOfferAction(input: {
  storeId?: string
  offerId: string
  action: 'ACCEPT' | 'REFUSE' | 'COUNTER'
  counterAmount?: number
}) {
  const storeId = input.storeId || (await resolveCurrentStoreId())
  if (!storeId) return { success: false as const, error: 'Aucune boutique sélectionnée.' }
  const access = await requireStoreAccess(storeId)
  if (!access.ok) return { success: false as const, error: access.error }
  const result = await answerProductOffer({
    storeId,
    offerId: input.offerId,
    action: input.action,
    counterAmount: input.counterAmount,
  })
  if (!result.ok) return { success: false as const, error: result.error }
  refresh(storeId)
  return { success: true as const }
}

/* -------------------------------------------------------------------------- */
/* Vendeur : abonnements                                                      */
/* -------------------------------------------------------------------------- */

export async function setSubscriptionStatusAction(input: {
  storeId?: string
  subscriptionId: string
  status: 'ACTIVE' | 'PAUSED' | 'CANCELLED'
}) {
  const storeId = input.storeId || (await resolveCurrentStoreId())
  if (!storeId) return { success: false as const, error: 'Aucune boutique sélectionnée.' }
  const access = await requireStoreAccess(storeId)
  if (!access.ok) return { success: false as const, error: access.error }
  await setSubscriptionStatus(storeId, input.subscriptionId, input.status)
  refresh(storeId)
  return { success: true as const }
}

/* -------------------------------------------------------------------------- */
/* Acheteur : lien de parrainage et offre                                     */
/* -------------------------------------------------------------------------- */

/** Un visiteur arrive avec un code de parrainage : on enregistre la piste. */
export async function registerReferralAction(input: {
  storeId: string
  code: string
  phone?: string
  name?: string
  email?: string
}) {
  const ip = await getClientIp()
  const limit = rateLimit(`referral:${ip}`, 20, 60_000)
  if (!limit.ok) return { success: false as const, error: 'Trop de tentatives. Réessayez dans un instant.' }

  const { user } = await getCurrentSession()
  const result = await registerReferral({
    storeId: input.storeId,
    code: input.code,
    phone: input.phone,
    userId: user?.id || null,
    email: input.email || user?.email || null,
  })
  if (!result.ok) {
    const messages: Record<string, string> = {
      'auto-parrainage': 'Vous ne pouvez pas utiliser votre propre code.',
      'code-inconnu': 'Ce code de parrainage n’existe pas.',
      'code-ou-numero-absent': 'Indiquez votre numéro pour profiter du parrainage.',
      'deja-parraine': 'Vous êtes déjà parrainé sur cette boutique.',
      plafond: 'Ce code a atteint son plafond de parrainages pour ce mois.',
    }
    return {
      success: false as const,
      error: messages[result.reason || ''] || 'Parrainage impossible.',
    }
  }
  return { success: true as const }
}

/** Suivi d'une visite venue d'un lien tracé (`?s=CODE`). */
export async function trackShareVisitAction(code: string) {
  const ip = await getClientIp()
  const limit = rateLimit(`share:${ip}`, 60, 60_000)
  if (!limit.ok) return { success: false as const }
  const storeId = await recordMarketingVisit(code)
  if (storeId) {
    await recordMarketingEvent({ storeId, system: 'share', kind: 'visit', channel: 'lien', ref: code })
  }
  return { success: Boolean(storeId) }
}

/** « Proposer un prix » depuis la fiche produit. */
export async function submitOfferAction(input: {
  storeId: string
  productId: string
  amount: number
  phone: string
  name?: string
}) {
  const ip = await getClientIp()
  const limit = rateLimit(`offer:${ip}`, 10, 60 * 60_000)
  if (!limit.ok) return { success: false as const, error: 'Trop d’offres envoyées. Réessayez plus tard.' }

  const { user } = await getCurrentSession()
  const result = await createProductOffer({
    storeId: input.storeId,
    productId: input.productId,
    amount: input.amount,
    phone: input.phone,
    userId: user?.id || null,
  })
  if (!result.ok) return { success: false as const, error: result.error }
  refresh(input.storeId)
  return { success: true as const, token: result.token }
}

/** « Tous les mois » depuis la fiche produit. */
export async function subscribeToProductAction(input: {
  storeId: string
  productId: string
  phone: string
  name?: string
  quantity?: number
  intervalDays?: number
}) {
  const ip = await getClientIp()
  const limit = rateLimit(`subscribe:${ip}`, 10, 60 * 60_000)
  if (!limit.ok) return { success: false as const, error: 'Trop de demandes. Réessayez plus tard.' }

  const { user } = await getCurrentSession()
  const result = await createProductSubscription({
    storeId: input.storeId,
    productId: input.productId,
    phone: input.phone,
    userId: user?.id || null,
    name: input.name || null,
    quantity: input.quantity,
    intervalDays: input.intervalDays,
  })
  if (!result.ok) return { success: false as const, error: result.error }
  return { success: true as const }
}

/* -------------------------------------------------------------------------- */
/* Acheteur : bandeau de la boutique                                          */
/* -------------------------------------------------------------------------- */

export type StoreMarketingBanner = {
  flash: { title: string; discountPct: number; endsAt: string } | null
  tiers: Array<{ min: number; pct: number }>
  freeDeliveryFrom: number
  referralEnabled: boolean
}

/**
 * Ce qui doit être **visible en haut de la boutique** : vente flash en cours,
 * paliers, livraison offerte. Lisible sans compte, limité en débit, et
 * strictement muet si le vendeur n'a rien activé.
 */
export async function getStoreMarketingBannerAction(
  storeId: string,
): Promise<{ success: true; banner: StoreMarketingBanner | null }> {
  const ip = await getClientIp()
  const limit = rateLimit(`store-banner:${ip}`, 120, 60_000)
  if (!limit.ok) return { success: true, banner: null }

  try {
    const settings = await loadMarketingSettings(storeId)
    const flash = settings.flash.enabled ? await loadActiveStoreFlash(storeId) : null
    const tierConfig = settings.tiers.config as MarketingConfig['tiers']
    const tiers = settings.tiers.enabled ? tierConfig.tiers : []
    const freeDeliveryFrom = settings.tiers.enabled ? Number(tierConfig.freeDeliveryFrom) || 0 : 0
    const referralEnabled = settings.referral.enabled

    if (!flash && tiers.length === 0 && freeDeliveryFrom <= 0 && !referralEnabled) {
      return { success: true, banner: null }
    }

    return {
      success: true,
      banner: {
        flash: flash
          ? {
              title: flash.title,
              discountPct: Number(flash.discountPct),
              endsAt: flash.endsAt.toISOString(),
            }
          : null,
        tiers,
        freeDeliveryFrom,
        referralEnabled,
      },
    }
  } catch (error) {
    console.error('[marketing] bandeau boutique', error)
    return { success: true, banner: null }
  }
}

/** QR de la boutique, pour l'acheteur qui veut la partager (aucune saisie libre). */
export async function getStoreQrAction(slug: string) {
  const cleanSlug = String(slug || '').trim().slice(0, 120)
  if (!cleanSlug) return { success: false as const }
  const ip = await getClientIp()
  const limit = rateLimit(`store-qr:${ip}`, 20, 60_000)
  if (!limit.ok) return { success: false as const }

  const [store] = await db
    .select({ slug: stores.slug })
    .from(stores)
    .where(eq(stores.slug, cleanSlug))
    .limit(1)
  if (!store?.slug) return { success: false as const }

  const site = process.env.NEXT_PUBLIC_SITE_URL || 'https://posmarket-eight.vercel.app'
  try {
    const QRCode = (await import('qrcode')).default
    const dataUrl = await QRCode.toDataURL(`${site}/store/${store.slug}`, {
      margin: 1,
      width: 512,
      color: { dark: '#1c1917', light: '#ffffff' },
    })
    return { success: true as const, dataUrl }
  } catch {
    return { success: false as const }
  }
}

/* -------------------------------------------------------------------------- */
/* Vendeur : messages à envoyer soi-même sur WhatsApp                         */
/* -------------------------------------------------------------------------- */

/**
 * File d'envoi manuel : le vendeur envoie le message préparé depuis son propre
 * WhatsApp, en un tap. Aucune API payante, aucun gabarit à faire valider — le
 * message part d'un numéro qui parle déjà à ses clients.
 */
export async function getManualOutboxAction(storeId?: string) {
  const targetStoreId = storeId || (await resolveCurrentStoreId())
  if (!targetStoreId) return { success: false as const, error: 'Aucune boutique sélectionnée.', outbox: null }
  const access = await requireStoreAccess(targetStoreId)
  if (!access.ok) return { success: false as const, error: access.error, outbox: null }

  try {
    const outbox = await loadManualOutbox(targetStoreId)
    return { success: true as const, error: undefined, outbox }
  } catch (error) {
    console.error('[marketing] file d’envoi', error)
    return { success: false as const, error: 'File d’envoi indisponible.', outbox: null }
  }
}

/** Marque un message comme envoyé : la relance automatique ne double pas. */
export async function markOutboxSentAction(input: {
  storeId?: string
  kind: 'cart' | 'dormant' | 'review'
  id: string
  phone?: string | null
}) {
  const targetStoreId = input.storeId || (await resolveCurrentStoreId())
  if (!targetStoreId) return { success: false as const, error: 'Aucune boutique sélectionnée.' }
  const access = await requireStoreAccess(targetStoreId)
  if (!access.ok) return { success: false as const, error: access.error }

  const kind = input.kind
  if (kind !== 'cart' && kind !== 'dormant' && kind !== 'review') {
    return { success: false as const, error: 'Type inconnu.' }
  }
  await markOutboxSent({ storeId: targetStoreId, kind, id: String(input.id), phone: input.phone })
  refresh(targetStoreId)
  return { success: true as const, error: undefined }
}

/* -------------------------------------------------------------------------- */
/* Acheteur : panier abandonné et désinscription                              */
/* -------------------------------------------------------------------------- */

/**
 * Mémorise le panier d'un client qui a laissé son numéro au tunnel.
 *
 * Appelé par le tunnel lui-même, à la saisie du numéro : c'est ce qui rend les
 * rappels 24 h / 72 h possibles. Le serveur décide (système actif, client non
 * désinscrit, panier non vide) ; l'appelant n'obtient qu'un booléen.
 */
export async function recordCartTrapAction(input: {
  storeId: string
  phone?: string | null
  email?: string | null
  name?: string | null
  items: unknown
  total?: number
}): Promise<{ success: boolean; recorded: boolean }> {
  const storeId = String(input?.storeId || '').trim()
  if (!storeId) return { success: false, recorded: false }
  const ip = await getClientIp()
  const limit = rateLimit(`cart-trap:${ip}`, 40, 10 * 60_000)
  if (!limit.ok) return { success: false, recorded: false }

  try {
    const result = await recordCartTrap({
      storeId,
      phone: input.phone,
      email: input.email,
      name: input.name,
      items: input.items,
      total: input.total,
    })
    return { success: true, recorded: result.recorded }
  } catch (error) {
    console.error('[marketing] panier', error)
    return { success: false, recorded: false }
  }
}

/**
 * Lien de désinscription d'un destinataire, pour les messages envoyés à la main.
 *
 * Le jeton créé ici est **inactif** : c'est le clic du client qui coupe les
 * envois, pas l'existence du lien.
 */
export async function createOptoutLinkAction(input: {
  storeId: string
  phone?: string | null
  email?: string | null
}): Promise<{ success: boolean; url: string | null }> {
  const store = String(input?.storeId || '').trim()
  if (!store) return { success: false, url: null }
  const token = await ensureOptoutToken({ phone: input.phone, email: input.email })
  if (!token) return { success: false, url: null }
  return { success: true, url: optoutUrl(token) }
}

/** Lecture publique du retrait : « en attente » ou « confirmé ». */
export async function getOptoutAction(token: string) {
  const row = await loadOptoutByToken(token)
  if (!row) return { success: false as const, optout: null }
  return {
    success: true as const,
    optout: {
      status: row.active ? ('active' as const) : ('pending' as const),
      masked: row.phone
        ? `${row.phone.slice(0, 3)}••••${row.phone.slice(-2)}`
        : row.email
          ? row.email.replace(/^(.).*(@.*)$/, '$1•••$2')
          : '',
    },
  }
}

/** Le client confirme : c'est ce clic qui arrête réellement les messages. */
export async function confirmOptoutAction(token: string) {
  const ok = await confirmOptout(token)
  return { success: ok }
}

/** Annulation d'un retrait (le client change d'avis). */
export async function revokeOptoutAction(token: string) {
  const ok = await revokeOptout(token)
  return { success: ok }
}

/* -------------------------------------------------------------------------- */
/* Acheteur : ce que la fiche produit doit afficher                           */
/* -------------------------------------------------------------------------- */

export type ProductMarketingView = {
  offerEnabled: boolean
  offerMinAmount: number
  offerMinPct: number
  offerMaxDiscountPct: number
  subscriptionEnabled: boolean
  subscriptionPct: number
  /** Articles d'un même pack : « souvent achetés ensemble ». */
  bundleSuggestions: Array<{ productId: string; name: string; price: number }>
  intervalDays: number
  flashPct: number
  flashEndsAt: string | null
  flashTitle: string | null
  vipEarlyAccess: boolean
  tiers: Array<{ min: number; pct: number }>
  freeDeliveryFrom: number
}

/**
 * Lecture publique de ce qui est ouvert sur un article : offre, abonnement,
 * vente flash. Ne révèle aucun secret : ni prix plancher interne du vendeur,
 * ni configuration désactivée.
 */
export async function getProductMarketingAction(
  storeId: string,
  productId: string,
): Promise<{ success: true; view: ProductMarketingView } | { success: false }> {
  try {
    const settings = await loadMarketingSettings(storeId)
    const flash = settings.flash.enabled
      ? await loadActiveFlashForProduct(storeId, productId)
      : null
    const offerConfig = settings.offer.config as MarketingConfig['offer']
    const subConfig = settings.subscription.config as MarketingConfig['subscription']
    const tierConfig = settings.tiers.config as MarketingConfig['tiers']

    const [row] = await db
      .select({ price: products.price })
      .from(products)
      .where(and(eq(products.storeId, storeId), eq(products.id, productId)))
      .limit(1)

    const bundleSuggestions = await loadBundleSuggestions(storeId, productId).catch(() => [])

    return {
      success: true,
      view: {
        offerEnabled:
          settings.offer.enabled && Number(row?.price || 0) >= Number(offerConfig.minAmount),
        offerMinAmount: Number(offerConfig.minAmount) || 0,
        offerMinPct: Number(offerConfig.minPctOfPrice) || 60,
        offerMaxDiscountPct: Number(offerConfig.maxDiscountPct) || 30,
        subscriptionEnabled: settings.subscription.enabled,
        subscriptionPct: Number(subConfig.discountPct) || 0,
        bundleSuggestions,
        intervalDays: Number(subConfig.defaultInterval) || 30,
        flashPct: flash ? Number(flash.discountPct) : 0,
        flashEndsAt: flash ? flash.endsAt.toISOString() : null,
        flashTitle: flash ? flash.title : null,
        vipEarlyAccess: settings.vip.enabled,
        tiers: settings.tiers.enabled ? tierConfig.tiers : [],
        freeDeliveryFrom: settings.tiers.enabled ? Number(tierConfig.freeDeliveryFrom) || 0 : 0,
      },
    }
  } catch (error) {
    console.error('[marketing] fiche produit', error)
    return { success: false }
  }
}
