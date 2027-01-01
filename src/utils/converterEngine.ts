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
