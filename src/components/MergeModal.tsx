import { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Download,
  FilePlus,
  Layers,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { PageModel } from '../types/pdf';
import {
  downloadBytes,
  ensurePdfExt,
  parsePageRange,
  readFileBytes,
  uid,
} from '../utils/helpers';
import { buildExportPdfBytes, loadPdfSource } from '../utils/pdfEngine';

interface MergeItem {
  id: string;
  name: string;
  sizeKb: number;
  pageCount: number;
  bytes: Uint8Array;
  range: string;
}

interface MergeModalProps {
  onOpenInEditor: (
    title: string,
    sources: Map<string, Uint8Array>,
    pages: PageModel[]
  ) => void;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
  onClose: () => void;
}

export function MergeModal({
  onOpenInEditor,
  onSuccess,
  onError,
  onClose,
}: MergeModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<MergeItem[]>([]);
  const [outputName, setOutputName] = useState('merged-document.pdf');
  const [busy, setBusy] = useState(false);

  const addFiles = async (files: FileList | File[]) => {
    const added: MergeItem[] = [];
    for (const file of Array.from(files)) {
      if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) continue;
      try {
        const bytes = await readFileBytes(file);
        const tempId = uid('mcheck');
        const loaded = await loadPdfSource(tempId, bytes, file.name);
        added.push({
          id: uid('merge'),
          name: file.name,
          sizeKb: Math.max(1, Math.round(bytes.byteLength / 1024)),
          pageCount: loaded.pages.length,
          bytes,
          range: `1-${loaded.pages.length}`,
        });
      } catch {
        onError(`Could not read "${file.name}".`);
      }
    }
    if (added.length > 0) setItems((prev) => [...prev, ...added]);
  };

  const move = (idx: number, delta: number) => {
    const target = idx + delta;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    const [it] = next.splice(idx, 1);
    next.splice(target, 0, it);
    setItems(next);
  };

  const totalSelectedPages = items.reduce(
    (sum, it) => sum + parsePageRange(it.range, it.pageCount).length,
    0
  );

  const assembleSources = async () => {
    const srcMap = new Map<string, Uint8Array>();
    const mergedPages: PageModel[] = [];
    for (const item of items) {
      const srcId = uid('src');
      srcMap.set(srcId, item.bytes);
      const loaded = await loadPdfSource(srcId, item.bytes, item.name);
      const picked = parsePageRange(item.range, loaded.pages.length);
      picked.forEach((pIdx) => mergedPages.push(loaded.pages[pIdx]));
    }
    return { srcMap, mergedPages };
  };

  const handleDownloadMerged = async () => {
    if (items.length === 0 || totalSelectedPages === 0) return;
    setBusy(true);
    try {
      const { srcMap, mergedPages } = await assembleSources();
      const bytes = await buildExportPdfBytes(mergedPages, srcMap, {}, {
        filename: ensurePdfExt(outputName),
        flattenForms: false,
        includeOcrLayer: false,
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
        metadata: { title: outputName, author: '', subject: '', keywords: '' },
      });
      downloadBytes(bytes, ensurePdfExt(outputName));
      onSuccess(`Merged ${items.length} files (${mergedPages.length} pages) locally.`);
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Merge failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenMerged = async () => {
    if (items.length === 0 || totalSelectedPages === 0) return;
    setBusy(true);
    try {
      const { srcMap, mergedPages } = await assembleSources();
      onOpenInEditor(ensurePdfExt(outputName), srcMap, mergedPages);
      onSuccess(`Opened merged document (${mergedPages.length} pages) in editor.`);
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not open merged PDF.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card wide" id="merge-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>
            <Layers size={18} color="var(--accent)" />
            Merge PDFs
          </h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div
            className="dropzone-card"
            style={{ padding: 20 }}
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (e.dataTransfer.files.length > 0) addFiles(e.dataTransfer.files);
            }}
          >
            <Upload size={20} color="var(--accent)" />
            <div style={{ fontWeight: 600 }}>Add PDF files to combine</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Processed strictly in local browser memory — nothing is uploaded or stored
            </div>
          </div>

          {items.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="prop-row">
                <span className="prop-label">
                  Combine Order ({items.length} file{items.length === 1 ? '' : 's'} · {totalSelectedPages} pages)
                </span>
                <button className="btn btn-sm" onClick={() => inputRef.current?.click()}>
                  <FilePlus size={13} /> Add More
                </button>
              </div>
              {items.map((it, idx) => (
                <div
                  key={it.id}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '28px 1fr 120px auto',
                    alignItems: 'center',
                    gap: 10,
                    padding: '9px 12px',
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-md)',
                  }}
                >
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>
                    {idx + 1}.
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {it.name}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                      {it.pageCount} pages · {it.sizeKb} KB
                    </div>
                  </div>
                  <div className="field-group" style={{ gap: 2 }}>
                    <input
                      className="input"
                      style={{ height: 28, fontSize: 11.5, fontFamily: 'var(--font-mono)', padding: '0 8px' }}
                      value={it.range}
                      title="Page range to include (e.g. 1-3, 5)"
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((x) => (x.id === it.id ? { ...x, range: e.target.value } : x))
                        )
                      }
                    />
                  </div>
                  <div style={{ display: 'flex', gap: 2 }}>
                    <button
                      className="icon-btn icon-btn-sm"
                      disabled={idx === 0}
                      onClick={() => move(idx, -1)}
                      title="Move up"
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      className="icon-btn icon-btn-sm"
                      disabled={idx === items.length - 1}
                      onClick={() => move(idx, 1)}
                      title="Move down"
                    >
                      <ArrowDown size={13} />
                    </button>
                    <button
                      className="icon-btn icon-btn-sm"
                      style={{ color: 'var(--danger)' }}
                      onClick={() => setItems((prev) => prev.filter((x) => x.id !== it.id))}
                      title="Remove"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="field-group">
            <label>Output Filename</label>
            <input
              className="input"
              value={outputName}
              onChange={(e) => setOutputName(e.target.value)}
            />
          </div>
        </div>

        <div className="modal-footer">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className="btn"
              disabled={busy || items.length === 0 || totalSelectedPages === 0}
              onClick={handleOpenMerged}
            >
              Open in Editor
            </button>
            <button
              id="btn-confirm-merge"
              className="btn btn-primary"
              disabled={busy || items.length === 0 || totalSelectedPages === 0}
              onClick={handleDownloadMerged}
            >
              <Download size={14} />
              {busy ? 'Merging...' : `Merge & Download (${totalSelectedPages}p)`}
            </button>
          </div>
        </div>

        <input
          ref={inputRef}
          type="file"
          accept="application/pdf"
          multiple
          style={{ display: 'none' }}
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              addFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />
      </div>
    </div>
  );
}
