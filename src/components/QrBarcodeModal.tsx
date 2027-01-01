import { useEffect, useState } from 'react';
import { QrCode, X } from 'lucide-react';
import { generateBarcodePng, generateQrPng } from '../utils/advancedPdfUtils';

interface QrBarcodeModalProps {
  onPlace: (dataUrl: string, kind: 'qr' | 'barcode') => void;
  onClose: () => void;
}

export function QrBarcodeModal({ onPlace, onClose }: QrBarcodeModalProps) {
  const [kind, setKind] = useState<'qr' | 'barcode'>('qr');
  const [value, setValue] = useState('https://shethgaurang.github.io/folio-pdf/');
  const [color, setColor] = useState('#1a1917');
  const [preview, setPreview] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    setErr('');
    if (!value.trim()) {
      setPreview('');
      return;
    }
    if (kind === 'qr') {
      generateQrPng(value.trim(), color)
        .then(setPreview)
        .catch(() => setErr('Could not encode QR code.'));
    } else {
      try {
        setPreview(generateBarcodePng(value.trim(), color));
      } catch {
        setErr('Invalid barcode characters for CODE128.');
        setPreview('');
      }
    }
  }, [kind, value, color]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" id="qr-barcode-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>
            <QrCode size={18} color="var(--accent)" />
            Insert QR Code or Barcode
          </h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div className="segmented">
            <button className={kind === 'qr' ? 'active' : ''} onClick={() => setKind('qr')}>
              QR Code
            </button>
            <button
              className={kind === 'barcode' ? 'active' : ''}
              onClick={() => {
                setKind('barcode');
                if (value.startsWith('http')) setValue('INV-2027-0142');
              }}
            >
              Barcode (CODE128)
            </button>
          </div>

          <div className="field-group">
            <label>{kind === 'qr' ? 'URL, Text, or UPI Payment String' : 'Barcode Value (Invoice / SKU / ID)'}</label>
            <input
              className="input"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={kind === 'qr' ? 'https://example.com' : 'INV-2027-001'}
            />
          </div>

          <div className="prop-row">
            <label style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>Ink Color</label>
            <div className="swatch-row">
              {['#1a1917', '#c94a29', '#1d4ed8', '#15803d'].map((c) => (
                <button
                  key={c}
                  className={`swatch ${color === c ? 'active' : ''}`}
                  style={{ background: c }}
                  onClick={() => setColor(c)}
                />
              ))}
            </div>
          </div>

          <div
            style={{
              background: '#ffffff',
              border: '1px solid var(--border-default)',
              borderRadius: 'var(--radius-md)',
              padding: 18,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              minHeight: 160,
            }}
          >
            {preview ? (
              <img
                src={preview}
                alt={kind === 'qr' ? 'QR code preview' : 'Barcode preview'}
                style={{ maxHeight: 148, maxWidth: '100%', objectFit: 'contain' }}
              />
            ) : (
              <span style={{ color: err ? 'var(--danger)' : 'var(--text-muted)', fontSize: 12.5 }}>
                {err || 'Enter a value to preview'}
              </span>
            )}
          </div>
        </div>

        <div className="modal-footer">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button
            className="btn btn-primary"
            disabled={!preview}
            onClick={() => {
              onPlace(preview, kind);
              onClose();
            }}
          >
            Place on Page
          </button>
        </div>
      </div>
    </div>
  );
}
