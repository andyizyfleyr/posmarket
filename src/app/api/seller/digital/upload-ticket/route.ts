import { NextResponse } from 'next/server';

import { requestDigitalUploadAction } from '@/app/actions/digital';
import { createClient } from '@/utils/supabase/server';

/**
 * Préparation de l'envoi d'un fichier numérique.
 *
 * Route HTTP et non Server Action : après un déploiement, un onglet resté
 * ouvert envoyait un identifiant d'action périmé, le serveur ne le
 * reconnaissait pas, et le vendeur lisait « Envoi interrompu. Vérifiez votre
 * connexion » alors que sa connexion était parfaite. Une adresse fixe ne
 * bouge pas, et ses erreurs arrivent en JSON lisible.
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

    type Body = {
      productId?: string;
      fileName?: string;
      contentType?: string;
      size?: number;
    };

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

    const ticket = await requestDigitalUploadAction(productId, {
      fileName: body?.fileName,
      contentType: body?.contentType,
      size: body?.size,
    });
    return NextResponse.json(ticket, { status: ticket.success ? 200 : 400 });
  } catch (error) {
    console.error('[api/seller/digital/upload-ticket]', error);
    return NextResponse.json(
      { success: false, error: 'Envoi impossible pour le moment. Réessayez.' },
      { status: 500 },
    );
  }
}
