import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { products } from '@/db/schema';

export const runtime = 'nodejs';
export const revalidate = 0;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `/api/products/{id}/image?i=n` — référence interne écrite par d'anciens imports. */
const NESTED_IMAGE_RE = /^\/api\/products\/([^/?#]+)\/image(?:\?([^#]*))?$/;

/** Profondeur maximale de résolution d'une référence qui en désigne une autre. */
const MAX_HOPS = 3;

/** Budget maximal d'une requête base (au-delà : 503, le client réessaie). */
const DB_TIMEOUT_MS = 4000;

/**
 * Cache mémoire du résultat de résolution (URL distante ou absence).
 *
 * Une grille complète demande jusqu'à 63 visuels d'un coup : sans ce cache,
 * chaque vignette relançait une requête sur la base. On ne mémorise que des
 * chaînes courtes (URL R2/CDN) et les absences — jamais les data URLs, qui
 * peuvent peser plusieurs mégaoctets.
 */
const RESOLUTION_TTL_MS = 30_000;
const resolutionCache = new Map<string, { value: string | null; expiresAt: number }>();
const RESOLUTION_CACHE_MAX = 1000;

function cacheGet(key: string): { value: string | null } | null {
  const hit = resolutionCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt < Date.now()) {
    resolutionCache.delete(key);
    return null;
  }
  return { value: hit.value };
}

function cacheSet(key: string, value: string | null) {
  if (resolutionCache.size >= RESOLUTION_CACHE_MAX) {
    const oldest = resolutionCache.keys().next().value;
    if (oldest !== undefined) resolutionCache.delete(oldest);
  }
  resolutionCache.set(key, { value, expiresAt: Date.now() + RESOLUTION_TTL_MS });
}

/** Cache navigateur/CDN : court côté navigateur, long côté CDN. */
const CACHE_REVALIDATE = 'public, max-age=300, s-maxage=86400, stale-while-revalidate=604800';

function imageList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter(
      (item): item is string => typeof item === 'string' && item.length > 0,
    );
  }
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item): item is string => typeof item === 'string' && item.length > 0,
        );
      }
    } catch {
      // jsonb déjà désérialisé par le driver : rien à faire.
    }
  }
  return [];
}

function parseDataImage(value: string) {
  const match = /^data:([^;,]+)?(;base64)?,([\s\S]*)$/i.exec(value);
  if (!match) return null;

  const mime = match[1] || 'application/octet-stream';
  if (!/^image\//i.test(mime)) return null;

  try {
    const buffer = match[2]
      ? Buffer.from(match[3], 'base64')
      : Buffer.from(decodeURIComponent(match[3]), 'utf8');
    if (buffer.length === 0) return null;
    return { mime, buffer };
  } catch {
    return null;
  }
}

function parseIndex(value: string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const index = Number(value);
  return Number.isInteger(index) && index >= 0 ? index : null;
}

type ImageRow = { image: string | null; images: unknown } | null;

async function loadRow(id: string): Promise<ImageRow> {
  const query = db
    .select({ image: products.image, images: products.images })
    .from(products)
    .where(eq(products.id, id))
    .limit(1)
    .then((rows) => rows[0] ?? null);

  // Filet de sécurité : une requête coincée ne doit pas retenir la vignette
  // jusqu'au timeout de la fonction Vercel (le client afficherait alors un
  // visuel cassé définitif). On préfère un 503 rapide, réessayé plus tard.
  const timeout = new Promise<'timeout'>((resolve) => {
    setTimeout(() => resolve('timeout'), DB_TIMEOUT_MS).unref?.();
  });

  const result = await Promise.race([query, timeout]);
  if (result === 'timeout') {
    throw new Error(`Timeout base de données (${id})`);
  }
  return result;
}

/** Valeur brute à servir pour un produit (résolution des références internes). */
async function resolveImageValue(
  id: string,
  requestedIndex: number | null,
): Promise<string | null> {
  let currentId = id;
  let index = requestedIndex;
  const seen = new Set<string>();

  for (let hop = 0; hop <= MAX_HOPS; hop += 1) {
    if (!UUID_RE.test(currentId) || seen.has(currentId)) return null;
    seen.add(currentId);

    let row: ImageRow;
    try {
      row = await loadRow(currentId);
    } catch (error) {
      console.error('[api/products/image] lecture impossible:', currentId, error);
      throw error;
    }
    if (!row) return null;

    const list = imageList(row.images);
    let value: string | undefined;
    if (index === null) {
      value = row.image || list[0];
    } else {
      value = list[index] ?? (index === 0 ? row.image || undefined : undefined);
    }
    if (!value) value = row.image || list[0];
    if (!value) return null;

    const trimmed = value.trim();
    const nested = NESTED_IMAGE_RE.exec(trimmed);
    if (nested) {
      currentId = nested[1];
      index = parseIndex(new URLSearchParams(nested[2] ?? '').get('i'));
      continue;
    }
    return trimmed;
  }
  return null;
}

/**
 * GET /api/products/[id]/image?i=0
 *
 * Sert le visuel d'un produit, uniquement en dernier recours : dès qu'une URL
 * publique (Cloudflare R2) est stockée en base, le handler répond `302` et le
 * navigateur va la chercher directement sur le CDN — les octets ne traversent
 * ni la fonction Vercel ni la base.
 *
 * Réponses :
 * — 302 vers l'URL publique (cas normal) ;
 * — 200 avec les octets d'une data URL historique (jamais mise en cache
 *   mémoire : plusieurs mégaoctets) ;
 * — 404 court (`max-age=30`) quand aucun visuel n'existe : la carte passe au
 *   candidat suivant, et un correctif en base est visible en moins d'une minute ;
 * — 503 sans cache si la base est en difficulté, pour que le client réessaie
 *   au lieu de graver un visuel cassé.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  if (!UUID_RE.test(id)) {
    return new NextResponse('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }

  const index = parseIndex(request.nextUrl.searchParams.get('i'));
  const cacheKey = `${id}:${index ?? 'main'}`;

  try {
    const cached = cacheGet(cacheKey);
    const raw = cached ? cached.value : await resolveImageValue(id, index);
    if (!cached && (raw === null || /^https?:\/\//i.test(raw))) {
      cacheSet(cacheKey, raw);
    }

    if (!raw) {
      return new NextResponse('Not found', {
        status: 404,
        headers: { 'Cache-Control': 'public, max-age=30, s-maxage=60' },
      });
    }

    // Cas normal après migration R2 : on redirige vers le CDN public.
    if (/^https?:\/\//i.test(raw)) {
      return NextResponse.redirect(new URL(raw), {
        status: 302,
        headers: { 'Cache-Control': CACHE_REVALIDATE },
      });
    }

    // Ancienne référence interne (autre route) : on la laisse servir.
    if (raw.startsWith('/') && !raw.startsWith('//')) {
      return NextResponse.redirect(new URL(raw, request.url), {
        status: 302,
        headers: { 'Cache-Control': CACHE_REVALIDATE },
      });
    }

    const parsed = parseDataImage(raw);
    if (!parsed) {
      console.error('[api/products/image] valeur non servable:', id);
      return new NextResponse('Unsupported image', {
        status: 415,
        headers: { 'Cache-Control': 'public, max-age=30, s-maxage=60' },
      });
    }

    return new NextResponse(parsed.buffer as unknown as BodyInit, {
      status: 200,
      headers: {
        'Content-Type': parsed.mime,
        'Cache-Control': CACHE_REVALIDATE,
      },
    });
  } catch (error) {
    console.error('[api/products/image] erreur:', id, error);
    return new NextResponse('Image temporairement indisponible', {
      status: 503,
      headers: { 'Cache-Control': 'no-store', 'Retry-After': '2' },
    });
  }
}
