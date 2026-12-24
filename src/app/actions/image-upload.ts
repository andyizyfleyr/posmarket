'use server'

/**
 * Envoi des visuels produits : le navigateur dépose l'image directement dans
 * R2 via une URL présignée.
 *
 * Pourquoi : les photos voyageaient en data-URI dans l'appel « enregistrer le
 * produit ». Une fonction serverless n'accepte qu'environ 4,5 Mo de corps ;
 * avec deux ou trois photos, l'enregistrement échouait sans message utile (le
 * navigateur ne recevait qu'une erreur React minifiée) et le produit n'était
 * jamais créé. Ici, seule l'URL publique circule.
 */

import { createClient } from '@/utils/supabase/server';
import { createImageUploadUrl, isR2Configured, productImageKey } from '@/lib/r2';

export type ImageUploadTicket = {
  success: boolean;
  error?: string;
  uploadUrl?: string;
  publicUrl?: string;
};

export async function requestImageUploadAction(input: {
  fileName?: string;
  contentType?: string;
}): Promise<ImageUploadTicket> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { success: false, error: 'Non authentifié' };

    if (!isR2Configured()) {
      return { success: false, error: 'Stockage non configuré' };
    }

    const contentType = String(input?.contentType || 'image/webp').slice(0, 80);
    if (!contentType.startsWith('image/')) {
      return { success: false, error: 'Format non pris en charge.' };
    }

    const key = productImageKey(String(input?.fileName || 'photo.webp'));
    const signed = await createImageUploadUrl(key, contentType);
    if (!signed) return { success: false, error: 'Envoi indisponible pour le moment.' };

    return { success: true, uploadUrl: signed.uploadUrl, publicUrl: signed.publicUrl };
  } catch (error) {
    console.error('[image-upload] préparation impossible', error);
    return { success: false, error: 'Envoi indisponible pour le moment.' };
  }
}
