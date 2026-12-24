import { NextResponse } from 'next/server'
import { db } from '@/db'
import { digitalEntitlements, orders, products } from '@/db/schema'
import { eq, sql } from 'drizzle-orm'
import {
  createDigitalDownloadUrl,
  DIGITAL_PART_KEY_RE,
  getDigitalObjectBody,
  listDigitalPartKeys,
  sanitizeDigitalFileName,
} from '@/lib/r2'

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
/** Un fichier découpé est recollé à la volée : la réponse peut durer. */
export const maxDuration = 300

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
      revokedAt: digitalEntitlements.revokedAt,
      expiresAt: digitalEntitlements.expiresAt,
      downloadCount: digitalEntitlements.downloadCount,
      maxDownloads: products.digitalMaxDownloads,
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
  if (row.revokedAt) {
    return message(
      403,
      'Cet accès a été fermé par la boutique. Si vous pensez qu’il s’agit d’une erreur, contactez-la : elle peut vous renvoyer un nouveau lien.',
    )
  }
  if (row.expiresAt && new Date(row.expiresAt).getTime() < Date.now()) {
    return message(
      410,
      'Ce lien de téléchargement a expiré. Demandez un nouveau lien à la boutique : votre achat reste valable.',
    )
  }
  const maxDownloads = Number(row.maxDownloads) || 0
  if (maxDownloads > 0 && Number(row.downloadCount) >= maxDownloads) {
    return message(
      429,
      `Le nombre de téléchargements autorisés pour cet achat (${maxDownloads}) est atteint. Contactez la boutique pour en obtenir davantage.`,
    )
  }
  if (!row.fileKey) {
    return message(404, 'Le vendeur n’a pas encore déposé le fichier de ce produit.')
  }

  // Fichier découpé (bucket sans CORS, fichier lourd) : on recolle les morceaux.
  if (DIGITAL_PART_KEY_RE.test(row.fileKey)) {
    const download = await streamParts(
      row.fileKey,
      row.fileName || row.productName || 'fichier',
    )
    if (download) {
      await countDownload(row.id)
      return download
    }
    return message(503, 'Téléchargement momentanément indisponible. Réessayez dans un instant.')
  }

  const url = await createDigitalDownloadUrl(row.fileKey, row.fileName || row.productName || 'fichier')
  if (!url) return message(503, 'Téléchargement momentanément indisponible.')

  await countDownload(row.id)

  return NextResponse.redirect(url, {
    status: 302,
    headers: { 'cache-control': 'no-store' },
  })
}

/** Compteur d'usage : sert au vendeur et au support, jamais bloquant. */
async function countDownload(entitlementId: string) {
  await db
    .update(digitalEntitlements)
    .set({ downloadCount: sql`${digitalEntitlements.downloadCount} + 1`, lastDownloadAt: new Date() })
    .where(eq(digitalEntitlements.id, entitlementId))
    .catch(() => undefined)
}

/**
 * Recolle les morceaux d'un fichier découpé et les envoie en flux.
 *
 * Le fichier n'est jamais chargé entier en mémoire : chaque morceau est lu
 * depuis R2 puis poussé tel quel dans la réponse.
 */
async function streamParts(firstKey: string, fileName: string): Promise<Response | null> {
  const prefix = firstKey.replace(/part-\d+$/, '')
  const keys = await listDigitalPartKeys(prefix)
  if (keys.length === 0) return null

  const safeName = sanitizeDigitalFileName(fileName)
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for (const key of keys) {
          const body = await getDigitalObjectBody(key)
          if (!body) {
            controller.error(new Error('morceau illisible'))
            return
          }
          for await (const chunk of body) {
            controller.enqueue(chunk)
          }
        }
        controller.close()
      } catch (error) {
        controller.error(error)
      }
    },
  })

  return new Response(stream, {
    status: 200,
    headers: {
      'content-type': 'application/octet-stream',
      'content-disposition': `attachment; filename="${safeName}"`,
      'cache-control': 'no-store',
    },
  })
}
