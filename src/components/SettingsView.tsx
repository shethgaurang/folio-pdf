import { useEffect, useState } from 'react';
import { Database, Moon, Settings, ShieldCheck, Sun, Trash2 } from 'lucide-react';
import { formatBytes, getStorageEstimate } from '../utils/localDb';
import { OCR_LANGUAGES } from '../utils/ocrEngine';

interface SettingsViewProps {
  darkMode: boolean;
  onToggleTheme: () => void;
  ocrLang: string;
  onChangeOcrLang: (lang: string) => void;
  localDocCount: number;
  auditCount: number;
  savedSigCount: number;
  onClearAllDocs: () => void;
  onClearAudit: () => void;
  onClearSignatures: () => void;
}

export function SettingsView({
  darkMode,
  onToggleTheme,
  ocrLang,
  onChangeOcrLang,
  localDocCount,
  auditCount,
  savedSigCount,
  onClearAllDocs,
  onClearAudit,
  onClearSignatures,
}: SettingsViewProps) {
  const [estimate, setEstimate] = useState<{ usedBytes: number; quotaBytes: number }>({
    usedBytes: 0,
    quotaBytes: 0,
  });

  useEffect(() => {
    getStorageEstimate().then(setEstimate).catch(() => undefined);
  }, [localDocCount, auditCount]);

  return (
    <div className="module-page">
      <div className="module-header">
        <div>
          <h1>
            <Settings size={22} color="var(--accent)" />
            Settings &amp; Local Privacy
          </h1>
          <p>Manage preferences, OCR defaults, and on-device browser storage.</p>
        </div>
      </div>

      <div className="panel-card">
        <span className="prop-label">Appearance &amp; Defaults</span>
        <div className="prop-row">
          <div>
            <strong>Color Theme</strong>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Switch between light editorial studio and dark mode.</div>
          </div>
          <button className="btn" onClick={onToggleTheme}>
            {darkMode ? <Sun size={14} /> : <Moon size={14} />}
            {darkMode ? 'Light Theme' : 'Dark Theme'}
          </button>
        </div>
        <div className="prop-row" style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12 }}>
          <div>
            <strong>Default OCR Language</strong>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Used when scanning PDFs and images with Tesseract.js.</div>
          </div>
          <select className="select" style={{ width: 220 }} value={ocrLang} onChange={(e) => onChangeOcrLang(e.target.value)}>
            {OCR_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
          </select>
        </div>
      </div>

      <div className="panel-card">
        <div className="prop-row">
          <span className="prop-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Database size={14} /> Local Browser Storage (IndexedDB)
          </span>
          <span className="badge badge-success">On-Device Only</span>
        </div>
        <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
          <div className="stat-card">
            <span className="stat-label">Saved Local Docs</span>
            <strong className="stat-value">{localDocCount}</strong>
          </div>
          <div className="stat-card">
            <span className="stat-label">Audit Log Entries</span>
            <strong className="stat-value">{auditCount}</strong>
          </div>
          <div className="stat-card">
            <span className="stat-label">Saved Signatures</span>
            <strong className="stat-value">{savedSigCount}</strong>
          </div>
        </div>
        {estimate.quotaBytes > 0 && (
          <div style={{ fontSize: 12, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
            Browser quota usage: {formatBytes(estimate.usedBytes)} / {formatBytes(estimate.quotaBytes)}
          </div>
        )}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn btn-danger btn-sm" onClick={onClearAllDocs}>
            <Trash2 size={13} /> Clear Local Documents
          </button>
          <button className="btn btn-danger btn-sm" onClick={onClearAudit}>
            <Trash2 size={13} /> Clear Audit History
          </button>
          <button className="btn btn-danger btn-sm" onClick={onClearSignatures}>
            <Trash2 size={13} /> Clear Saved Signatures
          </button>
        </div>
      </div>

      <div className="panel-card">
        <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
          <ShieldCheck size={17} color="var(--success)" />
          About Ultimate PDF Studio
        </h3>
        <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.6, color: 'var(--text-secondary)' }}>
          Built on a <strong>browser-first, zero-cloud-storage</strong> architecture using React, TypeScript, PDF.js, pdf-lib, pdf-encrypt-lite, docx, Tesseract.js, SheetJS, Mammoth, QRCode, JsBarcode, JSZip, and native IndexedDB. Your documents, saved signatures, and audit history are <strong>completely isolated to this browser and device</strong> — other users opening the same link can never see your files or activity.
        </p>
      </div>
    </div>
  );
}
