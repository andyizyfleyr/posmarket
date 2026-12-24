import { NextResponse } from 'next/server'
import { db } from '@/db'
import { digitalEntitlements, orders, products } from '@/db/schema'
import { eq, sql } from 'drizzle-orm'
import { createDigitalDownloadUrl } from '@/lib/r2'

/**
 * Téléchargement d'un produit digital.
 *
 * Le jeton est l'unique preuve d'achat : il est créé avec la commande, n'est
 * jamais exposé publiquement et reste subordonné au paiement. Le fichier
 * lui-même n'est jamais servi par ce serveur — on redirige vers une URL
 * présignée R2 valable cinq minutes, ce qui évite de faire transiter des
 * centaines de mégaoctets par la fonction.
 */
export const dynamic = 'force-dynamic'

const CANCELLED_STATUSES = new Set(['CANCELLED', 'ANNULEE', 'REFUNDED', 'REMBOURSEE'])

function message(status: number, text: string) {
  return new NextResponse(text, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  })
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params
  // Un jeton fait 43 caractères (32 octets base64url) : tout le reste est du bruit.
  if (!token || token.length < 20 || token.length > 80 || !/^[A-Za-z0-9_-]+$/.test(token)) {
    return message(404, 'Lien de téléchargement invalide.')
  }

  // Aucune exception ne doit sortir en HTML brut : un acheteur qui clique sur
  // son lien doit toujours lire une phrase compréhensible.
  try {
    return await serveDownload(token)
  } catch (error) {
    console.error('[digital] téléchargement impossible', error)
    return message(503, 'Téléchargement momentanément indisponible. Réessayez dans un instant.')
  }
}

async function serveDownload(token: string) {
  const [row] = await db
    .select({
      id: digitalEntitlements.id,
      fileKey: products.digitalFileKey,
      fileName: products.digitalFileName,
      productName: products.name,
      paymentStatus: orders.paymentStatus,
      orderStatus: orders.status,
    })
    .from(digitalEntitlements)
    .innerJoin(orders, eq(orders.id, digitalEntitlements.orderId))
    .leftJoin(products, eq(products.id, digitalEntitlements.productId))
    .where(eq(digitalEntitlements.token, token))
    .limit(1)

  if (!row) return message(404, 'Lien de téléchargement introuvable.')

  if (CANCELLED_STATUSES.has(String(row.orderStatus || '').toUpperCase())) {
    return message(403, 'Cette commande a été annulée : le téléchargement est fermé.')
  }
  if (String(row.paymentStatus || '').toUpperCase() !== 'PAID') {
    return message(
      402,
      'Cette commande n’est pas encore réglée. Le téléchargement s’ouvrira dès la confirmation du paiement.',
    )
  }
  if (!row.fileKey) {
    return message(404, 'Le vendeur n’a pas encore déposé le fichier de ce produit.')
  }

  const url = await createDigitalDownloadUrl(row.fileKey, row.fileName || row.productName || 'fichier')
  if (!url) return message(503, 'Téléchargement momentanément indisponible.')

  // Compteur d'usage : sert au vendeur et au support, jamais bloquant.
  await db
    .update(digitalEntitlements)
    .set({ downloadCount: sql`${digitalEntitlements.downloadCount} + 1`, lastDownloadAt: new Date() })
    .where(eq(digitalEntitlements.id, row.id))
    .catch(() => undefined)

  return NextResponse.redirect(url, {
    status: 302,
    headers: { 'cache-control': 'no-store' },
  })
}
