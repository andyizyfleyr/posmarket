import { NextResponse } from 'next/server';

import { confirmDigitalFileAction } from '@/app/actions/digital';
import { createClient } from '@/utils/supabase/server';

/**
 * Clôture d'un envoi découpé : la clé du premier morceau devient la clé du
 * produit. Le téléchargement reconnaît ce format (`.../part-0001`) et recolle
 * les morceaux dans l'ordre.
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

    const productId = String(body?.productId || '');
    const keyBase = String(body?.key || '').replace(/\/+$/, '');
    if (!productId || !keyBase) {
      return NextResponse.json({ success: false, error: 'Envoi inattendu.' }, { status: 400 });
    }

    // `confirmDigitalFileAction` vérifie le préfixe ET la présence réelle du
    // morceau dans le bucket avant d'écrire quoi que ce soit.
    const confirmed = await confirmDigitalFileAction(productId, {
      key: `${keyBase}/part-0001`,
      variantId: body?.variantId ? String(body.variantId) : undefined,
      fileName: body?.fileName,
      size: body?.size,
      contentType: body?.contentType,
    });

    return NextResponse.json(confirmed, { status: confirmed.success ? 200 : 400 });
  } catch (error) {
    console.error('[api/seller/digital/chunks/finish]', error);
    return NextResponse.json(
      { success: false, error: "Le fichier n'a pas pu être enregistré. Réessayez." },
      { status: 500 },
    );
  }
}
