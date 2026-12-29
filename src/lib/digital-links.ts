/**
 * Liens de livraison d'une offre numérique.
 *
 * Un accès, une location ou une précommande ne se livrent pas forcément par un
 * fichier : c'est souvent une URL — espace membre, vidéo privée, dossier
 * partagé. Cette liste est **le contenu payant** : elle n'est jamais envoyée à
 * la boutique publique, seulement à l'acheteur après paiement.
 *
 * Une seule fonction d'assainissement, utilisée par le formulaire vendeur et
 * par l'action serveur : ce qui s'affiche dans l'aperçu est exactement ce qui
 * sera enregistré.
 */

export type DigitalLink = {
  /** Ce que l'acheteur lit devant le lien (« Espace membre », « Vidéo »…). */
  label: string;
  url: string;
};

/** Cinq liens suffisent : au-delà, l'acheteur ne sait plus lequel ouvrir. */
export const DIGITAL_LINKS_MAX = 5;
export const DIGITAL_LINK_LABEL_MAX = 48;
export const DIGITAL_LINK_URL_MAX = 800;

/**
 * Une URL cliquable, ou rien.
 *
 * On n'accepte que `http` et `https` : `javascript:` et `data:` deviendraient
 * un script exécuté chez l'acheteur. Un domaine sans schéma est complété en
 * `https://` — c'est ainsi qu'un vendeur colle son lien WhatsApp.
 */
export function normalizeDigitalLinkUrl(value: unknown): string | null {
  const raw = String(value ?? '').trim().slice(0, DIGITAL_LINK_URL_MAX);
  if (!raw) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (!parsed.hostname.includes('.')) return null;
  if (parsed.username || parsed.password) return null;
  return parsed.toString();
}

/** Libellé lisible par défaut : le nom de domaine, sans « www. ». */
export function defaultDigitalLinkLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '').slice(0, DIGITAL_LINK_LABEL_MAX);
  } catch {
    return 'Lien';
  }
}

/**
 * Nettoie une liste de liens : URLs valides, doublons retirés, cinq maximum.
 * Les entrées vides sont ignorées sans faire échouer le reste.
 */
export function sanitizeDigitalLinks(input: unknown): DigitalLink[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: DigitalLink[] = [];
  for (const item of input) {
    const record = (item ?? {}) as { label?: unknown; url?: unknown };
    const url = normalizeDigitalLinkUrl(record.url ?? item);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const label =
      String(record.label ?? '').trim().slice(0, DIGITAL_LINK_LABEL_MAX) ||
      defaultDigitalLinkLabel(url);
    out.push({ label, url });
    if (out.length >= DIGITAL_LINKS_MAX) break;
  }
  return out;
}

/** Lecture d'une colonne jsonb sans faire confiance à son contenu. */
export function readDigitalLinks(value: unknown): DigitalLink[] {
  return sanitizeDigitalLinks(value);
}
