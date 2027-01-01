import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FilePlus,
  LayoutGrid,
  RotateCcw,
  RotateCw,
  Trash2,
  X,
} from 'lucide-react';
import type { OcrPageResult, PageModel } from '../types/pdf';
import { downloadBytes, ensurePdfExt, getDisplayDimensions, safeFileStem } from '../utils/helpers';
import { buildExportPdfBytes, renderPageToCanvas } from '../utils/pdfEngine';

interface OrganizeModalProps {
  pages: PageModel[];
  sources: Map<string, Uint8Array>;
  ocrResults: Record<string, OcrPageResult>;
  docTitle: string;
  onReorder: (fromIndex: number, toIndex: number) => void;
  onRotateSelected: (ids: string[], delta: number) => void;
  onDuplicateSelected: (ids: string[]) => void;
  onDeleteSelected: (ids: string[]) => void;
  onOpenInsert: () => void;
  onJumpToPage: (pageId: string) => void;
  onSuccess: (msg: string) => void;
  onClose: () => void;
}

function OrgThumb({ page, sources }: { page: PageModel; sources: Map<string, Uint8Array> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const { width } = getDisplayDimensions(page);
    const scale = 180 / Math.max(width, 1);
    renderPageToCanvas(page, sources, canvas, scale, { dpr: 1.5 }).catch(() => undefined);
  }, [page.sourceId, page.sourcePageIndex, page.userRotation, page.baseRotation, page.blankStyle, page.imageDataUrl, sources]);
  return <canvas ref={ref} style={{ maxWidth: '100%', maxHeight: '100%', display: 'block' }} />;
}

export function OrganizeModal({
  pages,
  sources,
  ocrResults,
  docTitle,
  onReorder,
  onRotateSelected,
  onDuplicateSelected,
  onDeleteSelected,
  onOpenInsert,
  onJumpToPage,
  onSuccess,
  onClose,
}: OrganizeModalProps) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const selectedIds = Array.from(selected).filter((id) => pages.some((p) => p.id === id));

  const handleExtractSelected = async () => {
    if (selectedIds.length === 0) return;
    setExporting(true);
    try {
      const subset = pages.filter((p) => selected.has(p.id));
      const stem = safeFileStem(docTitle);
      const bytes = await buildExportPdfBytes(subset, sources, ocrResults, {
        filename: ensurePdfExt(`${stem}_selected`),
        flattenForms: true,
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
        pageNumberPos: 'bottom-center',
        metadata: { title: `${stem} (Selected Pages)`, author: '', subject: '', keywords: '' },
      });
      downloadBytes(bytes, ensurePdfExt(`${stem}_selected`));
      onSuccess(`Exported ${subset.length} selected page(s).`);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card xl" id="organize-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>
            <LayoutGrid size={18} color="var(--accent)" />
            Organize Pages ({pages.length})
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <button
              className="btn btn-sm"
              onClick={() =>
                setSelected(selected.size === pages.length ? new Set() : new Set(pages.map((p) => p.id)))
              }
            >
              {selected.size === pages.length ? 'Deselect All' : 'Select All'}
            </button>
            <button
              className="btn btn-sm"
              disabled={selectedIds.length === 0}
              onClick={() => onRotateSelected(selectedIds, -90)}
              title="Rotate left 90°"
            >
              <RotateCcw size={13} />
            </button>
            <button
              className="btn btn-sm"
              disabled={selectedIds.length === 0}
              onClick={() => onRotateSelected(selectedIds, 90)}
              title="Rotate right 90°"
            >
              <RotateCw size={13} />
            </button>
            <button
              className="btn btn-sm"
              disabled={selectedIds.length === 0}
              onClick={() => onDuplicateSelected(selectedIds)}
            >
              <Copy size={13} /> Duplicate
            </button>
            <button
              className="btn btn-sm"
              disabled={selectedIds.length === 0 || exporting}
              onClick={handleExtractSelected}
            >
              <Download size={13} /> Extract
            </button>
            <button
              className="btn btn-sm btn-danger"
              disabled={selectedIds.length === 0 || selectedIds.length >= pages.length}
              onClick={() => {
                onDeleteSelected(selectedIds);
                setSelected(new Set());
              }}
            >
              <Trash2 size={13} /> Delete
            </button>
            <button className="btn btn-sm btn-primary" onClick={onOpenInsert}>
              <FilePlus size={13} /> Insert
            </button>
            <div className="topbar-divider" style={{ height: 18 }} />
            <button className="icon-btn" onClick={onClose} aria-label="Close">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="modal-body" style={{ background: 'var(--bg-canvas)' }}>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            Drag pages to reorder · Click to select for batch rotate, duplicate, extract, or delete · Double-click a page to edit it.
          </div>
          <div className="organize-grid">
            {pages.map((page, index) => {
              const isSel = selected.has(page.id);
              return (
                <div
                  key={page.id}
                  className={`org-card ${isSel ? 'selected' : ''} ${overIdx === index && dragIdx !== index ? 'drag-over' : ''}`}
                  draggable
                  onDragStart={(e) => {
                    setDragIdx(index);
                    e.dataTransfer.setData('text/plain', String(index));
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setOverIdx(index);
                  }}
                  onDragLeave={() => setOverIdx(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    const from = dragIdx ?? parseInt(e.dataTransfer.getData('text/plain'), 10);
                    if (!Number.isNaN(from) && from !== index) {
                      onReorder(from, index);
                    }
                    setDragIdx(null);
                    setOverIdx(null);
                  }}
                  onDragEnd={() => {
                    setDragIdx(null);
                    setOverIdx(null);
                  }}
                  onClick={() => toggle(page.id)}
                  onDoubleClick={() => {
                    onJumpToPage(page.id);
                    onClose();
                  }}
                >
                  <div className="org-check">{isSel && <Check size={12} />}</div>
                  <div className="org-thumb-box">
                    <OrgThumb page={page} sources={sources} />
                  </div>
                  <div className="prop-row" style={{ width: '100%' }}>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11.5, color: 'var(--text-secondary)' }}>
                      Page {index + 1}
                    </span>
                    <div style={{ display: 'flex', gap: 3 }}>
                      {page.annotations.length > 0 && (
                        <span className="badge badge-accent" style={{ fontSize: 9.5, padding: '1px 5px' }}>
                          {page.annotations.length}
                        </span>
                      )}
                      {ocrResults[page.id] && (
                        <span className="badge badge-info" style={{ fontSize: 9.5, padding: '1px 5px' }}>
                          OCR
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="modal-footer">
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {selectedIds.length > 0 ? `${selectedIds.length} page(s) selected` : 'No pages selected'}
          </span>
          <button className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
