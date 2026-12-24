'use server'

/**
 * Fichier des produits digitaux.
 *
 * Le fichier ne transite jamais par la fonction serverless : le navigateur du
 * vendeur reçoit une URL présignée et envoie directement à R2. Le serveur ne
 * voit donc que la clé, qu'il valide (préfixe de la boutique et du produit,
 * objet réellement présent) avant de l'enregistrer.
 */

import { db } from '@/db'
import { products, profiles, stores, storeStaff } from '@/db/schema'
import { and, eq } from 'drizzle-orm'
import { createClient } from '@/utils/supabase/server'
import {
  createDigitalUploadUrl,
  digitalFilePrefix,
  digitalObjectExists,
  isR2Configured,
  sanitizeDigitalFileName,
} from '@/lib/r2'
import { refreshTag } from '@/lib/revalidate'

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
  if (size > MAX_DIGITAL_FILE_BYTES) {
    return { success: false, error: 'Fichier trop volumineux (200 Mo maximum).' }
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
  input: { key?: string; fileName?: string; size?: number; contentType?: string },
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
