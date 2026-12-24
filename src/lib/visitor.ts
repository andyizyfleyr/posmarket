import { createHash, randomBytes } from 'node:crypto'
import { cookies } from 'next/headers'
import { getClientIp } from '@/lib/rate-limit'

/**
 * Identité d'un visiteur qui n'a pas de compte.
 *
 * Un acheteur invité n'existe nulle part : pas de `profiles`, pas de session.
 * Pour lui rendre son achat au retour (bouton « Télécharger » au lieu de
 * « Acheter »), il faut un lien stable et sans friction, donc deux signaux :
 *
 *   1. **l'appareil** — un cookie opaque, aléatoire, sans donnée personnelle.
 *      C'est la preuve la plus fiable : un appareil ne ment pas sur ce qu'il a
 *      acheté, et deux appareils n'ont jamais le même identifiant.
 *   2. **l'adresse IP** — réduite à une empreinte salée. Beaucoup plus
 *      approximative (les réseaux mobiles partagent une IP publique entre
 *      plusieurs clients), elle sert de filet quand l'acheteur change
 *      d'appareil. Voir `DIGITAL_IP_RECOGNITION` pour la couper.
 *
 * Aucune IP en clair n'est stockée, ni en base ni dans un cookie.
 */

/** Cookie d'appareil. Le nom reste lisible quand on inspecte un navigateur. */
export const VISITOR_COOKIE = 'pm_visiteur';

/** 180 jours : un achat numérique se rouvre rarement au-delà. */
const VISITOR_MAX_AGE = 60 * 60 * 24 * 180;

const VISITOR_ID_RE = /^[a-f0-9]{32}$/;

/** Sel des empreintes IP : un changement invalide les rapprochements passés. */
function ipPepper(): string {
  return process.env.DIGITAL_PEPPER || process.env.AUTH_SECRET || 'posmarket-visiteur';
}

function readCookieValue(raw: string | undefined): string | null {
  const value = (raw || '').trim().toLowerCase();
  return VISITOR_ID_RE.test(value) ? value : null;
}

/** Identifiant d'appareil déjà posé, sans jamais en créer un. */
export async function readVisitorId(): Promise<string | null> {
  try {
    const jar = await cookies();
    return readCookieValue(jar.get(VISITOR_COOKIE)?.value);
  } catch {
    return null;
  }
}

/**
 * Identifiant d'appareil, créé au besoin. À n'appeler que depuis une action
 * serveur ou une route : un rendu de page n'a pas le droit de poser un cookie.
 */
export async function ensureVisitorId(): Promise<string | null> {
  const existing = await readVisitorId();
  if (existing) return existing;

  const created = randomBytes(16).toString('hex');
  try {
    const jar = await cookies();
    jar.set({
      name: VISITOR_COOKIE,
      value: created,
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: VISITOR_MAX_AGE,
      secure: process.env.NODE_ENV === 'production',
    });
    return created;
  } catch {
    // Cookies indisponibles (rendu statique, contexte de test) : on continue
    // sans appareil reconnu plutôt que de faire échouer la commande.
    return null;
  }
}

/**
 * Empreinte salée d'une adresse IP, ou `null` si elle n'est pas exploitable.
 *
 * `x-forwarded-for` derrière le proxy Vercel donne l'IP publique réelle ; en
 * développement, `getClientIp` renvoie « inconnu » et il n'y a rien à hacher.
 */
export function hashIpAddress(ip: string | null | undefined): string | null {
  const value = String(ip || '').trim();
  if (!value || value === 'inconnu' || value.length > 64) return null;
  return createHash('sha256').update(`${value}|${ipPepper()}`).digest('hex');
}

/** Empreinte de l'IP de la requête courante. */
export async function buyerIpHash(): Promise<string | null> {
  return hashIpAddress(await getClientIp());
}

/** Reconnaissance par IP active par défaut ; `DIGITAL_IP_RECOGNITION=off` la coupe. */
export function ipRecognitionEnabled(): boolean {
  return (process.env.DIGITAL_IP_RECOGNITION || '').trim().toLowerCase() !== 'off';
}
