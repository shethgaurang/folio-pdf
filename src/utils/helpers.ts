import type { PageModel, PageSizeKey } from '../types/pdf';

export const PAGE_SIZES: Record<PageSizeKey, { label: string; width: number; height: number }> = {
  a4: { label: 'A4 (210 × 297 mm)', width: 595.28, height: 841.89 },
  letter: { label: 'US Letter (8.5 × 11 in)', width: 612, height: 792 },
  legal: { label: 'US Legal (8.5 × 14 in)', width: 612, height: 1008 },
  a5: { label: 'A5 (148 × 210 mm)', width: 419.53, height: 595.28 },
};

let idSeq = 0;
export function uid(prefix = 'id'): string {
  idSeq += 1;
  return `${prefix}_${Date.now().toString(36)}_${idSeq.toString(36)}`;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function getEffectiveRotation(page: PageModel): number {
  return (((page.baseRotation + page.userRotation) % 360) + 360) % 360;
}

export function getDisplayDimensions(page: PageModel): { width: number; height: number } {
  const rot = getEffectiveRotation(page);
  if (rot === 90 || rot === 270) {
    return { width: page.height, height: page.width };
  }
  return { width: page.width, height: page.height };
}

export function hexToRgb01(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full || '000000', 16);
  if (Number.isNaN(num)) return { r: 0, g: 0, b: 0 };
  return {
    r: ((num >> 16) & 255) / 255,
    g: ((num >> 8) & 255) / 255,
    b: (num & 255) / 255,
  };
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadBytes(bytes: Uint8Array, filename: string, mime = 'application/pdf'): void {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  downloadBlob(new Blob([copy], { type: mime }), filename);
}

export function downloadText(content: string, filename: string, mime = 'text/plain;charset=utf-8'): void {
  downloadBlob(new Blob([content], { type: mime }), filename);
}

export function sanitizeFilename(name: string, fallback = 'document'): string {
  const trimmed = name.trim().replace(/[<>:"/\\|?*]+/g, '-');
  return trimmed || fallback;
}

export function ensurePdfExt(name: string): string {
  const clean = sanitizeFilename(name, 'folio-document');
  return clean.toLowerCase().endsWith('.pdf') ? clean : `${clean}.pdf`;
}

/**
 * Parse a 1-based page range string such as "1-3, 5, 7-9" into sorted unique 0-based indices.
 */
export function parsePageRange(input: string, totalPages: number): number[] {
  const trimmed = input.trim();
  if (!trimmed) {
    return Array.from({ length: totalPages }, (_, i) => i);
  }
  const result = new Set<number>();
  const parts = trimmed.split(',').map((s) => s.trim()).filter(Boolean);
  for (const part of parts) {
    if (part.includes('-')) {
      const [aStr, bStr] = part.split('-').map((s) => s.trim());
      const a = parseInt(aStr, 10);
      const b = parseInt(bStr, 10);
      if (Number.isNaN(a) || Number.isNaN(b)) continue;
      const start = Math.max(1, Math.min(a, b));
      const end = Math.min(totalPages, Math.max(a, b));
      for (let i = start; i <= end; i += 1) {
        result.add(i - 1);
      }
    } else {
      const n = parseInt(part, 10);
      if (!Number.isNaN(n) && n >= 1 && n <= totalPages) {
        result.add(n - 1);
      }
    }
  }
  return Array.from(result).sort((a, b) => a - b);
}

/**
 * Parse custom split groups such as "1-2, 3-5, 6" -> [[0,1], [2,3,4], [5]].
 */
export function parseSplitGroups(input: string, totalPages: number): number[][] {
  const groups: number[][] = [];
  const parts = input.split(',').map((s) => s.trim()).filter(Boolean);
  for (const part of parts) {
    const pages = parsePageRange(part, totalPages);
    if (pages.length > 0) {
      groups.push(pages);
    }
  }
  return groups;
}

export function formatDateShort(date = new Date()): string {
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

/**
 * Read a File as Uint8Array.
 */
export async function readFileBytes(file: File): Promise<Uint8Array> {
  const buf = await file.arrayBuffer();
  return new Uint8Array(buf);
}

/**
 * Read a File as Data URL.
 */
export function readFileDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Convert an arbitrary image Data URL to PNG (and optionally strip near-white background for signatures).
 */
export async function processImageToPng(
  dataUrl: string,
  options?: { removeWhiteBg?: boolean; threshold?: number; maxWidth?: number }
): Promise<{ dataUrl: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const maxW = options?.maxWidth ?? 1600;
      const scale = img.naturalWidth > maxW ? maxW / img.naturalWidth : 1;
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);

      if (options?.removeWhiteBg) {
        const imageData = ctx.getImageData(0, 0, w, h);
        const data = imageData.data;
        const thresh = options.threshold ?? 220;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          if (lum > thresh) {
            data[i + 3] = 0;
          } else if (lum > thresh - 45) {
            const factor = (thresh - lum) / 45;
            data[i + 3] = Math.round(data[i + 3] * factor);
          }
        }
        ctx.putImageData(imageData, 0, 0);
      }

      resolve({ dataUrl: canvas.toDataURL('image/png'), width: w, height: h });
    };
    img.onerror = () => reject(new Error('Could not decode image.'));
    img.src = dataUrl;
  });
}

/**
 * Render a typed calligraphic signature onto a transparent PNG Data URL.
 */
export async function renderTypedSignature(
  text: string,
  fontFamily: string,
  color: string
): Promise<string> {
  if (document.fonts && document.fonts.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Ignore font load errors
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = 760;
  canvas.height = 220;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  let size = 104;
  ctx.font = `600 ${size}px ${fontFamily}`;
  while (size > 34 && ctx.measureText(text).width > canvas.width - 64) {
    size -= 6;
    ctx.font = `600 ${size}px ${fontFamily}`;
  }
  ctx.fillText(text || 'Signature', canvas.width / 2, canvas.height / 2 + 4);
  return canvas.toDataURL('image/png');
}

export function clonePages(pages: PageModel[]): PageModel[] {
  return JSON.parse(JSON.stringify(pages)) as PageModel[];
}

export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || '';
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export function safeFileStem(filename: string): string {
  return sanitizeFilename(filename.replace(/\.pdf$/i, ''), 'folio-document');
}
