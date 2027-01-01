import QRCode from 'qrcode';
import JsBarcode from 'jsbarcode';
import { PDFDocument } from 'pdf-lib';
import type { OcrPageResult, PageModel, PdfMetadata } from '../types/pdf';
import { dataUrlToBytes, getDisplayDimensions } from './helpers';
import { buildExportPdfBytes, renderPageToCanvas } from './pdfEngine';

/**
 * Generate a crisp scannable QR code PNG data URL.
 */
export async function generateQrPng(value: string, color = '#1a1917'): Promise<string> {
  return QRCode.toDataURL(value || 'https://github.com/shethgaurang/folio-pdf', {
    margin: 1,
    width: 420,
    color: { dark: color, light: '#ffffff' },
  });
}

/**
 * Generate a crisp scannable CODE128 barcode PNG data URL.
 */
export function generateBarcodePng(value: string, color = '#1a1917'): string {
  const canvas = document.createElement('canvas');
  JsBarcode(canvas, value || 'INV-2027-001', {
    format: 'CODE128',
    lineColor: color,
    background: '#ffffff',
    width: 2.2,
    height: 72,
    displayValue: true,
    fontSize: 14,
    margin: 10,
  });
  return canvas.toDataURL('image/png');
}

/**
 * Compute real cryptographic SHA-256 hash of a PDF byte buffer via Web Crypto API.
 */
export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const buf = new Uint8Array(bytes.length);
  buf.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Compress a PDF locally by re-encoding rendered pages to optimized JPEG streams
 * and stripping unneeded metadata. Reports accurate before/after byte sizes.
 */
export async function compressPdfLocally(
  pages: PageModel[],
  sources: Map<string, Uint8Array>,
  scale: number,
  jpegQuality: number,
  stripMetadata: boolean,
  onProgress?: (pct: number, label: string) => void,
  signal?: { cancelled: boolean }
): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  for (let i = 0; i < pages.length; i += 1) {
    if (signal?.cancelled) throw new Error('Compression cancelled.');
    onProgress?.(i / Math.max(pages.length, 1), `Optimizing page ${i + 1} of ${pages.length}…`);
    const p = pages[i];
    const disp = getDisplayDimensions(p);
    const canvas = document.createElement('canvas');
    await renderPageToCanvas(p, sources, canvas, scale, { dpr: 1 });
    const dataUrl = canvas.toDataURL('image/jpeg', jpegQuality);
    const jpgBytes = dataUrlToBytes(dataUrl);
    const embedded = await out.embedJpg(jpgBytes);
    const outPage = out.addPage([disp.width, disp.height]);
    outPage.drawImage(embedded, { x: 0, y: 0, width: disp.width, height: disp.height });
  }
  if (!stripMetadata) {
    out.setProducer('Ultimate PDF Studio');
  }
  onProgress?.(1, 'Finalizing compressed PDF…');
  return out.save({ useObjectStreams: true });
}

/**
 * TRUE permanent redaction export: any page containing a `redact` box is rasterized
 * at 2.2× resolution AFTER burning the solid black rectangle, permanently destroying
 * the underlying PDF text bytes and objects on that page so text can never be recovered.
 */
export async function exportWithPermanentRedaction(
  pages: PageModel[],
  sources: Map<string, Uint8Array>,
  ocrResults: Record<string, OcrPageResult>,
  metadata: PdfMetadata,
  stripMetadata: boolean
): Promise<{ bytes: Uint8Array; redactedPages: number }> {
  // First build normal PDF with annotations & black boxes burned on top
  const interimBytes = await buildExportPdfBytes(pages, sources, ocrResults, {
    filename: 'redacted.pdf',
    flattenForms: true,
    includeOcrLayer: false,
    includeNotesAsStamps: false,
    pageRange: '',
    watermarkEnabled: false,
    watermarkText: '',
    watermarkColor: '#c94a29',
    watermarkOpacity: 0.2,
    watermarkSize: 48,
    headerFooterEnabled: false,
    headerText: '',
    footerText: '',
    showPageNumbers: false,
    pageNumberPos: 'bottom-right',
    metadata: stripMetadata ? { title: '', author: '', subject: '', keywords: '' } : metadata,
  });

  const redactedSet = new Set(
    pages
      .map((p, idx) => (p.annotations.some((a) => a.type === 'redact') ? idx : -1))
      .filter((i) => i >= 0)
  );
  if (redactedSet.size === 0 && !stripMetadata) {
    return { bytes: interimBytes, redactedPages: 0 };
  }

  const outDoc = await PDFDocument.create();
  const interimDoc = await PDFDocument.load(interimBytes);

  // Dynamically render redacted pages via pdf.js to permanently destroy text streams
  const pdfjs = await import('pdfjs-dist');
  const copy = new Uint8Array(interimBytes.length);
  copy.set(interimBytes);
  const task = pdfjs.getDocument({ data: copy });
  const renderDoc = await task.promise;

  try {
    for (let i = 0; i < interimDoc.getPageCount(); i += 1) {
      if (redactedSet.has(i)) {
        const pg = await renderDoc.getPage(i + 1);
        const vp = pg.getViewport({ scale: 2.0 });
        const baseVp = pg.getViewport({ scale: 1 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(vp.width);
        canvas.height = Math.round(vp.height);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await pg.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
          const pngBytes = dataUrlToBytes(canvas.toDataURL('image/png'));
          const img = await outDoc.embedPng(pngBytes);
          const outPage = outDoc.addPage([baseVp.width, baseVp.height]);
          outPage.drawImage(img, { x: 0, y: 0, width: baseVp.width, height: baseVp.height });
        }
      } else {
        const [copied] = await outDoc.copyPages(interimDoc, [i]);
        outDoc.addPage(copied);
      }
    }
  } finally {
    await renderDoc.cleanup().catch(() => undefined);
    await task.destroy().catch(() => undefined);
  }

  if (!stripMetadata) {
    if (metadata.title) outDoc.setTitle(metadata.title);
    if (metadata.author) outDoc.setAuthor(metadata.author);
    outDoc.setProducer('Ultimate PDF Studio');
  }

  return { bytes: await outDoc.save(), redactedPages: redactedSet.size };
}

/**
 * Scan cleanup / image enhancement for OCR & scanned documents.
 */
export function enhanceCanvasForScan(
  source: HTMLCanvasElement,
  opts: { grayscale?: boolean; contrast?: number; threshold?: number }
): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = source.width;
  out.height = source.height;
  const ctx = out.getContext('2d');
  if (!ctx) return source;
  ctx.drawImage(source, 0, 0);
  const imgData = ctx.getImageData(0, 0, out.width, out.height);
  const d = imgData.data;
  const cFactor = opts.contrast ?? 1.25;

  for (let i = 0; i < d.length; i += 4) {
    let r = d[i];
    let g = d[i + 1];
    let b = d[i + 2];
    if (opts.grayscale || opts.threshold) {
      let lum = 0.299 * r + 0.587 * g + 0.114 * b;
      lum = (lum - 128) * cFactor + 128;
      if (opts.threshold) {
        lum = lum > opts.threshold ? 255 : 0;
      }
      r = g = b = Math.max(0, Math.min(255, lum));
    } else {
      r = Math.max(0, Math.min(255, (r - 128) * cFactor + 128));
      g = Math.max(0, Math.min(255, (g - 128) * cFactor + 128));
      b = Math.max(0, Math.min(255, (b - 128) * cFactor + 128));
    }
    d[i] = r;
    d[i + 1] = g;
    d[i + 2] = b;
  }
  ctx.putImageData(imgData, 0, 0);
  return out;
}

/**
 * Pixel-level visual comparison overlay between two rendered PDF page canvases.
 * Great for comparing revised contracts, invoices, and engineering PDF drawings.
 */
export function buildPixelDiffCanvas(
  canvasA: HTMLCanvasElement,
  canvasB: HTMLCanvasElement,
  sensitivity = 28
): { diffCanvas: HTMLCanvasElement; changePercent: number } {
  const w = Math.max(canvasA.width, canvasB.width, 1);
  const h = Math.max(canvasA.height, canvasB.height, 1);

  const norm = (src: HTMLCanvasElement) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(src, 0, 0);
    return ctx.getImageData(0, 0, w, h).data;
  };

  const a = norm(canvasA);
  const b = norm(canvasB);
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const d = img.data;

  let changed = 0;
  const total = w * h;

  for (let i = 0; i < d.length; i += 4) {
    const dr = Math.abs(a[i] - b[i]);
    const dg = Math.abs(a[i + 1] - b[i + 1]);
    const db = Math.abs(a[i + 2] - b[i + 2]);
    if (dr + dg + db > sensitivity * 2.2) {
      changed += 1;
      // Vivid vermilion highlight for changed pixels
      d[i] = 201;
      d[i + 1] = 48;
      d[i + 2] = 44;
      d[i + 3] = 235;
    } else {
      // Muted grayscale background so diffs pop immediately
      const lum = Math.round((b[i] + b[i + 1] + b[i + 2]) / 3);
      const faded = Math.round(255 - (255 - lum) * 0.35);
      d[i] = faded;
      d[i + 1] = faded;
      d[i + 2] = faded;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return {
    diffCanvas: out,
    changePercent: Math.round((changed / Math.max(total, 1)) * 10000) / 100,
  };
}

/**
 * Simple clean line-by-line text diff between two documents.
 */
export function computeLineDiff(
  textA: string,
  textB: string
): { kind: 'same' | 'added' | 'removed'; text: string }[] {
  const aLines = textA.split('\n').map((l) => l.trimEnd());
  const bLines = textB.split('\n').map((l) => l.trimEnd());
  const setA = new Set(aLines);
  const setB = new Set(bLines);
  const out: { kind: 'same' | 'added' | 'removed'; text: string }[] = [];
  const max = Math.max(aLines.length, bLines.length);

  for (let i = 0; i < max; i += 1) {
    const la = aLines[i];
    const lb = bLines[i];
    if (la === lb && la !== undefined) {
      out.push({ kind: 'same', text: la });
    } else {
      if (la !== undefined && !setB.has(la)) {
        out.push({ kind: 'removed', text: la });
      } else if (la !== undefined && la !== lb) {
        out.push({ kind: 'same', text: la });
      }
      if (lb !== undefined && !setA.has(lb)) {
        out.push({ kind: 'added', text: lb });
      }
    }
  }
  return out;
}
