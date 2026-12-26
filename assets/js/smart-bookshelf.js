/* ==========================================================================
   Med Atlas — SMART BOOKSHELF Controller
   Smart Search Bar · 3D Physical Question Ribbon · Spatial Passage Focus ·
   Ask & Remember 2-Page Notebook · Deep Linking · Global Library · Sync Modal
   ========================================================================== */
(function (global) {
  'use strict';

  const PLACEHOLDERS = [
    'Bạn muốn tìm kiến thức gì?',
    'Tìm trong những quyển sách của bạn...',
    'Bạn đang thắc mắc điều gì?',
    'Tìm bài học, khái niệm hoặc đặt câu hỏi...',
  ];

  const MODE_CYCLE = ['AUTO', 'SEARCH', 'ASK'];
  const MODE_LABELS = {
    AUTO: '✦ Tự động',
    SEARCH: '⌕ Tìm kiếm',
    ASK: '✎ Thắc mắc',
  };

  const INTENT_LABELS = {
    TYPE_A: { text: 'Đi tới bài học', isAsk: false },
    TYPE_B: { text: 'Tìm đoạn nội dung', isAsk: false },
    TYPE_C: { text: 'Tổng hợp nhiều bài → Thắc mắc', isAsk: true },
    TYPE_D: { text: 'Liên môn → Thắc mắc', isAsk: true },
    LOW_CONFIDENCE: { text: 'Chọn kết quả hoặc đặt thắc mắc', isAsk: false },
  };

  const ui = {
    mode: 'AUTO',
    placeholderIdx: 0,
    placeholderTimer: null,
    debounceTimer: null,
    activeDropdownIdx: -1,
    dropdownActions: [],
    activeBookTab: 'lessons', // 'lessons' | 'inquiries'
    selectedInquiryId: null,
    inquiryFilter: 'all', // all | pending | pinned | review
    inquirySearch: '',
    isComposingInquiry: false,
    returnToInquiryId: null,
    appearingBookId: null,
    lastAnimatedQuestionId: null,
    geminiBusyInquiryId: null,
    geminiStatusText: '',
  };

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function safeHttpUrl(url) {
    try {
      const parsed = new URL(String(url || '').trim());
      return (parsed.protocol === 'https:' || parsed.protocol === 'http:') ? parsed.href : '';
    } catch (_) {
      return '';
    }
  }

  function showToast(msg, duration = 2600) {
    const toast = $('smartToast');
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add('is-visible');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => toast.classList.remove('is-visible'), duration);
  }

  function formatDate(iso) {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    } catch (_) {
      return '';
    }
  }

  function getBookColor(bookId) {
    if (bookId === 'lao') return '#157a35';
    if (bookId === 'ngoai-nhi') return '#2e7d8a';
    const subjects = global.MedAtlasApp?.getAllSubjects() || [];
    const idx = Math.max(0, subjects.findIndex(s => s.id === bookId));
    const palette = ['#283c52', '#8a3a3a', '#c9b899', '#3d6354', '#c99d56', '#544363', '#a85e3f'];
    return palette[idx % palette.length];
  }

  // =========================================================================
  // 1. 3D PHYSICAL QUESTION RIBBON (Reference image_0a0157.png)
  // =========================================================================
  function buildRibbonSvg(uid) {
    return `
      <svg viewBox="0 0 36 86" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="ribTop${uid}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--ribbon-top)"/>
            <stop offset="48%" stop-color="var(--ribbon-fold)"/>
            <stop offset="100%" stop-color="var(--ribbon-mid)"/>
          </linearGradient>
          <linearGradient id="ribBody${uid}" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="var(--ribbon-fold)"/>
            <stop offset="18%" stop-color="var(--ribbon-mid)"/>
            <stop offset="100%" stop-color="var(--ribbon-bot)"/>
          </linearGradient>
        </defs>
        <!-- Top curved lip wrapping over hardcover top edge -->
        <path d="M5 10 C5 3.5, 9 1.5, 16 1.5 L25 1.5 C30 1.5, 32 4.5, 32 10 L32 15 L5 15 Z"
              fill="url(#ribTop${uid})" stroke="var(--ribbon-edge)" stroke-width="0.6"/>
        <!-- Subtle 3D thickness edge on the right -->
        <path class="ribbon-svg-body"
              d="M30 12 L32.5 13 L32.5 80.5 C32.5 82.8, 30.2 83.6, 28.5 82.2 L18.5 73.2 L18.5 70.5 L30 12 Z"
              fill="var(--ribbon-edge)" opacity="0.72"/>
        <!-- Main physical satin ribbon body with inverted V-notch tail -->
        <path class="ribbon-svg-body"
              d="M5 11.5 C5 9, 7 7.5, 10 7.5 L27.5 7.5 C29.5 7.5, 30.5 9, 30.5 11.5 L30.5 79.5 C30.5 82, 28.2 82.8, 26.5 81.2 L18.8 73.8 C18.1 73.1, 17.4 73.1, 16.7 73.8 L9 81.2 C7.3 82.8, 5 82, 5 79.5 Z"
              fill="url(#ribBody${uid})" stroke="var(--ribbon-edge)" stroke-width="0.7"/>
        <!-- Soft sheen highlight along top bend -->
        <path d="M7.5 10.5 H28" stroke="#ffffff" stroke-opacity="0.58" stroke-width="1.4" stroke-linecap="round"/>
      </svg>
    `;
  }

  function renderAllRibbons() {
    const store = global.MedAtlasStore;
    if (!store) return;

    const totalInquiries = store.getInquiries().length;
    const globalCount = $('globalInquiriesCount');
    if (globalCount) globalCount.textContent = String(totalInquiries);

    document.querySelectorAll('.shelf-book[data-sid]').forEach((bookEl, idx) => {
      const sid = bookEl.dataset.sid;
      const summary = store.getBookRibbonSummary(sid);

      // Clean old ribbons
      bookEl.querySelectorAll('.spine-ribbon-tab, .book-question-ribbon').forEach(n => n.remove());
      if (summary.state === 'BOOKMARK_NONE') return;

      const tooltipParts = [`${summary.total} thắc mắc`];
      if (summary.unread > 0) tooltipParts.push(`${summary.unread} chưa xem`);
      if (summary.pending > 0) tooltipParts.push(`${summary.pending} đang chờ`);
      const tooltipText = tooltipParts.join(' · ');

      // 1. Spine top folded tab
      const spine = bookEl.querySelector('.shelf-book-spine');
      if (spine) {
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.className = 'spine-ribbon-tab' + (summary.state === 'BOOKMARK_PENDING' ? ' is-pending' : '');
        tab.title = tooltipText;
        tab.setAttribute('aria-label', `Mở thắc mắc: ${tooltipText}`);
        if (summary.unread > 0 || summary.error > 0) {
          const dot = document.createElement('span');
          dot.className = 'spine-ribbon-dot' + (summary.error > 0 ? ' is-error' : '');
          tab.appendChild(dot);
        }
        tab.addEventListener('click', (e) => {
          e.stopPropagation();
          openBookInquiries(sid);
        });
        spine.appendChild(tab);
      }

      // 2. Full 3D physical ribbon mounted on .shelf-book-inner (sibling of cover)
      // so overflow:hidden on .shelf-book-cover cannot clip top lip, dot, or tooltip.
      const inner = bookEl.querySelector('.shelf-book-inner');
      if (inner) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'book-question-ribbon';
        if (summary.state === 'BOOKMARK_PENDING') btn.classList.add('is-pending');
        if (ui.appearingBookId === sid) btn.classList.add('is-appearing');
        btn.setAttribute('aria-label', `Mở thắc mắc (${tooltipText})`);
        btn.innerHTML = `
          ${buildRibbonSvg(`${sid}_${idx}`)}
          ${(summary.unread > 0 || summary.error > 0)
            ? `<span class="ribbon-unread-dot ${summary.error > 0 ? 'is-error' : ''}"></span>`
            : ''}
          <span class="ribbon-tooltip">${escapeHtml(tooltipText)}</span>
        `;
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          openBookInquiries(sid);
        });
        inner.appendChild(btn);
      }
    });

    if (ui.appearingBookId) {
      setTimeout(() => { ui.appearingBookId = null; }, 650);
    }

    // Update open book inquiry tab badge if currently open
    const curSubj = global.MedAtlasApp?.getState()?.currentSubject;
    if (curSubj) updateBookModeTabBadge(curSubj.id);
  }

  // =========================================================================
  // 2. SMART SEARCH BAR + DROPDOWN + INTELLIGENT ROUTING
  // =========================================================================
  function startPlaceholderRotation() {
    const input = $('smartSearchInput');
    if (!input) return;
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;
    clearInterval(ui.placeholderTimer);
    ui.placeholderTimer = setInterval(() => {
      if (document.activeElement === input || input.value.trim()) return;
      ui.placeholderIdx = (ui.placeholderIdx + 1) % PLACEHOLDERS.length;
      input.placeholder = PLACEHOLDERS[ui.placeholderIdx];
    }, 3600);
  }

  function highlightMatches(text, queryNorm) {
    const safe = escapeHtml(text);
    if (!queryNorm) return safe;
    const tokens = queryNorm.split(' ').filter(t => t.length >= 2).slice(0, 4);
    if (!tokens.length) return safe;
    let out = safe;
    tokens.forEach(tok => {
      try {
        const re = new RegExp(`(${tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
        out = out.replace(re, '<mark>$1</mark>');
      } catch (_) {}
    });
    return out;
  }

  function openDropdown() {
    const dd = $('smartSearchDropdown');
    if (dd) dd.hidden = false;
  }

  function closeDropdown() {
    const dd = $('smartSearchDropdown');
    if (dd) dd.hidden = true;
    ui.activeDropdownIdx = -1;
    clearCrossHighlights();
  }

  function clearCrossHighlights() {
    document.querySelectorAll('.shelf-book.is-cross-highlight, .shelf-book.is-search-target')
      .forEach(b => b.classList.remove('is-cross-highlight', 'is-search-target'));
  }

  function renderEmptyDropdown() {
    const dd = $('smartSearchDropdown');
    const store = global.MedAtlasStore;
    if (!dd || !store) return;

    ui.dropdownActions = [];
    let html = '';

    // 1. Recent Searches
    const history = store.data.searchHistory.slice(0, 4);
    if (history.length) {
      html += `<div class="sd-section-label"><span>Tìm kiếm gần đây</span></div><div class="sd-chips">`;
      history.forEach(h => {
        const idx = ui.dropdownActions.length;
        ui.dropdownActions.push(() => {
          $('smartSearchInput').value = h.query;
          handleSearchInput();
          executeSmartSubmit();
        });
        html += `<button class="sd-chip" type="button" data-action-idx="${idx}">⌕ ${escapeHtml(h.query)}</button>`;
      });
      html += `</div>`;
    }

    // 2. Recent Inquiries
    const inquiries = store.getInquiries().slice(0, 3);
    if (inquiries.length) {
      html += `<div class="sd-section-label"><span>Thắc mắc gần đây</span></div>`;
      inquiries.forEach(inq => {
        const idx = ui.dropdownActions.length;
        const subj = (global.MedAtlasApp?.getAllSubjects() || []).find(s => s.id === inq.primaryBookId);
        ui.dropdownActions.push(() => {
          closeDropdown();
          openBookInquiries(inq.primaryBookId, inq.id);
        });
        html += `
          <button class="sd-item" type="button" data-action-idx="${idx}">
            <span class="sd-book-swatch" style="background:${getBookColor(inq.primaryBookId)}"></span>
            <span class="sd-item-body">
              <span class="sd-item-top">
                <span class="sd-item-title">${escapeHtml(inq.questionText)}</span>
              </span>
              <span class="sd-item-meta">${escapeHtml(subj?.title || inq.primaryBookId)} · ${inq.status === 'answered' ? 'Đã trả lời' : 'Đang chờ'}</span>
            </span>
          </button>
        `;
      });
    }

    // 3. Recent Lessons
    const recents = store.data.recentLessons.slice(0, 3);
    if (recents.length) {
      html += `<div class="sd-section-label"><span>Bài học đã đọc gần đây</span></div>`;
      recents.forEach(r => {
        const idx = ui.dropdownActions.length;
        ui.dropdownActions.push(() => {
          closeDropdown();
          navigateSpatialTo({ bookId: r.bookId, lessonId: r.lessonId });
        });
        html += `
          <button class="sd-item" type="button" data-action-idx="${idx}">
            <span class="sd-book-swatch" style="background:${getBookColor(r.bookId)}"></span>
            <span class="sd-item-body">
              <span class="sd-item-title">${escapeHtml(r.title)}</span>
              <span class="sd-item-meta">${escapeHtml(r.subjectTitle)}</span>
            </span>
          </button>
        `;
      });
    }

    // 4. Suggested Queries
    const suggestions = [
      'Viêm ruột thừa cấp ở trẻ em',
      'thang diem Alvarado PAS',
      'long ruot cap sieu am',
      'Phân biệt đau bụng cấp do lồng ruột và viêm ruột thừa?',
    ];
    html += `<div class="sd-section-label"><span>Gợi ý tra cứu nhanh</span></div><div class="sd-chips">`;
    suggestions.forEach(s => {
      const idx = ui.dropdownActions.length;
      ui.dropdownActions.push(() => {
        $('smartSearchInput').value = s;
        $('smartSearchClear').hidden = false;
        handleSearchInput();
      });
      html += `<button class="sd-chip" type="button" data-action-idx="${idx}">${escapeHtml(s)}</button>`;
    });
    html += `</div>`;

    dd.innerHTML = html;
    bindDropdownClicks(dd);
    openDropdown();
  }

  function renderSearchResultsDropdown(res) {
    const dd = $('smartSearchDropdown');
    const store = global.MedAtlasStore;
    if (!dd) return;

    ui.dropdownActions = [];
    ui.activeDropdownIdx = -1;
    let html = '';

    const intent = INTENT_LABELS[res.queryType] || INTENT_LABELS.TYPE_B;

    // Similar previously asked inquiries
    const similar = global.MedAtlasSearch.findSimilarInquiries(res.query, store?.getInquiries() || []);
    if (similar.length) {
      const topSim = similar[0].inquiry;
      const simIdx = ui.dropdownActions.length;
      ui.dropdownActions.push(() => {
        closeDropdown();
        openBookInquiries(topSim.primaryBookId, topSim.id);
      });
      html += `
        <div class="sd-similar-banner">
          <strong>Bạn đã từng hỏi một câu tương tự:</strong>
          <button class="sd-item" type="button" data-action-idx="${simIdx}" style="padding:6px 4px;margin-top:4px;">
            <span class="sd-item-body">
              <span class="sd-item-title">${escapeHtml(topSim.questionText)}</span>
              <span class="sd-item-meta">Nhấn để xem lại câu trả lời đã lưu</span>
            </span>
          </button>
        </div>
      `;
    }

    html += `
      <div class="sd-section-label">
        <span>Kết quả tìm kiếm (${res.results.length})</span>
        <span class="sd-intent-pill ${intent.isAsk ? 'is-ask' : ''}">${intent.text}</span>
      </div>
    `;

    if (res.results.length) {
      res.results.forEach(hit => {
        const idx = ui.dropdownActions.length;
        ui.dropdownActions.push(() => {
          store?.addSearchHistory({
            query: res.query,
            mode: ui.mode,
            bookId: hit.bookId,
            lessonId: hit.lessonId,
            paragraphId: hit.paragraphId,
            label: hit.lessonTitle,
          });
          closeDropdown();
          navigateSpatialTo({
            bookId: hit.bookId,
            lessonId: hit.lessonId,
            paragraphId: hit.paragraphId,
            headingPath: hit.headingPath,
            query: res.query,
          });
        });
        html += `
          <button class="sd-item" type="button" data-action-idx="${idx}">
            <span class="sd-book-swatch" style="background:${getBookColor(hit.bookId)}"></span>
            <span class="sd-item-body">
              <span class="sd-item-top">
                <span class="sd-item-title">${escapeHtml(hit.lessonTitle)}</span>
                <span class="sd-item-meta">· ${escapeHtml(hit.bookTitle)}</span>
              </span>
              ${hit.headingPath ? `<div class="sd-item-meta">${escapeHtml(hit.headingPath)}</div>` : ''}
              <div class="sd-item-snippet">${highlightMatches(hit.snippet, res.queryNorm)}</div>
            </span>
          </button>
        `;
      });
    } else {
      html += `<div style="padding:10px 12px;font-size:0.84rem;color:var(--ink-muted);">Không tìm thấy đoạn trùng khớp trực tiếp trong bài soạn. Bạn có thể đưa câu hỏi vào mục Thắc mắc.</div>`;
    }

    // Always offer "Đưa vào Thắc mắc" option
    const subjects = global.MedAtlasApp?.getAllSubjects() || [];
    const targetBookId = res.relatedBooks[0] || subjects[1]?.id || subjects[0]?.id || 'ngoai-nhi';
    const targetSubj = subjects.find(s => s.id === targetBookId);
    const askIdx = ui.dropdownActions.length;
    ui.dropdownActions.push(() => {
      closeDropdown();
      submitQuestionFlow(res.query, {
        primaryBookId: targetBookId,
        bookIds: res.relatedBooks.length ? res.relatedBooks : [targetBookId],
        lessonIds: res.relatedLessons,
        queryType: res.relatedBooks.length >= 2 ? 'TYPE_D' : 'TYPE_C',
      });
    });

    html += `
      <div class="sd-ask-cta">
        <button class="sd-ask-btn" type="button" data-action-idx="${askIdx}">
          <span>✎ Đưa vào Thắc mắc (${escapeHtml(targetSubj?.title || 'Chọn sách')}${res.relatedBooks.length >= 2 ? ` + ${res.relatedBooks.length - 1} môn liên quan` : ''})</span>
          <span>Enter ↵</span>
        </button>
      </div>
    `;

    dd.innerHTML = html;
    bindDropdownClicks(dd);
    openDropdown();
  }

  function bindDropdownClicks(dd) {
    dd.querySelectorAll('[data-action-idx]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.actionIdx);
        if (ui.dropdownActions[idx]) ui.dropdownActions[idx]();
      });
    });
  }

  async function handleSearchInput() {
    const input = $('smartSearchInput');
    if (!input) return;
    const raw = input.value;
    const clearBtn = $('smartSearchClear');
    if (clearBtn) clearBtn.hidden = !raw.length;

    if (!raw.trim()) {
      renderEmptyDropdown();
      return;
    }

    await global.MedAtlasSearch.ensureIndexed();
    const res = global.MedAtlasSearch.search(raw, { mode: ui.mode, limit: 7 });
    renderSearchResultsDropdown(res);

    // Subtle cross-subject highlight on shelf if Type D
    clearCrossHighlights();
    if (res.queryType === 'TYPE_D' && res.relatedBooks.length >= 2) {
      res.relatedBooks.forEach(bid => {
        const bEl = document.querySelector(`.shelf-book[data-sid="${bid}"]`);
        if (bEl) bEl.classList.add('is-cross-highlight');
      });
    }
  }

  async function executeSmartSubmit() {
    const input = $('smartSearchInput');
    if (!input) return;
    const raw = input.value.trim();
    if (!raw) return;

    // If user selected a specific dropdown item with arrow keys
    if (ui.activeDropdownIdx >= 0 && ui.dropdownActions[ui.activeDropdownIdx]) {
      ui.dropdownActions[ui.activeDropdownIdx]();
      return;
    }

    await global.MedAtlasSearch.ensureIndexed();
    const res = global.MedAtlasSearch.search(raw, { mode: ui.mode, limit: 7 });
    const store = global.MedAtlasStore;

    // Visual search confirmation pulse
    const wrap = $('smartSearchWrap');
    if (wrap) {
      wrap.classList.add('is-confirming');
      setTimeout(() => wrap.classList.remove('is-confirming'), 340);
    }

    if (res.queryType === 'TYPE_C' || res.queryType === 'TYPE_D') {
      const subjects = global.MedAtlasApp?.getAllSubjects() || [];
      const primaryBookId = res.relatedBooks[0] || 'ngoai-nhi';
      store?.addSearchHistory({ query: raw, mode: ui.mode, bookId: primaryBookId });
      closeDropdown();
      submitQuestionFlow(raw, {
        primaryBookId,
        bookIds: res.relatedBooks.length ? res.relatedBooks : [primaryBookId],
        lessonIds: res.relatedLessons,
        queryType: res.queryType,
      });
      return;
    }

    if ((res.queryType === 'TYPE_A' || res.queryType === 'TYPE_B') && res.bestResult) {
      const hit = res.bestResult;
      store?.addSearchHistory({
        query: raw,
        mode: ui.mode,
        bookId: hit.bookId,
        lessonId: hit.lessonId,
        paragraphId: hit.paragraphId,
        label: hit.lessonTitle,
      });
      closeDropdown();
      navigateSpatialTo({
        bookId: hit.bookId,
        lessonId: hit.lessonId,
        paragraphId: hit.paragraphId,
        headingPath: hit.headingPath,
        query: raw,
      });
      return;
    }

    // Low confidence: keep dropdown open so user can pick a book or Ask
    renderSearchResultsDropdown(res);
    showToast('Chưa chắc chắn quyển sách phù hợp — hãy chọn kết quả bên dưới hoặc Đưa vào Thắc mắc.');
  }

  // =========================================================================
  // 3. SPATIAL CONTINUITY NAVIGATION & PASSAGE FOCUS
  // =========================================================================
  function navigateSpatialTo({ bookId, lessonId = null, paragraphId = null, headingPath = '', query = '', initialTab = 'lessons', inquiryId = null }) {
    const app = global.MedAtlasApp;
    if (!app) return;
    const subjects = app.getAllSubjects();
    const idx = subjects.findIndex(s => s.id === bookId);
    if (idx < 0) return;

    const subject = subjects[idx];
    const num = String(idx + 1).padStart(2, '0');
    const theme = app.SPINE_THEMES[idx % app.SPINE_THEMES.length];
    const bookEl = document.querySelector(`.shelf-book[data-sid="${bookId}"]`);

    app.setOverviewMode(false);
    clearCrossHighlights();

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const launchBook = () => {
      if (bookEl) bookEl.classList.remove('is-search-target');
      app.openBook(subject, num, theme, bookEl, {
        lessonId,
        paragraphId,
        headingPath,
        query,
        initialTab,
        inquiryId,
      });
    };

    if (prefersReduced || !bookEl) {
      launchBook();
      return;
    }

    // Phase 3.1 + 3.2: Scroll book into view, reveal cover & lift target book smoothly
    bookEl.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
    bookEl.classList.add('is-hovered', 'is-search-target');
    setTimeout(launchBook, 320);
  }

  function focusPassageInSpread(paragraphId, { subject, lesson, headingPath = '', fromInquiryId = null } = {}) {
    const contentEl = $('spreadContent');
    const bcBar = $('passageBreadcrumbBar');
    const bcPath = $('passageBreadcrumbPath');
    const returnBtn = $('btnReturnToInquiry');

    if (bcBar && bcPath) {
      const hasContextJump = Boolean(fromInquiryId || headingPath);
      const parts = [subject?.title, lesson?.title, headingPath].filter(Boolean);
      bcPath.textContent = parts.join(' / ');
      bcBar.hidden = !hasContextJump || !parts.length;
    }
    if (returnBtn) {
      ui.returnToInquiryId = fromInquiryId || null;
      returnBtn.hidden = !fromInquiryId;
    }

    if (!contentEl) return;
    contentEl.querySelectorAll('.passage-highlight').forEach(el => {
      el.classList.remove('passage-highlight', 'is-settled');
    });

    const pageRight = document.querySelector('.book-page-right');
    if (pageRight) {
      pageRight.classList.remove('is-page-turning');
      void pageRight.offsetWidth;
      pageRight.classList.add('is-page-turning');
    }

    if (!paragraphId) return;
    const target = contentEl.querySelector(`[data-pid="${paragraphId}"]`);
    if (!target) return;

    setTimeout(() => {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target.classList.add('passage-highlight');
      setTimeout(() => {
        target.classList.add('is-settled');
      }, 3000);
    }, 180);
  }

  // =========================================================================
  // 4. ASK & REMEMBER FLOW + 2-PAGE NOTEBOOK UI
  // =========================================================================
  async function runGeminiAutoAnswer(subject, inquiry) {
    const store = global.MedAtlasStore;
    const gemini = global.MedAtlasGeminiProvider;
    const search = global.MedAtlasSearch;
    const app = global.MedAtlasApp;
    if (!store || !gemini || !search || !inquiry) return;

    if (!gemini.isConfigured()) {
      openSyncModal('gemini');
      showToast('Nhập Gemini API Key để bật tự động trả lời ngay trong web.');
      return;
    }

    if (ui.geminiBusyInquiryId === inquiry.id) return;
    ui.geminiBusyInquiryId = inquiry.id;
    ui.geminiStatusText = 'Đang tổng hợp câu trả lời từ giáo trình...';
    const curSubj = app?.getState()?.currentSubject;
    if (curSubj && curSubj.id === subject.id && ui.activeBookTab === 'inquiries') {
      renderInquiryNotebook(subject);
    }

    try {
      await search.ensureIndexed();
      const sRes = search.search(inquiry.questionText, { mode: 'SEARCH', limit: 6 });
      const passages = (sRes.results || []).filter(r => r.snippet);
      const ans = await gemini.askWithRag({
        questionText: inquiry.questionText,
        passages,
        subjectTitle: subject.title,
        onStatus: (statusMsg) => {
          ui.geminiStatusText = statusMsg;
          const statusEl = document.querySelector('.inq-bridge-status');
          if (statusEl) statusEl.textContent = statusMsg;
          showToast(statusMsg, 2200);
        },
      });
      store.addAnswer(inquiry.id, {
        content: ans.content,
        provider: `gemini:${ans.model}`,
        citations: ans.citations,
      });
      store.updateInquiry(inquiry.id, { isRead: true });
      showToast(
        ans.usedFallback
          ? `Đã trả lời bằng model dự phòng (${ans.model})!`
          : 'Đã tự động trả lời từ giáo trình bằng Gemini!'
      );
    } catch (err) {
      store.updateInquiry(inquiry.id, { status: 'error' });
      showToast(`Lỗi Gemini API: ${err.message}`, 4200);
    } finally {
      ui.geminiBusyInquiryId = null;
      ui.geminiStatusText = '';
      renderAllRibbons();
      const activeSubj = app?.getState()?.currentSubject;
      if (activeSubj && activeSubj.id === subject.id && ui.activeBookTab === 'inquiries') {
        renderInquiryNotebook(subject);
      }
    }
  }

  async function submitQuestionFlow(questionText, { primaryBookId, bookIds = [], lessonIds = [], queryType = 'TYPE_C' }) {
    const store = global.MedAtlasStore;
    const provider = global.MedAtlasKnowledgeProvider;
    const gemini = global.MedAtlasGeminiProvider;
    const app = global.MedAtlasApp;
    if (!store || !app) return;

    const subjects = app.getAllSubjects();
    const subject = subjects.find(s => s.id === primaryBookId) || subjects[0];
    if (!subject) return;

    const inquiry = store.createInquiry({
      primaryBookId: subject.id,
      bookIds,
      lessonIds,
      questionText,
      queryType,
    });
    if (!inquiry) return;

    ui.appearingBookId = subject.id;
    ui.lastAnimatedQuestionId = inquiry.id;
    renderAllRibbons();

    const geminiCfg = store.getGeminiConfig();
    const shouldAutoGemini = Boolean(gemini?.isConfigured() && geminiCfg.autoAnswer);

    if (shouldAutoGemini) {
      showToast('Đang tự động tổng hợp câu trả lời từ giáo trình...');
    } else {
      const bridgeResult = await provider.askQuestion(subject, inquiry.questionText);
      if (bridgeResult.copied) {
        showToast('Đã lưu thắc mắc & sao chép câu hỏi. Nhấn "Mở NotebookLM" để tra cứu!');
      } else {
        showToast('Đã lưu thắc mắc vào quyển sách.');
      }
    }

    // If book is already open on this subject, just switch tab
    const curSubj = app.getState().currentSubject;
    if (curSubj && curSubj.id === subject.id && !$('openBookStage').hidden) {
      switchBookTab('inquiries', inquiry.id);
    } else {
      navigateSpatialTo({
        bookId: subject.id,
        initialTab: 'inquiries',
        inquiryId: inquiry.id,
      });
    }

    if (shouldAutoGemini) {
      runGeminiAutoAnswer(subject, inquiry);
    }
  }

  function openBookInquiries(bookId, inquiryId = null) {
    const app = global.MedAtlasApp;
    const curSubj = app?.getState()?.currentSubject;
    if (curSubj && curSubj.id === bookId && !$('openBookStage').hidden) {
      switchBookTab('inquiries', inquiryId);
      return;
    }
    navigateSpatialTo({
      bookId,
      initialTab: 'inquiries',
      inquiryId,
    });
  }

  function updateBookModeTabBadge(bookId) {
    const badge = $('tabInquiriesBadge');
    if (!badge || !global.MedAtlasStore) return;
    const summary = global.MedAtlasStore.getBookRibbonSummary(bookId);
    badge.textContent = String(summary.total);
    badge.classList.toggle('has-unread', summary.unread > 0);
    const subjObj = global.MedAtlasApp?.getAllSubjects?.().find((s) => s.id === bookId);
    if (subjObj) global.MedAtlasQuestionBankUI?.refreshBadgeForSubject(subjObj);
  }

  function switchBookTab(tab, targetId = null) {
    ui.activeBookTab = (tab === 'inquiries' || tab === 'questions') ? tab : 'lessons';
    const isInq = ui.activeBookTab === 'inquiries';
    const isQb = ui.activeBookTab === 'questions';
    const isLesson = ui.activeBookTab === 'lessons';

    $('tabBtnLessons')?.classList.toggle('is-active', isLesson);
    $('tabBtnQuestions')?.classList.toggle('is-active', isQb);
    $('tabBtnInquiries')?.classList.toggle('is-active', isInq);

    // Left page panels
    const lessonLeftGroup = $('lessonLeftGroup');
    const qbLeft = $('questionBankLeftPanel');
    const inqLeft = $('inquiryLeftPanel');
    if (lessonLeftGroup) lessonLeftGroup.hidden = !isLesson;
    if (qbLeft) qbLeft.hidden = !isQb;
    if (inqLeft) inqLeft.hidden = !isInq;

    // Right page panels
    const spreadContent = $('spreadContent');
    const spreadEditor = $('spreadEditor');
    const bcBar = $('passageBreadcrumbBar');
    const rightFooter = document.querySelector('.page-right-footer');
    const qbRight = $('questionBankRightPanel');
    const inqRight = $('inquiryRightPanel');

    if (spreadContent) spreadContent.hidden = !isLesson;
    if (spreadEditor && !isLesson) spreadEditor.hidden = true;
    if (bcBar && !isLesson) bcBar.hidden = true;
    if (rightFooter) rightFooter.hidden = !isLesson;
    if (qbRight) qbRight.hidden = !isQb;
    if (inqRight) inqRight.hidden = !isInq;

    // Context-aware right topbar: hide lesson-only tools outside Lesson mode
    const editBtn = $('btnEditLesson');
    const bmBtn = $('btnBookmarkLesson');
    const citeModeWrap = document.querySelector('.med-cite-mode-wrap');
    if (editBtn) editBtn.hidden = !isLesson;
    if (bmBtn) bmBtn.hidden = !isLesson;
    if (citeModeWrap) citeModeWrap.hidden = !isLesson;

    const pageRight = document.querySelector('.book-page-right');
    if (pageRight) {
      pageRight.classList.toggle('is-inquiry-mode', isInq);
      pageRight.classList.toggle('is-question-bank-mode', isQb);
      pageRight.scrollTop = 0;
    }

    const curSubj = global.MedAtlasApp?.getState()?.currentSubject;
    const metaEl = $('spreadLessonMeta');
    if (isQb && curSubj) {
      if (metaEl) metaEl.textContent = `${curSubj.title} · Ngân hàng Vấn đáp`;
      global.MedAtlasQuestionBankUI?.openForSubject(curSubj, targetId);
    } else if (isInq && curSubj) {
      if (metaEl) metaEl.textContent = `${curSubj.title} · Sổ thắc mắc`;
      const list = global.MedAtlasStore.getInquiries(curSubj.id);
      if (targetId) {
        ui.selectedInquiryId = targetId;
      } else if (!ui.selectedInquiryId || !list.some(q => q.id === ui.selectedInquiryId)) {
        ui.selectedInquiryId = list[0]?.id || null;
      }
      renderInquiryNotebook(curSubj);
      updateDeepLinkHash({ bookId: curSubj.id, inquiryId: ui.selectedInquiryId });
    } else if (curSubj) {
      const curLesson = global.MedAtlasApp?.getState()?.currentLesson;
      if (metaEl) {
        metaEl.textContent = curLesson ? `${curSubj.title} · ${curLesson.title}` : curSubj.title;
      }
      updateDeepLinkHash({ bookId: curSubj.id, lessonId: curLesson?.id });
    }
  }

  function renderHandwritingHtml(text, animate) {
    const safe = escapeHtml(text);
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!animate || prefersReduced) return safe;
    const words = safe.split(/(\s+)/);
    const totalWords = Math.max(1, words.filter(w => w.trim()).length);
    const stepMs = Math.min(75, Math.floor(950 / totalWords));
    let idx = 0;
    return words.map(token => {
      if (!token.trim()) return token;
      const delay = idx++ * stepMs;
      return `<span class="hw-word" style="animation-delay:${delay}ms">${token}</span>`;
    }).join('');
  }

  function renderInquiryNotebook(subject) {
    const store = global.MedAtlasStore;
    const provider = global.MedAtlasKnowledgeProvider;
    const listWrap = $('inquiryListWrap');
    const rightPanel = $('inquiryRightPanel');
    if (!store || !listWrap || !rightPanel) return;

    updateBookModeTabBadge(subject.id);

    // Filter & sort left list
    let items = store.getInquiries(subject.id);
    if (ui.inquiryFilter === 'pending') items = items.filter(q => q.status !== 'answered');
    else if (ui.inquiryFilter === 'pinned') items = items.filter(q => q.isPinned);
    else if (ui.inquiryFilter === 'review') items = items.filter(q => q.understanding === 'review');

    if (ui.inquirySearch.trim()) {
      const qn = global.MedAtlasSearchUtils.normalizeVi(ui.inquirySearch);
      items = items.filter(q => global.MedAtlasSearchUtils.normalizeVi(q.questionText).includes(qn));
    }

    items.sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });

    if (!items.length) {
      listWrap.innerHTML = `<div class="notebook-empty">Chưa có thắc mắc nào phù hợp. Nhấn <strong>+ Đặt thắc mắc</strong> để ghi chú câu hỏi mới.</div>`;
    } else {
      listWrap.innerHTML = items.map(inq => {
        const statusLabel = inq.status === 'answered' ? 'Đã trả lời' : (inq.status === 'error' ? 'Lỗi' : 'Đang chờ');
        const activeCls = inq.id === ui.selectedInquiryId ? ' is-active' : '';
        return `
          <button class="inq-card${activeCls}" type="button" data-inq-id="${inq.id}">
            <div class="inq-card-q">${inq.isPinned ? '<span class="inq-pin-mark" title="Đã ghim">Đã ghim</span> ' : ''}${escapeHtml(inq.questionText)}</div>
            <div class="inq-card-meta">
              <span class="inq-status-tag ${inq.status}">${statusLabel}</span>
              ${inq.understanding === 'understood' ? '<span>Đã hiểu</span>' : ''}
              ${inq.understanding === 'review' ? '<span>Cần ôn</span>' : ''}
              ${!inq.isRead && inq.status === 'answered' ? '<span class="inq-unread-pill">Mới</span>' : ''}
              <span class="inq-meta-time">${formatDate(inq.createdAt)}</span>
            </div>
          </button>
        `;
      }).join('');

      listWrap.querySelectorAll('[data-inq-id]').forEach(btn => {
        btn.addEventListener('click', () => {
          ui.isComposingInquiry = false;
          ui.selectedInquiryId = btn.dataset.inqId;
          const picked = store.getInquiryById(ui.selectedInquiryId);
          if (picked && !picked.isRead) {
            store.updateInquiry(picked.id, { isRead: true });
          }
          renderInquiryNotebook(subject);
          updateDeepLinkHash({ bookId: subject.id, inquiryId: ui.selectedInquiryId });
        });
      });
    }

    // Right page: composer or selected detail
    const selected = ui.selectedInquiryId ? store.getInquiryById(ui.selectedInquiryId) : null;
    if (selected && !selected.isRead) {
      store.updateInquiry(selected.id, { isRead: true });
    }

    if (ui.isComposingInquiry || !selected) {
      rightPanel.innerHTML = `
        <div class="inq-composer">
          <div class="page-section-label" style="margin-top:0;">Đặt thắc mắc mới cho ${escapeHtml(subject.title)}</div>
          <textarea id="newInquiryInput" placeholder="Nhập câu hỏi tổng hợp, so sánh lâm sàng hoặc điều bạn chưa rõ..."></textarea>
          <div class="inq-composer-foot">
            <span style="font-size:0.76rem;color:var(--ink-muted);">Câu hỏi sẽ được lưu vĩnh viễn & tự động copy để hỏi NotebookLM.</span>
            <button id="btnSubmitNewInquiry" class="smart-submit-btn" type="button">Gửi thắc mắc ↵</button>
          </div>
        </div>
      `;
      $('btnSubmitNewInquiry')?.addEventListener('click', () => {
        const text = $('newInquiryInput')?.value.trim();
        if (!text) return;
        ui.isComposingInquiry = false;
        submitQuestionFlow(text, { primaryBookId: subject.id, bookIds: [subject.id], queryType: 'TYPE_C' });
      });
      return;
    }

    const conn = provider.checkConnection(subject);
    const safeConnUrl = conn.connected ? safeHttpUrl(conn.url) : '';
    const answers = selected.answers || [];
    const latestAns = answers[answers.length - 1] || null;
    const animateHw = ui.lastAnimatedQuestionId === selected.id;
    if (animateHw) ui.lastAnimatedQuestionId = null;

    const allSubjects = global.MedAtlasApp?.getAllSubjects() || [];
    const linkedBookNames = (selected.bookIds || [selected.primaryBookId])
      .map(bid => allSubjects.find(s => s.id === bid)?.title || bid);

    const lessonsOptions = (subject.lessons || [])
      .map(l => `<option value="${l.id}">${escapeHtml(l.title)}</option>`).join('');

    const isBusy = ui.geminiBusyInquiryId === selected.id;
    const isAnswered = Boolean(latestAns);

    rightPanel.innerHTML = `
      <div class="inq-detail-paper">
        <div class="inq-action-strip">
          <div class="inq-meta-group">
            <span class="inq-status-tag ${selected.status}">${selected.status === 'answered' ? 'Đã trả lời' : 'Đang chờ'}</span>
            <span class="inq-subject-label">${escapeHtml(linkedBookNames.join(' · '))}</span>
          </div>
          <div class="inq-util-group">
            <button id="btnInqPin" class="mini-btn inq-compact-btn ${selected.isPinned ? 'is-pinned' : ''}" type="button">${selected.isPinned ? 'Đã ghim' : 'Ghim'}</button>
            <select id="selInqUnderstanding" class="mini-btn inq-compact-btn" aria-label="Trạng thái hiểu">
              <option value="unreviewed" ${selected.understanding === 'unreviewed' ? 'selected' : ''}>Chưa đánh giá</option>
              <option value="understood" ${selected.understanding === 'understood' ? 'selected' : ''}>Đã hiểu</option>
              <option value="review" ${selected.understanding === 'review' ? 'selected' : ''}>Cần ôn lại</option>
            </select>
            <button id="btnInqToQuestionBank" class="mini-btn inq-compact-btn" type="button" title="Chuyển thành câu hỏi ôn tập trong Vấn đáp">→ Vấn đáp</button>
            <button id="btnInqCopyLink" class="mini-btn inq-compact-btn" type="button" title="Sao chép liên kết thắc mắc">Link</button>
            <button id="btnInqDelete" class="mini-btn inq-compact-btn is-danger" type="button" title="Xóa thắc mắc">Xóa</button>
          </div>
        </div>

        <h3 id="inqQuestionText" class="inq-question-handwriting" title="Nhấn để hiện ngay toàn bộ câu hỏi">
          ${renderHandwritingHtml(selected.questionText, animateHw)}
        </h3>

        <!-- Compact Answer & Bridge Toolbar -->
        <div class="inq-bridge-box ${isAnswered ? 'is-compact' : ''}">
          ${isBusy ? `<div class="inq-bridge-head"><span class="inq-bridge-status">${escapeHtml(ui.geminiStatusText || 'Đang tổng hợp câu trả lời từ giáo trình...')}</span></div>` : (!isAnswered ? `
            <div class="inq-bridge-head">
              <span class="inq-bridge-status">
                ${global.MedAtlasGeminiProvider?.isConfigured()
                  ? 'Sẵn sàng trả lời từ giáo trình (Gemini)'
                  : (conn.connected ? 'Tra cứu qua NotebookLM của môn' : 'Chưa liên kết NotebookLM cho môn này')}
              </span>
            </div>
          ` : '')}
          <div class="inq-bridge-actions">
            <button id="btnAutoAnswerGemini" class="${isAnswered ? 'mini-btn' : 'smart-submit-btn'}" type="button" ${isBusy ? 'disabled' : ''}>
              ${isBusy ? 'Đang trả lời...' : (isAnswered ? 'Trả lời lại (Gemini)' : 'Trả lời bằng Gemini')}
            </button>
            <button id="btnCopyQ" class="mini-btn" type="button">Sao chép câu hỏi</button>
            ${safeConnUrl
              ? `<a id="btnOpenNblm" class="mini-btn" href="${escapeHtml(safeConnUrl)}" target="_blank" rel="noopener noreferrer">NotebookLM ↗</a>`
              : `<button id="btnConfigNblm" class="mini-btn" type="button">Liên kết NotebookLM</button>`}
            <button id="btnTogglePasteAns" class="mini-btn" type="button">${latestAns ? 'Cập nhật thủ công' : 'Dán câu trả lời'}</button>
          </div>

          <div id="pasteAnswerForm" ${latestAns ? 'hidden' : ''} style="margin-top:12px;">
            <textarea id="answerContentInput" rows="5" placeholder="Dán nguyên văn câu trả lời từ NotebookLM vào đây (hỗ trợ Markdown)..." style="width:100%;border:1px solid rgba(95,88,77,0.25);border-radius:8px;padding:9px 11px;font-family:inherit;font-size:0.88rem;background:#fffdf9;color:var(--ink);"></textarea>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;align-items:center;">
              <select id="citationLessonSelect" style="flex:1 1 180px;border:1px solid rgba(95,88,77,0.25);border-radius:8px;padding:6px 8px;font-size:0.8rem;background:#fffdf9;color:var(--ink);">
                <option value="">-- Gắn bài học nguồn (tùy chọn) --</option>
                ${lessonsOptions}
              </select>
              <input id="citationLabelInput" type="text" placeholder="Trích dẫn nguồn / trang / tài liệu..." style="flex:1 1 180px;border:1px solid rgba(95,88,77,0.25);border-radius:8px;padding:6px 9px;font-size:0.8rem;background:#fffdf9;color:var(--ink);" />
              <button id="btnSaveAnswer" class="smart-submit-btn" type="button">Lưu câu trả lời</button>
            </div>
          </div>
        </div>

        <!-- Rendered Answer & Version History -->
        ${latestAns ? `
          <div class="inq-answer-box">
            <div class="inq-answer-meta">
              <span><strong>Câu trả lời</strong> (Phiên bản v${latestAns.version} · ${formatDate(latestAns.createdAt)})</span>
              ${answers.length > 1 ? `<span style="font-size:0.72rem;">Có ${answers.length} phiên bản đã lưu</span>` : ''}
            </div>
            <div class="inq-answer-body prose">${global.MedAtlasApp.parseMarkdown(latestAns.content)}</div>
            ${(latestAns.citations && latestAns.citations.length) ? `
              <div class="inq-citations">
                <div style="font-size:0.74rem;font-weight:700;color:var(--ink-muted);margin-bottom:4px;">NGUỒN THAM KHẢO</div>
                ${latestAns.citations.map((c, ci) => `
                  <button class="inq-citation-chip" type="button" data-cit-idx="${ci}">
                    ↗ ${escapeHtml(c.label)}
                  </button>
                `).join('')}
              </div>
            ` : ''}
          </div>
        ` : ''}

        <!-- Personal Note -->
        <div class="inq-note-area">
          <div style="font-size:0.74rem;font-weight:700;color:var(--ink-muted);margin-bottom:5px;">GHI CHÚ CÁ NHÂN</div>
          <textarea id="inqPersonalNote" placeholder="Ghi thêm mẹo nhớ lâm sàng, điểm dễ nhầm...">${escapeHtml(selected.personalNote || '')}</textarea>
        </div>

        <!-- Follow-up Question -->
        <div style="margin-top:12px;display:flex;gap:8px;">
          <input id="inqFollowUpInput" type="text" placeholder="Đặt câu hỏi tiếp nối..." style="flex:1;border:1px solid rgba(95,88,77,0.24);border-radius:10px;padding:8px 11px;font-family:inherit;font-size:0.85rem;background:#fffdf9;color:var(--ink);" />
          <button id="btnInqFollowUp" class="mini-btn close" type="button">Hỏi tiếp ↵</button>
        </div>
      </div>
    `;

    // Skip handwriting on click
    $('inqQuestionText')?.addEventListener('click', () => {
      $('inqQuestionText').textContent = selected.questionText;
    });

    $('btnInqPin')?.addEventListener('click', () => {
      store.updateInquiry(selected.id, { isPinned: !selected.isPinned });
      renderInquiryNotebook(subject);
    });

    $('selInqUnderstanding')?.addEventListener('change', (e) => {
      store.updateInquiry(selected.id, { understanding: e.target.value });
      renderInquiryNotebook(subject);
    });

    $('btnInqCopyLink')?.addEventListener('click', async () => {
      const url = `${location.origin}${location.pathname}#/books/${subject.id}/questions/${selected.id}`;
      try { await navigator.clipboard.writeText(url); showToast('Đã sao chép liên kết thắc mắc.'); } catch (_) {}
    });

    $('btnInqToQuestionBank')?.addEventListener('click', () => {
      global.MedAtlasQuestionBankUI?.convertInquiryToQuestion(selected, subject);
    });
    $('btnInqDelete')?.addEventListener('click', () => {
      if (!confirm('Xóa thắc mắc này khỏi quyển sách?')) return;
      store.deleteInquiry(selected.id);
      ui.selectedInquiryId = null;
      renderAllRibbons();
      renderInquiryNotebook(subject);
    });

    $('btnAutoAnswerGemini')?.addEventListener('click', () => {
      runGeminiAutoAnswer(subject, selected);
    });

    $('btnCopyQ')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(selected.questionText);
        showToast('Đã sao chép câu hỏi vào clipboard!');
      } catch (_) {
        showToast('Không thể truy cập clipboard tự động.');
      }
    });

    $('btnConfigNblm')?.addEventListener('click', () => openSyncModal('notebooks'));
    $('btnTogglePasteAns')?.addEventListener('click', () => {
      const form = $('pasteAnswerForm');
      if (form) form.hidden = !form.hidden;
    });

    $('btnSaveAnswer')?.addEventListener('click', () => {
      const content = $('answerContentInput')?.value.trim();
      if (!content) {
        showToast('Vui lòng dán nội dung câu trả lời trước khi lưu.');
        return;
      }
      const citLessonId = $('citationLessonSelect')?.value || null;
      const citLabelRaw = $('citationLabelInput')?.value.trim();
      const citations = [];
      if (citLessonId || citLabelRaw) {
        const lObj = (subject.lessons || []).find(l => l.id === citLessonId);
        citations.push({
          label: citLabelRaw || lObj?.title || 'Nguồn NotebookLM',
          bookId: subject.id,
          lessonId: citLessonId,
          paragraphId: null,
        });
      }
      store.addAnswer(selected.id, { content, citations });
      store.updateInquiry(selected.id, { isRead: true });
      renderAllRibbons();
      renderInquiryNotebook(subject);
      showToast('Đã lưu câu trả lời & đồng bộ!');
    });

    // Source Jump on citation click
    rightPanel.querySelectorAll('[data-cit-idx]').forEach(btn => {
      btn.addEventListener('click', () => {
        const cit = latestAns?.citations?.[Number(btn.dataset.citIdx)];
        if (!cit) return;
        if (cit.lessonId) {
          const targetLesson = (subject.lessons || []).find(l => l.id === cit.lessonId);
          if (targetLesson) {
            switchBookTab('lessons');
            global.MedAtlasApp.loadLessonIntoSpread(subject, targetLesson, {
              paragraphId: cit.paragraphId,
              headingPath: cit.label,
              fromInquiryId: selected.id,
            });
            return;
          }
        }
        if (cit.url) window.open(cit.url, '_blank', 'noopener,noreferrer');
        else showToast(`Nguồn tham khảo: ${cit.label}`);
      });
    });

    // Save personal note on blur
    $('inqPersonalNote')?.addEventListener('blur', (e) => {
      if (e.target.value !== (selected.personalNote || '')) {
        store.updateInquiry(selected.id, { personalNote: e.target.value });
        showToast('Đã lưu ghi chú cá nhân.');
      }
    });

    // Follow-up question
    $('btnInqFollowUp')?.addEventListener('click', () => {
      const q = $('inqFollowUpInput')?.value.trim();
      if (!q) return;
      submitQuestionFlow(q, {
        primaryBookId: subject.id,
        bookIds: selected.bookIds || [subject.id],
        queryType: selected.queryType || 'TYPE_C',
      });
    });
  }

  // =========================================================================
  // 5. GLOBAL INQUIRIES LIBRARY DRAWER
  // =========================================================================
  function renderGlobalInquiriesDrawer() {
    const wrap = $('globalInquiriesList');
    const store = global.MedAtlasStore;
    if (!wrap || !store) return;

    const filterBook = $('globalInqBookFilter')?.value || 'all';
    const filterStatus = $('globalInqStatusFilter')?.value || 'all';
    const subjects = global.MedAtlasApp?.getAllSubjects() || [];

    // Populate book filter options once
    const bookSel = $('globalInqBookFilter');
    if (bookSel && bookSel.options.length <= 1) {
      subjects.forEach(s => {
        const opt = document.createElement('option');
        opt.value = s.id;
        opt.textContent = s.title;
        bookSel.appendChild(opt);
      });
    }

    let list = store.getInquiries();
    if (filterBook !== 'all') {
      list = list.filter(q => q.primaryBookId === filterBook || (q.bookIds || []).includes(filterBook));
    }
    if (filterStatus === 'pending') list = list.filter(q => q.status !== 'answered');
    else if (filterStatus === 'answered') list = list.filter(q => q.status === 'answered');
    else if (filterStatus === 'pinned') list = list.filter(q => q.isPinned);
    else if (filterStatus === 'review') list = list.filter(q => q.understanding === 'review');

    if (!list.length) {
      wrap.innerHTML = '<p style="color:rgba(244,239,230,0.68);font-size:0.88rem;">Chưa có thắc mắc nào trong bộ lọc này.</p>';
      return;
    }

    wrap.innerHTML = list.map(inq => {
      const subj = subjects.find(s => s.id === inq.primaryBookId);
      return `
        <div class="bm-item" data-open-inq="${inq.primaryBookId}::${inq.id}">
          <div style="font-weight:600;line-height:1.4;">${inq.isPinned ? '📌 ' : ''}${escapeHtml(inq.questionText)}</div>
          <div style="font-size:0.78rem;opacity:0.75;margin-top:4px;">
            ${escapeHtml(subj?.title || inq.primaryBookId)} · ${inq.status === 'answered' ? 'Đã trả lời' : 'Đang chờ'} · ${formatDate(inq.createdAt)}
          </div>
        </div>
      `;
    }).join('');

    wrap.querySelectorAll('[data-open-inq]').forEach(el => {
      el.addEventListener('click', () => {
        const [bid, qid] = el.dataset.openInq.split('::');
        $('globalInqBackdrop').hidden = true;
        $('globalInqDrawer').hidden = true;
        openBookInquiries(bid, qid);
      });
    });
  }

  // =========================================================================
  // 6. PRIVATE GITHUB GIST SYNC & NOTEBOOKLM SETTINGS MODAL
  // =========================================================================
  function openSyncModal(focusSection = 'sync') {
    const modal = $('smartSyncModal');
    const backdrop = $('smartSyncBackdrop');
    if (!modal || !backdrop) return;

    const store = global.MedAtlasStore;
    const cfg = store.getGistConfig();
    if ($('gistTokenInput')) $('gistTokenInput').value = cfg.token || '';
    if ($('gistIdInput')) $('gistIdInput').value = cfg.gistId || '';

    const gCfg = store.getGeminiConfig();
    if ($('geminiApiKeyInput')) $('geminiApiKeyInput').value = gCfg.apiKey || '';
    if ($('geminiModelSelect')) $('geminiModelSelect').value = gCfg.model || 'gemini-3.8-flash';
    if ($('geminiAutoAnswerCheck')) $('geminiAutoAnswerCheck').checked = gCfg.autoAnswer !== false;

    renderNotebookLinksList();
    backdrop.hidden = false;
    modal.hidden = false;

    if (focusSection === 'notebooks') {
      $('notebookLinksSection')?.scrollIntoView({ behavior: 'smooth' });
    } else if (focusSection === 'gemini') {
      $('geminiApiSection')?.scrollIntoView({ behavior: 'smooth' });
    }
  }

  function closeSyncModal() {
    if ($('smartSyncBackdrop')) $('smartSyncBackdrop').hidden = true;
    if ($('smartSyncModal')) $('smartSyncModal').hidden = true;
  }

  function renderNotebookLinksList() {
    const wrap = $('notebookLinksList');
    const store = global.MedAtlasStore;
    const subjects = global.MedAtlasApp?.getAllSubjects() || [];
    if (!wrap || !store) return;

    wrap.innerHTML = subjects.map(s => {
      const link = store.getNotebookLink(s);
      return `
        <div style="display:flex;gap:6px;align-items:center;margin-bottom:8px;">
          <span style="flex:0 0 135px;font-size:0.8rem;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(s.title)}">${escapeHtml(s.title)}</span>
          <input type="url" data-nb-book="${s.id}" value="${escapeHtml(link?.url || '')}" placeholder="https://gemini.google.com/notebook/..." style="flex:1;border:1px solid rgba(95,88,77,0.26);border-radius:8px;padding:6px 8px;font-size:0.78rem;background:#fffdf9;color:var(--ink);" />
        </div>
      `;
    }).join('');
  }

  function updateSyncIndicator(syncState) {
    const dot = $('syncStatusDot');
    const label = $('syncStatusLabel');
    const detail = $('syncModalStatusText');
    if (dot) dot.className = `sync-dot ${syncState.status}`;

    const textMap = {
      unconfigured: 'Đồng bộ',
      idle: 'Đồng bộ',
      syncing: 'Đang đồng bộ...',
      synced: 'Đã đồng bộ',
      offline: 'Ngoại tuyến',
      error: 'Lỗi đồng bộ',
    };
    if (label) label.textContent = textMap[syncState.status] || 'Đồng bộ';
    if (detail) {
      if (syncState.status === 'synced') {
        detail.textContent = `✓ Đã đồng bộ lần cuối lúc ${formatDate(syncState.lastSyncedAt)}`;
      } else if (syncState.error) {
        detail.textContent = `⚠ ${syncState.error}`;
      } else if (syncState.status === 'unconfigured') {
        detail.textContent = 'Chưa kết nối GitHub Gist — dữ liệu hiện đang lưu cục bộ trên máy này.';
      } else {
        detail.textContent = textMap[syncState.status] || '';
      }
    }
  }

  // =========================================================================
  // 7. DEEP LINKING (#/books/<bookId>/...)
  // =========================================================================
  function updateDeepLinkHash({ bookId, lessonId = null, paragraphId = null, inquiryId = null }) {
    if (!bookId) return;
    let nextHash = `#/books/${bookId}`;
    if (inquiryId) nextHash += `/questions/${inquiryId}`;
    else if (lessonId) {
      nextHash += `/lessons/${lessonId}`;
      if (paragraphId) nextHash += `@${paragraphId}`;
    }
    if (location.hash !== nextHash) {
      history.replaceState(null, '', nextHash);
    }
  }

  function handleDeepLinkFromHash() {
    const hash = location.hash || '';
    const mInq = hash.match(/^#\/books\/([^/]+)\/questions\/([^/]+)$/);
    if (mInq) {
      openBookInquiries(mInq[1], mInq[2]);
      return;
    }
    const mLes = hash.match(/^#\/books\/([^/]+)\/lessons\/([^@]+)(?:@(.+))?$/);
    if (mLes) {
      navigateSpatialTo({
        bookId: mLes[1],
        lessonId: mLes[2],
        paragraphId: mLes[3] || null,
      });
    }
  }

  // =========================================================================
  // 8. INIT & EVENT WIRING
  // =========================================================================
  function initSmartBookshelf() {
    const store = global.MedAtlasStore;
    const search = global.MedAtlasSearch;
    const app = global.MedAtlasApp;
    if (!store || !search || !app) return;

    search.setCatalog(app.getAllSubjects());
    // Idle background indexing so first search is near-instant without blocking shelf render
    setTimeout(() => search.ensureIndexed(), 900);

    // Search bar events
    const input = $('smartSearchInput');
    const modeBtn = $('smartModeBtn');
    const clearBtn = $('smartSearchClear');
    const submitBtn = $('smartSubmitBtn');

    if (input) {
      startPlaceholderRotation();
      input.addEventListener('focus', () => {
        if (!input.value.trim()) renderEmptyDropdown();
        else handleSearchInput();
      });
      input.addEventListener('input', () => {
        clearTimeout(ui.debounceTimer);
        ui.debounceTimer = setTimeout(handleSearchInput, 220);
      });
      input.addEventListener('keydown', (e) => {
        const dd = $('smartSearchDropdown');
        const items = dd ? Array.from(dd.querySelectorAll('[data-action-idx]')) : [];
        if (e.key === 'ArrowDown' && items.length) {
          e.preventDefault();
          ui.activeDropdownIdx = (ui.activeDropdownIdx + 1) % items.length;
          items.forEach((it, i) => it.classList.toggle('is-active', i === ui.activeDropdownIdx));
          items[ui.activeDropdownIdx]?.scrollIntoView({ block: 'nearest' });
        } else if (e.key === 'ArrowUp' && items.length) {
          e.preventDefault();
          ui.activeDropdownIdx = (ui.activeDropdownIdx - 1 + items.length) % items.length;
          items.forEach((it, i) => it.classList.toggle('is-active', i === ui.activeDropdownIdx));
          items[ui.activeDropdownIdx]?.scrollIntoView({ block: 'nearest' });
        } else if (e.key === 'Enter') {
          e.preventDefault();
          executeSmartSubmit();
        } else if (e.key === 'Escape') {
          closeDropdown();
          input.blur();
        }
      });
    }

    if (modeBtn) {
      modeBtn.addEventListener('click', () => {
        const nextIdx = (MODE_CYCLE.indexOf(ui.mode) + 1) % MODE_CYCLE.length;
        ui.mode = MODE_CYCLE[nextIdx];
        modeBtn.dataset.mode = ui.mode;
        modeBtn.textContent = MODE_LABELS[ui.mode];
        if (input && input.value.trim()) handleSearchInput();
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        if (!input) return;
        input.value = '';
        clearBtn.hidden = true;
        renderEmptyDropdown();
        input.focus();
      });
    }

    if (submitBtn) {
      submitBtn.addEventListener('click', executeSmartSubmit);
    }

    // Close dropdown on outside click
    document.addEventListener('click', (e) => {
      const wrap = $('smartSearchWrap');
      if (wrap && !wrap.contains(e.target)) closeDropdown();
    });

    // Ctrl+K / Cmd+K shortcut
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (!$('openBookStage').hidden) app.closeBook();
        app.setOverviewMode(false);
        input?.focus();
        input?.select();
      }
    });

    // Book Mode Tabs
    $('tabBtnLessons')?.addEventListener('click', () => switchBookTab('lessons'));
    $('tabBtnQuestions')?.addEventListener('click', () => switchBookTab('questions'));
    $('tabBtnInquiries')?.addEventListener('click', () => switchBookTab('inquiries'));

    // Inquiry Left Panel controls
    $('btnNewInquiry')?.addEventListener('click', () => {
      const curSubj = app.getState().currentSubject;
      if (!curSubj) return;
      ui.isComposingInquiry = true;
      renderInquiryNotebook(curSubj);
      $('newInquiryInput')?.focus();
    });

    $('inqSearchInput')?.addEventListener('input', (e) => {
      ui.inquirySearch = e.target.value;
      const curSubj = app.getState().currentSubject;
      if (curSubj) renderInquiryNotebook(curSubj);
    });

    document.querySelectorAll('[data-inq-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        ui.inquiryFilter = btn.dataset.inqFilter;
        document.querySelectorAll('[data-inq-filter]').forEach(b => b.classList.toggle('is-active', b === btn));
        const curSubj = app.getState().currentSubject;
        if (curSubj) renderInquiryNotebook(curSubj);
      });
    });

    // Return to Inquiry button from Source Jump
    $('btnReturnToInquiry')?.addEventListener('click', () => {
      if (ui.returnToInquiryId) {
        switchBookTab('inquiries', ui.returnToInquiryId);
      }
    });

    // Global Inquiries Drawer
    $('btnGlobalInquiries')?.addEventListener('click', () => {
      renderGlobalInquiriesDrawer();
      $('globalInqBackdrop').hidden = false;
      $('globalInqDrawer').hidden = false;
    });
    $('closeGlobalInqDrawer')?.addEventListener('click', () => {
      $('globalInqBackdrop').hidden = true;
      $('globalInqDrawer').hidden = true;
    });
    $('globalInqBackdrop')?.addEventListener('click', () => {
      $('globalInqBackdrop').hidden = true;
      $('globalInqDrawer').hidden = true;
    });
    $('globalInqBookFilter')?.addEventListener('change', renderGlobalInquiriesDrawer);
    $('globalInqStatusFilter')?.addEventListener('change', renderGlobalInquiriesDrawer);

    // Sync & NotebookLM Modal
    $('btnSyncSettings')?.addEventListener('click', () => openSyncModal('sync'));
    $('closeSyncModal')?.addEventListener('click', closeSyncModal);
    $('smartSyncBackdrop')?.addEventListener('click', closeSyncModal);

    $('btnConnectGist')?.addEventListener('click', async () => {
      const token = $('gistTokenInput')?.value.trim();
      const gistId = $('gistIdInput')?.value.trim();
      try {
        const res = await store.connectGist(token, gistId);
        if ($('gistIdInput')) $('gistIdInput').value = res.gistId;
        showToast(`Đã kết nối Secret Gist (@${res.username}) & đồng bộ thành công!`);
      } catch (err) {
        showToast(err.message, 3600);
      }
    });

    $('btnSyncNow')?.addEventListener('click', async () => {
      const ok = await store.syncNow();
      showToast(ok ? 'Đã đồng bộ dữ liệu mới nhất!' : 'Chưa thể đồng bộ — kiểm tra kết nối hoặc token.');
    });

    $('btnDisconnectGist')?.addEventListener('click', () => {
      store.disconnectGist();
      if ($('gistTokenInput')) $('gistTokenInput').value = '';
      if ($('gistIdInput')) $('gistIdInput').value = '';
      showToast('Đã ngắt kết nối GitHub Gist (dữ liệu cục bộ vẫn được giữ).');
    });

    $('btnSaveGeminiConfig')?.addEventListener('click', () => {
      const apiKey = $('geminiApiKeyInput')?.value.trim() || '';
      const model = $('geminiModelSelect')?.value || 'gemini-3.8-flash';
      const autoAnswer = Boolean($('geminiAutoAnswerCheck')?.checked);
      store.saveGeminiConfig({ apiKey, model, autoAnswer });
      showToast(apiKey ? `Đã lưu Gemini API (${model}) — chỉ lưu cục bộ trên máy này!` : 'Đã lưu cấu hình (chưa có API Key).');
      const curSubj = app.getState().currentSubject;
      if (curSubj && ui.activeBookTab === 'inquiries') renderInquiryNotebook(curSubj);
    });

    $('btnClearGeminiConfig')?.addEventListener('click', () => {
      store.clearGeminiConfig();
      if ($('geminiApiKeyInput')) $('geminiApiKeyInput').value = '';
      showToast('Đã xóa Gemini API Key khỏi máy này.');
      const curSubj = app.getState().currentSubject;
      if (curSubj && ui.activeBookTab === 'inquiries') renderInquiryNotebook(curSubj);
    });

    $('btnSaveNotebookLinks')?.addEventListener('click', () => {
      document.querySelectorAll('[data-nb-book]').forEach(inp => {
        store.setNotebookLink(inp.dataset.nbBook, { url: inp.value.trim() });
      });
      showToast('Đã lưu danh sách liên kết NotebookLM!');
      const curSubj = app.getState().currentSubject;
      if (curSubj && ui.activeBookTab === 'inquiries') renderInquiryNotebook(curSubj);
    });

    $('btnExportJson')?.addEventListener('click', () => {
      const blob = new Blob([store.exportJson()], { type: 'application/json;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `med-atlas-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    });

    $('importJsonInput')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          store.importJson(String(reader.result || ''));
          renderAllRibbons();
          showToast('Đã nhập & gộp dữ liệu sao lưu thành công!');
        } catch (err) {
          showToast(err.message, 3400);
        }
        e.target.value = '';
      };
      reader.readAsText(file);
    });

    // Subscriptions
    store.subscribe(() => {
      renderAllRibbons();
    });
    store.subscribeSync(updateSyncIndicator);

    renderAllRibbons();
    window.addEventListener('hashchange', handleDeepLinkFromHash);
    if (location.hash.startsWith('#/books/')) {
      setTimeout(handleDeepLinkFromHash, 180);
    }
  }

  global.MedAtlasSmart = {
    init: initSmartBookshelf,
    renderAllRibbons,
    switchBookTab,
    focusPassageInSpread,
    updateDeepLinkHash,
    openBookInquiries,
    updateBookModeTabBadge,
  };
})(window);
