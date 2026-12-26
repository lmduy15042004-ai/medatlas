/* ==========================================================================
   Med Atlas Hub — A03-G.1 Smart Lesson Import, Preview, Bulk & Version UI
   - Thin, accessible editorial UI backed by MedAtlasLessonImport & Registry
   - Zero auto-commit on intake; isolated preview; mobile bottom-sheet support
   ========================================================================== */
(function (global) {
  'use strict';

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatTime(iso) {
    if (!iso) return '—';
    try {
      const d = new Date(iso);
      return d.toLocaleString('vi-VN', { hour12: false });
    } catch (_) {
      return String(iso);
    }
  }

  function statusPillClass(status) {
    if (status === 'READY') return 'imp-pill--ok';
    if (['MD_ONLY', 'NEEDS_REVIEW', 'UPDATE_AVAILABLE', 'PERSONAL_EDIT_CONFLICT', 'DUPLICATE'].includes(status)) {
      return 'imp-pill--warn';
    }
    if (['INVALID_MARKDOWN', 'INVALID_JSON', 'METADATA_CONFLICT', 'PAIR_AMBIGUOUS', 'JSON_ONLY'].includes(status)) {
      return 'imp-pill--err';
    }
    return 'imp-pill--info';
  }

  const AUDIT_LABELS_VI = {
    AUDITED_WITH_WARNINGS: 'Đã kiểm duyệt (có lưu ý)',
    AUDITED_PASS: 'Đã kiểm duyệt',
    DRAFT_PENDING_AUDIT: 'Bản nháp (chờ kiểm duyệt)',
    NEEDS_REVIEW: 'Cần kiểm tra',
  };

  const ACTION_LABELS_VI = {
    IMPORT_NEW: 'Nhập mới',
    UPDATE_LESSON: 'Cập nhật bài',
    UPDATE_SOURCES: 'Cập nhật nguồn',
    ROLLBACK: 'Khôi phục phiên bản',
    SKIPPED_DUPLICATE: 'Bỏ qua (trùng)',
    IMPORT_FAILED: 'Nhập thất bại',
  };

  const ImportUI = {
    initialized: false,
    isOpen: false,
    topTab: 'import',          // import | history | versions
    previewSubTab: 'overview', // overview | preview | sources | warnings | diff
    rawFiles: [],
    prepared: null,
    selectedItemIdx: 0,
    showPasteBox: false,
    showNewSubjectForm: false,
    lastResult: null,
    versionTarget: null,       // { subjectId, lessonId }
    versionPreviewRev: null,
    bulkRunning: false,
    bulkCancelRequested: false,
    bulkProgress: { done: 0, total: 0, succeeded: 0, failed: 0, skipped: 0 },
    _lastTriggerEl: null,

    init() {
      if (this.initialized || typeof document === 'undefined') return;
      this.initialized = true;
      this._ensureModalDom();
      this._bindEntryButtons();
      this._bindRegistryEvents();
    },

    _el(id) {
      return document.getElementById(id);
    },

    _getSubjects() {
      return global.MedAtlasApp?.getAllSubjects?.() || [];
    },

    _getCurrentSubject() {
      return global.MedAtlasApp?.getState?.()?.currentSubject || null;
    },

    _getPersonalDraft(subjectId, lessonId) {
      const synced = global.MedAtlasStore?.getLessonDraft?.(subjectId, lessonId);
      if (synced && typeof synced.content === 'string') return synced;
      try {
        const local = localStorage.getItem(`med-atlas-draft:${subjectId}:${lessonId}`);
        if (local !== null) return { content: local, baseHash: null };
      } catch (_) {}
      return null;
    },

    _ensureModalDom() {
      if (this._el('lessonImportModal')) return;
      const backdrop = document.createElement('div');
      backdrop.id = 'lessonImportBackdrop';
      backdrop.className = 'imp-backdrop';
      backdrop.hidden = true;

      const modal = document.createElement('section');
      modal.id = 'lessonImportModal';
      modal.className = 'imp-modal';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-labelledby', 'impModalTitle');
      modal.hidden = true;
      modal.innerHTML = `
        <div class="imp-head">
          <div class="imp-head-left">
            <h2 id="impModalTitle">Nhập bài soạn</h2>
            <p class="imp-head-sub">Chọn bài Markdown (.md) và bản đồ nguồn (.sources.json) nếu có — lưu cục bộ trên thiết bị này.</p>
          </div>
          <button type="button" id="impCloseBtn" class="imp-close-btn" aria-label="Đóng cửa sổ nhập bài">✕</button>
        </div>
        <div class="imp-top-tabs" role="tablist">
          <button type="button" class="imp-top-tab is-active" data-imp-top="import" role="tab">Nhập bài</button>
          <button type="button" class="imp-top-tab" data-imp-top="history" role="tab">Lịch sử nhập bài</button>
          <button type="button" class="imp-top-tab" data-imp-top="versions" role="tab" id="impVersionsTopTab" hidden>Lịch sử phiên bản</button>
        </div>
        <div id="impBody" class="imp-body"></div>
        <div id="impFoot" class="imp-foot"></div>
        <input type="file" id="impFileInput" multiple accept=".md,.markdown,.json,.pdf,text/markdown,application/json,application/pdf" hidden />
      `;

      document.body.appendChild(backdrop);
      document.body.appendChild(modal);

      backdrop.addEventListener('click', () => this.close());
      this._el('impCloseBtn').addEventListener('click', () => this.close());
      modal.addEventListener('click', (e) => this._handleClick(e));
      modal.addEventListener('change', (e) => this._handleChange(e));

      const fileInput = this._el('impFileInput');
      fileInput.addEventListener('change', (e) => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        if (files.length) this._ingestBrowserFiles(files, 'FILE_PICKER');
      });

      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && this.isOpen) {
          e.preventDefault();
          this.close();
        }
      });
    },

    _bindEntryButtons() {
      const btn = this._el('spreadImportBtn');
      if (btn && !btn.dataset.impBound) {
        btn.dataset.impBound = '1';
        btn.addEventListener('click', () => this.open({ triggerEl: btn }));
      }
    },

    _bindRegistryEvents() {
      if (!global.MedAtlasLessonRegistry?.subscribe) return;
      global.MedAtlasLessonRegistry.subscribe((evt) => {
        if (!evt || evt.type !== 'REMOTE_TAB_UPDATE') return;
        const appState = global.MedAtlasApp?.getState?.();
        global.MedAtlasApp?.refreshCatalogFromRegistry?.(evt.subject_id, evt.lesson_id);
        if (
          appState?.currentSubject?.id === evt.subject_id &&
          appState?.currentLesson?.id === evt.lesson_id
        ) {
          this._showToast('Bài học này vừa được cập nhật ở một tab khác. Chỉnh sửa hiện tại của bạn vẫn được giữ nguyên.');
        }
      });
    },

    _showToast(msg) {
      const t = this._el('smartToast');
      if (!t) return;
      t.textContent = msg;
      t.classList.add('is-visible');
      clearTimeout(this._toastTimer);
      this._toastTimer = setTimeout(() => t.classList.remove('is-visible'), 3600);
    },

    open({ tab = 'import', triggerEl = null } = {}) {
      this._ensureModalDom();
      this._lastTriggerEl = triggerEl || document.activeElement;
      this.topTab = tab;
      this.isOpen = true;
      this._el('lessonImportBackdrop').hidden = false;
      const modal = this._el('lessonImportModal');
      modal.hidden = false;
      this.render();
      this._el('impCloseBtn')?.focus?.();
    },

    async openVersionHistory(subjectId, lessonId) {
      await global.MedAtlasLessonRegistry?.hydrate?.();
      this.versionTarget = { subjectId, lessonId };
      this.versionPreviewRev = null;
      this.open({ tab: 'versions' });
    },

    openWithPrepared(preparedResult) {
      this.prepared = preparedResult;
      this.selectedItemIdx = 0;
      this.previewSubTab = 'overview';
      this.lastResult = null;
      this.open({ tab: 'import' });
    },

    close() {
      if (!this.isOpen) return;
      this.isOpen = false;
      this._el('lessonImportBackdrop').hidden = true;
      this._el('lessonImportModal').hidden = true;
      if (this._lastTriggerEl && typeof this._lastTriggerEl.focus === 'function') {
        try { this._lastTriggerEl.focus(); } catch (_) {}
      }
    },

    resetIntake() {
      this.rawFiles = [];
      this.prepared = null;
      this.selectedItemIdx = 0;
      this.previewSubTab = 'overview';
      this.showPasteBox = false;
      this.showNewSubjectForm = false;
      this.lastResult = null;
      this.bulkRunning = false;
      this.bulkCancelRequested = false;
      this.render();
    },

    async _ingestBrowserFiles(fileList, method = 'FILE_PICKER') {
      const readPromises = fileList.map(
        (f) =>
          new Promise((resolve) => {
            const kind = global.MedAtlasLessonImport?.detectFileKind?.(f.name) || 'unknown';
            if (kind === 'pdf') {
              resolve({ name: f.name, size: f.size, text: '' });
              return;
            }
            const reader = new FileReader();
            reader.onload = () => resolve({ name: f.name, size: f.size, text: String(reader.result || '') });
            reader.onerror = () => resolve({ name: f.name, size: f.size, text: '', readError: 'Không thể đọc tệp từ thiết bị.' });
            reader.readAsText(f, 'utf-8');
          })
      );
      const readFiles = await Promise.all(readPromises);
      this.rawFiles = [...this.rawFiles, ...readFiles];
      await this._runPrepare({ files: this.rawFiles, import_method: this.rawFiles.length > 2 ? 'BULK_IMPORT' : method });
    },

    async _runPrepare(input) {
      if (!global.MedAtlasLessonImport) return;
      const curSubj = this._getCurrentSubject();
      const res = await global.MedAtlasLessonImport.prepareImport(input, {
        subjects: this._getSubjects(),
        currentSubjectId: curSubj?.id || null,
        getPersonalDraft: (sid, lid) => this._getPersonalDraft(sid, lid),
      });
      this.prepared = res;
      this.selectedItemIdx = 0;
      this.previewSubTab = 'overview';
      this.lastResult = null;
      this.render();
    },

    render() {
      const modal = this._el('lessonImportModal');
      if (!modal) return;

      const verTab = this._el('impVersionsTopTab');
      const curState = global.MedAtlasApp?.getState?.();
      if (!this.versionTarget && curState?.currentSubject && curState?.currentLesson) {
        const localRec = global.MedAtlasLessonRegistry?.getLesson?.(curState.currentSubject.id, curState.currentLesson.id);
        if (localRec) this.versionTarget = { subjectId: curState.currentSubject.id, lessonId: curState.currentLesson.id };
      }
      if (verTab) verTab.hidden = !this.versionTarget;

      modal.querySelectorAll('.imp-top-tab').forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.impTop === this.topTab);
      });

      const body = this._el('impBody');
      const foot = this._el('impFoot');

      if (this.topTab === 'history') {
        body.innerHTML = this._renderHistoryTab();
        foot.innerHTML = `<div class="imp-foot-left"><span style="font-size:0.75rem;color:var(--reader-muted);">Lưu tối đa 200 bản ghi gần nhất trên thiết bị này.</span></div><div class="imp-foot-right"><button type="button" class="imp-btn" data-imp-act="close">Đóng</button></div>`;
        return;
      }

      if (this.topTab === 'versions') {
        body.innerHTML = this._renderVersionsTab();
        foot.innerHTML = `<div class="imp-foot-left"><span style="font-size:0.75rem;color:var(--reader-muted);">Khôi phục phiên bản không làm mất lịch sử phiên bản cũ.</span></div><div class="imp-foot-right"><button type="button" class="imp-btn" data-imp-act="close">Đóng</button></div>`;
        return;
      }

      // Import tab
      if (this.lastResult) {
        body.innerHTML = this._renderSuccessView();
        foot.innerHTML = `<div class="imp-foot-left"></div><div class="imp-foot-right"><button type="button" class="imp-btn" data-imp-act="reset">Nhập bài khác</button><button type="button" class="imp-btn imp-btn--primary" data-imp-act="close">Đóng</button></div>`;
        return;
      }

      if (!this.prepared || (!this.prepared.items.length && !this.prepared.rejected_pdfs.length)) {
        body.innerHTML = this._renderIntakeView();
        this._bindDropzone(body);
        foot.innerHTML = `<div class="imp-foot-left"><span style="font-size:0.74rem;color:var(--reader-muted);">Hỗ trợ: .md, .markdown, .sources.json · Không tải lên máy chủ</span></div><div class="imp-foot-right"><button type="button" class="imp-btn" data-imp-act="close">Hủy</button></div>`;
        return;
      }

      if (this.prepared.items.length === 0 && this.prepared.rejected_pdfs.length > 0) {
        body.innerHTML = this._renderPdfOnlyRejected() + this._renderIntakeView();
        this._bindDropzone(body);
        foot.innerHTML = `<div class="imp-foot-left"></div><div class="imp-foot-right"><button type="button" class="imp-btn" data-imp-act="reset">Chọn lại tệp</button><button type="button" class="imp-btn" data-imp-act="close">Hủy</button></div>`;
        return;
      }

      if (this.prepared.items.length > 1) {
        body.innerHTML = this._renderBulkView();
        const validSel = this.prepared.items.filter((it) => it.selected && it.validation.can_import && !it.committed).length;
        foot.innerHTML = `
          <div class="imp-foot-left">
            <button type="button" class="imp-btn" data-imp-act="reset" ${this.bulkRunning ? 'disabled' : ''}>Chọn lại tệp</button>
            <button type="button" class="imp-btn" data-imp-act="pick-files" ${this.bulkRunning ? 'disabled' : ''}>+ Thêm tệp</button>
          </div>
          <div class="imp-foot-right">
            ${this.bulkRunning ? `<button type="button" class="imp-btn imp-btn--danger" data-imp-act="cancel-bulk">Hủy các bài còn lại</button>` : `<button type="button" class="imp-btn" data-imp-act="close">Hủy</button>`}
            <button type="button" class="imp-btn imp-btn--primary" data-imp-act="commit-bulk" ${this.bulkRunning || validSel === 0 ? 'disabled' : ''}>Nhập ${validSel} bài đã chọn</button>
          </div>
        `;
        return;
      }

      // Single lesson preview view
      const item = this.prepared.items[0];
      body.innerHTML = this._renderSinglePreview(item);
      const isUpdate = Boolean(item.duplicate?.existing);
      const isDup = item.status === 'DUPLICATE';
      const actionDisabled = !item.validation.can_import || isDup || item.conflict_resolution === 'KEEP_EXISTING';
      const primaryLabel = isUpdate
        ? (item.conflict_resolution === 'IMPORT_AS_NEW' ? 'Nhập thành bài mới' : 'Cập nhật bài')
        : 'Nhập vào thư viện';

      foot.innerHTML = `
        <div class="imp-foot-left">
          <button type="button" class="imp-btn" data-imp-act="reset">Chọn lại tệp</button>
          <button type="button" class="imp-btn" data-imp-act="pick-files">+ Bổ sung tệp</button>
        </div>
        <div class="imp-foot-right">
          <button type="button" class="imp-btn" data-imp-act="close">Hủy</button>
          <button type="button" class="imp-btn imp-btn--primary" data-imp-act="commit-single" ${actionDisabled ? 'disabled' : ''}>${primaryLabel}</button>
        </div>
      `;
    },

    _renderPdfOnlyRejected() {
      const names = this.prepared.rejected_pdfs.map((p) => esc(p.name)).join(', ');
      return `<div class="imp-notice imp-notice--error" role="alert"><strong>Không thể nhập trực tiếp tệp PDF (${names}):</strong> Đây là tài liệu PDF. Bạn có thể sử dụng chức năng <strong>Xử lý tài liệu scan</strong> trước khi nhập bài.</div>`;
    },

    _renderIntakeView() {
      return `
        <div id="impDropzone" class="imp-dropzone">
          <svg class="imp-drop-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="17 8 12 3 7 8"/>
            <line x1="12" y1="3" x2="12" y2="15"/>
          </svg>
          <div class="imp-drop-title">Kéo thả bài soạn vào đây</div>
          <div class="imp-drop-hint">Tự động ghép cặp tệp <code>.md</code> và <code>.sources.json</code> — hỗ trợ chọn nhiều bài cùng lúc</div>
          <div class="imp-drop-actions">
            <button type="button" class="imp-btn imp-btn--primary" data-imp-act="pick-files">Chọn tệp</button>
            <button type="button" class="imp-btn" data-imp-act="toggle-paste">${this.showPasteBox ? 'Ẩn khung dán' : 'Dán Markdown'}</button>
          </div>
        </div>
        ${this.showPasteBox ? `
          <div class="imp-paste-box">
            <label for="impPasteMd" style="display:block;font-size:0.76rem;font-weight:600;margin-bottom:6px;">Dán nội dung Markdown bài soạn:</label>
            <textarea id="impPasteMd" placeholder="---&#10;lesson_id: ...&#10;---&#10;# Tiêu đề bài học..."></textarea>
            <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
              <button type="button" class="imp-btn imp-btn--primary imp-btn--sm" data-imp-act="prepare-paste">Kiểm tra &amp; Xem trước</button>
            </div>
          </div>
        ` : ''}
      `;
    },

    _bindDropzone(container) {
      const dz = container.querySelector('#impDropzone');
      if (!dz) return;
      dz.addEventListener('dragover', (e) => {
        e.preventDefault();
        dz.classList.add('is-dragover');
      });
      dz.addEventListener('dragleave', () => dz.classList.remove('is-dragover'));
      dz.addEventListener('drop', (e) => {
        e.preventDefault();
        dz.classList.remove('is-dragover');
        const files = Array.from(e.dataTransfer?.files || []);
        if (files.length) this._ingestBrowserFiles(files, 'DRAG_AND_DROP');
      });
    },

    _renderSinglePreview(item) {
      const subjects = this._getSubjects();
      const subjOpts = subjects
        .map((s) => `<option value="${esc(s.id)}" ${s.id === item.meta.subject_id ? 'selected' : ''}>${esc(s.title)} (${esc(s.id)})</option>`)
        .join('');
      const auditText = item.meta.audit_status
        ? (AUDIT_LABELS_VI[item.meta.audit_status] || item.meta.audit_status)
        : 'Chưa xác định';
      const versionText = item.duplicate?.existing
        ? `Cập nhật từ v${item.duplicate.existing.revision || 1} → v${(item.duplicate.existing.revision || 1) + 1}`
        : 'Bài mới (v1)';

      const pdfWarn = this.prepared.rejected_pdfs.length
        ? `<div class="imp-notice imp-notice--error">Đã bỏ qua tệp PDF (${this.prepared.rejected_pdfs.map((p) => esc(p.name)).join(', ')}): Đây là tài liệu PDF. Bạn có thể sử dụng chức năng Xử lý tài liệu scan trước khi nhập bài.</div>`
        : '';

      const dupBanner = item.status === 'DUPLICATE'
        ? `<div class="imp-notice">Bài soạn này trùng hoàn toàn với phiên bản đang có trên thiết bị (SHA-256 khớp) — không cần nhập trùng.</div>`
        : '';

      const conflictBox = this._renderConflictBox(item);

      const hasDiff = Boolean(item.duplicate?.diff);
      const subTabs = [
        ['overview', 'Tổng quan'],
        ['preview', 'Xem trước'],
        ['sources', `Nguồn tài liệu (${item.preview?.stats?.source_count ?? 0})`],
        ['warnings', `Cảnh báo (${item.validation.errors.length + item.validation.warnings.length})`],
        ...(hasDiff ? [['diff', 'Thay đổi']] : []),
      ];

      let tabBody = '';
      if (this.previewSubTab === 'overview') tabBody = this._renderOverviewPane(item);
      else if (this.previewSubTab === 'preview') tabBody = this._renderPreviewPane(item);
      else if (this.previewSubTab === 'sources') tabBody = this._renderSourcesPane(item);
      else if (this.previewSubTab === 'warnings') tabBody = this._renderWarningsPane(item);
      else if (this.previewSubTab === 'diff') tabBody = this._renderDiffPane(item);

      return `
        ${pdfWarn}
        ${dupBanner}
        <div class="imp-meta-card">
          <div class="imp-meta-top">
            <div>
              <h3 class="imp-meta-title">${esc(item.meta.title || 'Chưa có tiêu đề')}</h3>
              <span class="imp-pill ${statusPillClass(item.status)}">${esc(item.status_label_vi)}</span>
              ${item.validation.structurally_valid ? '<span class="imp-pill imp-pill--info" style="margin-left:4px;">Hợp lệ cấu trúc</span>' : ''}
            </div>
            <div style="font-size:0.72rem;color:var(--reader-muted);">Lưu trữ: <strong>Thiết bị này</strong></div>
          </div>
          <div class="imp-meta-grid">
            <div class="imp-meta-kv"><span>Tệp Markdown</span><strong>${item.md_filename ? esc(item.md_filename) : 'Không có'}</strong></div>
            <div class="imp-meta-kv"><span>Bản đồ nguồn</span><strong>${item.json_filename ? esc(item.json_filename) : 'Chưa có'}</strong></div>
            <div class="imp-meta-kv"><span>Phiên bản</span><strong>${esc(versionText)}</strong></div>
            <div class="imp-meta-kv"><span>Kiểm duyệt</span><strong>${esc(auditText)}</strong></div>
          </div>
          <div class="imp-field-row">
            <div class="imp-field">
              <label for="impSubjectSelect">Môn học</label>
              <div style="display:flex;gap:6px;">
                <select id="impSubjectSelect" data-imp-field="subject_id">${subjOpts}</select>
                <button type="button" class="imp-btn imp-btn--sm" data-imp-act="toggle-new-subj" title="Tạo môn học mới">+ Môn mới</button>
              </div>
            </div>
            <div class="imp-field">
              <label for="impLessonIdInput">Mã bài học (lesson_id)</label>
              <input id="impLessonIdInput" type="text" value="${esc(item.meta.lesson_id || '')}" data-imp-field="lesson_id" />
            </div>
          </div>
          ${this.showNewSubjectForm ? this._renderNewSubjectForm() : ''}
        </div>
        ${conflictBox}
        <div class="imp-subtabs" role="tablist">
          ${subTabs.map(([k, lbl]) => `<button type="button" class="imp-subtab${this.previewSubTab === k ? ' is-active' : ''}" data-imp-subtab="${k}" role="tab">${esc(lbl)}</button>`).join('')}
        </div>
        <div>${tabBody}</div>
      `;
    },

    _renderNewSubjectForm() {
      return `
        <div class="imp-new-subj-box">
          <div style="font-size:0.78rem;font-weight:700;margin-bottom:6px;">Tạo môn học mới (tương thích kệ sách Y5)</div>
          <div class="imp-field-row">
            <div class="imp-field"><label>Tên môn *</label><input id="impNewSubjTitle" type="text" placeholder="VD: Nội Thần Kinh" /></div>
            <div class="imp-field"><label>Mã môn (ID)</label><input id="impNewSubjId" type="text" placeholder="noi-than-kinh" /></div>
            <div class="imp-field"><label>Năm / Học kỳ</label><input id="impNewSubjCat" type="text" value="Y5 · HK2" /></div>
            <div class="imp-field"><label>Link NotebookLM (tùy chọn)</label><input id="impNewSubjNb" type="url" placeholder="https://notebooklm.google.com/..." /></div>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:6px;margin-top:8px;">
            <button type="button" class="imp-btn imp-btn--sm" data-imp-act="toggle-new-subj">Hủy</button>
            <button type="button" class="imp-btn imp-btn--primary imp-btn--sm" data-imp-act="create-subject">Lưu môn mới</button>
          </div>
        </div>
      `;
    },

    _renderConflictBox(item) {
      if (!item.duplicate?.existing || item.status === 'DUPLICATE') return '';
      const isPersonal = item.status === 'PERSONAL_EDIT_CONFLICT';
      const cur = item.conflict_resolution || (isPersonal ? 'KEEP_EXISTING' : 'UPDATE');
      return `
        <div class="imp-conflict-box">
          <div style="font-weight:700;font-size:0.8rem;">${isPersonal ? 'Phát hiện chỉnh sửa cá nhân trên bài hiện có' : 'Bài đã tồn tại — chọn cách xử lý phiên bản'}</div>
          <div style="font-size:0.75rem;color:var(--reader-muted);margin-top:2px;">Bản gốc trước đó luôn được lưu trong Lịch sử phiên bản để có thể khôi phục bất kỳ lúc nào.</div>
          <div class="imp-conflict-opts">
            <label class="imp-conflict-opt"><input type="radio" name="impConflictAction" value="KEEP_EXISTING" ${cur === 'KEEP_EXISTING' ? 'checked' : ''} /> <span><strong>Giữ bản hiện tại</strong> (không ghi đè)</span></label>
            ${isPersonal ? `<label class="imp-conflict-opt"><input type="radio" name="impConflictAction" value="UPDATE_PRESERVE_IMAGES" ${cur === 'UPDATE_PRESERVE_IMAGES' ? 'checked' : ''} /> <span><strong>Cập nhật bài &amp; bảo toàn ảnh đã chèn</strong> (nháp chỉnh sửa cá nhân vẫn giữ riêng)</span></label>` : ''}
            <label class="imp-conflict-opt"><input type="radio" name="impConflictAction" value="UPDATE" ${cur === 'UPDATE' ? 'checked' : ''} /> <span><strong>Cập nhật lên phiên bản mới</strong> (lưu v${item.duplicate.existing.revision || 1} vào lịch sử)</span></label>
            <label class="imp-conflict-opt"><input type="radio" name="impConflictAction" value="IMPORT_AS_NEW" ${cur === 'IMPORT_AS_NEW' ? 'checked' : ''} /> <span><strong>Nhập thành một bài độc lập khác</strong> (tạo mã bài mới)</span></label>
          </div>
        </div>
      `;
    },

    _renderOverviewPane(item) {
      const ov = item.preview?.stats || {};
      const val = (v) => (v === null || v === undefined ? 'Chưa xác định' : String(v));
      const totalBytes = (ov.markdown_bytes || 0) + (ov.sources_bytes || 0);
      const cells = [
        ['Dung lượng', formatBytes(totalBytes)],
        ['Số từ (whitespace)', val(ov.word_count)],
        ['Đề mục (H2–H4)', val(ov.headings_h2_h4)],
        ['Nguồn tài liệu', val(ov.source_count)],
        ['Lượt trích dẫn', val(ov.citation_count)],
        ['Câu hỏi duy nhất', val(ov.question_count)],
        ['Đáp án', val(ov.answer_count)],
        ['Khối transcript', val(ov.transcript_count)],
        ['Ca giảng viên', val(ov.lecturer_case_count)],
        ['Bệnh án sinh viên', val(ov.student_case_count)],
        ['Bảng so sánh', val(ov.table_count)],
        ['Lưu đồ', val(ov.flowchart_count)],
        ['Hình hiện có', val(ov.existing_image_count)],
        ['Hình chờ bổ sung', val(ov.image_pending_count)],
        ['Cần kiểm tra', val(ov.needs_review_count)],
      ];
      return `<div class="imp-stats-grid">${cells.map(([l, v]) => `<div class="imp-stat-cell"><div class="imp-stat-label">${esc(l)}</div><div class="imp-stat-val">${esc(v)}</div></div>`).join('')}</div>`;
    },

    _renderPreviewPane(item) {
      const html = item.preview?.previewHtml || '<p>Không có nội dung Markdown để xem trước.</p>';
      return `<div class="imp-preview-prose prose" data-cite-mode="standard">${html}</div>`;
    },

    _renderSourcesPane(item) {
      const list = item.sources?.sources || [];
      if (!list.length) {
        return `<div class="imp-notice">Chưa có tệp bản đồ nguồn (<code>.sources.json</code>). Bài vẫn có thể nhập ở chế độ tương thích bài cũ.</div>`;
      }
      return `
        <table class="imp-table">
          <thead><tr><th>ID</th><th>Tên tài liệu</th><th>Loại</th><th>Trạng thái</th></tr></thead>
          <tbody>
            ${list.map((s) => `<tr><td><strong>${esc(s.source_id)}</strong></td><td>${esc(s.display_name || s.original_filename)}</td><td>${esc(s.source_type || '—')}</td><td>${esc(s.access_status || '—')}</td></tr>`).join('')}
          </tbody>
        </table>
      `;
    },

    _renderWarningsPane(item) {
      const errs = item.validation.errors || [];
      const warns = item.validation.warnings || [];
      const infos = item.validation.info || [];
      if (!errs.length && !warns.length && !infos.length) {
        return `<div class="imp-notice imp-notice--success">Không phát hiện lỗi hay cảnh báo cấu trúc.</div>`;
      }
      const row = (x, cls, lbl) => `<div class="imp-list-item"><div class="imp-list-item-head"><span class="imp-pill ${cls}">${lbl}</span><code style="font-size:0.7rem;">${esc(x.code || '')}</code></div><div style="margin-top:4px;">${esc(x.message)}</div></div>`;
      return `<div class="imp-list">${errs.map((x) => row(x, 'imp-pill--err', 'Lỗi chặn')).join('')}${warns.map((x) => row(x, 'imp-pill--warn', 'Cảnh báo')).join('')}${infos.map((x) => row(x, 'imp-pill--info', 'Thông tin')).join('')}</div>`;
    },

    _renderDiffPane(item) {
      const d = item.duplicate?.diff;
      if (!d) return '<p>Không có dữ liệu so sánh.</p>';
      const rows = [
        ['Tiêu đề', d.title_before, d.title_after],
        ['Số từ', d.words_before, d.words_after],
        ['Đề mục thêm / xóa', `+${(d.sections_added || []).length}`, `-${(d.sections_removed || []).length}`],
        ['Câu hỏi thêm / xóa', `+${(d.questions_added || []).length}`, `-${(d.questions_removed || []).length}`],
        ['Nguồn thêm / xóa', `+${(d.sources_added || []).length}`, `-${(d.sources_removed || []).length}`],
        ['Transcript thêm / xóa', `+${(d.transcripts_added || []).length}`, `-${(d.transcripts_removed || []).length}`],
        ['Cần kiểm tra (NEEDS_REVIEW)', d.reviews_before ?? '—', d.reviews_after ?? '—'],
      ];
      return `
        <table class="imp-table">
          <thead><tr><th>Thành phần</th><th>Bản hiện tại</th><th>Bản mới</th></tr></thead>
          <tbody>${rows.map(([k, a, b]) => `<tr><td><strong>${esc(k)}</strong></td><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join('')}</tbody>
        </table>
      `;
    },

    _renderBulkView() {
      const subjects = this._getSubjects();
      const prog = this.bulkProgress;
      const pct = prog.total > 0 ? Math.round((prog.done / prog.total) * 100) : 0;
      return `
        ${this.prepared.rejected_pdfs.length ? this._renderPdfOnlyRejected() : ''}
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;flex-wrap:wrap;gap:8px;">
          <strong>Nhập hàng loạt (${this.prepared.items.length} gói bài soạn)</strong>
          <label style="font-size:0.76rem;cursor:pointer;"><input type="checkbox" data-imp-act="bulk-toggle-all" /> Chọn tất cả bài hợp lệ</label>
        </div>
        ${this.bulkRunning || prog.total > 0 ? `
          <div style="font-size:0.75rem;margin-bottom:4px;">Tiến độ thực tế: ${prog.done}/${prog.total} (Thành công: ${prog.succeeded}, Bỏ qua: ${prog.skipped}, Lỗi: ${prog.failed})</div>
          <div class="imp-progress-bar"><div class="imp-progress-fill" style="width:${pct}%"></div></div>
        ` : ''}
        <table class="imp-table">
          <thead><tr><th></th><th>Bài học</th><th>Môn học</th><th>Trạng thái</th><th>Cảnh báo</th></tr></thead>
          <tbody>
            ${this.prepared.items.map((it, idx) => `
              <tr>
                <td><input type="checkbox" data-bulk-idx="${idx}" ${it.selected ? 'checked' : ''} ${!it.validation.can_import || it.status === 'DUPLICATE' || it.committed ? 'disabled' : ''} /></td>
                <td><strong>${esc(it.meta.title || it.md_filename)}</strong><div style="font-size:0.7rem;color:var(--reader-muted);">${esc(it.meta.lesson_id || '')}</div></td>
                <td>
                  <select data-bulk-subj="${idx}" style="font-size:0.74rem;padding:3px 5px;" ${it.committed ? 'disabled' : ''}>
                    ${subjects.map((s) => `<option value="${esc(s.id)}" ${s.id === it.meta.subject_id ? 'selected' : ''}>${esc(s.title)}</option>`).join('')}
                  </select>
                </td>
                <td><span class="imp-pill ${statusPillClass(it.status)}">${it.committed ? 'Đã nhập ✓' : esc(it.status_label_vi)}</span></td>
                <td>${it.validation.errors.length ? `<span style="color:#842d22;">${it.validation.errors.length} lỗi</span>` : `${it.validation.warnings.length} lưu ý`}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
    },

    _renderSuccessView() {
      const r = this.lastResult;
      const rec = r.record;
      return `
        <div class="imp-notice imp-notice--success">
          <strong>${esc(r.message)}</strong>
          <div style="margin-top:4px;font-size:0.75rem;">Lưu trữ: <strong>Đã lưu trên thiết bị này</strong> (IndexedDB) · Phiên bản: <strong>v${rec?.revision || 1}</strong></div>
        </div>
        ${r.orphans?.length ? `<div class="imp-notice">Có ${r.orphans.length} dữ liệu cá nhân (ảnh/vị trí đọc cũ) đã được giữ lại trong vùng chờ liên kết lại, không bị xóa.</div>` : ''}
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px;">
          <button type="button" class="imp-btn imp-btn--primary" data-imp-act="open-imported" data-sid="${esc(rec.subject_id)}" data-lid="${esc(rec.lesson_id)}">Mở bài vừa nhập</button>
          <button type="button" class="imp-btn" data-imp-act="open-imported-sources" data-sid="${esc(rec.subject_id)}" data-lid="${esc(rec.lesson_id)}">Xem nguồn</button>
          <button type="button" class="imp-btn" data-imp-act="open-imported-qb" data-sid="${esc(rec.subject_id)}" data-lid="${esc(rec.lesson_id)}">Xem câu hỏi vấn đáp</button>
        </div>
      `;
    },

    _renderHistoryTab() {
      const hist = global.MedAtlasLessonRegistry?.getImportHistory?.(50) || [];
      if (!hist.length) {
        return '<div class="imp-notice">Chưa có lịch sử nhập bài trên thiết bị này.</div>';
      }
      return `<div class="imp-list">${hist.map((h) => `
        <div class="imp-list-item">
          <div class="imp-list-item-head">
            <strong>${esc(h.title || h.lesson_id)}</strong>
            <span class="imp-pill ${h.status === 'SUCCESS' ? 'imp-pill--ok' : 'imp-pill--warn'}">${esc(ACTION_LABELS_VI[h.action] || h.action)}</span>
          </div>
          <div class="imp-list-item-meta">
            Môn: ${esc(h.subject_id)} · v${h.revision ?? '—'} · ${formatTime(h.timestamp)} · Phương thức: ${esc(h.import_method || '—')} · ${h.warning_count || 0} cảnh báo
            ${h.request_id ? ` · req: <code>${esc(h.request_id)}</code>` : ''}
          </div>
          ${h.subject_id && h.lesson_id && global.MedAtlasLessonRegistry?.getLesson?.(h.subject_id, h.lesson_id)
            ? `<div style="margin-top:6px;"><button type="button" class="imp-btn imp-btn--sm" data-imp-act="open-imported" data-sid="${esc(h.subject_id)}" data-lid="${esc(h.lesson_id)}">Mở bài này</button></div>`
            : ''}
        </div>
      `).join('')}</div>`;
    },

    _renderVersionsTab() {
      if (!this.versionTarget) return '<div class="imp-notice">Chọn một bài đã nhập cục bộ để xem lịch sử phiên bản.</div>';
      const { subjectId, lessonId } = this.versionTarget;
      const cur = global.MedAtlasLessonRegistry?.getLesson?.(subjectId, lessonId);
      const revs = global.MedAtlasLessonRegistry?.getRevisions?.(subjectId, lessonId) || [];
      if (!revs.length) return '<div class="imp-notice">Chưa có bản lưu phiên bản nào cho bài này.</div>';

      const prevHtml = this.versionPreviewRev
        ? `<div style="margin-top:12px;"><strong>Xem trước phiên bản v${this.versionPreviewRev.revision}:</strong><div class="imp-preview-prose prose" style="margin-top:6px;">${global.MedAtlasRenderer?.parseMedicalMarkdown?.(this.versionPreviewRev.markdown, { sourcesData: this.versionPreviewRev.sources })?.html || ''}</div></div>`
        : '';

      return `
        <div style="margin-bottom:10px;font-size:0.82rem;"><strong>${esc(cur?.title || lessonId)}</strong> · Đang hoạt động: <span class="imp-pill imp-pill--ok">v${cur?.revision || 1}</span></div>
        <div class="imp-list">
          ${revs.map((r) => `
            <div class="imp-list-item">
              <div class="imp-list-item-head">
                <strong>Phiên bản v${r.revision}</strong>
                <span style="font-size:0.72rem;color:var(--reader-muted);">${formatTime(r.saved_at)}</span>
              </div>
              <div class="imp-list-item-meta">${esc(r.change_summary || 'Bản lưu phiên bản')} · Kiểm duyệt: ${esc(AUDIT_LABELS_VI[r.audit_status] || r.audit_status || '—')}</div>
              <div style="display:flex;gap:6px;margin-top:6px;">
                <button type="button" class="imp-btn imp-btn--sm" data-imp-act="preview-rev" data-rev="${r.revision}">Xem trước</button>
                ${r.revision !== cur?.revision ? `<button type="button" class="imp-btn imp-btn--primary imp-btn--sm" data-imp-act="rollback-rev" data-rev="${r.revision}">Khôi phục bản này</button>` : '<span class="imp-pill imp-pill--ok">Đang dùng</span>'}
              </div>
            </div>
          `).join('')}
        </div>
        ${prevHtml}
      `;
    },

    async _handleClick(e) {
      const topBtn = e.target.closest('[data-imp-top]');
      if (topBtn) {
        this.topTab = topBtn.dataset.impTop;
        this.render();
        return;
      }

      const subBtn = e.target.closest('[data-imp-subtab]');
      if (subBtn) {
        this.previewSubTab = subBtn.dataset.impSubtab;
        this.render();
        return;
      }

      const actBtn = e.target.closest('[data-imp-act]');
      if (!actBtn) return;
      const act = actBtn.dataset.impAct;

      if (act === 'close') {
        this.close();
      } else if (act === 'reset') {
        this.resetIntake();
      } else if (act === 'pick-files') {
        this._el('impFileInput')?.click();
      } else if (act === 'toggle-paste') {
        this.showPasteBox = !this.showPasteBox;
        this.render();
      } else if (act === 'prepare-paste') {
        const md = this._el('impPasteMd')?.value || '';
        await this._runPrepare({ markdown: md, import_method: 'PASTE_MARKDOWN' });
      } else if (act === 'toggle-new-subj') {
        this.showNewSubjectForm = !this.showNewSubjectForm;
        this.render();
      } else if (act === 'create-subject') {
        const title = this._el('impNewSubjTitle')?.value?.trim();
        if (!title) {
          this._showToast('Vui lòng nhập tên môn học.');
          return;
        }
        const idInput = this._el('impNewSubjId')?.value?.trim();
        const cat = this._el('impNewSubjCat')?.value?.trim() || 'Y5 · HK2';
        const nb = this._el('impNewSubjNb')?.value?.trim() || null;
        const created = await global.MedAtlasLessonRegistry.saveCustomSubject({
          id: idInput || global.MedAtlasLessonImport.normalizeViSlug(title),
          title,
          category: cat,
          notebookUrl: nb,
        });
        global.MedAtlasApp?.refreshCatalogFromRegistry?.();
        if (this.prepared?.items?.[0]) {
          global.MedAtlasLessonImport.resolveImportConflict(this.prepared.items[0], { subject_id: created.id });
        }
        this.showNewSubjectForm = false;
        this._showToast(`Đã tạo môn mới "${created.title}".`);
        this.render();
      } else if (act === 'commit-single') {
        await this._commitSingle();
      } else if (act === 'commit-bulk') {
        await this._commitBulk();
      } else if (act === 'cancel-bulk') {
        this.bulkCancelRequested = true;
      } else if (act === 'open-imported' || act === 'open-imported-sources' || act === 'open-imported-qb') {
        const sid = actBtn.dataset.sid;
        const lid = actBtn.dataset.lid;
        this.close();
        await this._openLessonInHub(sid, lid, act);
      } else if (act === 'preview-rev') {
        const revNum = Number(actBtn.dataset.rev);
        const revs = global.MedAtlasLessonRegistry.getRevisions(this.versionTarget.subjectId, this.versionTarget.lessonId);
        this.versionPreviewRev = revs.find((r) => r.revision === revNum) || null;
        this.render();
      } else if (act === 'rollback-rev') {
        const revNum = Number(actBtn.dataset.rev);
        const restored = await global.MedAtlasLessonImport.rollbackImport(
          this.versionTarget.subjectId,
          this.versionTarget.lessonId,
          revNum
        );
        this._showToast(`Đã khôi phục bài về nội dung phiên bản v${revNum} (lưu thành v${restored.revision}).`);
        const curState = global.MedAtlasApp?.getState?.();
        if (curState?.currentSubject?.id === restored.subject_id && curState?.currentLesson?.id === restored.lesson_id) {
          const subj = this._getSubjects().find((s) => s.id === restored.subject_id);
          const les = subj?.lessons?.find((l) => l.id === restored.lesson_id);
          if (subj && les) global.MedAtlasApp.loadLessonIntoSpread(subj, les);
        }
        this.render();
      }
    },

    _handleChange(e) {
      const target = e.target;
      if (target.matches('[data-imp-field]') && this.prepared?.items?.[0]) {
        const field = target.dataset.impField;
        global.MedAtlasLessonImport.resolveImportConflict(this.prepared.items[0], { [field]: target.value });
        return;
      }
      if (target.name === 'impConflictAction' && this.prepared?.items?.[0]) {
        global.MedAtlasLessonImport.resolveImportConflict(this.prepared.items[0], { action: target.value });
        this.render();
        return;
      }
      if (target.matches('[data-bulk-idx]')) {
        const idx = Number(target.dataset.bulkIdx);
        if (this.prepared?.items?.[idx]) {
          this.prepared.items[idx].selected = target.checked;
          this.render();
        }
        return;
      }
      if (target.matches('[data-bulk-subj]')) {
        const idx = Number(target.dataset.bulkSubj);
        if (this.prepared?.items?.[idx]) {
          this.prepared.items[idx].meta.subject_id = target.value;
        }
        return;
      }
      if (target.matches('[data-imp-act="bulk-toggle-all"]') && this.prepared?.items) {
        const checked = target.checked;
        this.prepared.items.forEach((it) => {
          if (it.validation.can_import && it.status !== 'DUPLICATE' && !it.committed) it.selected = checked;
        });
        this.render();
      }
    },

    async _commitSingle() {
      const item = this.prepared?.items?.[0];
      if (!item) return;
      try {
        const personalDraft = this._getPersonalDraft(item.meta.subject_id, item.meta.lesson_id);
        const readingPos = global.MedAtlasStore?.getReadingPosition?.(item.meta.subject_id) || null;
        const result = await global.MedAtlasLessonImport.commitImport(item, {
          personalDraft,
          readingPosition: readingPos,
        });
        if (result.skipped) {
          this._showToast(result.reason || 'Đã bỏ qua bài trùng.');
          return;
        }
        this.lastResult = result;
        this.versionTarget = { subjectId: result.record.subject_id, lessonId: result.record.lesson_id };
        this._showToast(result.message);
        this.render();
      } catch (err) {
        this._showToast(`Lỗi khi nhập bài: ${err.message}`);
      }
    },

    async _commitBulk() {
      if (!this.prepared?.items?.length) return;
      const queue = this.prepared.items.filter((it) => it.selected && it.validation.can_import && !it.committed);
      this.bulkRunning = true;
      this.bulkCancelRequested = false;
      this.bulkProgress = { done: 0, total: queue.length, succeeded: 0, failed: 0, skipped: 0 };
      this.render();

      for (const item of queue) {
        if (this.bulkCancelRequested) break;
        try {
          const personalDraft = this._getPersonalDraft(item.meta.subject_id, item.meta.lesson_id);
          const res = await global.MedAtlasLessonImport.commitImport(item, { personalDraft });
          if (res.skipped) this.bulkProgress.skipped++;
          else this.bulkProgress.succeeded++;
        } catch (_) {
          this.bulkProgress.failed++;
        }
        this.bulkProgress.done++;
        this.render();
      }

      this.bulkRunning = false;
      this._showToast(`Nhập hàng loạt xong: ${this.bulkProgress.succeeded} thành công, ${this.bulkProgress.failed} lỗi.`);
      this.render();
    },

    async _openLessonInHub(subjectId, lessonId, mode) {
      const subjects = this._getSubjects();
      const idx = subjects.findIndex((s) => s.id === subjectId);
      const subj = subjects[idx];
      const les = subj?.lessons?.find((l) => l.id === lessonId);
      if (!subj || !les) return;

      const appState = global.MedAtlasApp?.getState?.();
      if (appState?.currentSubject?.id !== subj.id) {
        const themes = global.MedAtlasApp.SPINE_THEMES || [];
        global.MedAtlasApp.openBook(subj, String(idx + 1).padStart(2, '0'), themes[idx % Math.max(1, themes.length)], { lessonId: les.id });
      } else {
        await global.MedAtlasApp.loadLessonIntoSpread(subj, les);
      }

      if (mode === 'open-imported-sources') {
        setTimeout(() => global.MedAtlasSourceUI?.switchSidebarTab?.('sources'), 250);
      } else if (mode === 'open-imported-qb') {
        setTimeout(() => global.MedAtlasSmart?.switchBookTab?.('questions'), 250);
      }
    },
  };

  global.MedAtlasLessonImportUI = ImportUI;
})(typeof window !== 'undefined' ? window : globalThis);
