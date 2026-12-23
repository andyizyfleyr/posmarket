import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { products } from '@/db/schema';

export const runtime = 'nodejs';
export const revalidate = 86400;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `/api/products/{id}/image?i=n` — écrit par d'anciens imports/exports. */
const NESTED_IMAGE_RE = /^\/api\/products\/([^/?#]+)\/image(?:\?([^#]*))?$/;

/** Profondeur maximale de résolution d'une URL qui en référence une autre. */
const MAX_HOPS = 4;

/** Largeurs de vignette autorisées (celles que `next/image` demande). */
const WIDTH_STEPS = [96, 128, 160, 192, 256, 320, 384, 480, 640, 750, 828, 1080, 1200, 1600, 1920];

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

/** Largeur de vignette demandée par le loader, arrondie au palier supérieur. */
function parseWidth(value: string | null): number | null {
  if (!value) return null;
  const requested = Number(value);
  if (!Number.isFinite(requested) || requested <= 0) return null;
  return WIDTH_STEPS.find((width) => width >= requested) ?? WIDTH_STEPS[WIDTH_STEPS.length - 1];
}

function parseIndex(value: string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const index = Number(value);
  return Number.isInteger(index) && index >= 0 ? index : null;
}

/**
 * Réduit l'image à la largeur demandée et l'encode en WebP.
 *
 * Les photos produits servies ici peuvent peser plusieurs mégaoctets : sur un
 * téléphone, une grille de vingt vignettes ne les affichait pas toutes
 * (délai dépassé → `onError` → « Visuel indisponible »). Une vignette de la
 * largeur réellement affichée supprime le problème.
 *
 * Si `sharp` n'est pas disponible (ou si l'image est exotique), on renvoie
 * les octets d'origine : jamais d'échec à cause de l'optimisation.
 */
async function thumbnail(
  buffer: Buffer,
  mime: string,
  width: number,
): Promise<{ buffer: Buffer; mime: string } | null> {
  if (/svg/i.test(mime)) return null;
  try {
    const { default: sharp } = await import('sharp');
    const image = sharp(buffer, { failOn: 'none' });
    const meta = await image.metadata();
    if (!meta.width || meta.width <= width) return null;
    const resized = await image
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 78, effort: 4 })
      .toBuffer();
    if (resized.length === 0) return null;
    return { buffer: resized, mime: 'image/webp' };
  } catch (error) {
    console.warn('[api/products/image] vignette ignorée:', error);
    return null;
  }
}

/**
 * Réponse binaire d'un visuel.
 *
 * Cache volontairement court côté navigateur (5 min) : une photo remplacée par
 * le vendeur doit apparaître tout de suite, pas 24 h après. Le CDN garde la
 * réponse une journée et la rafraîchit en arrière-plan, ce qui évite de relire
 * plusieurs mégaoctets de base64 à chaque affichage.
 */
function imageResponse(buffer: Buffer, mime: string): NextResponse {
  // `Response` accepte un Buffer au runtime ; les types de Node le décrivent
  // comme un `Uint8Array<ArrayBufferLike>` que `BodyInit` refuse.
  return new NextResponse(buffer as unknown as BodyInit, {
    status: 200,
    headers: {
      'Content-Type': mime,
      'Cache-Control': 'public, max-age=300, s-maxage=86400, stale-while-revalidate=604800',
    },
  });
}

/** Récupère une image distante puis la réduit ; `null` si ce n'est pas possible. */
async function fetchAndThumbnail(
  url: string,
  width: number,
): Promise<{ buffer: Buffer; mime: string } | null> {
  try {
    const upstream = await fetch(url);
    const type = upstream.headers.get('content-type') ?? '';
    if (!upstream.ok || !/^image\//i.test(type)) return null;
    const bytes = Buffer.from(await upstream.arrayBuffer());
    return (await thumbnail(bytes, type, width)) ?? { buffer: bytes, mime: type };
  } catch (error) {
    console.warn('[api/products/image] image distante illisible:', error);
    return null;
  }
}

type ImageRow = { image: string | null; images: unknown } | null;

async function loadRow(id: string): Promise<ImageRow> {
  const [row] = await db
    .select({ image: products.image, images: products.images })
    .from(products)
    .where(eq(products.id, id))
    .limit(1);
  return row ?? null;
}

/**
 * GET /api/products/[id]/image?i=0&w=384
 *
 * Sert l'image d'un produit sans l'inclure en base64 dans le HTML/RSC.
 * Public : les images produits sont déjà visibles sur la vitrine.
 *
 * Robustesse (le « Visuel indisponible » d'un produit illustré venait de là) :
 * — `?i=` hors bornes et `image` vide retombent sur la galerie ;
 * — une valeur qui pointe vers l'image d'un autre produit est suivie
 *   (anciens imports ayant enregistré une URL d'export au lieu des octets) ;
 * — plus de `unstable_cache` sur la ligne : rien ne prouvait l'invalidation
 *   du tag après un changement de photo, et une entrée périmée servait un 404
 *   pendant 24 h alors que le vendeur venait d'ajouter le visuel. Le cache
 *   HTTP (CDN) prend le relais, avec une durée courte côté navigateur.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  if (!UUID_RE.test(id)) {
    return new NextResponse('Not found', { status: 404 });
  }

  const requestedWidth = parseWidth(request.nextUrl.searchParams.get('w'));
  let requestedIndex = parseIndex(request.nextUrl.searchParams.get('i'));
  // TEMPORAIRE — diagnostic de la résolution d'image.
  const debug = request.nextUrl.searchParams.get('debug') === '1';
  const trace: Array<Record<string, unknown>> = [];

  let currentId = id;
  let raw: string | null = null;
  const seen = new Set<string>();

  for (let hop = 0; hop <= MAX_HOPS; hop += 1) {
    if (!UUID_RE.test(currentId) || seen.has(currentId)) {
      trace.push({ hop, id: currentId, stop: 'invalid-or-seen' });
      break;
    }
    seen.add(currentId);

    const row = await loadRow(currentId);
    if (!row) {
      trace.push({ hop, id: currentId, stop: 'row-missing' });
      break;
    }

    const list = imageList(row.images);
    let value: string | undefined;
    if (requestedIndex === null) {
      value = row.image || list[0];
    } else {
      value = list[requestedIndex] ?? (requestedIndex === 0 ? row.image || undefined : undefined);
    }
    // Source vide à cet index : la photo principale ou la première de la
    // galerie fait aussi bien l'affaire.
    if (!value) value = row.image || list[0];
    if (!value) break;

    trace.push({
      hop,
      id: currentId,
      valueKind: value.startsWith('data:')
        ? `data:${value.slice(0, 24)}`
        : value.startsWith('/')
          ? `relative:${value.slice(0, 60)}`
          : `other:${value.slice(0, 60)}`,
      images: list.length,
      requestedIndex,
    });

    const nested = NESTED_IMAGE_RE.exec(value.trim());
    if (nested) {
      currentId = nested[1];
      requestedIndex = parseIndex(new URLSearchParams(nested[2] ?? '').get('i'));
      continue;
    }

    raw = value.trim();
    break;
  }

  if (debug) {
    return NextResponse.json({
      id,
      requestedWidth,
      trace,
      rawKind: raw
        ? raw.startsWith('data:')
          ? 'data'
          : raw.startsWith('/')
            ? 'relative'
            : 'other'
        : 'none',
      rawLength: raw?.length ?? 0,
      parsed: raw ? Boolean(parseDataImage(raw)) : false,
    });
  }

  if (!raw) {
    return new NextResponse('Not found', { status: 404 });
  }

  // URL distante (R2, CDN, Supabase…) : on redirige plutôt que de recopier
  // les octets, sauf si une vignette est demandée.
  if (/^https?:\/\//i.test(raw)) {
    if (requestedWidth) {
      const resized = await fetchAndThumbnail(raw, requestedWidth);
      if (resized) {
        return imageResponse(resized.buffer, resized.mime);
      }
    }
    return NextResponse.redirect(new URL(raw, request.url), {
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  // Autre route de l'application (`/api/image/...`, URL relative) : on laisse
  // Next la servir.
  if (raw.startsWith('/') && !raw.startsWith('//')) {
    return NextResponse.redirect(new URL(raw, request.url), {
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  const parsed = parseDataImage(raw);
  if (!parsed) {
    return new NextResponse('Unsupported image', { status: 415 });
  }

  if (requestedWidth) {
    const resized = await thumbnail(parsed.buffer, parsed.mime, requestedWidth);
    if (resized) return imageResponse(resized.buffer, resized.mime);
  }

  return imageResponse(parsed.buffer, parsed.mime);
}
