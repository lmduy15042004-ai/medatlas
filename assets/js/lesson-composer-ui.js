/* ==========================================================================
   Med Atlas Hub — A03-G.2 & A03-G.3 Lesson Composer & Prompt Manager UI
   - Compact Sidebar State A: [Soạn bài mới] + [NotebookLM ↗] [Công cụ ▾]
   - Reading Toolbar: [Cập nhật ▾] with quick partial update scopes
   - Unified Composer Modal: New Lesson (Single/Batch), Update Lesson (with
     IndexedDB Update Package export), Request History, Prompt & Config Manager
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

  function formatTime(iso) {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleString('vi-VN', { hour12: false });
    } catch (_) {
      return String(iso);
    }
  }

  const STATUS_VI = {
    DRAFT: { label: 'Bản nháp', cls: 'imp-pill--info' },
    COPIED_FOR_GEMINI: { label: 'Đã gửi Gemini', cls: 'imp-pill--warn' },
    EXPORTED_PACKAGE: { label: 'Đã xuất gói cập nhật', cls: 'imp-pill--warn' },
    IMPORTED_TO_HUB: { label: 'Đã nhập vào Hub ✓', cls: 'imp-pill--ok' },
  };

  const ComposerUI = {
    initialized: false,
    isOpen: false,
    topTab: 'new',              // new | update | requests | prompts
    intakeMode: 'single',       // single | batch
    promptFormat: 'short',      // short | full
    previewVisible: false,
    generatedRequests: [],      // last created single or batch requests
    selectedSubjectId: null,
    selectedLessonId: null,
    formTitle: '',
    formBatchTitles: '',
    formCustomNote: '',
    formTemplateId: null,
    formDepth: 'D',
    formComponents: null,
    formRemember: true,
    updateScopes: ['INCREMENTAL_UPDATE'],
    updateCustomNote: '',
    updateLessonSnapshot: null, // { title, revision, updatedAt, sourcesCount, trCount, qCount, figCount, warnCount, auditStatus, storageOrigin, markdown, sources, contentHash, sourcesHash }
    activePromptId: 'a02_a',
    _lastTriggerEl: null,

    init() {
      if (this.initialized || typeof document === 'undefined') return;
      this.initialized = true;
      this._ensureModalDom();
      this._bindSidebarAndToolbar();
      this._bindImportSyncHook();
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

    _getCurrentLesson() {
      return global.MedAtlasApp?.getState?.()?.currentLesson || null;
    },

    _showToast(msg) {
      const t = this._el('smartToast');
      if (!t) return;
      t.textContent = msg;
      t.classList.add('is-visible');
      clearTimeout(this._toastTimer);
      this._toastTimer = setTimeout(() => t.classList.remove('is-visible'), 3600);
    },

    _bindImportSyncHook() {
      if (!global.MedAtlasLessonRegistry?.subscribe) return;
      global.MedAtlasLessonRegistry.subscribe((evt) => {
        if (evt?.record?.request_id) {
          global.MedAtlasComposerEngine?.updateRequestStatus?.(evt.record.request_id, 'IMPORTED_TO_HUB');
        }
      });
    },

    _ensureModalDom() {
      if (this._el('lessonComposerModal')) return;
      const backdrop = document.createElement('div');
      backdrop.id = 'lessonComposerBackdrop';
      backdrop.className = 'imp-backdrop';
      backdrop.hidden = true;

      const modal = document.createElement('section');
      modal.id = 'lessonComposerModal';
      modal.className = 'imp-modal';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-labelledby', 'cmpModalTitle');
      modal.hidden = true;
      modal.innerHTML = `
        <div class="imp-head">
          <div class="imp-head-left">
            <h2 id="cmpModalTitle">Soạn bài học thuật</h2>
            <p class="imp-head-sub">Tạo yêu cầu soạn &amp; cập nhật bài từ tài liệu NotebookLM của môn học (NOTEBOOKLM_STRICT).</p>
          </div>
          <button type="button" id="cmpCloseBtn" class="imp-close-btn" aria-label="Đóng cửa sổ soạn bài">✕</button>
        </div>
        <div class="imp-top-tabs" role="tablist">
          <button type="button" class="imp-top-tab is-active" data-cmp-top="new" role="tab">Soạn bài mới</button>
          <button type="button" class="imp-top-tab" data-cmp-top="update" role="tab">Cập nhật bài</button>
          <button type="button" class="imp-top-tab" data-cmp-top="requests" role="tab">Yêu cầu đã tạo <span id="cmpReqCount" class="ctx-count"></span></button>
          <button type="button" class="imp-top-tab" data-cmp-top="prompts" role="tab">Cấu hình &amp; Prompt</button>
        </div>
        <div id="cmpBody" class="imp-body"></div>
        <div id="cmpFoot" class="imp-foot"></div>
      `;

      document.body.appendChild(backdrop);
      document.body.appendChild(modal);

      backdrop.addEventListener('click', () => this.close());
      this._el('cmpCloseBtn').addEventListener('click', () => this.close());
      modal.addEventListener('click', (e) => this._handleClick(e));
      modal.addEventListener('change', (e) => this._handleChange(e));
      modal.addEventListener('input', (e) => this._handleInput(e));

      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && this.isOpen) {
          e.preventDefault();
          this.close();
        }
      });
    },

    _bindSidebarAndToolbar() {
      // 1. Primary "Soạn bài mới" button
      const composeBtn = this._el('spreadComposeBtn');
      if (composeBtn && !composeBtn.dataset.cmpBound) {
        composeBtn.dataset.cmpBound = '1';
        composeBtn.addEventListener('click', () => this.open({ tab: 'new', triggerEl: composeBtn }));
      }

      // 2. Compact "Công cụ ▾" dropdown menu
      const toolsBtn = this._el('spreadToolsBtn');
      const toolsMenu = this._el('spreadToolsMenu');
      if (toolsBtn && toolsMenu && !toolsBtn.dataset.cmpBound) {
        toolsBtn.dataset.cmpBound = '1';
        toolsBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const opening = toolsMenu.hidden;
          toolsMenu.hidden = !opening;
          toolsBtn.setAttribute('aria-expanded', String(opening));
        });
        toolsMenu.addEventListener('click', (e) => {
          const item = e.target.closest('button');
          if (!item) return;
          toolsMenu.hidden = true;
          toolsBtn.setAttribute('aria-expanded', 'false');
          const toolAct = item.dataset.toolAct;
          if (toolAct === 'requests') this.open({ tab: 'requests', triggerEl: toolsBtn });
          else if (toolAct === 'import-history') global.MedAtlasLessonImportUI?.open?.({ tab: 'history', triggerEl: toolsBtn });
          else if (toolAct === 'prompts') this.open({ tab: 'prompts', triggerEl: toolsBtn });
          else if (toolAct === 'update-current') this.openUpdateForCurrentLesson({ triggerEl: toolsBtn });
        });
      }

      // 3. Reading Toolbar "Cập nhật ▾" dropdown menu
      const updBtn = this._el('btnUpdateLessonMenu');
      const updMenu = this._el('updateLessonMenu');
      if (updBtn && updMenu && !updBtn.dataset.cmpBound) {
        updBtn.dataset.cmpBound = '1';
        updBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const opening = updMenu.hidden;
          updMenu.hidden = !opening;
          updBtn.setAttribute('aria-expanded', String(opening));
        });
        updMenu.addEventListener('click', (e) => {
          const opt = e.target.closest('[data-update-mode]');
          if (!opt) return;
          updMenu.hidden = true;
          updBtn.setAttribute('aria-expanded', 'false');
          this.openUpdateForCurrentLesson({ initialScope: opt.dataset.updateMode, triggerEl: updBtn });
        });
      }

      // 4. Quick Lesson Filter input on State A
      const filterInput = this._el('lessonFilterInput');
      if (filterInput && !filterInput.dataset.cmpBound) {
        filterInput.dataset.cmpBound = '1';
        filterInput.addEventListener('input', () => {
          const q = (filterInput.value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').trim();
          const wrap = this._el('spreadLessons');
          if (!wrap) return;
          wrap.querySelectorAll('.lesson-btn').forEach((btn) => {
            const txt = (btn.textContent || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
            btn.hidden = Boolean(q && !txt.includes(q));
          });
        });
      }

      // Close dropdowns on outside click
      document.addEventListener('click', (e) => {
        if (toolsMenu && !toolsMenu.hidden && !e.target.closest('.sidebar-tools-wrap')) {
          toolsMenu.hidden = true;
          toolsBtn?.setAttribute('aria-expanded', 'false');
        }
        if (updMenu && !updMenu.hidden && !e.target.closest('.med-update-menu-wrap')) {
          updMenu.hidden = true;
          updBtn?.setAttribute('aria-expanded', 'false');
        }
      });
    },

    _syncSubjectDefaults(subjectId) {
      const eng = global.MedAtlasComposerEngine;
      if (!eng) return;
      this.selectedSubjectId = subjectId;
      const prefs = eng.getSubjectPrefs(subjectId);
      this.formTemplateId = prefs.template_id;
      this.formDepth = prefs.depth;
      this.formComponents = { ...prefs.components };
      this.formRemember = prefs.remember !== false;
    },

    open({ tab = 'new', triggerEl = null, prefillTitle = null } = {}) {
      this._ensureModalDom();
      this._lastTriggerEl = triggerEl || document.activeElement;
      const curSubj = this._getCurrentSubject();
      const subjects = this._getSubjects();
      const sid = curSubj?.id || this.selectedSubjectId || subjects[0]?.id || 'lao';
      if (sid !== this.selectedSubjectId || !this.formComponents) {
        this._syncSubjectDefaults(sid);
      }
      if (prefillTitle) {
        this.intakeMode = 'single';
        this.formTitle = String(prefillTitle);
      }
      this.topTab = tab;
      this.previewVisible = false;
      this.isOpen = true;
      this._el('lessonComposerBackdrop').hidden = false;
      this._el('lessonComposerModal').hidden = false;
      if (tab === 'update') {
        this._loadCurrentLessonSnapshot();
      }
      this.render();
      this._el('cmpCloseBtn')?.focus?.();
    },

    async openUpdateForCurrentLesson({ initialScope = null, triggerEl = null } = {}) {
      const curSubj = this._getCurrentSubject();
      const curLes = this._getCurrentLesson();
      if (!curSubj || !curLes) {
        this._showToast('Vui lòng mở một bài học trước khi chọn Cập nhật bài.');
        this.open({ tab: 'new', triggerEl });
        return;
      }
      this.selectedSubjectId = curSubj.id;
      this.selectedLessonId = curLes.id;
      if (initialScope) {
        this.updateScopes = [initialScope];
      }
      this.open({ tab: 'update', triggerEl });
    },

    async _loadCurrentLessonSnapshot() {
      const subjects = this._getSubjects();
      const subj = subjects.find((s) => s.id === this.selectedSubjectId) || this._getCurrentSubject() || subjects[0];
      if (!subj) return;
      const lessons = subj.lessons || [];
      const les = lessons.find((l) => l.id === this.selectedLessonId) || this._getCurrentLesson() || lessons[0];
      if (!les) {
        this.updateLessonSnapshot = null;
        return;
      }
      this.selectedLessonId = les.id;

      const localRec = global.MedAtlasLessonRegistry?.getLesson?.(subj.id, les.id) || null;
      const appState = global.MedAtlasApp?.getState?.();
      const isCurrentlyOpen = appState?.currentSubject?.id === subj.id && appState?.currentLesson?.id === les.id;

      let md = localRec?.markdown || (isCurrentlyOpen ? appState.currentMd : '') || '';
      let sources = localRec?.sources || (isCurrentlyOpen ? appState.currentSourcesData : null) || null;
      const storageOrigin = localRec ? 'INDEXEDDB_ONLY' : 'STATIC_REPO';

      if (!md && les.file && !String(les.file).startsWith('local://')) {
        try {
          const r = await fetch(les.file, { cache: 'no-cache' });
          if (r.ok) md = await r.text();
        } catch (_) {}
      }
      if (!sources && les.file && !String(les.file).startsWith('local://') && global.MedAtlasRenderer?.loadSourcesJsonForLesson) {
        try {
          const sr = await global.MedAtlasRenderer.loadSourcesJsonForLesson(les.file, les.sourceMap || null);
          sources = sr?.data || null;
        } catch (_) {}
      }

      const parsed = md && global.MedAtlasRenderer?.parseMedicalMarkdown
        ? global.MedAtlasRenderer.parseMedicalMarkdown(md, { sourcesData: sources })
        : null;
      const contentHash = md && global.MedAtlasLessonImport?.sha256Hex
        ? await global.MedAtlasLessonImport.sha256Hex(md)
        : (localRec?.content_hash || null);
      const sourcesHash = sources && global.MedAtlasLessonImport?.sha256Hex
        ? await global.MedAtlasLessonImport.sha256Hex(JSON.stringify(sources))
        : (localRec?.sources_hash || null);

      this.updateLessonSnapshot = {
        subjectId: subj.id,
        subjectTitle: subj.title,
        lessonId: les.id,
        title: localRec?.title || les.title,
        revision: localRec?.revision ?? 1,
        updatedAt: localRec?.updated_at || null,
        sourcesCount: sources?.sources?.length ?? parsed?.citationIndex?.summary?.uniqueSourcesCited ?? 0,
        transcriptCount: sources?.transcripts?.length ?? 0,
        questionCount: sources?.questions?.length ?? 0,
        figureCount: (sources?.figures?.length ?? 0) + (md.match(/!\[[^\]]*\]\([^)]+\)/g) || []).length,
        warningCount: parsed?.stats?.needsReview ?? (md.match(/\[!NEEDS_REVIEW\]/gi) || []).length,
        auditStatus: localRec?.audit_status || sources?.audit?.audit_status || 'Chưa xác định',
        storageOrigin,
        markdown: md,
        sources,
        contentHash,
        sourcesHash,
      };
      if (this.isOpen && this.topTab === 'update') this.render();
    },

    close() {
      if (!this.isOpen) return;
      this.isOpen = false;
      this._el('lessonComposerBackdrop').hidden = true;
      this._el('lessonComposerModal').hidden = true;
      if (this._lastTriggerEl && typeof this._lastTriggerEl.focus === 'function') {
        try { this._lastTriggerEl.focus(); } catch (_) {}
      }
    },

    render() {
      const modal = this._el('lessonComposerModal');
      const eng = global.MedAtlasComposerEngine;
      if (!modal || !eng) return;

      const allReqs = eng.getRequests();
      const cntEl = this._el('cmpReqCount');
      if (cntEl) cntEl.textContent = allReqs.length ? String(allReqs.length) : '';

      modal.querySelectorAll('.imp-top-tab').forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.cmpTop === this.topTab);
      });

      const body = this._el('cmpBody');
      const foot = this._el('cmpFoot');

      if (this.topTab === 'new') {
        body.innerHTML = this._renderNewTab();
        foot.innerHTML = `
          <div class="imp-foot-left">
            <label style="display:inline-flex;align-items:center;gap:6px;font-size:0.74rem;cursor:pointer;">
              <input type="checkbox" data-cmp-field="remember" ${this.formRemember ? 'checked' : ''} />
              <span>Ghi nhớ thiết lập cho những bài sau</span>
            </label>
          </div>
          <div class="imp-foot-right">
            <button type="button" class="imp-btn" data-cmp-act="close">Hủy</button>
            <button type="button" class="imp-btn" data-cmp-act="preview-new">Xem trước yêu cầu</button>
            <button type="button" class="imp-btn imp-btn--primary" data-cmp-act="send-gemini-new">Soạn bài với Gemini ↗</button>
          </div>
        `;
      } else if (this.topTab === 'update') {
        body.innerHTML = this._renderUpdateTab();
        foot.innerHTML = `
          <div class="imp-foot-left">
            <button type="button" class="imp-btn" data-cmp-act="export-update-pkg" ${!this.updateLessonSnapshot ? 'disabled' : ''}>↓ Xuất Gói cập nhật (.json)</button>
          </div>
          <div class="imp-foot-right">
            <button type="button" class="imp-btn" data-cmp-act="close">Hủy</button>
            <button type="button" class="imp-btn" data-cmp-act="preview-update" ${!this.updateLessonSnapshot ? 'disabled' : ''}>Xem trước yêu cầu</button>
            <button type="button" class="imp-btn imp-btn--primary" data-cmp-act="send-gemini-update" ${!this.updateLessonSnapshot ? 'disabled' : ''}>Cập nhật với Gemini ↗</button>
          </div>
        `;
      } else if (this.topTab === 'requests') {
        body.innerHTML = this._renderRequestsTab();
        foot.innerHTML = `
          <div class="imp-foot-left"><span style="font-size:0.74rem;color:var(--reader-muted);">Các yêu cầu được lưu cục bộ trên trình duyệt này.</span></div>
          <div class="imp-foot-right">
            <button type="button" class="imp-btn" data-cmp-act="open-import">Mở Nhập bài (G.1)</button>
            <button type="button" class="imp-btn imp-btn--primary" data-cmp-act="close">Đóng</button>
          </div>
        `;
      } else if (this.topTab === 'prompts') {
        body.innerHTML = this._renderPromptsTab();
        foot.innerHTML = `
          <div class="imp-foot-left"><span style="font-size:0.74rem;color:var(--reader-muted);">Chỉnh sửa được lưu theo phiên bản cục bộ; Nguyên tắc toàn vẹn luôn được khóa bảo vệ.</span></div>
          <div class="imp-foot-right">
            <button type="button" class="imp-btn imp-btn--primary" data-cmp-act="close">Đóng</button>
          </div>
        `;
      }
    },

    _renderNewTab() {
      const eng = global.MedAtlasComposerEngine;
      const subjects = this._getSubjects();
      const subj = subjects.find((s) => s.id === this.selectedSubjectId) || subjects[0];
      const nb = eng.getNotebookStatus(subj, global.MedAtlasStore);
      const tpl = eng.LESSON_TEMPLATES[this.formTemplateId] || eng.LESSON_TEMPLATES['lam-sang-y5'];

      const nbStatusCls = nb.status === 'VERIFIED_ACCESS'
        ? 'imp-pill--ok'
        : (nb.status === 'CONFIGURED_URL' ? 'imp-pill--info' : 'imp-pill--warn');

      const previewBlock = this.previewVisible && this.generatedRequests.length
        ? this._renderPromptPreviewBox(this.generatedRequests)
        : '';

      return `
        <div class="cmp-mode-switch" role="tablist">
          <button type="button" class="cmp-mode-pill${this.intakeMode === 'single' ? ' is-active' : ''}" data-cmp-intake="single">Một bài</button>
          <button type="button" class="cmp-mode-pill${this.intakeMode === 'batch' ? ' is-active' : ''}" data-cmp-intake="batch">Nhiều bài (Hàng loạt)</button>
        </div>

        <div class="imp-field-row" style="margin-top:0;">
          <div class="imp-field">
            <label for="cmpSubjectSelect">Môn học</label>
            <select id="cmpSubjectSelect" data-cmp-field="subjectId">
              ${subjects.map((s) => `<option value="${esc(s.id)}" ${s.id === subj?.id ? 'selected' : ''}>${esc(s.title)}</option>`).join('')}
            </select>
          </div>
          <div class="imp-field">
            <label for="cmpTemplateSelect">Mẫu bài soạn</label>
            <select id="cmpTemplateSelect" data-cmp-field="templateId">
              ${Object.values(eng.LESSON_TEMPLATES).map((t) => `<option value="${esc(t.id)}" ${t.id === tpl.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="imp-field" style="margin-top:10px;">
          ${this.intakeMode === 'single' ? `
            <label for="cmpLessonTitle">Tên bài cần soạn *</label>
            <input id="cmpLessonTitle" type="text" value="${esc(this.formTitle)}" data-cmp-field="formTitle" placeholder="VD: Lao màng não" />
          ` : `
            <label for="cmpBatchTitles">Danh sách tên bài cần soạn (mỗi dòng 1 bài) *</label>
            <textarea id="cmpBatchTitles" class="cmp-textarea" data-cmp-field="formBatchTitles" placeholder="Lao màng não&#10;Lao màng phổi&#10;Lao hạch&#10;Lao cột sống">${esc(this.formBatchTitles)}</textarea>
          `}
        </div>

        <div style="margin-top:10px;">
          <div style="font-size:0.72rem;font-weight:600;color:var(--reader-muted);margin-bottom:4px;">NotebookLM của môn</div>
          <div class="cmp-nb-card">
            <div>
              <strong>${esc(nb.name || 'Chưa liên kết')}</strong>
              <span class="imp-pill ${nbStatusCls}" style="margin-left:6px;">${esc(nb.label)}</span>
              ${nb.notebook_id ? `<div style="font-size:0.7rem;color:var(--reader-muted);margin-top:2px;">ID: <code>${esc(nb.notebook_id)}</code></div>` : ''}
            </div>
            <div>
              ${nb.url ? `<a class="imp-btn imp-btn--sm" href="${esc(nb.url)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">Mở NotebookLM ↗</a>` : '<span style="font-size:0.72rem;color:var(--reader-muted);">Vào Đồng bộ để gắn link</span>'}
            </div>
          </div>
        </div>

        <div class="imp-field" style="margin-top:10px;">
          <label for="cmpCustomNote">Yêu cầu bổ sung (không bắt buộc — không lưu làm mặc định cho bài sau)</label>
          <textarea id="cmpCustomNote" class="cmp-textarea" data-cmp-field="formCustomNote" placeholder="VD: Tập trung biện luận dịch não tủy, chẩn đoán phân biệt và các câu hỏi thường gặp khi thi lâm sàng.">${esc(this.formCustomNote)}</textarea>
        </div>

        <!-- Progressive Disclosure: Advanced Accordions (Collapsed by default) -->
        <details class="cmp-accordion">
          <summary><span>Tùy chỉnh nâng cao — Độ sâu &amp; Nguồn tài liệu (${esc(this.formDepth)} · NOTEBOOKLM_STRICT)</span></summary>
          <div class="cmp-accordion-body">
            <div class="imp-field">
              <label for="cmpDepthSelect">Mức độ chuyên sâu</label>
              <select id="cmpDepthSelect" data-cmp-field="depth">
                ${Object.values(eng.DEPTH_LEVELS).map((d) => `<option value="${d.id}" ${d.id === this.formDepth ? 'selected' : ''}>${esc(d.label)}</option>`).join('')}
              </select>
            </div>
            <div style="margin-top:8px;font-size:0.74rem;color:var(--reader-muted);">
              Phạm vi nguồn: <strong>NOTEBOOKLM_STRICT</strong> (mặc định, chỉ dùng tài liệu &amp; Notes truy cập được trong NotebookLM; chưa bật EBM ngoài nguồn).
            </div>
          </div>
        </details>

        <details class="cmp-accordion">
          <summary><span>Tùy chỉnh cấu trúc bài soạn (${esc(tpl.name)})</span></summary>
          <div class="cmp-accordion-body">
            <div style="font-size:0.74rem;color:var(--reader-muted);margin-bottom:8px;">${esc(tpl.priority)}</div>
            <div class="cmp-check-grid">
              ${eng.DEFAULT_COMPONENTS.map((c) => `
                <label class="cmp-check-item">
                  <input type="checkbox" data-cmp-comp="${c.id}" ${this.formComponents?.[c.id] !== false ? 'checked' : ''} />
                  <span>${esc(c.label)}</span>
                </label>
              `).join('')}
            </div>
          </div>
        </details>

        <details class="cmp-accordion">
          <summary><span>Nguyên tắc kiểm duyệt &amp; toàn vẹn học thuật (Bắt buộc · Khóa bảo vệ)</span></summary>
          <div class="cmp-accordion-body">
            <div class="cmp-locked-rules">
              ${eng.MANDATORY_INTEGRITY_RULES.map((r) => `
                <div class="cmp-locked-rule"><strong>${esc(r.title)}:</strong> ${esc(r.detail)}</div>
              `).join('')}
            </div>
          </div>
        </details>

        <details class="cmp-accordion">
          <summary><span>Tùy chỉnh đầu ra (1 Markdown + 1 sources.json)</span></summary>
          <div class="cmp-accordion-body">
            Đầu ra chuẩn tương thích Import Engine A03-G.1 gồm duy nhất <strong>1 tệp Markdown học thuật</strong> (sử dụng metadata &amp; trạng thái đóng/mở cho các chế độ học, không tách 5 file) và <strong>1 tệp <code>.sources.json</code></strong>.
          </div>
        </details>

        ${previewBlock}
      `;
    },

    _renderUpdateTab() {
      const eng = global.MedAtlasComposerEngine;
      const subjects = this._getSubjects();
      const subj = subjects.find((s) => s.id === this.selectedSubjectId) || subjects[0];
      const lessons = subj?.lessons || [];
      const snap = this.updateLessonSnapshot;

      const previewBlock = this.previewVisible && this.generatedRequests.length
        ? this._renderPromptPreviewBox(this.generatedRequests)
        : '';

      return `
        <div class="imp-field-row" style="margin-top:0;">
          <div class="imp-field">
            <label for="cmpUpdSubj">Môn học</label>
            <select id="cmpUpdSubj" data-cmp-field="updSubjectId">
              ${subjects.map((s) => `<option value="${esc(s.id)}" ${s.id === subj?.id ? 'selected' : ''}>${esc(s.title)}</option>`).join('')}
            </select>
          </div>
          <div class="imp-field">
            <label for="cmpUpdLesson">Bài cần cập nhật</label>
            <select id="cmpUpdLesson" data-cmp-field="updLessonId">
              ${lessons.length ? lessons.map((l) => `<option value="${esc(l.id)}" ${l.id === this.selectedLessonId ? 'selected' : ''}>${esc(l.title)}</option>`).join('') : '<option value="">Chưa có bài nào</option>'}
            </select>
          </div>
        </div>

        ${snap ? `
          <div class="imp-meta-card" style="margin-top:10px;">
            <div class="imp-meta-top">
              <div>
                <div style="font-weight:700;font-size:0.88rem;">${esc(snap.title)}</div>
                <div style="font-size:0.72rem;color:var(--reader-muted);">Phiên bản: <strong>v${snap.revision}</strong> · Cập nhật: ${formatTime(snap.updatedAt)} · Kiểm duyệt: ${esc(snap.auditStatus)}</div>
              </div>
              <span class="imp-pill ${snap.storageOrigin === 'INDEXEDDB_ONLY' ? 'imp-pill--warn' : 'imp-pill--info'}">
                ${snap.storageOrigin === 'INDEXEDDB_ONLY' ? 'Lưu trong IndexedDB' : 'Bài tĩnh trong repo'}
              </span>
            </div>
            <div class="imp-stats-grid">
              <div class="imp-stat-cell"><div class="imp-stat-label">Nguồn</div><div class="imp-stat-val">${snap.sourcesCount}</div></div>
              <div class="imp-stat-cell"><div class="imp-stat-label">Transcript</div><div class="imp-stat-val">${snap.transcriptCount}</div></div>
              <div class="imp-stat-cell"><div class="imp-stat-label">Câu hỏi</div><div class="imp-stat-val">${snap.questionCount}</div></div>
              <div class="imp-stat-cell"><div class="imp-stat-label">Hình ảnh</div><div class="imp-stat-val">${snap.figureCount}</div></div>
              <div class="imp-stat-cell"><div class="imp-stat-label">Cảnh báo</div><div class="imp-stat-val">${snap.warningCount}</div></div>
            </div>
            ${snap.storageOrigin === 'INDEXEDDB_ONLY' ? `
              <div class="imp-notice" style="margin-bottom:0;">
                Bài này đang lưu trong <strong>IndexedDB trình duyệt</strong>. Để Gemini có đúng bản BASE hiện tại (không mất chỉnh sửa hay ảnh đã chèn), hãy nhấn <strong>Xuất Gói cập nhật (.json)</strong> ở góc trái dưới và đính kèm khi gửi Gemini. Gói đã lọc sạch token, API key và thắc mắc riêng tư.
              </div>
            ` : ''}
          </div>

          <div style="margin-top:10px;">
            <div style="font-size:0.76rem;font-weight:700;margin-bottom:6px;">Chọn phạm vi cập nhật (mặc định cập nhật từng phần; Soạn lại từ đầu tách riêng)</div>
            <div class="cmp-check-grid">
              ${eng.UPDATE_MODES.map((m) => `
                <label class="cmp-check-item">
                  <input type="checkbox" data-cmp-updmode="${m.id}" ${this.updateScopes.includes(m.id) ? 'checked' : ''} />
                  <span><strong>${esc(m.label)}</strong><div style="font-size:0.69rem;color:var(--reader-muted);">${esc(m.scope)}</div></span>
                </label>
              `).join('')}
            </div>
          </div>

          <div class="imp-field" style="margin-top:10px;">
            <label for="cmpUpdNote">Yêu cầu cập nhật cụ thể (VD: "Phần 3.2 còn sơ sài, bổ sung biện luận từ lời giảng thầy, giữ nguyên phần còn lại")</label>
            <textarea id="cmpUpdNote" class="cmp-textarea" data-cmp-field="updateCustomNote" placeholder="Mô tả chính xác mục/nội dung cần bổ sung hoặc đối chiếu...">${esc(this.updateCustomNote)}</textarea>
          </div>
        ` : '<div class="imp-notice" style="margin-top:10px;">Môn này chưa có bài soạn nào để cập nhật.</div>'}

        ${previewBlock}
      `;
    },

    _renderPromptPreviewBox(requests) {
      const eng = global.MedAtlasComposerEngine;
      const combined = requests
        .map((r) => (this.promptFormat === 'full' ? eng.buildFullPrompt(r) : eng.buildShortCommandPrompt(r)))
        .join('\n\n==================================================\n\n');

      return `
        <div style="margin-top:12px;border-top:1px solid var(--reader-border);padding-top:10px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
            <div class="cmp-mode-switch" style="margin:0;">
              <button type="button" class="cmp-mode-pill${this.promptFormat === 'short' ? ' is-active' : ''}" data-cmp-pfmt="short">Câu lệnh ngắn (Easy MCP · Tiết kiệm token)</button>
              <button type="button" class="cmp-mode-pill${this.promptFormat === 'full' ? ' is-active' : ''}" data-cmp-pfmt="full">Full Prompt (Dự phòng)</button>
            </div>
            <button type="button" class="imp-btn imp-btn--sm" data-cmp-act="copy-prompt">Sao chép prompt</button>
          </div>
          <textarea id="cmpPromptOut" class="cmp-prompt-preview" readonly>${esc(combined)}</textarea>
        </div>
      `;
    },

    _renderRequestsTab() {
      const eng = global.MedAtlasComposerEngine;
      const list = eng.getRequests();
      if (!list.length) {
        return '<div class="imp-notice">Chưa có yêu cầu soạn bài nào. Chuyển sang tab <strong>Soạn bài mới</strong> để tạo yêu cầu đầu tiên.</div>';
      }
      return `
        <div class="imp-list">
          ${list.map((r) => {
            const st = STATUS_VI[r.status] || STATUS_VI.DRAFT;
            return `
              <div class="imp-list-item">
                <div class="imp-list-item-head">
                  <div>
                    <strong>${esc(r.title)}</strong>
                    <span class="imp-pill ${st.cls}" style="margin-left:6px;">${esc(st.label)}</span>
                  </div>
                  <code style="font-size:0.7rem;">${esc(r.request_id)}</code>
                </div>
                <div class="imp-list-item-meta">
                  Môn: ${esc(r.subject_title)} · Chế độ: ${esc(r.generation_mode)} · Mẫu: ${esc(r.template_id)} (${esc(r.depth)}) · ${formatTime(r.created_at)}
                </div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
                  <button type="button" class="imp-btn imp-btn--sm" data-cmp-act="copy-req-short" data-req-id="${esc(r.request_id)}">Chép lệnh ngắn</button>
                  <button type="button" class="imp-btn imp-btn--sm" data-cmp-act="copy-req-full" data-req-id="${esc(r.request_id)}">Chép Full Prompt</button>
                  <button type="button" class="imp-btn imp-btn--sm imp-btn--primary" data-cmp-act="open-import">Nhập kết quả (G.1)</button>
                  <button type="button" class="imp-btn imp-btn--sm imp-btn--danger" data-cmp-act="delete-req" data-req-id="${esc(r.request_id)}">Xóa</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;
    },

    _renderPromptsTab() {
      const eng = global.MedAtlasComposerEngine;
      const prompts = eng.getManagedPrompts();
      const active = prompts[this.activePromptId] || Object.values(prompts)[0];

      return `
        <div class="imp-field-row" style="margin-top:0;grid-template-columns:230px 1fr;align-items:start;">
          <div class="imp-list">
            ${Object.values(prompts).map((p) => `
              <button type="button" class="imp-btn" style="justify-content:space-between;text-align:left;${p.id === active.id ? 'border-color:#376C62;background:rgba(55,108,98,0.1);' : ''}" data-cmp-prompt-select="${p.id}">
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(p.title)}</span>
                <span style="font-size:0.68rem;opacity:0.75;">v${p.version}</span>
              </button>
            `).join('')}
          </div>
          <div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
              <div>
                <strong>${esc(active.title)}</strong>
                <span class="imp-pill ${active.isModified ? 'imp-pill--warn' : 'imp-pill--info'}" style="margin-left:6px;">v${active.version}${active.isModified ? ' · Đã tùy chỉnh' : ' · Mặc định'}</span>
              </div>
              <code style="font-size:0.7rem;">${esc(active.fileRef)}</code>
            </div>
            <textarea id="cmpPromptEditor" class="cmp-prompt-preview" style="min-height:140px;">${esc(active.content)}</textarea>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
              <button type="button" class="imp-btn imp-btn--primary imp-btn--sm" data-cmp-act="save-prompt" data-pid="${esc(active.id)}">Lưu phiên bản mới</button>
              <button type="button" class="imp-btn imp-btn--sm" data-cmp-act="restore-prompt" data-pid="${esc(active.id)}">Khôi phục mặc định</button>
            </div>
            ${active.history.length ? `
              <details class="cmp-accordion" style="margin-top:10px;">
                <summary><span>Lịch sử thay đổi (${active.history.length} bản trước)</span></summary>
                <div class="cmp-accordion-body">
                  ${active.history.map((h) => `<div style="margin-bottom:6px;padding-bottom:6px;border-bottom:1px solid rgba(222,215,201,0.5);"><strong>v${h.version}</strong> · ${formatTime(h.saved_at)} (${esc(h.note)})<div style="font-size:0.72rem;color:var(--reader-muted);margin-top:2px;">${esc(h.content.slice(0, 140))}${h.content.length > 140 ? '…' : ''}</div></div>`).join('')}
                </div>
              </details>
            ` : ''}
            <details class="cmp-accordion" style="margin-top:10px;">
              <summary><span>Nguyên tắc toàn vẹn học thuật bắt buộc (Chỉ đọc · Khóa bảo vệ)</span></summary>
              <div class="cmp-accordion-body">
                <div class="cmp-locked-rules">
                  ${eng.MANDATORY_INTEGRITY_RULES.map((r) => `<div class="cmp-locked-rule"><strong>${esc(r.title)}:</strong> ${esc(r.detail)}</div>`).join('')}
                </div>
              </div>
            </details>
          </div>
        </div>
      `;
    },

    _buildRequestsFromNewForm() {
      const eng = global.MedAtlasComposerEngine;
      const subjects = this._getSubjects();
      const subj = subjects.find((s) => s.id === this.selectedSubjectId) || subjects[0];
      const nb = eng.getNotebookStatus(subj, global.MedAtlasStore);

      if (this.formRemember && subj?.id) {
        eng.saveSubjectPrefs(subj.id, {
          template_id: this.formTemplateId,
          depth: this.formDepth,
          components: this.formComponents,
          remember: true,
        });
      }

      const baseParams = {
        subjectId: subj.id,
        subjectTitle: subj.title,
        templateId: this.formTemplateId,
        depth: this.formDepth,
        components: this.formComponents,
        customInstruction: this.formCustomNote,
        notebook: nb,
        generationMode: 'NEW_LESSON',
      };

      if (this.intakeMode === 'batch') {
        return eng.createBatchComposeRequests(this.formBatchTitles, baseParams);
      }
      return [eng.createComposeRequest({ ...baseParams, lessonTitle: this.formTitle })];
    },

    _buildRequestFromUpdateForm() {
      const eng = global.MedAtlasComposerEngine;
      const snap = this.updateLessonSnapshot;
      if (!snap) throw new Error('Chưa chọn bài cần cập nhật.');
      const subjects = this._getSubjects();
      const subj = subjects.find((s) => s.id === snap.subjectId);
      const nb = eng.getNotebookStatus(subj, global.MedAtlasStore);
      const isFull = this.updateScopes.includes('FULL_REGENERATION');
      const primaryMode = isFull
        ? 'FULL_REGENERATION'
        : (this.updateScopes.length === 1 ? this.updateScopes[0] : 'INCREMENTAL_UPDATE');

      return eng.createComposeRequest({
        subjectId: snap.subjectId,
        subjectTitle: snap.subjectTitle,
        lessonId: snap.lessonId,
        lessonTitle: snap.title,
        generationMode: primaryMode,
        updateScopes: this.updateScopes,
        customInstruction: this.updateCustomNote,
        templateId: this.formTemplateId,
        depth: this.formDepth,
        components: this.formComponents,
        notebook: nb,
        parentRevision: snap.revision,
        contentHash: snap.contentHash,
        sourcesHash: snap.sourcesHash,
        storageOrigin: snap.storageOrigin,
      });
    },

    async _copyAndLaunchGemini(requests) {
      const eng = global.MedAtlasComposerEngine;
      const savedReqs = requests.map((r) => {
        const s = eng.saveRequest(r);
        eng.updateRequestStatus(s.request_id, 'COPIED_FOR_GEMINI');
        return { ...s, status: 'COPIED_FOR_GEMINI' };
      });
      this.generatedRequests = savedReqs;
      this.previewVisible = true;
      const text = savedReqs
        .map((r) => (this.promptFormat === 'full' ? eng.buildFullPrompt(r) : eng.buildShortCommandPrompt(r)))
        .join('\n\n==================================================\n\n');
      try {
        await navigator.clipboard?.writeText?.(text);
      } catch (_) {}
      this._showToast(`Đã sao chép yêu cầu (${savedReqs.length} bài). Hãy dán và gửi trong Gemini!`);
      this.render();
    },

    async _handleClick(e) {
      const eng = global.MedAtlasComposerEngine;
      const topBtn = e.target.closest('[data-cmp-top]');
      if (topBtn) {
        this.topTab = topBtn.dataset.cmpTop;
        this.previewVisible = false;
        if (this.topTab === 'update') await this._loadCurrentLessonSnapshot();
        this.render();
        return;
      }

      const intakeBtn = e.target.closest('[data-cmp-intake]');
      if (intakeBtn) {
        this.intakeMode = intakeBtn.dataset.cmpIntake;
        this.previewVisible = false;
        this.render();
        return;
      }

      const pfmtBtn = e.target.closest('[data-cmp-pfmt]');
      if (pfmtBtn) {
        this.promptFormat = pfmtBtn.dataset.cmpPfmt;
        this.render();
        return;
      }

      const psel = e.target.closest('[data-cmp-prompt-select]');
      if (psel) {
        this.activePromptId = psel.dataset.cmpPromptSelect;
        this.render();
        return;
      }

      const actBtn = e.target.closest('[data-cmp-act]');
      if (!actBtn) return;
      const act = actBtn.dataset.cmpAct;

      try {
        if (act === 'close') {
          this.close();
        } else if (act === 'open-import') {
          this.close();
          global.MedAtlasLessonImportUI?.open?.({ tab: 'import' });
        } else if (act === 'preview-new') {
          this.generatedRequests = this._buildRequestsFromNewForm();
          this.previewVisible = true;
          this.render();
        } else if (act === 'send-gemini-new') {
          const reqs = this._buildRequestsFromNewForm();
          await this._copyAndLaunchGemini(reqs);
        } else if (act === 'preview-update') {
          this.generatedRequests = [this._buildRequestFromUpdateForm()];
          this.previewVisible = true;
          this.render();
        } else if (act === 'send-gemini-update') {
          const req = this._buildRequestFromUpdateForm();
          await this._copyAndLaunchGemini([req]);
        } else if (act === 'export-update-pkg') {
          const req = this._buildRequestFromUpdateForm();
          const saved = eng.saveRequest(req);
          eng.updateRequestStatus(saved.request_id, 'EXPORTED_PACKAGE');
          const snap = this.updateLessonSnapshot;
          const pkg = eng.buildUpdatePackage(saved, {
            markdown: snap.markdown,
            sources: snap.sources,
            storageOrigin: snap.storageOrigin,
          });
          const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `update-package-${snap.lessonId}-${saved.request_id}.json`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          this._showToast(`Đã xuất Gói cập nhật cho bài "${snap.title}".`);
          this.render();
        } else if (act === 'copy-prompt') {
          const txt = this._el('cmpPromptOut')?.value || '';
          await navigator.clipboard?.writeText?.(txt);
          this._showToast('Đã sao chép prompt vào clipboard.');
        } else if (act === 'copy-req-short' || act === 'copy-req-full') {
          const req = eng.getRequests().find((r) => r.request_id === actBtn.dataset.reqId);
          if (req) {
            const txt = act === 'copy-req-full' ? eng.buildFullPrompt(req) : eng.buildShortCommandPrompt(req);
            await navigator.clipboard?.writeText?.(txt);
            this._showToast('Đã sao chép prompt của yêu cầu.');
          }
        } else if (act === 'delete-req') {
          eng.deleteRequest(actBtn.dataset.reqId);
          this.render();
        } else if (act === 'save-prompt') {
          const pid = actBtn.dataset.pid;
          const val = this._el('cmpPromptEditor')?.value || '';
          eng.savePromptVersion(pid, val);
          this._showToast('Đã lưu phiên bản prompt mới.');
          this.render();
        } else if (act === 'restore-prompt') {
          eng.restorePromptDefault(actBtn.dataset.pid);
          this._showToast('Đã khôi phục prompt về mặc định.');
          this.render();
        }
      } catch (err) {
        this._showToast(err.message || 'Có lỗi xảy ra.');
      }
    },

    _handleChange(e) {
      const t = e.target;
      if (t.matches('[data-cmp-field="subjectId"]')) {
        this._syncSubjectDefaults(t.value);
        this.previewVisible = false;
        this.render();
      } else if (t.matches('[data-cmp-field="templateId"]')) {
        this.formTemplateId = t.value;
        const tpl = global.MedAtlasComposerEngine?.LESSON_TEMPLATES?.[t.value];
        if (tpl?.defaultDepth) this.formDepth = tpl.defaultDepth;
        this.render();
      } else if (t.matches('[data-cmp-field="depth"]')) {
        this.formDepth = t.value;
        this.render();
      } else if (t.matches('[data-cmp-field="remember"]')) {
        this.formRemember = t.checked;
      } else if (t.matches('[data-cmp-comp]')) {
        if (!this.formComponents) this.formComponents = {};
        this.formComponents[t.dataset.cmpComp] = t.checked;
      } else if (t.matches('[data-cmp-field="updSubjectId"]')) {
        this.selectedSubjectId = t.value;
        this.selectedLessonId = null;
        this._loadCurrentLessonSnapshot();
      } else if (t.matches('[data-cmp-field="updLessonId"]')) {
        this.selectedLessonId = t.value;
        this._loadCurrentLessonSnapshot();
      } else if (t.matches('[data-cmp-updmode]')) {
        const mode = t.dataset.cmpUpdmode;
        if (mode === 'FULL_REGENERATION') {
          this.updateScopes = t.checked ? ['FULL_REGENERATION'] : ['INCREMENTAL_UPDATE'];
        } else {
          let next = this.updateScopes.filter((x) => x !== 'FULL_REGENERATION');
          if (t.checked && !next.includes(mode)) next.push(mode);
          else if (!t.checked) next = next.filter((x) => x !== mode);
          this.updateScopes = next.length ? next : ['INCREMENTAL_UPDATE'];
        }
        this.render();
      }
    },

    _handleInput(e) {
      const t = e.target;
      if (t.matches('[data-cmp-field="formTitle"]')) this.formTitle = t.value;
      else if (t.matches('[data-cmp-field="formBatchTitles"]')) this.formBatchTitles = t.value;
      else if (t.matches('[data-cmp-field="formCustomNote"]')) this.formCustomNote = t.value;
      else if (t.matches('[data-cmp-field="updateCustomNote"]')) this.updateCustomNote = t.value;
    },
  };

  global.MedAtlasComposerUI = ComposerUI;
})(typeof window !== 'undefined' ? window : globalThis);
