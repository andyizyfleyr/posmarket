import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Mise en page de la page publique de suivi (`/suivi/<jeton>`).
 *
 * Une page de suivi est lue dans de mauvaises conditions : écran de 360 px, une
 * main, parfois une connexion lente, souvent après un paiement mobile money
 * dont on veut juste voir le résultat. Trois règles en découlent, et ce fichier
 * les verrouille pour que la prochaine refonte ne les perde pas :
 *
 * 1. **un seul bouton plein** — le reste est bordé ou discret : deux boutons
 *    noirs de même poids obligent l'acheteur à choisir, donc à hésiter ;
 * 2. **aucune couleur en dur** — tout passe par les jetons du thème, sinon la
 *    page se désaccorde de la marque au premier changement de palette ;
 * 3. **aucune carte vide** — une section sans contenu ne se rend pas ; c'est
 *    exactement le défaut qui laissait une pilule blanche sous le titre.
 */

const page = readFileSync(path.join(process.cwd(), 'src/app/suivi/[token]/page.tsx'), 'utf8');

test('le suivi n’a qu’un seul bouton plein, et il vit dans le bloc de tête', () => {
  // Deux actions principales possibles, jamais simultanées : télécharger ou payer.
  const filled = page.match(/bg-ink/g) ?? [];
  assert.equal(
    filled.length,
    3,
    'attendu : 2 actions pleines (payer, télécharger) + le jalon plein de la timeline',
  );
  assert.match(page, /className="[^"]*bg-ink[^"]*"[^>]*>\s*<Download/);
  assert.match(page, /className="[^"]*bg-ink[^"]*"[^>]*>\s*Payer \{formatMoney\(total\)\}/);
  // Les actions de pied de page restent bordées : elles ne concurrencent pas.
  assert.match(page, /border border-line-strong bg-white/);
});

test('la page de suivi ne code aucune couleur en dur', () => {
  const hex = page.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [];
  assert.deepEqual(hex, [], `couleurs en dur : ${hex.join(', ')}`);
  // Les états passent par les tons du thème, pas par des copies de valeurs.
  assert.match(page, /toneStyles/);
});

test('la chronologie est un relevé de faits, pas un jeu de boutons', () => {
  assert.match(page, /<ol role="list"/);
  // Points et rail décoratifs : la phrase datée porte tout le sens.
  assert.match(page, /aria-hidden="true"[\s\S]{0,200}rounded-full/);
  // Un jalon n'invente pas d'heure : le tiret reste possible.
  assert.match(page, /step\.at \? formatMoment\(step\.at\) : '—'/);
  assert.doesNotMatch(page, /<li[^>]*onClick=/, 'un jalon ne doit pas être cliquable');
});

test('aucune section vide : chaque carte est conditionnée à son contenu', () => {
  /*
   * La carte « Où et quand » s'affichait bordée et vide pour un achat
   * numérique. On vérifie qu'elle et les autres sont bien sous condition.
   */
  assert.match(page, /\(addressLine \|\|/);
  assert.match(page, /\{row\.items\.length > 0 && \(/);
  assert.match(page, /\{timeline\.length > 0 && \(/);
  assert.match(page, /\{!unpaid && isDigital && row\.downloads\.length > 1 && \(/);
  // Et le téléphone masqué ne peut pas, seul, vider la carte : il la remplit.
  assert.match(page, /order\.buyerPhone\) && \(/);
});
