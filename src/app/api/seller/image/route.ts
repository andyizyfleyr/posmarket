import { NextResponse } from 'next/server';

import { createClient } from '@/utils/supabase/server';
import { uploadProductImageBytes } from '@/lib/r2';

/**
 * Dépôt d'un visuel produit depuis le serveur.
 *
 * Deuxième voie, volontairement : le navigateur dépose d'abord directement sur
 * R2 (URL présignée, pas de limite de corps). Si ce dépôt direct est refusé —
 * règle CORS absente sur le bucket, réseau d'opérateur filtrant, proxy — cette
 * route prend le relais. Chaque requête ne porte qu'UNE image compressée, donc
 * elle reste sous la limite d'environ 4,5 Mo d'une fonction serverless.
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
      return NextResponse.json({ success: false, error: 'Non authentifié' }, { status: 401 });
    }

    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ success: false, error: 'Fichier manquant.' }, { status: 400 });
    }
    if (file.size === 0 || file.size > MAX_BYTES) {
      return NextResponse.json(
        { success: false, error: 'Image trop volumineuse (4 Mo maximum).' },
        { status: 413 },
      );
    }
    const contentType = (file.type || '').slice(0, 80);
    if (!contentType.startsWith('image/')) {
      return NextResponse.json(
        { success: false, error: 'Format non pris en charge.' },
        { status: 415 },
      );
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const url = await uploadProductImageBytes(bytes, contentType);
    if (!url) {
      return NextResponse.json(
        { success: false, error: 'Stockage indisponible pour le moment.' },
        { status: 503 },
      );
    }
    return NextResponse.json({ success: true, url });
  } catch (error) {
    console.error('[api/seller/image] dépôt impossible', error);
    return NextResponse.json(
      { success: false, error: 'Envoi impossible pour le moment.' },
      { status: 500 },
    );
  }
}
