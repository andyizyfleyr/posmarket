import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ProductCard from '../../src/components/ProductCard';
import type { Product } from '../../src/types';

const product = { id: 'abc123', name: 'Produit test', price: 1000, stock: 10 } as Product;
const renderCard = (item: Product) => renderToStaticMarkup(
  <ProductCard product={item} onClick={() => {}} onAddToCart={() => {}} />,
);

test('le lien image et le bouton panier sont distincts, sans zone invisible étendue', () => {
  const html = renderCard(product);
  const imageLink = html.match(/<a\b[^>]*aria-label="Produit test,[^>]*>[\s\S]*?<\/a>/)?.[0];
  const button = html.match(/<button\b[^>]*aria-label="Ajouter Produit test au panier"[^>]*>/)?.[0];
  assert.ok(imageLink, 'le lien de la photo est présent');
  assert.ok(button, 'le bouton ajouter est présent');
  assert.doesNotMatch(imageLink, /<button\b/);
  assert.doesNotMatch(button, /after:(absolute|-inset)/);
  assert.doesNotMatch(html, /<a\b[^>]*>(?:(?!<\/a>)[\s\S])*<button\b/);
});

test('la carte indique les options ou la rupture sans ajout direct', () => {
  const options = renderCard({ ...product, options: [{ name: 'Taille' }] } as Product);
  assert.match(options, /aria-label="Choisir les options de Produit test"/);
  const outOfStock = renderCard({ ...product, stock: 0 });
  assert.match(outOfStock, /Rupture/);
  assert.doesNotMatch(outOfStock, /<button\b/);
});
