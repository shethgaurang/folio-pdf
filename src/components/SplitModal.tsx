import { useMemo, useState } from 'react';
import { Download, Scissors, X } from 'lucide-react';
import type { OcrPageResult, PageModel } from '../types/pdf';
import { downloadBlob, ensurePdfExt, parsePageRange, parseSplitGroups, safeFileStem } from '../utils/helpers';
import { buildExportPdfBytes, splitPagesToZip } from '../utils/pdfEngine';

interface SplitModalProps {
  pages: PageModel[];
  sources: Map<string, Uint8Array>;
  ocrResults: Record<string, OcrPageResult>;
  docTitle: string;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
  onClose: () => void;
}

export function SplitModal({
  pages,
  sources,
  ocrResults,
  docTitle,
  onSuccess,
  onError,
  onClose,
}: SplitModalProps) {
  const [mode, setMode] = useState<'every' | 'interval' | 'ranges' | 'extract'>('every');
  const [interval, setIntervalVal] = useState(1);
  const [rangesInput, setRangesInput] = useState(
    pages.length >= 2 ? `1-${Math.ceil(pages.length / 2)}, ${Math.ceil(pages.length / 2) + 1}-${pages.length}` : '1'
  );
  const [extractInput, setExtractInput] = useState('1');
  const [includeEdits, setIncludeEdits] = useState(true);
  const [busy, setBusy] = useState(false);

  const previewGroups = useMemo(() => {
    const total = pages.length;
    if (mode === 'every') {
      return Array.from({ length: total }, (_, i) => [i]);
    }
    if (mode === 'interval') {
      const step = Math.max(1, interval);
      const out: number[][] = [];
      for (let i = 0; i < total; i += step) {
        out.push(Array.from({ length: Math.min(step, total - i) }, (_, k) => i + k));
      }
      return out;
    }
    if (mode === 'ranges') {
      return parseSplitGroups(rangesInput, total);
    }
    const single = parsePageRange(extractInput, total);
    return single.length > 0 ? [single] : [];
  }, [mode, interval, rangesInput, extractInput, pages.length]);

  const handleRun = async () => {
    if (previewGroups.length === 0) return;
    setBusy(true);
    try {
      const stem = safeFileStem(docTitle);
      if (mode === 'extract' || previewGroups.length === 1) {
        const indices = previewGroups[0];
        const subset = indices.map((i) => (includeEdits ? pages[i] : { ...pages[i], annotations: [] }));
        const bytes = await buildExportPdfBytes(subset, sources, ocrResults, {
          filename: ensurePdfExt(`${stem}_extracted`),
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
          metadata: { title: `${stem} (Extracted)`, author: '', subject: '', keywords: '' },
        });
        const copy = new Uint8Array(bytes.length);
        copy.set(bytes);
        downloadBlob(new Blob([copy], { type: 'application/pdf' }), ensurePdfExt(`${stem}_extracted`));
        onSuccess(`Extracted ${indices.length} page(s) to PDF.`);
      } else {
        const { zipBlob, fileCount } = await splitPagesToZip(
          pages,
          sources,
          ocrResults,
          previewGroups,
          docTitle,
          includeEdits
        );
        downloadBlob(zipBlob, `${stem}_split_${fileCount}_pdfs.zip`);
        onSuccess(`Split into ${fileCount} PDF files and downloaded as ZIP.`);
      }
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Split failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" id="split-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>
            <Scissors size={18} color="var(--accent)" />
            Split PDF ({pages.length} page{pages.length === 1 ? '' : 's'})
          </h2>
          <button className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div className="segmented">
            <button id="split-mode-every" className={mode === 'every' ? 'active' : ''} onClick={() => setMode('every')}>
              Every Page
            </button>
            <button id="split-mode-interval" className={mode === 'interval' ? 'active' : ''} onClick={() => setMode('interval')}>
              Every N
            </button>
            <button id="split-mode-ranges" className={mode === 'ranges' ? 'active' : ''} onClick={() => setMode('ranges')}>
              Custom Ranges
            </button>
            <button id="split-mode-extract" className={mode === 'extract' ? 'active' : ''} onClick={() => setMode('extract')}>
              Extract
            </button>
          </div>

          {mode === 'every' && (
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              Splits each page into its own standalone PDF file inside a single ZIP download.
            </div>
          )}

          {mode === 'interval' && (
            <div className="field-group">
              <label>Pages per split PDF file</label>
              <input
                type="number"
                className="input"
                min={1}
                max={pages.length}
                value={interval}
                onChange={(e) => setIntervalVal(Math.max(1, Number(e.target.value) || 1))}
              />
            </div>
          )}

          {mode === 'ranges' && (
            <div className="field-group">
              <label>Comma-separated page ranges (each creates one PDF)</label>
              <input
                id="split-ranges-input"
                className="input"
                placeholder="e.g. 1-2, 3, 4-6"
                value={rangesInput}
                onChange={(e) => setRangesInput(e.target.value)}
              />
            </div>
          )}

          {mode === 'extract' && (
            <div className="field-group">
              <label>Pages to extract into one new PDF</label>
              <input
                id="split-extract-input"
                className="input"
                placeholder="e.g. 1, 3-5"
                value={extractInput}
                onChange={(e) => setExtractInput(e.target.value)}
              />
            </div>
          )}

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12.5 }}>
            <input
              type="checkbox"
              checked={includeEdits}
              onChange={(e) => setIncludeEdits(e.target.checked)}
            />
            Include edits, signatures, annotations &amp; OCR layer
          </label>

          <div className="prop-section" style={{ borderBottom: 'none', paddingBottom: 0 }}>
            <span className="prop-label">
              Output Preview ({previewGroups.length} file{previewGroups.length === 1 ? '' : 's'})
            </span>
            <div className="range-pill-grid">
              {previewGroups.slice(0, 24).map((grp, i) => {
                const label =
                  grp.length === 1
                    ? `Page ${grp[0] + 1}`
                    : `Pages ${grp[0] + 1}–${grp[grp.length - 1] + 1} (${grp.length})`;
                return (
                  <div key={i} className="range-pill">
                    <span style={{ color: 'var(--accent)', fontWeight: 600 }}>#{i + 1}</span>
                    <span>{label}</span>
                  </div>
                );
              })}
              {previewGroups.length > 24 && (
                <div className="range-pill">+{previewGroups.length - 24} more...</div>
              )}
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            id="btn-confirm-split"
            className="btn btn-primary"
            disabled={busy || previewGroups.length === 0}
            onClick={handleRun}
          >
            <Download size={14} />
            {busy
              ? 'Splitting...'
              : mode === 'extract' || previewGroups.length === 1
              ? 'Download Extracted PDF'
              : `Split & Download ZIP (${previewGroups.length})`}
          </button>
        </div>
      </div>
    </div>
  );
}
