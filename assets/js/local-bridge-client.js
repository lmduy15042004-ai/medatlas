/* ==========================================================================
   MedAtlas Local Bridge Client & Lesson Inbox Engine (A03-G.4)
   - Connects to localhost-only MedAtlas Local Bridge (127.0.0.1:47821)
   - Persists staged inbox bundles in IndexedDB store `bridge_inbox`
   - Verifies SHA-256 integrity of received files before staging
   - ALWAYS routes through MedAtlasLessonImport.prepareImport() first
   - NEVER auto-commits; requires explicit user confirmation via commitInboxItem()
   ========================================================================== */

(function () {
  'use strict';

  const CFG_KEY = 'med-atlas-local-bridge-cfg';
  const STORE_INBOX = 'bridge_inbox';
  const DEFAULT_BRIDGE_ORIGIN = ['http', '://', '127.0.0.1', ':47821'].join('');
  const DEFAULT_CFG = {
    url: DEFAULT_BRIDGE_ORIGIN,
    token: '',
    enabled: false,
    pollIntervalMs: 3000,
    archiveOnAck: true,
  };

  function nowIso() {
    return new Date().toISOString();
  }

  async function sha256Hex(text) {
    const str = String(text || '');
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
      return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    return null;
  }

  function loadConfig() {
    try {
      const raw = localStorage.getItem(CFG_KEY);
      if (!raw) return { ...DEFAULT_CFG };
      const parsed = JSON.parse(raw);
      return { ...DEFAULT_CFG, ...(parsed || {}) };
    } catch (_) {
      return { ...DEFAULT_CFG };
    }
  }

  function saveConfig(patch) {
    const next = { ...loadConfig(), ...(patch || {}) };
    const cleanUrl = String(next.url || DEFAULT_BRIDGE_ORIGIN).trim().replace(/\/+$/, '');
    let parsed;
    try {
      parsed = new URL(cleanUrl);
    } catch (_) {
      throw new Error('Địa chỉ Local Bridge không hợp lệ.');
    }
    if (!['http:', 'https:'].includes(parsed.protocol) || !['127.0.0.1', 'localhost'].includes(parsed.hostname)) {
      throw new Error('Local Bridge chỉ chấp nhận địa chỉ localhost (127.0.0.1 hoặc localhost).');
    }
    next.url = cleanUrl;
    localStorage.setItem(CFG_KEY, JSON.stringify(next));
    return next;
  }

  class LocalBridgeClient {
    constructor() {
      this._cfg = loadConfig();
      this._status = 'DISCONNECTED'; // DISCONNECTED | CONNECTING | CONNECTED | AUTH_ERROR | OFFLINE
      this._lastError = null;
      this._lastHealth = null;
      this._pollTimer = null;
      this._polling = false;
      this._items = new Map();
      this._listeners = new Set();
      this._hydrated = false;
    }

    getConfig() {
      return { ...this._cfg };
    }

    configure(patch = {}) {
      this._cfg = saveConfig(patch);
      this._emit({ type: 'CONFIG_UPDATED', config: this.getConfig() });
      if (this._cfg.enabled && this._cfg.token) {
        this.startPolling();
      } else {
        this.stopPolling();
        if (!this._cfg.enabled) {
          this._setStatus('DISCONNECTED', null);
        }
      }
      return this.getConfig();
    }

    getStatus() {
      return {
        status: this._status,
        lastError: this._lastError,
        lastHealth: this._lastHealth,
        enabled: this._cfg.enabled,
        url: this._cfg.url,
        hasToken: Boolean(this._cfg.token),
        pendingCount: this.getPendingItems().length,
        totalCount: this._items.size,
      };
    }

    onChange(fn) {
      this._listeners.add(fn);
      return () => this._listeners.delete(fn);
    }

    _emit(evt) {
      for (const fn of this._listeners) {
        try { fn(evt); } catch (_) {}
      }
    }

    _setStatus(status, err = null) {
      const changed = this._status !== status || this._lastError !== err;
      this._status = status;
      this._lastError = err;
      if (changed) this._emit({ type: 'STATUS_CHANGED', status: this.getStatus() });
    }

    async hydrate() {
      if (this._hydrated) return this.getAllItems();
      const reg = window.MedAtlasLessonRegistry;
      if (reg && reg.getAllStoreRecords) {
        try {
          const rows = await reg.getAllStoreRecords(STORE_INBOX);
          this._items.clear();
          for (const row of rows) {
            if (row && row.id) this._items.set(row.id, row);
          }
        } catch (_) {}
      }
      this._hydrated = true;
      this._emit({ type: 'INBOX_UPDATED', items: this.getAllItems() });
      if (this._cfg.enabled && this._cfg.token) {
        this.startPolling();
      }
      return this.getAllItems();
    }

    getAllItems() {
      return Array.from(this._items.values()).sort((a, b) =>
        String(b.received_at || '').localeCompare(String(a.received_at || ''))
      );
    }

    getPendingItems() {
      return this.getAllItems().filter((x) =>
        x.inbox_status === 'PENDING_REVIEW' || x.inbox_status === 'CONFLICT' || x.inbox_status === 'VALIDATION_ERROR'
      );
    }

    getItem(id) {
      return this._items.get(id) || null;
    }

    async _persistItem(item) {
      this._items.set(item.id, item);
      const reg = window.MedAtlasLessonRegistry;
      if (reg && reg.putStoreRecord) {
        try { await reg.putStoreRecord(STORE_INBOX, item); } catch (_) {}
      }
      this._emit({ type: 'INBOX_UPDATED', items: this.getAllItems(), item });
      return item;
    }

    async _fetchBridge(path, { method = 'GET', body = null, timeoutMs = 4000 } = {}) {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
      try {
        const headers = {};
        if (this._cfg.token) headers['X-Bridge-Token'] = this._cfg.token;
        if (body !== null) headers['Content-Type'] = 'application/json';
        const res = await fetch(`${this._cfg.url}${path}`, {
          method,
          headers,
          body: body !== null ? JSON.stringify(body) : undefined,
          signal: ctrl ? ctrl.signal : undefined,
          cache: 'no-store',
        });
        const data = await res.json().catch(() => ({}));
        return { ok: res.ok, status: res.status, data };
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    async checkHealth() {
      try {
        const res = await this._fetchBridge('/health', { timeoutMs: 2500 });
        if (!res.ok) {
          this._setStatus('OFFLINE', `HTTP ${res.status}`);
          return { ok: false, status: this._status, error: this._lastError };
        }
        this._lastHealth = res.data;
        if (this._cfg.token && !res.data.authenticated) {
          this._setStatus('AUTH_ERROR', 'Sai Bridge Token — vui lòng kiểm tra lại token từ terminal.');
          return { ok: false, status: 'AUTH_ERROR', error: this._lastError };
        }
        if (!this._cfg.token) {
          this._setStatus('AUTH_ERROR', 'Chưa nhập Bridge Token.');
          return { ok: false, status: 'AUTH_ERROR', error: this._lastError };
        }
        this._setStatus('CONNECTED', null);
        return { ok: true, status: 'CONNECTED', health: res.data };
      } catch (err) {
        this._setStatus('OFFLINE', 'Local Bridge chưa chạy hoặc không thể kết nối.');
        return { ok: false, status: 'OFFLINE', error: this._lastError };
      }
    }

    startPolling() {
      this.stopPolling();
      if (!this._cfg.enabled || !this._cfg.token) return;
      this.pollOnce().catch(() => {});
      const interval = Math.max(1200, Number(this._cfg.pollIntervalMs) || 3000);
      this._pollTimer = setInterval(() => {
        if (!this._polling) {
          this.pollOnce().catch(() => {});
        }
      }, interval);
    }

    stopPolling() {
      if (this._pollTimer) {
        clearInterval(this._pollTimer);
        this._pollTimer = null;
      }
    }

    _getImportContext() {
      const app = window.MedAtlasApp;
      const subjects = app?.getAllSubjects ? app.getAllSubjects() : (app?.getSubjects ? app.getSubjects() : []);
      const currentSubjectId = app?.getCurrentSubjectId ? app.getCurrentSubjectId() : null;
      const catalog = app?.getCatalog ? app.getCatalog() : null;
      return { subjects, currentSubjectId, catalog };
    }

    async pollOnce() {
      if (this._polling) return { ok: false, skipped: true };
      this._polling = true;
      try {
        const health = await this.checkHealth();
        if (!health.ok) return health;

        const inboxRes = await this._fetchBridge('/api/inbox', { timeoutMs: 4000 });
        if (inboxRes.status === 401) {
          this._setStatus('AUTH_ERROR', 'Token bị từ chối (401).');
          return { ok: false, status: 'AUTH_ERROR' };
        }
        if (!inboxRes.ok) {
          this._setStatus('OFFLINE', `Lỗi đọc hộp thư (${inboxRes.status})`);
          return { ok: false, status: 'OFFLINE' };
        }

        const remoteItems = Array.isArray(inboxRes.data?.items) ? inboxRes.data.items : [];
        const staged = [];

        for (const rItem of remoteItems) {
          if (!rItem || rItem.status !== 'READY') continue;
          const existingSame = this.getAllItems().find(
            (x) => x.bundle_hash && x.bundle_hash === rItem.bundle_hash && x.inbox_status !== 'REJECTED'
          );
          if (existingSame) continue;

          const detailRes = await this._fetchBridge(`/api/inbox/${encodeURIComponent(rItem.id)}`, { timeoutMs: 8000 });
          if (!detailRes.ok || !detailRes.data?.bundle) continue;

          const stagedRec = await this.stageBundleFromBridge(detailRes.data.bundle);
          staged.push(stagedRec);
        }

        return { ok: true, remoteCount: remoteItems.length, newlyStaged: staged.length, staged };
      } catch (err) {
        this._setStatus('OFFLINE', err?.message || 'Mất kết nối Local Bridge');
        return { ok: false, error: this._lastError };
      } finally {
        this._polling = false;
      }
    }

    /**
     * Stages a bridge bundle into IndexedDB `bridge_inbox` using MedAtlasLessonImport.prepareImport().
     * NEVER auto-commits.
     */
    async stageBundleFromBridge(bundle) {
      const imp = window.MedAtlasLessonImport;
      if (!imp || !imp.prepareImport) {
        throw new Error('MedAtlasLessonImport chưa sẵn sàng.');
      }

      const integrityWarnings = [];
      let shaVerified = true;
      if (bundle.sha256_md) {
        const calcMd = await sha256Hex(bundle.markdown || '');
        if (calcMd && calcMd !== bundle.sha256_md) {
          shaVerified = false;
          integrityWarnings.push('SHA-256 của file Markdown không khớp giữa Bridge và Hub.');
        }
      }
      if (bundle.sources_json_text && bundle.sha256_sources) {
        const calcSrc = await sha256Hex(bundle.sources_json_text);
        if (calcSrc && calcSrc !== bundle.sha256_sources) {
          shaVerified = false;
          integrityWarnings.push('SHA-256 của file .sources.json không khớp giữa Bridge và Hub.');
        }
      }

      const meta = bundle.metadata || {};
      const ctx = this._getImportContext();
      const prep = await imp.prepareImport(
        {
          import_method: 'LOCAL_BRIDGE',
          markdown: bundle.markdown || '',
          sourcesJsonText: bundle.sources_json_text || null,
          fileName: bundle.md_filename || `${bundle.slug}.md`,
          sourcesFileName: bundle.sources_filename || null,
          subject_id: meta.subject_id || ctx.currentSubjectId || undefined,
          lesson_id: meta.lesson_id || bundle.slug,
          request_id: meta.request_id || undefined,
          workflow_version: meta.workflow_version || undefined,
          generation_mode: meta.generation_mode || undefined,
          parent_revision: meta.parent_revision ? Number(meta.parent_revision) : undefined,
        },
        ctx
      );

      const preparedItem = prep.items && prep.items[0] ? prep.items[0] : null;
      let inboxStatus = 'PENDING_REVIEW';
      if (!shaVerified || !preparedItem || preparedItem.validation?.can_import === false) {
        inboxStatus = 'VALIDATION_ERROR';
      } else if (preparedItem.status === 'PERSONAL_EDIT_CONFLICT' || preparedItem.conflict?.status === 'CONFLICT') {
        inboxStatus = 'CONFLICT';
      } else if (preparedItem.status === 'DUPLICATE' || preparedItem.conflict?.status === 'DUPLICATE') {
        inboxStatus = 'DUPLICATE';
      }

      let matchedRequest = null;
      if (meta.request_id && window.MedAtlasComposer?.getRequest) {
        matchedRequest = window.MedAtlasComposer.getRequest(meta.request_id) || null;
      }

      const inboxId = `brg_${bundle.slug}_${String(bundle.bundle_hash || Date.now()).slice(0, 10)}`;
      const record = {
        id: inboxId,
        bundle_id: bundle.id || bundle.slug,
        slug: bundle.slug,
        bundle_hash: bundle.bundle_hash || null,
        sha256_md: bundle.sha256_md || null,
        sha256_sources: bundle.sha256_sources || null,
        sha_verified: shaVerified,
        has_sources: Boolean(bundle.has_sources || bundle.sources_json_text),
        md_filename: bundle.md_filename || `${bundle.slug}.md`,
        sources_filename: bundle.sources_filename || null,
        received_at: nowIso(),
        inbox_status: inboxStatus,
        request_id: meta.request_id || preparedItem?.request_id || null,
        matched_request_title: matchedRequest?.lessonTitle || null,
        warnings: [...(bundle.warnings || []), ...integrityWarnings],
        prepared_item: preparedItem,
        committed: false,
        commit_result: null,
      };

      return this._persistItem(record);
    }

    /**
     * Explicit user-confirmed commit. Routes through MedAtlasLessonImport.commitImport().
     */
    async commitInboxItem(inboxId, options = {}) {
      const rec = this._items.get(inboxId);
      if (!rec) throw new Error('Không tìm thấy mục trong Lesson Inbox.');
      if (!rec.sha_verified) {
        throw new Error('Không thể nhập bài: kiểm tra toàn vẹn SHA-256 thất bại.');
      }
      if (!rec.prepared_item) {
        throw new Error('Không có dữ liệu bài học đã chuẩn hóa để nhập.');
      }

      const imp = window.MedAtlasLessonImport;
      const itemToCommit = { ...rec.prepared_item };
      if (options.subjectId) {
        itemToCommit.subject_id = options.subjectId;
      }
      const existingBefore = window.MedAtlasLessonRegistry?.getLesson?.(
        itemToCommit.subject_id,
        itemToCommit.lesson_id
      );
      const prevRevision = existingBefore?.revision || null;

      const res = await imp.commitImport(itemToCommit, {
        conflictAction: options.conflictAction || 'OVERWRITE',
        preserveUserMedia: options.preserveUserMedia !== false,
        expectedRevision: options.expectedRevision,
      });

      if (res && res.skipped) {
        return { ok: true, skipped: true, reason: res.reason, record: rec };
      }

      rec.inbox_status = 'IMPORTED';
      rec.committed = true;
      rec.committed_at = nowIso();
      rec.commit_result = {
        subject_id: res.record?.subject_id,
        lesson_id: res.record?.lesson_id,
        revision: res.record?.revision,
        previous_revision: prevRevision,
        history_id: res.historyEntry?.id || null,
      };
      await this._persistItem(rec);

      if (this._status === 'CONNECTED' && rec.bundle_id) {
        try {
          await this._fetchBridge(`/api/inbox/${encodeURIComponent(rec.bundle_id)}/ack`, {
            method: 'POST',
            body: { archive: this._cfg.archiveOnAck !== false },
          });
        } catch (_) {}
      }

      if (window.MedAtlasApp?.refreshCatalogFromRegistry) {
        window.MedAtlasApp.refreshCatalogFromRegistry(
          rec.commit_result.subject_id,
          rec.commit_result.lesson_id
        );
      }

      if (window.MedAtlasGitHubSync?.markLocalLessonChanged) {
        window.MedAtlasGitHubSync.markLocalLessonChanged(
          rec.commit_result.subject_id,
          rec.commit_result.lesson_id,
          'LOCAL_BRIDGE_IMPORT'
        ).catch(() => {});
      }

      return { ok: true, commitResult: res, record: rec };
    }

    async rejectInboxItem(inboxId, reason = 'Người dùng từ chối') {
      const rec = this._items.get(inboxId);
      if (!rec) return null;
      rec.inbox_status = 'REJECTED';
      rec.rejected_at = nowIso();
      rec.reject_reason = reason;
      await this._persistItem(rec);

      if (this._status === 'CONNECTED' && rec.bundle_id) {
        try {
          await this._fetchBridge(`/api/inbox/${encodeURIComponent(rec.bundle_id)}/reject`, {
            method: 'POST',
            body: { reason, archive: true },
          });
        } catch (_) {}
      }
      return rec;
    }

    async rollbackInboxItem(inboxId) {
      const rec = this._items.get(inboxId);
      if (!rec || !rec.commit_result) {
        throw new Error('Mục này chưa được nhập nên không thể hoàn tác.');
      }
      const imp = window.MedAtlasLessonImport;
      const reg = window.MedAtlasLessonRegistry;
      const { subject_id, lesson_id, revision, previous_revision } = rec.commit_result;
      let targetRev = previous_revision;
      if (!targetRev && reg?.getRevisions) {
        const revs = reg.getRevisions(subject_id, lesson_id);
        const prev = revs.find((r) => r.revision < revision);
        targetRev = prev ? prev.revision : (revs[1]?.revision || null);
      }
      if (!targetRev) {
        throw new Error('Không có phiên bản trước đó để hoàn tác.');
      }
      const rb = await imp.rollbackImport(subject_id, lesson_id, targetRev);
      rec.inbox_status = 'ROLLED_BACK';
      rec.rolled_back_at = nowIso();
      await this._persistItem(rec);

      if (window.MedAtlasApp?.refreshCatalogFromRegistry) {
        window.MedAtlasApp.refreshCatalogFromRegistry(
          rec.commit_result.subject_id,
          rec.commit_result.lesson_id
        );
      }
      return { ok: true, rollbackResult: rb, record: rec };
    }

    async clearResolvedItems() {
      const reg = window.MedAtlasLessonRegistry;
      for (const [id, rec] of Array.from(this._items.entries())) {
        if (rec.inbox_status === 'IMPORTED' || rec.inbox_status === 'REJECTED' || rec.inbox_status === 'ROLLED_BACK') {
          this._items.delete(id);
          if (reg && reg.deleteStoreRecord) {
            try { await reg.deleteStoreRecord(STORE_INBOX, id); } catch (_) {}
          }
        }
      }
      this._emit({ type: 'INBOX_UPDATED', items: this.getAllItems() });
    }
  }

  window.MedAtlasLocalBridge = new LocalBridgeClient();
})();
