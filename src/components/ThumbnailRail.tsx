import { useEffect, useRef, useState } from 'react';
import { Copy, FilePlus, RotateCw, Trash2 } from 'lucide-react';
import type { OcrPageResult, PageModel } from '../types/pdf';
import { renderPageToCanvas } from '../utils/pdfEngine';
import { getDisplayDimensions } from '../utils/helpers';

interface ThumbnailRailProps {
  pages: PageModel[];
  sources: Map<string, Uint8Array>;
  ocrResults: Record<string, OcrPageResult>;
  currentPageId: string | null;
  onSelectPage: (pageId: string) => void;
  onReorder: (fromIndex: number, toIndex: number) => void;
  onRotatePage: (pageId: string) => void;
  onDuplicatePage: (pageId: string) => void;
  onDeletePage: (pageId: string) => void;
  onOpenInsert: () => void;
}

function PageThumbCanvas({
  page,
  sources,
}: {
  page: PageModel;
  sources: Map<string, Uint8Array>;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    const { width } = getDisplayDimensions(page);
    const scale = 132 / Math.max(width, 1);

    renderPageToCanvas(page, sources, canvas, scale, { dpr: 1.5 }).catch(() => {
      if (!cancelled) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [page.sourceId, page.sourcePageIndex, page.userRotation, page.baseRotation, page.blankStyle, page.imageDataUrl, sources]);

  return <canvas ref={canvasRef} style={{ width: '100%', height: 'auto', display: 'block' }} />;
}

export function ThumbnailRail({
  pages,
  sources,
  ocrResults,
  currentPageId,
  onSelectPage,
  onReorder,
  onRotatePage,
  onDuplicatePage,
  onDeletePage,
  onOpenInsert,
}: ThumbnailRailProps) {
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);

  return (
    <aside className="thumb-rail" aria-label="Page thumbnails">
      <div className="rail-header">
        <span>Pages ({pages.length})</span>
      </div>

      <div className="thumb-list">
        {pages.map((page, index) => {
          const isActive = page.id === currentPageId;
          const hasOcr = Boolean(ocrResults[page.id]);
          const annotCount = page.annotations.length;

          return (
            <div
              key={page.id}
              className={`thumb-item ${isActive ? 'active' : ''} ${overIdx === index && dragIdx !== index ? 'drag-over' : ''}`}
              draggable
              onDragStart={(e) => {
                setDragIdx(index);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', String(index));
              }}
              onDragOver={(e) => {
                e.preventDefault();
                if (overIdx !== index) setOverIdx(index);
              }}
              onDragLeave={() => {
                if (overIdx === index) setOverIdx(null);
              }}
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
              onClick={() => onSelectPage(page.id)}
            >
              <div className="thumb-preview">
                <PageThumbCanvas page={page} sources={sources} />
              </div>

              <div className="thumb-actions" onClick={(e) => e.stopPropagation()}>
                <button
                  className="icon-btn icon-btn-sm"
                  onClick={() => onRotatePage(page.id)}
                  title="Rotate 90°"
                >
                  <RotateCw size={11} />
                </button>
                <button
                  className="icon-btn icon-btn-sm"
                  onClick={() => onDuplicatePage(page.id)}
                  title="Duplicate page"
                >
                  <Copy size={11} />
                </button>
                <button
                  className="icon-btn icon-btn-sm"
                  onClick={() => onDeletePage(page.id)}
                  disabled={pages.length <= 1}
                  title="Delete page"
                  style={{ color: pages.length <= 1 ? undefined : 'var(--danger)' }}
                >
                  <Trash2 size={11} />
                </button>
              </div>

              <div className="thumb-footer">
                <span>{index + 1}</span>
                <div style={{ display: 'flex', gap: 3 }}>
                  {hasOcr && <span className="thumb-badge">OCR</span>}
                  {annotCount > 0 && (
                    <span
                      className="thumb-badge"
                      style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                    >
                      {annotCount}
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="rail-footer">
        <button id="rail-insert-page-btn" className="btn btn-sm" onClick={onOpenInsert} style={{ width: '100%' }}>
          <FilePlus size={13} />
          Insert Page
        </button>
      </div>
    </aside>
  );
}
