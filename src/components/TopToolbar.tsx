import {
  ArrowRight,
  CheckSquare,
  Circle,
  Download,
  Eraser,
  EyeOff,
  FilePlus,
  Highlighter,
  Home,
  ImagePlus,
  Layers,
  LayoutGrid,
  Menu,
  MessageSquarePlus,
  Minus,
  Moon,
  MousePointer2,
  PanelLeft,
  PanelRight,
  PenLine,
  PenTool,
  Printer,
  QrCode,
  Redo2,
  Save,
  ScanText,
  Scissors,
  ShieldCheck,
  Square,
  Stamp,
  Sun,
  TextCursor,
  TextCursorInput,
  Type,
  Undo2,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ToolType } from '../types/pdf';

interface TopToolbarProps {
  docTitle: string;
  onChangeTitle: (title: string) => void;
  activeTool: ToolType;
  onSelectTool: (tool: ToolType) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  zoom: number;
  onZoomChange: (zoom: number) => void;
  showThumbRail: boolean;
  onToggleThumbRail: () => void;
  showInspector: boolean;
  onToggleInspector: () => void;
  darkMode: boolean;
  onToggleTheme: () => void;
  onGoHome: () => void;
  onCloseAndClear: () => void;
  onSaveLocal: () => void;
  onOpenQrBarcode: () => void;
  onOpenMobileMenu: () => void;
  onOpenInsert: () => void;
  onOpenMerge: () => void;
  onOpenOrganize: () => void;
  onOpenSplit: () => void;
  onOpenSign: () => void;
  onOpenOcrTab: () => void;
  onOpenExport: () => void;
  onPrint: () => void;
  onTriggerImageInsert: () => void;
}

const TOOL_BUTTONS: {
  group: string;
  items: { id: ToolType; label: string; title: string; icon: typeof MousePointer2; featured?: boolean }[];
}[] = [
  {
    group: 'cursor',
    items: [
      { id: 'select', label: 'Select', title: 'Select / Move / Resize (V)', icon: MousePointer2 },
      { id: 'editText', label: 'Edit Text', title: 'Click existing PDF text to edit in place (E)', icon: TextCursor, featured: true },
    ],
  },
  {
    group: 'write',
    items: [
      { id: 'text', label: 'Add Text', title: 'Add new text box (T)', icon: Type },
      { id: 'draw', label: 'Draw', title: 'Freehand Ink Pen (D)', icon: PenLine },
      { id: 'highlight', label: 'Highlight', title: 'Highlighter (H)', icon: Highlighter },
    ],
  },
  {
    group: 'shapes',
    items: [
      { id: 'rect', label: 'Box', title: 'Rectangle Shape', icon: Square },
      { id: 'ellipse', label: 'Circle', title: 'Ellipse Shape', icon: Circle },
      { id: 'line', label: 'Line', title: 'Straight Line', icon: Minus },
      { id: 'arrow', label: 'Arrow', title: 'Arrow Connector', icon: ArrowRight },
    ],
  },
  {
    group: 'review',
    items: [
      { id: 'whiteout', label: 'Whiteout', title: 'Cover existing content with white', icon: Eraser },
      { id: 'redact', label: 'Redact', title: 'Blackout sensitive content permanently on export', icon: EyeOff },
      { id: 'stamp', label: 'Stamp', title: 'Apply Stamp (Approved, Draft, Confidential...)', icon: Stamp },
      { id: 'note', label: 'Note', title: 'Add Sticky Note Comment', icon: MessageSquarePlus },
    ],
  },
  {
    group: 'forms',
    items: [
      { id: 'formText', label: 'Field', title: 'Add Fillable PDF Text Field', icon: TextCursorInput },
      { id: 'formCheck', label: 'Check', title: 'Add Fillable PDF Checkbox', icon: CheckSquare },
    ],
  },
];

export function TopToolbar({
  docTitle,
  onChangeTitle,
  activeTool,
  onSelectTool,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  zoom,
  onZoomChange,
  showThumbRail,
  onToggleThumbRail,
  showInspector,
  onToggleInspector,
  darkMode,
  onToggleTheme,
  onGoHome,
  onCloseAndClear,
  onSaveLocal,
  onOpenQrBarcode,
  onOpenMobileMenu,
  onOpenInsert,
  onOpenMerge,
  onOpenOrganize,
  onOpenSplit,
  onOpenSign,
  onOpenOcrTab,
  onOpenExport,
  onPrint,
  onTriggerImageInsert,
}: TopToolbarProps) {
  return (
    <>
      <header className="topbar">
        {/* Left: Mobile Menu, Home, Filename, Local Badge, Undo/Redo */}
        <div className="topbar-group">
          <button
            className="icon-btn mobile-only"
            onClick={onOpenMobileMenu}
            title="Navigation menu"
            aria-label="Open menu"
          >
            <Menu size={16} />
          </button>

          <button
            id="btn-home"
            className="icon-btn"
            onClick={onGoHome}
            title="Dashboard / All Tools"
            aria-label="Dashboard"
          >
            <Home size={15} />
          </button>

          <input
            id="doc-title-input"
            className="doc-title-input"
            value={docTitle}
            onChange={(e) => onChangeTitle(e.target.value)}
            aria-label="Document filename"
            title="Rename document"
          />

          <span className="local-pill compact" title="Stored locally in browser memory & IndexedDB — zero cloud uploads">
            <ShieldCheck size={12} />
            Local
          </span>

          <div className="topbar-divider" />

          <button
            id="btn-undo"
            className="icon-btn"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
          >
            <Undo2 size={15} />
          </button>
          <button
            id="btn-redo"
            className="icon-btn"
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo (Ctrl+Y)"
          >
            <Redo2 size={15} />
          </button>
        </div>

        {/* Center: Clearly Labeled Separate PDF Actions */}
        <div className="topbar-group">
          <button id="btn-insert-page" className="btn btn-sm" onClick={onOpenInsert} title="Insert blank, image, or PDF pages">
            <FilePlus size={14} />
            <span>Insert</span>
          </button>
          <button id="btn-merge" className="btn btn-sm" onClick={onOpenMerge} title="Merge multiple PDFs">
            <Layers size={14} />
            <span>Merge</span>
          </button>
          <button id="btn-organize" className="btn btn-sm" onClick={onOpenOrganize} title="Organize, reorder, rotate, delete pages">
            <LayoutGrid size={14} />
            <span>Organize</span>
          </button>
          <button id="btn-split" className="btn btn-sm" onClick={onOpenSplit} title="Split PDF into multiple files">
            <Scissors size={14} />
            <span>Split</span>
          </button>
          <button id="btn-ocr" className="btn btn-sm" onClick={onOpenOcrTab} title="Run OCR Text Recognition">
            <ScanText size={14} />
            <span>OCR</span>
          </button>
          <button id="btn-sign" className="btn btn-sm" onClick={onOpenSign} title="Sign Document">
            <PenTool size={14} />
            <span>Sign</span>
          </button>
        </div>

        {/* Right: Save Local, Print, Clear Session, Theme, Export */}
        <div className="topbar-group">
          <button id="btn-save-local" className="btn btn-sm" onClick={onSaveLocal} title="Save draft locally in browser IndexedDB (never cloud)">
            <Save size={14} />
            <span>Save</span>
          </button>
          <button id="btn-print" className="icon-btn" onClick={onPrint} title="Print PDF">
            <Printer size={15} />
          </button>
          <button
            id="btn-clear-session"
            className="icon-btn"
            onClick={onCloseAndClear}
            title="Close file & clear from browser memory"
          >
            <XCircle size={15} />
          </button>
          <button
            id="btn-theme"
            className="icon-btn"
            onClick={onToggleTheme}
            title={darkMode ? 'Light theme' : 'Dark theme'}
          >
            {darkMode ? <Sun size={15} /> : <Moon size={15} />}
          </button>
          <button id="btn-export" className="btn btn-primary btn-sm" onClick={onOpenExport}>
            <Download size={14} />
            <span>Export</span>
          </button>
        </div>
      </header>

      {/* Focused Writing & Annotation Tool Strip */}
      <nav className="toolstrip" aria-label="Editing tools">
        <div className="tool-group">
          <button
            id="btn-toggle-rail"
            className={`icon-btn icon-btn-sm ${showThumbRail ? 'active' : ''}`}
            onClick={onToggleThumbRail}
            title="Toggle page thumbnails"
          >
            <PanelLeft size={15} />
          </button>
          <div className="topbar-divider" style={{ height: 18 }} />

          {TOOL_BUTTONS.map((group, gIdx) => (
            <div key={group.group} className="tool-group">
              {gIdx > 0 && <div className="topbar-divider" style={{ height: 18 }} />}
              {group.items.map((tool) => {
                const Icon = tool.icon;
                return (
                  <button
                    key={tool.id}
                    id={`tool-${tool.id}`}
                    className={`tool-btn ${activeTool === tool.id ? 'active' : ''} ${tool.featured ? 'featured' : ''}`}
                    onClick={() => onSelectTool(tool.id)}
                    title={tool.title}
                  >
                    <Icon size={14} />
                    <span className="tool-label">{tool.label}</span>
                  </button>
                );
              })}
            </div>
          ))}

          <div className="topbar-divider" style={{ height: 18 }} />
          <button
            id="tool-image"
            className="tool-btn"
            onClick={onTriggerImageInsert}
            title="Insert Image onto page"
          >
            <ImagePlus size={14} />
            <span className="tool-label">Image</span>
          </button>
          <button
            id="tool-qr"
            className="tool-btn"
            onClick={onOpenQrBarcode}
            title="Generate & insert QR code or Barcode"
          >
            <QrCode size={14} />
            <span className="tool-label">QR</span>
          </button>
        </div>

        {/* Zoom + Inspector Toggle */}
        <div className="tool-group">
          <button
            id="btn-zoom-out"
            className="icon-btn icon-btn-sm"
            onClick={() => onZoomChange(Math.max(0.5, Number((zoom - 0.15).toFixed(2))))}
            title="Zoom out"
          >
            <ZoomOut size={14} />
          </button>
          <button
            id="btn-zoom-reset"
            className="tool-btn"
            style={{ fontFamily: 'var(--font-mono)', minWidth: 48, justifyContent: 'center' }}
            onClick={() => onZoomChange(1)}
            title="Reset zoom to 100%"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            id="btn-zoom-in"
            className="icon-btn icon-btn-sm"
            onClick={() => onZoomChange(Math.min(2.75, Number((zoom + 0.15).toFixed(2))))}
            title="Zoom in"
          >
            <ZoomIn size={14} />
          </button>
          <div className="topbar-divider" style={{ height: 18 }} />
          <button
            id="btn-toggle-inspector"
            className={`icon-btn icon-btn-sm ${showInspector ? 'active' : ''}`}
            onClick={onToggleInspector}
            title="Toggle inspector panel"
          >
            <PanelRight size={15} />
          </button>
        </div>
      </nav>
    </>
  );
}
