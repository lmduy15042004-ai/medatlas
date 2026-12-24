/* ==========================================================================
   Med Atlas Hub — Lazy OCR Loader (Zero initial overhead on bookshelf load)
   ========================================================================== */
(function (global) {
  'use strict';

  let cssLoaded = false;
  let modalPromise = null;

  function ensureOcrStyles() {
    if (cssLoaded) return;
    cssLoaded = true;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'assets/css/ocr-studio.css?v=1';
    document.head.appendChild(link);
  }

  async function openOcrForCurrentSubject() {
    const subject = global.MedAtlasApp?.getState?.().currentSubject;
    if (!subject) return;
    ensureOcrStyles();
    if (!modalPromise) {
      modalPromise = import('./ocr/ocr-modal.js?v=1');
    }
    const mod = await modalPromise;
    await mod.ocrModal.open(subject);
  }

  function bindTrigger() {
    const btn = document.getElementById('spreadOcrBtn');
    if (!btn || btn.dataset.ocrBound) return;
    btn.dataset.ocrBound = '1';
    btn.addEventListener('click', () => {
      openOcrForCurrentSubject().catch((err) => {
        console.error('[MedAtlasOCR] Lazy-load error:', err);
        const toast = document.getElementById('smartToast');
        if (toast) {
          toast.textContent = 'Không tải được module OCR. Vui lòng thử lại.';
          toast.classList.add('is-visible');
          setTimeout(() => toast.classList.remove('is-visible'), 3000);
        }
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindTrigger);
  } else {
    bindTrigger();
  }

  global.MedAtlasOcrLoader = { openOcrForCurrentSubject };
})(window);
