import { cache } from 'react'
import { db } from '@/db'
import { digitalBookings, digitalEntitlements, orders, products, stores } from '@/db/schema'
import { eq } from 'drizzle-orm'
import { accessHeadline, normalizeDigitalKind, type DigitalKind } from '@/lib/digital-cta'
import { sanitizeDigitalLinks, type DigitalLink } from '@/lib/digital-links'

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
  /** L'accès acheté est terminé (durée d'abonnement, location écoulée). */
  | 'access-ended'
  /** Précommande : la sortie n'est pas encore arrivée. */
  | 'upcoming'
  /** Location réservée : la date de début n'est pas encore arrivée. */
  | 'rental-upcoming'
  /** Licence sans clé disponible : le vendeur doit réapprovisionner. */
  | 'pending-key'
  /** Rendez-vous annulé par la boutique. */
  | 'cancelled-booking'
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
  /** Montant payé : 0 = offre gratuite, donc pas de « paiement confirmé ». */
  total: number;
  /* ── V2 : le droit n'est plus forcément un fichier ───────────────────── */
  kind: DigitalKind;
  /** Titre de la page d'accès, adapté au type (« Votre rendez-vous »…). */
  headline: string;
  /** Fin de l'accès acheté (abonnement, location) — distincte du lien. */
  accessUntil: Date | null;
  licenseKey: string | null;
  seats: number;
  /** Rendez-vous / session : créneau réservé et lien de session. */
  booking: {
    startsAt: Date;
    endsAt: Date | null;
    status: string;
    joinUrl: string | null;
  } | null;
  /** Lien d'invitation communauté / session (jamais une clé R2). */
  joinUrl: string | null;
  /**
   * Contenu payant livré en liens (accès, location, précommande). Lu à
   * l'ouverture : si le vendeur corrige son lien, tous ses acheteurs suivent.
   */
  links: DigitalLink[];
  /** Sortie annoncée d'une précommande. */
  releaseAt: Date | null;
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
  total: 0,
  kind: 'file',
  headline: 'Vos fichiers',
  accessUntil: null,
  licenseKey: null,
  seats: 1,
  booking: null,
  joinUrl: null,
  links: [],
  releaseAt: null,
};

/**
 * Message unique : la page et le flux direct ne peuvent pas diverger.
 *
 * Deux champs, deux rôles : `title` dit ce qui se passe (3 mots), `body` dit
 * quoi faire (une phrase, une seule action). Une cause par état, jamais de
 * paragraphe : l'acheteur lit cette page debout, sur un téléphone, et il est
 * déjà inquiet.
 */
export const DIGITAL_ACCESS_MESSAGE: Record<DigitalAccessReason, { title: string; body: string }> = {
  invalid: {
    title: 'Lien incomplet',
    body: "Copiez le lien entier depuis l'e-mail de la boutique, ou demandez-en un nouveau.",
  },
  'not-found': {
    title: 'Lien introuvable',
    body: 'Ce lien n’existe pas ou a été supprimé. La boutique peut vous le renvoyer.',
  },
  cancelled: {
    title: 'Commande annulée',
    body: 'Le téléchargement est fermé. Écrivez à la boutique si c’est une erreur.',
  },
  unpaid: {
    title: 'Paiement non confirmé',
    body: 'Le téléchargement s’ouvrira dès la confirmation du paiement. Un e-mail partira à ce moment-là.',
  },
  revoked: {
    title: 'Accès fermé',
    body: 'La boutique a fermé cet accès. Elle peut le rouvrir : écrivez-lui.',
  },
  expired: {
    title: 'Lien expiré',
    body: 'Votre achat reste valable : la boutique peut vous renvoyer un lien.',
  },
  quota: {
    title: 'Téléchargements épuisés',
    body: 'Le quota de cet achat est atteint. La boutique peut vous en accorder d’autres.',
  },
  'no-file': {
    title: 'Fichier pas encore déposé',
    body: 'Vous recevrez un e-mail dès que la boutique l’aura mis en ligne.',
  },
  'access-ended': {
    title: 'Accès terminé',
    body: "La période achetée est écoulée. La boutique peut la prolonger, ou vous pouvez la renouveler.",
  },
  upcoming: {
    title: 'Bientôt disponible',
    body: 'Votre précommande est enregistrée : vous recevrez le contenu le jour de la sortie.',
  },
  'rental-upcoming': {
    title: 'Location réservée',
    body: 'Votre location est confirmée. Le contenu s’ouvrira à la date de début choisie.',
  },
  'pending-key': {
    title: 'Clé en préparation',
    body: 'Votre paiement est enregistré. La boutique vous envoie votre clé dès qu’elle en a une.',
  },
  'cancelled-booking': {
    title: 'Rendez-vous annulé',
    body: 'La boutique a annulé ce créneau. Écrivez-lui pour en choisir un autre.',
  },
  ready: {
    title: 'Votre accès est prêt',
    body: 'Tout est ouvert ci-dessous.',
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
      total: orders.total,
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
      /* V2 */
      kind: digitalEntitlements.kind,
      status: digitalEntitlements.status,
      accessUntil: digitalEntitlements.accessUntil,
      licenseKey: digitalEntitlements.licenseKey,
      seats: digitalEntitlements.seats,
      joinUrl: products.digitalJoinUrl,
      links: products.digitalLinks,
      releaseAt: products.digitalReleaseAt,
      bookingStartsAt: digitalBookings.startsAt,
      bookingEndsAt: digitalBookings.endsAt,
      bookingStatus: digitalBookings.status,
      bookingJoinUrl: digitalBookings.joinUrl,
      context: digitalEntitlements.context,
    })
    .from(digitalEntitlements)
    .innerJoin(orders, eq(orders.id, digitalEntitlements.orderId))
    .innerJoin(stores, eq(stores.id, digitalEntitlements.storeId))
    .leftJoin(products, eq(products.id, digitalEntitlements.productId))
    .leftJoin(digitalBookings, eq(digitalBookings.id, digitalEntitlements.bookingId))
    .where(eq(digitalEntitlements.token, token))
    .limit(1)

  if (!row) return { ...EMPTY, reason: 'not-found', token }

  const kind = normalizeDigitalKind(row.kind)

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
    total: Number(row.total) || 0,
    kind,
    headline: accessHeadline(kind),
    accessUntil: row.accessUntil ? new Date(row.accessUntil) : null,
    licenseKey: row.licenseKey || null,
    seats: Number(row.seats) || 1,
    booking: row.bookingStartsAt
      ? {
          startsAt: new Date(row.bookingStartsAt),
          endsAt: row.bookingEndsAt ? new Date(row.bookingEndsAt) : null,
          status: String(row.bookingStatus || 'confirmed'),
          joinUrl: row.bookingJoinUrl || null,
        }
      : null,
    joinUrl: row.joinUrl || null,
    links: sanitizeDigitalLinks(row.links),
    releaseAt: row.releaseAt ? new Date(row.releaseAt) : null,
  }

  /*
   * Variante livrée : son fichier prime sur le fichier principal du produit.
   * Le nom affiché suit, sinon l'acheteur croirait avoir reçu l'autre version.
   */
  const variant = (row.context as {
    variant?: { fileKey?: string | null; fileName?: string | null; fileSize?: number | null }
  } | null)?.variant
  if (variant?.fileKey) {
    base.fileKey = variant.fileKey
    if (variant.fileName) base.fileName = variant.fileName
    if (variant.fileSize) base.fileSize = Number(variant.fileSize)
  }

  /* Location : l'ouverture est la date de début réservée, pas une sortie. */
  if (kind === 'rental') {
    const start = (row.context as { rentalStartAt?: string } | null)?.rentalStartAt
    const parsed = start ? new Date(start) : null
    if (parsed && !Number.isNaN(parsed.getTime())) base.releaseAt = parsed
  }

  if (CANCELLED_STATUSES.has(String(row.orderStatus || '').toUpperCase())) {
    return { ...base, reason: 'cancelled' }
  }
  if (String(row.paymentStatus || '').toUpperCase() !== 'PAID') {
    return { ...base, reason: 'unpaid' }
  }
  if (base.revokedAt) return { ...base, reason: 'revoked' }
  if (String(row.status || '').toLowerCase() === 'revoked') {
    return { ...base, reason: 'revoked' }
  }
  /*
   * Précommande : le droit existe mais ne s'ouvre qu'à la sortie. On passe
   * AVANT les autres contrôles, sinon l'acheteur lirait « fichier pas encore
   * déposé » alors que sa commande est parfaitement en règle.
   */
  const now = Date.now()
  const opensAt = base.releaseAt ? base.releaseAt.getTime() : null
  if (
    (kind === 'preorder' || kind === 'access') &&
    String(row.status || '').toLowerCase() === 'pending' &&
    opensAt !== null &&
    opensAt > now
  ) {
    return { ...base, reason: 'upcoming' }
  }
  /* Location réservée pour plus tard : rien à ouvrir avant la date. */
  if (kind === 'rental' && base.releaseAt && base.releaseAt.getTime() > now) {
    return { ...base, reason: 'rental-upcoming' }
  }
  /* Rendez-vous annulé par la boutique : plus rien à honorer. */
  if (base.booking && ['cancelled', 'no_show'].includes(base.booking.status)) {
    return { ...base, reason: 'cancelled-booking' }
  }
  if (base.expiresAt && base.expiresAt.getTime() < now) {
    return { ...base, reason: 'expired' }
  }
  /* Accès à durée : abonnement, location. */
  if (base.accessUntil && base.accessUntil.getTime() < now) {
    return { ...base, reason: 'access-ended' }
  }
  if (base.maxDownloads > 0 && base.downloadCount >= base.maxDownloads) {
    return { ...base, reason: 'quota' }
  }
  /* Licence : pas de clé = pas de livraison possible, mais l'achat reste bon. */
  if (kind === 'license' && !base.licenseKey) {
    return { ...base, reason: 'pending-key' }
  }
  /*
   * Un contenu est requis, mais pas forcément un fichier : un accès, une
   * location et une précommande peuvent se livrer par des liens. Un lien
   * suffit donc, et une réservation, une clé ou une invitation n'ont ni l'un
   * ni l'autre.
   */
  const needsFile = kind === 'file'
  if (needsFile && !base.fileKey) return { ...base, reason: 'no-file' }
  if (
    ['access', 'rental', 'preorder'].includes(kind) &&
    !base.fileKey &&
    base.links.length === 0
  ) {
    return { ...base, reason: 'no-file' }
  }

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
    case 'access-ended':
      return 410
    case 'quota':
      return 429
    case 'upcoming':
      return 425
    case 'pending-key':
    case 'cancelled-booking':
      return 409
    default:
      return 200
  }
}
