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
  assert.match(dashboard, /router\.push\('\/sante-numerique'\)/, 'aucun accès à la page');
});

test('la carte du tableau de bord survit à une base saine', () => {
  const dashboard = read('src/views/DashboardView.tsx');
  /* Elle s'affichait seulement s'il y avait des cas : la page devenait introuvable. */
  assert.equal(
    /const audit = digitalAudit && digitalAudit\.total > 0/.test(dashboard),
    false,
    'la carte disparaît quand tout va bien',
  );
  assert.match(dashboard, /Aucune incohérence/, 'pas d’état « tout est cohérent »');
});
