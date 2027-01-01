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

function clusterCoords(vals: number[], tol = 0.008): number[] {
  if (vals.length === 0) return [];
  const sorted = [...vals].sort((a, b) => a - b);
  const clusters: number[][] = [[sorted[0]]];
  for (let i = 1; i < sorted.length; i += 1) {
    const last = clusters[clusters.length - 1];
    if (sorted[i] - last[last.length - 1] <= tol) last.push(sorted[i]);
    else clusters.push([sorted[i]]);
  }
  return clusters.map((c) => c.reduce((s, v) => s + v, 0) / c.length);
}

/**
 * Normalize fractional widths into integer DXA twips summing EXACTLY to totalDxa.
 */
function toDxaWidths(fracs: number[], totalDxa: number): number[] {
  const safe = fracs.map((f) => Math.max(0.01, f));
  const sum = safe.reduce((a, b) => a + b, 0);
  const raw = safe.map((f) => Math.max(120, Math.round((f / sum) * totalDxa)));
  const diff = totalDxa - raw.reduce((a, b) => a + b, 0);
  if (raw.length > 0 && diff !== 0) {
    const maxIdx = raw.reduce((best, val, idx) => (val > raw[best] ? idx : best), 0);
    raw[maxIdx] = Math.max(120, raw[maxIdx] + diff);
  }
  return raw;
}

/**
 * Generate a REAL native Microsoft Word (.docx) file from PDF pages with:
 * - Exact per-page size, orientation & margins (portrait/landscape mixed PDFs preserved!)
 * - Outer page border frame matching boxed forms & templates
 * - Deduplicated embedded PDF logos, photos & editor signatures (zero duplicate logos!)
 * - Exact FIXED-layout Word tables in DXA twips (real borders, columnSpan merges, cell shading & row heights!)
 * - Mixed bold/regular/italic runs & real sampled PDF ink colors inside every line & cell
 * - Borderless FIXED-layout rows for side-by-side letterhead logos & metadata pairs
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
    HeightRule,
    ImageRun,
    LineRuleType,
    Packer,
    PageBorderDisplay,
    PageBorderOffsetFrom,
    PageBorderZOrder,
    Paragraph,
    ShadingType,
    Table,
    TableCell,
    TableLayoutType,
    TableRow,
    TextRun,
    VerticalAlign,
    WidthType,
  } = await import('docx');
  const { extractPdfPageGridAndSpans, extractPdfPageImages } = await import('./pdfEngine');
  const { getDisplayDimensions } = await import('./helpers');

  const noneBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const noBorder = { top: noneBorder, bottom: noneBorder, left: noneBorder, right: noneBorder };
  const makeLineBorder = (color = '1F2937', thicknessPt = 0.75) => ({
    style: BorderStyle.SINGLE,
    size: Math.max(4, Math.min(24, Math.round(thicknessPt * 8))),
    color: color.replace('#', '').toUpperCase().slice(0, 6) || '1F2937',
  });

  type DocChild = InstanceType<typeof Paragraph> | InstanceType<typeof Table>;
  type SectionProps = {
    properties: {
      page: {
        size: { width: number; height: number };
        margin: { top: number; right: number; bottom: number; left: number };
        borders?: {
          pageBorders: {
            display: (typeof PageBorderDisplay)[keyof typeof PageBorderDisplay];
            offsetFrom: (typeof PageBorderOffsetFrom)[keyof typeof PageBorderOffsetFrom];
            zOrder: (typeof PageBorderZOrder)[keyof typeof PageBorderZOrder];
          };
          pageBorderTop: ReturnType<typeof makeLineBorder> & { space: number };
          pageBorderBottom: ReturnType<typeof makeLineBorder> & { space: number };
          pageBorderLeft: ReturnType<typeof makeLineBorder> & { space: number };
          pageBorderRight: ReturnType<typeof makeLineBorder> & { space: number };
        };
      };
    };
    children: DocChild[];
  };

  const wordFontFor = (fam: string) =>
    fam === 'TimesRoman' ? 'Times New Roman' : fam === 'Courier' ? 'Courier New' : 'Arial';

  const hex6NoHash = (hex: string, fallback = '111827') => {
    const c = (hex || '').replace('#', '').trim();
    return /^[0-9a-f]{6}$/i.test(c) ? c.toUpperCase() : fallback;
  };

  const sections: SectionProps[] = [];

  for (let pIdx = 0; pIdx < pages.length; pIdx += 1) {
    const page = pages[pIdx];
    const children: DocChild[] = [];
    const disp = getDisplayDimensions(page);
    const pageWidthTwips = Math.round(disp.width * 20);
    const pageHeightTwips = Math.round(disp.height * 20);

    const [grid, images] = await Promise.all([
      extractPdfPageGridAndSpans(page, sources).catch(() => ({
        hLines: [],
        vLines: [],
        fillRects: [],
        outerFrame: null,
        spans: [],
      })),
      extractPdfPageImages(page, sources).catch(() => []),
    ]);

    const { hLines, vLines, fillRects, outerFrame, spans } = grid;

    // Derive crisp margins matching actual PDF content / outer frame
    const allMinX = Math.min(
      outerFrame ? outerFrame.left : 1,
      ...spans.map((s) => s.x),
      ...images.map((im) => im.x)
    );
    const allMaxX = Math.max(
      outerFrame ? outerFrame.right : 0,
      ...spans.map((s) => s.x + s.w),
      ...images.map((im) => im.x + im.w)
    );
    const allMinY = Math.min(
      outerFrame ? outerFrame.top : 1,
      ...spans.map((s) => s.y),
      ...images.map((im) => im.y)
    );
    const allMaxY = Math.max(
      outerFrame ? outerFrame.bottom : 0,
      ...spans.map((s) => s.y + s.h),
      ...images.map((im) => im.y + im.h)
    );

    const clampMargin = (valTwips: number, fallback: number, minT: number, maxT: number) =>
      Number.isFinite(valTwips) && valTwips >= 0 ? Math.max(minT, Math.min(maxT, Math.round(valTwips))) : fallback;

    const padInsideFrame = outerFrame ? 110 : 0;
    const marginLeftTwips = clampMargin(
      allMinX < 1 ? allMinX * pageWidthTwips + (outerFrame ? padInsideFrame : 0) : 540,
      540,
      260,
      860
    );
    const marginRightTwips = clampMargin(
      allMaxX > 0 ? (1 - allMaxX) * pageWidthTwips + (outerFrame ? padInsideFrame : 0) : 540,
      540,
      260,
      860
    );
    const marginTopTwips = clampMargin(
      allMinY < 1 ? allMinY * pageHeightTwips + (outerFrame ? padInsideFrame : 0) : 480,
      480,
      240,
      780
    );
    const marginBottomTwips = clampMargin(
      allMaxY > 0 ? (1 - allMaxY) * pageHeightTwips + (outerFrame ? padInsideFrame : 0) : 480,
      480,
      240,
      780
    );

    const contentWidthTwips = Math.max(2400, pageWidthTwips - marginLeftTwips - marginRightTwips);
    const contentWidthPx = Math.round(contentWidthTwips / 15);
    const contentHeightPx = Math.round((pageHeightTwips - marginTopTwips - marginBottomTwips) / 15);

    const buildPageBorderProps = () => {
      if (!outerFrame) return undefined;
      const b = makeLineBorder(outerFrame.color, outerFrame.thickness);
      const spLeft = Math.min(31, Math.max(4, Math.round(outerFrame.left * disp.width)));
      const spRight = Math.min(31, Math.max(4, Math.round((1 - outerFrame.right) * disp.width)));
      const spTop = Math.min(31, Math.max(4, Math.round(outerFrame.top * disp.height)));
      const spBottom = Math.min(31, Math.max(4, Math.round((1 - outerFrame.bottom) * disp.height)));
      return {
        pageBorders: {
          display: PageBorderDisplay.ALL_PAGES,
          offsetFrom: PageBorderOffsetFrom.PAGE,
          zOrder: PageBorderZOrder.BACK,
        },
        pageBorderTop: { ...b, space: spTop },
        pageBorderBottom: { ...b, space: spBottom },
        pageBorderLeft: { ...b, space: spLeft },
        pageBorderRight: { ...b, space: spRight },
      };
    };

    const buildImageRun = (img: (typeof images)[number], maxW?: number) => {
      const naturalRatio = img.pixelW / Math.max(img.pixelH, 1);
      // Scale relative to exact page width (disp.width / 72 * 96 px) so logos match PDF physical size
      const pagePxW = (disp.width / 72) * 96;
      let targetW = Math.max(18, Math.round(img.w * pagePxW));
      let targetH = Math.max(12, Math.round(targetW / Math.max(naturalRatio, 0.08)));
      const limitW = maxW ?? contentWidthPx;
      if (targetW > limitW) {
        const sc = limitW / targetW;
        targetW = Math.round(targetW * sc);
        targetH = Math.round(targetH * sc);
      }
      if (targetH > Math.max(180, contentHeightPx * 0.65) && img.h < 0.7) {
        const sc = Math.max(180, contentHeightPx * 0.65) / targetH;
        targetW = Math.round(targetW * sc);
        targetH = Math.round(targetH * sc);
      }
      return new ImageRun({
        type: 'png',
        data: img.pngBytes,
        transformation: { width: targetW, height: targetH },
      });
    };

    const buildRuns = (lineSpans: typeof spans, forceBold = false, maxSizeHalfPt = 64) => {
      const sorted = [...lineSpans].sort((a, b) => a.x - b.x);
      return sorted.map((sp, idx) => {
        let prefix = '';
        if (idx > 0) {
          const prev = sorted[idx - 1];
          const gapPx = (sp.x - (prev.x + prev.w)) * disp.width;
          if (gapPx > sp.fontSize * 0.16 && !prev.text.endsWith(' ') && !sp.text.startsWith(' ')) {
            prefix = gapPx > sp.fontSize * 1.4 ? '  ' : ' ';
          }
        }
        return new TextRun({
          text: `${prefix}${sp.text}`,
          bold: forceBold || sp.bold,
          italics: sp.italic,
          font: wordFontFor(sp.fontFamily),
          size: Math.max(12, Math.min(maxSizeHalfPt, Math.round(sp.fontSize * 2))),
          color: hex6NoHash(sp.color),
        });
      });
    };

    const findFillAt = (x0: number, y0: number, x1: number, y1: number): string | null => {
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      for (let k = fillRects.length - 1; k >= 0; k -= 1) {
        const r = fillRects[k];
        if (cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h) {
          return hex6NoHash(r.color, 'FFFFFF');
        }
      }
      return null;
    };

    const ocrText = ocrResults[page.id]?.text?.trim();

    if (spans.length === 0) {
      for (const img of images) {
        children.push(
          new Paragraph({
            alignment: img.x > 0.3 && img.x + img.w < 0.72 ? AlignmentType.CENTER : AlignmentType.LEFT,
            spacing: { after: 80 },
            children: [buildImageRun(img)],
          })
        );
      }
      if (ocrText) {
        for (const line of ocrText.split('\n')) {
          children.push(
            new Paragraph({
              spacing: { after: line.trim() ? 60 : 100 },
              children: [new TextRun({ text: line.trim(), font: 'Arial', size: 20 })],
            })
          );
        }
      }
      sections.push({
        properties: {
          page: {
            size: { width: pageWidthTwips, height: pageHeightTwips },
            margin: { top: marginTopTwips, right: marginRightTwips, bottom: marginBottomTwips, left: marginLeftTwips },
            borders: buildPageBorderProps(),
          },
        },
        children: children.length > 0 ? children : [new Paragraph({ children: [new TextRun('')] })],
      });
      continue;
    }

    // Filter out outer page frame lines so they don't act as phantom internal table borders
    const isOuterEdge = (val: number, edge: number | undefined) =>
      edge !== undefined && Math.abs(val - edge) < 0.008;
    const innerHLines = outerFrame
      ? hLines.filter((h) => !isOuterEdge(h.pos, outerFrame.top) && !isOuterEdge(h.pos, outerFrame.bottom))
      : hLines;
    const innerVLines = vLines.filter((vl) => vl.end - vl.start >= 0.016);

    const findHBorder = (yPos: number, x0: number, x1: number) => {
      const span = Math.max(0.01, x1 - x0);
      return innerHLines.find(
        (h) =>
          Math.abs(h.pos - yPos) <= 0.008 &&
          Math.min(h.end, x1) - Math.max(h.start, x0) >= span * 0.45
      ) || hLines.find(
        (h) =>
          Math.abs(h.pos - yPos) <= 0.008 &&
          Math.min(h.end, x1) - Math.max(h.start, x0) >= span * 0.45
      );
    };
    const findVBorder = (xPos: number, y0: number, y1: number) => {
      const span = Math.max(0.008, y1 - y0);
      return vLines.find(
        (v) =>
          Math.abs(v.pos - xPos) <= 0.009 &&
          Math.min(v.end, y1) - Math.max(v.start, y0) >= span * 0.5
      );
    };

    // 1. Detect real bordered table regions from actual PDF horizontal & vertical grid lines
    interface GridTable {
      top: number;
      bottom: number;
      rowBounds: number[];
      colBounds: number[];
      spanIds: Set<number>;
    }
    const tables: GridTable[] = [];
    const consumedSpanIdx = new Set<number>();

    const longHLines = innerHLines.filter((hl) => hl.end - hl.start >= 0.22);
    const yClusters = clusterCoords(longHLines.map((h) => h.pos), 0.008);

    if (yClusters.length >= 2 && innerVLines.length >= 3) {
      let i = 0;
      while (i < yClusters.length - 1) {
        const y0 = yClusters[i];
        const y1 = yClusters[i + 1];
        const crossingVs = innerVLines.filter((vl) => vl.start <= y0 + 0.012 && vl.end >= y1 - 0.012);
        const xs = clusterCoords(crossingVs.map((v) => v.pos), 0.01);

        if (xs.length >= 3 && y1 - y0 < 0.25) {
          // Extend table downward across consecutive rows sharing outer X bounds (allowing merged cols!)
          const tableLeft = xs[0];
          const tableRight = xs[xs.length - 1];
          const allXPositions = [...xs];
          const rowBounds: number[] = [y0, y1];
          let j = i + 1;
          while (j < yClusters.length - 1) {
            const ny0 = yClusters[j];
            const ny1 = yClusters[j + 1];
            const nCross = innerVLines.filter(
              (vl) =>
                vl.start <= ny0 + 0.012 &&
                vl.end >= ny1 - 0.012 &&
                vl.pos >= tableLeft - 0.015 &&
                vl.pos <= tableRight + 0.015
            );
            const hasOuter =
              nCross.some((v) => Math.abs(v.pos - tableLeft) <= 0.015) &&
              nCross.some((v) => Math.abs(v.pos - tableRight) <= 0.015);
            const isFooterSubRow =
              !hasOuter &&
              nCross.length >= 2 &&
              ny1 - ny0 < 0.08 &&
              (nCross.some((v) => Math.abs(v.pos - tableRight) <= 0.015) ||
                nCross.some((v) => Math.abs(v.pos - tableLeft) <= 0.015)) &&
              nCross.every((v) => xs.some((ox) => Math.abs(ox - v.pos) <= 0.015));
            if ((hasOuter && nCross.length >= 2 && ny1 - ny0 < 0.24) || isFooterSubRow) {
              rowBounds.push(ny1);
              allXPositions.push(...nCross.map((v) => v.pos));
              j += 1;
            } else {
              break;
            }
          }

          const colBounds = clusterCoords(allXPositions, 0.01);
          const top = rowBounds[0];
          const bottom = rowBounds[rowBounds.length - 1];
          const spanIds = new Set<number>();
          spans.forEach((sp, idx) => {
            if (consumedSpanIdx.has(idx)) return;
            const cy = sp.y + sp.h / 2;
            const cx = sp.x + sp.w / 2;
            if (
              cy >= top - 0.004 &&
              cy <= bottom + 0.004 &&
              cx >= colBounds[0] - 0.006 &&
              cx <= colBounds[colBounds.length - 1] + 0.006
            ) {
              spanIds.add(idx);
              consumedSpanIdx.add(idx);
            }
          });

          if (spanIds.size > 0 && colBounds.length >= 3) {
            tables.push({ top, bottom, rowBounds, colBounds, spanIds });
          }
          i = j;
        } else {
          i += 1;
        }
      }
    }

    const sizes = spans.map((s) => s.fontSize).sort((a, b) => a - b);
    const medianSize = sizes[Math.floor(sizes.length / 2)] || 10;

    type FlowItem =
      | { kind: 'table'; y: number; bottom: number; table: GridTable }
      | { kind: 'row'; y: number; bottom: number; spans: typeof spans };

    const freeSpans = spans.filter((_, idx) => !consumedSpanIdx.has(idx));
    const freeSorted = [...freeSpans].sort((a, b) => {
      if (Math.abs(a.baselineY - b.baselineY) > 0.009) return a.baselineY - b.baselineY;
      return a.x - b.x;
    });

    const freeRows: (typeof freeSorted)[] = [];
    for (const sp of freeSorted) {
      const last = freeRows[freeRows.length - 1];
      if (last && Math.abs(last[0].baselineY - sp.baselineY) <= 0.009) {
        last.push(sp);
      } else {
        freeRows.push([sp]);
      }
    }

    const flow: FlowItem[] = [
      ...tables.map((t): FlowItem => ({ kind: 'table', y: t.top, bottom: t.bottom, table: t })),
      ...freeRows.map((row): FlowItem => ({
        kind: 'row',
        y: Math.min(...row.map((s) => s.y)),
        bottom: Math.max(...row.map((s) => s.y + s.h)),
        spans: row.sort((a, b) => a.x - b.x),
      })),
    ].sort((a, b) => a.y - b.y);

    const usedImgIds = new Set<string>();
    let prevBottomY = allMinY < 1 ? allMinY : 0;

    const gapBeforeTwips = (targetY: number, maxTwips = 360) => {
      const gap = Math.max(0, targetY - prevBottomY) * disp.height * 20;
      return Math.min(maxTwips, Math.round(gap * 0.72));
    };

    const flushImagesAbove = (maxY: number) => {
      const due = images
        .filter((im) => !usedImgIds.has(im.id) && im.y < maxY)
        .sort((a, b) => a.y - b.y || a.x - b.x);
      for (const im of due) {
        usedImgIds.add(im.id);
        const align =
          im.x > 0.52 ? AlignmentType.RIGHT : im.x > 0.25 && im.x + im.w < 0.78 ? AlignmentType.CENTER : AlignmentType.LEFT;
        children.push(
          new Paragraph({
            alignment: align,
            spacing: { before: gapBeforeTwips(im.y, 180), after: 40 },
            children: [buildImageRun(im)],
          })
        );
        prevBottomY = Math.max(prevBottomY, im.y + im.h);
      }
    };

    const renderGridTable = (gt: GridTable) => {
      const { rowBounds, colBounds, spanIds } = gt;
      const numCols = colBounds.length - 1;
      const colWidthsDxa = toDxaWidths(
        Array.from({ length: numCols }, (_, c) => colBounds[c + 1] - colBounds[c]),
        contentWidthTwips
      );

      const tblRows: InstanceType<typeof TableRow>[] = [];
      // Assign EVERY span in gt.spanIds to EXACTLY ONE (row, col) cell using strict non-overlapping intervals!
      // Eliminates any chance of a number/label near a column border duplicating into two cells.
      const numRows = rowBounds.length - 1;
      const cellBuckets: (typeof spans[number])[][] = Array.from({ length: numRows * numCols }, () => []);
      for (const id of spanIds) {
        const sp = spans[id];
        const scx = sp.x + sp.w / 2;
        const scy = sp.y + sp.h / 2;
        let rIdx = numRows - 1;
        for (let rr = 0; rr < numRows; rr += 1) {
          if (scy < rowBounds[rr + 1] || rr === numRows - 1) {
            rIdx = rr;
            break;
          }
        }
        let cIdx = numCols - 1;
        for (let cc = 0; cc < numCols; cc += 1) {
          if (scx < colBounds[cc + 1] || cc === numCols - 1) {
            cIdx = cc;
            break;
          }
        }
        cellBuckets[rIdx * numCols + cIdx].push(sp);
      }

      for (let r = 0; r < numRows; r += 1) {
        const ry0 = rowBounds[r];
        const ry1 = rowBounds[r + 1];
        const rowH = Math.max(180, Math.round((ry1 - ry0) * disp.height * 20));
        const cells: InstanceType<typeof TableCell>[] = [];

        let c = 0;
        while (c < numCols) {
          // Detect horizontal columnSpan merges when NO vertical divider exists between col c and c+1
          let cEnd = c + 1;
          while (cEnd < numCols && !findVBorder(colBounds[cEnd], ry0, ry1)) {
            cEnd += 1;
          }
          const spanCols = cEnd - c;
          const cx0 = colBounds[c];
          const cx1 = colBounds[cEnd];
          const cellDxa = colWidthsDxa.slice(c, cEnd).reduce((s, v) => s + v, 0);

          const cellSpans: (typeof spans[number])[] = [];
          for (let cc = c; cc < cEnd; cc += 1) {
            cellSpans.push(...cellBuckets[r * numCols + cc]);
          }
          cellSpans.sort((a, b) => (Math.abs(a.baselineY - b.baselineY) > 0.008 ? a.baselineY - b.baselineY : a.x - b.x));

          const cellLines: (typeof cellSpans)[] = [];
          for (const sp of cellSpans) {
            const last = cellLines[cellLines.length - 1];
            if (last && Math.abs(last[0].baselineY - sp.baselineY) <= 0.008) last.push(sp);
            else cellLines.push([sp]);
          }

          const topB = findHBorder(ry0, cx0, cx1);
          const botB = findHBorder(ry1, cx0, cx1);
          const leftB = findVBorder(cx0, ry0, ry1);
          const rightB = findVBorder(cx1, ry0, ry1);
          const fillHex = findFillAt(cx0, ry0, cx1, ry1);

          const cellW = Math.max(0.01, cx1 - cx0);
          const cellCenter = (cx0 + cx1) / 2;
          let cellAlign: (typeof AlignmentType)[keyof typeof AlignmentType] = AlignmentType.LEFT;
          if (cellSpans.length > 0 && cellLines.length > 0) {
            const firstLine = cellLines[0];
            const lMin = Math.min(...firstLine.map((s) => s.x));
            const lMax = Math.max(...firstLine.map((s) => s.x + s.w));
            const lCenter = (lMin + lMax) / 2;
            const leftPad = lMin - cx0;
            const rightPad = cx1 - lMax;
            if (leftPad > cellW * 0.06 && rightPad > cellW * 0.06 && Math.abs(lCenter - cellCenter) < cellW * 0.14) {
              cellAlign = AlignmentType.CENTER;
            } else if (rightPad < cellW * 0.06 && leftPad > cellW * 0.25) {
              cellAlign = AlignmentType.RIGHT;
            }
          }

          cells.push(
            new TableCell({
              columnSpan: spanCols > 1 ? spanCols : undefined,
              width: { size: cellDxa, type: WidthType.DXA },
              borders: {
                top: topB ? makeLineBorder(topB.color, topB.thickness) : noneBorder,
                bottom: botB ? makeLineBorder(botB.color, botB.thickness) : noneBorder,
                left: leftB ? makeLineBorder(leftB.color, leftB.thickness) : noneBorder,
                right: rightB ? makeLineBorder(rightB.color, rightB.thickness) : noneBorder,
              },
              shading: fillHex ? { type: ShadingType.CLEAR, color: 'auto', fill: fillHex } : undefined,
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: 45, bottom: 45, left: 65, right: 65 },
              children:
                cellLines.length > 0
                  ? cellLines.map(
                      (line) =>
                        new Paragraph({
                          alignment: cellAlign,
                          spacing: {
                            before: 0,
                            after: 0,
                            line: Math.round(Math.max(...line.map((s) => s.fontSize)) * 20 * 1.12),
                            lineRule: LineRuleType.AT_LEAST,
                          },
                          children: buildRuns(line, false, 36),
                        })
                    )
                  : [new Paragraph({ spacing: { before: 0, after: 0 }, children: [new TextRun('')] })],
            })
          );
          c = cEnd;
        }
        tblRows.push(
          new TableRow({
            height: { value: rowH, rule: HeightRule.ATLEAST },
            children: cells,
          })
        );
      }

      const gapBefore = gapBeforeTwips(gt.top, 200);
      if (gapBefore > 20) {
        children.push(new Paragraph({ spacing: { before: 0, after: gapBefore }, children: [] }));
      }
      children.push(
        new Table({
          width: { size: contentWidthTwips, type: WidthType.DXA },
          layout: TableLayoutType.FIXED,
          columnWidths: colWidthsDxa,
          rows: tblRows,
        })
      );
      prevBottomY = Math.max(prevBottomY, gt.bottom);
    };

    let fi = 0;
    while (fi < flow.length) {
      const item = flow[fi];
      if (item.kind === 'table') {
        flushImagesAbove(item.y - 0.01);
        renderGridTable(item.table);
        fi += 1;
        continue;
      }

      // Free text row: check for a side-by-side logo/image (letterhead/title header!)
      const sideImg = images.find(
        (im) =>
          !usedImgIds.has(im.id) &&
          im.y < item.bottom + 0.02 &&
          im.y + im.h > item.y + 0.002 &&
          im.w < 0.45
      );

      if (sideImg) {
        // Mark sideImg as consumed BEFORE flushing images above, otherwise any logo whose top
        // sits >0.03 above the title row gets emitted BOTH standalone AND inside the header table.
        usedImgIds.add(sideImg.id);
        flushImagesAbove(Math.min(item.y - 0.005, sideImg.y - 0.005));

        const overlappingRows: typeof item.spans[] = [];
        let maxRowBottom = sideImg.y + sideImg.h;
        while (fi < flow.length && flow[fi].kind === 'row') {
          const rItem = flow[fi] as Extract<FlowItem, { kind: 'row' }>;
          const rowMidY = (rItem.y + rItem.bottom) / 2;
          // Never absorb a multi-column metadata row (e.g. "Department Name :- ...  Capex Number :- ...")
          // or any row whose center sits BELOW the bottom edge of the logo!
          let hasWideGap = false;
          for (let s = 1; s < rItem.spans.length; s += 1) {
            if (rItem.spans[s].x - (rItem.spans[s - 1].x + rItem.spans[s - 1].w) >= 0.08) {
              hasWideGap = true;
              break;
            }
          }
          if (
            overlappingRows.length === 0 ||
            (!hasWideGap && rowMidY <= sideImg.y + sideImg.h + 0.002)
          ) {
            overlappingRows.push(rItem.spans);
            maxRowBottom = Math.max(maxRowBottom, rItem.bottom);
            fi += 1;
          } else {
            break;
          }
        }
        const imgOnLeft = sideImg.x < 0.42;
        const rawImgFrac = Math.max(0.2, Math.min(0.42, imgOnLeft ? sideImg.w + 0.04 : 0.28));
        const [imgColDxa, textColDxa] = toDxaWidths(
          imgOnLeft ? [rawImgFrac, 1 - rawImgFrac] : [1 - rawImgFrac, rawImgFrac],
          contentWidthTwips
        );
        const imgCell = new TableCell({
          width: { size: imgOnLeft ? imgColDxa : textColDxa, type: WidthType.DXA },
          borders: noBorder,
          margins: { top: 0, bottom: 0, left: 0, right: 80 },
          verticalAlign: VerticalAlign.CENTER,
          children: [
            new Paragraph({
              alignment: imgOnLeft ? AlignmentType.LEFT : AlignmentType.RIGHT,
              spacing: { before: 0, after: 0 },
              children: [buildImageRun(sideImg, Math.round((imgOnLeft ? imgColDxa : textColDxa) / 15) - 6)],
            }),
          ],
        });
        const textCell = new TableCell({
          width: { size: imgOnLeft ? textColDxa : imgColDxa, type: WidthType.DXA },
          borders: noBorder,
          margins: { top: 0, bottom: 0, left: 40, right: 0 },
          verticalAlign: VerticalAlign.CENTER,
          children: overlappingRows.map((rowSpans) => {
            const first = rowSpans[0];
            const isHeading = first.fontSize >= medianSize * 1.25;
            return new Paragraph({
              alignment: imgOnLeft ? AlignmentType.CENTER : AlignmentType.LEFT,
              spacing: {
                before: 0,
                after: 20,
                line: Math.round(first.fontSize * 20 * 1.12),
                lineRule: LineRuleType.AT_LEAST,
              },
              children: buildRuns(rowSpans, isHeading, 48),
            });
          }),
        });
        children.push(
          new Table({
            width: { size: contentWidthTwips, type: WidthType.DXA },
            layout: TableLayoutType.FIXED,
            columnWidths: imgOnLeft ? [imgColDxa, textColDxa] : [textColDxa, imgColDxa],
            rows: [new TableRow({ children: imgOnLeft ? [imgCell, textCell] : [textCell, imgCell] })],
          })
        );
        prevBottomY = Math.max(prevBottomY, maxRowBottom);
        continue;
      }

      flushImagesAbove(item.y - 0.005);

      // Group unbordered row spans into visual columns wherever horizontal gap >= 0.055 of page width
      // (keeps "Department Name :- Information Technology" together on left, "Capex Number :- ARA00140" on right!)
      const colGroups: (typeof item.spans[number])[][] = [];
      for (const sp of item.spans) {
        const last = colGroups[colGroups.length - 1];
        if (!last) {
          colGroups.push([sp]);
        } else {
          const prevRight = Math.max(...last.map((s) => s.x + s.w));
          if (sp.x - prevRight >= 0.055) colGroups.push([sp]);
          else last.push(sp);
        }
      }

      const rowGap = gapBeforeTwips(item.y, 200);
      if (colGroups.length >= 2) {
        const contentLeftFrac = marginLeftTwips / pageWidthTwips;
        const contentRightFrac = 1 - marginRightTwips / pageWidthTwips;
        const colWidthsFracs: number[] = [];
        for (let g = 0; g < colGroups.length; g += 1) {
          const gx0 = g === 0 ? contentLeftFrac : colGroups[g][0].x;
          const gx1 = g === colGroups.length - 1 ? contentRightFrac : colGroups[g + 1][0].x;
          colWidthsFracs.push(Math.max(0.05, gx1 - gx0));
        }
        const colWidthsDxa = toDxaWidths(colWidthsFracs, contentWidthTwips);
        if (rowGap > 20) {
          children.push(new Paragraph({ spacing: { before: 0, after: rowGap }, children: [] }));
        }
        children.push(
          new Table({
            width: { size: contentWidthTwips, type: WidthType.DXA },
            layout: TableLayoutType.FIXED,
            columnWidths: colWidthsDxa,
            rows: [
              new TableRow({
                children: colGroups.map((grp, gIdx) => {
                  const gRight = Math.max(...grp.map((s) => s.x + s.w));
                  const isLastRight = gIdx === colGroups.length - 1 && gRight > contentRightFrac - 0.04;
                  const fillHex = findFillAt(grp[0].x, item.y, gRight, item.bottom);
                  return new TableCell({
                    width: { size: colWidthsDxa[gIdx], type: WidthType.DXA },
                    borders: noBorder,
                    shading: fillHex ? { type: ShadingType.CLEAR, color: 'auto', fill: fillHex } : undefined,
                    margins: { top: 20, bottom: 20, left: 0, right: 0 },
                    children: [
                      new Paragraph({
                        alignment: isLastRight ? AlignmentType.RIGHT : AlignmentType.LEFT,
                        spacing: {
                          before: 0,
                          after: 0,
                          line: Math.round(Math.max(...grp.map((s) => s.fontSize)) * 20 * 1.15),
                          lineRule: LineRuleType.AT_LEAST,
                        },
                        children: buildRuns(grp, false, 40),
                      }),
                    ],
                  });
                }),
              }),
            ],
          })
        );
        prevBottomY = Math.max(prevBottomY, item.bottom);
        fi += 1;
        continue;
      }

      // Standard single paragraph / heading with exact alignment & preserved vertical spacing
      const first = item.spans[0];
      const maxSize = Math.max(...item.spans.map((s) => s.fontSize));
      const isH1 = maxSize >= medianSize * 1.75;
      const isH2 = !isH1 && maxSize >= medianSize * 1.28;
      const lineRight = Math.max(...item.spans.map((s) => s.x + s.w));
      const lineCenter = (first.x + lineRight) / 2;
      const leftMarginFrac = marginLeftTwips / pageWidthTwips;
      const align =
        Math.abs(lineCenter - 0.5) < 0.06 && first.x > leftMarginFrac + 0.08
          ? AlignmentType.CENTER
          : first.x > 0.58 && lineRight > 0.85
          ? AlignmentType.RIGHT
          : AlignmentType.LEFT;
      const leftIndentTwips =
        align === AlignmentType.LEFT && first.x > leftMarginFrac + 0.025
          ? Math.max(0, Math.round((first.x - leftMarginFrac) * pageWidthTwips))
          : 0;
      const fillHex = findFillAt(first.x, item.y, lineRight, item.bottom);

      children.push(
        new Paragraph({
          heading: isH1 ? HeadingLevel.HEADING_1 : isH2 ? HeadingLevel.HEADING_2 : undefined,
          alignment: align,
          indent: leftIndentTwips > 0 ? { left: leftIndentTwips } : undefined,
          shading: fillHex ? { type: ShadingType.CLEAR, color: 'auto', fill: fillHex } : undefined,
          spacing: {
            before: rowGap,
            after: 30,
            line: Math.round(maxSize * 20 * 1.15),
            lineRule: LineRuleType.AT_LEAST,
          },
          children: buildRuns(item.spans, isH1 || isH2, 64),
        })
      );
      prevBottomY = Math.max(prevBottomY, item.bottom);
      fi += 1;
    }

    flushImagesAbove(2);

    sections.push({
      properties: {
        page: {
          size: { width: pageWidthTwips, height: pageHeightTwips },
          margin: { top: marginTopTwips, right: marginRightTwips, bottom: marginBottomTwips, left: marginLeftTwips },
          borders: buildPageBorderProps(),
        },
      },
      children: children.length > 0 ? children : [new Paragraph({ children: [new TextRun('')] })],
    });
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
              properties: { page: { margin: { top: 540, right: 540, bottom: 540, left: 540 } } },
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
