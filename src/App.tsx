import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FilePenLine,
  FilePlus,
  Layers,
  LayoutGrid,
  Menu,
  PenTool,
  Scissors,
  Sparkles,
  Upload,
} from 'lucide-react';
import type {
  AnnotationItem,
  DocSnapshot,
  DocTemplateType,
  OcrPageResult,
  PageModel,
  PageSizeKey,
  PdfMetadata,
  SavedSignature,
  ToastMessage,
  ToolType,
} from './types/pdf';
import {
  clonePages,
  ensurePdfExt,
  formatDateShort,
  processImageToPng,
  readFileBytes,
  readFileDataUrl,
  uid,
} from './utils/helpers';
import {
  buildExportPdfBytes,
  clearPdfCache,
  createImagePageModel,
  createTemplateDocument,
  extractNativeTextFromPage,
  loadPdfSource,
} from './utils/pdfEngine';
import { runOcrOnPages, type OcrProgressUpdate } from './utils/ocrEngine';
import { generateSamplePdfBytes } from './utils/samplePdf';
import {
  appendAuditEntry,
  clearAllLocalDocs,
  clearAuditEntries,
  deleteLocalDocPermanent,
  listAuditEntries,
  listFolders,
  listLocalDocs,
  saveFolder,
  saveLocalDoc,
  updateLocalDocMeta,
  type AuditEntry,
  type FolderRecord,
  type StoredDocRecord,
} from './utils/localDb';
import { classifyDocumentLocally } from './utils/businessAiEngine';
import { docxToPdfBytes, htmlToPdfBytes, spreadsheetToPdfBytes, textToPdfBytes } from './utils/converterEngine';
import { StudioSidebar, type StudioSection } from './components/StudioSidebar';
import { DashboardView } from './components/DashboardView';
import { ConverterView } from './components/ConverterView';
import { CompressorView } from './components/CompressorView';
import { SecurityView } from './components/SecurityView';
import { CompareView } from './components/CompareView';
import { AiAssistantView } from './components/AiAssistantView';
import { DocumentManagerView } from './components/DocumentManagerView';
import { SettingsView } from './components/SettingsView';
import { TopToolbar } from './components/TopToolbar';
import { ThumbnailRail } from './components/ThumbnailRail';
import { PdfCanvasStage, type ActiveToolStyle } from './components/PdfCanvasStage';
import { RightInspector, type InspectorTab } from './components/RightInspector';
import { SignModal } from './components/SignModal';
import { SplitModal } from './components/SplitModal';
import { InsertPageModal } from './components/InsertPageModal';
import { OrganizeModal } from './components/OrganizeModal';
import { ExportModal } from './components/ExportModal';
import { NewDocModal } from './components/NewDocModal';
import { MergeModal } from './components/MergeModal';
import { QrBarcodeModal } from './components/QrBarcodeModal';
import { ToastStack } from './components/Toast';

const SAVED_SIGS_KEY = 'folio_pdf_saved_signatures_v1';
const RECENT_TOOLS_KEY = 'ultimate_pdf_recent_tools_v1';

type ModalType = 'none' | 'new' | 'sign' | 'split' | 'insert' | 'organize' | 'export' | 'merge' | 'qr';

function loadSavedSignatures(): SavedSignature[] {
  try {
    const raw = localStorage.getItem(SAVED_SIGS_KEY);
    return raw ? (JSON.parse(raw) as SavedSignature[]) : [];
  } catch {
    return [];
  }
}

function loadRecentTools(): StudioSection[] {
  try {
    const raw = localStorage.getItem(RECENT_TOOLS_KEY);
    return raw ? (JSON.parse(raw) as StudioSection[]) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const sourcesRef = useRef<Map<string, Uint8Array>>(new Map());
  const imageInsertInputRef = useRef<HTMLInputElement>(null);
  const quickOpenInputRef = useRef<HTMLInputElement>(null);
  const pendingOpenSectionRef = useRef<StudioSection>('editor');

  const [section, setSection] = useState<StudioSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ultimate_pdf_sidebar_collapsed_v1') === '1';
    } catch {
      return false;
    }
  });
  const [darkMode, setDarkMode] = useState(false);
  const [docId, setDocId] = useState<string | null>(null);
  const [docTitle, setDocTitle] = useState('Untitled.pdf');
  const [pages, setPages] = useState<PageModel[]>([]);
  const [currentPageId, setCurrentPageId] = useState<string | null>(null);
  const [metadata, setMetadata] = useState<PdfMetadata>({ title: '', author: '', subject: '', keywords: '' });

  // Local IndexedDB Library State
  const [localDocs, setLocalDocs] = useState<StoredDocRecord[]>([]);
  const [folders, setFolders] = useState<FolderRecord[]>([]);
  const [auditLog, setAuditLog] = useState<AuditEntry[]>([]);
  const [recentTools, setRecentTools] = useState<StudioSection[]>(loadRecentTools);

  // Undo / Redo history
  const [past, setPast] = useState<DocSnapshot[]>([]);
  const [future, setFuture] = useState<DocSnapshot[]>([]);

  // Editor state
  const [activeTool, setActiveTool] = useState<ToolType>('select');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [showThumbRail, setShowThumbRail] = useState(true);
  const [showInspector, setShowInspector] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('style');
  const [activeModal, setActiveModal] = useState<ModalType>('none');
  const [globalDragging, setGlobalDragging] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);

  const [toolStyle, setToolStyle] = useState<ActiveToolStyle>({
    color: '#2563eb',
    fillColor: '',
    strokeWidth: 2.5,
    fontSize: 14,
    fontFamily: 'Helvetica',
    opacity: 1,
    stampLabel: 'APPROVED',
    stampColor: '#15803d',
    stampSubtext: formatDateShort(),
  });

  // OCR state
  const [ocrResults, setOcrResults] = useState<Record<string, OcrPageResult>>({});
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrProgress, setOcrProgress] = useState<OcrProgressUpdate | null>(null);
  const [ocrLang, setOcrLang] = useState('eng');
  const [showOcrBoxes, setShowOcrBoxes] = useState(false);

  // Saved signatures (localStorage only)
  const [savedSignatures, setSavedSignatures] = useState<SavedSignature[]>(loadSavedSignatures);

  // Toasts
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const pushToast = useCallback((text: string, kind: ToastMessage['kind'] = 'info') => {
    const id = uid('toast');
    setToasts((prev) => [...prev.slice(-3), { id, kind, text }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3400);
  }, []);

  const refreshLibrary = useCallback(async () => {
    const [d, f, a] = await Promise.all([listLocalDocs(), listFolders(), listAuditEntries()]);
    setLocalDocs(d);
    setFolders(f);
    setAuditLog(a);
  }, []);

  const logAudit = useCallback(
    async (action: string, name: string, detail: string) => {
      await appendAuditEntry({ id: uid('aud'), action, docName: name, detail, timestamp: Date.now() });
      const latest = await listAuditEntries();
      setAuditLog(latest);
    },
    []
  );

  useEffect(() => {
    refreshLibrary().catch(() => undefined);
  }, [refreshLibrary]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem(SAVED_SIGS_KEY, JSON.stringify(savedSignatures));
    } catch {
      // Ignore
    }
  }, [savedSignatures]);

  const navigate = useCallback((next: StudioSection) => {
    setSection(next);
    if (next !== 'dashboard' && next !== 'settings') {
      setRecentTools((prev) => {
        const updated = [next, ...prev.filter((t) => t !== next)].slice(0, 6);
        try {
          localStorage.setItem(RECENT_TOOLS_KEY, JSON.stringify(updated));
        } catch {
          // Ignore
        }
        return updated;
      });
    }
  }, []);

  const currentPageIndex = useMemo(() => {
    if (pages.length === 0) return 0;
    const idx = pages.findIndex((p) => p.id === currentPageId);
    return idx >= 0 ? idx : 0;
  }, [pages, currentPageId]);

  const currentPage = pages[currentPageIndex] ?? null;
  const hasDoc = pages.length > 0 && currentPage !== null;
  const selectedItem = useMemo(
    () => currentPage?.annotations.find((a) => a.id === selectedId) ?? null,
    [currentPage, selectedId]
  );

  const commitHistory = useCallback(
    (snapshotPages: PageModel[], snapshotPageId: string | null) => {
      setPast((prev) => [...prev.slice(-39), { pages: clonePages(snapshotPages), currentPageId: snapshotPageId }]);
      setFuture([]);
    },
    []
  );

  const applyNewDocument = useCallback(
    (
      title: string,
      newSources: Map<string, Uint8Array>,
      newPages: PageModel[],
      meta?: Partial<PdfMetadata>,
      existingId?: string | null,
      targetSection: StudioSection = 'editor',
      openModal: ModalType = 'none'
    ) => {
      clearPdfCache();
      sourcesRef.current = newSources;
      setDocId(existingId ?? uid('doc'));
      setDocTitle(title);
      setPages(newPages);
      setCurrentPageId(newPages[0]?.id ?? null);
      setMetadata({
        title: meta?.title || title.replace(/\.pdf$/i, ''),
        author: meta?.author || '',
        subject: meta?.subject || '',
        keywords: meta?.keywords || '',
      });
      setPast([]);
      setFuture([]);
      setOcrResults({});
      setShowOcrBoxes(false);
      setSelectedId(null);
      const hasEmbeddedPdf = newPages.some((p) => p.sourceId !== '__blank__' && p.sourceId !== '__image__');
      setActiveTool(hasEmbeddedPdf ? 'editText' : 'select');
      setZoom(1);
      navigate(targetSection);
      setActiveModal(openModal);
      if (targetSection === 'ocr') {
        setShowInspector(true);
        setInspectorTab('ocr');
      }
    },
    [navigate]
  );

  const handleCloseAndClear = useCallback(() => {
    clearPdfCache();
    sourcesRef.current = new Map();
    setDocId(null);
    setPages([]);
    setCurrentPageId(null);
    setPast([]);
    setFuture([]);
    setOcrResults({});
    setShowOcrBoxes(false);
    setSelectedId(null);
    setActiveModal('none');
    setDocTitle('Untitled.pdf');
    navigate('dashboard');
    pushToast('Document closed and cleared from browser memory.', 'info');
  }, [navigate, pushToast]);

  const handleSaveCurrentToLocal = useCallback(async () => {
    if (!hasDoc) return;
    try {
      const id = docId || uid('doc');
      let sizeBytes = 0;
      const serializedSources: { id: string; bytes: ArrayBuffer }[] = [];
      for (const [sid, b] of sourcesRef.current.entries()) {
        const copy = new ArrayBuffer(b.byteLength);
        new Uint8Array(copy).set(b);
        serializedSources.push({ id: sid, bytes: copy });
        sizeBytes += b.byteLength;
      }
      if (sizeBytes === 0) sizeBytes = pages.length * 1024;
      let category = 'PDF Document';
      if (pages[0]) {
        const txt = await extractNativeTextFromPage(pages[0], sourcesRef.current).catch(() => '');
        if (txt) category = classifyDocumentLocally(txt);
      }
      const existing = localDocs.find((d) => d.id === id);
      await saveLocalDoc({
        id,
        name: docTitle,
        sizeBytes,
        pageCount: pages.length,
        folderId: existing?.folderId ?? null,
        starred: existing?.starred ?? false,
        deletedAt: null,
        createdAt: existing?.createdAt ?? Date.now(),
        updatedAt: Date.now(),
        category,
        pages: clonePages(pages),
        sources: serializedSources,
        metadata,
      });
      setDocId(id);
      await refreshLibrary();
      await logAudit('Saved Locally', docTitle, `${pages.length} page(s) saved to browser IndexedDB`);
      pushToast(`Saved "${docTitle}" locally in your browser (IndexedDB).`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not save locally.', 'error');
    }
  }, [hasDoc, docId, docTitle, pages, metadata, localDocs, refreshLibrary, logAudit, pushToast]);

  const handleOpenStoredDoc = useCallback(
    (doc: StoredDocRecord) => {
      const map = new Map<string, Uint8Array>();
      for (const s of doc.sources) {
        map.set(s.id, new Uint8Array(s.bytes));
      }
      applyNewDocument(doc.name, map, clonePages(doc.pages), doc.metadata, doc.id, 'editor');
      pushToast(`Opened "${doc.name}" from local IndexedDB.`, 'info');
    },
    [applyNewDocument, pushToast]
  );

  const handleOpenFiles = useCallback(
    async (fileList: FileList | File[], targetSection: StudioSection = 'editor', openModal: ModalType = 'none') => {
      const files = Array.from(fileList);
      if (files.length === 0) return;
      try {
        const srcMap = new Map<string, Uint8Array>();
        const combinedPages: PageModel[] = [];
        let firstMeta: Partial<PdfMetadata> = {};
        let title = files[0].name;

        for (const file of files) {
          const lower = file.name.toLowerCase();
          if (file.type === 'application/pdf' || lower.endsWith('.pdf')) {
            const bytes = await readFileBytes(file);
            const srcId = uid('src');
            srcMap.set(srcId, bytes);
            const loaded = await loadPdfSource(srcId, bytes, file.name);
            if (combinedPages.length === 0) firstMeta = loaded.metadata;
            combinedPages.push(...loaded.pages);
          } else if (lower.endsWith('.docx')) {
            const res = await docxToPdfBytes(file);
            const srcId = uid('docx');
            srcMap.set(srcId, res.bytes);
            const loaded = await loadPdfSource(srcId, res.bytes, file.name);
            combinedPages.push(...loaded.pages);
            title = ensurePdfExt(file.name.replace(/\.docx$/i, ''));
          } else if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) {
            const res = await spreadsheetToPdfBytes(file);
            const srcId = uid('xls');
            srcMap.set(srcId, res.bytes);
            const loaded = await loadPdfSource(srcId, res.bytes, file.name);
            combinedPages.push(...loaded.pages);
            title = ensurePdfExt(file.name.replace(/\.(xlsx|xls|csv)$/i, ''));
          } else if (lower.endsWith('.html') || lower.endsWith('.htm')) {
            const bytes = await htmlToPdfBytes(await file.text(), file.name);
            const srcId = uid('html');
            srcMap.set(srcId, bytes);
            const loaded = await loadPdfSource(srcId, bytes, file.name);
            combinedPages.push(...loaded.pages);
            title = ensurePdfExt(file.name.replace(/\.html?$/i, ''));
          } else if (lower.endsWith('.txt') || lower.endsWith('.md') || lower.endsWith('.rtf')) {
            const bytes = await textToPdfBytes(await file.text(), file.name);
            const srcId = uid('txt');
            srcMap.set(srcId, bytes);
            const loaded = await loadPdfSource(srcId, bytes, file.name);
            combinedPages.push(...loaded.pages);
            title = ensurePdfExt(file.name.replace(/\.(txt|md|rtf)$/i, ''));
          } else if (file.type.startsWith('image/')) {
            const rawUrl = await readFileDataUrl(file);
            const png = file.type === 'image/png' ? { dataUrl: rawUrl } : await processImageToPng(rawUrl);
            combinedPages.push(await createImagePageModel(png.dataUrl, 'image/png', 'a4'));
          }
        }

        if (combinedPages.length === 0) {
          pushToast('Unsupported file type. Select PDF, DOCX, XLSX, CSV, TXT, HTML, or Images.', 'error');
          return;
        }
        if (files.length > 1) {
          title = `${files[0].name.replace(/\.\w+$/, '')}_merged.pdf`;
        } else if (!title.toLowerCase().endsWith('.pdf')) {
          title = ensurePdfExt(title.replace(/\.\w+$/, ''));
        }

        applyNewDocument(title, srcMap, combinedPages, firstMeta, null, targetSection, openModal);
        await logAudit('Opened', title, `${combinedPages.length} page(s) opened strictly locally`);
        pushToast(`Opened "${title}" locally (${combinedPages.length} page${combinedPages.length === 1 ? '' : 's'}).`, 'success');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Could not open file.', 'error');
      }
    },
    [applyNewDocument, logAudit, pushToast]
  );

  const handleOpenConvertedPdfBytes = useCallback(
    async (bytes: Uint8Array, title: string) => {
      const srcId = uid('conv');
      const map = new Map<string, Uint8Array>([[srcId, bytes]]);
      const loaded = await loadPdfSource(srcId, bytes, title);
      applyNewDocument(ensurePdfExt(title), map, loaded.pages, loaded.metadata, null, 'editor');
      await logAudit('Converted', title, `${loaded.pages.length} page(s) converted locally`);
    },
    [applyNewDocument, logAudit]
  );

  const handleTrySample = useCallback(async () => {
    setLoadingSample(true);
    try {
      const bytes = await generateSamplePdfBytes();
      const srcId = uid('sample');
      const map = new Map<string, Uint8Array>([[srcId, bytes]]);
      const loaded = await loadPdfSource(srcId, bytes, 'Sample Agreement');
      applyNewDocument('Product_Launch_Agreement_Sample.pdf', map, loaded.pages, loaded.metadata, null, 'editor');
      await logAudit('Demo Opened', 'Product_Launch_Agreement_Sample.pdf', '3-page sample PDF');
      pushToast('Loaded 3-page sample PDF in local memory.', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not generate sample PDF.', 'error');
    } finally {
      setLoadingSample(false);
    }
  }, [applyNewDocument, logAudit, pushToast]);

  const handleCreateTemplate = useCallback(
    async (template: DocTemplateType, size: PageSizeKey, orientation: 'portrait' | 'landscape') => {
      try {
        const res = await createTemplateDocument(template, size, orientation);
        const map = new Map<string, Uint8Array>();
        if (res.bytes) map.set(res.sourceId, res.bytes);
        applyNewDocument(ensurePdfExt(res.title), map, res.pages, { title: res.title }, null, 'editor');
        await logAudit('Created', res.title, `Template: ${template}`);
        pushToast(`Created "${res.title}" — ready to write and export.`, 'success');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Could not create document.', 'error');
      }
    },
    [applyNewDocument, logAudit, pushToast]
  );

  // History actions
  const handleUndo = useCallback(() => {
    if (past.length === 0) return;
    const prev = past[past.length - 1];
    setPast((p) => p.slice(0, -1));
    setFuture((f) => [{ pages: clonePages(pages), currentPageId }, ...f.slice(0, 39)]);
    setPages(prev.pages);
    setCurrentPageId(prev.currentPageId);
    setSelectedId(null);
  }, [past, pages, currentPageId]);

  const handleRedo = useCallback(() => {
    if (future.length === 0) return;
    const next = future[0];
    setFuture((f) => f.slice(1));
    setPast((p) => [...p.slice(-39), { pages: clonePages(pages), currentPageId }]);
    setPages(next.pages);
    setCurrentPageId(next.currentPageId);
    setSelectedId(null);
  }, [future, pages, currentPageId]);

  // Annotations
  const handleAddAnnotation = useCallback(
    (item: AnnotationItem, shouldCommit = true) => {
      if (!currentPage) return;
      if (shouldCommit) commitHistory(pages, currentPageId);
      setPages((prev) =>
        prev.map((p) => (p.id === currentPage.id ? { ...p, annotations: [...p.annotations, item] } : p))
      );
    },
    [currentPage, pages, currentPageId, commitHistory]
  );

  const handleUpdateAnnotation = useCallback(
    (id: string, patch: Partial<AnnotationItem>, shouldCommit = false) => {
      if (shouldCommit) commitHistory(pages, currentPageId);
      setPages((prev) =>
        prev.map((p) =>
          p.annotations.some((a) => a.id === id)
            ? { ...p, annotations: p.annotations.map((a) => (a.id === id ? ({ ...a, ...patch } as AnnotationItem) : a)) }
            : p
        )
      );
    },
    [pages, currentPageId, commitHistory]
  );

  const handleDeleteAnnotation = useCallback(
    (id: string) => {
      commitHistory(pages, currentPageId);
      setPages((prev) => prev.map((p) => ({ ...p, annotations: p.annotations.filter((a) => a.id !== id) })));
      if (selectedId === id) setSelectedId(null);
    },
    [pages, currentPageId, selectedId, commitHistory]
  );

  const handleDuplicateAnnotation = useCallback(
    (id: string) => {
      if (!currentPage) return;
      const item = currentPage.annotations.find((a) => a.id === id);
      if (!item) return;
      commitHistory(pages, currentPageId);
      const clone: AnnotationItem = {
        ...JSON.parse(JSON.stringify(item)),
        id: uid(item.type),
        x: Math.min(0.95 - item.w, item.x + 0.025),
        y: Math.min(0.95 - item.h, item.y + 0.025),
        zIndex: item.zIndex + 2,
      };
      setPages((prev) => prev.map((p) => (p.id === currentPage.id ? { ...p, annotations: [...p.annotations, clone] } : p)));
      setSelectedId(clone.id);
    },
    [currentPage, pages, currentPageId, commitHistory]
  );

  const handleBringForward = useCallback(
    (id: string) => {
      if (!currentPage) return;
      const maxZ = currentPage.annotations.reduce((m, a) => Math.max(m, a.zIndex), 0);
      handleUpdateAnnotation(id, { zIndex: maxZ + 1 }, true);
    },
    [currentPage, handleUpdateAnnotation]
  );

  // Page operations
  const handleReorderPages = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (fromIndex === toIndex) return;
      commitHistory(pages, currentPageId);
      setPages((prev) => {
        const next = [...prev];
        const [moved] = next.splice(fromIndex, 1);
        next.splice(toIndex, 0, moved);
        return next;
      });
    },
    [pages, currentPageId, commitHistory]
  );

  const handleRotatePage = useCallback(
    (pageId: string, delta = 90) => {
      commitHistory(pages, currentPageId);
      setPages((prev) =>
        prev.map((p) =>
          p.id === pageId ? { ...p, userRotation: (((p.userRotation + delta) % 360) + 360) % 360 } : p
        )
      );
    },
    [pages, currentPageId, commitHistory]
  );

  const handleDuplicatePage = useCallback(
    (pageId: string) => {
      const idx = pages.findIndex((p) => p.id === pageId);
      if (idx < 0) return;
      commitHistory(pages, currentPageId);
      const copy: PageModel = {
        ...JSON.parse(JSON.stringify(pages[idx])),
        id: uid('pg'),
        annotations: pages[idx].annotations.map((a) => ({ ...JSON.parse(JSON.stringify(a)), id: uid(a.type) })),
      };
      setPages((prev) => {
        const next = [...prev];
        next.splice(idx + 1, 0, copy);
        return next;
      });
      setCurrentPageId(copy.id);
    },
    [pages, currentPageId, commitHistory]
  );

  const handleDeletePage = useCallback(
    (pageId: string) => {
      if (pages.length <= 1) return;
      commitHistory(pages, currentPageId);
      const idx = pages.findIndex((p) => p.id === pageId);
      const nextPages = pages.filter((p) => p.id !== pageId);
      setPages(nextPages);
      if (currentPageId === pageId) setCurrentPageId(nextPages[Math.min(idx, nextPages.length - 1)]?.id ?? null);
    },
    [pages, currentPageId, commitHistory]
  );

  const handleInsertPages = useCallback(
    (newPages: PageModel[], atIndex: number, newSource?: { id: string; bytes: Uint8Array }) => {
      if (newSource) sourcesRef.current.set(newSource.id, newSource.bytes);
      commitHistory(pages, currentPageId);
      setPages((prev) => {
        const next = [...prev];
        next.splice(Math.max(0, Math.min(atIndex, next.length)), 0, ...newPages);
        return next;
      });
      if (newPages[0]) setCurrentPageId(newPages[0].id);
      logAudit('Inserted Pages', docTitle, `Inserted ${newPages.length} page(s)`).catch(() => undefined);
      pushToast(`Inserted ${newPages.length} page${newPages.length === 1 ? '' : 's'}.`, 'success');
    },
    [pages, currentPageId, docTitle, commitHistory, logAudit, pushToast]
  );

  const handleRotateSelected = (ids: string[], delta: number) => {
    commitHistory(pages, currentPageId);
    const set = new Set(ids);
    setPages((prev) =>
      prev.map((p) => (set.has(p.id) ? { ...p, userRotation: (((p.userRotation + delta) % 360) + 360) % 360 } : p))
    );
  };

  const handleDuplicateSelected = (ids: string[]) => {
    commitHistory(pages, currentPageId);
    const set = new Set(ids);
    const out: PageModel[] = [];
    for (const p of pages) {
      out.push(p);
      if (set.has(p.id)) {
        out.push({
          ...JSON.parse(JSON.stringify(p)),
          id: uid('pg'),
          annotations: p.annotations.map((a) => ({ ...JSON.parse(JSON.stringify(a)), id: uid(a.type) })),
        });
      }
    }
    setPages(out);
  };

  const handleDeleteSelected = (ids: string[]) => {
    const set = new Set(ids);
    const remaining = pages.filter((p) => !set.has(p.id));
    if (remaining.length === 0) return;
    commitHistory(pages, currentPageId);
    setPages(remaining);
    if (currentPageId && set.has(currentPageId)) setCurrentPageId(remaining[0].id);
  };

  const handleApplySignature = (payload: {
    dataUrl: string;
    signerName: string;
    signedAt: string;
    showVerifiedBadge: boolean;
  }) => {
    if (!currentPage) return;
    const id = uid('sig');
    handleAddAnnotation({
      id,
      type: 'signature',
      x: 0.34,
      y: 0.68,
      w: 0.3,
      h: 0.1,
      opacity: 1,
      zIndex: currentPage.annotations.reduce((m, a) => Math.max(m, a.zIndex), 0) + 1,
      dataUrl: payload.dataUrl,
      mimeType: 'image/png',
      signerName: payload.signerName,
      signedAt: payload.signedAt,
      showVerifiedBadge: payload.showVerifiedBadge,
    });
    setActiveModal('none');
    setActiveTool('select');
    setSelectedId(id);
    navigate('editor');
    logAudit('Signed', docTitle, `Signature placed by ${payload.signerName}`).catch(() => undefined);
    pushToast('Signature placed — drag or resize to position.', 'success');
  };

  const handlePlaceQrOrBarcode = (dataUrl: string, kind: 'qr' | 'barcode') => {
    if (!currentPage) return;
    const id = uid(kind);
    handleAddAnnotation({
      id,
      type: 'image',
      x: 0.36,
      y: 0.72,
      w: kind === 'qr' ? 0.16 : 0.32,
      h: kind === 'qr' ? 0.12 : 0.08,
      opacity: 1,
      zIndex: currentPage.annotations.reduce((m, a) => Math.max(m, a.zIndex), 0) + 1,
      dataUrl,
      mimeType: 'image/png',
    });
    setActiveTool('select');
    setSelectedId(id);
    pushToast(`${kind === 'qr' ? 'QR code' : 'Barcode'} placed on page.`, 'success');
  };

  const handleInsertImageAnnotation = async (file: File) => {
    if (!currentPage) return;
    try {
      const rawUrl = await readFileDataUrl(file);
      const processed = await processImageToPng(rawUrl, { maxWidth: 1200 });
      const ratio = processed.height / Math.max(processed.width, 1);
      const w = 0.32;
      const h = Math.min(0.45, Math.max(0.08, w * ratio * 0.72));
      const id = uid('img');
      handleAddAnnotation({
        id,
        type: 'image',
        x: 0.34,
        y: 0.34,
        w,
        h,
        opacity: 1,
        zIndex: currentPage.annotations.reduce((m, a) => Math.max(m, a.zIndex), 0) + 1,
        dataUrl: processed.dataUrl,
        mimeType: 'image/png',
      });
      setActiveTool('select');
      setSelectedId(id);
      pushToast('Image inserted onto page.', 'success');
    } catch {
      pushToast('Could not read image file.', 'error');
    }
  };

  const handleRunOcr = async (targetPages: PageModel[]) => {
    if (targetPages.length === 0) return;
    setOcrBusy(true);
    setShowInspector(true);
    setInspectorTab('ocr');
    setOcrProgress({ stage: 'Preparing OCR…', progress: 0.04, pageIndex: 0, totalPages: targetPages.length });
    try {
      const results = await runOcrOnPages(targetPages, sourcesRef.current, ocrLang, setOcrProgress);
      setOcrResults((prev) => {
        const next = { ...prev };
        for (const r of results) next[r.pageId] = r;
        return next;
      });
      logAudit('OCR Scan', docTitle, `Recognized ${results.length} page(s) (${ocrLang})`).catch(() => undefined);
      pushToast(`OCR finished on ${results.length} page${results.length === 1 ? '' : 's'}.`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? `OCR error: ${err.message}` : 'OCR failed.', 'error');
    } finally {
      setOcrBusy(false);
    }
  };

  const handleExtractNativeText = async () => {
    if (!currentPage) return;
    const txt = await extractNativeTextFromPage(currentPage, sourcesRef.current);
    if (!txt) {
      pushToast('No embedded text found on this page — run OCR to read scanned text.', 'info');
      return;
    }
    setOcrResults((prev) => ({
      ...prev,
      [currentPage.id]: {
        pageId: currentPage.id,
        text: txt,
        confidence: 100,
        words: [],
        language: 'embedded',
        completedAt: new Date().toLocaleTimeString(),
      },
    }));
    pushToast('Extracted embedded PDF text instantly.', 'success');
  };

  const handlePrint = async () => {
    if (pages.length === 0) return;
    const bytes = await buildExportPdfBytes(pages, sourcesRef.current, ocrResults, {
      filename: docTitle,
      flattenForms: false,
      includeOcrLayer: true,
      includeNotesAsStamps: false,
      pageRange: '',
      watermarkEnabled: false,
      watermarkText: '',
      watermarkColor: '#2563eb',
      watermarkOpacity: 0.16,
      watermarkSize: 54,
      headerFooterEnabled: false,
      headerText: '',
      footerText: '',
      showPageNumbers: false,
      pageNumberPos: 'bottom-right',
      metadata,
    });
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    const url = URL.createObjectURL(new Blob([copy], { type: 'application/pdf' }));
    const iframe = document.createElement('iframe');
    iframe.style.display = 'none';
    iframe.src = url;
    document.body.appendChild(iframe);
    iframe.onload = () => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => {
        document.body.removeChild(iframe);
        URL.revokeObjectURL(url);
      }, 60000);
    };
  };

  const handleUploadToLibrary = async (files: FileList) => {
    for (const file of Array.from(files)) {
      if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) continue;
      const bytes = await readFileBytes(file);
      const srcId = uid('lib');
      const loaded = await loadPdfSource(srcId, bytes, file.name);
      const copy = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(copy).set(bytes);
      const firstTxt = loaded.pages[0]
        ? await extractNativeTextFromPage(loaded.pages[0], new Map([[srcId, bytes]])).catch(() => '')
        : '';
      await saveLocalDoc({
        id: uid('doc'),
        name: file.name,
        sizeBytes: bytes.byteLength,
        pageCount: loaded.pages.length,
        folderId: null,
        starred: false,
        deletedAt: null,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        category: firstTxt ? classifyDocumentLocally(firstTxt) : 'PDF Document',
        pages: loaded.pages,
        sources: [{ id: srcId, bytes: copy }],
        metadata: {
          title: loaded.metadata.title || file.name,
          author: loaded.metadata.author || '',
          subject: loaded.metadata.subject || '',
          keywords: loaded.metadata.keywords || '',
        },
      });
      await logAudit('Added to Library', file.name, 'Stored locally in browser IndexedDB');
    }
    await refreshLibrary();
    pushToast('Saved PDF(s) to local IndexedDB library.', 'success');
  };

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's' && hasDoc) {
        e.preventDefault();
        setActiveModal('export');
        return;
      }
      if (inInput) return;

      if (e.key === 'Escape') {
        if (activeModal !== 'none') {
          e.preventDefault();
          setActiveModal('none');
          return;
        }
        setSelectedId(null);
        setActiveTool('select');
        return;
      }

      if (section !== 'editor' || !hasDoc || activeModal !== 'none') return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        e.preventDefault();
        handleDeleteAnnotation(selectedId);
      } else if (e.key.toLowerCase() === 'v') setActiveTool('select');
      else if (e.key.toLowerCase() === 'e') setActiveTool('editText');
      else if (e.key.toLowerCase() === 't') setActiveTool('text');
      else if (e.key.toLowerCase() === 'd') setActiveTool('draw');
      else if (e.key.toLowerCase() === 'h') setActiveTool('highlight');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [section, hasDoc, selectedId, activeModal, handleUndo, handleRedo, handleDeleteAnnotation]);

  // Empty-doc prompt card helper for sections that launch the Editor
  const renderOpenDocPrompt = (title: string, desc: string, target: StudioSection) => (
    <div className="module-page">
      <div className="empty-card" style={{ padding: '48px 24px', gap: 14 }}>
        <FilePenLine size={32} color="var(--accent)" />
        <h2 style={{ margin: 0, fontFamily: 'var(--font-display)' }}>{title}</h2>
        <p style={{ margin: 0, maxWidth: 460, color: 'var(--text-secondary)', fontSize: 13.5 }}>{desc}</p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center', marginTop: 6 }}>
          <button
            className="btn btn-primary"
            onClick={() => {
              pendingOpenSectionRef.current = target;
              quickOpenInputRef.current?.click();
            }}
          >
            <Upload size={15} /> Open Local PDF
          </button>
          <button className="btn" onClick={() => setActiveModal('new')}>Create New PDF</button>
          <button className="btn" onClick={handleTrySample} disabled={loadingSample}>
            <Sparkles size={15} /> Try Sample PDF
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div
      className="studio-root"
      onDragOver={(e) => {
        e.preventDefault();
        setGlobalDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setGlobalDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setGlobalDragging(false);
        if (e.dataTransfer.files.length > 0) handleOpenFiles(e.dataTransfer.files, 'editor');
      }}
    >
      <StudioSidebar
        active={section}
        onSelect={(s) => {
          navigate(s);
          if (s === 'ocr' && hasDoc) {
            setShowInspector(true);
            setInspectorTab('ocr');
          }
        }}
        hasActiveDoc={hasDoc}
        localDocCount={localDocs.filter((d) => !d.deletedAt).length}
        mobileOpen={mobileMenuOpen}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() =>
          setSidebarCollapsed((prev) => {
            const next = !prev;
            try {
              localStorage.setItem('ultimate_pdf_sidebar_collapsed_v1', next ? '1' : '0');
            } catch {
              // Ignore
            }
            return next;
          })
        }
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="studio-main">
        {/* Mobile header bar shown only on narrow screens outside editor */}
        {(section !== 'editor' || !hasDoc) && (
          <div className="mobile-topbar">
            <button className="icon-btn" onClick={() => setMobileMenuOpen(true)} aria-label="Open menu">
              <Menu size={18} />
            </button>
            <strong style={{ fontFamily: 'var(--font-display)' }}>Ultimate PDF Studio</strong>
            <span className="badge badge-success">Local</span>
          </div>
        )}

        {section === 'dashboard' && (
          <div className="module-scroll">
            <DashboardView
              localDocs={localDocs}
              recentTools={recentTools}
              onNavigate={navigate}
              onOpenFiles={(files, target) => handleOpenFiles(files, target || 'editor')}
              onOpenNewDoc={() => setActiveModal('new')}
              onTrySample={handleTrySample}
              onOpenStoredDoc={handleOpenStoredDoc}
              onToggleStar={async (id) => {
                const target = localDocs.find((d) => d.id === id);
                if (!target) return;
                await updateLocalDocMeta(id, { starred: !target.starred });
                refreshLibrary();
              }}
              loadingSample={loadingSample}
            />
          </div>
        )}

        {(section === 'editor' || section === 'ocr') && (
          !hasDoc ? (
            <div className="module-scroll">
              {section === 'ocr'
                ? renderOpenDocPrompt(
                    'OCR & Document Scanner',
                    'Open a scanned PDF or image locally to extract readable text with Tesseract.js v7, inspect word boxes, copy text, or embed a searchable PDF layer.',
                    'ocr'
                  )
                : renderOpenDocPrompt(
                    'PDF Editor',
                    'Open any PDF, DOCX, XLSX, CSV, TXT, HTML, or image locally to edit text in place, annotate, add QR codes, sign, redact, and export.',
                    'editor'
                  )}
            </div>
          ) : (
            <div className="app-shell" style={{ width: '100%', height: '100%' }}>
              <TopToolbar
                docTitle={docTitle}
                onChangeTitle={setDocTitle}
                activeTool={activeTool}
                onSelectTool={setActiveTool}
                canUndo={past.length > 0}
                canRedo={future.length > 0}
                onUndo={handleUndo}
                onRedo={handleRedo}
                zoom={zoom}
                onZoomChange={setZoom}
                showThumbRail={showThumbRail}
                onToggleThumbRail={() => setShowThumbRail((v) => !v)}
                showInspector={showInspector}
                onToggleInspector={() => setShowInspector((v) => !v)}
                darkMode={darkMode}
                onToggleTheme={() => setDarkMode((d) => !d)}
                onGoHome={() => navigate('dashboard')}
                onCloseAndClear={handleCloseAndClear}
                onSaveLocal={handleSaveCurrentToLocal}
                onOpenQrBarcode={() => setActiveModal('qr')}
                onOpenMobileMenu={() => setMobileMenuOpen(true)}
                onOpenInsert={() => setActiveModal('insert')}
                onOpenMerge={() => setActiveModal('merge')}
                onOpenOrganize={() => setActiveModal('organize')}
                onOpenSplit={() => setActiveModal('split')}
                onOpenSign={() => setActiveModal('sign')}
                onOpenOcrTab={() => {
                  setShowInspector(true);
                  setInspectorTab('ocr');
                }}
                onOpenExport={() => setActiveModal('export')}
                onPrint={handlePrint}
                onTriggerImageInsert={() => imageInsertInputRef.current?.click()}
              />

              <div className="studio-body">
                {showThumbRail && (
                  <ThumbnailRail
                    pages={pages}
                    sources={sourcesRef.current}
                    ocrResults={ocrResults}
                    currentPageId={currentPageId}
                    onSelectPage={(id) => {
                      setCurrentPageId(id);
                      setSelectedId(null);
                    }}
                    onReorder={handleReorderPages}
                    onRotatePage={(id) => handleRotatePage(id, 90)}
                    onDuplicatePage={handleDuplicatePage}
                    onDeletePage={handleDeletePage}
                    onOpenInsert={() => setActiveModal('insert')}
                  />
                )}

                <PdfCanvasStage
                  pages={pages}
                  currentPage={currentPage}
                  currentPageIndex={currentPageIndex}
                  sources={sourcesRef.current}
                  zoom={zoom}
                  activeTool={activeTool}
                  toolStyle={toolStyle}
                  selectedId={selectedId}
                  ocrResult={ocrResults[currentPage.id]}
                  showOcrBoxes={showOcrBoxes}
                  onSelectAnnotation={setSelectedId}
                  onAddAnnotation={handleAddAnnotation}
                  onUpdateAnnotation={handleUpdateAnnotation}
                  onSelectPageIndex={(idx) => {
                    const target = pages[idx];
                    if (target) {
                      setCurrentPageId(target.id);
                      setSelectedId(null);
                    }
                  }}
                  onOpenNoteInspector={() => {
                    setShowInspector(true);
                    setInspectorTab('notes');
                  }}
                  onDoneEditText={() => setActiveTool('select')}
                  onOpenOcrTab={() => {
                    setShowInspector(true);
                    setInspectorTab('ocr');
                  }}
                />

                {showInspector && (
                  <RightInspector
                    tab={inspectorTab}
                    onTabChange={setInspectorTab}
                    activeTool={activeTool}
                    toolStyle={toolStyle}
                    onChangeToolStyle={(patch) => setToolStyle((prev) => ({ ...prev, ...patch }))}
                    selectedItem={selectedItem}
                    onUpdateItem={handleUpdateAnnotation}
                    onDeleteItem={handleDeleteAnnotation}
                    onDuplicateItem={handleDuplicateAnnotation}
                    onBringForward={handleBringForward}
                    pages={pages}
                    currentPage={currentPage}
                    currentPageIndex={currentPageIndex}
                    metadata={metadata}
                    onChangeMetadata={setMetadata}
                    ocrResults={ocrResults}
                    ocrBusy={ocrBusy}
                    ocrProgress={ocrProgress}
                    ocrLang={ocrLang}
                    onChangeOcrLang={setOcrLang}
                    showOcrBoxes={showOcrBoxes}
                    onToggleOcrBoxes={() => setShowOcrBoxes((v) => !v)}
                    onRunOcrCurrent={() => handleRunOcr([currentPage])}
                    onRunOcrAll={() => handleRunOcr(pages)}
                    onExtractNativeText={handleExtractNativeText}
                    onUpdateOcrText={(pageId, text) =>
                      setOcrResults((prev) => ({ ...prev, [pageId]: { ...prev[pageId], text } }))
                    }
                    onInsertOcrAsTextBox={(text) => {
                      const id = uid('txt');
                      handleAddAnnotation({
                        id,
                        type: 'text',
                        x: 0.08,
                        y: 0.08,
                        w: 0.84,
                        h: 0.36,
                        opacity: 1,
                        zIndex: currentPage.annotations.reduce((m, a) => Math.max(m, a.zIndex), 0) + 1,
                        text: text.slice(0, 2000),
                        fontSize: 10,
                        fontFamily: 'Helvetica',
                        bold: false,
                        italic: false,
                        color: '#1a1917',
                        backgroundColor: '#ffffff',
                        align: 'left',
                      });
                      setSelectedId(id);
                      setActiveTool('select');
                    }}
                    onSelectPageId={setCurrentPageId}
                    onSelectAnnotation={setSelectedId}
                    onCopyText={(txt) => {
                      navigator.clipboard?.writeText(txt).catch(() => undefined);
                      pushToast('Copied text to clipboard.', 'success');
                    }}
                  />
                )}
              </div>
            </div>
          )
        )}

        {section === 'organizer' && (
          <div className="module-scroll">
            <div className="module-page">
              <div className="module-header">
                <div>
                  <h1><LayoutGrid size={22} color="var(--accent)" /> PDF Organizer</h1>
                  <p>Merge, split, insert, reorder, rotate, duplicate, reverse, or extract pages locally.</p>
                </div>
              </div>
              <div className="action-grid four">
                <button className="action-card" onClick={() => setActiveModal('merge')}>
                  <div className="action-card-icon"><Layers size={18} /></div>
                  <h3>Merge PDFs</h3>
                  <p>Combine multiple PDFs in any order with custom page ranges per file.</p>
                </button>
                <button
                  className="action-card"
                  onClick={() => (hasDoc ? setActiveModal('split') : ((pendingOpenSectionRef.current = 'editor'), quickOpenInputRef.current?.click()))}
                >
                  <div className="action-card-icon"><Scissors size={18} /></div>
                  <h3>Split PDF</h3>
                  <p>Split every page, every N pages, or custom ranges into a ZIP download.</p>
                </button>
                <button
                  className="action-card"
                  onClick={() => (hasDoc ? setActiveModal('insert') : ((pendingOpenSectionRef.current = 'editor'), quickOpenInputRef.current?.click()))}
                >
                  <div className="action-card-icon"><FilePlus size={18} /></div>
                  <h3>Insert Pages</h3>
                  <p>Insert pages from another PDF, blank/ruled paper, or images.</p>
                </button>
                <button
                  className="action-card"
                  onClick={() => (hasDoc ? setActiveModal('organize') : ((pendingOpenSectionRef.current = 'editor'), quickOpenInputRef.current?.click()))}
                >
                  <div className="action-card-icon"><LayoutGrid size={18} /></div>
                  <h3>Organize Grid</h3>
                  <p>Visual drag-and-drop grid to reorder, rotate, duplicate, or delete pages.</p>
                </button>
              </div>
              {hasDoc && (
                <div className="panel-card">
                  <div className="prop-row">
                    <span>Active document: <strong>{docTitle}</strong> ({pages.length} pages)</span>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        className="btn btn-sm"
                        onClick={() => {
                          commitHistory(pages, currentPageId);
                          setPages((prev) => [...prev].reverse());
                          pushToast('Reversed page order.', 'success');
                        }}
                      >
                        Reverse Page Order
                      </button>
                      <button className="btn btn-sm btn-primary" onClick={() => setActiveModal('organize')}>
                        Open Visual Grid
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {section === 'signature' && (
          <div className="module-scroll">
            <div className="module-page">
              <div className="module-header">
                <div>
                  <h1><PenTool size={22} color="var(--accent)" /> PDF Signature Studio</h1>
                  <p>Draw, type, or upload transparent handwritten signatures and place them on any PDF locally.</p>
                </div>
              </div>
              <div className="panel-card">
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <button
                    className="btn btn-primary"
                    onClick={() =>
                      hasDoc
                        ? setActiveModal('sign')
                        : ((pendingOpenSectionRef.current = 'editor'), quickOpenInputRef.current?.click())
                    }
                  >
                    <PenTool size={14} /> {hasDoc ? 'Sign Active PDF' : 'Open PDF to Sign'}
                  </button>
                  <button className="btn" onClick={handleTrySample} disabled={loadingSample}>
                    Try Sample Contract
                  </button>
                </div>
                {savedSignatures.length > 0 && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 10, paddingTop: 6 }}>
                    {savedSignatures.map((s) => (
                      <div key={s.id} style={{ border: '1px solid var(--border-subtle)', borderRadius: 10, padding: 10, background: '#fff' }}>
                        <img src={s.dataUrl} alt={s.name} style={{ height: 54, width: '100%', objectFit: 'contain' }} />
                        <div style={{ fontSize: 11, color: '#57534e', marginTop: 4 }}>{s.name} · {s.createdAt}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {section === 'converter' && (
          <div className="module-scroll">
            <ConverterView
              hasActiveDoc={hasDoc}
              docTitle={docTitle}
              pages={pages}
              sources={sourcesRef.current}
              ocrResults={ocrResults}
              onOpenConvertedPdf={handleOpenConvertedPdfBytes}
              onSuccess={(m) => pushToast(m, 'success')}
              onError={(m) => pushToast(m, 'error')}
            />
          </div>
        )}

        {section === 'compressor' && (
          <div className="module-scroll">
            <CompressorView
              hasActiveDoc={hasDoc}
              docTitle={docTitle}
              pages={pages}
              sources={sourcesRef.current}
              onOpenCompressed={handleOpenConvertedPdfBytes}
              onSuccess={(m) => pushToast(m, 'success')}
              onError={(m) => pushToast(m, 'error')}
            />
          </div>
        )}

        {section === 'security' && (
          <div className="module-scroll">
            <SecurityView
              hasActiveDoc={hasDoc}
              docTitle={docTitle}
              pages={pages}
              sources={sourcesRef.current}
              ocrResults={ocrResults}
              metadata={metadata}
              onChangeMetadata={setMetadata}
              onGoToEditorRedact={() => {
                navigate('editor');
                setActiveTool('redact');
              }}
              onSuccess={(m) => pushToast(m, 'success')}
              onError={(m) => pushToast(m, 'error')}
            />
          </div>
        )}

        {section === 'compare' && (
          <div className="module-scroll">
            <CompareView onError={(m) => pushToast(m, 'error')} />
          </div>
        )}

        {section === 'ai' && (
          <div className="module-scroll">
            <AiAssistantView
              hasActiveDoc={hasDoc}
              docTitle={docTitle}
              pages={pages}
              sources={sourcesRef.current}
              ocrResults={ocrResults}
              onError={(m) => pushToast(m, 'error')}
            />
          </div>
        )}

        {section === 'documents' && (
          <div className="module-scroll">
            <DocumentManagerView
              docs={localDocs}
              folders={folders}
              auditLog={auditLog}
              onUploadToLibrary={handleUploadToLibrary}
              onOpenDoc={handleOpenStoredDoc}
              onToggleStar={async (id) => {
                const target = localDocs.find((d) => d.id === id);
                if (!target) return;
                await updateLocalDocMeta(id, { starred: !target.starred });
                refreshLibrary();
              }}
              onRenameDoc={async (id, name) => {
                await updateLocalDocMeta(id, { name });
                refreshLibrary();
              }}
              onMoveFolder={async (id, folderId) => {
                await updateLocalDocMeta(id, { folderId });
                refreshLibrary();
              }}
              onSoftDelete={async (id) => {
                await updateLocalDocMeta(id, { deletedAt: Date.now() });
                refreshLibrary();
                pushToast('Moved to Trash.', 'info');
              }}
              onRestoreDoc={async (id) => {
                await updateLocalDocMeta(id, { deletedAt: null });
                refreshLibrary();
                pushToast('Document restored.', 'success');
              }}
              onPermanentDelete={async (id) => {
                await deleteLocalDocPermanent(id);
                refreshLibrary();
                pushToast('Permanently deleted from browser storage.', 'info');
              }}
              onCreateFolder={async (name) => {
                await saveFolder({ id: uid('fld'), name, createdAt: Date.now() });
                refreshLibrary();
              }}
            />
          </div>
        )}

        {section === 'settings' && (
          <div className="module-scroll">
            <SettingsView
              darkMode={darkMode}
              onToggleTheme={() => setDarkMode((d) => !d)}
              ocrLang={ocrLang}
              onChangeOcrLang={setOcrLang}
              localDocCount={localDocs.filter((d) => !d.deletedAt).length}
              auditCount={auditLog.length}
              savedSigCount={savedSignatures.length}
              onClearAllDocs={async () => {
                await clearAllLocalDocs();
                refreshLibrary();
                pushToast('Cleared all locally stored documents.', 'info');
              }}
              onClearAudit={async () => {
                await clearAuditEntries();
                refreshLibrary();
                pushToast('Cleared audit history.', 'info');
              }}
              onClearSignatures={() => {
                setSavedSignatures([]);
                pushToast('Cleared saved signatures.', 'info');
              }}
            />
          </div>
        )}
      </div>

      {globalDragging && (
        <div className="global-drop-overlay">
          <div className="global-drop-card">
            <Upload size={32} color="var(--accent)" />
            <h3 style={{ margin: '8px 0 4px' }}>Drop to open locally</h3>
            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)' }}>
              Zero cloud uploads — stays strictly in your browser.
            </p>
          </div>
        </div>
      )}

      <input
        ref={imageInsertInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleInsertImageAnnotation(f);
          e.target.value = '';
        }}
      />
      <input
        ref={quickOpenInputRef}
        type="file"
        accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.xls,.csv,.txt,.html"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          if (e.target.files?.length) handleOpenFiles(e.target.files, pendingOpenSectionRef.current);
          e.target.value = '';
        }}
      />

      {activeModal === 'new' && <NewDocModal onCreate={handleCreateTemplate} onClose={() => setActiveModal('none')} />}
      {activeModal === 'merge' && (
        <MergeModal
          onOpenInEditor={(title, srcMap, mergedPages) => applyNewDocument(title, srcMap, mergedPages, { title }, null, 'editor')}
          onSuccess={(m) => pushToast(m, 'success')}
          onError={(m) => pushToast(m, 'error')}
          onClose={() => setActiveModal('none')}
        />
      )}
      {activeModal === 'sign' && hasDoc && (
        <SignModal
          savedSignatures={savedSignatures}
          onSaveSignature={(sig) => setSavedSignatures((prev) => [sig, ...prev.slice(0, 7)])}
          onDeleteSavedSignature={(id) => setSavedSignatures((prev) => prev.filter((s) => s.id !== id))}
          onApply={handleApplySignature}
          onClose={() => setActiveModal('none')}
        />
      )}
      {activeModal === 'split' && hasDoc && (
        <SplitModal
          pages={pages}
          sources={sourcesRef.current}
          ocrResults={ocrResults}
          docTitle={docTitle}
          onSuccess={(m) => pushToast(m, 'success')}
          onError={(m) => pushToast(m, 'error')}
          onClose={() => setActiveModal('none')}
        />
      )}
      {activeModal === 'insert' && hasDoc && (
        <InsertPageModal
          currentPageIndex={currentPageIndex}
          totalPages={pages.length}
          onInsertPages={handleInsertPages}
          onClose={() => setActiveModal('none')}
        />
      )}
      {activeModal === 'organize' && hasDoc && (
        <OrganizeModal
          pages={pages}
          sources={sourcesRef.current}
          ocrResults={ocrResults}
          docTitle={docTitle}
          onReorder={handleReorderPages}
          onRotateSelected={handleRotateSelected}
          onDuplicateSelected={handleDuplicateSelected}
          onDeleteSelected={handleDeleteSelected}
          onOpenInsert={() => setActiveModal('insert')}
          onJumpToPage={(id) => {
            setCurrentPageId(id);
            setSelectedId(null);
            navigate('editor');
          }}
          onSuccess={(m) => pushToast(m, 'success')}
          onClose={() => setActiveModal('none')}
        />
      )}
      {activeModal === 'export' && hasDoc && (
        <ExportModal
          pages={pages}
          sources={sourcesRef.current}
          ocrResults={ocrResults}
          docTitle={docTitle}
          metadata={metadata}
          currentPageIndex={currentPageIndex}
          onSuccess={(m) => {
            logAudit('Exported', docTitle, m).catch(() => undefined);
            pushToast(m, 'success');
          }}
          onError={(m) => pushToast(m, 'error')}
          onClose={() => setActiveModal('none')}
        />
      )}
      {activeModal === 'qr' && hasDoc && (
        <QrBarcodeModal onPlace={handlePlaceQrOrBarcode} onClose={() => setActiveModal('none')} />
      )}

      <ToastStack toasts={toasts} />
    </div>
  );
}
