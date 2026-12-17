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
