import { useState } from 'react';
import {
  FileText,
  Info,
  Receipt,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { OcrPageResult, PageModel } from '../types/pdf';
import { extractAllPagesText } from '../utils/converterEngine';
import {
  analyzeContractLocally,
  answerQuestionLocally,
  extractBusinessFieldsLocally,
  summarizeLocally,
  type ContractAnalysis,
  type InvoiceGstExtraction,
} from '../utils/businessAiEngine';

interface AiAssistantViewProps {
  hasActiveDoc: boolean;
  docTitle: string;
  pages: PageModel[];
  sources: Map<string, Uint8Array>;
  ocrResults: Record<string, OcrPageResult>;
  onError: (msg: string) => void;
}

export function AiAssistantView({
  hasActiveDoc,
  docTitle,
  pages,
  sources,
  ocrResults,
  onError,
}: AiAssistantViewProps) {
  const [busy, setBusy] = useState(false);
  const [extractedPages, setExtractedPages] = useState<{ pageNum: number; text: string }[]>([]);
  const [bizData, setBizData] = useState<InvoiceGstExtraction | null>(null);
  const [summary, setSummary] = useState<string[]>([]);
  const [contract, setContract] = useState<ContractAnalysis | null>(null);
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<{ role: 'user' | 'assistant'; text: string }[]>([]);

  const ensureText = async () => {
    if (!hasActiveDoc) throw new Error('Open a PDF in the Editor (or load Sample PDF) first.');
    if (extractedPages.length > 0) return extractedPages;
    const res = await extractAllPagesText(pages, sources, ocrResults);
    setExtractedPages(res);
    return res;
  };

  const handleAnalyze = async () => {
    setBusy(true);
    try {
      const pList = await ensureText();
      const combined = pList.map((p) => p.text).join('\n');
      if (!combined.trim()) {
        throw new Error('No readable text found. If this is a scanned PDF, run OCR first.');
      }
      setBizData(extractBusinessFieldsLocally(combined));
      setSummary(summarizeLocally(combined, 5));
      setContract(analyzeContractLocally(pList));
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Analysis failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleAsk = async () => {
    const q = question.trim();
    if (!q) return;
    setQuestion('');
    setMessages((prev) => [...prev, { role: 'user', text: q }]);
    try {
      const pList = await ensureText();
      const reply = answerQuestionLocally(q, pList);
      setMessages((prev) => [...prev, { role: 'assistant', text: reply }]);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not search document.');
    }
  };

  return (
    <div className="module-page">
      <div className="module-header">
        <div>
          <h1>
            <Sparkles size={22} color="var(--accent)" />
            Local Document Assistant
          </h1>
          <p>
            Invoice / GSTIN / PO reader, contract key-terms scanner, summary, classifier &amp; Q&amp;A — runs <strong>100% locally</strong> with zero cloud API calls.
          </p>
        </div>
        <span className="local-pill">
          <ShieldCheck size={13} /> On-Device · Zero Data Leaves Browser
        </span>
      </div>

      {!hasActiveDoc && (
        <div className="info-note warning">
          <Info size={15} />
          <span>Open a PDF in the Editor (or click <strong>Try Sample PDF</strong> on Dashboard) to analyze it privately on-device.</span>
        </div>
      )}

      <div className="panel-card">
        <div className="prop-row">
          <div>
            <strong>{hasActiveDoc ? docTitle : 'No document open'}</strong>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              {hasActiveDoc ? `${pages.length} page(s) ready for instant local analysis` : 'Open any PDF to begin'}
            </div>
          </div>
          <button id="btn-run-local-ai" className="btn btn-primary" disabled={!hasActiveDoc || busy} onClick={handleAnalyze}>
            <Sparkles size={14} /> {busy ? 'Analyzing…' : 'Analyze Document Locally'}
          </button>
        </div>
      </div>

      {bizData && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <div className="panel-card">
            <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 7 }}>
              <Receipt size={16} color="var(--accent)" />
              Business / GST / Invoice Reader
            </h3>
            <div className="kv-list">
              <div><span>Document Type</span><strong>{bizData.documentType}</strong></div>
              <div><span>Header / Vendor Hint</span><strong>{bizData.vendorHint}</strong></div>
              <div><span>GSTIN(s)</span><strong>{bizData.gstins.length ? bizData.gstins.join(', ') : 'None found'}</strong></div>
              <div><span>Invoice #</span><strong>{bizData.invoiceNumbers.length ? bizData.invoiceNumbers.join(', ') : 'None found'}</strong></div>
              <div><span>PO #</span><strong>{bizData.poNumbers.length ? bizData.poNumbers.join(', ') : 'None found'}</strong></div>
              <div><span>Dates</span><strong>{bizData.dates.length ? bizData.dates.slice(0, 5).join(', ') : 'None found'}</strong></div>
              <div><span>Amounts</span><strong>{bizData.amounts.length ? bizData.amounts.slice(0, 6).join(', ') : 'None found'}</strong></div>
            </div>
            {bizData.taxLines.length > 0 && (
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', borderTop: '1px solid var(--border-subtle)', paddingTop: 8 }}>
                <strong>Tax / Totals lines:</strong>
                <ul style={{ margin: '4px 0 0', paddingLeft: 16 }}>
                  {bizData.taxLines.slice(0, 4).map((t, i) => <li key={i}>{t}</li>)}
                </ul>
              </div>
            )}
          </div>

          <div className="panel-card">
            <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 7 }}>
              <FileText size={16} color="var(--accent)" />
              Extractive Summary &amp; Contract Clauses
            </h3>
            {summary.length > 0 && (
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, lineHeight: 1.55, color: 'var(--text-secondary)' }}>
                {summary.map((s, i) => <li key={i} style={{ marginBottom: 4 }}>{s}</li>)}
              </ul>
            )}
            {contract && contract.clausesFound.length > 0 && (
              <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span className="prop-label">Key Clauses Detected</span>
                {contract.clausesFound.map((c, i) => (
                  <div key={i} style={{ fontSize: 12, background: 'var(--bg-subtle)', padding: '6px 9px', borderRadius: 6 }}>
                    <strong style={{ color: 'var(--accent)' }}>{c.label}:</strong>{' '}
                    <span style={{ color: 'var(--text-secondary)' }}>{c.snippet}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Local Q&A */}
      <div className="panel-card">
        <span className="prop-label">Ask Questions (100% Local Passage Search)</span>
        <div className="qa-thread">
          {messages.length === 0 ? (
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
              Try: “total project fee”, “payment terms”, “effective date”, “confidentiality”, or “GSTIN”.
            </div>
          ) : (
            messages.map((m, i) => (
              <div key={i} className={`qa-msg ${m.role}`}>
                <pre style={{ margin: 0, fontFamily: 'inherit', whiteSpace: 'pre-wrap' }}>{m.text}</pre>
              </div>
            ))
          )}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            className="input"
            placeholder="Ask a question about this document…"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleAsk();
            }}
          />
          <button className="btn btn-primary" disabled={!hasActiveDoc || !question.trim()} onClick={handleAsk}>
            <Send size={14} /> Ask
          </button>
        </div>
      </div>

      <div className="info-note">
        <ShieldCheck size={15} />
        <span>
          <strong>Strict Privacy Mode:</strong> External cloud AI APIs are disabled so zero document content ever leaves your browser. All classification, GST/Invoice/PO extraction, summarization, and Q&amp;A execute locally in JavaScript.
        </span>
      </div>
    </div>
  );
}
