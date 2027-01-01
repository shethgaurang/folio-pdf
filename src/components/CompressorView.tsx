import { useRef, useState } from 'react';
import { Download, Info, Minimize2, Upload, XCircle } from 'lucide-react';
import type { PageModel } from '../types/pdf';
import { downloadBytes, ensurePdfExt, readFileBytes, safeFileStem, uid } from '../utils/helpers';
import { loadPdfSource } from '../utils/pdfEngine';
import { compressPdfLocally } from '../utils/advancedPdfUtils';
import { formatBytes } from '../utils/localDb';

interface CompressorViewProps {
  hasActiveDoc: boolean;
  docTitle: string;
  pages: PageModel[];
  sources: Map<string, Uint8Array>;
  onOpenCompressed: (bytes: Uint8Array, title: string) => void;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

type Preset = 'high' | 'medium' | 'low' | 'custom';

export function CompressorView({
  hasActiveDoc,
  docTitle,
  pages,
  sources,
  onOpenCompressed,
  onSuccess,
  onError,
}: CompressorViewProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const cancelRef = useRef({ cancelled: false });

  const [preset, setPreset] = useState<Preset>('medium');
  const [scale, setScale] = useState(1.2);
  const [quality, setQuality] = useState(0.68);
  const [stripMeta, setStripMeta] = useState(true);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [result, setResult] = useState<{
    originalBytes: number;
    compressedBytes: number;
    bytes: Uint8Array;
    name: string;
  } | null>(null);

  const selectPreset = (p: Preset) => {
    setPreset(p);
    if (p === 'high') {
      setScale(0.95);
      setQuality(0.48);
    } else if (p === 'medium') {
      setScale(1.25);
      setQuality(0.68);
    } else if (p === 'low') {
      setScale(1.65);
      setQuality(0.84);
    }
  };

  const runCompression = async (
    targetPages: PageModel[],
    targetSources: Map<string, Uint8Array>,
    origSize: number,
    name: string
  ) => {
    cancelRef.current = { cancelled: false };
    setBusy(true);
    setProgress(0);
    setResult(null);
    try {
      const out = await compressPdfLocally(
        targetPages,
        targetSources,
        scale,
        quality,
        stripMeta,
        (pct, label) => {
          setProgress(pct);
          setStatus(label);
        },
        cancelRef.current
      );
      setResult({
        originalBytes: origSize,
        compressedBytes: out.byteLength,
        bytes: out,
        name: ensurePdfExt(`${safeFileStem(name)}_compressed`),
      });
      onSuccess(`Compression finished locally (${formatBytes(out.byteLength)}).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Compression failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCompressActive = async () => {
    if (!hasActiveDoc) return;
    let total = 0;
    for (const b of sources.values()) total += b.byteLength;
    if (total === 0) total = pages.length * 18000;
    await runCompression(pages, sources, total, docTitle);
  };

  const handlePickFile = async (file: File) => {
    const bytes = await readFileBytes(file);
    const sid = uid('cmp');
    const map = new Map<string, Uint8Array>([[sid, bytes]]);
    const loaded = await loadPdfSource(sid, bytes, file.name);
    await runCompression(loaded.pages, map, bytes.byteLength, file.name);
  };

  const reductionPct = result
    ? Math.round(((result.originalBytes - result.compressedBytes) / Math.max(result.originalBytes, 1)) * 100)
    : 0;

  return (
    <div className="module-page">
      <div className="module-header">
        <div>
          <h1>
            <Minimize2 size={22} color="var(--accent)" />
            PDF Compressor
          </h1>
          <p>Optimize page images, remove metadata, and shrink heavy PDF files locally in your browser.</p>
        </div>
      </div>

      <div className="panel-card">
        <span className="prop-label">Compression Level</span>
        <div className="segmented">
          {(['high', 'medium', 'low', 'custom'] as Preset[]).map((p) => (
            <button key={p} className={preset === p ? 'active' : ''} onClick={() => selectPreset(p)}>
              {p === 'high' && 'High (Smallest)'}
              {p === 'medium' && 'Medium (Balanced)'}
              {p === 'low' && 'Low (Best Quality)'}
              {p === 'custom' && 'Custom'}
            </button>
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <div className="field-group">
            <label>Resolution Scale: {scale.toFixed(2)}× (~{Math.round(scale * 72)} DPI)</label>
            <input
              type="range"
              min={0.75}
              max={2.2}
              step={0.05}
              value={scale}
              onChange={(e) => {
                setPreset('custom');
                setScale(Number(e.target.value));
              }}
            />
          </div>
          <div className="field-group">
            <label>JPEG Quality: {Math.round(quality * 100)}%</label>
            <input
              type="range"
              min={0.3}
              max={0.95}
              step={0.05}
              value={quality}
              onChange={(e) => {
                setPreset('custom');
                setQuality(Number(e.target.value));
              }}
            />
          </div>
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13 }}>
          <input type="checkbox" checked={stripMeta} onChange={(e) => setStripMeta(e.target.checked)} />
          Strip document metadata (author, keywords, producer info)
        </label>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn btn-primary" disabled={busy || !hasActiveDoc} onClick={handleCompressActive}>
            <Minimize2 size={14} /> Compress Active PDF {hasActiveDoc ? `(${pages.length}p)` : ''}
          </button>
          <button className="btn" disabled={busy} onClick={() => fileRef.current?.click()}>
            <Upload size={14} /> Choose Another PDF
          </button>
          {busy && (
            <button className="btn btn-danger" onClick={() => { cancelRef.current.cancelled = true; }}>
              <XCircle size={14} /> Cancel
            </button>
          )}
        </div>

        {busy && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div className="prop-row" style={{ fontSize: 12 }}>
              <span>{status}</span>
              <span style={{ fontFamily: 'var(--font-mono)' }}>{Math.round(progress * 100)}%</span>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
          </div>
        )}
      </div>

      {result && (
        <div className="panel-card" style={{ borderColor: reductionPct > 0 ? 'var(--success)' : 'var(--warning)' }}>
          <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
            <div className="stat-card">
              <span className="stat-label">Original Size</span>
              <strong className="stat-value">{formatBytes(result.originalBytes)}</strong>
            </div>
            <div className="stat-card">
              <span className="stat-label">Compressed Size</span>
              <strong className="stat-value">{formatBytes(result.compressedBytes)}</strong>
            </div>
            <div className="stat-card">
              <span className="stat-label">Size Change</span>
              <strong
                className="stat-value"
                style={{ color: reductionPct > 0 ? 'var(--success)' : 'var(--warning)' }}
              >
                {reductionPct > 0 ? `−${reductionPct}%` : `+${Math.abs(reductionPct)}%`}
              </strong>
            </div>
          </div>
          {reductionPct <= 0 && (
            <div className="info-note warning">
              <Info size={15} />
              <span>
                This file is already compact vector text, so rasterizing increased its size. Keep the original or try a lower DPI/quality.
              </span>
            </div>
          )}
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="btn btn-primary" onClick={() => downloadBytes(result.bytes, result.name)}>
              <Download size={14} /> Download Compressed PDF
            </button>
            <button className="btn" onClick={() => onOpenCompressed(result.bytes, result.name)}>
              Open in Editor
            </button>
          </div>
        </div>
      )}

      <input ref={fileRef} type="file" accept="application/pdf" style={{ display: 'none' }}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) handlePickFile(f); e.target.value = ''; }} />
    </div>
  );
}
