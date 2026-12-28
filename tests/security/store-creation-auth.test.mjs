import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * La création rapide de boutique (navbar, onboarding vendeur et API mobile)
 * passait par `supabase.auth.getUser()`. Depuis la bascule vers les
 * identifiants, Supabase ne porte plus l'identité : l'action répondait
 * « Non authentifié » et il devenait impossible de créer une boutique,
 * Une boutique se crée avec la session applicative, jamais avec Supabase.
 */
test('la création de boutique utilise la session applicative, pas Supabase', () => {
  const source = readFileSync('src/app/actions/store.ts', 'utf8')
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n');
  assert.doesNotMatch(source, /supabase\.auth|createClient/, 'session Supabase encore utilisée');
  assert.match(source, /getAuthUserId/, 'session applicative absente');
  assert.match(source, /\['shopping', 'food'\]/, 'seuls commerce et restauration sont acceptés');
  assert.doesNotMatch(source, /'service'/, 'le type de boutique Service a été retiré');
});

test('la création de boutique reste bornée aux types connus et au quota du plan', () => {
  const source = readFileSync('src/app/actions/store.ts', 'utf8');
  assert.match(source, /includes\(businessType\)/, 'le type de boutique doit être validé');
  assert.match(source, /currentStoreCount >= maxStores/, 'le quota de boutiques doit rester appliqué');
});
