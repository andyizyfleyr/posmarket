/**
 * Dimensions exigées pour une photo de couverture de boutique.
 *
 * La couverture occupe toute la largeur de la vitrine (≈ 340 px sur téléphone,
 * 1 250 à 1 500 px sur ordinateur) dans une bande dont la hauteur va de 96 à
 * 288 px selon le gabarit. Deux défauts reviennent sans cesse :
 *
 *  — une image **carrée ou portrait** : le recadrage ne garde qu'une tranche et
 *    le sujet disparaît ;
 *  — une image **trop petite** : agrandie sur toute la largeur, elle est floue.
 *
 * D'où une règle unique, vérifiée **avant l'envoi** : format paysage 3:1,
 * 1 200 × 400 px au minimum, 2 400 × 800 px conseillés. Le ratio toléré reste
 * souple (± 8 %) pour ne pas rejeter une photo simplement parce qu'elle a été
 * redimensionnée par un téléphone.
 */

/** Dimensions conseillées (celles que produit aussi le dépôt). */
export const COVER_TARGET = { width: 2400, height: 800 } as const;

/** Plancher absolu : en dessous, la bande serait agrandie sur ordinateur. */
export const COVER_MIN = { width: 1200, height: 400 } as const;

/** Ratio paysage attendu (largeur / hauteur). */
export const COVER_RATIO = 3;

/** Tolérance autour du ratio cible : ± 8 %. */
export const COVER_RATIO_TOLERANCE = 0.08;

/** Rappel affiché à côté des boutons de dépôt. */
export const COVER_HINT =
  'Paysage 3:1 — 2 400 × 800 px conseillés, 1 200 × 400 px minimum.';

export type CoverVerdict =
  | { ok: true; width: number; height: number; ratio: number }
  | {
      ok: false;
      width: number;
      height: number;
      ratio: number;
      /** `size` : trop petite. `ratio` : pas au format paysage 3:1. */
      reason: 'size' | 'ratio' | 'unknown';
      message: string;
    };

/** Formate « 2 400 × 800 » (espaces insécables fines, lecture rapide). */
function formatSize(width: number, height: number): string {
  const fr = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
  return `${fr.format(Math.round(width))} × ${fr.format(Math.round(height))}`;
}

/** Ratio lisible : « 0,75:1 », « 3:1 ». */
function formatRatio(ratio: number): string {
  const value = Number.isFinite(ratio) ? ratio : 0;
  const rounded = Math.round(value * 100) / 100;
  return `${String(rounded).replace('.', ',')}:1`;
}

/**
 * Verdict sur une paire largeur / hauteur.
 *
 * Fonction pure : elle sert au navigateur (avant l'envoi) et au serveur (garde
 * de sécurité), pour qu'une même image ne soit jamais jugée deux fois
 * différemment.
 */
export function inspectCoverSize(width: number, height: number): CoverVerdict {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return {
      ok: false,
      width: 0,
      height: 0,
      ratio: 0,
      reason: 'unknown',
      message: 'Image illisible. Choisissez un fichier JPG, PNG ou WebP.',
    };
  }

  const ratio = width / height;
  const base = { width, height, ratio };
  const minimum = `${formatSize(COVER_MIN.width, COVER_MIN.height)} px`;
  const recommended = `${formatSize(COVER_TARGET.width, COVER_TARGET.height)} px`;

  if (width < COVER_MIN.width || height < COVER_MIN.height) {
    return {
      ok: false,
      ...base,
      reason: 'size',
      message: `Image trop petite : ${formatSize(width, height)} px. Il faut au moins ${minimum} (${recommended} conseillés).`,
    };
  }

  const minRatio = COVER_RATIO * (1 - COVER_RATIO_TOLERANCE);
  const maxRatio = COVER_RATIO * (1 + COVER_RATIO_TOLERANCE);

  if (ratio < minRatio || ratio > maxRatio) {
    const shape = ratio < 1 ? 'haute (portrait)' : 'peu allongée';
    return {
      ok: false,
      ...base,
      reason: 'ratio',
      message: `Image ${shape} : ${formatSize(width, height)} px, ratio ${formatRatio(ratio)}. Recadrez-la en paysage 3:1 (${recommended}, ou ${minimum} minimum) puis réessayez.`,
    };
  }

  return { ok: true, ...base };
}

/** Dimensions d'un fichier image, lues localement (aucun envoi). */
export async function readImageSize(file: File): Promise<{ width: number; height: number }> {
  // `createImageBitmap` est rapide et ne monte rien dans le DOM ; il manque sur
  // les navigateurs anciens, d'où le repli par `<img>`.
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      const size = { width: bitmap.width, height: bitmap.height };
      bitmap.close?.();
      return size;
    } catch {
      // fichier exotique (HEIC…) : on essaie la voie classique
    }
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Image illisible'));
    };
    image.src = url;
  });
}

/** Contrôle complet d'un fichier de couverture (dimensions uniquement). */
export async function inspectCoverFile(file: File): Promise<CoverVerdict> {
  try {
    const size = await readImageSize(file);
    return inspectCoverSize(size.width, size.height);
  } catch {
    return {
      ok: false,
      width: 0,
      height: 0,
      ratio: 0,
      reason: 'unknown',
      message: 'Image illisible. Choisissez un fichier JPG, PNG ou WebP.',
    };
  }
}
