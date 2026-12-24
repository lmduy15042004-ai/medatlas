/**
 * Med Atlas Hub — OCR Modal UI (Phases 3, 10, 11)
 * Lazy-loaded ONLY when user clicks "Xử lý tài liệu scan".
 * Inherits Warm Paper / Charcoal Library Night design tokens.
 */

import { OcrPipelineController } from './ocr-engine.js';
import { ocrStorage, OCR_STATES } from './ocr-storage.js';
import {
  resolveSubjectNotebook,
  detectExtensionBridge,
  syncDocumentToNotebookLM,
} from './notebooklm-bridge.js';
import { splitMarkdownByPageLimit } from './ocr-qc.js';

const STATUS_LABELS = {
  [OCR_STATES.PENDING]: 'Chờ xử lý',
  [OCR_STATES.PROCESSING]: 'Đang xử lý',
  [OCR_STATES.OCR_COMPLETED]: 'OCR hoàn tất',
  [OCR_STATES.READY_TO_SYNC]: 'Chờ đồng bộ',
  [OCR_STATES.SYNCING]: 'Đang gửi...',
  [OCR_STATES.SYNCED]: 'Đã thêm nguồn',
  [OCR_STATES.INDEXING]: 'Đang chờ NotebookLM xử lý',
  [OCR_STATES.VERIFIED]: 'Đã xác minh',
  [OCR_STATES.NEEDS_REVIEW]: 'Cần đối chiếu',
  [OCR_STATES.FAILED]: 'Lỗi',
};

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatSize(bytes) {
  if (!bytes) return '0 KB';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function downloadMarkdownFile(filename, markdown) {
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || 'tai-lieu - OCR.md';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

class OcrModalController {
  constructor() {
    this.backdrop = null;
    this.modal = null;
    this.subject = null;
    this.pendingFiles = [];
    this.pipeline = new OcrPipelineController();
    this.isRunning = false;
    this.bridgeInfo = { available: false, version: null };
    this.previewDocId = null;
    this._mounted = false;
  }

  _ensureMounted() {
    if (this._mounted) return;
    this._mounted = true;

    const backdrop = document.createElement('div');
    backdrop.id = 'ocrModalBackdrop';
    backdrop.className = 'ocr-modal-backdrop';
    backdrop.hidden = true;

    const modal = document.createElement('section');
    modal.id = 'ocrModal';
    modal.className = 'ocr-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'ocrModalTitle');
    modal.hidden = true;

    modal.innerHTML = `
      <div class="ocr-modal-head">
        <div>
          <div class="ocr-modal-kicker" id="ocrSubjectKicker">Môn học hiện tại</div>
          <h3 id="ocrModalTitle">Xử lý tài liệu scan</h3>
        </div>
        <button id="ocrCloseBtn" class="mini-btn" type="button" aria-label="Đóng hộp thoại OCR">✕</button>
      </div>

      <div class="ocr-target-bar" id="ocrTargetBar"></div>

      <div class="ocr-dropzone" id="ocrDropzone" tabindex="0" role="button" aria-label="Kéo thả hoặc chọn tệp PDF">
        <svg class="ocr-drop-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
          <polyline points="14 2 14 8 20 8"/>
          <path d="M9 15h6"/>
          <path d="M12 12v6"/>
        </svg>
        <div class="ocr-drop-title">Kéo thả file PDF vào đây hoặc chọn từ máy</div>
        <div class="ocr-drop-sub">Hỗ trợ chọn 1 hoặc nhiều tài liệu PDF scan, giáo trình, ghi chú</div>
        <label class="ocr-pick-btn">
          Chọn tài liệu PDF
          <input id="ocrFileInput" type="file" accept=".pdf,application/pdf" multiple hidden />
        </label>
      </div>

      <div id="ocrQueueSection" class="ocr-section" hidden>
        <div class="ocr-section-label">Tài liệu chờ xử lý (<span id="ocrQueueCount">0</span>)</div>
        <div id="ocrQueueList" class="ocr-queue-list"></div>
      </div>

      <div class="ocr-auto-row">
        <label class="ocr-checkbox-label">
          <input id="ocrAutoSendCheck" type="checkbox" checked />
          <span id="ocrAutoSendText">Tự động gửi bản Markdown sang NotebookLM của môn</span>
        </label>
        <span id="ocrBridgeBadge" class="ocr-bridge-badge">Đang kiểm tra cầu nối...</span>
      </div>

      <details class="ocr-advanced">
        <summary>Tùy chọn nâng cao</summary>
        <div class="ocr-advanced-grid">
          <label class="ocr-adv-field">
            <span>Cấu hình OCR</span>
            <select id="ocrProfileSelect">
              <option value="fast" selected>T1 — Nhanh (tessdata_fast, khuyên dùng)</option>
              <option value="best">T6 — Chính xác cao (tessdata_best + Grayscale)</option>
            </select>
          </label>
          <label class="ocr-adv-field">
            <span>Loại tài liệu</span>
            <select id="ocrDocTypeSelect">
              <option value="textbook" selected>Giáo trình / Sách</option>
              <option value="lecture_slide">Slide bài giảng</option>
              <option value="clinical_note">Ghi chú lâm sàng</option>
              <option value="guideline">Phác đồ / Hướng dẫn</option>
            </select>
          </label>
        </div>
      </details>

      <div class="ocr-actions-bar">
        <button id="ocrStartBtn" class="smart-submit-btn ocr-primary-btn" type="button" disabled>
          Xử lý &amp; gửi NotebookLM
        </button>
        <button id="ocrPauseBtn" class="mini-btn" type="button" hidden>Tạm dừng</button>
        <button id="ocrCancelBtn" class="mini-btn" type="button" hidden>Hủy</button>
      </div>

      <div id="ocrProgressBox" class="ocr-progress-box" hidden>
        <div class="ocr-progress-head">
          <span id="ocrProgressLabel">Đang chuẩn bị...</span>
          <span id="ocrProgressPct" class="ocr-num">0%</span>
        </div>
        <div class="ocr-progress-track">
          <div id="ocrProgressFill" class="ocr-progress-fill" style="width:0%"></div>
        </div>
        <div id="ocrProgressSub" class="ocr-progress-sub"></div>
      </div>

      <div class="ocr-privacy-note">
        PDF được xử lý trên thiết bị. Chỉ bản Markdown được lưu và chuyển sang NotebookLM.
      </div>

      <div id="ocrSavedSection" class="ocr-section">
        <div class="ocr-section-label">Bản Markdown đã xử lý của môn này</div>
        <div id="ocrSavedList" class="ocr-saved-list"></div>
      </div>

      <div id="ocrPreviewBox" class="ocr-preview-box" hidden>
        <div class="ocr-preview-head">
          <strong id="ocrPreviewTitle">Xem Markdown</strong>
          <div class="ocr-preview-tools">
            <button id="ocrCopyPreviewBtn" class="mini-btn" type="button">Sao chép</button>
            <button id="ocrClosePreviewBtn" class="mini-btn" type="button">Đóng xem</button>
          </div>
        </div>
        <pre id="ocrPreviewContent" class="ocr-preview-pre"></pre>
      </div>
    `;

    document.body.appendChild(backdrop);
    document.body.appendChild(modal);
    this.backdrop = backdrop;
    this.modal = modal;

    this._bindEvents();
  }

  _bindEvents() {
    const q = (id) => this.modal.querySelector(`#${id}`);
    q('ocrCloseBtn').onclick = () => this.close();
    this.backdrop.onclick = () => {
      if (!this.isRunning) this.close();
    };

    const fileInput = q('ocrFileInput');
    fileInput.addEventListener('change', (e) => {
      this._addFiles(Array.from(e.target.files || []));
      fileInput.value = '';
    });

    const dz = q('ocrDropzone');
    dz.addEventListener('dragover', (e) => {
      e.preventDefault();
      dz.classList.add('is-dragover');
    });
    dz.addEventListener('dragleave', () => dz.classList.remove('is-dragover'));
    dz.addEventListener('drop', (e) => {
      e.preventDefault();
      dz.classList.remove('is-dragover');
      this._addFiles(Array.from(e.dataTransfer?.files || []));
    });

    q('ocrStartBtn').onclick = () => this._runQueue();
    q('ocrPauseBtn').onclick = () => {
      if (this.pipeline.isPaused()) {
        this.pipeline.resume();
        q('ocrPauseBtn').textContent = 'Tạm dừng';
      } else {
        this.pipeline.pause();
        q('ocrPauseBtn').textContent = 'Tiếp tục';
      }
    };
    q('ocrCancelBtn').onclick = () => {
      this.pipeline.cancel();
    };

    q('ocrClosePreviewBtn').onclick = () => {
      q('ocrPreviewBox').hidden = true;
      this.previewDocId = null;
    };
    q('ocrCopyPreviewBtn').onclick = async () => {
      const txt = q('ocrPreviewContent').textContent || '';
      try {
        await navigator.clipboard.writeText(txt);
        this._toast('Đã sao chép toàn bộ Markdown.');
      } catch (_) {
        this._toast('Không truy cập được clipboard — hãy dùng nút Tải .md.');
      }
    };

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.modal && !this.modal.hidden && !this.isRunning) {
        this.close();
      }
    });

    window.addEventListener('online', () => {
      if (this.modal && !this.modal.hidden && this.subject) {
        this._renderSavedList();
      }
    });
  }

  _toast(msg) {
    const toast = document.getElementById('smartToast');
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add('is-visible');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => toast.classList.remove('is-visible'), 3200);
  }

  async open(subject) {
    this._ensureMounted();
    this.subject = subject;
    this.pendingFiles = [];
    this.modal.querySelector('#ocrPreviewBox').hidden = true;
    this.modal.querySelector('#ocrSubjectKicker').textContent = `Môn học · ${subject?.title || 'Chưa chọn môn'}`;
    this.backdrop.hidden = false;
    this.modal.hidden = false;

    this._renderTargetNotebook();
    this._renderQueue();
    await this._renderSavedList();

    // Detect Chrome/Edge MV3 Extension Bridge asynchronously
    const badge = this.modal.querySelector('#ocrBridgeBadge');
    badge.textContent = 'Đang kiểm tra cầu nối...';
    badge.className = 'ocr-bridge-badge';
    this.bridgeInfo = await detectExtensionBridge(700);
    if (this.bridgeInfo.available) {
      badge.textContent = `Cầu nối tự động v${this.bridgeInfo.version}`;
      badge.classList.add('is-connected');
      this.modal.querySelector('#ocrAutoSendCheck').checked = true;
    } else {
      badge.textContent = 'Chế độ dự phòng (chưa cài tiện ích)';
      badge.classList.add('is-fallback');
    }
  }

  close() {
    if (this.isRunning) {
      this._toast('Đang xử lý OCR — bấm Hủy hoặc Tạm dừng trước khi đóng.');
      return;
    }
    if (this.backdrop) this.backdrop.hidden = true;
    if (this.modal) this.modal.hidden = true;
    this.pendingFiles = [];
  }

  _renderTargetNotebook() {
    const bar = this.modal.querySelector('#ocrTargetBar');
    const target = resolveSubjectNotebook(this.subject);
    if (target.valid) {
      bar.innerHTML = `
        <div class="ocr-target-info">
          <span class="ocr-target-label">NotebookLM đích:</span>
          <a href="${escapeHtml(target.canonicalUrl)}" target="_blank" rel="noopener noreferrer" class="ocr-target-link">
            ${escapeHtml(target.title)} ↗
          </a>
        </div>
        <span class="ocr-target-id">${escapeHtml(target.notebookId.slice(0, 12))}…</span>
      `;
    } else {
      bar.innerHTML = `
        <div class="ocr-target-warn">
          <span>${escapeHtml(target.reason)}</span>
          <button type="button" class="mini-btn" id="ocrOpenSyncConfigBtn">Cấu hình liên kết</button>
        </div>
      `;
      const cfgBtn = bar.querySelector('#ocrOpenSyncConfigBtn');
      if (cfgBtn) {
        cfgBtn.onclick = () => {
          this.close();
          document.getElementById('btnSyncSettings')?.click();
        };
      }
    }
  }

  _addFiles(files) {
    for (const f of files) {
      if (!f) continue;
      const dup = this.pendingFiles.some((x) => x.name === f.name && x.size === f.size);
      if (!dup) this.pendingFiles.push(f);
    }
    this._renderQueue();
  }

  _renderQueue() {
    const sec = this.modal.querySelector('#ocrQueueSection');
    const list = this.modal.querySelector('#ocrQueueList');
    const count = this.modal.querySelector('#ocrQueueCount');
    const startBtn = this.modal.querySelector('#ocrStartBtn');

    count.textContent = String(this.pendingFiles.length);
    sec.hidden = this.pendingFiles.length === 0;
    startBtn.disabled = this.isRunning || this.pendingFiles.length === 0;

    list.innerHTML = this.pendingFiles
      .map(
        (f, idx) => `
        <div class="ocr-queue-item">
          <div class="ocr-queue-meta">
            <strong>${escapeHtml(f.name)}</strong>
            <span>${formatSize(f.size)}</span>
          </div>
          <button type="button" class="mini-btn" data-remove-idx="${idx}" ${this.isRunning ? 'disabled' : ''}>Bỏ</button>
        </div>
      `
      )
      .join('');

    list.querySelectorAll('[data-remove-idx]').forEach((btn) => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.removeIdx);
        this.pendingFiles.splice(idx, 1);
        this._renderQueue();
      };
    });
  }

  async _runQueue() {
    if (this.isRunning || !this.pendingFiles.length || !this.subject) return;
    this.isRunning = true;

    const q = (id) => this.modal.querySelector(`#${id}`);
    const startBtn = q('ocrStartBtn');
    const pauseBtn = q('ocrPauseBtn');
    const cancelBtn = q('ocrCancelBtn');
    const progBox = q('ocrProgressBox');
    const progLabel = q('ocrProgressLabel');
    const progPct = q('ocrProgressPct');
    const progFill = q('ocrProgressFill');
    const progSub = q('ocrProgressSub');

    startBtn.disabled = true;
    pauseBtn.hidden = false;
    pauseBtn.textContent = 'Tạm dừng';
    cancelBtn.hidden = false;
    progBox.hidden = false;

    const autoSend = q('ocrAutoSendCheck').checked;
    const profile = q('ocrProfileSelect').value || 'fast';
    const documentType = q('ocrDocTypeSelect').value || 'textbook';
    const target = resolveSubjectNotebook(this.subject);

    const filesToProcess = [...this.pendingFiles];
    this.pendingFiles = [];
    this._renderQueue();

    try {
      for (let i = 0; i < filesToProcess.length; i++) {
        const file = filesToProcess[i];
        progLabel.textContent = `(${i + 1}/${filesToProcess.length}) ${file.name}`;
        progPct.textContent = '0%';
        progFill.style.width = '0%';
        progSub.textContent = 'Đang kiểm tra định dạng PDF...';

        const result = await this.pipeline.processPdfFile({
          file,
          subjectId: this.subject.id,
          notebookId: target.valid ? target.notebookId : null,
          notebookUrl: target.valid ? target.canonicalUrl : null,
          options: { profile, documentType },
          onStatus: (msg) => {
            progSub.textContent = msg;
          },
          onProgress: (p) => {
            const pct = p.totalPages > 0 ? Math.round((p.pageNum / p.totalPages) * 100) : 0;
            progPct.textContent = `${pct}%`;
            progFill.style.width = `${pct}%`;
            progSub.textContent = p.skippedFromCheckpoint
              ? `Trang ${p.pageNum}/${p.totalPages} — Phục hồi từ checkpoint (${p.classification})`
              : `Trang ${p.pageNum}/${p.totalPages} — ${p.classification}${p.failedCount ? ` · ${p.failedCount} trang lỗi` : ''}`;
          },
        });

        if (result.exceedsNotebookLmLimit) {
          this._toast(`"${result.document.outputFilename}" vượt ngưỡng an toàn NotebookLM — hãy dùng tùy chọn tách phần Markdown.`);
        }

        if (autoSend && target.valid) {
          progSub.textContent = 'Đang gửi bản Markdown sang NotebookLM...';
          const syncRes = await syncDocumentToNotebookLM({
            documentRecord: result.document,
            subject: this.subject,
          });
          this._toast(syncRes.message);
        } else {
          this._toast(`Đã tạo ${result.document.outputFilename} (lưu cục bộ dạng Markdown).`);
        }

        await this._renderSavedList();
      }
    } catch (err) {
      this._toast(err?.message || 'Quá trình OCR đã dừng.');
      await this._renderSavedList();
    } finally {
      this.isRunning = false;
      pauseBtn.hidden = true;
      cancelBtn.hidden = true;
      progBox.hidden = true;
      this._renderQueue();
    }
  }

  async _renderSavedList() {
    const wrap = this.modal.querySelector('#ocrSavedList');
    if (!this.subject) return;
    const docs = await ocrStorage.listDocumentsBySubject(this.subject.id);

    if (!docs.length) {
      wrap.innerHTML = '<div class="ocr-empty">Chưa có tài liệu Markdown OCR nào trong môn này.</div>';
      return;
    }

    wrap.innerHTML = docs
      .map((d) => {
        const syncLbl = STATUS_LABELS[d.syncStatus] || d.syncStatus;
        const reviewNote = d.needsReviewCount > 0 ? ` · ${d.needsReviewCount} mục cần đối chiếu` : '';
        const failedNote = d.failedPages?.length ? ` · ${d.failedPages.length} trang lỗi` : '';
        const errHtml = d.syncError
          ? `<div class="ocr-doc-err">${escapeHtml(d.syncError)}</div>`
          : '';
        return `
          <div class="ocr-doc-card" data-doc-id="${escapeHtml(d.documentId)}">
            <div class="ocr-doc-top">
              <strong>${escapeHtml(d.outputFilename)}</strong>
              <span class="ocr-status-pill is-${escapeHtml(String(d.syncStatus).toLowerCase())}">${escapeHtml(syncLbl)}</span>
            </div>
            <div class="ocr-doc-meta">
              ${d.completedPages}/${d.totalPages} trang · v${d.version || 1}${reviewNote}${failedNote}
            </div>
            ${errHtml}
            <div class="ocr-doc-actions">
              <button type="button" class="mini-btn" data-act="view">Xem Markdown</button>
              <button type="button" class="mini-btn" data-act="sync">Gửi NotebookLM</button>
              <button type="button" class="mini-btn" data-act="download">Tải .md</button>
              ${d.failedPages?.length ? '<button type="button" class="mini-btn" data-act="retry">Thử lại trang lỗi</button>' : ''}
              ${d.needsReviewCount > 0 ? '<button type="button" class="mini-btn" data-act="review">Xem mục cần kiểm</button>' : ''}
              <button type="button" class="mini-btn" data-act="delete">Xóa cục bộ</button>
            </div>
          </div>
        `;
      })
      .join('');

    wrap.querySelectorAll('.ocr-doc-card').forEach((card) => {
      const docId = card.dataset.docId;
      const doc = docs.find((x) => x.documentId === docId);
      if (!doc) return;

      card.querySelector('[data-act="view"]').onclick = () => this._showPreview(doc, false);
      const revBtn = card.querySelector('[data-act="review"]');
      if (revBtn) revBtn.onclick = () => this._showPreview(doc, true);
      const retryBtn = card.querySelector('[data-act="retry"]');
      if (retryBtn) {
        retryBtn.onclick = () => this._retryFailedPages(doc);
      }

      card.querySelector('[data-act="download"]').onclick = () => {
        const parts = splitMarkdownByPageLimit(doc.markdown);
        if (parts.length > 1) {
          parts.forEach((part, idx) => {
            const name = doc.outputFilename.replace(/\.md$/i, ` - Phan ${idx + 1}.md`);
            downloadMarkdownFile(name, part);
          });
          this._toast(`Tài liệu lớn đã được tách thành ${parts.length} phần Markdown.`);
        } else {
          downloadMarkdownFile(doc.outputFilename, doc.markdown);
        }
      };

      card.querySelector('[data-act="sync"]').onclick = async () => {
        try {
          const res = await syncDocumentToNotebookLM({
            documentRecord: doc,
            subject: this.subject,
          });
          this._toast(res.message);
          if (res.mode === 'safe-fallback' && res.target?.canonicalUrl) {
            try {
              await navigator.clipboard.writeText(doc.markdown);
              this._toast('Đã sao chép Markdown & mở NotebookLM đích — dán vào mục "Văn bản đã sao chép".');
            } catch (_) {}
            window.open(res.target.canonicalUrl, '_blank', 'noopener,noreferrer');
          }
          await this._renderSavedList();
        } catch (err) {
          this._toast(err?.message || 'Không gửi được sang NotebookLM.');
        }
      };

      card.querySelector('[data-act="delete"]').onclick = async () => {
        if (!confirm(`Xóa bản Markdown cục bộ "${doc.outputFilename}" khỏi trình duyệt? (Không ảnh hưởng file gốc hay nguồn đã có trên NotebookLM.)`)) {
          return;
        }
        await ocrStorage.deleteDocument(doc.documentId);
        if (this.previewDocId === doc.documentId) {
          this.modal.querySelector('#ocrPreviewBox').hidden = true;
        }
        await this._renderSavedList();
        this._toast('Đã xóa bản Markdown cục bộ.');
      };
    });
  }

  async _retryFailedPages(doc) {
    if (this.isRunning || !doc?.failedPages?.length) return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.pdf,application/pdf';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      this.isRunning = true;
      const progBox = this.modal.querySelector('#ocrProgressBox');
      const progLabel = this.modal.querySelector('#ocrProgressLabel');
      const progPct = this.modal.querySelector('#ocrProgressPct');
      const progFill = this.modal.querySelector('#ocrProgressFill');
      const progSub = this.modal.querySelector('#ocrProgressSub');
      progBox.hidden = false;
      progLabel.textContent = `Thử lại ${doc.failedPages.length} trang lỗi — ${file.name}`;
      try {
        await this.pipeline.processPdfFile({
          file,
          subjectId: this.subject.id,
          notebookId: doc.notebookId,
          notebookUrl: doc.notebookUrl,
          retryPageNumbers: doc.failedPages,
          onStatus: (m) => { progSub.textContent = m; },
          onProgress: (p) => {
            const pct = p.totalPages > 0 ? Math.round((p.pageNum / p.totalPages) * 100) : 0;
            progPct.textContent = `${pct}%`;
            progFill.style.width = `${pct}%`;
          },
        });
        this._toast('Đã chạy lại các trang lỗi và cập nhật bản Markdown.');
      } catch (err) {
        this._toast(err?.message || 'Không thể thử lại các trang lỗi.');
      } finally {
        this.isRunning = false;
        progBox.hidden = true;
        await this._renderSavedList();
      }
    };
    input.click();
  }

  _showPreview(doc, onlyNeedsReview) {
    const box = this.modal.querySelector('#ocrPreviewBox');
    const title = this.modal.querySelector('#ocrPreviewTitle');
    const pre = this.modal.querySelector('#ocrPreviewContent');
    this.previewDocId = doc.documentId;

    if (onlyNeedsReview) {
      const blocks = doc.markdown.match(/> \[!NEEDS_REVIEW\][\s\S]*?(?=\n\n|$)/g) || [];
      title.textContent = `${doc.outputFilename} — ${blocks.length} mục cần đối chiếu`;
      pre.textContent = blocks.length ? blocks.join('\n\n---\n\n') : 'Không có mục [!NEEDS_REVIEW].';
    } else {
      title.textContent = doc.outputFilename;
      pre.textContent = doc.markdown;
    }
    box.hidden = false;
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

export const ocrModal = new OcrModalController();
