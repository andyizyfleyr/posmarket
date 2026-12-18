import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * Le plan d'un utilisateur était bien écrit en base, mais la page PAM relisait
 * `subscription_tier` (snake_case) alors que Drizzle renvoie `subscriptionTier` :
 * le sélecteur retombait sur « NONE » et le changement semblait perdu.
 */
test('la liste PAM des utilisateurs expose le plan en snake_case', () => {
  const source = readFileSync('src/app/actions/admin.ts', 'utf8');
  assert.match(source, /subscription_tier: row\.subscriptionTier/, 'alias snake_case manquant');
  assert.match(source, /subscription_status: row\.subscriptionStatus/, 'statut snake_case manquant');
  assert.match(source, /subscription_end_date: row\.subscriptionEndDate/, 'fin d’abonnement snake_case manquante');
});

test('la modification du plan invalide le cache du profil concerné', () => {
  const source = readFileSync('src/app/actions/admin.ts', 'utf8');
  assert.match(source, /invalidateSubscriptionViews\(userId\)/, 'invalidation absente');
  assert.match(source, /refreshTag\(`profile:\$\{userId\}`\)/, 'tag de profil non rafraîchi');
  assert.match(source, /revalidatePath\('\/subscription'\)/, 'page abonnement non rafraîchie');
});

test('la modification du plan valide la formule et la durée', () => {
  const source = readFileSync('src/app/actions/admin.ts', 'utf8');
  assert.match(source, /SUBSCRIPTION_TIERS/, 'formules non validées');
  assert.match(source, /SUBSCRIPTION_DURATIONS/, 'durées non validées');
});

test('l’abonnement vendeur ne dépend plus de la session Supabase', () => {
  for (const file of ['src/app/actions/subscription.ts', 'src/app/(app)/subscription/page.tsx']) {
    const source = readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /supabase\.auth|createClient\(\)/, `${file} : session Supabase encore utilisée`);
  }
  assert.match(readFileSync('src/app/actions/subscription.ts', 'utf8'), /getAuthUserId/, 'session applicative absente des actions');
});
