/* ==========================================================================
   MedAtlas GitHub Cross-Device Sync Center UI (A03-G.5)
   - Topbar status indicator (#btnGitHubSync) + pending/conflict badge
   - Sync Center modal with 4 tabs:
     1) Tổng quan (Overview, Sync Now, Local Lessons & Soft-Delete/Restore)
     2) Xung đột (3-way Conflict Diff Viewer: Keep Local / Keep Remote / Keep Both)
     3) Lịch sử & Hàng đợi (Offline Queue & Sync History)
     4) Cài đặt GitHub (Repo, Branch, PAT, Device Name, API Base, Test Connection)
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
    el._t = setTimeout(() => el.classList.remove('is-visible'), 3600);
  }

  function fmtTime(iso) {
    if (!iso) return 'Chưa từng';
    try {
      const d = new Date(iso);
      return d.toLocaleString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
        day: '2-digit',
        month: '2-digit',
      });
    } catch (_) {
      return iso;
    }
  }

  function fmtSyncStatus(status) {
    switch (status) {
      case 'SYNCING': return { cls: 'is-syncing', text: 'Đang đồng bộ...' };
      case 'SYNCED': return { cls: 'is-connected', text: 'Đã đồng bộ' };
      case 'CONFLICT': return { cls: 'is-warn', text: 'Có xung đột' };
      case 'PENDING_OFFLINE': return { cls: 'is-warn', text: 'Chờ đồng bộ' };
      case 'AUTH_ERROR': return { cls: 'is-offline', text: 'Lỗi Token' };
      case 'ERROR': return { cls: 'is-offline', text: 'Lỗi Sync' };
      default: return { cls: 'is-idle', text: 'Sync bài' };
    }
  }

  function fmtLessonSyncBadge(status) {
    const map = {
      SYNCED: { text: 'Đã đồng bộ', cls: 'bs-badge-ok' },
      PENDING_SYNC: { text: 'Chờ đẩy', cls: 'bs-badge-pending' },
      LOCAL_ONLY: { text: 'Chỉ cục bộ', cls: 'bs-badge-muted' },
      CONFLICT: { text: 'Xung đột', cls: 'bs-badge-err' },
    };
    const info = map[status] || { text: status || 'Cục bộ', cls: 'bs-badge-muted' };
    return `<span class="bs-badge ${info.cls}">${esc(info.text)}</span>`;
  }

  function buildConflictDiffHtml(localMd, remoteMd) {
    const lLines = String(localMd || '').split(/\r?\n/);
    const rLines = String(remoteMd || '').split(/\r?\n/);
    const lSet = new Set(lLines.map((l) => l.trim()).filter(Boolean));
    const rSet = new Set(rLines.map((l) => l.trim()).filter(Boolean));
    const onlyLocal = lLines.filter((l) => l.trim() && !rSet.has(l.trim())).slice(0, 18);
    const onlyRemote = rLines.filter((l) => l.trim() && !lSet.has(l.trim())).slice(0, 18);
    return `
      <div class="bs-diff-box">
        <div class="bs-diff-head">Khác biệt giữa bản máy này (${onlyLocal.length} dòng riêng) và bản GitHub (${onlyRemote.length} dòng riêng)</div>
        <div class="bs-diff-lines">
          ${onlyLocal.map((l) => `<div class="bs-diff-del">[Máy này] ${esc(l)}</div>`).join('')}
          ${onlyRemote.map((l) => `<div class="bs-diff-add">[GitHub]  ${esc(l)}</div>`).join('')}
          ${!onlyLocal.length && !onlyRemote.length ? '<div class="bs-diff-same">Khác biệt nằm ở khoảng trắng hoặc metadata.</div>' : ''}
        </div>
      </div>
    `;
  }

  class GitHubSyncUI {
    constructor() {
      this._modal = null;
      this._backdrop = null;
      this._activeTab = 'overview';
      this._mounted = false;
    }

    init() {
      if (this._mounted) return;
      this._mounted = true;
      this._mountTopbarPill();
      this._mountModal();

      const sync = window.MedAtlasGitHubSync;
      if (sync) {
        sync.onChange(() => {
          this.updatePill();
          if (this._modal && !this._modal.hidden) {
            this.renderModalBody();
          }
        });
        sync.hydrate().then(() => this.updatePill()).catch(() => {});
      }

      if (window.MedAtlasLessonRegistry?.subscribe) {
        window.MedAtlasLessonRegistry.subscribe(() => {
          this.updatePill();
          if (this._modal && !this._modal.hidden) {
            this.renderModalBody();
          }
        });
      }
    }

    _mountTopbarPill() {
      const actions = document.querySelector('.topbar-actions');
      if (!actions || document.getElementById('btnGitHubSync')) return;
      const btn = document.createElement('button');
      btn.id = 'btnGitHubSync';
      btn.type = 'button';
      btn.className = 'topbar-pill bs-topbar-pill';
      btn.title = 'Trung tâm đồng bộ bài học đa thiết bị (GitHub)';
      btn.innerHTML = `<span class="bs-dot is-idle" id="ghSyncStatusDot"></span><span id="ghSyncStatusLabel">Sync bài</span><span class="bs-count-badge" id="ghSyncPendingBadge" hidden>0</span>`;
      btn.addEventListener('click', () => {
        const st = window.MedAtlasGitHubSync?.getStatus?.();
        this.open(st && st.conflictCount > 0 ? 'conflicts' : 'overview');
      });

      const syncBtn = document.getElementById('btnSyncSettings');
      if (syncBtn && syncBtn.parentElement === actions) {
        actions.insertBefore(btn, syncBtn);
      } else {
        actions.appendChild(btn);
      }

      const toolsMenu = document.getElementById('spreadToolsMenu');
      if (toolsMenu && !toolsMenu.querySelector('[data-tool-act="github-sync"]')) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'tools-menu-item';
        item.dataset.toolAct = 'github-sync';
        item.setAttribute('role', 'menuitem');
        item.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg><span>Đồng bộ bài (GitHub)</span>`;
        item.addEventListener('click', () => {
          toolsMenu.hidden = true;
          this.open('overview');
        });
        toolsMenu.appendChild(item);
      }
    }

    updatePill() {
      const sync = window.MedAtlasGitHubSync;
      if (!sync) return;
      const st = sync.getStatus();
      const dot = document.getElementById('ghSyncStatusDot');
      const label = document.getElementById('ghSyncStatusLabel');
      const badge = document.getElementById('ghSyncPendingBadge');
      const info = fmtSyncStatus(st.status);
      if (dot) dot.className = `bs-dot ${info.cls}`;
      if (label) label.textContent = info.text;
      const badgeCount = st.conflictCount > 0 ? st.conflictCount : st.queueCount;
      if (badge) {
        badge.textContent = String(badgeCount);
        badge.hidden = badgeCount <= 0;
      }
    }

    _mountModal() {
      if (document.getElementById('ghSyncModal')) return;
      const backdrop = document.createElement('div');
      backdrop.id = 'ghSyncBackdrop';
      backdrop.className = 'bs-backdrop';
      backdrop.hidden = true;
      backdrop.addEventListener('click', () => this.close());

      const modal = document.createElement('section');
      modal.id = 'ghSyncModal';
      modal.className = 'bs-modal';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-label', 'Trung tâm Đồng bộ Bài học GitHub');
      modal.hidden = true;
      modal.innerHTML = `
        <div class="bs-modal-head">
          <div>
            <h3 class="bs-modal-title">Trung tâm Đồng bộ Bài học (GitHub)</h3>
            <div class="bs-modal-sub">Đồng bộ bài soạn, bản đồ nguồn (.sources.json) &amp; môn học giữa các thiết bị · Không ghi đè im lặng</div>
          </div>
          <button type="button" class="mini-btn" id="btnCloseGhSyncModal" aria-label="Đóng">✕</button>
        </div>
        <div class="bs-tabs" role="tablist">
          <button type="button" class="bs-tab is-active" data-gh-tab="overview" role="tab">Tổng quan</button>
          <button type="button" class="bs-tab" data-gh-tab="conflicts" role="tab">Xung đột <span id="ghTabConflictCount" class="bs-tab-pill">0</span></button>
          <button type="button" class="bs-tab" data-gh-tab="history" role="tab">Hàng đợi &amp; Lịch sử <span id="ghTabQueueCount" class="bs-tab-pill">0</span></button>
          <button type="button" class="bs-tab" data-gh-tab="settings" role="tab">Cài đặt GitHub</button>
        </div>
        <div class="bs-modal-body" id="ghSyncModalBody"></div>
      `;

      document.body.appendChild(backdrop);
      document.body.appendChild(modal);
      this._backdrop = backdrop;
      this._modal = modal;

      modal.querySelector('#btnCloseGhSyncModal').addEventListener('click', () => this.close());
      modal.querySelectorAll('[data-gh-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this._activeTab = btn.dataset.ghTab;
          modal.querySelectorAll('[data-gh-tab]').forEach((b) => b.classList.toggle('is-active', b === btn));
          this.renderModalBody();
        });
      });

      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && this._modal && !this._modal.hidden) {
          this.close();
        }
      });
    }

    open(tab = 'overview') {
      this._activeTab = tab;
      if (this._backdrop) this._backdrop.hidden = false;
      if (this._modal) {
        this._modal.hidden = false;
        this._modal.querySelectorAll('[data-gh-tab]').forEach((b) =>
          b.classList.toggle('is-active', b.dataset.ghTab === tab)
        );
      }
      this.renderModalBody();
    }

    close() {
      if (this._backdrop) this._backdrop.hidden = true;
      if (this._modal) this._modal.hidden = true;
    }

    renderModalBody() {
      const body = document.getElementById('ghSyncModalBody');
      const sync = window.MedAtlasGitHubSync;
      if (!body || !sync) return;
      const st = sync.getStatus();
      const cEl = document.getElementById('ghTabConflictCount');
      const qEl = document.getElementById('ghTabQueueCount');
      if (cEl) cEl.textContent = String(st.conflictCount);
      if (qEl) qEl.textContent = String(st.queueCount);

      if (this._activeTab === 'conflicts') {
        this._renderConflictsTab(body, st);
      } else if (this._activeTab === 'history') {
        this._renderHistoryTab(body, st);
      } else if (this._activeTab === 'settings') {
        this._renderSettingsTab(body, st);
      } else {
        this._renderOverviewTab(body, st);
      }
    }

    _renderOverviewTab(body, st) {
      const sync = window.MedAtlasGitHubSync;
      const reg = window.MedAtlasLessonRegistry;
      const statusInfo = fmtSyncStatus(st.status);
      const lessons = reg ? reg.getAllLessons().filter((l) => !l.deleted) : [];
      const tombstones = reg ? reg.getTombstones() : [];

      let html = `
        <div class="bs-toolbar">
          <div class="bs-conn-pill">
            <span class="bs-dot ${statusInfo.cls}"></span>
            <span>${esc(statusInfo.text)} · Thiết bị: <strong>${esc(st.deviceName)}</strong></span>
            ${st.lastError ? `<small class="bs-err-inline">· ${esc(st.lastError)}</small>` : ''}
          </div>
          <div class="bs-toolbar-actions">
            <button type="button" class="bs-btn-primary" id="btnGhSyncNow" ${st.syncing ? 'disabled' : ''}>${st.syncing ? 'Đang đồng bộ...' : '↻ Đồng bộ ngay'}</button>
            ${!st.configured ? `<button type="button" class="mini-btn" id="btnGhGoSettings">Cài đặt GitHub</button>` : ''}
          </div>
        </div>

        <div class="bs-grid-2" style="margin-bottom:14px;">
          <div class="bs-stat-card">
            <div class="bs-stat-label">Bài học cục bộ đang hoạt động</div>
            <div class="bs-stat-val">${st.totalLocalLessons}</div>
          </div>
          <div class="bs-stat-card">
            <div class="bs-stat-label">Chờ đồng bộ / Hàng đợi</div>
            <div class="bs-stat-val">${st.pendingLessonCount} bài · ${st.queueCount} tác vụ</div>
          </div>
          <div class="bs-stat-card">
            <div class="bs-stat-label">Xung đột cần chọn</div>
            <div class="bs-stat-val" style="${st.conflictCount > 0 ? 'color:#b84a39;' : ''}">${st.conflictCount}</div>
          </div>
          <div class="bs-stat-card">
            <div class="bs-stat-label">Lần đồng bộ gần nhất</div>
            <div class="bs-stat-val" style="font-size:0.9rem;">${esc(fmtTime(st.lastSyncAt))}</div>
          </div>
        </div>
      `;

      if (!lessons.length && !tombstones.length) {
        html += `
          <div class="bs-empty">
            <div class="bs-empty-title">Chưa có bài học cục bộ nào</div>
            <p>Hãy nhập bài soạn qua Local Bridge / Import hoặc bấm <strong>Đồng bộ ngay</strong> để tải bài từ GitHub về máy này.</p>
          </div>
        `;
      } else {
        html += `<div class="bs-list">`;
        for (const l of lessons) {
          html += `
            <article class="bs-card">
              <div class="bs-card-top">
                <div>
                  <div class="bs-card-title">${esc(l.title || l.lesson_id)}</div>
                  <div class="bs-card-meta">
                    ${fmtLessonSyncBadge(l.sync_status)}
                    <span class="bs-chip">${esc(l.subject_id)} / ${esc(l.lesson_id)}</span>
                    <span class="bs-chip">rev ${l.revision || 1}</span>
                    ${l.sources ? `<span class="bs-chip bs-chip-ok">✓ .sources.json</span>` : ''}
                  </div>
                </div>
                <div class="bs-card-actions">
                  <button type="button" class="mini-btn" data-gh-act="soft-delete" data-subj="${esc(l.subject_id)}" data-les="${esc(l.lesson_id)}">Xóa mềm</button>
                </div>
              </div>
            </article>
          `;
        }
        if (tombstones.length) {
          html += `<div class="bs-status-line" style="margin-top:6px;font-weight:700;">Bài đã xóa mềm (Tombstones — có thể khôi phục)</div>`;
          for (const t of tombstones) {
            html += `
              <article class="bs-card" style="opacity:0.86;">
                <div class="bs-card-top">
                  <div>
                    <div class="bs-card-title" style="text-decoration:line-through;">${esc(t.title || t.lesson_id)}</div>
                    <div class="bs-card-meta">
                      <span class="bs-badge bs-badge-muted">Đã xóa mềm</span>
                      <span class="bs-chip">${esc(t.subject_id)} / ${esc(t.lesson_id)}</span>
                      <span class="bs-chip">Xóa lúc ${esc(fmtTime(t.deleted_at))}</span>
                    </div>
                  </div>
                  <div class="bs-card-actions">
                    <button type="button" class="bs-btn-primary" data-gh-act="restore" data-subj="${esc(t.subject_id)}" data-les="${esc(t.lesson_id)}">Khôi phục</button>
                  </div>
                </div>
              </article>
            `;
          }
        }
        html += `</div>`;
      }

      body.innerHTML = html;

      body.querySelector('#btnGhSyncNow')?.addEventListener('click', async () => {
        const res = await sync.syncNow();
        this.renderModalBody();
        if (res.ok) {
          const s = res.summary;
          showToast(`Đồng bộ xong: đẩy ${s.pushed}, tải ${s.pulled}, xung đột ${s.conflicts}.`);
        } else {
          showToast(res.error || 'Đồng bộ thất bại.');
        }
      });

      body.querySelector('#btnGhGoSettings')?.addEventListener('click', () => this.open('settings'));

      body.querySelectorAll('[data-gh-act="soft-delete"]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await sync.softDeleteLesson(btn.dataset.subj, btn.dataset.les);
            showToast('Đã xóa mềm bài học (có thể khôi phục bất kỳ lúc nào).');
            this.renderModalBody();
          } catch (err) {
            showToast(`Lỗi xóa mềm: ${err.message}`);
          }
        });
      });

      body.querySelectorAll('[data-gh-act="restore"]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await sync.restoreDeletedLesson(btn.dataset.subj, btn.dataset.les);
            showToast('Đã khôi phục bài học thành công!');
            this.renderModalBody();
          } catch (err) {
            showToast(`Lỗi khôi phục: ${err.message}`);
          }
        });
      });
    }

    _renderConflictsTab(body) {
      const sync = window.MedAtlasGitHubSync;
      const conflicts = sync.getConflicts(false);

      if (!conflicts.length) {
        body.innerHTML = `
          <div class="bs-empty">
            <div class="bs-empty-title">Không có xung đột đồng bộ nào</div>
            <p>Khi cùng một bài học bị chỉnh sửa khác nhau trên 2 thiết bị cùng lúc, hệ thống sẽ giữ nguyên cả hai bản và hiển thị tại đây để bạn quyết định.</p>
          </div>
        `;
        return;
      }

      let html = `<div class="bs-list">`;
      for (const c of conflicts) {
        html += `
          <article class="bs-card" data-conflict-id="${esc(c.id)}">
            <div class="bs-card-top">
              <div>
                <div class="bs-card-title">${esc(c.title)}</div>
                <div class="bs-card-meta">
                  <span class="bs-badge bs-badge-err">Xung đột 3 chiều</span>
                  <span class="bs-chip">${esc(c.subject_id)} / ${esc(c.lesson_id)}</span>
                  <span class="bs-chip">Máy này: r${c.local_revision}</span>
                  <span class="bs-chip">GitHub (${esc(c.remote_device)}): r${c.remote_revision}</span>
                </div>
              </div>
              <div class="bs-card-actions">
                <button type="button" class="bs-btn-primary" data-resolve="KEEP_LOCAL" data-id="${esc(c.id)}">Giữ bản máy này</button>
                <button type="button" class="mini-btn" data-resolve="KEEP_REMOTE" data-id="${esc(c.id)}">Dùng bản GitHub</button>
                <button type="button" class="mini-btn" data-resolve="KEEP_BOTH" data-id="${esc(c.id)}">Giữ cả hai</button>
              </div>
            </div>
            <div style="margin-top:10px;">
              ${buildConflictDiffHtml(c.local_markdown, c.remote_markdown)}
            </div>
          </article>
        `;
      }
      html += `</div>`;
      body.innerHTML = html;

      body.querySelectorAll('[data-resolve]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.dataset.id;
          const strategy = btn.dataset.resolve;
          btn.disabled = true;
          try {
            await sync.resolveConflict(id, strategy);
            showToast(`Đã xử lý xung đột (${strategy}).`);
            this.renderModalBody();
          } catch (err) {
            showToast(`Lỗi xử lý xung đột: ${err.message}`);
            btn.disabled = false;
          }
        });
      });
    }

    _renderHistoryTab(body) {
      const sync = window.MedAtlasGitHubSync;
      const queue = sync.getQueue();
      const history = sync.getSyncHistory(25);

      let html = `
        <div class="bs-status-line" style="margin-bottom:10px;font-weight:700;">Hàng đợi chờ đồng bộ (${queue.length})</div>
      `;
      if (!queue.length) {
        html += `<div class="bs-empty" style="margin-bottom:14px;padding:16px;">Hàng đợi trống — mọi thay đổi cục bộ đã được xử lý.</div>`;
      } else {
        html += `<div class="bs-list" style="margin-bottom:14px;">`;
        for (const q of queue) {
          html += `
            <article class="bs-card">
              <div class="bs-card-meta">
                <span class="bs-badge bs-badge-pending">${esc(q.type)}</span>
                <span class="bs-chip">${esc(q.target_key)}</span>
                <span class="bs-chip">${esc(fmtTime(q.created_at))}</span>
              </div>
            </article>
          `;
        }
        html += `</div>`;
      }

      html += `<div class="bs-status-line" style="margin-bottom:10px;font-weight:700;">Lịch sử đồng bộ gần đây (${history.length})</div>`;
      if (!history.length) {
        html += `<div class="bs-empty" style="padding:16px;">Chưa có phiên đồng bộ nào được ghi nhận.</div>`;
      } else {
        html += `<div class="bs-list">`;
        for (const h of history) {
          html += `
            <article class="bs-card">
              <div class="bs-card-meta">
                <span class="bs-badge ${h.status === 'SUCCESS' ? 'bs-badge-ok' : 'bs-badge-err'}">${esc(h.status)}</span>
                <span class="bs-chip">${esc(fmtTime(h.timestamp))}</span>
                <span class="bs-chip">Đẩy: ${h.pushed || 0} · Tải: ${h.pulled || 0} · Xung đột: ${h.conflicts || 0}</span>
                ${h.error ? `<span class="bs-chip bs-chip-err">${esc(h.error)}</span>` : ''}
              </div>
            </article>
          `;
        }
        html += `</div>`;
      }

      body.innerHTML = html;
    }

    _renderSettingsTab(body, st) {
      const sync = window.MedAtlasGitHubSync;
      const cfg = sync.getConfig();
      body.innerHTML = `
        <div class="bs-settings">
          <div class="bs-info-box">
            <strong>Đồng bộ bài học đa thiết bị bằng GitHub Repository riêng:</strong>
            <ol>
              <li>Tạo hoặc chọn một GitHub repo (khuyến nghị đặt <strong>Private</strong>) và một nhánh riêng (mặc định <code>medatlas-sync</code>) để không lẫn với mã nguồn chính.</li>
              <li>Tạo GitHub Personal Access Token (PAT) có quyền <code>repo</code> — token chỉ lưu cục bộ trong trình duyệt máy này.</li>
              <li>Nhập cùng thông tin repo + nhánh trên thiết bị thứ hai (iPad, điện thoại, máy tính khác) để đồng bộ bài soạn, bản đồ nguồn và danh mục môn học.</li>
            </ol>
          </div>
          <div class="bs-grid-2">
            <div class="smart-field">
              <label for="ghOwnerInput">GitHub Owner (username / org)</label>
              <input id="ghOwnerInput" type="text" value="${esc(cfg.owner)}" placeholder="lmduy15042004-ai" autocomplete="off" />
            </div>
            <div class="smart-field">
              <label for="ghRepoInput">Tên Repository</label>
              <input id="ghRepoInput" type="text" value="${esc(cfg.repo)}" placeholder="medatlas" autocomplete="off" />
            </div>
            <div class="smart-field">
              <label for="ghBranchInput">Nhánh đồng bộ (Branch)</label>
              <input id="ghBranchInput" type="text" value="${esc(cfg.branch)}" placeholder="medatlas-sync" autocomplete="off" />
            </div>
            <div class="smart-field">
              <label for="ghBasePathInput">Thư mục dữ liệu trong repo</label>
              <input id="ghBasePathInput" type="text" value="${esc(cfg.basePath)}" placeholder="sync-data" autocomplete="off" />
            </div>
          </div>
          <div class="smart-field">
            <label for="ghTokenInput">GitHub Personal Access Token (PAT)</label>
            <input id="ghTokenInput" type="password" value="${esc(cfg.token)}" placeholder="ghp_..." autocomplete="off" />
          </div>
          <div class="bs-grid-2">
            <div class="smart-field">
              <label for="ghDeviceNameInput">Tên thiết bị này</label>
              <input id="ghDeviceNameInput" type="text" value="${esc(cfg.deviceName)}" autocomplete="off" />
            </div>
            <div class="smart-field">
              <label for="ghApiBaseInput">GitHub API Base URL</label>
              <input id="ghApiBaseInput" type="text" value="${esc(cfg.apiBase)}" autocomplete="off" />
            </div>
          </div>
          <label class="bs-check-row">
            <input id="ghEnabledCheck" type="checkbox" ${cfg.enabled ? 'checked' : ''} />
            <span>Bật đồng bộ bài học GitHub trên thiết bị này</span>
          </label>
          <label class="bs-check-row">
            <input id="ghAutoSyncCheck" type="checkbox" ${cfg.autoSyncOnChange ? 'checked' : ''} />
            <span>Tự động đẩy thay đổi khi nhập/sửa bài học (khi có mạng)</span>
          </label>
          <div class="bs-settings-actions">
            <button type="button" class="bs-btn-primary" id="btnSaveGhCfg">Lưu &amp; Kiểm tra kết nối</button>
            <button type="button" class="mini-btn" id="btnTestGhOnly">Kiểm tra kết nối</button>
          </div>
          <div class="bs-status-line" id="ghSettingsStatus">
            Trạng thái hiện tại: <strong>${esc(st.status)}</strong>${st.lastError ? ` — ${esc(st.lastError)}` : ''}
          </div>
        </div>
      `;

      body.querySelector('#btnSaveGhCfg')?.addEventListener('click', async () => {
        sync.configure({
          owner: body.querySelector('#ghOwnerInput').value.trim(),
          repo: body.querySelector('#ghRepoInput').value.trim(),
          branch: body.querySelector('#ghBranchInput').value.trim() || 'medatlas-sync',
          basePath: body.querySelector('#ghBasePathInput').value.trim() || 'sync-data',
          token: body.querySelector('#ghTokenInput').value.trim(),
          deviceName: body.querySelector('#ghDeviceNameInput').value.trim(),
          apiBase: body.querySelector('#ghApiBaseInput').value.trim() || 'https://api.github.com',
          enabled: body.querySelector('#ghEnabledCheck').checked,
          autoSyncOnChange: body.querySelector('#ghAutoSyncCheck').checked,
        });
        const res = await sync.testConnection();
        this.updatePill();
        this.renderModalBody();
        showToast(res.ok ? `Kết nối thành công tới ${res.repoFullName}!` : (res.error || 'Chưa kết nối được GitHub.'));
      });

      body.querySelector('#btnTestGhOnly')?.addEventListener('click', async () => {
        const res = await sync.testConnection();
        this.updatePill();
        this.renderModalBody();
        showToast(res.ok ? `Kết nối GitHub OK (${res.repoFullName}).` : (res.error || 'Lỗi kết nối GitHub.'));
      });
    }
  }

  window.MedAtlasGitHubSyncUI = new GitHubSyncUI();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => window.MedAtlasGitHubSyncUI.init());
  } else {
    window.MedAtlasGitHubSyncUI.init();
  }
})();
