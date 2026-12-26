/* ==========================================================================
   Med Atlas Hub — Medical Lesson Renderer & Citation Engine (A03-A / A03-B.1)
   - YAML frontmatter extraction (start-of-doc only, never confuses HR ---)
   - H1–H4 headings with stable, deduplicated anchors (honors sources.json)
   - Nested Markdown emphasis (**...(*...*)...** and *...**...**...*) fixed
   - Question ID differentiation (`Q01` clickable link vs monospace technical code)
   - Full 6 Medical Callouts: LS, LECTURER, VIGNETTE, ANSWER, IMAGE_PENDING, NEEDS_REVIEW
   - Academic Citation Engine (unlimited S-IDs, multi-source, EXACT_MATCH/SOURCE_ONLY/
     AMBIGUOUS/UNRESOLVED, 3 instant CSS modes: focused/standard/verify)
   - Native <details>/<summary>, contained tables, fenced code blocks, broken-img fallback
   - Strict HTML & URL sanitization + multi-step navigation history stack
   ========================================================================== */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (typeof window !== 'undefined') {
    window.MedAtlasRenderer = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const CALLOUT_CONFIG = {
    ls: {
      label: 'Câu hỏi lâm sàng',
      defaultTitle: 'Tự trả lời trước khi đọc',
      defaultCollapsed: false,
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.8 2.3A.3.3 0 1 0 5 2H4a2 2 0 0 0-2 2v5a6 6 0 0 0 6 6v0a6 6 0 0 0 6-6V4a2 2 0 0 0-2-2h-1a.2.2 0 1 0 .3.3"/><path d="M8 15v1a6 6 0 0 0 6 6v0a6 6 0 0 0 6-6v-4"/><circle cx="20" cy="10" r="2"/></svg>',
    },
    lecturer: {
      label: 'Giảng viên',
      defaultTitle: 'Giảng viên nhấn mạnh',
      defaultCollapsed: false,
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>',
    },
    vignette: {
      label: 'Bệnh án mẫu',
      defaultTitle: 'Bệnh án mẫu',
      defaultCollapsed: true,
      collapseLabel: 'Mở bệnh án',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/><path d="M9 12h6M9 16h4"/></svg>',
    },
    answer: {
      label: 'Chốt đáp án',
      defaultTitle: 'Chốt đáp án',
      defaultCollapsed: true,
      collapseLabel: 'Xem đáp án và giải thích',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
    },
    image_pending: {
      label: 'Cần bổ sung hình',
      defaultTitle: 'Hình ảnh cần bổ sung',
      defaultCollapsed: false,
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>',
    },
    needs_review: {
      label: 'Cần đối chiếu nguồn',
      defaultTitle: 'Nội dung cần đối chiếu nguồn',
      defaultCollapsed: false,
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    },
  };

  function normalizeViSlug(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeUrl(rawUrl, { isImage = false } = {}) {
    const url = String(rawUrl || '').trim();
    if (!url) return '';
    const compact = url.replace(/[\u0000-\u0020]+/g, '').toLowerCase();
    if (/^(?:javascript|vbscript|file):/.test(compact)) return '';
    if (compact.startsWith('data:')) {
      if (isImage && /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(compact)) {
        return url;
      }
      return '';
    }
    return url;
  }

  function extractFrontmatter(rawMd) {
    const normalized = String(rawMd || '').replace(/\r\n?/g, '\n').normalize('NFC');
    const match = normalized.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
    if (!match) {
      return { frontmatterRaw: '', metadata: {}, body: normalized };
    }
    const fmBlock = match[1];
    const metadata = {};
    for (const line of fmBlock.split('\n')) {
      const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
      if (!kv) continue;
      let val = kv[2].trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      metadata[kv[1]] = val;
    }
    return {
      frontmatterRaw: match[0],
      metadata,
      body: normalized.slice(match[0].length),
    };
  }

  function buildSourceLookups(sourcesData) {
    const sourceById = new Map();
    const evidenceById = new Map();
    const evidenceBySource = new Map();
    const evidenceByLocator = new Map();
    const transcriptById = new Map();
    const sectionById = new Map();
    const reviewById = new Map();

    if (!sourcesData || typeof sourcesData !== 'object') {
      return { sourceById, evidenceById, evidenceBySource, evidenceByLocator, transcriptById, sectionById, reviewById };
    }

    const addLocatorKey = (key, ev) => {
      if (!key) return;
      if (!evidenceByLocator.has(key)) evidenceByLocator.set(key, []);
      evidenceByLocator.get(key).push(ev);
    };

    if (Array.isArray(sourcesData.sources)) {
      for (const s of sourcesData.sources) {
        if (s && s.source_id) sourceById.set(s.source_id, s);
      }
    }
    if (Array.isArray(sourcesData.evidence)) {
      for (const ev of sourcesData.evidence) {
        if (!ev || !ev.evidence_id) continue;
        evidenceById.set(ev.evidence_id, ev);
        if (ev.source_id) {
          if (!evidenceBySource.has(ev.source_id)) evidenceBySource.set(ev.source_id, []);
          evidenceBySource.get(ev.source_id).push(ev);
          if (ev.pdf_page != null) addLocatorKey(`${ev.source_id}|pdf:${Number(ev.pdf_page)}`, ev);
          if (ev.printed_page != null) addLocatorKey(`${ev.source_id}|prt:${Number(ev.printed_page)}`, ev);
          if (ev.slide_number != null) addLocatorKey(`${ev.source_id}|slide:${Number(ev.slide_number)}`, ev);
        }
      }
    }
    if (Array.isArray(sourcesData.transcripts)) {
      for (const tr of sourcesData.transcripts) {
        if (tr && tr.transcript_id) transcriptById.set(tr.transcript_id, tr);
      }
    }
    if (Array.isArray(sourcesData.sections)) {
      for (const sec of sourcesData.sections) {
        if (sec && sec.section_id) sectionById.set(sec.section_id, sec);
      }
    }
    if (Array.isArray(sourcesData.review_items)) {
      for (const rev of sourcesData.review_items) {
        if (rev && rev.review_id) reviewById.set(rev.review_id, rev);
      }
    }
    return { sourceById, evidenceById, evidenceBySource, evidenceByLocator, transcriptById, sectionById, reviewById };
  }

  /**
   * Phase 4 — Structured Locator Normalizer (NFC-safe, never mutates raw text).
   * Strictly separates PDF pages from printed pages, slides, paragraphs, tables, diagrams, sections, transcripts.
   */
  function parseStructuredLocator(rawLocator) {
    const raw = String(rawLocator || '').normalize('NFC').trim();
    const norm = raw.replace(/[\u2012\u2013\u2014\u2212]/g, '-').replace(/\s+/g, ' ');

    const pdfPages = [];
    const printedPages = [];
    const paragraphs = [];
    const lines = [];
    const slides = [];
    const tables = [];
    const diagrams = [];
    const figures = [];
    const sections = [];
    const questions = [];
    const transcriptBlocks = [];
    const timestamps = [];
    const evidenceIds = [];

    if (!norm) {
      return {
        raw_locator: raw,
        pdf_pages: pdfPages,
        printed_pages: printedPages,
        paragraphs,
        lines,
        slides,
        tables,
        diagrams,
        figures,
        sections,
        questions,
        transcript_blocks: transcriptBlocks,
        timestamps,
        explicit_evidence_ids: evidenceIds,
        has_locator: false,
        component_count: 0,
      };
    }

    const pushRange = (arr, a, b) => {
      const start = Number(a);
      const end = b != null && b !== '' ? Number(b) : start;
      if (Number.isFinite(start)) arr.push([Math.min(start, end), Math.max(start, end)]);
    };

    // Direct Evidence IDs (EV-01, E001)
    for (const m of norm.matchAll(/\b(EV-\d+|E\d{3,})\b/gi)) {
      evidenceIds.push(m[1].toUpperCase());
    }

    // Transcript blocks (P1-T09, P2-T05, P1-B001)
    for (const m of norm.matchAll(/\b(P\d+-[TB]\d+)\b/gi)) {
      transcriptBlocks.push(m[1].toUpperCase());
    }

    // Timestamps (01:23 or 01:23:45)
    for (const m of norm.matchAll(/\b(\d{1,2}:\d{2}(?::\d{2})?)\b/g)) {
      timestamps.push(m[1]);
    }

    // Printed pages: "Trang in 25", "Trang 41", "tr. 41" (distinct from PDF p.XX)
    for (const m of norm.matchAll(/(?:Trang\s+in|Trang|tr\.)\s*0*(\d+)(?:\s*-\s*0*(\d+))?/gi)) {
      pushRange(printedPages, m[1], m[2]);
    }

    // PDF pages: "PDF p.031", "p.031-035", "p.80"
    for (const m of norm.matchAll(/(?:PDF\s+)?p\.?\s*0*(\d+)(?:\s*-\s*0*(\d+))?/gi)) {
      pushRange(pdfPages, m[1], m[2]);
    }

    // Paragraphs: "Đ01", "Đoạn 01", "Đ04-08"
    for (const m of norm.matchAll(/(?:Đoạn|Đ)\s*0*(\d+)(?:\s*-\s*0*(\d+))?/gi)) {
      pushRange(paragraphs, m[1], m[2]);
    }

    // Lines: "Dòng 12-15"
    for (const m of norm.matchAll(/Dòng\s*0*(\d+)(?:\s*-\s*0*(\d+))?/gi)) {
      pushRange(lines, m[1], m[2]);
    }

    // Slides: "Slide 4", "Slide 04", "Slide 52-53", "Slide 2, 22-25"
    for (const m of norm.matchAll(/Slide\s+([\d,\s-]+)/gi)) {
      const seg = m[1];
      for (const sm of seg.matchAll(/0*(\d+)(?:\s*-\s*0*(\d+))?/g)) {
        pushRange(slides, sm[1], sm[2]);
      }
    }

    // Tables, Diagrams, Figures, Sections, Questions
    for (const m of norm.matchAll(/Bảng\s+([\d.]+)/gi)) tables.push(m[1]);
    for (const m of norm.matchAll(/Sơ đồ\s+([\d.]+)/gi)) diagrams.push(m[1]);
    for (const m of norm.matchAll(/Hình\s+([\d.]+)/gi)) figures.push(m[1]);
    for (const m of norm.matchAll(/(?:Mục|Chương)\s+([\d.]+)/gi)) sections.push(m[1]);
    for (const m of norm.matchAll(/(?:Câu\s+0*(\d+)|\b(Q\d{2,3})\b)/gi)) {
      questions.push(m[2] ? m[2].toUpperCase() : m[1]);
    }

    const componentCount =
      evidenceIds.length + transcriptBlocks.length + pdfPages.length + printedPages.length +
      slides.length + tables.length + diagrams.length + figures.length + sections.length + questions.length;

    return {
      raw_locator: raw,
      pdf_pages: pdfPages,
      printed_pages: printedPages,
      paragraphs,
      lines,
      slides,
      tables,
      diagrams,
      figures,
      sections,
      questions,
      transcript_blocks: transcriptBlocks,
      timestamps,
      explicit_evidence_ids: evidenceIds,
      has_locator: raw.length > 0,
      component_count: componentCount,
    };
  }

  function parseNumericRange(val) {
    if (val == null) return null;
    const s = String(val).replace(/[\u2012\u2013\u2014\u2212]/g, '-');
    const m = s.match(/0*(\d+)(?:\s*-\s*0*(\d+))?/);
    if (!m) return null;
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    return [Math.min(a, b), Math.max(a, b)];
  }

  function rangesOverlap(listOfRanges, targetRange) {
    if (!targetRange) return false;
    const [tA, tB] = targetRange;
    return listOfRanges.some(([a, b]) => a <= tB && b >= tA);
  }

  function deriveVerificationStatus(evidenceIds, lookups) {
    if (!evidenceIds || !evidenceIds.length) return 'NOT_VERIFIED';
    const statuses = evidenceIds
      .map((id) => lookups.evidenceById.get(id)?.verification_status)
      .filter(Boolean);
    if (!statuses.length) return 'NOT_VERIFIED';
    if (statuses.includes('CONTRADICTED')) return 'CONTRADICTED';
    if (statuses.every((s) => s === 'SUPPORTED')) return 'SUPPORTED';
    if (statuses.some((s) => s === 'SUPPORTED' || s === 'PARTIALLY_SUPPORTED')) return 'PARTIALLY_SUPPORTED';
    return 'NOT_VERIFIED';
  }

  /**
   * Phase 5 & 7 — Explainable, deterministic Dual-Layer Evidence Resolution Engine.
   * Layer 1 (mappingStatus): EXACT_MATCH | DECLARED_LOCATOR | SOURCE_ONLY | MULTI_EVIDENCE | AMBIGUOUS | UNRESOLVED
   * Layer 2 (verificationStatus): SUPPORTED | PARTIALLY_SUPPORTED | CONTRADICTED | NOT_VERIFIED
   * Never infers Layer 2 from Layer 1; strictly rejects conflicting slides/pages/paragraphs.
   */
  function resolveCitationMapping(sourceIds, locator, sectionId, lookups) {
    const { sourceById, evidenceById, evidenceBySource, transcriptById } = lookups;
    const parsedLoc = parseStructuredLocator(locator);

    if (!sourceIds.length || sourceById.size === 0) {
      return {
        evidenceIds: [],
        candidateEvidenceIds: [],
        transcriptIds: [],
        mappingStatus: 'UNRESOLVED',
        verificationStatus: 'NOT_VERIFIED',
        resolutionReason: 'Không tìm thấy bản đồ nguồn hoặc mã nguồn hợp lệ',
        parsedLocator: parsedLoc,
        sourceResolutions: [],
      };
    }

    const sourceResolutions = [];
    const allMatchedEv = [];
    const allCandidateEv = [];
    const allMatchedTr = [];

    for (const sid of sourceIds) {
      if (!sourceById.has(sid)) {
        sourceResolutions.push({
          source_id: sid,
          mapping_status: 'UNRESOLVED',
          verification_status: 'NOT_VERIFIED',
          evidence_ids: [],
          transcript_ids: [],
          resolution_reason: `Mã nguồn ${sid} chưa có trong sources.json`,
        });
        continue;
      }

      if (!parsedLoc.has_locator) {
        sourceResolutions.push({
          source_id: sid,
          mapping_status: 'SOURCE_ONLY',
          verification_status: 'NOT_VERIFIED',
          evidence_ids: [],
          transcript_ids: [],
          resolution_reason: 'Bài soạn chỉ nêu mã nguồn, không ghi vị trí cụ thể',
        });
        continue;
      }

      const candidates = evidenceBySource.get(sid) || [];
      let matchedEv = [];
      let matchedTr = [];
      let status = 'DECLARED_LOCATOR';
      let reason = 'Có vị trí khai báo trong bài nhưng chưa có bản ghi bằng chứng khớp trong sources.json';

      // Priority 1: Explicit Evidence ID
      if (parsedLoc.explicit_evidence_ids.length) {
        matchedEv = parsedLoc.explicit_evidence_ids
          .map((id) => evidenceById.get(id))
          .filter((ev) => ev && ev.source_id === sid)
          .map((ev) => ev.evidence_id);
        if (matchedEv.length) {
          status = matchedEv.length > 1 ? 'MULTI_EVIDENCE' : 'EXACT_MATCH';
          reason = 'Khớp trực tiếp Evidence ID';
        }
      }

      // Priority 2: Transcript block IDs (P1-T09, P2-T05)
      if (!matchedEv.length && parsedLoc.transcript_blocks.length) {
        matchedTr = parsedLoc.transcript_blocks.filter((tid) => transcriptById.has(tid));
        if (matchedTr.length) {
          status = matchedTr.length > 1 ? 'MULTI_EVIDENCE' : 'EXACT_MATCH';
          reason = matchedTr.length > 1
            ? `Khớp nhiều đoạn transcript (${matchedTr.join(', ')})`
            : `Khớp đoạn transcript ${matchedTr[0]}`;
        }
      }

      // Priority 3–7: Evidence matching with strict conflict rejection
      if (!matchedEv.length && !matchedTr.length && candidates.length) {
        const checkParagraphCompatibility = (ev) => {
          if (!parsedLoc.paragraphs.length) return true;
          const evPara = parseNumericRange(ev.paragraph);
          if (!evPara) return false; // Citation demanded specific paragraph, evidence has none -> do not false-exact
          return rangesOverlap(parsedLoc.paragraphs, evPara);
        };

        // Helper to match individual requested items (supports MULTI_EVIDENCE detection)
        const itemMatchSets = [];

        // PDF page + optional paragraph
        if (parsedLoc.pdf_pages.length) {
          const pdfHits = candidates.filter((ev) => {
            if (ev.pdf_page == null) return false;
            const p = Number(ev.pdf_page);
            if (!parsedLoc.pdf_pages.some(([a, b]) => p >= a && p <= b)) return false;
            return checkParagraphCompatibility(ev);
          });
          if (pdfHits.length) itemMatchSets.push({ label: 'Trang PDF', hits: pdfHits });
        }

        // Printed page (strictly distinct from PDF page)
        if (!itemMatchSets.length && parsedLoc.printed_pages.length) {
          const prtHits = candidates.filter((ev) => {
            if (ev.printed_page == null) return false;
            const p = Number(ev.printed_page);
            return parsedLoc.printed_pages.some(([a, b]) => p >= a && p <= b);
          });
          if (prtHits.length) itemMatchSets.push({ label: 'Trang in', hits: prtHits });
        }

        // Slide number
        if (!itemMatchSets.length && parsedLoc.slides.length) {
          const slideHits = candidates.filter((ev) => {
            if (ev.slide_number == null) return false;
            const s = Number(ev.slide_number);
            return parsedLoc.slides.some(([a, b]) => s >= a && s <= b);
          });
          if (slideHits.length) itemMatchSets.push({ label: 'Slide', hits: slideHits });
        }

        // Named tables / diagrams / sections (evaluate each requested locator separately so MULTI_EVIDENCE is distinguished from AMBIGUOUS)
        if (!itemMatchSets.length) {
          const namedQueries = [
            ...parsedLoc.tables.map((t) => `bảng ${t}`),
            ...parsedLoc.diagrams.map((d) => `sơ đồ ${d}`),
            ...parsedLoc.figures.map((f) => `hình ${f}`),
            ...parsedLoc.sections.map((s) => `mục ${s}`),
          ];
          for (const q of namedQueries) {
            const qHits = candidates.filter((ev) => String(ev.heading || '').toLowerCase().includes(q));
            if (qHits.length) itemMatchSets.push({ label: q, hits: qHits });
          }
        }

        if (itemMatchSets.length === 1) {
          const { label, hits } = itemMatchSets[0];
          if (hits.length === 1) {
            matchedEv = [hits[0].evidence_id];
            status = 'EXACT_MATCH';
            reason = `Khớp chính xác Source ID + ${label}${parsedLoc.paragraphs.length ? ' + đoạn' : ''}`;
          } else {
            // Multiple candidates for a SINGLE requested locator -> narrow by sectionId if possible, else AMBIGUOUS
            const secNarrow = sectionId
              ? hits.filter((ev) => Array.isArray(ev.section_ids) && ev.section_ids.includes(sectionId))
              : [];
            if (secNarrow.length === 1) {
              matchedEv = [secNarrow[0].evidence_id];
              status = 'EXACT_MATCH';
              reason = `Khớp Source ID + ${label} (thu hẹp theo mục ${sectionId})`;
            } else {
              status = 'AMBIGUOUS';
              reason = `Có ${hits.length} bằng chứng cùng phù hợp với ${label}, chưa xác định duy nhất`;
              hits.forEach((ev) => allCandidateEv.push(ev.evidence_id));
            }
          }
        } else if (itemMatchSets.length > 1) {
          // Multiple distinct requested locators matched distinct evidence records -> MULTI_EVIDENCE
          const multiIds = new Set();
          let anySingleAmbig = false;
          for (const { hits } of itemMatchSets) {
            if (hits.length === 1) multiIds.add(hits[0].evidence_id);
            else {
              anySingleAmbig = true;
              hits.forEach((ev) => allCandidateEv.push(ev.evidence_id));
            }
          }
          matchedEv = Array.from(multiIds);
          if (anySingleAmbig && !matchedEv.length) {
            status = 'AMBIGUOUS';
            reason = 'Nhiều ứng viên bằng chứng cùng phù hợp';
          } else if (matchedEv.length > 1) {
            status = 'MULTI_EVIDENCE';
            reason = `Trích dẫn chủ đích ${matchedEv.length} bằng chứng độc lập (${matchedEv.join(', ')})`;
          } else if (matchedEv.length === 1) {
            status = 'EXACT_MATCH';
            reason = `Khớp bằng chứng ${matchedEv[0]}`;
          }
        }
      }

      const verStatus = deriveVerificationStatus(matchedEv, lookups);
      matchedEv.forEach((id) => allMatchedEv.push(id));
      matchedTr.forEach((id) => allMatchedTr.push(id));

      sourceResolutions.push({
        source_id: sid,
        mapping_status: status,
        verification_status: verStatus,
        evidence_ids: matchedEv,
        transcript_ids: matchedTr,
        resolution_reason: reason,
      });
    }

    // Aggregate group status across all cited sources without letting 1 matched source hide an unresolved source
    const uniqueEv = Array.from(new Set(allMatchedEv));
    const uniqueCand = Array.from(new Set(allCandidateEv));
    const uniqueTr = Array.from(new Set(allMatchedTr));
    const statuses = sourceResolutions.map((r) => r.mapping_status);

    let groupStatus = 'SOURCE_ONLY';
    let groupReason = sourceResolutions[0]?.resolution_reason || '';

    if (statuses.every((s) => s === 'UNRESOLVED')) {
      groupStatus = 'UNRESOLVED';
    } else if (statuses.includes('AMBIGUOUS')) {
      groupStatus = 'AMBIGUOUS';
    } else if (statuses.includes('MULTI_EVIDENCE') || (uniqueEv.length + uniqueTr.length > 1 && sourceIds.length === 1)) {
      groupStatus = 'MULTI_EVIDENCE';
    } else if (statuses.every((s) => s === 'EXACT_MATCH')) {
      groupStatus = 'EXACT_MATCH';
    } else if (statuses.includes('EXACT_MATCH') && sourceIds.length > 1) {
      // Multi-source citation where some sources matched evidence and others are declared/source-only
      groupStatus = 'MULTI_EVIDENCE';
      groupReason = 'Trích dẫn đa nguồn với mức định vị khác nhau giữa các tài liệu';
    } else if (statuses.includes('DECLARED_LOCATOR')) {
      groupStatus = 'DECLARED_LOCATOR';
    } else if (statuses.includes('UNRESOLVED')) {
      groupStatus = 'UNRESOLVED';
    } else {
      groupStatus = 'SOURCE_ONLY';
    }

    const groupVer = deriveVerificationStatus(uniqueEv, lookups);

    return {
      evidenceIds: uniqueEv,
      candidateEvidenceIds: uniqueCand,
      transcriptIds: uniqueTr,
      mappingStatus: groupStatus,
      verificationStatus: groupVer,
      resolutionReason: groupReason,
      parsedLocator: parsedLoc,
      sourceResolutions,
    };
  }

  /**
   * Apply Markdown emphasis cleanly supporting:
   * - ***bold+italic***
   * - **bold with nested *italic* inside** (fixes Section 4.1 bug!)
   * - *italic with nested **bold** inside*
   */
  function applyEmphasis(text) {
    // 1. Bold + Italic
    let out = text.replace(/\*\*\*((?:[^*\n])+?)\*\*\*/g, '<strong><em>$1</em></strong>');

    // 2. Bold (allowing single *...* italic nested inside bold)
    out = out.replace(/\*\*((?:[^*\n]|\*(?!\*))+?)\*\*/g, (_, inner) => {
      const withNestedItalic = inner.replace(
        /(^|[\s(—–•·:;,\[\]])\*([^*\n]+?)\*(?=[\s).,;:!?\]—–]|$)/g,
        '$1<em>$2</em>'
      );
      return `<strong>${withNestedItalic}</strong>`;
    });

    // 3. Remaining outer Italic (works even when <strong>...</strong> is nested inside)
    out = out.replace(
      /(^|[\s(—–•·:;,\[\]])\*([^*\n]+?)\*(?=[\s).,;:!?\]—–]|$)/g,
      '$1<em>$2</em>'
    );

    return out;
  }

  /**
   * Short readable label for Verification Mode (Mode 3).
   */
  function buildVerifyLabel(sourceIds, locator, lookups) {
    const parts = sourceIds.map((sid) => {
      const s = lookups.sourceById.get(sid);
      if (!s) return sid;
      const base = (s.display_name || s.original_filename || sid)
        .replace(/\.(pdf|pptx|docx|md)$/i, '')
        .trim();
      const shortName = base.length > 26 ? base.slice(0, 24).trim() + '…' : base;
      return `${sid} (${shortName})`;
    });
    const baseText = parts.join(', ');
    return locator ? `${baseText} · ${locator}` : baseText;
  }

  /**
   * Extract a short plain-text context snippet around a citation for the bidirectional source map.
   */
  function makeContextSnippet(rawLine, matchIndex, matchLen) {
    const clean = String(rawLine || '')
      .replace(/\[Nguồn[^\]]*\]/g, '')
      .replace(/[*_`>#]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (clean.length <= 135) return clean;
    const approx = Math.max(0, Math.min(clean.length - 1, Math.floor((matchIndex / Math.max(1, rawLine.length)) * clean.length)));
    const start = Math.max(0, approx - 65);
    const end = Math.min(clean.length, start + 135);
    return (start > 0 ? '…' : '') + clean.slice(start, end).trim() + (end < clean.length ? '…' : '');
  }

  /**
   * Parse inline Markdown safely while preserving medical Unicode (β, ≥, ≤, <, >, −, ⁹, ₂, ⁴),
   * differentiating Question IDs vs technical code, and registering interactive citations.
   */
  function parseInline(rawText, ctx = null) {
    let text = String(rawText ?? '');
    const rawSnapshot = text;

    // 1. Protect inline code spans first so contents are escaped verbatim & untouched by citations
    const codeTokens = [];
    text = text.replace(/`([^`\n]+)`/g, (_, code) => {
      const idx = codeTokens.length;
      const trimmed = code.trim();
      if (/^Q\d{2,3}$/.test(trimmed)) {
        // Phase 1.4: Question ID becomes an interactive navigation link (not a monospace code chip)
        codeTokens.push(
          `<a href="#med-q-${escapeHtml(trimmed)}" class="med-qid-link" data-qid="${escapeHtml(trimmed)}" title="Đi tới câu hỏi ${escapeHtml(trimmed)}">${escapeHtml(trimmed)}</a>`
        );
      } else if (/^(?:rpoB|ropB|inhA|katG|gyrA|gyrB|rrs|eis|pncA|embB|rpsL|IS6110|IS1081|nrdB|nrdZ|fabG1|mpt64|MPT64|GU\s*[<>≥≤]?\s*\d+|p-\d+|[A-Z0-9_/-]{2,12}\s*\([+-]\))$/.test(trimmed) || /[=<>/_\\]/.test(trimmed)) {
        // Technical gene / assay / code token
        codeTokens.push(`<code class="med-code-tech">${escapeHtml(code)}</code>`);
      } else {
        // Clinical / academic term wrapped in backticks -> subtle editorial term chip (non-monospace)
        codeTokens.push(`<span class="med-term">${escapeHtml(code)}</span>`);
      }
      return `\uE000CODE${idx}\uE001`;
    });

    // 2. Protect safe inline HTML tags (<br>, <sup>, <sub>, <u>, <mark>)
    const safeTagTokens = [];
    text = text.replace(/<(\/?)(br|sup|sub|u|mark)\s*\/?>/gi, (_, slash, tag) => {
      const idx = safeTagTokens.length;
      const lower = tag.toLowerCase();
      safeTagTokens.push(lower === 'br' ? '<br />' : `<${slash ? '/' : ''}${lower}>`);
      return `\uE000TAG${idx}\uE001`;
    });

    // 3. Remove dangerous <script>, <iframe>, <style>, <object>, <embed> blocks completely
    text = text.replace(/<(script|iframe|style|object|embed)\b[^>]*>[\s\S]*?<\/\1>/gi, '');

    // 4. Escape all remaining raw HTML (<, >, &, ")
    text = escapeHtml(text);

    // 5. Markdown images ![alt](src) — protect as token so citation regex never touches alt text
    const mediaTokens = [];
    text = text.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g, (_, alt, rawSrc) => {
      const safeSrc = sanitizeUrl(rawSrc, { isImage: true });
      if (!safeSrc) return '';
      const escSrc = escapeHtml(safeSrc);
      const idx = mediaTokens.length;
      mediaTokens.push(
        `<img class="med-inline-img" alt="${alt}" src="${escSrc}" data-orig-src="${escSrc}" data-img-state="loading" loading="lazy" />`
      );
      return `\uE000MED${idx}\uE001`;
    });

    // 6. Markdown links [label](href) — protect as token so citation regex never touches links
    text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, rawHref) => {
      const safeHref = sanitizeUrl(rawHref);
      if (!safeHref) return label;
      const isInternal = safeHref.startsWith('#');
      const attrs = isInternal
        ? `href="${escapeHtml(safeHref)}" class="med-internal-link"`
        : `href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer"`;
      const idx = mediaTokens.length;
      mediaTokens.push(`<a ${attrs}>${label}</a>`);
      return `\uE000MED${idx}\uE001`;
    });

    // 7. Emphasis (Bold, Italic, Nested Bold/Italic) — Phase 1.1 fix
    text = applyEmphasis(text);

    // 8. Anchor Question headers (**Q01.**) inside LS and ANSWER blocks without altering text
    if (ctx && (ctx.activeCallout === 'ls' || ctx.activeCallout === 'answer')) {
      const prefix = ctx.activeCallout === 'answer' ? 'med-ans-' : 'med-q-';
      text = text.replace(
        /<strong>(Q\d{2,3})\.([^<]*)<\/strong>/g,
        (_, qid, rest) => `<strong id="${prefix}${qid}" class="med-q-anchor" data-qid="${qid}">${qid}.${rest}</strong>`
      );
    }

    // 9. Internal section references (§2.1, §3.2.1, §6) -> clickable internal link
    text = text.replace(/§(\d+(?:\.\d+)*)/g, '<a href="#sec-ref-$1" class="med-sec-link" data-sec-ref="$1">§$1</a>');

    // 10. Academic Citation Engine — Phase 4 & Phase 5 (supports any S\d+ and multi-source citations)
    const citeTokens = [];
    text = text.replace(/\[Nguồn\s+([^\]]+)\]/g, (fullMatch, inner, matchOffset) => {
      const sourceIds = Array.from(new Set(inner.match(/\bS\d+\b/g) || []));
      if (!sourceIds.length) return fullMatch;

      // Extract locator after first · or after source list
      let locator = '';
      const dotIdx = inner.indexOf('·');
      if (dotIdx >= 0) {
        locator = inner.slice(dotIdx + 1).trim();
      } else {
        // Check if anything remains after stripping S\d+ and commas/spaces
        const stripped = inner.replace(/\bS\d+\b/g, '').replace(/^[\s,;]+|[\s,;]+$/g, '').trim();
        if (stripped) locator = stripped;
      }

      if (!ctx) {
        return `<span class="med-cite" data-source-id="${escapeHtml(sourceIds[0])}">${fullMatch}</span>`;
      }

      const occNum = ++ctx.occSeq;
      const occId = `occ-${String(occNum).padStart(3, '0')}`;
      const secId = ctx.currentTopSectionId || null;
      const secHeading = ctx.currentHeadingTitle || '';
      const secAnchor = ctx.currentHeadingAnchor || '';

      const resolved = resolveCitationMapping(sourceIds, locator, secId, ctx.lookups);
      const snippet = makeContextSnippet(rawSnapshot, matchOffset, fullMatch.length);

      const occRecord = {
        occurrence_id: occId,
        lesson_id: ctx.lessonId || null,
        section_id: secId,
        section_heading: secHeading,
        section_anchor: secAnchor,
        source_ids: sourceIds,
        evidence_ids: resolved.evidenceIds,
        candidate_evidence_ids: resolved.candidateEvidenceIds || [],
        transcript_ids: resolved.transcriptIds,
        locator,
        parsed_locator: resolved.parsedLocator,
        original_text: `[Nguồn ${inner}]`,
        target_anchor: occId,
        mapping_status: resolved.mappingStatus,
        verification_status: resolved.verificationStatus,
        resolution_reason: resolved.resolutionReason,
        source_resolutions: resolved.sourceResolutions,
        in_review: ctx.activeCallout === 'needs_review',
        context_excerpt: snippet,
      };

      ctx.occurrences.push(occRecord);
      ctx.occurrencesById.set(occId, occRecord);
      ctx.mappingCounts[resolved.mappingStatus] = (ctx.mappingCounts[resolved.mappingStatus] || 0) + 1;
      ctx.verificationCounts[resolved.verificationStatus] = (ctx.verificationCounts[resolved.verificationStatus] || 0) + 1;
      ctx.totalPairs += sourceIds.length;

      // Phase 6: Register runtime derived locator record when Markdown declares a locator without a matching JSON evidence record
      if (resolved.mappingStatus === 'DECLARED_LOCATOR' && resolved.parsedLocator?.has_locator) {
        for (const sr of resolved.sourceResolutions) {
          if (sr.mapping_status === 'DECLARED_LOCATOR') {
            ctx.derivedLocators.push({
              occurrence_id: occId,
              source_id: sr.source_id,
              locator_origin: 'lesson_markdown',
              raw_locator: locator,
              pdf_pages: resolved.parsedLocator.pdf_pages,
              printed_pages: resolved.parsedLocator.printed_pages,
              paragraphs: resolved.parsedLocator.paragraphs,
              slides: resolved.parsedLocator.slides,
              tables: resolved.parsedLocator.tables,
              diagrams: resolved.parsedLocator.diagrams,
              sections: resolved.parsedLocator.sections,
              locator_status: 'DECLARED',
              verification_status: 'NOT_VERIFIED',
            });
          }
        }
      }

      for (const sid of sourceIds) {
        if (!ctx.citationsBySource.has(sid)) ctx.citationsBySource.set(sid, []);
        ctx.citationsBySource.get(sid).push(occId);
      }
      if (secAnchor) {
        if (!ctx.citationsBySection.has(secAnchor)) ctx.citationsBySection.set(secAnchor, []);
        ctx.citationsBySection.get(secAnchor).push(occId);
      }

      // Build Mode 2 (Standard superscript) interactive buttons: [4] or [1,5]
      const supButtons = sourceIds
        .map((sid) => {
          const num = sid.replace(/^S0*/, '') || sid;
          return `<button type="button" class="med-cite-sup-btn" data-occ-id="${occId}" data-source-id="${escapeHtml(sid)}" aria-label="Xem nguồn ${escapeHtml(sid)}${locator ? ' — ' + escapeHtml(locator) : ''}">${escapeHtml(num)}</button>`;
        })
        .join('<span class="med-cite-sep">,</span>');

      // Build Mode 3 (Verification) detailed interactive button
      const verifyLabel = buildVerifyLabel(sourceIds, locator, ctx.lookups);
      const inReviewAttr = ctx.activeCallout === 'needs_review' ? ' data-in-review="true"' : '';
      const html =
        `<span class="med-cite-occ" id="${occId}" data-occ-id="${occId}" data-source-ids="${escapeHtml(sourceIds.join(','))}" data-status="${resolved.mappingStatus}" data-ver="${resolved.verificationStatus}"${inReviewAttr}>` +
        `<sup class="med-cite-std" aria-label="Trích dẫn ${escapeHtml(sourceIds.join(', '))}"><span class="med-cite-br med-cite-br-open">[</span>${supButtons}<span class="med-cite-br med-cite-br-close">]</span></sup>` +
        `<button type="button" class="med-cite-verify-btn" data-occ-id="${occId}" data-source-id="${escapeHtml(sourceIds[0])}" title="${escapeHtml(occRecord.original_text)}">[${escapeHtml(verifyLabel)}]</button>` +
        `</span>`;

      const idx = citeTokens.length;
      citeTokens.push(html);
      return `\uE000CITE${idx}\uE001`;
    });

    // Phase 8: Group ONLY truly consecutive citations separated exclusively by horizontal whitespace
    // (NEVER merges across text, punctuation, semicolons, list items, or table cells!)
    text = text.replace(/(\uE000CITE\d+\uE001(?:[ \t]*\uE000CITE\d+\uE001)+)/g, (run) => {
      const compact = run.replace(/\uE001[ \t]+\uE000CITE/g, '\uE001\uE000CITE');
      return `<span class="med-cite-group">${compact}</span>`;
    });

    // 11. Restore protected tokens
    text = text.replace(/\uE000CITE(\d+)\uE001/g, (_, idx) => citeTokens[Number(idx)] || '');
    text = text.replace(/\uE000MED(\d+)\uE001/g, (_, idx) => mediaTokens[Number(idx)] || '');
    text = text.replace(/\uE000TAG(\d+)\uE001/g, (_, idx) => safeTagTokens[Number(idx)] || '');
    text = text.replace(/\uE000CODE(\d+)\uE001/g, (_, idx) => codeTokens[Number(idx)] || '');

    return text;
  }

  function parseListBlock(lines, startIdx, pidAttrFn, ctx) {
    const items = [];
    let i = startIdx;

    const getListMeta = (line) => {
      const ul = line.match(/^(\s*)[-*+]\s+(.*)$/);
      if (ul) {
        const indent = ul[1].replace(/\t/g, '  ').length;
        const chk = ul[2].match(/^\[([ xX])\]\s+(.*)$/);
        if (chk) {
          return { type: 'ul', indent, text: chk[2], isCheck: true, checked: chk[1].toLowerCase() === 'x' };
        }
        return { type: 'ul', indent, text: ul[2], isCheck: false, checked: false };
      }
      const ol = line.match(/^(\s*)(\d+)\.\s+(.*)$/);
      if (ol) {
        return { type: 'ol', indent: ol[1].replace(/\t/g, '  ').length, text: ol[3], isCheck: false, checked: false };
      }
      return null;
    };

    const first = getListMeta(lines[i]);
    if (!first) return { html: '', nextIdx: i };

    while (i < lines.length) {
      const m = getListMeta(lines[i]);
      if (!m) break;
      items.push(m);
      i++;
    }

    const stack = [{ type: first.type, indent: first.indent, html: [], isCheckList: first.isCheck }];
    for (const item of items) {
      while (stack.length > 1 && item.indent < stack[stack.length - 1].indent) {
        const closed = stack.pop();
        const cls = closed.isCheckList ? ' class="med-checklist"' : '';
        const listHtml = `<${closed.type}${cls}>${closed.html.join('')}</${closed.type}>`;
        const parent = stack[stack.length - 1];
        if (parent.html.length) {
          parent.html[parent.html.length - 1] = parent.html[parent.html.length - 1].replace(/<\/li>$/, `${listHtml}</li>`);
        } else {
          parent.html.push(`<li>${listHtml}</li>`);
        }
      }

      if (item.indent > stack[stack.length - 1].indent) {
        stack.push({ type: item.type, indent: item.indent, html: [], isCheckList: item.isCheck });
      }

      const content = item.isCheck
        ? `<label class="med-check-item"><input type="checkbox" disabled ${item.checked ? 'checked' : ''} /><span>${parseInline(item.text, ctx)}</span></label>`
        : parseInline(item.text, ctx);
      stack[stack.length - 1].html.push(`<li>${content}</li>`);
    }

    while (stack.length > 1) {
      const closed = stack.pop();
      const cls = closed.isCheckList ? ' class="med-checklist"' : '';
      const listHtml = `<${closed.type}${cls}>${closed.html.join('')}</${closed.type}>`;
      const parent = stack[stack.length - 1];
      if (parent.html.length) {
        parent.html[parent.html.length - 1] = parent.html[parent.html.length - 1].replace(/<\/li>$/, `${listHtml}</li>`);
      } else {
        parent.html.push(`<li>${listHtml}</li>`);
      }
    }

    const rootList = stack[0];
    const cls = rootList.isCheckList ? ' class="med-checklist"' : '';
    const attr = pidAttrFn ? pidAttrFn() : '';
    return {
      html: `<${rootList.type}${cls}${attr}>${rootList.html.join('')}</${rootList.type}>`,
      nextIdx: i,
    };
  }

  function parseTableBlock(lines, startIdx, pidAttrFn, ctx) {
    const splitRow = (rowStr) => {
      let s = rowStr.trim();
      if (s.startsWith('|')) s = s.slice(1);
      if (s.endsWith('|')) s = s.slice(0, -1);
      return s.split('|').map((c) => c.trim());
    };

    const headers = splitRow(lines[startIdx]);
    const sepCells = splitRow(lines[startIdx + 1]);
    const aligns = headers.map((_, idx) => {
      const c = (sepCells[idx] || '').trim();
      if (c.startsWith(':') && c.endsWith(':')) return 'center';
      if (c.endsWith(':')) return 'right';
      return 'left';
    });

    let i = startIdx + 2;
    const bodyRows = [];
    while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
      const cols = splitRow(lines[i]);
      while (cols.length < headers.length) cols.push('');
      bodyRows.push(cols.slice(0, headers.length));
      i++;
    }

    const thHtml = headers
      .map((h, idx) => `<th style="text-align:${aligns[idx]}">${parseInline(h, ctx)}</th>`)
      .join('');
    const trHtml = bodyRows
      .map(
        (row) =>
          `<tr>${row.map((c, idx) => `<td style="text-align:${aligns[idx]}">${parseInline(c, ctx)}</td>`).join('')}</tr>`
      )
      .join('');

    const tblId = `med-tbl-${ctx.stats.tables + 1}`;
    const attr = pidAttrFn ? pidAttrFn() : '';
    return {
      html: `<div class="med-table-wrap" id="${tblId}"${attr}><table class="med-table"><thead><tr>${thHtml}</tr></thead><tbody>${trHtml}</tbody></table></div>`,
      nextIdx: i,
    };
  }

  function renderImagePendingCallout(titleText, bodyLines, attr, ctx) {
    const cfg = CALLOUT_CONFIG.image_pending;
    const fields = {};
    let parsedTitle = titleText;
    const extraLines = [];

    for (const raw of bodyLines) {
      const t = raw.trim();
      if (!t) continue;
      if (!parsedTitle && /^\*\*[^*]+\*\*$/.test(t)) {
        parsedTitle = t.replace(/^\*\*|\*\*$/g, '').trim();
        continue;
      }
      const kv = t.match(/^[-*]?\s*([^:]+):\s*(.+)$/);
      if (kv) {
        fields[kv[1].trim().toLowerCase()] = kv[2].trim();
      } else {
        extraLines.push(t);
      }
    }

    const assetId = fields['asset id'] || fields['id'] || '';
    const sourceFile = fields['file gốc'] || fields['tên file'] || '';
    const pageInfo = [
      fields['trang pdf'] ? `PDF ${fields['trang pdf']}` : '',
      fields['trang in'] ? `Trang in ${fields['trang in']}` : '',
      fields['slide'] ? `Slide ${fields['slide']}` : '',
    ]
      .filter(Boolean)
      .join(' · ');

    const metaRows = Object.entries(fields)
      .map(([k, v]) => `<li><strong>${escapeHtml(k)}:</strong> ${parseInline(v, ctx)}</li>`)
      .join('');

    ctx.stats.imagePending++;
    const domId = assetId ? `med-fig-${assetId}` : `med-fig-${ctx.stats.imagePending}`;

    return `
      <aside class="med-callout med-callout--image-pending" id="${escapeHtml(domId)}" data-callout="image_pending" data-asset-id="${escapeHtml(assetId)}"${attr}>
        <div class="med-callout-header">
          <span class="med-callout-icon">${cfg.icon}</span>
          <span class="med-callout-badge">${cfg.label}</span>
          ${assetId ? `<span class="med-asset-id">${escapeHtml(assetId)}</span>` : ''}
          <button type="button" class="med-insert-img-btn" data-jump-edit="image" data-asset-id="${escapeHtml(assetId)}" title="Chuyển sang chế độ chỉnh sửa để chèn hình">Bổ sung hình</button>
        </div>
        <div class="med-image-pending-summary">
          <div class="med-image-pending-title">${parseInline(parsedTitle || cfg.defaultTitle, ctx)}</div>
          ${sourceFile || pageInfo ? `<div class="med-image-pending-loc">${parseInline(sourceFile, ctx)}${pageInfo ? ` · ${escapeHtml(pageInfo)}` : ''}</div>` : ''}
        </div>
        ${
          metaRows || extraLines.length
            ? `<details class="med-details med-details--meta">
                 <summary class="med-summary"><span>Xem thông tin nguồn hình ảnh</span></summary>
                 <div class="med-details-body">
                   ${metaRows ? `<ul class="med-meta-list">${metaRows}</ul>` : ''}
                   ${extraLines.map((l) => `<p>${parseInline(l, ctx)}</p>`).join('')}
                 </div>
               </details>`
            : ''
        }
      </aside>
    `;
  }

  function renderNeedsReviewCallout(titleText, bodyLines, attr, ctx) {
    const cfg = CALLOUT_CONFIG.needs_review;
    let headingLine = titleText;
    const restLines = [...bodyLines];

    if (!headingLine && restLines.length) {
      const firstNonEmpty = restLines.findIndex((l) => l.trim() !== '');
      if (firstNonEmpty >= 0 && /^\*\*[^*]+\*\*$/.test(restLines[firstNonEmpty].trim())) {
        headingLine = restLines[firstNonEmpty].trim().replace(/^\*\*|\*\*$/g, '');
        restLines.splice(firstNonEmpty, 1);
      }
    }

    let severity = null;
    let reviewId = null;
    if (ctx.sourcesData && Array.isArray(ctx.sourcesData.review_items)) {
      const idx = ctx.stats.needsReview;
      const item = ctx.sourcesData.review_items[idx];
      if (item) {
        severity = item.severity || null;
        reviewId = item.review_id || null;
      }
    }
    ctx.stats.needsReview++;
    const domId = reviewId ? `med-rev-${reviewId}` : `med-rev-${ctx.stats.needsReview}`;

    const sevMap = { high: 'Mức độ cao', medium: 'Trung bình', low: 'Thấp' };
    const sevBadge = severity
      ? `<span class="med-severity med-severity--${escapeHtml(severity)}">${escapeHtml(sevMap[severity] || severity)}</span>`
      : '';

    const prevCallout = ctx.activeCallout;
    ctx.activeCallout = 'needs_review';
    const innerHtml = parseBlocks(restLines, ctx, true);
    ctx.activeCallout = prevCallout;

    return `
      <aside class="med-callout med-callout--needs-review" id="${escapeHtml(domId)}" data-callout="needs_review" ${reviewId ? `data-review-id="${escapeHtml(reviewId)}"` : ''} ${severity ? `data-severity="${escapeHtml(severity)}"` : ''}${attr}>
        <div class="med-callout-header">
          <span class="med-callout-icon">${cfg.icon}</span>
          <span class="med-callout-badge">${cfg.label}</span>
          ${reviewId ? `<span class="med-asset-id">${escapeHtml(reviewId)}</span>` : ''}
          ${sevBadge}
        </div>
        ${headingLine ? `<div class="med-callout-title">${parseInline(headingLine, ctx)}</div>` : ''}
        <div class="med-callout-body">${innerHtml}</div>
      </aside>
    `;
  }

  function renderMedicalCallout(kind, titleText, bodyLines, attr, ctx) {
    if (kind === 'image_pending') return renderImagePendingCallout(titleText, bodyLines, attr, ctx);
    if (kind === 'needs_review') return renderNeedsReviewCallout(titleText, bodyLines, attr, ctx);

    const cfg = CALLOUT_CONFIG[kind] || CALLOUT_CONFIG.ls;
    let displayTitle = titleText;
    const contentLines = [...bodyLines];

    if (!displayTitle && contentLines.length) {
      const firstIdx = contentLines.findIndex((l) => l.trim() !== '');
      if (firstIdx >= 0 && /^\*\*[^*]+\*\*/.test(contentLines[firstIdx].trim()) && !contentLines[firstIdx].trim().startsWith('**Q')) {
        const line = contentLines[firstIdx].trim();
        const exactBold = line.match(/^\*\*([^*]+)\*\*$/);
        if (exactBold) {
          displayTitle = exactBold[1].trim();
          contentLines.splice(firstIdx, 1);
        }
      }
    }

    const joined = contentLines.join('\n');
    const alreadyHasDetails = /<details[\s>]/i.test(joined);

    const prevCallout = ctx.activeCallout;
    ctx.activeCallout = kind;
    const innerHtml = parseBlocks(contentLines, ctx, true);
    ctx.activeCallout = prevCallout;

    if (ctx.stats[kind] !== undefined) ctx.stats[kind]++;

    let bodyRendered = `<div class="med-callout-body">${innerHtml}</div>`;
    if (cfg.defaultCollapsed && !alreadyHasDetails) {
      const sumLabel = cfg.collapseLabel || 'Mở nội dung';
      bodyRendered = `
        <details class="med-details med-details--${kind}">
          <summary class="med-summary"><span>${escapeHtml(sumLabel)}</span></summary>
          <div class="med-details-body">${innerHtml}</div>
        </details>
      `;
    }

    // Add stable ID for clinical case / vignette jump from Quick Reference
    let extraId = '';
    const caseMatch = (displayTitle || '').match(/\b(CL-\d+|BA-\d+)\b/);
    if (caseMatch) {
      extraId = ` id="med-case-${caseMatch[1]}"`;
    }

    return `
      <aside class="med-callout med-callout--${kind}"${extraId} data-callout="${kind}"${attr}>
        <div class="med-callout-header">
          <span class="med-callout-icon">${cfg.icon}</span>
          <span class="med-callout-badge">${cfg.label}</span>
        </div>
        ${displayTitle ? `<div class="med-callout-title">${parseInline(displayTitle, ctx)}</div>` : ''}
        ${bodyRendered}
      </aside>
    `;
  }

  function parseBlocks(lines, ctx, isNested) {
    const out = [];
    let i = 0;
    const pidAttr = () => (isNested ? '' : ` data-pid="p-${ctx.pid++}"`);

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (trimmed === '') {
        i++;
        continue;
      }

      // 1. Fenced code block (``` or ~~~)
      const fenceMatch = line.match(/^(\s*)(`{3,}|~{3,})\s*([A-Za-z0-9_-]*)\s*$/);
      if (fenceMatch) {
        const fenceChar = fenceMatch[2][0];
        const fenceLen = fenceMatch[2].length;
        const lang = (fenceMatch[3] || 'text').toLowerCase();
        const codeLines = [];
        i++;
        while (i < lines.length) {
          const closeRe = new RegExp(`^\\s*${fenceChar}{${fenceLen},}\\s*$`);
          if (closeRe.test(lines[i])) {
            i++;
            break;
          }
          codeLines.push(lines[i]);
          i++;
        }
        ctx.stats.codeBlocks++;
        const flwId = `med-flw-${ctx.stats.codeBlocks}`;
        const attr = pidAttr();
        out.push(
          `<div class="med-code-wrap" id="${flwId}"${attr} data-lang="${escapeHtml(lang)}"><pre class="med-code-block"><code class="language-${escapeHtml(lang)}">${escapeHtml(codeLines.join('\n'))}</code></pre></div>`
        );
        continue;
      }

      // 2. Native <details>...</details>
      if (/^<details(?:\s+[^>]*)?>/i.test(trimmed)) {
        const isOpen = /\bopen\b/i.test(trimmed);
        let depth = 1;
        const innerLines = [];
        const afterOpen = trimmed.replace(/^<details(?:\s+[^>]*)?>/i, '');
        if (afterOpen) {
          if (/<\/details>/i.test(afterOpen)) {
            innerLines.push(afterOpen.replace(/<\/details>/i, ''));
            depth = 0;
          } else {
            innerLines.push(afterOpen);
          }
        }
        i++;
        while (i < lines.length && depth > 0) {
          const cur = lines[i];
          if (/<details(?:\s+[^>]*)?>/i.test(cur)) depth++;
          if (/<\/details>/i.test(cur)) {
            depth--;
            if (depth === 0) {
              const beforeClose = cur.replace(/<\/details>.*$/i, '');
              if (beforeClose.trim()) innerLines.push(beforeClose);
              i++;
              break;
            }
          }
          innerLines.push(cur);
          i++;
        }

        let summaryText = 'Xem chi tiết';
        const bodyLines = [];
        let foundSummary = false;
        for (let k = 0; k < innerLines.length; k++) {
          const curTrim = innerLines[k].trim();
          if (!foundSummary && /^<summary[^>]*>([\s\S]*?)<\/summary>$/i.test(curTrim)) {
            summaryText = curTrim.replace(/^<summary[^>]*>|<\/summary>$/gi, '').trim();
            foundSummary = true;
            continue;
          }
          bodyLines.push(innerLines[k]);
        }

        ctx.stats.details++;
        const innerHtml = parseBlocks(bodyLines, ctx, true);
        const attr = pidAttr();
        out.push(
          `<details class="med-details"${isOpen ? ' open' : ''}${attr}><summary class="med-summary"><span>${parseInline(summaryText, ctx)}</span></summary><div class="med-details-body">${innerHtml}</div></details>`
        );
        continue;
      }

      // 3. Medical Callouts (track open <details> depth so blank lines inside a transcript dropdown don't prematurely close the callout)
      const calloutMatch = line.match(/^>\s*\[!(LECTURER|VIGNETTE|LS|ANSWER|IMAGE_PENDING|NEEDS_REVIEW)\]\s*(.*)$/i);
      if (calloutMatch) {
        const kind = calloutMatch[1].toLowerCase();
        const title = calloutMatch[2].trim();
        const bodyLines = [];
        let openDetailsDepth = 0;
        i++;
        while (i < lines.length) {
          if (/^>/.test(lines[i])) {
            if (/^>\s*\[!(LECTURER|VIGNETTE|LS|ANSWER|IMAGE_PENDING|NEEDS_REVIEW)\]/i.test(lines[i])) {
              break;
            }
            const stripped = lines[i].replace(/^>\s?/, '');
            if (/<details(?:\s+[^>]*)?>/i.test(stripped)) openDetailsDepth++;
            if (/<\/details>/i.test(stripped)) openDetailsDepth = Math.max(0, openDetailsDepth - 1);
            bodyLines.push(stripped);
            i++;
          } else if (openDetailsDepth > 0 && lines[i].trim() === '') {
            // Look ahead: if next non-empty line continues the blockquote (and is not a new callout), preserve blank line inside <details>
            let nextIdx = i + 1;
            while (nextIdx < lines.length && lines[nextIdx].trim() === '') nextIdx++;
            if (
              nextIdx < lines.length &&
              /^>/.test(lines[nextIdx]) &&
              !/^>\s*\[!(LECTURER|VIGNETTE|LS|ANSWER|IMAGE_PENDING|NEEDS_REVIEW)\]/i.test(lines[nextIdx])
            ) {
              bodyLines.push('');
              i++;
            } else {
              break;
            }
          } else {
            break;
          }
        }
        const attr = pidAttr();
        out.push(renderMedicalCallout(kind, title, bodyLines, attr, ctx));
        continue;
      }

      // 4. Generic blockquote
      if (/^>\s?/.test(line)) {
        const quoteLines = [];
        while (i < lines.length && /^>\s?/.test(lines[i])) {
          if (/^>\s*\[!(LECTURER|VIGNETTE|LS|ANSWER|IMAGE_PENDING|NEEDS_REVIEW)\]/i.test(lines[i])) {
            break;
          }
          quoteLines.push(lines[i].replace(/^>\s?/, ''));
          i++;
        }
        const attr = pidAttr();
        out.push(`<blockquote class="med-blockquote"${attr}>${parseBlocks(quoteLines, ctx, true)}</blockquote>`);
        continue;
      }

      // 5. Headings H1–H4
      const hMatch = line.match(/^(#{1,4})\s+(.+?)\s*#*$/);
      if (hMatch) {
        const depth = hMatch[1].length;
        const rawTitle = hMatch[2].trim();
        const baseSlug = ctx.sectionAnchorMap.get(rawTitle) || normalizeViSlug(rawTitle) || `sec-${ctx.headings.length + 1}`;
        let uniqueId = baseSlug;
        if (ctx.usedIds.has(uniqueId)) {
          let suffix = 2;
          while (ctx.usedIds.has(`${baseSlug}-${suffix}`)) suffix++;
          uniqueId = `${baseSlug}-${suffix}`;
        }
        ctx.usedIds.add(uniqueId);

        const numMatch = rawTitle.match(/^(\d+(?:\.\d+)*)\.?\s+/);
        const secNum = numMatch ? numMatch[1] : null;
        if (!isNested) {
          ctx.headings.push({ depth, id: uniqueId, title: rawTitle, secNum });
          ctx.currentHeadingTitle = rawTitle;
          ctx.currentHeadingAnchor = uniqueId;
          if (depth === 2) {
            ctx.currentTopSectionId = secNum ? `S-${secNum.split('.')[0]}` : null;
          }
          if (secNum && !ctx.secNumToId.has(secNum)) {
            ctx.secNumToId.set(secNum, uniqueId);
          }
        }

        const attr = pidAttr();
        const secAttr = secNum ? ` data-sec-num="${escapeHtml(secNum)}"` : '';
        out.push(`<h${depth} id="${escapeHtml(uniqueId)}"${secAttr}${attr}>${parseInline(rawTitle, ctx)}</h${depth}>`);
        i++;
        continue;
      }

      // 6. Markdown table
      if (
        line.includes('|') &&
        i + 1 < lines.length &&
        /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])
      ) {
        const tbl = parseTableBlock(lines, i, pidAttr, ctx);
        ctx.stats.tables++;
        out.push(tbl.html);
        i = tbl.nextIdx;
        continue;
      }

      // 7. Horizontal rule
      if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
        out.push('<hr class="prose-hr" />');
        i++;
        continue;
      }

      // 8. Lists
      if (/^\s*(?:[-*+]|\d+\.)\s+/.test(line)) {
        const listRes = parseListBlock(lines, i, pidAttr, ctx);
        out.push(listRes.html);
        i = listRes.nextIdx;
        continue;
      }

      // 9. Standalone unsafe HTML tags
      if (/^<(script|iframe|style|object|embed)\b/i.test(trimmed)) {
        const tagName = trimmed.match(/^<([a-z]+)/i)[1].toLowerCase();
        const closeRe = new RegExp(`</${tagName}>`, 'i');
        while (i < lines.length && !closeRe.test(lines[i])) i++;
        i++;
        continue;
      }

      // 10. Paragraph (add stable anchor for transcript block headers like **GHI ÂM LAO P1 · P1-T09**)
      const paraLines = [];
      while (i < lines.length) {
        const cur = lines[i];
        const curTrim = cur.trim();
        if (
          curTrim === '' ||
          /^(\s*)(`{3,}|~{3,})/.test(cur) ||
          /^<details(?:\s+[^>]*)?>/i.test(curTrim) ||
          /^>\s?/.test(cur) ||
          /^#{1,4}\s+/.test(cur) ||
          /^\s*([-*_])\1{2,}\s*$/.test(cur) ||
          /^\s*(?:[-*+]|\d+\.)\s+/.test(cur) ||
          (cur.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1]))
        ) {
          break;
        }
        paraLines.push(cur);
        i++;
      }
      if (paraLines.length) {
        const joinedPara = paraLines.join(' ');
        const attr = pidAttr();
        const trMatch = joinedPara.match(/\*\*GHI ÂM LAO P[12]\s*·\s*(P[12]-T\d{2})\*\*/);
        const trIdAttr = trMatch ? ` id="med-tr-${trMatch[1]}" data-transcript-id="${trMatch[1]}"` : '';
        out.push(`<p${trIdAttr}${attr}>${parseInline(joinedPara, ctx)}</p>`);
      } else {
        i++;
      }
    }

    return out.join('\n');
  }

  function parseMedicalMarkdown(rawMd, options = {}) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const { frontmatterRaw, metadata, body } = extractFrontmatter(rawMd);
    const sourcesData = options.sourcesData || null;
    const lookups = buildSourceLookups(sourcesData);

    const sectionAnchorMap = new Map();
    if (sourcesData && Array.isArray(sourcesData.sections)) {
      for (const sec of sourcesData.sections) {
        if (sec.heading && sec.anchor) {
          sectionAnchorMap.set(sec.heading.trim(), sec.anchor);
        }
      }
    }

    const ctx = {
      pid: 0,
      occSeq: 0,
      lessonId: metadata.lesson_id || sourcesData?.lesson_id || null,
      activeCallout: null,
      currentTopSectionId: null,
      currentHeadingTitle: '',
      currentHeadingAnchor: '',
      headings: [],
      usedIds: new Set(),
      secNumToId: new Map(),
      sectionAnchorMap,
      sourcesData,
      lookups,
      occurrences: [],
      occurrencesById: new Map(),
      derivedLocators: [],
      citationsBySource: new Map(),
      citationsBySection: new Map(),
      totalPairs: 0,
      mappingCounts: {
        EXACT_MATCH: 0,
        DECLARED_LOCATOR: 0,
        SOURCE_ONLY: 0,
        MULTI_EVIDENCE: 0,
        AMBIGUOUS: 0,
        UNRESOLVED: 0,
      },
      verificationCounts: {
        SUPPORTED: 0,
        PARTIALLY_SUPPORTED: 0,
        CONTRADICTED: 0,
        NOT_VERIFIED: 0,
      },
      stats: {
        ls: 0,
        lecturer: 0,
        vignette: 0,
        answer: 0,
        imagePending: 0,
        needsReview: 0,
        tables: 0,
        codeBlocks: 0,
        details: 0,
      },
    };

    let html = parseBlocks(body.split('\n'), ctx, Boolean(options.isNested));

    html = html.replace(/href="#sec-ref-([^"]+)"/g, (full, secRef) => {
      const resolvedId = ctx.secNumToId.get(secRef);
      return resolvedId ? `href="#${escapeHtml(resolvedId)}"` : full;
    });

    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

    const citationIndex = {
      occurrences: ctx.occurrences,
      occurrencesById: ctx.occurrencesById,
      derivedLocators: ctx.derivedLocators,
      sourceById: lookups.sourceById,
      evidenceById: lookups.evidenceById,
      evidenceBySource: lookups.evidenceBySource,
      evidenceByLocator: lookups.evidenceByLocator,
      transcriptById: lookups.transcriptById,
      sectionById: lookups.sectionById,
      reviewById: lookups.reviewById,
      citationsBySource: ctx.citationsBySource,
      citationsBySection: ctx.citationsBySection,
      summary: {
        totalOccurrences: ctx.occurrences.length,
        totalPairs: ctx.totalPairs,
        uniqueSourcesCited: ctx.citationsBySource.size,
        uniqueSourcesInJson: lookups.sourceById.size,
        uniqueEvidenceInJson: lookups.evidenceById.size,
        derivedLocatorCount: ctx.derivedLocators.length,
        exactMatch: ctx.mappingCounts.EXACT_MATCH,
        declaredLocator: ctx.mappingCounts.DECLARED_LOCATOR,
        sourceOnly: ctx.mappingCounts.SOURCE_ONLY,
        multiEvidence: ctx.mappingCounts.MULTI_EVIDENCE,
        ambiguous: ctx.mappingCounts.AMBIGUOUS,
        unresolved: ctx.mappingCounts.UNRESOLVED,
        verificationCounts: { ...ctx.verificationCounts },
      },
    };

    return {
      html,
      metadata,
      frontmatterRaw,
      headings: ctx.headings,
      secNumToId: Object.fromEntries(ctx.secNumToId),
      stats: ctx.stats,
      citationIndex,
      parseMs: Number((t1 - t0).toFixed(2)),
    };
  }

  function computeContentHash(str) {
    const s = String(str || '').replace(/\r\n?/g, '\n').normalize('NFC');
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= s.charCodeAt(s.length - 1 - i);
      h2 = Math.imul(h2, 0x85ebca6b);
    }
    return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
  }

  async function loadSourcesJsonForLesson(lessonFile, explicitSourceMap = null) {
    if ((!lessonFile && !explicitSourceMap) || typeof fetch !== 'function') {
      return { data: null, path: null, status: 'missing', error: null };
    }
    const jsonUrl = explicitSourceMap || String(lessonFile).replace(/\.md$/i, '.sources.json');
    if (!jsonUrl || jsonUrl === lessonFile) {
      return { data: null, path: null, status: 'missing', error: null };
    }
    try {
      const res = await fetch(`${jsonUrl}?v=${Date.now()}`, { cache: 'no-store' });
      if (res.status === 404) {
        return { data: null, path: jsonUrl, status: 'missing', error: null };
      }
      if (!res.ok) {
        return { data: null, path: jsonUrl, status: 'error', error: `HTTP ${res.status}` };
      }
      const text = await res.text();
      try {
        const parsed = JSON.parse(text);
        return { data: parsed, path: jsonUrl, status: 'ok', error: null };
      } catch (parseErr) {
        return {
          data: null,
          path: jsonUrl,
          status: 'invalid',
          error: `File sources.json không hợp lệ (${parseErr.message}) — vẫn hiển thị Markdown bình thường.`,
        };
      }
    } catch (_) {
      return { data: null, path: jsonUrl, status: 'missing', error: null };
    }
  }

  function replaceBrokenImageWithPlaceholder(imgEl) {
    if (!imgEl || imgEl.dataset.imgReplaced === '1') return;
    imgEl.dataset.imgReplaced = '1';
    const alt = imgEl.getAttribute('alt') || 'Hình ảnh chưa khả dụng';
    const origSrc = imgEl.getAttribute('data-orig-src') || imgEl.getAttribute('src') || '';
    const card = document.createElement('aside');
    card.className = 'med-broken-img-card';
    card.setAttribute('data-img-state', 'BROKEN');
    card.setAttribute('data-orig-src', origSrc);
    card.innerHTML = `
      <div class="med-broken-img-head">
        <span class="med-callout-icon">${CALLOUT_CONFIG.image_pending.icon}</span>
        <span>Cần bổ sung hình</span>
        <span class="med-asset-id">BROKEN</span>
      </div>
      <div class="med-broken-img-title">${escapeHtml(alt)}</div>
      ${origSrc ? `<div class="med-broken-img-src">Đường dẫn nguồn: <code>${escapeHtml(origSrc)}</code></div>` : ''}
    `;
    imgEl.replaceWith(card);
  }

  function revealAndScrollTo(targetEl, scrollContainer) {
    if (!targetEl) return;
    let parent = targetEl.parentElement;
    while (parent) {
      if (parent.tagName === 'DETAILS' && !parent.open) {
        parent.open = true;
      }
      parent = parent.parentElement;
    }

    if (scrollContainer && typeof scrollContainer.scrollTo === 'function') {
      const stickyBar = scrollContainer.querySelector('.page-right-bar');
      const offset = (stickyBar ? stickyBar.getBoundingClientRect().height : 52) + 18;
      const cRect = scrollContainer.getBoundingClientRect();
      const tRect = targetEl.getBoundingClientRect();
      const targetTop = Math.max(0, scrollContainer.scrollTop + (tRect.top - cRect.top) - offset);
      const distance = Math.abs(targetTop - scrollContainer.scrollTop);
      const prefersReduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
      scrollContainer.scrollTo({ top: targetTop, behavior: (prefersReduced || distance > 2400) ? 'auto' : 'smooth' });
    } else {
      targetEl.scrollIntoView({ behavior: 'auto', block: 'start' });
    }

    targetEl.classList.remove('med-jump-highlight');
    void targetEl.offsetWidth;
    targetEl.classList.add('med-jump-highlight');
    setTimeout(() => targetEl.classList.remove('med-jump-highlight'), 2200);
  }

  /**
   * Enhance rendered lesson DOM:
   * - Single event-delegated click handler (internal §x.y links, QID links, citation triggers, image edit jump)
   * - Multi-step navigation history integrated with compact toolbar Return button (#btnReturnReading)
   * - Graceful broken-image replacement
   * - Sticky-toolbar-aware, ResizeObserver + <details>-toggle-aware TOC active heading tracker
   */
  function enhanceLessonDom(container, { scrollContainer = null, tocNav = null, onEditImage = null, onCitationClick = null } = {}) {
    if (!container) return;
    const scroller = scrollContainer || container.closest('.book-page-right');

    if (typeof container._medCleanup === 'function') {
      container._medCleanup();
      container._medCleanup = null;
    }

    const cleanups = [];

    // 1. Broken image graceful handling
    container.querySelectorAll('img.med-inline-img').forEach((img) => {
      if (img.complete) {
        if (img.naturalWidth === 0) replaceBrokenImageWithPlaceholder(img);
        else img.dataset.imgState = 'AVAILABLE';
      } else {
        img.addEventListener('load', () => { img.dataset.imgState = 'AVAILABLE'; }, { once: true });
        img.addEventListener('error', () => { replaceBrokenImageWithPlaceholder(img); }, { once: true });
      }
    });

    // 2. Multi-step reading position history bound to compact toolbar button (#btnReturnReading)
    const navHistory = [];
    const returnBtn = typeof document !== 'undefined' ? document.getElementById('btnReturnReading') : null;
    const syncReturnBtn = () => {
      if (!returnBtn) return;
      if (navHistory.length > 0) {
        const last = navHistory[navHistory.length - 1];
        returnBtn.hidden = false;
        returnBtn.title = last.label ? `Quay lại: ${last.label}` : 'Quay lại vị trí đọc trước đó';
      } else {
        returnBtn.hidden = true;
      }
    };
    syncReturnBtn();

    const getCurrentActiveHeadingLabel = () => {
      if (!tocNav) return '';
      const active = tocNav.querySelector('.toc-link.is-active');
      return active ? active.textContent.trim() : '';
    };

    const pushNavHistory = (customLabel = '') => {
      if (!scroller) return;
      const top = scroller.scrollTop;
      const label = customLabel || getCurrentActiveHeadingLabel() || 'Vị trí trước đó';
      const anchorId = container.dataset.activeHeadingId || '';
      let anchorOffset = 0;
      if (anchorId) {
        const aEl = document.getElementById(anchorId);
        if (aEl) {
          anchorOffset = scroller.getBoundingClientRect().top - aEl.getBoundingClientRect().top;
        }
      }
      // Avoid duplicate consecutive entries at nearly the same scroll position
      if (navHistory.length && Math.abs(navHistory[navHistory.length - 1].scrollTop - top) < 24) {
        return;
      }
      navHistory.push({ scrollTop: top, anchorId, anchorOffset, label });
      if (navHistory.length > 20) navHistory.shift();
      syncReturnBtn();
    };

    if (returnBtn) {
      const onReturnClick = () => {
        const entry = navHistory.pop();
        syncReturnBtn();
        if (entry && scroller) {
          let targetTop = entry.scrollTop;
          if (entry.anchorId && entry.scrollTop > 20) {
            const aEl = document.getElementById(entry.anchorId);
            if (aEl) {
              const cRect = scroller.getBoundingClientRect();
              const aRect = aEl.getBoundingClientRect();
              const computed = scroller.scrollTop + (aRect.top - cRect.top) + entry.anchorOffset;
              if (Number.isFinite(computed) && computed >= 0) targetTop = computed;
            }
          }
          const dist = Math.abs(targetTop - scroller.scrollTop);
          const prefersReduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
          scroller.scrollTo({ top: targetTop, behavior: (prefersReduced || dist > 2400) ? 'auto' : 'smooth' });
        }
      };
      returnBtn.addEventListener('click', onReturnClick);
      cleanups.push(() => returnBtn.removeEventListener('click', onReturnClick));
    }

    // Expose navigation helpers on container for Source Map & Quick Reference tabs
    container._medPushHistory = pushNavHistory;
    container._medJumpToElement = (targetEl, label = '') => {
      if (!targetEl) return;
      pushNavHistory(label);
      revealAndScrollTo(targetEl, scroller);
    };

    // 3. Single delegated click handler inside lesson content
    const clickHandler = (e) => {
      // Citation popover trigger (Standard superscript OR Verification button)
      const citeBtn = e.target.closest('.med-cite-sup-btn, .med-cite-verify-btn');
      if (citeBtn) {
        e.preventDefault();
        if (typeof onCitationClick === 'function') {
          onCitationClick(citeBtn.dataset.occId, citeBtn.dataset.sourceId, citeBtn);
        }
        return;
      }

      const insertBtn = e.target.closest('[data-jump-edit="image"]');
      if (insertBtn) {
        e.preventDefault();
        if (typeof onEditImage === 'function') {
          onEditImage(insertBtn.dataset.assetId || '');
        }
        return;
      }

      // Question ID link (`Q01` -> jumps to question without auto-opening answer)
      const qidLink = e.target.closest('a.med-qid-link');
      if (qidLink) {
        e.preventDefault();
        const qid = qidLink.dataset.qid;
        const target = container.querySelector(`#med-q-${qid}`);
        if (target) {
          pushNavHistory();
          revealAndScrollTo(target, scroller);
        }
        return;
      }

      // Internal section link (§x.y or #anchor)
      const link = e.target.closest('a.med-sec-link, a.med-internal-link');
      if (!link) return;
      const href = link.getAttribute('href') || '';
      if (!href.startsWith('#')) return;
      const targetId = href.slice(1);
      let target = container.querySelector(`[id="${typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(targetId) : targetId}"]`);
      if (!target && link.dataset.secRef) {
        target = container.querySelector(`[data-sec-num="${link.dataset.secRef}"]`);
      }
      if (target) {
        e.preventDefault();
        pushNavHistory();
        revealAndScrollTo(target, scroller);
      }
    };
    container.addEventListener('click', clickHandler);
    cleanups.push(() => container.removeEventListener('click', clickHandler));

    // 4. Sticky-toolbar-aware TOC active heading tracker
    let updateActiveHeading = () => {};
    if (scroller && tocNav) {
      const headings = Array.from(container.querySelectorAll('h2[id], h3[id], h4[id]')).filter(
        (h) => !h.closest('details') && !h.closest('.med-code-wrap')
      );
      let rafPending = false;
      updateActiveHeading = () => {
        if (rafPending || !headings.length) return;
        rafPending = true;
        requestAnimationFrame(() => {
          rafPending = false;
          const scRect = scroller.getBoundingClientRect();
          const stickyBar = scroller.querySelector('.page-right-bar');
          const barH = stickyBar ? stickyBar.getBoundingClientRect().height : 52;
          const threshold = scRect.top + barH + 28;

          let activeId = headings[0].id;
          for (const h of headings) {
            if (h.getBoundingClientRect().top <= threshold) {
              activeId = h.id;
            } else {
              break;
            }
          }

          tocNav.querySelectorAll('.toc-link[data-target]').forEach((btn) => {
            btn.classList.toggle('is-active', btn.dataset.target === activeId);
          });
          container.dataset.activeHeadingId = activeId;
          // Notify Source Map UI if active heading changed (for "Đang dùng trong mục này" filter)
          if (typeof window !== 'undefined' && window.MedAtlasSourceUI?.onActiveHeadingChange) {
            window.MedAtlasSourceUI.onActiveHeadingChange(activeId);
          }
        });
      };

      scroller.addEventListener('scroll', updateActiveHeading, { passive: true });
      cleanups.push(() => scroller.removeEventListener('scroll', updateActiveHeading));

      const stageEl = scroller.closest('.open-book-stage');
      if (stageEl) {
        stageEl.addEventListener('scroll', updateActiveHeading, { passive: true });
        cleanups.push(() => stageEl.removeEventListener('scroll', updateActiveHeading));
      }

      const toggleHandler = () => updateActiveHeading();
      container.addEventListener('toggle', toggleHandler, true);
      cleanups.push(() => container.removeEventListener('toggle', toggleHandler, true));

      if (typeof ResizeObserver !== 'undefined') {
        const ro = new ResizeObserver(() => updateActiveHeading());
        ro.observe(container);
        cleanups.push(() => ro.disconnect());
      }

      updateActiveHeading();
    }

    container._medRecalcToc = updateActiveHeading;
    container._medCleanup = () => {
      cleanups.forEach((fn) => {
        try { fn(); } catch (_) {}
      });
    };
  }

  return {
    extractFrontmatter,
    computeContentHash,
    parseMedicalMarkdown,
    parseInline,
    parseStructuredLocator,
    resolveCitationMapping,
    buildSourceLookups,
    sanitizeUrl,
    normalizeViSlug,
    loadSourcesJsonForLesson,
    enhanceLessonDom,
    revealAndScrollTo,
    replaceBrokenImageWithPlaceholder,
    CALLOUT_CONFIG,
  };
});
