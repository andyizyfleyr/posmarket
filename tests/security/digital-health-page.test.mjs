import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import {
  DIGITAL_ALERT_ACTION_LABEL,
  DIGITAL_ALERT_LABEL,
} from '../../src/lib/digital-alert-copy.ts';

/**
 * P9 — la page « Santé numérique ».
 *
 * Deux cartes du tableau de bord montraient un échantillon ; la page déplie
 * tout, groupe par cause, et mène à l'écran où l'action existe déjà. Elle ne
 * réinvente aucune action : c'est ce que ces tests vérifient.
 */

const PAGE = 'src/app/(app)/sante-numerique/page.tsx';
const read = (path) => readFileSync(path, 'utf8');

test('la page existe et n’invente pas ses propres mots', () => {
  assert.equal(existsSync(PAGE), true, 'page absente');
  const page = read(PAGE);
  assert.match(page, /digitalAlertLabel\(/, 'causes d’alerte recopiées');
  assert.match(page, /DIGITAL_KINDS\[item\.kind\]/, 'nature recopiée');
  assert.match(page, /audit\??\.causes\.map/, 'aucune cause de diagnostic');
  assert.match(page, /audit\.sample\.map/, 'aucun cas nommé');
});

test('elle lit le même état que le tableau de bord', () => {
  const page = read(PAGE);
  assert.match(page, /digitalDeliveryAlerts\(storeId\)/, 'alertes non lues');
  assert.match(page, /loadDigitalAudit\(storeId\)/, 'diagnostic non lu');
  /* Une boutique non numérique ne paie aucune de ces deux requêtes. */
  assert.match(page, /isDigital\s*\?[\s\S]{0,200}?Promise\.all/, 'requêtes non conditionnées');
});

test('elle renvoie vers l’écran qui sait agir', () => {
  const page = read(PAGE);
  assert.match(page, /\/orders\?order=/, 'aucun lien vers la commande');
  assert.match(page, /\/inventory\/\$\{encodeURIComponent\(alert\.productId\)\}\/edit/, 'aucun lien vers la fiche');
  /* Aucune mutation dupliquée depuis la page : les actions restent ailleurs. */
  const mutations = /resendDigitalAccessAction|grantMissingDigitalAccessAction|extendDigitalAccessAction|grantDigitalDownloadsAction|setDigitalAccessRevokedAction/;
  assert.equal(mutations.test(page), false, 'action dupliquée dans la page');
});

test('les libellés d’alerte sont partagés, pas dupliqués', () => {
  assert.equal(Object.keys(DIGITAL_ALERT_LABEL).length, 6);
  for (const label of Object.values(DIGITAL_ALERT_LABEL)) assert.ok(label.trim());
  assert.equal(DIGITAL_ALERT_ACTION_LABEL.order, 'Ouvrir');

  const dashboard = read('src/views/DashboardView.tsx');
  assert.match(dashboard, /DIGITAL_ALERT_ACTION_LABEL/, 'table recopiée dans le tableau de bord');
  assert.equal(
    /const ALERT_ACTION_LABEL: Record</.test(dashboard),
    false,
    'le tableau de bord garde sa propre copie',
  );
});

test('le diagnostic a quitté le tableau de bord', () => {
  const dashboard = read('src/views/DashboardView.tsx');
  /*
   * Décision produit : la carte « Cohérence des droits » occupait la première
   * place pour annoncer « aucune incohérence », sur une base saine. Le
   * diagnostic reste disponible (`npm run db:audit:digital`, et la page
   * `/sante-numerique`), mais il ne s'affiche plus dans le tableau de bord.
   */
  assert.equal(/Cohérence des droits/.test(dashboard), false, 'carte encore affichée');
  assert.equal(/digitalAudit/.test(dashboard), false, 'rapport encore transmis à la vue');
  assert.equal(/loadDigitalAudit/.test(read('src/app/(app)/dashboard/page.tsx')), false, 'requête encore payée par le tableau de bord');
});
