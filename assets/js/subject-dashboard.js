/* ==========================================================================
   Med Atlas Hub — Notion-Style Subject Dashboard Controller (Layer 1)
   - Full-width single-column Notion workspace when viewing a subject
   - Sidebar controls (Soạn bài mới, NotebookLM, Công cụ, mode tabs)
     elevated to the top Notion header & database view bar
   - Gallery View of square/rounded lesson cards with optional custom
     background cover images (upload with canvas compression or URL)
   - Clicking an available card opens Layer 2 (Lesson Reader)
   - Clicking a locked card opens Composer pre-filled with lesson title
   ========================================================================== */
(function (global) {
  'use strict';

  const COVERS_STORAGE_KEY = 'med-atlas-lesson-covers-v1';

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function norm(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .trim();
  }

  function loadCoversMap() {
    try {
      const raw = localStorage.getItem(COVERS_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function saveCoversMap(map) {
    try {
      localStorage.setItem(COVERS_STORAGE_KEY, JSON.stringify(map));
      return true;
    } catch (err) {
      console.warn('[SubjectDashboard] Cover storage quota exceeded:', err);
      global.MedAtlasSmartUI?.showToast?.('Bộ nhớ trình duyệt gần đầy, hãy dùng ảnh nhỏ hơn hoặc dán link ảnh.');
      return false;
    }
  }

  function compressImageFile(file, maxWidth = 720, quality = 0.78) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Không đọc được tệp ảnh.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Tệp không phải ảnh hợp lệ.'));
        img.onload = () => {
          const scale = img.width > maxWidth ? maxWidth / img.width : 1;
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          try {
            const dataUrl = canvas.toDataURL('image/jpeg', quality);
            resolve(dataUrl);
          } catch (e) {
            reject(e);
          }
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  const LOCK_ICON = '<svg class="dash-lock-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
  const GRID_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.2"/><rect x="14" y="3" width="7" height="7" rx="1.2"/><rect x="3" y="14" width="7" height="7" rx="1.2"/><rect x="14" y="14" width="7" height="7" rx="1.2"/></svg>';
  const QA_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 0 1 4.8.8c0 1.7-2.3 2.1-2.3 3.4"/><circle cx="12" cy="17.2" r="0.6" fill="currentColor"/></svg>';
  const INQ_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';

  const SubjectDashboard = {
    activeSubject: null,
    activeNum: '01',
    filter: 'all', // 'all' | 'ready' | 'locked'
    query: '',
    isActive: false,
    _coverModalTarget: null, // { key, label }

    _el(id) {
      return document.getElementById(id);
    },

    getCover(key, fallbackUrl = null) {
      const map = loadCoversMap();
      return map[key] || fallbackUrl || '';
    },

    setCover(key, urlOrData) {
      const map = loadCoversMap();
      if (urlOrData) {
        map[key] = urlOrData;
      } else {
        delete map[key];
      }
      saveCoversMap(map);
    },

    isLessonAvailable(subject, lesson) {
      if (!lesson) return false;
      const localRec = global.MedAtlasLessonRegistry?.getLesson?.(subject?.id, lesson.id);
      if (localRec && typeof localRec.markdown === 'string') return true;
      if (lesson.isLocalLesson || lesson.isLocalOverride) return true;
      if (lesson.locked === true) return false;
      return Boolean(lesson.file && !String(lesson.file).startsWith('local://'));
    },

    open(subject, { num = null } = {}) {
      if (!subject) return;
      this.activeSubject = subject;
      if (num) this.activeNum = num;
      this.filter = 'all';
      this.query = '';
      this.isActive = true;

      const spread = this._el('openBookSpread');
      const rightPage = document.querySelector('.book-page-right');
      const rightBar = rightPage?.querySelector('.page-right-bar');
      const footer = rightPage?.querySelector('.page-right-footer');
      const editor = this._el('spreadEditor');
      const content = this._el('spreadContent');
      let dash = this._el('subjectDashboardView');

      if (!dash && rightPage) {
        dash = document.createElement('section');
        dash.id = 'subjectDashboardView';
        dash.className = 'subject-dash';
        dash.setAttribute('aria-label', 'Tổng quan bài học của môn');
        rightPage.insertBefore(dash, content || null);
      }

      if (spread) spread.classList.add('is-notion-dashboard');
      if (rightPage) rightPage.classList.add('is-dashboard-mode');
      if (rightBar) rightBar.hidden = true;
      if (footer) footer.hidden = true;
      if (editor) editor.hidden = true;
      if (content) content.hidden = true;
      if (dash) dash.hidden = false;

      global.MedAtlasSourceUI?.setBookOverviewMode?.({ skipDashboard: true });
      this.render(this.activeNum);
    },

    exitReaderMode() {
      this.isActive = false;
      const spread = this._el('openBookSpread');
      const rightPage = document.querySelector('.book-page-right');
      const rightBar = rightPage?.querySelector('.page-right-bar');
      const footer = rightPage?.querySelector('.page-right-footer');
      const content = this._el('spreadContent');
      const dash = this._el('subjectDashboardView');

      if (spread) spread.classList.remove('is-notion-dashboard');
      if (rightPage) rightPage.classList.remove('is-dashboard-mode');
      if (rightBar) rightBar.hidden = false;
      if (footer) footer.hidden = false;
      if (content) content.hidden = false;
      if (dash) dash.hidden = true;
    },

    _ensureCoverModal() {
      let backdrop = this._el('notionCoverModalBackdrop');
      if (backdrop) return backdrop;

      backdrop = document.createElement('div');
      backdrop.id = 'notionCoverModalBackdrop';
      backdrop.className = 'notion-cover-modal-backdrop';
      backdrop.hidden = true;
      backdrop.innerHTML = `
        <div class="notion-cover-modal" role="dialog" aria-modal="true" aria-labelledby="notionCoverModalTitle">
          <div class="notion-cover-modal-head">
            <h3 id="notionCoverModalTitle">Đổi ảnh nền</h3>
            <button type="button" id="notionCoverCloseBtn" class="mini-btn">✕</button>
          </div>
          <p id="notionCoverModalSub" class="notion-cover-modal-sub"></p>
          <div id="notionCoverPreview" class="notion-cover-preview">Chưa có ảnh nền tùy chỉnh</div>
          <div class="notion-cover-upload-row">
            <label class="btn-dash-add" style="cursor:pointer;">
              <span>Tải ảnh từ máy</span>
              <input id="notionCoverFileInput" type="file" accept="image/*" hidden />
            </label>
            <button type="button" id="notionCoverRemoveBtn" class="notion-action-btn" hidden>Xóa ảnh nền</button>
          </div>
          <div class="notion-cover-url-row">
            <input id="notionCoverUrlInput" type="url" placeholder="Hoặc dán link ảnh (https://...)" />
            <button type="button" id="notionCoverApplyUrlBtn" class="notion-action-btn">Áp dụng</button>
          </div>
        </div>
      `;
      document.body.appendChild(backdrop);

      const close = () => {
        backdrop.hidden = true;
        this._coverModalTarget = null;
      };

      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) close();
      });
      backdrop.querySelector('#notionCoverCloseBtn')?.addEventListener('click', close);

      backdrop.querySelector('#notionCoverFileInput')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file || !this._coverModalTarget) return;
        try {
          const maxW = this._coverModalTarget.isSubjectBanner ? 1200 : 720;
          const dataUrl = await compressImageFile(file, maxW, 0.78);
          this.setCover(this._coverModalTarget.key, dataUrl);
          this.render(this.activeNum);
          close();
        } catch (err) {
          global.MedAtlasSmartUI?.showToast?.(err.message || 'Không thể xử lý ảnh.');
        }
      });

      backdrop.querySelector('#notionCoverApplyUrlBtn')?.addEventListener('click', () => {
        if (!this._coverModalTarget) return;
        const url = backdrop.querySelector('#notionCoverUrlInput')?.value.trim();
        if (!url) return;
        this.setCover(this._coverModalTarget.key, url);
        this.render(this.activeNum);
        close();
      });

      backdrop.querySelector('#notionCoverRemoveBtn')?.addEventListener('click', () => {
        if (!this._coverModalTarget) return;
        this.setCover(this._coverModalTarget.key, '');
        this.render(this.activeNum);
        close();
      });

      return backdrop;
    },

    openCoverModal({ key, label, fallbackUrl = '', isSubjectBanner = false }) {
      const backdrop = this._ensureCoverModal();
      this._coverModalTarget = { key, label, isSubjectBanner };
      const current = this.getCover(key, fallbackUrl);
      const titleEl = backdrop.querySelector('#notionCoverModalTitle');
      const subEl = backdrop.querySelector('#notionCoverModalSub');
      const previewEl = backdrop.querySelector('#notionCoverPreview');
      const removeBtn = backdrop.querySelector('#notionCoverRemoveBtn');
      const urlInp = backdrop.querySelector('#notionCoverUrlInput');

      if (titleEl) titleEl.textContent = isSubjectBanner ? 'Ảnh bìa đầu trang môn học' : 'Ảnh nền thẻ bài soạn';
      if (subEl) subEl.textContent = label || '';
      if (previewEl) {
        if (current) {
          previewEl.style.backgroundImage = `url("${current.replace(/"/g, '\\"')}")`;
          previewEl.textContent = '';
        } else {
          previewEl.style.backgroundImage = '';
          previewEl.textContent = 'Đang dùng nền giấy mặc định';
        }
      }
      if (removeBtn) removeBtn.hidden = !current;
      if (urlInp) urlInp.value = current && !current.startsWith('data:') ? current : '';

      backdrop.hidden = false;
    },

    render(num = this.activeNum) {
      const dash = this._el('subjectDashboardView');
      const subject = this.activeSubject;
      if (!dash || !subject) return;
      this.activeNum = num || this.activeNum;

      const appState = global.MedAtlasApp?.getState?.();
      const completed = appState?.completed || [];
      const lessons = subject.lessons || [];

      const items = lessons.map((l, idx) => {
        const available = this.isLessonAvailable(subject, l);
        const done = completed.includes(`${subject.id}:${l.id}`);
        return { lesson: l, idx, available, done };
      });

      const readyCount = items.filter((x) => x.available).length;
      const lockedCount = items.length - readyCount;
      const doneCount = items.filter((x) => x.done).length;

      const q = norm(this.query);
      const filtered = items.filter((x) => {
        if (this.filter === 'ready' && !x.available) return false;
        if (this.filter === 'locked' && x.available) return false;
        if (q) {
          const hay = norm(`${x.lesson.title} ${x.lesson.lecturer || ''}`);
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      const subjectBannerKey = `subject::${subject.id}`;
      const subjectBannerUrl = this.getCover(subjectBannerKey, subject.coverImage || '');
      const subjectBannerStyle = subjectBannerUrl
        ? `style="background-image:url('${esc(subjectBannerUrl)}')"`
        : '';

      const nbUrl = global.MedAtlasStore?.getNotebookUrl?.(subject.id, subject.notebookUrl) || subject.notebookUrl || '';
      const qbBadge = this._el('tabQuestionsBadge')?.textContent?.trim() || '·';
      const inqBadge = this._el('tabInquiriesBadge')?.textContent?.trim() || '0';

      dash.innerHTML = `
        <div class="notion-cover${subjectBannerUrl ? ' has-custom-img' : ''}" ${subjectBannerStyle}>
          <div class="notion-cover-controls">
            <button type="button" id="dashSubjectCoverBtn" class="notion-cover-btn" title="Đổi ảnh bìa đầu trang môn học">
              🖼️ Đổi ảnh bìa
            </button>
            <button type="button" id="dashCloseBookBtn" class="notion-cover-btn notion-cover-btn--close" aria-label="Đóng sách">
              Đóng ✕
            </button>
          </div>
        </div>

        <div class="notion-body">
          <header class="notion-page-header">
            <div class="notion-header-top">
              <div class="notion-header-main">
                <div class="notion-kicker-row">
                  <span class="subject-dash-kicker">${esc(this.activeNum)} · ${esc(subject.category || 'Y5 · HK2')}</span>
                  <span class="notion-stat-chip">Đã có ${readyCount}/${items.length}</span>
                  ${doneCount > 0 ? `<span class="notion-stat-chip">Hoàn thành ${doneCount}</span>` : ''}
                  ${lockedCount > 0 ? `<span class="notion-stat-chip notion-stat-chip--muted">Đang khóa ${lockedCount}</span>` : ''}
                </div>
                <h2 class="subject-dash-title">${esc(subject.title)}</h2>
                <p class="notion-quote-desc">${esc(subject.description || 'Chọn thẻ bài đã mở khóa để vào trình đọc, hoặc bấm Soạn bài mới để khởi tạo yêu cầu.')}</p>
              </div>

              <div class="notion-header-actions">
                <button type="button" id="dashAddLessonBtn" class="btn-dash-add" title="Khởi tạo yêu cầu soạn bài mới với Gemini">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <line x1="12" y1="5" x2="12" y2="19"/>
                    <line x1="5" y1="12" x2="19" y2="12"/>
                  </svg>
                  <span>Soạn bài mới</span>
                </button>
                ${nbUrl ? `<a class="notion-action-btn notion-action-btn--nb" href="${esc(nbUrl)}" target="_blank" rel="noopener noreferrer">NotebookLM ↗</a>` : ''}
                <div class="notion-tools-wrap">
                  <button type="button" id="dashToolsBtn" class="notion-action-btn" aria-haspopup="menu" aria-expanded="false">
                    ⚙ Công cụ ▾
                  </button>
                  <div id="dashToolsMenu" class="notion-tools-menu" role="menu" hidden>
                    <button type="button" class="notion-tools-item" data-dash-tool="import" role="menuitem">↑ Nhập bài soạn</button>
                    <button type="button" class="notion-tools-item" data-dash-tool="ocr" role="menuitem">⊞ Xử lý tài liệu scan</button>
                    <div class="notion-tools-sep" role="separator"></div>
                    <button type="button" class="notion-tools-item" data-dash-tool="requests" role="menuitem">☰ Yêu cầu soạn bài</button>
                    <button type="button" class="notion-tools-item" data-dash-tool="import-history" role="menuitem">◷ Lịch sử nhập bài</button>
                    <button type="button" class="notion-tools-item" data-dash-tool="prompts" role="menuitem">✎ Cấu hình soạn bài</button>
                  </div>
                </div>
              </div>
            </div>
          </header>

          <div class="notion-view-bar">
            <div class="notion-view-tabs" role="tablist" aria-label="Chế độ xem trong môn">
              <button type="button" class="notion-view-tab is-active" data-dash-tab="lessons" role="tab" aria-selected="true">
                ${GRID_ICON}
                <span>Bài soạn</span>
                <span class="notion-tab-count">${items.length}</span>
              </button>
              <button type="button" class="notion-view-tab" data-dash-tab="questions" role="tab" aria-selected="false">
                ${QA_ICON}
                <span>Vấn đáp</span>
                <span class="notion-tab-count">${esc(qbBadge)}</span>
              </button>
              <button type="button" class="notion-view-tab" data-dash-tab="inquiries" role="tab" aria-selected="false">
                ${INQ_ICON}
                <span>Thắc mắc</span>
                <span class="notion-tab-count">${esc(inqBadge)}</span>
              </button>
            </div>

            <div class="notion-view-controls">
              <div class="dash-filter-pills" role="group" aria-label="Lọc danh sách bài">
                <button type="button" class="dash-filter-btn${this.filter === 'all' ? ' is-active' : ''}" data-dash-filter="all">Tất cả (${items.length})</button>
                <button type="button" class="dash-filter-btn${this.filter === 'ready' ? ' is-active' : ''}" data-dash-filter="ready">Đã mở (${readyCount})</button>
                <button type="button" class="dash-filter-btn${this.filter === 'locked' ? ' is-active' : ''}" data-dash-filter="locked">Đang khóa (${lockedCount})</button>
              </div>
              <input type="search" id="dashLessonSearch" class="dash-search-input" value="${esc(this.query)}" placeholder="Tìm bài hoặc giảng viên..." aria-label="Lọc tên bài trong dashboard" />
            </div>
          </div>

          <div class="notion-gallery-grid" role="list">
            ${filtered.length ? filtered.map(({ lesson, idx, available, done }) => {
              const idxStr = String(idx + 1).padStart(2, '0');
              const coverKey = `lesson::${subject.id}::${lesson.id}`;
              const coverUrl = this.getCover(coverKey, lesson.coverImage || '');
              const toneClass = `tone-${idx % 6}`;
              const coverStyle = coverUrl ? `style="background-image:url('${esc(coverUrl)}')"` : '';
              const badge = !available
                ? `<span class="dash-badge dash-badge--locked">${LOCK_ICON} Đang khóa</span>`
                : (done
                  ? '<span class="dash-badge dash-badge--done">Hoàn thành ✓</span>'
                  : '<span class="dash-badge dash-badge--ready">Mở bài →</span>');
              const lecturerHtml = lesson.lecturer
                ? `<div class="notion-card-lecturer">${esc(lesson.lecturer)}</div>`
                : '';

              return `
                <article
                  role="listitem"
                  tabindex="0"
                  class="notion-card${available ? '' : ' is-locked'}"
                  data-dash-lid="${esc(lesson.id)}"
                  aria-disabled="${available ? 'false' : 'true'}"
                  title="${available ? 'Mở bài học' : 'Chưa có bài soạn — bấm để khởi tạo yêu cầu soạn bài này'}"
                >
                  <div class="notion-card-cover ${toneClass}${coverUrl ? ' has-custom-img' : ''}" ${coverStyle}>
                    <span class="notion-card-idx">${idxStr}</span>
                    ${coverUrl ? '' : `<span class="notion-card-watermark" aria-hidden="true">${idxStr}</span>`}
                    <button
                      type="button"
                      class="notion-card-cover-btn"
                      data-cover-lid="${esc(lesson.id)}"
                      title="Chọn hoặc đổi ảnh nền cho bài này"
                    >🖼️ Ảnh nền</button>
                  </div>
                  <div class="notion-card-body">
                    <h3 class="notion-card-title">${esc(lesson.title)}</h3>
                    ${lecturerHtml}
                    <div class="notion-card-foot">${badge}</div>
                  </div>
                </article>
              `;
            }).join('') : `<div class="dash-empty">${items.length ? 'Không có bài nào khớp bộ lọc hiện tại.' : 'Môn này chưa có danh sách bài trong đề cương. Bấm <strong>+ Soạn bài mới</strong> để tạo bài mới.'}</div>`}
          </div>
        </div>
      `;

      // Wire top cover & close buttons
      dash.querySelector('#dashSubjectCoverBtn')?.addEventListener('click', () => {
        this.openCoverModal({
          key: subjectBannerKey,
          label: subject.title,
          fallbackUrl: subject.coverImage || '',
          isSubjectBanner: true,
        });
      });

      dash.querySelector('#dashCloseBookBtn')?.addEventListener('click', () => {
        global.MedAtlasApp?.closeBook?.();
      });

      // Wire primary composer CTA
      dash.querySelector('#dashAddLessonBtn')?.addEventListener('click', (e) => {
        global.MedAtlasComposerUI?.open?.({ tab: 'new', triggerEl: e.currentTarget });
      });

      // Wire Tools dropdown
      const toolsBtn = dash.querySelector('#dashToolsBtn');
      const toolsMenu = dash.querySelector('#dashToolsMenu');
      const closeTools = () => {
        if (toolsMenu) toolsMenu.hidden = true;
        toolsBtn?.setAttribute('aria-expanded', 'false');
      };
      toolsBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        const willOpen = toolsMenu?.hidden;
        if (toolsMenu) toolsMenu.hidden = !willOpen;
        toolsBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      });
      dash.addEventListener('click', (e) => {
        if (toolsMenu && !toolsMenu.hidden && !e.target.closest('.notion-tools-wrap')) {
          closeTools();
        }
      });
      dash.querySelectorAll('[data-dash-tool]').forEach((item) => {
        item.addEventListener('click', () => {
          const act = item.dataset.dashTool;
          closeTools();
          if (act === 'import') {
            this._el('spreadImportBtn')?.click();
          } else if (act === 'ocr') {
            this._el('spreadOcrBtn')?.click();
          } else if (act === 'requests') {
            global.MedAtlasComposerUI?.open?.({ tab: 'requests', triggerEl: toolsBtn });
          } else if (act === 'import-history') {
            global.MedAtlasImportUI?.openHistoryModal?.();
          } else if (act === 'prompts') {
            global.MedAtlasComposerUI?.open?.({ tab: 'prompts', triggerEl: toolsBtn });
          }
        });
      });

      // Wire Notion view tabs (Bài soạn / Vấn đáp / Thắc mắc)
      dash.querySelectorAll('[data-dash-tab]').forEach((tabBtn) => {
        tabBtn.addEventListener('click', () => {
          const target = tabBtn.dataset.dashTab;
          if (target === 'lessons') return;
          this.exitReaderMode();
          global.MedAtlasSmartUI?.switchBookTab?.(target);
        });
      });

      // Wire status filters
      dash.querySelectorAll('[data-dash-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.filter = btn.dataset.dashFilter;
          this.render(this.activeNum);
        });
      });

      // Wire search input
      const searchInp = dash.querySelector('#dashLessonSearch');
      searchInp?.addEventListener('input', () => {
        this.query = searchInp.value;
        this.render(this.activeNum);
        const nextInp = dash.querySelector('#dashLessonSearch');
        if (nextInp) {
          nextInp.focus();
          const len = nextInp.value.length;
          nextInp.setSelectionRange(len, len);
        }
      });

      // Wire per-card cover image button
      dash.querySelectorAll('[data-cover-lid]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const lid = btn.dataset.coverLid;
          const entry = items.find((x) => x.lesson.id === lid);
          if (!entry) return;
          this.openCoverModal({
            key: `lesson::${subject.id}::${entry.lesson.id}`,
            label: entry.lesson.title,
            fallbackUrl: entry.lesson.coverImage || '',
            isSubjectBanner: false,
          });
        });
      });

      // Wire card click & Enter/Space activation
      const activateCard = (card) => {
        const lid = card.dataset.dashLid;
        const entry = items.find((x) => x.lesson.id === lid);
        if (!entry) return;
        if (!entry.available) {
          global.MedAtlasComposerUI?.open?.({
            tab: 'new',
            triggerEl: card,
            prefillTitle: entry.lesson.title,
          });
          return;
        }
        this.exitReaderMode();
        global.MedAtlasApp?.loadLessonIntoSpread?.(subject, entry.lesson);
      };

      dash.querySelectorAll('.notion-card[data-dash-lid]').forEach((card) => {
        card.addEventListener('click', () => activateCard(card));
        card.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            activateCard(card);
          }
        });
      });
    },
  };

  global.MedAtlasSubjectDashboard = SubjectDashboard;
})(typeof window !== 'undefined' ? window : globalThis);
