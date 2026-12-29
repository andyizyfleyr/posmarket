import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  DIGITAL_RIGHT_ISSUE,
  buildDigitalAuditReport,
} from '../../src/lib/digital-audit.ts';

/**
 * Lot P8 : le diagnostic dans le tableau de bord.
 *
 * Le script `db:audit:digital` disait la vérité, mais seulement à qui savait
 * le lancer. Ici le même diagnostic devient une carte : un compte par cause,
 * quelques cas nommés, et le chemin vers la commande à réparer.
 */

const NOW = new Date('2026-06-01T12:00:00Z');
const read = (path) => readFileSync(path, 'utf8');

function row(extra = {}) {
  return {
    id: 'droit-1',
    kind: 'file',
    status: 'active',
    licenseKey: null,
    fileKey: 'digital/a.pdf',
    links: [],
    bookingStatus: null,
    accessUntil: null,
    expiresAt: new Date('2026-12-01T00:00:00Z'),
    revokedAt: null,
    paymentStatus: 'PAID',
    orderStatus: 'PAID',
    orderId: 'commande-1',
    productName: 'Pack Studio',
    ...extra,
  };
}

test('un rapport vide ne montre aucune cause', () => {
  const report = buildDigitalAuditReport([row()], { now: NOW });
  assert.equal(report.scanned, 1);
  assert.equal(report.total, 0);
  assert.deepEqual(report.causes, []);
  assert.deepEqual(report.sample, []);
});

test('les causes sont comptées, la plus fréquente d’abord', () => {
  const report = buildDigitalAuditReport(
    [
      row({ id: 'a', fileKey: null }),
      row({ id: 'b', kind: 'access', fileKey: null, links: [], expiresAt: null }),
      row({ id: 'c', kind: 'license', licenseKey: null, fileKey: null, expiresAt: null }),
    ],
    { now: NOW },
  );
  assert.equal(report.total, 3);
  assert.equal(report.causes[0].code, 'active-without-content');
  assert.equal(report.causes[0].count, 2);
  /* Chaque cause porte le geste qui répare, pris dans la même table. */
  for (const cause of report.causes) {
    assert.equal(cause.label, DIGITAL_RIGHT_ISSUE[cause.code].label);
    assert.equal(cause.fix, DIGITAL_RIGHT_ISSUE[cause.code].fix);
    assert.ok(cause.fix.length > 10, `${cause.code} sans geste`);
  }
});

test('l’échantillon nomme le produit et mène à la commande', () => {
  const report = buildDigitalAuditReport(
    [
      row({ id: 'a', fileKey: null }),
      row({ id: 'b', kind: 'booking', bookingStatus: 'cancelled', fileKey: null, expiresAt: null }),
      row({ id: 'c', kind: 'license', licenseKey: null, fileKey: null, expiresAt: null }),
    ],
    { now: NOW, sample: 2 },
  );
  assert.equal(report.total, 3);
  assert.equal(report.sample.length, 2);
  for (const item of report.sample) {
    assert.equal(item.orderId, 'commande-1');
    assert.equal(item.productName, 'Pack Studio');
    assert.equal(item.message, DIGITAL_RIGHT_ISSUE[item.code].label);
    assert.ok(item.fix);
  }
  /* Aucun cas affiché n'invente une cause absente du compte. */
  const codes = new Set(report.causes.map((cause) => cause.code));
  for (const item of report.sample) assert.equal(codes.has(item.code), true);
});

test('un produit supprimé ou une commande absente ne casse pas l’affichage', () => {
  const report = buildDigitalAuditReport(
    [row({ productName: null, orderId: null, fileKey: null, kind: 'access', links: [] })],
    { now: NOW },
  );
  assert.equal(report.total, 1);
  assert.equal(report.sample[0].productName, null);
  assert.equal(report.sample[0].orderId, null);
});

test('le tableau de bord reçoit le rapport, et rien de plus', () => {
  const page = read('src/app/(app)/dashboard/page.tsx');
  assert.match(page, /loadDigitalAudit\(storeId\)/, 'diagnostic non chargé');
  assert.match(page, /digitalAudit=\{digitalAudit\}/, 'rapport non transmis');
  /* Boutique non numérique : aucun diagnostic, donc aucune requête. */
  assert.match(
    page,
    /store\?\.business_type === 'digital'[\s\S]{0,200}?Promise\.all/,
    'le diagnostic n’est pas réservé aux boutiques numériques',
  );

  const view = read('src/views/DashboardView.tsx');
  assert.match(view, /import type \{ DigitalAuditReport \}/, 'module serveur importé côté client');
  assert.match(view, /audit && \(/, 'carte non conditionnée au diagnostic');
  assert.match(view, /audit\.causes\.map/, 'aucune cause affichée');
  assert.match(view, /item\.message/, 'le libellé de cause est recopié dans la vue');
  assert.equal(
    /loadDigitalAudit/.test(view),
    false,
    'la vue appelle la requête elle-même',
  );
});
