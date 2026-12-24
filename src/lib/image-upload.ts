/**
 * Préparation d'un visuel produit côté navigateur.
 *
 * 1. l'image est réduite et convertie en WebP (comme avant) ;
 * 2. elle part **directement** vers R2 via une URL présignée ;
 * 3. c'est son URL publique qui rejoint le formulaire.
 *
 * L'ordre importe : une data-URI dans le formulaire, c'est plusieurs mégaoctets
 * dans le corps de l'action « enregistrer le produit », et une fonction
 * serverless refuse au-delà d'environ 4,5 Mo. Le repli data-URI reste possible
 * (stockage indisponible, navigateur sans réseau vers R2) pour ne jamais
 * bloquer la saisie.
 */

import { requestImageUploadAction } from '@/app/actions/image-upload';
import { fileToBase64, optimizeImage } from '@/utils/image-optimization';

async function uploadToR2(file: File): Promise<string | null> {
  const contentType = file.type || 'image/webp';
  try {
    const ticket = await requestImageUploadAction({
      fileName: file.name || 'photo.webp',
      contentType,
    });
    if (!ticket.success || !ticket.uploadUrl || !ticket.publicUrl) return null;
    const response = await fetch(ticket.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      body: file,
    });
    if (response.ok) return ticket.publicUrl;
    console.error('[image-upload] dépôt refusé', response.status);
  } catch (error) {
    console.error('[image-upload] dépôt direct impossible', error);
  }
  return null;
}

/** Photo de produit : réduite, convertie en WebP, puis déposée sur R2. */
export async function prepareProductImage(file: File): Promise<string> {
  const optimized = await optimizeImage(file);
  return (await uploadToR2(optimized)) ?? fileToBase64(optimized);
}

/**
 * Image de description : les GIF animés restent tels quels (une conversion en
 * WebP figerait l'animation), le reste est optimisé puis déposé sur R2.
 */
export async function prepareDescriptionImage(file: File): Promise<string> {
  const isGif = /gif/i.test(file.type);
  const ready = isGif ? file : await optimizeImage(file);
  return (await uploadToR2(ready)) ?? fileToBase64(ready);
}
