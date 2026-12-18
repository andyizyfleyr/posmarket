import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { normalizeSocialUrl, validateSocialLinks } from '../../src/lib/social-links';

test('liens officiels normalisés, champs vides omis', () => {
  assert.equal(normalizeSocialUrl('instagram', ' instagram.com/maboutique '), 'https://instagram.com/maboutique');
  assert.deepEqual(validateSocialLinks({ facebook: '', tiktok: 'https://www.tiktok.com/@boutique' }), { links: { tiktok: 'https://www.tiktok.com/@boutique' } });
});
test('interdit les protocoles, domaines trompeurs, identifiants et ports', () => {
  for (const url of ['javascript:alert(1)', 'http://instagram.com/a', 'https://instagram.com.evil.test/a', 'https://instagram.com@evil.test/a', 'https://user@instagram.com/a', 'https://instagram.com:444/a', 'https://instagram.com\\@evil.test/a']) {
    assert.equal(normalizeSocialUrl('instagram', url), null, url);
  }
  assert.ok(validateSocialLinks({ instagram: 'https://facebook.com/a' }).error);
});
test('les anciennes valeurs non sûres ne doivent pas être affichées', () => {
  assert.equal(normalizeSocialUrl('x', 'https://evil.test'), null);
  assert.equal(normalizeSocialUrl('x', ''), '');
  assert.ok(validateSocialLinks('incorrect').error);
});
