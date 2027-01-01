import { useEffect, useRef, useState } from 'react';
import { Eraser, PenTool, Trash2, Upload, X } from 'lucide-react';
import type { SavedSignature } from '../types/pdf';
import {
  formatDateShort,
  processImageToPng,
  readFileDataUrl,
  renderTypedSignature,
  uid,
} from '../utils/helpers';

interface SignModalProps {
  savedSignatures: SavedSignature[];
  onSaveSignature: (sig: SavedSignature) => void;
  onDeleteSavedSignature: (id: string) => void;
  onApply: (payload: {
    dataUrl: string;
    signerName: string;
    signedAt: string;
    showVerifiedBadge: boolean;
  }) => void;
  onClose: () => void;
}

const SIG_FONTS = [
  { label: 'Caveat', css: "'Caveat', cursive" },
  { label: 'Dancing Script', css: "'Dancing Script', cursive" },
  { label: 'Great Vibes', css: "'Great Vibes', cursive" },
  { label: 'Classic Serif', css: "Georgia, 'Times New Roman', serif" },
];

const PEN_COLORS = [
  { label: 'Obsidian', hex: '#141413' },
  { label: 'Royal Blue', hex: '#1d4ed8' },
  { label: 'Crimson', hex: '#b91c1c' },
];

export function SignModal({
  savedSignatures,
  onSaveSignature,
  onDeleteSavedSignature,
  onApply,
  onClose,
}: SignModalProps) {
  const [mode, setMode] = useState<'draw' | 'type' | 'upload' | 'saved'>('draw');
  const [penColor, setPenColor] = useState('#141413');
  const [penWidth, setPenWidth] = useState(3);
  const [signerName, setSignerName] = useState('');
  const [typedText, setTypedText] = useState('A. Sharma');
  const [selectedFont, setSelectedFont] = useState(SIG_FONTS[0].css);
  const [showVerifiedBadge, setShowVerifiedBadge] = useState(false);
  const [saveForReuse, setSaveForReuse] = useState(true);
  const [hasDrawn, setHasDrawn] = useState(false);
  const [uploadPreview, setUploadPreview] = useState<string | null>(null);
  const [removeBg, setRemoveBg] = useState(true);
  const [rawUploadUrl, setRawUploadUrl] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || mode !== 'draw') return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(480, Math.round(rect.width * dpr));
    canvas.height = Math.max(180, Math.round(rect.height * dpr));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.scale(dpr, dpr);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
    }
  }, [mode]);

  useEffect(() => {
    if (!rawUploadUrl) return;
    processImageToPng(rawUploadUrl, { removeWhiteBg: removeBg, threshold: 215, maxWidth: 900 })
      .then((res) => setUploadPreview(res.dataUrl))
      .catch(() => setUploadPreview(rawUploadUrl));
  }, [rawUploadUrl, removeBg]);

  const getPadPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handlePadDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    lastPtRef.current = getPadPoint(e);
    setHasDrawn(true);
  };

  const handlePadMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !lastPtRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!ctx) return;
    const pt = getPadPoint(e);
    ctx.strokeStyle = penColor;
    ctx.lineWidth = penWidth;
    ctx.beginPath();
    ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y);
    ctx.quadraticCurveTo(
      lastPtRef.current.x,
      lastPtRef.current.y,
      (lastPtRef.current.x + pt.x) / 2,
      (lastPtRef.current.y + pt.y) / 2
    );
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    lastPtRef.current = pt;
  };

  const handlePadUp = () => {
    drawingRef.current = false;
    lastPtRef.current = null;
  };

  const clearPad = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    setHasDrawn(false);
  };

  const handleUploadFile = async (file: File) => {
    const raw = await readFileDataUrl(file);
    setRawUploadUrl(raw);
  };

  const handleConfirm = async () => {
    let dataUrl = '';
    if (mode === 'draw') {
      if (!canvasRef.current || !hasDrawn) return;
      dataUrl = canvasRef.current.toDataURL('image/png');
    } else if (mode === 'type') {
      if (!typedText.trim()) return;
      dataUrl = await renderTypedSignature(typedText.trim(), selectedFont, penColor);
    } else if (mode === 'upload') {
      if (!uploadPreview) return;
      dataUrl = uploadPreview;
    } else {
      return;
    }

    if (saveForReuse) {
      onSaveSignature({
        id: uid('sig'),
        name: signerName.trim() || typedText.trim() || 'Signature',
        dataUrl,
        createdAt: formatDateShort(),
      });
    }

    onApply({
      dataUrl,
      signerName: signerName.trim() || typedText.trim() || 'Authorized Signer',
      signedAt: formatDateShort(),
      showVerifiedBadge,
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" id="sign-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>
            <PenTool size={18} color="var(--accent)" />
            Sign Document
          </h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div className="segmented">
            <button id="sig-tab-draw" className={mode === 'draw' ? 'active' : ''} onClick={() => setMode('draw')}>
              Draw
            </button>
            <button id="sig-tab-type" className={mode === 'type' ? 'active' : ''} onClick={() => setMode('type')}>
              Type
            </button>
            <button id="sig-tab-upload" className={mode === 'upload' ? 'active' : ''} onClick={() => setMode('upload')}>
              Upload
            </button>
            <button id="sig-tab-saved" className={mode === 'saved' ? 'active' : ''} onClick={() => setMode('saved')}>
              Saved ({savedSignatures.length})
            </button>
          </div>

          {mode !== 'upload' && mode !== 'saved' && (
            <div className="prop-row">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Ink:</span>
                {PEN_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    className={`swatch ${penColor === c.hex ? 'active' : ''}`}
                    style={{ background: c.hex }}
                    onClick={() => setPenColor(c.hex)}
                    title={c.label}
                  />
                ))}
              </div>
              {mode === 'draw' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Weight:</span>
                  <input
                    type="range"
                    min={1.5}
                    max={6}
                    step={0.5}
                    value={penWidth}
                    onChange={(e) => setPenWidth(Number(e.target.value))}
                    style={{ width: 78 }}
                  />
                  <button className="btn btn-sm" onClick={clearPad}>
                    <Eraser size={13} /> Clear
                  </button>
                </div>
              )}
            </div>
          )}

          {mode === 'draw' && (
            <div className="sig-pad-wrap">
              <canvas
                ref={canvasRef}
                id="sig-draw-canvas"
                className="sig-pad-canvas"
                onPointerDown={handlePadDown}
                onPointerMove={handlePadMove}
                onPointerUp={handlePadUp}
                onPointerLeave={handlePadUp}
              />
              <div className="sig-baseline" />
              {!hasDrawn && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    pointerEvents: 'none',
                    color: '#9ca3af',
                    fontSize: 13,
                  }}
                >
                  Draw your signature here
                </div>
              )}
            </div>
          )}

          {mode === 'type' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <input
                id="sig-type-input"
                className="input"
                placeholder="Type your full name or initials..."
                value={typedText}
                onChange={(e) => setTypedText(e.target.value)}
                style={{ fontSize: 15, padding: '9px 12px' }}
              />
              <div className="sig-font-grid">
                {SIG_FONTS.map((f) => (
                  <button
                    key={f.label}
                    className={`sig-font-card ${selectedFont === f.css ? 'active' : ''}`}
                    style={{ fontFamily: f.css, color: penColor }}
                    onClick={() => setSelectedFont(f.css)}
                  >
                    {typedText || 'Your Name'}
                  </button>
                ))}
              </div>
            </div>
          )}

          {mode === 'upload' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div
                className="dropzone-card"
                style={{ padding: 24 }}
                onClick={() => uploadInputRef.current?.click()}
              >
                {uploadPreview ? (
                  <img
                    src={uploadPreview}
                    alt="Uploaded signature"
                    style={{ maxHeight: 110, maxWidth: '100%', objectFit: 'contain' }}
                  />
                ) : (
                  <>
                    <Upload size={22} color="var(--accent)" />
                    <div style={{ fontWeight: 600 }}>Click to upload signature image</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>PNG, JPG or photo of paper signature</div>
                  </>
                )}
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12.5 }}>
                <input
                  type="checkbox"
                  checked={removeBg}
                  onChange={(e) => setRemoveBg(e.target.checked)}
                />
                Automatically remove white paper background
              </label>
              <input
                ref={uploadInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleUploadFile(file);
                }}
              />
            </div>
          )}

          {mode === 'saved' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {savedSignatures.length === 0 ? (
                <div style={{ color: 'var(--text-muted)', textAlign: 'center', padding: 28 }}>
                  No saved signatures yet. Draw, type, or upload one to save it locally.
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  {savedSignatures.map((sig) => (
                    <div
                      key={sig.id}
                      style={{
                        border: '1px solid var(--border-default)',
                        borderRadius: 'var(--radius-md)',
                        padding: 10,
                        background: '#fff',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                        position: 'relative',
                      }}
                    >
                      <img
                        src={sig.dataUrl}
                        alt={sig.name}
                        style={{ height: 64, width: '100%', objectFit: 'contain' }}
                      />
                      <div className="prop-row">
                        <span style={{ fontSize: 11.5, color: '#57534e' }}>{sig.name}</span>
                        <div style={{ display: 'flex', gap: 4 }}>
                          <button
                            className="icon-btn icon-btn-sm"
                            style={{ color: 'var(--danger)' }}
                            onClick={() => onDeleteSavedSignature(sig.id)}
                          >
                            <Trash2 size={12} />
                          </button>
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={() =>
                              onApply({
                                dataUrl: sig.dataUrl,
                                signerName: sig.name,
                                signedAt: formatDateShort(),
                                showVerifiedBadge,
                              })
                            }
                          >
                            Place
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {mode !== 'saved' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 4 }}>
              <div className="field-group">
                <label>Signer Name (optional, for verification stamp)</label>
                <input
                  className="input"
                  placeholder="e.g. Gaurang Sheth"
                  value={signerName}
                  onChange={(e) => setSignerName(e.target.value)}
                />
              </div>
              <div className="prop-row">
                <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={showVerifiedBadge}
                    onChange={(e) => setShowVerifiedBadge(e.target.checked)}
                  />
                  Include signed timestamp border
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={saveForReuse}
                    onChange={(e) => setSaveForReuse(e.target.checked)}
                  />
                  Save for reuse
                </label>
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          {mode !== 'saved' && (
            <button
              id="btn-apply-signature"
              className="btn btn-primary"
              disabled={
                (mode === 'draw' && !hasDrawn) ||
                (mode === 'type' && !typedText.trim()) ||
                (mode === 'upload' && !uploadPreview)
              }
              onClick={handleConfirm}
            >
              Place Signature on Page
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
