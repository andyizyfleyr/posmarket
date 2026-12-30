'use server'

/**
 * Fichier des produits digitaux.
 *
 * Le fichier ne transite jamais par la fonction serverless : le navigateur du
 * vendeur reçoit une URL présignée et envoie directement à R2. Le serveur ne
 * voit donc que la clé, qu'il valide (préfixe de la boutique et du produit,
 * objet réellement présent) avant de l'enregistrer.
 */

import { randomBytes } from 'node:crypto'
import { db } from '@/db'
import {
  digitalAvailability,
  digitalBookings,
  digitalBuyerDevices,
  digitalEntitlements,
  digitalLicenseKeys,
  digitalPlans,
  orderItems,
  orders,
  products,
  profiles,
  stores,
  storeStaff,
} from '@/db/schema'
import { and, eq, isNull, or, sql } from 'drizzle-orm'
import { readDigitalOpenStats } from '@/lib/digital-opens'
import { createClient } from '@/utils/supabase/server'
import {
  createDigitalUploadUrl,
  digitalFilePrefix,
  digitalObjectExists,
  isR2Configured,
  sanitizeDigitalFileName,
} from '@/lib/r2'
import { refreshTag } from '@/lib/revalidate'
import { digitalExpiryByStore, sendDigitalAccessEmail } from '@/lib/digital-delivery'
import { resolveOwnedDigital } from '@/lib/digital-ownership'
import { DIGITAL_TOKEN_RE, resolveDigitalAccess } from '@/lib/digital-access'
import { ensureVisitorId } from '@/lib/visitor'
import {
    digitalSellerCopy,
    digitalUsageLabel,
    durationLabel,
    normalizeDigitalKind,
    resolveDigitalCta,
    type DigitalKind,
} from '@/lib/digital-cta'
import { readDigitalQuestions } from '@/lib/digital-questions'
import { readDigitalVariants, sanitizeDigitalVariants } from '@/lib/digital-variants'
import { listBookableSlots } from '@/lib/digital-booking'

/**
 * 200 Mo. La constante vit dans un module ordinaire : un fichier « use server »
 * n'a pas le droit d'exporter autre chose que des fonctions asynchrones, et ce
 * module est maintenant importé aussi par des routes HTTP.
 */
const MAX_DIGITAL_FILE_BYTES = 200 * 1024 * 1024

/** Types refusés : rien qui puisse s'exécuter dans le navigateur. */
const FORBIDDEN_TYPES = new Set([
  'text/html',
  'application/xhtml+xml',
  'image/svg+xml',
  'application/javascript',
  'text/javascript',
])

type Access = { ok: true; storeId: string } | { ok: false; error: string }

async function requireProductAccess(productId: string): Promise<Access> {
  if (!productId || typeof productId !== 'string') {
    return { ok: false, error: 'Produit inconnu' }
  }
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: 'Non authentifié' }

  // Toute lecture peut échouer (Neon lent, coupure) : on répond par un message
  // clair, jamais par une exception — une exception dans une action serveur
  // arrive à l'écran sous la forme d'une erreur React opaque.
  try {
    return await checkProductAccess(user.id, productId)
  } catch (error) {
    console.error('[digital] contrôle d’accès impossible', error)
    return { ok: false, error: 'Service momentanément indisponible. Réessayez.' }
  }
}

/** Suite de `requireProductAccess`, isolée pour rester dans un `try`.
 * Exportée pour les routes HTTP qui doivent vérifier le même droit d'accès
 * (envoi découpé d'un fichier lourd). */
export async function checkProductAccess(userId: string, productId: string): Promise<Access> {
  const [row] = await db
    .select({ storeId: products.storeId, ownerId: stores.userId })
    .from(products)
    .innerJoin(stores, eq(stores.id, products.storeId))
    .where(eq(products.id, productId))
    .limit(1)
  if (!row) return { ok: false, error: 'Produit introuvable' }
  if (row.ownerId === userId) return { ok: true, storeId: row.storeId }

  const [profile] = await db
    .select({ isSuperAdmin: profiles.isSuperAdmin })
    .from(profiles)
    .where(eq(profiles.id, userId))
    .limit(1)
  if (profile?.isSuperAdmin) return { ok: true, storeId: row.storeId }

  const [staff] = await db
    .select({ id: storeStaff.id })
    .from(storeStaff)
    .where(and(eq(storeStaff.storeId, row.storeId), eq(storeStaff.userId, userId)))
    .limit(1)
  if (staff) return { ok: true, storeId: row.storeId }

  return { ok: false, error: "Vous n'avez pas accès à ce produit" }
}

/** Poids maximal autorisé pour un fichier, d'après les réglages de la boutique. */
async function digitalMaxUploadBytes(storeId: string): Promise<number> {
  try {
    const [row] = await db
      .select({ settings: stores.settings })
      .from(stores)
      .where(eq(stores.id, storeId))
      .limit(1)
    const configured = Number((row?.settings as { digitalMaxUploadMb?: unknown } | null)?.digitalMaxUploadMb)
    if (!Number.isFinite(configured) || configured <= 0) return MAX_DIGITAL_FILE_BYTES
    return Math.min(configured, 200) * 1024 * 1024
  } catch {
    return MAX_DIGITAL_FILE_BYTES
  }
}

export type DigitalUploadTicket = {
  success: boolean
  error?: string
  uploadUrl?: string
  key?: string
}

/**
 * Prépare l'envoi d'un fichier : renvoie l'URL présignée et la clé à confirmer.
 * La clé contient un identifiant aléatoire : elle n'est pas devinable.
 */
export async function requestDigitalUploadAction(
  productId: string,
  input: { fileName?: string; contentType?: string; size?: number },
): Promise<DigitalUploadTicket> {
  const access = await requireProductAccess(productId)
  if (!access.ok) return { success: false, error: access.error }
  if (!isR2Configured()) {
    return { success: false, error: 'Stockage R2 non configuré sur ce serveur.' }
  }

  const size = Number(input?.size) || 0
  if (!Number.isFinite(size) || size <= 0) {
    return { success: false, error: 'Fichier vide.' }
  }
  /*
   * Plafond : la limite de la boutique (réglage « Fichiers »), elle-même
   * bornée par la contrainte d'infrastructure (200 Mo, au-delà l'URL présignée
   * comme la fonction serverless deviennent fragiles).
   */
  const maxBytes = await digitalMaxUploadBytes(access.storeId)
  if (size > maxBytes) {
    return {
      success: false,
      error: `Fichier trop volumineux (${Math.round(maxBytes / (1024 * 1024))} Mo maximum).`,
    }
  }
  const contentType = String(input?.contentType || 'application/octet-stream').slice(0, 120)
  if (FORBIDDEN_TYPES.has(contentType)) {
    return { success: false, error: "Ce type de fichier n'est pas accepté." }
  }

  const safeName = sanitizeDigitalFileName(String(input?.fileName || 'fichier'))
  const key = `${digitalFilePrefix(access.storeId, productId)}${crypto.randomUUID()}-${safeName}`
  try {
    const uploadUrl = await createDigitalUploadUrl(key, contentType)
    if (!uploadUrl) return { success: false, error: 'Envoi impossible pour le moment.' }
    return { success: true, uploadUrl, key }
  } catch (error) {
    console.error('[digital] URL d’envoi impossible', error)
    return { success: false, error: "L'envoi du fichier a échoué. Réessayez." }
  }
}

/** Enregistre le fichier après l'envoi (la clé doit appartenir au produit). */
export async function confirmDigitalFileAction(
  productId: string,
  input: { key?: string; fileName?: string; size?: number; contentType?: string; variantId?: string },
) {
  const access = await requireProductAccess(productId)
  if (!access.ok) return { success: false as const, error: access.error }

  const key = String(input?.key || '')
  if (!key.startsWith(digitalFilePrefix(access.storeId, productId))) {
    return { success: false as const, error: 'Fichier inattendu.' }
  }

  try {
    const exists = await digitalObjectExists(key)
    if (!exists) {
      return { success: false as const, error: "Le fichier n'a pas été reçu. Réessayez." }
    }

    /*
     * Fichier d'une variante : il ne remplace pas le fichier principal, il
     * s'accroche à SA variante. La variante doit exister sur le produit —
     * sinon le fichier atterrirait dans le vide.
     */
    const variantId = String(input?.variantId || '').trim()
    if (variantId) {
      const [current] = await db
        .select({ variants: products.digitalVariants })
        .from(products)
        .where(and(eq(products.id, productId), eq(products.storeId, access.storeId)))
        .limit(1)
      const variants = sanitizeDigitalVariants(current?.variants)
      const index = variants.findIndex((variant) => variant.id === variantId)
      if (index === -1) {
        return { success: false as const, error: 'Variante introuvable. Enregistrez le produit puis réessayez.' }
      }
      const next = [...variants]
      next[index] = {
        ...next[index],
        fileKey: key,
        fileName: String(input?.fileName || '').slice(0, 180) || null,
        fileSize: Number(input?.size) || null,
      }
      await db
        .update(products)
        .set({ digitalVariants: next })
        .where(and(eq(products.id, productId), eq(products.storeId, access.storeId)))

      refreshTag('products')
      return {
        success: true as const,
        file: {
          variantId,
          fileKey: key,
          fileName: next[index].fileName,
          fileSize: next[index].fileSize,
        },
      }
    }

    await db
      .update(products)
      .set({
        digitalFileKey: key,
        digitalFileName: String(input?.fileName || '').slice(0, 180) || null,
        digitalFileSize: Number(input?.size) || null,
        digitalFileType: String(input?.contentType || '').slice(0, 120) || null,
      })
      .where(eq(products.id, productId))

    refreshTag('products')
    return { success: true as const }
  } catch (error) {
    console.error('[digital] enregistrement du fichier impossible', error)
    return {
      success: false as const,
      error: "Le fichier n'a pas pu être enregistré. Réessayez dans un instant.",
    }
  }
}

/** Retire le fichier d'un produit (le fichier R2 n'est pas supprimé). */
export async function clearDigitalFileAction(productId: string) {
  const access = await requireProductAccess(productId)
  if (!access.ok) return { success: false as const, error: access.error }
  try {
    await db
      .update(products)
      .set({
        digitalFileKey: null,
        digitalFileName: null,
        digitalFileSize: null,
        digitalFileType: null,
      })
      .where(eq(products.id, productId))
    refreshTag('products')
    return { success: true as const }
  } catch (error) {
    console.error('[digital] retrait du fichier impossible', error)
    return { success: false as const, error: 'Retrait impossible pour le moment. Réessayez.' }
  }
}

// ---------------------------------------------------------------------------
// Service après-vente : les droits de téléchargement d'une commande
// ---------------------------------------------------------------------------
//
// Un fichier se livre tout seul, mais un acheteur peut perdre son e-mail, ne
// jamais ouvrir le lien, ou demander un remboursement. Le vendeur doit donc
// pouvoir, depuis la commande : copier le lien, le renvoyer, le prolonger,
// le régénérer (l'ancien meurt) et couper l'accès sans effacer la vente.


type EntitlementAccess =
  | { ok: true; storeId: string; orderId: string; kind: DigitalKind }
  | { ok: false; error: string }

/** Même garde que les autres actions vendeur : propriétaire, staff, super admin. */
async function requireEntitlementAccess(entitlementId: string): Promise<EntitlementAccess> {
  if (!entitlementId) return { ok: false, error: 'Accès inconnu' }

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: 'Non authentifié' }

  try {
    const [row] = await db
      .select({
        storeId: digitalEntitlements.storeId,
        orderId: digitalEntitlements.orderId,
        kind: digitalEntitlements.kind,
        ownerId: stores.userId,
      })
      .from(digitalEntitlements)
      .innerJoin(stores, eq(stores.id, digitalEntitlements.storeId))
      .where(eq(digitalEntitlements.id, entitlementId))
      .limit(1)

    if (!row) return { ok: false, error: 'Accès introuvable' }
    const kind = normalizeDigitalKind(row.kind)
    if (row.ownerId === user.id) return { ok: true, storeId: row.storeId, orderId: row.orderId, kind }

    const [profile] = await db
      .select({ isSuperAdmin: profiles.isSuperAdmin })
      .from(profiles)
      .where(eq(profiles.id, user.id))
      .limit(1)
    if (profile?.isSuperAdmin) return { ok: true, storeId: row.storeId, orderId: row.orderId, kind }

    const [staff] = await db
      .select({ id: storeStaff.id })
      .from(storeStaff)
      .where(and(eq(storeStaff.storeId, row.storeId), eq(storeStaff.userId, user.id)))
      .limit(1)
    if (staff) return { ok: true, storeId: row.storeId, orderId: row.orderId, kind }

    return { ok: false, error: 'Accès non autorisé' }
  } catch (error) {
    console.error('[digital] contrôle d’accès au droit impossible', error)
    return { ok: false, error: 'Service momentanément indisponible. Réessayez.' }
  }
}

export type DigitalAccessActionResult =
  | { success: true; token?: string; message?: string }
  | { success: false; error: string }

/** Renvoie l'e-mail « vos fichiers sont prêts » à l'acheteur. */
export async function resendDigitalAccessAction(entitlementId: string): Promise<DigitalAccessActionResult> {
  const access = await requireEntitlementAccess(entitlementId)
  if (!access.ok) return { success: false, error: access.error }

  const copy = digitalSellerCopy(access.kind)
  try {
    const result = await sendDigitalAccessEmail(access.orderId, { force: true })
    if (!result.ok) {
      /*
       * Ce que le vendeur doit aller ajouter dépend de ce qu'il vend : un
       * fichier, un lien, une clé. Un seul message pour les six natures
       * l'envoyait chercher un fichier sur une offre qui n'en a jamais eu.
       */
      const missing = copy.missing.charAt(0).toUpperCase() + copy.missing.slice(1)
      const messages: Record<string, string> = {
        unpaid: "La commande n'est pas encore payée : l'accès s'ouvrira au paiement, un e-mail partira à ce moment-là.",
        'no-email': "Aucune adresse e-mail n'est enregistrée sur cette commande.",
        'no-file': `${missing} : ${copy.addAction} avant de renvoyer.`,
        'no-entitlement': 'Cette commande ne contient aucun droit libre à renvoyer.',
        order: 'Commande introuvable.',
      }
      return { success: false, error: messages[result.reason] || "Envoi impossible pour le moment." }
    }
    return {
      success: true,
      message: result.sent ? copy.resent : 'Aucun nouvel envoi nécessaire.',
    }
  } catch (error) {
    console.error('[digital] renvoi de l’accès impossible', error)
    return { success: false, error: "L'envoi a échoué. Réessayez dans un instant." }
  }
}

/** Coupe (ou rétablit) l'accès d'un acheteur, sans supprimer la vente. */
export async function setDigitalAccessRevokedAction(
  entitlementId: string,
  revoked: boolean,
): Promise<DigitalAccessActionResult> {
  const access = await requireEntitlementAccess(entitlementId)
  if (!access.ok) return { success: false, error: access.error }

  try {
    await db
      .update(digitalEntitlements)
      .set({ revokedAt: revoked ? new Date() : null })
      .where(eq(digitalEntitlements.id, entitlementId))
    refreshTag(`orders:${access.storeId}`)
    return { success: true, message: revoked ? 'Accès révoqué.' : 'Accès rétabli.' }
  } catch (error) {
    console.error('[digital] révocation impossible', error)
    return { success: false, error: 'Opération impossible pour le moment.' }
  }
}

/** Remplace le jeton : l'ancien lien cesse immédiatement de fonctionner. */
export async function rotateDigitalTokenAction(entitlementId: string): Promise<DigitalAccessActionResult> {
  const access = await requireEntitlementAccess(entitlementId)
  if (!access.ok) return { success: false, error: access.error }

  try {
    const token = randomBytes(32).toString('base64url')
    await db
      .update(digitalEntitlements)
      .set({ token, revokedAt: null })
      .where(eq(digitalEntitlements.id, entitlementId))
    refreshTag(`orders:${access.storeId}`)
    return { success: true, token, message: 'Nouveau lien généré : l’ancien ne fonctionne plus.' }
  } catch (error) {
    console.error('[digital] régénération du lien impossible', error)
    return { success: false, error: 'Opération impossible pour le moment.' }
  }
}

/**
 * Repousse une échéance de `days` jours (0 = sans échéance).
 *
 * Deux dates coexistent sur un droit :
 *   · `accessUntil` — la durée d'accès vendue (offre « Accès », location) ;
 *   · `expiresAt`   — la fenêtre de retrait d'un fichier ou d'une précommande.
 * Prolonger un accès doit bouger la bonne : toucher `expiresAt` d'une offre
 * « Accès » ne changeait rien pour l'acheteur.
 */
export async function extendDigitalAccessAction(
  entitlementId: string,
  days: number,
  target?: 'access' | 'file',
): Promise<DigitalAccessActionResult & { accessUntil?: string | null; expiresAt?: string | null }> {
  const access = await requireEntitlementAccess(entitlementId)
  if (!access.ok) return { success: false, error: access.error }

  try {
    const [row] = await db
      .select({
        kind: digitalEntitlements.kind,
        accessUntil: digitalEntitlements.accessUntil,
        expiresAt: digitalEntitlements.expiresAt,
      })
      .from(digitalEntitlements)
      .where(eq(digitalEntitlements.id, entitlementId))
      .limit(1)
    if (!row) return { success: false, error: 'Achat introuvable.' }

    // `event` / `community` / `session` restent en base sur les vieilles fiches.
    const kind = normalizeDigitalKind(row.kind)
    const naturallyTimed = kind === 'access' || kind === 'rental'
    const field: 'access' | 'file' = target ?? (row.accessUntil || naturallyTimed ? 'access' : 'file')

    const safeDays = Number.isFinite(days) ? Math.max(0, Math.min(Math.trunc(days), 3650)) : 0
    // La nouvelle date part de l'échéance en cours quand elle est encore
    // devant nous : prolonger un accès de 90 jours ne doit pas le raccourcir.
    const current = field === 'access' ? row.accessUntil : row.expiresAt
    const base = current && current.getTime() > Date.now() ? current.getTime() : Date.now()
    const next = safeDays > 0 ? new Date(base + safeDays * 24 * 60 * 60 * 1000) : null

    await db
      .update(digitalEntitlements)
      .set(field === 'access' ? { accessUntil: next } : { expiresAt: next })
      .where(eq(digitalEntitlements.id, entitlementId))
    refreshTag(`orders:${access.storeId}`)

    if (field === 'access') {
      return {
        success: true,
        accessUntil: next ? next.toISOString() : null,
        message: next ? `Accès prolongé de ${safeDays} jours.` : "Durée d'accès retirée.",
      }
    }
    return {
      success: true,
      expiresAt: next ? next.toISOString() : null,
      message: next ? `Retrait ouvert ${safeDays} jours de plus.` : 'Date de retrait supprimée : le lien reste actif.',
    }
  } catch (error) {
    console.error('[digital] prolongation impossible', error)
    return { success: false, error: 'Opération impossible pour le moment.' }
  }
}


/**
 * Accorde `extra` téléchargements supplémentaires à un achat précis.
 *
 * Le quota vivait sur le produit : prolonger un acheteur changeait la règle de
 * tous les autres. On pose désormais une exception sur le droit lui-même.
 */
export async function grantDigitalDownloadsAction(
  entitlementId: string,
  extra = 5,
): Promise<DigitalAccessActionResult> {
  const access = await requireEntitlementAccess(entitlementId)
  if (!access.ok) return { success: false, error: access.error }

  try {
    const [row] = await db
      .select({
        overrideMax: digitalEntitlements.maxDownloads,
        downloadCount: digitalEntitlements.downloadCount,
        productMax: products.digitalMaxDownloads,
      })
      .from(digitalEntitlements)
      .leftJoin(products, eq(products.id, digitalEntitlements.productId))
      .where(eq(digitalEntitlements.id, entitlementId))
      .limit(1)
    if (!row) return { success: false, error: 'Accès introuvable' }

    const current = Number(row.overrideMax ?? row.productMax ?? 0)
    if (!Number.isFinite(current) || current <= 0) {
      return { success: false, error: 'Ce droit est déjà sans limite de retraits.' }
    }
    const safeExtra = Math.min(200, Math.max(1, Math.trunc(Number(extra) || 5)))
    const next = Math.max(current, Number(row.downloadCount) || 0) + safeExtra
    await db
      .update(digitalEntitlements)
      .set({ maxDownloads: next })
      .where(eq(digitalEntitlements.id, entitlementId))
    refreshTag(`orders:${access.storeId}`)
    /*
     * Le compteur suit la nature : un accès s'ouvre, une licence se consulte,
     * un fichier se télécharge. « +5 téléchargements » sur un rendez-vous
     * n'avait aucun sens.
     */
    return {
      success: true,
      message: `${safeExtra} de plus pour cet acheteur (${digitalUsageLabel(access.kind, next)} au total).`,
    }
  } catch (error) {
    console.error('[digital] quota supplémentaire impossible', error)
    return { success: false, error: 'Opération impossible pour le moment.' }
  }
}

/**
 * Crée les droits manquants d'une commande payée, puis envoie le lien.
 *
 * Cas visé : une commande de fichier réglée dont aucune ligne
 * `digital_entitlements` n'existe (création interrompue, ancienne commande
 * antérieure au mécanisme). L'acheteur a payé et n'a strictement rien à
 * ouvrir : c'est le seul blocage qu'aucun autre bouton ne pouvait réparer.
 */
export async function grantMissingDigitalAccessAction(
  orderId: string,
): Promise<DigitalAccessActionResult & { created?: number }> {
  if (!orderId) return { success: false, error: 'Commande introuvable' }

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { success: false, error: 'Non authentifié' }

  try {
    const [order] = await db
      .select({
        storeId: orders.storeId,
        ownerId: stores.userId,
        paymentStatus: orders.paymentStatus,
      })
      .from(orders)
      .innerJoin(stores, eq(stores.id, orders.storeId))
      .where(eq(orders.id, orderId))
      .limit(1)
    if (!order) return { success: false, error: 'Commande introuvable' }

    let allowed = order.ownerId === user.id
    if (!allowed) {
      const [profile] = await db
        .select({ isSuperAdmin: profiles.isSuperAdmin })
        .from(profiles)
        .where(eq(profiles.id, user.id))
        .limit(1)
      allowed = !!profile?.isSuperAdmin
    }
    if (!allowed) {
      const [staff] = await db
        .select({ id: storeStaff.id })
        .from(storeStaff)
        .where(and(eq(storeStaff.storeId, order.storeId), eq(storeStaff.userId, user.id)))
        .limit(1)
      allowed = !!staff
    }
    if (!allowed) return { success: false, error: 'Accès non autorisé' }

    if (String(order.paymentStatus || '').toUpperCase() !== 'PAID') {
      return { success: false, error: "La commande n'est pas réglée : les droits s'ouvriront au paiement." }
    }

    const lines = await db
      .select({ productId: orderItems.productId, kind: products.digitalKind })
      .from(orderItems)
      .innerJoin(products, eq(products.id, orderItems.productId))
      .where(and(eq(orderItems.orderId, orderId), eq(products.businessType, 'digital')))

    /*
     * La nature se lit sur la fiche, pas devinée : ces droits réparés étaient
     * créés sans `kind`, donc en « fichier » par défaut. Un rendez-vous ou une
     * licence réparé ici s'annonçait ensuite comme un téléchargement, et la
     * page d'accès refusait un contenu qui n'en était pas un.
     */
    const kindByProduct = new Map<string, string>()
    for (const line of lines || []) {
      if (line.productId && !kindByProduct.has(line.productId)) {
        kindByProduct.set(line.productId, String(line.kind || 'file'))
      }
    }
    const productIds = Array.from(kindByProduct.keys())
    if (productIds.length === 0) {
      return { success: false, error: 'Aucune offre numérique dans cette commande.' }
    }

    const expiryByStore = await digitalExpiryByStore([order.storeId])
    const expiry = expiryByStore[order.storeId] || null
    const createdKinds = productIds.map((productId) =>
      normalizeDigitalKind(kindByProduct.get(productId)),
    )
    const inserted = await db
      .insert(digitalEntitlements)
      .values(
        productIds.map((productId) => {
          const kind = normalizeDigitalKind(kindByProduct.get(productId))
          return {
            token: randomBytes(32).toString('base64url'),
            orderId,
            productId,
            storeId: order.storeId,
            kind,
            /* Une date de retrait ne concerne que ce qui se retire. */
            expiresAt: kind === 'file' || kind === 'preorder' ? expiry || null : null,
            /* Précommande et licence s'ouvrent plus tard : jamais « actif » ici. */
            status: kind === 'preorder' || kind === 'license' ? 'pending' : 'active',
          }
        }),
      )
      .onConflictDoNothing()
      .returning({ id: digitalEntitlements.id })

    refreshTag(`orders:${order.storeId}`)

    const sent = await sendDigitalAccessEmail(orderId, { force: true }).catch(() => ({ ok: false as const, reason: 'network' }))
    if (!sent.ok) {
      const copy = digitalSellerCopy(createdKinds[0])
      const messages: Record<string, string> = {
        'no-email': "Droits créés, mais la commande n'a pas d'e-mail : envoyez l'accès vous-même.",
        'no-file': `Droits créés, mais ${copy.missing} : ${copy.addAction} avant d'envoyer.`,
        'no-entitlement': 'Droits créés : aucun envoi possible pour le moment.',
      }
      return {
        success: true,
        created: inserted.length,
        message: messages[sent.reason] || `Droits créés (${inserted.length}). L'e-mail n'a pas pu partir.`,
      }
    }

    return {
      success: true,
      created: inserted.length,
      message: inserted.length
        ? `Droits créés (${inserted.length}) et e-mail envoyé à l'acheteur.`
        : 'Les droits existaient déjà : e-mail renvoyé.',
    }
  } catch (error) {
    console.error('[digital] création des droits impossible', error)
    return { success: false, error: 'Opération impossible pour le moment.' }
  }
}



/**
 * Un achat numérique, tel que l'acheteur doit le voir.
 *
 * La nature fait partie du contrat : sans elle, l'écran ne pouvait afficher
 * qu'une chose — « fichier / Téléchargeable / Télécharger » — pour un accès,
 * une clé ou un rendez-vous.
 */
export type BuyerFile = {
    entitlementId: string;
    /** Nature achetée : fichier, accès, rendez-vous, précommande, location, licence. */
    kind: DigitalKind;
    productName: string;
    fileName: string | null;
    fileSize: number | null;
    storeName: string;
    orderId: string;
    token: string;
    downloadCount: number;
    /** Ouvertures du lien d'achat : la mesure des offres sans fichier. */
    openCount: number;
    maxDownloads: number | null;
    lastDownloadAt: string | null;
    /** Fin de l'accès acheté (abonnement, location) — distincte du lien. */
    accessUntil: string | null;
    /** Fin de validité du lien lui-même. */
    expiresAt: string | null;
    revoked: boolean;
    purchasedAt: string | null;
    /** Clé de licence, si la nature en produit une. */
    licenseKey: string | null;
    /** Créneau réservé, pour un rendez-vous ou une session. */
    bookingStartsAt: string | null;
    bookingStatus: string | null;
    /** Lien de session / réunion, s'il existe. */
    joinUrl: string | null;
    /** Le vendeur a déposé des liens (accès, location, précommande). */
    hasLinks: boolean;
};

/**
 * « Mes fichiers » côté acheteur.
 *
 * L'e-mail de livraison reste le canal principal, mais il se perd, part en
 * indésirables ou arrive sur une adresse que l'acheteur ne relève plus. Sans
 * cet écran, chaque fichier perdu devient une demande au vendeur. On retrouve
 * donc les droits par le compte (identifiant) et, à défaut, par l'e-mail du
 * compte pour les commandes passées en invité.
 */
export async function loadMyFilesAction(): Promise<{ success: boolean; files?: BuyerFile[]; error?: string }> {
    const supabase = await createClient()
    const {
        data: { user },
    } = await supabase.auth.getUser()
    if (!user) return { success: false, error: 'Non authentifié' }

    try {
        const [profile] = await db
            .select({ email: profiles.email })
            .from(profiles)
            .where(eq(profiles.id, String(user.id)))
            .limit(1)
        const email = String(profile?.email || user.email || '').trim().toLowerCase()

        const ownership = email
            ? or(
                eq(orders.buyerUserId, String(user.id)),
                and(eq(orders.buyerEmail, email), isNull(orders.buyerUserId)),
            )
            : eq(orders.buyerUserId, String(user.id))

        const rows = await db
            .select({
                entitlementId: digitalEntitlements.id,
                token: digitalEntitlements.token,
                downloadCount: digitalEntitlements.downloadCount,
                context: digitalEntitlements.context,
                lastDownloadAt: digitalEntitlements.lastDownloadAt,
                expiresAt: digitalEntitlements.expiresAt,
                revokedAt: digitalEntitlements.revokedAt,
                kind: digitalEntitlements.kind,
                accessUntil: digitalEntitlements.accessUntil,
                licenseKey: digitalEntitlements.licenseKey,
                overrideMax: digitalEntitlements.maxDownloads,
                orderId: orders.id,
                purchasedAt: orders.date,
                storeName: stores.name,
                productName: products.name,
                fileName: products.digitalFileName,
                fileSize: products.digitalFileSize,
                productMax: products.digitalMaxDownloads,
                /* Le lien d'invitation et les liens livrés vivent sur le produit :
                   l'écran du compte doit pouvoir dire « ouvrir mon accès ». */
                joinUrl: products.digitalJoinUrl,
                links: products.digitalLinks,
                bookingStartsAt: digitalBookings.startsAt,
                bookingStatus: digitalBookings.status,
            })
            .from(digitalEntitlements)
            .innerJoin(orders, eq(orders.id, digitalEntitlements.orderId))
            .innerJoin(stores, eq(stores.id, digitalEntitlements.storeId))
            .leftJoin(products, eq(products.id, digitalEntitlements.productId))
            .leftJoin(digitalBookings, eq(digitalBookings.id, digitalEntitlements.bookingId))
            .where(and(ownership, sql`UPPER(COALESCE(${orders.paymentStatus}, '')) = 'PAID'`))
            .orderBy(sql`${orders.date} DESC`)
            .limit(200)

        const files: BuyerFile[] = (rows || []).map((row) => {
            const kind = normalizeDigitalKind(row.kind)
            /* La surcharge du droit prime sur la règle du produit : le compte
               annonçait « quota atteint » alors que la page de livraison en
               accordait encore. */
            const maxDownloads = row.overrideMax ?? row.productMax ?? null
            return {
                entitlementId: row.entitlementId,
                kind,
                productName: row.productName || 'Achat numérique',
                fileName: row.fileName,
                fileSize: row.fileSize,
                storeName: row.storeName || 'Boutique',
                orderId: row.orderId,
                token: row.token,
                downloadCount: Number(row.downloadCount) || 0,
                openCount: readDigitalOpenStats(row.context).opens,
                maxDownloads: maxDownloads === null ? null : Number(maxDownloads),
                lastDownloadAt: row.lastDownloadAt ? new Date(row.lastDownloadAt).toISOString() : null,
                accessUntil: row.accessUntil ? new Date(row.accessUntil).toISOString() : null,
                expiresAt: row.expiresAt ? new Date(row.expiresAt).toISOString() : null,
                revoked: !!row.revokedAt,
                purchasedAt: row.purchasedAt ? new Date(row.purchasedAt).toISOString() : null,
                licenseKey: row.licenseKey || null,
                bookingStartsAt: row.bookingStartsAt ? new Date(row.bookingStartsAt).toISOString() : null,
                bookingStatus: row.bookingStatus || null,
                joinUrl: row.joinUrl || null,
                hasLinks: Array.isArray(row.links) && row.links.length > 0,
            }
        })

        return { success: true, files }
    } catch (error) {
        console.error('[digital] achats de l’acheteur indisponibles', error)
        /* Une seule phrase pour les six natures : miroir de l'onglet « Mes achats ». */
        return { success: false, error: 'Vos achats sont momentanément indisponibles.' }
    }
}

/**
 * Les fichiers numériques que CE visiteur a déjà payés, parmi ceux affichés.
 *
 * Appelée par la fiche produit pour remplacer « Acheter » par « Télécharger ».
 * L'action ne reçoit qu'une liste d'identifiants produits : la preuve d'achat
 * (compte, appareil, IP) est évaluée côté serveur, jamais envoyée par le client.
 */
export async function loadOwnedDigitalAction(
    productIds: string[],
): Promise<{ success: boolean; owned?: Record<string, string> }> {
    try {
        const owned = await resolveOwnedDigital(Array.isArray(productIds) ? productIds : [])
        const tokens: Record<string, string> = {}
        for (const [productId, access] of Object.entries(owned)) tokens[productId] = access.token
        return { success: true, owned: tokens }
    } catch (error) {
        console.error('[digital] droits de l’acheteur indisponibles', error)
        return { success: false, owned: {} }
    }
}

/**
 * Rattache l'appareil courant à la commande d'un jeton valide.
 *
 * Appelée à l'ouverture de la page de téléchargement : l'acheteur qui clique
 * sur le lien reçu par e-mail prouve qu'il possède l'achat, et son appareil est
 * reconnu ensuite (autre navigateur, téléphone, ordinateur partagé). C'est ce
 * qui rend la reconnaissance fiable sans dépendre de l'IP.
 */
export async function linkDeviceToPurchaseAction(token: string): Promise<{ success: boolean }> {
    const clean = String(token || '').trim()
    if (!DIGITAL_TOKEN_RE.test(clean)) return { success: false }
    try {
        const info = await resolveDigitalAccess(clean)
        if (info.reason !== 'ready' || !info.orderId) return { success: false }
        const visitorId = await ensureVisitorId()
        if (!visitorId) return { success: false }
        await db
            .insert(digitalBuyerDevices)
            .values({ visitorId, orderId: info.orderId })
            .onConflictDoNothing()
        return { success: true }
    } catch (error) {
        // Sans conséquence : l'acheteur garde son lien e-mail.
        console.error('[digital] rattachement de l’appareil impossible', error)
        return { success: false }
    }
}

/* ────────────────────────────────────────────────────────────────────────── *
 * Offres numériques V2 — configuration vendeur et options publiques
 *
 * Le type d'offre (fichier, accès, rendez-vous, licence…) vit sur le produit.
 * Ce bloc gère ce que le type exige en plus : formules de durée, disponibilités
 * hebdomadaires, stock de clés. Le prix d'une formule est toujours relu ici par
 * le serveur de paiement, jamais envoyé par le navigateur en confiance.
 * ────────────────────────────────────────────────────────────────────────── */

export type DigitalPlanInput = {
  label?: string
  durationDays?: number | string
  price?: number | string | null
  /** Abonnement : période payée d'avance, relance avant la fin. */
  recurring?: boolean
}

export type DigitalAvailabilityInput = {
  weekdays?: number[]
  startTime?: string
  endTime?: string
  slotMinutes?: number | string
  capacity?: number | string
}

export type DigitalOfferConfigInput = {
  plans?: DigitalPlanInput[]
  availability?: DigitalAvailabilityInput | null
}

const HHMM_RE = /^([01]?\d|2[0-3]):[0-5]\d$/
const MAX_PLANS = 6

/**
 * Enregistre la configuration d'une offre numérique : formules de durée et
 * disponibilités. Remplacement complet — c'est ce que montre l'écran, donc
 * c'est ce qui est enregistré.
 */
export async function saveDigitalOfferConfigAction(
  productId: string,
  input: DigitalOfferConfigInput,
): Promise<{ success: boolean; error?: string; plans?: number; rules?: number }> {
  const access = await requireProductAccess(productId)
  if (!access.ok) return { success: false, error: access.error }

  try {
    const [product] = await db
      .select({ kind: products.digitalKind })
      .from(products)
      .where(and(eq(products.id, productId), eq(products.storeId, access.storeId)))
      .limit(1)
    if (!product) return { success: false, error: 'Produit introuvable' }

    const kind = normalizeDigitalKind(product.kind)

    /* ── Formules de durée (accès, location) ─────────────────────────────── */
    let plansSaved = 0
    if (kind === 'access' || kind === 'rental') {
      const incoming = Array.isArray(input.plans) ? input.plans.slice(0, MAX_PLANS) : []
      const rows = incoming
        .map((plan, index) => {
          const durationDays = Math.trunc(Number(plan.durationDays) || 0)
          if (!Number.isFinite(durationDays) || durationDays < 1 || durationDays > 3650) return null
          const priceRaw = plan.price
          const price = priceRaw === null || priceRaw === undefined || priceRaw === ''
            ? null
            : Number(priceRaw)
          if (price !== null && (!Number.isFinite(price) || price < 0)) return null
          const label =
            String(plan.label || '').trim().slice(0, 40) || durationLabel(durationDays)
          return {
            productId,
            storeId: access.storeId,
            label,
            durationDays,
            priceOverride: price === null ? null : String(price),
            position: index,
            active: true,
            recurring: kind === 'access' && plan.recurring === true,
          }
        })
        .filter((row): row is NonNullable<typeof row> => !!row)

      await db
        .delete(digitalPlans)
        .where(and(eq(digitalPlans.productId, productId), eq(digitalPlans.storeId, access.storeId)))
      if (rows.length > 0) {
        await db.insert(digitalPlans).values(rows)
      }
      plansSaved = rows.length
    }

    /* ── Disponibilités (rendez-vous) ────────────────────────────────────── */
    let rulesSaved = 0
    if (kind === 'booking') {
      const config = input.availability
      const weekdays = Array.from(
        new Set(
          (config?.weekdays || [])
            .map((day) => Math.trunc(Number(day)))
            .filter((day) => day >= 0 && day <= 6),
        ),
      ).slice(0, 7)

      await db
        .delete(digitalAvailability)
        .where(
          and(
            eq(digitalAvailability.productId, productId),
            eq(digitalAvailability.storeId, access.storeId),
          ),
        )

      if (config && weekdays.length > 0) {
        const startTime = String(config.startTime || '09:00')
        const endTime = String(config.endTime || '17:00')
        if (!HHMM_RE.test(startTime) || !HHMM_RE.test(endTime) || endTime <= startTime) {
          return { success: false, error: 'Horaires invalides : la fin doit suivre le début.' }
        }
        const slotMinutes = Math.min(480, Math.max(5, Math.trunc(Number(config.slotMinutes) || 30)))
        const capacity = Math.min(500, Math.max(1, Math.trunc(Number(config.capacity) || 1)))
        await db.insert(digitalAvailability).values(
          weekdays.map((weekday) => ({
            productId,
            storeId: access.storeId,
            weekday,
            startTime,
            endTime,
            slotMinutes,
            capacity,
            active: true,
          })),
        )
        rulesSaved = weekdays.length
      }
    }

    refreshTag('products')
    refreshTag(`products:${access.storeId}`)
    return { success: true, plans: plansSaved, rules: rulesSaved }
  } catch (error) {
    console.error('[digital] configuration de l’offre impossible', error)
    return { success: false, error: 'Enregistrement impossible pour le moment.' }
  }
}

/** Alphabet sans caractères ambigus (0/O, 1/I/L) : une clé se lit au téléphone. */
const KEY_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'

function licenseKeyBlock(size = 4): string {
  const bytes = randomBytes(size)
  let out = ''
  for (let i = 0; i < size; i += 1) out += KEY_ALPHABET[bytes[i] % KEY_ALPHABET.length]
  return out
}

/**
 * Génère un lot de clés de licence pour un produit.
 *
 * Les clés sont tirées au paiement (`FOR UPDATE SKIP LOCKED`) : générer 50 clés
 * ne les attribue à personne, c'est un stock.
 */
export async function generateLicenseKeysAction(
  productId: string,
  count: number,
  draft?: { kind?: unknown; maxActivations?: unknown },
): Promise<{ success: boolean; error?: string; created?: number; available?: number }> {
  const access = await requireProductAccess(productId)
  if (!access.ok) return { success: false, error: access.error }

  const safeCount = Math.min(500, Math.max(1, Math.trunc(Number(count) || 10)))

  /*
   * Le vendeur vient de choisir la nature « Licence » à l'écran, mais la base
   * ne la connaît qu'après « Enregistrer » : générer des clés échouait alors
   * sur l'ancienne nature de la fiche. On écrit donc la nature et la limite
   * d'appareils telles qu'elles sont affichées, avant de tirer le stock.
   */
  if (draft?.kind !== undefined) {
    const draftKind = normalizeDigitalKind(draft.kind)
    if (draftKind !== 'license') {
      return {
        success: false,
        error: 'Choisissez la nature « Licence » avant de générer des clés.',
      }
    }
    const draftMax = Math.min(
      50,
      Math.max(1, Math.trunc(Number(draft.maxActivations) || 1)),
    )
    await db
      .update(products)
      .set({ digitalKind: 'license', digitalMaxActivations: draftMax })
      .where(and(eq(products.id, productId), eq(products.storeId, access.storeId)))
  }

  try {
    const [product] = await db
      .select({ kind: products.digitalKind, maxActivations: products.digitalMaxActivations })
      .from(products)
      .where(and(eq(products.id, productId), eq(products.storeId, access.storeId)))
      .limit(1)
    if (!product) return { success: false, error: 'Produit introuvable' }
    if (normalizeDigitalKind(product.kind) !== 'license') {
      return { success: false, error: 'Ce produit ne vend pas de licence.' }
    }

    /* La limite d'activations est une règle du produit, recopiée sur chaque
       clé : la changer plus tard ne réécrit pas les clés déjà vendues. */
    const maxActivations = Math.min(50, Math.max(1, Number(product.maxActivations) || 1))
    const values = Array.from({ length: safeCount }, () => ({
      productId,
      storeId: access.storeId,
      key: `PM-${licenseKeyBlock()}-${licenseKeyBlock()}-${licenseKeyBlock()}`,
      status: 'available',
      maxActivations,
    }))
    const inserted = await db
      .insert(digitalLicenseKeys)
      .values(values)
      .onConflictDoNothing()
      .returning({ id: digitalLicenseKeys.id })

    const [{ total }] = await db
      .select({ total: sql<number>`COUNT(*)` })
      .from(digitalLicenseKeys)
      .where(
        and(eq(digitalLicenseKeys.productId, productId), eq(digitalLicenseKeys.status, 'available')),
      )

    refreshTag('products')
    return { success: true, created: inserted.length, available: Number(total) || 0 }
  } catch (error) {
    console.error('[digital] génération de clés impossible', error)
    return { success: false, error: 'Génération impossible pour le moment.' }
  }
}

export type DigitalOfferOptions = {
  kind: string
  cta: string
  minPrice: number
  releaseAt: string | null
  depositPct: number
  capacity: number | null
  hasJoin: boolean
  plans: Array<{
    id: string
    label: string
    durationDays: number
    price: number
    /** Prix propre à la formule, `null` = prix du produit. */
    override: number | null
    /** Abonnement : la période se repaie d'avance. */
    recurring: boolean
  }>
  /** Variantes de contenu : chacune son libellé, son prix, son fichier. */
  variants: Array<{
    id: string
    label: string
    price: number
    /** `true` si la variante livre son propre fichier. */
    hasFile: boolean
  }>
  slots: Array<{ startsAt: string; endsAt: string; label: string; remaining: number }>
  licenseStock: number
  /** Questions posées à l'acheteur avant le paiement (0 à 3). */
  questions: Array<{ label: string; required: boolean }>
  /** Appareils autorisés par clé de licence. */
  maxActivations: number
  /** Règle hebdomadaire en cours (pré-remplit l'écran vendeur). */
  availability: {
    weekdays: number[]
    startTime: string
    endTime: string
    slotMinutes: number
    capacity: number
  } | null
}

/**
 * Options publiques d'une offre : ce que la feuille d'achat doit afficher.
 *
 * Lecture seule, aucune donnée sensible : pas de clé R2, pas de prix de gros,
 * pas d'adresse. Les prix renvoyés servent à l'affichage ; le serveur de
 * paiement les recalcule de toute façon.
 */
export async function loadDigitalOfferOptionsAction(
  productId: string,
): Promise<{ success: boolean; options?: DigitalOfferOptions; error?: string }> {
  if (!productId) return { success: false, error: 'Produit introuvable' }

  try {
    const [product] = await db
      .select({
        id: products.id,
        kind: products.digitalKind,
        cta: products.digitalCta,
        price: products.price,
        minPrice: products.digitalMinPrice,
        releaseAt: products.digitalReleaseAt,
        depositPct: products.digitalDepositPct,
        capacity: products.digitalCapacity,
        joinUrl: products.digitalJoinUrl,
        questions: products.digitalQuestions,
        maxActivations: products.digitalMaxActivations,
        variants: products.digitalVariants,
        businessType: products.businessType,
      })
      .from(products)
      .where(eq(products.id, productId))
      .limit(1)

    if (!product || product.businessType !== 'digital') {
      return { success: false, error: 'Produit introuvable' }
    }

    const kind = normalizeDigitalKind(product.kind)

    const [planRows, slotRows, keyRows, availabilityRows] = await Promise.all([
      kind === 'access' || kind === 'rental'
        ? db
            .select({
              id: digitalPlans.id,
              label: digitalPlans.label,
              durationDays: digitalPlans.durationDays,
              priceOverride: digitalPlans.priceOverride,
              recurring: digitalPlans.recurring,
            })
            .from(digitalPlans)
            .where(and(eq(digitalPlans.productId, productId), eq(digitalPlans.active, true)))
            .orderBy(digitalPlans.position)
            .catch(() => [])
        : Promise.resolve([]),
      kind === 'booking' ? listBookableSlots(productId, 24).catch(() => []) : Promise.resolve([]),
      kind === 'license'
        ? db
            .select({ total: sql<number>`COUNT(*)` })
            .from(digitalLicenseKeys)
            .where(
              and(
                eq(digitalLicenseKeys.productId, productId),
                eq(digitalLicenseKeys.status, 'available'),
              ),
            )
            .catch(() => [{ total: 0 }])
        : Promise.resolve([{ total: 0 }]),
      kind === "booking"
        ? db
            .select({
              weekday: digitalAvailability.weekday,
              startTime: digitalAvailability.startTime,
              endTime: digitalAvailability.endTime,
              slotMinutes: digitalAvailability.slotMinutes,
              capacity: digitalAvailability.capacity,
            })
            .from(digitalAvailability)
            .where(
              and(
                eq(digitalAvailability.productId, productId),
                eq(digitalAvailability.active, true),
              ),
            )
            .catch(() => [])
        : Promise.resolve([]),
    ])

    const firstRule = availabilityRows[0]
    const availability = firstRule
      ? {
          weekdays: availabilityRows.map((rule) => Number(rule.weekday)).sort((a, b) => a - b),
          startTime: String(firstRule.startTime).slice(0, 5),
          endTime: String(firstRule.endTime).slice(0, 5),
          slotMinutes: Number(firstRule.slotMinutes) || 30,
          capacity: Number(firstRule.capacity) || 1,
        }
      : null

    const basePrice = Number(product.price) || 0

    return {
      success: true,
      options: {
        kind,
        cta: resolveDigitalCta({ digitalKind: kind, digitalCta: product.cta }),
        minPrice: product.minPrice != null ? Number(product.minPrice) : 0,
        releaseAt: product.releaseAt ? new Date(product.releaseAt).toISOString() : null,
        depositPct: Number(product.depositPct) || 0,
        capacity: product.capacity ?? null,
        hasJoin: !!product.joinUrl,
        plans: planRows.map((plan) => ({
          id: plan.id,
          label: plan.label,
          durationDays: Number(plan.durationDays) || 0,
          price: plan.priceOverride != null ? Number(plan.priceOverride) : basePrice,
          override: plan.priceOverride != null ? Number(plan.priceOverride) : null,
          recurring: !!plan.recurring,
        })),
        slots: slotRows,
        licenseStock: Number(keyRows?.[0]?.total) || 0,
        questions: readDigitalQuestions(product.questions),
        variants: readDigitalVariants(product.variants).map((variant) => ({
          id: variant.id,
          label: variant.label,
          price: variant.price != null ? Number(variant.price) : basePrice,
          hasFile: !!variant.fileKey,
        })),
        maxActivations: Math.min(50, Math.max(1, Number(product.maxActivations) || 1)),
        availability,
      },
    }
  } catch (error) {
    console.error('[digital] options indisponibles', error)
    return { success: false, error: 'Options indisponibles pour le moment.' }
  }
}
