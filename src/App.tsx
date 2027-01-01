import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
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
import { WelcomeScreen, type EntryWorkflow } from './components/WelcomeScreen';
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
import { ToastStack } from './components/Toast';

const SAVED_SIGS_KEY = 'folio_pdf_saved_signatures_v1';

type ModalType = 'none' | 'new' | 'sign' | 'split' | 'insert' | 'organize' | 'export' | 'merge';

function loadSavedSignatures(): SavedSignature[] {
  try {
    const raw = localStorage.getItem(SAVED_SIGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function App() {
  const sourcesRef = useRef<Map<string, Uint8Array>>(new Map());
  const imageInsertInputRef = useRef<HTMLInputElement>(null);

  const [darkMode, setDarkMode] = useState(false);
  const [docTitle, setDocTitle] = useState('Untitled.pdf');
  const [pages, setPages] = useState<PageModel[]>([]);
  const [currentPageId, setCurrentPageId] = useState<string | null>(null);
  const [metadata, setMetadata] = useState<PdfMetadata>({
    title: '',
    author: '',
    subject: '',
    keywords: '',
  });

  // Undo / Redo history (stores lightweight page metadata + annotation snapshots)
  const [past, setPast] = useState<DocSnapshot[]>([]);
  const [future, setFuture] = useState<DocSnapshot[]>([]);

  // Studio UI state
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
    color: '#c94a29',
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

  // Saved signatures (localStorage only — never sent to any server)
  const [savedSignatures, setSavedSignatures] = useState<SavedSignature[]>(loadSavedSignatures);

  // Toasts
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const pushToast = useCallback((text: string, kind: ToastMessage['kind'] = 'info') => {
    const id = uid('toast');
    setToasts((prev) => [...prev.slice(-3), { id, kind, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem(SAVED_SIGS_KEY, JSON.stringify(savedSignatures));
    } catch {
      // Ignore storage quota errors
    }
  }, [savedSignatures]);

  const currentPageIndex = useMemo(() => {
    if (pages.length === 0) return 0;
    const idx = pages.findIndex((p) => p.id === currentPageId);
    return idx >= 0 ? idx : 0;
  }, [pages, currentPageId]);

  const currentPage = pages[currentPageIndex] ?? null;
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
      intent: EntryWorkflow = 'edit'
    ) => {
      clearPdfCache();
      sourcesRef.current = newSources;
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
      setActiveTool(intent === 'edit' && hasEmbeddedPdf ? 'editText' : 'select');
      setZoom(1);

      // Jump straight into the user's selected standalone workflow!
      if (intent === 'split') setActiveModal('split');
      else if (intent === 'insert') setActiveModal('insert');
      else if (intent === 'organize') setActiveModal('organize');
      else if (intent === 'sign') setActiveModal('sign');
      else if (intent === 'export') setActiveModal('export');
      else if (intent === 'ocr') {
        setShowInspector(true);
        setInspectorTab('ocr');
        setActiveModal('none');
      } else {
        setActiveModal('none');
      }
    },
    []
  );

  const handleCloseAndClear = useCallback(() => {
    clearPdfCache();
    sourcesRef.current = new Map();
    setPages([]);
    setCurrentPageId(null);
    setPast([]);
    setFuture([]);
    setOcrResults({});
    setShowOcrBoxes(false);
    setSelectedId(null);
    setActiveModal('none');
    setDocTitle('Untitled.pdf');
    pushToast('Document closed and cleared from browser memory.', 'info');
  }, [pushToast]);

  const handleOpenFilesWithIntent = useCallback(
    async (fileList: FileList | File[], intent: EntryWorkflow) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;
      try {
        const srcMap = new Map<string, Uint8Array>();
        const combinedPages: PageModel[] = [];
        let firstMeta: Partial<PdfMetadata> = {};
        let title = files[0].name;

        for (const file of files) {
          const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
          const isImage = file.type.startsWith('image/');
          if (isPdf) {
            const bytes = await readFileBytes(file);
            const srcId = uid('src');
            srcMap.set(srcId, bytes);
            const loaded = await loadPdfSource(srcId, bytes, file.name);
            if (combinedPages.length === 0) firstMeta = loaded.metadata;
            combinedPages.push(...loaded.pages);
          } else if (isImage) {
            const rawUrl = await readFileDataUrl(file);
            const mime = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
            const png = mime === 'image/png' ? { dataUrl: rawUrl } : await processImageToPng(rawUrl);
            const imgPage = await createImagePageModel(png.dataUrl, 'image/png', 'a4');
            combinedPages.push(imgPage);
          }
        }

        if (combinedPages.length === 0) {
          pushToast('Please select valid PDF or image files (PNG, JPG, WebP).', 'error');
          return;
        }
        if (files.length > 1) {
          title = `${files[0].name.replace(/\.(pdf|png|jpe?g|webp)$/i, '')}_merged.pdf`;
        } else if (!title.toLowerCase().endsWith('.pdf')) {
          title = ensurePdfExt(title.replace(/\.(png|jpe?g|webp)$/i, ''));
        }

        applyNewDocument(title, srcMap, combinedPages, firstMeta, intent);
        pushToast(`Opened locally (${combinedPages.length} page${combinedPages.length === 1 ? '' : 's'}) — zero cloud upload.`, 'success');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Could not open file.', 'error');
      }
    },
    [applyNewDocument, pushToast]
  );

  const handleTrySample = useCallback(async () => {
    setLoadingSample(true);
    try {
      const bytes = await generateSamplePdfBytes();
      const srcId = uid('sample');
      const map = new Map<string, Uint8Array>([[srcId, bytes]]);
      const loaded = await loadPdfSource(srcId, bytes, 'Sample Agreement');
      applyNewDocument('Product_Launch_Agreement_Sample.pdf', map, loaded.pages, loaded.metadata, 'edit');
      pushToast('Loaded 3-page sample PDF in local memory.', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not generate sample PDF.', 'error');
    } finally {
      setLoadingSample(false);
    }
  }, [applyNewDocument, pushToast]);

  const handleCreateTemplate = useCallback(
    async (template: DocTemplateType, size: PageSizeKey, orientation: 'portrait' | 'landscape') => {
      try {
        const res = await createTemplateDocument(template, size, orientation);
        const map = new Map<string, Uint8Array>();
        if (res.bytes) map.set(res.sourceId, res.bytes);
        applyNewDocument(ensurePdfExt(res.title), map, res.pages, { title: res.title }, 'edit');
        pushToast(`Created "${res.title}" — ready to write and export.`, 'success');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Could not create document.', 'error');
      }
    },
    [applyNewDocument, pushToast]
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

  // Annotation mutations
  const handleAddAnnotation = useCallback(
    (item: AnnotationItem, shouldCommit = true) => {
      if (!currentPage) return;
      if (shouldCommit) commitHistory(pages, currentPageId);
      setPages((prev) =>
        prev.map((p) =>
          p.id === currentPage.id ? { ...p, annotations: [...p.annotations, item] } : p
        )
      );
    },
    [currentPage, pages, currentPageId, commitHistory]
  );

  const handleUpdateAnnotation = useCallback(
    (id: string, patch: Partial<AnnotationItem>, shouldCommit = false) => {
      if (shouldCommit) commitHistory(pages, currentPageId);
      setPages((prev) =>
        prev.map((p) => {
          const exists = p.annotations.some((a) => a.id === id);
          if (!exists) return p;
          return {
            ...p,
            annotations: p.annotations.map((a) => (a.id === id ? ({ ...a, ...patch } as AnnotationItem) : a)),
          };
        })
      );
    },
    [pages, currentPageId, commitHistory]
  );

  const handleDeleteAnnotation = useCallback(
    (id: string) => {
      commitHistory(pages, currentPageId);
      setPages((prev) =>
        prev.map((p) => ({
          ...p,
          annotations: p.annotations.filter((a) => a.id !== id),
        }))
      );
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
      setPages((prev) =>
        prev.map((p) =>
          p.id === currentPage.id ? { ...p, annotations: [...p.annotations, clone] } : p
        )
      );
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
      pushToast('Page duplicated.', 'info');
    },
    [pages, currentPageId, commitHistory, pushToast]
  );

  const handleDeletePage = useCallback(
    (pageId: string) => {
      if (pages.length <= 1) return;
      commitHistory(pages, currentPageId);
      const idx = pages.findIndex((p) => p.id === pageId);
      const nextPages = pages.filter((p) => p.id !== pageId);
      setPages(nextPages);
      if (currentPageId === pageId) {
        setCurrentPageId(nextPages[Math.min(idx, nextPages.length - 1)]?.id ?? null);
      }
      pushToast('Page deleted.', 'info');
    },
    [pages, currentPageId, commitHistory, pushToast]
  );

  const handleInsertPages = useCallback(
    (newPages: PageModel[], atIndex: number, newSource?: { id: string; bytes: Uint8Array }) => {
      if (newSource) {
        sourcesRef.current.set(newSource.id, newSource.bytes);
      }
      commitHistory(pages, currentPageId);
      setPages((prev) => {
        const next = [...prev];
        next.splice(Math.max(0, Math.min(atIndex, next.length)), 0, ...newPages);
        return next;
      });
      if (newPages[0]) setCurrentPageId(newPages[0].id);
      pushToast(`Inserted ${newPages.length} page${newPages.length === 1 ? '' : 's'}.`, 'success');
    },
    [pages, currentPageId, commitHistory, pushToast]
  );

  // Batch organize actions
  const handleRotateSelected = (ids: string[], delta: number) => {
    commitHistory(pages, currentPageId);
    const set = new Set(ids);
    setPages((prev) =>
      prev.map((p) =>
        set.has(p.id) ? { ...p, userRotation: (((p.userRotation + delta) % 360) + 360) % 360 } : p
      )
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
    pushToast(`Duplicated ${ids.length} page(s).`, 'info');
  };

  const handleDeleteSelected = (ids: string[]) => {
    const set = new Set(ids);
    const remaining = pages.filter((p) => !set.has(p.id));
    if (remaining.length === 0) return;
    commitHistory(pages, currentPageId);
    setPages(remaining);
    if (currentPageId && set.has(currentPageId)) {
      setCurrentPageId(remaining[0].id);
    }
    pushToast(`Deleted ${ids.length} page(s).`, 'info');
  };

  // Signature apply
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
    pushToast('Signature placed — drag or resize to position.', 'success');
  };

  // Insert inline image annotation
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

  // OCR actions
  const handleRunOcr = async (targetPages: PageModel[]) => {
    if (targetPages.length === 0) return;
    setOcrBusy(true);
    setShowInspector(true);
    setInspectorTab('ocr');
    setOcrProgress({ stage: 'Preparing OCR...', progress: 0.04, pageIndex: 0, totalPages: targetPages.length });
    try {
      const results = await runOcrOnPages(targetPages, sourcesRef.current, ocrLang, setOcrProgress);
      setOcrResults((prev) => {
        const next = { ...prev };
        for (const r of results) next[r.pageId] = r;
        return next;
      });
      pushToast(`OCR finished on ${results.length} page${results.length === 1 ? '' : 's'}.`, 'success');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? `OCR error: ${err.message}`
          : 'OCR could not download language data. Try "Read Embedded Text" or check connectivity.',
        'error'
      );
    } finally {
      setOcrBusy(false);
    }
  };

  const handleExtractNativeText = async () => {
    if (!currentPage) return;
    try {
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
    } catch {
      pushToast('Could not extract embedded text.', 'error');
    }
  };

  const handlePrint = async () => {
    if (pages.length === 0) return;
    try {
      const bytes = await buildExportPdfBytes(pages, sourcesRef.current, ocrResults, {
        filename: docTitle,
        flattenForms: false,
        includeOcrLayer: true,
        includeNotesAsStamps: false,
        pageRange: '',
        watermarkEnabled: false,
        watermarkText: '',
        watermarkColor: '#c94a29',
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
    } catch {
      pushToast('Could not prepare document for printing.', 'error');
    }
  };

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (pages.length === 0) return;
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (inInput) return;
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        if (inInput) return;
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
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

      if (activeModal !== 'none') return;

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedId) {
          e.preventDefault();
          handleDeleteAnnotation(selectedId);
        }
      } else if (e.key.toLowerCase() === 'v') setActiveTool('select');
      else if (e.key.toLowerCase() === 'e') setActiveTool('editText');
      else if (e.key.toLowerCase() === 't') setActiveTool('text');
      else if (e.key.toLowerCase() === 'd') setActiveTool('draw');
      else if (e.key.toLowerCase() === 'h') setActiveTool('highlight');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pages.length, selectedId, activeModal, handleUndo, handleRedo, handleDeleteAnnotation]);

  // Global drag-and-drop overlay when document is open
  const hasDoc = pages.length > 0 && currentPage !== null;

  return (
    <div
      className="app-shell"
      onDragOver={(e) => {
        if (!hasDoc) return;
        e.preventDefault();
        setGlobalDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setGlobalDragging(false);
      }}
      onDrop={(e) => {
        if (!hasDoc) return;
        e.preventDefault();
        setGlobalDragging(false);
        if (e.dataTransfer.files.length > 0) {
          handleOpenFilesWithIntent(e.dataTransfer.files, 'edit');
        }
      }}
    >
      {!hasDoc ? (
        <WelcomeScreen
          darkMode={darkMode}
          onToggleTheme={() => setDarkMode((d) => !d)}
          onOpenFilesWithIntent={handleOpenFilesWithIntent}
          onOpenNewDoc={() => setActiveModal('new')}
          onOpenMerge={() => setActiveModal('merge')}
          onTrySample={handleTrySample}
          loadingSample={loadingSample}
        />
      ) : (
        <>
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
            onGoHome={handleCloseAndClear}
            onCloseAndClear={handleCloseAndClear}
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
                  setOcrResults((prev) => ({
                    ...prev,
                    [pageId]: { ...prev[pageId], text },
                  }))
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
                  pushToast('Inserted OCR text as editable text box.', 'success');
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
        </>
      )}

      {/* Global Drag Overlay */}
      {globalDragging && (
        <div className="global-drop-overlay">
          <div className="global-drop-card">
            <Upload size={32} color="var(--accent)" />
            <h3 style={{ margin: '8px 0 4px' }}>Drop to open in local memory</h3>
            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)' }}>
              Files are opened purely in your browser — never uploaded.
            </p>
          </div>
        </div>
      )}

      {/* Hidden Image Annotation Picker */}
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

      {/* Modals */}
      {activeModal === 'new' && (
        <NewDocModal onCreate={handleCreateTemplate} onClose={() => setActiveModal('none')} />
      )}

      {activeModal === 'merge' && (
        <MergeModal
          onOpenInEditor={(title, srcMap, mergedPages) =>
            applyNewDocument(title, srcMap, mergedPages, { title }, 'edit')
          }
          onSuccess={(m) => pushToast(m, 'success')}
          onError={(m) => pushToast(m, 'error')}
          onClose={() => setActiveModal('none')}
        />
      )}

      {activeModal === 'sign' && hasDoc && (
        <SignModal
          savedSignatures={savedSignatures}
          onSaveSignature={(sig) => setSavedSignatures((prev) => [sig, ...prev.slice(0, 7)])}
          onDeleteSavedSignature={(id) =>
            setSavedSignatures((prev) => prev.filter((s) => s.id !== id))
          }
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
          onSuccess={(m) => pushToast(m, 'success')}
          onError={(m) => pushToast(m, 'error')}
          onClose={() => setActiveModal('none')}
        />
      )}

      <ToastStack toasts={toasts} />
    </div>
  );
}
