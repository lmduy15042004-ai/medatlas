/* Med Atlas — NotebookLM Bridge Background Service Worker (Manifest V3)
 * Opens/focuses verified target NotebookLM tab and runs supported UI importer.
 * Zero cookie extraction, zero password access, zero unofficial API calls.
 */

const ALLOWED_HOSTS = new Set(['notebooklm.google.com', 'gemini.google.com']);

function verifyTargetUrl(rawUrl, expectedNotebookId) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' || !ALLOWED_HOSTS.has(u.hostname)) return false;
    return u.pathname.includes(`/notebook/${expectedNotebookId}`);
  } catch (_) {
    return false;
  }
}

function waitForTabComplete(tabId, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(onUpdated);
      reject(new Error('Tab NotebookLM tải quá lâu (timeout).'));
    }, timeoutMs);

    function onUpdated(updatedId, info) {
      if (updatedId === tabId && info.status === 'complete') {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(onUpdated);
        resolve();
      }
    }

    chrome.tabs.get(tabId, (tab) => {
      if (chrome.runtime.lastError) {
        clearTimeout(timer);
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (tab && tab.status === 'complete') {
        clearTimeout(timer);
        resolve();
      } else {
        chrome.tabs.onUpdated.addListener(onUpdated);
      }
    });
  });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== 'MEDATLAS_IMPORT_MARKDOWN') return;

  (async () => {
    const payload = message.payload || {};
    const { notebookUrl, notebookId, filename, sourceTitle, markdown } = payload;

    if (!notebookUrl || !notebookId || !markdown) {
      sendResponse({ ok: false, status: 'FAILED', message: 'Thiếu dữ liệu Markdown hoặc Notebook ID.' });
      return;
    }
    if (!verifyTargetUrl(notebookUrl, notebookId)) {
      sendResponse({ ok: false, status: 'FAILED', message: 'URL NotebookLM đích không hợp lệ hoặc sai domain chính thức.' });
      return;
    }

    // Reuse already-open tab for this notebook or open a new tab using existing user session
    const tabs = await chrome.tabs.query({ url: [`https://notebooklm.google.com/notebook/${notebookId}*`, `https://gemini.google.com/notebook/${notebookId}*`] });
    let targetTab = tabs && tabs.length ? tabs[0] : null;

    if (targetTab) {
      await chrome.tabs.update(targetTab.id, { active: true });
    } else {
      targetTab = await chrome.tabs.create({ url: notebookUrl, active: true });
    }

    await waitForTabComplete(targetTab.id);

    // Re-verify final URL after any Google redirects (e.g., login screen)
    const refreshed = await chrome.tabs.get(targetTab.id);
    if (!verifyTargetUrl(refreshed.url || '', notebookId)) {
      sendResponse({
        ok: false,
        status: 'READY_TO_SYNC',
        message: 'Vui lòng đăng nhập tài khoản Google trên tab NotebookLM vừa mở, sau đó bấm "Gửi NotebookLM" lại.',
      });
      return;
    }

    // Inject supported UI importer into the verified notebook tab
    const results = await chrome.scripting.executeScript({
      target: { tabId: targetTab.id },
      files: ['notebooklm-importer.js'],
    });

    if (!results || !results.length) {
      sendResponse({ ok: false, status: 'FAILED', message: 'Không thể khởi chạy trình nhập nguồn trên tab NotebookLM.' });
      return;
    }

    const importRes = await chrome.tabs.sendMessage(targetTab.id, {
      type: 'RUN_NOTEBOOKLM_MARKDOWN_IMPORT',
      payload: { filename, sourceTitle, markdown, notebookId },
    });

    sendResponse(
      importRes || {
        ok: false,
        status: 'READY_TO_SYNC',
        message: 'Không nhận được xác nhận từ giao diện NotebookLM.',
      }
    );
  })().catch((err) => {
    sendResponse({
      ok: false,
      status: 'READY_TO_SYNC',
      message: err?.message || 'Lỗi không xác định khi chuyển Markdown sang NotebookLM.',
    });
  });

  return true; // keep async message channel open
});
