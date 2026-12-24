/**
 * Med Atlas Hub — NotebookLM Integration Bridge (Phase 10)
 *
 * Implements:
 * - Target notebook resolution via MedAtlasStore.getNotebookLink(subject)
 * - Strict official domain & notebook ID validation
 * - Source deduplication by (notebookId, documentId, contentHash)
 * - Option B: Chrome/Edge Manifest V3 Browser Extension Bridge via window.postMessage
 * - Option C: Honest Safe Fallback (never falsely reports SYNCED)
 * - Offline queue & safe retry without duplicate upload (T11)
 */

import { ocrStorage, OCR_STATES } from './ocr-storage.js';

const ALLOWED_NOTEBOOK_HOSTS = new Set([
  'notebooklm.google.com',
  'gemini.google.com',
]);

const BRIDGE_CHANNEL = 'MEDATLAS_NOTEBOOKLM_BRIDGE_V1';

/**
 * Parse and strictly validate an official NotebookLM / Gemini Notebook URL.
 * Rejects unofficial domains, javascript: URIs, or missing notebook IDs.
 */
export function parseOfficialNotebookUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { valid: false, reason: 'Môn học này chưa được gắn liên kết NotebookLM.' };
  }
  let u;
  try {
    u = new URL(rawUrl.trim());
  } catch (_) {
    return { valid: false, reason: 'Liên kết NotebookLM không đúng định dạng URL.' };
  }
  if (u.protocol !== 'https:') {
    return { valid: false, reason: 'Chỉ chấp nhận liên kết HTTPS chính thức.' };
  }
  if (!ALLOWED_NOTEBOOK_HOSTS.has(u.hostname)) {
    return {
      valid: false,
      reason: `Domain "${u.hostname}" không thuộc danh sách NotebookLM chính thức (notebooklm.google.com / gemini.google.com).`,
    };
  }
  const m = u.pathname.match(/^\/notebook\/([a-zA-Z0-9_-]{8,128})(?:\/|$)/);
  if (!m) {
    return {
      valid: false,
      reason: 'Không xác định được Notebook ID hợp lệ trong đường dẫn.',
    };
  }
  return {
    valid: true,
    host: u.hostname,
    notebookId: m[1],
    canonicalUrl: `https://${u.hostname}/notebook/${m[1]}`,
  };
}

/**
 * Resolve target notebook for the active subject using Med Atlas Store priority:
 * 1. User-configured link in MedAtlasStore.data.notebookLinks[subject.id]
 * 2. Default subject.notebookUrl from data/catalog.json
 * 3. Unlinked -> requires setup
 */
export function resolveSubjectNotebook(subject, store = null) {
  if (!subject || !subject.id) {
    return { configured: false, valid: false, reason: 'Chưa xác định môn học hiện tại.' };
  }
  const st = store || (typeof window !== 'undefined' ? window.MedAtlasStore : null);
  const linkObj = st && typeof st.getNotebookLink === 'function' ? st.getNotebookLink(subject) : null;
  const rawUrl = linkObj?.url || subject.notebookUrl || '';
  if (!rawUrl) {
    return {
      configured: false,
      valid: false,
      subjectId: subject.id,
      subjectTitle: subject.title || subject.id,
      reason: 'Môn học này chưa có liên kết NotebookLM. Hãy mở "Đồng bộ" để gắn liên kết trước.',
    };
  }
  const parsed = parseOfficialNotebookUrl(rawUrl);
  return {
    configured: true,
    subjectId: subject.id,
    subjectTitle: subject.title || subject.id,
    title: linkObj?.title || `NotebookLM · ${subject.title || subject.id}`,
    ...parsed,
  };
}

/**
 * Detect whether the optional Chrome/Edge MV3 Extension Bridge is installed and active.
 */
export function detectExtensionBridge(timeoutMs = 700) {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') {
      resolve({ available: false, version: null });
      return;
    }
    const reqId = `ping_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', onMsg);
      resolve({ available: false, version: null });
    }, timeoutMs);

    function onMsg(event) {
      if (event.source !== window) return;
      const d = event.data;
      if (!d || d.channel !== BRIDGE_CHANNEL || d.type !== 'PONG' || d.reqId !== reqId) return;
      settled = true;
      clearTimeout(timer);
      window.removeEventListener('message', onMsg);
      resolve({
        available: true,
        version: d.version || '1.0.0',
        capabilities: d.capabilities || ['import_markdown'],
      });
    }

    window.addEventListener('message', onMsg);
    window.postMessage({ channel: BRIDGE_CHANNEL, type: 'PING', reqId }, window.location.origin);
  });
}

/**
 * Send Markdown to NotebookLM via the installed MV3 Extension Bridge.
 */
function sendViaExtensionBridge(payload, timeoutMs = 45000) {
  return new Promise((resolve, reject) => {
    const reqId = `sync_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', onMsg);
      reject(new Error('Hết thời gian chờ phản hồi từ tiện ích cầu nối NotebookLM (timeout). Hãy kiểm tra tab NotebookLM trước khi thử lại để tránh trùng nguồn.'));
    }, timeoutMs);

    function onMsg(event) {
      if (event.source !== window) return;
      const d = event.data;
      if (!d || d.channel !== BRIDGE_CHANNEL || d.reqId !== reqId) return;
      if (d.type === 'IMPORT_RESULT') {
        settled = true;
        clearTimeout(timer);
        window.removeEventListener('message', onMsg);
        resolve(d);
      }
    }

    window.addEventListener('message', onMsg);
    window.postMessage(
      {
        channel: BRIDGE_CHANNEL,
        type: 'IMPORT_MARKDOWN',
        reqId,
        payload,
      },
      window.location.origin
    );
  });
}

/**
 * Check deduplication before syncing: prevents re-uploading identical Markdown version
 * to the same notebookId.
 */
export function checkDuplicateSync(docRecord, targetNotebookId) {
  if (!docRecord) return { isDuplicate: false };
  const alreadySentStatuses = new Set([
    OCR_STATES.SYNCED,
    OCR_STATES.INDEXING,
    OCR_STATES.VERIFIED,
  ]);
  if (
    docRecord.notebookId === targetNotebookId &&
    alreadySentStatuses.has(docRecord.syncStatus) &&
    docRecord.syncedAt
  ) {
    return {
      isDuplicate: true,
      reason: `Bản Markdown v${docRecord.version || 1} đã được gửi sang notebook này lúc ${new Date(docRecord.syncedAt).toLocaleString('vi-VN')}.`,
    };
  }
  return { isDuplicate: false };
}

/**
 * Unified sync orchestrator (Option B Extension Bridge -> Option C Safe Fallback).
 * Never fabricates SYNCED or VERIFIED without real evidence.
 */
export async function syncDocumentToNotebookLM({
  documentRecord,
  subject,
  forceResend = false,
  transportOverride = null,
}) {
  const target = resolveSubjectNotebook(subject);
  if (!target.valid) {
    throw new Error(target.reason || 'NotebookLM đích không hợp lệ.');
  }

  // Deduplication guard (Phase 10.4)
  if (!forceResend) {
    const dup = checkDuplicateSync(documentRecord, target.notebookId);
    if (dup.isDuplicate) {
      return {
        status: documentRecord.syncStatus,
        skippedDuplicate: true,
        message: dup.reason,
        target,
      };
    }
  }

  // Offline handling (T11): keep Markdown safely in IndexedDB & queue for retry
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const queued = await ocrStorage.saveDocument({
      ...documentRecord,
      notebookId: target.notebookId,
      notebookUrl: target.canonicalUrl,
      syncStatus: OCR_STATES.READY_TO_SYNC,
      syncError: 'Đang mất kết nối mạng — bản Markdown đã được giữ an toàn trong hàng đợi để gửi lại khi có mạng.',
    });
    return {
      status: OCR_STATES.READY_TO_SYNC,
      queuedOffline: true,
      document: queued,
      message: queued.syncError,
      target,
    };
  }

  // Mark SYNCING
  await ocrStorage.saveDocument({
    ...documentRecord,
    notebookId: target.notebookId,
    notebookUrl: target.canonicalUrl,
    syncStatus: OCR_STATES.SYNCING,
    syncError: '',
  });

  // Check Option B (Extension Bridge)
  const bridge = transportOverride
    ? { available: true, version: 'mock' }
    : await detectExtensionBridge();

  if (bridge.available) {
    try {
      const payload = {
        documentId: documentRecord.documentId,
        contentHash: documentRecord.contentHash,
        version: documentRecord.version || 1,
        filename: documentRecord.outputFilename,
        sourceTitle: documentRecord.outputFilename.replace(/\.md$/i, ''),
        markdown: documentRecord.markdown,
        notebookId: target.notebookId,
        notebookUrl: target.canonicalUrl,
        subjectId: subject.id,
      };

      const res = transportOverride
        ? await transportOverride(payload)
        : await sendViaExtensionBridge(payload);

      if (res && res.ok && (res.status === OCR_STATES.SYNCED || res.status === OCR_STATES.INDEXING || res.status === OCR_STATES.VERIFIED)) {
        const updated = await ocrStorage.saveDocument({
          ...documentRecord,
          notebookId: target.notebookId,
          notebookUrl: target.canonicalUrl,
          syncStatus: res.status,
          syncEvidence: res.evidence || 'Extension đã xác nhận nguồn xuất hiện trong danh sách nguồn NotebookLM.',
          syncError: '',
          syncedAt: new Date().toISOString(),
        });
        return {
          status: res.status,
          mode: 'extension-bridge',
          document: updated,
          message:
            res.status === OCR_STATES.INDEXING
              ? 'Đã gửi sang NotebookLM — Đang chờ NotebookLM lập chỉ mục.'
              : 'Đã gửi và xác nhận nguồn Markdown trong NotebookLM.',
          target,
        };
      }

      // Extension could not auto-complete (e.g. Google login required or UI changed)
      const fallbackDoc = await ocrStorage.saveDocument({
        ...documentRecord,
        notebookId: target.notebookId,
        notebookUrl: target.canonicalUrl,
        syncStatus: OCR_STATES.READY_TO_SYNC,
        syncError: res?.message || 'Cần thao tác xác nhận tối thiểu trên tab NotebookLM.',
      });
      return {
        status: OCR_STATES.READY_TO_SYNC,
        mode: 'extension-needs-action',
        document: fallbackDoc,
        message: fallbackDoc.syncError,
        target,
      };
    } catch (err) {
      const failedDoc = await ocrStorage.saveDocument({
        ...documentRecord,
        notebookId: target.notebookId,
        notebookUrl: target.canonicalUrl,
        syncStatus: OCR_STATES.READY_TO_SYNC,
        syncError: err?.message || 'Lỗi kết nối tiện ích cầu nối NotebookLM.',
      });
      return {
        status: OCR_STATES.READY_TO_SYNC,
        mode: 'error-queued',
        document: failedDoc,
        message: failedDoc.syncError,
        target,
      };
    }
  }

  // Option C — Honest Safe Fallback (Extension not installed / Mobile Safari)
  const fallbackDoc = await ocrStorage.saveDocument({
    ...documentRecord,
    notebookId: target.notebookId,
    notebookUrl: target.canonicalUrl,
    syncStatus: OCR_STATES.READY_TO_SYNC,
    syncError: '',
  });
  return {
    status: OCR_STATES.READY_TO_SYNC,
    mode: 'safe-fallback',
    document: fallbackDoc,
    message:
      'Chưa cài tiện ích cầu nối Chrome/Edge — Bản Markdown đã sẵn sàng (Chờ đồng bộ). Bạn có thể cài tiện ích 1 lần để tự động hóa hoặc sao chép/tải .md vào NotebookLM đích.',
    target,
  };
}
