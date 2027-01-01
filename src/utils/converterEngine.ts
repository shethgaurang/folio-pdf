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
 * Universal PDF -> Editable Microsoft Word (.docx) converter that works identically for
 * EVERY PDF format (Purchase Orders, Invoices, ARAs, Bank Statements, Resumes, Forms,
 * Contracts, Certificates, Multi-column Reports, Landscape/Portrait mixed docs):
 *
 * Layer 1 (exact background graphics, behind text):
 *   Renders every logo, rounded box, table border, cell shading, line, curve, stamp,
 *   signature, color & watermark at 2× crispness with horizontal text cleanly suppressed.
 * Layer 2 (real editable, selectable, searchable Word text):
 *   Places every text span as a transparent Word Positioned Frame (<w:framePr>) at its
 *   exact (x, y) PDF coordinate, font family, bold/italic weight, size & sampled ink color.
 */
export async function pdfPagesToRealDocxBlob(
  title: string,
  pages: PageModel[],
  sources: Map<string, Uint8Array>,
  ocrResults: Record<string, OcrPageResult>
): Promise<Blob> {
  const {
    Document,
    FrameAnchorType,
    FrameWrap,
    HorizontalPositionRelativeFrom,
    ImageRun,
    LineRuleType,
    Packer,
    Paragraph,
    TextRun,
    TextWrappingType,
    VerticalPositionRelativeFrom,
  } = await import('docx');
  const { buildExportPdfBytes, mapPdfFontStyle, sampleCanvasTextColors } = await import('./pdfEngine');
  const { dataUrlToBytes, getDisplayDimensions } = await import('./helpers');
  const pdfjs = await import('pdfjs-dist');

  // Bake all editor edits (Edit Text, added text, signatures, annotations, rotations, crops)
  const bakedBytes = await buildExportPdfBytes(pages, sources, ocrResults, {
    filename: `${title}.pdf`,
    flattenForms: true,
    includeOcrLayer: false,
    includeNotesAsStamps: false,
    pageRange: '',
    watermarkEnabled: false,
    watermarkText: '',
    watermarkColor: '#2563eb',
    watermarkOpacity: 0.2,
    watermarkSize: 48,
    headerFooterEnabled: false,
    headerText: '',
    footerText: '',
    showPageNumbers: false,
    pageNumberPos: 'bottom-right',
    metadata: { title, author: '', subject: '', keywords: '' },
  });

  const copy = new Uint8Array(bakedBytes.length);
  copy.set(bakedBytes);
  const task = pdfjs.getDocument({ data: copy });
  const renderDoc = await task.promise;

  const wordFontFor = (fam: string) =>
    fam === 'TimesRoman' ? 'Times New Roman' : fam === 'Courier' ? 'Courier New' : 'Arial';

  const hex6NoHash = (hex: string, fallback = '111827') => {
    const c = (hex || '').replace('#', '').trim();
    return /^[0-9a-f]{6}$/i.test(c) ? c.toUpperCase() : fallback;
  };

  /**
   * Compare exact matching pixels between fullCanvas (1×, with text) and bgCanvas (bgScale, text suppressed).
   * 1) Returns `removed: true` only when fillText/strokeText suppression actually stripped the glyphs
   *    (prevents double/ghost text on Type3, outlined vector paths, or invisible OCR layers over scans).
   * 2) Returns the exact `inkColor` (pixel with max RGB diff) — works on white, tinted, dark, or gradient backgrounds!
   */
  const inspectTextSpanDiff = (
    fullCtx: CanvasRenderingContext2D,
    bgCtx: CanvasRenderingContext2D,
    fullW: number,
    fullH: number,
    bgW: number,
    bgH: number,
    nx: number,
    ny: number,
    nw: number,
    nh: number
  ): { removed: boolean; inkColor: string | null } => {
    try {
      const fx0 = Math.max(0, Math.floor(nx * fullW));
      const fy0 = Math.max(0, Math.floor(ny * fullH));
      const frw = Math.max(2, Math.min(fullW - fx0, Math.ceil(nw * fullW)));
      const frh = Math.max(2, Math.min(fullH - fy0, Math.ceil(nh * fullH)));
      const fullData = fullCtx.getImageData(fx0, fy0, frw, frh).data;

      const bx0 = Math.max(0, Math.floor(nx * bgW));
      const by0 = Math.max(0, Math.floor(ny * bgH));
      const brw = Math.max(2, Math.min(bgW - bx0, Math.ceil(nw * bgW)));
      const brh = Math.max(2, Math.min(bgH - by0, Math.ceil(nh * bgH)));
      const bgData = bgCtx.getImageData(bx0, by0, brw, brh).data;

      const stepX = Math.max(1, Math.floor(frw / 24));
      const stepY = Math.max(1, Math.floor(frh / 10));
      let changed = 0;
      let maxDiff = 0;
      let bestR = 17;
      let bestG = 24;
      let bestB = 39;

      for (let py = 0; py < frh; py += stepY) {
        const bpy = Math.min(brh - 1, Math.floor((py / Math.max(1, frh)) * brh));
        for (let px = 0; px < frw; px += stepX) {
          const bpx = Math.min(brw - 1, Math.floor((px / Math.max(1, frw)) * brw));
          const fp = (py * frw + px) * 4;
          const bp = (bpy * brw + bpx) * 4;
          const diff =
            Math.abs(fullData[fp] - bgData[bp]) +
            Math.abs(fullData[fp + 1] - bgData[bp + 1]) +
            Math.abs(fullData[fp + 2] - bgData[bp + 2]);
          if (diff > 32) changed += 1;
          if (diff > maxDiff) {
            maxDiff = diff;
            bestR = fullData[fp];
            bestG = fullData[fp + 1];
            bestB = fullData[fp + 2];
          }
        }
      }
      const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
      return {
        removed: changed >= 2,
        inkColor: maxDiff > 40 ? `#${toHex(bestR)}${toHex(bestG)}${toHex(bestB)}` : null,
      };
    } catch {
      return { removed: true, inkColor: null };
    }
  };

  interface PositionedSpan {
    text: string;
    x: number; // points from left
    y: number; // points from top
    w: number; // points
    h: number; // points
    baselineY: number; // points from top
    fontSize: number; // points
    family: string;
    bold: boolean;
    italic: boolean;
    color: string; // '#rrggbb'
  }

  const sections = [];
  try {
    for (let i = 0; i < renderDoc.numPages; i += 1) {
      const pg = await renderDoc.getPage(i + 1);
      const vp1 = pg.getViewport({ scale: 1.0 });
      const disp = pages[i] ? getDisplayDimensions(pages[i]) : { width: vp1.width, height: vp1.height };
      const dispW = Math.max(1, vp1.width || disp.width);
      const dispH = Math.max(1, vp1.height || disp.height);
      const pageWidthTwips = Math.round(dispW * 20);
      const pageHeightTwips = Math.round(dispH * 20);
      const pagePxW = Math.round((dispW * 96) / 72);
      const pagePxH = Math.round((dispH * 96) / 72);

      // 1. Render 1× FULL canvas first (capped to 4MP for huge posters/CAD sheets) so all
      //    pdfPage.commonObjs font flags (.bold/.black/.italic) are loaded in memory.
      const fullScale = Math.min(1.0, Math.sqrt(4_000_000 / Math.max(1, dispW * dispH)));
      const vpFull = pg.getViewport({ scale: fullScale });
      const fullCanvas = document.createElement('canvas');
      fullCanvas.width = Math.max(1, Math.round(vpFull.width));
      fullCanvas.height = Math.max(1, Math.round(vpFull.height));
      const fullCtx = fullCanvas.getContext('2d');
      if (fullCtx) {
        fullCtx.fillStyle = '#ffffff';
        fullCtx.fillRect(0, 0, fullCanvas.width, fullCanvas.height);
        await pg.render({ canvas: fullCanvas, canvasContext: fullCtx, viewport: vpFull }).promise;
      }

      // 2. Extract positioned horizontal text spans at exact PDF coordinates
      const content = await pg.getTextContent();
      interface RawAtom {
        str: string;
        x: number;
        y: number;
        w: number;
        h: number;
        baselineY: number;
        fontSize: number;
        family: string;
        bold: boolean;
        italic: boolean;
      }
      const atoms: RawAtom[] = [];
      for (const item of content.items) {
        if (!('str' in item) || !item.str || !item.str.trim()) continue;
        const tx = pdfjs.Util.transform(vp1.transform, item.transform as number[]);
        // Skip rotated/vertical text (stays razor-sharp inside the background graphics layer)
        if (Math.abs(tx[1]) > Math.abs(tx[0]) * 0.35) continue;
        const fontSize = Math.max(4.5, Math.hypot(tx[2], tx[3]) || item.height || 10);
        const w = Math.max(1.5, item.width || fontSize * 0.5 * item.str.length);
        const h = Math.max(fontSize * 1.05, item.height || fontSize);
        const baselineY = tx[5];
        const x = tx[4];
        const y = baselineY - fontSize * 0.88;
        let realFontName = '';
        let objBold = false;
        let objItalic = false;
        try {
          const obj = pg.commonObjs.has(item.fontName)
            ? (pg.commonObjs.get(item.fontName) as
                | { name?: string; loadedName?: string; bold?: boolean; italic?: boolean; black?: boolean }
                | undefined)
            : undefined;
          if (obj) {
            realFontName = `${obj.name || ''} ${obj.loadedName || ''}`;
            objBold = Boolean(obj.bold || obj.black);
            objItalic = Boolean(obj.italic);
          }
        } catch {
          // Ignore
        }
        const st = mapPdfFontStyle(`${realFontName} ${item.fontName || ''}`);
        atoms.push({
          str: item.str,
          x,
          y,
          w,
          h,
          baselineY,
          fontSize,
          family: st.family,
          bold: objBold || st.bold,
          italic: objItalic || st.italic,
        });
      }

      atoms.sort((a, b) => {
        const dy = a.baselineY - b.baselineY;
        if (Math.abs(dy) > Math.min(a.fontSize, b.fontSize) * 0.38) return dy;
        return a.x - b.x;
      });

      // Group ONLY true adjacent word/phrase fragments sharing exact baseline & style
      // (NEVER glue across column gaps, colon separators, or adjacent numeric cells!)
      const grouped: RawAtom[][] = [];
      for (const a of atoms) {
        const cur = grouped[grouped.length - 1];
        if (!cur) {
          grouped.push([a]);
          continue;
        }
        const last = cur[cur.length - 1];
        const sameLine = Math.abs(a.baselineY - last.baselineY) <= Math.min(a.fontSize, last.fontSize) * 0.35;
        const gap = a.x - (last.x + last.w);
        const sameStyle =
          Math.abs(a.fontSize - last.fontSize) <= 1.0 &&
          a.bold === last.bold &&
          a.italic === last.italic &&
          a.family === last.family;
        const twoNumbers =
          /^[\d,.\-()₹$€£¥%]+$/.test(last.str.trim()) &&
          /^[\d,.\-()₹$€£¥%]+$/.test(a.str.trim()) &&
          gap >= a.fontSize * 0.25;
        const touchesColonSep =
          (a.str.trim() === ':' || a.str.trim() === ':-' || last.str.trim() === ':' || last.str.trim() === ':-') &&
          gap >= a.fontSize * 0.25;

        if (
          sameLine &&
          sameStyle &&
          !twoNumbers &&
          !touchesColonSep &&
          gap >= -a.fontSize * 0.4 &&
          gap <= a.fontSize * 0.42
        ) {
          cur.push(a);
        } else {
          grouped.push([a]);
        }
      }

      const rawSpans: PositionedSpan[] = grouped.map((grp) => {
        let text = '';
        for (let k = 0; k < grp.length; k += 1) {
          const it = grp[k];
          if (k > 0) {
            const prev = grp[k - 1];
            const gap = it.x - (prev.x + prev.w);
            if (gap > it.fontSize * 0.14 && !text.endsWith(' ') && !it.str.startsWith(' ')) {
              text += ' ';
            }
          }
          text += it.str;
        }
        const minX = Math.min(...grp.map((g) => g.x));
        const maxX = Math.max(...grp.map((g) => g.x + g.w));
        const minY = Math.min(...grp.map((g) => g.y));
        const maxY = Math.max(...grp.map((g) => g.y + g.h));
        let color = '#111827';
        if (fullCtx) {
          const sampled = sampleCanvasTextColors(
            fullCanvas,
            minX / dispW,
            minY / dispH,
            (maxX - minX) / dispW,
            (maxY - minY) / dispH
          );
          if (sampled.fgColor && /^#[0-9a-f]{6}$/i.test(sampled.fgColor)) {
            color = sampled.fgColor.toLowerCase();
          }
        }
        return {
          text: text.trim(),
          x: Math.max(0, minX),
          y: Math.max(0, minY),
          w: Math.max(4, maxX - minX),
          h: Math.max(4, maxY - minY),
          baselineY: grp[0].baselineY,
          fontSize: Math.round((grp.reduce((s, g) => s + g.fontSize, 0) / grp.length) * 10) / 10,
          family: grp[0].family,
          bold: grp[0].bold,
          italic: grp[0].italic,
          color,
        };
      });

      // 3. Render crisp background graphics layer (2× for standard pages, safely capped to 12MP for giant CAD/posters).
      //    Suppress horizontal text when editable spans exist; keep rotated/vertical stamps intact!
      const bgScale = Math.min(2.0, Math.sqrt(12_000_000 / Math.max(1, dispW * dispH)));
      const vpBg = pg.getViewport({ scale: bgScale });
      const bgCanvas = document.createElement('canvas');
      bgCanvas.width = Math.max(1, Math.round(vpBg.width));
      bgCanvas.height = Math.max(1, Math.round(vpBg.height));
      const bgCtx = bgCanvas.getContext('2d');
      if (bgCtx) {
        bgCtx.fillStyle = '#ffffff';
        bgCtx.fillRect(0, 0, bgCanvas.width, bgCanvas.height);
        if (rawSpans.length > 0) {
          const origFillText = bgCtx.fillText.bind(bgCtx);
          const origStrokeText = bgCtx.strokeText.bind(bgCtx);
          // Check only m.b (true rotation); ignore m.c so faux-italic horizontal text is cleanly suppressed
          const isRotatedCtx = () => {
            try {
              const m = bgCtx.getTransform();
              return Math.abs(m.b) > Math.abs(m.a) * 0.35;
            } catch {
              return false;
            }
          };
          bgCtx.fillText = (text: string, x: number, y: number, maxWidth?: number) => {
            if (isRotatedCtx()) {
              if (maxWidth !== undefined) origFillText(text, x, y, maxWidth);
              else origFillText(text, x, y);
            }
          };
          bgCtx.strokeText = (text: string, x: number, y: number, maxWidth?: number) => {
            if (isRotatedCtx()) {
              if (maxWidth !== undefined) origStrokeText(text, x, y, maxWidth);
              else origStrokeText(text, x, y);
            }
          };
          try {
            await pg.render({ canvas: bgCanvas, canvasContext: bgCtx, viewport: vpBg }).promise;
          } finally {
            bgCtx.fillText = origFillText;
            bgCtx.strokeText = origStrokeText;
          }
        } else {
          await pg.render({ canvas: bgCanvas, canvasContext: bgCtx, viewport: vpBg }).promise;
        }
      }

      const bgPngBytes = dataUrlToBytes(bgCanvas.toDataURL('image/png'));

      // Skip any rare span whose glyphs were NOT suppressed (Type3, outlined vector paths, or invisible OCR text)
      // AND refine inkColor directly from the exact pixel diff (handles white-on-dark & colored banners accurately!)
      const editableSpans: PositionedSpan[] = [];
      for (const sp of rawSpans) {
        if (fullCtx && bgCtx) {
          const diff = inspectTextSpanDiff(
            fullCtx,
            bgCtx,
            fullCanvas.width,
            fullCanvas.height,
            bgCanvas.width,
            bgCanvas.height,
            sp.x / dispW,
            sp.y / dispH,
            sp.w / dispW,
            sp.h / dispH
          );
          if (!diff.removed) continue;
          if (diff.inkColor) sp.color = diff.inkColor;
        }
        editableSpans.push(sp);
      }

      // Immediately release backing canvas memory so 50–100+ page PDFs never crash the browser tab
      fullCanvas.width = 0;
      fullCanvas.height = 0;
      bgCanvas.width = 0;
      bgCanvas.height = 0;

      // Keep top-to-bottom, left-to-right reading order and compute non-overlapping frame widths
      editableSpans.sort((a, b) =>
        Math.abs(a.baselineY - b.baselineY) > Math.min(a.fontSize, b.fontSize) * 0.35
          ? a.baselineY - b.baselineY
          : a.x - b.x
      );

      const children: InstanceType<typeof Paragraph>[] = [
        new Paragraph({
          spacing: { before: 0, after: 0, line: 20, lineRule: LineRuleType.EXACT },
          children: [
            new ImageRun({
              type: 'png',
              data: bgPngBytes,
              transformation: { width: pagePxW, height: pagePxH },
              floating: {
                horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, offset: 0 },
                verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, offset: 0 },
                wrap: { type: TextWrappingType.NONE },
                behindDocument: true,
                allowOverlap: true,
              },
            }),
          ],
        }),
      ];

      for (let s = 0; s < editableSpans.length; s += 1) {
        const sp = editableSpans[s];
        const lineTwips = Math.max(100, Math.round(sp.fontSize * 20 * 1.02));
        const xTwips = Math.max(0, Math.min(pageWidthTwips - 120, Math.round(sp.x * 20)));
        const yTwips = Math.max(
          0,
          Math.min(pageHeightTwips - Math.max(140, lineTwips + 20), Math.round((sp.baselineY - sp.fontSize * 0.88) * 20))
        );

        // Compute generous yet strictly non-overlapping frame width so lines never wrap OR collide
        let nextOnLine: PositionedSpan | null = null;
        for (let k = s + 1; k < editableSpans.length; k += 1) {
          const cand = editableSpans[k];
          if (Math.abs(cand.baselineY - sp.baselineY) <= Math.min(cand.fontSize, sp.fontSize) * 0.35 && cand.x > sp.x) {
            nextOnLine = cand;
            break;
          }
          if (cand.baselineY - sp.baselineY > sp.fontSize) break;
        }
        const naturalTwips = Math.round(sp.w * 20);
        const widthTwips = nextOnLine
          ? Math.max(
              80,
              Math.min(
                Math.round((nextOnLine.x - sp.x) * 20) - 16,
                Math.round(naturalTwips * 1.25) + 180
              )
            )
          : Math.min(pageWidthTwips - xTwips - 40, Math.round(naturalTwips * 1.22) + 280);

        children.push(
          new Paragraph({
            frame: {
              position: { x: xTwips, y: yTwips },
              width: Math.max(80, widthTwips),
              height: lineTwips,
              anchor: { horizontal: FrameAnchorType.PAGE, vertical: FrameAnchorType.PAGE },
              wrap: FrameWrap.NONE,
              rule: 'atLeast',
              space: { horizontal: 0, vertical: 0 },
              type: 'absolute',
            },
            spacing: {
              before: 0,
              after: 0,
              line: lineTwips,
              lineRule: LineRuleType.AT_LEAST,
            },
            children: [
              new TextRun({
                text: sp.text,
                bold: sp.bold,
                italics: sp.italic,
                font: wordFontFor(sp.family),
                size: Math.max(10, Math.min(200, Math.round(sp.fontSize * 2))),
                color: hex6NoHash(sp.color),
              }),
            ],
          })
        );
      }

      sections.push({
        properties: {
          page: {
            size: { width: pageWidthTwips, height: pageHeightTwips },
            margin: { top: 0, right: 0, bottom: 0, left: 0 },
          },
        },
        children,
      });
    }
  } finally {
    await renderDoc.cleanup().catch(() => undefined);
    await task.destroy().catch(() => undefined);
  }

  const doc = new Document({
    title,
    creator: 'Ultimate PDF Studio',
    styles: {
      default: {
        document: {
          run: {
            font: 'Arial',
            size: 18,
          },
        },
      },
    },
    sections:
      sections.length > 0
        ? sections
        : [
            {
              properties: { page: { margin: { top: 0, right: 0, bottom: 0, left: 0 } } },
              children: [new Paragraph({ children: [new TextRun('')] })],
            },
          ],
  });

  return Packer.toBlob(doc);
}

/**
 * Generate a PIXEL-EXACT visual layout Microsoft Word (.docx) replica preserving
 * 100% of vector logos, colored banners, borders, tables, stamps, and signatures.
 */
export async function pdfPagesToExactLayoutDocxBlob(
  title: string,
  pages: PageModel[],
  sources: Map<string, Uint8Array>,
  ocrResults: Record<string, OcrPageResult>
): Promise<Blob> {
  const { Document, ImageRun, Packer, Paragraph } = await import('docx');
  const { buildExportPdfBytes } = await import('./pdfEngine');
  const { dataUrlToBytes, getDisplayDimensions } = await import('./helpers');
  const pdfjs = await import('pdfjs-dist');

  // First burn any Editor annotations/signatures/text edits onto PDF bytes
  const bakedBytes = await buildExportPdfBytes(pages, sources, ocrResults, {
    filename: `${title}.pdf`,
    flattenForms: true,
    includeOcrLayer: false,
    includeNotesAsStamps: false,
    pageRange: '',
    watermarkEnabled: false,
    watermarkText: '',
    watermarkColor: '#2563eb',
    watermarkOpacity: 0.2,
    watermarkSize: 48,
    headerFooterEnabled: false,
    headerText: '',
    footerText: '',
    showPageNumbers: false,
    pageNumberPos: 'bottom-right',
    metadata: { title, author: '', subject: '', keywords: '' },
  });

  const copy = new Uint8Array(bakedBytes.length);
  copy.set(bakedBytes);
  const task = pdfjs.getDocument({ data: copy });
  const renderDoc = await task.promise;

  const sections = [];
  try {
    for (let i = 0; i < renderDoc.numPages; i += 1) {
      const pg = await renderDoc.getPage(i + 1);
      const disp = pages[i] ? getDisplayDimensions(pages[i]) : pg.getViewport({ scale: 1 });
      const vp = pg.getViewport({ scale: 2.5 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(vp.width);
      canvas.height = Math.round(vp.height);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await pg.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
      }
      const pngBytes = dataUrlToBytes(canvas.toDataURL('image/png'));
      const widthPx = Math.round((disp.width / 72) * 96);
      const heightPx = Math.round((disp.height / 72) * 96);

      sections.push({
        properties: {
          page: {
            size: {
              width: Math.round(disp.width * 20),
              height: Math.round(disp.height * 20),
            },
            margin: { top: 0, right: 0, bottom: 0, left: 0 },
          },
        },
        children: [
          new Paragraph({
            spacing: { before: 0, after: 0 },
            children: [
              new ImageRun({
                type: 'png',
                data: pngBytes,
                transformation: { width: widthPx, height: heightPx },
              }),
            ],
          }),
        ],
      });
    }
  } finally {
    await renderDoc.cleanup().catch(() => undefined);
    await task.destroy().catch(() => undefined);
  }

  const doc = new Document({
    title,
    creator: 'Ultimate PDF Studio',
    sections,
  });

  return Packer.toBlob(doc);
}
