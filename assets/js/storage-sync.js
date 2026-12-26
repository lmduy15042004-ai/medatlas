/* ==========================================================================
   Med Atlas — Local-First Store, Private GitHub Gist Sync & KnowledgeProvider
   See ADR-0001 (NotebookLM Manual Bridge) & ADR-0002 (Local-First Gist Sync)
   ========================================================================== */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'med-atlas-smart-v1';
  const GIST_CFG_KEY = 'med-atlas-gist-config';
  const GEMINI_CFG_KEY = 'med-atlas-gemini-config';
  const SYNC_FILENAME = 'med-atlas-sync.json';

  function nowIso() {
    return new Date().toISOString();
  }

  function genId(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function defaultData() {
    return {
      schemaVersion: 1,
      updatedAt: nowIso(),
      inquiries: [],
      searchHistory: [],
      readingPositions: {},
      recentLessons: [],
      notebookLinks: {},
      lessonDrafts: {},
    };
  }

  function safeParse(raw, fallback) {
    try {
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  class LocalFirstStore {
    constructor() {
      this.data = this._load();
      this.listeners = new Set();
      this.syncListeners = new Set();
      this.syncState = {
        status: 'idle', // idle | syncing | synced | offline | error | unconfigured
        lastSyncedAt: null,
        error: null,
        gistUrl: null,
      };
      this._syncTimer = null;
      this._lastSubmitMap = new Map();
      this._initSyncLifecycle();
    }

    _load() {
      const parsed = safeParse(localStorage.getItem(STORAGE_KEY), null);
      if (!parsed || typeof parsed !== 'object') return defaultData();
      return {
        ...defaultData(),
        ...parsed,
        inquiries: Array.isArray(parsed.inquiries) ? parsed.inquiries : [],
        searchHistory: Array.isArray(parsed.searchHistory) ? parsed.searchHistory : [],
        readingPositions: parsed.readingPositions && typeof parsed.readingPositions === 'object' ? parsed.readingPositions : {},
        recentLessons: Array.isArray(parsed.recentLessons) ? parsed.recentLessons : [],
        notebookLinks: parsed.notebookLinks && typeof parsed.notebookLinks === 'object' ? parsed.notebookLinks : {},
        lessonDrafts: parsed.lessonDrafts && typeof parsed.lessonDrafts === 'object' ? parsed.lessonDrafts : {},
      };
    }

    _save(triggerSync = true) {
      this.data.updatedAt = nowIso();
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
      } catch (err) {
        console.warn('[MedAtlasStore] localStorage quota warning:', err);
      }
      this._emit();
      if (triggerSync) this._scheduleSync();
    }

    subscribe(fn) {
      this.listeners.add(fn);
      return () => this.listeners.delete(fn);
    }

    subscribeSync(fn) {
      this.syncListeners.add(fn);
      fn(this.syncState);
      return () => this.syncListeners.delete(fn);
    }

    _emit() {
      this.listeners.forEach(fn => {
        try { fn(this.data); } catch (e) { console.error(e); }
      });
    }

    _emitSync(patch) {
      this.syncState = { ...this.syncState, ...patch };
      this.syncListeners.forEach(fn => {
        try { fn(this.syncState); } catch (e) { console.error(e); }
      });
    }

    // ---------- Inquiries ----------
    getInquiries(bookId = null) {
      const list = this.data.inquiries.filter(q => !q.deleted);
      if (!bookId) return list;
      return list.filter(q => q.primaryBookId === bookId || (q.bookIds || []).includes(bookId));
    }

    getInquiryById(id) {
      return this.data.inquiries.find(q => q.id === id && !q.deleted) || null;
    }

    getBookRibbonSummary(bookId) {
      const items = this.getInquiries(bookId);
      if (!items.length) {
        return { state: 'BOOKMARK_NONE', total: 0, unread: 0, pending: 0, error: 0 };
      }
      const pending = items.filter(q => q.status === 'pending').length;
      const error = items.filter(q => q.status === 'error').length;
      const unread = items.filter(q => q.status === 'answered' && !q.isRead).length;
      let state = 'BOOKMARK_ANSWERED';
      if (pending > 0) state = 'BOOKMARK_PENDING';
      else if (error > 0) state = 'BOOKMARK_ERROR';
      else if (unread > 0) state = 'BOOKMARK_UNREAD';
      return { state, total: items.length, unread, pending, error };
    }

    createInquiry({ primaryBookId, bookIds = [], lessonIds = [], questionText, queryType = 'TYPE_C' }) {
      const cleanText = String(questionText || '').trim();
      if (!cleanText || !primaryBookId) return null;

      // Idempotency guard: prevent accidental duplicate within 4 seconds
      const idemKey = `${primaryBookId}::${cleanText.toLowerCase()}`;
      const recent = this._lastSubmitMap.get(idemKey);
      if (recent && Date.now() - recent.ts < 4000) {
        const existing = this.getInquiryById(recent.id);
        if (existing) return existing;
      }

      const uniqueBooks = Array.from(new Set([primaryBookId, ...(bookIds || [])].filter(Boolean)));
      const uniqueLessons = Array.from(new Set((lessonIds || []).filter(Boolean)));
      const ts = nowIso();
      const inquiry = {
        id: genId('inq'),
        primaryBookId,
        bookIds: uniqueBooks,
        lessonIds: uniqueLessons,
        questionText: cleanText,
        queryType,
        status: 'pending',
        isPinned: false,
        isRead: true,
        understanding: 'unreviewed', // unreviewed | understood | review
        personalNote: '',
        answers: [],
        createdAt: ts,
        updatedAt: ts,
      };
      this.data.inquiries.unshift(inquiry);
      this._lastSubmitMap.set(idemKey, { id: inquiry.id, ts: Date.now() });
      this._save(true);
      return inquiry;
    }

    updateInquiry(id, patch) {
      const idx = this.data.inquiries.findIndex(q => q.id === id);
      if (idx < 0) return null;
      this.data.inquiries[idx] = {
        ...this.data.inquiries[idx],
        ...patch,
        updatedAt: nowIso(),
      };
      this._save(true);
      return this.data.inquiries[idx];
    }

    deleteInquiry(id) {
      return this.updateInquiry(id, { deleted: true });
    }

    addAnswer(inquiryId, { content, provider = 'notebooklm-manual-bridge', citations = [] }) {
      const inq = this.getInquiryById(inquiryId);
      if (!inq) return null;
      const cleanContent = String(content || '').trim();
      if (!cleanContent) return null;
      const nextVersion = (inq.answers?.length || 0) + 1;
      const answer = {
        id: genId('ans'),
        content: cleanContent,
        provider,
        version: nextVersion,
        citations: Array.isArray(citations) ? citations.map(c => ({
          id: c.id || genId('cit'),
          label: c.label || c.heading || 'Nguồn tham khảo',
          bookId: c.bookId || inq.primaryBookId,
          lessonId: c.lessonId || null,
          paragraphId: c.paragraphId || null,
          excerpt: c.excerpt || '',
          url: c.url || null,
        })) : [],
        createdAt: nowIso(),
      };
      const answers = [...(inq.answers || []), answer];
      return this.updateInquiry(inquiryId, {
        answers,
        status: 'answered',
        isRead: false,
      });
    }

    // ---------- Search History & Reading Positions ----------
    addSearchHistory(entry) {
      const q = String(entry?.query || '').trim();
      if (!q) return;
      const filtered = this.data.searchHistory.filter(h => h.query.toLowerCase() !== q.toLowerCase());
      filtered.unshift({
        id: genId('sh'),
        query: q,
        mode: entry.mode || 'AUTO',
        bookId: entry.bookId || null,
        lessonId: entry.lessonId || null,
        paragraphId: entry.paragraphId || null,
        label: entry.label || null,
        createdAt: nowIso(),
      });
      this.data.searchHistory = filtered.slice(0, 20);
      this._save(false); // local fast save without spamming gist
    }

    recordRecentLesson({ bookId, lessonId, title, subjectTitle }) {
      if (!bookId || !lessonId) return;
      const list = this.data.recentLessons.filter(r => !(r.bookId === bookId && r.lessonId === lessonId));
      list.unshift({ bookId, lessonId, title, subjectTitle, visitedAt: nowIso() });
      this.data.recentLessons = list.slice(0, 12);
      this._save(false);
    }

    saveReadingPosition(bookId, { lessonId, paragraphId = null, scrollTop = 0 }) {
      if (!bookId || !lessonId) return;
      this.data.readingPositions[bookId] = {
        lessonId,
        paragraphId,
        scrollTop: Math.round(scrollTop || 0),
        updatedAt: nowIso(),
      };
      this._save(false);
    }

    getReadingPosition(bookId) {
      return this.data.readingPositions[bookId] || null;
    }

    // ---------- Synced Lesson Drafts (Markdown edited via Word Editor) ----------
    getLessonDraft(bookId, lessonId) {
      if (!bookId || !lessonId) return null;
      const key = `${bookId}:${lessonId}`;
      const entry = this.data.lessonDrafts && this.data.lessonDrafts[key];
      if (!entry || typeof entry.content !== 'string') return null;
      return entry;
    }

    saveLessonDraft(bookId, lessonId, content, meta = {}) {
      if (!bookId || !lessonId) return null;
      const key = `${bookId}:${lessonId}`;
      if (!this.data.lessonDrafts || typeof this.data.lessonDrafts !== 'object') {
        this.data.lessonDrafts = {};
      }
      this.data.lessonDrafts[key] = {
        content: String(content || ''),
        baseHash: meta.baseHash || this.data.lessonDrafts[key]?.baseHash || null,
        updatedAt: nowIso(),
      };
      this._save(true);
      return this.data.lessonDrafts[key];
    }

    // ---------- Notebook Links ----------
    setNotebookLink(bookId, { url, title = '', status = 'linked' }) {
      if (!bookId) return;
      if (!url) {
        delete this.data.notebookLinks[bookId];
      } else {
        this.data.notebookLinks[bookId] = {
          url: url.trim(),
          title: title.trim(),
          status,
          lastVerifiedAt: nowIso(),
        };
      }
      this._save(true);
    }

    getNotebookLink(subject) {
      const override = this.data.notebookLinks[subject.id];
      if (override && override.url) return override;
      if (subject.notebookUrl) {
        return {
          url: subject.notebookUrl,
          title: `NotebookLM · ${subject.title}`,
          status: 'linked',
          lastVerifiedAt: null,
        };
      }
      return null;
    }

    // ---------- Export / Import JSON Backup ----------
    exportJson() {
      return JSON.stringify(this.data, null, 2);
    }

    importJson(rawText) {
      const parsed = JSON.parse(rawText);
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.inquiries)) {
        throw new Error('File JSON không đúng định dạng Med Atlas.');
      }
      this.data = this._mergeDatasets(this.data, parsed);
      this._save(true);
      return this.data;
    }

    // ---------- Private GitHub Gist Two-Way Sync ----------
    getGistConfig() {
      return safeParse(localStorage.getItem(GIST_CFG_KEY), { token: '', gistId: '', username: '' });
    }

    saveGistConfig(cfg) {
      localStorage.setItem(GIST_CFG_KEY, JSON.stringify({
        token: (cfg.token || '').trim(),
        gistId: (cfg.gistId || '').trim(),
        username: (cfg.username || '').trim(),
      }));
    }

    disconnectGist() {
      localStorage.removeItem(GIST_CFG_KEY);
      this._emitSync({ status: 'unconfigured', lastSyncedAt: null, error: null, gistUrl: null });
    }

    // ---------- Local-only Gemini API (BYOK) Config (never synced to Gist) ----------
    getGeminiConfig() {
      const parsed = safeParse(localStorage.getItem(GEMINI_CFG_KEY), null);
      return {
        apiKey: (parsed?.apiKey || '').trim(),
        model: (parsed?.model || 'gemini-3.8-flash').trim(),
        autoAnswer: parsed?.autoAnswer !== false,
      };
    }

    saveGeminiConfig({ apiKey, model = 'gemini-3.8-flash', autoAnswer = true }) {
      localStorage.setItem(GEMINI_CFG_KEY, JSON.stringify({
        apiKey: String(apiKey || '').trim(),
        model: String(model || 'gemini-3.8-flash').trim(),
        autoAnswer: Boolean(autoAnswer),
      }));
    }

    clearGeminiConfig() {
      localStorage.removeItem(GEMINI_CFG_KEY);
    }

    _initSyncLifecycle() {
      const cfg = this.getGistConfig();
      if (!cfg.token) {
        this._emitSync({ status: 'unconfigured' });
      } else {
        setTimeout(() => this.syncNow(), 600);
      }

      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && this.getGistConfig().token) {
          this.syncNow();
        }
      });
      window.addEventListener('online', () => {
        if (this.getGistConfig().token) this.syncNow();
      });
    }

    _scheduleSync() {
      if (!this.getGistConfig().token) return;
      clearTimeout(this._syncTimer);
      this._syncTimer = setTimeout(() => this.syncNow(), 1200);
    }

    async connectGist(token, optionalGistId = '') {
      const cleanToken = String(token || '').trim();
      if (!cleanToken) throw new Error('Vui lòng nhập GitHub Personal Access Token (quyền gist).');
      this._emitSync({ status: 'syncing', error: null });

      const headers = {
        Authorization: `Bearer ${cleanToken}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
      };

      const userRes = await fetch('https://api.github.com/user', { headers });
      if (!userRes.ok) {
        this._emitSync({ status: 'error', error: 'Token không hợp lệ hoặc thiếu quyền gist.' });
        throw new Error('Không xác thực được GitHub Token. Hãy kiểm tra lại quyền gist.');
      }
      const user = await userRes.json();
      let gistId = String(optionalGistId || '').trim();
      let gistUrl = null;

      if (!gistId) {
        // Search existing private gist with our filename
        const listRes = await fetch('https://api.github.com/gists?per_page=50', { headers });
        if (listRes.ok) {
          const gists = await listRes.json();
          const found = gists.find(g => g.files && g.files[SYNC_FILENAME]);
          if (found) {
            gistId = found.id;
            gistUrl = found.html_url;
          }
        }
      }

      if (!gistId) {
        // Create new secret gist
        const createRes = await fetch('https://api.github.com/gists', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            description: 'Med Atlas Smart Bookshelf — Personal Sync (Private)',
            public: false,
            files: {
              [SYNC_FILENAME]: { content: JSON.stringify(this.data, null, 2) },
            },
          }),
        });
        if (!createRes.ok) {
          this._emitSync({ status: 'error', error: 'Không tạo được Secret Gist. Kiểm tra quyền gist của token.' });
          throw new Error('Không tạo được Secret Gist (hãy chắc chắn token có tick quyền "gist").');
        }
        const created = await createRes.json();
        gistId = created.id;
        gistUrl = created.html_url;
      }

      this.saveGistConfig({ token: cleanToken, gistId, username: user.login || '' });
      this._emitSync({ gistUrl });
      await this.syncNow();
      return { username: user.login, gistId, gistUrl };
    }

    async syncNow() {
      const cfg = this.getGistConfig();
      if (!cfg.token || !cfg.gistId) {
        this._emitSync({ status: 'unconfigured' });
        return false;
      }
      if (!navigator.onLine) {
        this._emitSync({ status: 'offline', error: 'Đang ngoại tuyến — dữ liệu đã lưu an toàn trên máy.' });
        return false;
      }
      this._emitSync({ status: 'syncing', error: null });

      const headers = {
        Authorization: `Bearer ${cfg.token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
      };

      try {
        const res = await fetch(`https://api.github.com/gists/${cfg.gistId}`, { headers, cache: 'no-store' });
        if (!res.ok) throw new Error(`GitHub Gist lỗi (${res.status})`);
        const gist = await res.json();
        const fileObj = gist.files && gist.files[SYNC_FILENAME];
        let remoteData = defaultData();
        if (fileObj) {
          const contentStr = fileObj.truncated && fileObj.raw_url
            ? await (await fetch(fileObj.raw_url)).text()
            : (fileObj.content || '');
          remoteData = safeParse(contentStr, defaultData());
        }

        const merged = this._mergeDatasets(this.data, remoteData);
        const mergedStr = JSON.stringify(merged, null, 2);
        const remoteStr = JSON.stringify(remoteData, null, 2);

        this.data = merged;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
        this._emit();

        if (mergedStr !== remoteStr) {
          const patchRes = await fetch(`https://api.github.com/gists/${cfg.gistId}`, {
            method: 'PATCH',
            headers,
            body: JSON.stringify({
              files: { [SYNC_FILENAME]: { content: mergedStr } },
            }),
          });
          if (!patchRes.ok) throw new Error(`Không ghi được lên Gist (${patchRes.status})`);
        }

        this._emitSync({
          status: 'synced',
          lastSyncedAt: nowIso(),
          error: null,
          gistUrl: gist.html_url || null,
        });
        return true;
      } catch (err) {
        this._emitSync({ status: 'error', error: err.message || 'Lỗi đồng bộ Gist' });
        return false;
      }
    }

    _mergeDatasets(local, remote) {
      const a = local || defaultData();
      const b = remote || defaultData();

      // Merge inquiries by id + updatedAt (preserving answers union)
      const inqMap = new Map();
      const ingest = (item) => {
        if (!item || !item.id) return;
        const prev = inqMap.get(item.id);
        if (!prev) {
          inqMap.set(item.id, item);
          return;
        }
        const newer = (item.updatedAt || '') >= (prev.updatedAt || '') ? item : prev;
        const older = newer === item ? prev : item;
        const ansMap = new Map();
        [...(older.answers || []), ...(newer.answers || [])].forEach(ans => {
          if (ans && ans.id) ansMap.set(ans.id, ans);
        });
        const mergedAnswers = Array.from(ansMap.values()).sort((x, y) =>
          (x.createdAt || '').localeCompare(y.createdAt || '')
        );
        inqMap.set(item.id, {
          ...older,
          ...newer,
          answers: mergedAnswers,
        });
      };
      (a.inquiries || []).forEach(ingest);
      (b.inquiries || []).forEach(ingest);

      const inquiries = Array.from(inqMap.values()).sort((x, y) =>
        (y.createdAt || '').localeCompare(x.createdAt || '')
      );

      // Merge readingPositions by updatedAt
      const readingPositions = { ...(b.readingPositions || {}) };
      Object.entries(a.readingPositions || {}).forEach(([k, v]) => {
        const rv = readingPositions[k];
        if (!rv || (v.updatedAt || '') >= (rv.updatedAt || '')) {
          readingPositions[k] = v;
        }
      });

      // Merge notebookLinks
      const notebookLinks = { ...(b.notebookLinks || {}), ...(a.notebookLinks || {}) };

      // Merge lessonDrafts by updatedAt
      const lessonDrafts = { ...(b.lessonDrafts || {}) };
      Object.entries(a.lessonDrafts || {}).forEach(([k, v]) => {
        const rv = lessonDrafts[k];
        if (!rv || (v.updatedAt || '') >= (rv.updatedAt || '')) {
          lessonDrafts[k] = v;
        }
      });

      // Merge searchHistory (dedupe by query)
      const histMap = new Map();
      [...(a.searchHistory || []), ...(b.searchHistory || [])].forEach(h => {
        if (!h || !h.query) return;
        const key = h.query.toLowerCase();
        const prev = histMap.get(key);
        if (!prev || (h.createdAt || '') > (prev.createdAt || '')) histMap.set(key, h);
      });
      const searchHistory = Array.from(histMap.values())
        .sort((x, y) => (y.createdAt || '').localeCompare(x.createdAt || ''))
        .slice(0, 20);

      // Merge recentLessons
      const recMap = new Map();
      [...(a.recentLessons || []), ...(b.recentLessons || [])].forEach(r => {
        if (!r || !r.bookId || !r.lessonId) return;
        const key = `${r.bookId}:${r.lessonId}`;
        const prev = recMap.get(key);
        if (!prev || (r.visitedAt || '') > (prev.visitedAt || '')) recMap.set(key, r);
      });
      const recentLessons = Array.from(recMap.values())
        .sort((x, y) => (y.visitedAt || '').localeCompare(x.visitedAt || ''))
        .slice(0, 12);

      return {
        schemaVersion: 1,
        updatedAt: nowIso(),
        inquiries,
        searchHistory,
        readingPositions,
        recentLessons,
        notebookLinks,
        lessonDrafts,
      };
    }
  }

  /**
   * KnowledgeProvider Interface — Manual Bridge for Personal NotebookLM (ADR-0001)
   */
  class NotebookLMManualBridge {
    constructor(store) {
      this.store = store;
      this.providerId = 'notebooklm-manual-bridge';
    }

    connect(bookId, url, title) {
      this.store.setNotebookLink(bookId, { url, title, status: 'linked' });
      return { ok: true, mode: 'manual-bridge' };
    }

    disconnect(bookId) {
      this.store.setNotebookLink(bookId, { url: '' });
      return { ok: true };
    }

    listNotebooks(subjects) {
      return (subjects || []).map(s => ({
        bookId: s.id,
        bookTitle: s.title,
        link: this.store.getNotebookLink(s),
      }));
    }

    getSources(subject) {
      return (subject?.lessons || []).map(l => ({
        lessonId: l.id,
        title: l.title,
        file: l.file,
      }));
    }

    checkConnection(subject) {
      const link = this.store.getNotebookLink(subject);
      if (!link || !link.url) {
        return { connected: false, mode: 'unlinked', message: 'Chưa liên kết NotebookLM cho môn này.' };
      }
      return {
        connected: true,
        mode: 'manual-bridge',
        url: link.url,
        message: 'Liên kết qua Manual Bridge (Copy câu hỏi → Mở NotebookLM → Dán câu trả lời).',
      };
    }

    async askQuestion(subject, questionText) {
      const link = this.store.getNotebookLink(subject);
      let copied = false;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(questionText);
          copied = true;
        }
      } catch (_) {
        copied = false;
      }
      return {
        mode: 'manual-bridge',
        copied,
        notebookUrl: link ? link.url : null,
        status: 'pending',
      };
    }

    getCitations(inquiry) {
      const latest = inquiry?.answers?.[inquiry.answers.length - 1];
      return latest ? (latest.citations || []) : [];
    }
  }

  /**
   * Client-Side RAG Provider using Gemini API (BYOK — key stored locally only)
   * Includes automatic retry with exponential backoff + multi-model fallback on 503/429.
   */
  class GeminiKnowledgeProvider {
    constructor(store) {
      this.store = store;
      this.providerId = 'gemini-api-rag';
    }

    isConfigured() {
      return Boolean(this.store.getGeminiConfig().apiKey);
    }

    _sleep(ms) {
      return new Promise(resolve => setTimeout(resolve, ms));
    }

    _isAuthError(status, msg) {
      const lower = String(msg || '').toLowerCase();
      return (
        status === 401 ||
        status === 403 ||
        (status === 400 && (lower.includes('api key') || lower.includes('api_key')))
      );
    }

    _isRetryableError(status, msg) {
      const lower = String(msg || '').toLowerCase();
      return (
        status === 429 ||
        status === 500 ||
        status === 502 ||
        status === 503 ||
        status === 504 ||
        lower.includes('high demand') ||
        lower.includes('overloaded') ||
        lower.includes('temporarily unavailable') ||
        lower.includes('resource exhausted') ||
        lower.includes('rate limit')
      );
    }

    _buildModelQueue(primaryModel) {
      const fallbacks = [
        'gemini-2.5-flash',
        'gemini-2.5-flash-lite',
        'gemini-2.0-flash',
      ];
      return Array.from(new Set([primaryModel, ...fallbacks].filter(Boolean)));
    }

    async _callSingleModel({ apiKey, model, payload }) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        let msg = `Gemini API lỗi (${res.status})`;
        try {
          const errJson = await res.json();
          if (errJson?.error?.message) msg = errJson.error.message;
        } catch (_) {}
        const err = new Error(msg);
        err.status = res.status;
        throw err;
      }

      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('').trim();
      if (!text) {
        const err = new Error('Gemini API không trả về nội dung.');
        err.status = 502;
        throw err;
      }
      return text;
    }

    async askWithRag({ questionText, passages = [], subjectTitle = '', onStatus = null }) {
      const cfg = this.store.getGeminiConfig();
      if (!cfg.apiKey) {
        throw new Error('Chưa nhập Gemini API Key. Mở mục "Đồng bộ" để dán key từ Google AI Studio.');
      }

      const contextBlocks = passages.map((p, idx) => {
        const meta = [p.bookTitle, p.lessonTitle, p.headingPath].filter(Boolean).join(' › ');
        return `[Đoạn ${idx + 1}] (${meta})\n${p.snippet || p.text || ''}`;
      }).join('\n\n');

      const systemPrompt = [
        'Bạn là trợ lý học y khoa lâm sàng cho sinh viên Y5 (Med Atlas).',
        'Trả lời ngắn gọn, chính xác, rõ ràng bằng tiếng Việt dựa trên các đoạn trích giáo trình bên dưới.',
        'Nếu đoạn trích chưa đủ thông tin, hãy nêu rõ phần nào có trong giáo trình và phần nào là kiến thức y khoa bổ sung.',
        'Cuối câu trả lời, giữ cấu trúc Markdown sạch (gạch đầu dòng / in đậm điểm mấu chốt).',
      ].join(' ');

      const userPrompt = [
        subjectTitle ? `Môn học đang mở: ${subjectTitle}` : '',
        `Câu hỏi: ${questionText}`,
        contextBlocks ? `\nCác đoạn giáo trình liên quan:\n${contextBlocks}` : '\n(Chưa tìm thấy đoạn trích khớp trực tiếp trong bài soạn.)',
      ].filter(Boolean).join('\n');

      const payload = {
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: { temperature: 0.25 },
      };

      const models = this._buildModelQueue(cfg.model);
      let lastError = null;

      for (let mIdx = 0; mIdx < models.length; mIdx++) {
        const model = models[mIdx];
        const maxAttempts = mIdx === 0 ? 3 : 2;

        if (mIdx > 0 && typeof onStatus === 'function') {
          onStatus(`Model chính đang quá tải, đang chuyển sang ${model}...`);
        }

        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          try {
            const text = await this._callSingleModel({
              apiKey: cfg.apiKey,
              model,
              payload,
            });

            const citations = passages.slice(0, 4).map(p => ({
              label: [p.lessonTitle, p.headingPath].filter(Boolean).join(' · ') || p.bookTitle || 'Giáo trình',
              bookId: p.bookId,
              lessonId: p.lessonId,
              paragraphId: p.paragraphId || null,
              excerpt: (p.snippet || '').slice(0, 140),
            }));

            return {
              content: text,
              model,
              usedFallback: mIdx > 0,
              citations,
            };
          } catch (err) {
            lastError = err;
            const status = err?.status || 0;
            const msg = err?.message || '';

            if (this._isAuthError(status, msg)) {
              throw err;
            }

            if (status === 404) {
              break;
            }

            const canRetry = this._isRetryableError(status, msg) || status === 0;
            if (canRetry && attempt < maxAttempts) {
              const delayMs = 1500 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 400);
              if (typeof onStatus === 'function') {
                onStatus(`${model} đang bận, tự động thử lại lần ${attempt + 1}/${maxAttempts}...`);
              }
              await this._sleep(delayMs);
              continue;
            }

            break;
          }
        }
      }

      const finalMsg = lastError?.message || 'Các model Gemini đều đang quá tải tạm thời.';
      throw new Error(`${finalMsg} (Đã tự động thử lại và chuyển model dự phòng nhưng máy chủ Google vẫn bận — hãy thử lại sau ít phút).`);
    }
  }

  const store = new LocalFirstStore();
  const provider = new NotebookLMManualBridge(store);
  const geminiProvider = new GeminiKnowledgeProvider(store);

  global.MedAtlasStore = store;
  global.MedAtlasKnowledgeProvider = provider;
  global.MedAtlasGeminiProvider = geminiProvider;
})(window);
