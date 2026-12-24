import { cache } from 'react'
import { db } from '@/db'
import { digitalEntitlements, orders, products, stores } from '@/db/schema'
import { eq } from 'drizzle-orm'

/**
 * État d'un lien de téléchargement, décidé à un seul endroit.
 *
 * La route `/api/digital/<jeton>` et la page `/telechargement/<jeton>`
 * doivent répondre exactement la même chose — sinon un acheteur voit « lien
 * valide » sur la page puis « lien expiré » au clic. Toute la logique de
 * validité vit donc ici, et les deux surfaces ne font que la mettre en forme.
 */

/** Un jeton fait 43 caractères (32 octets base64url). */
export const DIGITAL_TOKEN_RE = /^[A-Za-z0-9_-]{20,80}$/;

const CANCELLED_STATUSES = new Set(['CANCELLED', 'ANNULEE', 'REFUNDED', 'REMBOURSEE']);

export type DigitalAccessReason =
  | 'invalid'
  | 'not-found'
  | 'cancelled'
  | 'unpaid'
  | 'revoked'
  | 'expired'
  | 'quota'
  | 'no-file'
  | 'ready';

export type DigitalAccessInfo = {
  reason: DigitalAccessReason;
  token: string;
  entitlementId: string | null;
  orderId: string | null;
  storeName: string;
  storeSlug: string | null;
  productName: string;
  fileName: string | null;
  fileSize: number | null;
  fileKey: string | null;
  /** Chemins achetés : ce qui est autorisé, ce qui a été consommé. */
  downloadCount: number;
  maxDownloads: number;
  expiresAt: Date | null;
  revokedAt: Date | null;
  /** Date de la commande, pour rassurer l'acheteur (« acheté le… »). */
  purchasedAt: Date | null;
};

const EMPTY: Omit<DigitalAccessInfo, 'reason' | 'token'> = {
  entitlementId: null,
  orderId: null,
  storeName: 'la boutique',
  storeSlug: null,
  productName: 'Fichier numérique',
  fileName: null,
  fileSize: null,
  fileKey: null,
  downloadCount: 0,
  maxDownloads: 0,
  expiresAt: null,
  revokedAt: null,
  purchasedAt: null,
};

/** Message unique : la page et le flux direct ne peuvent pas diverger. */
export const DIGITAL_ACCESS_MESSAGE: Record<DigitalAccessReason, { title: string; body: string }> = {
  invalid: {
    title: 'Lien incomplet',
    body: "Cette adresse ne contient pas de jeton valide. Ouvrez le lien tel qu'il figure dans l'e-mail de la boutique, ou demandez-en un nouveau.",
  },
  'not-found': {
    title: 'Lien introuvable',
    body: "Ce lien de téléchargement n'existe pas (ou plus). Demandez un nouveau lien à la boutique : votre achat reste valable.",
  },
  cancelled: {
    title: 'Commande annulée',
    body: 'Cette commande a été annulée : le téléchargement est fermé. Contactez la boutique si vous pensez qu’il s’agit d’une erreur.',
  },
  unpaid: {
    title: 'Paiement non confirmé',
    body: "Cette commande n'est pas encore réglée. Le téléchargement s'ouvrira dès la confirmation du paiement — un e-mail partira à ce moment-là.",
  },
  revoked: {
    title: 'Accès fermé par la boutique',
    body: "Cet accès a été fermé par la boutique. Si vous pensez qu'il s'agit d'une erreur, contactez-la : elle peut vous rouvrir l'accès.",
  },
  expired: {
    title: 'Lien expiré',
    body: 'Ce lien de téléchargement a expiré. Demandez un nouveau lien à la boutique : votre achat reste valable.',
  },
  quota: {
    title: 'Téléchargements épuisés',
    body: "Le nombre de téléchargements autorisés pour cet achat est atteint. Contactez la boutique pour en obtenir davantage.",
  },
  'no-file': {
    title: 'Fichier pas encore déposé',
    body: "Le vendeur n'a pas encore déposé le fichier de ce produit. Vous recevrez un e-mail dès qu'il sera disponible.",
  },
  ready: {
    title: 'Votre fichier est prêt',
    body: 'Le téléchargement est ouvert.',
  },
};

/** Le tarif attendu : la surcharge du droit, sinon celle du produit. */
function effectiveMax(override: number | null, productMax: number | null): number {
  const value = override ?? productMax ?? 0;
  return Number.isFinite(value) && Number(value) > 0 ? Number(value) : 0;
}

/**
 * Mémoïsé pour la durée d'une requête : `generateMetadata` et la page elle-même
 * posent exactement la même question. Hors rendu React, `cache` se contente
 * d'appeler la fonction — aucun état partagé entre deux visiteurs.
 */
export const resolveDigitalAccess = cache(async function resolveDigitalAccess(
  token: string,
): Promise<DigitalAccessInfo> {
  if (!token || !DIGITAL_TOKEN_RE.test(token)) {
    return { ...EMPTY, reason: 'invalid', token };
  }

  const [row] = await db
    .select({
      entitlementId: digitalEntitlements.id,
      orderId: orders.id,
      purchasedAt: orders.date,
      paymentStatus: orders.paymentStatus,
      orderStatus: orders.status,
      productName: products.name,
      fileName: products.digitalFileName,
      fileSize: products.digitalFileSize,
      fileKey: products.digitalFileKey,
      productMax: products.digitalMaxDownloads,
      overrideMax: digitalEntitlements.maxDownloads,
      entitlementCount: digitalEntitlements.downloadCount,
      lastDownloadAt: digitalEntitlements.lastDownloadAt,
      expiresAt: digitalEntitlements.expiresAt,
      revokedAt: digitalEntitlements.revokedAt,
      storeName: stores.name,
      storeSlug: stores.slug,
    })
    .from(digitalEntitlements)
    .innerJoin(orders, eq(orders.id, digitalEntitlements.orderId))
    .innerJoin(stores, eq(stores.id, digitalEntitlements.storeId))
    .leftJoin(products, eq(products.id, digitalEntitlements.productId))
    .where(eq(digitalEntitlements.token, token))
    .limit(1)

  if (!row) return { ...EMPTY, reason: 'not-found', token }

  const base: DigitalAccessInfo = {
    reason: 'ready',
    token,
    entitlementId: row.entitlementId,
    orderId: row.orderId,
    storeName: row.storeName || 'la boutique',
    storeSlug: row.storeSlug || null,
    productName: row.productName || 'Fichier numérique',
    fileName: row.fileName || null,
    fileSize: row.fileSize ? Number(row.fileSize) : null,
    fileKey: row.fileKey || null,
    downloadCount: Number(row.entitlementCount) || 0,
    maxDownloads: effectiveMax(row.overrideMax, row.productMax),
    expiresAt: row.expiresAt ? new Date(row.expiresAt) : null,
    revokedAt: row.revokedAt ? new Date(row.revokedAt) : null,
    purchasedAt: row.purchasedAt ? new Date(row.purchasedAt) : null,
  }

  if (CANCELLED_STATUSES.has(String(row.orderStatus || '').toUpperCase())) {
    return { ...base, reason: 'cancelled' }
  }
  if (String(row.paymentStatus || '').toUpperCase() !== 'PAID') {
    return { ...base, reason: 'unpaid' }
  }
  if (base.revokedAt) return { ...base, reason: 'revoked' }
  if (base.expiresAt && base.expiresAt.getTime() < Date.now()) {
    return { ...base, reason: 'expired' }
  }
  if (base.maxDownloads > 0 && base.downloadCount >= base.maxDownloads) {
    return { ...base, reason: 'quota' }
  }
  if (!base.fileKey) return { ...base, reason: 'no-file' }

  return base
})

/** Statut HTTP associé au refus, pour le flux direct. */
export function digitalAccessStatus(reason: DigitalAccessReason): number {
  switch (reason) {
    case 'invalid':
    case 'not-found':
      return 404
    case 'no-file':
      return 404
    case 'unpaid':
      return 402
    case 'cancelled':
    case 'revoked':
      return 403
    case 'expired':
      return 410
    case 'quota':
      return 429
    default:
      return 200
  }
}
