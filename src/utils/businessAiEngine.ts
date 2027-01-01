export interface InvoiceGstExtraction {
  documentType: string;
  vendorHint: string;
  gstins: string[];
  invoiceNumbers: string[];
  poNumbers: string[];
  dates: string[];
  amounts: string[];
  taxLines: string[];
  emails: string[];
  phones: string[];
}

export interface ContractAnalysis {
  clausesFound: { label: string; snippet: string }[];
  amounts: string[];
  dates: string[];
  wordCount: number;
  pageCount: number;
}

const DOC_TYPE_RULES: { label: string; keywords: string[] }[] = [
  { label: 'GST Tax Invoice', keywords: ['gstin', 'cgst', 'sgst', 'igst', 'tax invoice', 'hsn'] },
  { label: 'Invoice', keywords: ['invoice', 'bill to', 'amount due', 'subtotal', 'total due', 'inv-'] },
  { label: 'Purchase Order', keywords: ['purchase order', 'p.o.', 'po number', 'po #', 'ship to', 'requisition'] },
  { label: 'Contract / Agreement', keywords: ['agreement', 'whereas', 'parties', 'termination', 'confidentiality', 'liability', 'indemnif'] },
  { label: 'Resume / CV', keywords: ['experience', 'education', 'skills', 'summary', 'university', 'curriculum vitae'] },
  { label: 'Formal Letter', keywords: ['dear ', 'sincerely', 'regards', 'to whom it may concern'] },
  { label: 'Meeting Notes', keywords: ['agenda', 'attendees', 'action items', 'minutes'] },
  { label: 'Technical / Report', keywords: ['architecture', 'specification', 'drawing', 'appendix', 'overview', 'methodology'] },
];

export function classifyDocumentLocally(text: string): string {
  const lower = text.toLowerCase();
  let best = 'General Document';
  let bestScore = 0;
  for (const rule of DOC_TYPE_RULES) {
    const score = rule.keywords.reduce((s, kw) => s + (lower.includes(kw) ? 1 : 0), 0);
    if (score > bestScore) {
      bestScore = score;
      best = rule.label;
    }
  }
  return bestScore > 0 ? best : 'General Document';
}

export function extractBusinessFieldsLocally(text: string): InvoiceGstExtraction {
  const unique = (arr: string[]) => Array.from(new Set(arr.map((s) => s.trim()).filter(Boolean)));

  // Indian 15-character GSTIN format: 2 digits + 5 uppercase + 4 digits + 1 letter + 1 alnum + Z + 1 alnum
  const gstins = unique(text.match(/\b\d{2}[A-Z]{5}\d{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}\b/g) || []);
  const invoiceNumbers = unique(
    (text.match(/(?:inv(?:oice)?[\s#:.-]*(?:no\.?|number|#)?)[\s:.-]*([A-Z0-9][A-Z0-9/-]{2,20})/gi) || [])
      .map((m) => m.replace(/^[^A-Z0-9]*/i, '').trim())
  );
  const poNumbers = unique(
    (text.match(/(?:p\.?o\.?|purchase\s+order)[\s#:.-]*(?:no\.?|number|#)?[\s:.-]*([A-Z0-9][A-Z0-9/-]{2,20})/gi) || [])
      .map((m) => m.trim())
  );
  const dates = unique(
    text.match(
      /\b(?:\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}-\d{2}-\d{2}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4})\b/gi
    ) || []
  ).slice(0, 12);

  const amounts = unique(
    text.match(/(?:₹|Rs\.?|INR|\$|USD|EUR|€|£)\s?\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?/gi) || []
  ).slice(0, 14);

  const taxLines = unique(
    text
      .split('\n')
      .filter((l) => /\b(cgst|sgst|igst|gst|vat|tax|subtotal|total due|grand total)\b/i.test(l))
      .map((l) => l.trim().slice(0, 90))
  ).slice(0, 10);

  const emails = unique(text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || []).slice(0, 6);
  const phones = unique(text.match(/(?:\+?\d{1,3}[\s-]?)?(?:\(?\d{3,5}\)?[\s-]?)\d{3,5}[\s-]?\d{4}/g) || []).slice(0, 6);

  const firstLines = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 2 && l.length < 64 && !/^(page \d|sample document|tax invoice|invoice)$/i.test(l));

  return {
    documentType: classifyDocumentLocally(text),
    vendorHint: firstLines[0] || 'Not detected',
    gstins,
    invoiceNumbers: invoiceNumbers.slice(0, 8),
    poNumbers: poNumbers.slice(0, 8),
    dates,
    amounts,
    taxLines,
    emails,
    phones,
  };
}

export function summarizeLocally(text: string, maxSentences = 5): string[] {
  const sentences = text
    .replace(/\n+/g, '. ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 28 && s.length <= 260);
  if (sentences.length <= maxSentences) return sentences;

  const stop = new Set(['the', 'and', 'for', 'that', 'this', 'with', 'are', 'from', 'have', 'will', 'your', 'our', 'all', 'not', 'but', 'was', 'were']);
  const freq = new Map<string, number>();
  for (const s of sentences) {
    for (const w of s.toLowerCase().match(/[a-z]{3,}/g) || []) {
      if (!stop.has(w)) freq.set(w, (freq.get(w) || 0) + 1);
    }
  }
  return sentences
    .map((s, idx) => {
      const words = s.toLowerCase().match(/[a-z]{3,}/g) || [];
      const score = words.reduce((acc, w) => acc + (freq.get(w) || 0), 0) / Math.max(words.length, 4);
      return { s, idx, score: idx === 0 ? score * 1.15 : score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, maxSentences)
    .sort((a, b) => a.idx - b.idx)
    .map((x) => x.s);
}

export function analyzeContractLocally(pages: { pageNum: number; text: string }[]): ContractAnalysis {
  const combined = pages.map((p) => p.text).join('\n');
  const checks = [
    { label: 'Payment & Fees', re: /(payment|invoice|fee|net\s+\d+|payable|billing)/i },
    { label: 'Effective Date / Term', re: /(effective date|term|duration|commence|milestone|timeline)/i },
    { label: 'Confidentiality / NDA', re: /(confidential|non-disclosure|proprietary|trade secret)/i },
    { label: 'Termination / Cancellation', re: /(terminat|cancel|notice period|breach)/i },
    { label: 'Liability / Indemnity', re: /(liabilit|indemnif|warranty|damages)/i },
    { label: 'Signatures / Acceptance', re: /(signature|acceptance|authorized|execution|signed)/i },
  ];
  const clausesFound: { label: string; snippet: string }[] = [];
  for (const ch of checks) {
    for (const p of pages) {
      const line = p.text.split('\n').find((l) => ch.re.test(l));
      if (line) {
        clausesFound.push({ label: ch.label, snippet: `Page ${p.pageNum}: ${line.trim().slice(0, 120)}` });
        break;
      }
    }
  }
  const fields = extractBusinessFieldsLocally(combined);
  return {
    clausesFound,
    amounts: fields.amounts,
    dates: fields.dates,
    wordCount: combined.split(/\s+/).filter(Boolean).length,
    pageCount: pages.length,
  };
}

/**
 * 100% local keyword-scored Q&A returning the best matching passages with page citations.
 */
export function answerQuestionLocally(
  question: string,
  pages: { pageNum: number; text: string }[]
): string {
  const terms = (question.toLowerCase().match(/[a-z0-9₹$]{2,}/g) || []).filter(
    (t) => !['what', 'when', 'where', 'who', 'which', 'how', 'the', 'is', 'are', 'in', 'of', 'to', 'for', 'this', 'that', 'me', 'tell', 'find', 'show'].includes(t)
  );
  if (terms.length === 0) {
    return 'Try asking about a specific term such as "total fee", "payment terms", "GSTIN", "date", "confidentiality", or "signature".';
  }

  const hits: { pageNum: number; line: string; score: number }[] = [];
  for (const p of pages) {
    const lines = p.text.split('\n').map((l) => l.trim()).filter((l) => l.length > 3);
    for (const line of lines) {
      const lower = line.toLowerCase();
      let score = 0;
      for (const term of terms) {
        if (lower.includes(term)) score += term.length > 3 ? 2 : 1;
      }
      if (score > 0) hits.push({ pageNum: p.pageNum, line, score });
    }
  }
  hits.sort((a, b) => b.score - a.score);
  const top = hits.slice(0, 4);
  if (top.length === 0) {
    return `No matching passages found locally for "${question}". If this is a scanned PDF, run OCR first so all text is searchable.`;
  }
  return (
    `Found ${hits.length} matching passage(s) locally (100% on-device):\n\n` +
    top.map((h) => `• [Page ${h.pageNum}] ${h.line}`).join('\n')
  );
}
