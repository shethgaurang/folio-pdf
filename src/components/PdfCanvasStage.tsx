import { useEffect, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, ScanText, Type } from 'lucide-react';
import type {
  AnnotationItem,
  DrawAnnotation,
  EditableTextBlock,
  FontFamilyKey,
  NormalizedPoint,
  OcrPageResult,
  PageModel,
  ShapeAnnotation,
  ToolType,
} from '../types/pdf';
import { clamp, getDisplayDimensions, uid } from '../utils/helpers';
import {
  extractEditableTextBlocks,
  renderPageToCanvas,
  sampleCanvasTextColors,
} from '../utils/pdfEngine';

export interface ActiveToolStyle {
  color: string;
  fillColor: string;
  strokeWidth: number;
  fontSize: number;
  fontFamily: FontFamilyKey;
  opacity: number;
  stampLabel: string;
  stampColor: string;
  stampSubtext: string;
}

interface PdfCanvasStageProps {
  pages: PageModel[];
  currentPage: PageModel;
  currentPageIndex: number;
  sources: Map<string, Uint8Array>;
  zoom: number;
  activeTool: ToolType;
  toolStyle: ActiveToolStyle;
  selectedId: string | null;
  ocrResult?: OcrPageResult;
  showOcrBoxes: boolean;
  onSelectAnnotation: (id: string | null) => void;
  onAddAnnotation: (item: AnnotationItem, commitHistory?: boolean) => void;
  onUpdateAnnotation: (id: string, patch: Partial<AnnotationItem>, commitHistory?: boolean) => void;
  onSelectPageIndex: (index: number) => void;
  onOpenNoteInspector: () => void;
  onDoneEditText: () => void;
  onOpenOcrTab: () => void;
}

type DragState =
  | {
      kind: 'move';
      id: string;
      startX: number;
      startY: number;
      origX: number;
      origY: number;
      origW: number;
      origH: number;
      origPoints?: NormalizedPoint[];
      origStart?: NormalizedPoint;
      origEnd?: NormalizedPoint;
    }
  | {
      kind: 'resize';
      id: string;
      handle: 'nw' | 'ne' | 'sw' | 'se';
      startX: number;
      startY: number;
      origX: number;
      origY: number;
      origW: number;
      origH: number;
    }
  | {
      kind: 'draw';
      tool: 'draw' | 'highlight';
      points: NormalizedPoint[];
    }
  | {
      kind: 'shape';
      tool: 'rect' | 'ellipse' | 'line' | 'arrow' | 'whiteout' | 'redact' | 'formText';
      start: NormalizedPoint;
      current: NormalizedPoint;
    };

function fontCssFamily(family: FontFamilyKey): string {
  if (family === 'TimesRoman') return "'Times New Roman', Georgia, serif";
  if (family === 'Courier') return "'JetBrains Mono', 'Courier New', monospace";
  return "'Helvetica Neue', Helvetica, Arial, sans-serif";
}

export function PdfCanvasStage({
  pages,
  currentPage,
  currentPageIndex,
  sources,
  zoom,
  activeTool,
  toolStyle,
  selectedId,
  ocrResult,
  showOcrBoxes,
  onSelectAnnotation,
  onAddAnnotation,
  onUpdateAnnotation,
  onSelectPageIndex,
  onOpenNoteInspector,
  onDoneEditText,
  onOpenOcrTab,
}: PdfCanvasStageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const [dims, setDims] = useState(() => {
    const d = getDisplayDimensions(currentPage);
    return { w: Math.round(d.width * zoom), h: Math.round(d.height * zoom) };
  });
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [jumpVal, setJumpVal] = useState(String(currentPageIndex + 1));
  const [editableBlocks, setEditableBlocks] = useState<EditableTextBlock[]>([]);
  const [loadingBlocks, setLoadingBlocks] = useState(false);

  useEffect(() => {
    setJumpVal(String(currentPageIndex + 1));
  }, [currentPageIndex]);

  useEffect(() => {
    let cancelled = false;
    setLoadingBlocks(true);
    extractEditableTextBlocks(currentPage, sources)
      .then((blocks) => {
        if (!cancelled) setEditableBlocks(blocks);
      })
      .catch(() => {
        if (!cancelled) setEditableBlocks([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingBlocks(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    currentPage.id,
    currentPage.sourceId,
    currentPage.sourcePageIndex,
    currentPage.userRotation,
    currentPage.baseRotation,
    sources,
  ]);

  const handleEditExistingBlock = (block: EditableTextBlock) => {
    // If already replaced, re-open that annotation directly
    const existing = currentPage.annotations.find(
      (a) => a.type === 'text' && a.sourceBlockId === block.id
    );
    if (existing) {
      onSelectAnnotation(existing.id);
      setEditingTextId(existing.id);
      return;
    }

    const sampled = canvasRef.current
      ? sampleCanvasTextColors(canvasRef.current, block.x, block.y, block.w, block.h)
      : { bgColor: '#ffffff', fgColor: '#1a1917' };

    const id = uid('txte');
    const padRight = Math.min(0.14, Math.max(0.06, 0.96 - (block.x + block.w)));
    onAddAnnotation({
      id,
      type: 'text',
      x: block.x,
      y: block.y,
      w: Math.min(0.98 - block.x, block.w + padRight),
      h: Math.min(0.98 - block.y, Math.max(block.h * 1.18, 0.032)),
      opacity: 1,
      zIndex: currentPage.annotations.reduce((m, a) => Math.max(m, a.zIndex), 0) + 1,
      text: block.text,
      fontSize: block.fontSize,
      fontFamily: block.fontFamily,
      bold: block.bold,
      italic: block.italic,
      color: sampled.fgColor,
      align: 'left',
      sourceBlockId: block.id,
      originalText: block.text,
      coverRect: {
        x: block.x,
        y: block.y,
        w: block.w,
        h: block.h,
        bgColor: sampled.bgColor,
      },
    });
    onSelectAnnotation(id);
    setEditingTextId(id);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    const base = getDisplayDimensions(currentPage);
    const cssW = Math.round(base.width * zoom);
    const cssH = Math.round(base.height * zoom);
    setDims({ w: cssW, h: cssH });

    renderPageToCanvas(currentPage, sources, canvas, zoom).catch(() => {
      if (!cancelled) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    currentPage.id,
    currentPage.sourceId,
    currentPage.sourcePageIndex,
    currentPage.userRotation,
    currentPage.baseRotation,
    currentPage.blankStyle,
    currentPage.imageDataUrl,
    sources,
    zoom,
  ]);

  const toNorm = (clientX: number, clientY: number): NormalizedPoint => {
    const rect = overlayRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    return {
      x: clamp((clientX - rect.left) / rect.width, 0, 1),
      y: clamp((clientY - rect.top) / rect.height, 0, 1),
    };
  };

  const nextZ = () =>
    currentPage.annotations.reduce((m, a) => Math.max(m, a.zIndex), 0) + 1;

  const handleOverlayPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    // Clicking bare canvas
    if (activeTool === 'select' || activeTool === 'editText') {
      onSelectAnnotation(null);
      setEditingTextId(null);
      return;
    }

    const pt = toNorm(e.clientX, e.clientY);
    e.currentTarget.setPointerCapture(e.pointerId);

    if (activeTool === 'text') {
      const id = uid('txt');
      onAddAnnotation({
        id,
        type: 'text',
        x: clamp(pt.x, 0.02, 0.78),
        y: clamp(pt.y, 0.02, 0.9),
        w: 0.28,
        h: 0.06,
        opacity: toolStyle.opacity,
        zIndex: nextZ(),
        text: 'Type here...',
        fontSize: toolStyle.fontSize,
        fontFamily: toolStyle.fontFamily,
        bold: false,
        italic: false,
        color: toolStyle.color,
        align: 'left',
      });
      onSelectAnnotation(id);
      setEditingTextId(id);
      return;
    }

    if (activeTool === 'stamp') {
      const id = uid('stmp');
      onAddAnnotation({
        id,
        type: 'stamp',
        x: clamp(pt.x - 0.11, 0.02, 0.76),
        y: clamp(pt.y - 0.035, 0.02, 0.9),
        w: 0.22,
        h: 0.072,
        opacity: 0.9,
        zIndex: nextZ(),
        label: toolStyle.stampLabel,
        color: toolStyle.stampColor,
        subtext: toolStyle.stampSubtext,
      });
      onSelectAnnotation(id);
      return;
    }

    if (activeTool === 'note') {
      const id = uid('note');
      onAddAnnotation({
        id,
        type: 'note',
        x: clamp(pt.x - 0.015, 0.01, 0.94),
        y: clamp(pt.y - 0.015, 0.01, 0.94),
        w: 0.04,
        h: 0.035,
        opacity: 1,
        zIndex: nextZ(),
        text: '',
        color: '#facc15',
        author: 'You',
        createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        resolved: false,
      });
      onSelectAnnotation(id);
      onOpenNoteInspector();
      return;
    }

    if (activeTool === 'formCheck') {
      const id = uid('chk');
      onAddAnnotation({
        id,
        type: 'formCheck',
        x: clamp(pt.x - 0.012, 0.01, 0.95),
        y: clamp(pt.y - 0.01, 0.01, 0.95),
        w: 0.028,
        h: 0.022,
        opacity: 1,
        zIndex: nextZ(),
        fieldName: `check_${currentPage.annotations.length + 1}`,
        checked: true,
      });
      onSelectAnnotation(id);
      return;
    }

    if (activeTool === 'draw' || activeTool === 'highlight') {
      setDrag({ kind: 'draw', tool: activeTool, points: [pt] });
      return;
    }

    if (
      activeTool === 'rect' ||
      activeTool === 'ellipse' ||
      activeTool === 'line' ||
      activeTool === 'arrow' ||
      activeTool === 'whiteout' ||
      activeTool === 'redact' ||
      activeTool === 'formText'
    ) {
      setDrag({ kind: 'shape', tool: activeTool, start: pt, current: pt });
    }
  };

  const handleOverlayPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const pt = toNorm(e.clientX, e.clientY);

    if (drag.kind === 'draw') {
      const last = drag.points[drag.points.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) > 0.0025) {
        setDrag({ ...drag, points: [...drag.points, pt] });
      }
      return;
    }

    if (drag.kind === 'shape') {
      setDrag({ ...drag, current: pt });
      return;
    }

    if (drag.kind === 'move') {
      const dx = pt.x - drag.startX;
      const dy = pt.y - drag.startY;
      const nx = clamp(drag.origX + dx, 0, 1 - drag.origW);
      const ny = clamp(drag.origY + dy, 0, 1 - drag.origH);
      const effDx = nx - drag.origX;
      const effDy = ny - drag.origY;

      if (drag.origPoints) {
        onUpdateAnnotation(
          drag.id,
          {
            x: nx,
            y: ny,
            points: drag.origPoints.map((p) => ({ x: p.x + effDx, y: p.y + effDy })),
          } as Partial<DrawAnnotation>,
          false
        );
      } else if (drag.origStart && drag.origEnd) {
        onUpdateAnnotation(
          drag.id,
          {
            x: nx,
            y: ny,
            startPoint: { x: drag.origStart.x + effDx, y: drag.origStart.y + effDy },
            endPoint: { x: drag.origEnd.x + effDx, y: drag.origEnd.y + effDy },
          } as Partial<ShapeAnnotation>,
          false
        );
      } else {
        onUpdateAnnotation(drag.id, { x: nx, y: ny }, false);
      }
      return;
    }

    if (drag.kind === 'resize') {
      const dx = pt.x - drag.startX;
      const dy = pt.y - drag.startY;
      let x = drag.origX;
      let y = drag.origY;
      let w = drag.origW;
      let h = drag.origH;
      const minW = 0.025;
      const minH = 0.018;

      if (drag.handle.includes('e')) w = clamp(drag.origW + dx, minW, 1 - x);
      if (drag.handle.includes('s')) h = clamp(drag.origH + dy, minH, 1 - y);
      if (drag.handle.includes('w')) {
        const nw = clamp(drag.origW - dx, minW, drag.origX + drag.origW);
        x = drag.origX + (drag.origW - nw);
        w = nw;
      }
      if (drag.handle.includes('n')) {
        const nh = clamp(drag.origH - dy, minH, drag.origY + drag.origH);
        y = drag.origY + (drag.origH - nh);
        h = nh;
      }
      onUpdateAnnotation(drag.id, { x, y, w, h }, false);
    }
  };

  const handleOverlayPointerUp = () => {
    if (!drag) return;

    if (drag.kind === 'draw' && drag.points.length >= 2) {
      const xs = drag.points.map((p) => p.x);
      const ys = drag.points.map((p) => p.y);
      const minX = Math.max(0, Math.min(...xs) - 0.006);
      const maxX = Math.min(1, Math.max(...xs) + 0.006);
      const minY = Math.max(0, Math.min(...ys) - 0.006);
      const maxY = Math.min(1, Math.max(...ys) + 0.006);
      const id = uid(drag.tool);
      onAddAnnotation({
        id,
        type: drag.tool,
        x: minX,
        y: minY,
        w: Math.max(0.015, maxX - minX),
        h: Math.max(0.015, maxY - minY),
        points: drag.points,
        color: drag.tool === 'highlight' ? '#facc15' : toolStyle.color,
        strokeWidth: drag.tool === 'highlight' ? 16 : toolStyle.strokeWidth,
        opacity: drag.tool === 'highlight' ? 0.36 : toolStyle.opacity,
        zIndex: nextZ(),
      });
    } else if (drag.kind === 'shape') {
      const minX = Math.min(drag.start.x, drag.current.x);
      const minY = Math.min(drag.start.y, drag.current.y);
      const w = Math.abs(drag.current.x - drag.start.x);
      const h = Math.abs(drag.current.y - drag.start.y);

      if (w > 0.008 || h > 0.008 || drag.tool === 'formText') {
        const finalW = drag.tool === 'formText' && w < 0.04 ? 0.24 : Math.max(0.016, w);
        const finalH = drag.tool === 'formText' && h < 0.02 ? 0.042 : Math.max(0.014, h);
        const id = uid(drag.tool);

        if (drag.tool === 'formText') {
          onAddAnnotation({
            id,
            type: 'formText',
            x: minX,
            y: minY,
            w: finalW,
            h: finalH,
            opacity: 1,
            zIndex: nextZ(),
            fieldName: `field_${currentPage.annotations.length + 1}`,
            value: '',
            placeholder: 'Fillable text field',
            fontSize: 12,
            color: '#1a1917',
          });
        } else {
          onAddAnnotation({
            id,
            type: drag.tool,
            x: minX,
            y: minY,
            w: finalW,
            h: finalH,
            strokeColor: toolStyle.color,
            fillColor:
              drag.tool === 'whiteout'
                ? '#ffffff'
                : drag.tool === 'redact'
                ? '#0d0d0c'
                : toolStyle.fillColor || undefined,
            strokeWidth: toolStyle.strokeWidth,
            opacity: drag.tool === 'whiteout' || drag.tool === 'redact' ? 1 : toolStyle.opacity,
            zIndex: nextZ(),
            startPoint: drag.tool === 'line' || drag.tool === 'arrow' ? drag.start : undefined,
            endPoint: drag.tool === 'line' || drag.tool === 'arrow' ? drag.current : undefined,
          });
        }
        onSelectAnnotation(id);
      }
    } else if (drag.kind === 'move' || drag.kind === 'resize') {
      // Commit snapshot after drag/resize finishes
      const target = currentPage.annotations.find((a) => a.id === drag.id);
      if (target) {
        onUpdateAnnotation(drag.id, { x: target.x, y: target.y, w: target.w, h: target.h }, true);
      }
    }

    setDrag(null);
  };

  const startMove = (e: React.PointerEvent, item: AnnotationItem) => {
    if (activeTool !== 'select' || editingTextId === item.id) return;
    e.stopPropagation();
    onSelectAnnotation(item.id);
    const pt = toNorm(e.clientX, e.clientY);
    overlayRef.current?.setPointerCapture(e.pointerId);
    setDrag({
      kind: 'move',
      id: item.id,
      startX: pt.x,
      startY: pt.y,
      origX: item.x,
      origY: item.y,
      origW: item.w,
      origH: item.h,
      origPoints: item.type === 'draw' || item.type === 'highlight' ? item.points : undefined,
      origStart: item.type === 'line' || item.type === 'arrow' ? item.startPoint : undefined,
      origEnd: item.type === 'line' || item.type === 'arrow' ? item.endPoint : undefined,
    });
  };

  const startResize = (
    e: React.PointerEvent,
    item: AnnotationItem,
    handle: 'nw' | 'ne' | 'sw' | 'se'
  ) => {
    e.stopPropagation();
    const pt = toNorm(e.clientX, e.clientY);
    overlayRef.current?.setPointerCapture(e.pointerId);
    setDrag({
      kind: 'resize',
      id: item.id,
      handle,
      startX: pt.x,
      startY: pt.y,
      origX: item.x,
      origY: item.y,
      origW: item.w,
      origH: item.h,
    });
  };

  const overlayCursorClass =
    activeTool === 'text'
      ? 'tool-text'
      : activeTool === 'select' || activeTool === 'editText'
      ? ''
      : 'tool-crosshair';

  const noteItems = currentPage.annotations.filter((a) => a.type === 'note');

  const renderSvgPath = (points: NormalizedPoint[], color: string, width: number, opacity: number) => {
    if (points.length < 2) return null;
    const d = points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x * dims.w} ${p.y * dims.h}`)
      .join(' ');
    return (
      <path
        d={d}
        fill="none"
        stroke={color}
        strokeWidth={width * zoom}
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={opacity}
      />
    );
  };

  return (
    <div className="canvas-stage" id="canvas-stage">
      {/* Smart Context Banner for Edit Text Mode */}
      {activeTool === 'editText' && (
        <div className="edit-text-banner" id="edit-text-banner">
          <div className="edit-text-banner-info">
            <Type size={14} color="var(--accent)" />
            {loadingBlocks ? (
              <span>Scanning page for editable text…</span>
            ) : editableBlocks.length > 0 ? (
              <span>
                <strong>Edit Text Mode</strong> — Click any highlighted line to edit in place
                <span className="edit-text-count">{editableBlocks.length} lines</span>
              </span>
            ) : (
              <span>
                <strong>No embedded text found</strong> — this page appears to be a scan or blank page.
              </span>
            )}
          </div>
          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
            {!loadingBlocks && editableBlocks.length === 0 && currentPage.sourceId !== '__blank__' && (
              <button className="btn btn-sm btn-primary" onClick={onOpenOcrTab}>
                <ScanText size={13} /> Run OCR
              </button>
            )}
            <button id="btn-done-edit-text" className="btn btn-sm" onClick={onDoneEditText}>
              <Check size={13} /> Done
            </button>
          </div>
        </div>
      )}

      <div
        className="page-frame"
        id="active-page-frame"
        style={{ width: dims.w, height: dims.h }}
      >
        <canvas ref={canvasRef} className="pdf-layer" />

        {/* Seamless Background Cover Patches for Replaced PDF Text */}
        <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 3 }}>
          {currentPage.annotations.map((item) => {
            if (item.type !== 'text' || !item.coverRect) return null;
            const cr = item.coverRect;
            return (
              <div
                key={`cover_${item.id}`}
                style={{
                  position: 'absolute',
                  left: `calc(${cr.x * 100}% - 2px)`,
                  top: `calc(${cr.y * 100}% - 2px)`,
                  width: `calc(${cr.w * 100}% + 4px)`,
                  height: `calc(${cr.h * 100}% + 4px)`,
                  background: cr.bgColor || '#ffffff',
                }}
              />
            );
          })}
        </div>

        {/* Interactive Existing PDF Text Line Overlays (Edit Text Mode) */}
        {activeTool === 'editText' && editableBlocks.length > 0 && (
          <div className="editable-text-layer" id="editable-text-layer">
            {editableBlocks.map((blk) => {
              const isReplaced = currentPage.annotations.some(
                (a) => a.type === 'text' && a.sourceBlockId === blk.id
              );
              if (isReplaced) return null;
              return (
                <button
                  key={blk.id}
                  type="button"
                  className="editable-text-box"
                  title={`Click to edit: "${blk.text.slice(0, 60)}"`}
                  style={{
                    left: `${blk.x * 100}%`,
                    top: `${blk.y * 100}%`,
                    width: `${blk.w * 100}%`,
                    height: `${blk.h * 100}%`,
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleEditExistingBlock(blk);
                  }}
                />
              );
            })}
          </div>
        )}

        {/* OCR Word Bounding Box Overlay */}
        {showOcrBoxes && ocrResult && ocrResult.words.length > 0 && (
          <div className="ocr-box-layer">
            {ocrResult.words.map((w, i) => (
              <div
                key={i}
                className="ocr-word-box"
                title={`${w.text} (${Math.round(w.confidence)}%)`}
                style={{
                  left: `${w.bbox.x0 * 100}%`,
                  top: `${w.bbox.y0 * 100}%`,
                  width: `${Math.max(0.4, (w.bbox.x1 - w.bbox.x0) * 100)}%`,
                  height: `${Math.max(0.6, (w.bbox.y1 - w.bbox.y0) * 100)}%`,
                }}
              />
            ))}
          </div>
        )}

        {/* Vector SVG Layer for Freehand Ink, Highlighter, Lines & Arrows */}
        <svg
          width={dims.w}
          height={dims.h}
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 6 }}
        >
          {currentPage.annotations.map((item) => {
            if (item.type === 'draw' || item.type === 'highlight') {
              return (
                <g key={item.id}>
                  {renderSvgPath(
                    item.points,
                    item.color,
                    item.strokeWidth,
                    item.type === 'highlight' ? Math.min(item.opacity, 0.36) : item.opacity
                  )}
                </g>
              );
            }
            if (item.type === 'line' || item.type === 'arrow') {
              const p0 = item.startPoint ?? { x: item.x, y: item.y + item.h };
              const p1 = item.endPoint ?? { x: item.x + item.w, y: item.y };
              const sx = p0.x * dims.w;
              const sy = p0.y * dims.h;
              const ex = p1.x * dims.w;
              const ey = p1.y * dims.h;
              const angle = Math.atan2(ey - sy, ex - sx);
              const headLen = Math.max(10, item.strokeWidth * 4.2 * zoom);
              return (
                <g key={item.id} opacity={item.opacity}>
                  <line
                    x1={sx}
                    y1={sy}
                    x2={ex}
                    y2={ey}
                    stroke={item.strokeColor}
                    strokeWidth={item.strokeWidth * zoom}
                    strokeLinecap="round"
                  />
                  {item.type === 'arrow' && (
                    <path
                      d={`M ${ex - headLen * Math.cos(angle - Math.PI / 6)} ${ey - headLen * Math.sin(angle - Math.PI / 6)} L ${ex} ${ey} L ${ex - headLen * Math.cos(angle + Math.PI / 6)} ${ey - headLen * Math.sin(angle + Math.PI / 6)}`}
                      fill="none"
                      stroke={item.strokeColor}
                      strokeWidth={item.strokeWidth * zoom}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                </g>
              );
            }
            return null;
          })}

          {/* Live drawing preview */}
          {drag?.kind === 'draw' &&
            renderSvgPath(
              drag.points,
              drag.tool === 'highlight' ? '#facc15' : toolStyle.color,
              drag.tool === 'highlight' ? 16 : toolStyle.strokeWidth,
              drag.tool === 'highlight' ? 0.36 : toolStyle.opacity
            )}
          {drag?.kind === 'shape' && (drag.tool === 'line' || drag.tool === 'arrow') && (
            <line
              x1={drag.start.x * dims.w}
              y1={drag.start.y * dims.h}
              x2={drag.current.x * dims.w}
              y2={drag.current.y * dims.h}
              stroke={toolStyle.color}
              strokeWidth={toolStyle.strokeWidth * zoom}
              strokeDasharray="4 4"
            />
          )}
        </svg>

        {/* Interactive Overlay Layer */}
        <div
          ref={overlayRef}
          className={`page-overlay ${overlayCursorClass}`}
          onPointerDown={handleOverlayPointerDown}
          onPointerMove={handleOverlayPointerMove}
          onPointerUp={handleOverlayPointerUp}
          onDoubleClick={(e) => {
            if (activeTool !== 'select' && activeTool !== 'editText') return;
            const pt = toNorm(e.clientX, e.clientY);
            const hit = editableBlocks.find(
              (b) => pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h
            );
            if (hit) {
              e.stopPropagation();
              handleEditExistingBlock(hit);
            }
          }}
        >
          {/* Live shape preview box */}
          {drag?.kind === 'shape' &&
            drag.tool !== 'line' &&
            drag.tool !== 'arrow' && (
              <div
                style={{
                  position: 'absolute',
                  left: `${Math.min(drag.start.x, drag.current.x) * 100}%`,
                  top: `${Math.min(drag.start.y, drag.current.y) * 100}%`,
                  width: `${Math.abs(drag.current.x - drag.start.x) * 100}%`,
                  height: `${Math.abs(drag.current.y - drag.start.y) * 100}%`,
                  border:
                    drag.tool === 'redact' || drag.tool === 'whiteout'
                      ? '1px dashed var(--accent)'
                      : `${toolStyle.strokeWidth * zoom}px solid ${toolStyle.color}`,
                  borderRadius: drag.tool === 'ellipse' ? '50%' : 2,
                  background:
                    drag.tool === 'whiteout'
                      ? 'rgba(255,255,255,0.92)'
                      : drag.tool === 'redact'
                      ? 'rgba(13,13,12,0.88)'
                      : drag.tool === 'formText'
                      ? 'rgba(59,130,246,0.12)'
                      : toolStyle.fillColor || 'transparent',
                  pointerEvents: 'none',
                }}
              />
            )}

          {currentPage.annotations
            .slice()
            .sort((a, b) => a.zIndex - b.zIndex)
            .map((item) => {
              const isSelected = selectedId === item.id;
              const styleBase: React.CSSProperties = {
                left: `${item.x * 100}%`,
                top: `${item.y * 100}%`,
                width: `${item.w * 100}%`,
                height: `${item.h * 100}%`,
                zIndex: item.zIndex + 10,
                cursor: activeTool === 'select' ? 'move' : 'inherit',
              };

              const renderHandles = () =>
                isSelected &&
                item.type !== 'note' &&
                item.type !== 'draw' &&
                item.type !== 'highlight' &&
                item.type !== 'line' &&
                item.type !== 'arrow' ? (
                  <>
                    <div className="resize-handle nw" onPointerDown={(e) => startResize(e, item, 'nw')} />
                    <div className="resize-handle ne" onPointerDown={(e) => startResize(e, item, 'ne')} />
                    <div className="resize-handle sw" onPointerDown={(e) => startResize(e, item, 'sw')} />
                    <div className="resize-handle se" onPointerDown={(e) => startResize(e, item, 'se')} />
                  </>
                ) : null;

              if (item.type === 'text') {
                const isEditing = editingTextId === item.id;
                const isReplacement = Boolean(item.coverRect);
                return (
                  <div
                    key={item.id}
                    className={`annot-item ${isSelected ? 'selected' : ''} ${isReplacement ? 'is-text-edit' : ''}`}
                    style={{
                      ...styleBase,
                      background: item.backgroundColor || 'transparent',
                      opacity: item.opacity,
                      fontFamily: fontCssFamily(item.fontFamily),
                      fontSize: `${item.fontSize * zoom}px`,
                      fontWeight: item.bold ? 700 : 400,
                      fontStyle: item.italic ? 'italic' : 'normal',
                      color: item.color,
                      textAlign: item.align,
                      cursor: isEditing ? 'text' : activeTool === 'editText' ? 'text' : activeTool === 'select' ? 'move' : 'inherit',
                    }}
                    onPointerDown={(e) => {
                      if (isEditing) return;
                      if (activeTool === 'editText') {
                        e.stopPropagation();
                        onSelectAnnotation(item.id);
                        setEditingTextId(item.id);
                        return;
                      }
                      startMove(e, item);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      onSelectAnnotation(item.id);
                      setEditingTextId(item.id);
                    }}
                  >
                    {isEditing ? (
                      <textarea
                        autoFocus
                        className="annot-inline-textarea"
                        value={item.text}
                        onFocus={(e) => {
                          if (isReplacement) e.currentTarget.select();
                        }}
                        style={{
                          fontFamily: 'inherit',
                          fontSize: 'inherit',
                          fontWeight: 'inherit',
                          fontStyle: 'inherit',
                          color: 'inherit',
                          textAlign: item.align,
                          padding: isReplacement ? `0 ${1.5 * zoom}px` : `${2 * zoom}px ${4 * zoom}px`,
                          lineHeight: isReplacement ? 1.18 : 1.28,
                          background: isReplacement ? item.coverRect?.bgColor || '#ffffff' : 'transparent',
                          boxShadow: isReplacement ? '0 0 0 1.5px var(--accent)' : undefined,
                          borderRadius: 2,
                        }}
                        onChange={(e) => onUpdateAnnotation(item.id, { text: e.target.value }, false)}
                        onBlur={() => setEditingTextId(null)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.stopPropagation();
                            setEditingTextId(null);
                          }
                        }}
                        onPointerDown={(e) => e.stopPropagation()}
                      />
                    ) : (
                      <div
                        style={{
                          padding: isReplacement ? `0 ${1.5 * zoom}px` : `${2 * zoom}px ${4 * zoom}px`,
                          whiteSpace: 'pre-wrap',
                          wordBreak: 'break-word',
                          lineHeight: isReplacement ? 1.18 : 1.28,
                          width: '100%',
                          height: '100%',
                          overflow: 'hidden',
                        }}
                      >
                        {item.text || (isReplacement ? '' : 'Double-click to edit')}
                      </div>
                    )}
                    {renderHandles()}
                  </div>
                );
              }

              if (item.type === 'rect' || item.type === 'ellipse' || item.type === 'whiteout' || item.type === 'redact') {
                return (
                  <div
                    key={item.id}
                    className={`annot-item ${isSelected ? 'selected' : ''}`}
                    style={{
                      ...styleBase,
                      border:
                        item.type === 'whiteout' || item.type === 'redact'
                          ? isSelected
                            ? '1.5px dashed var(--accent)'
                            : 'none'
                          : `${item.strokeWidth * zoom}px solid ${item.strokeColor}`,
                      borderRadius: item.type === 'ellipse' ? '50%' : 1,
                      background:
                        item.type === 'whiteout'
                          ? '#ffffff'
                          : item.type === 'redact'
                          ? '#0d0d0c'
                          : item.fillColor || 'transparent',
                      opacity: item.opacity,
                    }}
                    onPointerDown={(e) => startMove(e, item)}
                  >
                    {renderHandles()}
                  </div>
                );
              }

              if (item.type === 'draw' || item.type === 'highlight' || item.type === 'line' || item.type === 'arrow') {
                return (
                  <div
                    key={item.id}
                    className={`annot-item ${isSelected ? 'selected' : ''}`}
                    style={styleBase}
                    onPointerDown={(e) => startMove(e, item)}
                  />
                );
              }

              if (item.type === 'image' || item.type === 'signature') {
                return (
                  <div
                    key={item.id}
                    className={`annot-item ${isSelected ? 'selected' : ''}`}
                    style={{ ...styleBase, opacity: item.opacity }}
                    onPointerDown={(e) => startMove(e, item)}
                  >
                    <img
                      src={item.dataUrl}
                      alt={item.type === 'signature' ? 'Signature' : 'Inserted image'}
                      draggable={false}
                      style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
                    />
                    {item.type === 'signature' && item.showVerifiedBadge && (
                      <div
                        style={{
                          position: 'absolute',
                          left: 0,
                          right: 0,
                          bottom: -18 * zoom,
                          fontSize: `${7 * zoom}px`,
                          background: '#f7f5f2',
                          border: '1px solid #c94a29',
                          padding: '1px 4px',
                          display: 'flex',
                          justifyContent: 'space-between',
                          color: '#c94a29',
                          fontWeight: 700,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                        }}
                      >
                        <span>SIGNED BY {(item.signerName || 'USER').toUpperCase()}</span>
                        <span style={{ color: '#6b675f', fontWeight: 500 }}>{item.signedAt}</span>
                      </div>
                    )}
                    {renderHandles()}
                  </div>
                );
              }

              if (item.type === 'stamp') {
                return (
                  <div
                    key={item.id}
                    className={`annot-item ${isSelected ? 'selected' : ''}`}
                    style={{
                      ...styleBase,
                      border: `${2.2 * zoom}px solid ${item.color}`,
                      color: item.color,
                      opacity: item.opacity,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderRadius: 4,
                      background: 'rgba(255,255,255,0.65)',
                      textAlign: 'center',
                      padding: 2,
                    }}
                    onPointerDown={(e) => startMove(e, item)}
                  >
                    <div
                      style={{
                        fontWeight: 800,
                        letterSpacing: '0.09em',
                        fontSize: `${Math.max(8, item.h * dims.h * 0.4)}px`,
                        lineHeight: 1.05,
                        textTransform: 'uppercase',
                      }}
                    >
                      {item.label}
                    </div>
                    {item.subtext && (
                      <div style={{ fontSize: `${Math.max(6.5, 7.8 * zoom)}px`, marginTop: 1, fontWeight: 600 }}>
                        {item.subtext}
                      </div>
                    )}
                    {renderHandles()}
                  </div>
                );
              }

              if (item.type === 'note') {
                const idx = noteItems.findIndex((n) => n.id === item.id) + 1;
                return (
                  <div
                    key={item.id}
                    className={`annot-item ${isSelected ? 'selected' : ''}`}
                    style={{ ...styleBase, width: 28, height: 28, outline: 'none' }}
                    onPointerDown={(e) => startMove(e, item)}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectAnnotation(item.id);
                      onOpenNoteInspector();
                    }}
                    title={item.text || 'Sticky note (click to edit)'}
                  >
                    <div className="annot-note-pin" style={{ background: item.color }}>
                      <span>{idx}</span>
                    </div>
                  </div>
                );
              }

              if (item.type === 'formText') {
                return (
                  <div
                    key={item.id}
                    className={`annot-item ${isSelected ? 'selected' : ''}`}
                    style={{
                      ...styleBase,
                      background: 'rgba(219, 234, 254, 0.5)',
                      border: '1px solid #3b82f6',
                      borderRadius: 2,
                    }}
                    onPointerDown={(e) => startMove(e, item)}
                  >
                    <input
                      value={item.value}
                      placeholder={item.placeholder}
                      onChange={(e) => onUpdateAnnotation(item.id, { value: e.target.value }, false)}
                      onPointerDown={(e) => e.stopPropagation()}
                      style={{
                        width: '100%',
                        height: '100%',
                        border: 'none',
                        background: 'transparent',
                        outline: 'none',
                        padding: '0 6px',
                        fontSize: `${item.fontSize * zoom}px`,
                        color: item.color,
                      }}
                    />
                    {renderHandles()}
                  </div>
                );
              }

              if (item.type === 'formCheck') {
                return (
                  <div
                    key={item.id}
                    className={`annot-item ${isSelected ? 'selected' : ''}`}
                    style={{
                      ...styleBase,
                      background: 'rgba(219, 234, 254, 0.5)',
                      border: '1.5px solid #2563eb',
                      borderRadius: 2,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#1d4ed8',
                      fontWeight: 800,
                      fontSize: `${Math.max(10, item.h * dims.h * 0.8)}px`,
                    }}
                    onPointerDown={(e) => startMove(e, item)}
                    onClick={(e) => {
                      e.stopPropagation();
                      onUpdateAnnotation(item.id, { checked: !item.checked }, true);
                    }}
                  >
                    {item.checked ? '✓' : ''}
                    {renderHandles()}
                  </div>
                );
              }

              return null;
            })}
        </div>
      </div>

      {/* Floating bottom page navigation pill */}
      <div className="stage-status-pill" aria-label="Page navigation">
        <button
          id="nav-prev-page"
          className="icon-btn icon-btn-sm"
          disabled={currentPageIndex <= 0}
          onClick={() => onSelectPageIndex(currentPageIndex - 1)}
          title="Previous page"
        >
          <ChevronLeft size={15} />
        </button>
        <input
          id="nav-page-input"
          value={jumpVal}
          onChange={(e) => setJumpVal(e.target.value)}
          onBlur={() => {
            const n = parseInt(jumpVal, 10);
            if (!Number.isNaN(n) && n >= 1 && n <= pages.length) {
              onSelectPageIndex(n - 1);
            } else {
              setJumpVal(String(currentPageIndex + 1));
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              const n = parseInt(jumpVal, 10);
              if (!Number.isNaN(n) && n >= 1 && n <= pages.length) {
                onSelectPageIndex(n - 1);
              }
            }
          }}
          aria-label="Current page number"
        />
        <span style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
          / {pages.length}
        </span>
        <button
          id="nav-next-page"
          className="icon-btn icon-btn-sm"
          disabled={currentPageIndex >= pages.length - 1}
          onClick={() => onSelectPageIndex(currentPageIndex + 1)}
          title="Next page"
        >
          <ChevronRight size={15} />
        </button>
      </div>
    </div>
  );
}
