import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { products, stores } from '@/db/schema';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// L'optimiseur d'images de Next ne suit pas la redirection d'une source
// locale : il renvoie 400 « the requested resource isn't a valid image » et le
// logo se voit cassé. On sert donc les octets nous-memes, mais uniquement pour
// les hotes qu'on controle, ce qui evite d'exposer le serveur a des URL
// arbitraires choisies par un vendeur. Ces hotes sont les memes que
// `images.remotePatterns` de next.config.ts.
const PROXY_HOSTS = new Set([
  'pub-18d489375e4146f48984e82e8f24581f.r2.dev',
  'updrjzaapvbtjdnpicra.supabase.co',
  'images.unsplash.com',
]);

export const revalidate = 86400;

function isProxyable(source: string): boolean {
  try {
    return PROXY_HOSTS.has(new URL(source).hostname);
  } catch {
    return false;
  }
}

async function getImageSource(id: string): Promise<string | null | undefined> {
  if (id.startsWith('s')) {
    const storeId = id.slice(1);
    if (!UUID_RE.test(storeId)) return null;
    const [row] = await db
      .select({ settings: stores.settings })
      .from(stores)
      .where(eq(stores.id, storeId))
      .limit(1);
    const settings = (row?.settings ?? {}) as Record<string, unknown>;
    return typeof settings.logo === 'string' && settings.logo.trim()
      ? settings.logo
      : null;
  }
  if (!UUID_RE.test(id)) return null;
  const [row] = await db
    .select({ image: products.image })
    .from(products)
    .where(eq(products.id, id))
    .limit(1);
  return row?.image;
}

/**
 * Anciennement mis en cache avec `unstable_cache`, sur un tag qu'aucune action
 * n'invalide : une photo remplacée (ou ajoutée après coup) restait périmée
 * pendant 24 h, et une logo/photo en data URL pesant plusieurs mégaoctets
 * dépassait la taille maximale d'une entrée du cache de données — d'où des
 * images cassées sur la place de marché. La lecture reste une requête par clé
 * primaire ; le cache HTTP (CDN) absorbe le reste.
 */

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const source = await getImageSource(id);

    if (!source) {
      return new Response('Not found', { status: 404 });
    }

    if (!source.startsWith('data:')) {
      if (isProxyable(source)) {
        const upstream = await fetch(source, { cache: 'force-cache' });
        if (upstream.ok && upstream.body) {
          return new Response(upstream.body, {
            headers: {
              'Content-Type':
                upstream.headers.get('content-type') ?? 'application/octet-stream',
              'Cache-Control':
                'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
            },
          });
        }
        return new Response('Upstream error', { status: 502 });
      }
      // La source vient du vendeur : on ne redirige que vers une URL http(s)
      // valide. Sans ce contrôle, cette route servait de redirecteur ouvert sur
      // le domaine de l'application (schémas `javascript:` et consorts).
      let target: URL | null = null;
      try {
        const parsed = new URL(source);
        target = parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed : null;
      } catch {
        target = null;
      }
      if (!target) return new Response('Unsupported media type', { status: 415 });
      return Response.redirect(target.toString(), 302);
    }

    // `;base64` ou URL-encodée : les deux formes existent en base.
    const match = /^data:(image\/[a-z0-9.+-]+)(;base64)?,([\s\S]+)$/i.exec(source);
    if (!match) {
      return new Response('Unsupported media type', { status: 415 });
    }

    let bytes: Buffer;
    try {
      bytes = match[2]
        ? Buffer.from(match[3], 'base64')
        : Buffer.from(decodeURIComponent(match[3]), 'utf8');
    } catch {
      return new Response('Unsupported media type', { status: 415 });
    }
    if (bytes.length === 0) {
      return new Response('Unsupported media type', { status: 415 });
    }

    return new Response(bytes as unknown as BodyInit, {
      headers: {
        'Content-Type': match[1],
        'Content-Length': String(bytes.length),
        'Cache-Control':
          'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400',
      },
    });
  } catch {
    return new Response('Internal error', { status: 500 });
  }
}
