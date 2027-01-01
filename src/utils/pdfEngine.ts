import * as pdfjsLib from 'pdfjs-dist';
import JSZip from 'jszip';
import {
  PDFDocument,
  StandardFonts,
  degrees,
  rgb,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';
import type {
  AnnotationItem,
  BlankPageStyle,
  DocTemplateType,
  EditableTextBlock,
  ExportOptions,
  ExternalPdfPageThumb,
  FontFamilyKey,
  OcrPageResult,
  PageModel,
  PageSizeKey,
  PdfMetadata,
} from '../types/pdf';
import {
  dataUrlToBytes,
  ensurePdfExt,
  getDisplayDimensions,
  getEffectiveRotation,
  hexToRgb01,
  PAGE_SIZES,
  parsePageRange,
  safeFileStem,
  uid,
} from './helpers';

pdfjsLib.GlobalWorkerOptions.workerSrc = `${import.meta.env.BASE_URL}pdf.worker.min.mjs`;

// Cache loaded PDF.js tasks and document proxies by sourceId to keep rendering instantaneous
const pdfJsCache = new Map<
  string,
  { task: pdfjsLib.PDFDocumentLoadingTask; doc: pdfjsLib.PDFDocumentProxy }
>();

export function clearPdfCache(sourceId?: string): void {
  if (sourceId) {
    const entry = pdfJsCache.get(sourceId);
    if (entry) {
      entry.doc.cleanup().catch(() => undefined);
      entry.task.destroy().catch(() => undefined);
      pdfJsCache.delete(sourceId);
    }
    return;
  }
  for (const entry of pdfJsCache.values()) {
    entry.doc.cleanup().catch(() => undefined);
    entry.task.destroy().catch(() => undefined);
  }
  pdfJsCache.clear();
}

export async function getPdfJsDoc(
  sourceId: string,
  bytes: Uint8Array
): Promise<pdfjsLib.PDFDocumentProxy> {
  const cached = pdfJsCache.get(sourceId);
  if (cached) return cached.doc;
  // Pass a copy because pdf.js transfers/detaches the ArrayBuffer to the worker
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  const task = pdfjsLib.getDocument({ data: copy });
  const doc = await task.promise;
  pdfJsCache.set(sourceId, { task, doc });
  return doc;
}

/**
 * Load a PDF from bytes into PageModel[] plus initial metadata.
 */
export async function loadPdfSource(
  sourceId: string,
  bytes: Uint8Array,
  labelPrefix?: string
): Promise<{ pages: PageModel[]; metadata: Partial<PdfMetadata> }> {
  const pdfDoc = await getPdfJsDoc(sourceId, bytes);
  const pages: PageModel[] = [];

  for (let i = 1; i <= pdfDoc.numPages; i += 1) {
    const p = await pdfDoc.getPage(i);
    const vp = p.getViewport({ scale: 1, rotation: 0 });
    pages.push({
      id: uid('pg'),
      sourceId,
      sourcePageIndex: i - 1,
      width: vp.width,
      height: vp.height,
      baseRotation: ((p.rotate || 0) % 360 + 360) % 360,
      userRotation: 0,
      annotations: [],
      label: labelPrefix,
    });
  }

  let metadata: Partial<PdfMetadata> = {};
  try {
    const meta = await pdfDoc.getMetadata();
    const info = (meta.info || {}) as Record<string, unknown>;
    metadata = {
      title: typeof info.Title === 'string' ? info.Title : '',
      author: typeof info.Author === 'string' ? info.Author : '',
      subject: typeof info.Subject === 'string' ? info.Subject : '',
      keywords: typeof info.Keywords === 'string' ? info.Keywords : '',
    };
  } catch {
    // Metadata optional
  }

  return { pages, metadata };
}

/**
 * Render an external PDF's pages as small preview thumbnails for the Insert Page modal.
 */
export async function renderExternalPdfThumbs(
  bytes: Uint8Array,
  maxPages = 60
): Promise<ExternalPdfPageThumb[]> {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  const task = pdfjsLib.getDocument({ data: copy });
  const doc = await task.promise;
  const thumbs: ExternalPdfPageThumb[] = [];
  const count = Math.min(doc.numPages, maxPages);

  for (let i = 1; i <= count; i += 1) {
    const page = await doc.getPage(i);
    const baseVp = page.getViewport({ scale: 1 });
    const scale = 150 / Math.max(baseVp.width, 1);
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(vp.width));
    canvas.height = Math.max(1, Math.round(vp.height));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
    }
    thumbs.push({
      pageIndex: i - 1,
      dataUrl: canvas.toDataURL('image/jpeg', 0.78),
      width: baseVp.width,
      height: baseVp.height,
    });
  }
  await doc.cleanup().catch(() => undefined);
  await task.destroy().catch(() => undefined);
  return thumbs;
}

/**
 * Draw blank/lined/grid/dot paper pattern onto a 2D canvas.
 */
function drawPaperPattern(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  style: BlankPageStyle,
  bgColor: string,
  scale: number
): void {
  ctx.fillStyle = bgColor || '#ffffff';
  ctx.fillRect(0, 0, width, height);
  if (style === 'blank') return;

  const step = Math.max(10, 24 * scale);
  ctx.save();
  if (style === 'lined') {
    ctx.strokeStyle = '#dbe4ef';
    ctx.lineWidth = Math.max(0.6, 0.75 * scale);
    const marginTop = 64 * scale;
    for (let y = marginTop; y < height - 28 * scale; y += step) {
      ctx.beginPath();
      ctx.moveTo(36 * scale, y);
      ctx.lineTo(width - 36 * scale, y);
      ctx.stroke();
    }
    // Subtle vertical margin rule
    ctx.strokeStyle = '#f0b8b0';
    ctx.beginPath();
    ctx.moveTo(64 * scale, 0);
    ctx.lineTo(64 * scale, height);
    ctx.stroke();
  } else if (style === 'grid') {
    ctx.strokeStyle = '#e5e7eb';
    ctx.lineWidth = Math.max(0.5, 0.6 * scale);
    for (let x = step; x < width; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = step; y < height; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
  } else if (style === 'dots') {
    ctx.fillStyle = '#c8c5bc';
    const r = Math.max(0.8, 1.15 * scale);
    for (let x = step; x < width - step * 0.4; x += step) {
      for (let y = step; y < height - step * 0.4; y += step) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

/**
 * Render a single PageModel onto an HTMLCanvasElement.
 */
export async function renderPageToCanvas(
  page: PageModel,
  sources: Map<string, Uint8Array>,
  canvas: HTMLCanvasElement,
  scale: number,
  options?: { dpr?: number; includeAnnotations?: boolean }
): Promise<{ cssWidth: number; cssHeight: number }> {
  const dpr = options?.dpr ?? Math.min(window.devicePixelRatio || 1, 2);
  const { width: dispW, height: dispH } = getDisplayDimensions(page);
  const cssWidth = Math.max(1, Math.round(dispW * scale));
  const cssHeight = Math.max(1, Math.round(dispH * scale));
  const pixelW = Math.max(1, Math.round(cssWidth * dpr));
  const pixelH = Math.max(1, Math.round(cssHeight * dpr));

  canvas.width = pixelW;
  canvas.height = pixelH;
  canvas.style.width = `${cssWidth}px`;
  canvas.style.height = `${cssHeight}px`;

  const ctx = canvas.getContext('2d');
  if (!ctx) return { cssWidth, cssHeight };

  ctx.fillStyle = page.bgColor || '#ffffff';
  ctx.fillRect(0, 0, pixelW, pixelH);

  if (page.sourceId === '__blank__') {
    drawPaperPattern(
      ctx,
      pixelW,
      pixelH,
      page.blankStyle || 'blank',
      page.bgColor || '#ffffff',
      scale * dpr
    );
  } else if (page.sourceId === '__image__' && page.imageDataUrl) {
    await drawImagePageToCtx(ctx, page, pixelW, pixelH);
  } else {
    const bytes = sources.get(page.sourceId);
    if (bytes) {
      const pdfDoc = await getPdfJsDoc(page.sourceId, bytes);
      const pdfPage = await pdfDoc.getPage(page.sourcePageIndex + 1);
      const rot = getEffectiveRotation(page);
      const vp = pdfPage.getViewport({ scale: scale * dpr, rotation: rot });
      await pdfPage.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
    }
  }

  return { cssWidth, cssHeight };
}

async function drawImagePageToCtx(
  ctx: CanvasRenderingContext2D,
  page: PageModel,
  pixelW: number,
  pixelH: number
): Promise<void> {
  if (!page.imageDataUrl) return;
  const img = await loadHtmlImage(page.imageDataUrl);
  const rot = getEffectiveRotation(page);
  ctx.save();
  ctx.fillStyle = page.bgColor || '#ffffff';
  ctx.fillRect(0, 0, pixelW, pixelH);
  ctx.translate(pixelW / 2, pixelH / 2);
  ctx.rotate((rot * Math.PI) / 180);
  const drawW = rot === 90 || rot === 270 ? pixelH : pixelW;
  const drawH = rot === 90 || rot === 270 ? pixelW : pixelH;
  const scale = Math.min(drawW / img.naturalWidth, drawH / img.naturalHeight);
  const w = img.naturalWidth * scale;
  const h = img.naturalHeight * scale;
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  ctx.restore();
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = src;
  });
}

/**
 * Extract native selectable text from a PDF page via pdf.js.
 */
export async function extractNativeTextFromPage(
  page: PageModel,
  sources: Map<string, Uint8Array>
): Promise<string> {
  if (page.sourceId === '__blank__' || page.sourceId === '__image__') return '';
  const bytes = sources.get(page.sourceId);
  if (!bytes) return '';
  const pdfDoc = await getPdfJsDoc(page.sourceId, bytes);
  const pdfPage = await pdfDoc.getPage(page.sourcePageIndex + 1);
  const content = await pdfPage.getTextContent();
  const parts: string[] = [];
  let lastY: number | null = null;
  for (const item of content.items) {
    if (!('str' in item)) continue;
    const tx = item.transform as number[];
    const y = tx ? tx[5] : 0;
    if (lastY !== null && Math.abs(y - lastY) > 6) {
      parts.push('\n');
    } else if (lastY !== null && parts.length > 0 && !parts[parts.length - 1].endsWith(' ')) {
      parts.push(' ');
    }
    parts.push(item.str);
    lastY = y;
  }
  return parts.join('').replace(/[ \t]+\n/g, '\n').trim();
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function mapPdfFontStyle(rawFontName: string): { family: FontFamilyKey; bold: boolean; italic: boolean } {
  const n = (rawFontName || '').toLowerCase();
  const bold = /bold|black|heavy|semibold|demi|medi|-b\b|_b\b|\+b\b|bd\b/.test(n);
  const italic = /italic|oblique|slant|-i\b|_i\b|it\b/.test(n);
  let family: FontFamilyKey = 'Helvetica';
  if (/courier|mono|consolas|menlo|fixed|code|typewriter/.test(n)) {
    family = 'Courier';
  } else if (/sans-serif|helvetica|arial|inter|roboto|calibri|verdana|tahoma|liberation\s*sans|segoe|noto\s*sans|open\s*sans|dejavu\s*sans/.test(n)) {
    family = 'Helvetica';
  } else if (/times|georgia|garamond|palatino|cambria|minion|baskerville|century|didot|bookman|book\s*antiqua|(?:liberation|dejavu|noto|source|pt|droid)\s*serif/.test(n)) {
    family = 'TimesRoman';
  }
  return { family, bold, italic };
}

/**
 * Sample the actual background color (around box edges) and ink color (most contrasting pixels)
 * from a rendered PDF canvas so in-place text edits blend seamlessly into white, tinted, or dark areas.
 */
export function sampleCanvasTextColors(
  canvas: HTMLCanvasElement,
  nx: number,
  ny: number,
  nw: number,
  nh: number
): { bgColor: string; fgColor: string } {
  const ctx = canvas.getContext('2d');
  if (!ctx || canvas.width === 0 || canvas.height === 0) {
    return { bgColor: '#ffffff', fgColor: '#1a1917' };
  }
  const cw = canvas.width;
  const ch = canvas.height;
  const x0 = Math.max(0, Math.floor(nx * cw) - 2);
  const y0 = Math.max(0, Math.floor(ny * ch) - 2);
  const x1 = Math.min(cw - 1, Math.ceil((nx + nw) * cw) + 2);
  const y1 = Math.min(ch - 1, Math.ceil((ny + nh) * ch) + 2);
  const rw = Math.max(1, x1 - x0);
  const rh = Math.max(1, y1 - y0);

  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(x0, y0, rw, rh).data;
  } catch {
    return { bgColor: '#ffffff', fgColor: '#1a1917' };
  }

  // Sample border perimeter pixels to detect background color accurately via median
  const bgR: number[] = [];
  const bgG: number[] = [];
  const bgB: number[] = [];
  const pushPx = (px: number, py: number) => {
    const idx = (py * rw + px) * 4;
    bgR.push(data[idx]);
    bgG.push(data[idx + 1]);
    bgB.push(data[idx + 2]);
  };
  for (let px = 0; px < rw; px += Math.max(1, Math.floor(rw / 18))) {
    pushPx(px, 0);
    pushPx(px, rh - 1);
  }
  for (let py = 0; py < rh; py += Math.max(1, Math.floor(rh / 8))) {
    pushPx(0, py);
    pushPx(rw - 1, py);
  }
  const median = (arr: number[]) => {
    if (arr.length === 0) return 255;
    const s = [...arr].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  };
  const br = median(bgR);
  const bg = median(bgG);
  const bb = median(bgB);

  // Pick the most contrasting ink cluster from interior pixels
  let bestDist = 0;
  let fr = 26;
  let fg = 25;
  let fb = 23;
  const step = Math.max(1, Math.floor((rw * rh) / 600));
  for (let i = 0; i < rw * rh; i += step) {
    const idx = i * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const dist = Math.abs(r - br) + Math.abs(g - bg) + Math.abs(b - bb);
    if (dist > bestDist && dist > 60) {
      bestDist = dist;
      fr = r;
      fg = g;
      fb = b;
    }
  }

  return {
    bgColor: rgbToHex(br, bg, bb),
    fgColor: bestDist > 60 ? rgbToHex(fr, fg, fb) : br + bg + bb < 360 ? '#ffffff' : '#1a1917',
  };
}

/**
 * Extract positioned, grouped editable text lines from a PDF page for in-place Edit Text mode.
 */
export async function extractEditableTextBlocks(
  page: PageModel,
  sources: Map<string, Uint8Array>
): Promise<EditableTextBlock[]> {
  if (page.sourceId === '__blank__' || page.sourceId === '__image__') return [];
  const bytes = sources.get(page.sourceId);
  if (!bytes) return [];

  const pdfDoc = await getPdfJsDoc(page.sourceId, bytes);
  const pdfPage = await pdfDoc.getPage(page.sourcePageIndex + 1);
  const rot = getEffectiveRotation(page);
  const vp = pdfPage.getViewport({ scale: 1, rotation: rot });
  const dispW = Math.max(vp.width, 1);
  const dispH = Math.max(vp.height, 1);
  const content = await pdfPage.getTextContent();
  const styles = (content.styles || {}) as Record<string, { fontFamily?: string }>;

  interface RawGlyph {
    str: string;
    x: number;
    y: number; // top-down px
    w: number;
    h: number;
    fontSize: number;
    fontName: string;
    baselineY: number;
  }

  const raw: RawGlyph[] = [];
  for (const item of content.items) {
    if (!('str' in item) || !item.str || !item.str.trim()) continue;
    const tx = pdfjsLib.Util.transform(vp.transform, item.transform as number[]);
    const fontSize = Math.max(5, Math.hypot(tx[2], tx[3]) || item.height || 12);
    const width = Math.max(2, item.width || fontSize * 0.5 * item.str.length);
    const height = Math.max(fontSize * 1.12, item.height || fontSize);
    const baselineY = tx[5];
    const x = tx[4];
    const y = baselineY - fontSize * 0.88;

    const styleObj = styles[item.fontName];
    let realFontName = '';
    try {
      const obj = pdfPage.commonObjs.has(item.fontName)
        ? (pdfPage.commonObjs.get(item.fontName) as { name?: string; loadedName?: string; bold?: boolean; italic?: boolean; black?: boolean } | undefined)
        : undefined;
      if (obj) {
        realFontName = [
          obj.name || '',
          obj.loadedName || '',
          obj.bold || obj.black ? 'Bold' : '',
          obj.italic ? 'Italic' : '',
        ].filter(Boolean).join(' ');
      }
    } catch {
      // Ignore if font object not loaded
    }
    const resolvedFont = `${realFontName} ${item.fontName || ''} ${styleObj?.fontFamily || ''}`;

    raw.push({
      str: item.str,
      x,
      y,
      w: width,
      h: height,
      fontSize,
      fontName: resolvedFont,
      baselineY,
    });
  }

  // Sort top-to-bottom, left-to-right
  raw.sort((a, b) => {
    const dy = a.baselineY - b.baselineY;
    if (Math.abs(dy) > Math.min(a.fontSize, b.fontSize) * 0.45) return dy;
    return a.x - b.x;
  });

  // Group into natural editable lines (same baseline + reasonable gap + similar size)
  const grouped: RawGlyph[][] = [];
  for (const g of raw) {
    const current = grouped[grouped.length - 1];
    if (!current) {
      grouped.push([g]);
      continue;
    }
    const last = current[current.length - 1];
    const sameBaseline = Math.abs(g.baselineY - last.baselineY) <= Math.min(g.fontSize, last.fontSize) * 0.45;
    const sameSize = Math.abs(g.fontSize - last.fontSize) <= Math.max(2.2, last.fontSize * 0.22);
    const gap = g.x - (last.x + last.w);
    const reasonableGap = gap >= -g.fontSize * 0.6 && gap <= Math.max(22, g.fontSize * 2.1);

    if (sameBaseline && sameSize && reasonableGap) {
      current.push(g);
    } else {
      grouped.push([g]);
    }
  }

  return grouped.map((items, idx) => {
    let text = '';
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i];
      if (i > 0) {
        const prev = items[i - 1];
        const gap = it.x - (prev.x + prev.w);
        if (gap > it.fontSize * 0.16 && !text.endsWith(' ') && !it.str.startsWith(' ')) {
          text += ' ';
        }
      }
      text += it.str;
    }
    const minX = Math.min(...items.map((it) => it.x));
    const maxX = Math.max(...items.map((it) => it.x + it.w));
    const minY = Math.min(...items.map((it) => it.y));
    const maxY = Math.max(...items.map((it) => it.y + it.h));
    const avgSize = items.reduce((s, it) => s + it.fontSize, 0) / items.length;
    const firstStyle = mapPdfFontStyle(items[0].fontName);

    const padX = 2;
    const padY = 1.5;
    return {
      id: `${page.id}_blk_${idx}`,
      text: text.trim(),
      x: Math.max(0, (minX - padX) / dispW),
      y: Math.max(0, (minY - padY) / dispH),
      w: Math.min(1, (maxX - minX + padX * 2) / dispW),
      h: Math.min(1, (maxY - minY + padY * 2) / dispH),
      fontSize: Math.round(avgSize * 10) / 10,
      fontFamily: firstStyle.family,
      bold: firstStyle.bold,
      italic: firstStyle.italic,
      color: '#1a1917',
      bgColor: '#ffffff',
    };
  });
}

export interface ExtractedPdfImage {
  id: string;
  pngBytes: Uint8Array;
  x: number; // 0..1 normalized to displayed page width
  y: number; // 0..1 normalized to displayed page height
  w: number;
  h: number;
  pixelW: number;
  pixelH: number;
}

function imageObjectToPngBytes(imgObj: unknown): { pngBytes: Uint8Array; pixelW: number; pixelH: number } | null {
  if (!imgObj || typeof imgObj !== 'object') return null;
  const obj = imgObj as {
    bitmap?: ImageBitmap;
    width?: number;
    height?: number;
    data?: Uint8ClampedArray | Uint8Array;
    kind?: number;
  };

  if (obj.bitmap) {
    const bmp = obj.bitmap;
    const c = document.createElement('canvas');
    c.width = bmp.width;
    c.height = bmp.height;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bmp, 0, 0);
    return { pngBytes: dataUrlToBytes(c.toDataURL('image/png')), pixelW: bmp.width, pixelH: bmp.height };
  }

  if (typeof HTMLCanvasElement !== 'undefined' && imgObj instanceof HTMLCanvasElement) {
    return {
      pngBytes: dataUrlToBytes(imgObj.toDataURL('image/png')),
      pixelW: imgObj.width,
      pixelH: imgObj.height,
    };
  }

  if (typeof HTMLImageElement !== 'undefined' && imgObj instanceof HTMLImageElement) {
    const w = imgObj.naturalWidth || imgObj.width;
    const h = imgObj.naturalHeight || imgObj.height;
    if (!w || !h) return null;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d')?.drawImage(imgObj, 0, 0, w, h);
    return { pngBytes: dataUrlToBytes(c.toDataURL('image/png')), pixelW: w, pixelH: h };
  }

  if (obj.data && obj.width && obj.height) {
    const w = obj.width;
    const h = obj.height;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    const imgData = ctx.createImageData(w, h);
    const dst = imgData.data;
    const src = obj.data;
    const total = w * h;
    if (src.length === total * 4) {
      dst.set(src);
    } else if (src.length === total * 3) {
      for (let i = 0; i < total; i += 1) {
        dst[i * 4] = src[i * 3];
        dst[i * 4 + 1] = src[i * 3 + 1];
        dst[i * 4 + 2] = src[i * 3 + 2];
        dst[i * 4 + 3] = 255;
      }
    } else if (src.length === total) {
      for (let i = 0; i < total; i += 1) {
        dst[i * 4] = src[i];
        dst[i * 4 + 1] = src[i];
        dst[i * 4 + 2] = src[i];
        dst[i * 4 + 3] = 255;
      }
    } else if (obj.kind === 1) {
      // 1-bpp grayscale mask
      for (let i = 0; i < total; i += 1) {
        const byte = src[i >> 3] ?? 0;
        const bit = (byte >> (7 - (i & 7))) & 1;
        const val = bit ? 255 : 0;
        dst[i * 4] = val;
        dst[i * 4 + 1] = val;
        dst[i * 4 + 2] = val;
        dst[i * 4 + 3] = 255;
      }
    } else {
      return null;
    }
    ctx.putImageData(imgData, 0, 0);
    return { pngBytes: dataUrlToBytes(c.toDataURL('image/png')), pixelW: w, pixelH: h };
  }

  return null;
}

function resolvePdfObj(objs: { get: (id: string, cb?: (v: unknown) => void) => unknown }, id: string): Promise<unknown> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: unknown) => {
      if (!settled) {
        settled = true;
        resolve(val);
      }
    };
    const timer = setTimeout(() => finish(null), 1200);
    try {
      const direct = objs.get(id, (val) => {
        clearTimeout(timer);
        finish(val);
      });
      if (direct) {
        clearTimeout(timer);
        finish(direct);
      }
    } catch {
      clearTimeout(timer);
      finish(null);
    }
  });
}

/**
 * Extract all embedded logos, photos, and raster images from a PDF page
 * along with their exact normalized bounding boxes on the displayed page.
 */
export async function extractPdfPageImages(
  page: PageModel,
  sources: Map<string, Uint8Array>
): Promise<ExtractedPdfImage[]> {
  const results: ExtractedPdfImage[] = [];
  const byteFingerprint = (arr: Uint8Array): string => {
    let h = 2166136261 >>> 0;
    const step = Math.max(1, Math.floor(arr.length / 256));
    for (let k = 0; k < arr.length; k += step) {
      h ^= arr[k];
      h = Math.imul(h, 16777619) >>> 0;
    }
    return `${arr.length}_${h.toString(16)}`;
  };
  const metaById = new Map<string, { fp: string; objName: string }>();

  // 1. Also include any images/signatures added inside the PDF Editor
  for (const annot of page.annotations) {
    if ((annot.type === 'image' || annot.type === 'signature') && annot.dataUrl) {
      try {
        const pngBytes = dataUrlToBytes(annot.dataUrl);
        results.push({
          id: annot.id,
          pngBytes,
          x: annot.x,
          y: annot.y,
          w: annot.w,
          h: annot.h,
          pixelW: Math.max(120, Math.round(annot.w * 600)),
          pixelH: Math.max(60, Math.round(annot.h * 800)),
        });
        metaById.set(annot.id, { fp: byteFingerprint(pngBytes), objName: `annot_${annot.id}` });
      } catch {
        // Skip invalid annotation image
      }
    }
  }

  // Image-only page (created from an uploaded photo/scan)
  if (page.sourceId === '__image__' && page.imageDataUrl) {
    try {
      results.push({
        id: `${page.id}_fullimg`,
        pngBytes: dataUrlToBytes(page.imageDataUrl),
        x: 0.03,
        y: 0.03,
        w: 0.94,
        h: 0.94,
        pixelW: 800,
        pixelH: 1000,
      });
    } catch {
      // Ignore
    }
    return results;
  }

  if (page.sourceId === '__blank__') return results;
  const bytes = sources.get(page.sourceId);
  if (!bytes) return results;

  try {
    const pdfDoc = await getPdfJsDoc(page.sourceId, bytes);
    const pdfPage = await pdfDoc.getPage(page.sourcePageIndex + 1);
    const rot = getEffectiveRotation(page);
    const vp = pdfPage.getViewport({ scale: 1, rotation: rot });
    const dispW = Math.max(vp.width, 1);
    const dispH = Math.max(vp.height, 1);

    // Ensure all page image objects are decoded by rendering once to a tiny offscreen canvas
    const warmCanvas = document.createElement('canvas');
    warmCanvas.width = Math.max(1, Math.round(dispW * 0.5));
    warmCanvas.height = Math.max(1, Math.round(dispH * 0.5));
    const warmVp = pdfPage.getViewport({ scale: 0.5, rotation: rot });
    const warmCtx = warmCanvas.getContext('2d');
    if (warmCtx) {
      await pdfPage.render({ canvas: warmCanvas, canvasContext: warmCtx, viewport: warmVp }).promise;
    }

    const opList = await pdfPage.getOperatorList();
    const { OPS, Util } = pdfjsLib;

    const ctmStack: number[][] = [];
    let ctm: number[] = [1, 0, 0, 1, 0, 0];

    for (let i = 0; i < opList.fnArray.length; i += 1) {
      const fn = opList.fnArray[i];
      const args = opList.argsArray[i];

      if (fn === OPS.save) {
        ctmStack.push([...ctm]);
      } else if (fn === OPS.restore) {
        ctm = ctmStack.pop() || [1, 0, 0, 1, 0, 0];
      } else if (fn === OPS.transform && Array.isArray(args) && args.length >= 6) {
        ctm = Util.transform(ctm, args as number[]);
      } else if (fn === OPS.paintFormXObjectBegin) {
        // Always push stack even if args[0] is null/omitted so paintFormXObjectEnd stays balanced
        ctmStack.push([...ctm]);
        if (Array.isArray(args) && Array.isArray(args[0]) && args[0].length >= 6) {
          ctm = Util.transform(ctm, args[0] as number[]);
        }
      } else if (fn === OPS.paintFormXObjectEnd) {
        ctm = ctmStack.pop() || [1, 0, 0, 1, 0, 0];
      } else if (
        fn === OPS.paintImageXObject ||
        fn === OPS.paintInlineImageXObject ||
        fn === OPS.paintImageXObjectRepeat
      ) {
        let imgObj: unknown = null;
        let objName = '';
        if (fn === OPS.paintInlineImageXObject) {
          imgObj = args?.[0];
          objName = `inline_${i}`;
        } else if (args?.[0]) {
          objName = String(args[0]);
          imgObj =
            (await resolvePdfObj(pdfPage.objs, objName)) ||
            (await resolvePdfObj(pdfPage.commonObjs, objName));
        }

        const encoded = imageObjectToPngBytes(imgObj);
        if (!encoded) continue;

        // Transform the unit square corners through viewport * ctm to get exact bounding box
        const m = Util.transform(vp.transform, ctm);
        const corners = [
          [m[4], m[5]],
          [m[0] + m[4], m[1] + m[5]],
          [m[2] + m[4], m[3] + m[5]],
          [m[0] + m[2] + m[4], m[1] + m[3] + m[5]],
        ];
        const minX = Math.min(...corners.map((p) => p[0]));
        const maxX = Math.max(...corners.map((p) => p[0]));
        const minY = Math.min(...corners.map((p) => p[1]));
        const maxY = Math.max(...corners.map((p) => p[1]));
        const rw = maxX - minX;
        const rh = maxY - minY;

        // Skip tiny 1–3px spacer artifacts
        if (rw < 8 || rh < 8) continue;

        const fp = byteFingerprint(encoded.pngBytes);
        const cand: ExtractedPdfImage = {
          id: `${page.id}_img_${i}`,
          pngBytes: encoded.pngBytes,
          x: Math.max(0, minX / dispW),
          y: Math.max(0, minY / dispH),
          w: Math.min(1, rw / dispW),
          h: Math.min(1, rh / dispH),
          pixelW: encoded.pixelW,
          pixelH: encoded.pixelH,
        };

        // Deduplicate:
        // 1) Overlapping bounding boxes (IoU > 0.35 or close origin)
        // 2) Same PDF image XObject name drawn again on the same page (unless far-apart tiny icon)
        // 3) Identical PNG byte fingerprint (catches duplicate logo draws even at shifted Y/X!)
        const dupIdx = results.findIndex((ex) => {
          const ix0 = Math.max(ex.x, cand.x);
          const iy0 = Math.max(ex.y, cand.y);
          const ix1 = Math.min(ex.x + ex.w, cand.x + cand.w);
          const iy1 = Math.min(ex.y + ex.h, cand.y + cand.h);
          const iw = Math.max(0, ix1 - ix0);
          const ih = Math.max(0, iy1 - iy0);
          const inter = iw * ih;
          const areaA = ex.w * ex.h;
          const areaB = cand.w * cand.h;
          const union = Math.max(areaA + areaB - inter, 1e-6);
          const closeOrigin = Math.abs(ex.x - cand.x) < 0.035 && Math.abs(ex.y - cand.y) < 0.035;
          const exMeta = metaById.get(ex.id);
          const sameContent = Boolean(exMeta && exMeta.fp === fp);
          const sameObj = Boolean(exMeta && objName && !objName.startsWith('inline_') && exMeta.objName === objName);
          const isLogoSized = cand.w >= 0.08 || ex.w >= 0.08 || Math.abs(ex.y - cand.y) < 0.25;
          return inter / union > 0.35 || closeOrigin || (sameContent && isLogoSized) || (sameObj && isLogoSized);
        });

        if (dupIdx >= 0) {
          // Keep the higher-resolution image
          if (cand.pixelW * cand.pixelH > results[dupIdx].pixelW * results[dupIdx].pixelH) {
            metaById.delete(results[dupIdx].id);
            results[dupIdx] = cand;
            metaById.set(cand.id, { fp, objName });
          }
        } else {
          results.push(cand);
          metaById.set(cand.id, { fp, objName });
        }
      }
    }
  } catch {
    // Non-fatal; return any editor annotations collected above
  }

  return results;
}

export interface PdfGridLine {
  pos: number; // normalized y for hLine, normalized x for vLine
  start: number; // normalized x0 for hLine, y0 for vLine
  end: number; // normalized x1 for hLine, y1 for vLine
  color?: string; // 6-char hex without '#'
  thickness?: number; // points
}

export interface PdfFillRect {
  x: number; // normalized 0..1
  y: number;
  w: number;
  h: number;
  color: string; // 6-char hex without '#'
}

export interface PdfOuterFrame {
  left: number; // normalized 0..1
  top: number;
  right: number;
  bottom: number;
  color: string; // 6-char hex without '#'
  thickness: number; // points
}

export interface PdfTextSpan {
  text: string;
  x: number; // normalized 0..1
  y: number;
  w: number;
  h: number;
  baselineY: number;
  fontSize: number; // PDF points
  fontFamily: FontFamilyKey;
  bold: boolean;
  italic: boolean;
  color: string; // '#rrggbb'
}

function pdfOpColorToHex6(opName: 'rgb' | 'gray' | 'cmyk', args: unknown): string | null {
  if (!Array.isArray(args) || args.length === 0) return null;
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  if (opName === 'rgb') {
    if (typeof args[0] === 'string' && args[0].startsWith('#') && args[0].length >= 7) {
      return args[0].slice(1, 7).toLowerCase();
    }
    if (args.length >= 3) {
      const r = Number(args[0]);
      const g = Number(args[1]);
      const b = Number(args[2]);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        const scale = r <= 1 && g <= 1 && b <= 1 ? 255 : 1;
        return `${toHex(r * scale)}${toHex(g * scale)}${toHex(b * scale)}`;
      }
    }
  } else if (opName === 'gray') {
    const g = Number(args[0]);
    if (Number.isFinite(g)) {
      const v = g <= 1 ? g * 255 : g;
      const hx = toHex(v);
      return `${hx}${hx}${hx}`;
    }
  } else if (opName === 'cmyk' && args.length >= 4) {
    const c = Number(args[0]);
    const m = Number(args[1]);
    const y = Number(args[2]);
    const k = Number(args[3]);
    if ([c, m, y, k].every(Number.isFinite)) {
      return `${toHex(255 * (1 - c) * (1 - k))}${toHex(255 * (1 - m) * (1 - k))}${toHex(255 * (1 - y) * (1 - k))}`;
    }
  }
  return null;
}

function isNearWhiteHex6(hex6: string): boolean {
  const clean = hex6.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return r >= 249 && g >= 249 && b >= 249;
}

/**
 * Extract real horizontal & vertical vector border lines (both stroked paths AND thin filled rules),
 * shaded background rectangles, outer page frame borders, and unmerged style-split text spans
 * with real sampled ink colors for faithful PDF->DOCX reconstruction.
 */
export async function extractPdfPageGridAndSpans(
  page: PageModel,
  sources: Map<string, Uint8Array>
): Promise<{
  hLines: PdfGridLine[];
  vLines: PdfGridLine[];
  fillRects: PdfFillRect[];
  outerFrame: PdfOuterFrame | null;
  spans: PdfTextSpan[];
}> {
  if (page.sourceId === '__blank__' || page.sourceId === '__image__') {
    return { hLines: [], vLines: [], fillRects: [], outerFrame: null, spans: [] };
  }
  const bytes = sources.get(page.sourceId);
  if (!bytes) return { hLines: [], vLines: [], fillRects: [], outerFrame: null, spans: [] };

  const pdfDoc = await getPdfJsDoc(page.sourceId, bytes);
  const pdfPage = await pdfDoc.getPage(page.sourcePageIndex + 1);
  const rot = getEffectiveRotation(page);
  const vp = pdfPage.getViewport({ scale: 1, rotation: rot });
  const dispW = Math.max(vp.width, 1);
  const dispH = Math.max(vp.height, 1);

  const { OPS, Util } = pdfjsLib;
  const hLines: PdfGridLine[] = [];
  const vLines: PdfGridLine[] = [];
  const fillRects: PdfFillRect[] = [];
  let outerFrame: PdfOuterFrame | null = null;

  const pushSegment = (x0: number, y0: number, x1: number, y1: number, color = '1f2937', thickness = 0.75) => {
    if (isNearWhiteHex6(color)) return;
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    if (dy <= 2.2 && dx >= 10) {
      const a = Math.min(x0, x1) / dispW;
      const b = Math.max(x0, x1) / dispW;
      const py = ((y0 + y1) / 2) / dispH;
      if (py >= 0 && py <= 1) {
        hLines.push({ pos: py, start: Math.max(0, a), end: Math.min(1, b), color, thickness });
      }
    } else if (dx <= 2.2 && dy >= 8) {
      const a = Math.min(y0, y1) / dispH;
      const b = Math.max(y0, y1) / dispH;
      const px = ((x0 + x1) / 2) / dispW;
      if (px >= 0 && px <= 1) {
        vLines.push({ pos: px, start: Math.max(0, a), end: Math.min(1, b), color, thickness });
      }
    }
  };

  try {
    const opList = await pdfPage.getOperatorList();
    const gsStack: { ctm: number[]; fill: string; stroke: string; lineW: number }[] = [];
    let ctm: number[] = [1, 0, 0, 1, 0, 0];
    let fillColor = '000000';
    let strokeColor = '000000';
    let lineW = 0.75;

    for (let i = 0; i < opList.fnArray.length; i += 1) {
      const fn = opList.fnArray[i];
      const args = opList.argsArray[i];

      if (fn === OPS.save) {
        gsStack.push({ ctm: [...ctm], fill: fillColor, stroke: strokeColor, lineW });
      } else if (fn === OPS.restore) {
        const prev = gsStack.pop();
        if (prev) {
          ctm = prev.ctm;
          fillColor = prev.fill;
          strokeColor = prev.stroke;
          lineW = prev.lineW;
        } else {
          ctm = [1, 0, 0, 1, 0, 0];
        }
      } else if (fn === OPS.transform && Array.isArray(args) && args.length >= 6) {
        ctm = Util.transform(ctm, args as number[]);
      } else if (fn === OPS.setLineWidth && Array.isArray(args) && Number.isFinite(Number(args[0]))) {
        lineW = Math.max(0.25, Math.min(6, Number(args[0])));
      } else if (fn === OPS.setFillRGBColor) {
        const hx = pdfOpColorToHex6('rgb', args);
        if (hx) fillColor = hx;
      } else if (fn === OPS.setFillGray) {
        const hx = pdfOpColorToHex6('gray', args);
        if (hx) fillColor = hx;
      } else if (fn === OPS.setFillCMYKColor) {
        const hx = pdfOpColorToHex6('cmyk', args);
        if (hx) fillColor = hx;
      } else if (fn === OPS.setStrokeRGBColor) {
        const hx = pdfOpColorToHex6('rgb', args);
        if (hx) strokeColor = hx;
      } else if (fn === OPS.setStrokeGray) {
        const hx = pdfOpColorToHex6('gray', args);
        if (hx) strokeColor = hx;
      } else if (fn === OPS.setStrokeCMYKColor) {
        const hx = pdfOpColorToHex6('cmyk', args);
        if (hx) strokeColor = hx;
      } else if (fn === OPS.paintFormXObjectBegin) {
        gsStack.push({ ctm: [...ctm], fill: fillColor, stroke: strokeColor, lineW });
        if (Array.isArray(args) && Array.isArray(args[0]) && args[0].length >= 6) {
          ctm = Util.transform(ctm, args[0] as number[]);
        }
      } else if (fn === OPS.paintFormXObjectEnd) {
        const prev = gsStack.pop();
        if (prev) {
          ctm = prev.ctm;
          fillColor = prev.fill;
          strokeColor = prev.stroke;
          lineW = prev.lineW;
        } else {
          ctm = [1, 0, 0, 1, 0, 0];
        }
      } else if (fn === OPS.constructPath && Array.isArray(args) && args.length >= 2) {
        const paintOp = args[0] as number;
        const isStroked =
          paintOp === OPS.stroke ||
          paintOp === OPS.closeStroke ||
          paintOp === OPS.fillStroke ||
          paintOp === OPS.eoFillStroke;
        const isFilled =
          paintOp === OPS.fill ||
          paintOp === OPS.eoFill ||
          paintOp === OPS.fillStroke ||
          paintOp === OPS.eoFillStroke;
        const buffers = args[1] as ArrayLike<number>[] | undefined;
        if ((!isStroked && !isFilled) || !Array.isArray(buffers)) continue;

        const m = Util.transform(vp.transform, ctm);
        const txPt = (x: number, y: number): [number, number] => [
          m[0] * x + m[2] * y + m[4],
          m[1] * x + m[3] * y + m[5],
        ];

        const effStrokeW = Math.max(0.4, Math.min(4, lineW * Math.max(0.5, Math.hypot(m[0], m[1]))));

        for (const buf of buffers) {
          let idx = 0;
          let curX = 0;
          let curY = 0;
          let startX = 0;
          let startY = 0;
          let minX = Infinity;
          let minY = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          let ptsCount = 0;
          let closedSub = false;
          const recordPt = (px: number, py: number) => {
            if (px < minX) minX = px;
            if (px > maxX) maxX = px;
            if (py < minY) minY = py;
            if (py > maxY) maxY = py;
            ptsCount += 1;
          };

          while (idx < buf.length) {
            const cmd = buf[idx++];
            if (cmd === 0) {
              const [px, py] = txPt(buf[idx], buf[idx + 1]);
              idx += 2;
              curX = startX = px;
              curY = startY = py;
              recordPt(px, py);
            } else if (cmd === 1) {
              const [px, py] = txPt(buf[idx], buf[idx + 1]);
              idx += 2;
              if (isStroked) pushSegment(curX, curY, px, py, strokeColor, effStrokeW);
              curX = px;
              curY = py;
              recordPt(px, py);
            } else if (cmd === 2) {
              idx += 6;
            } else if (cmd === 3) {
              idx += 4;
            } else if (cmd === 4) {
              if (isStroked) pushSegment(curX, curY, startX, startY, strokeColor, effStrokeW);
              curX = startX;
              curY = startY;
              closedSub = true;
            } else {
              break;
            }
          }

          if (ptsCount >= 3 && Number.isFinite(minX) && Number.isFinite(maxX)) {
            const rw = maxX - minX;
            const rh = maxY - minY;
            // Detect outer page frame border (e.g. crisp rectangle framing the whole form)
            if (
              isStroked &&
              closedSub &&
              !isNearWhiteHex6(strokeColor) &&
              rw >= dispW * 0.78 &&
              rh >= dispH * 0.65 &&
              rw <= dispW * 0.995 &&
              rh <= dispH * 0.995
            ) {
              const area = rw * rh;
              const prevArea = outerFrame
                ? (outerFrame.right - outerFrame.left) * dispW * (outerFrame.bottom - outerFrame.top) * dispH
                : 0;
              if (area > prevArea) {
                outerFrame = {
                  left: Math.max(0, minX / dispW),
                  top: Math.max(0, minY / dispH),
                  right: Math.min(1, maxX / dispW),
                  bottom: Math.min(1, maxY / dispH),
                  color: strokeColor,
                  thickness: effStrokeW,
                };
              }
            }

            if (isFilled && !isNearWhiteHex6(fillColor)) {
              // Thin filled rectangles are how Crystal/SSRS/wkhtmltopdf/iText draw crisp table borders!
              if (rh <= 2.6 && rw >= 10) {
                pushSegment(minX, (minY + maxY) / 2, maxX, (minY + maxY) / 2, fillColor, Math.max(0.5, rh));
              } else if (rw <= 2.6 && rh >= 8) {
                pushSegment((minX + maxX) / 2, minY, (minX + maxX) / 2, maxY, fillColor, Math.max(0.5, rw));
              } else if (rw >= 12 && rh >= 8 && !(rw > dispW * 0.9 && rh > dispH * 0.88)) {
                fillRects.push({
                  x: Math.max(0, minX / dispW),
                  y: Math.max(0, minY / dispH),
                  w: Math.min(1, rw / dispW),
                  h: Math.min(1, rh / dispH),
                  color: fillColor,
                });
              }
            }
          }
        }
      }
    }
  } catch {
    // Continue with spans even if operator list fails
  }

  // Merge collinear touching/overlapping cell-by-cell segments into continuous full-width/full-height grid lines
  // (Critical for Crystal/SSRS/HTML-to-PDF tables where each cell draws its own short 12–16% border segment!)
  const mergeCollinearLines = (lines: PdfGridLine[]): PdfGridLine[] => {
    if (lines.length <= 1) return lines;
    const sorted = [...lines].sort((a, b) => a.pos - b.pos || a.start - b.start);
    const groups: PdfGridLine[][] = [];
    for (const ln of sorted) {
      const lastGrp = groups[groups.length - 1];
      if (lastGrp && Math.abs(ln.pos - lastGrp[0].pos) <= 0.004) {
        lastGrp.push(ln);
      } else {
        groups.push([ln]);
      }
    }
    const mergedOut: PdfGridLine[] = [];
    for (const grp of groups) {
      grp.sort((a, b) => a.start - b.start);
      const avgPos = grp.reduce((s, g) => s + g.pos, 0) / grp.length;
      let cur = { ...grp[0], pos: avgPos };
      for (let k = 1; k < grp.length; k += 1) {
        const nx = grp[k];
        if (nx.start <= cur.end + 0.008) {
          cur.end = Math.max(cur.end, nx.end);
          cur.thickness = Math.max(cur.thickness || 0.75, nx.thickness || 0.75);
        } else {
          mergedOut.push(cur);
          cur = { ...nx, pos: avgPos };
        }
      }
      mergedOut.push(cur);
    }
    return mergedOut;
  };

  const mergedHLines = mergeCollinearLines(hLines);
  const mergedVLines = mergeCollinearLines(vLines);

  // Render a lightweight 1x canvas BEFORE getTextContent so ALL pdfPage.commonObjs font objects
  // are loaded in memory (exposing real .bold/.black/.italic flags) AND ready for ink color sampling!
  let colorCanvas: HTMLCanvasElement | null = null;
  if (typeof document !== 'undefined') {
    try {
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(dispW));
      c.height = Math.max(1, Math.round(dispH));
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, c.width, c.height);
        await pdfPage.render({ canvas: c, canvasContext: ctx, viewport: vp }).promise;
        colorCanvas = c;
      }
    } catch {
      colorCanvas = null;
    }
  }

  // Extract tight unmerged text spans (splitting on column gaps, vertical lines AND Bold vs Regular!)
  const content = await pdfPage.getTextContent();
  interface RawAtom {
    str: string;
    x: number;
    y: number;
    w: number;
    h: number;
    baselineY: number;
    fontSize: number;
    family: FontFamilyKey;
    bold: boolean;
    italic: boolean;
  }
  const atoms: RawAtom[] = [];
  for (const item of content.items) {
    if (!('str' in item) || !item.str || !item.str.trim()) continue;
    const tx = Util.transform(vp.transform, item.transform as number[]);
    const fontSize = Math.max(5, Math.hypot(tx[2], tx[3]) || item.height || 10);
    const w = Math.max(1.5, item.width || fontSize * 0.5 * item.str.length);
    const h = Math.max(fontSize * 1.1, item.height || fontSize);
    const baselineY = tx[5];
    const x = tx[4];
    const y = baselineY - fontSize * 0.86;
    let realFontName = '';
    let objBold = false;
    let objItalic = false;
    try {
      const obj = pdfPage.commonObjs.has(item.fontName)
        ? (pdfPage.commonObjs.get(item.fontName) as { name?: string; loadedName?: string; bold?: boolean; italic?: boolean; black?: boolean } | undefined)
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
    if (Math.abs(dy) > Math.min(a.fontSize, b.fontSize) * 0.42) return dy;
    return a.x - b.x;
  });

  // Merge ONLY true word/intra-phrase fragments sharing the SAME style (never merge across ANY border line!)
  const merged: RawAtom[][] = [];
  for (const a of atoms) {
    const cur = merged[merged.length - 1];
    if (!cur) {
      merged.push([a]);
      continue;
    }
    const last = cur[cur.length - 1];
    const sameLine = Math.abs(a.baselineY - last.baselineY) <= Math.min(a.fontSize, last.fontSize) * 0.42;
    const gap = a.x - (last.x + last.w);
    const sameStyle =
      Math.abs(a.fontSize - last.fontSize) <= 1.2 &&
      a.bold === last.bold &&
      a.italic === last.italic &&
      a.family === last.family;
    // Generous border-crossing guard: ANY vertical line between last's left edge+2 and a's right edge-2 splits cells!
    const crossesVLine =
      sameLine &&
      mergedVLines.some(
        (vl) =>
          vl.pos * dispW >= last.x + 2 &&
          vl.pos * dispW <= a.x + a.w - 2 &&
          vl.start * dispH <= a.baselineY + 4 &&
          vl.end * dispH >= a.baselineY - a.fontSize - 2
      );
    // Extra guard: never glue two adjacent numeric columns (e.g. "66,100.00" + "1,32,200.00") separated by space!
    const twoNumbers =
      /^[\d,.\-()₹$]+$/.test(last.str.trim()) &&
      /^[\d,.\-()₹$]+$/.test(a.str.trim()) &&
      gap >= a.fontSize * 0.3;

    if (
      sameLine &&
      sameStyle &&
      !crossesVLine &&
      !twoNumbers &&
      gap >= -a.fontSize * 0.45 &&
      gap <= a.fontSize * 0.55
    ) {
      cur.push(a);
    } else {
      merged.push([a]);
    }
  }

  const spans: PdfTextSpan[] = merged.map((grp) => {
    let text = '';
    for (let i = 0; i < grp.length; i += 1) {
      const it = grp[i];
      if (i > 0) {
        const prev = grp[i - 1];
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
    const nx = Math.max(0, minX / dispW);
    const ny = Math.max(0, minY / dispH);
    const nw = Math.min(1, (maxX - minX) / dispW);
    const nh = Math.min(1, (maxY - minY) / dispH);
    let color = '#111827';
    if (colorCanvas) {
      const sampled = sampleCanvasTextColors(colorCanvas, nx, ny, nw, nh);
      if (sampled.fgColor && /^#[0-9a-f]{6}$/i.test(sampled.fgColor)) {
        color = sampled.fgColor.toLowerCase();
      }
    }
    return {
      text: text.trim(),
      x: nx,
      y: ny,
      w: nw,
      h: nh,
      baselineY: grp[0].baselineY / dispH,
      fontSize: Math.round((grp.reduce((s, g) => s + g.fontSize, 0) / grp.length) * 10) / 10,
      fontFamily: grp[0].family,
      bold: grp[0].bold,
      italic: grp[0].italic,
      color,
    };
  });

  return { hLines: mergedHLines, vLines: mergedVLines, fillRects, outerFrame, spans };
}

/**
 * Create a PageModel for a blank / lined / grid / dotted page.
 */
export function createBlankPageModel(
  sizeKey: PageSizeKey = 'a4',
  orientation: 'portrait' | 'landscape' = 'portrait',
  blankStyle: BlankPageStyle = 'blank',
  bgColor = '#ffffff'
): PageModel {
  const s = PAGE_SIZES[sizeKey];
  const width = orientation === 'landscape' ? s.height : s.width;
  const height = orientation === 'landscape' ? s.width : s.height;
  return {
    id: uid('pg'),
    sourceId: '__blank__',
    sourcePageIndex: 0,
    width,
    height,
    baseRotation: 0,
    userRotation: 0,
    blankStyle,
    bgColor,
    annotations: [],
  };
}

/**
 * Create a PageModel from an uploaded image Data URL.
 */
export async function createImagePageModel(
  dataUrl: string,
  mime: 'image/png' | 'image/jpeg',
  fitToPage?: PageSizeKey | 'auto'
): Promise<PageModel> {
  const img = await loadHtmlImage(dataUrl);
  let width = img.naturalWidth;
  let height = img.naturalHeight;
  if (fitToPage && fitToPage !== 'auto') {
    const target = PAGE_SIZES[fitToPage];
    const landscape = img.naturalWidth > img.naturalHeight;
    width = landscape ? target.height : target.width;
    height = landscape ? target.width : target.height;
  } else {
    // Normalize large photos down to crisp printable PDF points (~A4 scale)
    const maxDim = 842;
    const scale = maxDim / Math.max(width, height, 1);
    if (scale < 1 || Math.max(width, height) < 300) {
      width = Math.round(width * scale);
      height = Math.round(height * scale);
    }
  }
  return {
    id: uid('pg'),
    sourceId: '__image__',
    sourcePageIndex: 0,
    width,
    height,
    baseRotation: 0,
    userRotation: 0,
    bgColor: '#ffffff',
    imageDataUrl: dataUrl,
    imageMime: mime,
    annotations: [],
  };
}

/**
 * Create a new document from a rich PDF Writer template using pdf-lib.
 */
export async function createTemplateDocument(
  template: DocTemplateType,
  sizeKey: PageSizeKey = 'a4',
  orientation: 'portrait' | 'landscape' = 'portrait'
): Promise<{ sourceId: string; bytes: Uint8Array | null; pages: PageModel[]; title: string }> {
  if (template === 'blank' || template === 'lined' || template === 'grid' || template === 'dots') {
    const labels: Record<BlankPageStyle, string> = {
      blank: 'Blank Document',
      lined: 'Lined Notebook',
      grid: 'Grid Sheet',
      dots: 'Dot Grid Pad',
    };
    return {
      sourceId: '__blank__',
      bytes: null,
      pages: [createBlankPageModel(sizeKey, orientation, template)],
      title: labels[template],
    };
  }

  const pdfDoc = await PDFDocument.create();
  const s = PAGE_SIZES[sizeKey];
  const w = orientation === 'landscape' ? s.height : s.width;
  const h = orientation === 'landscape' ? s.width : s.height;
  const page = pdfDoc.addPage([w, h]);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const serif = await pdfDoc.embedFont(StandardFonts.TimesRoman);
  const serifBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);

  const accent = rgb(0.788, 0.29, 0.16);
  const ink = rgb(0.11, 0.11, 0.1);
  const muted = rgb(0.42, 0.4, 0.38);
  const rule = rgb(0.86, 0.85, 0.82);

  let title = 'New Document';

  if (template === 'invoice') {
    title = 'Invoice #INV-2026-001';
    page.drawRectangle({ x: 0, y: h - 10, width: w, height: 10, color: accent });
    page.drawText('INVOICE', { x: 48, y: h - 72, size: 28, font: bold, color: ink });
    page.drawText('STUDIO / COMPANY NAME', { x: w - 210, y: h - 58, size: 10, font: bold, color: ink });
    page.drawText('123 Market Street, Suite 400', { x: w - 210, y: h - 73, size: 9, font, color: muted });
    page.drawText('billing@example.com', { x: w - 210, y: h - 86, size: 9, font, color: muted });

    page.drawLine({ start: { x: 48, y: h - 104 }, end: { x: w - 48, y: h - 104 }, thickness: 1, color: rule });

    page.drawText('BILL TO', { x: 48, y: h - 130, size: 8.5, font: bold, color: accent });
    page.drawText('Client Name or Organization', { x: 48, y: h - 146, size: 11, font: bold, color: ink });
    page.drawText('Client Street Address, City, Postal Code', { x: 48, y: h - 161, size: 9.5, font, color: muted });

    page.drawText('INVOICE NO:', { x: w - 210, y: h - 130, size: 8.5, font: bold, color: muted });
    page.drawText('INV-2026-001', { x: w - 125, y: h - 130, size: 9.5, font: bold, color: ink });
    page.drawText('ISSUE DATE:', { x: w - 210, y: h - 146, size: 8.5, font: bold, color: muted });
    page.drawText(new Date().toISOString().slice(0, 10), { x: w - 125, y: h - 146, size: 9.5, font, color: ink });
    page.drawText('DUE TERMS:', { x: w - 210, y: h - 162, size: 8.5, font: bold, color: muted });
    page.drawText('Net 30 Days', { x: w - 125, y: h - 162, size: 9.5, font, color: ink });

    const tableTop = h - 210;
    page.drawRectangle({ x: 48, y: tableTop - 24, width: w - 96, height: 24, color: rgb(0.95, 0.94, 0.92) });
    page.drawText('DESCRIPTION', { x: 58, y: tableTop - 16, size: 8.5, font: bold, color: muted });
    page.drawText('QTY', { x: w - 220, y: tableTop - 16, size: 8.5, font: bold, color: muted });
    page.drawText('RATE', { x: w - 168, y: tableTop - 16, size: 8.5, font: bold, color: muted });
    page.drawText('AMOUNT', { x: w - 108, y: tableTop - 16, size: 8.5, font: bold, color: muted });

    const rows = [
      ['Product Design & UX Architecture', '1', '$1,800.00', '$1,800.00'],
      ['Frontend Development & Testing', '1', '$2,400.00', '$2,400.00'],
      ['Documentation & Launch Handover', '1', '$600.00', '$600.00'],
    ];
    rows.forEach((r, idx) => {
      const y = tableTop - 52 - idx * 34;
      page.drawText(r[0], { x: 58, y, size: 10, font, color: ink });
      page.drawText(r[1], { x: w - 214, y, size: 10, font, color: ink });
      page.drawText(r[2], { x: w - 176, y, size: 10, font, color: ink });
      page.drawText(r[3], { x: w - 112, y, size: 10, font: bold, color: ink });
      page.drawLine({ start: { x: 48, y: y - 12 }, end: { x: w - 48, y: y - 12 }, thickness: 0.6, color: rule });
    });

    const sumY = tableTop - 185;
    page.drawText('Subtotal', { x: w - 210, y: sumY, size: 10, font, color: muted });
    page.drawText('$4,800.00', { x: w - 112, y: sumY, size: 10, font, color: ink });
    page.drawText('Tax (0%)', { x: w - 210, y: sumY - 20, size: 10, font, color: muted });
    page.drawText('$0.00', { x: w - 112, y: sumY - 20, size: 10, font, color: ink });
    page.drawRectangle({ x: w - 220, y: sumY - 58, width: 172, height: 30, color: accent });
    page.drawText('TOTAL DUE', { x: w - 208, y: sumY - 47, size: 10, font: bold, color: rgb(1, 1, 1) });
    page.drawText('$4,800.00', { x: w - 112, y: sumY - 47, size: 11, font: bold, color: rgb(1, 1, 1) });

    page.drawText('Notes / Payment Instructions', { x: 48, y: 120, size: 9, font: bold, color: ink });
    page.drawText('Click any text tool to customize amounts, or use the Sign tool to authorize this invoice.', {
      x: 48,
      y: 104,
      size: 9,
      font,
      color: muted,
    });
  } else if (template === 'resume') {
    title = 'Resume — CV';
    page.drawRectangle({ x: 0, y: 0, width: 12, height: h, color: accent });
    page.drawText('YOUR FULL NAME', { x: 48, y: h - 72, size: 26, font: bold, color: ink });
    page.drawText('SENIOR SOFTWARE ENGINEER  ·  CITY, COUNTRY', {
      x: 48,
      y: h - 94,
      size: 10,
      font: bold,
      color: accent,
    });
    page.drawText('email@domain.com   |   +1 (555) 000-0000   |   portfolio.example.com', {
      x: 48,
      y: h - 112,
      size: 9.5,
      font,
      color: muted,
    });
    page.drawLine({ start: { x: 48, y: h - 128 }, end: { x: w - 48, y: h - 128 }, thickness: 1, color: rule });

    const section = (label: string, y: number) => {
      page.drawText(label, { x: 48, y, size: 10, font: bold, color: accent });
      page.drawLine({ start: { x: 48, y: y - 5 }, end: { x: w - 48, y: y - 5 }, thickness: 0.7, color: rule });
    };

    section('SUMMARY', h - 160);
    page.drawText('Results-oriented builder experienced in shipping reliable web applications, systems design,', {
      x: 48,
      y: h - 182,
      size: 10,
      font,
      color: ink,
    });
    page.drawText('and leading cross-functional product teams from concept through launch.', {
      x: 48,
      y: h - 196,
      size: 10,
      font,
      color: ink,
    });

    section('EXPERIENCE', h - 240);
    page.drawText('Lead Engineer — Acme Technologies', { x: 48, y: h - 264, size: 11, font: bold, color: ink });
    page.drawText('2023 – Present', { x: w - 135, y: h - 264, size: 9.5, font, color: muted });
    page.drawText('• Architected modular document workflow platform serving 50,000+ monthly users.', {
      x: 54,
      y: h - 284,
      size: 9.5,
      font,
      color: ink,
    });
    page.drawText('• Improved rendering throughput by 3x while cutting client bundle size by 40%.', {
      x: 54,
      y: h - 300,
      size: 9.5,
      font,
      color: ink,
    });

    section('EDUCATION', h - 360);
    page.drawText('B.S. in Computer Science — University Name', { x: 48, y: h - 384, size: 11, font: bold, color: ink });
    page.drawText('Graduated 2019', { x: w - 135, y: h - 384, size: 9.5, font, color: muted });

    section('SKILLS', h - 440);
    page.drawText('TypeScript  ·  React  ·  Node.js  ·  Python  ·  PDF Engineering  ·  UI Systems  ·  Cloud', {
      x: 48,
      y: h - 464,
      size: 10,
      font,
      color: ink,
    });
  } else if (template === 'letter') {
    title = 'Formal Letter';
    page.drawText('YOUR NAME', { x: 64, y: h - 76, size: 16, font: serifBold, color: ink });
    page.drawText('Your Title · Address · email@example.com', { x: 64, y: h - 94, size: 9.5, font: serif, color: muted });
    page.drawLine({ start: { x: 64, y: h - 108 }, end: { x: w - 64, y: h - 108 }, thickness: 1.2, color: accent });

    page.drawText(new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }), {
      x: 64,
      y: h - 144,
      size: 10.5,
      font: serif,
      color: ink,
    });
    page.drawText('Dear Recipient,', { x: 64, y: h - 188, size: 11, font: serif, color: ink });
    page.drawText('Use Folio PDF’s Text tool to compose or replace paragraphs anywhere on this page.', {
      x: 64,
      y: h - 220,
      size: 11,
      font: serif,
      color: muted,
    });
    page.drawText('You can also insert supporting PDF pages, highlight key passages, run OCR on scanned', {
      x: 64,
      y: h - 238,
      size: 11,
      font: serif,
      color: muted,
    });
    page.drawText('attachments, and apply your handwritten or typed signature directly below.', {
      x: 64,
      y: h - 256,
      size: 11,
      font: serif,
      color: muted,
    });

    page.drawText('Sincerely,', { x: 64, y: h - 340, size: 11, font: serif, color: ink });
    page.drawLine({ start: { x: 64, y: h - 398 }, end: { x: 240, y: h - 398 }, thickness: 0.8, color: rule });
    page.drawText('Your Signature', { x: 64, y: h - 414, size: 9, font: serif, color: muted });
  } else {
    title = 'Meeting Notes';
    page.drawRectangle({ x: 0, y: h - 74, width: w, height: 74, color: rgb(0.97, 0.96, 0.94) });
    page.drawRectangle({ x: 0, y: h - 76, width: w, height: 2, color: accent });
    page.drawText('MEETING NOTES', { x: 48, y: h - 36, size: 9, font: bold, color: accent });
    page.drawText('Weekly Product & Design Sync', { x: 48, y: h - 58, size: 20, font: bold, color: ink });

    page.drawText('DATE:', { x: 48, y: h - 108, size: 8.5, font: bold, color: muted });
    page.drawText(new Date().toISOString().slice(0, 10), { x: 90, y: h - 108, size: 10, font, color: ink });
    page.drawText('ATTENDEES:', { x: 220, y: h - 108, size: 8.5, font: bold, color: muted });
    page.drawText('Team Members', { x: 290, y: h - 108, size: 10, font, color: ink });

    page.drawText('1. AGENDA & KEY DISCUSSION POINTS', { x: 48, y: h - 150, size: 10, font: bold, color: ink });
    for (let i = 0; i < 6; i += 1) {
      const y = h - 178 - i * 28;
      page.drawLine({ start: { x: 48, y }, end: { x: w - 48, y }, thickness: 0.6, color: rule });
    }
    page.drawText('2. ACTION ITEMS & OWNERS', { x: 48, y: h - 375, size: 10, font: bold, color: ink });
    for (let i = 0; i < 5; i += 1) {
      const y = h - 404 - i * 32;
      page.drawRectangle({ x: 48, y: y - 2, width: 12, height: 12, borderColor: muted, borderWidth: 0.8 });
      page.drawLine({ start: { x: 70, y }, end: { x: w - 48, y }, thickness: 0.6, color: rule });
    }
  }

  const bytes = await pdfDoc.save();
  const sourceId = uid('src');
  const loaded = await loadPdfSource(sourceId, bytes, title);
  return { sourceId, bytes, pages: loaded.pages, title };
}

function getStandardFontKey(family: FontFamilyKey, bold: boolean, italic: boolean): StandardFonts {
  if (family === 'TimesRoman') {
    if (bold && italic) return StandardFonts.TimesRomanBoldItalic;
    if (bold) return StandardFonts.TimesRomanBold;
    if (italic) return StandardFonts.TimesRomanItalic;
    return StandardFonts.TimesRoman;
  }
  if (family === 'Courier') {
    if (bold && italic) return StandardFonts.CourierBoldOblique;
    if (bold) return StandardFonts.CourierBold;
    if (italic) return StandardFonts.CourierOblique;
    return StandardFonts.Courier;
  }
  if (bold && italic) return StandardFonts.HelveticaBoldOblique;
  if (bold) return StandardFonts.HelveticaBold;
  if (italic) return StandardFonts.HelveticaOblique;
  return StandardFonts.Helvetica;
}

/**
 * Draw paper pattern in pdf-lib for blank/lined/grid/dot exported pages.
 */
function drawPdfPaperPattern(
  pdfPage: PDFPage,
  width: number,
  height: number,
  style: BlankPageStyle,
  bgColor: string
): void {
  const bg = hexToRgb01(bgColor || '#ffffff');
  pdfPage.drawRectangle({ x: 0, y: 0, width, height, color: rgb(bg.r, bg.g, bg.b) });
  if (style === 'blank') return;

  const step = 24;
  if (style === 'lined') {
    for (let y = 28; y < height - 64; y += step) {
      pdfPage.drawLine({
        start: { x: 36, y },
        end: { x: width - 36, y },
        thickness: 0.6,
        color: rgb(0.85, 0.89, 0.94),
      });
    }
    pdfPage.drawLine({
      start: { x: 64, y: 0 },
      end: { x: 64, y: height },
      thickness: 0.7,
      color: rgb(0.94, 0.72, 0.69),
    });
  } else if (style === 'grid') {
    for (let x = step; x < width; x += step) {
      pdfPage.drawLine({
        start: { x, y: 0 },
        end: { x, y: height },
        thickness: 0.5,
        color: rgb(0.89, 0.9, 0.92),
      });
    }
    for (let y = step; y < height; y += step) {
      pdfPage.drawLine({
        start: { x: 0, y },
        end: { x: width, y },
        thickness: 0.5,
        color: rgb(0.89, 0.9, 0.92),
      });
    }
  } else if (style === 'dots') {
    for (let x = step; x < width - step * 0.4; x += step) {
      for (let y = step; y < height - step * 0.4; y += step) {
        pdfPage.drawCircle({
          x,
          y,
          size: 1.05,
          color: rgb(0.78, 0.77, 0.74),
        });
      }
    }
  }
}

/**
 * Draw an embedded PDF page upright inside a target page matching effective clockwise rotation.
 */
function drawEmbeddedRotated(
  outPage: PDFPage,
  embedded: Awaited<ReturnType<PDFDocument['embedPage']>>,
  dispW: number,
  dispH: number,
  rotationCW: number
): void {
  const rot = ((rotationCW % 360) + 360) % 360;
  // pdf-lib degrees() rotates counter-clockwise!
  if (rot === 0) {
    outPage.drawPage(embedded, { x: 0, y: 0, width: dispW, height: dispH });
  } else if (rot === 90) {
    // Source width maps along vertical downward, height along horizontal rightward
    outPage.drawPage(embedded, {
      x: 0,
      y: dispH,
      width: dispH,
      height: dispW,
      rotate: degrees(-90),
    });
  } else if (rot === 180) {
    outPage.drawPage(embedded, {
      x: dispW,
      y: dispH,
      width: dispW,
      height: dispH,
      rotate: degrees(180),
    });
  } else if (rot === 270) {
    outPage.drawPage(embedded, {
      x: dispW,
      y: 0,
      width: dispH,
      height: dispW,
      rotate: degrees(90),
    });
  }
}

function wrapTextLines(text: string, maxWidth: number, font: PDFFont, fontSize: number): string[] {
  const out: string[] = [];
  const paragraphs = text.replace(/\r/g, '').split('\n');
  for (const para of paragraphs) {
    if (!para) {
      out.push('');
      continue;
    }
    const words = para.split(' ');
    let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(sanitizeWinAnsi(candidate), fontSize) <= maxWidth || !line) {
        line = candidate;
      } else {
        out.push(line);
        line = word;
      }
    }
    if (line) out.push(line);
  }
  return out;
}

/**
 * Strip characters unsupported by PDF StandardFonts (WinAnsi encoding) so export never throws.
 */
function sanitizeWinAnsi(str: string): string {
  return str
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '*')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '');
}

/**
 * Build final exported PDF bytes with all annotations, rotations, OCR invisible layer,
 * AcroForms, watermarks, headers/footers, page numbers, and metadata!
 */
export async function buildExportPdfBytes(
  pages: PageModel[],
  sources: Map<string, Uint8Array>,
  ocrResults: Record<string, OcrPageResult>,
  options: ExportOptions
): Promise<Uint8Array> {
  const indices = parsePageRange(options.pageRange, pages.length);
  const selectedPages = indices.length > 0 ? indices.map((i) => pages[i]) : pages;

  const outDoc = await PDFDocument.create();
  const fontCache = new Map<StandardFonts, PDFFont>();
  const getFont = async (key: StandardFonts): Promise<PDFFont> => {
    const existing = fontCache.get(key);
    if (existing) return existing;
    const f = await outDoc.embedFont(key);
    fontCache.set(key, f);
    return f;
  };

  // Load each unique source PDF once via pdf-lib
  const sourcePdfDocs = new Map<string, PDFDocument>();
  for (const [id, bytes] of sources.entries()) {
    try {
      const loaded = await PDFDocument.load(bytes, { ignoreEncryption: true });
      sourcePdfDocs.set(id, loaded);
    } catch {
      // Skip invalid source
    }
  }

  const form = outDoc.getForm();
  let formFieldCounter = 0;

  for (let pIdx = 0; pIdx < selectedPages.length; pIdx += 1) {
    const pageModel = selectedPages[pIdx];
    const { width: dispW, height: dispH } = getDisplayDimensions(pageModel);
    const effectiveRot = getEffectiveRotation(pageModel);

    let outPage: PDFPage;

    if (pageModel.sourceId === '__blank__') {
      outPage = outDoc.addPage([dispW, dispH]);
      drawPdfPaperPattern(outPage, dispW, dispH, pageModel.blankStyle || 'blank', pageModel.bgColor || '#ffffff');
    } else if (pageModel.sourceId === '__image__' && pageModel.imageDataUrl) {
      outPage = outDoc.addPage([dispW, dispH]);
      outPage.drawRectangle({ x: 0, y: 0, width: dispW, height: dispH, color: rgb(1, 1, 1) });
      const rawBytes = dataUrlToBytes(pageModel.imageDataUrl);
      const img =
        pageModel.imageMime === 'image/jpeg'
          ? await outDoc.embedJpg(rawBytes)
          : await outDoc.embedPng(rawBytes);
      const boxW = effectiveRot === 90 || effectiveRot === 270 ? dispH : dispW;
      const boxH = effectiveRot === 90 || effectiveRot === 270 ? dispW : dispH;
      const sc = Math.min(boxW / img.width, boxH / img.height);
      const iw = img.width * sc;
      const ih = img.height * sc;
      if (effectiveRot === 0) {
        outPage.drawImage(img, {
          x: (dispW - iw) / 2,
          y: (dispH - ih) / 2,
          width: iw,
          height: ih,
        });
      } else {
        // Place centered with rotation
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(dispW * 2);
        canvas.height = Math.round(dispH * 2);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          await drawImagePageToCtx(ctx, pageModel, canvas.width, canvas.height);
          const pngBytes = dataUrlToBytes(canvas.toDataURL('image/png'));
          const rotatedImg = await outDoc.embedPng(pngBytes);
          outPage.drawImage(rotatedImg, { x: 0, y: 0, width: dispW, height: dispH });
        }
      }
    } else {
      const srcDoc = sourcePdfDocs.get(pageModel.sourceId);
      if (srcDoc && pageModel.sourcePageIndex < srcDoc.getPageCount()) {
        if (effectiveRot === 0) {
          const [copied] = await outDoc.copyPages(srcDoc, [pageModel.sourcePageIndex]);
          outPage = outDoc.addPage(copied);
        } else {
          outPage = outDoc.addPage([dispW, dispH]);
          const srcPage = srcDoc.getPage(pageModel.sourcePageIndex);
          const embedded = await outDoc.embedPage(srcPage);
          drawEmbeddedRotated(outPage, embedded, dispW, dispH, effectiveRot);
        }
      } else {
        outPage = outDoc.addPage([dispW, dispH]);
      }
    }

    // 1. Optional invisible OCR searchable text layer
    if (options.includeOcrLayer) {
      const ocr = ocrResults[pageModel.id];
      if (ocr && ocr.words.length > 0) {
        const ocrFont = await getFont(StandardFonts.Helvetica);
        for (const word of ocr.words) {
          const clean = sanitizeWinAnsi(word.text).trim();
          if (!clean) continue;
          const bx = word.bbox.x0 * dispW;
          const bw = Math.max(2, (word.bbox.x1 - word.bbox.x0) * dispW);
          const bh = Math.max(4, (word.bbox.y1 - word.bbox.y0) * dispH);
          const by = dispH - word.bbox.y1 * dispH;
          const baseSize = Math.max(4, bh * 0.85);
          const rawWidth = ocrFont.widthOfTextAtSize(clean, baseSize);
          const fontSize = rawWidth > bw * 1.15 ? Math.max(3, baseSize * (bw / rawWidth)) : baseSize;
          outPage.drawText(clean, {
            x: bx,
            y: by + bh * 0.12,
            size: fontSize,
            font: ocrFont,
            color: rgb(0, 0, 0),
            opacity: 0.01,
          });
        }
      }
    }

    // 2. Burn annotations sorted by zIndex
    const sorted = [...pageModel.annotations].sort((a, b) => a.zIndex - b.zIndex);
    for (const item of sorted) {
      await drawAnnotationOnPdf(outDoc, outPage, form, getFont, item, dispW, dispH, options, () => {
        formFieldCounter += 1;
        return formFieldCounter;
      });
    }

    // 3. Optional Watermark
    if (options.watermarkEnabled && options.watermarkText.trim()) {
      const wmFont = await getFont(StandardFonts.HelveticaBold);
      const wmColor = hexToRgb01(options.watermarkColor || '#c94a29');
      const wmText = sanitizeWinAnsi(options.watermarkText.trim());
      const wmSize = options.watermarkSize || 52;
      const textW = wmFont.widthOfTextAtSize(wmText, wmSize);
      outPage.drawText(wmText, {
        x: dispW / 2 - textW * 0.35,
        y: dispH / 2 - textW * 0.35,
        size: wmSize,
        font: wmFont,
        color: rgb(wmColor.r, wmColor.g, wmColor.b),
        opacity: options.watermarkOpacity,
        rotate: degrees(42),
      });
    }

    // 4. Optional Header / Footer / Page numbers
    if (options.headerFooterEnabled) {
      const hfFont = await getFont(StandardFonts.Helvetica);
      const hfSize = 9;
      const hfColor = rgb(0.35, 0.35, 0.35);

      if (options.headerText.trim()) {
        const hText = sanitizeWinAnsi(options.headerText.trim());
        outPage.drawText(hText, { x: 32, y: dispH - 22, size: hfSize, font: hfFont, color: hfColor });
      }
      if (options.footerText.trim()) {
        const fText = sanitizeWinAnsi(options.footerText.trim());
        outPage.drawText(fText, { x: 32, y: 16, size: hfSize, font: hfFont, color: hfColor });
      }
      if (options.showPageNumbers) {
        const numLabel = `Page ${pIdx + 1} of ${selectedPages.length}`;
        const nw = hfFont.widthOfTextAtSize(numLabel, hfSize);
        let nx = dispW / 2 - nw / 2;
        let ny = 16;
        if (options.pageNumberPos === 'bottom-right') {
          nx = dispW - nw - 32;
          ny = 16;
        } else if (options.pageNumberPos === 'top-right') {
          nx = dispW - nw - 32;
          ny = dispH - 22;
        }
        outPage.drawText(numLabel, { x: nx, y: ny, size: hfSize, font: hfFont, color: hfColor });
      }
    }
  }

  // Flatten interactive forms if requested
  if (options.flattenForms) {
    try {
      form.flatten();
    } catch {
      // Ignore if empty
    }
  }

  // Metadata
  if (options.metadata.title) outDoc.setTitle(options.metadata.title);
  if (options.metadata.author) outDoc.setAuthor(options.metadata.author);
  if (options.metadata.subject) outDoc.setSubject(options.metadata.subject);
  if (options.metadata.keywords) {
    outDoc.setKeywords(
      options.metadata.keywords
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean)
    );
  }
  outDoc.setProducer('Folio PDF Studio');
  outDoc.setCreator('Folio PDF');
  outDoc.setModificationDate(new Date());

  return outDoc.save();
}

async function drawAnnotationOnPdf(
  outDoc: PDFDocument,
  outPage: PDFPage,
  form: ReturnType<PDFDocument['getForm']>,
  getFont: (key: StandardFonts) => Promise<PDFFont>,
  item: AnnotationItem,
  dispW: number,
  dispH: number,
  options: ExportOptions,
  nextId: () => number
): Promise<void> {
  const x = item.x * dispW;
  const w = item.w * dispW;
  const h = item.h * dispH;
  const y = dispH - (item.y + item.h) * dispH;

  if (item.type === 'text') {
    const fontKey = getStandardFontKey(item.fontFamily, item.bold, item.italic);
    const font = await getFont(fontKey);

    // If this text replaces original PDF text, cover the exact original rectangle seamlessly first
    if (item.coverRect) {
      const cr = item.coverRect;
      const bg = hexToRgb01(cr.bgColor || '#ffffff');
      const bleed = 1.6;
      const cx = Math.max(0, cr.x * dispW - bleed);
      const cw = cr.w * dispW + bleed * 2;
      const ch = cr.h * dispH + bleed * 2;
      const cy = dispH - (cr.y + cr.h) * dispH - bleed;
      outPage.drawRectangle({
        x: cx,
        y: cy,
        width: cw,
        height: ch,
        color: rgb(bg.r, bg.g, bg.b),
        opacity: 1,
      });
    }

    if (item.backgroundColor) {
      const bg = hexToRgb01(item.backgroundColor);
      outPage.drawRectangle({
        x,
        y,
        width: w,
        height: h,
        color: rgb(bg.r, bg.g, bg.b),
        opacity: item.opacity,
      });
    }

    if (!item.text) return;

    const fg = hexToRgb01(item.color);
    const padX = item.coverRect ? 1.5 : 4;
    const lineHeight = item.fontSize * 1.24;
    const lines = wrapTextLines(item.text, Math.max(20, w - padX * 2), font, item.fontSize);
    lines.forEach((rawLine, idx) => {
      const line = sanitizeWinAnsi(rawLine);
      const lineW = font.widthOfTextAtSize(line, item.fontSize);
      let lx = x + padX;
      if (item.align === 'center') lx = x + (w - lineW) / 2;
      else if (item.align === 'right') lx = x + w - padX - lineW;
      const ly = dispH - item.y * dispH - item.fontSize * 0.92 - (item.coverRect ? 1 : 3) - idx * lineHeight;
      if (ly < y - lineHeight) return;
      outPage.drawText(line, {
        x: lx,
        y: ly,
        size: item.fontSize,
        font,
        color: rgb(fg.r, fg.g, fg.b),
        opacity: item.opacity,
      });
    });
    return;
  }

  if (item.type === 'draw' || item.type === 'highlight') {
    if (item.points.length < 2) return;
    const c = hexToRgb01(item.color);
    const col = rgb(c.r, c.g, c.b);
    const op = item.type === 'highlight' ? Math.min(item.opacity, 0.36) : item.opacity;
    for (let i = 1; i < item.points.length; i += 1) {
      const p0 = item.points[i - 1];
      const p1 = item.points[i];
      outPage.drawLine({
        start: { x: p0.x * dispW, y: dispH - p0.y * dispH },
        end: { x: p1.x * dispW, y: dispH - p1.y * dispH },
        thickness: item.strokeWidth,
        color: col,
        opacity: op,
      });
    }
    return;
  }

  if (item.type === 'whiteout' || item.type === 'redact') {
    const col = item.type === 'redact' ? rgb(0.05, 0.05, 0.05) : rgb(1, 1, 1);
    outPage.drawRectangle({ x, y, width: w, height: h, color: col, opacity: 1 });
    return;
  }

  if (item.type === 'rect') {
    const sc = hexToRgb01(item.strokeColor);
    const fill = item.fillColor ? hexToRgb01(item.fillColor) : null;
    outPage.drawRectangle({
      x,
      y,
      width: w,
      height: h,
      borderColor: rgb(sc.r, sc.g, sc.b),
      borderWidth: item.strokeWidth,
      color: fill ? rgb(fill.r, fill.g, fill.b) : undefined,
      opacity: item.opacity,
      borderOpacity: item.opacity,
    });
    return;
  }

  if (item.type === 'ellipse') {
    const sc = hexToRgb01(item.strokeColor);
    const fill = item.fillColor ? hexToRgb01(item.fillColor) : null;
    outPage.drawEllipse({
      x: x + w / 2,
      y: y + h / 2,
      xScale: w / 2,
      yScale: h / 2,
      borderColor: rgb(sc.r, sc.g, sc.b),
      borderWidth: item.strokeWidth,
      color: fill ? rgb(fill.r, fill.g, fill.b) : undefined,
      opacity: item.opacity,
      borderOpacity: item.opacity,
    });
    return;
  }

  if (item.type === 'line' || item.type === 'arrow') {
    const sc = hexToRgb01(item.strokeColor);
    const p0 = item.startPoint ?? { x: item.x, y: item.y + item.h };
    const p1 = item.endPoint ?? { x: item.x + item.w, y: item.y };
    const sx = p0.x * dispW;
    const sy = dispH - p0.y * dispH;
    const ex = p1.x * dispW;
    const ey = dispH - p1.y * dispH;
    outPage.drawLine({
      start: { x: sx, y: sy },
      end: { x: ex, y: ey },
      thickness: item.strokeWidth,
      color: rgb(sc.r, sc.g, sc.b),
      opacity: item.opacity,
    });
    if (item.type === 'arrow') {
      const angle = Math.atan2(ey - sy, ex - sx);
      const headLen = Math.max(8, item.strokeWidth * 4.2);
      outPage.drawLine({
        start: { x: ex, y: ey },
        end: { x: ex - headLen * Math.cos(angle - Math.PI / 6), y: ey - headLen * Math.sin(angle - Math.PI / 6) },
        thickness: item.strokeWidth,
        color: rgb(sc.r, sc.g, sc.b),
        opacity: item.opacity,
      });
      outPage.drawLine({
        start: { x: ex, y: ey },
        end: { x: ex - headLen * Math.cos(angle + Math.PI / 6), y: ey - headLen * Math.sin(angle + Math.PI / 6) },
        thickness: item.strokeWidth,
        color: rgb(sc.r, sc.g, sc.b),
        opacity: item.opacity,
      });
    }
    return;
  }

  if (item.type === 'image' || item.type === 'signature') {
    try {
      const imgBytes = dataUrlToBytes(item.dataUrl);
      const embedded =
        item.mimeType === 'image/jpeg'
          ? await outDoc.embedJpg(imgBytes)
          : await outDoc.embedPng(imgBytes);
      outPage.drawImage(embedded, {
        x,
        y,
        width: w,
        height: h,
        opacity: item.opacity,
      });

      if (item.type === 'signature' && item.showVerifiedBadge) {
        const font = await getFont(StandardFonts.Helvetica);
        const bold = await getFont(StandardFonts.HelveticaBold);
        outPage.drawRectangle({
          x,
          y: y - 16,
          width: Math.max(w, 120),
          height: 15,
          color: rgb(0.97, 0.96, 0.95),
          borderColor: rgb(0.788, 0.29, 0.16),
          borderWidth: 0.6,
        });
        outPage.drawText(
          sanitizeWinAnsi(`SIGNED BY ${(item.signerName || 'USER').toUpperCase()}`),
          { x: x + 4, y: y - 11.5, size: 6.5, font: bold, color: rgb(0.788, 0.29, 0.16) }
        );
        if (item.signedAt) {
          outPage.drawText(sanitizeWinAnsi(item.signedAt), {
            x: x + Math.max(w, 120) - 52,
            y: y - 11.5,
            size: 6,
            font,
            color: rgb(0.42, 0.4, 0.38),
          });
        }
      }
    } catch {
      // Ignore corrupt image
    }
    return;
  }

  if (item.type === 'stamp') {
    const c = hexToRgb01(item.color);
    const col = rgb(c.r, c.g, c.b);
    const bold = await getFont(StandardFonts.HelveticaBold);
    const reg = await getFont(StandardFonts.Helvetica);
    outPage.drawRectangle({
      x,
      y,
      width: w,
      height: h,
      borderColor: col,
      borderWidth: 2.2,
      borderOpacity: item.opacity,
      opacity: item.opacity,
    });
    const label = sanitizeWinAnsi(item.label.toUpperCase());
    let fSize = Math.min(20, Math.max(9, h * 0.42));
    while (fSize > 7 && bold.widthOfTextAtSize(label, fSize) > w - 12) {
      fSize -= 1;
    }
    const lw = bold.widthOfTextAtSize(label, fSize);
    const ly = item.subtext ? y + h * 0.48 : y + (h - fSize) / 2 + 1;
    outPage.drawText(label, { x: x + (w - lw) / 2, y: ly, size: fSize, font: bold, color: col, opacity: item.opacity });
    if (item.subtext) {
      const sub = sanitizeWinAnsi(item.subtext);
      const sw = reg.widthOfTextAtSize(sub, 7.5);
      outPage.drawText(sub, {
        x: x + (w - sw) / 2,
        y: y + h * 0.2,
        size: 7.5,
        font: reg,
        color: col,
        opacity: item.opacity,
      });
    }
    return;
  }

  if (item.type === 'note' && options.includeNotesAsStamps) {
    const font = await getFont(StandardFonts.Helvetica);
    const noteW = Math.min(180, dispW - x - 8);
    const noteH = 38;
    outPage.drawRectangle({
      x,
      y: Math.max(8, y - 16),
      width: Math.max(90, noteW),
      height: noteH,
      color: rgb(1, 0.96, 0.72),
      borderColor: rgb(0.85, 0.68, 0.14),
      borderWidth: 0.8,
    });
    const preview = sanitizeWinAnsi(item.text || 'Note').slice(0, 68);
    outPage.drawText(preview, {
      x: x + 6,
      y: Math.max(18, y + 6),
      size: 8,
      font,
      color: rgb(0.2, 0.17, 0.08),
    });
    return;
  }

  if (item.type === 'formText') {
    const fieldName = `${item.fieldName || 'text'}_${nextId()}`;
    const tf = form.createTextField(fieldName);
    tf.setText(sanitizeWinAnsi(item.value || ''));
    tf.addToPage(outPage, { x, y, width: w, height: h, borderWidth: 1 });
    return;
  }

  if (item.type === 'formCheck') {
    const fieldName = `${item.fieldName || 'check'}_${nextId()}`;
    const cb = form.createCheckBox(fieldName);
    if (item.checked) cb.check();
    cb.addToPage(outPage, { x, y, width: Math.min(w, h), height: Math.min(w, h), borderWidth: 1 });
  }
}

/**
 * Split pages into multiple PDFs (each group becomes its own PDF file) and return a ZIP blob or single bytes.
 */
export async function splitPagesToZip(
  pages: PageModel[],
  sources: Map<string, Uint8Array>,
  ocrResults: Record<string, OcrPageResult>,
  groups: number[][],
  baseFilename: string,
  includeEdits: boolean
): Promise<{ zipBlob: Blob; fileCount: number }> {
  const zip = new JSZip();
  const stem = safeFileStem(baseFilename);

  for (let i = 0; i < groups.length; i += 1) {
    const groupIndices = groups[i];
    const subsetPages = groupIndices
      .filter((idx) => idx >= 0 && idx < pages.length)
      .map((idx) => (includeEdits ? pages[idx] : { ...pages[idx], annotations: [] }));
    if (subsetPages.length === 0) continue;

    const bytes = await buildExportPdfBytes(subsetPages, sources, ocrResults, {
      filename: `${stem}_part_${i + 1}.pdf`,
      flattenForms: true,
      includeOcrLayer: includeEdits,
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
      pageNumberPos: 'bottom-center',
      metadata: { title: `${stem} (Part ${i + 1})`, author: '', subject: '', keywords: '' },
    });

    const first = groupIndices[0] + 1;
    const last = groupIndices[groupIndices.length - 1] + 1;
    const rangeTag = first === last ? `p${first}` : `p${first}-${last}`;
    zip.file(ensurePdfExt(`${stem}_${rangeTag}`), bytes);
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  return { zipBlob, fileCount: groups.length };
}

/**
 * Export one or more pages to PNG/JPEG images (returns ZIP blob if >1 page, or single Blob if 1 page).
 */
export async function exportPagesAsImages(
  pages: PageModel[],
  sources: Map<string, Uint8Array>,
  indices: number[],
  format: 'png' | 'jpeg',
  scale: number,
  baseFilename: string
): Promise<{ blob: Blob; filename: string; isZip: boolean }> {
  const stem = safeFileStem(baseFilename);
  const valid = indices.filter((i) => i >= 0 && i < pages.length);

  if (valid.length === 1) {
    const p = pages[valid[0]];
    const canvas = document.createElement('canvas');
    await renderPageToCanvas(p, sources, canvas, scale, { dpr: 1 });
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Image export failed'))),
        format === 'jpeg' ? 'image/jpeg' : 'image/png',
        0.92
      );
    });
    return {
      blob,
      filename: `${stem}_page_${valid[0] + 1}.${format === 'jpeg' ? 'jpg' : 'png'}`,
      isZip: false,
    };
  }

  const zip = new JSZip();
  for (const idx of valid) {
    const p = pages[idx];
    const canvas = document.createElement('canvas');
    await renderPageToCanvas(p, sources, canvas, scale, { dpr: 1 });
    const dataUrl = canvas.toDataURL(format === 'jpeg' ? 'image/jpeg' : 'image/png', 0.9);
    const bytes = dataUrlToBytes(dataUrl);
    zip.file(`${stem}_page_${idx + 1}.${format === 'jpeg' ? 'jpg' : 'png'}`, bytes);
  }
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  return { blob: zipBlob, filename: `${stem}_images.zip`, isZip: true };
}
