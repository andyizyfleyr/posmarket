/**
 * Adresse publique d'un fichier acheté.
 *
 * Un e-mail, un SMS ou WhatsApp n'envoient pas « un téléchargement » : ils
 * envoient une adresse. Si cette adresse pointe directement sur le flux
 * (`/api/digital/<jeton>`), le clic déclenche un téléchargement immédiat,
 * sans nom de fichier lisible pour l'acheteur, sans progression, et dans la
 * webview d'une messagerie il ne se passe parfois rien du tout.
 *
 * On pointe donc vers une vraie page (`/telechargement/<jeton>`), en HTTPS :
 * elle s'ouvre dans le navigateur, affiche ce qui a été acheté, l'état du lien
 * et une barre de progression. Le flux direct reste disponible en repli.
 */

export const DIGITAL_DOWNLOAD_PAGE = '/telechargement';

/** Chemin de la page de téléchargement (relatif, pour l'interface). */
export function digitalDownloadPath(token: string): string {
  return `${DIGITAL_DOWNLOAD_PAGE}/${encodeURIComponent(token)}`;
}

/** Même adresse, absolue : e-mails, SMS, CSV exporté. */
export function digitalDownloadUrl(token: string, origin?: string): string {
  const base =
    origin ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    'https://posmarket-eight.vercel.app';
  return `${base.replace(/\/+$/, '')}${digitalDownloadPath(token)}`;
}

/** Flux binaire brut : repli quand la page ne peut pas enregistrer le fichier. */
export function digitalFileApiPath(token: string): string {
  return `/api/digital/${encodeURIComponent(token)}`;
}
