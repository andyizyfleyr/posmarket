import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Les panneaux du tableau de bord vendeur.
 *
 * Le 30/12, « Offres dormantes » a été retiré à la demande du produit : une
 * troisième colonne qui montrait ce qui ne se vend pas, sans geste au bout.
 * Ce fichier verrouille le retrait complet — le calcul part avec l'affichage,
 * sinon le tableau de bord continue de parcourir toutes les commandes pour
 * une carte que personne ne lit.
 */

const source = readFileSync(path.join(process.cwd(), 'src/views/DashboardView.tsx'), 'utf8');

test('le panneau « Offres dormantes » ne revient pas', () => {
  assert.equal(/Offres dormantes/.test(source), false, 'le panneau est revenu');
  assert.equal(/offre en sommeil/i.test(source), false, 'son état vide est revenu');
});

test('son calcul n’est pas resté en place', () => {
  assert.equal(/\bdormant\b/.test(source), false, 'la liste `dormant` est encore calculée');
  assert.equal(/soldRecently/.test(source), false, 'le balayage des ventes payées est resté');
});

test('les panneaux utiles de la boutique numérique restent en place', () => {
  assert.match(source, /Offres qui rapportent/);
  assert.match(source, /Les plus vus/);
  assert.match(source, /data\.digital\.topEarning/);
  assert.match(source, /data\.digital\.mostSeen/);
});

test('deux cartes remplissent la largeur, aucune colonne vide', () => {
  /*
   * Après le retrait de « Offres dormantes », la grille gardait trois colonnes
   * et les deux cartes se tassaient à gauche : un tiers de la largeur restait
   * vide sous la courbe. Une boutique numérique n'a que deux cartes ici.
   */
  assert.match(
    source,
    /md:grid-cols-2 \$\{isDigitalStore \? '' : 'xl:grid-cols-3'\}/,
    'la grille garde trois colonnes pour deux cartes',
  );
  assert.equal(
    /grid items-stretch gap-4 md:grid-cols-2 xl:grid-cols-3/.test(source),
    false,
    'la grille inconditionnelle à trois colonnes est revenue',
  );
});
