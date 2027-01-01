import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { OcrPageResult, PageModel } from '../types/pdf';
import { extractNativeTextFromPage } from './pdfEngine';

function cleanAscii(text: string): string {
  return text
    .replace(/\r/g, '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '*')
    .replace(/\t/g, '    ')
    .replace(/[^\x09\x0A\x20-\x7E\xA0-\xFF]/g, ' ');
}

export function sanitizeHtmlToText(html: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  doc.querySelectorAll('script, style, noscript, iframe, object, embed').forEach((el) => el.remove());
  return (doc.body.innerText || doc.body.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function textToPdfBytes(text: string, title = 'Converted Document'): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28;
  const H = 841.89;
  const margin = 48;
  const maxW = W - margin * 2;
  const fontSize = 10.5;
  const lineH = 15.5;

  const paragraphs = cleanAscii(text).split('\n');
  const wrapped: string[] = [];

  for (const p of paragraphs) {
    if (!p.trim()) {
      wrapped.push('');
      continue;
    }
    const words = p.split(/\s+/);
    let line = '';
    for (const w of words) {
      const cand = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(cand, fontSize) <= maxW || !line) {
        line = cand;
      } else {
        wrapped.push(line);
        line = w;
      }
    }
    if (line) wrapped.push(line);
  }

  let page = doc.addPage([W, H]);
  let y = H - 72;
  page.drawRectangle({ x: 0, y: H - 6, width: W, height: 6, color: rgb(0.788, 0.29, 0.16) });
  page.drawText(cleanAscii(title).slice(0, 72), { x: margin, y: H - 42, size: 14, font: bold, color: rgb(0.11, 0.11, 0.1) });
  page.drawLine({ start: { x: margin, y: H - 52 }, end: { x: W - margin, y: H - 52 }, thickness: 0.7, color: rgb(0.85, 0.84, 0.81) });

  for (const line of wrapped) {
    if (y < 52) {
      page = doc.addPage([W, H]);
      y = H - 52;
    }
    if (line) {
      page.drawText(line, { x: margin, y, size: fontSize, font, color: rgb(0.14, 0.13, 0.12) });
    }
    y -= lineH;
  }

  doc.setTitle(title);
  doc.setProducer('Ultimate PDF Studio');
  return doc.save();
}

export async function htmlToPdfBytes(html: string, title = 'HTML Document'): Promise<Uint8Array> {
  const text = sanitizeHtmlToText(html);
  return textToPdfBytes(text || '(Empty HTML document)', title);
}

export async function docxToPdfBytes(file: File): Promise<{ bytes: Uint8Array; previewText: string }> {
  const buf = await file.arrayBuffer();
  const result = await mammoth.extractRawText({ arrayBuffer: buf });
  const text = result.value || '';
  const bytes = await textToPdfBytes(text || '(No extractable text found in DOCX)', file.name.replace(/\.docx$/i, ''));
  return { bytes, previewText: text };
}

export async function rowsToPdfBytes(rows: string[][], title = 'Spreadsheet Export'): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const W = 841.89;
  const H = 595.28;
  const margin = 36;
  const colCount = Math.max(1, Math.min(12, Math.max(...rows.map((r) => r.length), 1)));
  const usableW = W - margin * 2;
  const colW = usableW / colCount;
  const rowH = 20;

  let page = doc.addPage([W, H]);
  let y = H - 62;

  const drawHeader = (pg: typeof page) => {
    pg.drawRectangle({ x: 0, y: H - 5, width: W, height: 5, color: rgb(0.788, 0.29, 0.16) });
    pg.drawText(cleanAscii(title).slice(0, 80), { x: margin, y: H - 30, size: 12, font: bold, color: rgb(0.11, 0.11, 0.1) });
  };
  drawHeader(page);

  for (let r = 0; r < rows.length; r += 1) {
    if (y < 40) {
      page = doc.addPage([W, H]);
      drawHeader(page);
      y = H - 62;
    }
    const isHeader = r === 0;
    if (isHeader) {
      page.drawRectangle({ x: margin, y: y - 5, width: usableW, height: rowH, color: rgb(0.15, 0.14, 0.13) });
    } else if (r % 2 === 0) {
      page.drawRectangle({ x: margin, y: y - 5, width: usableW, height: rowH, color: rgb(0.96, 0.95, 0.93) });
    }

    const row = rows[r];
    for (let c = 0; c < colCount; c += 1) {
      const cell = cleanAscii(String(row[c] ?? '')).slice(0, Math.max(6, Math.floor(colW / 4.8)));
      page.drawText(cell, {
        x: margin + c * colW + 4,
        y: y + 2,
        size: isHeader ? 8.2 : 7.8,
        font: isHeader ? bold : font,
        color: isHeader ? rgb(1, 1, 1) : rgb(0.14, 0.13, 0.12),
      });
    }
    page.drawLine({
      start: { x: margin, y: y - 5 },
      end: { x: margin + usableW, y: y - 5 },
      thickness: 0.4,
      color: rgb(0.84, 0.83, 0.8),
    });
    y -= rowH;
  }

  doc.setTitle(title);
  doc.setProducer('Ultimate PDF Studio');
  return doc.save();
}

export async function spreadsheetToPdfBytes(file: File): Promise<{ bytes: Uint8Array; rowCount: number; sheetName: string }> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const sheetName = wb.SheetNames[0] || 'Sheet1';
  const sheet = wb.Sheets[sheetName];
  const rows = (XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' }) as unknown[][]).map((r) =>
    r.map((v) => String(v ?? ''))
  );
  const bytes = await rowsToPdfBytes(rows.length > 0 ? rows : [['(Empty sheet)']], `${file.name} — ${sheetName}`);
  return { bytes, rowCount: rows.length, sheetName };
}

export async function extractAllPagesText(
  pages: PageModel[],
  sources: Map<string, Uint8Array>,
  ocrResults: Record<string, OcrPageResult>
): Promise<{ pageNum: number; text: string }[]> {
  const out: { pageNum: number; text: string }[] = [];
  for (let i = 0; i < pages.length; i += 1) {
    const p = pages[i];
    const ocr = ocrResults[p.id]?.text?.trim();
    const txt = ocr || (await extractNativeTextFromPage(p, sources));
    out.push({ pageNum: i + 1, text: txt });
  }
  return out;
}

export function pagesTextToHtml(title: string, pages: { pageNum: number; text: string }[]): string {
  const sections = pages
    .map(
      (p) =>
        `<section style="margin-bottom:28px;padding-bottom:18px;border-bottom:1px solid #ddd;">\n` +
        `<h2 style="font-size:13px;color:#c94a29;text-transform:uppercase;letter-spacing:0.06em;">Page ${p.pageNum}</h2>\n` +
        `<pre style="white-space:pre-wrap;font-family:system-ui,sans-serif;font-size:14px;line-height:1.6;">${escapeHtml(p.text || '(No text extracted)')}</pre>\n` +
        `</section>`
    )
    .join('\n');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head><body style="max-width:820px;margin:40px auto;padding:0 24px;color:#1a1917;"><h1>${escapeHtml(title)}</h1>${sections}</body></html>`;
}

export function pagesTextToCsv(pages: { pageNum: number; text: string }[]): string {
  const rows: string[][] = [['Page', 'Col1', 'Col2', 'Col3', 'Col4']];
  for (const p of pages) {
    const lines = (p.text || '').split('\n').map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      const cols = line.split(/\t+|\s{2,}/).map((c) => c.trim()).filter(Boolean);
      rows.push([String(p.pageNum), cols[0] || '', cols[1] || '', cols[2] || '', cols.slice(3).join(' ')]);
    }
  }
  return rows.map((r) => r.map((v) => `"${v.replace(/"/g, '""')}"`).join(',')).join('\n');
}

export function pagesTextToXlsxBlob(pages: { pageNum: number; text: string }[]): Blob {
  const rows: (string | number)[][] = [['Page', 'Column 1', 'Column 2', 'Column 3', 'Column 4']];
  for (const p of pages) {
    const lines = (p.text || '').split('\n').map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      const cols = line.split(/\t+|\s{2,}/).map((c) => c.trim()).filter(Boolean);
      rows.push([p.pageNum, cols[0] || '', cols[1] || '', cols[2] || '', cols.slice(3).join(' ')]);
    }
  }
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Extracted');
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export function pagesTextToWordDocBlob(title: string, pages: { pageNum: number; text: string }[]): Blob {
  const html = pagesTextToHtml(title, pages);
  return new Blob(['\ufeff', html], { type: 'application/msword;charset=utf-8' });
}

/**
 * Generate a REAL native Microsoft Word (.docx) file from PDF pages with preserved
 * headings, bold/italic/font family/size, spacing, detected tables, and page breaks!
 */
export async function pdfPagesToRealDocxBlob(
  title: string,
  pages: PageModel[],
  sources: Map<string, Uint8Array>,
  ocrResults: Record<string, OcrPageResult>
): Promise<Blob> {
  const {
    AlignmentType,
    BorderStyle,
    Document,
    HeadingLevel,
    Packer,
    PageBreak,
    Paragraph,
    Table,
    TableCell,
    TableRow,
    TextRun,
    WidthType,
  } = await import('docx');
  const { extractEditableTextBlocks } = await import('./pdfEngine');

  const children: (InstanceType<typeof Paragraph> | InstanceType<typeof Table>)[] = [];

  for (let pIdx = 0; pIdx < pages.length; pIdx += 1) {
    const page = pages[pIdx];
    if (pIdx > 0) {
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }

    const blocks = await extractEditableTextBlocks(page, sources).catch(() => []);
    const ocrText = ocrResults[page.id]?.text?.trim();

    // If scanned PDF with OCR text (no embedded vector text), convert OCR lines cleanly
    if (blocks.length === 0) {
      const fallback = ocrText || '';
      const lines = fallback.split('\n');
      for (const line of lines) {
        const trimmed = line.trim();
        children.push(
          new Paragraph({
            spacing: { after: trimmed ? 80 : 120 },
            children: [
              new TextRun({
                text: trimmed,
                font: 'Calibri',
                size: 22,
              }),
            ],
          })
        );
      }
      continue;
    }

    // Compute median body font size on this page for smart heading detection
    const sizes = blocks.map((b) => b.fontSize).sort((a, b) => a - b);
    const medianSize = sizes[Math.floor(sizes.length / 2)] || 11;

    // Sort top-to-bottom, left-to-right
    const sorted = [...blocks].sort((a, b) => {
      if (Math.abs(a.y - b.y) > 0.012) return a.y - b.y;
      return a.x - b.x;
    });

    // Cluster blocks that share roughly the same vertical band into rows (detects tables & multi-col headers!)
    const rows: typeof sorted[] = [];
    for (const blk of sorted) {
      const lastRow = rows[rows.length - 1];
      if (lastRow && Math.abs(lastRow[0].y - blk.y) <= Math.max(0.011, (blk.fontSize / 792) * 0.65)) {
        lastRow.push(blk);
      } else {
        rows.push([blk]);
      }
    }

    // Render rows — consecutive multi-cell rows become real Word Tables!
    let r = 0;
    while (r < rows.length) {
      const row = rows[r].sort((a, b) => a.x - b.x);
      if (row.length >= 2) {
        // Collect consecutive multi-cell rows with matching-ish column count into a real Word Table
        const tableRows: typeof row[] = [];
        let maxCols = row.length;
        while (r < rows.length && rows[r].length >= 2) {
          const cur = rows[r].sort((a, b) => a.x - b.x);
          tableRows.push(cur);
          if (cur.length > maxCols) maxCols = cur.length;
          r += 1;
        }

        const borderColor = 'D1D5DB';
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: tableRows.map(
              (tr, trIdx) =>
                new TableRow({
                  children: Array.from({ length: maxCols }, (_, cIdx) => {
                    const cellBlk = tr[cIdx];
                    const wordFont =
                      cellBlk?.fontFamily === 'TimesRoman'
                        ? 'Times New Roman'
                        : cellBlk?.fontFamily === 'Courier'
                        ? 'Courier New'
                        : 'Calibri';
                    return new TableCell({
                      width: { size: Math.floor(100 / maxCols), type: WidthType.PERCENTAGE },
                      shading: trIdx === 0 && tableRows.length > 2 ? { fill: 'F3F4F6' } : undefined,
                      borders: {
                        top: { style: BorderStyle.SINGLE, size: 4, color: borderColor },
                        bottom: { style: BorderStyle.SINGLE, size: 4, color: borderColor },
                        left: { style: BorderStyle.SINGLE, size: 4, color: borderColor },
                        right: { style: BorderStyle.SINGLE, size: 4, color: borderColor },
                      },
                      children: [
                        new Paragraph({
                          spacing: { before: 40, after: 40 },
                          children: [
                            new TextRun({
                              text: cellBlk?.text || '',
                              bold: cellBlk?.bold || (trIdx === 0 && tableRows.length > 2),
                              italics: cellBlk?.italic,
                              font: wordFont,
                              size: Math.max(16, Math.min(44, Math.round((cellBlk?.fontSize || medianSize) * 2))),
                            }),
                          ],
                        }),
                      ],
                    });
                  }),
                })
            ),
          })
        );
        children.push(new Paragraph({ spacing: { after: 100 }, children: [] }));
        continue;
      }

      const blk = row[0];
      const nextRow = rows[r + 1];
      const gapAfterPt = nextRow ? Math.max(0, (nextRow[0].y - (blk.y + blk.h)) * 792) : 10;
      const isH1 = blk.fontSize >= medianSize * 1.75;
      const isH2 = !isH1 && blk.fontSize >= medianSize * 1.3;
      const isBullet = /^[•*\-–]\s+/.test(blk.text);
      const wordFont =
        blk.fontFamily === 'TimesRoman'
          ? 'Times New Roman'
          : blk.fontFamily === 'Courier'
          ? 'Courier New'
          : 'Calibri';
      const align =
        blk.x > 0.3 && blk.x + blk.w < 0.72
          ? AlignmentType.CENTER
          : blk.x > 0.58
          ? AlignmentType.RIGHT
          : AlignmentType.LEFT;

      children.push(
        new Paragraph({
          heading: isH1 ? HeadingLevel.HEADING_1 : isH2 ? HeadingLevel.HEADING_2 : undefined,
          bullet: isBullet ? { level: 0 } : undefined,
          alignment: align,
          spacing: {
            before: isH1 ? 180 : isH2 ? 140 : 0,
            after: Math.min(260, Math.max(40, Math.round(gapAfterPt * 14))),
          },
          children: [
            new TextRun({
              text: isBullet ? blk.text.replace(/^[•*\-–]\s+/, '') : blk.text,
              bold: blk.bold || isH1 || isH2,
              italics: blk.italic,
              font: wordFont,
              size: Math.max(16, Math.min(72, Math.round(blk.fontSize * 2))),
              color: blk.color && blk.color.startsWith('#') ? blk.color.slice(1) : '111827',
            }),
          ],
        })
      );
      r += 1;
    }
  }

  const doc = new Document({
    title,
    creator: 'Ultimate PDF Studio',
    sections: [
      {
        properties: {
          page: {
            margin: { top: 720, right: 720, bottom: 720, left: 720 },
          },
        },
        children: children.length > 0 ? children : [new Paragraph({ children: [new TextRun('')] })],
      },
    ],
  });

  return Packer.toBlob(doc);
}
