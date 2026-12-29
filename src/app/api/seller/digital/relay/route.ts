import { NextResponse } from 'next/server';

import { confirmDigitalFileAction, requestDigitalUploadAction } from '@/app/actions/digital';
import { uploadDigitalBytes } from '@/lib/r2';
import { createClient } from '@/utils/supabase/server';

/**
 * Repli : le fichier passe par le serveur.
 *
 * Utilisé quand le navigateur ne peut pas déposer directement sur R2 (règle
 * CORS absente sur le bucket). Une fonction serverless refuse un corps
 * d'environ 4,5 Mo : cette voie ne convient donc qu'aux fichiers légers
 * (gabarits, PDF, e-books). Au-delà, l'envoi direct reste nécessaire.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 4 Mo : marge sous la limite de corps d'une fonction serverless. */
const MAX_BYTES = 4 * 1024 * 1024;

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Votre session a expiré. Rechargez la page puis réessayez.' },
        { status: 401 },
      );
    }

    const form = await request.formData();
    const file = form.get('file');
    const productId = String(form.get('productId') || '');
    if (!(file instanceof File) || !productId) {
      return NextResponse.json(
        { success: false, error: 'Fichier manquant.' },
        { status: 400 },
      );
    }
    if (file.size === 0 || file.size > MAX_BYTES) {
      return NextResponse.json(
        {
          success: false,
          error: 'Fichier trop volumineux pour l’envoi par le serveur (4 Mo maximum).',
        },
        { status: 413 },
      );
    }

    const contentType = file.type || 'application/octet-stream';
    const variantId = String(form.get('variantId') || '').trim() || undefined;

    // Premier passage : valide l'accès au produit et fabrique la clé (préfixe
    // boutique + produit, nom nettoyé, identifiant aléatoire).
    const ticket = await requestDigitalUploadAction(productId, {
      fileName: file.name,
      contentType,
      size: file.size,
    });
    if (!ticket.success || !ticket.key) {
      return NextResponse.json(
        { success: false, error: ticket.error || 'Envoi impossible pour le moment.' },
        { status: 400 },
      );
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const uploaded = await uploadDigitalBytes(ticket.key, contentType, bytes);
    if (!uploaded) {
      return NextResponse.json(
        { success: false, error: 'Le stockage a refusé le fichier. Réessayez.' },
        { status: 503 },
      );
    }

    const confirmed = await confirmDigitalFileAction(productId, {
      key: ticket.key,
      variantId,
      fileName: file.name,
      size: file.size,
      contentType,
    });
    return NextResponse.json(confirmed, { status: confirmed.success ? 200 : 400 });
  } catch (error) {
    console.error('[api/seller/digital/relay]', error);
    return NextResponse.json(
      { success: false, error: 'Envoi impossible pour le moment. Réessayez.' },
      { status: 500 },
    );
  }
}
