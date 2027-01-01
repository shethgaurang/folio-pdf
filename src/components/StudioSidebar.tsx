import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  FilePenLine,
  FileText,
  FolderOpen,
  GitCompare,
  Home,
  LayoutGrid,
  Minimize2,
  PenTool,
  ScanText,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';

export type StudioSection =
  | 'dashboard'
  | 'editor'
  | 'converter'
  | 'organizer'
  | 'compressor'
  | 'ocr'
  | 'security'
  | 'signature'
  | 'compare'
  | 'ai'
  | 'documents'
  | 'settings';

export const STUDIO_NAV_ITEMS: {
  id: StudioSection;
  label: string;
  group: string;
  icon: typeof Home;
}[] = [
  { id: 'dashboard', label: 'Dashboard', group: 'Workspace', icon: Home },
  { id: 'editor', label: 'PDF Editor', group: 'Workspace', icon: FilePenLine },
  { id: 'documents', label: 'Documents', group: 'Workspace', icon: FolderOpen },
  { id: 'converter', label: 'PDF Converter', group: 'Tools', icon: ArrowLeftRight },
  { id: 'organizer', label: 'PDF Organizer', group: 'Tools', icon: LayoutGrid },
  { id: 'compressor', label: 'Compressor', group: 'Tools', icon: Minimize2 },
  { id: 'ocr', label: 'OCR & Scanner', group: 'Tools', icon: ScanText },
  { id: 'signature', label: 'Signatures', group: 'Security & AI', icon: PenTool },
  { id: 'security', label: 'PDF Security', group: 'Security & AI', icon: Shield },
  { id: 'compare', label: 'PDF Compare', group: 'Security & AI', icon: GitCompare },
  { id: 'ai', label: 'AI Assistant', group: 'Security & AI', icon: Sparkles },
  { id: 'settings', label: 'Settings', group: 'System', icon: Settings },
];

interface StudioSidebarProps {
  active: StudioSection;
  onSelect: (section: StudioSection) => void;
  hasActiveDoc: boolean;
  localDocCount: number;
  mobileOpen: boolean;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
}

export function StudioSidebar({
  active,
  onSelect,
  hasActiveDoc,
  localDocCount,
  mobileOpen,
  collapsed,
  onToggleCollapse,
  onCloseMobile,
}: StudioSidebarProps) {
  const groups = ['Workspace', 'Tools', 'Security & AI', 'System'];

  return (
    <>
      {mobileOpen && <div className="sidebar-backdrop" onClick={onCloseMobile} />}
      <aside
        className={`studio-sidebar ${collapsed ? 'compact' : ''} ${mobileOpen ? 'open' : ''}`}
        aria-label="Main navigation"
      >
        <div className="sidebar-brand" title="Ultimate PDF Studio — Local-Only">
          <div className="brand-mark" style={{ boxShadow: '0 2px 6px rgba(37, 99, 235, 0.25)' }} aria-hidden="true">
            <FileText size={16} />
          </div>
          <div className="sidebar-brand-text" style={{ minWidth: 0, flex: 1 }}>
            <div className="sidebar-brand-title">Ultimate PDF</div>
            <div className="sidebar-brand-sub">Studio · Local Only</div>
          </div>
          <button
            id="btn-toggle-sidebar"
            className="icon-btn icon-btn-sm desktop-only"
            onClick={onToggleCollapse}
            title={collapsed ? 'Expand sidebar (show tool names)' : 'Collapse sidebar (icon rail)'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
          </button>
          <button
            className="icon-btn icon-btn-sm mobile-only"
            onClick={onCloseMobile}
            aria-label="Close navigation"
          >
            <X size={16} />
          </button>
        </div>

        <nav className="sidebar-nav">
          {groups.map((grp) => (
            <div key={grp} className="sidebar-group">
              <div className="sidebar-group-label">{grp}</div>
              {STUDIO_NAV_ITEMS.filter((i) => i.group === grp).map((item) => {
                const Icon = item.icon;
                const isActive = active === item.id;
                return (
                  <button
                    key={item.id}
                    id={`nav-${item.id}`}
                    className={`sidebar-link ${isActive ? 'active' : ''}`}
                    title={item.label}
                    onClick={() => {
                      onSelect(item.id);
                      onCloseMobile();
                    }}
                  >
                    <Icon size={16} />
                    <span className="sidebar-link-label">{item.label}</span>
                    {item.id === 'editor' && hasActiveDoc && (
                      <span className="sidebar-dot" title="Document open in memory" />
                    )}
                    {item.id === 'documents' && localDocCount > 0 && (
                      <span className="sidebar-count">{localDocCount}</span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-privacy-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 11.5, color: 'var(--success)' }}>
              <ShieldCheck size={14} />
              Private to This Browser
            </div>
            <div style={{ fontSize: 10.5, color: 'var(--text-muted)', lineHeight: 1.4 }}>
              Other users on this link cannot see your files or history. Zero cloud storage.
            </div>
          </div>
          <button
            className="btn btn-sm"
            style={{ width: '100%', justifyContent: 'center', fontSize: 11.5 }}
            onClick={onToggleCollapse}
          >
            <ChevronLeft size={13} /> Collapse Menu
          </button>
        </div>
      </aside>
    </>
  );
}
