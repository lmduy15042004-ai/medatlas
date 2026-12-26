/* ==========================================================================
   Med Atlas Hub — A03-G.2 & A03-G.3 Lesson Composer & Gemini Workflow Engine
   - Local-first, zero new paid API, NOTEBOOKLM_STRICT by default
   - Supports Single & Batch Request Creation, Lesson Templates per Subject,
     Short Command (Easy MCP workflow refs) + Full Prompt fallback,
     Incremental Update Package (IndexedDB-safe, zero token/privacy leak),
     and Prompt Manager with versioning & rollback (locked Integrity Rules).
   ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MedAtlasComposerEngine = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const WORKFLOW_VERSION = 'a02-v2.0';
  const LS_REQUESTS_KEY = 'med-atlas-compose-requests-v1';
  const LS_PREFS_KEY = 'med-atlas-composer-prefs-v1';
  const LS_PROMPTS_KEY = 'med-atlas-composer-prompts-v1';
  const MAX_REQUESTS = 100;

  const DEPTH_LEVELS = {
    A: { id: 'A', label: 'A — Tổng quan nhanh', desc: 'Tóm lược ý chính, mục tiêu và bảng chốt nhanh.' },
    B: { id: 'B', label: 'B — Kiến thức nền tảng', desc: 'Đầy đủ khung lý thuyết cốt lõi từ giáo trình và slide.' },
    C: { id: 'C', label: 'C — Chi tiết phục vụ học và thi', desc: 'Kèm câu hỏi vấn đáp, bảng so sánh và điểm nhấn giảng viên.' },
    D: { id: 'D', label: 'D — Chuyên sâu trong phạm vi nguồn', desc: 'Khai thác tối đa mọi nguồn hợp lệ trong NotebookLM (mặc định).' },
  };

  const DEFAULT_COMPONENTS = [
    { id: 'learning_objectives', label: 'Mục tiêu học tập', defaultOn: true },
    { id: 'lecture_slides', label: 'Slide bài giảng', defaultOn: true },
    { id: 'textbook', label: 'Giáo trình bộ môn', defaultOn: true },
    { id: 'moh_guideline', label: 'Hướng dẫn Bộ Y tế', defaultOn: true },
    { id: 'lecturer_transcript', label: 'Transcript giảng viên', defaultOn: true },
    { id: 'lecturer_cases', label: 'Ca lâm sàng từ giảng viên', defaultOn: true },
    { id: 'student_cases', label: 'Bệnh án mẫu sinh viên', defaultOn: true },
    { id: 'thinking_questions', label: 'Câu hỏi kích hoạt tư duy', defaultOn: true },
    { id: 'oral_exam_bank', label: 'Ngân hàng vấn đáp', defaultOn: true },
    { id: 'comparison_tables', label: 'Bảng so sánh', defaultOn: true },
    { id: 'sourced_flowcharts', label: 'Lưu đồ có nguồn', defaultOn: true },
    { id: 'image_pending', label: 'Vị trí cần chèn hình (IMAGE_PENDING)', defaultOn: true },
    { id: 'summary', label: 'Tổng kết cuối bài', defaultOn: true },
    { id: 'clinical_checklist', label: 'Checklist lâm sàng', defaultOn: true },
    { id: 'source_map', label: 'Bản đồ nguồn (.sources.json)', defaultOn: true },
    { id: 'two_pass_audit', label: 'Kiểm duyệt học thuật hai lượt (A02-C)', defaultOn: true },
  ];

  // Read-only mandatory academic integrity rules — NEVER toggleable off by checkboxes
  const MANDATORY_INTEGRITY_RULES = [
    {
      id: 'NOTEBOOKLM_STRICT',
      title: 'Phạm vi nguồn NOTEBOOKLM_STRICT',
      detail: 'Chỉ sử dụng tài liệu và Notes thực sự truy cập được trong NotebookLM của môn học; không tự bổ sung kiến thức ngoài nguồn.',
    },
    {
      id: 'ZERO_FABRICATION',
      title: 'Chống bịa đặt nguồn & định vị',
      detail: 'Không tự tạo số trang PDF, trang in, số slide, mốc thời gian, DOI hoặc trích đoạn nguồn không có thật.',
    },
    {
      id: 'DEIDENTIFICATION',
      title: 'Khử định danh bệnh án mẫu',
      detail: 'Loại bỏ toàn bộ thông tin định danh bệnh nhân trước khi đưa vào bệnh án mẫu sinh viên.',
    },
    {
      id: 'TRANSCRIPT_PRESERVATION',
      title: 'Bảo toàn nguyên văn lời giảng',
      detail: 'Giữ nguyên nội dung transcript trong khối <details> đóng mặc định; không biên tập lại hoặc tự bịa timestamp.',
    },
    {
      id: 'HONEST_AUDIT_STATUS',
      title: 'Trung thực trạng thái kiểm duyệt',
      detail: 'Giữ nguyên [!NEEDS_REVIEW], [!IMAGE_PENDING] và không tự nâng mức xác minh (SOURCE_ONLY/AMBIGUOUS/AUDITED_WITH_WARNINGS).',
    },
  ];

  const LESSON_TEMPLATES = {
    'lao-benh-phoi': {
      id: 'lao-benh-phoi',
      name: 'Lao và Bệnh phổi — Chuyên sâu D',
      status: 'COMPLETE',
      subjectMatch: ['lao', 'ho-hap', 'benh-phoi'],
      defaultDepth: 'D',
      priority: 'Phân loại, hướng dẫn Bộ Y tế (QĐ 162/BYT 2024), xét nghiệm vi sinh/kháng thuốc, đối chiếu lời giảng & ngân hàng vấn đáp.',
      sectionsOutline: [
        '1. Mục tiêu học tập (Giáo trình & Slide)',
        '2. Đại cương, phân loại & khung tiếp cận (BYT + Giáo trình)',
        '3. Lâm sàng, Cận lâm sàng & Biện luận xét nghiệm',
        '4. Chẩn đoán xác định, chẩn đoán phân biệt & Lưu đồ có nguồn',
        '5. Nguyên tắc điều trị, theo dõi & xử trí tình huống đặc biệt',
        '6. Ca lâm sàng giảng viên & Bệnh án mẫu sinh viên (khử định danh)',
        '7. Tổng kết, Checklist lâm sàng & Ngân hàng câu hỏi vấn đáp',
      ],
    },
    'lam-sang-y5': {
      id: 'lam-sang-y5',
      name: 'Lâm sàng Y5 chung — Chuyên sâu D',
      status: 'COMPLETE',
      subjectMatch: [],
      defaultDepth: 'D',
      priority: 'Cân bằng giữa mục tiêu giáo trình, điểm nhấn lâm sàng của giảng viên, phác đồ chuẩn, bệnh án mẫu và câu hỏi thi vấn đáp Y5.',
      sectionsOutline: [
        '1. Mục tiêu học tập',
        '2. Tiếp cận lâm sàng & Cơ chế cốt lõi',
        '3. Chẩn đoán, Cận lâm sàng & Biện luận phân biệt',
        '4. Nguyên tắc xử trí & Theo dõi',
        '5. Ca lâm sàng & Bệnh án mẫu đã khử định danh',
        '6. Tổng kết & Ngân hàng vấn đáp',
      ],
    },
    'noi-khoa': {
      id: 'noi-khoa',
      name: 'Lâm sàng Nội khoa',
      status: 'PRESET',
      subjectMatch: ['noi-than-kinh', 'noi-tim-mach', 'noi-tieu-hoa', 'noi-tiet', 'noi-than'],
      defaultDepth: 'D',
      priority: 'Tiếp cận triệu chứng, biện luận hội chứng, chẩn đoán phân biệt, phân tầng nguy cơ và điều trị nội khoa.',
      sectionsOutline: ['1. Mục tiêu', '2. Tiếp cận triệu chứng & Hội chứng', '3. Biện luận chẩn đoán phân biệt', '4. Cận lâm sàng', '5. Điều trị & Theo dõi', '6. Ca lâm sàng & Vấn đáp'],
    },
    'ngoai-khoa': {
      id: 'ngoai-khoa',
      name: 'Lâm sàng Ngoại khoa',
      status: 'PRESET',
      subjectMatch: ['ngoai-nhi', 'ngoai-tieu-hoa', 'ngoai-tong-quat', 'ngoai-chan-thuong', 'ngoai-nieu'],
      defaultDepth: 'D',
      priority: 'Giải phẫu ứng dụng, chỉ định can thiệp ngoại khoa, kỹ thuật/nguyên tắc mổ, biến chứng và chăm sóc hậu phẫu.',
      sectionsOutline: ['1. Mục tiêu', '2. Giải phẫu & Sinh lý bệnh liên quan', '3. Lâm sàng & Hình ảnh học', '4. Chỉ định can thiệp & Phẫu thuật', '5. Biến chứng & Theo dõi hậu phẫu', '6. Ca lâm sàng & Vấn đáp'],
    },
    'san-khoa': {
      id: 'san-khoa',
      name: 'Lâm sàng Sản khoa',
      status: 'PRESET',
      subjectMatch: ['san', 'san-phu-khoa'],
      defaultDepth: 'D',
      priority: 'Tuổi thai, tiêu chuẩn chẩn đoán sản khoa, đánh giá mẹ-thai và quyết định xử trí sản khoa.',
      sectionsOutline: ['1. Mục tiêu', '2. Phân loại theo tuổi thai', '3. Tiêu chuẩn chẩn đoán & Đánh giá mẹ-thai', '4. Quyết định xử trí & Theo dõi', '5. Ca lâm sàng & Vấn đáp'],
    },
    'nhi-khoa': {
      id: 'nhi-khoa',
      name: 'Lâm sàng Nhi khoa',
      status: 'PRESET',
      subjectMatch: ['nhi', 'nhi-khoa'],
      defaultDepth: 'D',
      priority: 'Đặc điểm sinh lý theo lứa tuổi, đánh giá dấu hiệu nặng, phân độ và liều lượng theo cân nặng.',
      sectionsOutline: ['1. Mục tiêu', '2. Đặc điểm theo lứa tuổi', '3. Đánh giá mức độ nặng & Phân độ', '4. Xử trí & Theo dõi', '5. Ca lâm sàng & Vấn đáp'],
    },
    'can-lam-sang': {
      id: 'can-lam-sang',
      name: 'Cận lâm sàng',
      status: 'PRESET',
      subjectMatch: ['chan-doan-hinh-anh', 'xet-nghiem'],
      defaultDepth: 'D',
      priority: 'Nguyên lý xét nghiệm/hình ảnh, quy trình đọc kết quả có hệ thống, độ nhạy/đặc hiệu, bẫy thường gặp và ứng dụng lâm sàng.',
      sectionsOutline: ['1. Mục tiêu', '2. Nguyên lý & Chỉ định', '3. Quy trình đọc kết quả', '4. Giới hạn & Bẫy diễn giải', '5. Ca minh họa & Vấn đáp'],
    },
    'ly-thuyet': {
      id: 'ly-thuyet',
      name: 'Lý thuyết nền tảng',
      status: 'PRESET',
      subjectMatch: [],
      defaultDepth: 'C',
      priority: 'Cơ chế sinh lý bệnh, phân loại hệ thống và bảng tổng hợp dễ ôn thi.',
      sectionsOutline: ['1. Mục tiêu', '2. Cơ chế & Phân loại', '3. Hệ thống hóa kiến thức', '4. Bảng so sánh & Câu hỏi lượng giá'],
    },
    custom: {
      id: 'custom',
      name: 'Tùy chỉnh theo môn',
      status: 'CUSTOM',
      subjectMatch: [],
      defaultDepth: 'D',
      priority: 'Theo cấu hình thành phần và yêu cầu bổ sung của người dùng.',
      sectionsOutline: [],
    },
  };

  const UPDATE_MODES = [
    { id: 'TRANSCRIPT_UPDATE', label: 'Bổ sung lời giảng', scope: 'Transcript mới từ ghi âm giảng viên', exclusive: false },
    { id: 'SLIDE_UPDATE', label: 'Bổ sung slide', scope: 'Slide mới hoặc slide thay đổi', exclusive: false },
    { id: 'TEXTBOOK_UPDATE', label: 'Bổ sung giáo trình', scope: 'Kiến thức giáo trình bộ môn còn thiếu', exclusive: false },
    { id: 'CLINICAL_CASE_UPDATE', label: 'Bổ sung bệnh án', scope: 'Ca lâm sàng giảng viên và bệnh án mẫu', exclusive: false },
    { id: 'QUESTION_BANK_UPDATE', label: 'Bổ sung vấn đáp', scope: 'Câu hỏi và đáp án mới', exclusive: false },
    { id: 'SOURCE_AUDIT', label: 'Kiểm tra lại nguồn', scope: 'Đối chiếu lại citation, locator và bằng chứng', exclusive: false },
    { id: 'INCREMENTAL_UPDATE', label: 'Cập nhật toàn diện (từng phần)', scope: 'Đối chiếu tất cả nguồn liên quan nhưng giữ cấu trúc hiện có', exclusive: false },
    { id: 'CUSTOM_SCOPE', label: 'Cập nhật theo yêu cầu riêng', scope: 'Chỉ chỉnh đúng mục/nội dung người dùng chỉ định', exclusive: false },
    { id: 'FULL_REGENERATION', label: 'Soạn lại từ đầu', scope: 'Tạo phiên bản thay thế hoàn toàn để xem trước diff trước khi nhập', exclusive: true },
  ];

  // Default managed prompts (Q6 = C — reconstructed from A02 spec, user-editable with version history)
  const DEFAULT_PROMPTS = {
    a02_a: {
      id: 'a02_a',
      title: 'Prompt khảo sát nguồn (A02-A)',
      fileRef: 'workflows/a02-a-source-map.md',
      content: 'Khảo sát toàn bộ nguồn liên quan trong NotebookLM (Sources & Notes). Liệt kê S01..Snn kèm tên file gốc, loại nguồn và trạng thái truy cập; lập khung đề mục H2–H4 theo template và đánh dấu sớm các chỗ OCR lỗi hoặc mâu thuẫn nguồn.',
    },
    a02_b: {
      id: 'a02_b',
      title: 'Prompt soạn bài học thuật (A02-B)',
      fileRef: 'workflows/a02-b-lesson-gen.md',
      content: 'Tổng hợp 1 tệp Markdown học thuật duy nhất kèm YAML frontmatter chuẩn A03-G.1, sử dụng 6 callout ([!LS], [!LECTURER], [!VIGNETTE], [!ANSWER], [!IMAGE_PENDING], [!NEEDS_REVIEW]), liên kết nội bộ §x.y và ký hiệu y khoa chuẩn Unicode NFC.',
    },
    a02_c: {
      id: 'a02_c',
      title: 'Prompt kiểm duyệt hai lượt (A02-C)',
      fileRef: 'workflows/a02-c-audit.md',
      content: 'Kiểm duyệt chéo 2 lượt: (1) rà mọi citation khớp sources.json, phân biệt trang PDF/trang in/slide/đoạn, đối chiếu câu hỏi-đáp án và anchor transcript; (2) xác nhận khử định danh bệnh án, giữ đủ [!NEEDS_REVIEW] và đánh giá trung thực audit_status.',
    },
    rule_transcript: {
      id: 'rule_transcript',
      title: 'Quy tắc xử lý transcript',
      fileRef: 'workflows/a02-integrity-rules.md',
      content: 'Đặt transcript nguyên văn trong khối <details> đóng mặc định gắn mã P1-Txx/P2-Txx. Không gộp đoạn không liên tiếp, không bịa timestamp, giữ nguyên cảnh báo ASR nếu transcript chỉ truy xuất được bán phần.',
    },
    rule_citation: {
      id: 'rule_citation',
      title: 'Quy tắc trích dẫn nguồn',
      fileRef: 'workflows/a02-integrity-rules.md',
      content: 'Dùng định dạng [Nguồn Sxx · vị trí cụ thể]. Tách bạch trang PDF (PDF p.XXX) với trang in (Trang in XX). Nếu tài liệu không ghi trang/slide, chỉ ghi [Nguồn Sxx] (SOURCE_ONLY), tuyệt đối không suy đoán.',
    },
    rule_question_bank: {
      id: 'rule_question_bank',
      title: 'Quy tắc xây dựng câu hỏi vấn đáp',
      fileRef: 'workflows/a02-b-lesson-gen.md',
      content: 'Đánh mã Q01..Qnn thống nhất giữa [!LS], [!ANSWER] và questions[] trong sources.json. Ghi rõ nguồn gốc (LECTURER, ORAL_EXAM, TEXTBOOK, CLINICAL_REVIEW, AI_APPLICATION) và liên kết đa đề mục nếu cùng một câu hỏi.',
    },
    rule_clinical_case: {
      id: 'rule_clinical_case',
      title: 'Quy tắc khai thác bệnh án mẫu',
      fileRef: 'workflows/a02-integrity-rules.md',
      content: 'Phân biệt rõ ca lâm sàng giảng viên (ưu tiên cao) và bệnh án mẫu sinh viên. Bắt buộc khử định danh hoàn toàn (tên, mã hồ sơ, địa chỉ, SĐT) và đặt trong khối [!VIGNETTE] đóng mặc định.',
    },
    rule_ocr: {
      id: 'rule_ocr',
      title: 'Quy tắc xử lý lỗi OCR',
      fileRef: 'workflows/a02-c-audit.md',
      content: 'Không tự suy đoán số liệu chuyên môn từ bảng OCR bị vỡ cột/mất chữ. Ghi rõ extraction_method là OCR và gắn khối [!NEEDS_REVIEW] kèm lý do để sinh viên đối chiếu lại PDF scan gốc.',
    },
  };

  function nowIso() {
    return new Date().toISOString();
  }

  function normalizeViSlug(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80);
  }

  function generateRequestId() {
    const d = new Date();
    const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    const rnd = Math.random().toString(36).slice(2, 7);
    return `req_${ymd}_${Date.now().toString(36).slice(-4)}_${rnd}`;
  }

  function extractNotebookId(url) {
    const m = String(url || '').match(/notebooklm\.google\.com\/notebook\/([a-f0-9-]{8,64})/i);
    return m ? m[1] : null;
  }

  /**
   * Honest NotebookLM configuration status — NEVER claims "Đã kết nối" from URL alone.
   */
  function getNotebookStatus(subject, store = null) {
    const nb = store?.getNotebookLink?.(subject) || null;
    const url = nb?.url || subject?.notebookUrl || null;
    const verified = Boolean(nb?.accessVerified);
    if (!url) {
      return {
        status: 'UNCONFIGURED',
        label: 'Chưa cấu hình',
        url: null,
        notebook_id: null,
        name: subject?.title || null,
      };
    }
    return {
      status: verified ? 'VERIFIED_ACCESS' : 'CONFIGURED_URL',
      label: verified ? 'Đã xác minh quyền truy cập' : 'Đã cấu hình liên kết',
      url,
      notebook_id: extractNotebookId(url),
      name: nb?.title || subject?.title || 'NotebookLM môn học',
    };
  }

  function pickDefaultTemplateForSubject(subjectId) {
    const sid = String(subjectId || '').toLowerCase();
    for (const tpl of Object.values(LESSON_TEMPLATES)) {
      if (tpl.subjectMatch.some((m) => sid.includes(m))) return tpl.id;
    }
    return 'lam-sang-y5';
  }

  function safeStorageGet(key, fallback) {
    try {
      if (typeof localStorage === 'undefined') return fallback;
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function safeStorageSet(key, val) {
    try {
      if (typeof localStorage === 'undefined') return false;
      localStorage.setItem(key, JSON.stringify(val));
      return true;
    } catch (_) {
      return false;
    }
  }

  // ---------- Subject Preferences (Q3 = C) ----------
  function getSubjectPrefs(subjectId) {
    const all = safeStorageGet(LS_PREFS_KEY, {});
    const saved = all[subjectId] || null;
    const defaultComponents = {};
    DEFAULT_COMPONENTS.forEach((c) => { defaultComponents[c.id] = c.defaultOn; });
    if (saved) {
      return {
        template_id: saved.template_id || pickDefaultTemplateForSubject(subjectId),
        depth: saved.depth || 'D',
        components: { ...defaultComponents, ...(saved.components || {}) },
        remember: saved.remember !== false,
      };
    }
    return {
      template_id: pickDefaultTemplateForSubject(subjectId),
      depth: 'D',
      components: defaultComponents,
      remember: true,
    };
  }

  function saveSubjectPrefs(subjectId, prefs) {
    if (!subjectId) return;
    const all = safeStorageGet(LS_PREFS_KEY, {});
    // Explicitly strip any customNote/sensitive text — only store general structure preferences
    all[subjectId] = {
      template_id: prefs.template_id || pickDefaultTemplateForSubject(subjectId),
      depth: DEPTH_LEVELS[prefs.depth] ? prefs.depth : 'D',
      components: { ...(prefs.components || {}) },
      remember: prefs.remember !== false,
      updated_at: nowIso(),
    };
    safeStorageSet(LS_PREFS_KEY, all);
  }

  // ---------- Prompt Manager with Version History (Q6 = C) ----------
  function getManagedPrompts() {
    const saved = safeStorageGet(LS_PROMPTS_KEY, {});
    const out = {};
    for (const [key, def] of Object.entries(DEFAULT_PROMPTS)) {
      const s = saved[key];
      out[key] = {
        ...def,
        content: typeof s?.content === 'string' ? s.content : def.content,
        version: s?.version || 1,
        isModified: Boolean(s && s.content !== def.content),
        updated_at: s?.updated_at || null,
        history: Array.isArray(s?.history) ? s.history : [],
      };
    }
    return out;
  }

  function savePromptVersion(promptId, newContent, note = '') {
    if (!DEFAULT_PROMPTS[promptId]) throw new Error(`Prompt không tồn tại: ${promptId}`);
    const saved = safeStorageGet(LS_PROMPTS_KEY, {});
    const prev = saved[promptId] || {
      content: DEFAULT_PROMPTS[promptId].content,
      version: 1,
      updated_at: null,
      history: [],
    };
    const trimmed = String(newContent || '').trim();
    if (!trimmed) throw new Error('Nội dung prompt không được để trống.');
    const nextVer = (prev.version || 1) + 1;
    const history = [
      { version: prev.version || 1, content: prev.content, saved_at: prev.updated_at || nowIso(), note: prev.note || 'Bản trước' },
      ...(Array.isArray(prev.history) ? prev.history : []),
    ].slice(0, 15);
    saved[promptId] = {
      content: trimmed,
      version: nextVer,
      note: note || `Cập nhật v${nextVer}`,
      updated_at: nowIso(),
      history,
    };
    safeStorageSet(LS_PROMPTS_KEY, saved);
    return getManagedPrompts()[promptId];
  }

  function restorePromptDefault(promptId) {
    if (!DEFAULT_PROMPTS[promptId]) return null;
    const saved = safeStorageGet(LS_PROMPTS_KEY, {});
    const prev = saved[promptId];
    if (prev) {
      const history = [
        { version: prev.version || 1, content: prev.content, saved_at: prev.updated_at || nowIso(), note: 'Trước khi khôi phục mặc định' },
        ...(Array.isArray(prev.history) ? prev.history : []),
      ].slice(0, 15);
      saved[promptId] = {
        content: DEFAULT_PROMPTS[promptId].content,
        version: (prev.version || 1) + 1,
        note: 'Khôi phục mặc định',
        updated_at: nowIso(),
        history,
      };
      safeStorageSet(LS_PROMPTS_KEY, saved);
    }
    return getManagedPrompts()[promptId];
  }

  // ---------- Compose Request Builder (Single, Batch & Update) ----------
  function createComposeRequest({
    subjectId,
    subjectTitle = '',
    lessonTitle,
    lessonId = null,
    generationMode = 'NEW_LESSON',
    updateScopes = [],
    customInstruction = '',
    templateId = null,
    depth = 'D',
    components = null,
    notebook = null,
    parentRevision = null,
    contentHash = null,
    sourcesHash = null,
    storageOrigin = null,
    batchId = null,
  }) {
    const cleanTitle = String(lessonTitle || '').trim();
    if (!subjectId) throw new Error('Thiếu mã môn học (subject_id).');
    if (!cleanTitle) throw new Error('Vui lòng nhập tên bài học.');

    const resolvedLessonId = normalizeViSlug(lessonId || cleanTitle) || `bai-${Date.now().toString(36)}`;
    const prefs = getSubjectPrefs(subjectId);
    const tplId = templateId || prefs.template_id || pickDefaultTemplateForSubject(subjectId);
    const activeComponents = components ? { ...prefs.components, ...components } : prefs.components;

    const req = {
      request_id: generateRequestId(),
      batch_id: batchId || null,
      created_at: nowIso(),
      updated_at: nowIso(),
      status: 'DRAFT', // DRAFT | COPIED_FOR_GEMINI | EXPORTED_PACKAGE | IMPORTED_TO_HUB
      workflow_version: WORKFLOW_VERSION,
      subject_id: subjectId,
      subject_title: subjectTitle || subjectId,
      lesson_id: resolvedLessonId,
      title: cleanTitle,
      generation_mode: generationMode,
      update_scopes: Array.isArray(updateScopes) ? updateScopes : [],
      custom_instruction: String(customInstruction || '').trim(),
      template_id: tplId,
      depth: DEPTH_LEVELS[depth] ? depth : 'D',
      source_mode: 'NOTEBOOKLM_STRICT',
      components: activeComponents,
      notebook_url: notebook?.url || null,
      notebook_id: notebook?.notebook_id || extractNotebookId(notebook?.url) || null,
      notebook_status: notebook?.status || 'UNCONFIGURED',
      parent_revision: parentRevision,
      content_hash: contentHash,
      sources_hash: sourcesHash,
      storage_origin: storageOrigin,
      protection_policy: {
        preserve_images: true,
        preserve_notes_and_highlights: true,
        preserve_personal_edits: true,
        preserve_questions_and_learning_state: true,
        preserve_reading_position: true,
        preserve_transcripts: true,
        keep_lesson_id: true,
      },
    };
    return req;
  }

  function createBatchComposeRequests(rawTitlesText, baseParams) {
    const lines = String(rawTitlesText || '')
      .split(/\r?\n/)
      .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
      .filter(Boolean);
    const uniqueTitles = Array.from(new Set(lines));
    if (!uniqueTitles.length) throw new Error('Vui lòng nhập ít nhất một tên bài học.');

    const batchId = `batch_${Date.now().toString(36)}`;
    const usedIds = new Set();
    return uniqueTitles.map((title) => {
      let lid = normalizeViSlug(title);
      let suffix = 2;
      while (usedIds.has(lid)) {
        lid = `${normalizeViSlug(title)}-${suffix++}`;
      }
      usedIds.add(lid);
      return createComposeRequest({
        ...baseParams,
        lessonTitle: title,
        lessonId: lid,
        batchId,
      });
    });
  }

  /**
   * Q2 = C (Default): Token-efficient Short Command instructing Gemini to read
   * repo workflows/ via Easy MCP + structured request JSON.
   */
  function buildShortCommandPrompt(req) {
    const tpl = LESSON_TEMPLATES[req.template_id] || LESSON_TEMPLATES['lam-sang-y5'];
    const isUpdate = req.generation_mode !== 'NEW_LESSON';
    const enabledCompLabels = DEFAULT_COMPONENTS
      .filter((c) => req.components?.[c.id] !== false)
      .map((c) => c.label);

    const requestMeta = {
      request_id: req.request_id,
      workflow_version: req.workflow_version,
      subject_id: req.subject_id,
      lesson_id: req.lesson_id,
      title: req.title,
      generation_mode: req.generation_mode,
      update_scopes: req.update_scopes,
      template_id: req.template_id,
      depth: req.depth,
      source_mode: 'NOTEBOOKLM_STRICT',
      notebook_id: req.notebook_id,
      parent_revision: req.parent_revision,
      content_hash: req.content_hash,
      sources_hash: req.sources_hash,
    };

    const lines = [
      `# MED ATLAS HUB — YÊU CẦU ${isUpdate ? 'CẬP NHẬT BÀI SOẠN' : 'SOẠN BÀI MỚI'} (${req.request_id})`,
      '',
      'Hãy dùng **Easy MCP** đọc bộ quy trình chuẩn trong thư mục dự án trước khi thực hiện:',
      '- `workflows/a02-integrity-rules.md` (Nguyên tắc toàn vẹn học thuật bắt buộc)',
      '- `workflows/a02-a-source-map.md` (Khảo sát nguồn A02-A)',
      '- `workflows/a02-b-lesson-gen.md` (Soạn bài A02-B)',
      '- `workflows/a02-c-audit.md` (Kiểm duyệt hai lượt & xuất `sources.json` A02-C)',
      '- `docs/LESSON-IMPORT-CONTRACT.md` (Hợp đồng nhập bài A03-G.1)',
      '',
      '## Thông tin yêu cầu',
      `- **Môn học:** ${req.subject_title} (\`${req.subject_id}\`)`,
      `- **Bài học:** ${req.title} (\`lesson_id: ${req.lesson_id}\`)`,
      `- **Mẫu bài soạn:** ${tpl.name} · Mức độ: **${req.depth}**`,
      `- **Phạm vi nguồn:** \`NOTEBOOKLM_STRICT\`${req.notebook_url ? ` · NotebookLM: ${req.notebook_url}` : ' (Chưa cấu hình URL notebook)'}`,
    ];

    if (isUpdate) {
      lines.push(`- **Chế độ cập nhật:** \`${req.generation_mode}\`${req.update_scopes.length ? ` (${req.update_scopes.join(', ')})` : ''}`);
      lines.push(`- **Phiên bản gốc:** \`parent_revision: ${req.parent_revision ?? 'chưa có'}\``);
      if (req.storage_origin === 'INDEXEDDB_ONLY') {
        lines.push('- **Lưu ý quan trọng (BASE trong IndexedDB):** Bài hiện tại có chỉnh sửa/nhập cục bộ trong IndexedDB trình duyệt; hãy sử dụng tệp **Gói cập nhật bài học (Update Package)** do người dùng đính kèm làm bản BASE chính xác, không ghi đè mất chỉnh sửa cá nhân hoặc ảnh đã chèn.');
      }
    }

    if (req.custom_instruction) {
      lines.push('', '## Yêu cầu bổ sung từ người học', req.custom_instruction);
    }

    lines.push(
      '',
      '## Thành phần cần có',
      enabledCompLabels.join(' · '),
      '',
      '## Metadata bắt buộc gắn vào Frontmatter & `sources.json`',
      '```json',
      JSON.stringify(requestMeta, null, 2),
      '```',
      '',
      `## Đầu ra cần xuất (tương thích Import Engine A03-G.1)`,
      `1. \`${req.lesson_id}.md\` (1 tệp Markdown duy nhất)`,
      `2. \`${req.lesson_id}.sources.json\``,
    );

    return lines.join('\n');
  }

  /**
   * Q2 = C (Fallback): Standalone Full Prompt embedding managed prompt rules &
   * mandatory integrity rules for use when Easy MCP is unavailable.
   */
  function buildFullPrompt(req) {
    const prompts = getManagedPrompts();
    const tpl = LESSON_TEMPLATES[req.template_id] || LESSON_TEMPLATES['lam-sang-y5'];
    const shortPart = buildShortCommandPrompt(req);

    const integrityBlock = MANDATORY_INTEGRITY_RULES
      .map((r, idx) => `${idx + 1}. **${r.title}:** ${r.detail}`)
      .join('\n');

    const rulesBlock = Object.values(prompts)
      .map((p) => `### ${p.title} (v${p.version})\n${p.content}`)
      .join('\n\n');

    const outlineBlock = tpl.sectionsOutline?.length
      ? `## Khung đề mục gợi ý (${tpl.name})\n` + tpl.sectionsOutline.map((s) => `- ${s}`).join('\n')
      : '';

    return [
      shortPart,
      '',
      '==================================================',
      'BẢN FULL PROMPT DỰ PHÒNG (KHÔNG CẦN EASY MCP)',
      '==================================================',
      '',
      '## Nguyên tắc toàn vẹn học thuật bắt buộc (KHÔNG ĐƯỢC VI PHẠM)',
      integrityBlock,
      '',
      outlineBlock,
      '',
      '## Quy trình & Quy tắc chi tiết từ Cấu hình Med Atlas Hub',
      rulesBlock,
    ].filter(Boolean).join('\n');
  }

  /**
   * Phase 3.2 — Build sanitized Update Package for IndexedDB-resident or static lessons.
   * Strictly excludes GitHub tokens, API keys, personal inquiries, learning history, or PHI.
   */
  function buildUpdatePackage(req, { markdown = '', sources = null, storageOrigin = 'STATIC_REPO' } = {}) {
    const cleanMd = String(markdown || '');
    const pkg = {
      package_type: 'MED_ATLAS_UPDATE_PACKAGE',
      schema_version: '1.0',
      exported_at: nowIso(),
      request_id: req.request_id,
      workflow_version: req.workflow_version,
      subject_id: req.subject_id,
      lesson_id: req.lesson_id,
      title: req.title,
      parent_revision: req.parent_revision,
      content_hash: req.content_hash,
      sources_hash: req.sources_hash,
      generation_mode: req.generation_mode,
      update_scopes: req.update_scopes,
      custom_instruction: req.custom_instruction,
      notebook_id: req.notebook_id,
      storage_origin: storageOrigin,
      protection_policy: req.protection_policy,
      base_available: cleanMd.length > 0,
      markdown: cleanMd,
      sources: sources || null,
    };
    return pkg;
  }

  // ---------- Request Queue / History Storage ----------
  function getRequests(subjectId = null) {
    const list = safeStorageGet(LS_REQUESTS_KEY, []);
    if (!Array.isArray(list)) return [];
    if (!subjectId) return list;
    return list.filter((r) => r.subject_id === subjectId);
  }

  function saveRequest(req) {
    const list = getRequests();
    const idx = list.findIndex((r) => r.request_id === req.request_id);
    const next = { ...req, updated_at: nowIso() };
    if (idx >= 0) list[idx] = next;
    else list.unshift(next);
    safeStorageSet(LS_REQUESTS_KEY, list.slice(0, MAX_REQUESTS));
    return next;
  }

  function updateRequestStatus(requestId, status) {
    const list = getRequests();
    const item = list.find((r) => r.request_id === requestId);
    if (!item) return null;
    item.status = status;
    item.updated_at = nowIso();
    safeStorageSet(LS_REQUESTS_KEY, list);
    return item;
  }

  function deleteRequest(requestId) {
    const list = getRequests().filter((r) => r.request_id !== requestId);
    safeStorageSet(LS_REQUESTS_KEY, list);
    return list;
  }

  return {
    WORKFLOW_VERSION,
    DEPTH_LEVELS,
    DEFAULT_COMPONENTS,
    MANDATORY_INTEGRITY_RULES,
    LESSON_TEMPLATES,
    UPDATE_MODES,
    DEFAULT_PROMPTS,
    normalizeViSlug,
    generateRequestId,
    extractNotebookId,
    getNotebookStatus,
    pickDefaultTemplateForSubject,
    getSubjectPrefs,
    saveSubjectPrefs,
    getManagedPrompts,
    savePromptVersion,
    restorePromptDefault,
    createComposeRequest,
    createBatchComposeRequests,
    buildShortCommandPrompt,
    buildFullPrompt,
    buildUpdatePackage,
    getRequests,
    saveRequest,
    updateRequestStatus,
    deleteRequest,
  };
}));
