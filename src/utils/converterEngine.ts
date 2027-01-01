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
 * Generate a REAL native Microsoft Word (.docx) file from PDF pages with:
 * - ALL embedded PDF logos, photos & images extracted via operator list + CTM tracking
 * - ALL editor-added images & signatures
 * - Side-by-side logo + header text layout (borderless Word table)
 * - Headings, bold/italic/font family/size, colors, bullets, spacing, real Word tables & page breaks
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
    WidthType,
  } = await import('docx');
  const { extractEditableTextBlocks, extractPdfPageImages } = await import('./pdfEngine');
  const { getDisplayDimensions } = await import('./helpers');

  const noBorder = {
    top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  };
  const cellBorder = {
    top: { style: BorderStyle.SINGLE, size: 4, color: 'D1D5DB' },
    bottom: { style: BorderStyle.SINGLE, size: 4, color: 'D1D5DB' },
    left: { style: BorderStyle.SINGLE, size: 4, color: 'D1D5DB' },
    right: { style: BorderStyle.SINGLE, size: 4, color: 'D1D5DB' },
  };

  type DocChild = InstanceType<typeof Paragraph> | InstanceType<typeof Table>;
  const children: DocChild[] = [];

  for (let pIdx = 0; pIdx < pages.length; pIdx += 1) {
    const page = pages[pIdx];
    if (pIdx > 0) {
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }

    const disp = getDisplayDimensions(page);
    // Word content width in px (~6.5 in * 96 dpi = 624px, or scaled for landscape)
    const contentWidthPx = disp.width > disp.height ? 820 : 620;
    const contentHeightPx = Math.round((contentWidthPx * disp.height) / Math.max(disp.width, 1));

    const [blocks, images] = await Promise.all([
      extractEditableTextBlocks(page, sources).catch(() => []),
      extractPdfPageImages(page, sources).catch(() => []),
    ]);

    const buildImageRun = (img: (typeof images)[number], maxW?: number) => {
      let targetW = Math.max(18, Math.round(img.w * contentWidthPx));
      let targetH = Math.max(12, Math.round(img.h * contentHeightPx));
      const limitW = maxW ?? contentWidthPx;
      if (targetW > limitW) {
        const sc = limitW / targetW;
        targetW = Math.round(targetW * sc);
        targetH = Math.round(targetH * sc);
      }
      if (targetH > 720) {
        const sc = 720 / targetH;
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

    // Scanned image PDF fallback: embed images + optional OCR text below
    if (blocks.length === 0) {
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
              children: [new TextRun({ text: line.trim(), font: 'Calibri', size: 22 })],
            })
          );
        }
      }
      continue;
    }

    const sizes = blocks.map((b) => b.fontSize).sort((a, b) => a - b);
    const medianSize = sizes[Math.floor(sizes.length / 2)] || 11;

    // Unified vertical stream mixing images/logos and text blocks
    const usedImgIds = new Set<string>();
    const sortedBlocks = [...blocks].sort((a, b) => {
      if (Math.abs(a.y - b.y) > 0.012) return a.y - b.y;
      return a.x - b.x;
    });

    // Cluster text blocks into horizontal rows
    const rows: (typeof sortedBlocks)[] = [];
    for (const blk of sortedBlocks) {
      const lastRow = rows[rows.length - 1];
      if (lastRow && Math.abs(lastRow[0].y - blk.y) <= Math.max(0.012, (blk.fontSize / disp.height) * 0.65)) {
        lastRow.push(blk);
      } else {
        rows.push([blk]);
      }
    }

    const wordFontFor = (fam: string) =>
      fam === 'TimesRoman' ? 'Times New Roman' : fam === 'Courier' ? 'Courier New' : 'Calibri';

    const flushImagesAbove = (maxY: number) => {
      const due = images
        .filter((im) => !usedImgIds.has(im.id) && im.y < maxY)
        .sort((a, b) => a.y - b.y || a.x - b.x);
      for (const im of due) {
        usedImgIds.add(im.id);
        const align =
          im.x > 0.52 ? AlignmentType.RIGHT : im.x > 0.24 && im.x + im.w < 0.78 ? AlignmentType.CENTER : AlignmentType.LEFT;
        children.push(
          new Paragraph({
            alignment: align,
            spacing: { after: 100 },
            children: [buildImageRun(im)],
          })
        );
      }
    };

    let r = 0;
    while (r < rows.length) {
      const row = rows[r].sort((a, b) => a.x - b.x);
      const rowTop = Math.min(...row.map((b) => b.y));
      const rowBottom = Math.max(...row.map((b) => b.y + b.h));

      // Check if a logo/image sits horizontally beside THIS row (classic letterhead/invoice!)
      const sideImg = images.find(
        (im) =>
          !usedImgIds.has(im.id) &&
          im.y < rowBottom + 0.04 &&
          im.y + im.h > rowTop - 0.03 &&
          im.w < 0.55
      );

      // Flush any strictly-above standalone images first
      flushImagesAbove(rowTop - (sideImg ? 0.03 : 0.005));

      if (sideImg) {
        usedImgIds.add(sideImg.id);
        // Gather all rows that vertically overlap this side logo/image
        const overlappingRows: typeof row[] = [];
        while (r < rows.length) {
          const curTop = Math.min(...rows[r].map((b) => b.y));
          if (curTop <= sideImg.y + sideImg.h + 0.015) {
            overlappingRows.push(rows[r].sort((a, b) => a.x - b.x));
            r += 1;
          } else {
            break;
          }
        }
        const imgOnLeft = sideImg.x < 0.4;
        const imgCell = new TableCell({
          width: { size: 36, type: WidthType.PERCENTAGE },
          borders: noBorder,
          children: [
            new Paragraph({
              alignment: imgOnLeft ? AlignmentType.LEFT : AlignmentType.RIGHT,
              children: [buildImageRun(sideImg, Math.round(contentWidthPx * 0.34))],
            }),
          ],
        });
        const textCell = new TableCell({
          width: { size: 64, type: WidthType.PERCENTAGE },
          borders: noBorder,
          children: overlappingRows.map((or) => {
            const combined = or.map((b) => b.text).join('   ');
            const first = or[0];
            return new Paragraph({
              alignment: imgOnLeft && first.x > 0.52 ? AlignmentType.RIGHT : AlignmentType.LEFT,
              spacing: { after: 50 },
              children: [
                new TextRun({
                  text: combined,
                  bold: first.bold || first.fontSize >= medianSize * 1.25,
                  italics: first.italic,
                  font: wordFontFor(first.fontFamily),
                  size: Math.max(16, Math.min(56, Math.round(first.fontSize * 2))),
                  color: first.color?.startsWith('#') ? first.color.slice(1) : '111827',
                }),
              ],
            });
          }),
        });
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              new TableRow({
                children: imgOnLeft ? [imgCell, textCell] : [textCell, imgCell],
              }),
            ],
          })
        );
        children.push(new Paragraph({ spacing: { after: 100 }, children: [] }));
        continue;
      }

      if (row.length >= 2) {
        const tableRows: typeof row[] = [];
        let maxCols = row.length;
        while (r < rows.length && rows[r].length >= 2) {
          const cur = rows[r].sort((a, b) => a.x - b.x);
          tableRows.push(cur);
          if (cur.length > maxCols) maxCols = cur.length;
          r += 1;
        }
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: tableRows.map(
              (tr, trIdx) =>
                new TableRow({
                  children: Array.from({ length: maxCols }, (_, cIdx) => {
                    const cellBlk = tr[cIdx];
                    return new TableCell({
                      width: { size: Math.floor(100 / maxCols), type: WidthType.PERCENTAGE },
                      shading: trIdx === 0 && tableRows.length > 2 ? { fill: 'EFF6FF' } : undefined,
                      borders: cellBorder,
                      children: [
                        new Paragraph({
                          spacing: { before: 40, after: 40 },
                          children: [
                            new TextRun({
                              text: cellBlk?.text || '',
                              bold: cellBlk?.bold || (trIdx === 0 && tableRows.length > 2),
                              italics: cellBlk?.italic,
                              font: wordFontFor(cellBlk?.fontFamily || 'Helvetica'),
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
      const gapAfterPt = nextRow ? Math.max(0, (nextRow[0].y - (blk.y + blk.h)) * disp.height) : 10;
      const isH1 = blk.fontSize >= medianSize * 1.75;
      const isH2 = !isH1 && blk.fontSize >= medianSize * 1.3;
      const isBullet = /^[•*\-–]\s+/.test(blk.text);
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
            before: isH1 ? 160 : isH2 ? 120 : 0,
            after: Math.min(240, Math.max(40, Math.round(gapAfterPt * 14))),
          },
          children: [
            new TextRun({
              text: isBullet ? blk.text.replace(/^[•*\-–]\s+/, '') : blk.text,
              bold: blk.bold || isH1 || isH2,
              italics: blk.italic,
              font: wordFontFor(blk.fontFamily),
              size: Math.max(16, Math.min(72, Math.round(blk.fontSize * 2))),
              color: blk.color?.startsWith('#') ? blk.color.slice(1) : '111827',
            }),
          ],
        })
      );
      r += 1;
    }

    // Flush remaining images below all text (e.g., signatures, stamps, footers!)
    flushImagesAbove(2);
  }

  const doc = new Document({
    title,
    creator: 'Ultimate PDF Studio',
    sections: [
      {
        properties: {
          page: { margin: { top: 680, right: 680, bottom: 680, left: 680 } },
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
