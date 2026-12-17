import assert from 'node:assert/strict';
import test from 'node:test';
import { validateDescriptionBlocks } from '../../src/lib/product-description-blocks';

test('conserve l’ordre des blocs éditoriaux', () => {
  const blocks = [{ type: 'heading', text: 'Détails' }, { type: 'image', src: 'https://example.com/demo.gif', alt: 'Démonstration' }, { type: 'list', items: ['Première qualité'] }];
  assert.deepEqual(validateDescriptionBlocks(blocks), { blocks });
});
test('refuse les URLs dangereuses et les contenus mal formés', () => {
  for (const src of ['javascript:alert(1)', '//example.com/a.gif', 'https://a@b.test/test', 'http://example.com/x']) {
    assert.ok(validateDescriptionBlocks([{ type: 'image', src, alt: '' }]).error);
  }
  assert.ok(validateDescriptionBlocks([{ type: 'list', items: [42] }]).error);
});

test('enregistre les blocs sans perdre la description historique lisible', async () => {
  const { encodeDescription, decodeDescription } = await import('../../src/lib/product-description-blocks');
  const blocks = [{ type: 'heading' as const, text: 'Présentation' }, { type: 'paragraph' as const, text: 'Élégant et léger.' }, { type: 'image' as const, src: 'https://example.com/image.gif', alt: 'Démo' }];
  const encoded = encodeDescription(blocks);
  assert.deepEqual(decodeDescription(encoded), { plain: 'Présentation\n\nÉlégant et léger.', blocks });
  assert.deepEqual(decodeDescription('Ancienne description'), { plain: 'Ancienne description', blocks: null });
});
