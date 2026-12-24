import { NextResponse } from 'next/server';

import { requestDigitalUploadAction } from '@/app/actions/digital';
import { createClient } from '@/utils/supabase/server';

/**
 * Ouverture d'un envoi découpé.
 *
 * Le bucket refuse parfois le dépôt direct du navigateur (règle CORS absente),
 * et une fonction serverless ne peut pas recevoir plus d'environ 4,5 Mo. Le
 * fichier est alors découpé en morceaux déposés un par un par le serveur, sous
 * le préfixe rendu ici : `digital/{boutique}/{produit}/{uuid}-{nom}/part-0001`.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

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

    type Body = { productId?: string; fileName?: string; contentType?: string; size?: number };
    let body: Body | null = null;
    try {
      body = (await request.json()) as Body;
    } catch {
      return NextResponse.json({ success: false, error: 'Requête illisible.' }, { status: 400 });
    }

    const productId = String(body?.productId || '');
    if (!productId) {
      return NextResponse.json(
        { success: false, error: 'Enregistrez le produit avant de déposer le fichier.' },
        { status: 400 },
      );
    }

    // Réutilise les contrôles d'accès, de taille et de type de l'envoi direct.
    const ticket = await requestDigitalUploadAction(productId, {
      fileName: body?.fileName,
      contentType: body?.contentType,
      size: body?.size,
    });
    if (!ticket.success || !ticket.key) {
      return NextResponse.json(
        { success: false, error: ticket.error || 'Envoi impossible pour le moment.' },
        { status: 400 },
      );
    }

    return NextResponse.json({ success: true, key: ticket.key, prefix: `${ticket.key}/` });
  } catch (error) {
    console.error('[api/seller/digital/chunks/start]', error);
    return NextResponse.json(
      { success: false, error: 'Envoi impossible pour le moment. Réessayez.' },
      { status: 500 },
    );
  }
}
