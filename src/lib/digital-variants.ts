/**
 * Variantes d'un contenu numérique.
 *
 * Une variante, c'est un contenu livrable différent pour un même produit :
 * « PDF seul » et « PDF + vidéo », ou « Standard » et « Pack complet ». Elle
 * porte son propre libellé, son propre prix et son propre fichier — c'est le
 * modèle de Lemon Squeezy et de Gumroad, et c'est ce que l'acheteur comprend.
 *
 * Le fichier d'une variante est facultatif : une variante sans fichier propre
 * livre le fichier principal du produit. C'est ce qui permet de vendre
 * « PDF » (fichier principal) et « PDF + vidéo » (fichier propre) sans
 * redéposer deux fois le même PDF.
 */

export const DIGITAL_VARIANTS_MAX = 6;

export type DigitalVariant = {
  id: string;
  label: string;
  /** Prix propre à la variante. `null` = prix du produit. */
  price: number | null;
  /** Fichier propre. Vide = fichier principal du produit. */
  fileKey: string | null;
  fileName: string | null;
  fileSize: number | null;
};

/** Fichier déposé : le vendeur peut le voir, l'acheteur le télécharger. */
export function variantHasFile(variant: DigitalVariant | null | undefined): boolean {
  return !!variant?.fileKey;
}

/**
 * Normalise une variante venue du formulaire ou de la base. Renvoie `null` si
 * la ligne ne dit rien d'exploitable (ni libellé, ni prix, ni fichier) : une
 * ligne vide ne doit pas créer une variante fantôme dans la boutique.
 */
export function sanitizeDigitalVariant(raw: unknown, index = 0): DigitalVariant | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;

  const label = String(value.label || '').trim().slice(0, 40);
  const rawPrice = value.price;
  const price =
    rawPrice === null || rawPrice === undefined || rawPrice === ''
      ? null
      : Number(rawPrice);
  const fileKey = String(value.fileKey || '').trim().slice(0, 400) || null;
  const fileName = String(value.fileName || '').trim().slice(0, 180) || null;
  const fileSize = Number(value.fileSize);

  if (!label && price === null && !fileKey) return null;
  if (price !== null && (!Number.isFinite(price) || price < 0)) return null;

  const id =
    String(value.id || '').trim().slice(0, 60) ||
    `v${index + 1}-${Math.random().toString(36).slice(2, 8)}`;

  return {
    id,
    label: label || `Variante ${index + 1}`,
    price: price === null ? null : Math.round(price),
    fileKey,
    fileName,
    fileSize: Number.isFinite(fileSize) && fileSize > 0 ? fileSize : null,
  };
}

export function sanitizeDigitalVariants(raw: unknown): DigitalVariant[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: DigitalVariant[] = [];
  for (const [index, entry] of raw.slice(0, DIGITAL_VARIANTS_MAX).entries()) {
    const variant = sanitizeDigitalVariant(entry, index);
    if (!variant) continue;
    if (seen.has(variant.label.toLowerCase())) continue;
    seen.add(variant.label.toLowerCase());
    out.push(variant);
  }
  return out;
}

/** Lecture défensive d'une colonne `jsonb`. */
export function readDigitalVariants(raw: unknown): DigitalVariant[] {
  return sanitizeDigitalVariants(raw);
}

/** Écriture en base : on ne garde que ce qui est stockable. */
export function writeDigitalVariants(raw: unknown): DigitalVariant[] {
  return sanitizeDigitalVariants(raw);
}
