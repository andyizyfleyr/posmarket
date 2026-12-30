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
 *
 * Le 16/12, la page a encore été raccourcie à la demande du produit : plus de
 * wordmark de la plateforme en tête, plus de chronologie de jalons, plus de
 * phrase de mode d'emploi sous le titre. Ce fichier vérifie que ces trois
 * retraits tiennent, pour qu'une refonte ne les ramène pas par habitude.
 */

const page = readFileSync(path.join(process.cwd(), 'src/app/suivi/[token]/page.tsx'), 'utf8');

test('le suivi n’a qu’un seul bouton plein, et il vit dans le bloc de tête', () => {
  // Deux actions principales possibles, jamais simultanées : télécharger ou payer.
  const filled = page.match(/bg-ink/g) ?? [];
  assert.equal(filled.length, 2, 'attendu : 2 actions pleines (payer, télécharger)');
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

test('la page n’a plus de chronologie : le bloc de tête dit où en est la commande', () => {
  assert.equal(
    /label="Suivi"/.test(page),
    false,
    'la section « Suivi » est revenue',
  );
  assert.equal(/<ol role="list"/.test(page), false, 'une liste de jalons est revenue');
  assert.equal(
    /buildTimeline|deliveryEvents/.test(page),
    false,
    'la page relit encore les jalons de livraison',
  );
});

test('aucune phrase de mode d’emploi sous le titre', () => {
  assert.equal(
    /aucun envoi à attendre|s’ouvre dès que le paiement est confirmé/.test(page),
    false,
    'la note « le fichier s’ouvre dès que le paiement est confirmé » est revenue',
  );
  assert.equal(
    /digitalCopy\.note/.test(page),
    false,
    'la page rend encore la note de paiement numérique',
  );
});

test('la page publique ne porte pas le wordmark de la plateforme', () => {
  const shell = page.slice(page.indexOf('function Shell'));
  assert.equal(
    /Pos<span|PosMarket, accueil/.test(shell),
    false,
    'le logo PosMarket est revenu en tête du suivi',
  );
  const telechargement = readFileSync(
    path.join(process.cwd(), 'src/app/telechargement/[token]/page.tsx'),
    'utf8',
  );
  assert.equal(
    /Pos<span|PosMarket, accueil/.test(telechargement),
    false,
    'le logo PosMarket est revenu sur la page de téléchargement',
  );
});

test('aucune section vide : chaque carte est conditionnée à son contenu', () => {
  /*
   * La carte « Où et quand » s'affichait bordée et vide pour un achat
   * numérique. On vérifie qu'elle et les autres sont bien sous condition.
   */
  assert.match(page, /\(addressLine \|\|/);
  assert.match(page, /\{row\.items\.length > 0 && \(/);
  assert.match(page, /\{!unpaid && isDigital && row\.downloads\.length > 1 && \(/);
  // Et le téléphone masqué ne peut pas, seul, vider la carte : il la remplit.
  assert.match(page, /order\.buyerPhone\) && \(/);
});
