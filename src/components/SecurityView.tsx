import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileCheck2,
  KeyRound,
  Lock,
  Shield,
  ShieldCheck,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import { encryptPDF } from '@pdfsmaller/pdf-encrypt-lite';
import { PDFDocument } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import type { OcrPageResult, PageModel, PdfMetadata } from '../types/pdf';
import { dataUrlToBytes, downloadBytes, ensurePdfExt, readFileBytes, safeFileStem } from '../utils/helpers';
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
  const protectFileRef = useRef<HTMLInputElement>(null);
  const unlockFileRef = useRef<HTMLInputElement>(null);

  const [sha256, setSha256] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [stripMeta, setStripMeta] = useState(true);
  const [busy, setBusy] = useState(false);

  // Real Password Protection state (RC4 128-bit standard PDF encryption)
  const [userPassword, setUserPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [allowPrinting, setAllowPrinting] = useState(true);
  const [allowCopying, setAllowCopying] = useState(false);
  const [allowModifying, setAllowModifying] = useState(false);
  const [allowAnnotating, setAllowAnnotating] = useState(true);
  const [externalProtectFile, setExternalProtectFile] = useState<{ name: string; bytes: Uint8Array } | null>(null);

  // Unlock authorized PDF state
  const [unlockFile, setUnlockFile] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [unlockPassword, setUnlockPassword] = useState('');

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
      watermarkColor: '#2563eb',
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

  const handlePasswordProtect = async () => {
    if (!userPassword && !ownerPassword) {
      onError('Enter an open password or owner password first.');
      return;
    }
    if (userPassword && confirmPassword && userPassword !== confirmPassword) {
      onError('Passwords do not match.');
      return;
    }
    if (!hasActiveDoc && !externalProtectFile) {
      onError('Open a PDF in the Editor or choose a PDF file to protect.');
      return;
    }

    setBusy(true);
    try {
      let rawBytes: Uint8Array;
      let baseName = docTitle;
      if (externalProtectFile) {
        rawBytes = externalProtectFile.bytes;
        baseName = externalProtectFile.name;
      } else {
        rawBytes = await buildExportPdfBytes(pages, sources, ocrResults, {
          filename: docTitle,
          flattenForms: false,
          includeOcrLayer: true,
          includeNotesAsStamps: false,
          pageRange: '',
          watermarkEnabled: false,
          watermarkText: '',
          watermarkColor: '#2563eb',
          watermarkOpacity: 0.2,
          watermarkSize: 48,
          headerFooterEnabled: false,
          headerText: '',
          footerText: '',
          showPageNumbers: false,
          pageNumberPos: 'bottom-right',
          metadata,
        });
      }

      const encrypted = await encryptPDF(rawBytes, userPassword, {
        ownerPassword: ownerPassword || userPassword || null,
        allowPrinting,
        allowHighQualityPrint: allowPrinting,
        allowCopying,
        allowExtraction: allowCopying,
        allowModifying,
        allowAssembly: allowModifying,
        allowAnnotating,
        allowFillingForms: allowAnnotating,
      });

      const outName = ensurePdfExt(`${safeFileStem(baseName)}_protected`);
      downloadBytes(encrypted, outName);
      setUserPassword('');
      setConfirmPassword('');
      setOwnerPassword('');
      onSuccess(`Encrypted "${outName}" with RC4 128-bit password protection.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Encryption failed. Ensure the PDF is not already encrypted.');
    } finally {
      setBusy(false);
    }
  };

  const handleUnlockPdf = async () => {
    if (!unlockFile) return;
    if (!unlockPassword) {
      onError('Enter the current password of the PDF.');
      return;
    }
    setBusy(true);
    try {
      const copy = new Uint8Array(unlockFile.bytes.length);
      copy.set(unlockFile.bytes);
      const task = pdfjsLib.getDocument({ data: copy, password: unlockPassword });
      const pdfDoc = await task.promise;

      const out = await PDFDocument.create();
      for (let i = 1; i <= pdfDoc.numPages; i += 1) {
        const pg = await pdfDoc.getPage(i);
        const baseVp = pg.getViewport({ scale: 1 });
        const vp = pg.getViewport({ scale: 2 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(vp.width);
        canvas.height = Math.round(vp.height);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await pg.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
          const imgBytes = dataUrlToBytes(canvas.toDataURL('image/jpeg', 0.92));
          const img = await out.embedJpg(imgBytes);
          const outPage = out.addPage([baseVp.width, baseVp.height]);
          outPage.drawImage(img, { x: 0, y: 0, width: baseVp.width, height: baseVp.height });
        }
      }
      await pdfDoc.cleanup().catch(() => undefined);
      await task.destroy().catch(() => undefined);

      const unlockedBytes = await out.save();
      const outName = ensurePdfExt(`${safeFileStem(unlockFile.name)}_unlocked`);
      downloadBytes(unlockedBytes, outName);
      setUnlockPassword('');
      onSuccess(`Unlocked and downloaded "${outName}".`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      onError(msg.toLowerCase().includes('password') ? 'Incorrect password. Please double-check and try again.' : 'Could not unlock PDF.');
    } finally {
      setBusy(false);
    }
  };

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
        watermarkColor: '#2563eb',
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
            PDF Security &amp; Encryption
          </h1>
          <p>Real password protection, permission locks, PDF unlocking, permanent redaction, metadata cleanup, and SHA-256 hashing — 100% local.</p>
        </div>
      </div>

      {/* Real Password Protection Card */}
      <div className="panel-card">
        <div className="prop-row">
          <div>
            <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Lock size={17} color="var(--accent)" />
              Password Protect PDF (RC4 128-bit Encryption)
            </h3>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--text-secondary)' }}>
              Adds genuine standard PDF password encryption verified to prompt Adobe Reader, Chrome, Edge, and Preview before opening.
            </p>
          </div>
          <button className="btn btn-sm" onClick={() => protectFileRef.current?.click()}>
            <Upload size={13} /> {externalProtectFile ? 'Change File' : 'Pick PDF File'}
          </button>
        </div>

        {(externalProtectFile || hasActiveDoc) && (
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', background: 'var(--bg-subtle)', padding: '7px 10px', borderRadius: 8 }}>
            Target PDF: <strong>{externalProtectFile ? externalProtectFile.name : docTitle}</strong>
            {externalProtectFile && (
              <button
                className="btn btn-sm btn-ghost"
                style={{ marginLeft: 8, height: 22 }}
                onClick={() => setExternalProtectFile(null)}
              >
                Use active editor PDF
              </button>
            )}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
          <div className="field-group">
            <label>Open Password (required to view)</label>
            <div style={{ position: 'relative' }}>
              <input
                id="sec-user-password"
                type={showPwd ? 'text' : 'password'}
                className="input"
                placeholder="Enter password"
                value={userPassword}
                onChange={(e) => setUserPassword(e.target.value)}
                style={{ paddingRight: 32 }}
              />
              <button
                type="button"
                onClick={() => setShowPwd((v) => !v)}
                style={{ position: 'absolute', right: 8, top: 7, color: 'var(--text-muted)' }}
                aria-label="Toggle password visibility"
              >
                {showPwd ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>
          <div className="field-group">
            <label>Confirm Password</label>
            <input
              id="sec-confirm-password"
              type={showPwd ? 'text' : 'password'}
              className="input"
              placeholder="Re-enter password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </div>
          <div className="field-group">
            <label>Owner Password (optional)</label>
            <input
              type={showPwd ? 'text' : 'password'}
              className="input"
              placeholder="Defaults to open password"
              value={ownerPassword}
              onChange={(e) => setOwnerPassword(e.target.value)}
            />
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, fontSize: 12.5 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input type="checkbox" checked={allowPrinting} onChange={(e) => setAllowPrinting(e.target.checked)} />
            Allow Printing
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input type="checkbox" checked={allowCopying} onChange={(e) => setAllowCopying(e.target.checked)} />
            Allow Copying Text
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input type="checkbox" checked={allowModifying} onChange={(e) => setAllowModifying(e.target.checked)} />
            Allow Modifying Pages
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input type="checkbox" checked={allowAnnotating} onChange={(e) => setAllowAnnotating(e.target.checked)} />
            Allow Comments &amp; Forms
          </label>
        </div>

        <div className="prop-row">
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            Encrypted purely in browser memory. Passwords are never saved or transmitted.
          </span>
          <button
            id="btn-encrypt-pdf"
            className="btn btn-primary"
            disabled={busy || (!hasActiveDoc && !externalProtectFile) || (!userPassword && !ownerPassword)}
            onClick={handlePasswordProtect}
          >
            <KeyRound size={14} /> {busy ? 'Encrypting…' : 'Encrypt & Download Protected PDF'}
          </button>
        </div>
      </div>

      {/* Unlock Authorized PDF */}
      <div className="panel-card">
        <div className="prop-row">
          <div>
            <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Unlock size={17} color="var(--accent)" />
              Unlock Password-Protected PDF
            </h3>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--text-secondary)' }}>
              Remove password protection from an authorized PDF you own by entering its current password.
            </p>
          </div>
          <button className="btn btn-sm" onClick={() => unlockFileRef.current?.click()}>
            <Upload size={13} /> Choose Locked PDF
          </button>
        </div>
        {unlockFile && (
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className="badge badge-info">{unlockFile.name}</span>
            <input
              type="password"
              className="input"
              style={{ maxWidth: 240 }}
              placeholder="Current PDF password"
              value={unlockPassword}
              onChange={(e) => setUnlockPassword(e.target.value)}
            />
            <button className="btn btn-primary btn-sm" disabled={busy || !unlockPassword} onClick={handleUnlockPdf}>
              <Unlock size={13} /> Unlock &amp; Download
            </button>
          </div>
        )}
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
              Pages containing redaction marks are rasterized at 2× resolution on export so underlying text bytes are permanently destroyed.
            </p>
          </div>
          <span className={`badge ${redactCount > 0 ? 'badge-accent' : ''}`}>
            {redactCount} mark{redactCount === 1 ? '' : 's'} · {redactPageCount} page{redactPageCount === 1 ? '' : 's'}
          </span>
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12.5 }}>
          <input type="checkbox" checked={stripMeta} onChange={(e) => setStripMeta(e.target.checked)} />
          Also strip document metadata during redaction export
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
            <Download size={14} /> Export Permanently Redacted PDF
          </button>
        </div>
      </div>

      {/* Metadata Cleaner & SHA-256 side-by-side */}
      <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.8fr', gap: 16 }}>
        <div className="panel-card">
          <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Trash2 size={16} color="var(--accent)" />
            Metadata Cleaner
          </h3>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <input className="input" placeholder="Title" value={metadata.title} onChange={(e) => onChangeMetadata({ ...metadata, title: e.target.value })} />
            <input className="input" placeholder="Author" value={metadata.author} onChange={(e) => onChangeMetadata({ ...metadata, author: e.target.value })} />
            <input className="input" placeholder="Subject" value={metadata.subject} onChange={(e) => onChangeMetadata({ ...metadata, subject: e.target.value })} />
            <input className="input" placeholder="Keywords" value={metadata.keywords} onChange={(e) => onChangeMetadata({ ...metadata, keywords: e.target.value })} />
          </div>
          <div>
            <button className="btn btn-sm" disabled={!hasActiveDoc || busy} onClick={handleStripMetaExport}>
              <ShieldCheck size={13} /> Strip Metadata &amp; Download
            </button>
          </div>
        </div>

        <div className="panel-card">
          <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileCheck2 size={16} color="var(--success)" />
            SHA-256 Integrity Hash
          </h3>
          {sha256 ? (
            <>
              <code
                style={{
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 6,
                  padding: '8px 10px',
                  fontFamily: 'var(--font-mono)',
                  fontSize: 10.5,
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
                {copied ? 'Copied' : 'Copy Hash'}
              </button>
            </>
          ) : (
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>Open a PDF to compute its SHA-256 fingerprint.</div>
          )}
        </div>
      </div>

      <input ref={protectFileRef} type="file" accept="application/pdf" style={{ display: 'none' }}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) setExternalProtectFile({ name: f.name, bytes: await readFileBytes(f) });
          e.target.value = '';
        }} />
      <input ref={unlockFileRef} type="file" accept="application/pdf" style={{ display: 'none' }}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) setUnlockFile({ name: f.name, bytes: await readFileBytes(f) });
          e.target.value = '';
        }} />
    </div>
  );
}
