/* ==========================================================================
   Med Atlas Hub — Interactive Source Map, Contextual Sidebar & Popover (A03-B.1)
   - Zero AI API calls, zero NotebookLM calls on UI interaction
   - Singleton popover / mobile bottom sheet (never creates 347 DOM popovers)
   - Event delegation throughout + per-tab scroll position memory
   - Vietnamese diacritic-insensitive search & bidirectional navigation
   ========================================================================== */
(function (global) {
  'use strict';

  const CITE_MODE_KEY = 'med-atlas-cite-mode';
  const SOURCE_TYPE_GROUPS = [
    { key: 'textbook_ocr', label: 'Giáo trình', types: ['textbook_ocr', 'textbook'] },
    { key: 'national_guideline', label: 'Hướng dẫn & phác đồ', types: ['national_guideline', 'guideline'] },
    { key: 'lecture_slide', label: 'Slide bài giảng', types: ['lecture_slide', 'slide'] },
    { key: 'lecturer_transcript', label: 'Transcript bài giảng', types: ['lecturer_transcript', 'transcript'] },
    { key: 'question_bank', label: 'Câu hỏi vấn đáp', types: ['question_bank'] },
    { key: 'student_case', label: 'Bệnh án mẫu', types: ['student_case', 'clinical_case'] },
    { key: 'other', label: 'Nguồn khác', types: [] },
  ];

  const ICONS = {
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><polyline points="12 19 5 12 12 5"/></svg>',
    doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
    warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    img: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>',
    mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/></svg>',
    chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>',
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  };

  function normSearch(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function groupKeyForType(type) {
    const t = String(type || '').toLowerCase();
    for (const g of SOURCE_TYPE_GROUPS) {
      if (g.types.includes(t)) return g.key;
    }
    return 'other';
  }

  function formatDocType(type) {
    const map = {
      textbook_ocr: 'Giáo trình (OCR)',
      textbook: 'Giáo trình',
      national_guideline: 'Hướng dẫn Bộ Y tế',
      guideline: 'Hướng dẫn / Phác đồ',
      lecture_slide: 'Slide bài giảng',
      lecturer_transcript: 'Transcript bài giảng',
      question_bank: 'Ngân hàng vấn đáp',
      student_case: 'Bệnh án mẫu sinh viên',
      lecturer_case: 'Ca lâm sàng giảng viên',
    };
    return map[type] || 'Tài liệu tham khảo';
  }

  class SourceMapController {
    constructor() {
      this.subject = null;
      this.lesson = null;
      this.parsed = null;
      this.sourcesData = null;
      this.activeTab = 'toc'; // 'toc' | 'sources' | 'ref'
      this.sourceViewMode = 'by_doc'; // 'by_doc' | 'by_section'
      this.sourceFilter = 'all'; // 'all' | 'current_section' | 'warnings' | 'unresolved'
      this.sourceSearch = '';
      this.selectedSectionAnchor = null;
      this.activeHeadingId = null;
      this.citeMode = localStorage.getItem(CITE_MODE_KEY) || 'standard';
      this.tabScrollPositions = { toc: 0, sources: 0, ref: 0 };
      this.popoverTriggerEl = null;
      this.popoverState = null;
      this.initialized = false;
    }

    init() {
      if (this.initialized) return;
      this.initialized = true;
      this._ensureContextualDom();
      this._ensurePopoverDom();
      this._bindToolbarCiteMode();
      this._applyCiteMode(this.citeMode, false);
    }

    _el(id) {
      return document.getElementById(id);
    }

    /**
     * Build Contextual Sidebar State B shell inside #lessonLeftGroup without breaking
     * State A (Book Overview) or Sổ thắc mắc (#inquiryLeftPanel).
     */
    _ensureContextualDom() {
      const leftPage = document.querySelector('.book-page-left');
      const lessonGroup = this._el('lessonLeftGroup');
      if (!leftPage || !lessonGroup || this._el('ctxLessonHeader')) return;

      // Compact State B header inserted at very top of .book-page-left (hidden in State A)
      const ctxHeader = document.createElement('div');
      ctxHeader.id = 'ctxLessonHeader';
      ctxHeader.className = 'ctx-lesson-header';
      ctxHeader.hidden = true;
      ctxHeader.innerHTML = `
        <div class="ctx-top-row">
          <button type="button" id="btnBackToOverview" class="ctx-back-btn" title="Quay lại tổng quan môn và danh sách bài">
            ${ICONS.back}<span>Danh sách bài</span>
          </button>
          <span id="ctxSubjectCompact" class="ctx-subject-compact"></span>
        </div>
        <div class="ctx-lesson-picker">
          <button type="button" id="btnLessonPicker" class="ctx-picker-trigger" aria-haspopup="listbox" aria-expanded="false">
            <span id="ctxCurrentLessonTitle" class="ctx-picker-title">Chọn bài học</span>
            <span class="ctx-picker-chev">${ICONS.chev}</span>
          </button>
          <div id="ctxLessonDropdown" class="ctx-picker-menu" role="listbox" hidden>
            <input type="search" id="ctxLessonSearch" class="ctx-picker-search" placeholder="Tìm tên bài..." aria-label="Tìm tên bài học" />
            <div id="ctxLessonOptions" class="ctx-picker-options"></div>
            <button type="button" id="ctxBackToBooksBtn" class="ctx-picker-footer">← Quay lại danh sách môn</button>
          </div>
        </div>
      `;
      leftPage.insertBefore(ctxHeader, leftPage.firstChild);

      // Contextual inner tabs inside #lessonLeftGroup (shown in State B)
      const navShell = document.createElement('div');
      navShell.id = 'ctxLessonNavShell';
      navShell.className = 'ctx-nav-shell';
      navShell.hidden = true;
      navShell.innerHTML = `
        <div class="ctx-subtabs" role="tablist" aria-label="Điều hướng trong bài">
          <button type="button" class="ctx-subtab is-active" data-ctx-tab="toc" role="tab" aria-selected="true">Mục lục</button>
          <button type="button" class="ctx-subtab" data-ctx-tab="sources" role="tab" aria-selected="false">Nguồn <span id="ctxSrcCount" class="ctx-count"></span></button>
          <button type="button" class="ctx-subtab" data-ctx-tab="ref" role="tab" aria-selected="false">Tra cứu</button>
        </div>

        <div id="ctxTabBody" class="ctx-tab-body">
          <div id="ctxPaneToc" class="ctx-pane">
            <div class="ctx-toc-actions">
              <button type="button" class="ctx-mini-link" data-toc-act="collapse">Thu gọn</button>
              <button type="button" class="ctx-mini-link" data-toc-act="expand">Mở rộng</button>
              <button type="button" class="ctx-mini-link" data-toc-act="active">Nhánh đang đọc</button>
            </div>
            <div id="ctxTocMount"></div>
          </div>

          <div id="ctxPaneSources" class="ctx-pane" hidden>
            <div class="ctx-src-controls">
              <div class="ctx-seg-btns" role="tablist" aria-label="Chế độ xem nguồn">
                <button type="button" class="ctx-seg-btn is-active" data-src-view="by_doc">Theo tài liệu</button>
                <button type="button" class="ctx-seg-btn" data-src-view="by_section">Theo đề mục</button>
              </div>
              <input type="search" id="ctxSrcSearch" class="ctx-src-search" placeholder="Tìm tên file, S01, trang, slide..." aria-label="Tìm kiếm nguồn" />
              <div class="ctx-filter-row">
                <button type="button" class="ctx-filter-chip is-active" data-src-filter="all">Tất cả</button>
                <button type="button" class="ctx-filter-chip" data-src-filter="current_section">Mục này</button>
                <button type="button" class="ctx-filter-chip" data-src-filter="warnings">Cảnh báo</button>
                <button type="button" class="ctx-filter-chip" data-src-filter="unresolved">Chưa định vị</button>
              </div>
            </div>
            <div id="ctxSrcList" class="ctx-src-list"></div>
          </div>

          <div id="ctxPaneRef" class="ctx-pane" hidden>
            <div id="ctxRefList" class="ctx-ref-list"></div>
          </div>
        </div>

        <details class="ctx-aux-tools" id="ctxAuxTools">
          <summary class="ctx-aux-summary"><span>Công cụ môn học (Soạn bài · Nhập bài · OCR)</span></summary>
          <div class="ctx-aux-body" id="ctxAuxBody"></div>
        </details>
      `;
      lessonGroup.appendChild(navShell);

      // Move existing #spreadToc inside #ctxTocMount when in State B (keep same ID!)
      const tocEl = this._el('spreadToc');
      const tocMount = this._el('ctxTocMount');
      if (tocEl && tocMount) tocMount.appendChild(tocEl);

      // Wire events
      this._el('btnBackToOverview').addEventListener('click', () => this.setBookOverviewMode());

      const pickerBtn = this._el('btnLessonPicker');
      const pickerMenu = this._el('ctxLessonDropdown');
      const pickerSearch = this._el('ctxLessonSearch');
      pickerBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const opening = pickerMenu.hidden;
        pickerMenu.hidden = !opening;
        pickerBtn.setAttribute('aria-expanded', String(opening));
        if (opening) {
          pickerSearch.value = '';
          this._renderLessonPickerOptions('');
          setTimeout(() => pickerSearch.focus(), 30);
        }
      });
      pickerSearch.addEventListener('input', () => this._renderLessonPickerOptions(pickerSearch.value));
      this._el('ctxBackToBooksBtn').addEventListener('click', () => {
        pickerMenu.hidden = true;
        global.MedAtlasApp?.closeBook?.();
      });
      document.addEventListener('click', (e) => {
        if (!pickerMenu.hidden && !ctxHeader.contains(e.target)) {
          pickerMenu.hidden = true;
          pickerBtn.setAttribute('aria-expanded', 'false');
        }
      });

      // Subtab switching with scroll memory
      navShell.querySelectorAll('[data-ctx-tab]').forEach((btn) => {
        btn.addEventListener('click', () => this.switchSidebarTab(btn.dataset.ctxTab));
      });

      // TOC quick actions
      navShell.querySelectorAll('[data-toc-act]').forEach((btn) => {
        btn.addEventListener('click', () => this._handleTocBulkAction(btn.dataset.tocAct));
      });

      // Source Map controls
      navShell.querySelectorAll('[data-src-view]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.sourceViewMode = btn.dataset.srcView;
          navShell.querySelectorAll('[data-src-view]').forEach((b) => b.classList.toggle('is-active', b === btn));
          this._renderSourceMap();
        });
      });

      const srcSearch = this._el('ctxSrcSearch');
      srcSearch.addEventListener('input', () => {
        this.sourceSearch = srcSearch.value;
        this._renderSourceMap();
      });

      navShell.querySelectorAll('[data-src-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.sourceFilter = btn.dataset.srcFilter;
          navShell.querySelectorAll('[data-src-filter]').forEach((b) => b.classList.toggle('is-active', b === btn));
          this._renderSourceMap();
        });
      });

      // Delegated clicks inside Source Map & Quick Reference
      this._el('ctxSrcList').addEventListener('click', (e) => this._handleSourceListClick(e));
      this._el('ctxRefList').addEventListener('click', (e) => this._handleRefListClick(e));
    }

    /**
     * Singleton Citation Popover (Desktop anchored / Mobile bottom sheet).
     */
    _ensurePopoverDom() {
      if (this._el('medCitationPopover')) return;
      const backdrop = document.createElement('div');
      backdrop.id = 'medCitationBackdrop';
      backdrop.className = 'med-pop-backdrop';
      backdrop.hidden = true;

      const pop = document.createElement('aside');
      pop.id = 'medCitationPopover';
      pop.className = 'med-cite-popover';
      pop.setAttribute('role', 'dialog');
      pop.setAttribute('aria-label', 'Thông tin nguồn trích dẫn');
      pop.hidden = true;

      document.body.appendChild(backdrop);
      document.body.appendChild(pop);

      backdrop.addEventListener('click', () => this.closePopover());
      document.addEventListener('click', (e) => {
        if (pop.hidden) return;
        if (pop.contains(e.target)) return;
        if (e.target.closest('.med-cite-sup-btn, .med-cite-verify-btn')) return;
        this.closePopover();
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !pop.hidden) {
          e.stopPropagation();
          this.closePopover();
        }
      }, true);

      pop.addEventListener('click', (e) => this._handlePopoverClick(e));
    }

    _bindToolbarCiteMode() {
      const btn = this._el('btnCiteMode');
      const menu = this._el('citeModeMenu');
      if (!btn || !menu) return;

      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const opening = menu.hidden;
        menu.hidden = !opening;
        btn.setAttribute('aria-expanded', String(opening));
      });

      menu.querySelectorAll('[data-cite-mode]').forEach((item) => {
        item.addEventListener('click', () => {
          this._applyCiteMode(item.dataset.citeMode, true);
          menu.hidden = true;
          btn.setAttribute('aria-expanded', 'false');
        });
      });

      document.addEventListener('click', (e) => {
        if (!menu.hidden && !menu.contains(e.target) && e.target !== btn) {
          menu.hidden = true;
          btn.setAttribute('aria-expanded', 'false');
        }
      });
    }

    _applyCiteMode(mode, persist = true) {
      const valid = ['focused', 'standard', 'verify'].includes(mode) ? mode : 'standard';
      this.citeMode = valid;
      if (persist) localStorage.setItem(CITE_MODE_KEY, valid);

      const contentEl = this._el('spreadContent');
      if (contentEl) {
        const scroller = document.querySelector('.book-page-right');
        const prevTop = scroller ? scroller.scrollTop : 0;
        contentEl.dataset.citeMode = valid;
        if (scroller) scroller.scrollTop = prevTop;
      }

      const labels = { focused: 'Nguồn: Tập trung', standard: 'Nguồn: Tiêu chuẩn', verify: 'Nguồn: Kiểm chứng' };
      const btn = this._el('btnCiteMode');
      if (btn) btn.textContent = `${labels[valid]} ▾`;

      const menu = this._el('citeModeMenu');
      if (menu) {
        menu.querySelectorAll('[data-cite-mode]').forEach((item) => {
          item.classList.toggle('is-active', item.dataset.citeMode === valid);
        });
      }
    }

    setCitationMode(mode) {
      this._applyCiteMode(mode, true);
    }

    /**
     * Switch sidebar to State A — Book Overview (verbose subject info + full lesson list).
     */
    setBookOverviewMode({ skipDashboard = false } = {}) {
      this.closePopover();
      const leftPage = document.querySelector('.book-page-left');
      if (!leftPage) return;
      leftPage.classList.remove('is-lesson-reading');
      const ctxHeader = this._el('ctxLessonHeader');
      const navShell = this._el('ctxLessonNavShell');
      if (ctxHeader) ctxHeader.hidden = true;
      if (navShell) navShell.hidden = true;

      // Restore NotebookLM + OCR area back to original slot
      const nbArea = leftPage.querySelector('.page-notebook-area');
      const modeTabs = leftPage.querySelector('.book-mode-tabs');
      if (nbArea && modeTabs && nbArea.parentElement !== leftPage) {
        leftPage.insertBefore(nbArea, modeTabs);
      }

      if (!skipDashboard && this.subject && global.MedAtlasSubjectDashboard?.open) {
        const curNum = global.MedAtlasApp?.getState?.()?.currentSubjectNum || '01';
        global.MedAtlasSubjectDashboard.open(this.subject, { num: curNum });
      }
    }

    /**
     * Switch sidebar to State B — Lesson Reading and populate TOC, Source Map & Quick Ref.
     */
    enterLessonMode({ subject, lesson, parsed, sourcesData }) {
      this.init();
      this.closePopover();
      this.subject = subject;
      this.lesson = lesson;
      this.parsed = parsed;
      this.sourcesData = sourcesData;
      this.selectedSectionAnchor = null;
      this.sourceSearch = '';
      this.sourceFilter = 'all';

      const leftPage = document.querySelector('.book-page-left');
      if (leftPage) leftPage.classList.add('is-lesson-reading');

      const ctxHeader = this._el('ctxLessonHeader');
      const navShell = this._el('ctxLessonNavShell');
      if (ctxHeader) ctxHeader.hidden = false;
      if (navShell) navShell.hidden = false;

      if (this._el('ctxSubjectCompact')) {
        this._el('ctxSubjectCompact').textContent = subject?.title || '';
      }
      if (this._el('ctxCurrentLessonTitle')) {
        this._el('ctxCurrentLessonTitle').textContent = lesson?.title || 'Bài học';
      }

      // Move NotebookLM + OCR into collapsible secondary tools footer (preserves all event handlers!)
      const nbArea = leftPage?.querySelector('.page-notebook-area');
      const auxBody = this._el('ctxAuxBody');
      if (nbArea && auxBody && nbArea.parentElement !== auxBody) {
        auxBody.appendChild(nbArea);
      }

      // Update source count badge on Nguồn tab
      const srcCountEl = this._el('ctxSrcCount');
      const uniqueCount = parsed?.citationIndex?.summary?.uniqueSourcesInJson
        || parsed?.citationIndex?.summary?.uniqueSourcesCited || 0;
      if (srcCountEl) srcCountEl.textContent = uniqueCount > 0 ? `(${uniqueCount})` : '';

      // Reset search input & filter UI
      const srcSearch = this._el('ctxSrcSearch');
      if (srcSearch) srcSearch.value = '';
      navShell?.querySelectorAll('[data-src-filter]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.srcFilter === 'all');
      });

      this._applyCiteMode(this.citeMode, false);
      this.renderEnhancedToc();
      this._renderSourceMap();
      this._renderQuickRef();
      this.switchSidebarTab(this.activeTab || 'toc');
    }

    _renderLessonPickerOptions(query) {
      const wrap = this._el('ctxLessonOptions');
      if (!wrap || !this.subject) return;
      const q = normSearch(query);
      const lessons = (this.subject.lessons || []).filter((l) => !q || normSearch(l.title).includes(q));
      if (!lessons.length) {
        wrap.innerHTML = '<div class="ctx-empty">Không tìm thấy bài phù hợp.</div>';
        return;
      }
      wrap.innerHTML = lessons
        .map((l) => {
          const active = this.lesson && l.id === this.lesson.id ? ' is-current' : '';
          return `<button type="button" class="ctx-picker-opt${active}" data-pick-lid="${esc(l.id)}">${esc(l.title)}</button>`;
        })
        .join('');
      wrap.querySelectorAll('[data-pick-lid]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const target = (this.subject.lessons || []).find((x) => x.id === btn.dataset.pickLid);
          const menu = this._el('ctxLessonDropdown');
          if (menu) menu.hidden = true;
          this._el('btnLessonPicker')?.setAttribute('aria-expanded', 'false');
          if (target && (!this.lesson || target.id !== this.lesson.id)) {
            global.MedAtlasApp?.loadLessonIntoSpread?.(this.subject, target);
          }
        });
      });
    }

    switchSidebarTab(tab) {
      const body = this._el('ctxTabBody');
      if (body && this.activeTab) {
        this.tabScrollPositions[this.activeTab] = body.scrollTop;
      }
      this.activeTab = ['toc', 'sources', 'ref'].includes(tab) ? tab : 'toc';

      const navShell = this._el('ctxLessonNavShell');
      if (navShell) {
        navShell.querySelectorAll('[data-ctx-tab]').forEach((btn) => {
          const isAct = btn.dataset.ctxTab === this.activeTab;
          btn.classList.toggle('is-active', isAct);
          btn.setAttribute('aria-selected', String(isAct));
        });
      }
      const pToc = this._el('ctxPaneToc');
      const pSrc = this._el('ctxPaneSources');
      const pRef = this._el('ctxPaneRef');
      if (pToc) pToc.hidden = this.activeTab !== 'toc';
      if (pSrc) pSrc.hidden = this.activeTab !== 'sources';
      if (pRef) pRef.hidden = this.activeTab !== 'ref';

      if (body) {
        body.scrollTop = this.tabScrollPositions[this.activeTab] || 0;
      }
    }

    onActiveHeadingChange(activeId) {
      this.activeHeadingId = activeId;
      if (this.activeTab === 'sources' && this.sourceFilter === 'current_section') {
        this._renderSourceMap();
      }
    }

    /**
     * Phase 3: Enhanced TOC with H2/H3/H4 hierarchy, priority icons, and bulk actions.
     */
    renderEnhancedToc() {
      const nav = this._el('spreadToc');
      const contentEl = this._el('spreadContent');
      if (!nav || !contentEl) return;

      const headings = Array.from(contentEl.querySelectorAll('h2[id], h3[id], h4[id]')).filter(
        (h) => !h.closest('details') && !h.closest('.med-code-wrap')
      );
      if (!headings.length) {
        nav.innerHTML = '<div class="ctx-empty">Bài viết chưa có mục lục.</div>';
        return;
      }

      // Compute priority badge per top-level H2 section from sourcesData
      const secMetaByAnchor = new Map();
      if (this.sourcesData && Array.isArray(this.sourcesData.sections)) {
        const revById = new Map((this.sourcesData.review_items || []).map((r) => [r.review_id, r]));
        for (const s of this.sourcesData.sections) {
          const hasHighRev = (s.review_ids || []).some((id) => revById.get(id)?.severity === 'high');
          const hasAnyRev = (s.review_ids || []).length > 0;
          const hasImg = (s.figure_ids || []).length > 0;
          const hasTr = (s.transcript_ids || []).length > 0;
          secMetaByAnchor.set(s.anchor, { hasHighRev, hasAnyRev, hasImg, hasTr });
        }
      }

      let html = '';
      let h4Buf = [];
      let h4Grp = 0;

      const makePriorityIcon = (h) => {
        const m = secMetaByAnchor.get(h.id);
        if (!m) return '';
        if (m.hasHighRev) return `<span class="toc-ind toc-ind--warn" title="Có cảnh báo cần kiểm tra mức cao">${ICONS.warn}</span>`;
        if (m.hasImg) return `<span class="toc-ind toc-ind--img" title="Có hình ảnh cần bổ sung">${ICONS.img}</span>`;
        if (m.hasTr) return `<span class="toc-ind toc-ind--tr" title="Có lời giảng transcript">${ICONS.mic}</span>`;
        return '';
      };

      const flushH4 = () => {
        if (!h4Buf.length) return;
        const gid = `toc-h4-grp-${++h4Grp}`;
        html += `<button class="toc-group-toggle" type="button" data-toc-toggle="${gid}" aria-expanded="false">▸ ${h4Buf.length} mục con</button>`;
        html += `<div class="toc-h4-group" id="${gid}" hidden>`;
        html += h4Buf
          .map((h) => `<button class="toc-link is-sub is-h4" type="button" data-target="${esc(h.id)}"><span class="toc-label">${esc(h.textContent)}</span></button>`)
          .join('');
        html += `</div>`;
        h4Buf = [];
      };

      for (const h of headings) {
        if (h.tagName === 'H4') {
          h4Buf.push(h);
          continue;
        }
        flushH4();
        const cls = h.tagName === 'H3' ? 'toc-link is-sub' : 'toc-link is-h2';
        const ind = h.tagName === 'H2' ? makePriorityIcon(h) : '';
        html += `<button class="${cls}" type="button" data-target="${esc(h.id)}"><span class="toc-label">${esc(h.textContent)}</span>${ind}</button>`;
      }
      flushH4();

      nav.innerHTML = html;

      nav.querySelectorAll('[data-toc-toggle]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const grp = this._el(btn.dataset.tocToggle);
          if (!grp) return;
          const opening = grp.hidden;
          grp.hidden = !opening;
          btn.setAttribute('aria-expanded', String(opening));
          btn.textContent = btn.textContent.replace(/^[▸▾]/, opening ? '▾' : '▸');
        });
      });

      nav.querySelectorAll('[data-target]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const target = this._el(btn.dataset.target);
          if (target && contentEl._medJumpToElement) {
            contentEl._medJumpToElement(target);
          } else if (target) {
            target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        });
      });
    }

    _handleTocBulkAction(act) {
      const nav = this._el('spreadToc');
      if (!nav) return;
      if (act === 'expand') {
        nav.querySelectorAll('.toc-h4-group').forEach((g) => { g.hidden = false; });
        nav.querySelectorAll('[data-toc-toggle]').forEach((b) => {
          b.setAttribute('aria-expanded', 'true');
          b.textContent = b.textContent.replace(/^▸/, '▾');
        });
      } else if (act === 'collapse') {
        nav.querySelectorAll('.toc-h4-group').forEach((g) => { g.hidden = true; });
        nav.querySelectorAll('[data-toc-toggle]').forEach((b) => {
          b.setAttribute('aria-expanded', 'false');
          b.textContent = b.textContent.replace(/^▾/, '▸');
        });
      } else if (act === 'active') {
        const activeBtn = nav.querySelector('.toc-link.is-active');
        nav.querySelectorAll('.toc-h4-group').forEach((g) => { g.hidden = true; });
        nav.querySelectorAll('[data-toc-toggle]').forEach((b) => {
          b.setAttribute('aria-expanded', 'false');
          b.textContent = b.textContent.replace(/^▾/, '▸');
        });
        if (activeBtn) {
          const parentGrp = activeBtn.closest('.toc-h4-group');
          if (parentGrp) {
            parentGrp.hidden = false;
            const toggle = nav.querySelector(`[data-toc-toggle="${parentGrp.id}"]`);
            if (toggle) {
              toggle.setAttribute('aria-expanded', 'true');
              toggle.textContent = toggle.textContent.replace(/^▸/, '▾');
            }
          }
          activeBtn.scrollIntoView({ block: 'nearest' });
        }
      }
    }

    /**
     * Phase 7 & 8: Bidirectional Source Map (Theo tài liệu / Theo đề mục) + Search & Filters.
     */
    _renderSourceMap() {
      const wrap = this._el('ctxSrcList');
      if (!wrap) return;
      const ci = this.parsed?.citationIndex;
      if (!ci || (ci.occurrences.length === 0 && ci.sourceById.size === 0)) {
        wrap.innerHTML = '<div class="ctx-empty">Bài học này chưa có bản đồ nguồn hoặc trích dẫn cấu trúc.</div>';
        return;
      }

      if (this.sourceViewMode === 'by_section') {
        this._renderSourceMapBySection(wrap, ci);
      } else {
        this._renderSourceMapByDoc(wrap, ci);
      }
    }

    _getFilteredOccurrences(ci) {
      const q = normSearch(this.sourceSearch);
      const activeSecAnchor = this.activeHeadingId;

      return ci.occurrences.filter((occ) => {
        if (this.sourceFilter === 'current_section' && activeSecAnchor) {
          if (occ.section_anchor !== activeSecAnchor) return false;
        }
        if (this.sourceFilter === 'warnings') {
          if (!occ.in_review && occ.mapping_status !== 'AMBIGUOUS' && occ.mapping_status !== 'UNRESOLVED') return false;
        }
        if (this.sourceFilter === 'unresolved') {
          if (
            occ.mapping_status !== 'SOURCE_ONLY' &&
            occ.mapping_status !== 'DECLARED_LOCATOR' &&
            occ.mapping_status !== 'UNRESOLVED'
          ) {
            return false;
          }
        }
        if (q) {
          const srcTexts = occ.source_ids.map((sid) => {
            const s = ci.sourceById.get(sid);
            return s ? `${sid} ${s.display_name} ${s.original_filename} ${s.source_type}` : sid;
          }).join(' ');
          const haystack = normSearch(`${srcTexts} ${occ.locator} ${occ.section_heading} ${occ.original_text}`);
          if (!haystack.includes(q)) return false;
        }
        return true;
      });
    }

    _renderSourceMapByDoc(wrap, ci) {
      const filteredOccs = this._getFilteredOccurrences(ci);
      const q = normSearch(this.sourceSearch);

      // Map filtered occurrences per source_id
      const occsBySrc = new Map();
      for (const occ of filteredOccs) {
        for (const sid of occ.source_ids) {
          if (!occsBySrc.has(sid)) occsBySrc.set(sid, []);
          occsBySrc.get(sid).push(occ);
        }
      }

      // Collect all relevant source IDs (from JSON + any cited unresolved IDs)
      const allIds = Array.from(new Set([...ci.sourceById.keys(), ...ci.citationsBySource.keys()])).sort();
      const reviewSrcIds = new Set((this.sourcesData?.review_items || []).map((r) => r.source_id));

      const grouped = new Map(SOURCE_TYPE_GROUPS.map((g) => [g.key, []]));

      for (const sid of allIds) {
        const s = ci.sourceById.get(sid) || {
          source_id: sid,
          display_name: `Nguồn chưa ánh xạ (${sid})`,
          original_filename: null,
          source_type: 'other',
          access_status: 'UNRESOLVED',
        };
        const occs = occsBySrc.get(sid) || [];
        const hasWarn = reviewSrcIds.has(sid) || s.access_status === 'FOUND_BUT_PARTIAL' || s.access_status === 'UNRESOLVED';

        if (this.sourceFilter === 'current_section' && occs.length === 0) continue;
        if (this.sourceFilter === 'warnings' && !hasWarn && occs.length === 0) continue;
        if (this.sourceFilter === 'unresolved' && occs.length === 0 && s.access_status !== 'UNRESOLVED') continue;
        if (q) {
          const metaHay = normSearch(`${sid} ${s.display_name} ${s.original_filename || ''} ${formatDocType(s.source_type)}`);
          if (!metaHay.includes(q) && occs.length === 0) continue;
        }

        const gKey = groupKeyForType(s.source_type);
        grouped.get(gKey).push({ sid, source: s, occs, hasWarn });
      }

      const summary = ci.summary;
      const totalSources = allIds.length;
      const visibleSources = Array.from(grouped.values()).reduce((acc, arr) => acc + arr.length, 0);
      const filterNames = {
        all: 'Tất cả nguồn',
        current_section: 'Nguồn trong mục đang đọc',
        warnings: 'Nguồn có cảnh báo',
        unresolved: 'Nguồn chưa định vị đủ',
      };
      const bannerLabel = filterNames[this.sourceFilter] || 'Tất cả nguồn';

      let html = `
        <div class="ctx-src-filter-banner">
          <span>${esc(bannerLabel)}${this.sourceSearch ? ` · "${esc(this.sourceSearch)}"` : ''}</span>
          <span>${visibleSources}/${totalSources} nguồn</span>
        </div>
        <div class="ctx-src-summary">
          <span><strong>${summary.totalOccurrences}</strong> lượt dẫn</span>
          <span>·</span>
          <span><strong>${summary.exactMatch + (summary.multiEvidence || 0)}</strong> định vị gốc</span>
          <span>·</span>
          <span><strong>${summary.declaredLocator || 0}</strong> khai báo</span>
        </div>
      `;

      let renderedAny = false;
      for (const g of SOURCE_TYPE_GROUPS) {
        const items = grouped.get(g.key);
        if (!items || !items.length) continue;
        renderedAny = true;
        html += `<details class="ctx-src-group" open><summary class="ctx-src-group-head"><span>${esc(g.label)}</span><span class="ctx-pill">${items.length}</span></summary><div class="ctx-src-group-body">`;

        for (const { sid, source, occs, hasWarn } of items) {
          const evCount = (ci.evidenceBySource?.get(sid) || []).length;
          const declCount = occs.filter((o) => o.mapping_status === 'DECLARED_LOCATOR').length;
          // Group occurrences by section_heading
          const bySec = new Map();
          for (const occ of occs) {
            const key = occ.section_heading || 'Nội dung chung';
            if (!bySec.has(key)) bySec.set(key, []);
            bySec.get(key).push(occ);
          }

          const secHtml = Array.from(bySec.entries())
            .map(([secName, list]) => {
              const occRows = list
                .map(
                  (occ) => `
                  <div class="ctx-occ-item">
                    <div class="ctx-occ-meta">
                      <span class="ctx-occ-loc">${esc(occ.locator || 'Chỉ nêu tài liệu nguồn')}</span>
                      <button type="button" class="ctx-jump-btn" data-jump-occ="${esc(occ.occurrence_id)}">Đi tới →</button>
                    </div>
                    <div class="ctx-occ-excerpt">${esc(occ.context_excerpt)}</div>
                  </div>`
                )
                .join('');
              return `<details class="ctx-sec-branch"><summary class="ctx-sec-branch-head"><span>${esc(secName)}</span><span class="ctx-pill">${list.length}</span></summary><div class="ctx-sec-branch-body">${occRows}</div></details>`;
            })
            .join('');

          const showFileSeparately = source.original_filename && source.original_filename !== source.display_name;
          const metaParts = [`${bySec.size} mục`, `${occs.length} lượt`];
          if (evCount > 0) metaParts.push(`${evCount} bằng chứng`);
          if (declCount > 0) metaParts.push(`${declCount} khai báo`);
          if (hasWarn) metaParts.push('<span class="ctx-warn-txt">Có lưu ý</span>');

          html += `
            <details class="ctx-doc-card" data-doc-sid="${esc(sid)}">
              <summary class="ctx-doc-summary">
                <span class="ctx-doc-icon">${ICONS.doc}</span>
                <div class="ctx-doc-info">
                  <div class="ctx-doc-title" title="${esc(source.original_filename || source.display_name || sid)}"><span class="ctx-sid-tag">${esc(sid)}</span> ${esc(source.display_name || sid)}</div>
                  <div class="ctx-doc-meta">${metaParts.join(' · ')}</div>
                </div>
              </summary>
              <div class="ctx-doc-body">
                ${showFileSeparately ? `<div class="ctx-doc-file" title="${esc(source.original_filename)}">File: <code class="ctx-doc-file-trunc">${esc(source.original_filename)}</code></div>` : ''}
                ${secHtml || '<div class="ctx-empty-sm">Không có lượt trích dẫn khớp bộ lọc.</div>'}
              </div>
            </details>
          `;
        }
        html += '</div></details>';
      }

      if (!renderedAny) {
        html += '<div class="ctx-empty">Không có nguồn nào khớp từ khóa hoặc bộ lọc.</div>';
      }
      wrap.innerHTML = html;
    }

    _renderSourceMapBySection(wrap, ci) {
      const headings = (this.parsed?.headings || []).filter((h) => h.depth >= 2 && h.depth <= 3);
      if (!headings.length) {
        wrap.innerHTML = '<div class="ctx-empty">Chưa có đề mục để nhóm nguồn.</div>';
        return;
      }

      const html = headings
        .map((h) => {
          const occIds = ci.citationsBySection.get(h.id) || [];
          const occs = occIds.map((id) => ci.occurrencesById.get(id)).filter(Boolean);
          const uniqueSids = Array.from(new Set(occs.flatMap((o) => o.source_ids)));
          const secMeta = (this.sourcesData?.sections || []).find((s) => s.anchor === h.id);
          const extras = [];
          if (secMeta?.transcript_ids?.length) extras.push(`${secMeta.transcript_ids.length} transcript`);
          if (secMeta?.figure_ids?.length) extras.push(`${secMeta.figure_ids.length} hình`);
          if (secMeta?.review_ids?.length) extras.push(`${secMeta.review_ids.length} cảnh báo`);

          const rows = uniqueSids
            .map((sid) => {
              const s = ci.sourceById.get(sid);
              const count = occs.filter((o) => o.source_ids.includes(sid)).length;
              const firstOcc = occs.find((o) => o.source_ids.includes(sid));
              return `
                <div class="ctx-sec-src-row">
                  <span><strong>${esc(sid)}</strong> ${esc(s?.display_name || '')} <small>(${count})</small></span>
                  ${firstOcc ? `<button type="button" class="ctx-jump-btn" data-jump-occ="${esc(firstOcc.occurrence_id)}">Đi tới</button>` : ''}
                </div>`;
            })
            .join('');

          return `
            <details class="ctx-doc-card"${h.id === this.activeHeadingId ? ' open' : ''}>
              <summary class="ctx-doc-summary">
                <div class="ctx-doc-info">
                  <div class="ctx-doc-title">${esc(h.title)}</div>
                  <div class="ctx-doc-meta">${uniqueSids.length} nguồn · ${occs.length} lượt${extras.length ? ' · ' + extras.join(', ') : ''}</div>
                </div>
              </summary>
              <div class="ctx-doc-body">
                ${rows || '<div class="ctx-empty-sm">Chưa có trích dẫn trực tiếp trong mục này.</div>'}
              </div>
            </details>
          `;
        })
        .join('');

      wrap.innerHTML = html;
    }

    _handleSourceListClick(e) {
      const jumpBtn = e.target.closest('[data-jump-occ]');
      if (!jumpBtn) return;
      const occId = jumpBtn.dataset.jumpOcc;
      const contentEl = this._el('spreadContent');
      const target = contentEl?.querySelector(`#${occId}`);
      if (target && contentEl._medJumpToElement) {
        contentEl._medJumpToElement(target);
      }
    }

    /**
     * Phase 9: Quick Reference Tab (Tra cứu) with real counts from Markdown + JSON.
     */
    _renderQuickRef() {
      const wrap = this._el('ctxRefList');
      const contentEl = this._el('spreadContent');
      if (!wrap || !contentEl) return;

      const sd = this.sourcesData || {};
      const questions = Array.isArray(sd.questions) ? sd.questions : [];
      const transcripts = Array.isArray(sd.transcripts) ? sd.transcripts : [];
      const allCases = Array.isArray(sd.clinical_cases) ? sd.clinical_cases : [];
      const lecturerCases = allCases.filter((c) => c.learning_priority === 1 || String(c.case_type || '').includes('lecturer'));
      const vignettes = allCases.filter((c) => !lecturerCases.includes(c));
      const tables = Array.isArray(sd.tables) ? sd.tables : [];
      const flowcharts = Array.isArray(sd.flowcharts) ? sd.flowcharts : [];
      const figures = Array.isArray(sd.figures) ? sd.figures : [];
      const reviews = Array.isArray(sd.review_items) ? sd.review_items : [];

      const renderGroup = (title, count, bodyHtml, open = false) => `
        <details class="ctx-ref-group"${open ? ' open' : ''}>
          <summary class="ctx-src-group-head"><span>${esc(title)}</span><span class="ctx-pill">${count}</span></summary>
          <div class="ctx-ref-group-body">${bodyHtml || '<div class="ctx-empty-sm">Không có mục nào.</div>'}</div>
        </details>
      `;

      const qHtml = questions
        .map(
          (q) => `
          <div class="ctx-ref-row">
            <button type="button" class="ctx-ref-main" data-ref-target="med-q-${esc(q.question_id)}">
              <strong>${esc(q.question_id)}</strong> ${esc((q.question_text || '').slice(0, 72))}${(q.question_text || '').length > 72 ? '…' : ''}
            </button>
            <button type="button" class="ctx-jump-btn" data-ref-target="med-ans-${esc(q.question_id)}" title="Mở chốt đáp án ${esc(q.question_id)}">Đáp án</button>
          </div>`
        )
        .join('');

      const trHtml = transcripts
        .map(
          (t) => `
          <div class="ctx-ref-row">
            <button type="button" class="ctx-ref-main" data-ref-target="med-tr-${esc(t.transcript_id)}">
              <strong>${esc(t.transcript_id)}</strong> · ${esc(t.note_name || '')}
              <small>${esc((t.opening_phrase || '').slice(0, 56))}</small>
            </button>
          </div>`
        )
        .join('');

      const caseRow = (c) => `
        <div class="ctx-ref-row">
          <button type="button" class="ctx-ref-main" data-ref-target="med-case-${esc(c.case_id)}" data-ref-fallback="${esc(c.markdown_anchor || '')}">
            <strong>${esc(c.case_id)}</strong> · Nguồn ${esc(c.source_id || '')}
          </button>
        </div>`;

      const tblHtml = tables
        .map(
          (t, i) => `
          <div class="ctx-ref-row">
            <button type="button" class="ctx-ref-main" data-ref-target="med-tbl-${i + 1}">
              <strong>${esc(t.id)}</strong> ${esc(t.title)}
            </button>
          </div>`
        )
        .join('');

      const flwHtml = flowcharts
        .map(
          (f, i) => `
          <div class="ctx-ref-row">
            <button type="button" class="ctx-ref-main" data-ref-target="med-flw-${i + 1}">
              <strong>${esc(f.id)}</strong> ${esc(f.title)}
            </button>
          </div>`
        )
        .join('');

      const figHtml = figures
        .map(
          (f) => `
          <div class="ctx-ref-row">
            <button type="button" class="ctx-ref-main" data-ref-target="med-fig-${esc(f.figure_id)}">
              <strong>${esc(f.figure_id)}</strong> ${esc(f.description || f.filename || '')}
            </button>
          </div>`
        )
        .join('');

      const revHtml = reviews
        .map(
          (r) => `
          <div class="ctx-ref-row ctx-ref-row--rev">
            <button type="button" class="ctx-ref-main" data-ref-target="med-rev-${esc(r.review_id)}">
              <span class="med-severity med-severity--${esc(r.severity || 'medium')}">${esc(r.review_id)}</span>
              ${esc(r.issue || '')}
            </button>
          </div>`
        )
        .join('');

      wrap.innerHTML =
        renderGroup('Câu hỏi vấn đáp', questions.length, qHtml, true) +
        renderGroup('Transcript bài giảng', transcripts.length, trHtml) +
        renderGroup('Ca lâm sàng giảng viên', lecturerCases.length, lecturerCases.map(caseRow).join('')) +
        renderGroup('Bệnh án mẫu', vignettes.length, vignettes.map(caseRow).join('')) +
        renderGroup('Bảng kiến thức', tables.length, tblHtml) +
        renderGroup('Lưu đồ lâm sàng', flowcharts.length, flwHtml) +
        renderGroup('Hình ảnh còn thiếu', figures.length, figHtml) +
        renderGroup('Nội dung cần kiểm tra', reviews.length, revHtml);
    }

    _handleRefListClick(e) {
      const btn = e.target.closest('[data-ref-target]');
      if (!btn) return;
      const contentEl = this._el('spreadContent');
      if (!contentEl) return;
      const targetId = btn.dataset.refTarget;
      const fallbackId = btn.dataset.refFallback;
      const target =
        contentEl.querySelector(`#${CSS.escape ? CSS.escape(targetId) : targetId}`) ||
        (fallbackId ? contentEl.querySelector(`#${CSS.escape ? CSS.escape(fallbackId) : fallbackId}`) : null);
      if (target && contentEl._medJumpToElement) {
        contentEl._medJumpToElement(target);
      }
    }

    /**
     * Phase 6: Open singleton Interactive Citation Popover anchored to clicked citation.
     */
    openCitationPopover(occId, activeSourceId, triggerEl) {
      const ci = this.parsed?.citationIndex;
      const occ = ci?.occurrencesById?.get(occId);
      if (!occ) return;

      this.popoverTriggerEl = triggerEl || null;
      const selectedSid = activeSourceId && occ.source_ids.includes(activeSourceId)
        ? activeSourceId
        : occ.source_ids[0];
      this.popoverState = { occ, selectedSid };

      this._renderPopoverContent();
      const pop = this._el('medCitationPopover');
      const backdrop = this._el('medCitationBackdrop');
      if (!pop) return;

      const isMobile = window.innerWidth <= 768;
      pop.classList.toggle('is-mobile-sheet', isMobile);
      pop.hidden = false;
      if (backdrop) backdrop.hidden = !isMobile;

      if (!isMobile && triggerEl) {
        const rect = triggerEl.getBoundingClientRect();
        const popW = Math.min(400, window.innerWidth - 24);
        const popH = pop.offsetHeight || 280;
        let left = rect.left;
        let originX = 'left';
        if (left + popW > window.innerWidth - 14) {
          left = Math.max(12, window.innerWidth - popW - 14);
          originX = 'right';
        }
        let top = rect.bottom + 8;
        let originY = 'top';
        if (top + popH > window.innerHeight - 14) {
          top = Math.max(12, rect.top - popH - 8);
          originY = 'bottom';
        }
        pop.style.setProperty('--pop-origin', `${originY} ${originX}`);
        pop.style.left = `${Math.round(left)}px`;
        pop.style.top = `${Math.round(top)}px`;
        pop.style.width = `${popW}px`;
      } else {
        pop.style.left = '';
        pop.style.top = '';
        pop.style.width = '';
      }

      pop.querySelector('.med-pop-close')?.focus({ preventScroll: true });
    }

    _renderPopoverContent() {
      const pop = this._el('medCitationPopover');
      const ci = this.parsed?.citationIndex;
      if (!pop || !this.popoverState || !ci) return;

      const { occ, selectedSid } = this.popoverState;
      const src = ci.sourceById.get(selectedSid) || null;
      const srcRes = (occ.source_resolutions || []).find((r) => r.source_id === selectedSid) || null;
      const effMapping = srcRes?.mapping_status || occ.mapping_status;
      const effVer = srcRes?.verification_status || occ.verification_status || 'NOT_VERIFIED';

      const evList = (srcRes?.evidence_ids || occ.evidence_ids || [])
        .map((id) => ci.evidenceById.get(id))
        .filter((ev) => ev && ev.source_id === selectedSid);
      const candList = (occ.candidate_evidence_ids || [])
        .map((id) => ci.evidenceById.get(id))
        .filter((ev) => ev && ev.source_id === selectedSid);
      const trList = (srcRes?.transcript_ids || occ.transcript_ids || [])
        .map((id) => ci.transcriptById.get(id))
        .filter(Boolean);
      const otherOccIds = (ci.citationsBySource.get(selectedSid) || []).filter((id) => id !== occ.occurrence_id);

      // Multi-source switcher tabs
      const multiTabs = occ.source_ids.length > 1
        ? `<div class="med-pop-tabs" role="tablist">${occ.source_ids
            .map(
              (sid) =>
                `<button type="button" class="med-pop-tab${sid === selectedSid ? ' is-active' : ''}" data-pop-switch="${esc(sid)}">${esc(sid)}</button>`
            )
            .join('')}</div>`
        : '';

      // Phase 7: Pure Vietnamese labels for Layer 1 (Mapping) & Layer 2 (Content Verification)
      const mappingLabels = {
        EXACT_MATCH: 'Đã định vị bằng chứng',
        DECLARED_LOCATOR: 'Vị trí khai báo',
        SOURCE_ONLY: 'Chỉ nêu tài liệu nguồn',
        MULTI_EVIDENCE: 'Nhiều bằng chứng',
        AMBIGUOUS: 'Nhiều ứng viên phù hợp',
        UNRESOLVED: 'Chưa có trong bản đồ nguồn',
      };
      const verLabels = {
        SUPPORTED: 'Đã đối chiếu hỗ trợ',
        PARTIALLY_SUPPORTED: 'Hỗ trợ một phần',
        CONTRADICTED: 'Có điểm mâu thuẫn',
        NOT_VERIFIED: 'Chưa đối chiếu nội dung',
      };

      const titleText = src?.display_name || `Nguồn ${selectedSid}`;
      const origFile = src?.original_filename || '';
      const hasDistinctFile = Boolean(origFile && origFile.trim() !== titleText.trim());

      // Primary location line
      const primaryEv = evList[0] || null;
      const primaryTr = trList[0] || null;
      const locParts = [];
      if (occ.locator) locParts.push(`<strong>${esc(occ.locator)}</strong>`);
      if (primaryEv) {
        if (primaryEv.pdf_page != null) locParts.push(`Trang PDF ${primaryEv.pdf_page}`);
        if (primaryEv.printed_page != null) locParts.push(`Trang in ${primaryEv.printed_page}`);
        if (primaryEv.slide_number != null) locParts.push(`Slide ${primaryEv.slide_number}`);
      }
      if (primaryTr) {
        locParts.push(`${esc(primaryTr.note_name)} · <strong>${esc(primaryTr.transcript_id)}</strong>`);
      }

      // Honest status note for non-verified / ambiguous / declared cases
      let statusNote = '';
      if (effMapping === 'DECLARED_LOCATOR') {
        statusNote = '<div class="med-pop-note">Vị trí được khai báo trong bài soạn; chưa có bản ghi đối chiếu trực tiếp từ tài liệu gốc.</div>';
      } else if (effMapping === 'SOURCE_ONLY') {
        statusNote = '<div class="med-pop-note">Bài soạn chỉ nêu tài liệu nguồn, không ghi số trang hoặc slide cụ thể.</div>';
      } else if (effMapping === 'AMBIGUOUS' && candList.length) {
        const items = candList
          .map((c) => {
            const p = [
              c.pdf_page != null ? `PDF p.${c.pdf_page}` : '',
              c.printed_page != null ? `Trang in ${c.printed_page}` : '',
              c.slide_number != null ? `Slide ${c.slide_number}` : '',
              c.heading || '',
            ].filter(Boolean).join(' · ');
            return `<li><strong>${esc(c.evidence_id)}</strong>: ${esc(p)}</li>`;
          })
          .join('');
        statusNote = `<div class="med-pop-note">Có nhiều vị trí cùng phù hợp — chưa chọn một đoạn đại diện:</div><ul class="med-pop-cand-list">${items}</ul>`;
      } else if (effMapping === 'MULTI_EVIDENCE' && evList.length > 1) {
        const items = evList
          .map((c) => `<li><strong>${esc(c.evidence_id)}</strong>: ${esc(c.heading || (c.pdf_page ? `PDF p.${c.pdf_page}` : ''))}</li>`)
          .join('');
        statusNote = `<ul class="med-pop-cand-list">${items}</ul>`;
      }

      // Real excerpt ONLY from verified matched evidence or transcript opening phrase (never fabricated!)
      let excerptHtml = '';
      const rawExcerpt = primaryEv?.locator_excerpt || (primaryTr?.opening_phrase ? `Mở đầu đoạn giảng: "${primaryTr.opening_phrase}"` : '');
      if (rawExcerpt && (effMapping === 'EXACT_MATCH' || effMapping === 'MULTI_EVIDENCE')) {
        const isLong = rawExcerpt.length > 180;
        const shortText = isLong ? rawExcerpt.slice(0, 175).trim() + '…' : rawExcerpt;
        excerptHtml = isLong
          ? `<blockquote class="med-pop-excerpt"><span class="med-pop-ex-short">"${esc(shortText)}"</span><span class="med-pop-ex-full" hidden>"${esc(rawExcerpt)}"</span> <button type="button" class="med-pop-excerpt-toggle" data-pop-act="toggle-excerpt">Xem đầy đủ</button></blockquote>`
          : `<blockquote class="med-pop-excerpt">"${esc(rawExcerpt)}"</blockquote>`;
      }

      // Progressive disclosure metadata (collapsed by default)
      const moreRows = [];
      if (hasDistinctFile) moreRows.push(['Tên file', `<code>${esc(origFile)}</code>`]);
      if (src?.author) moreRows.push(['Tác giả', esc(src.author)]);
      if (src?.year) moreRows.push(['Năm', esc(src.year)]);
      if (primaryEv?.verification_method) moreRows.push(['Phương thức', esc(primaryEv.verification_method)]);
      if (src?.source_type === 'textbook_ocr') {
        moreRows.push(['Dẫn xuất OCR', 'Truy xuất từ Markdown OCR của PDF gốc']);
      }
      if (srcRes?.resolution_reason || occ.resolution_reason) {
        moreRows.push(['Lý do định vị', esc(srcRes?.resolution_reason || occ.resolution_reason)]);
      }

      const moreSection = moreRows.length
        ? `<details class="med-pop-more-details"><summary>Chi tiết tài liệu &amp; đối chiếu</summary><dl class="med-pop-dl">${moreRows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></details>`
        : '';

      const nbLink = this.subject ? global.MedAtlasStore?.getNotebookLink?.(this.subject) : null;
      const nbUrl = nbLink?.url || this.subject?.notebookUrl || null;

      // Secondary menu items (only include items with real backing data)
      const menuItems = [];
      if (occ.locator) menuItems.push(`<button type="button" class="med-pop-menu-item" data-pop-act="copy-loc">Chép định vị</button>`);
      if (origFile) menuItems.push(`<button type="button" class="med-pop-menu-item" data-pop-act="copy-file">Chép tên file</button>`);
      if (rawExcerpt) menuItems.push(`<button type="button" class="med-pop-menu-item" data-pop-act="copy-excerpt">Chép trích đoạn đối chiếu</button>`);
      if (otherOccIds.length) menuItems.push(`<button type="button" class="med-pop-menu-item" data-pop-act="show-others" data-sid="${esc(selectedSid)}">Các đoạn liên quan (${otherOccIds.length})</button>`);
      if (primaryTr) menuItems.push(`<button type="button" class="med-pop-menu-item" data-pop-act="jump-tr" data-tr-id="${esc(primaryTr.transcript_id)}">Xem lời giảng trong bài</button>`);
      if (nbUrl) menuItems.push(`<a class="med-pop-menu-item" href="${esc(nbUrl)}" target="_blank" rel="noopener noreferrer">Mở NotebookLM của môn ↗</a>`);

      pop.innerHTML = `
        <div class="med-pop-head">
          <div class="med-pop-head-meta">
            <span class="med-pop-type">${esc(src ? formatDocType(src.source_type) : 'Chưa ánh xạ')}</span>
            <span class="ctx-sid-tag">${esc(selectedSid)}</span>
          </div>
          <button type="button" class="med-pop-close" data-pop-act="close" aria-label="Đóng">✕</button>
        </div>
        ${multiTabs}
        <div class="med-pop-title" title="${esc(origFile || titleText)}">${esc(titleText)}</div>
        <div class="med-pop-head-meta" style="margin-bottom:6px">
          <span class="med-pop-status med-pop-status--${esc(effMapping)}">${esc(mappingLabels[effMapping] || 'Chưa xác định')}</span>
          <span class="med-pop-ver med-pop-ver--${esc(effVer)}">${esc(verLabels[effVer] || 'Chưa đối chiếu nội dung')}</span>
        </div>
        ${locParts.length ? `<div class="med-pop-loc-row">Vị trí: ${locParts.join(' · ')}</div>` : ''}
        ${statusNote}
        ${excerptHtml}
        ${moreSection}
        <div class="med-pop-actions">
          <button type="button" class="med-pop-btn" data-pop-act="show-in-map" data-sid="${esc(selectedSid)}">Xem trong bản đồ</button>
          <button type="button" class="med-pop-btn" data-pop-act="copy-cite">${ICONS.copy} Sao chép</button>
          ${menuItems.length ? `<div class="med-pop-menu-wrap"><button type="button" class="med-pop-btn" data-pop-act="toggle-menu" aria-expanded="false">Thêm ▾</button><div class="med-pop-menu" hidden>${menuItems.join('')}</div></div>` : ''}
        </div>
      `;
    }

    _handlePopoverClick(e) {
      const switchBtn = e.target.closest('[data-pop-switch]');
      if (switchBtn && this.popoverState) {
        this.popoverState.selectedSid = switchBtn.dataset.popSwitch;
        this._renderPopoverContent();
        return;
      }

      const actBtn = e.target.closest('[data-pop-act]');
      if (!actBtn || !this.popoverState) return;
      const act = actBtn.dataset.popAct;
      const { occ, selectedSid } = this.popoverState;
      const ci = this.parsed?.citationIndex;
      const src = ci?.sourceById?.get(selectedSid);

      if (act === 'close') {
        this.closePopover();
      } else if (act === 'toggle-menu') {
        const menu = actBtn.nextElementSibling;
        if (menu) {
          const opening = menu.hidden;
          menu.hidden = !opening;
          actBtn.setAttribute('aria-expanded', String(opening));
        }
      } else if (act === 'toggle-excerpt') {
        const bq = actBtn.closest('.med-pop-excerpt');
        if (bq) {
          const sh = bq.querySelector('.med-pop-ex-short');
          const fl = bq.querySelector('.med-pop-ex-full');
          if (sh && fl) {
            const expanding = fl.hidden;
            sh.hidden = expanding;
            fl.hidden = !expanding;
            actBtn.textContent = expanding ? 'Thu gọn' : 'Xem đầy đủ';
          }
        }
      } else if (act === 'copy-cite') {
        const text = `${occ.original_text}${src?.original_filename ? ' — ' + src.original_filename : ''}`;
        navigator.clipboard?.writeText?.(text).catch(() => {});
        actBtn.textContent = '✓ Đã chép';
        setTimeout(() => { actBtn.innerHTML = `${ICONS.copy} Sao chép`; }, 1400);
      } else if (act === 'copy-loc') {
        const text = `${src?.original_filename || selectedSid} · ${occ.locator}`;
        navigator.clipboard?.writeText?.(text).catch(() => {});
        actBtn.textContent = '✓ Đã chép định vị';
        setTimeout(() => { actBtn.textContent = 'Chép định vị'; }, 1400);
      } else if (act === 'copy-file') {
        navigator.clipboard?.writeText?.(src?.original_filename || '').catch(() => {});
        actBtn.textContent = '✓ Đã chép tên file';
        setTimeout(() => { actBtn.textContent = 'Chép tên file'; }, 1400);
      } else if (act === 'copy-excerpt') {
        const ev = (occ.evidence_ids || []).map((id) => ci?.evidenceById?.get(id)).find((x) => x && x.source_id === selectedSid);
        const text = ev?.locator_excerpt || '';
        navigator.clipboard?.writeText?.(text).catch(() => {});
        actBtn.textContent = '✓ Đã chép trích đoạn';
        setTimeout(() => { actBtn.textContent = 'Chép trích đoạn đối chiếu'; }, 1400);
      } else if (act === 'show-in-map' || act === 'show-others') {
        this.closePopover();
        this.switchSidebarTab('sources');
        this.sourceViewMode = 'by_doc';
        this.sourceFilter = 'all';
        this.sourceSearch = selectedSid;
        const inp = this._el('ctxSrcSearch');
        if (inp) inp.value = selectedSid;
        this._renderSourceMap();
        const docCard = this._el('ctxSrcList')?.querySelector(`[data-doc-sid="${selectedSid}"]`);
        if (docCard) {
          docCard.open = true;
          docCard.scrollIntoView({ block: 'nearest' });
        }
      } else if (act === 'jump-tr') {
        const trId = actBtn.dataset.trId;
        this.closePopover();
        const contentEl = this._el('spreadContent');
        const target = contentEl?.querySelector(`#med-tr-${trId}`);
        if (target && contentEl._medJumpToElement) {
          contentEl._medJumpToElement(target);
        }
      }
    }

    closePopover() {
      const pop = this._el('medCitationPopover');
      const backdrop = this._el('medCitationBackdrop');
      if (pop && !pop.hidden) {
        pop.hidden = true;
        if (backdrop) backdrop.hidden = true;
        if (this.popoverTriggerEl && typeof this.popoverTriggerEl.focus === 'function') {
          this.popoverTriggerEl.focus({ preventScroll: true });
        }
      }
      this.popoverTriggerEl = null;
    }
  }

  global.MedAtlasSourceUI = new SourceMapController();
})(window);
