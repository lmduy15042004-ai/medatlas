/* Med Atlas Hub <-> Extension Bridge Content Script
 * Strictly validates message origin & channel. Never accesses cookies or tokens.
 */
(function () {
  'use strict';

  const CHANNEL = 'MEDATLAS_NOTEBOOKLM_BRIDGE_V1';
  const BRIDGE_VERSION = '1.1.0';
  const ALLOWED_ORIGINS = new Set([
    'https://lmduy15042004-ai.github.io',
    'http://localhost:8000',
    'http://127.0.0.1:8000',
  ]);

  function isOriginAllowed(origin) {
    if (ALLOWED_ORIGINS.has(origin)) return true;
    return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin || '');
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    if (!isOriginAllowed(event.origin)) return;
    const msg = event.data;
    if (!msg || msg.channel !== CHANNEL) return;

    if (msg.type === 'PING') {
      window.postMessage(
        {
          channel: CHANNEL,
          type: 'PONG',
          reqId: msg.reqId,
          version: BRIDGE_VERSION,
          capabilities: ['import_markdown', 'auto_add_source'],
        },
        event.origin
      );
      return;
    }

    if (msg.type === 'IMPORT_MARKDOWN') {
      chrome.runtime.sendMessage(
        {
          type: 'MEDATLAS_IMPORT_MARKDOWN',
          payload: msg.payload,
        },
        (response) => {
          const err = chrome.runtime.lastError;
          window.postMessage(
            {
              channel: CHANNEL,
              type: 'IMPORT_RESULT',
              reqId: msg.reqId,
              ok: Boolean(!err && response && response.ok),
              status: response?.status || 'FAILED',
              evidence: response?.evidence || '',
              message: err?.message || response?.message || 'Không nhận được phản hồi từ cầu nối.',
            },
            event.origin
          );
        }
      );
    }
  });
})();
