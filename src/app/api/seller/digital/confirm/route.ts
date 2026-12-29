import { NextResponse } from 'next/server';

import { confirmDigitalFileAction } from '@/app/actions/digital';
import { createClient } from '@/utils/supabase/server';

/** Enregistre le fichier après l'envoi (clé vérifiée côté serveur). */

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
      /** Variante de contenu : le fichier s'accroche à elle, pas au produit. */
      variantId?: string;
      key?: string;
      fileName?: string;
      size?: number;
      contentType?: string;
    };

    let body: Body | null = null;
    try {
      body = (await request.json()) as Body;
    } catch {
      return NextResponse.json({ success: false, error: 'Requête illisible.' }, { status: 400 });
    }

    if (!body?.productId || !body?.key) {
      return NextResponse.json(
        { success: false, error: 'Fichier inattendu.' },
        { status: 400 },
      );
    }

    const confirmed = await confirmDigitalFileAction(String(body.productId), {
      key: String(body.key),
      variantId: body.variantId ? String(body.variantId) : undefined,
      fileName: body.fileName,
      size: body.size,
      contentType: body.contentType,
    });
    return NextResponse.json(confirmed, { status: confirmed.success ? 200 : 400 });
  } catch (error) {
    console.error('[api/seller/digital/confirm]', error);
    return NextResponse.json(
      { success: false, error: "Le fichier n'a pas pu être enregistré. Réessayez." },
      { status: 500 },
    );
  }
}
