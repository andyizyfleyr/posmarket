import { type NextRequest, NextResponse } from 'next/server'
import NextAuth from 'next-auth'
import { authConfig } from '@/lib/auth.config'
import { updateSession } from '@/utils/supabase/middleware'
import { enforceApiRateLimit } from '@/lib/api-rate-limit'
import { isReservedRootSegment } from '@/lib/store-url'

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

export async function proxy(request: NextRequest) {
  try {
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
    // Boutiques : ancienne adresse `/store/{slug}` → racine `/{slug}`.
    //
    // La redirection est faite ici, avant tout rendu. Dans la page, elle
    // arrivait après le début du streaming (le `loading.tsx` du segment
    // affiche le squelette immédiatement) : Next répondait alors 200 avec une
    // redirection côté client, et les moteurs comme les aperçus de liens
    // voyaient une page fantôme au lieu d'un 308. Les slugs réservés
    // (`/store/login`, `/store/product`…) ne bougent pas : leur nom est déjà
    // pris à la racine.
    const legacyStore = /^\/store\/([^/]+)\/?$/.exec(request.nextUrl.pathname);
    if (legacyStore) {
      // Décodage défensif : un pourcentage mal formé (`/store/%E0%A4`) ne doit
      // pas lever au milieu du proxy.
      let slug = legacyStore[1];
      try {
        slug = decodeURIComponent(slug);
      } catch {
        /* slug mal encodé : on le laisse tel quel */
      }
      if (!isReservedRootSegment(slug)) {
        const destination = request.nextUrl.clone();
        destination.pathname = `/${encodeURIComponent(slug)}`;
        return NextResponse.redirect(destination, 308);
      }
    }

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
    // Les visuels produits et les logos (`/api/products/{id}/image`,
    // `/api/image/*`) sortent avant le proxy : une grille de vingt vignettes
    // n'a rien à faire dans un contrôle de session, un filtre anti-bots ou un
    // compteur de débit. Le filtre anti-bots y renvoyait 403 quand l'en-tête
    // `User-Agent` manquait (webview d'application), et le navigateur ne
    // pouvait alors qu'afficher « Visuel indisponible ».
    '/((?!_next/static|_next/image|favicon.ico|api/products/[^/]+/image|api/image/|api/digital/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}