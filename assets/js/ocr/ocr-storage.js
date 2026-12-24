/**
 * Med Atlas Hub — OCR Markdown-Only IndexedDB Storage & Checkpoint Manager
 *
 * STRICT POLICY (Phase 6 — Markdown-Only Storage):
 * - NEVER stores original PDFs, Blobs, Files, ArrayBuffers, Uint8Arrays,
 *   Base64 PDFs, full-page images, or searchable PDFs.
 * - ONLY stores UTF-8 Markdown text and minimal operational metadata/checkpoints.
 */

const DB_NAME = 'med-atlas-ocr-v1';
const DB_VERSION = 1;
const STORE_DOCS = 'documents';
const STORE_CHECKPOINTS = 'checkpoints';

export const OCR_STATES = Object.freeze({
  PENDING: 'PENDING',
  PROCESSING: 'PROCESSING',
  OCR_COMPLETED: 'OCR_COMPLETED',
  READY_TO_SYNC: 'READY_TO_SYNC',
  SYNCING: 'SYNCING',
  SYNCED: 'SYNCED',
  INDEXING: 'INDEXING',
  VERIFIED: 'VERIFIED',
  NEEDS_REVIEW: 'NEEDS_REVIEW',
  FAILED: 'FAILED',
});

const FORBIDDEN_DATA_PREFIXES = [
  'data:application/pdf',
  'data:image/png;base64,',
  'data:image/jpeg;base64,',
  'data:image/webp;base64,',
  '%PDF-',
];

/**
 * Runtime guard enforcing Phase 6 (Markdown-Only Storage).
 * Throws if any binary PDF/image payload attempts to enter IndexedDB.
 */
export function assertMarkdownOnlyPayload(value, path = 'root') {
  if (value === null || value === undefined) return;
  if (typeof Blob !== 'undefined' && value instanceof Blob) {
    throw new Error(`[MarkdownOnlyGuard] Forbidden Blob at ${path}`);
  }
  if (typeof File !== 'undefined' && value instanceof File) {
    throw new Error(`[MarkdownOnlyGuard] Forbidden File at ${path}`);
  }
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
    throw new Error(`[MarkdownOnlyGuard] Forbidden binary buffer at ${path}`);
  }
  if (typeof value === 'string') {
    const head = value.slice(0, 64);
    for (const prefix of FORBIDDEN_DATA_PREFIXES) {
      if (head.startsWith(prefix)) {
        throw new Error(`[MarkdownOnlyGuard] Forbidden binary/data-URI payload (${prefix}) at ${path}`);
      }
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      assertMarkdownOnlyPayload(value[i], `${path}[${i}]`);
    }
    return;
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      assertMarkdownOnlyPayload(v, `${path}.${k}`);
    }
  }
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB không khả dụng trên trình duyệt này.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_DOCS)) {
        const docs = db.createObjectStore(STORE_DOCS, { keyPath: 'documentId' });
        docs.createIndex('by_subject', 'subjectId', { unique: false });
        docs.createIndex('by_fingerprint', 'fingerprint', { unique: false });
        docs.createIndex('by_notebook', 'notebookId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_CHECKPOINTS)) {
        const ckpts = db.createObjectStore(STORE_CHECKPOINTS, { keyPath: 'documentId' });
        ckpts.createIndex('by_fingerprint', 'fingerprint', { unique: false });
        ckpts.createIndex('by_subject', 'subjectId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Không mở được IndexedDB OCR.'));
  });
}

async function withStore(storeName, mode, fn) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let result;
    try {
      result = fn(store);
    } catch (err) {
      reject(err);
      return;
    }
    if (result && typeof result.onsuccess !== 'undefined') {
      result.onsuccess = () => resolve(result.result);
      result.onerror = () => reject(result.error);
    } else {
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
    }
  });
}

export class OcrStorage {
  async saveDocument(record) {
    const clean = {
      documentId: String(record.documentId),
      fingerprint: String(record.fingerprint || ''),
      contentHash: String(record.contentHash || ''),
      sourceFile: String(record.sourceFile || ''),
      outputFilename: String(record.outputFilename || ''),
      subjectId: String(record.subjectId || ''),
      notebookId: record.notebookId ? String(record.notebookId) : null,
      notebookUrl: record.notebookUrl ? String(record.notebookUrl) : null,
      status: String(record.status || OCR_STATES.OCR_COMPLETED),
      syncStatus: String(record.syncStatus || OCR_STATES.READY_TO_SYNC),
      syncEvidence: record.syncEvidence ? String(record.syncEvidence) : '',
      syncError: record.syncError ? String(record.syncError) : '',
      totalPages: Number(record.totalPages || 0),
      completedPages: Number(record.completedPages || 0),
      failedPages: Array.isArray(record.failedPages) ? record.failedPages.map(Number) : [],
      needsReviewCount: Number(record.needsReviewCount || 0),
      imagePendingCount: Number(record.imagePendingCount || 0),
      extractionMethod: String(record.extractionMethod || 'hybrid'),
      markdown: String(record.markdown || ''),
      version: Number(record.version || 1),
      createdAt: record.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      syncedAt: record.syncedAt || null,
    };
    assertMarkdownOnlyPayload(clean, 'document');
    await withStore(STORE_DOCS, 'readwrite', (s) => s.put(clean));
    return clean;
  }

  async getDocument(documentId) {
    return withStore(STORE_DOCS, 'readonly', (s) => s.get(String(documentId)));
  }

  async listDocumentsBySubject(subjectId) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_DOCS, 'readonly');
      const idx = tx.objectStore(STORE_DOCS).index('by_subject');
      const req = idx.getAll(String(subjectId));
      req.onsuccess = () => {
        const items = (req.result || []).sort((a, b) =>
          (b.updatedAt || '').localeCompare(a.updatedAt || '')
        );
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async findDocumentByFingerprint(fingerprint, subjectId = null) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_DOCS, 'readonly');
      const idx = tx.objectStore(STORE_DOCS).index('by_fingerprint');
      const req = idx.getAll(String(fingerprint));
      req.onsuccess = () => {
        const all = req.result || [];
        const match = subjectId
          ? all.find((d) => d.subjectId === subjectId)
          : all[0];
        resolve(match || null);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async deleteDocument(documentId) {
    await withStore(STORE_DOCS, 'readwrite', (s) => s.delete(String(documentId)));
    await this.deleteCheckpoint(documentId);
  }

  async saveCheckpoint(ckpt) {
    const clean = {
      documentId: String(ckpt.documentId),
      fingerprint: String(ckpt.fingerprint || ''),
      sourceFile: String(ckpt.sourceFile || ''),
      subjectId: String(ckpt.subjectId || ''),
      totalPages: Number(ckpt.totalPages || 0),
      completedPages: Array.isArray(ckpt.completedPages) ? ckpt.completedPages.map(Number) : [],
      pageEntries: Array.isArray(ckpt.pageEntries)
        ? ckpt.pageEntries.map((p) => ({
            pageNum: Number(p.pageNum),
            classification: String(p.classification || 'UNCERTAIN'),
            printedPage: p.printedPage ? String(p.printedPage) : null,
            markdown: String(p.markdown || ''),
            needsReviewCount: Number(p.needsReviewCount || 0),
            imagePendingCount: Number(p.imagePendingCount || 0),
            method: String(p.method || 'native'),
          }))
        : [],
      failedPages: Array.isArray(ckpt.failedPages)
        ? ckpt.failedPages.map((f) => ({
            pageNum: Number(f.pageNum),
            reason: String(f.reason || 'Lỗi không xác định'),
          }))
        : [],
      status: String(ckpt.status || OCR_STATES.PROCESSING),
      updatedAt: new Date().toISOString(),
    };
    assertMarkdownOnlyPayload(clean, 'checkpoint');
    await withStore(STORE_CHECKPOINTS, 'readwrite', (s) => s.put(clean));
    return clean;
  }

  async getCheckpointByFingerprint(fingerprint, subjectId) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_CHECKPOINTS, 'readonly');
      const idx = tx.objectStore(STORE_CHECKPOINTS).index('by_fingerprint');
      const req = idx.getAll(String(fingerprint));
      req.onsuccess = () => {
        const all = req.result || [];
        const match = all.find((c) => !subjectId || c.subjectId === subjectId);
        resolve(match || null);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async deleteCheckpoint(documentId) {
    try {
      await withStore(STORE_CHECKPOINTS, 'readwrite', (s) => s.delete(String(documentId)));
    } catch (_) {}
  }

  /**
   * Audit helper for T08: verifies zero PDF/binary payloads exist in IndexedDB & localStorage.
   */
  async auditZeroPdfStorage() {
    const db = await openDatabase();
    const readAll = (name) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(name, 'readonly');
        const req = tx.objectStore(name).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    const [docs, ckpts] = await Promise.all([readAll(STORE_DOCS), readAll(STORE_CHECKPOINTS)]);
    assertMarkdownOnlyPayload(docs, 'idb.documents');
    assertMarkdownOnlyPayload(ckpts, 'idb.checkpoints');
    if (typeof localStorage !== 'undefined') {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        const v = localStorage.getItem(k);
        assertMarkdownOnlyPayload(v, `localStorage.${k}`);
      }
    }
    return { ok: true, documentsChecked: docs.length, checkpointsChecked: ckpts.length };
  }
}

export const ocrStorage = new OcrStorage();
