/* ==========================================================================
   MedAtlas GitHub Cross-Device Sync Engine (A03-G.5)
   - Syncs local lessons (.md + .sources.json), custom subjects, and soft-delete
     tombstones across devices using a dedicated GitHub repository & branch.
   - Persistent IndexedDB sync_queue & sync_meta (via MedAtlasLessonRegistry v3).
   - 3-way conflict detection (base hash vs local hash vs remote hash) — NEVER
     silently overwrites conflicting edits.
   - Supports KEEP_LOCAL, KEEP_REMOTE (with revision preservation for rollback),
     and KEEP_BOTH (copy) conflict resolution.
   - Offline-safe: queues mutations in IndexedDB and flushes on reconnect.
   ========================================================================== */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MedAtlasGitHubSync = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CONFIG_STORAGE_KEY = 'med-atlas-gh-sync-config-v1';
  const STORE_SYNC_QUEUE = 'sync_queue';
  const STORE_SYNC_META = 'sync_meta';
  const META_KEY_STATE = 'state';
  const MAX_SYNC_HISTORY = 80;

  function nowIso() {
    return new Date().toISOString();
  }

  function genId(prefix = 'syn') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function lessonKey(subjectId, lessonId) {
    return `${String(subjectId || '').trim()}::${String(lessonId || '').trim()}`;
  }

  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(String(str == null ? '' : str));
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }

  function base64ToUtf8(b64) {
    const clean = String(b64 || '').replace(/\s+/g, '');
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8').decode(bytes);
  }

  async function sha256Hex(text) {
    const data = new TextEncoder().encode(String(text == null ? '' : text));
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
      const buf = await crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
    // Lightweight fallback hash if crypto.subtle unavailable
    let h = 2166136261;
    for (let i = 0; i < data.length; i++) {
      h ^= data[i];
      h = Math.imul(h, 16777619);
    }
    return 'fnv_' + (h >>> 0).toString(16).padStart(8, '0');
  }

  function defaultDeviceId() {
    return `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  }

  function defaultDeviceName() {
    if (typeof navigator === 'undefined') return 'Node Device';
    const ua = navigator.userAgent || '';
    if (/iPad/i.test(ua)) return 'iPad';
    if (/iPhone/i.test(ua)) return 'iPhone';
    if (/Android/i.test(ua)) return 'Android';
    if (/Mac/i.test(ua)) return 'Mac';
    if (/Windows/i.test(ua)) return 'Windows PC';
    return 'Trình duyệt';
  }

  function sanitizePathSegment(seg) {
    return String(seg || '')
      .trim()
      .replace(/[^a-zA-Z0-9._-]/g, '_');
  }

  class GitHubSyncEngine {
    constructor() {
      this._config = this._loadConfig();
      this._status = 'IDLE'; // IDLE | SYNCING | SYNCED | CONFLICT | PENDING_OFFLINE | AUTH_ERROR | ERROR
      this._lastError = null;
      this._hydrated = false;
      this._syncing = false;
      this._queue = [];      // persisted in sync_queue
      this._meta = {
        key: META_KEY_STATE,
        lastSyncAt: null,
        lastManifestSha: null,
        remoteLessonHashes: {},
        conflicts: [],
        syncHistory: [],
      };
      this._listeners = new Set();
      this._autoSyncTimer = null;
      this._registryUnsub = null;
      this._internalMutation = false;
    }

    _loadConfig() {
      const defaults = {
        enabled: false,
        apiBase: 'https://api.github.com',
        owner: '',
        repo: '',
        branch: 'medatlas-sync',
        basePath: 'sync-data',
        token: '',
        deviceId: defaultDeviceId(),
        deviceName: defaultDeviceName(),
        autoSyncOnChange: true,
      };
      try {
        const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
        if (!raw) {
          localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(defaults));
          return defaults;
        }
        const parsed = JSON.parse(raw);
        return {
          ...defaults,
          ...parsed,
          deviceId: parsed.deviceId || defaults.deviceId,
          deviceName: parsed.deviceName || defaults.deviceName,
        };
      } catch (_) {
        return defaults;
      }
    }

    _saveConfig() {
      try {
        localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(this._config));
      } catch (_) {}
    }

    getConfig() {
      return { ...this._config };
    }

    configure(patch = {}) {
      const next = {
        ...this._config,
        ...patch,
      };
      next.apiBase = String(next.apiBase || 'https://api.github.com').trim().replace(/\/+$/, '');
      next.owner = String(next.owner || '').trim();
      next.repo = String(next.repo || '').trim();
      next.branch = String(next.branch || 'medatlas-sync').trim();
      next.basePath = String(next.basePath || 'sync-data').trim().replace(/^\/+|\/+$/g, '');
      next.token = String(next.token || '').trim();
      next.deviceName = String(next.deviceName || defaultDeviceName()).trim();
      this._config = next;
      this._saveConfig();
      if (!next.enabled) {
        this._status = 'IDLE';
        this._lastError = null;
      }
      this._emit({ type: 'CONFIG_UPDATED' });
      return this.getConfig();
    }

    isConfigured() {
      return Boolean(this._config.owner && this._config.repo && this._config.token && this._config.branch);
    }

    onChange(fn) {
      this._listeners.add(fn);
      return () => this._listeners.delete(fn);
    }

    _emit(ev = { type: 'STATE_CHANGED' }) {
      for (const fn of this._listeners) {
        try { fn(ev); } catch (_) {}
      }
    }

    getStatus() {
      const openConflicts = (this._meta.conflicts || []).filter((c) => c.status === 'OPEN');
      const reg = typeof window !== 'undefined' ? window.MedAtlasLessonRegistry : null;
      const lessons = reg ? reg.getAllLessons().filter((l) => !l.deleted) : [];
      const pendingLessons = lessons.filter((l) => l.sync_status === 'PENDING_SYNC' || l.sync_status === 'LOCAL_ONLY');
      const tombstones = reg ? reg.getTombstones() : [];
      return {
        status: openConflicts.length > 0 && this._status !== 'SYNCING' ? 'CONFLICT' : this._status,
        lastError: this._lastError,
        lastSyncAt: this._meta.lastSyncAt,
        syncing: this._syncing,
        configured: this.isConfigured(),
        enabled: Boolean(this._config.enabled),
        deviceId: this._config.deviceId,
        deviceName: this._config.deviceName,
        queueCount: this._queue.length,
        pendingLessonCount: pendingLessons.length,
        conflictCount: openConflicts.length,
        totalLocalLessons: lessons.length,
        tombstoneCount: tombstones.length,
      };
    }

    getConflicts(includeResolved = false) {
      const list = this._meta.conflicts || [];
      return includeResolved ? [...list] : list.filter((c) => c.status === 'OPEN');
    }

    getQueue() {
      return [...this._queue];
    }

    getSyncHistory(limit = 30) {
      return (this._meta.syncHistory || []).slice(0, limit);
    }

    async hydrate(force = false) {
      if (this._hydrated && !force) return this;
      const reg = typeof window !== 'undefined' ? window.MedAtlasLessonRegistry : null;
      if (reg) {
        try {
          await reg.hydrate();
          const [qRows, metaRec] = await Promise.all([
            reg.getAllStoreRecords(STORE_SYNC_QUEUE),
            reg.getStoreRecord(STORE_SYNC_META, META_KEY_STATE),
          ]);
          this._queue = (qRows || []).sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
          if (metaRec) {
            this._meta = {
              key: META_KEY_STATE,
              lastSyncAt: metaRec.lastSyncAt || null,
              lastManifestSha: metaRec.lastManifestSha || null,
              remoteLessonHashes: metaRec.remoteLessonHashes || {},
              conflicts: Array.isArray(metaRec.conflicts) ? metaRec.conflicts : [],
              syncHistory: Array.isArray(metaRec.syncHistory) ? metaRec.syncHistory : [],
            };
          }
        } catch (err) {
          console.warn('[GitHubSync] hydrate warning:', err);
        }

        if (!this._registryUnsub && typeof reg.subscribe === 'function') {
          this._registryUnsub = reg.subscribe((ev) => this._onRegistryEvent(ev));
        }
      }

      if (typeof window !== 'undefined' && !this._onlineBound) {
        this._onlineBound = true;
        window.addEventListener('online', () => {
          if (this._config.enabled && this.isConfigured() && this._queue.length > 0) {
            this.syncNow().catch(() => {});
          }
        });
      }

      this._hydrated = true;
      if (this.getConflicts().length > 0) {
        this._status = 'CONFLICT';
      } else if (this._queue.length > 0 && this._config.enabled) {
        this._status = 'PENDING_OFFLINE';
      }
      this._emit({ type: 'HYDRATED' });
      return this;
    }

    async _persistMeta() {
      const reg = typeof window !== 'undefined' ? window.MedAtlasLessonRegistry : null;
      if (!reg) return;
      try {
        await reg.putStoreRecord(STORE_SYNC_META, this._meta);
      } catch (err) {
        console.warn('[GitHubSync] persist meta error:', err);
      }
    }

    async _enqueueOperation(op) {
      const reg = typeof window !== 'undefined' ? window.MedAtlasLessonRegistry : null;
      // Deduplicate queue by target key + op type (keep newest)
      const dedupKey = `${op.type}::${op.target_key}`;
      const existing = this._queue.find((q) => `${q.type}::${q.target_key}` === dedupKey);
      const item = {
        id: existing ? existing.id : genId('sq'),
        type: op.type, // UPSERT_LESSON | DELETE_LESSON | RESTORE_LESSON | UPSERT_SUBJECT
        target_key: op.target_key,
        subject_id: op.subject_id || null,
        lesson_id: op.lesson_id || null,
        created_at: nowIso(),
        attempts: existing ? (existing.attempts || 0) : 0,
      };
      if (existing) {
        this._queue = this._queue.map((q) => (q.id === existing.id ? item : q));
      } else {
        this._queue.push(item);
      }
      if (reg) {
        try {
          await reg.putStoreRecord(STORE_SYNC_QUEUE, item);
        } catch (_) {}
      }
      if (this._status === 'SYNCED' || this._status === 'IDLE') {
        this._status = 'PENDING_OFFLINE';
      }
      this._emit({ type: 'QUEUE_UPDATED', item });
      this._scheduleAutoSync();
      return item;
    }

    async _removeQueueItems(ids) {
      if (!ids || !ids.length) return;
      const idSet = new Set(ids);
      this._queue = this._queue.filter((q) => !idSet.has(q.id));
      const reg = typeof window !== 'undefined' ? window.MedAtlasLessonRegistry : null;
      if (reg) {
        for (const id of ids) {
          try { await reg.deleteStoreRecord(STORE_SYNC_QUEUE, id); } catch (_) {}
        }
      }
    }

    _scheduleAutoSync() {
      if (!this._config.enabled || !this._config.autoSyncOnChange || !this.isConfigured()) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      clearTimeout(this._autoSyncTimer);
      this._autoSyncTimer = setTimeout(() => {
        this.syncNow().catch(() => {});
      }, 1500);
    }

    _onRegistryEvent(ev) {
      if (!ev || this._internalMutation || ev.fromOtherTab || ev.fromRemote) return;
      if (ev.type === 'LESSON_UPDATED' && ev.record) {
        if (ev.record.import_method === 'GITHUB_SYNC') return;
        const k = lessonKey(ev.record.subject_id, ev.record.lesson_id);
        this._enqueueOperation({
          type: 'UPSERT_LESSON',
          target_key: k,
          subject_id: ev.record.subject_id,
          lesson_id: ev.record.lesson_id,
        }).catch(() => {});
      } else if (ev.type === 'LESSON_SOFT_DELETED' && ev.tombstone) {
        const k = lessonKey(ev.tombstone.subject_id, ev.tombstone.lesson_id);
        this._enqueueOperation({
          type: 'DELETE_LESSON',
          target_key: k,
          subject_id: ev.tombstone.subject_id,
          lesson_id: ev.tombstone.lesson_id,
        }).catch(() => {});
      } else if (ev.type === 'LESSON_RESTORED' && ev.record) {
        const k = lessonKey(ev.record.subject_id, ev.record.lesson_id);
        this._enqueueOperation({
          type: 'RESTORE_LESSON',
          target_key: k,
          subject_id: ev.record.subject_id,
          lesson_id: ev.record.lesson_id,
        }).catch(() => {});
      } else if (ev.type === 'SUBJECT_ADDED' && ev.subject) {
        this._enqueueOperation({
          type: 'UPSERT_SUBJECT',
          target_key: ev.subject.id,
          subject_id: ev.subject.id,
        }).catch(() => {});
      }
    }

    // --- GitHub REST API Helpers ---
    _headers() {
      return {
        Authorization: `Bearer ${this._config.token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
      };
    }

    async _apiFetch(endpointPath, options = {}) {
      const url = `${this._config.apiBase}${endpointPath}`;
      const res = await fetch(url, {
        ...options,
        headers: {
          ...this._headers(),
          ...(options.headers || {}),
        },
      });
      const text = await res.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch (_) { data = { raw: text }; }
      return { ok: res.ok, status: res.status, data };
    }

    async testConnection() {
      if (!this.isConfigured()) {
        return { ok: false, status: 'NOT_CONFIGURED', error: 'Vui lòng nhập đầy đủ Owner, Repo, Branch và GitHub Token.' };
      }
      try {
        const repoRes = await this._apiFetch(`/repos/${encodeURIComponent(this._config.owner)}/${encodeURIComponent(this._config.repo)}`);
        if (repoRes.status === 401 || repoRes.status === 403) {
          this._status = 'AUTH_ERROR';
          this._lastError = 'Token GitHub không hợp lệ hoặc thiếu quyền repo.';
          this._emit({ type: 'STATUS_CHANGED' });
          return { ok: false, status: 'AUTH_ERROR', error: this._lastError };
        }
        if (!repoRes.ok) {
          this._status = 'ERROR';
          this._lastError = `Không tìm thấy repository (${repoRes.status}).`;
          this._emit({ type: 'STATUS_CHANGED' });
          return { ok: false, status: 'ERROR', error: this._lastError };
        }
        const defaultBranch = repoRes.data?.default_branch || 'main';
        const refRes = await this._apiFetch(
          `/repos/${encodeURIComponent(this._config.owner)}/${encodeURIComponent(this._config.repo)}/git/ref/heads/${encodeURIComponent(this._config.branch)}`
        );
        const branchExists = refRes.ok;
        this._lastError = null;
        if (this._status === 'AUTH_ERROR' || this._status === 'ERROR') {
          this._status = 'IDLE';
        }
        this._emit({ type: 'STATUS_CHANGED' });
        return {
          ok: true,
          repoFullName: repoRes.data?.full_name || `${this._config.owner}/${this._config.repo}`,
          defaultBranch,
          branchExists,
        };
      } catch (err) {
        this._status = 'PENDING_OFFLINE';
        this._lastError = 'Không thể kết nối GitHub (ngoại tuyến hoặc lỗi mạng).';
        this._emit({ type: 'STATUS_CHANGED' });
        return { ok: false, status: 'OFFLINE', error: this._lastError };
      }
    }

    async _ensureBranch() {
      const { owner, repo, branch } = this._config;
      const refRes = await this._apiFetch(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/ref/heads/${encodeURIComponent(branch)}`
      );
      if (refRes.ok) return true;
      if (refRes.status === 401 || refRes.status === 403) {
        const err = new Error('Token GitHub không hợp lệ hoặc thiếu quyền ghi.');
        err.code = 'AUTH_ERROR';
        throw err;
      }
      // Create branch from default_branch
      const repoRes = await this._apiFetch(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`);
      if (!repoRes.ok) {
        throw new Error(`Không thể đọc thông tin repo (${repoRes.status}).`);
      }
      const defBranch = repoRes.data?.default_branch || 'main';
      const baseRef = await this._apiFetch(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/ref/heads/${encodeURIComponent(defBranch)}`
      );
      if (!baseRef.ok || !baseRef.data?.object?.sha) {
        throw new Error(`Không tìm thấy nhánh gốc '${defBranch}' để tạo nhánh '${branch}'.`);
      }
      const createRes = await this._apiFetch(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/refs`,
        {
          method: 'POST',
          body: JSON.stringify({
            ref: `refs/heads/${branch}`,
            sha: baseRef.data.object.sha,
          }),
        }
      );
      if (!createRes.ok && createRes.status !== 422) {
        throw new Error(`Không thể tạo nhánh '${branch}' (${createRes.status}).`);
      }
      return true;
    }

    async _getRepoFile(filePath) {
      const { owner, repo, branch } = this._config;
      const encodedPath = filePath.split('/').map(encodeURIComponent).join('/');
      const res = await this._apiFetch(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`
      );
      if (res.status === 404) {
        return { exists: false, sha: null, content: null };
      }
      if (res.status === 401 || res.status === 403) {
        const err = new Error('Token GitHub bị từ chối (401/403).');
        err.code = 'AUTH_ERROR';
        throw err;
      }
      if (!res.ok) {
        throw new Error(`Lỗi đọc file '${filePath}' từ GitHub (${res.status}).`);
      }
      const text = res.data?.content ? base64ToUtf8(res.data.content) : '';
      return { exists: true, sha: res.data?.sha || null, content: text };
    }

    async _putRepoFile(filePath, textContent, message, existingSha = null) {
      const { owner, repo, branch } = this._config;
      const encodedPath = filePath.split('/').map(encodeURIComponent).join('/');
      let shaToUse = existingSha;
      if (!shaToUse) {
        const existing = await this._getRepoFile(filePath);
        if (existing.exists) shaToUse = existing.sha;
      }
      const body = {
        message,
        content: utf8ToBase64(textContent),
        branch,
      };
      if (shaToUse) body.sha = shaToUse;
      const res = await this._apiFetch(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}`,
        {
          method: 'PUT',
          body: JSON.stringify(body),
        }
      );
      if (res.status === 401 || res.status === 403) {
        const err = new Error('Token GitHub không có quyền ghi vào repository.');
        err.code = 'AUTH_ERROR';
        throw err;
      }
      if (!res.ok) {
        throw new Error(`Lỗi ghi file '${filePath}' lên GitHub (${res.status}): ${res.data?.message || ''}`);
      }
      return { sha: res.data?.content?.sha || null };
    }

    _manifestPath() {
      return `${this._config.basePath}/manifest.json`;
    }

    _lessonMdPath(subjectId, lessonId) {
      return `${this._config.basePath}/lessons/${sanitizePathSegment(subjectId)}/${sanitizePathSegment(lessonId)}.md`;
    }

    _lessonSourcesPath(subjectId, lessonId) {
      return `${this._config.basePath}/lessons/${sanitizePathSegment(subjectId)}/${sanitizePathSegment(lessonId)}.sources.json`;
    }

    // --- Soft Delete & Restore Helpers ---
    async softDeleteLesson(subjectId, lessonId, reason = 'USER_DELETE') {
      const reg = window.MedAtlasLessonRegistry;
      if (!reg) throw new Error('LessonRegistry chưa sẵn sàng.');
      const tomb = await reg.softDeleteLesson(subjectId, lessonId, {
        reason,
        deletedByDevice: this._config.deviceId,
        syncStatus: 'PENDING_SYNC',
      });
      if (window.MedAtlasApp?.refreshCatalogFromRegistry) {
        window.MedAtlasApp.refreshCatalogFromRegistry(subjectId, lessonId);
      }
      this._emit({ type: 'LESSON_SOFT_DELETED', tombstone: tomb });
      return tomb;
    }

    async restoreDeletedLesson(subjectId, lessonId) {
      const reg = window.MedAtlasLessonRegistry;
      if (!reg) throw new Error('LessonRegistry chưa sẵn sàng.');
      const rec = await reg.restoreDeletedLesson(subjectId, lessonId, {
        syncStatus: 'PENDING_SYNC',
      });
      if (window.MedAtlasApp?.refreshCatalogFromRegistry) {
        window.MedAtlasApp.refreshCatalogFromRegistry(subjectId, lessonId);
      }
      this._emit({ type: 'LESSON_RESTORED', record: rec });
      return rec;
    }

    // --- Core Bidirectional Sync ---
    async syncNow() {
      await this.hydrate();
      if (!this.isConfigured()) {
        return { ok: false, error: 'Chưa cấu hình GitHub repository và token.' };
      }
      if (this._syncing) {
        return { ok: false, error: 'Đang đồng bộ, vui lòng đợi...' };
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        this._status = 'PENDING_OFFLINE';
        this._lastError = 'Thiết bị đang ngoại tuyến — các thay đổi đã được xếp hàng chờ.';
        this._emit({ type: 'STATUS_CHANGED' });
        return { ok: false, offline: true, error: this._lastError };
      }

      const reg = window.MedAtlasLessonRegistry;
      if (!reg) {
        return { ok: false, error: 'LessonRegistry chưa sẵn sàng.' };
      }

      this._syncing = true;
      this._status = 'SYNCING';
      this._lastError = null;
      this._emit({ type: 'SYNC_START' });

      const summary = {
        id: genId('shist'),
        timestamp: nowIso(),
        device: this._config.deviceName,
        pushed: 0,
        pulled: 0,
        deleted_pushed: 0,
        deleted_pulled: 0,
        subjects_synced: 0,
        conflicts: 0,
        status: 'SUCCESS',
        error: null,
      };

      try {
        await this._ensureBranch();
        const manifestFile = await this._getRepoFile(this._manifestPath());
        let manifest = {
          schema_version: '1.0',
          updated_at: nowIso(),
          updated_by_device: this._config.deviceId,
          subjects: {},
          lessons: {},
          tombstones: {},
        };
        if (manifestFile.exists && manifestFile.content) {
          try {
            const parsed = JSON.parse(manifestFile.content);
            manifest = {
              schema_version: parsed.schema_version || '1.0',
              updated_at: parsed.updated_at || nowIso(),
              updated_by_device: parsed.updated_by_device || null,
              subjects: parsed.subjects || {},
              lessons: parsed.lessons || {},
              tombstones: parsed.tombstones || {},
            };
          } catch (_) {
            throw new Error('File manifest.json trên GitHub bị lỗi định dạng JSON.');
          }
        }

        let manifestDirty = !manifestFile.exists;
        let catalogChanged = false;
        const resolvedQueueKeys = new Set();

        // 1. Sync custom subjects (bidirectional union)
        const localSubjects = reg.getAllCustomSubjects();
        for (const ls of localSubjects) {
          const rs = manifest.subjects[ls.id];
          if (!rs || String(ls.updated_at || '') > String(rs.updated_at || '')) {
            manifest.subjects[ls.id] = {
              id: ls.id,
              code: ls.code,
              title: ls.title,
              category: ls.category,
              academic_year: ls.academic_year || 'Y5',
              semester: ls.semester || 'HK2',
              description: ls.description || '',
              notebookUrl: ls.notebookUrl || null,
              updated_at: ls.updated_at || nowIso(),
            };
            manifestDirty = true;
            summary.subjects_synced++;
            resolvedQueueKeys.add(`UPSERT_SUBJECT::${ls.id}`);
          }
        }
        for (const rs of Object.values(manifest.subjects)) {
          const ls = reg.getSubject(rs.id);
          if (!ls || String(rs.updated_at || '') > String(ls.updated_at || '')) {
            this._internalMutation = true;
            try {
              await reg.saveCustomSubject(rs);
            } finally {
              this._internalMutation = false;
            }
            catalogChanged = true;
            summary.subjects_synced++;
          }
        }

        // 2. Collect all lesson keys across local lessons, local tombstones, remote lessons, remote tombstones
        const allKeys = new Set();
        for (const l of reg.getAllLessons()) allKeys.add(l.key);
        for (const t of reg.getTombstones()) allKeys.add(t.key);
        for (const k of Object.keys(manifest.lessons || {})) allKeys.add(k);
        for (const k of Object.keys(manifest.tombstones || {})) allKeys.add(k);

        for (const k of allKeys) {
          const [subjectId, lessonId] = k.split('::');
          if (!subjectId || !lessonId) continue;

          const localRec = reg.getLesson(subjectId, lessonId);
          const localTomb = reg.getTombstone(subjectId, lessonId);
          const remoteRec = manifest.lessons[k] || null;
          const remoteTomb = manifest.tombstones[k] || null;
          const baseHash = localRec?.synced_content_hash || this._meta.remoteLessonHashes[k] || null;

          // --- Handle Soft Deletes / Tombstones ---
          if (localTomb && !remoteTomb) {
            const remoteRestoredNewer = Boolean(
              remoteRec && !remoteRec.deleted && (
                (remoteRec.restored_at && String(remoteRec.restored_at) > String(localTomb.deleted_at || '')) ||
                (localTomb.deleted_by_device && localTomb.deleted_by_device !== this._config.deviceId)
              )
            );
            if (remoteRestoredNewer) {
              // Remote cleared the tombstone (restored by another device) -> restore locally & pull latest
              this._internalMutation = true;
              try {
                await reg.restoreDeletedLesson(subjectId, lessonId, { syncStatus: 'SYNCED' });
              } catch (_) {
                // If no local record exists yet, pull directly below
              } finally {
                this._internalMutation = false;
              }
              await this._pullLessonFromRemote(remoteRec);
              catalogChanged = true;
              summary.pulled++;
              continue;
            }
            // Local deleted -> check if remote was modified after local deletion or differs from baseHash
            const remoteChanged = Boolean(remoteRec && baseHash && remoteRec.content_hash !== baseHash);
            if (remoteChanged && String(remoteRec.updated_at || '') > String(localTomb.deleted_at || '')) {
              // Conflict: deleted locally, edited remotely
              await this._recordConflictFromRemote(localRec, remoteRec, 'DELETE_VS_EDIT');
              summary.conflicts++;
            } else {
              manifest.tombstones[k] = {
                key: k,
                subject_id: subjectId,
                lesson_id: lessonId,
                title: localTomb.title || lessonId,
                deleted_at: localTomb.deleted_at,
                deleted_revision: localTomb.deleted_revision || 0,
                last_content_hash: localTomb.last_content_hash || null,
                deleted_by_device: this._config.deviceId,
              };
              if (manifest.lessons[k]) {
                manifest.lessons[k].deleted = true;
                manifest.lessons[k].deleted_at = localTomb.deleted_at;
              }
              manifestDirty = true;
              summary.deleted_pushed++;
              resolvedQueueKeys.add(`DELETE_LESSON::${k}`);
              if (localRec) {
                this._internalMutation = true;
                try {
                  await reg.updateLessonSyncMeta(subjectId, lessonId, { sync_status: 'SYNCED' });
                } finally {
                  this._internalMutation = false;
                }
              }
            }
            continue;
          }

          if (remoteTomb && !localTomb) {
            // Remote deleted -> check if local was restored or modified newer than remote tombstone
            const localRestoredNewer = Boolean(
              localRec && !localRec.deleted && localRec.restored_at &&
              String(localRec.restored_at) > String(remoteTomb.deleted_at)
            );
            if (localRestoredNewer) {
              // Local restored after remote delete -> clear remote tombstone and push restored lesson
              delete manifest.tombstones[k];
              await this._pushLessonToRemote(localRec, manifest);
              manifestDirty = true;
              summary.pushed++;
              resolvedQueueKeys.add(`RESTORE_LESSON::${k}`);
              resolvedQueueKeys.add(`UPSERT_LESSON::${k}`);
              continue;
            }
            // Apply remote tombstone locally
            this._internalMutation = true;
            try {
              await reg.applyRemoteTombstone(remoteTomb);
            } finally {
              this._internalMutation = false;
            }
            catalogChanged = true;
            summary.deleted_pulled++;
            continue;
          }

          if (localTomb && remoteTomb) {
            resolvedQueueKeys.add(`DELETE_LESSON::${k}`);
            continue;
          }

          // --- Both active (not tombstoned) ---
          const localActive = localRec && !localRec.deleted;
          const remoteActive = remoteRec && !remoteRec.deleted;

          if (localActive && !remoteActive) {
            // Local only -> push to GitHub
            await this._pushLessonToRemote(localRec, manifest);
            manifestDirty = true;
            summary.pushed++;
            resolvedQueueKeys.add(`UPSERT_LESSON::${k}`);
            resolvedQueueKeys.add(`RESTORE_LESSON::${k}`);
            continue;
          }

          if (!localActive && remoteActive) {
            // Remote only -> pull to local
            await this._pullLessonFromRemote(remoteRec);
            catalogChanged = true;
            summary.pulled++;
            continue;
          }

          if (localActive && remoteActive) {
            const localHash = localRec.content_hash || (await sha256Hex(localRec.markdown || ''));
            const remoteHash = remoteRec.content_hash;

            if (localHash === remoteHash) {
              // Identical content -> mark synced
              this._meta.remoteLessonHashes[k] = remoteHash;
              if (localRec.sync_status !== 'SYNCED' || localRec.synced_content_hash !== remoteHash) {
                this._internalMutation = true;
                try {
                  await reg.updateLessonSyncMeta(subjectId, lessonId, {
                    sync_status: 'SYNCED',
                    synced_content_hash: remoteHash,
                    last_synced_at: nowIso(),
                  });
                } finally {
                  this._internalMutation = false;
                }
              }
              resolvedQueueKeys.add(`UPSERT_LESSON::${k}`);
              continue;
            }

            const localChanged =
              !baseHash ||
              localHash !== baseHash ||
              localRec.sync_status === 'PENDING_SYNC' ||
              localRec.sync_status === 'LOCAL_ONLY';
            const remoteChanged = !baseHash || remoteHash !== baseHash;

            if (localChanged && !remoteChanged) {
              // Fast-forward push
              await this._pushLessonToRemote(localRec, manifest);
              manifestDirty = true;
              summary.pushed++;
              resolvedQueueKeys.add(`UPSERT_LESSON::${k}`);
            } else if (!localChanged && remoteChanged) {
              // Fast-forward pull
              await this._pullLessonFromRemote(remoteRec);
              catalogChanged = true;
              summary.pulled++;
            } else {
              // 3-Way CONFLICT: both changed differently -> NEVER overwrite silently!
              await this._recordConflictFromRemote(localRec, remoteRec, 'CONTENT_CONFLICT');
              summary.conflicts++;
            }
          }
        }

        // 3. Commit updated manifest.json if changed
        if (manifestDirty) {
          manifest.updated_at = nowIso();
          manifest.updated_by_device = this._config.deviceId;
          const putRes = await this._putRepoFile(
            this._manifestPath(),
            JSON.stringify(manifest, null, 2),
            `[MedAtlas Sync] Update manifest from ${this._config.deviceName}`,
            manifestFile.sha
          );
          this._meta.lastManifestSha = putRes.sha;
        }

        // 4. Clean resolved queue items
        const idsToRemove = this._queue
          .filter((q) => resolvedQueueKeys.has(`${q.type}::${q.target_key}`))
          .map((q) => q.id);
        await this._removeQueueItems(idsToRemove);

        this._meta.lastSyncAt = nowIso();
        this._meta.syncHistory.unshift(summary);
        if (this._meta.syncHistory.length > MAX_SYNC_HISTORY) {
          this._meta.syncHistory.length = MAX_SYNC_HISTORY;
        }
        await this._persistMeta();

        const openConflicts = this.getConflicts();
        this._status = openConflicts.length > 0 ? 'CONFLICT' : 'SYNCED';
        this._lastError = null;

        if (catalogChanged && typeof window !== 'undefined' && window.MedAtlasApp?.refreshCatalogFromRegistry) {
          window.MedAtlasApp.refreshCatalogFromRegistry();
        }

        this._emit({ type: 'SYNC_COMPLETE', summary });
        return { ok: true, summary };
      } catch (err) {
        const isAuth = err.code === 'AUTH_ERROR';
        this._status = isAuth ? 'AUTH_ERROR' : 'PENDING_OFFLINE';
        this._lastError = err.message || 'Lỗi đồng bộ GitHub.';
        summary.status = 'ERROR';
        summary.error = this._lastError;
        this._meta.syncHistory.unshift(summary);
        if (this._meta.syncHistory.length > MAX_SYNC_HISTORY) {
          this._meta.syncHistory.length = MAX_SYNC_HISTORY;
        }
        await this._persistMeta();
        this._emit({ type: 'SYNC_ERROR', error: this._lastError });
        return { ok: false, error: this._lastError, summary };
      } finally {
        this._syncing = false;
      }
    }

    async _pushLessonToRemote(localRec, manifest) {
      const reg = window.MedAtlasLessonRegistry;
      const k = localRec.key || lessonKey(localRec.subject_id, localRec.lesson_id);
      const mdPath = this._lessonMdPath(localRec.subject_id, localRec.lesson_id);
      const sourcesPath = this._lessonSourcesPath(localRec.subject_id, localRec.lesson_id);

      await this._putRepoFile(
        mdPath,
        localRec.markdown || '',
        `[MedAtlas Sync] Upsert ${localRec.subject_id}/${localRec.lesson_id} (r${localRec.revision || 1})`
      );

      let hasSources = false;
      if (localRec.sources) {
        hasSources = true;
        const srcText = typeof localRec.sources === 'string'
          ? localRec.sources
          : JSON.stringify(localRec.sources, null, 2);
        await this._putRepoFile(
          sourcesPath,
          srcText,
          `[MedAtlas Sync] Upsert sources ${localRec.subject_id}/${localRec.lesson_id}`
        );
      }

      const contentHash = localRec.content_hash || (await sha256Hex(localRec.markdown || ''));
      manifest.lessons[k] = {
        key: k,
        subject_id: localRec.subject_id,
        lesson_id: localRec.lesson_id,
        title: localRec.title || localRec.lesson_id,
        revision: localRec.revision || 1,
        content_hash: contentHash,
        sources_hash: localRec.sources_hash || null,
        bundle_hash: localRec.bundle_hash || null,
        audit_status: localRec.audit_status || null,
        updated_at: localRec.updated_at || nowIso(),
        updated_by_device: this._config.deviceId,
        deleted: false,
        deleted_at: null,
        restored_at: localRec.restored_at || null,
        md_path: mdPath,
        sources_path: hasSources ? sourcesPath : null,
      };
      this._meta.remoteLessonHashes[k] = contentHash;

      this._internalMutation = true;
      try {
        await reg.updateLessonSyncMeta(localRec.subject_id, localRec.lesson_id, {
          sync_status: 'SYNCED',
          synced_content_hash: contentHash,
          last_synced_at: nowIso(),
        });
      } finally {
        this._internalMutation = false;
      }
    }

    async _pullLessonFromRemote(remoteRec) {
      const reg = window.MedAtlasLessonRegistry;
      const k = remoteRec.key || lessonKey(remoteRec.subject_id, remoteRec.lesson_id);
      const mdFile = await this._getRepoFile(remoteRec.md_path || this._lessonMdPath(remoteRec.subject_id, remoteRec.lesson_id));
      if (!mdFile.exists) {
        throw new Error(`Không tìm thấy file bài học trên GitHub: ${remoteRec.md_path}`);
      }
      let sourcesObj = null;
      if (remoteRec.sources_path) {
        const srcFile = await this._getRepoFile(remoteRec.sources_path);
        if (srcFile.exists && srcFile.content) {
          try { sourcesObj = JSON.parse(srcFile.content); } catch (_) { sourcesObj = null; }
        }
      }

      const existing = reg.getLesson(remoteRec.subject_id, remoteRec.lesson_id);
      const nextRev = existing ? Math.max((existing.revision || 0) + 1, remoteRec.revision || 1) : (remoteRec.revision || 1);
      const contentHash = remoteRec.content_hash || (await sha256Hex(mdFile.content || ''));

      this._internalMutation = true;
      try {
        await reg.commitLessonAtomic({
          lessonRecord: {
            ...(existing || {}),
            subject_id: remoteRec.subject_id,
            lesson_id: remoteRec.lesson_id,
            title: remoteRec.title || remoteRec.lesson_id,
            markdown: mdFile.content,
            sources: sourcesObj,
            content_hash: contentHash,
            sources_hash: remoteRec.sources_hash || null,
            bundle_hash: remoteRec.bundle_hash || null,
            audit_status: remoteRec.audit_status || null,
            revision: nextRev,
            parent_revision: existing?.revision ?? null,
            import_method: 'GITHUB_SYNC',
            generation_mode: 'GITHUB_SYNC',
            change_summary: `Đồng bộ từ GitHub (${remoteRec.updated_by_device || 'remote'})`,
            sync_status: 'SYNCED',
            synced_content_hash: contentHash,
            last_synced_at: nowIso(),
            deleted: false,
            deleted_at: null,
          },
          historyEntry: {
            action: existing ? 'SYNC_PULL_UPDATE' : 'SYNC_PULL_NEW',
            status: 'SUCCESS',
            warning_count: 0,
          },
        });
      } finally {
        this._internalMutation = false;
      }

      this._meta.remoteLessonHashes[k] = contentHash;
    }

    async _recordConflictFromRemote(localRec, remoteRec, conflictType = 'CONTENT_CONFLICT') {
      const reg = window.MedAtlasLessonRegistry;
      const k = remoteRec.key || lessonKey(remoteRec.subject_id, remoteRec.lesson_id);
      const mdFile = await this._getRepoFile(remoteRec.md_path || this._lessonMdPath(remoteRec.subject_id, remoteRec.lesson_id));
      let remoteSources = null;
      if (remoteRec.sources_path) {
        const srcFile = await this._getRepoFile(remoteRec.sources_path);
        if (srcFile.exists && srcFile.content) {
          try { remoteSources = JSON.parse(srcFile.content); } catch (_) { remoteSources = null; }
        }
      }

      const conflict = {
        id: `cfl_${sanitizePathSegment(k)}_${String(remoteRec.content_hash || Date.now()).slice(0, 8)}`,
        key: k,
        conflict_type: conflictType,
        subject_id: remoteRec.subject_id,
        lesson_id: remoteRec.lesson_id,
        title: localRec?.title || remoteRec.title || remoteRec.lesson_id,
        local_revision: localRec?.revision || 1,
        local_hash: localRec?.content_hash || null,
        local_markdown: localRec?.markdown || '',
        local_sources: localRec?.sources || null,
        local_updated_at: localRec?.updated_at || null,
        remote_revision: remoteRec.revision || 1,
        remote_hash: remoteRec.content_hash || null,
        remote_markdown: mdFile.exists ? mdFile.content : '',
        remote_sources: remoteSources,
        remote_updated_at: remoteRec.updated_at || null,
        remote_device: remoteRec.updated_by_device || 'Thiết bị khác',
        detected_at: nowIso(),
        status: 'OPEN',
        resolution: null,
      };

      const idx = (this._meta.conflicts || []).findIndex((c) => c.key === k && c.status === 'OPEN');
      if (idx >= 0) {
        this._meta.conflicts[idx] = conflict;
      } else {
        this._meta.conflicts.unshift(conflict);
      }

      if (localRec) {
        this._internalMutation = true;
        try {
          await reg.updateLessonSyncMeta(remoteRec.subject_id, remoteRec.lesson_id, {
            sync_status: 'CONFLICT',
          });
        } finally {
          this._internalMutation = false;
        }
      }
      return conflict;
    }

    /**
     * Resolve an open conflict explicitly chosen by the user:
     * - 'KEEP_LOCAL': push local version to GitHub (updates remote to match local)
     * - 'KEEP_REMOTE': pull remote version as next revision (local preserved in revisions for rollback)
     * - 'KEEP_BOTH': keep local lesson + save remote version as a separate copy lesson
     */
    async resolveConflict(conflictId, strategy = 'KEEP_LOCAL') {
      await this.hydrate();
      const idx = (this._meta.conflicts || []).findIndex((c) => c.id === conflictId && c.status === 'OPEN');
      if (idx < 0) {
        throw new Error('Không tìm thấy xung đột đang mở để xử lý.');
      }
      const cfl = this._meta.conflicts[idx];
      const reg = window.MedAtlasLessonRegistry;
      const k = cfl.key;

      if (strategy === 'KEEP_LOCAL') {
        // Re-fetch manifest and force-push local version
        const manifestFile = await this._getRepoFile(this._manifestPath());
        const manifest = manifestFile.exists && manifestFile.content
          ? JSON.parse(manifestFile.content)
          : { schema_version: '1.0', subjects: {}, lessons: {}, tombstones: {} };
        const localRec = reg.getLesson(cfl.subject_id, cfl.lesson_id);
        if (!localRec) throw new Error('Không tìm thấy bản cục bộ.');
        delete manifest.tombstones?.[k];
        await this._pushLessonToRemote(localRec, manifest);
        manifest.updated_at = nowIso();
        manifest.updated_by_device = this._config.deviceId;
        await this._putRepoFile(
          this._manifestPath(),
          JSON.stringify(manifest, null, 2),
          `[MedAtlas Sync] Resolve conflict (KEEP_LOCAL) ${cfl.subject_id}/${cfl.lesson_id}`,
          manifestFile.sha
        );
      } else if (strategy === 'KEEP_REMOTE') {
        const existing = reg.getLesson(cfl.subject_id, cfl.lesson_id);
        const nextRev = Math.max((existing?.revision || 0) + 1, (cfl.remote_revision || 1) + 1);
        this._internalMutation = true;
        try {
          await reg.commitLessonAtomic({
            lessonRecord: {
              ...(existing || {}),
              subject_id: cfl.subject_id,
              lesson_id: cfl.lesson_id,
              title: cfl.title,
              markdown: cfl.remote_markdown,
              sources: cfl.remote_sources,
              content_hash: cfl.remote_hash,
              revision: nextRev,
              parent_revision: existing?.revision ?? null,
              import_method: 'GITHUB_SYNC',
              generation_mode: 'CONFLICT_KEEP_REMOTE',
              change_summary: 'Xử lý xung đột: chọn bản từ GitHub (bản cũ vẫn giữ trong lịch sử revision)',
              sync_status: 'SYNCED',
              synced_content_hash: cfl.remote_hash,
              last_synced_at: nowIso(),
              deleted: false,
              deleted_at: null,
            },
            historyEntry: {
              action: 'CONFLICT_KEEP_REMOTE',
              status: 'SUCCESS',
              warning_count: 0,
            },
          });
        } finally {
          this._internalMutation = false;
        }
        this._meta.remoteLessonHashes[k] = cfl.remote_hash;
      } else if (strategy === 'KEEP_BOTH') {
        // Save remote copy under a new lesson_id, then push local as main lesson
        const copySlug = `${cfl.lesson_id}-copy-${String(cfl.remote_hash || Date.now()).slice(0, 6)}`;
        this._internalMutation = true;
        try {
          await reg.commitLessonAtomic({
            lessonRecord: {
              subject_id: cfl.subject_id,
              lesson_id: copySlug,
              title: `${cfl.title} (Bản từ ${cfl.remote_device})`,
              markdown: cfl.remote_markdown,
              sources: cfl.remote_sources,
              content_hash: cfl.remote_hash,
              revision: 1,
              import_method: 'GITHUB_SYNC',
              generation_mode: 'CONFLICT_COPY',
              change_summary: `Tách bản sao từ xung đột với ${cfl.remote_device}`,
              sync_status: 'PENDING_SYNC',
            },
            historyEntry: {
              action: 'CONFLICT_KEEP_BOTH',
              status: 'SUCCESS',
              warning_count: 0,
            },
          });
        } finally {
          this._internalMutation = false;
        }
        // Push both main (local) and copy to remote
        const manifestFile = await this._getRepoFile(this._manifestPath());
        const manifest = manifestFile.exists && manifestFile.content
          ? JSON.parse(manifestFile.content)
          : { schema_version: '1.0', subjects: {}, lessons: {}, tombstones: {} };
        const localMain = reg.getLesson(cfl.subject_id, cfl.lesson_id);
        const localCopy = reg.getLesson(cfl.subject_id, copySlug);
        if (localMain) await this._pushLessonToRemote(localMain, manifest);
        if (localCopy) await this._pushLessonToRemote(localCopy, manifest);
        manifest.updated_at = nowIso();
        manifest.updated_by_device = this._config.deviceId;
        await this._putRepoFile(
          this._manifestPath(),
          JSON.stringify(manifest, null, 2),
          `[MedAtlas Sync] Resolve conflict (KEEP_BOTH) ${cfl.subject_id}/${cfl.lesson_id}`,
          manifestFile.sha
        );
      } else {
        throw new Error(`Chiến lược xử lý xung đột không hợp lệ: ${strategy}`);
      }

      this._meta.conflicts[idx] = {
        ...cfl,
        status: 'RESOLVED',
        resolution: strategy,
        resolved_at: nowIso(),
      };
      await this._persistMeta();

      const remaining = this.getConflicts();
      this._status = remaining.length > 0 ? 'CONFLICT' : 'SYNCED';

      if (typeof window !== 'undefined' && window.MedAtlasApp?.refreshCatalogFromRegistry) {
        window.MedAtlasApp.refreshCatalogFromRegistry(cfl.subject_id, cfl.lesson_id);
      }
      this._emit({ type: 'CONFLICT_RESOLVED', conflictId, strategy });
      return { ok: true, conflictId, strategy };
    }
  }

  return new GitHubSyncEngine();
}));
