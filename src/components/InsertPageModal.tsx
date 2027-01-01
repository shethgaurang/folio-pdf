import { useRef, useState } from 'react';
import { Check, FilePlus, ImagePlus, Upload, X } from 'lucide-react';
import type { BlankPageStyle, ExternalPdfPageThumb, PageModel, PageSizeKey } from '../types/pdf';
import { PAGE_SIZES, readFileBytes, readFileDataUrl, uid } from '../utils/helpers';
import {
  createBlankPageModel,
  createImagePageModel,
  loadPdfSource,
  renderExternalPdfThumbs,
} from '../utils/pdfEngine';

interface InsertPageModalProps {
  currentPageIndex: number;
  totalPages: number;
  onInsertPages: (
    newPages: PageModel[],
    insertAtIndex: number,
    newSource?: { id: string; bytes: Uint8Array }
  ) => void;
  onClose: () => void;
}

export function InsertPageModal({
  currentPageIndex,
  totalPages,
  onInsertPages,
  onClose,
}: InsertPageModalProps) {
  const [tab, setTab] = useState<'pdf' | 'blank' | 'image'>('pdf');
  const [position, setPosition] = useState<'start' | 'before' | 'after' | 'end'>('after');

  // Blank page state
  const [blankStyle, setBlankStyle] = useState<BlankPageStyle>('blank');
  const [sizeKey, setSizeKey] = useState<PageSizeKey>('a4');
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [blankCount, setBlankCount] = useState(1);

  // External PDF state
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const [extFileName, setExtFileName] = useState('');
  const [extBytes, setExtBytes] = useState<Uint8Array | null>(null);
  const [extThumbs, setExtThumbs] = useState<ExternalPdfPageThumb[]>([]);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [loadingPdf, setLoadingPdf] = useState(false);

  // Image page state
  const imgInputRef = useRef<HTMLInputElement>(null);
  const [imgFiles, setImgFiles] = useState<{ name: string; dataUrl: string; mime: 'image/png' | 'image/jpeg' }[]>([]);
  const [imgFit, setImgFit] = useState<PageSizeKey | 'auto'>('a4');

  const getInsertIndex = () => {
    if (position === 'start') return 0;
    if (position === 'before') return currentPageIndex;
    if (position === 'end') return totalPages;
    return currentPageIndex + 1;
  };

  const handleLoadExternalPdf = async (file: File) => {
    setLoadingPdf(true);
    try {
      const bytes = await readFileBytes(file);
      const thumbs = await renderExternalPdfThumbs(bytes);
      setExtFileName(file.name);
      setExtBytes(bytes);
      setExtThumbs(thumbs);
      setSelectedIndices(new Set(thumbs.map((t) => t.pageIndex)));
    } finally {
      setLoadingPdf(false);
    }
  };

  const toggleIndex = (idx: number) => {
    const next = new Set(selectedIndices);
    if (next.has(idx)) next.delete(idx);
    else next.add(idx);
    setSelectedIndices(next);
  };

  const handleLoadImages = async (files: FileList) => {
    const list: { name: string; dataUrl: string; mime: 'image/png' | 'image/jpeg' }[] = [];
    for (const file of Array.from(files)) {
      const dataUrl = await readFileDataUrl(file);
      const mime = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
      list.push({ name: file.name, dataUrl, mime });
    }
    setImgFiles(list);
  };

  const handleConfirm = async () => {
    const at = getInsertIndex();

    if (tab === 'blank') {
      const pages = Array.from({ length: Math.max(1, Math.min(20, blankCount)) }, () =>
        createBlankPageModel(sizeKey, orientation, blankStyle)
      );
      onInsertPages(pages, at);
      onClose();
      return;
    }

    if (tab === 'pdf' && extBytes && selectedIndices.size > 0) {
      const sourceId = uid('src');
      const loaded = await loadPdfSource(sourceId, extBytes, extFileName);
      const picked = loaded.pages.filter((_, i) => selectedIndices.has(i));
      onInsertPages(picked, at, { id: sourceId, bytes: extBytes });
      onClose();
      return;
    }

    if (tab === 'image' && imgFiles.length > 0) {
      const created: PageModel[] = [];
      for (const f of imgFiles) {
        created.push(await createImagePageModel(f.dataUrl, f.mime, imgFit));
      }
      onInsertPages(created, at);
      onClose();
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card wide" id="insert-page-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>
            <FilePlus size={18} color="var(--accent)" />
            Insert Pages
          </h2>
          <button className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div className="segmented">
            <button id="insert-tab-pdf" className={tab === 'pdf' ? 'active' : ''} onClick={() => setTab('pdf')}>
              From Another PDF
            </button>
            <button id="insert-tab-blank" className={tab === 'blank' ? 'active' : ''} onClick={() => setTab('blank')}>
              Blank / Ruled Page
            </button>
            <button id="insert-tab-image" className={tab === 'image' ? 'active' : ''} onClick={() => setTab('image')}>
              From Image(s)
            </button>
          </div>

          <div className="prop-row" style={{ background: 'var(--bg-subtle)', padding: '8px 12px', borderRadius: 'var(--radius-sm)' }}>
            <span style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--text-secondary)' }}>Insert position:</span>
            <select
              className="select"
              style={{ width: 220 }}
              value={position}
              onChange={(e) => setPosition(e.target.value as typeof position)}
            >
              <option value="start">At beginning (before page 1)</option>
              <option value="before">Before current page ({currentPageIndex + 1})</option>
              <option value="after">After current page ({currentPageIndex + 1})</option>
              <option value="end">At end (after page {totalPages})</option>
            </select>
          </div>

          {tab === 'pdf' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div
                className="dropzone-card"
                style={{ padding: 20 }}
                onClick={() => pdfInputRef.current?.click()}
              >
                <Upload size={22} color="var(--accent)" />
                <div style={{ fontWeight: 600 }}>
                  {loadingPdf
                    ? 'Reading PDF pages...'
                    : extFileName
                    ? `${extFileName} (${extThumbs.length} pages loaded)`
                    : 'Choose a PDF file to insert pages from'}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Preview pages and pick exactly which ones to insert
                </div>
              </div>

              {extThumbs.length > 0 && (
                <>
                  <div className="prop-row">
                    <span className="prop-label">
                      Select pages ({selectedIndices.size} of {extThumbs.length})
                    </span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        className="btn btn-sm"
                        onClick={() => setSelectedIndices(new Set(extThumbs.map((t) => t.pageIndex)))}
                      >
                        Select All
                      </button>
                      <button className="btn btn-sm" onClick={() => setSelectedIndices(new Set())}>
                        Clear
                      </button>
                    </div>
                  </div>
                  <div className="organize-grid" style={{ maxHeight: 280, overflowY: 'auto' }}>
                    {extThumbs.map((t) => {
                      const sel = selectedIndices.has(t.pageIndex);
                      return (
                        <div
                          key={t.pageIndex}
                          className={`org-card ${sel ? 'selected' : ''}`}
                          onClick={() => toggleIndex(t.pageIndex)}
                        >
                          <div className="org-check">{sel && <Check size={12} />}</div>
                          <div className="org-thumb-box">
                            <img src={t.dataUrl} alt={`Page ${t.pageIndex + 1}`} />
                          </div>
                          <span style={{ fontSize: 11.5, fontFamily: 'var(--font-mono)' }}>
                            Page {t.pageIndex + 1}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}

              <input
                ref={pdfInputRef}
                type="file"
                accept="application/pdf"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleLoadExternalPdf(f);
                  e.target.value = '';
                }}
              />
            </div>
          )}

          {tab === 'blank' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="template-grid">
                {(['blank', 'lined', 'grid', 'dots'] as BlankPageStyle[]).map((st) => (
                  <button
                    key={st}
                    className={`template-card ${blankStyle === st ? 'active' : ''}`}
                    onClick={() => setBlankStyle(st)}
                  >
                    <div
                      className="template-preview"
                      style={{
                        backgroundImage:
                          st === 'lined'
                            ? 'repeating-linear-gradient(transparent, transparent 8px, #dbe4ef 9px)'
                            : st === 'grid'
                            ? 'linear-gradient(#e5e7eb 1px, transparent 1px), linear-gradient(90deg, #e5e7eb 1px, transparent 1px)'
                            : st === 'dots'
                            ? 'radial-gradient(#bdb9ae 1px, transparent 1px)'
                            : undefined,
                        backgroundSize: st === 'grid' || st === 'dots' ? '9px 9px' : undefined,
                      }}
                    />
                    <span style={{ fontWeight: 600, fontSize: 12, textTransform: 'capitalize' }}>{st}</span>
                  </button>
                ))}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 10 }}>
                <div className="field-group">
                  <label>Page Size</label>
                  <select className="select" value={sizeKey} onChange={(e) => setSizeKey(e.target.value as PageSizeKey)}>
                    {Object.entries(PAGE_SIZES).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field-group">
                  <label>Orientation</label>
                  <select
                    className="select"
                    value={orientation}
                    onChange={(e) => setOrientation(e.target.value as 'portrait' | 'landscape')}
                  >
                    <option value="portrait">Portrait</option>
                    <option value="landscape">Landscape</option>
                  </select>
                </div>
                <div className="field-group">
                  <label>Count</label>
                  <input
                    type="number"
                    className="input"
                    min={1}
                    max={20}
                    value={blankCount}
                    onChange={(e) => setBlankCount(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
                  />
                </div>
              </div>
            </div>
          )}

          {tab === 'image' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div
                className="dropzone-card"
                style={{ padding: 24 }}
                onClick={() => imgInputRef.current?.click()}
              >
                <ImagePlus size={22} color="var(--accent)" />
                <div style={{ fontWeight: 600 }}>
                  {imgFiles.length > 0 ? `${imgFiles.length} image(s) ready to insert` : 'Select PNG, JPG or WebP image(s)'}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Each image becomes its own PDF page</div>
              </div>
              <div className="field-group">
                <label>Page Framing</label>
                <select className="select" value={imgFit} onChange={(e) => setImgFit(e.target.value as PageSizeKey | 'auto')}>
                  <option value="a4">Fit inside A4</option>
                  <option value="letter">Fit inside US Letter</option>
                  <option value="auto">Match image aspect ratio</option>
                </select>
              </div>
              <input
                ref={imgInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) handleLoadImages(e.target.files);
                }}
              />
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            id="btn-confirm-insert"
            className="btn btn-primary"
            disabled={
              (tab === 'pdf' && (!extBytes || selectedIndices.size === 0)) ||
              (tab === 'image' && imgFiles.length === 0)
            }
            onClick={handleConfirm}
          >
            Insert{' '}
            {tab === 'blank'
              ? `${blankCount} Page(s)`
              : tab === 'pdf'
              ? `${selectedIndices.size} Page(s)`
              : `${imgFiles.length} Image Page(s)`}
          </button>
        </div>
      </div>
    </div>
  );
}
