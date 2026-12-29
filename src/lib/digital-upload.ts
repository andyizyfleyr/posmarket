/**
 * Envoi d'un fichier digital depuis le navigateur du vendeur.
 *
 * Trois étapes, toutes par HTTP (jamais par Server Action : un identifiant
 * d'action périmé après un déploiement faisait échouer l'envoi avec « Vérifiez
 * votre connexion », alors que la connexion était bonne).
 *
 * 1. `/api/seller/digital/upload-ticket` : valide l'accès au produit et rend
 *    une URL présignée + la clé (préfixe boutique/produit, aléatoire).
 * 2. le fichier part **directement** vers R2 (aucune limite de taille) ;
 * 3. `/api/seller/digital/confirm` : le serveur vérifie que l'objet existe et
 *    enregistre la clé sur le produit.
 *
 * Si R2 refuse le dépôt direct (règle CORS absente sur le bucket) et que le
 * fichier tient sous 4 Mo, `/api/seller/digital/relay` le dépose depuis le
 * serveur : le vendeur n'a pas à comprendre le problème, son fichier part
 * quand même.
 */

export type DigitalUploadResult =
  | {
      success: true
      /** Renseigné pour un fichier de variante : la fiche met à jour sa ligne. */
      file?: { variantId: string; fileKey: string | null; fileName: string | null; fileSize: number | null }
    }
  | { success: false; error: string }

/** Marge sous la limite de corps d'une fonction serverless (~4,5 Mo). */
const RELAY_MAX_BYTES = 4 * 1024 * 1024;

/** Taille d'un morceau quand le fichier est découpé pour passer par le serveur. */
const CHUNK_BYTES = 3_500_000;

const NETWORK_MESSAGE =
  'Connexion interrompue. Vérifiez votre réseau puis réessayez.'

type TicketResponse = {
  success?: boolean
  error?: string
  uploadUrl?: string
  key?: string
  file?: { variantId: string; fileKey: string | null; fileName: string | null; fileSize: number | null }
}

async function postJson<T>(url: string, body: unknown): Promise<T | null> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: JSON.stringify(body),
  })
  const text = await response.text()
  if (!text) return null
  try {
    return JSON.parse(text) as T
  } catch {
    return null
  }
}

/** PUT présigné, avec progression (XHR : `fetch` n'expose pas l'avancement). */
function putWithProgress(
  url: string,
  file: File,
  contentType: string,
  onProgress?: (percent: number) => void,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', url)
    xhr.setRequestHeader('Content-Type', contentType)
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100))
      }
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve()
      else reject(new Error(`Envoi refusé (${xhr.status}).`))
    }
    xhr.onerror = () => reject(new Error('Depot direct refuse par le stockage.'))
    xhr.ontimeout = () => reject(new Error('Depot direct expire.'))
    xhr.send(file)
  })
}

/** Dépôt par le serveur : même origine, donc jamais bloqué par le CORS. */
function relayWithProgress(
  productId: string,
  file: File,
  onProgress?: (percent: number) => void,
  variantId?: string,
): Promise<DigitalUploadResult> {
  return new Promise<DigitalUploadResult>((resolve) => {
    const form = new FormData()
    form.append('productId', productId)
    if (variantId) form.append('variantId', variantId)
    form.append('file', file, file.name || 'fichier')

    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/seller/digital/relay')
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100))
      }
    }
    xhr.onload = () => {
      const parsed = (() => {
        try {
          return JSON.parse(xhr.responseText) as TicketResponse
        } catch {
          return null
        }
      })()
      if (xhr.status >= 200 && xhr.status < 300 && parsed?.success) {
        resolve({ success: true, file: parsed?.file })
        return
      }
      resolve({
        success: false,
        error: parsed?.error || `Envoi refusé (${xhr.status}).`,
      })
    }
    xhr.onerror = () => resolve({ success: false, error: NETWORK_MESSAGE })
    xhr.send(form)
  })
}

/** Envoi d'un morceau (même origine : jamais bloqué par le CORS). */
function postFormWithProgress(
  url: string,
  form: FormData,
  onProgress?: (loaded: number, total: number) => void,
): Promise<{ ok: boolean; data: TicketResponse | null }> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', url)
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) onProgress(event.loaded, event.total)
    }
    xhr.onload = () => {
      const parsed = (() => {
        try {
          return JSON.parse(xhr.responseText) as TicketResponse
        } catch {
          return null
        }
      })()
      resolve({ ok: xhr.status >= 200 && xhr.status < 300 && !!parsed?.success, data: parsed })
    }
    xhr.onerror = () => resolve({ ok: false, data: null })
    xhr.send(form)
  })
}

/**
 * Envoi découpé : le fichier traverse le serveur morceau par morceau.
 *
 * C'est la seule voie quand le bucket refuse le dépôt direct (CORS absent) et
 * que le fichier dépasse la limite d'un corps de fonction serverless.
 */
async function chunkedUpload(
  productId: string,
  file: File,
  onProgress?: (percent: number) => void,
  variantId?: string,
): Promise<DigitalUploadResult> {
  let start: (TicketResponse & { prefix?: string }) | null = null
  try {
    start = await postJson<TicketResponse & { prefix?: string }>(
      '/api/seller/digital/chunks/start',
      {
        productId,
        variantId,
        fileName: file.name,
        contentType: file.type || 'application/octet-stream',
        size: file.size,
      },
    )
  } catch (error) {
    console.error('[digital] ouverture de l’envoi découpé impossible', error)
    return { success: false, error: NETWORK_MESSAGE }
  }
  if (!start?.success || !start.key || !start.prefix) {
    return {
      success: false,
      error: start?.error || 'Envoi impossible pour le moment. Réessayez.',
    }
  }

  const prefix = start.prefix
  const total = file.size
  let sent = 0
  let index = 1

  while (sent < total) {
    const slice = file.slice(sent, Math.min(sent + CHUNK_BYTES, total))
    const form = new FormData()
    form.append('prefix', prefix)
    form.append('index', String(index))
    form.append('file', slice, `${file.name}.part${index}`)

    const base = sent
    const result = await postFormWithProgress('/api/seller/digital/chunks/part', form, (loaded) => {
      if (onProgress) onProgress(Math.min(99, Math.round(((base + loaded) / total) * 100)))
    })
    if (!result.ok) {
      return {
        success: false,
        error:
          result.data?.error ||
          'Un morceau du fichier n’a pas pu être envoyé. Vérifiez votre connexion puis réessayez.',
      }
    }

    sent += slice.size
    index += 1
  }

  let finished: TicketResponse | null = null
  try {
    finished = await postJson<TicketResponse>('/api/seller/digital/chunks/finish', {
      productId,
      variantId,
      key: start.key,
      fileName: file.name,
      size: file.size,
      contentType: file.type || 'application/octet-stream',
    })
  } catch (error) {
    console.error('[digital] clôture de l’envoi découpé impossible', error)
    return { success: false, error: NETWORK_MESSAGE }
  }
  if (!finished?.success) {
    return {
      success: false,
      error: finished?.error || "Le fichier n'a pas pu être enregistré. Réessayez.",
    }
  }
  if (onProgress) onProgress(100)
  return { success: true, file: finished.file }
}

export async function uploadDigitalFile(
  productId: string,
  file: File,
  onProgress?: (percent: number) => void,
  /** Fichier d'une variante : la clé s'accroche à cette variante. */
  variantId?: string,
): Promise<DigitalUploadResult> {
  if (!productId) {
    return { success: false, error: 'Enregistrez le produit avant de déposer le fichier.' }
  }
  if (!file || file.size === 0) return { success: false, error: 'Fichier vide.' }

  const contentType = file.type || 'application/octet-stream'

  // 1. Autorisation + clé.
  let ticket: TicketResponse | null = null
  try {
    ticket = await postJson<TicketResponse>('/api/seller/digital/upload-ticket', {
      productId,
      variantId,
      fileName: file.name,
      contentType,
      size: file.size,
    })
  } catch (error) {
    console.error('[digital] préparation de l’envoi impossible', error)
    return { success: false, error: NETWORK_MESSAGE }
  }
  if (!ticket?.success || !ticket.key) {
    return {
      success: false,
      error: ticket?.error || 'Envoi impossible pour le moment. Réessayez.',
    }
  }

  // 2. Dépôt direct sur R2 (aucune limite de taille).
  let directUploaded = false
  if (ticket.uploadUrl) {
    try {
      await putWithProgress(ticket.uploadUrl, file, contentType, onProgress)
      directUploaded = true
    } catch (error) {
      /*
       * `onerror` sur un PUT présigné signifie presque toujours l'absence de
       * règle CORS sur le bucket : le navigateur n'obtient pas l'autorisation
       * d'écrire. On ne s'arrête pas là — un repli serveur existe.
       */
      console.error('[digital] dépôt direct refusé', error)
    }
  }

  // 3. Repli serveur pour les fichiers légers.
  if (!directUploaded) {
    if (file.size <= RELAY_MAX_BYTES) {
      return relayWithProgress(productId, file, onProgress, variantId)
    }
    /*
     * Fichier trop lourd pour un envoi en une requête : il est découpé et
     * traverse le serveur morceau par morceau. Plus lent qu'un dépôt direct,
     * mais il aboutit sans toucher à la configuration du bucket.
     */
    return chunkedUpload(productId, file, onProgress, variantId)
  }

  // 4. Confirmation : le serveur vérifie l'objet puis enregistre la clé.
  let confirmed: TicketResponse | null = null
  try {
    confirmed = await postJson<TicketResponse>('/api/seller/digital/confirm', {
      productId,
      variantId,
      key: ticket.key,
      fileName: file.name,
      size: file.size,
      contentType,
    })
  } catch (error) {
    console.error('[digital] confirmation impossible', error)
    return { success: false, error: NETWORK_MESSAGE }
  }
  if (!confirmed?.success) {
    return {
      success: false,
      error: confirmed?.error || "Le fichier n'a pas pu être enregistré. Réessayez.",
    }
  }
  return { success: true, file: confirmed.file }
}

export { formatFileSize } from '@/utils/file-size'
