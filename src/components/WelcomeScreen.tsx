import { useRef, useState } from 'react';
import {
  ArrowRight,
  FileCheck2,
  FilePenLine,
  FilePlus,
  FilePlus2,
  FileText,
  ImagePlus,
  Layers,
  LayoutGrid,
  Moon,
  PenTool,
  ScanText,
  Scissors,
  ShieldCheck,
  Sparkles,
  Sun,
  Upload,
} from 'lucide-react';

export type EntryWorkflow =
  | 'edit'
  | 'split'
  | 'insert'
  | 'organize'
  | 'sign'
  | 'ocr'
  | 'export';

interface WelcomeScreenProps {
  darkMode: boolean;
  onToggleTheme: () => void;
  onOpenFilesWithIntent: (files: FileList | File[], intent: EntryWorkflow) => void;
  onOpenNewDoc: () => void;
  onOpenMerge: () => void;
  onTrySample: () => void;
  loadingSample: boolean;
}

export function WelcomeScreen({
  darkMode,
  onToggleTheme,
  onOpenFilesWithIntent,
  onOpenNewDoc,
  onOpenMerge,
  onTrySample,
  loadingSample,
}: WelcomeScreenProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);
  const pendingIntentRef = useRef<EntryWorkflow>('edit');
  const [dragging, setDragging] = useState(false);

  const pickFileFor = (intent: EntryWorkflow) => {
    pendingIntentRef.current = intent;
    fileInputRef.current?.click();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length > 0) {
      onOpenFilesWithIntent(e.dataTransfer.files, 'edit');
    }
  };

  return (
    <div className="welcome-wrap">
      <header className="welcome-header">
        <div className="topbar-group">
          <div className="brand-mark" aria-hidden="true">
            <FileText size={16} />
          </div>
          <span className="brand-name" style={{ fontSize: 16 }}>
            Folio PDF
          </span>
          <span className="local-pill" title="All files stay strictly in browser memory and are never uploaded">
            <ShieldCheck size={13} />
            Local-Only · Zero Cloud Upload
          </span>
        </div>
        <div className="topbar-group">
          <button
            id="welcome-theme-toggle"
            className="icon-btn"
            onClick={onToggleTheme}
            title={darkMode ? 'Switch to light studio' : 'Switch to dark studio'}
            aria-label="Toggle color theme"
          >
            {darkMode ? <Sun size={17} /> : <Moon size={17} />}
          </button>
        </div>
      </header>

      <main className="welcome-main">
        <section className="welcome-hero">
          <div>
            <h1 className="welcome-title">
              Every PDF tool in one calm, private workspace.
            </h1>
            <p className="welcome-subtitle">
              Open a PDF directly in your browser to edit text, insert pages, split files,
              merge documents, run OCR, or sign contracts. Nothing is ever uploaded or saved
              to a server — closing the tab clears your document from memory.
            </p>
            <div className="welcome-cta-row">
              <button
                id="welcome-open-pdf-btn"
                className="btn btn-primary btn-lg"
                onClick={() => pickFileFor('edit')}
              >
                <Upload size={17} />
                Open PDF to Edit
              </button>
              <button
                id="welcome-new-doc-btn"
                className="btn btn-lg"
                onClick={onOpenNewDoc}
              >
                <FilePlus2 size={17} />
                Create New PDF
              </button>
              <button
                id="welcome-sample-btn"
                className="btn btn-lg"
                onClick={onTrySample}
                disabled={loadingSample}
              >
                <Sparkles size={17} />
                {loadingSample ? 'Opening...' : 'Try Sample PDF'}
              </button>
            </div>
          </div>

          <div className="hero-drop-stack">
            <div className="mini-doc-preview" aria-hidden="true">
              <div className="mini-doc-accent" />
              <div className="mini-doc-header">
                <div className="mini-doc-title">Service Agreement 2027|</div>
                <span className="mini-doc-tag">Approved</span>
              </div>
              <div className="mini-doc-line" style={{ width: '92%' }} />
              <div className="mini-doc-line" style={{ width: '78%' }} />
              <div className="mini-doc-line" style={{ width: '85%', background: '#fef08a' }} />
              <div className="mini-doc-line" style={{ width: '64%' }} />
              <div className="mini-doc-footer">
                <div>
                  <div className="mini-doc-sig">A. Sharma</div>
                  <div className="mini-doc-meta">Signed locally · Page 1 of 3</div>
                </div>
                <span className="badge badge-info" style={{ fontSize: 10 }}>OCR Ready</span>
              </div>
            </div>

            <div
              id="welcome-dropzone"
              className={`dropzone-card ${dragging ? 'dragging' : ''}`}
              style={{ padding: '20px 22px', flexDirection: 'row', textAlign: 'left', gap: 14 }}
              onClick={() => pickFileFor('edit')}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') pickFileFor('edit');
              }}
            >
              <div className="dropzone-icon" style={{ width: 42, height: 42, borderRadius: 11, flexShrink: 0 }}>
                <Upload size={20} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: 14.5 }}>
                  Drop PDF or images to edit instantly
                </div>
                <div style={{ color: 'var(--text-secondary)', fontSize: 12, marginTop: 2 }}>
                  Opens in local memory — drop multiple PDFs to merge.
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Simple 3-step onboarding strip for effortless client walkthroughs */}
        <section className="steps-strip" aria-label="How it works">
          <div className="step-item">
            <span className="step-num">1</span>
            <div>
              <strong>Choose a tool or open a file</strong>
              <span>Opens directly in local memory — never uploaded</span>
            </div>
          </div>
          <ArrowRight size={15} className="step-arrow" />
          <div className="step-item">
            <span className="step-num">2</span>
            <div>
              <strong>Edit, split, insert, OCR, or sign</strong>
              <span>Undo/redo every action freely as you work</span>
            </div>
          </div>
          <ArrowRight size={15} className="step-arrow" />
          <div className="step-item">
            <span className="step-num">3</span>
            <div>
              <strong>Export &amp; clear session</strong>
              <span>Save your PDF or ZIP, then close to wipe memory</span>
            </div>
          </div>
        </section>

        {/* Dedicated Separate Options — Easy to find & teach */}
        <section className="tool-section">
          <div className="tool-section-header">
            <h2>Write, Edit &amp; Sign</h2>
            <span>Open a document straight into the editor, writer, or signature studio</span>
          </div>
          <div className="action-grid">
            <button className="action-card" id="card-edit-pdf" onClick={() => pickFileFor('edit')}>
              <div className="action-card-icon" aria-hidden="true">
                <FilePenLine size={18} />
              </div>
              <h3>Edit PDF</h3>
              <p>Add text, highlight, draw, shapes, whiteout, redact, sticky notes, stamps, images, and fillable fields.</p>
              <span className="card-cta">Choose PDF <ArrowRight size={13} /></span>
            </button>

            <button className="action-card" id="card-pdf-writer" onClick={onOpenNewDoc}>
              <div className="action-card-icon" aria-hidden="true">
                <FilePlus2 size={18} />
              </div>
              <h3>Create / Write PDF</h3>
              <p>Start fresh with blank, lined, grid, or dotted paper — or ready-made Invoice, Resume, Letter, and Notes.</p>
              <span className="card-cta">Choose template <ArrowRight size={13} /></span>
            </button>

            <button className="action-card" id="card-sign-docs" onClick={() => pickFileFor('sign')}>
              <div className="action-card-icon" aria-hidden="true">
                <PenTool size={18} />
              </div>
              <h3>Sign Document</h3>
              <p>Draw smoothly, type in calligraphic fonts, or upload a signature photo with automatic background removal.</p>
              <span className="card-cta">Select PDF to sign <ArrowRight size={13} /></span>
            </button>
          </div>
        </section>

        <section className="tool-section">
          <div className="tool-section-header">
            <h2>Page Management Tools</h2>
            <span>Dedicated standalone options for splitting, inserting, merging, and rearranging pages</span>
          </div>
          <div className="action-grid four">
            <button className="action-card" id="card-insert-pages" onClick={() => pickFileFor('insert')}>
              <div className="action-card-icon" aria-hidden="true">
                <FilePlus size={18} />
              </div>
              <h3>Insert Pages</h3>
              <p>Insert selected pages from another PDF, blank/ruled pages, or images anywhere in your file.</p>
              <span className="card-cta">Select base PDF <ArrowRight size={13} /></span>
            </button>

            <button className="action-card" id="card-split-pdf" onClick={() => pickFileFor('split')}>
              <div className="action-card-icon" aria-hidden="true">
                <Scissors size={18} />
              </div>
              <h3>Split PDF</h3>
              <p>Split every page, every N pages, or custom ranges into a ZIP, or extract specific pages.</p>
              <span className="card-cta">Select PDF to split <ArrowRight size={13} /></span>
            </button>

            <button className="action-card" id="card-merge-pdfs" onClick={onOpenMerge}>
              <div className="action-card-icon" aria-hidden="true">
                <Layers size={18} />
              </div>
              <h3>Merge PDFs</h3>
              <p>Combine two or more PDF files in any order, choose page ranges per file, and download or edit.</p>
              <span className="card-cta">Combine files <ArrowRight size={13} /></span>
            </button>

            <button className="action-card" id="card-organize-pages" onClick={() => pickFileFor('organize')}>
              <div className="action-card-icon" aria-hidden="true">
                <LayoutGrid size={18} />
              </div>
              <h3>Organize Pages</h3>
              <p>Visual full-screen page grid to drag-reorder, rotate left/right, duplicate, delete, or extract.</p>
              <span className="card-cta">Select PDF <ArrowRight size={13} /></span>
            </button>
          </div>
        </section>

        <section className="tool-section">
          <div className="tool-section-header">
            <h2>OCR, Convert &amp; Export</h2>
            <span>Extract readable text, convert photos to PDF, or stamp watermarks and page numbers</span>
          </div>
          <div className="action-grid">
            <button className="action-card" id="card-ocr-studio" onClick={() => pickFileFor('ocr')}>
              <div className="action-card-icon" aria-hidden="true">
                <ScanText size={18} />
              </div>
              <h3>OCR Text Reader</h3>
              <p>Read text from scanned PDFs or images, view word boxes, copy text, or embed a searchable PDF layer.</p>
              <span className="card-cta">Select file for OCR <ArrowRight size={13} /></span>
            </button>

            <button className="action-card" id="card-images-to-pdf" onClick={() => imgInputRef.current?.click()}>
              <div className="action-card-icon" aria-hidden="true">
                <ImagePlus size={18} />
              </div>
              <h3>Images to PDF</h3>
              <p>Turn one or more PNG, JPG, or WebP screenshots and scans into a single clean multi-page PDF.</p>
              <span className="card-cta">Choose images <ArrowRight size={13} /></span>
            </button>

            <button className="action-card" id="card-export-suite" onClick={() => pickFileFor('export')}>
              <div className="action-card-icon" aria-hidden="true">
                <FileCheck2 size={18} />
              </div>
              <h3>Watermark &amp; Export</h3>
              <p>Add diagonal watermarks, headers, footers, page numbers, metadata, or export pages as PNG/JPG/TXT.</p>
              <span className="card-cta">Select PDF <ArrowRight size={13} /></span>
            </button>
          </div>
        </section>

        <div className="privacy-bar">
          <ShieldCheck size={15} color="var(--success)" />
          <span>
            Zero cloud storage · No account required · Every operation executes privately inside your browser memory.
          </span>
        </div>
      </main>

      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,image/png,image/jpeg,image/webp"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onOpenFilesWithIntent(e.target.files, pendingIntentRef.current);
            e.target.value = '';
          }
        }}
      />
      <input
        ref={imgInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onOpenFilesWithIntent(e.target.files, 'edit');
            e.target.value = '';
          }
        }}
      />
    </div>
  );
}
