import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, GitCompare, Upload } from 'lucide-react';
import type { PageModel } from '../types/pdf';
import { readFileBytes, uid } from '../utils/helpers';
import { extractNativeTextFromPage, loadPdfSource, renderPageToCanvas } from '../utils/pdfEngine';
import { buildPixelDiffCanvas, computeLineDiff } from '../utils/advancedPdfUtils';

interface LoadedCompareDoc {
  name: string;
  sourceId: string;
  bytes: Uint8Array;
  pages: PageModel[];
}

export function CompareView({
  onError,
}: {
  onError: (msg: string) => void;
}) {
  const inputARef = useRef<HTMLInputElement>(null);
  const inputBRef = useRef<HTMLInputElement>(null);
  const canvasARef = useRef<HTMLCanvasElement>(null);
  const canvasBRef = useRef<HTMLCanvasElement>(null);
  const diffHostRef = useRef<HTMLCanvasElement>(null);

  const [docA, setDocA] = useState<LoadedCompareDoc | null>(null);
  const [docB, setDocB] = useState<LoadedCompareDoc | null>(null);
  const [pageIdx, setPageIdx] = useState(0);
  const [mode, setMode] = useState<'diff' | 'side' | 'text'>('diff');
  const [sensitivity, setSensitivity] = useState(28);
  const [changePct, setChangePct] = useState<number | null>(null);
  const [textDiff, setTextDiff] = useState<{ kind: 'same' | 'added' | 'removed'; text: string }[]>([]);

  const loadFile = async (file: File, side: 'A' | 'B') => {
    try {
      const bytes = await readFileBytes(file);
      const sourceId = uid(`cmp_${side}`);
      const loaded = await loadPdfSource(sourceId, bytes, file.name);
      const obj = { name: file.name, sourceId, bytes, pages: loaded.pages };
      if (side === 'A') setDocA(obj);
      else setDocB(obj);
      setPageIdx(0);
    } catch {
      onError(`Could not load "${file.name}".`);
    }
  };

  const maxPages = Math.max(docA?.pages.length || 0, docB?.pages.length || 0);

  useEffect(() => {
    if (!docA || !docB) return;
    const pA = docA.pages[pageIdx];
    const pB = docB.pages[pageIdx];
    const srcMap = new Map<string, Uint8Array>([
      [docA.sourceId, docA.bytes],
      [docB.sourceId, docB.bytes],
    ]);

    const run = async () => {
      if (mode === 'text') {
        const tA = pA ? await extractNativeTextFromPage(pA, srcMap) : '';
        const tB = pB ? await extractNativeTextFromPage(pB, srcMap) : '';
        setTextDiff(computeLineDiff(tA, tB));
        return;
      }

      if (mode === 'side') {
        if (pA && canvasARef.current) {
          await renderPageToCanvas(pA, srcMap, canvasARef.current, 0.9, { dpr: 1.5 });
        }
        if (pB && canvasBRef.current) {
          await renderPageToCanvas(pB, srcMap, canvasBRef.current, 0.9, { dpr: 1.5 });
        }
        return;
      }

      // Pixel diff mode
      const tmpA = document.createElement('canvas');
      const tmpB = document.createElement('canvas');
      if (pA) await renderPageToCanvas(pA, srcMap, tmpA, 1.1, { dpr: 1 });
      if (pB) await renderPageToCanvas(pB, srcMap, tmpB, 1.1, { dpr: 1 });
      const { diffCanvas, changePercent } = buildPixelDiffCanvas(tmpA, tmpB, sensitivity);
      setChangePct(changePercent);
      const target = diffHostRef.current;
      if (target) {
        target.width = diffCanvas.width;
        target.height = diffCanvas.height;
        target.getContext('2d')?.drawImage(diffCanvas, 0, 0);
      }
    };
    run().catch(() => undefined);
  }, [docA, docB, pageIdx, mode, sensitivity]);

  return (
    <div className="module-page">
      <div className="module-header">
        <div>
          <h1>
            <GitCompare size={22} color="var(--accent)" />
            PDF Comparison
          </h1>
          <p>Compare revised contracts, invoices, or engineering PDF drawings visually (pixel diff) or line-by-line — 100% locally.</p>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
        <div className="dropzone-card" style={{ padding: 20 }} onClick={() => inputARef.current?.click()}>
          <Upload size={18} color="var(--accent)" />
          <div style={{ fontWeight: 600 }}>{docA ? docA.name : 'Document A (Original)'}</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {docA ? `${docA.pages.length} page(s) loaded` : 'Click to pick original PDF'}
          </div>
        </div>
        <div className="dropzone-card" style={{ padding: 20 }} onClick={() => inputBRef.current?.click()}>
          <Upload size={18} color="var(--info)" />
          <div style={{ fontWeight: 600 }}>{docB ? docB.name : 'Document B (Revised)'}</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {docB ? `${docB.pages.length} page(s) loaded` : 'Click to pick revised PDF'}
          </div>
        </div>
      </div>

      {docA && docB && (
        <div className="panel-card">
          <div className="prop-row" style={{ flexWrap: 'wrap', gap: 10 }}>
            <div className="segmented" style={{ width: 320 }}>
              <button className={mode === 'diff' ? 'active' : ''} onClick={() => setMode('diff')}>Visual Diff</button>
              <button className={mode === 'side' ? 'active' : ''} onClick={() => setMode('side')}>Side by Side</button>
              <button className={mode === 'text' ? 'active' : ''} onClick={() => setMode('text')}>Text Diff</button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              {mode === 'diff' && changePct !== null && (
                <span className={`badge ${changePct > 0.1 ? 'badge-accent' : 'badge-success'}`}>
                  {changePct}% changed
                </span>
              )}
              {mode === 'diff' && (
                <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
                  Sensitivity
                  <input type="range" min={10} max={60} value={sensitivity} onChange={(e) => setSensitivity(Number(e.target.value))} style={{ width: 80 }} />
                </label>
              )}
              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <button className="icon-btn icon-btn-sm" disabled={pageIdx <= 0} onClick={() => setPageIdx((i) => i - 1)}>
                  <ChevronLeft size={15} />
                </button>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>
                  {pageIdx + 1} / {maxPages}
                </span>
                <button className="icon-btn icon-btn-sm" disabled={pageIdx >= maxPages - 1} onClick={() => setPageIdx((i) => i + 1)}>
                  <ChevronRight size={15} />
                </button>
              </div>
            </div>
          </div>

          {mode === 'diff' && (
            <div style={{ display: 'flex', justifyContent: 'center', background: 'var(--bg-canvas)', padding: 18, borderRadius: 10, overflow: 'auto' }}>
              <canvas ref={diffHostRef} style={{ maxWidth: '100%', height: 'auto', boxShadow: 'var(--shadow-md)', background: '#fff' }} />
            </div>
          )}

          {mode === 'side' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, background: 'var(--bg-canvas)', padding: 16, borderRadius: 10 }}>
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: 11.5, fontWeight: 600, marginBottom: 6, color: 'var(--text-secondary)' }}>A: {docA.name}</div>
                <canvas ref={canvasARef} style={{ maxWidth: '100%', height: 'auto', boxShadow: 'var(--shadow-sm)', background: '#fff' }} />
              </div>
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: 11.5, fontWeight: 600, marginBottom: 6, color: 'var(--text-secondary)' }}>B: {docB.name}</div>
                <canvas ref={canvasBRef} style={{ maxWidth: '100%', height: 'auto', boxShadow: 'var(--shadow-sm)', background: '#fff' }} />
              </div>
            </div>
          )}

          {mode === 'text' && (
            <div className="diff-text-box">
              {textDiff.length === 0 ? (
                <div style={{ color: 'var(--text-muted)', padding: 12 }}>No embedded text found on this page.</div>
              ) : (
                textDiff.map((line, i) => (
                  <div key={i} className={`diff-line ${line.kind}`}>
                    <span className="diff-gutter">{line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ' '}</span>
                    <span>{line.text || ' '}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      <input ref={inputARef} type="file" accept="application/pdf" style={{ display: 'none' }}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) loadFile(f, 'A'); e.target.value = ''; }} />
      <input ref={inputBRef} type="file" accept="application/pdf" style={{ display: 'none' }}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) loadFile(f, 'B'); e.target.value = ''; }} />
    </div>
  );
}
