/**
 * Med Atlas Hub — Sequential Client-Side PDF + Tesseract.js OCR Engine
 * Phases 2, 4, 5, 6, 12 (Zero-LLM-Token OCR, Markdown-Only, Sequential Memory Management)
 *
 * - Lazy-loads pinned PDF.js (4.4.168) and Tesseract.js (5.1.1) ONLY when OCR runs.
 * - Processes 1 page at a time: read -> classify -> render if needed -> OCR -> QC -> checkpoint -> release.
 * - Single reusable Tesseract worker (1 worker desktop & mobile).
 * - Never stores PDF binaries or full-page images.
 */

import {
  PAGE_CLASSES,
  validatePdfFile,
  computePdfFingerprint,
  classifyPage,
  detectSuspectedHandwriting,
  detectPrintedPageNumber,
} from './ocr-classifier.js';
import {
  buildPageMarkdown,
  assembleDocumentMarkdown,
  deduplicateTextLines,
  normalizeMedicalText,
} from './ocr-qc.js';
import { ocrStorage, OCR_STATES } from './ocr-storage.js';
import { hashStringHex } from './ocr-classifier.js';

const PDFJS_CDN = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.4.168/build/pdf.min.mjs';
const PDFJS_WORKER_CDN = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.4.168/build/pdf.worker.min.mjs';
const TESSERACT_CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.esm.min.js';

const TESSDATA_URLS = {
  fast: 'https://cdn.jsdelivr.net/gh/naptha/tessdata@gh-pages/4.0.0_fast',
  best: 'https://cdn.jsdelivr.net/gh/naptha/tessdata@gh-pages/4.0.0_best',
};

let pdfjsLibCache = null;
let tesseractCache = null;

function isMobileDevice() {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
}

async function loadPdfJs() {
  if (pdfjsLibCache) return pdfjsLibCache;
  const mod = await import(/* @vite-ignore */ PDFJS_CDN);
  const lib = mod.default || mod;
  if (lib.GlobalWorkerOptions) {
    lib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_CDN;
  }
  pdfjsLibCache = lib;
  return lib;
}

async function loadTesseract() {
  if (tesseractCache) return tesseractCache;
  const mod = await import(/* @vite-ignore */ TESSERACT_CDN);
  tesseractCache = mod.default || mod;
  return tesseractCache;
}

/**
 * Inspect PDF.js operator list for embedded raster images on a page.
 */
async function inspectPageImages(page, pdfjsLib) {
  let imageCount = 0;
  let fullPageImage = false;
  let imageCoverageRatio = 0;
  const detectedImages = [];

  try {
    const ops = await page.getOperatorList();
    const OPS = pdfjsLib.OPS || {};
    const imgOps = new Set(
      [OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageXObjectRepeat].filter(
        (v) => typeof v === 'number'
      )
    );
    for (let i = 0; i < ops.fnArray.length; i++) {
      if (imgOps.has(ops.fnArray[i])) {
        imageCount++;
      }
    }
    if (imageCount === 1) {
      // Heuristic: single large image on a scanned page
      imageCoverageRatio = 0.85;
      fullPageImage = true;
    } else if (imageCount > 1) {
      imageCoverageRatio = Math.min(0.9, imageCount * 0.28);
    }
  } catch (_) {
    // Graceful fallback if operator list cannot be parsed
  }

  return { imageCount, fullPageImage, imageCoverageRatio, detectedImages };
}

/**
 * Reconstruct readable lines from PDF.js textContent items sorted top-to-bottom, left-to-right.
 */
function textItemsToLines(items) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const positioned = items
    .filter((it) => it && typeof it.str === 'string' && it.str.length > 0)
    .map((it) => ({
      str: it.str,
      x: it.transform ? it.transform[4] : 0,
      y: it.transform ? it.transform[5] : 0,
      hasEOL: Boolean(it.hasEOL),
    }));

  // Group by Y coordinate bucket (~4pt tolerance)
  positioned.sort((a, b) => {
    if (Math.abs(b.y - a.y) > 4) return b.y - a.y;
    return a.x - b.x;
  });

  const lines = [];
  let currentY = null;
  let buf = [];
  for (const it of positioned) {
    if (currentY === null || Math.abs(it.y - currentY) <= 4) {
      currentY = currentY === null ? it.y : currentY;
      buf.push(it.str);
    } else {
      lines.push(buf.join(' ').replace(/[ \t]{2,}/g, ' ').trim());
      buf = [it.str];
      currentY = it.y;
    }
  }
  if (buf.length) {
    lines.push(buf.join(' ').replace(/[ \t]{2,}/g, ' ').trim());
  }
  return lines.filter(Boolean);
}

/**
 * Render a single PDF page onto a temporary canvas with device-safe pixel caps.
 * Caller MUST call releaseCanvas(canvas) immediately after OCR.
 */
async function renderPageToCanvas(page, { targetDpi = 250, grayscale = false } = {}) {
  const mobile = isMobileDevice();
  const effectiveDpi = mobile ? Math.min(targetDpi, 200) : Math.min(targetDpi, 300);
  const baseViewport = page.getViewport({ scale: 1.0 });
  let scale = effectiveDpi / 72;

  // Hard pixel budget to prevent OOM on iOS Safari / low-RAM laptops
  const maxDim = mobile ? 1800 : 2800;
  const maxPixels = mobile ? 3_200_000 : 7_500_000;
  const maxScaleByDim = Math.min(maxDim / Math.max(baseViewport.width, 1), maxDim / Math.max(baseViewport.height, 1));
  const maxScaleByArea = Math.sqrt(maxPixels / Math.max(baseViewport.width * baseViewport.height, 1));
  scale = Math.max(1.0, Math.min(scale, maxScaleByDim, maxScaleByArea));

  const viewport = page.getViewport({ scale });
  const width = Math.max(1, Math.floor(viewport.width));
  const height = Math.max(1, Math.floor(viewport.height));

  let canvas;
  let ctx;
  if (typeof OffscreenCanvas !== 'undefined') {
    canvas = new OffscreenCanvas(width, height);
    ctx = canvas.getContext('2d', { willReadFrequently: true });
  } else {
    canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    ctx = canvas.getContext('2d', { willReadFrequently: true });
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  await page.render({ canvasContext: ctx, viewport }).promise;

  // Compute blank ratio & optionally apply grayscale (T6 profile)
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;
  let whitePixels = 0;
  const step = 16; // sample every 4th pixel for fast blank estimation
  let sampled = 0;

  if (grayscale) {
    for (let i = 0; i < data.length; i += 4) {
      const lum = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
      data[i] = lum;
      data[i + 1] = lum;
      data[i + 2] = lum;
      if (i % step === 0) {
        sampled++;
        if (lum >= 246) whitePixels++;
      }
    }
    ctx.putImageData(imgData, 0, 0);
  } else {
    for (let i = 0; i < data.length; i += step) {
      sampled++;
      if (data[i] >= 246 && data[i + 1] >= 246 && data[i + 2] >= 246) {
        whitePixels++;
      }
    }
  }

  const blankCanvasRatio = sampled > 0 ? whitePixels / sampled : 0;
  return { canvas, width, height, blankCanvasRatio, effectiveDpi: Math.round(scale * 72) };
}

function releaseCanvas(canvas) {
  if (!canvas) return;
  try {
    const ctx = canvas.getContext && canvas.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    canvas.width = 0;
    canvas.height = 0;
  } catch (_) {}
}

export class OcrPipelineController {
  constructor() {
    this._paused = false;
    this._cancelled = false;
    this._pauseResolvers = [];
    this._worker = null;
    this._workerProfile = null;
  }

  pause() {
    this._paused = true;
  }

  resume() {
    this._paused = false;
    while (this._pauseResolvers.length > 0) {
      const r = this._pauseResolvers.shift();
      r();
    }
  }

  cancel() {
    this._cancelled = true;
    this.resume();
  }

  isPaused() {
    return this._paused;
  }

  isCancelled() {
    return this._cancelled;
  }

  async _waitIfPaused() {
    if (!this._paused) return;
    await new Promise((resolve) => this._pauseResolvers.push(resolve));
  }

  async _ensureTesseractWorker({ profile = 'fast', onStatus = null } = {}) {
    if (this._worker && this._workerProfile === profile) {
      return this._worker;
    }
    await this.terminateWorker();
    if (onStatus) onStatus('Đang tải bộ nhận dạng OCR tiếng Việt + tiếng Anh (chạy cục bộ trên máy)...');
    const Tesseract = await loadTesseract();
    const langPath = TESSDATA_URLS[profile] || TESSDATA_URLS.fast;
    const worker = await Tesseract.createWorker('vie+eng', 1, {
      langPath,
      logger: () => {},
    });
    this._worker = worker;
    this._workerProfile = profile;
    return worker;
  }

  async terminateWorker() {
    if (this._worker) {
      try {
        await this._worker.terminate();
      } catch (_) {}
      this._worker = null;
      this._workerProfile = null;
    }
  }

  /**
   * Process a single PDF File sequentially -> returns saved Markdown document record.
   * Supports resuming from IndexedDB checkpoint (verified by fingerprint) and retrying failed pages.
   */
  async processPdfFile({
    file,
    subjectId,
    notebookId = null,
    notebookUrl = null,
    options = {},
    onProgress = null,
    onStatus = null,
    retryPageNumbers = null,
  }) {
    this._paused = false;
    this._cancelled = false;

    const profile = options.profile === 'best' ? 'best' : 'fast';
    const targetDpi = Number(options.dpi || (profile === 'best' ? 300 : 250));
    const grayscale = profile === 'best' || Boolean(options.grayscale);
    const documentType = options.documentType || 'textbook';

    const validation = await validatePdfFile(file);
    if (!validation.valid) {
      throw new Error(validation.reason);
    }

    const fingerprint = await computePdfFingerprint(file);
    const existingCkpt = await ocrStorage.getCheckpointByFingerprint(fingerprint, subjectId);
    const existingDoc = await ocrStorage.findDocumentByFingerprint(fingerprint, subjectId);

    const documentId =
      existingCkpt?.documentId ||
      existingDoc?.documentId ||
      `doc_${subjectId}_${fingerprint.slice(0, 12)}`;

    if (onStatus) onStatus('Đang mở tệp PDF trên thiết bị...');
    const pdfjsLib = await loadPdfJs();

    // Read PDF temporarily into memory; reference is released in finally{}
    let tempArrayBuffer = await file.arrayBuffer();
    let pdfDoc = null;

    try {
      const loadingTask = pdfjsLib.getDocument({
        data: new Uint8Array(tempArrayBuffer),
        useSystemFonts: true,
        isEvalSupported: false,
      });
      pdfDoc = await loadingTask.promise;
      tempArrayBuffer = null; // allow GC immediately

      const totalPages = pdfDoc.numPages;
      const pageMap = new Map();
      const failedMap = new Map();

      // Restore already-completed pages from verified checkpoint
      if (existingCkpt && existingCkpt.fingerprint === fingerprint) {
        for (const entry of existingCkpt.pageEntries || []) {
          pageMap.set(entry.pageNum, entry);
        }
        for (const f of existingCkpt.failedPages || []) {
          failedMap.set(f.pageNum, f);
        }
      }

      // Determine pages to run
      const retrySet = Array.isArray(retryPageNumbers) && retryPageNumbers.length > 0
        ? new Set(retryPageNumbers.map(Number))
        : null;

      let nextImageId = 1;
      let nextTableId = 1;
      let usedNative = false;
      let usedOcr = false;

      for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
        await this._waitIfPaused();
        if (this._cancelled) {
          await ocrStorage.saveCheckpoint({
            documentId,
            fingerprint,
            sourceFile: file.name,
            subjectId,
            totalPages,
            completedPages: Array.from(pageMap.keys()).sort((a, b) => a - b),
            pageEntries: Array.from(pageMap.values()),
            failedPages: Array.from(failedMap.values()),
            status: OCR_STATES.PENDING,
          });
          throw new Error('Người dùng đã hủy xử lý (tiến độ đã được lưu để tiếp tục sau).');
        }

        // Skip pages already completed unless explicitly retrying them
        if (pageMap.has(pageNum) && (!retrySet || !retrySet.has(pageNum))) {
          if (onProgress) {
            onProgress({
              pageNum,
              totalPages,
              completedCount: pageMap.size,
              skippedFromCheckpoint: true,
              classification: pageMap.get(pageNum).classification,
            });
          }
          continue;
        }
        if (retrySet && !retrySet.has(pageNum)) {
          continue;
        }

        let page = null;
        let renderResult = null;
        try {
          page = await pdfDoc.getPage(pageNum);
          const textContent = await page.getTextContent();
          const nativeLines = textItemsToLines(textContent.items || []);
          const nativeText = nativeLines.join('\n');
          const imgInfo = await inspectPageImages(page, pdfjsLib);

          let cls = classifyPage({
            text: nativeText,
            textItems: textContent.items || [],
            imageCount: imgInfo.imageCount,
            fullPageImage: imgInfo.fullPageImage,
            imageCoverageRatio: imgInfo.imageCoverageRatio,
          });

          let finalText = nativeText;
          let handwritingCheck = null;
          let method = 'native';
          let detectedImages = [];

          if (cls.needsOcr || cls.ocrImagesOnly) {
            if (onStatus) {
              onStatus(`Trang ${pageNum}/${totalPages}: Đang render & OCR (${cls.classification})...`);
            }
            renderResult = await renderPageToCanvas(page, { targetDpi, grayscale });

            // Re-check blank page via actual rendered pixel ratio
            if (renderResult.blankCanvasRatio >= 0.996 && cls.metrics.meaningfulChars < 5) {
              cls = {
                ...cls,
                classification: PAGE_CLASSES.BLANK,
                needsOcr: false,
              };
              finalText = '';
              method = 'blank';
            } else {
              const worker = await this._ensureTesseractWorker({ profile, onStatus });
              const ocrOut = await worker.recognize(renderResult.canvas);
              usedOcr = true;
              const ocrText = normalizeMedicalText(ocrOut?.data?.text || '');
              handwritingCheck = detectSuspectedHandwriting(ocrOut?.data);

              if (cls.classification === PAGE_CLASSES.MIXED) {
                usedNative = true;
                const merged = deduplicateTextLines(nativeLines, ocrText.split('\n'));
                finalText = merged.join('\n');
                method = 'hybrid';
                if (imgInfo.imageCount > 0) {
                  detectedImages.push({
                    title: 'Hình minh họa trên trang hỗn hợp',
                    caption: `Phát hiện ${imgInfo.imageCount} đối tượng hình ảnh trên trang PDF`,
                  });
                }
              } else if (cls.classification === PAGE_CLASSES.BROKEN_TEXT || cls.classification === PAGE_CLASSES.EXISTING_OCR) {
                finalText = ocrText || nativeText;
                method = 'ocr_verified';
              } else {
                finalText = ocrText;
                method = 'ocr';
                if (cls.classification === PAGE_CLASSES.FIGURE_DOMINANT) {
                  detectedImages.push({
                    title: 'Hình / sơ đồ minh họa',
                    caption: 'Trang chủ yếu là hình minh họa (không lưu ảnh gốc)',
                  });
                }
              }
            }
          } else if (cls.classification === PAGE_CLASSES.NATIVE_TEXT || cls.classification === PAGE_CLASSES.EXISTING_OCR) {
            usedNative = true;
            method = 'native';
          }

          const printedPage = detectPrintedPageNumber(finalText.split('\n'));
          const built = buildPageMarkdown({
            sourceFile: file.name,
            pageNum,
            printedPage,
            classification: cls.classification,
            text: finalText,
            handwritingCheck,
            detectedImages,
            imageIdStart: nextImageId,
            tableIdStart: nextTableId,
          });
          nextImageId = built.nextImageId;
          nextTableId = built.nextTableId;

          pageMap.set(pageNum, {
            pageNum,
            classification: cls.classification,
            printedPage,
            markdown: built.markdown,
            needsReviewCount: built.needsReviewCount,
            imagePendingCount: built.imagePendingCount,
            method,
          });
          failedMap.delete(pageNum);
        } catch (pageErr) {
          failedMap.set(pageNum, {
            pageNum,
            reason: pageErr?.message || 'Lỗi không xác định khi xử lý trang',
          });
        } finally {
          // Immediately free Canvas & PDF page resources (Phase 5 & 6)
          if (renderResult?.canvas) releaseCanvas(renderResult.canvas);
          renderResult = null;
          if (page && typeof page.cleanup === 'function') {
            try { page.cleanup(); } catch (_) {}
          }
          page = null;
        }

        // Persist lightweight Markdown-only checkpoint after every page
        await ocrStorage.saveCheckpoint({
          documentId,
          fingerprint,
          sourceFile: file.name,
          subjectId,
          totalPages,
          completedPages: Array.from(pageMap.keys()).sort((a, b) => a - b),
          pageEntries: Array.from(pageMap.values()),
          failedPages: Array.from(failedMap.values()),
          status: OCR_STATES.PROCESSING,
        });

        if (onProgress) {
          onProgress({
            pageNum,
            totalPages,
            completedCount: pageMap.size,
            failedCount: failedMap.size,
            skippedFromCheckpoint: false,
            classification: pageMap.get(pageNum)?.classification || 'FAILED',
          });
        }
      }

      const extractionMethod =
        usedNative && usedOcr ? 'hybrid' : usedOcr ? 'ocr' : 'native';

      const assembled = assembleDocumentMarkdown({
        documentId,
        sourceFile: file.name,
        subjectId,
        documentType,
        totalPdfPages: totalPages,
        language: 'vi',
        extractionMethod,
        pageEntries: Array.from(pageMap.values()),
        failedPages: Array.from(failedMap.values()),
      });

      const contentHash = (await hashStringHex(assembled.markdown)).slice(0, 32);
      const nextVersion =
        existingDoc && existingDoc.contentHash !== contentHash
          ? (existingDoc.version || 1) + 1
          : existingDoc?.version || 1;

      const failedPageNums = Array.from(failedMap.keys()).sort((a, b) => a - b);
      const docStatus =
        failedPageNums.length > 0
          ? OCR_STATES.NEEDS_REVIEW
          : assembled.totalNeedsReview > 0
          ? OCR_STATES.NEEDS_REVIEW
          : OCR_STATES.OCR_COMPLETED;

      const savedDoc = await ocrStorage.saveDocument({
        documentId,
        fingerprint,
        contentHash,
        sourceFile: file.name,
        outputFilename: assembled.outputFilename,
        subjectId,
        notebookId,
        notebookUrl,
        status: docStatus,
        syncStatus:
          existingDoc && existingDoc.contentHash === contentHash && existingDoc.syncStatus === OCR_STATES.SYNCED
            ? OCR_STATES.SYNCED
            : OCR_STATES.READY_TO_SYNC,
        totalPages,
        completedPages: pageMap.size,
        failedPages: failedPageNums,
        needsReviewCount: assembled.totalNeedsReview,
        imagePendingCount: Array.from(pageMap.values()).reduce(
          (acc, p) => acc + (p.imagePendingCount || 0),
          0
        ),
        extractionMethod,
        markdown: assembled.markdown,
        version: nextVersion,
        createdAt: existingDoc?.createdAt,
        syncedAt: existingDoc?.contentHash === contentHash ? existingDoc.syncedAt : null,
      });

      if (failedPageNums.length === 0) {
        await ocrStorage.deleteCheckpoint(documentId);
      }

      return {
        document: savedDoc,
        exceedsNotebookLmLimit: assembled.exceedsNotebookLmLimit,
        wordCount: assembled.wordCount,
        byteSize: assembled.byteSize,
      };
    } finally {
      tempArrayBuffer = null;
      if (pdfDoc && typeof pdfDoc.destroy === 'function') {
        try { await pdfDoc.destroy(); } catch (_) {}
      }
      pdfDoc = null;
      await this.terminateWorker();
    }
  }
}
