import { useState } from 'react';
import { FilePlus2, X } from 'lucide-react';
import type { DocTemplateType, PageSizeKey } from '../types/pdf';
import { PAGE_SIZES } from '../utils/helpers';

interface NewDocModalProps {
  onCreate: (template: DocTemplateType, size: PageSizeKey, orientation: 'portrait' | 'landscape') => void;
  onClose: () => void;
}

const TEMPLATES: { id: DocTemplateType; name: string; desc: string }[] = [
  { id: 'blank', name: 'Blank Page', desc: 'Clean canvas' },
  { id: 'lined', name: 'Lined Paper', desc: 'Notebook rule' },
  { id: 'grid', name: 'Graph Grid', desc: 'Technical pad' },
  { id: 'dots', name: 'Dot Grid', desc: 'Bullet layout' },
  { id: 'invoice', name: 'Invoice', desc: 'Billing layout' },
  { id: 'resume', name: 'Resume / CV', desc: 'Modern profile' },
  { id: 'letter', name: 'Formal Letter', desc: 'Executive memo' },
  { id: 'notes', name: 'Meeting Notes', desc: 'Agenda & tasks' },
];

export function NewDocModal({ onCreate, onClose }: NewDocModalProps) {
  const [template, setTemplate] = useState<DocTemplateType>('blank');
  const [size, setSize] = useState<PageSizeKey>('a4');
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card wide" id="new-doc-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>
            <FilePlus2 size={18} color="var(--accent)" />
            PDF Writer — Create New Document
          </h2>
          <button className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <span className="prop-label">Choose Paper or Document Template</span>
          <div className="template-grid">
            {TEMPLATES.map((t) => (
              <button
                key={t.id}
                id={`tpl-${t.id}`}
                className={`template-card ${template === t.id ? 'active' : ''}`}
                onClick={() => setTemplate(t.id)}
              >
                <div
                  className="template-preview"
                  style={{
                    backgroundImage:
                      t.id === 'lined'
                        ? 'repeating-linear-gradient(transparent, transparent 8px, #dbe4ef 9px)'
                        : t.id === 'grid'
                        ? 'linear-gradient(#e5e7eb 1px, transparent 1px), linear-gradient(90deg, #e5e7eb 1px, transparent 1px)'
                        : t.id === 'dots'
                        ? 'radial-gradient(#bdb9ae 1px, transparent 1px)'
                        : undefined,
                    backgroundSize: t.id === 'grid' || t.id === 'dots' ? '9px 9px' : undefined,
                  }}
                >
                  {t.id === 'invoice' && (
                    <>
                      <div style={{ height: 5, background: '#c94a29' }} />
                      <div style={{ margin: '8px 6px 4px', height: 5, width: '48%', background: '#1a1917' }} />
                      <div style={{ margin: '4px 6px', height: 14, background: '#f3f2ef' }} />
                      <div style={{ margin: '4px 6px', height: 2, background: '#d7d4cb' }} />
                      <div style={{ margin: '4px 6px', height: 2, background: '#d7d4cb' }} />
                      <div style={{ position: 'absolute', bottom: 8, right: 6, width: '45%', height: 7, background: '#c94a29' }} />
                    </>
                  )}
                  {t.id === 'resume' && (
                    <>
                      <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 4, background: '#c94a29' }} />
                      <div style={{ margin: '10px 8px 4px 10px', height: 4, width: '65%', background: '#1a1917' }} />
                      <div style={{ margin: '6px 8px 3px 10px', height: 2, width: '38%', background: '#c94a29' }} />
                      <div style={{ margin: '4px 8px 3px 10px', height: 2, background: '#d7d4cb' }} />
                      <div style={{ margin: '4px 8px 3px 10px', height: 2, background: '#d7d4cb' }} />
                      <div style={{ margin: '10px 8px 3px 10px', height: 2, width: '38%', background: '#c94a29' }} />
                      <div style={{ margin: '4px 8px 3px 10px', height: 2, background: '#d7d4cb' }} />
                    </>
                  )}
                  {t.id === 'letter' && (
                    <>
                      <div style={{ margin: '10px 8px 3px', height: 3, width: '45%', background: '#1a1917' }} />
                      <div style={{ margin: '3px 8px 8px', height: 2, background: '#c94a29' }} />
                      <div style={{ margin: '4px 8px', height: 2, background: '#d7d4cb' }} />
                      <div style={{ margin: '4px 8px', height: 2, background: '#d7d4cb' }} />
                      <div style={{ margin: '4px 8px', height: 2, width: '75%', background: '#d7d4cb' }} />
                    </>
                  )}
                  {t.id === 'notes' && (
                    <>
                      <div style={{ height: 14, background: '#f7f6f3', borderBottom: '2px solid #c94a29' }} />
                      <div style={{ margin: '8px 6px', height: 2, background: '#d7d4cb' }} />
                      <div style={{ margin: '6px 6px', height: 2, background: '#d7d4cb' }} />
                      <div style={{ margin: '6px 6px', height: 2, background: '#d7d4cb' }} />
                      <div style={{ margin: '6px 6px', height: 2, background: '#d7d4cb' }} />
                    </>
                  )}
                </div>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 12.5 }}>{t.name}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t.desc}</div>
                </div>
              </button>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12 }}>
            <div className="field-group">
              <label>Page Size</label>
              <select className="select" value={size} onChange={(e) => setSize(e.target.value as PageSizeKey)}>
                {Object.entries(PAGE_SIZES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field-group">
              <label>Orientation</label>
              <div className="segmented">
                <button className={orientation === 'portrait' ? 'active' : ''} onClick={() => setOrientation('portrait')}>
                  Portrait
                </button>
                <button className={orientation === 'landscape' ? 'active' : ''} onClick={() => setOrientation('landscape')}>
                  Landscape
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            id="btn-confirm-new-doc"
            className="btn btn-primary"
            onClick={() => onCreate(template, size, orientation)}
          >
            Create Document
          </button>
        </div>
      </div>
    </div>
  );
}
