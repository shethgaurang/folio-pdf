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
 * Generate a REAL native Microsoft Word (.docx) file from PDF pages with:
 * - Deduplicated embedded PDF logos, photos & editor signatures (zero duplicate logos!)
 * - Real vector table grid detection (exact column boundaries, widths, multi-line headers, empty cells!)
 * - Borderless unshaded layout tables for side-by-side letterhead logos & metadata pairs
 * - Crisp Arial / Times New Roman / Courier New styling & page breaks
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
    ImageRun,
    Packer,
    PageBreak,
    Paragraph,
    Table,
    TableCell,
    TableRow,
    TextRun,
    VerticalAlign,
    WidthType,
  } = await import('docx');
  const { extractPdfPageGridAndSpans, extractPdfPageImages } = await import('./pdfEngine');
  const { getDisplayDimensions } = await import('./helpers');

  const noBorder = {
    top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  };
  const pdfBorder = {
    top: { style: BorderStyle.SINGLE, size: 6, color: '1F2937' },
    bottom: { style: BorderStyle.SINGLE, size: 6, color: '1F2937' },
    left: { style: BorderStyle.SINGLE, size: 6, color: '1F2937' },
    right: { style: BorderStyle.SINGLE, size: 6, color: '1F2937' },
  };

  type DocChild = InstanceType<typeof Paragraph> | InstanceType<typeof Table>;
  const children: DocChild[] = [];

  const wordFontFor = (fam: string) =>
    fam === 'TimesRoman' ? 'Times New Roman' : fam === 'Courier' ? 'Courier New' : 'Arial';

  for (let pIdx = 0; pIdx < pages.length; pIdx += 1) {
    const page = pages[pIdx];
    if (pIdx > 0) {
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }

    const disp = getDisplayDimensions(page);
    const isLandscape = disp.width > disp.height;
    // Usable content width inside 0.5in margins (1 inch = 96px)
    const contentWidthPx = isLandscape ? 920 : 680;
    const contentHeightPx = Math.round((contentWidthPx * disp.height) / Math.max(disp.width, 1));

    const [{ hLines, vLines, spans }, images] = await Promise.all([
      extractPdfPageGridAndSpans(page, sources).catch(() => ({ hLines: [], vLines: [], spans: [] })),
      extractPdfPageImages(page, sources).catch(() => []),
    ]);

    const buildImageRun = (img: (typeof images)[number], maxW?: number) => {
      const naturalRatio = img.pixelW / Math.max(img.pixelH, 1);
      let targetW = Math.max(18, Math.round(img.w * contentWidthPx));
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

    const ocrText = ocrResults[page.id]?.text?.trim();

    if (spans.length === 0) {
      for (const img of images) {
        children.push(
          new Paragraph({
            alignment: img.x > 0.3 && img.x + img.w < 0.72 ? AlignmentType.CENTER : AlignmentType.LEFT,
            spacing: { after: 100 },
            children: [buildImageRun(img)],
          })
        );
      }
      if (ocrText) {
        for (const line of ocrText.split('\n')) {
          children.push(
            new Paragraph({
              spacing: { after: line.trim() ? 80 : 120 },
              children: [new TextRun({ text: line.trim(), font: 'Arial', size: 20 })],
            })
          );
        }
      }
      continue;
    }

    // 1. Detect real bordered table regions from actual PDF horizontal & vertical grid lines!
    interface GridTable {
      top: number;
      bottom: number;
      rowBounds: number[];
      colBounds: number[];
      spanIds: Set<number>;
    }
    const tables: GridTable[] = [];
    const consumedSpanIdx = new Set<number>();

    // Find vertical lines that look like internal table column dividers (skip page-outer border lines alone)
    const tableVLines = vLines.filter((vl) => vl.end - vl.start >= 0.02);
    // Group overlapping Y intervals of horizontal lines that have >= 2 internal vertical dividers crossing them
    const longHLines = hLines.filter((hl) => hl.end - hl.start >= 0.25);
    const yClusters = clusterCoords(longHLines.map((h) => h.pos), 0.008);

    // Find contiguous bands of Y-rows sharing interior vertical dividers
    if (yClusters.length >= 2 && tableVLines.length >= 3) {
      let i = 0;
      while (i < yClusters.length - 1) {
        const y0 = yClusters[i];
        const y1 = yClusters[i + 1];
        // Count how many distinct vertical lines span across [y0, y1]
        const crossingVs = tableVLines.filter(
          (vl) => vl.start <= y0 + 0.01 && vl.end >= y1 - 0.01
        );
        const xs = clusterCoords(crossingVs.map((v) => v.pos), 0.01);

        if (xs.length >= 3) {
          // Extend table downward across consecutive rows that share the SAME column structure!
          const rowBounds: number[] = [y0, y1];
          let j = i + 1;
          while (j < yClusters.length - 1) {
            const ny0 = yClusters[j];
            const ny1 = yClusters[j + 1];
            const nCross = tableVLines.filter(
              (vl) => vl.start <= ny0 + 0.01 && vl.end >= ny1 - 0.01
            );
            const nxs = clusterCoords(nCross.map((v) => v.pos), 0.01);
            // Same grid if column count matches closely and height is row-like (< 0.22 of page)
            if (nxs.length >= 3 && Math.abs(nxs.length - xs.length) <= 1 && ny1 - ny0 < 0.22) {
              rowBounds.push(ny1);
              j += 1;
            } else {
              break;
            }
          }

          const top = rowBounds[0];
          const bottom = rowBounds[rowBounds.length - 1];
          const spanIds = new Set<number>();
          spans.forEach((sp, idx) => {
            if (consumedSpanIdx.has(idx)) return;
            const cy = sp.y + sp.h / 2;
            const cx = sp.x + sp.w / 2;
            if (cy >= top - 0.004 && cy <= bottom + 0.004 && cx >= xs[0] - 0.005 && cx <= xs[xs.length - 1] + 0.005) {
              spanIds.add(idx);
              consumedSpanIdx.add(idx);
            }
          });

          if (spanIds.size > 0) {
            tables.push({ top, bottom, rowBounds, colBounds: xs, spanIds });
          }
          i = j;
        } else {
          i += 1;
        }
      }
    }

    const sizes = spans.map((s) => s.fontSize).sort((a, b) => a - b);
    const medianSize = sizes[Math.floor(sizes.length / 2)] || 10;

    // 2. Build unified vertical render items: standalone tables, images, and non-table text rows
    type FlowItem =
      | { kind: 'table'; y: number; table: GridTable }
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
      ...tables.map((t): FlowItem => ({ kind: 'table', y: t.top, table: t })),
      ...freeRows.map((row): FlowItem => ({
        kind: 'row',
        y: Math.min(...row.map((s) => s.y)),
        bottom: Math.max(...row.map((s) => s.y + s.h)),
        spans: row.sort((a, b) => a.x - b.x),
      })),
    ].sort((a, b) => a.y - b.y);

    const usedImgIds = new Set<string>();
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
            spacing: { after: 80 },
            children: [buildImageRun(im)],
          })
        );
      }
    };

    const renderGridTable = (gt: GridTable) => {
      const { rowBounds, colBounds, spanIds } = gt;
      const numCols = colBounds.length - 1;
      const totalSpanW = Math.max(colBounds[colBounds.length - 1] - colBounds[0], 0.01);
      const colWidthsPct = Array.from({ length: numCols }, (_, c) =>
        Math.max(4, Math.round(((colBounds[c + 1] - colBounds[c]) / totalSpanW) * 100))
      );

      const tblRows: InstanceType<typeof TableRow>[] = [];
      for (let r = 0; r < rowBounds.length - 1; r += 1) {
        const ry0 = rowBounds[r];
        const ry1 = rowBounds[r + 1];
        const cells: InstanceType<typeof TableCell>[] = [];

        for (let c = 0; c < numCols; c += 1) {
          const cx0 = colBounds[c];
          const cx1 = colBounds[c + 1];
          const cellSpans = Array.from(spanIds)
            .map((id) => spans[id])
            .filter((sp) => {
              const scx = sp.x + sp.w / 2;
              const scy = sp.y + sp.h / 2;
              return scx >= cx0 - 0.005 && scx <= cx1 + 0.005 && scy >= ry0 - 0.004 && scy <= ry1 + 0.004;
            })
            .sort((a, b) => (Math.abs(a.baselineY - b.baselineY) > 0.008 ? a.baselineY - b.baselineY : a.x - b.x));

          // Group spans inside the cell by visual line so multi-line headers stay stacked cleanly!
          const cellLines: (typeof cellSpans)[] = [];
          for (const sp of cellSpans) {
            const last = cellLines[cellLines.length - 1];
            if (last && Math.abs(last[0].baselineY - sp.baselineY) <= 0.008) last.push(sp);
            else cellLines.push([sp]);
          }

          const cellCenter = (cx0 + cx1) / 2;
          const isCentered =
            cellSpans.length > 0 &&
            Math.abs(cellSpans[0].x + cellSpans[0].w / 2 - cellCenter) < (cx1 - cx0) * 0.22;

          cells.push(
            new TableCell({
              width: { size: colWidthsPct[c], type: WidthType.PERCENTAGE },
              borders: pdfBorder,
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: 60, bottom: 60, left: 80, right: 80 },
              children:
                cellLines.length > 0
                  ? cellLines.map(
                      (line) =>
                        new Paragraph({
                          alignment: isCentered ? AlignmentType.CENTER : AlignmentType.LEFT,
                          spacing: { before: 10, after: 10 },
                          children: line.map(
                            (sp, idx) =>
                              new TextRun({
                                text: idx > 0 ? ` ${sp.text}` : sp.text,
                                bold: sp.bold,
                                italics: sp.italic,
                                font: wordFontFor(sp.fontFamily),
                                size: Math.max(15, Math.min(36, Math.round(sp.fontSize * 2))),
                                color: '111827',
                              })
                          ),
                        })
                    )
                  : [new Paragraph({ children: [new TextRun('')] })],
            })
          );
        }
        tblRows.push(new TableRow({ children: cells }));
      }

      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: tblRows,
        })
      );
      children.push(new Paragraph({ spacing: { after: 90 }, children: [] }));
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
          im.y < item.bottom + 0.03 &&
          im.y + im.h > item.y - 0.03 &&
          im.w < 0.45
      );

      if (sideImg) {
        // Mark sideImg as consumed BEFORE flushing images above, otherwise any logo whose top
        // sits >0.03 above the title row gets emitted BOTH standalone AND inside the header table.
        usedImgIds.add(sideImg.id);
        flushImagesAbove(Math.min(item.y - 0.005, sideImg.y - 0.005));

        const overlappingRows: typeof item.spans[] = [];
        while (fi < flow.length && flow[fi].kind === 'row') {
          const rItem = flow[fi] as Extract<FlowItem, { kind: 'row' }>;
          if (overlappingRows.length === 0 || rItem.y <= sideImg.y + sideImg.h + 0.035) {
            overlappingRows.push(rItem.spans);
            fi += 1;
          } else {
            break;
          }
        }
        const imgOnLeft = sideImg.x < 0.42;
        const imgCell = new TableCell({
          width: { size: 30, type: WidthType.PERCENTAGE },
          borders: noBorder,
          margins: { top: 0, bottom: 0, left: 0, right: 80 },
          verticalAlign: VerticalAlign.CENTER,
          children: [
            new Paragraph({
              alignment: imgOnLeft ? AlignmentType.LEFT : AlignmentType.RIGHT,
              children: [buildImageRun(sideImg, Math.round(contentWidthPx * 0.28))],
            }),
          ],
        });
        const textCell = new TableCell({
          width: { size: 70, type: WidthType.PERCENTAGE },
          borders: noBorder,
          margins: { top: 0, bottom: 0, left: 40, right: 0 },
          verticalAlign: VerticalAlign.CENTER,
          children: overlappingRows.map((rowSpans) => {
            const first = rowSpans[0];
            const isHeading = first.fontSize >= medianSize * 1.25;
            return new Paragraph({
              alignment: imgOnLeft ? AlignmentType.CENTER : AlignmentType.LEFT,
              spacing: { after: 40 },
              children: rowSpans.map(
                (sp, idx) =>
                  new TextRun({
                    text: idx > 0 ? `  ${sp.text}` : sp.text,
                    bold: sp.bold || isHeading,
                    italics: sp.italic,
                    font: wordFontFor(sp.fontFamily),
                    size: Math.max(16, Math.min(48, Math.round(sp.fontSize * 2))),
                    color: '111827',
                  })
              ),
            });
          }),
        });
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [new TableRow({ children: imgOnLeft ? [imgCell, textCell] : [textCell, imgCell] })],
          })
        );
        children.push(new Paragraph({ spacing: { after: 90 }, children: [] }));
        continue;
      }

      flushImagesAbove(item.y - 0.005);

      // Single unbordered row: if 2+ spaced spans (e.g. "Department Name :- IT" ... "Capex Number :- ARA00140"),
      // render as a CLEAN BORDERLESS, UNSHADED row table so left & right align accurately!
      if (item.spans.length >= 2) {
        const leftSpans = item.spans.filter((s) => s.x < 0.55);
        const rightSpans = item.spans.filter((s) => s.x >= 0.55);
        if (leftSpans.length > 0 && rightSpans.length > 0) {
          children.push(
            new Table({
              width: { size: 100, type: WidthType.PERCENTAGE },
              rows: [
                new TableRow({
                  children: [
                    new TableCell({
                      width: { size: 60, type: WidthType.PERCENTAGE },
                      borders: noBorder,
                      children: [
                        new Paragraph({
                          alignment: AlignmentType.LEFT,
                          spacing: { before: 30, after: 40 },
                          children: leftSpans.map(
                            (sp, idx) =>
                              new TextRun({
                                text: idx > 0 ? `  ${sp.text}` : sp.text,
                                bold: sp.bold,
                                italics: sp.italic,
                                font: wordFontFor(sp.fontFamily),
                                size: Math.max(16, Math.min(40, Math.round(sp.fontSize * 2))),
                                color: '111827',
                              })
                          ),
                        }),
                      ],
                    }),
                    new TableCell({
                      width: { size: 40, type: WidthType.PERCENTAGE },
                      borders: noBorder,
                      children: [
                        new Paragraph({
                          alignment: AlignmentType.RIGHT,
                          spacing: { before: 30, after: 40 },
                          children: rightSpans.map(
                            (sp, idx) =>
                              new TextRun({
                                text: idx > 0 ? `  ${sp.text}` : sp.text,
                                bold: sp.bold,
                                italics: sp.italic,
                                font: wordFontFor(sp.fontFamily),
                                size: Math.max(16, Math.min(40, Math.round(sp.fontSize * 2))),
                                color: '111827',
                              })
                          ),
                        }),
                      ],
                    }),
                  ],
                }),
              ],
            })
          );
          children.push(new Paragraph({ spacing: { after: 60 }, children: [] }));
          fi += 1;
          continue;
        }
      }

      // Standard paragraph / heading
      const first = item.spans[0];
      const maxSize = Math.max(...item.spans.map((s) => s.fontSize));
      const fullText = item.spans.map((s) => s.text).join('  ');
      const isH1 = maxSize >= medianSize * 1.75;
      const isH2 = !isH1 && maxSize >= medianSize * 1.28;
      const lineRight = Math.max(...item.spans.map((s) => s.x + s.w));
      const align =
        first.x > 0.22 && lineRight < 0.82
          ? AlignmentType.CENTER
          : first.x > 0.58
          ? AlignmentType.RIGHT
          : AlignmentType.LEFT;

      children.push(
        new Paragraph({
          heading: isH1 ? HeadingLevel.HEADING_1 : isH2 ? HeadingLevel.HEADING_2 : undefined,
          alignment: align,
          spacing: { before: isH1 ? 140 : isH2 ? 90 : 0, after: 70 },
          children:
            item.spans.length === 1
              ? [
                  new TextRun({
                    text: fullText,
                    bold: first.bold || isH1 || isH2,
                    italics: first.italic,
                    font: wordFontFor(first.fontFamily),
                    size: Math.max(16, Math.min(64, Math.round(first.fontSize * 2))),
                    color: '111827',
                  }),
                ]
              : item.spans.map(
                  (sp, idx) =>
                    new TextRun({
                      text: idx > 0 ? `  ${sp.text}` : sp.text,
                      bold: sp.bold || isH1 || isH2,
                      italics: sp.italic,
                      font: wordFontFor(sp.fontFamily),
                      size: Math.max(16, Math.min(64, Math.round(sp.fontSize * 2))),
                      color: '111827',
                    })
                ),
        })
      );
      fi += 1;
    }

    flushImagesAbove(2);
  }

  const doc = new Document({
    title,
    creator: 'Ultimate PDF Studio',
    sections: [
      {
        properties: {
          page: { margin: { top: 540, right: 540, bottom: 540, left: 540 } },
        },
        children: children.length > 0 ? children : [new Paragraph({ children: [new TextRun('')] })],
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
      const vp = pg.getViewport({ scale: 2.0 });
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
