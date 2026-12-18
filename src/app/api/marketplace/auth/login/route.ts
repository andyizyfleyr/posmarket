import { NextRequest, NextResponse } from 'next/server';
import { signInWithPasswordSession, signUpSession } from '@/app/actions/session';
import { parseBody } from '@/lib/validation';
import { authLoginSchema } from '@/lib/schemas';
import { enforceSharedRateLimit } from '@/lib/api-rate-limit';

export const dynamic = 'force-dynamic';

/** Ne jamais échanger un lien capturé côté serveur : cela contournerait la vérification de l'e-mail. */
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
    const result = mode === 'register'
      ? await signUpSession(name, email)
      : await signInWithPasswordSession(email);
    if (result.error) return NextResponse.json({ success: false, error: result.error });
    return NextResponse.json({ success: true, sent: true });
  } catch {
    return NextResponse.json({ success: false, error: 'Connexion impossible pour le moment. Réessayez.' }, { status: 500 });
  }
}
