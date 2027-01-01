import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  EyeOff,
  FileCheck2,
  Info,
  Lock,
  Shield,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { OcrPageResult, PageModel, PdfMetadata } from '../types/pdf';
import { downloadBytes, ensurePdfExt, safeFileStem } from '../utils/helpers';
import { computeSha256Hex, exportWithPermanentRedaction } from '../utils/advancedPdfUtils';
import { buildExportPdfBytes } from '../utils/pdfEngine';

interface SecurityViewProps {
  hasActiveDoc: boolean;
  docTitle: string;
  pages: PageModel[];
  sources: Map<string, Uint8Array>;
  ocrResults: Record<string, OcrPageResult>;
  metadata: PdfMetadata;
  onChangeMetadata: (meta: PdfMetadata) => void;
  onGoToEditorRedact: () => void;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

export function SecurityView({
  hasActiveDoc,
  docTitle,
  pages,
  sources,
  ocrResults,
  metadata,
  onChangeMetadata,
  onGoToEditorRedact,
  onSuccess,
  onError,
}: SecurityViewProps) {
  const [sha256, setSha256] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [stripMeta, setStripMeta] = useState(true);
  const [busy, setBusy] = useState(false);

  const redactCount = pages.reduce(
    (s, p) => s + p.annotations.filter((a) => a.type === 'redact').length,
    0
  );
  const redactPageCount = pages.filter((p) => p.annotations.some((a) => a.type === 'redact')).length;

  useEffect(() => {
    if (!hasActiveDoc) {
      setSha256('');
      return;
    }
    const first = Array.from(sources.values())[0];
    if (first && first.byteLength > 0) {
      computeSha256Hex(first).then(setSha256).catch(() => setSha256(''));
      return;
    }
    buildExportPdfBytes(pages, sources, ocrResults, {
      filename: docTitle,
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
      pageNumberPos: 'bottom-right',
      metadata,
    })
      .then(computeSha256Hex)
      .then(setSha256)
      .catch(() => setSha256(''));
  }, [hasActiveDoc, sources, pages, ocrResults, docTitle, metadata]);

  const handlePermanentRedactExport = async () => {
    if (!hasActiveDoc) return;
    setBusy(true);
    try {
      const res = await exportWithPermanentRedaction(pages, sources, ocrResults, metadata, stripMeta);
      const name = ensurePdfExt(`${safeFileStem(docTitle)}_redacted`);
      downloadBytes(res.bytes, name);
      onSuccess(
        res.redactedPages > 0
          ? `Exported "${name}" with ${res.redactedPages} page(s) permanently raster-redacted.`
          : `Exported "${name}" with metadata cleaned.`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Redaction export failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleStripMetaExport = async () => {
    if (!hasActiveDoc) return;
    setBusy(true);
    try {
      const emptyMeta: PdfMetadata = { title: '', author: '', subject: '', keywords: '' };
      onChangeMetadata(emptyMeta);
      const bytes = await buildExportPdfBytes(pages, sources, ocrResults, {
        filename: ensurePdfExt(`${safeFileStem(docTitle)}_clean`),
        flattenForms: false,
        includeOcrLayer: true,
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
        metadata: emptyMeta,
      });
      downloadBytes(bytes, ensurePdfExt(`${safeFileStem(docTitle)}_clean`));
      onSuccess('Metadata stripped and clean PDF downloaded.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Metadata cleanup failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="module-page">
      <div className="module-header">
        <div>
          <h1>
            <Shield size={22} color="var(--accent)" />
            PDF Security &amp; Privacy
          </h1>
          <p>True permanent raster redaction, metadata removal, and real SHA-256 document integrity verification.</p>
        </div>
      </div>

      {/* Permanent Redaction Card */}
      <div className="panel-card">
        <div className="prop-row">
          <div>
            <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
              <EyeOff size={17} color="var(--accent)" />
              Permanent Redaction
            </h3>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--text-secondary)' }}>
              Unlike superficial black boxes, pages containing redaction marks are rasterized at 2× resolution on export so the underlying PDF text bytes are <strong>permanently destroyed</strong>.
            </p>
          </div>
          <span className={`badge ${redactCount > 0 ? 'badge-accent' : ''}`}>
            {redactCount} mark{redactCount === 1 ? '' : 's'} on {redactPageCount} page{redactPageCount === 1 ? '' : 's'}
          </span>
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13 }}>
          <input type="checkbox" checked={stripMeta} onChange={(e) => setStripMeta(e.target.checked)} />
          Also strip document metadata (author, title, subject, keywords) during redaction export
        </label>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn" disabled={!hasActiveDoc} onClick={onGoToEditorRedact}>
            <EyeOff size={14} /> Place Redaction Boxes in Editor
          </button>
          <button
            className="btn btn-primary"
            disabled={!hasActiveDoc || busy || redactCount === 0}
            onClick={handlePermanentRedactExport}
          >
            <Download size={14} /> {busy ? 'Redacting…' : 'Export Permanently Redacted PDF'}
          </button>
        </div>
      </div>

      {/* Metadata Cleaner */}
      <div className="panel-card">
        <div className="prop-row">
          <div>
            <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Trash2 size={17} color="var(--accent)" />
              Metadata Inspector &amp; Cleaner
            </h3>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--text-secondary)' }}>
              Remove hidden identifying details before sharing PDFs externally.
            </p>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 12 }}>
          <div className="field-group">
            <label>Title</label>
            <input className="input" value={metadata.title} onChange={(e) => onChangeMetadata({ ...metadata, title: e.target.value })} />
          </div>
          <div className="field-group">
            <label>Author</label>
            <input className="input" value={metadata.author} onChange={(e) => onChangeMetadata({ ...metadata, author: e.target.value })} />
          </div>
          <div className="field-group">
            <label>Subject</label>
            <input className="input" value={metadata.subject} onChange={(e) => onChangeMetadata({ ...metadata, subject: e.target.value })} />
          </div>
          <div className="field-group">
            <label>Keywords</label>
            <input className="input" value={metadata.keywords} onChange={(e) => onChangeMetadata({ ...metadata, keywords: e.target.value })} />
          </div>
        </div>
        <div>
          <button className="btn" disabled={!hasActiveDoc || busy} onClick={handleStripMetaExport}>
            <ShieldCheck size={14} /> Strip All Metadata &amp; Download Clean PDF
          </button>
        </div>
      </div>

      {/* SHA-256 Verification */}
      <div className="panel-card">
        <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
          <FileCheck2 size={17} color="var(--success)" />
          SHA-256 Document Integrity Hash
        </h3>
        <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)' }}>
          Cryptographic fingerprint computed locally via Web Crypto API to verify a file has not been altered.
        </p>
        {sha256 ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <code
              style={{
                flex: 1,
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 6,
                padding: '8px 10px',
                fontFamily: 'var(--font-mono)',
                fontSize: 11.5,
                wordBreak: 'break-all',
              }}
            >
              {sha256}
            </code>
            <button
              className="btn btn-sm"
              onClick={() => {
                navigator.clipboard?.writeText(sha256).catch(() => undefined);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        ) : (
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
            Open a PDF to compute its SHA-256 hash.
          </div>
        )}
      </div>

      {/* Honest Transparency on AES-256 Encryption & PKI Certificates */}
      <div className="info-note">
        <Lock size={15} />
        <span>
          <strong>Honest Security Disclosure:</strong> Standard PDF <strong>AES-256 password encryption</strong>, print/copy permission bits, and <strong>CA-issued X.509 cryptographic digital signatures</strong> cannot be natively generated by pure `pdf-lib` in-browser without an external engine (such as `qpdf` WASM or a trusted PKI server). We never fake password locks or certificate signatures.
        </span>
      </div>

      {!hasActiveDoc && (
        <div className="info-note warning">
          <Info size={15} />
          <span>Open a PDF in the Editor (or load the sample PDF on Dashboard) to use redaction, metadata cleanup, and hashing.</span>
        </div>
      )}
    </div>
  );
}
