/**
 * Med Atlas Hub — Zero-LLM-Token PDF & Page Classifier (Phase 4)
 *
 * Classifies each PDF page into one of 8 canonical classes:
 *   NATIVE_TEXT | IMAGE_ONLY | MIXED | EXISTING_OCR |
 *   BROKEN_TEXT | BLANK | FIGURE_DOMINANT | UNCERTAIN
 *
 * Also handles:
 * - Magic-byte PDF format verification (%PDF-)
 * - Stable lightweight document fingerprint (SHA-256 of metadata + head/tail bytes)
 * - Vietnamese diacritic loss & mojibake detection
 * - Duplicate / hidden text layer detection
 * - Handwriting suspicion heuristic from OCR confidence & line-height variance
 * - Printed page number extraction (only when grounded in header/footer)
 */

export const PAGE_CLASSES = Object.freeze({
  NATIVE_TEXT: 'NATIVE_TEXT',
  IMAGE_ONLY: 'IMAGE_ONLY',
  MIXED: 'MIXED',
  EXISTING_OCR: 'EXISTING_OCR',
  BROKEN_TEXT: 'BROKEN_TEXT',
  BLANK: 'BLANK',
  FIGURE_DOMINANT: 'FIGURE_DOMINANT',
  UNCERTAIN: 'UNCERTAIN',
});

// Common Vietnamese diacritic characters (NFC)
const VI_DIACRITIC_RE = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/gi;
// Common unaccented Vietnamese syllables that strongly suggest stripped diacritics when frequent
const UNACCENTED_VI_TOKENS_RE = /\b(khong|duoc|nhung|nhieu|nguoi|benh|dieu|chan|doan|phoi|khang|thuoc|trieu|chung|xet|nghiem|dinh|luong|huong|dan|chua|truoc|trong|ngoai|cua|cac|mot|nhom)\b/gi;
// Garbled / mojibake / legacy encoding indicators (Replacement char, PUA, control chars, broken VNI/TCVN3 artifacts)
const MOJIBAKE_RE = /[\uFFFD\u0000-\u0008\u000B\u000C\u000E-\u001F\uE000-\uF8FF]|Ã[£¤§©ª«¬­®¯°±²³´µ¶·¸¹º»¼½¾¿]|Â[¡¢£¤¥¦§¨©]|Æ°|Ä‘/g;

/**
 * Verify actual PDF magic header (%PDF-) instead of trusting file extension.
 */
export async function validatePdfFile(file) {
  if (!file) return { valid: false, reason: 'Không có tệp nào được chọn.' };
  if (file.size === 0) return { valid: false, reason: 'Tệp rỗng (0 byte).' };
  const headSize = Math.min(file.size, 1024);
  const headBuf = await file.slice(0, headSize).arrayBuffer();
  const bytes = new Uint8Array(headBuf);
  let headerStr = '';
  for (let i = 0; i < bytes.length; i++) {
    headerStr += String.fromCharCode(bytes[i]);
  }
  const idx = headerStr.indexOf('%PDF-');
  if (idx < 0 || idx > 1024) {
    return {
      valid: false,
      reason: `Tệp "${file.name}" không có chữ ký định dạng PDF hợp lệ (%PDF-).`,
    };
  }
  const versionMatch = headerStr.slice(idx, idx + 12).match(/%PDF-(\d\.\d)/);
  return {
    valid: true,
    pdfVersion: versionMatch ? versionMatch[1] : 'unknown',
  };
}

/**
 * Pure-JS FNV-1a 64-bit-ish hex fallback when crypto.subtle is unavailable (e.g., insecure HTTP).
 */
function fallbackHashHex(bytes) {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < bytes.length; i++) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= bytes[bytes.length - 1 - i];
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

export async function hashStringHex(str) {
  const data = new TextEncoder().encode(String(str || ''));
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return fallbackHashHex(data);
}

/**
 * Compute stable document fingerprint from filename, byte size, head 64KB, and tail 64KB.
 * Never retains the PDF buffer.
 */
export async function computePdfFingerprint(file) {
  const chunk = 65536;
  const headSlice = new Uint8Array(await file.slice(0, Math.min(file.size, chunk)).arrayBuffer());
  const tailStart = Math.max(0, file.size - chunk);
  const tailSlice = new Uint8Array(await file.slice(tailStart, file.size).arrayBuffer());
  const meta = new TextEncoder().encode(`${file.name}::${file.size}::`);

  const combined = new Uint8Array(meta.length + headSlice.length + tailSlice.length);
  combined.set(meta, 0);
  combined.set(headSlice, meta.length);
  combined.set(tailSlice, meta.length + headSlice.length);

  if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
    const digest = await crypto.subtle.digest('SHA-256', combined);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 32);
  }
  return fallbackHashHex(combined);
}

/**
 * Analyze raw extracted text metrics for quality, diacritic loss, and duplication.
 */
export function analyzeTextMetrics(rawText, items = []) {
  const text = String(rawText || '').normalize('NFC');
  const trimmed = text.trim();
  const totalChars = trimmed.length;
  const nonWsChars = trimmed.replace(/\s+/g, '').length;
  const meaningfulChars = (trimmed.match(/[\p{L}\p{N}]/gu) || []).length;
  const words = trimmed ? trimmed.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;

  const mojibakeMatches = trimmed.match(MOJIBAKE_RE) || [];
  const garbledRatio = nonWsChars > 0 ? mojibakeMatches.length / nonWsChars : 0;

  const viDiacritics = (trimmed.match(VI_DIACRITIC_RE) || []).length;
  const unaccentedViTokens = (trimmed.match(UNACCENTED_VI_TOKENS_RE) || []).length;
  const missingViDiacritics =
    wordCount >= 12 && viDiacritics < wordCount * 0.03 && unaccentedViTokens >= 3;

  // Detect duplicate overlapping text items (common in double-OCR'd PDFs)
  let duplicateItems = 0;
  let invisibleItems = 0;
  if (Array.isArray(items) && items.length > 0) {
    const seen = new Set();
    for (const it of items) {
      const str = String(it.str || '').trim();
      if (!str) continue;
      if (it.hasEOL === false && it.width === 0 && str.length > 1) {
        invisibleItems++;
      }
      if (it.transform && it.transform.length >= 6) {
        const key = `${Math.round(it.transform[4] / 2)}:${Math.round(it.transform[5] / 2)}:${str}`;
        if (seen.has(key)) duplicateItems++;
        else seen.add(key);
      }
    }
  }
  const duplicateRatio = items.length > 0 ? duplicateItems / items.length : 0;
  const hiddenTextRatio = items.length > 0 ? invisibleItems / items.length : 0;

  return {
    totalChars,
    nonWsChars,
    meaningfulChars,
    wordCount,
    garbledRatio,
    viDiacritics,
    missingViDiacritics,
    duplicateRatio,
    hiddenTextRatio,
  };
}

/**
 * Classify a PDF page from its text layer metrics + image coverage metrics.
 * Works both with real PDF.js extraction and synthetic unit tests (T01–T06).
 */
export function classifyPage({
  text = '',
  textItems = [],
  imageCount = 0,
  fullPageImage = false,
  imageCoverageRatio = 0,
  hasInvisibleTextLayer = false,
  blankCanvasRatio = null,
}) {
  const m = analyzeTextMetrics(text, textItems);
  const reasons = [];

  // 1. Blank page detection
  if (m.meaningfulChars === 0 && imageCount === 0) {
    return {
      classification: PAGE_CLASSES.BLANK,
      needsOcr: false,
      reasons: ['Không có lớp văn bản và không có hình ảnh.'],
      metrics: m,
    };
  }
  if (blankCanvasRatio !== null && blankCanvasRatio >= 0.996 && m.meaningfulChars < 5) {
    return {
      classification: PAGE_CLASSES.BLANK,
      needsOcr: false,
      reasons: ['Trang trắng (tỷ lệ nền trắng >= 99.6%).'],
      metrics: m,
    };
  }

  // 2. Broken text layer (mojibake, garbled encoding, severe Vietnamese diacritic loss)
  if (m.meaningfulChars >= 15 && (m.garbledRatio >= 0.04 || m.missingViDiacritics)) {
    if (m.garbledRatio >= 0.04) reasons.push(`Tỷ lệ ký tự lỗi mã hóa cao (${(m.garbledRatio * 100).toFixed(1)}%).`);
    if (m.missingViDiacritics) reasons.push('Nghi ngờ văn bản tiếng Việt bị mất dấu.');
    return {
      classification: PAGE_CLASSES.BROKEN_TEXT,
      needsOcr: true,
      reasons,
      metrics: m,
    };
  }

  // 3. Pure scanned page (no usable text layer, has raster image)
  if (m.meaningfulChars < 20 && (fullPageImage || imageCount > 0)) {
    if (imageCoverageRatio > 0 && imageCoverageRatio < 0.72 && !fullPageImage) {
      return {
        classification: PAGE_CLASSES.FIGURE_DOMINANT,
        needsOcr: true,
        reasons: ['Trang chủ yếu là hình minh họa, ít hoặc không có lớp văn bản.'],
        metrics: m,
      };
    }
    return {
      classification: PAGE_CLASSES.IMAGE_ONLY,
      needsOcr: true,
      reasons: ['Trang ảnh scan không có lớp văn bản.'],
      metrics: m,
    };
  }

  // 4. Existing OCR layer over full-page scan
  if (fullPageImage && m.meaningfulChars >= 20) {
    const looksLikeHiddenOcr = hasInvisibleTextLayer || m.hiddenTextRatio > 0.25 || m.duplicateRatio > 0.15;
    if (m.garbledRatio >= 0.02 || m.duplicateRatio > 0.15) {
      return {
        classification: PAGE_CLASSES.EXISTING_OCR,
        needsOcr: true,
        reasons: ['Có lớp OCR cũ đè trên ảnh scan và có dấu hiệu lỗi/trùng lặp — cần đối chiếu OCR.'],
        metrics: m,
      };
    }
    return {
      classification: PAGE_CLASSES.EXISTING_OCR,
      needsOcr: Boolean(looksLikeHiddenOcr && m.meaningfulChars < 80),
      reasons: ['Trang scan đã có lớp text OCR sẵn.'],
      metrics: m,
    };
  }

  // 5. Mixed page (substantial native text + embedded images/figures)
  if (m.meaningfulChars >= 20 && imageCount > 0) {
    if (imageCoverageRatio >= 0.55 && m.wordCount < 60) {
      return {
        classification: PAGE_CLASSES.FIGURE_DOMINANT,
        needsOcr: true,
        reasons: ['Trang nhiều hình/lưu đồ kèm ít chữ.'],
        metrics: m,
      };
    }
    return {
      classification: PAGE_CLASSES.MIXED,
      needsOcr: false,
      ocrImagesOnly: true,
      reasons: ['Trang hỗn hợp: có lớp văn bản tốt và hình ảnh/bảng đính kèm.'],
      metrics: m,
    };
  }

  // 6. Clean native text layer
  if (m.meaningfulChars >= 20 && imageCount === 0) {
    return {
      classification: PAGE_CLASSES.NATIVE_TEXT,
      needsOcr: false,
      reasons: ['Trang có lớp văn bản gốc tốt — trích xuất trực tiếp không cần OCR.'],
      metrics: m,
    };
  }

  // 7. Uncertain fallback
  return {
    classification: PAGE_CLASSES.UNCERTAIN,
    needsOcr: true,
    reasons: ['Không đủ tín hiệu chắc chắn — chạy OCR kiểm chứng.'],
    metrics: m,
  };
}

/**
 * Heuristic detector for suspected handwritten notes based on Tesseract output stats.
 * Returns { suspected: boolean, confidence: number, reason: string }
 */
export function detectSuspectedHandwriting(ocrResult) {
  if (!ocrResult) return { suspected: false, confidence: 100, reason: '' };
  const conf = typeof ocrResult.confidence === 'number' ? ocrResult.confidence : 100;
  const words = Array.isArray(ocrResult.words) ? ocrResult.words : [];
  const lowConfWords = words.filter((w) => (w.confidence ?? 100) < 55).length;
  const lowConfRatio = words.length > 0 ? lowConfWords / words.length : 0;

  // Check bounding-box height variance across words (handwriting fluctuates much more than print)
  const heights = words
    .map((w) => (w.bbox ? Math.abs(w.bbox.y1 - w.bbox.y0) : 0))
    .filter((h) => h > 4);
  let heightCv = 0;
  if (heights.length >= 6) {
    const mean = heights.reduce((a, b) => a + b, 0) / heights.length;
    const variance = heights.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / heights.length;
    heightCv = mean > 0 ? Math.sqrt(variance) / mean : 0;
  }

  if (conf < 58 || (lowConfRatio >= 0.42 && words.length >= 5) || (conf < 68 && heightCv > 0.45)) {
    return {
      suspected: true,
      confidence: Math.round(conf),
      reason: `Độ tin cậy OCR thấp (${Math.round(conf)}%) hoặc kích thước nét chữ không đều — nghi ngờ chữ viết tay / sơ đồ tay.`,
    };
  }
  return { suspected: false, confidence: Math.round(conf), reason: '' };
}

/**
 * Extract printed page number ONLY when clearly isolated in top/bottom header/footer line.
 * Never guesses or extrapolates page numbers.
 */
export function detectPrintedPageNumber(lines) {
  if (!Array.isArray(lines) || lines.length === 0) return null;
  const candidates = [];
  if (lines.length >= 1) candidates.push(lines[0]);
  if (lines.length >= 2) candidates.push(lines[lines.length - 1]);

  for (const raw of candidates) {
    const s = String(raw || '').trim();
    // Matches "12", "- 12 -", "Trang 12", "Page 12", "12 / 393"
    const m = s.match(/^(?:[-–—]\s*)?(?:trang\s+|page\s+)?(\d{1,4})(?:\s*[-–—]|\s*\/\s*\d{1,4})?$/i);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n >= 1 && n <= 2000) return String(n).padStart(2, '0');
    }
  }
  return null;
}

/**
 * Detect flowchart / decision-tree cues in a page's text lines.
 */
export function detectFlowchartCues(text) {
  const s = String(text || '');
  const arrowCount = (s.match(/[→←↑↓⇒⇐➜➔➡⬇⬆]|-->|->|=>/g) || []).length;
  const branchWords = (s.match(/\b(nếu|có|không|dương tính|âm tính|bước\s*\d|sơ đồ|lưu đồ|phác đồ)\b/gi) || []).length;
  return arrowCount >= 2 || (arrowCount >= 1 && branchWords >= 3);
}

/**
 * Reconstruct simple Markdown table when text items show strong multi-column alignment,
 * or detect flattened table cues that warrant NEEDS_REVIEW.
 */
export function detectTableStructure(lines) {
  if (!Array.isArray(lines) || lines.length < 2) return { hasTable: false, rows: [], ambiguous: false };
  // Split lines with >= 2 consecutive spaces or tabs as column separator candidates
  const splitRows = lines.map((l) => String(l || '').trim().split(/\t+|\s{3,}/).map((c) => c.trim()));
  const multiColRows = splitRows.filter((r) => r.length >= 2);
  if (multiColRows.length < 2) return { hasTable: false, rows: [], ambiguous: false };

  const colCounts = multiColRows.map((r) => r.length);
  const maxCols = Math.max(...colCounts);
  const minCols = Math.min(...colCounts);
  const consistent = maxCols - minCols <= 1 && maxCols >= 2 && maxCols <= 8;

  if (consistent && multiColRows.length >= 2) {
    // Pad rows to maxCols preserving empty cells (never inventing values)
    const normalized = multiColRows.map((r) => {
      const copy = [...r];
      while (copy.length < maxCols) copy.push('');
      return copy;
    });
    return { hasTable: true, rows: normalized, ambiguous: false };
  }

  return { hasTable: true, rows: [], ambiguous: true };
}
