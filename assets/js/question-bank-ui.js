/* ==========================================================================
   Med Atlas Hub — A03-F Question Bank UI Controller (Tab "Vấn đáp")
   - Integrates cleanly into open-book spread: [Bài soạn] [Vấn đáp] [Thắc mắc]
   - Active Recall (answer hidden by default), safe search highlight,
     interactive citation popovers inside answers, jump-to-lesson + return
     preserving filters/search/scroll, personal clinical questions & inquiry link.
   ========================================================================== */
(function (global) {
  'use strict';

  const $ = (id) => document.getElementById(id);

  const state = {
    subject: null,
    allQuestions: [],
    filteredQuestions: [],
    selectedUid: null,
    isAnswerVisible: false,
    isComposingPersonal: false,
    editingPersonalUid: null,
    searchQuery: '',
    includeAnswers: false,
    lessonFilter: 'all',
    originFilter: 'all',
    statusFilter: 'all',
    pinnedOnly: false,
    listScrollTop: 0,
    lastSearchMs: 0,
    returnToUid: null,
    loading: false,
  };

  function getQB() {
    return global.MedAtlasQuestionBank;
  }

  function esc(str) {
    return getQB().escapeHtml(str);
  }

  function formatDate(iso) {
    if (!iso) return 'Chưa ôn';
    try {
      const d = new Date(iso);
      return d.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
    } catch (_) {
      return iso;
    }
  }

  function updateBadge(subjectId, count) {
    const badge = $('tabQuestionsBadge');
    if (badge) badge.textContent = String(count);
  }

  async function openForSubject(subject, targetUid = null) {
    const qb = getQB();
    if (!qb || !subject) return;

    const changedSubject = !state.subject || state.subject.id !== subject.id;
    state.subject = subject;
    if (changedSubject) {
      state.searchQuery = '';
      state.lessonFilter = 'all';
      state.originFilter = 'all';
      state.statusFilter = 'all';
      state.pinnedOnly = false;
      state.includeAnswers = false;
      state.selectedUid = null;
      state.isAnswerVisible = false;
      state.isComposingPersonal = false;
      state.editingPersonalUid = null;
      state.listScrollTop = 0;
    }

    state.loading = true;
    renderAll();

    const idxRes = await qb.ensureSubjectIndexed(subject);
    state.allQuestions = idxRes.questions || [];
    state.loading = false;
    updateBadge(subject.id, state.allQuestions.length);

    populateLessonFilterOptions(subject);
    applyFiltersAndSearch();

    if (targetUid && state.allQuestions.some((q) => q.question_uid === targetUid)) {
      state.selectedUid = targetUid;
      state.isAnswerVisible = false;
      state.isComposingPersonal = false;
    } else if (!state.selectedUid || !state.filteredQuestions.some((q) => q.question_uid === state.selectedUid)) {
      state.selectedUid = state.filteredQuestions[0]?.question_uid || null;
      state.isAnswerVisible = false;
    }

    syncControlInputs();
    renderAll();

    const listEl = $('qbQuestionList');
    if (listEl && state.listScrollTop > 0) {
      listEl.scrollTop = state.listScrollTop;
    }
  }

  async function refreshBadgeForSubject(subject) {
    const qb = getQB();
    if (!qb || !subject) return;
    const cached = qb.getCachedSubjectIndex(subject.id);
    if (cached) {
      updateBadge(subject.id, cached.questions.length);
      return;
    }
    const personalCount = qb.storage.getPersonalQuestions(subject.id).length;
    updateBadge(subject.id, personalCount > 0 ? `${personalCount}+` : '·');
  }

  function populateLessonFilterOptions(subject) {
    const sel = $('qbLessonFilter');
    if (!sel) return;
    const curVal = state.lessonFilter || 'all';
    const opts = ['<option value="all">Tất cả bài học</option>'];
    for (const l of subject.lessons || []) {
      opts.push(`<option value="${esc(l.id)}">${esc(l.title)}</option>`);
    }
    opts.push('<option value="personal">Câu hỏi cá nhân</option>');
    sel.innerHTML = opts.join('');
    sel.value = Array.from(sel.options).some((o) => o.value === curVal) ? curVal : 'all';
    state.lessonFilter = sel.value;
  }

  function syncControlInputs() {
    const sInp = $('qbSearchInput');
    if (sInp && sInp.value !== state.searchQuery) sInp.value = state.searchQuery;
    const inc = $('qbIncludeAnswers');
    if (inc) inc.checked = state.includeAnswers;
    const lf = $('qbLessonFilter');
    if (lf) lf.value = state.lessonFilter;
    const of = $('qbOriginFilter');
    if (of) of.value = state.originFilter;
    const sf = $('qbStatusFilter');
    if (sf) sf.value = state.statusFilter;
    const pinBtn = $('qbPinnedFilter');
    if (pinBtn) pinBtn.classList.toggle('is-active', state.pinnedOnly);
  }

  function applyFiltersAndSearch() {
    const qb = getQB();
    const t0 = performance.now();
    const reviewMap = qb.storage.getAllReviewStatesMap();
    state.filteredQuestions = qb.searchQuestions(state.allQuestions, {
      query: state.searchQuery,
      lessonId: state.lessonFilter,
      origin: state.originFilter,
      reviewStatus: state.statusFilter,
      pinnedOnly: state.pinnedOnly,
      includeAnswers: state.includeAnswers,
      reviewStateMap: reviewMap,
    });
    state.lastSearchMs = Number((performance.now() - t0).toFixed(2));
  }

  function renderAll() {
    renderList();
    renderDetail();
  }

  function renderList() {
    const listEl = $('qbQuestionList');
    const countEl = $('qbResultCount');
    if (!listEl) return;

    if (state.loading) {
      listEl.innerHTML = '<div class="qb-empty">Đang lập chỉ mục câu hỏi của môn học...</div>';
      if (countEl) countEl.textContent = '...';
      return;
    }

    const qb = getQB();
    const reviewMap = qb.storage.getAllReviewStatesMap();
    if (countEl) {
      countEl.textContent = `${state.filteredQuestions.length}/${state.allQuestions.length} câu hỏi`;
    }

    if (!state.filteredQuestions.length) {
      listEl.innerHTML = '<div class="qb-empty">Không tìm thấy câu hỏi phù hợp với bộ lọc hiện tại.</div>';
      return;
    }

    // Never reveal answer text in list preview (Active Recall rule)
    listEl.innerHTML = state.filteredQuestions
      .map((q) => {
        const st = reviewMap[q.question_uid] || { status: 'unreviewed', pinned: false };
        const isSel = !state.isComposingPersonal && q.question_uid === state.selectedUid;
        const originLabel = qb.ORIGIN_LABELS[q.origin] || qb.ORIGIN_LABELS.UNKNOWN;
        const statusLabel = qb.REVIEW_STATUS_LABELS[st.status || 'unreviewed'] || 'Chưa ôn';
        const qHtml = state.searchQuery
          ? qb.highlightTextSafe(q.question_text, state.searchQuery)
          : esc(q.question_text);
        return `
          <button type="button" class="qb-list-item ${isSel ? 'is-selected' : ''}" data-qb-uid="${esc(q.question_uid)}">
            <div class="qb-item-top">
              <span class="qb-qid-badge">${esc(q.question_id)}</span>
              <span class="qb-origin-tag ${q.origin === 'AI_APPLICATION' ? 'is-ai' : ''}">${esc(originLabel)}</span>
              ${st.pinned ? '<span class="qb-origin-tag">Đã ghim</span>' : ''}
              ${q.verification_status === 'NEEDS_REVIEW' ? '<span class="qb-origin-tag is-ai">Cần đối chiếu</span>' : ''}
              <span class="qb-status-dot is-${esc(st.status || 'unreviewed')}">${esc(statusLabel)}</span>
            </div>
            <div class="qb-item-text">${qHtml}</div>
          </button>
        `;
      })
      .join('');
  }

  function renderAnswerHtml(question) {
    const qb = getQB();
    if (!question.has_answer || !question.answer_md) {
      return '<div class="qb-no-answer">Chưa có đáp án cho câu hỏi này trong bài soạn gốc.</div>';
    }

    const primaryLessonId = (question.lesson_ids || [])[0];
    const sourcesData = primaryLessonId ? qb.getLessonSourcesData(question.subject_id, primaryLessonId) : null;

    if (global.MedAtlasRenderer?.parseMedicalMarkdown) {
      const parsed = global.MedAtlasRenderer.parseMedicalMarkdown(question.answer_md, { sourcesData });
      return {
        html: `<div class="prose qb-answer-prose">${parsed.html}</div>`,
        parsed,
        sourcesData,
      };
    }
    return {
      html: `<div class="prose qb-answer-prose"><p>${esc(question.answer_md).replace(/\n/g, '<br>')}</p></div>`,
      parsed: null,
      sourcesData,
    };
  }

  function renderDetail() {
    const rightEl = $('questionBankRightPanel');
    if (!rightEl) return;

    if (state.loading) {
      rightEl.innerHTML = '<div class="qb-empty">Đang tải ngân hàng vấn đáp...</div>';
      return;
    }

    if (state.isComposingPersonal) {
      renderPersonalForm(rightEl);
      return;
    }

    const q = state.filteredQuestions.find((x) => x.question_uid === state.selectedUid)
      || state.allQuestions.find((x) => x.question_uid === state.selectedUid);

    if (!q) {
      rightEl.innerHTML = `
        <div class="qb-empty">
          <p>Chọn một câu hỏi ở danh sách bên trái để ôn tập, hoặc nhấn <strong>+ Thêm</strong> để tạo câu hỏi lâm sàng cá nhân.</p>
        </div>
      `;
      return;
    }

    const qb = getQB();
    const st = qb.storage.getReviewState(q.question_uid);
    const curIdx = state.filteredQuestions.findIndex((x) => x.question_uid === q.question_uid);
    const originLabel = qb.ORIGIN_LABELS[q.origin] || qb.ORIGIN_LABELS.UNKNOWN;
    const statusLabel = qb.REVIEW_STATUS_LABELS[st.status || 'unreviewed'] || 'Chưa ôn';

    const questionHtml = state.searchQuery
      ? qb.highlightTextSafe(q.question_text, state.searchQuery)
      : esc(q.question_text);

    // Related sections chips
    const sectionChips = (q.section_ids || []).map((sid) => {
      const [lesId] = sid.split('::');
      const secTitle = (q.section_titles && q.section_titles[sid]) || sid;
      const anchor = (q.section_anchors && q.section_anchors[sid]) || q.question_anchor || '';
      return `<button type="button" class="qb-section-chip" data-qb-jump-lesson="${esc(lesId)}" data-qb-jump-anchor="${esc(anchor)}">${esc(secTitle)} →</button>`;
    }).join('');

    const lessonNames = (q.lesson_ids || [])
      .filter((lid) => lid !== 'personal')
      .map((lid) => (q.lesson_titles && q.lesson_titles[lid]) || lid);

    const warnings = [];
    if (q.origin === 'AI_APPLICATION') {
      warnings.push('Câu hỏi vận dụng do AI xây dựng từ học liệu — không phải câu hỏi thi gốc.');
    }
    if (q.verification_status === 'NEEDS_REVIEW' || (q.review_ids && q.review_ids.length > 0)) {
      const rvText = q.review_ids?.length ? ` (${q.review_ids.join(', ')})` : '';
      warnings.push(`Nội dung có cảnh báo NEEDS_REVIEW${rvText} — cần đối chiếu nguồn gốc khi ôn tập.`);
    }
    if (q.verification_status === 'UNVERIFIED' && q.origin !== 'PERSONAL') {
      warnings.push('Nguồn trích dẫn của câu hỏi chưa có bằng chứng đối chiếu cấp đoạn (UNVERIFIED).');
    }

    const ansRendered = state.isAnswerVisible ? renderAnswerHtml(q) : null;

    rightEl.innerHTML = `
      <div class="qb-detail-paper" data-qb-active-uid="${esc(q.question_uid)}">
        <div class="qb-detail-head">
          <div class="qb-detail-badges">
            <span class="qb-qid-badge">${esc(q.question_id)}</span>
            <span class="qb-origin-tag ${q.origin === 'AI_APPLICATION' ? 'is-ai' : ''}">Nguồn: ${esc(originLabel)}</span>
            <span class="qb-origin-tag">Trạng thái: ${esc(statusLabel)}</span>
            ${q.clinical_case_ids?.length ? `<span class="qb-origin-tag">Ca LS: ${esc(q.clinical_case_ids.join(', '))}</span>` : ''}
          </div>
          <div class="qb-detail-nav">
            <button type="button" class="mini-btn" id="btnQbPrev" ${curIdx <= 0 ? 'disabled' : ''}>← Trước</button>
            <button type="button" class="mini-btn" id="btnQbNext" ${curIdx < 0 || curIdx >= state.filteredQuestions.length - 1 ? 'disabled' : ''}>Tiếp →</button>
            <button type="button" class="mini-btn" id="btnQbRandom" ${state.filteredQuestions.length <= 1 ? 'disabled' : ''}>Ngẫu nhiên</button>
            <button type="button" class="mini-btn ${st.pinned ? 'is-pinned' : ''}" id="btnQbPin">${st.pinned ? 'Đã ghim' : 'Ghim'}</button>
            ${q.origin === 'PERSONAL' ? '<button type="button" class="mini-btn" id="btnQbEditPersonal">Sửa</button><button type="button" class="mini-btn is-danger" id="btnQbDeletePersonal">Xóa</button>' : ''}
          </div>
        </div>

        ${warnings.length ? `<div class="qb-warn-banner" role="note">${warnings.map((w) => esc(w)).join('<br>')}</div>` : ''}

        <h3 class="qb-question-body">${questionHtml}</h3>

        <div class="qb-meta-block">
          ${lessonNames.length ? `<div><strong>Bài học:</strong> ${esc(lessonNames.join(' · '))}</div>` : ''}
          ${q.source_labels?.length ? `<div><strong>Tài liệu nguồn:</strong> ${esc(q.source_labels.join(' · '))}</div>` : ''}
          ${q.linked_inquiry_id ? `<div><strong>Liên kết Thắc mắc:</strong> <button type="button" class="qb-section-chip" id="btnQbOpenLinkedInquiry">Mở thắc mắc gốc →</button></div>` : ''}
          ${sectionChips ? `<div class="qb-chip-row"><span><strong>Đề mục liên quan:</strong></span>${sectionChips}</div>` : ''}
        </div>

        <div class="qb-recall-bar">
          <button type="button" class="qb-btn-primary" id="btnQbToggleAnswer">
            ${state.isAnswerVisible ? 'Ẩn đáp án' : 'Hiện đáp án'}
          </button>
          ${lessonNames.length ? `<button type="button" class="mini-btn" id="btnQbBackToLesson">Mở trong bài soạn →</button>` : ''}
          <button type="button" class="mini-btn" id="btnQbMarkNeedReview">Đánh dấu cần ôn</button>
        </div>

        <div class="qb-answer-box" id="qbAnswerBox" ${state.isAnswerVisible ? '' : 'hidden'}>
          ${state.isAnswerVisible ? (typeof ansRendered === 'string' ? ansRendered : ansRendered.html) : ''}
        </div>

        ${state.isAnswerVisible ? `
          <div class="qb-assess-box">
            <div class="qb-assess-label">
              <span>Tự đánh giá sau khi xem đáp án</span>
              <span>Số lần ôn: <strong>${st.review_count || 0}</strong> · Gần nhất: ${esc(formatDate(st.last_reviewed_at))}</span>
            </div>
            <div class="qb-assess-btns">
              ${['not_remembered', 'needs_review', 'remembered', 'mastered'].map((k) => `
                <button type="button" class="qb-assess-btn ${st.status === k ? 'is-active' : ''}" data-qb-assess="${k}">
                  ${esc(qb.REVIEW_STATUS_LABELS[k])}
                </button>
              `).join('')}
            </div>
            <textarea id="qbPersonalNote" class="qb-note-input" rows="2" placeholder="Ghi chú cá nhân cho câu hỏi này (lưu cục bộ)...">${esc(st.note || q.note || '')}</textarea>
            <div style="display:flex;justify-content:flex-end;">
              <button type="button" class="mini-btn" id="btnQbSaveNote">Lưu ghi chú</button>
            </div>
          </div>
        ` : ''}
      </div>
    `;

    // Bind citation click inside rendered answer (reuses A03-B citation popover!)
    if (state.isAnswerVisible && ansRendered && ansRendered.parsed) {
      const ansBox = $('qbAnswerBox');
      if (ansBox) {
        ansBox.addEventListener('click', (e) => {
          const btn = e.target.closest('.med-cite-sup-btn, .med-cite-verify-btn, .med-cite-badge, .med-cite-occ, [data-occ-id]');
          if (!btn) return;
          e.preventDefault();
          e.stopPropagation();
          const occEl = btn.closest('[data-occ-id]') || btn;
          const occId = btn.dataset.occId || occEl?.dataset?.occId;
          const sid = btn.dataset.sid || occEl?.dataset?.sids?.split(',')[0] || '';
          if (occId && global.MedAtlasSourceUI) {
            global.MedAtlasSourceUI.parsed = ansRendered.parsed;
            global.MedAtlasSourceUI.sourcesData = ansRendered.sourcesData;
            global.MedAtlasSourceUI.openCitationPopover(occId, sid, btn);
          }
        });
      }
    }

    bindDetailEvents(q, curIdx);
  }

  function bindDetailEvents(q, curIdx) {
    const qb = getQB();

    $('btnQbToggleAnswer')?.addEventListener('click', () => {
      // Never auto-mark "Đã nhớ" on reveal!
      state.isAnswerVisible = !state.isAnswerVisible;
      renderDetail();
    });

    $('btnQbPrev')?.addEventListener('click', () => {
      if (curIdx > 0) {
        state.selectedUid = state.filteredQuestions[curIdx - 1].question_uid;
        state.isAnswerVisible = false;
        renderAll();
      }
    });

    $('btnQbNext')?.addEventListener('click', () => {
      if (curIdx >= 0 && curIdx < state.filteredQuestions.length - 1) {
        state.selectedUid = state.filteredQuestions[curIdx + 1].question_uid;
        state.isAnswerVisible = false;
        renderAll();
      }
    });

    $('btnQbRandom')?.addEventListener('click', () => {
      const pool = state.filteredQuestions.filter((x) => x.question_uid !== q.question_uid);
      if (!pool.length) return;
      const pick = pool[Math.floor(Math.random() * pool.length)];
      state.selectedUid = pick.question_uid;
      state.isAnswerVisible = false;
      renderAll();
    });

    $('btnQbPin')?.addEventListener('click', async () => {
      const cur = qb.storage.getReviewState(q.question_uid);
      await qb.storage.updateReviewState(q.question_uid, { pinned: !cur.pinned });
      applyFiltersAndSearch();
      renderAll();
    });

    $('btnQbMarkNeedReview')?.addEventListener('click', async () => {
      await qb.storage.updateReviewState(q.question_uid, { status: 'needs_review', _incrementReview: true });
      applyFiltersAndSearch();
      renderAll();
    });

    document.querySelectorAll('[data-qb-assess]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const status = btn.dataset.qbAssess;
        await qb.storage.updateReviewState(q.question_uid, { status, _incrementReview: true });
        applyFiltersAndSearch();
        renderAll();
      });
    });

    $('btnQbSaveNote')?.addEventListener('click', async () => {
      const noteVal = $('qbPersonalNote')?.value || '';
      await qb.storage.updateReviewState(q.question_uid, { note: noteVal });
      const b = $('btnQbSaveNote');
      if (b) {
        b.textContent = '✓ Đã lưu';
        setTimeout(() => { b.textContent = 'Lưu ghi chú'; }, 1200);
      }
    });

    $('btnQbEditPersonal')?.addEventListener('click', () => {
      state.isComposingPersonal = true;
      state.editingPersonalUid = q.question_uid;
      renderDetail();
    });

    $('btnQbDeletePersonal')?.addEventListener('click', async () => {
      if (typeof window.confirm === 'function' && !window.confirm('Xóa câu hỏi cá nhân này khỏi ngân hàng Vấn đáp?')) {
        return;
      }
      await qb.storage.deletePersonalQuestion(q.question_uid);
      await openForSubject(state.subject);
    });

    $('btnQbOpenLinkedInquiry')?.addEventListener('click', () => {
      if (q.linked_inquiry_id && global.MedAtlasSmart?.switchBookTab) {
        global.MedAtlasSmart.switchBookTab('inquiries', q.linked_inquiry_id);
      }
    });

    $('btnQbBackToLesson')?.addEventListener('click', () => {
      const firstLessonId = (q.lesson_ids || []).find((id) => id !== 'personal');
      if (firstLessonId) {
        jumpToLessonSection(firstLessonId, q.question_anchor || q.answer_anchor || '', q.question_uid);
      }
    });

    document.querySelectorAll('[data-qb-jump-lesson]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const lesId = chip.dataset.qbJumpLesson;
        const anchor = chip.dataset.qbJumpAnchor || '';
        jumpToLessonSection(lesId, anchor, q.question_uid);
      });
    });
  }

  async function jumpToLessonSection(lessonId, anchorSlug, fromQuestionUid) {
    if (!state.subject) return;
    const lesson = (state.subject.lessons || []).find((l) => l.id === lessonId);
    if (!lesson) return;

    const listEl = $('qbQuestionList');
    if (listEl) state.listScrollTop = listEl.scrollTop;
    state.returnToUid = fromQuestionUid;

    global.MedAtlasSmart?.switchBookTab('lessons');
    if (global.MedAtlasApp?.loadLessonIntoSpread) {
      await global.MedAtlasApp.loadLessonIntoSpread(state.subject, lesson, {});
    }

    // Show return-to-question-bank button in breadcrumb bar
    const bcBar = $('passageBreadcrumbBar');
    const bcPath = $('passageBreadcrumbPath');
    const retInq = $('btnReturnToInquiry');
    const retQb = $('btnReturnToQuestionBank');
    if (bcBar) bcBar.hidden = false;
    if (bcPath) bcPath.textContent = `${state.subject.title} › ${lesson.title}`;
    if (retInq) retInq.hidden = true;
    if (retQb) retQb.hidden = false;

    // Scroll to anchor & open enclosing <details> if needed
    setTimeout(() => {
      const contentEl = $('spreadContent');
      if (!contentEl) return;
      let target = anchorSlug ? contentEl.querySelector(`#${CSS.escape(anchorSlug)}`) : null;
      if (!target && anchorSlug) {
        const headings = contentEl.querySelectorAll('h2, h3, h4');
        const slugNorm = getQB().normalizeVietnamese(anchorSlug.replace(/-/g, ' '));
        for (const h of headings) {
          if (getQB().normalizeVietnamese(h.textContent).includes(slugNorm)) {
            target = h;
            break;
          }
        }
      }
      if (target) {
        let p = target.parentElement;
        while (p && p !== contentEl) {
          if (p.tagName === 'DETAILS') p.open = true;
          p = p.parentElement;
        }
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        target.classList.add('passage-focus-highlight');
        setTimeout(() => target.classList.remove('passage-focus-highlight'), 2400);
      }
    }, 120);
  }

  function renderPersonalForm(rightEl) {
    const qb = getQB();
    const editing = state.editingPersonalUid
      ? state.allQuestions.find((q) => q.question_uid === state.editingPersonalUid)
      : null;

    const lessons = state.subject?.lessons || [];
    const selectedLesson = editing?.lesson_ids?.[0] || lessons[0]?.id || 'personal';
    const secStr = editing?.section_ids?.length
      ? editing.section_ids.map((s) => (editing.section_titles?.[s] || s)).join(', ')
      : '';

    rightEl.innerHTML = `
      <form id="qbPersonalForm" class="qb-form">
        <div class="qb-detail-head" style="padding-bottom:8px;">
          <strong>${editing ? `Chỉnh sửa câu hỏi cá nhân (${esc(editing.question_id)})` : 'Thêm câu hỏi lâm sàng cá nhân'}</strong>
          <button type="button" class="mini-btn" id="btnQbCancelPersonal">Hủy</button>
        </div>

        <div class="qb-form-field">
          <label for="qbFormQuestion">Nội dung câu hỏi *</label>
          <textarea id="qbFormQuestion" rows="3" required placeholder="Nhập câu hỏi gặp trên lâm sàng (không ghi thông tin định danh bệnh nhân)...">${esc(editing?.question_text || '')}</textarea>
        </div>

        <div class="qb-filter-grid">
          <div class="qb-form-field">
            <label for="qbFormLesson">Bài học liên quan</label>
            <select id="qbFormLesson">
              <option value="personal">Chung toàn môn</option>
              ${lessons.map((l) => `<option value="${esc(l.id)}" ${selectedLesson === l.id ? 'selected' : ''}>${esc(l.title)}</option>`).join('')}
            </select>
          </div>
          <div class="qb-form-field">
            <label for="qbFormSections">Đề mục liên quan (cách nhau dấu phẩy)</label>
            <input id="qbFormSections" type="text" value="${esc(secStr)}" placeholder="VD: §3.1 Soi AFB, §4.2 Xpert" />
          </div>
        </div>

        <div class="qb-form-field">
          <label for="qbFormAnswer">Đáp án cá nhân (tùy chọn — để trống sẽ hiển thị "Chưa có đáp án")</label>
          <textarea id="qbFormAnswer" rows="3" placeholder="Tự nhập đáp án hoặc ý chính cần nhớ...">${esc(editing?.answer_md || '')}</textarea>
        </div>

        <div class="qb-filter-grid">
          <div class="qb-form-field">
            <label for="qbFormSource">Nguồn tham khảo (nếu có)</label>
            <input id="qbFormSource" type="text" value="${esc(editing?.source_labels?.[0] || '')}" placeholder="VD: Buổi trình bệnh sáng thứ 3, QĐ 162/BYT" />
          </div>
          <div class="qb-form-field">
            <label for="qbFormNote">Ghi chú thêm</label>
            <input id="qbFormNote" type="text" value="${esc(editing?.note || '')}" placeholder="Ghi chú ngắn..." />
          </div>
        </div>

        <label class="qb-search-opt">
          <input type="checkbox" id="qbFormNeedsVerify" ${editing?.needs_verification ? 'checked' : ''} />
          <span>Đánh dấu cần kiểm tra lại nguồn (NEEDS_REVIEW)</span>
        </label>

        <div style="display:flex;gap:8px;justify-content:flex-end;">
          <button type="submit" class="qb-btn-primary" id="btnQbSavePersonal">Lưu câu hỏi</button>
        </div>
      </form>
    `;

    $('btnQbCancelPersonal')?.addEventListener('click', () => {
      state.isComposingPersonal = false;
      state.editingPersonalUid = null;
      renderDetail();
    });

    $('qbPersonalForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const qText = $('qbFormQuestion')?.value.trim();
      if (!qText) return;
      const lesId = $('qbFormLesson')?.value || 'personal';
      const lesObj = lessons.find((l) => l.id === lesId);
      const rawSecs = ($('qbFormSections')?.value || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const sectionIds = rawSecs.map((s, i) => `${lesId}::custom-${i + 1}`);
      const sectionTitles = {};
      rawSecs.forEach((s, i) => { sectionTitles[sectionIds[i]] = s; });

      const saved = await qb.storage.savePersonalQuestion({
        question_uid: editing?.question_uid || null,
        question_id: editing?.question_id || null,
        created_at: editing?.created_at || null,
        linked_inquiry_id: editing?.linked_inquiry_id || null,
        subject_id: state.subject.id,
        lesson_ids: [lesId],
        lesson_titles: lesObj ? { [lesId]: lesObj.title } : {},
        section_ids: sectionIds,
        section_titles: sectionTitles,
        question_text: qText,
        answer_md: $('qbFormAnswer')?.value || '',
        source_ref: $('qbFormSource')?.value || '',
        note: $('qbFormNote')?.value || '',
        needs_verification: Boolean($('qbFormNeedsVerify')?.checked),
      });

      state.isComposingPersonal = false;
      state.editingPersonalUid = null;
      await openForSubject(state.subject, saved.question_uid);
    });
  }

  /**
   * Convert an existing personal Inquiry into a linked Personal Question
   * without duplicating content if already linked.
   */
  async function convertInquiryToQuestion(inquiry, subject) {
    const qb = getQB();
    if (!qb || !inquiry || !subject) return null;
    const existing = qb.storage.findPersonalByInquiryId(inquiry.id);
    if (existing) {
      global.MedAtlasSmart?.switchBookTab('questions', existing.question_uid);
      return existing;
    }
    const latestAns = (inquiry.answers || [])[inquiry.answers.length - 1];
    const saved = await qb.storage.savePersonalQuestion({
      subject_id: subject.id,
      lesson_ids: ['personal'],
      question_text: inquiry.questionText || '',
      answer_md: latestAns?.content || '',
      source_ref: latestAns?.citationLabel || 'Liên kết từ Sổ thắc mắc',
      note: 'Chuyển từ Sổ thắc mắc',
      needs_verification: !latestAns,
      linked_inquiry_id: inquiry.id,
    });
    global.MedAtlasSmart?.switchBookTab('questions', saved.question_uid);
    return saved;
  }

  function init() {
    $('qbSearchInput')?.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      applyFiltersAndSearch();
      if (!state.filteredQuestions.some((q) => q.question_uid === state.selectedUid)) {
        state.selectedUid = state.filteredQuestions[0]?.question_uid || null;
        state.isAnswerVisible = false;
      }
      renderAll();
    });

    $('qbIncludeAnswers')?.addEventListener('change', (e) => {
      state.includeAnswers = e.target.checked;
      applyFiltersAndSearch();
      renderAll();
    });

    $('qbLessonFilter')?.addEventListener('change', (e) => {
      state.lessonFilter = e.target.value;
      applyFiltersAndSearch();
      if (!state.filteredQuestions.some((q) => q.question_uid === state.selectedUid)) {
        state.selectedUid = state.filteredQuestions[0]?.question_uid || null;
        state.isAnswerVisible = false;
      }
      renderAll();
    });

    $('qbOriginFilter')?.addEventListener('change', (e) => {
      state.originFilter = e.target.value;
      applyFiltersAndSearch();
      if (!state.filteredQuestions.some((q) => q.question_uid === state.selectedUid)) {
        state.selectedUid = state.filteredQuestions[0]?.question_uid || null;
        state.isAnswerVisible = false;
      }
      renderAll();
    });

    $('qbStatusFilter')?.addEventListener('change', (e) => {
      state.statusFilter = e.target.value;
      applyFiltersAndSearch();
      if (!state.filteredQuestions.some((q) => q.question_uid === state.selectedUid)) {
        state.selectedUid = state.filteredQuestions[0]?.question_uid || null;
        state.isAnswerVisible = false;
      }
      renderAll();
    });

    $('qbPinnedFilter')?.addEventListener('click', () => {
      state.pinnedOnly = !state.pinnedOnly;
      $('qbPinnedFilter')?.classList.toggle('is-active', state.pinnedOnly);
      applyFiltersAndSearch();
      if (!state.filteredQuestions.some((q) => q.question_uid === state.selectedUid)) {
        state.selectedUid = state.filteredQuestions[0]?.question_uid || null;
        state.isAnswerVisible = false;
      }
      renderAll();
    });

    $('btnQbNewPersonal')?.addEventListener('click', () => {
      state.isComposingPersonal = true;
      state.editingPersonalUid = null;
      renderAll();
      $('qbFormQuestion')?.focus();
    });

    $('qbQuestionList')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-qb-uid]');
      if (!btn) return;
      state.selectedUid = btn.dataset.qbUid;
      state.isAnswerVisible = false;
      state.isComposingPersonal = false;
      state.editingPersonalUid = null;
      renderAll();
    });

    $('btnReturnToQuestionBank')?.addEventListener('click', () => {
      const retUid = state.returnToUid || state.selectedUid;
      global.MedAtlasSmart?.switchBookTab('questions', retUid);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  global.MedAtlasQuestionBankUI = {
    openForSubject,
    refreshBadgeForSubject,
    convertInquiryToQuestion,
    getState: () => ({ ...state }),
  };
})(window);
