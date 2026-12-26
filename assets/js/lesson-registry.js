/* ==========================================================================
   Med Atlas Hub — A03-G.1 Local Lesson Registry, Versioning & IndexedDB v2
   - Reuses existing IndexedDB ("MedAtlasQuestionBankDB") with safe v1 -> v2
     migration (zero data loss to existing stores).
   - Stores: local_lessons, lesson_revisions, local_subjects, import_history,
     orphaned_personal_data.
   - Supports atomic commit with read-back verification, rollback, multi-tab
     BroadcastChannel sync, and Static + Local Catalog Merge.
   ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MedAtlasLessonRegistry = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DB_NAME = 'MedAtlasQuestionBankDB';
  const DB_VERSION = 3;

  // Existing v1 stores (MUST be preserved untouched)
  const STORE_QB_INDEX = 'lesson_question_index';
  const STORE_QB_STATE = 'personal_learning_state';
  const STORE_QB_PERSONAL = 'personal_questions';

  // Existing v2 stores for A03-G.1 (MUST be preserved untouched)
  const STORE_LESSONS = 'local_lessons';
  const STORE_REVISIONS = 'lesson_revisions';
  const STORE_SUBJECTS = 'local_subjects';
  const STORE_HISTORY = 'import_history';
  const STORE_ORPHANS = 'orphaned_personal_data';

  // New v3 stores for A03-G.4 (Bridge Inbox) & A03-G.5 (GitHub Cross-Device Sync)
  const STORE_BRIDGE_INBOX = 'bridge_inbox';
  const STORE_SYNC_QUEUE = 'sync_queue';
  const STORE_SYNC_META = 'sync_meta';
  const STORE_TOMBSTONES = 'lesson_tombstones';

  const MAX_HISTORY_ENTRIES = 200;
  const BC_CHANNEL_NAME = 'med-atlas-lesson-registry-v1';

  function nowIso() {
    return new Date().toISOString();
  }

  function genId(prefix = 'imp') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function lessonKey(subjectId, lessonId) {
    return `${String(subjectId || '').trim()}::${String(lessonId || '').trim()}`;
  }

  function revisionKey(subjectId, lessonId, revision) {
    return `${lessonKey(subjectId, lessonId)}::r${revision}`;
  }

  class LessonRegistry {
    constructor() {
      this._dbPromise = null;
      this._db = null;
      this._hydrated = false;
      this._lessons = new Map();       // key -> lesson record
      this._revisions = new Map();     // revKey -> revision snapshot
      this._subjects = new Map();      // subject_id -> custom subject
      this._history = [];              // newest first
      this._orphans = new Map();       // id -> orphan record
      this._tombstones = new Map();    // lessonKey -> tombstone record
      this._listeners = new Set();
      this._bc = null;
      this._initBroadcastChannel();
    }

    _initBroadcastChannel() {
      if (typeof BroadcastChannel === 'undefined') return;
      try {
        this._bc = new BroadcastChannel(BC_CHANNEL_NAME);
        this._bc.onmessage = (ev) => {
          const msg = ev?.data;
          if (!msg || !msg.type) return;
          if (msg.type === 'LESSON_UPDATED' || msg.type === 'SUBJECT_ADDED' || msg.type === 'LESSON_ROLLED_BACK') {
            this.hydrate(true).then(() => {
              this._emit({ ...msg, fromOtherTab: true });
            });
          }
        };
      } catch (_) {
        this._bc = null;
      }
    }

    _broadcast(msg) {
      try {
        if (this._bc) this._bc.postMessage(msg);
      } catch (_) {}
    }

    subscribe(fn) {
      this._listeners.add(fn);
      return () => this._listeners.delete(fn);
    }

    _emit(event) {
      for (const fn of this._listeners) {
        try { fn(event); } catch (_) {}
      }
    }

    isIndexedDbAvailable() {
      return typeof indexedDB !== 'undefined';
    }

    async checkStorageQuota(estimatedBytes = 0) {
      if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.estimate === 'function') {
        try {
          const est = await navigator.storage.estimate();
          const quota = est.quota || 0;
          const usage = est.usage || 0;
          const remaining = Math.max(0, quota - usage);
          return {
            supported: true,
            quota,
            usage,
            remaining,
            enough: quota === 0 || remaining > estimatedBytes + 256 * 1024,
          };
        } catch (_) {}
      }
      return { supported: false, quota: 0, usage: 0, remaining: 0, enough: true };
    }

    async openDB() {
      if (!this.isIndexedDbAvailable()) {
        const err = new Error('Trình duyệt hiện không hỗ trợ IndexedDB để lưu bài bền vững.');
        err.code = 'IDB_UNAVAILABLE';
        throw err;
      }
      if (this._dbPromise) return this._dbPromise;
      this._dbPromise = new Promise((resolve, reject) => {
        try {
          const req = indexedDB.open(DB_NAME, DB_VERSION);
          req.onupgradeneeded = (e) => {
            const db = e.target.result;
            // Preserve v1 stores if creating fresh DB
            if (!db.objectStoreNames.contains(STORE_QB_INDEX)) db.createObjectStore(STORE_QB_INDEX, { keyPath: 'key' });
            if (!db.objectStoreNames.contains(STORE_QB_STATE)) db.createObjectStore(STORE_QB_STATE, { keyPath: 'key' });
            if (!db.objectStoreNames.contains(STORE_QB_PERSONAL)) db.createObjectStore(STORE_QB_PERSONAL, { keyPath: 'key' });
            // Create v2 stores
            if (!db.objectStoreNames.contains(STORE_LESSONS)) db.createObjectStore(STORE_LESSONS, { keyPath: 'key' });
            if (!db.objectStoreNames.contains(STORE_REVISIONS)) db.createObjectStore(STORE_REVISIONS, { keyPath: 'key' });
            if (!db.objectStoreNames.contains(STORE_SUBJECTS)) db.createObjectStore(STORE_SUBJECTS, { keyPath: 'id' });
            if (!db.objectStoreNames.contains(STORE_HISTORY)) db.createObjectStore(STORE_HISTORY, { keyPath: 'id' });
            if (!db.objectStoreNames.contains(STORE_ORPHANS)) db.createObjectStore(STORE_ORPHANS, { keyPath: 'id' });
            // Create v3 stores (A03-G.4 & A03-G.5)
            if (!db.objectStoreNames.contains(STORE_BRIDGE_INBOX)) db.createObjectStore(STORE_BRIDGE_INBOX, { keyPath: 'id' });
            if (!db.objectStoreNames.contains(STORE_SYNC_QUEUE)) db.createObjectStore(STORE_SYNC_QUEUE, { keyPath: 'id' });
            if (!db.objectStoreNames.contains(STORE_SYNC_META)) db.createObjectStore(STORE_SYNC_META, { keyPath: 'key' });
            if (!db.objectStoreNames.contains(STORE_TOMBSTONES)) db.createObjectStore(STORE_TOMBSTONES, { keyPath: 'key' });
          };
          req.onblocked = () => {
            const err = new Error('Cơ sở dữ liệu đang bị khóa bởi tab khác. Hãy đóng hoặc tải lại tab cũ.');
            err.code = 'IDB_BLOCKED';
            reject(err);
          };
          req.onsuccess = () => {
            const db = req.result;
            db.onversionchange = () => {
              db.close();
              this._db = null;
              this._dbPromise = null;
            };
            this._db = db;
            resolve(db);
          };
          req.onerror = () => {
            this._dbPromise = null;
            const err = req.error || new Error('Không thể mở IndexedDB.');
            reject(err);
          };
        } catch (ex) {
          this._dbPromise = null;
          reject(ex);
        }
      });
      return this._dbPromise;
    }

    async _getAll(storeName) {
      const db = await this.openDB();
      return new Promise((resolve, reject) => {
        try {
          const tx = db.transaction(storeName, 'readonly');
          const req = tx.objectStore(storeName).getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => reject(req.error || new Error(`Read error on ${storeName}`));
        } catch (err) {
          reject(err);
        }
      });
    }

    async hydrate(force = false) {
      if (this._hydrated && !force) return this;
      if (!this.isIndexedDbAvailable()) {
        this._hydrated = true;
        return this;
      }
      try {
        const [lessons, revisions, subjects, history, orphans, tombstones] = await Promise.all([
          this._getAll(STORE_LESSONS),
          this._getAll(STORE_REVISIONS),
          this._getAll(STORE_SUBJECTS),
          this._getAll(STORE_HISTORY),
          this._getAll(STORE_ORPHANS),
          this._getAll(STORE_TOMBSTONES).catch(() => []),
        ]);
        this._lessons.clear();
        for (const l of lessons) this._lessons.set(l.key, l);
        this._revisions.clear();
        for (const r of revisions) this._revisions.set(r.key, r);
        this._subjects.clear();
        for (const s of subjects) this._subjects.set(s.id, s);
        this._history = history.sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));
        this._orphans.clear();
        for (const o of orphans) this._orphans.set(o.id, o);
        this._tombstones.clear();
        for (const t of tombstones) this._tombstones.set(t.key, t);
        this._hydrated = true;
      } catch (err) {
        console.warn('[LessonRegistry] hydrate warning:', err);
      }
      return this;
    }

    // --- Queries ---
    getLesson(subjectId, lessonId) {
      return this._lessons.get(lessonKey(subjectId, lessonId)) || null;
    }

    getAllLessons() {
      return Array.from(this._lessons.values());
    }

    getLessonsBySubject(subjectId) {
      return this.getAllLessons().filter((l) => l.subject_id === subjectId);
    }

    findLessonByContentHash(contentHash, excludeKey = null) {
      if (!contentHash) return null;
      return this.getAllLessons().find((l) => l.content_hash === contentHash && l.key !== excludeKey) || null;
    }

    findLessonByRequestId(requestId) {
      if (!requestId) return null;
      return this.getAllLessons().find((l) => l.request_id === requestId) || null;
    }

    getRevisions(subjectId, lessonId) {
      const prefix = `${lessonKey(subjectId, lessonId)}::r`;
      return Array.from(this._revisions.values())
        .filter((r) => r.key.startsWith(prefix))
        .sort((a, b) => (b.revision || 0) - (a.revision || 0));
    }

    getSubject(subjectId) {
      return this._subjects.get(subjectId) || null;
    }

    getAllCustomSubjects() {
      return Array.from(this._subjects.values());
    }

    getImportHistory(limit = 50) {
      return this._history.slice(0, limit);
    }

    getOrphanedData(subjectId = null, lessonId = null) {
      const all = Array.from(this._orphans.values());
      return all.filter((o) => {
        if (subjectId && o.subject_id !== subjectId) return false;
        if (lessonId && o.lesson_id !== lessonId) return false;
        return true;
      });
    }

    // --- Generic v3 Store Helpers (Bridge Inbox, Sync Queue, Sync Meta, Tombstones) ---
    async getAllStoreRecords(storeName) {
      if (!this.isIndexedDbAvailable()) return [];
      try {
        return await this._getAll(storeName);
      } catch (_) {
        return [];
      }
    }

    async getStoreRecord(storeName, key) {
      if (!this.isIndexedDbAvailable()) return null;
      const db = await this.openDB();
      return new Promise((resolve, reject) => {
        try {
          const tx = db.transaction(storeName, 'readonly');
          const req = tx.objectStore(storeName).get(key);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => reject(req.error);
        } catch (err) {
          reject(err);
        }
      });
    }

    async putStoreRecord(storeName, record) {
      if (!this.isIndexedDbAvailable()) return record;
      const db = await this.openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(record);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error || new Error(`Write error on ${storeName}`));
        tx.onabort = () => reject(tx.error || new Error(`Transaction aborted on ${storeName}`));
      });
      return record;
    }

    async deleteStoreRecord(storeName, key) {
      if (!this.isIndexedDbAvailable()) return true;
      const db = await this.openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error || new Error(`Delete error on ${storeName}`));
      });
      return true;
    }

    // --- Sync Metadata & Soft Delete / Tombstone Support (A03-G.5) ---
    getTombstone(subjectId, lessonId) {
      return this._tombstones.get(lessonKey(subjectId, lessonId)) || null;
    }

    getTombstones() {
      return Array.from(this._tombstones.values());
    }

    async updateLessonSyncMeta(subjectId, lessonId, patch = {}) {
      const k = lessonKey(subjectId, lessonId);
      const cur = this._lessons.get(k);
      if (!cur) return null;
      const updated = {
        ...cur,
        ...patch,
        key: k,
      };
      if (this.isIndexedDbAvailable()) {
        await this.putStoreRecord(STORE_LESSONS, updated);
      }
      this._lessons.set(k, updated);
      this._emit({ type: 'LESSON_SYNC_META_UPDATED', record: updated });
      return updated;
    }

    async upsertRevisionSnapshot(revRecord) {
      if (!revRecord || !revRecord.key) return null;
      if (this.isIndexedDbAvailable()) {
        await this.putStoreRecord(STORE_REVISIONS, revRecord);
      }
      this._revisions.set(revRecord.key, revRecord);
      return revRecord;
    }

    async softDeleteLesson(subjectId, lessonId, { reason = 'USER_DELETE', deletedByDevice = null, syncStatus = 'PENDING_SYNC' } = {}) {
      const k = lessonKey(subjectId, lessonId);
      const cur = this._lessons.get(k);
      const tomb = {
        key: k,
        subject_id: subjectId,
        lesson_id: lessonId,
        title: cur?.title || lessonId,
        deleted_at: nowIso(),
        deleted_revision: cur?.revision || 0,
        last_content_hash: cur?.content_hash || null,
        reason,
        deleted_by_device: deletedByDevice,
        sync_status: syncStatus,
        restored: false,
      };
      if (this.isIndexedDbAvailable()) {
        const db = await this.openDB();
        await new Promise((resolve, reject) => {
          const tx = db.transaction([STORE_LESSONS, STORE_TOMBSTONES], 'readwrite');
          if (cur) {
            tx.objectStore(STORE_LESSONS).put({
              ...cur,
              deleted: true,
              deleted_at: tomb.deleted_at,
              sync_status: syncStatus,
            });
          }
          tx.objectStore(STORE_TOMBSTONES).put(tomb);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => reject(tx.error || new Error('Soft delete error'));
        });
      }
      if (cur) {
        this._lessons.set(k, { ...cur, deleted: true, deleted_at: tomb.deleted_at, sync_status: syncStatus });
      }
      this._tombstones.set(k, tomb);
      this._broadcast({ type: 'LESSON_UPDATED', subjectId, lessonId, deleted: true });
      this._emit({ type: 'LESSON_SOFT_DELETED', tombstone: tomb });
      return tomb;
    }

    async restoreDeletedLesson(subjectId, lessonId, { syncStatus = 'PENDING_SYNC' } = {}) {
      const k = lessonKey(subjectId, lessonId);
      const cur = this._lessons.get(k);
      const revs = this.getRevisions(subjectId, lessonId);
      const baseRec = cur || revs[0] || null;
      if (!baseRec) {
        throw new Error('Không tìm thấy dữ liệu bài học để khôi phục.');
      }
      const restored = {
        ...baseRec,
        key: k,
        subject_id: subjectId,
        lesson_id: lessonId,
        deleted: false,
        deleted_at: null,
        restored_at: nowIso(),
        revision: (cur?.revision || baseRec.revision || 1) + 1,
        parent_revision: cur?.revision ?? baseRec.revision ?? null,
        sync_status: syncStatus,
        updated_at: nowIso(),
      };
      if (this.isIndexedDbAvailable()) {
        const db = await this.openDB();
        await new Promise((resolve, reject) => {
          const tx = db.transaction([STORE_LESSONS, STORE_TOMBSTONES], 'readwrite');
          tx.objectStore(STORE_LESSONS).put(restored);
          tx.objectStore(STORE_TOMBSTONES).delete(k);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => reject(tx.error || new Error('Restore lesson error'));
        });
      }
      this._lessons.set(k, restored);
      this._tombstones.delete(k);
      this._broadcast({ type: 'LESSON_UPDATED', subjectId, lessonId, restored: true });
      this._emit({ type: 'LESSON_RESTORED', record: restored });
      return restored;
    }

    async applyRemoteTombstone(tomb) {
      if (!tomb || !tomb.subject_id || !tomb.lesson_id) return null;
      const k = lessonKey(tomb.subject_id, tomb.lesson_id);
      const rec = { ...tomb, key: k, sync_status: 'SYNCED' };
      const cur = this._lessons.get(k);
      if (this.isIndexedDbAvailable()) {
        const db = await this.openDB();
        await new Promise((resolve, reject) => {
          const tx = db.transaction([STORE_LESSONS, STORE_TOMBSTONES], 'readwrite');
          if (cur) {
            tx.objectStore(STORE_LESSONS).put({ ...cur, deleted: true, deleted_at: rec.deleted_at, sync_status: 'SYNCED' });
          }
          tx.objectStore(STORE_TOMBSTONES).put(rec);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => reject(tx.error);
        });
      }
      if (cur) this._lessons.set(k, { ...cur, deleted: true, deleted_at: rec.deleted_at, sync_status: 'SYNCED' });
      this._tombstones.set(k, rec);
      this._emit({ type: 'LESSON_SOFT_DELETED', tombstone: rec, fromRemote: true });
      return rec;
    }

    // --- Custom Subject Persistence (only on explicit user confirmation) ---
    async saveCustomSubject(subjectInput) {
      const id = String(subjectInput.id || '').trim();
      if (!id) throw new Error('Thiếu mã môn học (subject_id).');
      const record = {
        id,
        code: String(subjectInput.code || id.slice(0, 4)).toUpperCase(),
        title: String(subjectInput.title || id).trim(),
        category: String(subjectInput.category || `${subjectInput.academic_year || 'Y5'} · ${subjectInput.semester || 'HK2'}`).trim(),
        academic_year: subjectInput.academic_year || 'Y5',
        semester: subjectInput.semester || 'HK2',
        description: String(subjectInput.description || '').trim(),
        notebookUrl: subjectInput.notebookUrl || null,
        lessons: [],
        origin: 'local_custom_subject',
        created_at: subjectInput.created_at || nowIso(),
        updated_at: nowIso(),
      };
      if (this.isIndexedDbAvailable()) {
        const db = await this.openDB();
        await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_SUBJECTS, 'readwrite');
          tx.objectStore(STORE_SUBJECTS).put(record);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => reject(tx.error || new Error('Lỗi lưu môn học mới.'));
          tx.onabort = () => reject(tx.error || new Error('Transaction bị hủy.'));
        });
      }
      this._subjects.set(record.id, record);
      this._broadcast({ type: 'SUBJECT_ADDED', subjectId: record.id });
      this._emit({ type: 'SUBJECT_ADDED', subject: record });
      return record;
    }

    /**
     * Atomic commit of a lesson record + revision snapshot + optional orphans + import history.
     * Performs revision check inside the transaction to prevent silent multi-tab overwrite,
     * and reads back the committed record before resolving.
     */
    async commitLessonAtomic({ lessonRecord, historyEntry = null, orphanEntries = [], expectedRevision = null, simulateError = null }) {
      const k = lessonKey(lessonRecord.subject_id, lessonRecord.lesson_id);
      const record = {
        ...lessonRecord,
        key: k,
        sync_status: lessonRecord.sync_status || 'LOCAL_ONLY',
        updated_at: nowIso(),
        imported_at: lessonRecord.imported_at || nowIso(),
      };

      const revRecord = {
        key: revisionKey(record.subject_id, record.lesson_id, record.revision),
        lesson_key: k,
        subject_id: record.subject_id,
        lesson_id: record.lesson_id,
        revision: record.revision,
        parent_revision: record.parent_revision ?? null,
        title: record.title,
        markdown: record.markdown,
        sources: record.sources || null,
        content_hash: record.content_hash,
        sources_hash: record.sources_hash || null,
        bundle_hash: record.bundle_hash || null,
        audit_status: record.audit_status || null,
        import_method: record.import_method || 'FILE_PICKER',
        request_id: record.request_id || null,
        workflow_version: record.workflow_version || null,
        generation_mode: record.generation_mode || 'NEW_LESSON',
        change_summary: record.change_summary || '',
        created_at: nowIso(),
      };

      const histRecord = historyEntry
        ? {
            id: historyEntry.id || genId('hist'),
            subject_id: record.subject_id,
            lesson_id: record.lesson_id,
            title: record.title,
            timestamp: nowIso(),
            action: historyEntry.action || 'IMPORT_NEW',
            revision: record.revision,
            status: historyEntry.status || 'SUCCESS',
            warning_count: Number(historyEntry.warning_count || 0),
            import_method: record.import_method || 'FILE_PICKER',
            request_id: record.request_id || null,
          }
        : null;

      if (simulateError === 'QUOTA_EXCEEDED') {
        const err = new DOMException('Quota exceeded (simulated)', 'QuotaExceededError');
        throw err;
      }

      const estimatedSize = (record.markdown?.length || 0) * 2 + (record.sources ? JSON.stringify(record.sources).length * 2 : 0);
      const quota = await this.checkStorageQuota(estimatedSize);
      if (quota.supported && !quota.enough) {
        const err = new DOMException('Dung lượng lưu trữ cục bộ không đủ để nhập bài.', 'QuotaExceededError');
        throw err;
      }

      if (this.isIndexedDbAvailable()) {
        const db = await this.openDB();
        const stores = [STORE_LESSONS, STORE_REVISIONS, STORE_HISTORY, STORE_ORPHANS];
        await new Promise((resolve, reject) => {
          const tx = db.transaction(stores, 'readwrite');
          const lessonStore = tx.objectStore(STORE_LESSONS);
          const revStore = tx.objectStore(STORE_REVISIONS);
          const histStore = tx.objectStore(STORE_HISTORY);
          const orphanStore = tx.objectStore(STORE_ORPHANS);

          const curReq = lessonStore.get(k);
          curReq.onsuccess = () => {
            const existing = curReq.result || null;
            if (expectedRevision !== null && existing && existing.revision !== expectedRevision) {
              const conflictErr = new Error(
                `Phiên bản bài đã thay đổi ở tab khác (hiện tại r${existing.revision}, kỳ vọng r${expectedRevision}).`
              );
              conflictErr.code = 'REVISION_CONFLICT';
              tx.abort();
              reject(conflictErr);
              return;
            }
            if (simulateError === 'TX_ABORT') {
              tx.abort();
              const abortErr = new Error('Transaction aborted (simulated)');
              abortErr.code = 'TX_ABORT';
              reject(abortErr);
              return;
            }
            lessonStore.put(record);
            revStore.put(revRecord);
            if (histRecord) histStore.put(histRecord);
            for (const orph of orphanEntries) {
              orphanStore.put({ id: orph.id || genId('orph'), ...orph, created_at: nowIso() });
            }
          };

          tx.oncomplete = () => resolve(true);
          tx.onerror = () => reject(tx.error || new Error('Lỗi ghi dữ liệu vào IndexedDB.'));
          tx.onabort = () => reject(tx.error || new Error('Giao dịch IndexedDB bị hủy.'));
        });

        // Read-back confirmation before reporting success
        const confirmed = await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_LESSONS, 'readonly');
          const req = tx.objectStore(STORE_LESSONS).get(k);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => reject(req.error);
        });
        if (!confirmed || confirmed.content_hash !== record.content_hash || confirmed.revision !== record.revision) {
          throw new Error('Xác nhận đọc lại sau khi lưu thất bại.');
        }
      } else {
        // In Node.js unit-test environment (no IndexedDB), keep in-memory with same conflict check
        const existing = this._lessons.get(k) || null;
        if (expectedRevision !== null && existing && existing.revision !== expectedRevision) {
          const conflictErr = new Error(`Revision conflict: current r${existing.revision}, expected r${expectedRevision}`);
          conflictErr.code = 'REVISION_CONFLICT';
          throw conflictErr;
        }
        if (simulateError === 'TX_ABORT') {
          const abortErr = new Error('Transaction aborted (simulated)');
          abortErr.code = 'TX_ABORT';
          throw abortErr;
        }
      }

      // Commit succeeded -> update in-memory mirrors
      this._lessons.set(k, record);
      this._revisions.set(revRecord.key, revRecord);
      if (histRecord) {
        this._history.unshift(histRecord);
        if (this._history.length > MAX_HISTORY_ENTRIES) {
          this._history.length = MAX_HISTORY_ENTRIES;
        }
      }
      for (const orph of orphanEntries) {
        const oid = orph.id || genId('orph');
        this._orphans.set(oid, { id: oid, ...orph, created_at: nowIso() });
      }

      this._broadcast({
        type: 'LESSON_UPDATED',
        subjectId: record.subject_id,
        lessonId: record.lesson_id,
        revision: record.revision,
      });
      this._emit({ type: 'LESSON_UPDATED', record });
      return record;
    }

    async logHistoryOnly(entry) {
      const rec = {
        id: genId('hist'),
        subject_id: entry.subject_id || '',
        lesson_id: entry.lesson_id || '',
        title: entry.title || entry.lesson_id || 'Không rõ',
        timestamp: nowIso(),
        action: entry.action || 'SKIPPED_DUPLICATE',
        revision: entry.revision ?? null,
        status: entry.status || 'SKIPPED',
        warning_count: Number(entry.warning_count || 0),
        import_method: entry.import_method || 'FILE_PICKER',
        request_id: entry.request_id || null,
      };
      if (this.isIndexedDbAvailable()) {
        try {
          const db = await this.openDB();
          await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_HISTORY, 'readwrite');
            tx.objectStore(STORE_HISTORY).put(rec);
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => reject(tx.error);
          });
        } catch (_) {}
      }
      this._history.unshift(rec);
      if (this._history.length > MAX_HISTORY_ENTRIES) this._history.length = MAX_HISTORY_ENTRIES;
      return rec;
    }

    /**
     * Rollback a lesson to a previous revision snapshot (creates a new revision or restores exact snapshot).
     */
    async rollbackToRevision(subjectId, lessonId, targetRevision) {
      const rev = this._revisions.get(revisionKey(subjectId, lessonId, targetRevision));
      if (!rev) {
        throw new Error(`Không tìm thấy phiên bản r${targetRevision} để khôi phục.`);
      }
      const cur = this.getLesson(subjectId, lessonId);
      const nextRev = (cur?.revision || targetRevision) + 1;
      const restoredRecord = {
        ...(cur || {}),
        subject_id: subjectId,
        lesson_id: lessonId,
        title: rev.title,
        markdown: rev.markdown,
        sources: rev.sources,
        content_hash: rev.content_hash,
        sources_hash: rev.sources_hash,
        bundle_hash: rev.bundle_hash,
        audit_status: rev.audit_status,
        revision: nextRev,
        parent_revision: cur?.revision ?? null,
        restored_from_revision: targetRevision,
        import_method: 'ROLLBACK',
        generation_mode: 'ROLLBACK',
        change_summary: `Khôi phục từ phiên bản r${targetRevision}`,
        sync_status: 'LOCAL_ONLY',
      };
      const committed = await this.commitLessonAtomic({
        lessonRecord: restoredRecord,
        historyEntry: {
          action: 'ROLLBACK',
          status: 'SUCCESS',
          warning_count: 0,
        },
      });
      this._broadcast({
        type: 'LESSON_ROLLED_BACK',
        subjectId,
        lessonId,
        revision: committed.revision,
        restoredFrom: targetRevision,
      });
      return committed;
    }

    /**
     * Merge Static Catalog + Local Custom Subjects + Local Imported/Updated Lessons.
     * Never mutates staticCatalog in-place; returns a fresh merged catalog object.
     */
    mergeCatalog(staticCatalog) {
      const base = staticCatalog && Array.isArray(staticCatalog.years)
        ? JSON.parse(JSON.stringify(staticCatalog))
        : { years: [{ id: 'y5', title: 'Y5', locked: false, subjects: [] }] };

      const y5 = base.years.find((y) => !y.locked) || base.years[0];
      if (!y5.subjects) y5.subjects = [];

      // 1. Add custom subjects (no duplicate IDs)
      for (const cs of this._subjects.values()) {
        if (!y5.subjects.some((s) => s.id === cs.id)) {
          y5.subjects.push({
            id: cs.id,
            code: cs.code,
            title: cs.title,
            category: cs.category,
            description: cs.description,
            notebookUrl: cs.notebookUrl || null,
            lessons: [],
            isLocalSubject: true,
          });
        }
      }

      // 2. Overlay or append local lessons (skip soft-deleted/tombstoned lessons)
      for (const ll of this._lessons.values()) {
        if (ll.deleted || this._tombstones.has(ll.key)) continue;
        let subj = null;
        for (const yr of base.years) {
          const found = (yr.subjects || []).find((s) => s.id === ll.subject_id);
          if (found) { subj = found; break; }
        }
        if (!subj) {
          subj = {
            id: ll.subject_id,
            code: ll.subject_id.slice(0, 4).toUpperCase(),
            title: ll.subject_id,
            category: 'Y5 · Cục bộ',
            description: 'Môn học tạo từ bài nhập cục bộ.',
            notebookUrl: null,
            lessons: [],
            isLocalSubject: true,
          };
          y5.subjects.push(subj);
        }
        if (!Array.isArray(subj.lessons)) subj.lessons = [];
        const existingIdx = subj.lessons.findIndex((x) => x.id === ll.lesson_id);
        const existingItem = existingIdx >= 0 ? subj.lessons[existingIdx] : null;
        const entry = {
          ...(existingItem || {}),
          id: ll.lesson_id,
          title: ll.title || (existingItem ? existingItem.title : ll.lesson_id),
          file: (existingItem && existingItem.file) ? existingItem.file : `local://${ll.subject_id}/${ll.lesson_id}.md`,
          sourceMap: ll.sources
            ? `local://${ll.subject_id}/${ll.lesson_id}.sources.json`
            : (existingItem ? existingItem.sourceMap || null : null),
          locked: false,
          isLocalLesson: existingIdx < 0 || Boolean(existingItem?.locked),
          isLocalOverride: existingIdx >= 0 && !existingItem?.locked,
          revision: ll.revision,
          sync_status: ll.sync_status || 'LOCAL_ONLY',
          audit_status: ll.audit_status || null,
        };
        if (existingIdx >= 0) {
          subj.lessons[existingIdx] = entry;
        } else {
          subj.lessons.push(entry);
        }
      }

      return base;
    }
  }

  return new LessonRegistry();
}));
