/**
 * Envoi d'un fichier digital depuis le navigateur du vendeur.
 *
 * Le fichier part directement vers R2 via une URL présignée : ni le corps de
 * la requête serveur (limité à 4,5 Mo) ni la bande passante de la fonction ne
 * sont sollicités. La clé est ensuite confirmée côté serveur, qui vérifie
 * qu'elle appartient bien au produit avant de l'enregistrer.
 */

import { confirmDigitalFileAction, requestDigitalUploadAction } from '@/app/actions/digital'

export type DigitalUploadResult =
  | { success: true }
  | { success: false; error: string }

export async function uploadDigitalFile(
  productId: string,
  file: File,
  onProgress?: (percent: number) => void,
): Promise<DigitalUploadResult> {
  if (!productId) return { success: false, error: 'Enregistrez le produit avant de déposer le fichier.' }
  if (!file || file.size === 0) return { success: false, error: 'Fichier vide.' }

  const contentType = file.type || 'application/octet-stream'
  try {
    return await runUpload(productId, file, contentType, onProgress)
  } catch (error) {
    // Une action serveur qui échoue (réponse RSC en erreur, coupure réseau)
    // remonte sinon comme un message React incompréhensible : on préfère une
    // phrase qui dit quoi faire.
    console.error('[digital] envoi du fichier interrompu', error)
    return {
      success: false,
      error: 'Envoi interrompu. Vérifiez votre connexion puis réessayez.',
    }
  }
}

async function runUpload(
  productId: string,
  file: File,
  contentType: string,
  onProgress?: (percent: number) => void,
): Promise<DigitalUploadResult> {
  const ticket = await requestDigitalUploadAction(productId, {
    fileName: file.name,
    contentType,
    size: file.size,
  })
  if (!ticket.success || !ticket.uploadUrl || !ticket.key) {
    return { success: false, error: ticket.error || 'Envoi impossible pour le moment.' }
  }

  try {
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open('PUT', ticket.uploadUrl as string)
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
      xhr.onerror = () => reject(new Error('Connexion interrompue pendant l’envoi.'))
      xhr.send(file)
    })
  } catch (error) {
    /*
     * Un `onerror` sur PUT présigné signifie presque toujours la même chose :
     * le navigateur n'a pas obtenu l'autorisation CORS du bucket. Le message
     * brut (« Connexion interrompue ») laissait croire à un problème de réseau
     * alors que la connexion est bonne — il faut le dire clairement pour que
     * le vendeur ne réessaie pas en boucle.
     */
    const raw = error instanceof Error ? error.message : ''
    console.error('[digital] PUT présigné refusé', raw || error)
    if (/connexion interrompue|network|failed to fetch/i.test(raw)) {
      return {
        success: false,
        error:
          'Le stockage a bloqué l’envoi direct du fichier (règle CORS du bucket). Prévenez l’administrateur : le fichier n’a pas été déposé.',
      }
    }
    return {
      success: false,
      error: raw || 'Envoi interrompu.',
    }
  }

  const confirmed = await confirmDigitalFileAction(productId, {
    key: ticket.key,
    fileName: file.name,
    size: file.size,
    contentType,
  })
  if (!confirmed.success) {
    return { success: false, error: confirmed.error || 'Le fichier n’a pas pu être enregistré.' }
  }
  return { success: true }
}

export { formatFileSize } from '@/utils/file-size'
