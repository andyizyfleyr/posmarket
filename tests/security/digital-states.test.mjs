import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { DIGITAL_KINDS } from '../../src/lib/digital-cta.ts';
import {
  DIGITAL_ACCESS_MESSAGE,
  digitalAccessMessage,
  digitalAccessStatus,
} from '../../src/lib/digital-access.ts';
import {
  DIGITAL_RIGHT_ISSUE,
  auditDigitalRights,
  summarizeDigitalIssues,
} from '../../src/lib/digital-audit.ts';

/**
 * Lot P5 : la couche qui décide.
 *
 * Deux choses se vérifient ici, sans base de données :
 *
 * 1. **L'état du droit et la nature vendue donnent le mot.** Chaque nature
 *    n'atteint qu'une partie des états ; pour chaque paire réellement
 *    atteignable, la phrase affichée doit parler de ce qui a été acheté. Un
 *    acheteur d'accès ne lit jamais « téléchargement ».
 * 2. **Un droit incohérent se nomme.** Le diagnostic doit trouver les neuf
 *    façons dont un droit peut mentir, et rester muet devant six droits sains.
 */

const KINDS = Object.keys(DIGITAL_KINDS);

/** Les états que chaque nature peut réellement atteindre dans resolveDigitalAccess. */
const COMMON = ['invalid', 'not-found', 'cancelled', 'unpaid', 'revoked', 'ready'];
const REACHABLE = {
  file: [...COMMON, 'expired', 'quota', 'no-file'],
  access: [...COMMON, 'upcoming', 'access-ended', 'no-file'],
  booking: [...COMMON, 'cancelled-booking', 'booking-passed'],
  preorder: [...COMMON, 'upcoming', 'expired', 'no-file'],
  rental: [...COMMON, 'rental-upcoming', 'access-ended', 'no-file'],
  license: [...COMMON, 'expired', 'pending-key'],
};

/** Un fichier se télécharge ; rien d'autre ne devrait le dire. */
const FILE_WORDS = /fichier|télécharg|download/i;

test('chaque état a un titre et une phrase, pour chaque nature', () => {
  const reasons = Object.keys(DIGITAL_ACCESS_MESSAGE);
  assert.equal(reasons.length, 15, 'la table des états doit rester exhaustive');
  for (const reason of reasons) {
    for (const kind of KINDS) {
      const message = digitalAccessMessage(reason, kind);
      assert.ok(message?.title?.trim(), `${reason}/${kind} : titre vide`);
      assert.ok(message?.body?.trim(), `${reason}/${kind} : phrase vide`);
      assert.ok(
        message.body.length <= 160,
        `${reason}/${kind} : phrase trop longue (${message.body.length})`,
      );
    }
  }
});

test('la nature non-fichier ne lit jamais le vocabulaire du fichier', () => {
  for (const kind of KINDS) {
    if (kind === 'file' || kind === 'preorder') continue;
    for (const reason of REACHABLE[kind]) {
      const { title, body } = digitalAccessMessage(reason, kind);
      const text = `${title} ${body}`;
      assert.equal(
        FILE_WORDS.test(text),
        false,
        `${kind}/${reason} parle encore de fichier : « ${text} »`,
      );
    }
  }
});

test('chaque nature garde son propre mot sur les états partagés', () => {
  /* Les états qui n'existent que pour une nature portent ce mot-là. */
  assert.equal(digitalAccessMessage('booking-passed', 'booking').title, 'Rendez-vous passé');
  assert.equal(digitalAccessMessage('pending-key', 'license').title, 'Clé en préparation');
  assert.equal(digitalAccessMessage('access-ended', 'access').title, 'Accès terminé');
  assert.equal(digitalAccessMessage('quota', 'file').title, 'Téléchargements épuisés');

  /* Même cause, mot différent : un accès n'expire pas comme un fichier. */
  const paidAccess = digitalAccessMessage('unpaid', 'access').body;
  const paidLicense = digitalAccessMessage('unpaid', 'license').body;
  assert.match(paidAccess, /accès/);
  assert.match(paidLicense, /clé/);
  assert.notEqual(paidAccess, paidLicense);

  const expiredFile = digitalAccessMessage('expired', 'file');
  const expiredLicense = digitalAccessMessage('expired', 'license');
  assert.match(expiredFile.title, /Lien/);
  assert.match(expiredLicense.title, /Licence/);
});

test('le message ne nomme jamais un produit absent de la phrase', () => {
  /* Aucun gabarit ne doit contenir d'accolade non remplacée : ces phrases
     sont lues telles quelles, sans composition. */
  for (const reason of Object.keys(DIGITAL_ACCESS_MESSAGE)) {
    for (const kind of KINDS) {
      const { title, body } = digitalAccessMessage(reason, kind);
      assert.equal(/[{}]/.test(`${title}${body}`), false, `${reason}/${kind} : gabarit oublié`);
    }
  }
});

test('le statut HTTP suit la cause du refus', () => {
  assert.equal(digitalAccessStatus('invalid'), 404);
  assert.equal(digitalAccessStatus('not-found'), 404);
  assert.equal(digitalAccessStatus('no-file'), 404);
  assert.equal(digitalAccessStatus('unpaid'), 402);
  assert.equal(digitalAccessStatus('cancelled'), 403);
  assert.equal(digitalAccessStatus('revoked'), 403);
  assert.equal(digitalAccessStatus('expired'), 410);
  assert.equal(digitalAccessStatus('access-ended'), 410);
  assert.equal(digitalAccessStatus('booking-passed'), 410);
  assert.equal(digitalAccessStatus('quota'), 429);
  assert.equal(digitalAccessStatus('ready'), 200);
});

/* ── Le diagnostic des droits ───────────────────────────────────────────── */

const NOW = new Date('2026-06-01T12:00:00Z');

function healthy(kind, extra = {}) {
  return {
    id: `droit-${kind}`,
    kind,
    status: 'active',
    licenseKey: kind === 'license' ? 'ABC-123' : null,
    fileKey: ['file', 'preorder'].includes(kind) ? 'digital/file.pdf' : null,
    links: ['access', 'rental'].includes(kind)
      ? [{ label: 'Espace', url: 'https://exemple.test/acces' }]
      : [],
    bookingStatus: kind === 'booking' ? 'confirmed' : null,
    accessUntil: ['access', 'rental'].includes(kind)
      ? new Date('2026-12-01T00:00:00Z')
      : null,
    expiresAt: ['file', 'preorder', 'license'].includes(kind)
      ? new Date('2026-12-01T00:00:00Z')
      : null,
    revokedAt: null,
    paymentStatus: 'PAID',
    orderStatus: 'PAID',
    ...extra,
  };
}

test('six droits sains ne produisent aucun bruit', () => {
  assert.deepEqual(auditDigitalRights(KINDS.map((kind) => healthy(kind)), NOW), []);
});

test('un droit peut mentir de neuf façons, et chacune se nomme', () => {
  const cases = [
    ['active-without-content', healthy('file', { fileKey: null })],
    ['active-without-content', healthy('access', { links: [] })],
    ['license-active-without-key', healthy('license', { licenseKey: null })],
    ['license-key-pending', healthy('license', { status: 'pending' })],
    ['booking-without-slot', healthy('booking', { bookingStatus: null })],
    ['booking-slot-passed', healthy('booking', { bookingStatus: 'cancelled' })],
    ['revoked-flag-without-status', healthy('file', { revokedAt: NOW })],
    ['active-past-date', healthy('rental', { accessUntil: new Date('2026-05-01T00:00:00Z') })],
    ['active-past-date', healthy('file', { expiresAt: new Date('2026-05-01T00:00:00Z') })],
    ['active-unpaid', healthy('access', { paymentStatus: 'PENDING' })],
    ['cancelled-order-active', healthy('preorder', { orderStatus: 'REFUNDED' })],
  ];

  for (const [code, row] of cases) {
    const issues = auditDigitalRights([row], NOW);
    assert.equal(issues.length >= 1, true, `${code} non détecté sur ${row.kind}`);
    assert.equal(issues[0].code, code, `${row.kind} : ${issues[0].code} au lieu de ${code}`);
    assert.equal(issues[0].id, row.id);
    assert.ok(DIGITAL_RIGHT_ISSUE[code].fix.length > 10, `${code} sans geste de réparation`);
  }
});

test('le diagnostic ne crie pas sur un droit légitimement en attente', () => {
  const pending = [
    healthy('preorder', { status: 'pending', expiresAt: null }),
    healthy('license', { status: 'pending', licenseKey: null }),
    healthy('booking', { bookingStatus: 'done' }),
    healthy('access', { accessUntil: null }),
  ];
  assert.deepEqual(auditDigitalRights(pending, NOW), []);
});

test('le résumé compte par cause, du plus fréquent au plus rare', () => {
  const rows = [
    healthy('file', { id: 'a', fileKey: null }),
    healthy('access', { id: 'b', links: [] }),
    healthy('license', { id: 'c', licenseKey: null }),
  ];
  const issues = auditDigitalRights(rows, NOW);
  const summary = summarizeDigitalIssues(issues);
  assert.equal(summary[0].count, 2);
  assert.equal(summary[0].code, 'active-without-content');
  assert.equal(summary.reduce((total, entry) => total + entry.count, 0), issues.length);
});

/* ── Le câblage : une seule fonction décide du mot ──────────────────────── */

const read = (path) => readFileSync(path, 'utf8');

/** Le corps d'une fonction, sans se laisser piéger par un commentaire voisin. */
function bodyOf(source, startAnchor, endAnchor) {
  const start = source.indexOf(startAnchor);
  assert.notEqual(start, -1, `ancre absente : ${startAnchor}`);
  const end = source.indexOf(endAnchor, start);
  assert.notEqual(end, -1, `fin absente : ${endAnchor}`);
  return source.slice(start, end);
}

test('la page et le flux direct lisent le même message', () => {
  const page = read('src/app/telechargement/[token]/page.tsx');
  const route = read('src/app/api/digital/[token]/route.ts');
  for (const [name, source] of [
    ['page', page],
    ['route', route],
  ]) {
    assert.match(source, /digitalAccessMessage\(/, `${name} : message non typé par la nature`);
    assert.equal(
      /DIGITAL_ACCESS_MESSAGE\[/.test(source),
      false,
      `${name} : lecture directe de la table, la nature est ignorée`,
    );
  }
});

test('une licence naît en attente, et se sert quand une clé arrive', () => {
  const checkout = read('src/app/actions/checkout.ts');
  const rows = bodyOf(checkout, 'const entitlementRows', 'batch.push(');
  assert.match(rows, /'license'/, 'la création ne distingue pas la licence');
  assert.match(rows, /'pending'/, 'la licence naîtrait active sans clé');

  const fulfilment = read('src/lib/digital-fulfilment.ts');
  const maintenance = bodyOf(
    fulfilment,
    'export async function runDigitalMaintenance',
    'return { opened, closed',
  );
  assert.match(maintenance, /assignLicenseKey\(/, 'aucun rattrapage des clés en attente');
  assert.match(maintenance, /keyed/, 'le rattrapage ne se compte pas');
});
