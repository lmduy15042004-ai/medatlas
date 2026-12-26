/* ==========================================================================
   MedAtlas Local Bridge UI & Lesson Inbox Modal (A03-G.4)
   - Topbar status indicator + pending inbox badge
   - Interactive Lesson Inbox with Preview, Diff Viewer, Explicit Confirm,
     Reject, and Rollback
   - Bridge Connection & Setup tab (URL, Token, Health Check, Scan Now)
   ========================================================================== */

(function () {
  'use strict';

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(msg) {
    const el = document.getElementById('smartToast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('is-visible');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('is-visible'), 3400);
  }

  function fmtStatusBadge(status) {
    const map = {
      PENDING_REVIEW: { text: 'Chờ duyệt', cls: 'bs-badge-pending' },
      CONFLICT: { text: 'Có xung đột', cls: 'bs-badge-warn' },
      DUPLICATE: { text: 'Trùng nội dung', cls: 'bs-badge-muted' },
      VALIDATION_ERROR: { text: 'Lỗi xác thực', cls: 'bs-badge-err' },
      IMPORTED: { text: 'Đã nhập', cls: 'bs-badge-ok' },
      REJECTED: { text: 'Đã từ chối', cls: 'bs-badge-muted' },
      ROLLED_BACK: { text: 'Đã hoàn tác', cls: 'bs-badge-warn' },
    };
    const info = map[status] || { text: status || 'Không rõ', cls: 'bs-badge-muted' };
    return `<span class="bs-badge ${info.cls}">${esc(info.text)}</span>`;
  }

  function fmtConnDot(status) {
    if (status === 'CONNECTED') return { cls: 'is-connected', text: 'Bridge: Đã kết nối' };
    if (status === 'AUTH_ERROR') return { cls: 'is-warn', text: 'Bridge: Sai token' };
    if (status === 'OFFLINE') return { cls: 'is-offline', text: 'Bridge: Ngoại tuyến' };
    return { cls: 'is-idle', text: 'Bridge' };
  }

  function buildSimpleDiffHtml(existingMd, incomingMd) {
    if (!existingMd) {
      const previewLines = String(incomingMd || '').split(/\r?\n/).slice(0, 28);
      return `<div class="bs-diff-box">
        <div class="bs-diff-head">Bài học mới (${String(incomingMd || '').length.toLocaleString('vi-VN')} ký tự) — trích đoạn đầu:</div>
        <pre class="bs-diff-pre">${esc(previewLines.join('\n'))}</pre>
      </div>`;
    }
    const oldLines = String(existingMd).split(/\r?\n/);
    const newLines = String(incomingMd || '').split(/\r?\n/);
    const oldSet = new Set(oldLines.map((l) => l.trim()).filter(Boolean));
    const newSet = new Set(newLines.map((l) => l.trim()).filter(Boolean));
    const added = newLines.filter((l) => l.trim() && !oldSet.has(l.trim())).slice(0, 20);
    const removed = oldLines.filter((l) => l.trim() && !newSet.has(l.trim())).slice(0, 15);
    return `<div class="bs-diff-box">
      <div class="bs-diff-head">So sánh với bản hiện tại (+${added.length} dòng mới, -${removed.length} dòng bỏ/đổi)</div>
      <div class="bs-diff-lines">
        ${removed.map((l) => `<div class="bs-diff-del">- ${esc(l)}</div>`).join('')}
        ${added.map((l) => `<div class="bs-diff-add">+ ${esc(l)}</div>`).join('')}
        ${!added.length && !removed.length ? '<div class="bs-diff-same">Không có khác biệt nội dung đáng kể.</div>' : ''}
      </div>
    </div>`;
  }

  class LocalBridgeUI {
    constructor() {
      this._modal = null;
      this._backdrop = null;
      this._activeTab = 'inbox';
      this._expandedId = null;
      this._pillBtn = null;
      this._mounted = false;
    }

    init() {
      if (this._mounted) return;
      this._mounted = true;
      this._mountTopbarPill();
      this._mountModal();

      const bridge = window.MedAtlasLocalBridge;
      if (bridge) {
        bridge.onChange(() => {
          this.updatePill();
          if (this._modal && !this._modal.hidden) {
            this.renderModalBody();
          }
        });
        bridge.hydrate().then(() => this.updatePill()).catch(() => {});
      }
    }

    _mountTopbarPill() {
      const actions = document.querySelector('.topbar-actions');
      if (!actions || document.getElementById('btnLocalBridge')) return;
      const btn = document.createElement('button');
      btn.id = 'btnLocalBridge';
      btn.type = 'button';
      btn.className = 'topbar-pill bs-topbar-pill';
      btn.title = 'Local Bridge & Hộp thư nhận bài từ Gemini';
      btn.innerHTML = `<span class="bs-dot is-idle" id="bridgeStatusDot"></span><span id="bridgeStatusLabel">Bridge</span><span class="bs-count-badge" id="bridgePendingBadge" hidden>0</span>`;
      btn.addEventListener('click', () => this.open('inbox'));
      const syncBtn = document.getElementById('btnSyncSettings');
      if (syncBtn && syncBtn.parentElement === actions) {
        actions.insertBefore(btn, syncBtn);
      } else {
        actions.appendChild(btn);
      }
      this._pillBtn = btn;

      // Also add entry in Subject Tools Menu if present
      const toolsMenu = document.getElementById('spreadToolsMenu');
      if (toolsMenu && !toolsMenu.querySelector('[data-tool-act="local-bridge"]')) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'tools-menu-item';
        item.dataset.toolAct = 'local-bridge';
        item.setAttribute('role', 'menuitem');
        item.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h16"/><path d="M12 4v16"/><circle cx="12" cy="12" r="9"/></svg><span>Hộp thư Local Bridge</span>`;
        item.addEventListener('click', () => {
          toolsMenu.hidden = true;
          this.open('inbox');
        });
        toolsMenu.appendChild(item);
      }
    }

    updatePill() {
      const bridge = window.MedAtlasLocalBridge;
      if (!bridge) return;
      const st = bridge.getStatus();
      const dot = document.getElementById('bridgeStatusDot');
      const label = document.getElementById('bridgeStatusLabel');
      const badge = document.getElementById('bridgePendingBadge');
      const info = fmtConnDot(st.status);
      if (dot) dot.className = `bs-dot ${info.cls}`;
      if (label) label.textContent = info.text;
      if (badge) {
        badge.textContent = String(st.pendingCount);
        badge.hidden = st.pendingCount <= 0;
      }
    }

    _mountModal() {
      if (document.getElementById('localBridgeModal')) return;
      const backdrop = document.createElement('div');
      backdrop.id = 'localBridgeBackdrop';
      backdrop.className = 'bs-backdrop';
      backdrop.hidden = true;
      backdrop.addEventListener('click', () => this.close());

      const modal = document.createElement('section');
      modal.id = 'localBridgeModal';
      modal.className = 'bs-modal';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-label', 'Local Bridge và Hộp thư nhận bài');
      modal.hidden = true;
      modal.innerHTML = `
        <div class="bs-modal-head">
          <div>
            <h3 class="bs-modal-title">Local Bridge &amp; Hộp thư nhận bài</h3>
            <div class="bs-modal-sub" id="bridgeModalSub">Nhận bộ bài soạn từ Gemini / thư mục cục bộ · Luôn kiểm duyệt trước khi nhập</div>
          </div>
          <button type="button" class="mini-btn" id="btnCloseBridgeModal" aria-label="Đóng">✕</button>
        </div>
        <div class="bs-tabs" role="tablist">
          <button type="button" class="bs-tab is-active" data-bs-tab="inbox" role="tab">Hộp thư nhận bài <span id="bridgeTabInboxCount" class="bs-tab-pill">0</span></button>
          <button type="button" class="bs-tab" data-bs-tab="settings" role="tab">Cài đặt kết nối</button>
        </div>
        <div class="bs-modal-body" id="bridgeModalBody"></div>
      `;

      document.body.appendChild(backdrop);
      document.body.appendChild(modal);
      this._backdrop = backdrop;
      this._modal = modal;

      modal.querySelector('#btnCloseBridgeModal').addEventListener('click', () => this.close());
      modal.querySelectorAll('[data-bs-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this._activeTab = btn.dataset.bsTab;
          modal.querySelectorAll('[data-bs-tab]').forEach((b) => b.classList.toggle('is-active', b === btn));
          this.renderModalBody();
        });
      });

      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && this._modal && !this._modal.hidden) {
          this.close();
        }
      });
    }

    open(tab = 'inbox') {
      this._activeTab = tab;
      if (this._backdrop) this._backdrop.hidden = false;
      if (this._modal) {
        this._modal.hidden = false;
        this._modal.querySelectorAll('[data-bs-tab]').forEach((b) =>
          b.classList.toggle('is-active', b.dataset.bsTab === tab)
        );
      }
      this.renderModalBody();
      if (window.MedAtlasLocalBridge?.getConfig().enabled) {
        window.MedAtlasLocalBridge.pollOnce().catch(() => {});
      }
    }

    close() {
      if (this._backdrop) this._backdrop.hidden = true;
      if (this._modal) this._modal.hidden = true;
    }

    renderModalBody() {
      const body = document.getElementById('bridgeModalBody');
      if (!body || !window.MedAtlasLocalBridge) return;
      const st = window.MedAtlasLocalBridge.getStatus();
      const countEl = document.getElementById('bridgeTabInboxCount');
      if (countEl) countEl.textContent = String(st.pendingCount);

      if (this._activeTab === 'settings') {
        this._renderSettingsTab(body, st);
      } else {
        this._renderInboxTab(body, st);
      }
    }

    _renderInboxTab(body, st) {
      const items = window.MedAtlasLocalBridge.getAllItems();
      const subjects = window.MedAtlasApp?.getAllSubjects ? window.MedAtlasApp.getAllSubjects() : [];
      const connInfo = fmtConnDot(st.status);

      let html = `
        <div class="bs-toolbar">
          <div class="bs-conn-pill"><span class="bs-dot ${connInfo.cls}"></span><span>${esc(connInfo.text)}</span>${st.lastError ? `<small class="bs-err-inline">· ${esc(st.lastError)}</small>` : ''}</div>
          <div class="bs-toolbar-actions">
            <button type="button" class="mini-btn" id="btnBridgeScanNow">↻ Quét hộp thư</button>
            <button type="button" class="mini-btn" id="btnBridgeClearResolved">Dọn mục đã xử lý</button>
          </div>
        </div>
      `;

      if (!items.length) {
        html += `
          <div class="bs-empty">
            <div class="bs-empty-title">Chưa có bài soạn nào trong Hộp thư</div>
            <p>Khởi động <code>python scripts/local_bridge_server.py</code> và đặt cặp file <code>[slug].md</code> + <code>[slug].sources.json</code> vào thư mục <code>exports/inbox/</code> để tự động nhận bài.</p>
          </div>
        `;
      } else {
        html += `<div class="bs-list">`;
        for (const it of items) {
          const pItem = it.prepared_item || {};
          const title = pItem.title || it.slug || it.id;
          const subjId = pItem.subject_id || '';
          const lesId = pItem.lesson_id || it.slug;
          const isExpanded = this._expandedId === it.id;
          const canCommit =
            (it.inbox_status === 'PENDING_REVIEW' || it.inbox_status === 'CONFLICT' || it.inbox_status === 'DUPLICATE') &&
            it.sha_verified &&
            pItem.validation?.can_import !== false;
          const canRollback = it.inbox_status === 'IMPORTED' && Boolean(it.commit_result?.previous_revision);
          const existingRec = subjId && lesId ? window.MedAtlasLessonRegistry?.getLesson?.(subjId, lesId) : null;

          html += `
            <article class="bs-card" data-inbox-id="${esc(it.id)}">
              <div class="bs-card-top">
                <div class="bs-card-title-wrap">
                  <div class="bs-card-title">${esc(title)}</div>
                  <div class="bs-card-meta">
                    ${fmtStatusBadge(it.inbox_status)}
                    <span class="bs-chip">${esc(it.md_filename)}</span>
                    ${it.has_sources ? `<span class="bs-chip bs-chip-ok">✓ .sources.json</span>` : `<span class="bs-chip bs-chip-warn">Thiếu .sources.json</span>`}
                    ${it.sha_verified ? `<span class="bs-chip bs-chip-ok">SHA-256 ✓</span>` : `<span class="bs-chip bs-chip-err">SHA-256 lỗi</span>`}
                    ${it.request_id ? `<span class="bs-chip">Req: ${esc(it.request_id)}</span>` : ''}
                  </div>
                </div>
                <div class="bs-card-actions">
                  <button type="button" class="mini-btn" data-act="toggle-preview" data-id="${esc(it.id)}">${isExpanded ? 'Ẩn xem trước' : 'Xem trước & Diff'}</button>
                  ${canCommit ? `<button type="button" class="bs-btn-primary" data-act="commit" data-id="${esc(it.id)}">Duyệt &amp; Nhập bài</button>` : ''}
                  ${(it.inbox_status === 'PENDING_REVIEW' || it.inbox_status === 'CONFLICT' || it.inbox_status === 'VALIDATION_ERROR') ? `<button type="button" class="mini-btn" data-act="reject" data-id="${esc(it.id)}">Từ chối</button>` : ''}
                  ${canRollback ? `<button type="button" class="mini-btn" data-act="rollback" data-id="${esc(it.id)}">Hoàn tác</button>` : ''}
                </div>
              </div>
              ${it.warnings && it.warnings.length ? `<div class="bs-warn-list">${it.warnings.map((w) => `<div>⚠ ${esc(w)}</div>`).join('')}</div>` : ''}
              ${isExpanded ? `
                <div class="bs-preview-panel">
                  <div class="bs-preview-row">
                    <label>Môn học đích:
                      <select class="bs-select" data-subject-select="${esc(it.id)}">
                        ${subjects.map((s) => `<option value="${esc(s.id)}" ${s.id === subjId ? 'selected' : ''}>${esc(s.title)}</option>`).join('')}
                      </select>
                    </label>
                    <span>Lesson ID: <code>${esc(lesId)}</code></span>
                    ${existingRec ? `<span class="bs-chip bs-chip-warn">Cập nhật rev ${existingRec.revision} → ${existingRec.revision + 1}</span>` : `<span class="bs-chip bs-chip-ok">Tạo bài mới</span>`}
                  </div>
                  ${buildSimpleDiffHtml(existingRec?.markdown || '', pItem.markdown || '')}
                </div>
              ` : ''}
            </article>
          `;
        }
        html += `</div>`;
      }

      body.innerHTML = html;

      body.querySelector('#btnBridgeScanNow')?.addEventListener('click', async () => {
        const res = await window.MedAtlasLocalBridge.pollOnce();
        this.renderModalBody();
        if (res.ok) showToast(`Đã quét hộp thư (${res.newlyStaged || 0} bài mới).`);
        else showToast(res.error || 'Không thể kết nối Local Bridge.');
      });

      body.querySelector('#btnBridgeClearResolved')?.addEventListener('click', async () => {
        await window.MedAtlasLocalBridge.clearResolvedItems();
        this.renderModalBody();
        showToast('Đã dọn các mục đã xử lý.');
      });

      body.querySelectorAll('[data-act="toggle-preview"]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.id;
          this._expandedId = this._expandedId === id ? null : id;
          this.renderModalBody();
        });
      });

      body.querySelectorAll('[data-act="commit"]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.dataset.id;
          const sel = body.querySelector(`[data-subject-select="${CSS.escape(id)}"]`);
          const subjectId = sel ? sel.value : undefined;
          btn.disabled = true;
          btn.textContent = 'Đang nhập...';
          try {
            const res = await window.MedAtlasLocalBridge.commitInboxItem(id, { subjectId });
            showToast(res.skipped ? res.reason : 'Đã duyệt và nhập bài thành công!');
            this.renderModalBody();
          } catch (err) {
            showToast(`Lỗi nhập bài: ${err.message}`);
            btn.disabled = false;
            btn.textContent = 'Duyệt & Nhập bài';
          }
        });
      });

      body.querySelectorAll('[data-act="reject"]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await window.MedAtlasLocalBridge.rejectInboxItem(btn.dataset.id);
          showToast('Đã từ chối mục này.');
          this.renderModalBody();
        });
      });

      body.querySelectorAll('[data-act="rollback"]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await window.MedAtlasLocalBridge.rollbackInboxItem(btn.dataset.id);
            showToast('Đã hoàn tác bài học về phiên bản trước.');
            this.renderModalBody();
          } catch (err) {
            showToast(`Lỗi hoàn tác: ${err.message}`);
          }
        });
      });
    }

    _renderSettingsTab(body, st) {
      const cfg = window.MedAtlasLocalBridge.getConfig();
      body.innerHTML = `
        <div class="bs-settings">
          <div class="bs-info-box">
            <strong>Cách dùng Local Bridge (Windows / macOS):</strong>
            <ol>
              <li>Mở Terminal trong thư mục dự án và chạy: <code>python scripts/local_bridge_server.py</code></li>
              <li>Sao chép <strong>Bridge Token</strong> in trên terminal dán vào ô bên dưới.</li>
              <li>Lưu cặp file <code>[lesson-slug].md</code> và <code>[lesson-slug].sources.json</code> từ Gemini vào thư mục <code>exports/inbox/</code> — Hub sẽ tự động hiển thị trong <strong>Hộp thư nhận bài</strong> để bạn kiểm duyệt.</li>
            </ol>
          </div>
          <div class="smart-field">
            <label for="bridgeUrlInput">Địa chỉ Local Bridge (chỉ hỗ trợ localhost)</label>
            <input id="bridgeUrlInput" type="text" value="${esc(cfg.url)}" autocomplete="off" />
          </div>
          <div class="smart-field">
            <label for="bridgeTokenInput">Bridge Token (X-Bridge-Token)</label>
            <input id="bridgeTokenInput" type="password" value="${esc(cfg.token)}" placeholder="mab_..." autocomplete="off" />
          </div>
          <label class="bs-check-row">
            <input id="bridgeEnabledCheck" type="checkbox" ${cfg.enabled ? 'checked' : ''} />
            <span>Tự động theo dõi Local Bridge mỗi 3 giây khi mở Hub</span>
          </label>
          <div class="bs-settings-actions">
            <button type="button" class="bs-btn-primary" id="btnSaveBridgeCfg">Lưu &amp; Kiểm tra kết nối</button>
            <button type="button" class="mini-btn" id="btnTestBridgeOnly">Kiểm tra kết nối</button>
          </div>
          <div class="bs-status-line" id="bridgeSettingsStatus">
            Trạng thái hiện tại: <strong>${esc(st.status)}</strong>${st.lastError ? ` — ${esc(st.lastError)}` : ''}
          </div>
        </div>
      `;

      body.querySelector('#btnSaveBridgeCfg')?.addEventListener('click', async () => {
        const url = body.querySelector('#bridgeUrlInput').value.trim();
        const token = body.querySelector('#bridgeTokenInput').value.trim();
        const enabled = body.querySelector('#bridgeEnabledCheck').checked;
        try {
          window.MedAtlasLocalBridge.configure({ url, token, enabled });
          const res = await window.MedAtlasLocalBridge.checkHealth();
          this.updatePill();
          this.renderModalBody();
          showToast(res.ok ? 'Kết nối Local Bridge thành công!' : (res.error || 'Chưa kết nối được Local Bridge.'));
        } catch (err) {
          showToast(err.message);
        }
      });

      body.querySelector('#btnTestBridgeOnly')?.addEventListener('click', async () => {
        const res = await window.MedAtlasLocalBridge.checkHealth();
        this.updatePill();
        this.renderModalBody();
        showToast(res.ok ? 'Local Bridge đang hoạt động!' : (res.error || 'Local Bridge ngoại tuyến.'));
      });
    }
  }

  window.MedAtlasLocalBridgeUI = new LocalBridgeUI();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => window.MedAtlasLocalBridgeUI.init());
  } else {
    window.MedAtlasLocalBridgeUI.init();
  }
})();
