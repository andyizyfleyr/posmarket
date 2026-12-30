import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  DIGITAL_KINDS,
  DIGITAL_TRACKING,
  digitalTrackingCopy,
  digitalUsageLabel,
} from '../../src/lib/digital-cta.ts';

/**
 * Lot P1 : le vocabulaire devait aussi descendre dans les écrans vendeur.
 * Ces tests figent les surfaces qui parlaient encore de « fichiers » à un
 * vendeur d'accès, de rendez-vous ou de licences.
 */

const read = (path) => readFileSync(path, 'utf8');

test('le suivi public a un titre par nature, jamais « fichiers »', () => {
  for (const kind of Object.keys(DIGITAL_KINDS)) {
    const copy = digitalTrackingCopy(kind);
    assert.ok(copy.ready.length > 0, `${kind} sans titre payé`);
    assert.ok(copy.waiting.length > 0, `${kind} sans titre en attente`);
    if (kind !== 'file') {
      assert.equal(
        /fichiers?\b|télécharg/i.test(`${copy.ready} ${copy.waiting}`),
        false,
        `${kind} parle encore de fichier : ${copy.ready}`,
      );
    }
  }
  assert.equal(DIGITAL_TRACKING.file.ready, 'Fichier disponible');
  /*
   * La page a été allégée : plus de phrase de mode d'emploi sous le titre
   * (« le fichier s'ouvre dès que le paiement est confirmé »). Un seul titre,
   * rien à lire en plus.
   */
  assert.equal(
    Object.values(DIGITAL_TRACKING).some((copy) => 'note' in copy),
    false,
    'une note de paiement est revenue sous le titre du suivi',
  );
});

test('le compteur d’un droit change de mot selon la nature', () => {
  assert.equal(digitalUsageLabel('file', 1), '1 téléchargement');
  assert.equal(digitalUsageLabel('file', 3), '3 téléchargements');
  assert.equal(digitalUsageLabel('access', 2), '2 ouvertures');
  assert.equal(digitalUsageLabel('booking', 1), '1 ouverture');
  assert.equal(digitalUsageLabel('license', 4), '4 consultations');
  assert.equal(digitalUsageLabel('community', 2), '2 ouvertures', 'alias non replié');
});

test('la page de suivi ne dit plus « Téléchargement »', () => {
  const source = read('src/app/suivi/[token]/page.tsx');
  assert.match(source, /digitalTrackingCopy\(primaryKind\)/, 'le suivi n’utilise pas la table');
  assert.equal(
    /'Téléchargement'/.test(source),
    false,
    'le suivi public annonce encore un téléchargement',
  );
  /*
   * La refonte du 30/12 a découpé le titre en un bloc de tête (`hero`) : ce
   * n'est plus une expression ternaire sur place, mais les deux libellés de la
   * table doivent toujours piloter l'état affiché — jamais un mot figé.
   */
  assert.match(source, /title: digitalCopy\.ready/, 'le libellé payé reste figé');
  assert.match(source, /title: digitalCopy\.waiting/, 'le libellé en attente reste figé');
  assert.match(source, /digitalEntitlements/, 'les natures vendues ne sont pas lues');
});

test('le tiroir de commande tire ses libellés de DIGITAL_KINDS', () => {
  const source = read('src/views/OrdersView.tsx');
  assert.equal(
    /DIGITAL_ACCESS_KIND_LABEL/.test(source),
    false,
    'la table locale de natures est revenue',
  );
  assert.match(source, /DIGITAL_KINDS\[normalizeKind\(kind\)\]\.label/, 'libellé non partagé');
  assert.equal(
    /\d+ fichiers`/.test(source),
    false,
    'la pastille compte encore des « fichiers »',
  );
  // Le quota et le dernier retrait ne concernent que les fichiers.
  assert.match(source, /fileKind && \(/, 'les compteurs de retrait ne sont pas conditionnés');
  // Prolonger un accès doit viser sa durée, pas la fenêtre de retrait.
  assert.match(source, /handleExtendAccess\(entry\.id, 90, 'access'\)/, 'prolongation mal ciblée');
});

test('prolonger un accès touche sa durée, pas la fenêtre de retrait', () => {
  const source = read('src/app/actions/digital.ts');
  assert.match(source, /accessUntil: digitalEntitlements\.accessUntil/, 'la date d’accès n’est pas lue');
  assert.match(
    source,
    /field === 'access' \? \{ accessUntil: next \}/,
    'la prolongation écrit encore dans `expiresAt`',
  );
  assert.match(source, /return \{\s*success: true,\s*accessUntil:/, 'la nouvelle date n’est pas renvoyée');
});

test('le panier numérique ne promet plus un téléchargement', () => {
  const source = read('src/views/storefront/CartCheckoutView.tsx');
  assert.equal(/'Téléchargement'/.test(source), false, 'le tunnel parle encore de téléchargement');
  assert.equal(/Vos téléchargements/.test(source), false, 'l’écran de fin promet des téléchargements');
  assert.match(source, /Vos achats/, 'l’écran de fin n’affiche pas « Vos achats »');
  assert.match(source, /DIGITAL_KINDS\[cartKinds\[0\]\]\.reassurance/, 'réassurance non tirée de la nature');
});

test('les libellés génériques ne réduisent plus le numérique au fichier', () => {
  const constants = read('src/constants.ts');
  assert.equal(/return vertical === 'digital' \? 'Téléchargement'/.test(constants), false);
  assert.match(constants, /Contenu numérique — disponible dès la confirmation du paiement\./);

  const vertical = read('src/lib/vertical-copy.ts');
  assert.match(vertical, /title: 'Mon catalogue'/);
  assert.match(vertical, /addLabel: 'Ajouter une offre'/);
  assert.equal(/Mes fichiers'/.test(vertical), false, 'le catalogue s’appelle encore « Mes fichiers »');

  const sidebar = read('src/components/Sidebar.tsx');
  assert.match(sidebar, /isDigital \? 'Catalogue' : 'Stocks'/, 'le menu parle encore de « Fichiers »');
});
