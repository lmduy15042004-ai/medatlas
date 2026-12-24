/**
 * Med Atlas Hub — Zero-LLM-Token Medical OCR Quality Control & Markdown Builder
 * Phases 7, 8, 9
 *
 * STRICT PRINCIPLES:
 * - Unicode NFC ONLY (never NFKC — preserves ², ³, ⁹, β, μ, ≥, ≤).
 * - NEVER auto-mutates medical facts (never blindly replaces B-hCG -> β-hCG,
 *   109/L -> 10⁹/L, > -> ≥, or < -> ≤).
 * - Flags every high-risk OCR artifact with canonical > [!NEEDS_REVIEW] callout.
 * - Emits > [!IMAGE_PENDING] for detected figures (never embeds base64 images).
 * - Preserves exact PDF page numbers (1-based) and grounded printed page numbers only.
 */

import { detectFlowchartCues, detectTableStructure } from './ocr-classifier.js';

export const NOTEBOOKLM_SAFE_WORD_LIMIT = 450000;
export const NOTEBOOKLM_SAFE_BYTE_LIMIT = 4 * 1024 * 1024; // 4 MiB conservative text threshold

/**
 * Deterministic formatting cleanup that NEVER changes clinical meaning.
 * Uses Unicode NFC strictly.
 */
export function normalizeMedicalText(raw) {
  let s = String(raw || '');
  // Normalize line endings and NFC
  s = s.replace(/\r\n?/g, '\n').normalize('NFC');
  // Remove zero-width noise characters only (keep all visible symbols)
  s = s.replace(/[\u200B\u200C\u200D\uFEFF]/g, '');
  // Collapse trailing whitespace per line
  s = s
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n');
  // Collapse 3+ consecutive blank lines to 2
  s = s.replace(/\n{3,}/g, '\n\n');
  return s.trim();
}

/**
 * Deduplicate overlapping text lines when merging native + OCR on MIXED pages.
 */
export function deduplicateTextLines(nativeLines, ocrLines) {
  const norm = (str) =>
    String(str || '')
      .toLowerCase()
      .normalize('NFC')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();

  const seen = new Set();
  const out = [];
  for (const line of nativeLines) {
    const clean = String(line || '').trim();
    if (!clean) continue;
    const key = norm(clean);
    if (key) seen.add(key);
    out.push(clean);
  }
  for (const line of ocrLines) {
    const clean = String(line || '').trim();
    if (!clean) continue;
    const key = norm(clean);
    if (!key) continue;
    // Skip if exact match or >85% substring already captured in native layer
    let dup = seen.has(key);
    if (!dup && key.length >= 12) {
      for (const existing of seen) {
        if (existing.includes(key) || key.includes(existing)) {
          dup = true;
          break;
        }
      }
    }
    if (!dup) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
}

/**
 * Medical OCR Quality Control rules (algorithmic, zero LLM tokens).
 * Directly covers all A01-B / A01-F regression cases without auto-mutating clinical values.
 */
const QC_RULES = [
  {
    type: 'Ký tự Hy Lạp có nguy cơ nhận sai',
    regex: /\b(?:B-hCG|B-lactam|B-blocker|B-hemolytic|a-fetoprotein|a-thalassemia|y-globulin|uL|ug\/mL|ug\/L)\b/g,
  },
  {
    type: 'Chỉ số dưới / SpO₂ có nguy cơ nhận sai',
    regex: /\b(?:SpO[:;.,]|SaO[:;.,]|PaO[:;.,]|PaCO[:;.,]|FiO[:;.,]|CO[:;]\b|O[:;]\s*máu)/g,
  },
  {
    type: 'Chỉ số trên / đơn vị tế bào (10⁹/L, 10⁶/µL) có nguy cơ nhận sai',
    regex: /\b10(?:%L|9L|9\/L|6\/L|3\/uL|9\/mm3)\b/g,
  },
  {
    type: 'Dấu so sánh (> / <) gần ngưỡng số học — cần đối chiếu ≥ / ≤',
    regex: /(?:^|[\s(])([><])\s*\d+(?:[.,]\d+)?(?:\s*(?:%|mmHg|mg\/dL|mmol\/L|g\/L|U\/L|ng\/mL|pg\/mL|mm|cm|tuổi|ngày|tuần|tháng|lần\/phút|°C))?/g,
  },
  {
    type: 'Dấu âm / ký hiệu toán học bị biến dạng',
    regex: /(?:[~_¬]\s*\d+(?:[.,]\d+)?|\d+\s*[±+]\s*[^0-9\s])/g,
  },
  {
    type: 'Ký tự Unicode lỗi / mã hóa hỏng',
    regex: /[\uFFFD\uE000-\uF8FF]|Ã[£¤§©ª«¬­®¯°±²³´µ¶·¸¹º»¼½¾¿]|Æ°|Ä‘/g,
  },
  {
    type: 'Dính chữ tiếng Việt nghi ngờ',
    regex: /[a-zàáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]{18,}/gi,
  },
];

/**
 * Run algorithmic QC on a paragraph and return detected suspect findings.
 */
export function inspectParagraphQc(paragraphText) {
  const text = String(paragraphText || '');
  const findings = [];

  for (const rule of QC_RULES) {
    rule.regex.lastIndex = 0;
    const matches = [];
    let m;
    while ((m = rule.regex.exec(text)) !== null) {
      const hit = m[0].trim();
      if (hit && !matches.includes(hit)) matches.push(hit);
      if (matches.length >= 4) break;
    }
    if (matches.length > 0) {
      findings.push({
        type: rule.type,
        excerpt: matches.join(' · '),
      });
    }
  }

  // Check repeated consecutive lines / stutters inside the paragraph
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].length >= 16 && lines[i] === lines[i - 1]) {
      findings.push({
        type: 'Văn bản bị lặp',
        excerpt: lines[i].slice(0, 80),
      });
      break;
    }
  }

  // Check image caption without actual image reference
  if (/^(?:hình|ảnh|sơ đồ|lưu đồ|biểu đồ)\s+\d+(?:[.\-]\d+)?\s*[:.]/im.test(text)) {
    findings.push({
      type: 'Chú thích hình/sơ đồ cần đối chiếu hình gốc',
      excerpt: text.split('\n').find((l) => /^(?:hình|ảnh|sơ đồ|lưu đồ|biểu đồ)\s+\d+/i.test(l.trim()))?.trim().slice(0, 90) || '',
      isCaptionHint: true,
    });
  }

  return findings;
}

/**
 * Format canonical > [!NEEDS_REVIEW] callout (Phase 8).
 */
export function formatNeedsReviewCallout({ sourceFile, pageNum, segmentId, suspectType, excerpt }) {
  const pageStr = `p.${String(pageNum).padStart(3, '0')}`;
  return [
    '> [!NEEDS_REVIEW]',
    `> Nguồn: ${sourceFile}`,
    `> Trang PDF: ${pageStr}`,
    `> Đoạn: ${segmentId}`,
    `> Loại nghi ngờ: ${suspectType}`,
    `> Nội dung cần đối chiếu: ${excerpt || '(Xem lại trang gốc)'}`,
  ].join('\n');
}

/**
 * Format canonical > [!IMAGE_PENDING] callout (Phase 9).
 */
export function formatImagePendingCallout({
  imageId,
  sourceFile,
  pageNum,
  printedPage = null,
  title = '',
  caption = '',
  position = '',
  bbox = null,
}) {
  const pageStr = `p.${String(pageNum).padStart(3, '0')}`;
  const lines = [
    '> [!IMAGE_PENDING]',
    `> ID: ${imageId}`,
    `> File gốc: ${sourceFile}`,
    `> Trang PDF: ${pageStr}`,
    `> Trang in: ${printedPage || 'Chưa xác định'}`,
    `> Tiêu đề: ${title || 'Hình minh họa chưa có tiêu đề'}`,
    `> Chú thích: ${caption || 'Không có chú thích nhận diện được'}`,
    `> Vị trí: ${position || `Trang PDF ${pageStr}`}`,
    '> Trạng thái: Chờ bổ sung hình',
  ];
  if (bbox) {
    lines.push(`<!-- image_bbox: ${JSON.stringify(bbox)} -->`);
  }
  return lines.join('\n');
}

/**
 * Format a reconstructed Markdown table with stable Table ID.
 */
export function formatMarkdownTable({ tableId, pageNum, rows }) {
  if (!Array.isArray(rows) || rows.length < 2) return '';
  const pageStr = `p.${String(pageNum).padStart(3, '0')}`;
  const escapeCell = (c) => String(c ?? '').replace(/\|/g, '\\|').trim();
  const header = rows[0].map(escapeCell);
  const sep = header.map(() => '---');
  const body = rows.slice(1).map((r) => `| ${r.map(escapeCell).join(' | ')} |`);
  return [
    `[PDF ${pageStr} | Bảng ${tableId}]`,
    '',
    `| ${header.join(' | ')} |`,
    `| ${sep.join(' | ')} |`,
    ...body,
  ].join('\n');
}

/**
 * Split normalized page text into clean paragraphs while preserving headings.
 */
export function splitIntoParagraphs(normalizedText) {
  if (!normalizedText) return [];
  const rawBlocks = normalizedText.split(/\n{2,}/);
  const blocks = [];
  for (const b of rawBlocks) {
    const clean = b.trim();
    if (clean) blocks.push(clean);
  }
  return blocks;
}

/**
 * Build structured Markdown for a single PDF page (Phases 7, 8, 9).
 */
export function buildPageMarkdown({
  sourceFile,
  pageNum,
  printedPage = null,
  classification,
  text = '',
  handwritingCheck = null,
  detectedImages = [],
  imageIdStart = 1,
  tableIdStart = 1,
}) {
  const pageStr = `p.${String(pageNum).padStart(3, '0')}`;
  const linesOut = [`## PDF ${pageStr}`, ''];
  let needsReviewCount = 0;
  let imagePendingCount = 0;
  let nextImageId = imageIdStart;
  let nextTableId = tableIdStart;

  const normalized = normalizeMedicalText(text);

  // Blank page: keep page anchor, never invent text
  if (classification === 'BLANK' || (!normalized && detectedImages.length === 0)) {
    linesOut.push(`[PDF ${pageStr} | Trang trống]`);
    linesOut.push('');
    linesOut.push('*(Trang trống — không có nội dung văn bản hoặc hình ảnh.)*');
    return {
      markdown: linesOut.join('\n'),
      needsReviewCount,
      imagePendingCount,
      nextImageId,
      nextTableId,
    };
  }

  // Flag suspected handwriting at page level
  if (handwritingCheck && handwritingCheck.suspected) {
    needsReviewCount++;
    linesOut.push(
      formatNeedsReviewCallout({
        sourceFile,
        pageNum,
        segmentId: `[PDF ${pageStr} | Toàn trang]`,
        suspectType: 'Nghi ngờ chữ viết tay / ghi chú tay',
        excerpt: handwritingCheck.reason,
      })
    );
    linesOut.push('');
  }

  // Flag flowchart cues
  if (normalized && detectFlowchartCues(normalized)) {
    needsReviewCount++;
    linesOut.push(
      formatNeedsReviewCallout({
        sourceFile,
        pageNum,
        segmentId: `[PDF ${pageStr} | Lưu đồ]`,
        suspectType: 'Lưu đồ / sơ đồ quyết định có nguy cơ mất quan hệ nhánh',
        excerpt: 'Cần đối chiếu trực tiếp với hình gốc trên trang PDF.',
      })
    );
    linesOut.push('');
  }

  const paragraphs = splitIntoParagraphs(normalized);
  let paraIdx = 0;

  for (const para of paragraphs) {
    const paraLines = para.split('\n');
    const tableCheck = detectTableStructure(paraLines);

    if (tableCheck.hasTable && !tableCheck.ambiguous && tableCheck.rows.length >= 2) {
      const tblId = `TBL-${String(nextTableId++).padStart(3, '0')}`;
      linesOut.push(formatMarkdownTable({ tableId: tblId, pageNum, rows: tableCheck.rows }));
      linesOut.push('');
      continue;
    }

    paraIdx++;
    const segIdx = String(paraIdx).padStart(2, '0');
    const segId = printedPage
      ? `[PDF ${pageStr} | Trang in ${printedPage} | Đoạn ${segIdx}]`
      : `[PDF ${pageStr} | Đoạn ${segIdx}]`;

    linesOut.push(segId);
    linesOut.push('');
    linesOut.push(para);
    linesOut.push('');

    if (tableCheck.hasTable && tableCheck.ambiguous) {
      needsReviewCount++;
      linesOut.push(
        formatNeedsReviewCallout({
          sourceFile,
          pageNum,
          segmentId: segId,
          suspectType: 'Bảng biểu bị trải phẳng / cấu trúc cột không rõ',
          excerpt: para.slice(0, 120),
        })
      );
      linesOut.push('');
    }

    const qcFindings = inspectParagraphQc(para);
    for (const f of qcFindings) {
      if (f.isCaptionHint) continue; // handled with image pending if needed
      needsReviewCount++;
      linesOut.push(
        formatNeedsReviewCallout({
          sourceFile,
          pageNum,
          segmentId: segId,
          suspectType: f.type,
          excerpt: f.excerpt,
        })
      );
      linesOut.push('');
    }
  }

  // Emit IMAGE_PENDING blocks for detected figures (Phase 9)
  if (Array.isArray(detectedImages) && detectedImages.length > 0) {
    for (const img of detectedImages) {
      const imgId = `IMG-${String(nextImageId++).padStart(3, '0')}`;
      imagePendingCount++;
      linesOut.push(
        formatImagePendingCallout({
          imageId: imgId,
          sourceFile,
          pageNum,
          printedPage,
          title: img.title || '',
          caption: img.caption || '',
          position: img.position || `Trang PDF ${pageStr}`,
          bbox: img.bbox || null,
        })
      );
      linesOut.push('');
    }
  } else if (classification === 'FIGURE_DOMINANT') {
    const imgId = `IMG-${String(nextImageId++).padStart(3, '0')}`;
    imagePendingCount++;
    linesOut.push(
      formatImagePendingCallout({
        imageId: imgId,
        sourceFile,
        pageNum,
        printedPage,
        title: 'Hình / sơ đồ chiếm phần lớn trang',
        caption: 'Phát hiện trang chủ yếu là hình minh họa',
        position: `Trang PDF ${pageStr}`,
      })
    );
    linesOut.push('');
  }

  return {
    markdown: linesOut.join('\n').trim(),
    needsReviewCount,
    imagePendingCount,
    nextImageId,
    nextTableId,
  };
}

/**
 * Derive output filename per Phase 7:
 * "[TÊN FILE GỐC] - OCR.md"
 */
export function buildOutputFilename(sourceFile) {
  const base = String(sourceFile || 'Tai-lieu').replace(/\.pdf$/i, '').trim();
  return `${base} - OCR.md`;
}

/**
 * Assemble complete document Markdown with YAML frontmatter + visible page sections.
 */
export function assembleDocumentMarkdown({
  documentId,
  sourceFile,
  subjectId,
  documentType = 'textbook',
  totalPdfPages,
  language = 'vi',
  extractionMethod = 'hybrid',
  pageEntries = [],
  failedPages = [],
}) {
  const sorted = [...pageEntries].sort((a, b) => a.pageNum - b.pageNum);
  const totalNeedsReview = sorted.reduce((acc, p) => acc + (p.needsReviewCount || 0), 0);
  const verificationStatus =
    failedPages.length > 0 || totalNeedsReview > 0 ? 'needs_review' : 'unverified_clean';

  const title = String(sourceFile || 'Tài liệu y khoa').replace(/\.pdf$/i, '').trim();
  const safeYaml = (v) => JSON.stringify(String(v ?? ''));

  const frontmatter = [
    '---',
    `document_id: ${safeYaml(documentId)}`,
    `source_file: ${safeYaml(sourceFile)}`,
    `subject_id: ${safeYaml(subjectId)}`,
    `document_type: ${safeYaml(documentType)}`,
    `total_pdf_pages: ${Number(totalPdfPages || sorted.length)}`,
    `language: ${safeYaml(language)}`,
    `extraction_method: ${safeYaml(extractionMethod)}`,
    `verification_status: ${safeYaml(verificationStatus)}`,
    '---',
  ].join('\n');

  const bodyParts = [frontmatter, '', `# ${title}`, ''];

  for (let i = 0; i < sorted.length; i++) {
    bodyParts.push(sorted[i].markdown);
    if (i < sorted.length - 1) {
      bodyParts.push('');
      bodyParts.push('---');
      bodyParts.push('');
    }
  }

  if (failedPages.length > 0) {
    bodyParts.push('');
    bodyParts.push('---');
    bodyParts.push('');
    bodyParts.push('## Các trang lỗi cần xử lý lại');
    bodyParts.push('');
    for (const fp of failedPages) {
      const pStr = `p.${String(fp.pageNum).padStart(3, '0')}`;
      bodyParts.push(`- **PDF ${pStr}**: ${fp.reason || 'Lỗi OCR'}`);
    }
  }

  const markdown = bodyParts.join('\n').normalize('NFC');
  const wordCount = markdown.trim() ? markdown.trim().split(/\s+/).length : 0;
  const byteSize = new TextEncoder().encode(markdown).length;
  const exceedsNotebookLmLimit =
    wordCount > NOTEBOOKLM_SAFE_WORD_LIMIT || byteSize > NOTEBOOKLM_SAFE_BYTE_LIMIT;

  return {
    markdown,
    outputFilename: buildOutputFilename(sourceFile),
    wordCount,
    byteSize,
    totalNeedsReview,
    verificationStatus,
    exceedsNotebookLmLimit,
  };
}

/**
 * Split a very large Markdown document into multiple parts by page boundary
 * ONLY when explicitly requested by user (never silently truncates).
 */
export function splitMarkdownByPageLimit(markdown, maxWordsPerPart = 350000) {
  const sections = String(markdown || '').split(/\n---\n(?=\n## PDF p\.)/);
  const parts = [];
  let current = '';
  let currentWords = 0;

  for (const sec of sections) {
    const w = sec.trim().split(/\s+/).length;
    if (current && currentWords + w > maxWordsPerPart) {
      parts.push(current.trim());
      current = sec;
      currentWords = w;
    } else {
      current = current ? `${current}\n---\n${sec}` : sec;
      currentWords += w;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}
