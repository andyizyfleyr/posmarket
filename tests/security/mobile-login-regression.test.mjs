import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('les connexions mobiles ne capturent pas de lien magique et ne renvoient pas de cookie de session', () => {
  for (const file of ['src/app/api/marketplace/auth/login/route.ts', 'src/app/api/marketplace/seller/auth/login/route.ts']) {
    const source = readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /openMagicLinkCapture|closeMagicLinkCapture|session-token|set-cookie/i, file);
    assert.match(source, /enforceSharedRateLimit/, file);
    assert.match(source, /sent:\s*true/, file);
  }
});
