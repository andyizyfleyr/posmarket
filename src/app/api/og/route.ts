import { createElement } from 'react';
import { ImageResponse } from 'next/og';
import { getStoreSeo } from '@/utils/catalog-seo';
import { accentOf, normalizeAppearance, surfaceOf } from '@/lib/storeAppearance';

/**
 * Image de partage d'une boutique (WhatsApp, Facebook, X).
 *
 * `GET /api/og?store=<slug>`. Générée à partir de l'apparence : nom, accroche,
 * couleur d'accent et fond choisis par le vendeur. Une boutique inconnue ou un
 * rendu en échec retombe sur l'image de marque : jamais de vignette cassée dans
 * un aperçu de lien.
 */
export const runtime = 'nodejs';
export const revalidate = 3600;

const h = createElement;

function frame(options: {
  name: string;
  tagline: string;
  accent: string;
  surface: string;
  label: string;
}) {
  return h(
    'div',
    {
      style: {
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: 72,
        backgroundColor: options.surface,
        color: '#111111',
        fontFamily: 'sans-serif',
      },
    },
    h(
      'div',
      { style: { display: 'flex', alignItems: 'center', gap: 16 } },
      h('div', {
        style: { width: 56, height: 56, borderRadius: 999, backgroundColor: options.accent },
      }),
      h(
        'div',
        {
          style: {
            fontSize: 28,
            letterSpacing: 2,
            textTransform: 'uppercase',
            color: '#666666',
          },
        },
        options.label,
      ),
    ),
    h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: 18 } },
      h(
        'div',
        { style: { fontSize: 78, fontWeight: 600, letterSpacing: -2, lineHeight: 1.05 } },
        options.name,
      ),
      h(
        'div',
        { style: { fontSize: 30, color: '#555555', lineHeight: 1.3, maxWidth: 940 } },
        options.tagline,
      ),
    ),
    h(
      'div',
      { style: { display: 'flex', alignItems: 'center', gap: 14 } },
      h('div', {
        style: { height: 8, width: 120, backgroundColor: options.accent, borderRadius: 999 },
      }),
      h('div', { style: { fontSize: 24, color: '#8a8a8a' } }, 'posmarket'),
    ),
  );
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const slug = (url.searchParams.get('store') || '').trim().slice(0, 80);

  let options = {
    name: 'PosMarket',
    tagline: 'La place de marché des commerçants du Bénin',
    accent: '#111111',
    surface: '#ffffff',
    label: 'posmarket',
  };

  if (slug) {
    try {
      const store = await getStoreSeo(slug);
      if (store) {
        const appearance = normalizeAppearance((store as { appearance?: unknown }).appearance);
        options = {
          name: store.settings?.name || 'Boutique',
          tagline:
            appearance.header.tagline ||
            appearance.seo.description ||
            store.settings?.description?.slice(0, 120) ||
            'Découvrez la boutique sur PosMarket',
          accent: accentOf(appearance).accent,
          surface: surfaceOf(appearance),
          label: 'boutique',
        };
      }
    } catch {
      // Base indisponible : on sert l'image de marque plutôt qu'une erreur.
    }
  }

  return new ImageResponse(frame(options), {
    width: 1200,
    height: 630,
    headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400' },
  });
}
