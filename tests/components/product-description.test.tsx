import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ProductDescription } from '../../src/components/storefront/ProductDescription';

test('présente uniquement les informations et photos du produit', () => {
  const html = renderToStaticMarkup(<ProductDescription productName="Lampe" text={'CARACTÉRISTIQUES\nUne lampe orange.\n- Fonctionne sur batterie\n- Couleur : orange'} images={['/api/image/principal', '/api/image/photo2', '/api/image/photo3']} />);
  assert.match(html, /CARACTÉRISTIQUES/);
  assert.match(html, /01/);
  assert.match(html, /Fonctionne sur batterie/);
  assert.match(html, /photo2/);
  assert.match(html, /photo3/);
  assert.doesNotMatch(html, /Éplucheur|ultra-tranchante/);
});

test('aucune photo ni information inventée pour une description vide', () => {
  const html = renderToStaticMarkup(<ProductDescription productName="Lampe" text="" images={['/api/image/a', '/api/image/b']} />);
  assert.match(html, /Aucune description renseignée/);
  assert.doesNotMatch(html, /<img/);
});

test('respecte l’ordre choisi des photos, textes et listes', async () => {
  const { encodeDescription } = await import('../../src/lib/product-description-blocks');
  const text = encodeDescription([
    { type: 'heading', text: 'Fonctionnement' },
    { type: 'image', src: 'https://example.com/demo.gif', alt: 'Démonstration' },
    { type: 'paragraph', text: 'Texte après la photo' },
    { type: 'list', items: ['Avantage'] },
  ]);
  const html = renderToStaticMarkup(<ProductDescription productName="Lampe" text={text} images={['/api/image/autre']} />);
  assert.ok(html.indexOf('Fonctionnement') < html.indexOf('demo.gif'));
  assert.ok(html.indexOf('demo.gif') < html.indexOf('Texte après la photo'));
  assert.ok(html.indexOf('Texte après la photo') < html.indexOf('Avantage'));
  assert.doesNotMatch(html, /api\/image\/autre/);
});
