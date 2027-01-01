import { createWorker, type Worker } from 'tesseract.js';
import type { OcrPageResult, OcrWord, PageModel } from '../types/pdf';
import { renderPageToCanvas } from './pdfEngine';

export interface OcrLanguageOption {
  code: string;
  label: string;
}

export const OCR_LANGUAGES: OcrLanguageOption[] = [
  { code: 'eng', label: 'English (eng)' },
  { code: 'hin', label: 'Hindi (hin)' },
  { code: 'spa', label: 'Spanish (spa)' },
  { code: 'fra', label: 'French (fra)' },
  { code: 'deu', label: 'German (deu)' },
  { code: 'ita', label: 'Italian (ita)' },
  { code: 'por', label: 'Portuguese (por)' },
  { code: 'jpn', label: 'Japanese (jpn)' },
  { code: 'chi_sim', label: 'Chinese Simplified (chi_sim)' },
];

export interface OcrProgressUpdate {
  stage: string;
  progress: number; // 0..1
  pageIndex: number;
  totalPages: number;
}

/**
 * Run real in-browser OCR using Tesseract.js v7 on one or more PDF pages.
 */
export async function runOcrOnPages(
  pages: PageModel[],
  sources: Map<string, Uint8Array>,
  language: string,
  onProgress?: (update: OcrProgressUpdate) => void
): Promise<OcrPageResult[]> {
  let worker: Worker | null = null;
  const results: OcrPageResult[] = [];
  const total = pages.length;

  try {
    let activePageIdx = 0;
    onProgress?.({ stage: 'Loading OCR engine...', progress: 0.05, pageIndex: 0, totalPages: total });

    worker = await createWorker(language, undefined, {
      logger: (msg) => {
        if (msg.status === 'recognizing text') {
          const overall = (activePageIdx + msg.progress) / Math.max(1, total);
          onProgress?.({
            stage: `Recognizing page ${activePageIdx + 1} of ${total}`,
            progress: Math.min(0.99, Math.max(0.08, overall)),
            pageIndex: activePageIdx,
            totalPages: total,
          });
        } else if (msg.status) {
          onProgress?.({
            stage: msg.status.charAt(0).toUpperCase() + msg.status.slice(1),
            progress: Math.min(0.18, 0.04 + msg.progress * 0.14),
            pageIndex: activePageIdx,
            totalPages: total,
          });
        }
      },
    });

    for (let i = 0; i < pages.length; i += 1) {
      activePageIdx = i;
      const page = pages[i];
      onProgress?.({
        stage: `Rendering page ${i + 1} of ${total} for OCR...`,
        progress: i / Math.max(1, total),
        pageIndex: i,
        totalPages: total,
      });

      const canvas = document.createElement('canvas');
      // 2.0x render scale gives crisp glyphs for accurate OCR recognition
      await renderPageToCanvas(page, sources, canvas, 2.0, { dpr: 1 });
      const imgW = canvas.width || 1;
      const imgH = canvas.height || 1;

      const res = await worker.recognize(canvas, {}, { text: true, blocks: true });
      const data = res.data;

      const words: OcrWord[] = [];
      const blocks = data.blocks || [];
      for (const block of blocks) {
        for (const para of block.paragraphs || []) {
          for (const line of para.lines || []) {
            for (const w of line.words || []) {
              const clean = (w.text || '').trim();
              if (!clean) continue;
              words.push({
                text: clean,
                confidence: w.confidence ?? 0,
                bbox: {
                  x0: w.bbox.x0 / imgW,
                  y0: w.bbox.y0 / imgH,
                  x1: w.bbox.x1 / imgW,
                  y1: w.bbox.y1 / imgH,
                },
              });
            }
          }
        }
      }

      results.push({
        pageId: page.id,
        text: (data.text || '').trim(),
        confidence: Math.round(data.confidence || 0),
        words,
        language,
        completedAt: new Date().toLocaleTimeString(),
      });
    }

    onProgress?.({ stage: 'OCR complete', progress: 1, pageIndex: total - 1, totalPages: total });
    return results;
  } finally {
    if (worker) {
      await worker.terminate().catch(() => undefined);
    }
  }
}
