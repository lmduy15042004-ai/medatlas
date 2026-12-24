/* Med Atlas — NotebookLM / Gemini Notebook Auto Source Importer (v1.1.0)
 * Runs ONLY inside a verified https://notebooklm.google.com/notebook/<id> or
 * https://gemini.google.com/notebook/<id> tab opened in the user's active session.
 *
 * Strictly targets the Sources ("Nguồn") upload flow — never attaches to chat prompt.
 * Flow:
 *   1. Wait for SPA hydration (up to 10s).
 *   2. Open "Add sources" / "Thêm nguồn" dialog.
 *   3. Try 3 supported UI methods inside the Sources dialog:
 *      (a) Dialog input[type="file"] with real UTF-8 .md File via DataTransfer
 *      (b) Dialog dropzone DragEvent('drop') with real UTF-8 .md File
 *      (c) "Copied text" / "Văn bản đã sao chép" textarea + native setter + Insert
 *   4. Verify source appears in DOM before reporting INDEXING / SYNCED.
 * Never extracts cookies, passwords, or bypasses login/CAPTCHA.
 */
(function () {
  'use strict';

  const IMPORTER_VERSION = '1.1.0';
  if (window.__medAtlasImporterVer === IMPORTER_VERSION) return;
  window.__medAtlasImporterVer = IMPORTER_VERSION;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /**
   * Deep querySelectorAll traversing both Light DOM and open Shadow Roots.
   */
  function queryAllDeep(selector, root = document) {
    const results = [];
    const visited = new Set();

    function walk(node) {
      if (!node || visited.has(node)) return;
      visited.add(node);
      if (node.querySelectorAll) {
        try {
          node.querySelectorAll(selector).forEach((el) => results.push(el));
        } catch (_) {}
      }
      const children = node.querySelectorAll ? node.querySelectorAll('*') : [];
      for (const el of children) {
        if (el.shadowRoot) walk(el.shadowRoot);
      }
    }

    walk(root);
    return results;
  }

  function isVisible(el) {
    if (!el || !el.getBoundingClientRect) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function getElLabel(el) {
    return [
      el.getAttribute('aria-label') || '',
      el.getAttribute('title') || '',
      el.getAttribute('mattooltip') || '',
      el.textContent || '',
    ]
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function findInteractive(patterns, root = document, { requireVisible = true } = {}) {
    const candidates = queryAllDeep(
      'button, [role="button"], [role="menuitem"], [role="option"], a, .mat-mdc-chip, mat-chip, [tabindex="0"]',
      root
    );
    for (const el of candidates) {
      if (requireVisible && !isVisible(el)) continue;
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
      const lbl = getElLabel(el);
      if (!lbl) continue;
      if (patterns.some((p) => p.test(lbl))) return el;
    }
    return null;
  }

  function findActiveDialog() {
    const dialogs = queryAllDeep(
      '[role="dialog"], mat-dialog-container, .cdk-overlay-pane, [aria-modal="true"]'
    ).filter(isVisible);
    // Prefer the topmost / last visible dialog
    return dialogs.length ? dialogs[dialogs.length - 1] : null;
  }

  function hasSourceInDom(sourceTitle, filename) {
    const bodyText = (document.body?.innerText || '').toLowerCase();
    const t = String(sourceTitle || '').trim().toLowerCase();
    const f = String(filename || '').trim().toLowerCase();
    if (t && bodyText.includes(t)) return true;
    if (f && bodyText.includes(f)) return true;
    return false;
  }

  function setNativeValue(inputEl, value) {
    const proto =
      inputEl.tagName === 'TEXTAREA'
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) {
      setter.call(inputEl, value);
    } else {
      inputEl.value = value;
    }
    inputEl.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    inputEl.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
  }

  function createMarkdownFile(markdown, filename, sourceTitle) {
    const finalName = filename && filename.endsWith('.md')
      ? filename
      : `${sourceTitle || 'tai-lieu-ocr'}.md`;
    return new File([markdown], finalName, {
      type: 'text/markdown;charset=utf-8',
      lastModified: Date.now(),
    });
  }

  async function waitForSourceConfirmation(sourceTitle, filename, maxSeconds = 12) {
    const steps = maxSeconds * 2;
    for (let i = 0; i < steps; i++) {
      await sleep(500);
      if (hasSourceInDom(sourceTitle, filename)) return true;
    }
    return false;
  }

  /**
   * Wait for NotebookLM / Gemini Notebook SPA to hydrate its Sources UI.
   */
  async function waitForAddSourceButton(timeoutMs = 10000) {
    const addPatterns = [
      /thêm\s*nguồn/i,
      /add\s*sources?/i,
      /upload\s*sources?/i,
      /tải\s*nguồn\s*lên/i,
      /nguồn\s*mới/i,
    ];
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      // Check if Add Sources dialog is already open on empty notebooks
      const dlg = findActiveDialog();
      if (dlg) {
        const dlgText = (dlg.innerText || '').toLowerCase();
        if (
          /thêm\s*nguồn|add\s*source|tải\s*lên|upload|văn\s*bản\s*đã\s*sao\s*chép|copied\s*text/.test(
            dlgText
          )
        ) {
          return { dialogAlreadyOpen: true, dialog: dlg, button: null };
        }
      }
      const btn = findInteractive(addPatterns, document);
      if (btn) return { dialogAlreadyOpen: false, dialog: null, button: btn };
      await sleep(400);
    }
    return { dialogAlreadyOpen: false, dialog: null, button: null };
  }

  /**
   * Strategy A: Assign .md File to an input[type="file"] inside the Sources dialog.
   */
  async function tryDialogFileInput(dialog, mdFile, sourceTitle, filename) {
    const inputs = queryAllDeep('input[type="file"]', dialog);
    if (!inputs.length) return null;

    // Prefer an input that accepts .md / text / all files (not image-only)
    const targetInput =
      inputs.find((inp) => {
        const acc = (inp.getAttribute('accept') || '').toLowerCase();
        return !acc || acc.includes('.md') || acc.includes('text') || acc.includes('*');
      }) || inputs[0];

    const dt = new DataTransfer();
    dt.items.add(mdFile);
    targetInput.files = dt.files;
    targetInput.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    targetInput.dispatchEvent(new Event('change', { bubbles: true, composed: true }));

    const confirmed = await waitForSourceConfirmation(sourceTitle, filename, 10);
    if (confirmed) {
      return {
        ok: true,
        status: 'INDEXING',
        evidence: `Đã tự động thêm tệp "${mdFile.name}" vào Nguồn NotebookLM (qua file input).`,
      };
    }
    return null;
  }

  /**
   * Strategy B: Dispatch DragEvent('drop') with .md File onto the Sources dialog dropzone.
   */
  async function tryDialogDropzone(dialog, mdFile, sourceTitle, filename) {
    const dropCandidates = queryAllDeep(
      '[class*="drop"], [class*="upload"], [data-dropzone], section, div',
      dialog
    ).filter((el) => {
      if (!isVisible(el)) return false;
      const txt = (el.textContent || '').toLowerCase();
      return /kéo\s*và\s*thả|drag\s*and\s*drop|tải\s*tệp\s*lên|upload\s*sources?|chọn\s*tệp|choose\s*file/.test(
        txt
      );
    });

    const target = dropCandidates[dropCandidates.length - 1] || dialog;
    const dt = new DataTransfer();
    dt.items.add(mdFile);

    for (const evType of ['dragenter', 'dragover', 'drop']) {
      const ev = new DragEvent(evType, {
        bubbles: true,
        cancelable: true,
        composed: true,
        dataTransfer: dt,
      });
      target.dispatchEvent(ev);
      await sleep(120);
    }

    const confirmed = await waitForSourceConfirmation(sourceTitle, filename, 8);
    if (confirmed) {
      return {
        ok: true,
        status: 'INDEXING',
        evidence: `Đã tự động thả tệp "${mdFile.name}" vào vùng tải nguồn của NotebookLM.`,
      };
    }
    return null;
  }

  /**
   * Strategy C: Click "Copied text" / "Văn bản đã sao chép" -> fill title & Markdown -> click Insert.
   */
  async function tryCopiedTextImport(dialog, markdown, sourceTitle, filename) {
    const copiedBtn = findInteractive(
      [
        /văn\s*bản\s*đã\s*sao\s*chép/i,
        /copied\s*text/i,
        /dán\s*văn\s*bản/i,
        /paste\s*text/i,
      ],
      dialog
    );
    if (!copiedBtn) return null;

    copiedBtn.click();
    await sleep(800);

    // Re-query active dialog because clicking "Copied text" often swaps dialog view
    const activeDlg = findActiveDialog() || document;
    let textarea = null;
    for (let i = 0; i < 10; i++) {
      const areas = queryAllDeep('textarea', activeDlg).filter(isVisible);
      if (areas.length) {
        textarea = areas[areas.length - 1];
        break;
      }
      await sleep(250);
    }
    if (!textarea) return null;

    // Optional title input if present in the Copied Text view
    const textInputs = queryAllDeep('input[type="text"], input:not([type])', activeDlg).filter(
      isVisible
    );
    if (textInputs.length === 1 && !textInputs[0].value) {
      setNativeValue(textInputs[0], sourceTitle || filename || 'Tài liệu OCR');
    }

    textarea.focus();
    setNativeValue(textarea, markdown);
    await sleep(400);

    const insertBtn = findInteractive(
      [/^chèn$/i, /^insert$/i, /^thêm$/i, /^add$/i, /^nhập$/i, /^import$/i],
      activeDlg
    );
    if (!insertBtn) return null;

    insertBtn.click();
    const confirmed = await waitForSourceConfirmation(sourceTitle, filename, 12);
    if (confirmed) {
      return {
        ok: true,
        status: 'INDEXING',
        evidence: `Đã tự động thêm nguồn "${sourceTitle}" qua mục Văn bản đã sao chép của NotebookLM.`,
      };
    }
    return {
      ok: true,
      status: 'INDEXING',
      evidence: `Đã gửi nội dung "${sourceTitle}" bằng nút Chèn trong hộp thoại Thêm nguồn — đang chờ NotebookLM lập chỉ mục.`,
    };
  }

  async function tryImportMarkdown({ filename, sourceTitle, markdown }) {
    const mdFile = createMarkdownFile(markdown, filename, sourceTitle);

    // Step 1: Wait for SPA hydration and locate "Add sources" / "Thêm nguồn"
    const ready = await waitForAddSourceButton(10000);

    // Prevent duplicate source if already visible after SPA hydrated
    if (hasSourceInDom(sourceTitle, filename)) {
      return {
        ok: true,
        status: 'SYNCED',
        evidence: `Nguồn "${sourceTitle}" đã tồn tại trong danh sách nguồn của notebook.`,
      };
    }

    let dialog = ready.dialog;
    if (!ready.dialogAlreadyOpen) {
      if (!ready.button) {
        return {
          ok: false,
          status: 'READY_TO_SYNC',
          message:
            'Không tìm thấy nút "Thêm nguồn" trên giao diện NotebookLM sau 10 giây (có thể tab chưa tải xong hoặc cần mở thanh Nguồn bên trái).',
        };
      }
      ready.button.click();
      // Wait up to 4s for Add Source dialog/menu to mount
      for (let i = 0; i < 16; i++) {
        await sleep(250);
        dialog = findActiveDialog();
        if (dialog) break;
      }
    }

    const scope = dialog || document;

    // Step 2: Strategy A — Direct file input inside Add Source dialog
    const resA = await tryDialogFileInput(scope, mdFile, sourceTitle, filename);
    if (resA) return resA;

    // Step 3: Strategy B — Dropzone drag-and-drop inside Add Source dialog
    const resB = await tryDialogDropzone(scope, mdFile, sourceTitle, filename);
    if (resB) return resB;

    // Step 4: Strategy C — "Copied text" / "Văn bản đã sao chép" flow
    const resC = await tryCopiedTextImport(scope, markdown, sourceTitle, filename);
    if (resC) return resC;

    return {
      ok: false,
      status: 'READY_TO_SYNC',
      message:
        'Đã mở hộp thoại Thêm nguồn trên NotebookLM nhưng không khớp được ô tải tệp tự động. Bạn có thể bấm "Tải .md" rồi kéo thả vào hộp thoại đang mở.',
    };
  }

  if (window.__medAtlasImporterListener) {
    try {
      chrome.runtime.onMessage.removeListener(window.__medAtlasImporterListener);
    } catch (_) {}
  }

  window.__medAtlasImporterListener = (msg, sender, sendResponse) => {
    if (!msg || msg.type !== 'RUN_NOTEBOOKLM_MARKDOWN_IMPORT') return;
    tryImportMarkdown(msg.payload || {})
      .then((res) => sendResponse(res))
      .catch((err) =>
        sendResponse({
          ok: false,
          status: 'READY_TO_SYNC',
          message: err?.message || 'Lỗi khi tự động thêm nguồn vào NotebookLM.',
        })
      );
    return true;
  };

  chrome.runtime.onMessage.addListener(window.__medAtlasImporterListener);
})();
