import { useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Clock,
  FilePenLine,
  FilePlus2,
  FileText,
  FolderOpen,
  GitCompare,
  LayoutGrid,
  Minimize2,
  PenTool,
  ScanText,
  Search,
  Shield,
  ShieldCheck,
  Sparkles,
  Star,
  Upload,
} from 'lucide-react';
import type { StoredDocRecord } from '../utils/localDb';
import { formatBytes } from '../utils/localDb';
import type { StudioSection } from './StudioSidebar';

interface DashboardViewProps {
  localDocs: StoredDocRecord[];
  recentTools: StudioSection[];
  onNavigate: (section: StudioSection) => void;
  onOpenFiles: (files: FileList | File[], targetSection?: StudioSection) => void;
  onOpenNewDoc: () => void;
  onTrySample: () => void;
  onOpenStoredDoc: (doc: StoredDocRecord) => void;
  onToggleStar: (docId: string) => void;
  loadingSample: boolean;
}

const TOOL_CARDS: {
  id: StudioSection;
  title: string;
  desc: string;
  icon: typeof FilePenLine;
  badge?: string;
}[] = [
  { id: 'editor', title: 'PDF Editor', desc: 'Edit existing text in place, add notes, shapes, QR codes & annotations.', icon: FilePenLine },
  { id: 'converter', title: 'PDF Converter', desc: 'Word, Excel, HTML, TXT & Images to PDF — or export PDF to PNG/CSV/XLSX.', icon: ArrowLeftRight },
  { id: 'organizer', title: 'PDF Organizer', desc: 'Merge, split, insert, reorder, rotate, duplicate & extract pages.', icon: LayoutGrid },
  { id: 'compressor', title: 'Compressor', desc: 'Reduce PDF size with High / Medium / Low / Custom optimization.', icon: Minimize2 },
  { id: 'ocr', title: 'OCR & Scanner', desc: 'Scan cleanup, multi-page Tesseract OCR, GST/Invoice reader & tables.', icon: ScanText },
  { id: 'signature', title: 'Sign Document', desc: 'Draw, type, or upload transparent signatures with timestamp & hash.', icon: PenTool },
  { id: 'security', title: 'PDF Security', desc: 'True permanent redaction, metadata stripping & SHA-256 verification.', icon: Shield },
  { id: 'compare', title: 'PDF Compare', desc: 'Side-by-side visual, pixel diff overlay & line-by-line text comparison.', icon: GitCompare },
  { id: 'ai', title: 'AI Assistant', desc: '100% local GST/Invoice/PO extraction, summary, contract check & Q&A.', icon: Sparkles, badge: 'Local' },
];

export function DashboardView({
  localDocs,
  recentTools,
  onNavigate,
  onOpenFiles,
  onOpenNewDoc,
  onTrySample,
  onOpenStoredDoc,
  onToggleStar,
  loadingSample,
}: DashboardViewProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');
  const [dragging, setDragging] = useState(false);

  const activeDocs = useMemo(() => localDocs.filter((d) => !d.deletedAt), [localDocs]);
  const favDocs = useMemo(() => activeDocs.filter((d) => d.starred), [activeDocs]);
  const totalPages = useMemo(() => activeDocs.reduce((s, d) => s + d.pageCount, 0), [activeDocs]);
  const totalBytes = useMemo(() => activeDocs.reduce((s, d) => s + d.sizeBytes, 0), [activeDocs]);

  const filteredTools = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return TOOL_CARDS;
    return TOOL_CARDS.filter((t) => t.title.toLowerCase().includes(q) || t.desc.toLowerCase().includes(q));
  }, [search]);

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return activeDocs.slice(0, 6);
    return activeDocs.filter((d) => d.name.toLowerCase().includes(q) || d.category.toLowerCase().includes(q));
  }, [activeDocs, search]);

  return (
    <div className="module-page">
      {/* Top Hero Header */}
      <div className="dash-hero">
        <div className="dash-hero-text">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <span className="local-pill">
              <ShieldCheck size={13} />
              100% Local Browser Storage · No Cloud Uploads
            </span>
          </div>
          <h1 className="dash-title">Ultimate PDF Studio</h1>
          <p className="dash-subtitle">
            Edit, convert, compress, organize, OCR, redact, sign, compare, and analyze PDFs
            privately on your own device.
          </p>
          <div className="welcome-cta-row">
            <button id="dash-open-pdf" className="btn btn-primary" onClick={() => fileRef.current?.click()}>
              <Upload size={15} /> Open PDF / Files
            </button>
            <button id="dash-new-pdf" className="btn" onClick={onOpenNewDoc}>
              <FilePlus2 size={15} /> Create New PDF
            </button>
            <button id="dash-sample-pdf" className="btn" onClick={onTrySample} disabled={loadingSample}>
              <Sparkles size={15} /> {loadingSample ? 'Opening…' : 'Try Sample PDF'}
            </button>
          </div>
        </div>

        <div
          id="dash-dropzone"
          className={`dropzone-card dash-dropzone ${dragging ? 'dragging' : ''}`}
          onClick={() => fileRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (e.dataTransfer.files.length > 0) onOpenFiles(e.dataTransfer.files, 'editor');
          }}
        >
          <div className="dropzone-icon" style={{ width: 44, height: 44 }}>
            <Upload size={20} />
          </div>
          <div style={{ fontWeight: 600, fontSize: 14 }}>Drop files to open locally</div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            PDF, DOCX, XLSX, CSV, TXT, HTML, PNG, JPG
          </div>
        </div>
      </div>

      {/* Stats Row */}
      <div className="stats-grid">
        <div className="stat-card">
          <span className="stat-label">Local Documents</span>
          <strong className="stat-value">{activeDocs.length}</strong>
        </div>
        <div className="stat-card">
          <span className="stat-label">Total Pages</span>
          <strong className="stat-value">{totalPages}</strong>
        </div>
        <div className="stat-card">
          <span className="stat-label">Favourites</span>
          <strong className="stat-value">{favDocs.length}</strong>
        </div>
        <div className="stat-card">
          <span className="stat-label">Device Storage Used</span>
          <strong className="stat-value">{formatBytes(totalBytes)}</strong>
        </div>
      </div>

      {/* Search Bar */}
      <div className="search-bar-wrap">
        <Search size={16} color="var(--text-muted)" />
        <input
          id="dash-search"
          placeholder="Search PDF tools, workflows, or your locally stored documents…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {/* Recently Used Tools */}
      {recentTools.length > 0 && !search && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>
            <Clock size={13} /> Recent:
          </span>
          {recentTools.slice(0, 5).map((tid) => {
            const match = TOOL_CARDS.find((c) => c.id === tid);
            if (!match) return null;
            return (
              <button key={tid} className="btn btn-sm" onClick={() => onNavigate(tid)}>
                {match.title}
              </button>
            );
          })}
        </div>
      )}

      {/* All Tools Grid */}
      <section className="tool-section">
        <div className="tool-section-header">
          <h2>All PDF Tools</h2>
          <span>Every module runs directly in your browser without server storage</span>
        </div>
        <div className="action-grid">
          {filteredTools.map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.id}
                id={`dash-tool-${tool.id}`}
                className="action-card"
                onClick={() => onNavigate(tool.id)}
              >
                <div className="prop-row" style={{ width: '100%' }}>
                  <div className="action-card-icon" aria-hidden="true">
                    <Icon size={18} />
                  </div>
                  {tool.badge && <span className="badge badge-success">{tool.badge}</span>}
                </div>
                <h3>{tool.title}</h3>
                <p>{tool.desc}</p>
                <span className="card-cta">
                  Open tool <ArrowRight size={13} />
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Recent & Favourite Local Documents */}
      <section className="tool-section">
        <div className="tool-section-header">
          <h2>Recent Local Documents</h2>
          <button className="btn btn-sm btn-ghost" onClick={() => onNavigate('documents')}>
            <FolderOpen size={13} /> Manage Library
          </button>
        </div>
        {filteredDocs.length === 0 ? (
          <div className="empty-card">
            <FileText size={24} color="var(--text-muted)" />
            <div style={{ fontWeight: 600 }}>No saved local documents yet</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
              Open a PDF and click <strong>Save Local</strong> in the editor, or upload documents in{' '}
              <strong>Document Manager</strong>. Stored only in your browser’s IndexedDB.
            </div>
          </div>
        ) : (
          <div className="doc-list-grid">
            {filteredDocs.map((doc) => (
              <div key={doc.id} className="doc-card" onClick={() => onOpenStoredDoc(doc)}>
                <div className="doc-card-icon">
                  <FileText size={18} color="var(--accent)" />
                </div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="doc-card-title">{doc.name}</div>
                  <div className="doc-card-meta">
                    {doc.pageCount} page{doc.pageCount === 1 ? '' : 's'} · {formatBytes(doc.sizeBytes)} · {doc.category}
                  </div>
                </div>
                <button
                  className="icon-btn icon-btn-sm"
                  title={doc.starred ? 'Remove favourite' : 'Star document'}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleStar(doc.id);
                  }}
                >
                  <Star
                    size={14}
                    fill={doc.starred ? '#f59e0b' : 'none'}
                    color={doc.starred ? '#f59e0b' : 'var(--text-muted)'}
                  />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <input
        ref={fileRef}
        type="file"
        accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.xls,.csv,.txt,.html"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onOpenFiles(e.target.files, 'editor');
            e.target.value = '';
          }
        }}
      />
    </div>
  );
}
