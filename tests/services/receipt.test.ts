import test from 'node:test';
import assert from 'node:assert/strict';
import { renderServiceReceiptPdf } from '../../src/lib/services/receipt-pdf';
import { depositAmount, depositPercent } from '../../src/lib/services/terms';

const input = {
  reference: '123456789',
  paidAt: new Date('2026-12-20T10:00:00Z'),
  storeName: 'Imprexcreative (Cotonou)',
  serviceName: 'Créateur de publicité réseau sociaux',
  serviceDate: new Date('2026-12-22T09:00:00Z'),
  durationMinutes: 60,
  amountXof: 3000,
  totalXof: 10000,
  balanceXof: 7000,
  customerName: 'Awa Dossou',
  environment: 'live' as const,
};

test('reçu : PDF valide, en-tête, table xref et mention du solde', () => {
  const pdf = renderServiceReceiptPdf(input).toString('latin1');
  assert.ok(pdf.startsWith('%PDF-1.4'));
  assert.ok(pdf.trimEnd().endsWith('%%EOF'));
  assert.ok(pdf.includes('/Type /Catalog'));
  assert.ok(pdf.includes('/BaseFont /Helvetica'));
  // Chaque décalage de la table xref doit pointer sur le début d'un objet.
  const xrefStart = pdf.lastIndexOf('\nxref\n');
  assert.ok(xrefStart > 0, 'table xref absente');
  const xref = pdf.slice(xrefStart);
  const offsets = [...xref.matchAll(/^(\d{10}) 00000 n/gm)].map((match) => Number(match[1]));
  assert.equal(offsets.length, 6);
  for (const [index, offset] of offsets.entries()) {
    assert.ok(pdf.startsWith(`${index + 1} 0 obj`, offset), `objet ${index + 1} mal pointé`);
  }
  assert.ok(pdf.includes('Solde a regler sur place'));
  // Montants formatés à la française, espaces insécables aplaties en espaces.
  assert.ok(pdf.includes('3 000 FCFA'));
  assert.ok(pdf.includes('7 000 FCFA'));
});

test('reçu : les accents sont translittérés et un caractère exotique ne casse pas le flux', () => {
  const pdf = renderServiceReceiptPdf({
    ...input,
    storeName: 'Boutique Élégance',
    customerName: 'Chloé — 日本',
    serviceName: 'Coiffure (soin \\ démêlage)',
  }).toString('latin1');
  assert.ok(pdf.includes('Boutique Elegance'));
  assert.ok(pdf.includes('Coiffure \\(soin \\\\ demelage\\)'));
  assert.ok(pdf.includes('%PDF-1.4'));
});

test('reçu : un paiement d’un environnement de test est signalé comme tel', () => {
  const pdf = renderServiceReceiptPdf({ ...input, environment: 'sandbox' }).toString('latin1');
  assert.ok(pdf.includes('aucun argent reel'));
});

test('acompte : pourcentage borné et montant calculé côté serveur', () => {
  assert.equal(depositPercent(null), 0);
  assert.equal(depositPercent(0), 0);
  assert.equal(depositPercent(101), 0);
  assert.equal(depositPercent(-5), 0);
  assert.equal(depositPercent(2.5), 0);
  assert.equal(depositPercent(30), 30);

  assert.equal(depositAmount(10000, null), 10000);
  assert.equal(depositAmount(10000, 0), 10000);
  assert.equal(depositAmount(10000, 30), 3000);
  // Un arrondi supérieur garantit que l'acompte ne sous-paie jamais.
  assert.equal(depositAmount(9999, 33), 3300);
  assert.equal(depositAmount(1, 100), 1);
  assert.equal(depositAmount(0, 30), 0);
});
