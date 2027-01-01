import { useState } from 'react';
import { Download, FileImage, FileText, X } from 'lucide-react';
import type { ExportOptions, OcrPageResult, PageModel, PdfMetadata } from '../types/pdf';
import {
  downloadBlob,
  downloadBytes,
  downloadText,
  ensurePdfExt,
  parsePageRange,
  safeFileStem,
} from '../utils/helpers';
import { buildExportPdfBytes, exportPagesAsImages, extractNativeTextFromPage } from '../utils/pdfEngine';

interface ExportModalProps {
  pages: PageModel[];
  sources: Map<string, Uint8Array>;
  ocrResults: Record<string, OcrPageResult>;
  docTitle: string;
  metadata: PdfMetadata;
  currentPageIndex: number;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
  onClose: () => void;
}

export function ExportModal({
  pages,
  sources,
  ocrResults,
  docTitle,
  metadata,
  currentPageIndex,
  onSuccess,
  onError,
  onClose,
}: ExportModalProps) {
  const [tab, setTab] = useState<'pdf' | 'image' | 'text'>('pdf');
  const [busy, setBusy] = useState(false);

  const ocrCount = pages.filter((p) => Boolean(ocrResults[p.id])).length;

  const [opts, setOpts] = useState<ExportOptions>({
    filename: ensurePdfExt(docTitle),
    flattenForms: false,
    includeOcrLayer: ocrCount > 0,
    includeNotesAsStamps: false,
    pageRange: '',
    watermarkEnabled: false,
    watermarkText: 'CONFIDENTIAL',
    watermarkColor: '#c94a29',
    watermarkOpacity: 0.16,
    watermarkSize: 54,
    headerFooterEnabled: false,
    headerText: '',
    footerText: '',
    showPageNumbers: true,
    pageNumberPos: 'bottom-right',
    metadata: { ...metadata },
  });

  // Image export options
  const [imgFormat, setImgFormat] = useState<'png' | 'jpeg'>('png');
  const [imgScope, setImgScope] = useState<'current' | 'all' | 'range'>('all');
  const [imgRange, setImgRange] = useState('');
  const [imgScale, setImgScale] = useState(2);

  // Text export options
  const [textSource, setTextSource] = useState<'combined' | 'ocr' | 'embedded'>('combined');

  const handleExportPdf = async () => {
    setBusy(true);
    try {
      const bytes = await buildExportPdfBytes(pages, sources, ocrResults, opts);
      const name = ensurePdfExt(opts.filename || docTitle);
      downloadBytes(bytes, name);
      onSuccess(`Exported "${name}" (${Math.max(1, Math.round(bytes.byteLength / 1024))} KB).`);
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'PDF export failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleExportImages = async () => {
    setBusy(true);
    try {
      const indices =
        imgScope === 'current'
          ? [currentPageIndex]
          : imgScope === 'range'
          ? parsePageRange(imgRange, pages.length)
          : Array.from({ length: pages.length }, (_, i) => i);
      if (indices.length === 0) throw new Error('No pages match that range.');
      const res = await exportPagesAsImages(pages, sources, indices, imgFormat, imgScale, docTitle);
      downloadBlob(res.blob, res.filename);
      onSuccess(`Exported ${indices.length} page(s) as ${res.isZip ? 'ZIP' : imgFormat.toUpperCase()}.`);
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Image export failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleExportText = async () => {
    setBusy(true);
    try {
      const sections: string[] = [];
      for (let i = 0; i < pages.length; i += 1) {
        const p = pages[i];
        const ocr = ocrResults[p.id]?.text || '';
        let txt = '';
        if (textSource === 'ocr') {
          txt = ocr;
        } else if (textSource === 'embedded') {
          txt = await extractNativeTextFromPage(p, sources);
        } else {
          txt = ocr || (await extractNativeTextFromPage(p, sources));
        }
        sections.push(`--- Page ${i + 1} ---\n${txt || '(No text extracted)'}`);
      }
      const out = sections.join('\n\n');
      downloadText(out, `${safeFileStem(docTitle)}.txt`);
      onSuccess('Exported document text (.txt).');
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Text export failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card wide" id="export-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>
            <Download size={18} color="var(--accent)" />
            Export Document
          </h2>
          <button className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div className="segmented">
            <button id="export-tab-pdf" className={tab === 'pdf' ? 'active' : ''} onClick={() => setTab('pdf')}>
              PDF Document
            </button>
            <button id="export-tab-image" className={tab === 'image' ? 'active' : ''} onClick={() => setTab('image')}>
              Images (PNG / JPG)
            </button>
            <button id="export-tab-text" className={tab === 'text' ? 'active' : ''} onClick={() => setTab('text')}>
              Plain Text (.txt)
            </button>
          </div>

          {tab === 'pdf' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12 }}>
                <div className="field-group">
                  <label>Output Filename</label>
                  <input
                    id="export-filename-input"
                    className="input"
                    value={opts.filename}
                    onChange={(e) => setOpts({ ...opts, filename: e.target.value })}
                  />
                </div>
                <div className="field-group">
                  <label>Pages (blank = all {pages.length})</label>
                  <input
                    className="input"
                    placeholder={`1-${pages.length}`}
                    value={opts.pageRange}
                    onChange={(e) => setOpts({ ...opts, pageRange: e.target.value })}
                  />
                </div>
              </div>

              <div className="prop-section">
                <span className="prop-label">Content &amp; Form Options</span>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={opts.flattenForms}
                    onChange={(e) => setOpts({ ...opts, flattenForms: e.target.checked })}
                  />
                  Flatten fillable form fields (lock values permanently)
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={opts.includeOcrLayer}
                    disabled={ocrCount === 0}
                    onChange={(e) => setOpts({ ...opts, includeOcrLayer: e.target.checked })}
                  />
                  Embed invisible searchable OCR text layer ({ocrCount} page{ocrCount === 1 ? '' : 's'} ready)
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={opts.includeNotesAsStamps}
                    onChange={(e) => setOpts({ ...opts, includeNotesAsStamps: e.target.checked })}
                  />
                  Render sticky note comments as visible callout boxes
                </label>
              </div>

              <div className="prop-section">
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, cursor: 'pointer' }}>
                  <input
                    id="export-watermark-toggle"
                    type="checkbox"
                    checked={opts.watermarkEnabled}
                    onChange={(e) => setOpts({ ...opts, watermarkEnabled: e.target.checked })}
                  />
                  Add Diagonal Watermark
                </label>
                {opts.watermarkEnabled && (
                  <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 10, paddingTop: 4 }}>
                    <div className="field-group">
                      <label>Watermark Text</label>
                      <input
                        className="input"
                        value={opts.watermarkText}
                        onChange={(e) => setOpts({ ...opts, watermarkText: e.target.value })}
                      />
                    </div>
                    <div className="field-group">
                      <label>Opacity ({Math.round(opts.watermarkOpacity * 100)}%)</label>
                      <input
                        type="range"
                        min={0.06}
                        max={0.5}
                        step={0.02}
                        value={opts.watermarkOpacity}
                        onChange={(e) => setOpts({ ...opts, watermarkOpacity: Number(e.target.value) })}
                      />
                    </div>
                    <div className="field-group">
                      <label>Color</label>
                      <input
                        type="color"
                        value={opts.watermarkColor}
                        onChange={(e) => setOpts({ ...opts, watermarkColor: e.target.value })}
                        style={{ width: '100%', height: 32, border: '1px solid var(--border-default)', borderRadius: 6 }}
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="prop-section" style={{ borderBottom: 'none', paddingBottom: 0 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, cursor: 'pointer' }}>
                  <input
                    id="export-hf-toggle"
                    type="checkbox"
                    checked={opts.headerFooterEnabled}
                    onChange={(e) => setOpts({ ...opts, headerFooterEnabled: e.target.checked })}
                  />
                  Add Header, Footer &amp; Page Numbers
                </label>
                {opts.headerFooterEnabled && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, paddingTop: 4 }}>
                    <div className="field-group">
                      <label>Header Text</label>
                      <input
                        className="input"
                        placeholder="e.g. Company Confidential"
                        value={opts.headerText}
                        onChange={(e) => setOpts({ ...opts, headerText: e.target.value })}
                      />
                    </div>
                    <div className="field-group">
                      <label>Footer Text</label>
                      <input
                        className="input"
                        placeholder="e.g. Prepared with Folio PDF"
                        value={opts.footerText}
                        onChange={(e) => setOpts({ ...opts, footerText: e.target.value })}
                      />
                    </div>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={opts.showPageNumbers}
                        onChange={(e) => setOpts({ ...opts, showPageNumbers: e.target.checked })}
                      />
                      Show “Page X of Y”
                    </label>
                    <select
                      className="select"
                      value={opts.pageNumberPos}
                      onChange={(e) =>
                        setOpts({ ...opts, pageNumberPos: e.target.value as ExportOptions['pageNumberPos'] })
                      }
                    >
                      <option value="bottom-right">Bottom Right</option>
                      <option value="bottom-center">Bottom Center</option>
                      <option value="top-right">Top Right</option>
                    </select>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'image' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="field-group">
                  <label>Image Format</label>
                  <select className="select" value={imgFormat} onChange={(e) => setImgFormat(e.target.value as 'png' | 'jpeg')}>
                    <option value="png">PNG (Lossless, crisp text)</option>
                    <option value="jpeg">JPEG (Compact file size)</option>
                  </select>
                </div>
                <div className="field-group">
                  <label>Resolution Quality</label>
                  <select className="select" value={imgScale} onChange={(e) => setImgScale(Number(e.target.value))}>
                    <option value={1}>Standard (1× / 72 DPI)</option>
                    <option value={2}>High (2× / 144 DPI)</option>
                    <option value={3}>Print (3× / 216 DPI)</option>
                  </select>
                </div>
              </div>
              <div className="field-group">
                <label>Pages to Export</label>
                <div className="segmented">
                  <button className={imgScope === 'current' ? 'active' : ''} onClick={() => setImgScope('current')}>
                    Current Page ({currentPageIndex + 1})
                  </button>
                  <button className={imgScope === 'all' ? 'active' : ''} onClick={() => setImgScope('all')}>
                    All Pages ({pages.length} ZIP)
                  </button>
                  <button className={imgScope === 'range' ? 'active' : ''} onClick={() => setImgScope('range')}>
                    Custom Range
                  </button>
                </div>
              </div>
              {imgScope === 'range' && (
                <input
                  className="input"
                  placeholder="e.g. 1-2, 4"
                  value={imgRange}
                  onChange={(e) => setImgRange(e.target.value)}
                />
              )}
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Processed 100% locally in your browser. Multi-page exports bundle cleanly into a ZIP archive.
              </div>
            </div>
          )}

          {tab === 'text' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="field-group">
                <label>Text Source</label>
                <select
                  className="select"
                  value={textSource}
                  onChange={(e) => setTextSource(e.target.value as typeof textSource)}
                >
                  <option value="combined">Best Available (OCR when available, else embedded PDF text)</option>
                  <option value="embedded">Embedded PDF Text Layer Only</option>
                  <option value="ocr">OCR Results Only ({ocrCount} page{ocrCount === 1 ? '' : 's'})</option>
                </select>
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                Generates a structured plain-text file (<code>.txt</code>) containing page markers for all{' '}
                {pages.length} pages.
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            Generated locally · Zero cloud upload
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn" onClick={onClose}>
              Cancel
            </button>
            <button
              id="btn-confirm-export"
              className="btn btn-primary"
              disabled={busy}
              onClick={
                tab === 'pdf'
                  ? handleExportPdf
                  : tab === 'image'
                  ? handleExportImages
                  : handleExportText
              }
            >
              {tab === 'pdf' && <Download size={14} />}
              {tab === 'image' && <FileImage size={14} />}
              {tab === 'text' && <FileText size={14} />}
              {busy
                ? 'Exporting...'
                : tab === 'pdf'
                ? 'Download PDF'
                : tab === 'image'
                ? 'Download Image(s)'
                : 'Download .txt'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
