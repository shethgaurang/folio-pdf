import { useMemo, useRef, useState } from 'react';
import {
  FileText,
  FolderPlus,
  History,
  RotateCcw,
  Search,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AuditEntry, FolderRecord, StoredDocRecord } from '../utils/localDb';
import { formatBytes } from '../utils/localDb';

interface DocumentManagerViewProps {
  docs: StoredDocRecord[];
  folders: FolderRecord[];
  auditLog: AuditEntry[];
  onUploadToLibrary: (files: FileList) => void;
  onOpenDoc: (doc: StoredDocRecord) => void;
  onToggleStar: (id: string) => void;
  onRenameDoc: (id: string, name: string) => void;
  onMoveFolder: (id: string, folderId: string | null) => void;
  onSoftDelete: (id: string) => void;
  onRestoreDoc: (id: string) => void;
  onPermanentDelete: (id: string) => void;
  onCreateFolder: (name: string) => void;
}

export function DocumentManagerView({
  docs,
  folders,
  auditLog,
  onUploadToLibrary,
  onOpenDoc,
  onToggleStar,
  onRenameDoc,
  onMoveFolder,
  onSoftDelete,
  onRestoreDoc,
  onPermanentDelete,
  onCreateFolder,
}: DocumentManagerViewProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [filter, setFilter] = useState<'all' | 'starred' | 'trash' | 'audit' | string>('all');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'date' | 'name' | 'size'>('date');
  const [newFolderName, setNewFolderName] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return docs
      .filter((d) => {
        if (filter === 'trash') return Boolean(d.deletedAt);
        if (d.deletedAt) return false;
        if (filter === 'starred') return d.starred;
        if (filter !== 'all' && filter !== 'audit') return d.folderId === filter;
        return true;
      })
      .filter((d) => !q || d.name.toLowerCase().includes(q) || d.category.toLowerCase().includes(q))
      .sort((a, b) => {
        if (sortBy === 'name') return a.name.localeCompare(b.name);
        if (sortBy === 'size') return b.sizeBytes - a.sizeBytes;
        return b.updatedAt - a.updatedAt;
      });
  }, [docs, filter, search, sortBy]);

  return (
    <div className="module-page">
      <div className="module-header">
        <div>
          <h1>
            <FileText size={22} color="var(--accent)" />
            Local Document Manager
          </h1>
          <p>Stored strictly in your browser’s <strong>IndexedDB</strong> — nothing is ever uploaded to any cloud server.</p>
        </div>
        <button className="btn btn-primary" onClick={() => inputRef.current?.click()}>
          <Upload size={14} /> Add PDF to Local Library
        </button>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <button className={`btn btn-sm ${filter === 'all' ? 'btn-primary' : ''}`} onClick={() => setFilter('all')}>
          All ({docs.filter((d) => !d.deletedAt).length})
        </button>
        <button className={`btn btn-sm ${filter === 'starred' ? 'btn-primary' : ''}`} onClick={() => setFilter('starred')}>
          <Star size={12} /> Favourites ({docs.filter((d) => !d.deletedAt && d.starred).length})
        </button>
        {folders.map((f) => (
          <button key={f.id} className={`btn btn-sm ${filter === f.id ? 'btn-primary' : ''}`} onClick={() => setFilter(f.id)}>
            {f.name}
          </button>
        ))}
        <button className={`btn btn-sm ${filter === 'trash' ? 'btn-primary' : ''}`} onClick={() => setFilter('trash')}>
          <Trash2 size={12} /> Trash ({docs.filter((d) => Boolean(d.deletedAt)).length})
        </button>
        <button className={`btn btn-sm ${filter === 'audit' ? 'btn-primary' : ''}`} onClick={() => setFilter('audit')}>
          <History size={12} /> Audit History ({auditLog.length})
        </button>
      </div>

      {filter !== 'audit' ? (
        <>
          <div className="prop-row" style={{ flexWrap: 'wrap', gap: 10 }}>
            <div className="search-bar-wrap" style={{ flex: 1, minWidth: 220 }}>
              <Search size={15} color="var(--text-muted)" />
              <input placeholder="Search local documents…" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <select className="select" style={{ width: 160 }} value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)}>
              <option value="date">Sort: Recent</option>
              <option value="name">Sort: Name</option>
              <option value="size">Sort: Size</option>
            </select>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                className="input"
                style={{ width: 145, height: 32 }}
                placeholder="New folder name…"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
              />
              <button
                className="btn btn-sm"
                onClick={() => {
                  if (newFolderName.trim()) {
                    onCreateFolder(newFolderName.trim());
                    setNewFolderName('');
                  }
                }}
              >
                <FolderPlus size={13} /> Add
              </button>
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="empty-card">
              <FileText size={24} color="var(--text-muted)" />
              <div style={{ fontWeight: 600 }}>No documents here yet</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                Click <strong>Add PDF to Local Library</strong> or save an open document from the PDF Editor.
              </div>
            </div>
          ) : (
            <div className="doc-table-wrap">
              {filtered.map((doc) => (
                <div key={doc.id} className="doc-row">
                  <button className="icon-btn icon-btn-sm" onClick={() => onToggleStar(doc.id)}>
                    <Star
                      size={14}
                      fill={doc.starred ? '#f59e0b' : 'none'}
                      color={doc.starred ? '#f59e0b' : 'var(--text-muted)'}
                    />
                  </button>
                  <div style={{ minWidth: 0, flex: 1, cursor: 'pointer' }} onClick={() => onOpenDoc(doc)}>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{doc.name}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                      {doc.pageCount}p · {formatBytes(doc.sizeBytes)} · {doc.category} · {new Date(doc.updatedAt).toLocaleDateString()}
                    </div>
                  </div>
                  {!doc.deletedAt ? (
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <select
                        className="select"
                        style={{ width: 120, height: 28, fontSize: 11.5 }}
                        value={doc.folderId || ''}
                        onChange={(e) => onMoveFolder(doc.id, e.target.value || null)}
                      >
                        <option value="">No folder</option>
                        {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                      </select>
                      <button
                        className="btn btn-sm"
                        onClick={() => {
                          const next = prompt('Rename document:', doc.name);
                          if (next?.trim()) onRenameDoc(doc.id, next.trim());
                        }}
                      >
                        Rename
                      </button>
                      <button className="btn btn-sm btn-primary" onClick={() => onOpenDoc(doc)}>Open</button>
                      <button className="icon-btn icon-btn-sm" style={{ color: 'var(--danger)' }} onClick={() => onSoftDelete(doc.id)} title="Move to trash">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button className="btn btn-sm" onClick={() => onRestoreDoc(doc.id)}>
                        <RotateCcw size={13} /> Restore
                      </button>
                      <button className="btn btn-sm btn-danger" onClick={() => onPermanentDelete(doc.id)}>
                        Delete Forever
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="panel-card">
          <span className="prop-label">Local Audit / Processing History</span>
          <div className="info-note" style={{ fontSize: 12 }}>
            <strong>Private to your device &amp; browser:</strong> History is saved only inside this browser’s local IndexedDB. If multiple users open the same link, each user sees only their own files and history.
          </div>
          {auditLog.length === 0 ? (
            <div style={{ color: 'var(--text-muted)', fontSize: 12.5 }}>No operations recorded yet.</div>
          ) : (
            <div className="doc-table-wrap">
              {auditLog.map((e) => (
                <div key={e.id} className="doc-row" style={{ padding: '8px 12px' }}>
                  <span className="badge badge-accent">{e.action}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <strong style={{ fontSize: 12.5 }}>{e.docName}</strong>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{e.detail}</div>
                  </div>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                    {new Date(e.timestamp).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <input ref={inputRef} type="file" accept="application/pdf" multiple style={{ display: 'none' }}
        onChange={(e) => { if (e.target.files?.length) onUploadToLibrary(e.target.files); e.target.value = ''; }} />
    </div>
  );
}
