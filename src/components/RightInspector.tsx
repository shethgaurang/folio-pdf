import { useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  Italic,
  Layers,
  MessageSquare,
  ScanText,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type {
  AnnotationItem,
  FontFamilyKey,
  OcrPageResult,
  PageModel,
  PdfMetadata,
  ToolType,
} from '../types/pdf';
import { downloadText, getDisplayDimensions } from '../utils/helpers';
import { OCR_LANGUAGES, type OcrProgressUpdate } from '../utils/ocrEngine';
import type { ActiveToolStyle } from './PdfCanvasStage';

export type InspectorTab = 'style' | 'ocr' | 'notes' | 'doc';

interface RightInspectorProps {
  tab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  activeTool: ToolType;
  toolStyle: ActiveToolStyle;
  onChangeToolStyle: (patch: Partial<ActiveToolStyle>) => void;
  selectedItem: AnnotationItem | null;
  onUpdateItem: (id: string, patch: Partial<AnnotationItem>, commit?: boolean) => void;
  onDeleteItem: (id: string) => void;
  onDuplicateItem: (id: string) => void;
  onBringForward: (id: string) => void;
  pages: PageModel[];
  currentPage: PageModel;
  currentPageIndex: number;
  metadata: PdfMetadata;
  onChangeMetadata: (meta: PdfMetadata) => void;
  ocrResults: Record<string, OcrPageResult>;
  ocrBusy: boolean;
  ocrProgress: OcrProgressUpdate | null;
  ocrLang: string;
  onChangeOcrLang: (lang: string) => void;
  showOcrBoxes: boolean;
  onToggleOcrBoxes: () => void;
  onRunOcrCurrent: () => void;
  onRunOcrAll: () => void;
  onExtractNativeText: () => void;
  onUpdateOcrText: (pageId: string, text: string) => void;
  onInsertOcrAsTextBox: (text: string) => void;
  onSelectPageId: (pageId: string) => void;
  onSelectAnnotation: (id: string) => void;
  onCopyText: (text: string) => void;
}

const COLOR_SWATCHES = ['#1a1917', '#c94a29', '#1d4ed8', '#15803d', '#b45309', '#6d28d9', '#facc15', '#ffffff'];

const STAMP_PRESETS = [
  { label: 'APPROVED', color: '#15803d' },
  { label: 'DRAFT', color: '#6b7280' },
  { label: 'CONFIDENTIAL', color: '#b91c1c' },
  { label: 'FINAL', color: '#1d4ed8' },
  { label: 'PAID', color: '#15803d' },
  { label: 'URGENT', color: '#c94a29' },
  { label: 'REVIEWED', color: '#7c3aed' },
  { label: 'VOID', color: '#1a1917' },
];

export function RightInspector({
  tab,
  onTabChange,
  activeTool,
  toolStyle,
  onChangeToolStyle,
  selectedItem,
  onUpdateItem,
  onDeleteItem,
  onDuplicateItem,
  onBringForward,
  pages,
  currentPage,
  currentPageIndex,
  metadata,
  onChangeMetadata,
  ocrResults,
  ocrBusy,
  ocrProgress,
  ocrLang,
  onChangeOcrLang,
  showOcrBoxes,
  onToggleOcrBoxes,
  onRunOcrCurrent,
  onRunOcrAll,
  onExtractNativeText,
  onUpdateOcrText,
  onInsertOcrAsTextBox,
  onSelectPageId,
  onSelectAnnotation,
  onCopyText,
}: RightInspectorProps) {
  const [copiedId, setCopiedId] = useState(false);

  const pageOcr = ocrResults[currentPage.id];
  const allNotes = pages.flatMap((p, pIdx) =>
    p.annotations
      .filter((a): a is Extract<AnnotationItem, { type: 'note' }> => a.type === 'note')
      .map((note) => ({ note, pageId: p.id, pageNum: pIdx + 1 }))
  );

  const disp = getDisplayDimensions(currentPage);

  const handleCopy = (txt: string) => {
    onCopyText(txt);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 1400);
  };

  return (
    <aside className="inspector" aria-label="Inspector panel">
      <div className="inspector-tabs" role="tablist">
        <button
          id="tab-style"
          role="tab"
          aria-selected={tab === 'style'}
          className={`inspector-tab ${tab === 'style' ? 'active' : ''}`}
          onClick={() => onTabChange('style')}
        >
          <SlidersHorizontal size={14} />
          Style
        </button>
        <button
          id="tab-ocr"
          role="tab"
          aria-selected={tab === 'ocr'}
          className={`inspector-tab ${tab === 'ocr' ? 'active' : ''}`}
          onClick={() => onTabChange('ocr')}
        >
          <ScanText size={14} />
          OCR
        </button>
        <button
          id="tab-notes"
          role="tab"
          aria-selected={tab === 'notes'}
          className={`inspector-tab ${tab === 'notes' ? 'active' : ''}`}
          onClick={() => onTabChange('notes')}
        >
          <MessageSquare size={14} />
          Notes {allNotes.length > 0 ? `(${allNotes.length})` : ''}
        </button>
        <button
          id="tab-doc"
          role="tab"
          aria-selected={tab === 'doc'}
          className={`inspector-tab ${tab === 'doc' ? 'active' : ''}`}
          onClick={() => onTabChange('doc')}
        >
          <FileText size={14} />
          Doc
        </button>
      </div>

      <div className="inspector-body">
        {tab === 'style' && (
          <>
            {selectedItem ? (
              <>
                <div className="prop-section">
                  <div className="prop-row">
                    <span className="prop-label">Selected: {selectedItem.type}</span>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        className="icon-btn icon-btn-sm"
                        title="Bring forward"
                        onClick={() => onBringForward(selectedItem.id)}
                      >
                        <Layers size={13} />
                      </button>
                      <button
                        className="icon-btn icon-btn-sm"
                        title="Duplicate"
                        onClick={() => onDuplicateItem(selectedItem.id)}
                      >
                        <Copy size={13} />
                      </button>
                      <button
                        className="icon-btn icon-btn-sm"
                        title="Delete (Del)"
                        style={{ color: 'var(--danger)' }}
                        onClick={() => onDeleteItem(selectedItem.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                </div>

                {selectedItem.type === 'text' && (
                  <div className="prop-section">
                    {selectedItem.coverRect && (
                      <div
                        style={{
                          padding: '9px 10px',
                          background: 'var(--accent-soft)',
                          border: '1px solid var(--accent-border)',
                          borderRadius: 'var(--radius-sm)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 6,
                        }}
                      >
                        <div className="prop-row">
                          <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                            Edited PDF Text
                          </span>
                          <button
                            id="btn-restore-original-text"
                            className="btn btn-sm"
                            style={{ height: 22, padding: '0 7px', fontSize: 11 }}
                            onClick={() => onDeleteItem(selectedItem.id)}
                          >
                            Restore Original
                          </button>
                        </div>
                        {selectedItem.originalText && (
                          <div style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.35 }}>
                            Original: <em>“{selectedItem.originalText.slice(0, 80)}”</em>
                          </div>
                        )}
                      </div>
                    )}
                    <div className="field-group">
                      <div className="prop-row">
                        <label>Text Content</label>
                        {selectedItem.coverRect && (
                          <button
                            className="btn btn-sm btn-ghost"
                            style={{ height: 20, padding: '0 6px', fontSize: 11, color: 'var(--danger)' }}
                            onClick={() => onUpdateItem(selectedItem.id, { text: '' }, true)}
                            title="Erase text while keeping background covered"
                          >
                            Erase Text
                          </button>
                        )}
                      </div>
                      <textarea
                        className="textarea"
                        value={selectedItem.text}
                        onChange={(e) => onUpdateItem(selectedItem.id, { text: e.target.value }, false)}
                      />
                    </div>
                    <div className="prop-row">
                      <div className="field-group" style={{ flex: 1 }}>
                        <label>Font</label>
                        <select
                          className="select"
                          value={selectedItem.fontFamily}
                          onChange={(e) =>
                            onUpdateItem(selectedItem.id, { fontFamily: e.target.value as FontFamilyKey }, true)
                          }
                        >
                          <option value="Helvetica">Helvetica (Sans)</option>
                          <option value="TimesRoman">Times Roman (Serif)</option>
                          <option value="Courier">Courier (Mono)</option>
                        </select>
                      </div>
                      <div className="field-group" style={{ width: 72 }}>
                        <label>Size</label>
                        <input
                          type="number"
                          min={6}
                          max={96}
                          className="input"
                          value={selectedItem.fontSize}
                          onChange={(e) =>
                            onUpdateItem(selectedItem.id, { fontSize: Math.max(6, Number(e.target.value) || 12) }, true)
                          }
                        />
                      </div>
                    </div>
                    <div className="prop-row">
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          className={`icon-btn ${selectedItem.bold ? 'active' : ''}`}
                          onClick={() => onUpdateItem(selectedItem.id, { bold: !selectedItem.bold }, true)}
                          title="Bold"
                        >
                          <Bold size={14} />
                        </button>
                        <button
                          className={`icon-btn ${selectedItem.italic ? 'active' : ''}`}
                          onClick={() => onUpdateItem(selectedItem.id, { italic: !selectedItem.italic }, true)}
                          title="Italic"
                        >
                          <Italic size={14} />
                        </button>
                      </div>
                      <div style={{ display: 'flex', gap: 2 }}>
                        {(['left', 'center', 'right'] as const).map((al) => (
                          <button
                            key={al}
                            className={`icon-btn ${selectedItem.align === al ? 'active' : ''}`}
                            onClick={() => onUpdateItem(selectedItem.id, { align: al }, true)}
                          >
                            {al === 'left' && <AlignLeft size={14} />}
                            {al === 'center' && <AlignCenter size={14} />}
                            {al === 'right' && <AlignRight size={14} />}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="field-group">
                      <label>Text Color</label>
                      <div className="swatch-row">
                        {COLOR_SWATCHES.map((c) => (
                          <button
                            key={c}
                            className={`swatch ${selectedItem.color === c ? 'active' : ''}`}
                            style={{ background: c }}
                            onClick={() => onUpdateItem(selectedItem.id, { color: c }, true)}
                          />
                        ))}
                        <input
                          type="color"
                          value={selectedItem.color}
                          onChange={(e) => onUpdateItem(selectedItem.id, { color: e.target.value }, true)}
                          style={{ width: 24, height: 24, border: 'none', background: 'none', padding: 0 }}
                        />
                      </div>
                    </div>
                    <div className="field-group">
                      <label>Background Fill</label>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <button
                          className="btn btn-sm"
                          onClick={() => onUpdateItem(selectedItem.id, { backgroundColor: undefined }, true)}
                        >
                          Transparent
                        </button>
                        <button
                          className="btn btn-sm"
                          onClick={() => onUpdateItem(selectedItem.id, { backgroundColor: '#ffffff' }, true)}
                        >
                          White
                        </button>
                        <button
                          className="btn btn-sm"
                          onClick={() => onUpdateItem(selectedItem.id, { backgroundColor: '#fef9c3' }, true)}
                        >
                          Note
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {(selectedItem.type === 'rect' ||
                  selectedItem.type === 'ellipse' ||
                  selectedItem.type === 'line' ||
                  selectedItem.type === 'arrow') && (
                  <div className="prop-section">
                    <div className="field-group">
                      <label>Stroke Color</label>
                      <div className="swatch-row">
                        {COLOR_SWATCHES.slice(0, 7).map((c) => (
                          <button
                            key={c}
                            className={`swatch ${selectedItem.strokeColor === c ? 'active' : ''}`}
                            style={{ background: c }}
                            onClick={() => onUpdateItem(selectedItem.id, { strokeColor: c }, true)}
                          />
                        ))}
                      </div>
                    </div>
                    {(selectedItem.type === 'rect' || selectedItem.type === 'ellipse') && (
                      <div className="field-group">
                        <label>Fill</label>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            className="btn btn-sm"
                            onClick={() => onUpdateItem(selectedItem.id, { fillColor: undefined }, true)}
                          >
                            None
                          </button>
                          <button
                            className="btn btn-sm"
                            onClick={() => onUpdateItem(selectedItem.id, { fillColor: '#fef2f2' }, true)}
                          >
                            Tint
                          </button>
                          <button
                            className="btn btn-sm"
                            onClick={() => onUpdateItem(selectedItem.id, { fillColor: '#ffffff' }, true)}
                          >
                            White
                          </button>
                        </div>
                      </div>
                    )}
                    <div className="field-group">
                      <label>Stroke Width: {selectedItem.strokeWidth} pt</label>
                      <input
                        type="range"
                        min={1}
                        max={12}
                        step={0.5}
                        value={selectedItem.strokeWidth}
                        onChange={(e) =>
                          onUpdateItem(selectedItem.id, { strokeWidth: Number(e.target.value) }, true)
                        }
                      />
                    </div>
                  </div>
                )}

                {selectedItem.type === 'stamp' && (
                  <div className="prop-section">
                    <div className="field-group">
                      <label>Stamp Text</label>
                      <input
                        className="input"
                        value={selectedItem.label}
                        onChange={(e) => onUpdateItem(selectedItem.id, { label: e.target.value }, false)}
                      />
                    </div>
                    <div className="field-group">
                      <label>Subtext (Date / Note)</label>
                      <input
                        className="input"
                        value={selectedItem.subtext || ''}
                        onChange={(e) => onUpdateItem(selectedItem.id, { subtext: e.target.value }, false)}
                      />
                    </div>
                    <div className="field-group">
                      <label>Color</label>
                      <div className="swatch-row">
                        {COLOR_SWATCHES.slice(0, 6).map((c) => (
                          <button
                            key={c}
                            className={`swatch ${selectedItem.color === c ? 'active' : ''}`}
                            style={{ background: c }}
                            onClick={() => onUpdateItem(selectedItem.id, { color: c }, true)}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {(selectedItem.type === 'formText' || selectedItem.type === 'formCheck') && (
                  <div className="prop-section">
                    <div className="field-group">
                      <label>AcroForm Field Name</label>
                      <input
                        className="input"
                        value={selectedItem.fieldName}
                        onChange={(e) => onUpdateItem(selectedItem.id, { fieldName: e.target.value }, false)}
                      />
                    </div>
                    {selectedItem.type === 'formText' && (
                      <div className="field-group">
                        <label>Default Value</label>
                        <input
                          className="input"
                          value={selectedItem.value}
                          onChange={(e) => onUpdateItem(selectedItem.id, { value: e.target.value }, false)}
                        />
                      </div>
                    )}
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      Exports as a real interactive PDF AcroForm field (or flattened text/check).
                    </div>
                  </div>
                )}

                {selectedItem.type === 'signature' && (
                  <div className="prop-section">
                    <div className="field-group">
                      <label>Signer Name</label>
                      <input
                        className="input"
                        value={selectedItem.signerName || ''}
                        onChange={(e) => onUpdateItem(selectedItem.id, { signerName: e.target.value }, false)}
                      />
                    </div>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={Boolean(selectedItem.showVerifiedBadge)}
                        onChange={(e) =>
                          onUpdateItem(selectedItem.id, { showVerifiedBadge: e.target.checked }, true)
                        }
                      />
                      Show signed timestamp footer
                    </label>
                  </div>
                )}

                <div className="prop-section">
                  <div className="field-group">
                    <label>Opacity: {Math.round(selectedItem.opacity * 100)}%</label>
                    <input
                      type="range"
                      min={0.15}
                      max={1}
                      step={0.05}
                      value={selectedItem.opacity}
                      onChange={(e) => onUpdateItem(selectedItem.id, { opacity: Number(e.target.value) }, false)}
                    />
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="prop-section">
                  <span className="prop-label">
                    Active Tool:{' '}
                    {{
                      select: 'Select',
                      editText: 'Edit Text',
                      text: 'Add Text',
                      draw: 'Draw',
                      highlight: 'Highlight',
                      rect: 'Rectangle',
                      ellipse: 'Ellipse',
                      line: 'Line',
                      arrow: 'Arrow',
                      whiteout: 'Whiteout',
                      redact: 'Redact',
                      stamp: 'Stamp',
                      note: 'Sticky Note',
                      formText: 'Fillable Field',
                      formCheck: 'Checkbox',
                      image: 'Image',
                      sign: 'Sign',
                    }[activeTool] || activeTool}
                  </span>
                  <div className="field-group">
                    <label>Color</label>
                    <div className="swatch-row">
                      {COLOR_SWATCHES.slice(0, 7).map((c) => (
                        <button
                          key={c}
                          className={`swatch ${toolStyle.color === c ? 'active' : ''}`}
                          style={{ background: c }}
                          onClick={() => onChangeToolStyle({ color: c })}
                        />
                      ))}
                      <input
                        type="color"
                        value={toolStyle.color}
                        onChange={(e) => onChangeToolStyle({ color: e.target.value })}
                        style={{ width: 24, height: 24, border: 'none', background: 'none', padding: 0 }}
                      />
                    </div>
                  </div>
                  <div className="prop-row">
                    <div className="field-group" style={{ flex: 1 }}>
                      <label>Default Font</label>
                      <select
                        className="select"
                        value={toolStyle.fontFamily}
                        onChange={(e) => onChangeToolStyle({ fontFamily: e.target.value as FontFamilyKey })}
                      >
                        <option value="Helvetica">Helvetica</option>
                        <option value="TimesRoman">Times Roman</option>
                        <option value="Courier">Courier</option>
                      </select>
                    </div>
                    <div className="field-group" style={{ width: 70 }}>
                      <label>Size</label>
                      <input
                        type="number"
                        className="input"
                        min={6}
                        max={72}
                        value={toolStyle.fontSize}
                        onChange={(e) => onChangeToolStyle({ fontSize: Number(e.target.value) || 13 })}
                      />
                    </div>
                  </div>
                  <div className="field-group">
                    <label>Stroke Width: {toolStyle.strokeWidth} pt</label>
                    <input
                      type="range"
                      min={1}
                      max={10}
                      step={0.5}
                      value={toolStyle.strokeWidth}
                      onChange={(e) => onChangeToolStyle({ strokeWidth: Number(e.target.value) })}
                    />
                  </div>
                </div>

                {activeTool === 'stamp' && (
                  <div className="prop-section">
                    <span className="prop-label">Stamp Preset</span>
                    <div className="stamp-grid">
                      {STAMP_PRESETS.map((st) => (
                        <button
                          key={st.label}
                          className="stamp-btn"
                          style={{
                            color: st.color,
                            background: toolStyle.stampLabel === st.label ? 'var(--bg-surface-active)' : 'transparent',
                          }}
                          onClick={() => onChangeToolStyle({ stampLabel: st.label, stampColor: st.color })}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>
                    <div className="field-group">
                      <label>Custom Stamp Label</label>
                      <input
                        className="input"
                        value={toolStyle.stampLabel}
                        onChange={(e) => onChangeToolStyle({ stampLabel: e.target.value })}
                      />
                    </div>
                    <div className="field-group">
                      <label>Subtext (optional date)</label>
                      <input
                        className="input"
                        value={toolStyle.stampSubtext}
                        onChange={(e) => onChangeToolStyle({ stampSubtext: e.target.value })}
                      />
                    </div>
                  </div>
                )}

                <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.55 }}>
                  Click any annotation on the page with the <strong>Select</strong> tool to move,
                  resize, style, duplicate, or delete it. Double-click text boxes to edit inline.
                </div>
              </>
            )}
          </>
        )}

        {tab === 'ocr' && (
          <>
            <div className="prop-section">
              <div className="prop-row">
                <span className="prop-label">OCR Text Reader</span>
                <span className="badge badge-accent">Tesseract v7</span>
              </div>
              <div className="field-group">
                <label>Recognition Language</label>
                <select
                  id="ocr-language-select"
                  className="select"
                  value={ocrLang}
                  onChange={(e) => onChangeOcrLang(e.target.value)}
                  disabled={ocrBusy}
                >
                  {OCR_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <button
                  id="btn-ocr-current"
                  className="btn btn-primary"
                  onClick={onRunOcrCurrent}
                  disabled={ocrBusy}
                >
                  <ScanText size={14} />
                  {ocrBusy ? 'Reading page...' : `Run OCR on Page ${currentPageIndex + 1}`}
                </button>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  <button
                    id="btn-ocr-all"
                    className="btn btn-sm"
                    onClick={onRunOcrAll}
                    disabled={ocrBusy}
                  >
                    All Pages ({pages.length})
                  </button>
                  <button
                    id="btn-extract-native"
                    className="btn btn-sm"
                    onClick={onExtractNativeText}
                    disabled={ocrBusy}
                    title="Fast extraction from embedded PDF text layer"
                  >
                    Read Embedded Text
                  </button>
                </div>
              </div>

              {ocrBusy && ocrProgress && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginTop: 4 }}>
                  <div className="prop-row" style={{ fontSize: 11.5 }}>
                    <span style={{ color: 'var(--text-secondary)' }}>{ocrProgress.stage}</span>
                    <span style={{ fontFamily: 'var(--font-mono)' }}>
                      {Math.round(ocrProgress.progress * 100)}%
                    </span>
                  </div>
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{ width: `${Math.round(ocrProgress.progress * 100)}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            {pageOcr ? (
              <div className="prop-section">
                <div className="prop-row">
                  <span className="prop-label">Page {currentPageIndex + 1} Output</span>
                  <span className="badge badge-success">
                    {pageOcr.confidence > 0 ? `${pageOcr.confidence}% conf` : 'Extracted'}
                  </span>
                </div>

                {pageOcr.words.length > 0 && (
                  <button className="btn btn-sm" onClick={onToggleOcrBoxes}>
                    {showOcrBoxes ? <EyeOff size={13} /> : <Eye size={13} />}
                    {showOcrBoxes ? 'Hide Word Boxes' : `Show Word Boxes (${pageOcr.words.length})`}
                  </button>
                )}

                <textarea
                  id="ocr-output-textarea"
                  className="textarea mono-textarea"
                  style={{ minHeight: 210 }}
                  value={pageOcr.text}
                  onChange={(e) => onUpdateOcrText(currentPage.id, e.target.value)}
                />

                <div style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                  {pageOcr.text.split(/\s+/).filter(Boolean).length} words · {pageOcr.text.length} chars
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  <button className="btn btn-sm" onClick={() => handleCopy(pageOcr.text)}>
                    {copiedId ? <Check size={13} /> : <Copy size={13} />}
                    {copiedId ? 'Copied' : 'Copy'}
                  </button>
                  <button
                    className="btn btn-sm"
                    onClick={() => downloadText(pageOcr.text, `page_${currentPageIndex + 1}_ocr.txt`)}
                  >
                    <Download size={13} />
                    Save .txt
                  </button>
                </div>
                <button
                  className="btn btn-sm"
                  onClick={() => onInsertOcrAsTextBox(pageOcr.text)}
                >
                  Insert as Editable Text Box
                </button>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.45 }}>
                  Tip: Enable <strong>Include searchable OCR layer</strong> in Export to embed
                  this text invisibly into the exported PDF.
                </div>
              </div>
            ) : (
              <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.55 }}>
                Run OCR to recognize printed or scanned text on this page, or click{' '}
                <strong>Read Embedded Text</strong> to instantly extract selectable text from
                digital PDFs.
              </div>
            )}
          </>
        )}

        {tab === 'notes' && (
          <div className="prop-section" style={{ borderBottom: 'none' }}>
            <span className="prop-label">Comments &amp; Sticky Notes ({allNotes.length})</span>
            {allNotes.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.55 }}>
                Select the <strong>Note</strong> tool and click anywhere on a page to drop a
                review comment pin.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {allNotes.map(({ note, pageId, pageNum }, idx) => (
                  <div
                    key={note.id}
                    style={{
                      border:
                        selectedItem?.id === note.id
                          ? '1.5px solid var(--accent)'
                          : '1px solid var(--border-subtle)',
                      borderRadius: 'var(--radius-md)',
                      padding: 10,
                      background: 'var(--bg-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                    }}
                  >
                    <div className="prop-row">
                      <button
                        className="badge badge-accent"
                        onClick={() => {
                          onSelectPageId(pageId);
                          onSelectAnnotation(note.id);
                        }}
                      >
                        #{idx + 1} · Page {pageNum}
                      </button>
                      <button
                        className="icon-btn icon-btn-sm"
                        style={{ color: 'var(--danger)' }}
                        onClick={() => onDeleteItem(note.id)}
                        title="Delete note"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                    <textarea
                      className="textarea"
                      style={{ minHeight: 58, background: 'var(--bg-surface)' }}
                      placeholder="Write comment..."
                      value={note.text}
                      onChange={(e) => {
                        onSelectPageId(pageId);
                        onUpdateItem(note.id, { text: e.target.value }, false);
                      }}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'doc' && (
          <>
            <div className="prop-section">
              <span className="prop-label">Current Page</span>
              <div className="prop-row" style={{ fontSize: 12 }}>
                <span style={{ color: 'var(--text-secondary)' }}>Page Number</span>
                <span style={{ fontFamily: 'var(--font-mono)' }}>
                  {currentPageIndex + 1} of {pages.length}
                </span>
              </div>
              <div className="prop-row" style={{ fontSize: 12 }}>
                <span style={{ color: 'var(--text-secondary)' }}>Dimensions</span>
                <span style={{ fontFamily: 'var(--font-mono)' }}>
                  {Math.round(disp.width)} × {Math.round(disp.height)} pt
                </span>
              </div>
              <div className="prop-row" style={{ fontSize: 12 }}>
                <span style={{ color: 'var(--text-secondary)' }}>Annotations</span>
                <span style={{ fontFamily: 'var(--font-mono)' }}>{currentPage.annotations.length}</span>
              </div>
              <div className="prop-row" style={{ fontSize: 12 }}>
                <span style={{ color: 'var(--text-secondary)' }}>OCR Status</span>
                <span className={`badge ${pageOcr ? 'badge-success' : ''}`}>
                  {pageOcr ? 'Ready' : 'Not run'}
                </span>
              </div>
            </div>

            <div className="prop-section">
              <span className="prop-label">PDF Metadata</span>
              <div className="field-group">
                <label>Title</label>
                <input
                  className="input"
                  value={metadata.title}
                  onChange={(e) => onChangeMetadata({ ...metadata, title: e.target.value })}
                />
              </div>
              <div className="field-group">
                <label>Author</label>
                <input
                  className="input"
                  value={metadata.author}
                  onChange={(e) => onChangeMetadata({ ...metadata, author: e.target.value })}
                />
              </div>
              <div className="field-group">
                <label>Subject</label>
                <input
                  className="input"
                  value={metadata.subject}
                  onChange={(e) => onChangeMetadata({ ...metadata, subject: e.target.value })}
                />
              </div>
              <div className="field-group">
                <label>Keywords (comma-separated)</label>
                <input
                  className="input"
                  value={metadata.keywords}
                  onChange={(e) => onChangeMetadata({ ...metadata, keywords: e.target.value })}
                />
              </div>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
