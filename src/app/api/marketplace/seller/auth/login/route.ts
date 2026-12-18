import { NextRequest, NextResponse } from 'next/server';
import { sendMagicLinkForSeller } from '@/lib/seller-magic-link';
import { parseBody } from '@/lib/validation';
import { authLoginSchema } from '@/lib/schemas';
import { enforceSharedRateLimit } from '@/lib/api-rate-limit';

export const dynamic = 'force-dynamic';

/** Le lien doit être ouvert par le propriétaire de l'adresse, jamais capturé par l'API. */
export async function POST(req: NextRequest) {
  try {
    const limited = await enforceSharedRateLimit(req, 'auth');
    if (limited) return limited;
    const parsed = await parseBody(req, authLoginSchema);
    if (!parsed.ok) return parsed.response;
    const { email, mode, name = '' } = parsed.data;
    if (mode === 'register' && !name.trim()) {
      return NextResponse.json({ success: false, error: 'Veuillez saisir votre nom complet.' });
    }
    const result = await sendMagicLinkForSeller({
      email, name: name || undefined,
      target: mode === 'register' ? '/subscription' : '/dashboard',
      register: mode === 'register',
    });
    if ('error' in result) return NextResponse.json({ success: false, error: result.error });
    return NextResponse.json({ success: true, sent: true });
  } catch {
    return NextResponse.json({ success: false, error: 'Connexion impossible pour le moment. Réessayez.' }, { status: 500 });
  }
}
