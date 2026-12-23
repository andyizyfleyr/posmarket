import { NextResponse, type NextRequest } from 'next/server'
import NextAuth from 'next-auth'
import { authConfig } from '@/lib/auth.config'
import { updateSession } from '@/utils/supabase/middleware'
import { enforceApiRateLimit } from '@/lib/api-rate-limit'

const { auth } = NextAuth(authConfig)

// Bots agressifs (scrapers SEO, outils d'audit, scripts) — les crawlers
// des moteurs principaux (Googlebot, Bingbot…) sont autorisés pour le SEO.
const BAD_BOT_RE =
  /(semrush|ahrefs|majestic|dotbot|petalbot|mj12bot|screaming ?frog|buzzsumo|megaindex|linkpad|serpstat|python-requests|python-urllib|scrapy|curl\/|wget|httpclient|okhttp|go-http-client|libwww|axios\/|node-fetch|java\/|apache-httpclient|zgrab|masscan|nikto|sqlmap)/i;

/**
 * Routes de webhook exemptées du filtre anti-bots.
 *
 * Liste volontairement explicite (et non un motif `/webhook`) : une nouvelle
 * route publique ne doit pas hériter du contournement par simple nommage.
 */
const WEBHOOK_PATHS = new Set([
  '/api/kkiapay/webhook',
  '/api/fedapay/webhook',
  '/api/feexpay/webhook',
  '/api/saspay/webhook',
  '/api/whatsapp/webhook',
]);

/**
 * Visuels publics (photos produits, logos de boutique).
 *
 * Une seule grille en demande une vingtaine d'un coup, parfois depuis le
 * webview d'une application tierce dont l'en-tête `User-Agent` ressemble à
 * celui d'un outil : le filtre anti-bots renvoyait 403 et la limitation de
 * débit pouvait répondre 429 — le navigateur ne pouvait alors qu'afficher
 * « Visuel indisponible » sur des produits parfaitement illustrés. Ces routes
 * servent des octets publics, sans session ni donnée personnelle : elles
 * passent donc avant les deux contrôles.
 */
function isPublicImagePath(pathname: string): boolean {
  if (pathname.startsWith('/api/image/')) return true;
  return pathname.startsWith('/api/products/') && pathname.endsWith('/image');
}

export async function proxy(request: NextRequest) {
  try {
    if (isPublicImagePath(request.nextUrl.pathname)) {
      return NextResponse.next();
    }

    // Limitation de débit : appliquée en premier, avant toute session, pour
    // protéger l'API même des requêtes non authentifiées.
    if (request.nextUrl.pathname.startsWith('/api/')) {
      const limited = await enforceApiRateLimit(request)
      if (limited) return limited
    }

    // L'application mobile (React Native/OkHttp) envoie un User-Agent qui
    // ressemble à celui de bots ; elle s'identifie avec cet en-tête dédié
    // pour ne pas être bloquée par le filtre ci-dessous.
    const isMobileApp =
      request.headers.get('x-posmarket-client') === 'mobile-app';
    const ua = request.headers.get('user-agent') || '';
    // Les webhooks sont appelés par des serveurs, pas par un navigateur : leur
    // User-Agent peut être vide ou ressembler à un client HTTP (curl, OkHttp,
    // python-requests…). Ils étaient donc rejetés en 403 AVANT d'atteindre la
    // vérification de signature — FedaPay, FeexPay, Kkiapay et WhatsApp
    // perdaient silencieusement leurs notifications. La sécurité de ces routes
    // repose sur la signature HMAC vérifiée dans le route handler, pas sur l'UA.
    const isWebhook =
      request.method === 'POST' && WEBHOOK_PATHS.has(request.nextUrl.pathname);
    if (!isMobileApp && !isWebhook && (!ua || BAD_BOT_RE.test(ua))) {
      return new Response('Forbidden', {
        status: 403,
        headers: { 'content-type': 'text/plain' },
      });
    }
    return auth((req) => updateSession(req, req.auth?.user?.id))(
      request,
      undefined as never,
    )
  } catch (e) {
    console.error('Proxy Error:', e);
    return;
  }
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}