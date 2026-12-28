import sharp from 'sharp';

import { COVER_RATIO, COVER_RATIO_TOLERANCE, COVER_MIN, inspectCoverSize } from './cover-image';

/**
 * Contrôle serveur d'une couverture fournie en base64.
 *
 * Le navigateur vérifie déjà les dimensions avant l'envoi ; ce garde-fou couvre
 * les clients qui enverraient directement une image encodée (anciens
 * formulaires, appels d'action manuels). Il est volontairement **tolérant en
 * cas de panne** : si l'image ne peut pas être décodée, on laisse passer la
 * lecture plutôt que de bloquer un enregistrement légitime.
 */
export async function inspectCoverDataUri(dataUri: string): Promise<
  { ok: true } | { ok: false; message: string }
> {
  const match = /^data:image\/[a-z0-9.+-]+;base64,([\s\S]+)$/i.exec(dataUri);
  if (!match) return { ok: true };

  try {
    const buffer = Buffer.from(match[1], 'base64');
    const meta = await sharp(buffer).metadata();
    if (!meta.width || !meta.height) return { ok: true };

    const verdict = inspectCoverSize(meta.width, meta.height);
    if (verdict.ok) return { ok: true };

    // Message reconstruit sans dépendre du formatage client : le serveur parle
    // de ratio, pas de pixels arrondis par un autre moteur.
    const ratio = (meta.width / meta.height).toFixed(2).replace('.', ',');
    return {
      ok: false,
      message: `Photo de couverture refusée : ${meta.width} × ${meta.height} px (ratio ${ratio}:1). Il faut un paysage ${COVER_RATIO}:1, au minimum ${COVER_MIN.width} × ${COVER_MIN.height} px.`,
    };
  } catch {
    return { ok: true };
  }
}

/** Bornes acceptées, réexportées pour les écrans de réglages. */
export const COVER_RATIO_RANGE = {
  min: COVER_RATIO * (1 - COVER_RATIO_TOLERANCE),
  max: COVER_RATIO * (1 + COVER_RATIO_TOLERANCE),
} as const;
