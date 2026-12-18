/**
 * Reçu de paiement d'une prestation, en PDF.
 *
 * Aucune dépendance : un reçu est une page de texte, pas la peine d'embarquer
 * une bibliothèque de rendu pour cela. Le fichier produit est un PDF 1.4
 * valide, avec une police standard (Helvetica) et une table `xref` recalculée
 * sur les décalages réels — c'est ce que les lecteurs vérifient en premier.
 *
 * Le contenu vient exclusivement de l'instantané enregistré au moment de la
 * demande : il décrit ce qui a été vendu et encaissé, jamais l'état actuel de la
 * prestation, qui a pu changer depuis.
 */

export type ReceiptInput = {
  reference: string;
  paidAt: Date;
  storeName: string;
  serviceName: string;
  serviceDate: Date | null;
  durationMinutes: number;
  amountXof: number;
  totalXof: number | null;
  balanceXof: number | null;
  customerName: string;
  environment: 'sandbox' | 'live';
};

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const MARGIN = 56;

/** Les caractères hors Latin-1 sortent en `?` : un reçu ne doit pas casser. */
function pdfText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function amount(value: number): string {
  return `${value.toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ')} FCFA`;
}

function dateLabel(value: Date | null): string {
  if (!value) return 'Date à convenir avec le prestataire';
  return value.toLocaleString('fr-FR', {
    timeZone: 'Africa/Porto-Novo',
    dateStyle: 'full',
    timeStyle: 'short',
  });
}

type Line = { text: string; size: number; bold?: boolean; gap?: number };

function buildLines(input: ReceiptInput): Line[] {
  const lines: Line[] = [
    { text: 'Recu de paiement', size: 20, bold: true, gap: 10 },
    { text: 'PosMarket', size: 11, gap: 22 },
    { text: `Reference : ${input.reference}`, size: 10 },
    { text: `Paye le : ${dateLabel(input.paidAt)}`, size: 10, gap: 18 },
    { text: 'Prestation', size: 12, bold: true, gap: 8 },
    { text: input.serviceName, size: 11 },
    { text: `Prestataire : ${input.storeName}`, size: 10 },
    { text: `Rendez-vous : ${dateLabel(input.serviceDate)}`, size: 10 },
    { text: `Duree : ${input.durationMinutes} minutes`, size: 10, gap: 18 },
    { text: 'Montant', size: 12, bold: true, gap: 8 },
    { text: `Encaissement en ligne : ${amount(input.amountXof)}`, size: 11, bold: true },
  ];
  if (input.totalXof !== null && input.totalXof > input.amountXof) {
    lines.push({ text: `Prix de la prestation : ${amount(input.totalXof)}`, size: 10 });
    lines.push({ text: `Solde a regler sur place : ${amount(input.balanceXof ?? 0)}`, size: 10 });
  }
  lines.push({ text: `Client : ${input.customerName}`, size: 10, gap: 18 });
  lines.push({
    text: 'Le solde eventuel est regle directement au prestataire.',
    size: 9,
  });
  lines.push({
    text: 'Ce recu atteste du paiement en ligne effectue sur PosMarket.',
    size: 9,
  });
  if (input.environment === 'sandbox') {
    lines.push({ text: 'Environnement de test : aucun argent reel n a ete debite.', size: 9, gap: 10 });
  }
  return lines;
}

export function renderServiceReceiptPdf(input: ReceiptInput): Buffer {
  const parts: string[] = [];
  let cursorY = PAGE_HEIGHT - MARGIN;

  parts.push('BT');
  for (const line of buildLines(input)) {
    cursorY -= line.size + 2;
    parts.push(`/${line.bold ? 'F2' : 'F1'} ${line.size} Tf`);
    parts.push(`1 0 0 1 ${MARGIN} ${cursorY} Tm`);
    parts.push(`(${pdfText(line.text)}) Tj`);
    cursorY -= line.gap ?? 6;
  }
  parts.push('ET');

  const content = parts.join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>`,
    `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });

  const xrefStart = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  return Buffer.from(pdf, 'latin1');
}
