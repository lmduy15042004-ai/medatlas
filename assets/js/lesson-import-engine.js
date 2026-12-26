/* ==========================================================================
   Med Atlas Hub — A03-G.1 Smart Lesson Import Engine (Automation-Ready)
   - UI-independent core: usable by FILE_PICKER, DRAG_AND_DROP, PASTE_MARKDOWN,
     BULK_IMPORT, and future LOCAL_BRIDGE / GEMINI_WORKFLOW / REMOTE_SYNC.
   - Zero AI calls, zero network writes, zero mutation of original files.
   - SHA-256 hashing (Web Crypto / Node crypto), smart file pairing, 3-layer
     validation, 10-case duplicate/versioning, 3-way merge check, image &
     personal data preservation, atomic commit + rollback.
   ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      require('./lesson-registry.js'),
      require('./medical-renderer.js'),
      require('./question-bank-engine.js')
    );
  } else {
    root.MedAtlasLessonImport = factory(
      root.MedAtlasLessonRegistry,
      root.MedAtlasRenderer,
      root.MedAtlasQuestionBank
    );
  }
}(typeof self !== 'undefined' ? self : this, function (registry, renderer, questionBank) {
  'use strict';

  const IMPORT_METHODS = [
    'FILE_PICKER',
    'DRAG_AND_DROP',
    'PASTE_MARKDOWN',
    'BULK_IMPORT',
    'LOCAL_BRIDGE',
    'GEMINI_WORKFLOW',
    'REMOTE_SYNC',
  ];

  const GENERATION_MODES = [
    'NEW_LESSON',
    'FULL_REGENERATION',
    'TRANSCRIPT_UPDATE',
    'SLIDE_UPDATE',
    'TEXTBOOK_UPDATE',
    'CLINICAL_CASE_UPDATE',
    'QUESTION_BANK_UPDATE',
    'SOURCE_AUDIT',
    'INCREMENTAL_UPDATE',
  ];

  const STATUS_LABELS_VI = {
    READY: 'Sẵn sàng nhập',
    MD_ONLY: 'Chưa có bản đồ nguồn',
    JSON_ONLY: 'Chưa có bài soạn tương ứng',
    PAIR_AMBIGUOUS: 'Cần xác nhận ghép tệp',
    METADATA_CONFLICT: 'Mâu thuẫn thông tin tệp',
    INVALID_MARKDOWN: 'Tệp Markdown không hợp lệ',
    INVALID_JSON: 'Tệp bản đồ nguồn lỗi cú pháp',
    DUPLICATE: 'Bài đã tồn tại (không đổi)',
    UPDATE_AVAILABLE: 'Có phiên bản mới',
    PERSONAL_EDIT_CONFLICT: 'Có chỉnh sửa cá nhân',
    NEEDS_REVIEW: 'Cần kiểm tra',
    PDF_REJECTED: 'Tệp PDF (cần OCR trước)',
  };

  const ALLOWED_CALLOUTS = ['LS', 'LECTURER', 'VIGNETTE', 'ANSWER', 'IMAGE_PENDING', 'NEEDS_REVIEW'];

  function normalizeViSlug(str) {
    return String(str || '')
      .normalize('NFC')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  /**
   * Normalize filename stem ONLY for pairing comparison (never mutates original filenames).
   * Handles NFC/NFD, Vietnamese diacritics, spaces/hyphens/underscores, download suffixes (1), (2),
   * and multi-dot .sources.json.
   */
  function normalizeFilenameStem(filename) {
    let s = String(filename || '').normalize('NFC').trim();
    // Strip known extensions
    s = s.replace(/\.sources\.json$/i, '');
    s = s.replace(/\.(md|markdown|json|pdf)$/i, '');
    // Strip trailing download copy suffix like " (1)", " (2)", "_(1)"
    s = s.replace(/[\s_-]*\(\d+\)\s*$/, '');
    return normalizeViSlug(s);
  }

  function detectFileKind(filename) {
    const lower = String(filename || '').normalize('NFC').trim().toLowerCase();
    if (/\.pdf$/i.test(lower)) return 'pdf';
    if (/\.sources\.json$/i.test(lower) || /\.json$/i.test(lower)) return 'json';
    if (/\.(md|markdown)$/i.test(lower)) return 'markdown';
    return 'unknown';
  }

  /**
   * Compute SHA-256 hex digest using Web Crypto (browser) or Node crypto.
   * Never uses NFKC (preserves β-hCG, SpO₂, 10⁹/L, ≥, ≤, −).
   */
  async function sha256Hex(text) {
    const str = String(text ?? '');
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
      const bytes = new TextEncoder().encode(str);
      const buf = await crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
    if (typeof require === 'function') {
      try {
        const nodeCrypto = require('node:crypto');
        return nodeCrypto.createHash('sha256').update(str, 'utf8').digest('hex');
      } catch (_) {}
    }
    // Deterministic fallback only if crypto unavailable
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return 'fallback_' + (h >>> 0).toString(16).padStart(8, '0');
  }

  /**
   * Normalized hash for formatting-insensitive comparison (strictly NFC + LF, NO NFKC).
   */
  async function sha256NormalizedHex(text) {
    const norm = String(text ?? '')
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n')
      .normalize('NFC')
      .replace(/[ \t]+$/gm, '')
      .trim();
    return sha256Hex(norm);
  }

  /**
   * Extract YAML frontmatter key/values without modifying the original Markdown.
   */
  function parseYamlFrontmatter(md) {
    const clean = String(md || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const m = clean.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
    if (!m) return { hasFrontmatter: false, meta: {}, body: clean };
    const meta = {};
    const lines = m[1].split('\n');
    for (const line of lines) {
      const kv = line.match(/^\s*([a-zA-Z0-9_-]+)\s*:\s*(.*)$/);
      if (kv) {
        let val = kv[2].trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (val === 'null' || val === '~' || val === '') val = null;
        else if (val === 'true') val = true;
        else if (val === 'false') val = false;
        else if (/^\d+$/.test(val)) val = Number(val);
        meta[kv[1].trim()] = val;
      }
    }
    return { hasFrontmatter: true, meta, body: clean.slice(m[0].length) };
  }

  /**
   * Extract H1 title from Markdown body if frontmatter title is absent.
   */
  function extractH1Title(body) {
    const lines = String(body || '').split('\n');
    let inCode = false;
    for (const l of lines) {
      if (/^\s*```/.test(l)) { inCode = !inCode; continue; }
      if (inCode) continue;
      const m = l.match(/^#\s+(.+)$/);
      if (m) return m[1].replace(/\s*\[Nguồn[^\]]*\]/gi, '').trim();
    }
    return '';
  }

  /**
   * Count words deterministically (whitespace-separated tokens after removing YAML frontmatter).
   */
  function countWords(body) {
    const cleaned = String(body || '')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/<[^>]+>/g, ' ')
      .trim();
    if (!cleaned) return 0;
    return cleaned.split(/\s+/).filter(Boolean).length;
  }

  /**
   * Extract normalized metadata from Markdown frontmatter and/or sources.json.
   * Never fabricates missing automation fields.
   */
  function extractLessonMetadata({ markdown = '', sources = null, mdFilename = '', jsonFilename = '', currentSubjectId = null, subjects = [] } = {}) {
    const { hasFrontmatter, meta: fm, body } = parseYamlFrontmatter(markdown);
    const s = sources && typeof sources === 'object' ? sources : {};

    const mdSubjectId = fm.subject_id || fm.book_id || null;
    const jsonSubjectId = s.subject_id || s.book_id || null;
    const mdLessonId = fm.lesson_id || null;
    const jsonLessonId = s.lesson_id || null;
    const mdRequestId = fm.request_id || null;
    const jsonRequestId = s.request_id || null;

    const h1Title = extractH1Title(body);
    const title = fm.title || fm.lesson_title || s.title || s.lesson_title || h1Title ||
      (mdFilename ? mdFilename.replace(/\.(md|markdown)$/i, '').replace(/[-_]+/g, ' ').trim() : '') ||
      (jsonFilename ? jsonFilename.replace(/\.sources\.json$|\.json$/i, '').replace(/[-_]+/g, ' ').trim() : '') ||
      'Bài soạn chưa đặt tên';

    // Identify subject_id by priority: exact ID -> current open subject -> null
    const rawSubjId = mdSubjectId || jsonSubjectId || null;
    const knownSubjIds = new Set((subjects || []).map((x) => x.id));
    let resolvedSubjectId = null;
    let subjectMatchSource = 'none';

    if (rawSubjId && knownSubjIds.has(rawSubjId)) {
      resolvedSubjectId = rawSubjId;
      subjectMatchSource = 'exact_metadata';
    } else if (rawSubjId) {
      resolvedSubjectId = rawSubjId;
      subjectMatchSource = 'new_subject_metadata';
    } else if (currentSubjectId) {
      resolvedSubjectId = currentSubjectId;
      subjectMatchSource = 'active_subject';
    }

    const suggestedLessonId = mdLessonId || jsonLessonId || normalizeViSlug(title || normalizeFilenameStem(mdFilename || jsonFilename)) || 'bai-soan-moi';

    return {
      has_frontmatter: hasFrontmatter,
      schema_version: fm.schema_version || s.schema_version || null,
      subject_id: resolvedSubjectId,
      raw_md_subject_id: mdSubjectId,
      raw_json_subject_id: jsonSubjectId,
      subject_match_source: subjectMatchSource,
      subject_mismatch_with_active: Boolean(rawSubjId && currentSubjectId && rawSubjId !== currentSubjectId),
      lesson_id: suggestedLessonId,
      lesson_id_inferred: !(mdLessonId || jsonLessonId),
      raw_md_lesson_id: mdLessonId,
      raw_json_lesson_id: jsonLessonId,
      title: String(title).trim(),
      academic_year: fm.academic_year || s.academic_year || null,
      semester: fm.semester || s.semester || null,
      version: fm.version ?? s.version ?? null,
      audit_status: fm.audit_status || s.audit?.audit_status || s.audit_status || null,
      created_at: fm.created_at || s.created_at || null,
      updated_at: fm.updated_at || s.updated_at || null,
      notebook_id: fm.notebook_id || s.notebook_id || null,
      request_id: mdRequestId || jsonRequestId || null,
      raw_md_request_id: mdRequestId,
      raw_json_request_id: jsonRequestId,
      workflow_version: fm.workflow_version || s.workflow_version || null,
      generation_mode: fm.generation_mode || s.generation_mode || null,
      parent_revision: fm.parent_revision ?? s.parent_revision ?? null,
      source_fingerprint: fm.source_fingerprint || s.source_fingerprint || null,
      generated_at: fm.generated_at || s.generated_at || null,
    };
  }

  /**
   * Smart File Pairing (Phase 3):
   * Input: array of { name, text, size? }
   * Returns: { bundles: [...], rejectedPdfs: [...], unsupportedFiles: [...] }
   */
  function pairLessonFiles(rawFiles) {
    const mdItems = [];
    const jsonItems = [];
    const rejectedPdfs = [];
    const unsupportedFiles = [];

    for (const f of rawFiles || []) {
      const name = String(f.name || '').normalize('NFC');
      const kind = detectFileKind(name);
      if (kind === 'pdf') {
        rejectedPdfs.push({
          name,
          status: 'PDF_REJECTED',
          message: 'Đây là tài liệu PDF. Bạn có thể sử dụng chức năng Xử lý tài liệu scan trước khi nhập bài.',
        });
        continue;
      }
      if (kind === 'markdown') {
        const text = String(f.text ?? '');
        const { meta } = parseYamlFrontmatter(text);
        mdItems.push({
          name,
          stem: normalizeFilenameStem(name),
          text,
          size: f.size ?? text.length,
          subject_id: meta.subject_id || meta.book_id || null,
          lesson_id: meta.lesson_id || null,
          request_id: meta.request_id || null,
          source_map_ref: meta.source_map || meta.sources_file || null,
        });
      } else if (kind === 'json') {
        const text = String(f.text ?? '');
        let parsed = null;
        let parseError = null;
        try {
          parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            parseError = 'JSON gốc phải là một đối tượng (object).';
            parsed = null;
          }
        } catch (err) {
          parseError = `JSON sai cú pháp: ${err.message}`;
        }
        jsonItems.push({
          name,
          stem: normalizeFilenameStem(name),
          text,
          size: f.size ?? text.length,
          parsed,
          parseError,
          subject_id: parsed?.subject_id || parsed?.book_id || null,
          lesson_id: parsed?.lesson_id || null,
          request_id: parsed?.request_id || null,
          markdown_file_ref: parsed?.markdown_file || parsed?.file || null,
        });
      } else {
        unsupportedFiles.push({
          name,
          message: 'Định dạng tệp không được hỗ trợ. Chỉ nhận .md, .markdown và .sources.json.',
        });
      }
    }

    const usedJsonIdx = new Set();
    const bundles = [];

    for (const md of mdItems) {
      const candidates = [];

      jsonItems.forEach((js, idx) => {
        if (usedJsonIdx.has(idx)) return;
        // Check metadata conflict first: if BOTH specify lesson_id or subject_id and they DISAGREE -> never pair by filename!
        const lessonConflict = Boolean(md.lesson_id && js.lesson_id && md.lesson_id !== js.lesson_id);
        const subjectConflict = Boolean(md.subject_id && js.subject_id && md.subject_id !== js.subject_id);
        if (lessonConflict || subjectConflict) {
          // If stem matches despite metadata conflict, record explicit METADATA_CONFLICT
          if (md.stem && js.stem && md.stem === js.stem) {
            candidates.push({ idx, priority: 0, reason: 'METADATA_CONFLICT', conflict: true });
          }
          return;
        }

        // Priority 1: Exact subject_id + lesson_id match
        if (md.lesson_id && js.lesson_id && md.lesson_id === js.lesson_id &&
            (!md.subject_id || !js.subject_id || md.subject_id === js.subject_id)) {
          candidates.push({ idx, priority: 1, reason: 'subject_lesson_id' });
          return;
        }
        // Priority 2: request_id match
        if (md.request_id && js.request_id && md.request_id === js.request_id) {
          candidates.push({ idx, priority: 2, reason: 'request_id' });
          return;
        }
        // Priority 3: Explicit file reference in metadata
        if (
          (md.source_map_ref && normalizeFilenameStem(md.source_map_ref) === js.stem) ||
          (js.markdown_file_ref && normalizeFilenameStem(js.markdown_file_ref) === md.stem)
        ) {
          candidates.push({ idx, priority: 3, reason: 'explicit_metadata_link' });
          return;
        }
        // Priority 4: Normalized filename stem match
        if (md.stem && js.stem && md.stem === js.stem) {
          candidates.push({ idx, priority: 4, reason: 'filename_stem' });
        }
      });

      const conflictCand = candidates.find((c) => c.conflict);
      if (conflictCand) {
        usedJsonIdx.add(conflictCand.idx);
        bundles.push({
          mdFile: md,
          jsonFile: jsonItems[conflictCand.idx],
          pairStatus: 'METADATA_CONFLICT',
          pairReason: 'Tên tệp trùng nhau nhưng metadata subject_id hoặc lesson_id mâu thuẫn.',
        });
        continue;
      }

      if (candidates.length === 0) {
        bundles.push({
          mdFile: md,
          jsonFile: null,
          pairStatus: 'MD_ONLY',
          pairReason: 'Chỉ có tệp Markdown (tương thích chế độ bài cũ).',
        });
        continue;
      }

      candidates.sort((a, b) => a.priority - b.priority);
      const bestPrio = candidates[0].priority;
      const topTies = candidates.filter((c) => c.priority === bestPrio);

      if (topTies.length > 1) {
        bundles.push({
          mdFile: md,
          jsonFile: null,
          ambiguousJsonCandidates: topTies.map((t) => jsonItems[t.idx]),
          pairStatus: 'PAIR_AMBIGUOUS',
          pairReason: `Có ${topTies.length} tệp JSON cùng khớp mức ưu tiên — cần chọn thủ công.`,
        });
        continue;
      }

      const chosen = candidates[0];
      usedJsonIdx.add(chosen.idx);
      const js = jsonItems[chosen.idx];
      bundles.push({
        mdFile: md,
        jsonFile: js,
        pairStatus: js.parseError ? 'INVALID_JSON' : 'READY',
        pairReason: js.parseError || `Đã ghép tự động (${chosen.reason}).`,
      });
    }

    // Remaining unpaired JSON files -> JSON_ONLY or INVALID_JSON
    jsonItems.forEach((js, idx) => {
      if (usedJsonIdx.has(idx)) return;
      bundles.push({
        mdFile: null,
        jsonFile: js,
        pairStatus: js.parseError ? 'INVALID_JSON' : 'JSON_ONLY',
        pairReason: js.parseError || 'Chỉ có tệp bản đồ nguồn (.sources.json) chưa có Markdown tương ứng.',
      });
    });

    return { bundles, rejectedPdfs, unsupportedFiles };
  }

  /**
   * Validation Engine (Phase 5): Markdown + JSON + Cross-file + Academic Integrity.
   */
  function validateLessonBundle({ markdown = null, sources = null, jsonParseError = null, pairStatus = 'READY', meta = {} }) {
    const errors = [];   // BLOCKING_ERROR
    const warnings = []; // WARNING
    const info = [];     // INFO

    const add = (sev, code, message) => {
      const entry = { severity: sev, code, message };
      if (sev === 'BLOCKING_ERROR') errors.push(entry);
      else if (sev === 'WARNING') warnings.push(entry);
      else info.push(entry);
    };

    if (pairStatus === 'METADATA_CONFLICT') {
      add('BLOCKING_ERROR', 'METADATA_CONFLICT', 'Metadata subject_id hoặc lesson_id giữa Markdown và sources.json mâu thuẫn.');
    }
    if (pairStatus === 'PAIR_AMBIGUOUS') {
      add('BLOCKING_ERROR', 'PAIR_AMBIGUOUS', 'Có nhiều tệp bản đồ nguồn cùng khớp — cần xác nhận ghép thủ công.');
    }
    if (jsonParseError) {
      add('BLOCKING_ERROR', 'INVALID_JSON', jsonParseError);
    }

    const hasMd = typeof markdown === 'string';
    const hasJson = Boolean(sources && typeof sources === 'object');

    if (!hasMd && !hasJson) {
      add('BLOCKING_ERROR', 'EMPTY_BUNDLE', 'Không có nội dung Markdown hoặc JSON hợp lệ.');
    }

    // --- 5.1 Markdown Validation ---
    let parsedMd = null;
    if (hasMd) {
      if (!markdown.replace(/^\uFEFF/, '').trim()) {
        add('BLOCKING_ERROR', 'EMPTY_MARKDOWN', 'Tệp Markdown rỗng, không có nội dung.');
      } else {
        if (markdown.charCodeAt(0) === 0xFEFF) {
          add('INFO', 'UTF8_BOM', 'Tệp có UTF-8 BOM (đã xử lý an toàn).');
        }
        if (markdown.includes('\uFFFD')) {
          add('WARNING', 'REPLACEMENT_CHAR', 'Phát hiện ký tự lỗi mã hóa (U+FFFD) trong Markdown.');
        }
        // Check unsafe HTML/script (flagged, sanitized at render, never executed)
        if (/<script\b|javascript:|on(?:error|load|click|mouseover)\s*=/i.test(markdown)) {
          add('WARNING', 'UNSAFE_HTML_DETECTED', 'Phát hiện thẻ script hoặc thuộc tính sự kiện nguy hiểm — trình đọc sẽ tự chặn khi hiển thị.');
        }
        // Check prototype pollution keys in JSON later; here check unclosed <details>
        const openDetails = (markdown.match(/<details\b[^>]*>/gi) || []).length;
        const closeDetails = (markdown.match(/<\/details>/gi) || []).length;
        if (openDetails !== closeDetails) {
          add('WARNING', 'UNBALANCED_DETAILS', `Số thẻ mở <details> (${openDetails}) và đóng </details> (${closeDetails}) chưa khớp.`);
        }
        if (renderer?.parseMedicalMarkdown) {
          parsedMd = renderer.parseMedicalMarkdown(markdown, { sourcesData: hasJson ? sources : null });
        }
      }
    }

    // --- 5.2 JSON Validation ---
    if (hasJson) {
      // Prototype pollution guard
      const rawJsonStr = JSON.stringify(sources);
      if (/"__proto__"\s*:|"constructor"\s*:|"prototype"\s*:/i.test(rawJsonStr)) {
        add('BLOCKING_ERROR', 'PROTOTYPE_POLLUTION_KEY', 'Tệp JSON chứa khóa nguy hiểm (__proto__/constructor/prototype).');
      }
      if (!sources.schema_version) {
        add('WARNING', 'MISSING_SCHEMA_VERSION', 'sources.json chưa khai báo schema_version.');
      }
      if (sources.sources && !Array.isArray(sources.sources)) {
        add('BLOCKING_ERROR', 'INVALID_SOURCES_ARRAY', 'Trường sources trong JSON phải là mảng.');
      }
      if (sources.evidence && !Array.isArray(sources.evidence)) {
        add('BLOCKING_ERROR', 'INVALID_EVIDENCE_ARRAY', 'Trường evidence trong JSON phải là mảng.');
      }
      if (sources.questions && !Array.isArray(sources.questions)) {
        add('BLOCKING_ERROR', 'INVALID_QUESTIONS_ARRAY', 'Trường questions trong JSON phải là mảng.');
      }

      // Duplicate Source / Evidence / Transcript IDs inside JSON
      const checkDup = (arr, field, code, label) => {
        if (!Array.isArray(arr)) return;
        const seen = new Set();
        const dups = new Set();
        for (const x of arr) {
          const id = x?.[field];
          if (!id) continue;
          if (seen.has(id)) dups.add(id);
          seen.add(id);
        }
        if (dups.size) add('WARNING', code, `${label} bị trùng mã: ${Array.from(dups).join(', ')}.`);
      };
      checkDup(sources.sources, 'source_id', 'DUP_SOURCE_ID', 'Nguồn (source_id)');
      checkDup(sources.evidence, 'evidence_id', 'DUP_EVIDENCE_ID', 'Bằng chứng (evidence_id)');
      checkDup(sources.transcripts, 'transcript_id', 'DUP_TRANSCRIPT_ID', 'Transcript (transcript_id)');

      // Evidence pointing to non-existent source_id
      const srcIds = new Set((sources.sources || []).map((x) => x.source_id));
      const badEv = (sources.evidence || []).filter((e) => e.source_id && !srcIds.has(e.source_id));
      if (badEv.length) {
        add('WARNING', 'EVIDENCE_SOURCE_MISMATCH', `${badEv.length} bằng chứng tham chiếu source_id không có trong danh sách sources[].`);
      }
    } else if (hasMd && pairStatus === 'MD_ONLY') {
      add('WARNING', 'MD_ONLY', 'Chưa có tệp bản đồ nguồn (.sources.json) — bài sẽ nhập ở chế độ tương thích bài cũ.');
    }

    // --- 5.3 Cross-file Validation ---
    if (hasMd && parsedMd?.citationIndex) {
      const sum = parsedMd.citationIndex.summary;
      if (sum.unresolved > 0) {
        add('WARNING', 'UNRESOLVED_CITATIONS', `Có ${sum.unresolved} lượt trích dẫn tham chiếu nguồn chưa tồn tại trong sources.json.`);
      }
      if (sum.ambiguous > 0) {
        add('WARNING', 'AMBIGUOUS_CITATIONS', `Có ${sum.ambiguous} lượt trích dẫn có nhiều ứng viên bằng chứng (AMBIGUOUS).`);
      }
      if (sum.sourceOnly > 0) {
        add('WARNING', 'SOURCE_ONLY_CITATIONS', `Có ${sum.sourceOnly} lượt trích dẫn chỉ nêu tên nguồn, thiếu trang/slide.`);
      }
    }

    if (hasMd && parsedMd?.stats) {
      if (parsedMd.stats.needsReview > 0) {
        add('WARNING', 'NEEDS_REVIEW_ITEMS', `Bài có ${parsedMd.stats.needsReview} mục NEEDS_REVIEW cần đối chiếu nguồn gốc.`);
      }
      if (parsedMd.stats.imagePending > 0) {
        add('WARNING', 'IMAGE_PENDING_ITEMS', `Bài có ${parsedMd.stats.imagePending} vị trí chờ bổ sung hình ảnh (IMAGE_PENDING).`);
      }
    }

    if (hasMd && questionBank?.extractLessonQuestions) {
      const qs = questionBank.extractLessonQuestions({
        subjectId: meta.subject_id || 'unknown',
        lessonId: meta.lesson_id || 'unknown',
        lessonTitle: meta.title || '',
        markdown,
        sourcesData: hasJson ? sources : null,
      });
      const noAns = qs.filter((q) => !q.has_answer);
      if (noAns.length > 0) {
        add('WARNING', 'QUESTIONS_WITHOUT_ANSWER', `Có ${noAns.length} câu hỏi chưa có đáp án tương ứng.`);
      }
      info.push({ severity: 'INFO', code: 'QUESTION_COUNT', message: `Phát hiện ${qs.length} câu hỏi vấn đáp (${qs.length - noAns.length} có đáp án).` });
    }

    // Metadata mismatches
    if (meta.raw_md_subject_id && meta.raw_json_subject_id && meta.raw_md_subject_id !== meta.raw_json_subject_id) {
      add('BLOCKING_ERROR', 'SUBJECT_MISMATCH', `Mâu thuẫn môn học: Markdown (${meta.raw_md_subject_id}) khác JSON (${meta.raw_json_subject_id}).`);
    }
    if (meta.raw_md_lesson_id && meta.raw_json_lesson_id && meta.raw_md_lesson_id !== meta.raw_json_lesson_id) {
      add('BLOCKING_ERROR', 'LESSON_MISMATCH', `Mâu thuẫn mã bài: Markdown (${meta.raw_md_lesson_id}) khác JSON (${meta.raw_json_lesson_id}).`);
    }
    if (meta.subject_mismatch_with_active) {
      add('WARNING', 'ACTIVE_SUBJECT_DIFFERS', `Tệp thuộc môn "${meta.subject_id}", khác với môn bạn đang mở. Hãy kiểm tra lại môn đích.`);
    }

    const structurallyValid = errors.length === 0;
    const academicallyVerified = Boolean(
      structurallyValid &&
      meta.audit_status === 'FULLY_VERIFIED' &&
      warnings.filter((w) => ['NEEDS_REVIEW_ITEMS', 'UNRESOLVED_CITATIONS', 'AMBIGUOUS_CITATIONS'].includes(w.code)).length === 0
    );

    return {
      structurally_valid: structurallyValid,
      academically_verified: academicallyVerified,
      can_import: structurallyValid,
      errors,
      warnings,
      info,
      parsedMd,
    };
  }

  /**
   * Compare two lesson revisions using stable IDs (Phase 8.2). Zero AI calls.
   */
  function compareRevisions(oldRec, newBundle) {
    if (!oldRec) return null;
    const oldMd = oldRec.markdown || '';
    const newMd = newBundle.markdown ?? oldMd;
    const oldSrc = oldRec.sources || null;
    const newSrc = newBundle.sources !== undefined ? newBundle.sources : oldSrc;

    const oldBody = parseYamlFrontmatter(oldMd).body;
    const newBody = parseYamlFrontmatter(newMd).body;
    const oldWords = countWords(oldBody);
    const newWords = countWords(newBody);

    const getHeadings = (md) => {
      const out = [];
      for (const l of String(md || '').split('\n')) {
        const m = l.match(/^(#{2,4})\s+(.+)$/);
        if (m) out.push(m[2].replace(/\s*\[Nguồn[^\]]*\]/gi, '').trim());
      }
      return out;
    };

    const diffSet = (a, b) => {
      const sa = new Set(a);
      const sb = new Set(b);
      return {
        added: Array.from(sb).filter((x) => !sa.has(x)),
        removed: Array.from(sa).filter((x) => !sb.has(x)),
      };
    };

    const secDiff = diffSet(getHeadings(oldBody), getHeadings(newBody));
    const qOld = (oldSrc?.questions || []).map((q) => q.question_id);
    const qNew = (newSrc?.questions || []).map((q) => q.question_id);
    const qDiff = diffSet(qOld, qNew);

    const sOld = (oldSrc?.sources || []).map((s) => s.source_id);
    const sNew = (newSrc?.sources || []).map((s) => s.source_id);
    const sDiff = diffSet(sOld, sNew);

    const trOld = (oldSrc?.transcripts || []).map((t) => t.transcript_id);
    const trNew = (newSrc?.transcripts || []).map((t) => t.transcript_id);
    const trDiff = diffSet(trOld, trNew);

    const figOld = (oldSrc?.figures || []).map((f) => f.figure_id);
    const figNew = (newSrc?.figures || []).map((f) => f.figure_id);
    const figDiff = diffSet(figOld, figNew);

    const revOld = (oldMd.match(/\[!NEEDS_REVIEW\]/gi) || []).length;
    const revNew = (newMd.match(/\[!NEEDS_REVIEW\]/gi) || []).length;

    return {
      title_before: oldRec.title || '',
      title_after: newBundle.title || oldRec.title || '',
      title_changed: (oldRec.title || '') !== (newBundle.title || oldRec.title || ''),
      words_before: oldWords,
      words_after: newWords,
      words_delta: newWords - oldWords,
      sections_added: secDiff.added,
      sections_removed: secDiff.removed,
      questions_added: qDiff.added,
      questions_removed: qDiff.removed,
      sources_added: sDiff.added,
      sources_removed: sDiff.removed,
      transcripts_added: trDiff.added,
      transcripts_removed: trDiff.removed,
      figures_added: figDiff.added,
      figures_removed: figDiff.removed,
      needs_review_before: revOld,
      needs_review_after: revNew,
      summary: [
        newWords !== oldWords ? `${newWords - oldWords > 0 ? '+' : ''}${newWords - oldWords} từ` : 'Cùng số từ',
        secDiff.added.length ? `+${secDiff.added.length} mục` : '',
        secDiff.removed.length ? `-${secDiff.removed.length} mục` : '',
        qDiff.added.length ? `+${qDiff.added.length} câu hỏi` : '',
        sDiff.added.length ? `+${sDiff.added.length} nguồn` : '',
      ].filter(Boolean).join(' · '),
    };
  }

  /**
   * Detect user-inserted images in an edited Markdown and check compatibility with incoming Markdown (Phase 9.2).
   */
  function analyzeImagePreservation(localEditedMd, incomingMd, incomingSources) {
    const imgRe = /!\[([^\]]*)\]\(([^)]+)\)/g;
    const localImgs = Array.from(String(localEditedMd || '').matchAll(imgRe)).map((m) => ({
      alt: m[1],
      url: m[2],
      full: m[0],
      figId: (m[1].match(/\bIMG-\d{3}\b/i) || [])[0]?.toUpperCase() || null,
    }));
    if (!localImgs.length) return { preserved: [], orphaned: [], mergedMarkdown: incomingMd };

    const incomingFigs = new Set((incomingSources?.figures || []).map((f) => String(f.figure_id || '').toUpperCase()));
    const preserved = [];
    const orphaned = [];
    let mergedMd = String(incomingMd || '');

    for (const img of localImgs) {
      if (mergedMd.includes(img.url)) {
        preserved.push(img);
        continue;
      }
      // If incoming still has the exact same IMG-xxx placeholder, keep user's image alongside/inside it
      if (img.figId && (incomingFigs.has(img.figId) || mergedMd.includes(img.figId))) {
        preserved.push(img);
        const placeholderRe = new RegExp(`(>\\s*\\[!IMAGE_PENDING\\][^\\n]*${img.figId}[^\\n]*)`, 'i');
        if (placeholderRe.test(mergedMd)) {
          mergedMd = mergedMd.replace(placeholderRe, `$1\n>\n> ${img.full}`);
        }
      } else {
        orphaned.push({
          type: 'IMAGE',
          figure_id: img.figId,
          alt: img.alt,
          url: img.url,
          reason: 'Vị trí ảnh hoặc Figure ID không còn khớp trong bản cập nhật mới — giữ lại để liên kết thủ công.',
        });
      }
    }

    return { preserved, orphaned, mergedMarkdown: mergedMd };
  }

  /**
   * Duplicate Detection, Versioning & 3-Way Personal Edit Check (Phase 8 & Phase 9.1).
   */
  async function detectDuplicate({
    subjectId,
    lessonId,
    markdown,
    sources,
    contentHash,
    sourcesHash,
    meta = {},
    existingRecord = null,
    personalDraft = null,
    reg = registry,
  }) {
    const existing = existingRecord || reg.getLesson(subjectId, lessonId);
    const sameContentOtherLesson = contentHash
      ? reg.findLessonByContentHash(contentHash, `${subjectId}::${lessonId}`)
      : null;
    const sameReqLesson = meta.request_id ? reg.findLessonByRequestId(meta.request_id) : null;

    const flags = [];
    let status = 'READY';
    let conflictType = null;
    let threeWay = null;

    // CASE 9: Same request_id received multiple times
    if (sameReqLesson) {
      if (sameReqLesson.content_hash === contentHash && (sameReqLesson.sources_hash || null) === (sourcesHash || null)) {
        return {
          status: 'DUPLICATE',
          conflictType: 'IDEMPOTENT_REQUEST_ID',
          existing: sameReqLesson,
          flags: [{ severity: 'INFO', code: 'IDEMPOTENT_REQUEST', message: `Yêu cầu ${meta.request_id} đã được nhập trước đó với nội dung giống hệt.` }],
          diff: null,
          threeWay: null,
        };
      }
      flags.push({
        severity: 'WARNING',
        code: 'REQUEST_ID_CONFLICT',
        message: `Cùng mã yêu cầu (${meta.request_id}) nhưng nội dung khác với bản đã nhập — cần xác nhận.`,
      });
      conflictType = 'REQUEST_ID_CONFLICT';
    }

    // CASE 5: Different lesson_id but identical Markdown content
    if (!existing && sameContentOtherLesson) {
      flags.push({
        severity: 'WARNING',
        code: 'CONTENT_DUPLICATE_OTHER_ID',
        message: `Nội dung trùng với bài "${sameContentOtherLesson.title}" (${sameContentOtherLesson.subject_id}/${sameContentOtherLesson.lesson_id}). Không tự hợp nhất.`,
      });
    }

    if (!existing) {
      return {
        status: conflictType ? 'NEEDS_REVIEW' : 'READY',
        conflictType,
        existing: null,
        flags,
        diff: null,
        threeWay: null,
      };
    }

    // Existing lesson with same (subject_id, lesson_id)
    const mdSame = markdown === null ? true : existing.content_hash === contentHash;
    const jsonSame = sources === null ? (existing.sources_hash === null) : existing.sources_hash === sourcesHash;

    // CASE 1: Identical Markdown and JSON
    if (mdSame && jsonSame && markdown !== null) {
      return {
        status: 'DUPLICATE',
        conflictType: 'EXACT_DUPLICATE',
        existing,
        flags: [{ severity: 'INFO', code: 'NO_CHANGES', message: 'Bài không có thay đổi so với phiên bản hiện tại.' }],
        diff: null,
        threeWay: null,
      };
    }

    // CASE 10: parent_revision mismatch
    if (meta.parent_revision !== null && meta.parent_revision !== undefined && meta.parent_revision !== existing.revision) {
      flags.push({
        severity: 'WARNING',
        code: 'PARENT_REVISION_MISMATCH',
        message: `parent_revision (r${meta.parent_revision}) không khớp với phiên bản hiện tại (r${existing.revision}).`,
      });
      conflictType = 'PARENT_REVISION_MISMATCH';
    }

    // CASE 8: Downgrade version warning
    if (typeof meta.version === 'number' && typeof existing.revision === 'number' && meta.version < existing.revision) {
      flags.push({
        severity: 'WARNING',
        code: 'VERSION_DOWNGRADE',
        message: `Phiên bản mới nhập (v${meta.version}) cũ hơn phiên bản đang dùng (r${existing.revision}).`,
      });
    }

    // CASE 4: Incoming Markdown has no JSON while existing lesson HAS JSON -> preserve old JSON with warning
    if (markdown !== null && !sources && existing.sources) {
      flags.push({
        severity: 'WARNING',
        code: 'MISSING_JSON_ON_UPDATE',
        message: 'Bản cập nhật không kèm sources.json — sẽ giữ nguyên bản đồ nguồn cũ và đánh dấu cần đối chiếu.',
      });
    }

    // CASE 3: JSON-only update
    if (markdown === null && sources !== null) {
      status = 'UPDATE_AVAILABLE';
      conflictType = conflictType || 'JSON_ONLY_UPDATE';
    } else {
      status = 'UPDATE_AVAILABLE';
    }

    // CASE 7: Personal edit conflict (3-way check: BASE vs LOCAL vs INCOMING)
    if (personalDraft && typeof personalDraft.content === 'string') {
      const localHash = await sha256Hex(personalDraft.content);
      const baseHash = personalDraft.baseSha256 || existing.content_hash;
      const localChanged = localHash !== baseHash;
      const incomingChanged = contentHash !== baseHash;

      if (localChanged && incomingChanged && localHash !== contentHash) {
        status = 'PERSONAL_EDIT_CONFLICT';
        conflictType = 'PERSONAL_EDIT_CONFLICT';
        threeWay = {
          decision: 'CONFLICT',
          base_equals_local: false,
          base_equals_incoming: false,
          local_equals_incoming: false,
          has_reliable_base: Boolean(personalDraft.baseSha256 || existing.content_hash),
        };
        flags.push({
          severity: 'WARNING',
          code: 'PERSONAL_EDIT_CONFLICT',
          message: 'Bài hiện tại đang có chỉnh sửa cá nhân khác với bản cập nhật — không tự ghi đè.',
        });
      } else if (localChanged && !incomingChanged) {
        threeWay = { decision: 'KEEP_LOCAL', base_equals_local: false, base_equals_incoming: true, local_equals_incoming: false };
      } else if (localHash === contentHash) {
        threeWay = { decision: 'NO_OP', base_equals_local: false, base_equals_incoming: false, local_equals_incoming: true };
        status = 'DUPLICATE';
      } else {
        threeWay = { decision: 'SAFE_UPDATE', base_equals_local: true, base_equals_incoming: false, local_equals_incoming: false };
      }
    }

    const diff = compareRevisions(existing, {
      title: meta.title,
      markdown: markdown !== null ? markdown : existing.markdown,
      sources: sources !== null ? sources : existing.sources,
    });

    return { status, conflictType, existing, flags, diff, threeWay };
  }

  /**
   * Build Preview & Dynamic Overview Stats (Phase 6) — completely isolated from active reader state.
   */
  function buildImportPreview({ markdown = '', sources = null, meta = {}, validation = null }) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const { body } = parseYamlFrontmatter(markdown);
    const parsed = validation?.parsedMd || (renderer?.parseMedicalMarkdown
      ? renderer.parseMedicalMarkdown(markdown, { sourcesData: sources })
      : { html: '', headings: [], stats: {}, citationIndex: null });

    const headingsH2H4 = (parsed.headings || []).filter((h) => h.depth >= 2 && h.depth <= 4).length;
    const ci = parsed.citationIndex;
    const extractedQs = questionBank?.extractLessonQuestions
      ? questionBank.extractLessonQuestions({
          subjectId: meta.subject_id || 'preview',
          lessonId: meta.lesson_id || 'preview',
          lessonTitle: meta.title || '',
          markdown,
          sourcesData: sources,
        })
      : [];

    const allCases = Array.isArray(sources?.clinical_cases) ? sources.clinical_cases : [];
    const lecturerCases = allCases.filter((c) => c.learning_priority === 1 || String(c.case_type || '').includes('lecturer')).length;
    const studentCases = allCases.length - lecturerCases;

    const mdImages = (body.match(/!\[[^\]]*\]\([^)]+\)/g) || []).length;
    const transcriptCount = Array.isArray(sources?.transcripts)
      ? sources.transcripts.length
      : (body.match(/\*\*GHI ÂM LAO P[12]\s*·\s*P[12]-T\d{2}\*\*/g) || []).length;

    const stats = {
      title: meta.title,
      markdown_bytes: typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(markdown).length : Buffer.byteLength(markdown, 'utf8'),
      sources_bytes: sources ? (typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(JSON.stringify(sources)).length : Buffer.byteLength(JSON.stringify(sources), 'utf8')) : 0,
      word_count: countWords(body),
      word_count_method: 'whitespace_tokens_excluding_frontmatter_and_code',
      headings_h2_h4: headingsH2H4,
      source_count: sources?.sources?.length ?? (ci?.summary?.uniqueSourcesCited ?? 0),
      citation_count: ci?.summary?.totalOccurrences ?? 0,
      question_count: extractedQs.length,
      answer_count: extractedQs.filter((q) => q.has_answer).length,
      transcript_count: transcriptCount,
      lecturer_case_count: allCases.length ? lecturerCases : null,
      student_case_count: allCases.length ? studentCases : null,
      table_count: parsed.stats?.tables ?? (Array.isArray(sources?.tables) ? sources.tables.length : 0),
      flowchart_count: parsed.stats?.flowcharts ?? (Array.isArray(sources?.flowcharts) ? sources.flowcharts.length : 0),
      existing_image_count: mdImages,
      image_pending_count: parsed.stats?.imagePending ?? (markdown.match(/\[!IMAGE_PENDING\]/gi) || []).length,
      needs_review_count: parsed.stats?.needsReview ?? (markdown.match(/\[!NEEDS_REVIEW\]/gi) || []).length,
      preview_ms: Number(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0).toFixed(2)),
    };

    return {
      stats,
      previewHtml: parsed.html || '',
      sourcesList: Array.isArray(sources?.sources) ? sources.sources : [],
    };
  }

  /**
   * Main Automation-Ready Entry Point: prepareImport()
   * Accepts either raw files array OR a direct programmatic bundle (LOCAL_BRIDGE / GEMINI_WORKFLOW / PASTE_MARKDOWN).
   * NEVER auto-commits to IndexedDB!
   */
  async function prepareImport(input, context = {}) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const reg = context.registry || registry;
    await reg.hydrate();

    const importMethod = IMPORT_METHODS.includes(input.import_method) ? input.import_method : 'FILE_PICKER';
    const subjects = context.subjects || [];
    const currentSubjectId = context.currentSubjectId || null;
    const getPersonalDraft = context.getPersonalDraft || (() => null);

    let paired = { bundles: [], rejectedPdfs: [], unsupportedFiles: [] };

    if (Array.isArray(input.files) && input.files.length > 0) {
      paired = pairLessonFiles(input.files);
    } else if (typeof input.markdown === 'string' || input.sources) {
      // Direct programmatic bundle (PASTE_MARKDOWN / LOCAL_BRIDGE / GEMINI_WORKFLOW / REMOTE_SYNC)
      const mdText = typeof input.markdown === 'string' ? input.markdown : null;
      let jsObj = null;
      let jsErr = null;
      if (input.sources && typeof input.sources === 'object') {
        jsObj = input.sources;
      } else if (typeof input.sourcesJsonText === 'string' && input.sourcesJsonText.trim()) {
        try {
          jsObj = JSON.parse(input.sourcesJsonText.replace(/^\uFEFF/, ''));
        } catch (err) {
          jsErr = `JSON sai cú pháp: ${err.message}`;
        }
      }
      paired.bundles.push({
        mdFile: mdText !== null ? { name: input.mdFilename || `${input.lesson_id || 'pasted'}.md`, text: mdText } : null,
        jsonFile: jsObj || jsErr ? { name: input.jsonFilename || `${input.lesson_id || 'pasted'}.sources.json`, parsed: jsObj, parseError: jsErr, text: jsObj ? JSON.stringify(jsObj) : (input.sourcesJsonText || '') } : null,
        pairStatus: jsErr ? 'INVALID_JSON' : (mdText === null ? 'JSON_ONLY' : (jsObj ? 'READY' : 'MD_ONLY')),
        pairReason: jsErr || (mdText === null ? 'Chỉ có JSON nguồn.' : (jsObj ? 'Nhận trực tiếp từ gói dữ liệu.' : 'Chỉ có Markdown.')),
      });
    }

    const preparedItems = [];
    const seenBatchKeys = new Map();

    for (let i = 0; i < paired.bundles.length; i++) {
      const b = paired.bundles[i];
      const mdText = b.mdFile ? b.mdFile.text : null;
      const jsObj = b.jsonFile && !b.jsonFile.parseError ? b.jsonFile.parsed : null;
      const jsText = b.jsonFile ? b.jsonFile.text : null;

      const meta = extractLessonMetadata({
        markdown: mdText || '',
        sources: jsObj,
        mdFilename: b.mdFile?.name || '',
        jsonFilename: b.jsonFile?.name || '',
        currentSubjectId: input.subject_id || currentSubjectId,
        subjects,
      });

      // Allow explicit override from programmatic input (while keeping validation honest)
      if (input.subject_id && !meta.raw_md_subject_id && !meta.raw_json_subject_id) meta.subject_id = input.subject_id;
      if (input.lesson_id && meta.lesson_id_inferred) { meta.lesson_id = input.lesson_id; meta.lesson_id_inferred = false; }
      if (input.request_id && !meta.request_id) meta.request_id = input.request_id;
      if (input.workflow_version && !meta.workflow_version) meta.workflow_version = input.workflow_version;
      if (input.generation_mode && !meta.generation_mode) meta.generation_mode = input.generation_mode;
      if (input.parent_revision !== undefined && input.parent_revision !== null && meta.parent_revision === null) {
        meta.parent_revision = input.parent_revision;
      }

      const contentHash = mdText !== null ? await sha256Hex(mdText) : null;
      const normalizedHash = mdText !== null ? await sha256NormalizedHex(mdText) : null;
      const sourcesHash = jsText !== null && !b.jsonFile?.parseError ? await sha256Hex(jsText) : null;
      const bundleHash = await sha256Hex(`${contentHash || ''}::${sourcesHash || ''}`);

      const validation = validateLessonBundle({
        markdown: mdText,
        sources: jsObj,
        jsonParseError: b.jsonFile?.parseError || null,
        pairStatus: b.pairStatus,
        meta,
      });

      const personalDraft = meta.subject_id && meta.lesson_id
        ? getPersonalDraft(meta.subject_id, meta.lesson_id)
        : null;

      const dupCheck = await detectDuplicate({
        subjectId: meta.subject_id,
        lessonId: meta.lesson_id,
        markdown: mdText,
        sources: jsObj,
        contentHash,
        sourcesHash,
        meta,
        personalDraft,
        reg,
      });

      // Merge duplicate/versioning flags into validation warnings/errors
      for (const fl of dupCheck.flags || []) {
        if (fl.severity === 'WARNING') validation.warnings.push(fl);
        else if (fl.severity === 'INFO') validation.info.push(fl);
      }

      // Check intra-batch collision (two bundles in the same bulk batch targeting same lesson)
      const batchKey = `${meta.subject_id || ''}::${meta.lesson_id || ''}`;
      if (seenBatchKeys.has(batchKey)) {
        validation.errors.push({
          severity: 'BLOCKING_ERROR',
          code: 'BATCH_CONFLICT',
          message: `Có nhiều gói trong cùng đợt nhập cùng trỏ tới bài "${meta.lesson_id}" — cần bỏ chọn bớt trước khi nhập.`,
        });
        validation.structurally_valid = false;
        validation.can_import = false;
      } else {
        seenBatchKeys.set(batchKey, i);
      }

      // JSON_ONLY requires existing target lesson to attach to
      if (b.pairStatus === 'JSON_ONLY' && !dupCheck.existing) {
        validation.errors.push({
          severity: 'BLOCKING_ERROR',
          code: 'JSON_ONLY_NO_TARGET',
          message: 'Không tìm thấy bài học hiện có khớp với bản đồ nguồn này để gắn vào.',
        });
        validation.structurally_valid = false;
        validation.can_import = false;
      }

      // Determine final unified status
      let finalStatus = b.pairStatus;
      if (!validation.can_import) {
        finalStatus = b.pairStatus === 'INVALID_JSON' || b.pairStatus === 'METADATA_CONFLICT' || b.pairStatus === 'PAIR_AMBIGUOUS'
          ? b.pairStatus
          : (b.pairStatus === 'JSON_ONLY' ? 'JSON_ONLY' : 'INVALID_MARKDOWN');
      } else if (dupCheck.status === 'DUPLICATE') {
        finalStatus = 'DUPLICATE';
      } else if (dupCheck.status === 'PERSONAL_EDIT_CONFLICT') {
        finalStatus = 'PERSONAL_EDIT_CONFLICT';
      } else if (dupCheck.status === 'UPDATE_AVAILABLE') {
        finalStatus = 'UPDATE_AVAILABLE';
      } else if (b.pairStatus === 'MD_ONLY') {
        finalStatus = 'MD_ONLY';
      } else if (validation.warnings.length > 0) {
        finalStatus = 'NEEDS_REVIEW';
      } else {
        finalStatus = 'READY';
      }

      const preview = mdText !== null
        ? buildImportPreview({ markdown: mdText, sources: jsObj, meta, validation })
        : (dupCheck.existing ? buildImportPreview({ markdown: dupCheck.existing.markdown, sources: jsObj, meta, validation }) : null);

      preparedItems.push({
        item_id: `item_${i + 1}`,
        import_method: importMethod,
        status: finalStatus,
        status_label_vi: STATUS_LABELS_VI[finalStatus] || finalStatus,
        pair_status: b.pairStatus,
        pair_reason: b.pairReason,
        md_filename: b.mdFile?.name || null,
        json_filename: b.jsonFile?.name || null,
        markdown: mdText,
        sources: jsObj,
        content_hash: contentHash,
        normalized_hash: normalizedHash,
        sources_hash: sourcesHash,
        bundle_hash: bundleHash,
        meta,
        validation,
        duplicate: dupCheck,
        preview,
        selected: validation.can_import && finalStatus !== 'DUPLICATE',
        conflict_resolution: finalStatus === 'PERSONAL_EDIT_CONFLICT' ? 'KEEP_EXISTING' : (dupCheck.existing ? 'UPDATE' : 'CREATE'),
        committed: false,
      });
    }

    const prepareMs = Number(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0).toFixed(2));
    return {
      import_method: importMethod,
      items: preparedItems,
      rejected_pdfs: paired.rejectedPdfs,
      unsupported_files: paired.unsupportedFiles,
      prepare_ms: prepareMs,
      committed: false, // Guaranteed: prepareImport NEVER commits!
    };
  }

  /**
   * Resolve conflict / user overrides on a prepared item before commit.
   */
  function resolveImportConflict(preparedItem, resolution = {}) {
    if (!preparedItem) return preparedItem;
    if (resolution.subject_id) preparedItem.meta.subject_id = resolution.subject_id;
    if (resolution.lesson_id) {
      preparedItem.meta.lesson_id = normalizeViSlug(resolution.lesson_id) || preparedItem.meta.lesson_id;
      preparedItem.meta.lesson_id_inferred = false;
    }
    if (resolution.title) preparedItem.meta.title = String(resolution.title).trim();
    if (resolution.action) preparedItem.conflict_resolution = resolution.action; // CREATE | UPDATE | IMPORT_AS_NEW | KEEP_EXISTING | UPDATE_PRESERVE_IMAGES
    return preparedItem;
  }

  /**
   * Atomic Commit of a single prepared item (Phase 10) + Incremental Hub Integration (Phase 11).
   */
  async function commitImport(preparedItem, options = {}) {
    const reg = options.registry || registry;
    if (!preparedItem) throw new Error('Thiếu gói dữ liệu bài soạn để nhập.');
    if (!preparedItem.validation?.can_import) {
      throw new Error('Bài soạn còn lỗi chặn (BLOCKING_ERROR), không thể nhập.');
    }

    const action = options.action || preparedItem.conflict_resolution || 'CREATE';
    if (action === 'KEEP_EXISTING' || preparedItem.status === 'DUPLICATE') {
      await reg.logHistoryOnly({
        subject_id: preparedItem.meta.subject_id,
        lesson_id: preparedItem.meta.lesson_id,
        title: preparedItem.meta.title,
        action: 'SKIPPED_DUPLICATE',
        revision: preparedItem.duplicate?.existing?.revision ?? null,
        status: 'SKIPPED',
        warning_count: preparedItem.validation.warnings.length,
        import_method: preparedItem.import_method,
        request_id: preparedItem.meta.request_id,
      });
      return { skipped: true, reason: action === 'KEEP_EXISTING' ? 'Người dùng giữ bản hiện tại.' : 'Bài trùng không có thay đổi.' };
    }

    const subjectId = preparedItem.meta.subject_id;
    let lessonId = preparedItem.meta.lesson_id;
    if (!subjectId || !lessonId) {
      throw new Error('Thiếu subject_id hoặc lesson_id hợp lệ.');
    }

    if (action === 'IMPORT_AS_NEW') {
      lessonId = `${lessonId}-v${Date.now().toString(36).slice(-4)}`;
    }

    const existing = action === 'IMPORT_AS_NEW' ? null : reg.getLesson(subjectId, lessonId);
    const nextRevision = existing ? (existing.revision || 1) + 1 : 1;

    // Preserve old Markdown on JSON-only update; preserve old JSON on MD-only update
    let finalMd = preparedItem.markdown !== null ? preparedItem.markdown : (existing?.markdown || '');
    const finalSources = preparedItem.sources !== null ? preparedItem.sources : (existing?.sources || null);
    const orphanEntries = [];

    // Phase 9.2: Preserve user-inserted images if personal draft existed
    const personalDraft = options.personalDraft || null;
    if (existing && personalDraft?.content) {
      const imgPres = analyzeImagePreservation(personalDraft.content, finalMd, finalSources);
      if (action === 'UPDATE_PRESERVE_IMAGES') {
        finalMd = imgPres.mergedMarkdown;
      }
      for (const orph of imgPres.orphaned) {
        orphanEntries.push({
          subject_id: subjectId,
          lesson_id: lessonId,
          revision: nextRevision,
          ...orph,
        });
      }
    }

    // Phase 9.3: Check if existing reading position anchor disappeared
    if (existing && options.readingPosition?.anchor) {
      const anchor = options.readingPosition.anchor;
      const newHeadings = preparedItem.validation?.parsedMd?.headings || [];
      if (!newHeadings.some((h) => h.id === anchor)) {
        orphanEntries.push({
          subject_id: subjectId,
          lesson_id: lessonId,
          revision: nextRevision,
          type: 'READING_ANCHOR',
          old_anchor: anchor,
          reason: 'Đề mục đang đọc trước đó không còn trong bản cập nhật mới.',
        });
      }
    }

    const contentHash = await sha256Hex(finalMd);
    const sourcesHash = finalSources ? await sha256Hex(JSON.stringify(finalSources)) : null;
    const bundleHash = await sha256Hex(`${contentHash}::${sourcesHash || ''}`);

    const historyAction = !existing
      ? 'IMPORT_NEW'
      : (preparedItem.markdown === null ? 'UPDATE_SOURCES' : 'UPDATE_LESSON');

    const lessonRecord = {
      subject_id: subjectId,
      lesson_id: lessonId,
      title: preparedItem.meta.title,
      schema_version: preparedItem.meta.schema_version || '1.0',
      markdown: finalMd,
      sources: finalSources,
      content_hash: contentHash,
      normalized_hash: preparedItem.normalized_hash || await sha256NormalizedHex(finalMd),
      sources_hash: sourcesHash,
      bundle_hash: bundleHash,
      revision: nextRevision,
      parent_revision: existing ? existing.revision : (preparedItem.meta.parent_revision ?? null),
      origin: 'local_import',
      import_method: preparedItem.import_method,
      audit_status: preparedItem.meta.audit_status || null,
      request_id: preparedItem.meta.request_id || null,
      workflow_version: preparedItem.meta.workflow_version || null,
      generation_mode: preparedItem.meta.generation_mode || (existing ? 'INCREMENTAL_UPDATE' : 'NEW_LESSON'),
      notebook_id: preparedItem.meta.notebook_id || null,
      source_fingerprint: preparedItem.meta.source_fingerprint || null,
      generated_at: preparedItem.meta.generated_at || null,
      change_summary: preparedItem.duplicate?.diff?.summary || (existing ? 'Cập nhật bài soạn' : 'Nhập bài mới'),
      sync_status: 'LOCAL_ONLY',
      warning_count: preparedItem.validation.warnings.length,
    };

    const tCommit0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const committed = await reg.commitLessonAtomic({
      lessonRecord,
      historyEntry: {
        action: historyAction,
        status: 'SUCCESS',
        warning_count: preparedItem.validation.warnings.length,
      },
      orphanEntries,
      expectedRevision: options.expectedRevision ?? (existing ? existing.revision : null),
      simulateError: options.simulateError || null,
    });
    const commitMs = Number(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - tCommit0).toFixed(2));
    preparedItem.committed = true;

    // Phase 11: Incremental Hub Index Refresh (zero full-library re-parse)
    const refreshStats = await refreshLessonIndexes(committed, options);

    return {
      skipped: false,
      record: committed,
      orphans: orphanEntries,
      commit_ms: commitMs,
      refresh: refreshStats,
      has_warnings: preparedItem.validation.warnings.length > 0,
      message: preparedItem.validation.warnings.length > 0
        ? 'Đã nhập bài. Còn một số nội dung cần kiểm tra.'
        : 'Đã thêm bài vào thư viện trên thiết bị này.',
    };
  }

  async function rollbackImport(subjectId, lessonId, targetRevision, options = {}) {
    const reg = options.registry || registry;
    const restored = await reg.rollbackToRevision(subjectId, lessonId, targetRevision);
    await refreshLessonIndexes(restored, options);
    return restored;
  }

  /**
   * Incrementally refresh Catalog, Search Engine & Question Bank for ONLY the affected lesson/subject.
   */
  async function refreshLessonIndexes(record, options = {}) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const stats = { catalog_ms: 0, search_ms: 0, qb_ms: 0 };

    if (typeof window !== 'undefined') {
      const tCat0 = performance.now();
      if (window.MedAtlasApp?.refreshCatalogFromRegistry) {
        window.MedAtlasApp.refreshCatalogFromRegistry(record.subject_id, record.lesson_id);
      }
      stats.catalog_ms = Number((performance.now() - tCat0).toFixed(2));

      const subj = window.MedAtlasApp?.getAllSubjects?.().find((s) => s.id === record.subject_id);
      const les = subj?.lessons?.find((l) => l.id === record.lesson_id);

      const tSearch0 = performance.now();
      if (window.MedAtlasSearch && subj && les) {
        window.MedAtlasSearch.setCatalog(window.MedAtlasApp.getAllSubjects());
        window.MedAtlasSearch.reindexLesson(subj, les, record.markdown);
      }
      stats.search_ms = Number((performance.now() - tSearch0).toFixed(2));

      const tQb0 = performance.now();
      if (window.MedAtlasQuestionBank && subj) {
        await window.MedAtlasQuestionBank.ensureSubjectIndexed(subj, { forceRebuild: true });
        window.MedAtlasQuestionBankUI?.refreshBadgeForSubject?.(subj);
      }
      stats.qb_ms = Number((performance.now() - tQb0).toFixed(2));
    }

    stats.total_ms = Number(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0).toFixed(2));
    return stats;
  }

  return {
    IMPORT_METHODS,
    GENERATION_MODES,
    STATUS_LABELS_VI,
    ALLOWED_CALLOUTS,
    normalizeViSlug,
    normalizeFilenameStem,
    detectFileKind,
    sha256Hex,
    sha256NormalizedHex,
    parseYamlFrontmatter,
    countWords,
    extractLessonMetadata,
    pairLessonFiles,
    validateLessonBundle,
    detectDuplicate,
    compareRevisions,
    analyzeImagePreservation,
    buildImportPreview,
    prepareImport,
    resolveImportConflict,
    commitImport,
    rollbackImport,
    refreshLessonIndexes,
  };
}));
