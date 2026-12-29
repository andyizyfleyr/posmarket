#!/usr/bin/env node
// Vérification en lecture seule des variables d'environnement SasPay.
// Les clés saisies uniquement dans l'admin ne sont pas lues par cette commande.
// Même règle que le code applicatif : sk_test_ interroge sandbox-api.saspay.me,
// sk_live_ interroge api.saspay.me. Les deux environnements sont disjoints.
import nextEnv from '@next/env';

nextEnv.loadEnvConfig(process.cwd());

const key = (process.env.SASPAY_API_KEY || '').trim();
const secret = (process.env.SASPAY_WEBHOOK_SECRET || '').trim();
const appUrl = (process.env.APP_URL || process.env.NEXT_PUBLIC_SITE_URL || '').trim();
let valid = true;
const sandbox = key.startsWith('sk_test_');
const apiBase = sandbox ? 'https://sandbox-api.saspay.me/api/v1' : 'https://api.saspay.me/api/v1';

if (!/^sk_(test|live)_\S+$/.test(key)) {
  console.error('SASPAY_API_KEY : absente ou invalide (sk_test_... / sk_live_...).');
  valid = false;
} else {
  console.log(`Clé API : format valide (${sandbox ? 'test' : 'production'}) — base ${apiBase}.`);
}
if (!secret) {
  console.error('SASPAY_WEBHOOK_SECRET : absent.');
  valid = false;
} else {
  console.log('Secret de webhook : présent.');
}
try {
  const url = new URL(appUrl);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error();
  console.log('URL publique HTTPS : configurée.');
} catch {
  console.error('APP_URL : URL publique HTTPS requise, sans chemin.');
  valid = false;
}
if (!valid) {
  console.error('Cette commande vérifie uniquement les variables serveur, pas les secrets saisis dans /pam/settings.');
  process.exitCode = 1;
} else {
  async function check(path, authenticated) {
    try {
      const response = await fetch(`${apiBase}${path}`, {
        headers: authenticated ? { Authorization: `Bearer ${key}`, Accept: 'application/json' } : { Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        // Le code métier de l'enveloppe dit la vraie cause (compte suspendu,
        // clé invalide…) : sans lui, on ne voit qu'un numéro de statut.
        const body = await response.json().catch(() => null);
        const code = body && body.error && typeof body.error.code === 'string' ? ` code=${body.error.code}` : '';
        console.error(
          `${path} : HTTP ${response.status}${code} sur ${new URL(apiBase).hostname}. ` +
            'Vérifiez la configuration ou patientez en cas de 429.',
        );
        return false;
      }
      console.log(`${path} : accessible.`);
      return true;
    } catch {
      console.error(`${path} : connexion impossible.`);
      return false;
    }
  }
  const countries = await check('/countries/', false);
  const rates = await check('/pricing/my-rates/', true);
  if (!countries || !rates) process.exitCode = 1;
}
