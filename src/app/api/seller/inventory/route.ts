import { NextResponse } from 'next/server';

import { saveProductAction } from '@/app/actions/inventory';
import { createClient } from '@/utils/supabase/server';

/**
 * Enregistrement d'un produit par HTTP plutôt que par Server Action.
 *
 * Pourquoi une route à part alors que `saveProductAction` existe déjà ? Parce
 * qu'un Server Action est appelé par un identifiant compilé dans le paquet du
 * navigateur. Après un déploiement, un onglet resté ouvert envoie l'ancien
 * identifiant : le serveur ne le reconnaît pas, la réponse n'est pas un flux
 * RSC valide et le vendeur voit « une erreur est survenue » alors que RIEN
 * n'a été tenté. Cette route a une adresse stable : elle survit aux
 * déploiements et, en cas d'échec, renvoie toujours une erreur JSON lisible.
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
        {
          success: false,
          error: 'Votre session a expiré. Rechargez la page, reconnectez-vous, puis réessayez.',
        },
        { status: 401 },
      );
    }

    type Payload = {
      product?: Parameters<typeof saveProductAction>[0];
      storeId?: string;
    };

    let body: Payload | null = null;
    try {
      body = (await request.json()) as Payload;
    } catch {
      return NextResponse.json(
        { success: false, error: 'Données illisibles. Rechargez la page puis réessayez.' },
        { status: 400 },
      );
    }

    const product = body?.product;
    const storeId = body?.storeId;
    if (!product || typeof product !== 'object') {
      return NextResponse.json(
        { success: false, error: 'Données du produit manquantes.' },
        { status: 400 },
      );
    }
    if (!storeId || typeof storeId !== 'string') {
      return NextResponse.json(
        { success: false, error: 'Boutique introuvable. Rechargez la page puis réessayez.' },
        { status: 400 },
      );
    }

    // `saveProductAction` refait tous les contrôles (accès à la boutique,
    // verticale, limites d'abonnement, validation) : cette route ne fait que
    // transporter.
    const result = await saveProductAction(product, storeId);
    return NextResponse.json(result);
  } catch (error) {
    console.error('[api/seller/inventory] enregistrement impossible', error);
    return NextResponse.json(
      { success: false, error: 'Enregistrement impossible pour le moment. Réessayez.' },
      { status: 500 },
    );
  }
}
