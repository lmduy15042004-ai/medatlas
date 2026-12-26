/* ==========================================================================
   Med Atlas Hub — A03-F Question Bank Engine (Layer 2 Index + Layer 3 State)
   - Local-first, deterministic, zero AI/API calls, incremental per-subject indexing.
   - Extracts questions from:
     1) sources.json -> questions[]
     2) Markdown [!LS] & [!ANSWER] callouts (including legacy lessons without JSON)
     3) Clinical case application questions
     4) User personal clinical questions (Layer 3)
   - Canonical UIDs scoped by subject + lesson + local ID (no cross-lesson Q01 collision).
   - IndexedDB persistence (with localStorage fallback) scoped by user_id.
   ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MedAtlasQuestionBank = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const IDB_NAME = 'MedAtlasQuestionBankDB';
  const IDB_VERSION = 2;
  const STORE_INDEX = 'lesson_question_index';
  const STORE_STATE = 'personal_learning_state';
  const STORE_PERSONAL = 'personal_questions';

  const LS_STATE_KEY = 'med-atlas-qb-state-v1';
  const LS_PERSONAL_KEY = 'med-atlas-qb-personal-v1';
  const LS_INDEX_KEY = 'med-atlas-qb-index-v1';

  const ORIGIN_LABELS = {
    LECTURER: 'Giảng viên',
    ORAL_EXAM: 'Vấn đáp / Thi',
    TEXTBOOK: 'Giáo trình',
    CLINICAL_REVIEW: 'Ôn lâm sàng',
    PERSONAL: 'Cá nhân',
    AI_APPLICATION: 'Vận dụng AI',
    UNKNOWN: 'Chưa rõ nguồn',
  };

  const REVIEW_STATUS_LABELS = {
    unreviewed: 'Chưa ôn',
    not_remembered: 'Chưa nhớ',
    needs_review: 'Cần ôn',
    remembered: 'Đã nhớ',
    mastered: 'Nắm vững',
  };

  function nowIso() {
    return new Date().toISOString();
  }

  function hashString(str) {
    const s = String(str || '');
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return 'h' + (h >>> 0).toString(36);
  }

  function normalizeVietnamese(str) {
    return String(str || '')
      .normalize('NFC')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/[^a-z0-9\s\-_.:/]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function slugifyHeading(text) {
    return String(text || '')
      .normalize('NFC')
      .replace(/<[^>]+>/g, '')
      .replace(/\[Nguồn[^\]]*\]/gi, '')
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  function mapOrigin(rawOrigin, questionText, sourceIds, sourcesById) {
    const raw = String(rawOrigin || '').trim().toLowerCase();
    const qLower = String(questionText || '').toLowerCase();
    if (
      raw === 'ai_application' ||
      raw === 'ai_generated_from_sources' ||
      raw.includes('ai_generated') ||
      raw.includes('ai_app') ||
      qLower.includes('câu hỏi vận dụng do ai')
    ) {
      return 'AI_APPLICATION';
    }
    if (raw === 'personal' || raw === 'user_personal') return 'PERSONAL';
    if (raw === 'lecturer' || raw === 'lecturer_transcript' || raw === 'lecturer_question') return 'LECTURER';
    if (raw === 'oral_exam' || raw === 'question_bank' || raw === 'exam') return 'ORAL_EXAM';
    if (raw === 'textbook' || raw === 'textbook_quiz' || raw === 'textbook_ocr') return 'TEXTBOOK';
    if (raw === 'clinical_review' || raw === 'review' || raw === 'ls_callout') return 'CLINICAL_REVIEW';

    // Infer cautiously from source_ids metadata if raw origin is empty/unknown
    if (Array.isArray(sourceIds) && sourceIds.length && sourcesById) {
      const types = sourceIds.map((id) => String(sourcesById.get(id)?.source_type || '').toLowerCase());
      if (types.some((t) => t.includes('lecturer_transcript'))) return 'LECTURER';
      if (types.some((t) => t.includes('question_bank') || t.includes('oral_exam'))) return 'ORAL_EXAM';
      if (types.some((t) => t.includes('textbook'))) return 'TEXTBOOK';
      if (types.some((t) => t.includes('clinical_review'))) return 'CLINICAL_REVIEW';
    }
    return 'UNKNOWN';
  }

  function stripMarkdownInline(md) {
    return String(md || '')
      .replace(/\[Nguồn[^\]]*\]/gi, '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/[*_`~]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Parse headings (H2/H3) in Markdown to map line index -> section info & anchor.
   */
  function parseMarkdownSections(md) {
    const lines = String(md || '').replace(/\r\n?/g, '\n').split('\n');
    const sections = [];
    let inCode = false;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s*```/.test(line)) { inCode = !inCode; continue; }
      if (inCode) continue;
      const m = line.match(/^(#{2,3})\s+(.+)$/);
      if (m) {
        const depth = m[1].length;
        const title = m[2].replace(/\s*\[Nguồn[^\]]*\]/gi, '').trim();
        const numMatch = title.match(/^(\d+(?:\.\d+)?)\b/);
        const secCode = numMatch ? `S-${numMatch[1]}` : `H-${sections.length + 1}`;
        sections.push({
          lineIndex: i,
          depth,
          title,
          secCode,
          slug: slugifyHeading(title),
        });
      }
    }
    return sections;
  }

  function findSectionForLine(sections, lineIdx) {
    let cur = null;
    for (const s of sections) {
      if (s.lineIndex <= lineIdx) cur = s;
      else break;
    }
    return cur;
  }

  /**
   * Extract blockquote callout blocks (> [!LS] ... / > [!ANSWER] ...) with line positions.
   */
  function extractCalloutBlocks(md) {
    const lines = String(md || '').replace(/\r\n?/g, '\n').split('\n');
    const blocks = [];
    let i = 0;
    while (i < lines.length) {
      const m = lines[i].match(/^>\s*\[!([A-Za-z0-9_]+)\](.*)$/);
      if (m) {
        const type = m[1].toUpperCase();
        const headerRest = (m[2] || '').trim();
        const startLine = i;
        const bodyLines = [];
        i++;
        while (i < lines.length && /^>/.test(lines[i])) {
          bodyLines.push(lines[i].replace(/^>\s?/, ''));
          i++;
        }
        blocks.push({
          type,
          headerRest,
          startLine,
          endLine: i - 1,
          body: bodyLines.join('\n'),
        });
        continue;
      }
      i++;
    }
    return blocks;
  }

  /**
   * Extract per-question answer snippets from all [!ANSWER] blocks in a lesson with Qxx markers.
   */
  function extractQxxAnswersFromMarkdown(md) {
    const callouts = extractCalloutBlocks(md);
    const ansByQid = new Map();
    const sections = parseMarkdownSections(md);

    for (const c of callouts) {
      if (c.type !== 'ANSWER') continue;
      const sec = findSectionForLine(sections, c.startLine);
      // Clean <details>/<summary> wrapper lines for clean rendering
      const cleanBody = c.body
        .replace(/<\/?details[^>]*>/gi, '')
        .replace(/<summary[^>]*>[\s\S]*?<\/summary>/gi, '')
        .trim();

      // Match blocks starting with **Q01.** or **Q01. ...**
      const lines = cleanBody.split('\n');
      let currentQid = null;
      let buf = [];
      const flush = () => {
        if (currentQid && buf.length) {
          const text = buf.join('\n').trim();
          const hasNeedsReview = /\[!NEEDS_REVIEW\]|REV-\d+|chưa\s+xác\s+minh/i.test(text);
          const citeIds = Array.from(new Set((text.match(/\bS\d{2}\b/g) || [])));
          ansByQid.set(currentQid, {
            answer_md: text,
            answer_plain: stripMarkdownInline(text),
            answer_section_slug: sec?.slug || '',
            answer_line: c.startLine,
            has_needs_review: hasNeedsReview,
            answer_source_ids: citeIds,
          });
        }
        buf = [];
      };

      for (const ln of lines) {
        const qm = ln.match(/^\*\*(Q\d{2,3})\b/);
        if (qm) {
          flush();
          currentQid = qm[1].toUpperCase();
          buf.push(ln);
        } else if (currentQid) {
          // Stop if hitting "**Liên quan:**" footer of the callout
          if (/^\*\*Liên quan:\*\*/i.test(ln.trim())) {
            flush();
            currentQid = null;
          } else {
            buf.push(ln);
          }
        }
      }
      flush();
    }
    return ansByQid;
  }

  /**
   * Extract question anchor/line and related section links (§x.y) for Qxx inside Markdown.
   */
  function extractQxxQuestionLocations(md) {
    const lines = String(md || '').replace(/\r\n?/g, '\n').split('\n');
    const sections = parseMarkdownSections(md);
    const callouts = extractCalloutBlocks(md);
    const locs = new Map();

    // Extract related §x.y links from [!LS] callouts for each Qxx inside them
    const relatedByQid = new Map();
    for (const c of callouts) {
      if (c.type !== 'LS') continue;
      const qids = Array.from(c.body.matchAll(/\*\*(Q\d{2,3})\.\*\*/g)).map((m) => m[1].toUpperCase());
      const relLine = c.body.split('\n').find((l) => /^Liên quan:/i.test(l.trim()));
      if (qids.length && relLine) {
        const secs = Array.from(relLine.matchAll(/§(\d+(?:\.\d+)?)/g)).map((m) => `S-${m[1]}`);
        for (const qid of qids) {
          relatedByQid.set(qid, secs);
        }
      }
    }

    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^(?:>\s*)?\*\*(Q\d{2,3})\.\*\*/);
      if (m) {
        const qid = m[1].toUpperCase();
        if (!locs.has(qid)) {
          const sec = findSectionForLine(sections, i);
          locs.set(qid, {
            line: i,
            section_slug: sec?.slug || '',
            section_title: sec?.title || '',
            related_section_ids: relatedByQid.get(qid) || [],
          });
        }
      }
    }
    return locs;
  }

  /**
   * Extract questions from Markdown [!LS] / [!ANSWER] for lessons WITHOUT sources.json.
   */
  function extractLegacyMarkdownQuestions({ subjectId, lessonId, lessonTitle, markdown, contentVersion }) {
    const sections = parseMarkdownSections(markdown);
    const callouts = extractCalloutBlocks(markdown);
    const results = [];
    let counter = 0;

    // Group [!ANSWER] blocks by nearest preceding H2 section
    const h2Sections = sections.filter((s) => s.depth === 2);
    const findH2 = (lineIdx) => {
      let cur = null;
      for (const s of h2Sections) {
        if (s.lineIndex <= lineIdx) cur = s;
        else break;
      }
      return cur;
    };

    const answersByH2 = new Map();
    for (const c of callouts) {
      if (c.type === 'ANSWER') {
        const h2 = findH2(c.startLine);
        const key = h2 ? h2.slug : '__root__';
        if (!answersByH2.has(key)) answersByH2.set(key, []);
        answersByH2.get(key).push(c);
      }
    }

    for (const c of callouts) {
      if (c.type !== 'LS') continue;
      const h2 = findH2(c.startLine);
      const sec = findSectionForLine(sections, c.startLine);
      const secKey = h2 ? h2.slug : '__root__';
      const secId = sec ? `${lessonId}::${sec.secCode}` : `${lessonId}::S-0`;

      // Case A: Ngoai Nhi style — question in headerRest (`Câu hỏi LS: ...`) + inline `**Trả lời:**` in body
      const inlineHeaderQ = c.headerRest.replace(/^Câu hỏi\s*(?:LS)?\s*[:.-]?\s*/i, '').trim();
      const hasInlineAnswer = /\*\*Trả lời:\*\*/i.test(c.body);

      if (inlineHeaderQ && inlineHeaderQ.length > 12 && !/^Câu hỏi kích hoạt tư duy/i.test(c.headerRest)) {
        counter++;
        const qid = `LS-${String(counter).padStart(2, '0')}`;
        const ansMd = hasInlineAnswer ? c.body.trim() : '';
        results.push({
          question_uid: `${subjectId}:${lessonId}:${qid}`,
          question_id: qid,
          subject_id: subjectId,
          lesson_ids: [lessonId],
          lesson_titles: { [lessonId]: lessonTitle },
          section_ids: [secId],
          section_titles: { [secId]: sec?.title || lessonTitle },
          section_anchors: { [secId]: sec?.slug || '' },
          question_text: stripMarkdownInline(inlineHeaderQ),
          origin: 'CLINICAL_REVIEW',
          question_anchor: sec?.slug || '',
          answer_anchor: sec?.slug || '',
          answer_refs: ansMd ? [`${lessonId}#${sec?.slug || ''}`] : [],
          answer_md: ansMd,
          answer_plain: stripMarkdownInline(ansMd),
          has_answer: Boolean(ansMd),
          source_ids: [],
          source_labels: [],
          answer_source_ids: [],
          evidence_ids: [],
          related_question_ids: [],
          clinical_case_ids: [],
          review_ids: [],
          verification_status: ansMd ? 'UNVERIFIED' : 'NO_ANSWER',
          content_version: contentVersion,
          occurrences: [{ lesson_id: lessonId, section_ids: [secId], question_anchor: sec?.slug || '', answer_anchor: sec?.slug || '' }],
        });
        continue;
      }

      // Case B: Numbered or bulleted questions inside [!LS] matched to [!ANSWER] in same H2 section
      const qLines = c.body
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => /^(?:\d+[.)]|[-*])\s+/.test(l) && !/^Nguồn\s|^Liên quan:/i.test(l));

      const matchingAnswers = answersByH2.get(secKey) || [];
      const combinedAnsBody = matchingAnswers.map((a) => a.body).join('\n');

      // Parse `- **Câu 1:** ...` lines from [!ANSWER]
      const ansMap = new Map();
      for (const al of combinedAnsBody.split('\n')) {
        const am = al.trim().match(/^[-*]\s*\*\*Câu\s*(\d+)\s*[:.]?\*\*\s*(.+)$/i);
        if (am) {
          ansMap.set(Number(am[1]), am[2].trim());
        }
      }

      qLines.forEach((ql, idx) => {
        const numM = ql.match(/^(\d+)[.)]\s+(.+)$/);
        const localNum = numM ? Number(numM[1]) : idx + 1;
        const rawQ = numM ? numM[2] : ql.replace(/^[-*]\s+/, '');
        if (rawQ.length < 10) return;

        counter++;
        const qid = `LS-${String(counter).padStart(2, '0')}`;
        let ansMd = ansMap.get(localNum) || '';
        if (!ansMd && qLines.length === 1 && combinedAnsBody.trim()) {
          ansMd = combinedAnsBody.trim();
        }
        const sourceRefs = [];
        const srcM = ansMd.match(/\(Nguồn:\s*([^)]+)\)/i);
        if (srcM) sourceRefs.push(srcM[1].replace(/[`*]/g, '').trim());

        const ansAnchor = matchingAnswers[0] ? (findSectionForLine(sections, matchingAnswers[0].startLine)?.slug || sec?.slug || '') : (sec?.slug || '');

        results.push({
          question_uid: `${subjectId}:${lessonId}:${qid}`,
          question_id: qid,
          subject_id: subjectId,
          lesson_ids: [lessonId],
          lesson_titles: { [lessonId]: lessonTitle },
          section_ids: [secId],
          section_titles: { [secId]: sec?.title || lessonTitle },
          section_anchors: { [secId]: sec?.slug || '' },
          question_text: stripMarkdownInline(rawQ),
          origin: 'CLINICAL_REVIEW',
          question_anchor: sec?.slug || '',
          answer_anchor: ansAnchor,
          answer_refs: ansMd ? [`${lessonId}#${ansAnchor}`] : [],
          answer_md: ansMd,
          answer_plain: stripMarkdownInline(ansMd),
          has_answer: Boolean(ansMd),
          source_ids: [],
          source_labels: sourceRefs,
          answer_source_ids: [],
          evidence_ids: [],
          related_question_ids: [],
          clinical_case_ids: [],
          review_ids: [],
          verification_status: ansMd ? 'UNVERIFIED' : 'NO_ANSWER',
          content_version: contentVersion,
          occurrences: [{ lesson_id: lessonId, section_ids: [secId], question_anchor: sec?.slug || '', answer_anchor: ansAnchor }],
        });
      });
    }

    return results;
  }

  /**
   * Primary deterministic extractor for a single lesson (sources.json + Markdown).
   */
  function extractLessonQuestions({ subjectId, lessonId, lessonTitle, markdown = '', sourcesData = null, contentVersion = null }) {
    const ver = contentVersion || hashString(markdown + (sourcesData ? JSON.stringify(sourcesData.questions || []) : ''));

    // If sourcesData has structured questions[], use it as primary source of truth
    if (sourcesData && Array.isArray(sourcesData.questions) && sourcesData.questions.length > 0) {
      const sourcesById = new Map((sourcesData.sources || []).map((s) => [s.source_id, s]));
      const sectionsById = new Map((sourcesData.sections || []).map((s) => [s.section_id, s]));
      const mdSections = parseMarkdownSections(markdown);
      const ansByQid = extractQxxAnswersFromMarkdown(markdown);
      const qLocs = extractQxxQuestionLocations(markdown);
      const reviewItems = Array.isArray(sourcesData.review_items) ? sourcesData.review_items : [];
      const clinicalCases = Array.isArray(sourcesData.clinical_cases) ? sourcesData.clinical_cases : [];

      const findAnchorForSectionId = (sid) => {
        const secObj = sectionsById.get(sid);
        if (secObj?.heading_id) return secObj.heading_id;
        const num = String(sid || '').replace(/^S-?/i, '');
        const match = mdSections.find((ms) => ms.secCode === `S-${num}` || ms.title.startsWith(`${num}.`));
        return match?.slug || '';
      };

      const findTitleForSectionId = (sid) => {
        const secObj = sectionsById.get(sid);
        if (secObj?.title) return secObj.title;
        const num = String(sid || '').replace(/^S-?/i, '');
        const match = mdSections.find((ms) => ms.secCode === `S-${num}` || ms.title.startsWith(`${num}.`));
        return match?.title || sid;
      };

      return sourcesData.questions.map((q) => {
        const qid = String(q.question_id || '').trim();
        const origin = mapOrigin(q.origin, q.question_text, q.source_ids, sourcesById);
        const qLoc = qLocs.get(qid.toUpperCase()) || null;
        const rawSecSet = new Set(Array.isArray(q.section_ids) ? q.section_ids : []);
        for (const rs of (qLoc?.related_section_ids || [])) {
          rawSecSet.add(rs);
        }
        const rawSecIds = Array.from(rawSecSet);
        const scopedSecIds = rawSecIds.map((sid) => `${lessonId}::${sid}`);
        const secTitles = {};
        const secAnchors = {};
        rawSecIds.forEach((sid, idx) => {
          const scoped = scopedSecIds[idx];
          secTitles[scoped] = findTitleForSectionId(sid);
          secAnchors[scoped] = findAnchorForSectionId(sid);
        });

        const ansInfo = ansByQid.get(qid.toUpperCase()) || null;
        const qAnchor = qLoc?.section_slug || (rawSecIds[0] ? findAnchorForSectionId(rawSecIds[0]) : '');
        const aAnchor = ansInfo?.answer_section_slug || (q.answer_anchor ? findAnchorForSectionId(q.answer_anchor) : qAnchor);

        // Scoped source IDs & human labels
        const rawSrcIds = Array.isArray(q.source_ids) ? q.source_ids : [];
        const scopedSrcIds = rawSrcIds.map((sid) => `${lessonId}::${sid}`);
        const srcLabels = rawSrcIds.map((sid) => {
          const s = sourcesById.get(sid);
          return s ? `${sid} · ${s.original_filename}` : sid;
        });

        // Scoped evidence IDs
        const rawEvIds = Array.isArray(q.evidence_ids) ? q.evidence_ids : [];
        const scopedEvIds = rawEvIds.map((eid) => `${lessonId}::${eid}`);

        // Clinical case links (from explicit field or BA-xx mention in question/answer)
        const baMentions = new Set(Array.isArray(q.clinical_case_ids) ? q.clinical_case_ids : []);
        const combinedForBa = `${q.question_text || ''} ${ansInfo?.answer_plain || ''}`;
        for (const m of combinedForBa.matchAll(/\b(BA-\d{2})\b/gi)) {
          baMentions.add(m[1].toUpperCase());
        }
        // Also link clinical_cases that share section_id and source_id
        for (const cc of clinicalCases) {
          if (cc.case_id && rawSrcIds.includes(cc.source_id)) {
            baMentions.add(cc.case_id);
          }
        }

        // Review items linked via section_ids or explicit review_ids
        const relReviews = new Set(Array.isArray(q.review_ids) ? q.review_ids : []);
        for (const rv of reviewItems) {
          if (rv.review_id && rawSecIds.includes(rv.section_id)) {
            relReviews.add(rv.review_id);
          }
        }

        // Determine verification status conservatively (never fake VERIFIED)
        let verStatus = 'UNVERIFIED';
        if (!ansInfo) {
          verStatus = 'NO_ANSWER';
        } else if (ansInfo.has_needs_review || relReviews.size > 0) {
          verStatus = 'NEEDS_REVIEW';
        } else if (origin === 'AI_APPLICATION') {
          verStatus = 'AI_APPLICATION';
        } else if (rawEvIds.length > 0) {
          verStatus = 'VERIFIED_WITH_EVIDENCE';
        }

        return {
          question_uid: `${subjectId}:${lessonId}:${qid}`,
          question_id: qid,
          subject_id: subjectId,
          lesson_ids: [lessonId],
          lesson_titles: { [lessonId]: lessonTitle },
          section_ids: scopedSecIds,
          raw_section_ids: rawSecIds,
          section_titles: secTitles,
          section_anchors: secAnchors,
          question_text: String(q.question_text || '').trim(),
          origin,
          question_anchor: qAnchor,
          answer_anchor: aAnchor,
          answer_refs: ansInfo ? [`${lessonId}#${aAnchor}`] : [],
          answer_md: ansInfo?.answer_md || '',
          answer_plain: ansInfo?.answer_plain || '',
          has_answer: Boolean(ansInfo && ansInfo.answer_md),
          source_ids: scopedSrcIds,
          raw_source_ids: rawSrcIds,
          source_labels: srcLabels,
          answer_source_ids: ansInfo?.answer_source_ids || rawSrcIds,
          evidence_ids: scopedEvIds,
          raw_evidence_ids: rawEvIds,
          related_question_ids: Array.isArray(q.related_question_ids) ? q.related_question_ids : [],
          clinical_case_ids: Array.from(baMentions),
          review_ids: Array.from(relReviews),
          verification_status: verStatus,
          content_version: ver,
          occurrences: [
            {
              lesson_id: lessonId,
              section_ids: scopedSecIds,
              question_anchor: qAnchor,
              answer_anchor: aAnchor,
            },
          ],
        };
      });
    }

    // Fallback: legacy Markdown lesson without sources.json
    return extractLegacyMarkdownQuestions({
      subjectId,
      lessonId,
      lessonTitle,
      markdown,
      contentVersion: ver,
    });
  }

  /**
   * Deduplicate identical questions across lessons within a subject,
   * preserving a single canonical UID and merging lesson_ids, section_ids & occurrences.
   * Distinct questions that happen to share local ID "Q01" across two lessons stay SEPARATE!
   */
  function mergeAndDeduplicateQuestions(questionLists) {
    const byUid = new Map();
    const byNormText = new Map();
    let mergedDuplicatesCount = 0;

    for (const q of questionLists) {
      if (!q || !q.question_uid) continue;
      // 1. Exact UID duplicate (e.g. reload) -> keep single canonical record
      if (byUid.has(q.question_uid)) {
        mergedDuplicatesCount++;
        continue;
      }
      // 2. Identical normalized question text in the same subject -> merge occurrences
      const normKey = `${q.subject_id}::${normalizeVietnamese(q.question_text)}`;
      if (normKey.length > 20 && byNormText.has(normKey)) {
        const canon = byNormText.get(normKey);
        mergedDuplicatesCount++;
        for (const lid of q.lesson_ids || []) {
          if (!canon.lesson_ids.includes(lid)) canon.lesson_ids.push(lid);
        }
        Object.assign(canon.lesson_titles, q.lesson_titles || {});
        for (const sid of q.section_ids || []) {
          if (!canon.section_ids.includes(sid)) canon.section_ids.push(sid);
        }
        Object.assign(canon.section_titles, q.section_titles || {});
        Object.assign(canon.section_anchors, q.section_anchors || {});
        for (const occ of q.occurrences || []) {
          canon.occurrences.push(occ);
        }
        if (!canon.has_answer && q.has_answer) {
          canon.answer_md = q.answer_md;
          canon.answer_plain = q.answer_plain;
          canon.has_answer = true;
          canon.answer_anchor = q.answer_anchor;
          canon.answer_refs = q.answer_refs;
        }
        continue;
      }

      const clone = {
        ...q,
        lesson_ids: [...(q.lesson_ids || [])],
        lesson_titles: { ...(q.lesson_titles || {}) },
        section_ids: [...(q.section_ids || [])],
        section_titles: { ...(q.section_titles || {}) },
        section_anchors: { ...(q.section_anchors || {}) },
        occurrences: [...(q.occurrences || [])],
      };
      byUid.set(clone.question_uid, clone);
      if (normKey.length > 20) byNormText.set(normKey, clone);
    }

    return {
      questions: Array.from(byUid.values()),
      mergedDuplicatesCount,
    };
  }

  /**
   * Ranked local search over a list of questions.
   * Priority:
   *  1. Question ID match (1000)
   *  2. Exact phrase match in question text (600)
   *  3. Lesson or section title match (400)
   *  4. Keyword match in question text (250)
   *  5. Source / clinical case / optional answer match (100)
   */
  function searchQuestions(questions, options = {}) {
    const {
      query = '',
      lessonId = 'all',
      origin = 'all',
      reviewStatus = 'all',
      pinnedOnly = false,
      includeAnswers = false,
      reviewStateMap = {},
    } = options;

    const qNorm = normalizeVietnamese(query);
    const tokens = qNorm ? qNorm.split(' ').filter((t) => t.length >= 1) : [];

    const scored = [];
    for (const item of questions) {
      if (lessonId && lessonId !== 'all' && !(item.lesson_ids || []).includes(lessonId)) continue;
      if (origin && origin !== 'all' && item.origin !== origin) continue;

      const st = reviewStateMap[item.question_uid] || { status: 'unreviewed', pinned: false };
      if (pinnedOnly && !st.pinned) continue;
      if (reviewStatus && reviewStatus !== 'all') {
        if ((st.status || 'unreviewed') !== reviewStatus) continue;
      }

      if (!qNorm) {
        scored.push({ item, score: st.pinned ? 10 : 0 });
        continue;
      }

      const qidNorm = normalizeVietnamese(item.question_id);
      const qTextNorm = normalizeVietnamese(item.question_text);
      const titlesNorm = normalizeVietnamese(
        Object.values(item.lesson_titles || {}).join(' ') + ' ' + Object.values(item.section_titles || {}).join(' ')
      );
      const metaNorm = normalizeVietnamese(
        (item.source_labels || []).join(' ') +
        ' ' + (item.raw_source_ids || []).join(' ') +
        ' ' + (item.clinical_case_ids || []).join(' ')
      );
      const ansNorm = includeAnswers ? normalizeVietnamese(item.answer_plain || '') : '';

      let score = 0;
      if (qidNorm === qNorm) {
        score += 1000;
      } else if (qidNorm.includes(qNorm)) {
        score += 800;
      }

      if (qTextNorm.includes(qNorm)) {
        score += 600;
      }
      if (titlesNorm.includes(qNorm)) {
        score += 400;
      }

      if (tokens.length > 0) {
        const allInQ = tokens.every((tk) => qTextNorm.includes(tk));
        if (allInQ) score += 250;
        const allInTitle = tokens.every((tk) => titlesNorm.includes(tk));
        if (allInTitle) score += 200;
        const allInMeta = tokens.every((tk) => metaNorm.includes(tk));
        if (allInMeta) score += 150;
        if (includeAnswers && ansNorm && tokens.every((tk) => ansNorm.includes(tk))) {
          score += 100;
        }
        // Partial match across combined searchable fields (respecting includeAnswers)
        if (score === 0) {
          const combined = `${qidNorm} ${qTextNorm} ${titlesNorm} ${metaNorm} ${ansNorm}`;
          if (tokens.every((tk) => combined.includes(tk))) {
            score += 80;
          }
        }
      }

      if (score > 0) {
        scored.push({ item, score });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.map((s) => s.item);
  }

  /**
   * Safe HTML keyword highlighter (accent-insensitive, escapes all text).
   */
  function highlightTextSafe(text, query) {
    const raw = String(text || '');
    const qNorm = normalizeVietnamese(query);
    if (!qNorm) return escapeHtml(raw);
    const tokens = Array.from(new Set(qNorm.split(' ').filter((t) => t.length >= 2)));
    if (!tokens.length) return escapeHtml(raw);

    // Map each character of raw (NFC) to its accent-stripped lowercase counterpart
    const nfc = raw.normalize('NFC');
    const normChars = [];
    const origIdxMap = [];
    for (let i = 0; i < nfc.length; i++) {
      const stripped = nfc[i]
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd');
      for (let k = 0; k < stripped.length; k++) {
        normChars.push(stripped[k]);
        origIdxMap.push(i);
      }
    }
    const normStr = normChars.join('');
    const marks = new Array(nfc.length).fill(false);

    for (const tk of tokens) {
      let pos = 0;
      while (pos < normStr.length) {
        const idx = normStr.indexOf(tk, pos);
        if (idx === -1) break;
        const startOrig = origIdxMap[idx];
        const endOrig = origIdxMap[Math.min(idx + tk.length - 1, origIdxMap.length - 1)];
        for (let p = startOrig; p <= endOrig; p++) marks[p] = true;
        pos = idx + tk.length;
      }
    }

    let html = '';
    let inMark = false;
    for (let i = 0; i < nfc.length; i++) {
      if (marks[i] && !inMark) {
        html += '<mark class="qb-hl">';
        inMark = true;
      } else if (!marks[i] && inMark) {
        html += '</mark>';
        inMark = false;
      }
      html += escapeHtml(nfc[i]);
    }
    if (inMark) html += '</mark>';
    return html;
  }

  // =========================================================================
  // LAYER 3 STORAGE: IndexedDB (primary) + localStorage fallback, user_id scoped
  // =========================================================================
  class QuestionBankStorage {
    constructor() {
      this._dbPromise = null;
      this._memIndex = new Map();
      this._memStates = this._loadLS(LS_STATE_KEY, {});
      this._memPersonal = this._loadLS(LS_PERSONAL_KEY, {});
      this._memIndexCache = this._loadLS(LS_INDEX_KEY, {});
      this.userId = 'local_default';
    }

    setUserId(uid) {
      this.userId = uid || 'local_default';
    }

    _scopedKey(key) {
      return `${this.userId}::${key}`;
    }

    _loadLS(k, fallback) {
      try {
        if (typeof localStorage === 'undefined') return fallback;
        const raw = localStorage.getItem(k);
        return raw ? JSON.parse(raw) : fallback;
      } catch (_) {
        return fallback;
      }
    }

    _saveLS(k, obj) {
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(k, JSON.stringify(obj));
        }
      } catch (_) {}
    }

    async _openDB() {
      if (typeof indexedDB === 'undefined') return null;
      if (this._dbPromise) return this._dbPromise;
      this._dbPromise = new Promise((resolve) => {
        try {
          const req = indexedDB.open(IDB_NAME, IDB_VERSION);
          req.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(STORE_INDEX)) db.createObjectStore(STORE_INDEX, { keyPath: 'key' });
            if (!db.objectStoreNames.contains(STORE_STATE)) db.createObjectStore(STORE_STATE, { keyPath: 'key' });
            if (!db.objectStoreNames.contains(STORE_PERSONAL)) db.createObjectStore(STORE_PERSONAL, { keyPath: 'key' });
            // A03-G.1 v2 stores (idempotent so either module can open DB first)
            if (!db.objectStoreNames.contains('local_lessons')) db.createObjectStore('local_lessons', { keyPath: 'key' });
            if (!db.objectStoreNames.contains('lesson_revisions')) db.createObjectStore('lesson_revisions', { keyPath: 'rev_key' });
            if (!db.objectStoreNames.contains('local_subjects')) db.createObjectStore('local_subjects', { keyPath: 'id' });
            if (!db.objectStoreNames.contains('import_history')) db.createObjectStore('import_history', { keyPath: 'id' });
            if (!db.objectStoreNames.contains('orphaned_personal_data')) db.createObjectStore('orphaned_personal_data', { keyPath: 'id' });
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
        } catch (_) {
          resolve(null);
        }
      });
      return this._dbPromise;
    }

    async _idbPut(storeName, record) {
      const db = await this._openDB();
      if (!db) return;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(storeName, 'readwrite');
          tx.objectStore(storeName).put(record);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        } catch (_) {
          resolve(false);
        }
      });
    }

    async _idbDelete(storeName, key) {
      const db = await this._openDB();
      if (!db) return;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(storeName, 'readwrite');
          tx.objectStore(storeName).delete(key);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        } catch (_) {
          resolve(false);
        }
      });
    }

    async _idbGetAll(storeName) {
      const db = await this._openDB();
      if (!db) return null;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(storeName, 'readonly');
          const req = tx.objectStore(storeName).getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => resolve(null);
        } catch (_) {
          resolve(null);
        }
      });
    }

    async hydrate() {
      const states = await this._idbGetAll(STORE_STATE);
      if (Array.isArray(states) && states.length) {
        for (const r of states) {
          this._memStates[r.key] = r.value;
        }
        this._saveLS(LS_STATE_KEY, this._memStates);
      }
      const personal = await this._idbGetAll(STORE_PERSONAL);
      if (Array.isArray(personal) && personal.length) {
        for (const r of personal) {
          this._memPersonal[r.key] = r.value;
        }
        this._saveLS(LS_PERSONAL_KEY, this._memPersonal);
      }
      const idxs = await this._idbGetAll(STORE_INDEX);
      if (Array.isArray(idxs) && idxs.length) {
        for (const r of idxs) {
          this._memIndexCache[r.key] = r.value;
        }
      }
    }

    // --- Layer 2 Index Cache (per lesson, invalidated by content_version) ---
    getLessonIndexCache(subjectId, lessonId) {
      const k = `${subjectId}::${lessonId}`;
      return this._memIndexCache[k] || null;
    }

    async setLessonIndexCache(subjectId, lessonId, contentVersion, questions) {
      const k = `${subjectId}::${lessonId}`;
      const payload = { content_version: contentVersion, updated_at: nowIso(), questions };
      this._memIndexCache[k] = payload;
      this._saveLS(LS_INDEX_KEY, this._memIndexCache);
      await this._idbPut(STORE_INDEX, { key: k, value: payload });
    }

    // --- Layer 3 Review State (never deleted when lesson updates) ---
    getReviewState(questionUid) {
      const k = this._scopedKey(questionUid);
      return (
        this._memStates[k] || {
          status: 'unreviewed',
          pinned: false,
          review_count: 0,
          last_reviewed_at: null,
          note: '',
        }
      );
    }

    getAllReviewStatesMap() {
      const prefix = `${this.userId}::`;
      const out = {};
      for (const [k, v] of Object.entries(this._memStates)) {
        if (k.startsWith(prefix)) {
          out[k.slice(prefix.length)] = v;
        }
      }
      return out;
    }

    async updateReviewState(questionUid, patch) {
      const k = this._scopedKey(questionUid);
      const prev = this.getReviewState(questionUid);
      const next = {
        ...prev,
        ...patch,
        updated_at: nowIso(),
      };
      if (patch.status && patch.status !== 'unreviewed') {
        next.review_count = (prev.review_count || 0) + (patch._incrementReview ? 1 : 0);
        next.last_reviewed_at = nowIso();
      }
      delete next._incrementReview;
      this._memStates[k] = next;
      this._saveLS(LS_STATE_KEY, this._memStates);
      await this._idbPut(STORE_STATE, { key: k, value: next });
      return next;
    }

    // --- Layer 3 Personal Questions ---
    getPersonalQuestions(subjectId = null) {
      const prefix = `${this.userId}::`;
      const list = [];
      for (const [k, v] of Object.entries(this._memPersonal)) {
        if (!k.startsWith(prefix) || !v) continue;
        if (subjectId && v.subject_id !== subjectId) continue;
        list.push(v);
      }
      list.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
      return list;
    }

    findPersonalByInquiryId(inquiryId) {
      if (!inquiryId) return null;
      return this.getPersonalQuestions().find((q) => q.linked_inquiry_id === inquiryId) || null;
    }

    async savePersonalQuestion(input) {
      const subjectId = input.subject_id || 'general';
      const existingUid = input.question_uid;
      const localNum = existingUid
        ? (input.question_id || 'P01')
        : `P${String(this.getPersonalQuestions(subjectId).length + 1).padStart(2, '0')}`;
      const uid = existingUid || `${subjectId}:personal:${localNum}_${Date.now().toString(36)}`;
      const lessonIds = Array.isArray(input.lesson_ids) && input.lesson_ids.length ? input.lesson_ids : ['personal'];
      const sectionIds = Array.isArray(input.section_ids) ? input.section_ids : [];
      const personalAns = String(input.answer_md || '').trim();

      const record = {
        question_uid: uid,
        question_id: localNum,
        subject_id: subjectId,
        lesson_ids: lessonIds,
        lesson_titles: input.lesson_titles || {},
        section_ids: sectionIds,
        section_titles: input.section_titles || {},
        section_anchors: input.section_anchors || {},
        question_text: String(input.question_text || '').trim(),
        origin: 'PERSONAL',
        question_anchor: '',
        answer_anchor: '',
        answer_refs: [],
        answer_md: personalAns,
        answer_plain: stripMarkdownInline(personalAns),
        has_answer: Boolean(personalAns),
        source_ids: [],
        source_labels: input.source_ref ? [String(input.source_ref).trim()] : [],
        answer_source_ids: [],
        evidence_ids: [],
        related_question_ids: [],
        clinical_case_ids: [],
        review_ids: [],
        note: String(input.note || '').trim(),
        needs_verification: Boolean(input.needs_verification),
        verification_status: input.needs_verification ? 'NEEDS_REVIEW' : (personalAns ? 'PERSONAL_NOTE' : 'NO_ANSWER'),
        linked_inquiry_id: input.linked_inquiry_id || null,
        content_version: hashString(String(input.question_text || '') + personalAns),
        occurrences: [],
        created_at: input.created_at || nowIso(),
        updated_at: nowIso(),
      };

      const k = this._scopedKey(uid);
      this._memPersonal[k] = record;
      this._saveLS(LS_PERSONAL_KEY, this._memPersonal);
      await this._idbPut(STORE_PERSONAL, { key: k, value: record });
      return record;
    }

    async deletePersonalQuestion(questionUid) {
      const k = this._scopedKey(questionUid);
      delete this._memPersonal[k];
      this._saveLS(LS_PERSONAL_KEY, this._memPersonal);
      await this._idbDelete(STORE_PERSONAL, k);
    }
  }

  const storage = new QuestionBankStorage();

  // In-memory subject index cache + loaded sourcesData cache (for citation popovers)
  const subjectCache = new Map();
  const lessonSourcesCache = new Map();

  /**
   * Incrementally index a single subject's lessons (only fetches/parses when content_version changes).
   * Zero AI calls. Never fetches other subjects.
   */
  async function ensureSubjectIndexed(subject, opts = {}) {
    if (!subject || !subject.id) return { questions: [], mergedDuplicatesCount: 0, indexMs: 0 };
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    await storage.hydrate();

    const forceRebuild = Boolean(opts.forceRebuild);
    const lessons = Array.isArray(subject.lessons) ? subject.lessons : [];
    const collected = [];

    for (const lesson of lessons) {
      if (!lesson) continue;
      let md = '';
      let sourcesData = null;

      // A03-G.1: Check Local Lesson Registry first (supports local:// imported lessons & updated overrides)
      const localRec = typeof window !== 'undefined' && window.MedAtlasLessonRegistry?.getLesson
        ? window.MedAtlasLessonRegistry.getLesson(subject.id, lesson.id)
        : null;

      if (localRec && typeof localRec.markdown === 'string') {
        md = localRec.markdown;
        if (localRec.sources) sourcesData = localRec.sources;
      } else if (lesson.file && !String(lesson.file).startsWith('local://')) {
        try {
          const res = await fetch(lesson.file, { cache: 'no-cache' });
          if (res.ok) md = await res.text();
        } catch (_) {
          continue;
        }
      } else {
        continue;
      }

      if (!sourcesData && lesson.sourceMap && !String(lesson.sourceMap).startsWith('local://')) {
        if (typeof window !== 'undefined' && window.MedAtlasRenderer?.loadSourcesJsonForLesson) {
          const sr = await window.MedAtlasRenderer.loadSourcesJsonForLesson(lesson.file, lesson.sourceMap);
          sourcesData = sr?.data || null;
        } else {
          try {
            const sres = await fetch(lesson.sourceMap, { cache: 'no-cache' });
            if (sres.ok) sourcesData = await sres.json();
          } catch (_) {}
        }
      }

      if (sourcesData) {
        lessonSourcesCache.set(`${subject.id}::${lesson.id}`, sourcesData);
      }

      const contentVersion = hashString(md + (sourcesData ? JSON.stringify(sourcesData.questions || []) : ''));
      const cached = !forceRebuild ? storage.getLessonIndexCache(subject.id, lesson.id) : null;

      let lessonQs;
      if (cached && cached.content_version === contentVersion && Array.isArray(cached.questions)) {
        lessonQs = cached.questions;
      } else {
        lessonQs = extractLessonQuestions({
          subjectId: subject.id,
          lessonId: lesson.id,
          lessonTitle: lesson.title || lesson.id,
          markdown: md,
          sourcesData,
          contentVersion,
        });
        await storage.setLessonIndexCache(subject.id, lesson.id, contentVersion, lessonQs);
      }
      collected.push(...lessonQs);
    }

    // Add Layer 3 personal questions for this subject
    const personalQs = storage.getPersonalQuestions(subject.id);
    collected.push(...personalQs);

    const { questions, mergedDuplicatesCount } = mergeAndDeduplicateQuestions(collected);
    const indexMs = Number(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0).toFixed(2));
    const result = { questions, mergedDuplicatesCount, indexMs, subjectId: subject.id };
    subjectCache.set(subject.id, result);
    return result;
  }

  function getLessonSourcesData(subjectId, lessonId) {
    return lessonSourcesCache.get(`${subjectId}::${lessonId}`) || null;
  }

  function getCachedSubjectIndex(subjectId) {
    return subjectCache.get(subjectId) || null;
  }

  return {
    ORIGIN_LABELS,
    REVIEW_STATUS_LABELS,
    hashString,
    normalizeVietnamese,
    escapeHtml,
    highlightTextSafe,
    extractLessonQuestions,
    mergeAndDeduplicateQuestions,
    searchQuestions,
    ensureSubjectIndexed,
    getLessonSourcesData,
    getCachedSubjectIndex,
    storage,
  };
}));
