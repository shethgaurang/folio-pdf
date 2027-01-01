import { useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Download,
  FileImage,
  FileSpreadsheet,
  FileText,
  Info,
  Upload,
} from 'lucide-react';
import type { OcrPageResult, PageModel } from '../types/pdf';
import {
  downloadBlob,
  downloadText,
  ensurePdfExt,
  readFileDataUrl,
  safeFileStem,
} from '../utils/helpers';
import { createImagePageModel, buildExportPdfBytes, exportPagesAsImages } from '../utils/pdfEngine';
import {
  docxToPdfBytes,
  extractAllPagesText,
  htmlToPdfBytes,
  pagesTextToCsv,
  pagesTextToHtml,
  pagesTextToXlsxBlob,
  spreadsheetToPdfBytes,
  textToPdfBytes,
} from '../utils/converterEngine';

interface ConverterViewProps {
  hasActiveDoc: boolean;
  docTitle: string;
  pages: PageModel[];
  sources: Map<string, Uint8Array>;
  ocrResults: Record<string, OcrPageResult>;
  onOpenConvertedPdf: (bytes: Uint8Array, title: string) => void;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

export function ConverterView({
  hasActiveDoc,
  docTitle,
  pages,
  sources,
  ocrResults,
  onOpenConvertedPdf,
  onSuccess,
  onError,
}: ConverterViewProps) {
  const [tab, setTab] = useState<'to-pdf' | 'from-pdf'>('to-pdf');
  const [busy, setBusy] = useState(false);
  const [rawText, setRawText] = useState('');
  const [textMode, setTextMode] = useState<'txt' | 'html'>('txt');
  const [imgScale, setImgScale] = useState(2);

  const officeRef = useRef<HTMLInputElement>(null);
  const imgRef = useRef<HTMLInputElement>(null);
  const textFileRef = useRef<HTMLInputElement>(null);

  const runSafe = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Conversion failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleOfficeToPdf = (file: File) =>
    runSafe(async () => {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.docx')) {
        const res = await docxToPdfBytes(file);
        onOpenConvertedPdf(res.bytes, ensurePdfExt(file.name.replace(/\.docx$/i, '')));
        onSuccess(`Converted Word document "${file.name}" to PDF locally.`);
      } else if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) {
        const res = await spreadsheetToPdfBytes(file);
        onOpenConvertedPdf(res.bytes, ensurePdfExt(file.name.replace(/\.(xlsx|xls|csv)$/i, '')));
        onSuccess(`Converted "${file.name}" (${res.rowCount} rows) to PDF locally.`);
      } else if (lower.endsWith('.html') || lower.endsWith('.htm')) {
        const content = await file.text();
        const bytes = await htmlToPdfBytes(content, file.name);
        onOpenConvertedPdf(bytes, ensurePdfExt(file.name.replace(/\.html?$/i, '')));
        onSuccess(`Converted HTML "${file.name}" to PDF locally (scripts stripped).`);
      } else if (lower.endsWith('.txt') || lower.endsWith('.md') || lower.endsWith('.rtf')) {
        const content = await file.text();
        const bytes = await textToPdfBytes(content, file.name);
        onOpenConvertedPdf(bytes, ensurePdfExt(file.name.replace(/\.(txt|md|rtf)$/i, '')));
        onSuccess(`Converted "${file.name}" to PDF locally.`);
      } else {
        throw new Error('Supported formats: .docx, .xlsx, .xls, .csv, .html, .txt, .md, .rtf');
      }
    });

  const handleImagesToPdf = (files: FileList) =>
    runSafe(async () => {
      const imgPages: PageModel[] = [];
      for (const file of Array.from(files)) {
        const dataUrl = await readFileDataUrl(file);
        const mime = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
        imgPages.push(await createImagePageModel(dataUrl, mime, 'a4'));
      }
      if (imgPages.length === 0) return;
      const bytes = await buildExportPdfBytes(imgPages, new Map(), {}, {
        filename: 'images.pdf',
        flattenForms: false,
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
        pageNumberPos: 'bottom-center',
        metadata: { title: 'Images to PDF', author: '', subject: '', keywords: '' },
      });
      onOpenConvertedPdf(bytes, 'images-to-pdf.pdf');
      onSuccess(`Converted ${imgPages.length} image(s) to PDF locally.`);
    });

  const handlePasteConvert = () =>
    runSafe(async () => {
      if (!rawText.trim()) throw new Error('Enter some text or HTML first.');
      const bytes =
        textMode === 'html'
          ? await htmlToPdfBytes(rawText, 'HTML Document')
          : await textToPdfBytes(rawText, 'Text Document');
      onOpenConvertedPdf(bytes, `${textMode}-document.pdf`);
      onSuccess(`Generated PDF locally from ${textMode.toUpperCase()}.`);
    });

  const handleExportFromPdf = (target: 'png' | 'jpeg' | 'txt' | 'html' | 'csv' | 'xlsx' | 'doc' | 'doc-exact') =>
    runSafe(async () => {
      if (!hasActiveDoc) throw new Error('Open a PDF in the Editor first (or click Try Sample PDF on Dashboard).');
      const stem = safeFileStem(docTitle);
      if (target === 'png' || target === 'jpeg') {
        const idxs = Array.from({ length: pages.length }, (_, i) => i);
        const res = await exportPagesAsImages(pages, sources, idxs, target, imgScale, docTitle);
        downloadBlob(res.blob, res.filename);
        onSuccess(`Exported ${pages.length} page(s) to ${res.isZip ? 'ZIP' : target.toUpperCase()}.`);
        return;
      }
      if (target === 'doc') {
        const { pdfPagesToRealDocxBlob } = await import('../utils/converterEngine');
        const blob = await pdfPagesToRealDocxBlob(stem, pages, sources, ocrResults);
        downloadBlob(blob, `${stem}.docx`);
        onSuccess(`Exported universal Editable + Exact Format Word (.docx).`);
        return;
      }
      if (target === 'doc-exact') {
        const { pdfPagesToExactLayoutDocxBlob } = await import('../utils/converterEngine');
        const blob = await pdfPagesToExactLayoutDocxBlob(stem, pages, sources, ocrResults);
        downloadBlob(blob, `${stem}_exact_visual.docx`);
        onSuccess(`Exported 2.5× Exact Visual Image Word (.docx).`);
        return;
      }
      const extracted = await extractAllPagesText(pages, sources, ocrResults);
      if (target === 'txt') {
        downloadText(
          extracted.map((p) => `--- Page ${p.pageNum} ---\n${p.text}`).join('\n\n'),
          `${stem}.txt`
        );
      } else if (target === 'html') {
        downloadText(pagesTextToHtml(stem, extracted), `${stem}.html`, 'text/html;charset=utf-8');
      } else if (target === 'csv') {
        downloadText(pagesTextToCsv(extracted), `${stem}.csv`, 'text/csv;charset=utf-8');
      } else if (target === 'xlsx') {
        downloadBlob(pagesTextToXlsxBlob(extracted), `${stem}.xlsx`);
      }
      onSuccess(`Converted "${docTitle}" to .${target} locally.`);
    });

  return (
    <div className="module-page">
      <div className="module-header">
        <div>
          <h1>
            <ArrowLeftRight size={22} color="var(--accent)" />
            PDF Converter
          </h1>
          <p>Convert Office, spreadsheets, images, HTML, and text to and from PDF — 100% locally in your browser.</p>
        </div>
        <div className="segmented" style={{ width: 296 }}>
          <button className={tab === 'to-pdf' ? 'active' : ''} onClick={() => setTab('to-pdf')}>
            Convert to PDF
          </button>
          <button className={tab === 'from-pdf' ? 'active' : ''} onClick={() => setTab('from-pdf')}>
            Convert from PDF
          </button>
        </div>
      </div>

      {tab === 'to-pdf' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="action-grid">
            <button className="action-card" disabled={busy} onClick={() => officeRef.current?.click()}>
              <div className="action-card-icon"><FileText size={18} /></div>
              <h3>Word (.docx) → PDF</h3>
              <p>Extracts text cleanly via Mammoth and generates a formatted multi-page PDF locally.</p>
              <span className="card-cta"><Upload size={13} /> Select .docx</span>
            </button>
            <button className="action-card" disabled={busy} onClick={() => officeRef.current?.click()}>
              <div className="action-card-icon"><FileSpreadsheet size={18} /></div>
              <h3>Excel (.xlsx / .csv) → PDF</h3>
              <p>Converts spreadsheets directly into crisp landscape tabular PDF pages via SheetJS.</p>
              <span className="card-cta"><Upload size={13} /> Select spreadsheet</span>
            </button>
            <button className="action-card" disabled={busy} onClick={() => imgRef.current?.click()}>
              <div className="action-card-icon"><FileImage size={18} /></div>
              <h3>Images → PDF</h3>
              <p>Combine one or multiple JPG, PNG, WebP, or TIFF screenshots into a single A4 PDF.</p>
              <span className="card-cta"><Upload size={13} /> Select image(s)</span>
            </button>
          </div>

          <div className="panel-card">
            <div className="prop-row">
              <div>
                <h3 style={{ margin: 0, fontSize: 15 }}>Text, Markdown, or HTML → PDF</h3>
                <p style={{ margin: '2px 0 0', fontSize: 12.5, color: 'var(--text-muted)' }}>
                  Paste content directly or load a `.txt` / `.html` / `.rtf` file (scripts automatically stripped).
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <div className="segmented" style={{ width: 140 }}>
                  <button className={textMode === 'txt' ? 'active' : ''} onClick={() => setTextMode('txt')}>Text</button>
                  <button className={textMode === 'html' ? 'active' : ''} onClick={() => setTextMode('html')}>HTML</button>
                </div>
                <button className="btn btn-sm" onClick={() => textFileRef.current?.click()}>Load File</button>
              </div>
            </div>
            <textarea
              className="textarea mono-textarea"
              style={{ minHeight: 140 }}
              placeholder={textMode === 'html' ? '<h1>Title</h1><p>Paste safe HTML content…</p>' : 'Paste plain text or meeting notes to generate a PDF…'}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
            />
            <div className="prop-row">
              <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Runs completely on your device.</span>
              <button className="btn btn-primary" disabled={busy || !rawText.trim()} onClick={handlePasteConvert}>
                Generate PDF &amp; Open
              </button>
            </div>
          </div>

          <div className="info-note">
            <Info size={15} />
            <span>
              <strong>Engine transparency:</strong> PowerPoint (`.pptx`) full slide-layout rendering requires an external server engine and is not faked in-browser.
            </span>
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {!hasActiveDoc && (
            <div className="info-note warning">
              <Info size={15} />
              <span>Open a PDF in the <strong>PDF Editor</strong> or click <strong>Try Sample PDF</strong> on the Dashboard first to export from it.</span>
            </div>
          )}

          {/* Featured PDF to Word (.docx) Section */}
          <div className="panel-card">
            <span className="prop-label">Microsoft Word (.docx) Export</span>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <button
                className="action-card"
                disabled={busy || !hasActiveDoc}
                onClick={() => handleExportFromPdf('doc')}
              >
                <div className="prop-row" style={{ width: '100%' }}>
                  <div className="action-card-icon"><FileText size={18} /></div>
                  <span className="badge badge-info">Editable</span>
                </div>
                <h3>Word (.docx) — Editable + Exact Format</h3>
                <p>Universal engine for <strong>any PDF format</strong>: keeps exact logos, boxes, tables, shading &amp; layout in place at 2× quality with real editable Word text at exact coordinates.</p>
                <span className="card-cta"><Download size={13} /> Download Editable .docx</span>
              </button>

              <button
                className="action-card"
                disabled={busy || !hasActiveDoc}
                onClick={() => handleExportFromPdf('doc-exact')}
              >
                <div className="prop-row" style={{ width: '100%' }}>
                  <div className="action-card-icon"><FileImage size={18} /></div>
                  <span className="badge badge-success">Visual Image</span>
                </div>
                <h3>Word (.docx) — Exact Visual Image</h3>
                <p>2.5× print-grade pixel-for-pixel visual replica inside Word (non-editable image pages — ideal for archival printing or complex vector art).</p>
                <span className="card-cta"><Download size={13} /> Download Visual .docx</span>
              </button>
            </div>
          </div>

          <div className="panel-card">
            <div className="prop-row">
              <strong>Other Export Formats</strong>
              <select className="select" style={{ width: 180 }} value={imgScale} onChange={(e) => setImgScale(Number(e.target.value))}>
                <option value={1}>Image: Standard (1×)</option>
                <option value={2}>Image: High (2×)</option>
                <option value={3}>Image: Print (3×)</option>
              </select>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 10 }}>
              {[
                { id: 'png', label: 'PDF → PNG (ZIP)' },
                { id: 'jpeg', label: 'PDF → JPG (ZIP)' },
                { id: 'txt', label: 'PDF → Plain Text (.txt)' },
                { id: 'html', label: 'PDF → HTML (.html)' },
                { id: 'csv', label: 'PDF → CSV (.csv)' },
                { id: 'xlsx', label: 'PDF → Excel (.xlsx)' },
              ].map((fmt) => (
                <button
                  key={fmt.id}
                  className="btn"
                  disabled={busy || !hasActiveDoc}
                  onClick={() => handleExportFromPdf(fmt.id as 'png' | 'jpeg' | 'txt' | 'html' | 'csv' | 'xlsx')}
                >
                  <Download size={14} /> {fmt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="info-note">
            <Info size={15} />
            <span>
              *All conversions run 100% locally in your browser. <strong>Editable + Exact Format</strong> uses fixed-coordinate Word frames over a crisp 2× text-free graphics layer so any PDF (PO, invoice, form, resume, report) keeps its exact format. Scanned PDFs with no embedded text stay visual images unless OCR is run first. PowerPoint (`.pptx`) slide export requires an external server engine.
            </span>
          </div>
        </div>
      )}

      <input ref={officeRef} type="file" accept=".docx,.xlsx,.xls,.csv,.html,.htm,.txt,.md,.rtf" style={{ display: 'none' }}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) handleOfficeToPdf(f); e.target.value = ''; }} />
      <input ref={imgRef} type="file" accept="image/*" multiple style={{ display: 'none' }}
        onChange={(e) => { if (e.target.files?.length) handleImagesToPdf(e.target.files); e.target.value = ''; }} />
      <input ref={textFileRef} type="file" accept=".txt,.md,.html,.htm,.csv,.rtf" style={{ display: 'none' }}
        onChange={async (e) => { const f = e.target.files?.[0]; if (f) setRawText(await f.text()); e.target.value = ''; }} />
    </div>
  );
}
