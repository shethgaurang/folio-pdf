import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

/**
 * Generate a polished 3-page sample PDF on the fly so users can immediately try
 * editing, OCR, splitting, inserting pages, and signing without uploading a file.
 */
export async function generateSamplePdfBytes(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const sans = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const serif = await doc.embedFont(StandardFonts.TimesRoman);
  const mono = await doc.embedFont(StandardFonts.Courier);

  const W = 595.28; // A4
  const H = 841.89;
  const accent = rgb(0.788, 0.29, 0.16);
  const ink = rgb(0.11, 0.11, 0.1);
  const muted = rgb(0.42, 0.4, 0.38);
  const rule = rgb(0.86, 0.85, 0.82);

  // Page 1 — Proposal Cover & Overview
  const p1 = doc.addPage([W, H]);
  p1.drawRectangle({ x: 0, y: H - 14, width: W, height: 14, color: accent });
  p1.drawRectangle({ x: 48, y: H - 102, width: 112, height: 22, color: rgb(0.99, 0.94, 0.92) });
  p1.drawText('SAMPLE DOCUMENT', { x: 58, y: H - 94, size: 8.5, font: bold, color: accent });

  p1.drawText('Product Launch', { x: 48, y: H - 160, size: 38, font: bold, color: ink });
  p1.drawText('Services Agreement', { x: 48, y: H - 204, size: 38, font: bold, color: accent });
  p1.drawText('Q1 2027 Design, Engineering & Editorial Workflow Engagement', {
    x: 48,
    y: H - 238,
    size: 13.5,
    font: sans,
    color: muted,
  });

  p1.drawLine({ start: { x: 48, y: H - 270 }, end: { x: W - 48, y: H - 270 }, thickness: 1, color: rule });

  // Meta grid
  const metaPairs = [
    ['PREPARED FOR', 'Northwind Creative Labs'],
    ['PREPARED BY', 'Folio Studio Partnership'],
    ['REFERENCE ID', 'AGR-2027-0142'],
    ['EFFECTIVE DATE', 'January 5, 2027'],
  ];
  metaPairs.forEach(([label, val], idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = 48 + col * 255;
    const y = H - 310 - row * 52;
    p1.drawText(label, { x, y, size: 8, font: bold, color: muted });
    p1.drawText(val, { x, y: y - 16, size: 12, font: bold, color: ink });
  });

  p1.drawRectangle({
    x: 48,
    y: 230,
    width: W - 96,
    height: 190,
    color: rgb(0.97, 0.96, 0.94),
    borderColor: rule,
    borderWidth: 1,
  });
  p1.drawText('HOW TO EXPLORE THIS SAMPLE IN FOLIO PDF', {
    x: 70,
    y: 392,
    size: 9.5,
    font: bold,
    color: accent,
  });
  const tips = [
    '1. Edit & Write: Use Text, Highlight, Ink, Shapes, Whiteout, Redact, or Stamps anywhere.',
    '2. Sign Document: Jump to Page 3 to draw, type, or upload a signature on the approval block.',
    '3. Split & Organize: Open Split PDF to separate pages 1-3 into individual PDFs inside a ZIP.',
    '4. Insert Pages: Merge another PDF, insert blank/lined/grid pages, or drop images as pages.',
    '5. Run OCR: Open the OCR tab on the right panel to extract text & embed a searchable layer.',
    '6. Export: Download your flattened PDF, fillable AcroForm PDF, PNG/JPG images, or text.',
  ];
  tips.forEach((tip, i) => {
    p1.drawText(tip, { x: 70, y: 362 - i * 21, size: 9.8, font: sans, color: ink });
  });

  p1.drawText('Folio PDF Studio — Confidential Demo Package', { x: 48, y: 42, size: 8.5, font: sans, color: muted });
  p1.drawText('Page 1 of 3', { x: W - 98, y: 42, size: 8.5, font: mono, color: muted });

  // Page 2 — Scope of Work & Fee Schedule
  const p2 = doc.addPage([W, H]);
  p2.drawRectangle({ x: 0, y: H - 6, width: W, height: 6, color: accent });
  p2.drawText('SECTION 01', { x: 48, y: H - 54, size: 8.5, font: bold, color: accent });
  p2.drawText('Scope of Work & Fee Schedule', { x: 48, y: H - 78, size: 22, font: bold, color: ink });
  p2.drawLine({ start: { x: 48, y: H - 94 }, end: { x: W - 48, y: H - 94 }, thickness: 1, color: rule });

  const bodyLines = [
    'This Statement of Work defines the deliverables, milestone timelines, and fixed fee schedule',
    'between Northwind Creative Labs ("Client") and Folio Studio Partnership ("Provider").',
    'All digital deliverables will be reviewed during weekly checkpoint calls and signed off in PDF.',
  ];
  bodyLines.forEach((line, i) => {
    p2.drawText(line, { x: 48, y: H - 126 - i * 17, size: 10.5, font: serif, color: ink });
  });

  // Table
  const topY = H - 208;
  p2.drawRectangle({ x: 48, y: topY - 26, width: W - 96, height: 26, color: rgb(0.14, 0.13, 0.12) });
  p2.drawText('DELIVERABLE', { x: 60, y: topY - 17, size: 8.5, font: bold, color: rgb(1, 1, 1) });
  p2.drawText('TIMELINE', { x: 340, y: topY - 17, size: 8.5, font: bold, color: rgb(1, 1, 1) });
  p2.drawText('FEE (USD)', { x: 468, y: topY - 17, size: 8.5, font: bold, color: rgb(1, 1, 1) });

  const items = [
    ['Phase 1 — Discovery & Architecture Brief', 'Week 1 – 2', '$3,200.00'],
    ['Phase 2 — Interactive UI Design System', 'Week 3 – 4', '$5,400.00'],
    ['Phase 3 — PDF Engine & OCR Integration', 'Week 5 – 7', '$8,600.00'],
    ['Phase 4 — QA Verification & Launch Support', 'Week 8', '$2,800.00'],
  ];
  items.forEach(([title, time, fee], idx) => {
    const ry = topY - 58 - idx * 38;
    if (idx % 2 === 1) {
      p2.drawRectangle({ x: 48, y: ry - 12, width: W - 96, height: 38, color: rgb(0.97, 0.96, 0.95) });
    }
    p2.drawText(title, { x: 60, y: ry, size: 10.2, font: sans, color: ink });
    p2.drawText(time, { x: 340, y: ry, size: 9.8, font: sans, color: muted });
    p2.drawText(fee, { x: 468, y: ry, size: 10.2, font: bold, color: ink });
    p2.drawLine({ start: { x: 48, y: ry - 12 }, end: { x: W - 48, y: ry - 12 }, thickness: 0.6, color: rule });
  });

  const totY = topY - 232;
  p2.drawRectangle({ x: 320, y: totY - 14, width: W - 368, height: 38, color: rgb(0.99, 0.94, 0.92), borderColor: accent, borderWidth: 1 });
  p2.drawText('TOTAL PROJECT FEE', { x: 334, y: totY + 2, size: 9, font: bold, color: accent });
  p2.drawText('$20,000.00', { x: 460, y: totY, size: 12.5, font: bold, color: ink });

  p2.drawText('SECTION 02 — PAYMENT & CONFIDENTIALITY', { x: 48, y: 295, size: 9.5, font: bold, color: accent });
  const terms = [
    '• Invoices are issued upon completion of each phase and are payable Net 15 days.',
    '• Both parties agree to keep proprietary designs, datasets, and source files confidential.',
    '• Any out-of-scope additions will be estimated separately and approved via written addendum.',
    '• Try using the Whiteout or Redact tool to mask sensitive figures before exporting.',
  ];
  terms.forEach((t, i) => {
    p2.drawText(t, { x: 48, y: 268 - i * 20, size: 9.8, font: sans, color: ink });
  });

  p2.drawText('Reference: AGR-2027-0142', { x: 48, y: 42, size: 8.5, font: sans, color: muted });
  p2.drawText('Page 2 of 3', { x: W - 98, y: 42, size: 8.5, font: mono, color: muted });

  // Page 3 — Signature & Approval Block
  const p3 = doc.addPage([W, H]);
  p3.drawRectangle({ x: 0, y: H - 6, width: W, height: 6, color: accent });
  p3.drawText('EXECUTION PAGE', { x: 48, y: H - 54, size: 8.5, font: bold, color: accent });
  p3.drawText('Authorization & Signatures', { x: 48, y: H - 78, size: 22, font: bold, color: ink });
  p3.drawLine({ start: { x: 48, y: H - 94 }, end: { x: W - 48, y: H - 94 }, thickness: 1, color: rule });

  p3.drawText(
    'By signing below, the authorized representatives accept the scope, timeline, and fee schedule',
    { x: 48, y: H - 132, size: 10.5, font: serif, color: ink }
  );
  p3.drawText('described in Agreement AGR-2027-0142. Use the Sign button in the top toolbar to place your signature.', {
    x: 48,
    y: H - 149,
    size: 10.5,
    font: serif,
    color: ink,
  });

  // Two signature boxes
  const boxY = H - 365;
  const drawSigBox = (bx: number, heading: string, role: string) => {
    p3.drawRectangle({
      x: bx,
      y: boxY,
      width: 234,
      height: 165,
      color: rgb(0.99, 0.99, 0.985),
      borderColor: rule,
      borderWidth: 1,
    });
    p3.drawText(heading, { x: bx + 16, y: boxY + 138, size: 8.5, font: bold, color: accent });
    p3.drawText(role, { x: bx + 16, y: boxY + 122, size: 10, font: bold, color: ink });
    p3.drawLine({ start: { x: bx + 16, y: boxY + 58 }, end: { x: bx + 218, y: boxY + 58 }, thickness: 0.9, color: rgb(0.65, 0.63, 0.6) });
    p3.drawText('SIGNATURE', { x: bx + 16, y: boxY + 45, size: 7.5, font: bold, color: muted });
    p3.drawLine({ start: { x: bx + 16, y: boxY + 22 }, end: { x: bx + 218, y: boxY + 22 }, thickness: 0.6, color: rule });
    p3.drawText('DATE / PRINTED NAME', { x: bx + 16, y: boxY + 10, size: 7.5, font: sans, color: muted });
  };

  drawSigBox(48, 'CLIENT ACCEPTANCE', 'Northwind Creative Labs');
  drawSigBox(313, 'PROVIDER ACCEPTANCE', 'Folio Studio Partnership');

  // Optional form notes block
  p3.drawText('ADDITIONAL NOTES & STAMPS', { x: 48, y: 340, size: 9, font: bold, color: muted });
  p3.drawRectangle({ x: 48, y: 170, width: W - 96, height: 158, color: rgb(1, 1, 1), borderColor: rule, borderWidth: 1 });
  p3.drawText('Place an APPROVED stamp, sticky note, or fillable form field here.', {
    x: 64,
    y: 300,
    size: 9.5,
    font: sans,
    color: rgb(0.62, 0.6, 0.58),
  });

  p3.drawText('Reference: AGR-2027-0142', { x: 48, y: 42, size: 8.5, font: sans, color: muted });
  p3.drawText('Page 3 of 3', { x: W - 98, y: 42, size: 8.5, font: mono, color: muted });

  doc.setTitle('Product Launch Services Agreement (Sample)');
  doc.setAuthor('Folio PDF Studio');
  doc.setSubject('Sample Agreement for Testing Editing, Signing, OCR, and Splitting');

  return doc.save();
}
