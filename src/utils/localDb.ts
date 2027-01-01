import type { PageModel, PdfMetadata } from '../types/pdf';

export interface StoredDocRecord {
  id: string;
  name: string;
  sizeBytes: number;
  pageCount: number;
  folderId: string | null;
  starred: boolean;
  deletedAt: number | null;
  createdAt: number;
  updatedAt: number;
  category: string;
  thumbnailDataUrl?: string;
  pages: PageModel[];
  sources: { id: string; bytes: ArrayBuffer }[];
  metadata: PdfMetadata;
}

export interface FolderRecord {
  id: string;
  name: string;
  createdAt: number;
}

export interface AuditEntry {
  id: string;
  action: string;
  detail: string;
  docName: string;
  timestamp: number;
}

const DB_NAME = 'ultimate_pdf_studio_db';
const DB_VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('docs')) {
        db.createObjectStore('docs', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('folders')) {
        db.createObjectStore('folders', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('audit')) {
        db.createObjectStore('audit', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB unavailable'));
  });
  return dbPromise;
}

function txDone<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveLocalDoc(record: StoredDocRecord): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('docs', 'readwrite');
  await txDone(tx.objectStore('docs').put(record));
}

export async function listLocalDocs(): Promise<StoredDocRecord[]> {
  try {
    const db = await openDb();
    const tx = db.transaction('docs', 'readonly');
    const all = (await txDone(tx.objectStore('docs').getAll())) as StoredDocRecord[];
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function getLocalDoc(id: string): Promise<StoredDocRecord | null> {
  const db = await openDb();
  const tx = db.transaction('docs', 'readonly');
  return ((await txDone(tx.objectStore('docs').get(id))) as StoredDocRecord) || null;
}

export async function updateLocalDocMeta(
  id: string,
  patch: Partial<Pick<StoredDocRecord, 'name' | 'starred' | 'folderId' | 'deletedAt' | 'updatedAt' | 'category'>>
): Promise<void> {
  const existing = await getLocalDoc(id);
  if (!existing) return;
  await saveLocalDoc({ ...existing, ...patch, updatedAt: Date.now() });
}

export async function deleteLocalDocPermanent(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('docs', 'readwrite');
  await txDone(tx.objectStore('docs').delete(id));
}

export async function clearAllLocalDocs(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('docs', 'readwrite');
  await txDone(tx.objectStore('docs').clear());
}

export async function listFolders(): Promise<FolderRecord[]> {
  try {
    const db = await openDb();
    const tx = db.transaction('folders', 'readonly');
    const all = (await txDone(tx.objectStore('folders').getAll())) as FolderRecord[];
    return all.sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

export async function saveFolder(folder: FolderRecord): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('folders', 'readwrite');
  await txDone(tx.objectStore('folders').put(folder));
}

export async function deleteFolder(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('folders', 'readwrite');
  await txDone(tx.objectStore('folders').delete(id));
}

export async function appendAuditEntry(entry: AuditEntry): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction('audit', 'readwrite');
    await txDone(tx.objectStore('audit').put(entry));
  } catch {
    // Non-fatal
  }
}

export async function listAuditEntries(limit = 120): Promise<AuditEntry[]> {
  try {
    const db = await openDb();
    const tx = db.transaction('audit', 'readonly');
    const all = (await txDone(tx.objectStore('audit').getAll())) as AuditEntry[];
    return all.sort((a, b) => b.timestamp - a.timestamp).slice(0, limit);
  } catch {
    return [];
  }
}

export async function clearAuditEntries(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('audit', 'readwrite');
  await txDone(tx.objectStore('audit').clear());
}

export async function getStorageEstimate(): Promise<{ usedBytes: number; quotaBytes: number }> {
  try {
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      return { usedBytes: est.usage || 0, quotaBytes: est.quota || 0 };
    }
  } catch {
    // Ignore
  }
  return { usedBytes: 0, quotaBytes: 0 };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
