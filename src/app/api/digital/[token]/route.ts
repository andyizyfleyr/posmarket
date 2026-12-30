import { NextResponse } from 'next/server'
import { db } from '@/db'
import { digitalEntitlements } from '@/db/schema'
import { eq, sql } from 'drizzle-orm'
import {
  DIGITAL_PART_KEY_RE,
  createDigitalDownloadUrl,
  getDigitalObjectBody,
  getDigitalObjectInfo,
  listDigitalPartKeys,
  sanitizeDigitalFileName,
} from '@/lib/r2'
import {
  digitalAccessMessage,
  digitalAccessStatus,
  resolveDigitalAccess,
} from '@/lib/digital-access'
import type { DigitalAccessInfo } from '@/lib/digital-access'
import { refreshTag } from '@/lib/revalidate'

/**
 * Flux de téléchargement d'un produit digital.
 *
 * Deux modes, décidés par `?stream=1` :
 *
 * - sans paramètre : redirection 302 vers une URL présignée R2 (le plus
 *   économique). C'est le lien de repli, et ce que reçoit un client qui suit
 *   simplement l'URL du fichier ;
 * - `?stream=1` : le serveur relaie les octets. Réservé à la page
 *   `/telechargement/<jeton>`, qui en a besoin pour mesurer l'avancement :
 *   une redirection cross-origin ne donne aucun octet à observer au
 *   navigateur (le bucket R2 n'expose pas de CORS).
 *
 * Le jeton est l'unique preuve d'achat. La validité est tranchée par
 * `resolveDigitalAccess`, exactement comme sur la page : les deux surfaces ne
 * peuvent pas se contredire.
 */
export const dynamic = 'force-dynamic'
/** Un fichier découpé est recollé à la volée : la réponse peut durer. */
export const maxDuration = 300

function message(status: number, text: string) {
  return new NextResponse(text, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  })
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params
  const wantsStream = new URL(request.url).searchParams.get('stream') === '1'

  // Aucune exception ne doit sortir en HTML brut : un acheteur qui clique sur
  // son lien doit toujours lire une phrase compréhensible.
  try {
    const info = await resolveDigitalAccess(token)
    if (info.reason !== 'ready') {
      return message(
        digitalAccessStatus(info.reason),
        digitalAccessMessage(info.reason, info.kind).body,
      )
    }
    return wantsStream ? await serveStream(info) : await serveRedirect(info)
  } catch (error) {
    console.error('[digital] téléchargement impossible', error)
    return message(503, 'Téléchargement momentanément indisponible. Réessayez dans un instant.')
  }
}

async function serveRedirect(info: DigitalAccessInfo) {
  if (!info.fileKey) return message(404, digitalAccessMessage('no-file', info.kind).body)
  const busy = () => message(503, 'Téléchargement momentanément indisponible.')

  // Fichier découpé (bucket sans CORS, fichier lourd) : on recolle les morceaux.
  if (DIGITAL_PART_KEY_RE.test(info.fileKey)) {
    const download = await streamParts(info)
    if (!download) return busy()
    await countDownload(info)
    return download
  }

  const url = await createDigitalDownloadUrl(
    info.fileKey,
    info.fileName || info.productName || 'fichier',
  )
  if (!url) return busy()

  await countDownload(info)

  return NextResponse.redirect(url, { status: 302, headers: { 'cache-control': 'no-store' } })
}

/**
 * Relais des octets, avec la taille annoncée quand elle est connue.
 *
 * `content-length` permet à la page de calculer un pourcentage ; la page sait
 * aussi la taille par ses propres métadonnées, donc une en-tête absent ne
 * casse pas la barre de progression.
 */
async function serveStream(info: DigitalAccessInfo) {
  if (!info.fileKey) return message(404, digitalAccessMessage('no-file', info.kind).body)

  const fileName = sanitizeDigitalFileName(info.fileName || info.productName || 'fichier')
  const headers: Record<string, string> = {
    'content-type': 'application/octet-stream',
    'content-disposition': `attachment; filename="${fileName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  }

  /*
   * Le compteur n'est incrémenté qu'une fois le flux réellement terminé : un
   * transfert interrompu (réseau coupé, onglet fermé) ne doit pas consommer un
   * téléchargement sur le quota de l'acheteur.
   */
  const onDone = () => {
    void countDownload(info)
  }

  let stream: ReadableStream<Uint8Array>
  if (DIGITAL_PART_KEY_RE.test(info.fileKey)) {
    const keys = await listDigitalPartKeys(info.fileKey.replace(/part-\d+$/, ''))
    if (keys.length === 0) return message(503, 'Téléchargement momentanément indisponible.')
    const infos = await Promise.all(keys.map((key) => getDigitalObjectInfo(key)))
    const total = infos.reduce((sum, item) => sum + (item?.size || 0), 0)
    if (total > 0) headers['content-length'] = String(total)
    stream = concatStreams(keys, onDone)
  } else {
    const body = await getDigitalObjectBody(info.fileKey)
    if (!body) return message(503, 'Téléchargement momentanément indisponible.')
    const known = info.fileSize || (await getDigitalObjectInfo(info.fileKey))?.size || 0
    if (known > 0) headers['content-length'] = String(known)
    stream = iterableToStream(body, onDone)
  }

  return new Response(stream, { status: 200, headers })
}

function iterableToStream(
  body: AsyncIterable<Uint8Array>,
  onDone: () => void,
): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const chunk of body) controller.enqueue(chunk)
        controller.close()
        onDone()
      } catch (error) {
        controller.error(error)
      }
    },
  })
}

/** Recolle les morceaux d'un fichier découpé, sans jamais tout charger. */
function concatStreams(keys: string[], onDone?: () => void): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for (const key of keys) {
          const body = await getDigitalObjectBody(key)
          if (!body) {
            controller.error(new Error('morceau illisible'))
            return
          }
          for await (const chunk of body) controller.enqueue(chunk)
        }
        controller.close()
        onDone?.()
      } catch (error) {
        controller.error(error)
      }
    },
  })
}

/** Ancien chemin conservé pour les fichiers découpés déjà décrits en base. */
async function streamParts(info: DigitalAccessInfo): Promise<Response | null> {
  if (!info.fileKey) return null
  const keys = await listDigitalPartKeys(info.fileKey.replace(/part-\d+$/, ''))
  if (keys.length === 0) return null
  const safeName = sanitizeDigitalFileName(info.fileName || info.productName || 'fichier')
  return new Response(concatStreams(keys), {
    status: 200,
    headers: {
      'content-type': 'application/octet-stream',
      'content-disposition': `attachment; filename="${safeName}"`,
      'cache-control': 'no-store',
    },
  })
}

/** Compteur d'usage : sert au vendeur et au support, jamais bloquant. */
async function countDownload(info: DigitalAccessInfo) {
  if (!info.entitlementId) return
  await db
    .update(digitalEntitlements)
    .set({ downloadCount: sql`${digitalEntitlements.downloadCount} + 1`, lastDownloadAt: new Date() })
    .where(eq(digitalEntitlements.id, info.entitlementId))
    .catch(() => undefined)
  // Le tableau de bord lit les commandes en cache : sans cela, le retrait
  // n'apparaissait qu'au bout d'une minute.
  if (info.storeId) refreshTag(`orders:${info.storeId}`)
}
