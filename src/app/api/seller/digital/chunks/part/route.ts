import { NextResponse } from 'next/server';

import { checkProductAccess } from '@/app/actions/digital';
import { uploadDigitalBytes } from '@/lib/r2';
import { createClient } from '@/utils/supabase/server';

/**
 * Dépôt d'un morceau de fichier numérique.
 *
 * Même origine que la page : aucune règle CORS n'est nécessaire. Chaque
 * requête reste sous la limite de corps d'une fonction serverless.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 4 Mo : marge sous la limite de corps d'une fonction serverless. */
const MAX_PART_BYTES = 4 * 1024 * 1024;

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
    const prefix = String(form.get('prefix') || '');
    const index = Number(form.get('index'));

    // Le préfixe porte la boutique et le produit : `digital/{store}/{product}/...`
    const match = /^digital\/([^/]+)\/([^/]+)\/[^/]+\/$/.exec(prefix);
    if (!match) {
      return NextResponse.json({ success: false, error: 'Envoi inattendu.' }, { status: 400 });
    }
    if (!Number.isInteger(index) || index < 1 || index > 200) {
      return NextResponse.json({ success: false, error: 'Morceau invalide.' }, { status: 400 });
    }
    if (!(file instanceof File) || file.size === 0 || file.size > MAX_PART_BYTES) {
      return NextResponse.json(
        { success: false, error: 'Morceau trop volumineux ou vide.' },
        { status: 413 },
      );
    }

    const productId = match[2];
    const access = await checkProductAccess(user.id, productId);
    if (!access.ok) {
      return NextResponse.json({ success: false, error: access.error }, { status: 403 });
    }
    if (!prefix.startsWith(`digital/${access.storeId}/${productId}/`)) {
      return NextResponse.json({ success: false, error: 'Envoi inattendu.' }, { status: 403 });
    }

    const key = `${prefix}part-${String(index).padStart(4, '0')}`;
    const bytes = Buffer.from(await file.arrayBuffer());
    const uploaded = await uploadDigitalBytes(
      key,
      file.type || 'application/octet-stream',
      bytes,
    );
    if (!uploaded) {
      return NextResponse.json(
        { success: false, error: 'Le stockage a refusé un morceau. Réessayez.' },
        { status: 503 },
      );
    }

    return NextResponse.json({ success: true, key });
  } catch (error) {
    console.error('[api/seller/digital/chunks/part]', error);
    return NextResponse.json(
      { success: false, error: 'Envoi impossible pour le moment. Réessayez.' },
      { status: 500 },
    );
  }
}
