/* Med Atlas — NotebookLM Supported UI Importer
 * Runs ONLY inside a verified https://notebooklm.google.com/notebook/<id> or
 * https://gemini.google.com/notebook/<id> tab opened in the user's active session.
 *
 * Uses supported file-input (.md) or "Copied text" UI controls.
 * Verifies the new source title appears in the DOM before reporting SYNCED/INDEXING.
 * Never bypasses login, CAPTCHA, or browser security controls.
 */
(function () {
  'use strict';

  if (window.__medAtlasImporterBound) return;
  window.__medAtlasImporterBound = true;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function findByText(selector, patterns) {
    const els = Array.from(document.querySelectorAll(selector));
    for (const el of els) {
      const txt = (el.textContent || el.getAttribute('aria-label') || '').trim().toLowerCase();
      if (!txt) continue;
      if (patterns.some((p) => p.test(txt))) return el;
    }
    return null;
  }

  function hasSourceInDom(sourceTitle) {
    const needle = String(sourceTitle || '').trim().toLowerCase();
    if (!needle) return false;
    const bodyText = (document.body?.innerText || '').toLowerCase();
    return bodyText.includes(needle);
  }

  async function tryImportMarkdown({ filename, sourceTitle, markdown }) {
    // Prevent duplicate source if exact title already visible in this notebook
    if (hasSourceInDom(sourceTitle)) {
      return {
        ok: true,
        status: 'SYNCED',
        evidence: `Nguồn "${sourceTitle}" đã tồn tại trong danh sách nguồn của notebook.`,
      };
    }

    // Step 1: Click "Add source" / "Thêm nguồn" if upload dialog is not already open
    let fileInput = document.querySelector('input[type="file"]');
    if (!fileInput) {
      const addBtn = findByText('button, [role="button"]', [
        /add\s*source/i,
        /thêm\s*nguồn/i,
        /upload\s*source/i,
      ]);
      if (addBtn) {
        addBtn.click();
        await sleep(900);
      }
      fileInput = document.querySelector('input[type="file"]');
    }

    // Step 2: Prefer uploading a real UTF-8 .md File via DataTransfer on the supported file input
    if (fileInput) {
      const mdFile = new File([markdown], filename || `${sourceTitle}.md`, {
        type: 'text/markdown;charset=utf-8',
      });
      const dt = new DataTransfer();
      dt.items.add(mdFile);
      fileInput.files = dt.files;
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      fileInput.dispatchEvent(new Event('input', { bubbles: true }));

      // Wait up to 8s for NotebookLM UI to show the newly added source
      for (let i = 0; i < 16; i++) {
        await sleep(500);
        if (hasSourceInDom(sourceTitle) || hasSourceInDom(filename)) {
          return {
            ok: true,
            status: 'INDEXING',
            evidence: `Đã tải tệp "${filename}" qua giao diện NotebookLM và thấy nguồn xuất hiện trong danh sách.`,
          };
        }
      }
      return {
        ok: false,
        status: 'READY_TO_SYNC',
        message: 'Đã chuyển tệp Markdown vào ô tải lên của NotebookLM — hãy kiểm tra xác nhận trên tab NotebookLM.',
      };
    }

    // Step 3: Fallback to "Copied text" / "Văn bản đã sao chép" option in NotebookLM dialog
    const copiedTextBtn = findByText('button, [role="button"], [role="menuitem"]', [
      /copied\s*text/i,
      /văn\s*bản\s*đã\s*sao\s*chép/i,
      /paste\s*text/i,
    ]);
    if (copiedTextBtn) {
      copiedTextBtn.click();
      await sleep(700);
      const textarea = document.querySelector('textarea');
      if (textarea) {
        textarea.focus();
        textarea.value = markdown;
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
        await sleep(300);
        const insertBtn = findByText('button', [/^insert$/i, /^chèn$/i, /^add$/i, /^thêm$/i]);
        if (insertBtn && !insertBtn.disabled) {
          insertBtn.click();
          for (let i = 0; i < 14; i++) {
            await sleep(500);
            if (hasSourceInDom(sourceTitle)) {
              return {
                ok: true,
                status: 'INDEXING',
                evidence: `Đã chèn văn bản Markdown "${sourceTitle}" qua hộp thoại NotebookLM.`,
              };
            }
          }
        }
      }
    }

    return {
      ok: false,
      status: 'READY_TO_SYNC',
      message: 'Giao diện NotebookLM hiện yêu cầu thao tác xác nhận thủ công. Bạn có thể bấm Sao chép hoặc Tải .md trong Med Atlas Hub để hoàn tất.',
    };
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || msg.type !== 'RUN_NOTEBOOKLM_MARKDOWN_IMPORT') return;
    tryImportMarkdown(msg.payload || {})
      .then((res) => sendResponse(res))
      .catch((err) =>
        sendResponse({
          ok: false,
          status: 'READY_TO_SYNC',
          message: err?.message || 'Lỗi khi tương tác với giao diện NotebookLM.',
        })
      );
    return true;
  });
})();
