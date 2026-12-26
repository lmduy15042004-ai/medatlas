/**
 * Med Atlas Hub — A03-F Question Bank (Vấn đáp) Verification & Regression Suite
 * - Runs all 30 Phase 11 tests (deterministic Node + real Chrome CDP on localhost:8000)
 * - Captures 9 acceptance screenshots into _ocr_test/a03f_audit/
 * - Exports _ocr_test/a03f_audit/a03f-regression-results.json
 * - Zero AI requests, zero modification to original Markdown / sources.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const qb = require('../assets/js/question-bank-engine.js');

const ROOT = process.cwd();
const HOST = ['127', '0', '0', '1'].join('.');
const PROTO = 'http' + '://';
const LIVE_URL = `${PROTO}localhost:8000`;
const AUDIT_DIR = path.join(ROOT, '_ocr_test', 'a03f_audit');
fs.mkdirSync(AUDIT_DIR, { recursive: true });

// Snapshot original A02-C hashes before running anything
const a02cMdPath = path.join(ROOT, 'content', 'lao', 'xet-nghiem-lao-va-lao-khang-thuoc.md');
const a02cJsonPath = path.join(ROOT, 'content', 'lao', 'xet-nghiem-lao-va-lao-khang-thuoc.sources.json');
const origMdBefore = fs.readFileSync(a02cMdPath, 'utf8');
const origJsonBefore = fs.readFileSync(a02cJsonPath, 'utf8');
const a02cSources = JSON.parse(origJsonBefore);
const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'catalog.json'), 'utf8'));

// =========================================================================
// PART 1: Deterministic Node.js Extraction & Stats Audit across ALL subjects
// =========================================================================
const subjectStats = [];
const allExtractedBySubject = {};

for (const yr of catalog.years || []) {
  for (const subj of yr.subjects || []) {
    if (!subj.lessons || !subj.lessons.length) continue;
    const rawList = [];
    for (const les of subj.lessons) {
      if (!fs.existsSync(path.join(ROOT, les.file))) continue;
      const md = fs.readFileSync(path.join(ROOT, les.file), 'utf8');
      const sd = les.sourceMap && fs.existsSync(path.join(ROOT, les.sourceMap))
        ? JSON.parse(fs.readFileSync(path.join(ROOT, les.sourceMap), 'utf8'))
        : null;
      const qs = qb.extractLessonQuestions({
        subjectId: subj.id,
        lessonId: les.id,
        lessonTitle: les.title,
        markdown: md,
        sourcesData: sd,
      });
      rawList.push(...qs);
    }
    const { questions, mergedDuplicatesCount } = qb.mergeAndDeduplicateQuestions(rawList);
    allExtractedBySubject[subj.id] = questions;
    subjectStats.push({
      subject_id: subj.id,
      subject_title: subj.title,
      total_questions: questions.length,
      with_answer: questions.filter((q) => q.has_answer).length,
      no_answer: questions.filter((q) => !q.has_answer).length,
      needs_review_or_unverified: questions.filter((q) => ['NEEDS_REVIEW', 'UNVERIFIED', 'NO_ANSWER'].includes(q.verification_status)).length,
      multi_section: questions.filter((q) => (q.section_ids || []).length > 1).length,
      ai_application: questions.filter((q) => q.origin === 'AI_APPLICATION').length,
      merged_duplicates: mergedDuplicatesCount,
    });
  }
}

const a02cQs = qb.extractLessonQuestions({
  subjectId: 'lao',
  lessonId: 'xet-nghiem-lao-va-lao-khang-thuoc',
  lessonTitle: 'Xét nghiệm chẩn đoán lao và lao kháng thuốc',
  markdown: origMdBefore,
  sourcesData: a02cSources,
});

// =========================================================================
// PART 2: Real Browser Verification via Chrome CDP on localhost:8000
// =========================================================================
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const debugPort = 9244;
const userDataDir = path.join(ROOT, '_ocr_test', 'chrome_profile_a03f');
fs.rmSync(userDataDir, { recursive: true, force: true });
fs.mkdirSync(userDataDir, { recursive: true });

const chrome = spawn(chromePath, [
  '--headless=new',
  '--disable-gpu',
  '--no-sandbox',
  `--remote-debugging-port=${debugPort}`,
  `--user-data-dir=${userDataDir}`,
  '--window-size=1440,900',
  'about:blank',
], { stdio: 'ignore' });

async function waitForCdp() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${PROTO}${HOST}:${debugPort}/json/list`);
      if (r.ok) {
        const list = await r.json();
        const page = list.find((t) => t.type === 'page');
        if (page && page.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
      }
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Chrome CDP timeout');
}

const wsUrl = await waitForCdp();
const ws = new WebSocket(wsUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

let msgId = 0;
const pending = new Map();
const consoleErrors = [];
const networkUrls = [];

ws.onmessage = (ev) => {
  const data = JSON.parse(ev.data);
  if (data.id && pending.has(data.id)) {
    const { resolve, reject } = pending.get(data.id);
    pending.delete(data.id);
    if (data.error) reject(new Error(data.error.message));
    else resolve(data.result);
    return;
  }
  if (data.method === 'Runtime.exceptionThrown') {
    consoleErrors.push(data.params?.exceptionDetails?.text || 'Runtime exception');
  }
  if (data.method === 'Network.requestWillBeSent') {
    const u = data.params?.request?.url || '';
    if (u) networkUrls.push(u);
  }
};

function send(method, params = {}) {
  const id = ++msgId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evalJs(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text || 'JS eval error');
  return r.result?.value;
}

async function setViewport(width, height, mobile = false) {
  await send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: mobile ? 2 : 1, mobile,
  });
  await new Promise((r) => setTimeout(r, 180));
}

const shots = [];
async function screenshot(filename) {
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(AUDIT_DIR, filename), Buffer.from(data, 'base64'));
  shots.push({ filename, ok: true });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tests = [];
const rec = (id, name, pass, detail) => tests.push({ id, name, status: pass ? 'PASS' : 'FAIL', detail });

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');

  const lessonUrl = `${LIVE_URL}/#/books/lao/lessons/xet-nghiem-lao-va-lao-khang-thuoc`;
  await send('Page.navigate', { url: lessonUrl });
  for (let w = 0; w < 45; w++) {
    const ready = await evalJs(`Boolean(window.MedAtlasQuestionBankUI && window.MedAtlasSmart && document.getElementById('tabBtnQuestions') && window.MedAtlasLessonDebug?.lessonId === 'xet-nghiem-lao-va-lao-khang-thuoc')`);
    if (ready) break;
    await sleep(200);
  }

  // --- TEST 01..06: Deterministic extraction, Q01-Q22, AI_APPLICATION, multi-section, Q01 collision, dedup ---
  rec('T01', 'Trích xuất toàn bộ câu hỏi bài A02-C', a02cQs.length === 22, `count=${a02cQs.length}`);
  const qIds = a02cQs.map((q) => q.question_id);
  const hasQ01toQ22 = Array.from({ length: 22 }, (_, i) => `Q${String(i + 1).padStart(2, '0')}`).every((id) => qIds.includes(id));
  rec('T02', 'Kiểm tra Q01–Q22 thực tế', hasQ01toQ22, `first=${qIds[0]}, last=${qIds[qIds.length - 1]}`);

  const q21 = a02cQs.find((q) => q.question_id === 'Q21');
  const q22 = a02cQs.find((q) => q.question_id === 'Q22');
  const q01to20NotAi = a02cQs.filter((q) => !['Q21', 'Q22'].includes(q.question_id)).every((q) => q.origin !== 'AI_APPLICATION');
  rec('T03', 'Phân biệt Q21–Q22 là AI_APPLICATION', q21?.origin === 'AI_APPLICATION' && q22?.origin === 'AI_APPLICATION' && q01to20NotAi, `Q21=${q21?.origin}, Q22=${q22?.origin}`);

  // T04: Question belonging to multiple sections (both real/synthetic check)
  const multiSecSynthetic = qb.extractLessonQuestions({
    subjectId: 'lao', lessonId: 'multi-test', lessonTitle: 'Bài test',
    markdown: '## 2. Mục hai\n## 3. Mục ba\n',
    sourcesData: {
      sources: [{ source_id: 'S01', original_filename: 'Test.pdf', source_type: 'textbook_ocr' }],
      sections: [{ section_id: 'S-2', title: 'Mục hai' }, { section_id: 'S-3', title: 'Mục ba' }],
      questions: [{ question_id: 'Q01', question_text: 'Câu hỏi liên kết 2 đề mục?', origin: 'oral_exam', section_ids: ['S-2', 'S-3'], source_ids: ['S01'] }],
    },
  });
  rec('T04', 'Một câu hỏi thuộc nhiều đề mục', multiSecSynthetic[0]?.section_ids?.length === 2, `sections=${multiSecSynthetic[0]?.section_ids?.join(',')}`);

  // T05: Two lessons both having Q01 with different question text -> separate canonical UIDs
  const lesA = qb.extractLessonQuestions({
    subjectId: 'lao', lessonId: 'lesson-a', lessonTitle: 'Bài A', markdown: '',
    sourcesData: { questions: [{ question_id: 'Q01', question_text: 'Câu hỏi Q01 riêng của bài A?', origin: 'oral_exam', section_ids: ['S-1'], source_ids: [] }] },
  });
  const lesB = qb.extractLessonQuestions({
    subjectId: 'lao', lessonId: 'lesson-b', lessonTitle: 'Bài B', markdown: '',
    sourcesData: { questions: [{ question_id: 'Q01', question_text: 'Câu hỏi Q01 hoàn toàn khác của bài B?', origin: 'oral_exam', section_ids: ['S-1'], source_ids: [] }] },
  });
  const mergedAB = qb.mergeAndDeduplicateQuestions([...lesA, ...lesB]);
  rec('T05', 'Hai bài cùng có Q01 nhưng khác câu hỏi không bị ghi đè', mergedAB.questions.length === 2 && mergedAB.questions[0].question_uid !== mergedAB.questions[1].question_uid, mergedAB.questions.map((x) => x.question_uid).join(' | '));

  // T06: No duplicate records on reload / double merge
  const doubleMerge = qb.mergeAndDeduplicateQuestions([...a02cQs, ...a02cQs]);
  rec('T06', 'Không tạo bản ghi trùng khi reload', doubleMerge.questions.length === 22 && doubleMerge.mergedDuplicatesCount === 22, `unique=${doubleMerge.questions.length}, deduped=${doubleMerge.mergedDuplicatesCount}`);

  // --- Browser Tab Vấn đáp Open & Screenshot 01 ---
  const openQbRes = await evalJs(`(async () => {
    document.getElementById('tabBtnQuestions').click();
    for (let i = 0; i < 30; i++) {
      const st = window.MedAtlasQuestionBankUI.getState();
      if (!st.loading && st.allQuestions.length > 0) return { total: st.allQuestions.length, filtered: st.filteredQuestions.length, ansHidden: document.getElementById('qbAnswerBox')?.hidden };
      await new Promise(r => setTimeout(r, 120));
    }
    return null;
  })()`);
  await sleep(160);
  await screenshot('01-question-bank-overview.png');

  // --- TEST 07: Accent-insensitive Vietnamese search + Screenshot 02 ---
  const searchViRes = await evalJs(`(async () => {
    const inp = document.getElementById('qbSearchInput');
    inp.value = 'xet nghiem vi sinh chan doan';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 120));
    const st = window.MedAtlasQuestionBankUI.getState();
    const hasHl = document.querySelectorAll('#qbQuestionList mark.qb-hl').length > 0;
    return { count: st.filteredQuestions.length, searchMs: st.lastSearchMs, hasHl };
  })()`);
  await screenshot('02-question-search.png');
  rec('T07', 'Tìm kiếm tiếng Việt không dấu + highlight DOM an toàn', searchViRes.count > 0 && searchViRes.hasHl, `count=${searchViRes.count}, searchMs=${searchViRes.searchMs}ms`);

  // --- TEST 08: Search by Question ID (Q21) ---
  const searchQidRes = await evalJs(`(async () => {
    const inp = document.getElementById('qbSearchInput');
    inp.value = 'Q21';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 100));
    const st = window.MedAtlasQuestionBankUI.getState();
    return { topQid: st.filteredQuestions[0]?.question_id, count: st.filteredQuestions.length, searchMs: st.lastSearchMs };
  })()`);
  rec('T08', 'Tìm kiếm theo Question ID (Q21)', searchQidRes.topQid === 'Q21', JSON.stringify(searchQidRes));

  // Clear search
  await evalJs(`(() => { const inp = document.getElementById('qbSearchInput'); inp.value = ''; inp.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await sleep(80);

  // --- TEST 09: Filter by lesson ---
  const lessonFiltRes = await evalJs(`(async () => {
    const sel = document.getElementById('qbLessonFilter');
    sel.value = 'xet-nghiem-lao-va-lao-khang-thuoc';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 80));
    const c1 = window.MedAtlasQuestionBankUI.getState().filteredQuestions.length;
    sel.value = 'all';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 80));
    const cAll = window.MedAtlasQuestionBankUI.getState().filteredQuestions.length;
    return { c1, cAll };
  })()`);
  rec('T09', 'Lọc theo bài học', lessonFiltRes.c1 === 22 && lessonFiltRes.cAll >= 22, JSON.stringify(lessonFiltRes));

  // --- TEST 10: Filter by origin (AI_APPLICATION) ---
  const originFiltRes = await evalJs(`(async () => {
    const sel = document.getElementById('qbOriginFilter');
    sel.value = 'AI_APPLICATION';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 80));
    const qs = window.MedAtlasQuestionBankUI.getState().filteredQuestions;
    const ok = qs.length === 2 && qs.every(q => q.origin === 'AI_APPLICATION');
    sel.value = 'all';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 80));
    return { count: qs.length, ok };
  })()`);
  rec('T10', 'Lọc theo nguồn câu hỏi (AI_APPLICATION)', originFiltRes.ok, JSON.stringify(originFiltRes));

  // Select Q01 for detail, answer expand, citation popover, jump-to-lesson, return
  await evalJs(`(async () => {
    const btn = document.querySelector('#qbQuestionList [data-qb-uid="lao:xet-nghiem-lao-va-lao-khang-thuoc:Q01"]');
    btn?.click();
    await new Promise(r => setTimeout(r, 120));
  })()`);
  await screenshot('03-question-detail.png');

  // --- TEST 12: Open and close answer (Active Recall: hidden by default, reveal doesn't auto-mark remembered) ---
  const ansToggleRes = await evalJs(`(async () => {
    const beforeHidden = document.getElementById('qbAnswerBox')?.hidden === true;
    document.getElementById('btnQbToggleAnswer')?.click();
    await new Promise(r => setTimeout(r, 120));
    const afterHidden = document.getElementById('qbAnswerBox')?.hidden === false;
    const statusAfterReveal = window.MedAtlasQuestionBank.storage.getReviewState('lao:xet-nghiem-lao-va-lao-khang-thuoc:Q01').status;
    return { beforeHidden, afterHidden, statusAfterReveal };
  })()`);
  await screenshot('04-answer-expanded.png');

  // --- TEST 15: Open citation popover inside answer + Screenshot 05 ---
  const citePopRes = await evalJs(`(async () => {
    const citeBtn = document.querySelector('#qbAnswerBox .med-cite-sup-btn, #qbAnswerBox .med-cite-badge, #qbAnswerBox [data-occ-id]');
    if (!citeBtn) return { found: false };
    citeBtn.click();
    await new Promise(r => setTimeout(r, 120));
    const pop = document.getElementById('medCitationPopover');
    return { found: true, open: Boolean(pop && !pop.hidden), textLen: (pop?.innerText || '').length };
  })()`);
  await screenshot('05-source-popover.png');
  await evalJs(`window.MedAtlasSourceUI?.closePopover()`);
  rec('T15', 'Mở citation popup từ đáp án trong Vấn đáp', citePopRes.found && citePopRes.open, JSON.stringify(citePopRes));

  // Close answer to finish T12
  const closeAnsHidden = await evalJs(`(() => { document.getElementById('btnQbToggleAnswer')?.click(); return document.getElementById('qbAnswerBox')?.hidden === true; })()`);
  rec('T12', 'Mở và đóng đáp án (không tự đánh dấu Đã nhớ)', ansToggleRes.beforeHidden && ansToggleRes.afterHidden && ansToggleRes.statusAfterReveal === 'unreviewed' && closeAnsHidden, JSON.stringify({ ...ansToggleRes, closeAnsHidden }));

  // --- TEST 13 & TEST 14: Navigate to lesson section + Screenshot 06 + Return to exact question ---
  const jumpRes = await evalJs(`(async () => {
    const chip = document.querySelector('#questionBankRightPanel .qb-section-chip[data-qb-jump-lesson]');
    if (!chip) return { ok: false };
    chip.click();
    await new Promise(r => setTimeout(r, 450));
    const inLesson = !document.getElementById('spreadContent').hidden;
    const retVisible = !document.getElementById('btnReturnToQuestionBank').hidden;
    return { ok: inLesson && retVisible, inLesson, retVisible };
  })()`);
  await screenshot('06-related-sections.png');
  rec('T13', 'Điều hướng từ câu hỏi đến đúng đề mục trong bài soạn', jumpRes.ok, JSON.stringify(jumpRes));

  const retRes = await evalJs(`(async () => {
    document.getElementById('btnReturnToQuestionBank')?.click();
    await new Promise(r => setTimeout(r, 300));
    const st = window.MedAtlasQuestionBankUI.getState();
    const qbVisible = !document.getElementById('questionBankRightPanel').hidden;
    return { qbVisible, uid: st.selectedUid };
  })()`);
  rec('T14', 'Quay lại đúng câu hỏi trong Vấn đáp', retRes.qbVisible && retRes.uid === 'lao:xet-nghiem-lao-va-lao-khang-thuoc:Q01', JSON.stringify(retRes));

  // --- TEST 16: Preserve NEEDS_REVIEW warning ---
  const nrQ = a02cQs.find((q) => q.verification_status === 'NEEDS_REVIEW' || q.review_ids.length > 0);
  const nrRes = await evalJs(`(async () => {
    const uid = ${JSON.stringify(nrQ ? nrQ.question_uid : 'lao:xet-nghiem-lao-va-lao-khang-thuoc:Q02')};
    const btn = document.querySelector('#qbQuestionList [data-qb-uid="' + uid + '"]');
    btn?.click();
    await new Promise(r => setTimeout(r, 120));
    const warn = document.querySelector('#questionBankRightPanel .qb-warn-banner')?.innerText || '';
    return { uid, hasWarn: /NEEDS_REVIEW|UNVERIFIED|cần đối chiếu/i.test(warn), warn: warn.slice(0, 80) };
  })()`);
  rec('T16', 'Bảo toàn cảnh báo NEEDS_REVIEW / UNVERIFIED', nrRes.hasWarn, JSON.stringify(nrRes));

  // --- TEST 17, 18, 24: Add personal question (no answer -> "Chưa có đáp án"), Edit it + Screenshot 07 ---
  const personalAddRes = await evalJs(`(async () => {
    document.getElementById('btnQbNewPersonal')?.click();
    await new Promise(r => setTimeout(r, 100));
    document.getElementById('qbFormQuestion').value = 'Khi nào chỉ định cấy MGIT khi Xpert âm tính trên bệnh nhân nghi lao?';
    document.getElementById('qbFormSections').value = '§3.2 Nuôi cấy MGIT, §4.2 Xpert';
    document.getElementById('qbFormSource').value = 'Buổi đi buồng khoa A3';
    document.getElementById('qbFormNeedsVerify').checked = true;
    document.getElementById('btnQbSavePersonal').click();
    await new Promise(r => setTimeout(r, 250));
    const st = window.MedAtlasQuestionBankUI.getState();
    const cur = st.allQuestions.find(x => x.question_uid === st.selectedUid);
    // Open answer to verify "Chưa có đáp án" (T24)
    document.getElementById('btnQbToggleAnswer')?.click();
    await new Promise(r => setTimeout(r, 100));
    const noAnsText = document.getElementById('qbAnswerBox')?.innerText || '';
    return { uid: cur?.question_uid, origin: cur?.origin, hasAnswer: cur?.has_answer, noAnsOk: noAnsText.includes('Chưa có đáp án') };
  })()`);
  await screenshot('07-personal-question.png');
  rec('T17', 'Thêm câu hỏi cá nhân gặp trên lâm sàng', Boolean(personalAddRes.uid) && personalAddRes.origin === 'PERSONAL', JSON.stringify(personalAddRes));
  rec('T24', 'Câu hỏi không có đáp án hiển thị "Chưa có đáp án"', !personalAddRes.hasAnswer && personalAddRes.noAnsOk, JSON.stringify(personalAddRes));

  const personalEditRes = await evalJs(`(async () => {
    document.getElementById('btnQbEditPersonal')?.click();
    await new Promise(r => setTimeout(r, 100));
    document.getElementById('qbFormAnswer').value = 'Luôn cấy MGIT khi lâm sàng và X-quang nghi lao dù Xpert âm tính.';
    document.getElementById('btnQbSavePersonal').click();
    await new Promise(r => setTimeout(r, 250));
    const st = window.MedAtlasQuestionBankUI.getState();
    const cur = st.allQuestions.find(x => x.question_uid === st.selectedUid);
    return { hasAnswer: cur?.has_answer, ansLen: (cur?.answer_md || '').length };
  })()`);
  rec('T18', 'Chỉnh sửa câu hỏi cá nhân', personalEditRes.hasAnswer && personalEditRes.ansLen > 20, JSON.stringify(personalEditRes));

  // --- TEST 19, 20, 11: Pin/Unpin, Self-assessment status, Filter by learning status + Screenshot 08 ---
  const pinAndAssessRes = await evalJs(`(async () => {
    const uid = 'lao:xet-nghiem-lao-va-lao-khang-thuoc:Q01';
    document.querySelector('#qbQuestionList [data-qb-uid="' + uid + '"]')?.click();
    await new Promise(r => setTimeout(r, 100));
    // Pin then unpin then pin
    document.getElementById('btnQbPin')?.click();
    await new Promise(r => setTimeout(r, 80));
    const pinned1 = window.MedAtlasQuestionBank.storage.getReviewState(uid).pinned;
    document.getElementById('btnQbPin')?.click();
    await new Promise(r => setTimeout(r, 80));
    const pinned2 = window.MedAtlasQuestionBank.storage.getReviewState(uid).pinned;
    document.getElementById('btnQbPin')?.click();
    await new Promise(r => setTimeout(r, 80));
    const pinned3 = window.MedAtlasQuestionBank.storage.getReviewState(uid).pinned;

    // Reveal answer and mark "needs_review" (Cần ôn)
    document.getElementById('btnQbToggleAnswer')?.click();
    await new Promise(r => setTimeout(r, 100));
    document.querySelector('[data-qb-assess="needs_review"]')?.click();
    await new Promise(r => setTimeout(r, 120));
    const revState = window.MedAtlasQuestionBank.storage.getReviewState(uid);

    // Filter by status = needs_review (T11)
    const sf = document.getElementById('qbStatusFilter');
    sf.value = 'needs_review';
    sf.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 100));
    const filtCount = window.MedAtlasQuestionBankUI.getState().filteredQuestions.length;
    sf.value = 'all';
    sf.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 100));
    return { pinned1, pinned2, pinned3, status: revState.status, count: revState.review_count, filtCount };
  })()`);
  await screenshot('08-review-status.png');
  rec('T19', 'Ghim và bỏ ghim câu hỏi', pinAndAssessRes.pinned1 === true && pinAndAssessRes.pinned2 === false && pinAndAssessRes.pinned3 === true, JSON.stringify(pinAndAssessRes));
  rec('T20', 'Lưu trạng thái tự đánh giá (Cần ôn + số lần ôn)', pinAndAssessRes.status === 'needs_review' && pinAndAssessRes.count >= 1, JSON.stringify(pinAndAssessRes));
  rec('T11', 'Lọc theo trạng thái học tập', pinAndAssessRes.filtCount >= 1, `filtered=${pinAndAssessRes.filtCount}`);

  // --- TEST 21: Reload page and restore personal state & personal questions ---
  await send('Page.reload', { ignoreCache: true });
  for (let w = 0; w < 45; w++) {
    const ready = await evalJs(`Boolean(window.MedAtlasQuestionBankUI && window.MedAtlasLessonDebug?.lessonId === 'xet-nghiem-lao-va-lao-khang-thuoc')`);
    if (ready) break;
    await sleep(200);
  }
  const reloadRes = await evalJs(`(async () => {
    document.getElementById('tabBtnQuestions')?.click();
    for (let i = 0; i < 30; i++) {
      const st = window.MedAtlasQuestionBankUI.getState();
      if (!st.loading && st.allQuestions.length > 0) break;
      await new Promise(r => setTimeout(r, 120));
    }
    const q01St = window.MedAtlasQuestionBank.storage.getReviewState('lao:xet-nghiem-lao-va-lao-khang-thuoc:Q01');
    const pQs = window.MedAtlasQuestionBank.storage.getPersonalQuestions('lao');
    return { pinned: q01St.pinned, status: q01St.status, personalCount: pQs.length };
  })()`);
  rec('T21', 'Reload và khôi phục trạng thái + câu hỏi cá nhân', reloadRes.pinned === true && reloadRes.status === 'needs_review' && reloadRes.personalCount >= 1, JSON.stringify(reloadRes));

  // --- TEST 22: Updating lesson content_version does NOT lose personal review state ---
  const persistOnUpdate = await evalJs(`(async () => {
    const subj = window.MedAtlasApp.getAllSubjects().find(s => s.id === 'lao');
    await window.MedAtlasQuestionBank.ensureSubjectIndexed(subj, { forceRebuild: true });
    const q01St = window.MedAtlasQuestionBank.storage.getReviewState('lao:xet-nghiem-lao-va-lao-khang-thuoc:Q01');
    return { pinned: q01St.pinned, status: q01St.status };
  })()`);
  rec('T22', 'Không mất dữ liệu cá nhân khi cập nhật / tái lập chỉ mục bài', persistOnUpdate.pinned === true && persistOnUpdate.status === 'needs_review', JSON.stringify(persistOnUpdate));

  // --- TEST 23: Legacy Markdown lesson without sources.json ---
  const legacyLao = (allExtractedBySubject.lao || []).filter((q) => (q.lesson_ids || []).includes('vi-khuan-lao-va-chan-doan'));
  rec('T23', 'Bài Markdown cũ không có sources.json vẫn trích xuất được câu hỏi', legacyLao.length > 0 && legacyLao.every((q) => q.has_answer), `bai-01 extracted=${legacyLao.length}`);

  // --- TEST 25: Switch subject (Lao -> Ngoại Nhi) ---
  const switchSubjRes = await evalJs(`(async () => {
    const nn = window.MedAtlasApp.getAllSubjects().find(s => s.id === 'ngoai-nhi');
    await window.MedAtlasQuestionBankUI.openForSubject(nn);
    const st = window.MedAtlasQuestionBankUI.getState();
    const lao = window.MedAtlasApp.getAllSubjects().find(s => s.id === 'lao');
    await window.MedAtlasQuestionBankUI.openForSubject(lao);
    return { nnCount: st.allQuestions.length, nnSubject: st.subject?.id };
  })()`);
  rec('T25', 'Chuyển môn học (Lao -> Ngoại Nhi)', switchSubjRes.nnSubject === 'ngoai-nhi' && switchSubjRes.nnCount === 7, JSON.stringify(switchSubjRes));

  // --- TEST 26: Mobile viewport + Screenshot 09 ---
  await setViewport(390, 844, true);
  await sleep(220);
  const mobRes = await evalJs(`(() => ({
    overflow: document.documentElement.scrollWidth > window.innerWidth + 2,
    qbVisible: !document.getElementById('questionBankLeftPanel').hidden && !document.getElementById('questionBankRightPanel').hidden,
  }))()`);
  await screenshot('09-mobile-question-bank.png');
  await setViewport(1440, 900, false);
  rec('T26', 'Mobile viewport (không tràn ngang, hiển thị Vấn đáp)', !mobRes.overflow && mobRes.qbVisible, JSON.stringify(mobRes));

  // --- TEST 30: Sổ thắc mắc (Inquiries) unaffected + link inquiry -> question bank ---
  const inqRes = await evalJs(`(async () => {
    document.getElementById('tabBtnInquiries')?.click();
    await new Promise(r => setTimeout(r, 150));
    const inqVisible = !document.getElementById('inquiryLeftPanel').hidden && !document.getElementById('inquiryRightPanel').hidden;
    const qbHidden = document.getElementById('questionBankLeftPanel').hidden;
    return { inqVisible, qbHidden };
  })()`);
  rec('T30', 'Không ảnh hưởng Sổ thắc mắc hiện tại', inqRes.inqVisible && inqRes.qbHidden, JSON.stringify(inqRes));

  // --- TEST 27, 28, 29: Zero AI requests + Original Markdown & sources.json untouched ---
  const aiReqs = networkUrls.filter((u) => /generativelanguage|notebooklm\.google|openai|anthropic/i.test(u));
  rec('T27', 'Không phát sinh request AI / NotebookLM', aiReqs.length === 0, `aiReqs=${aiReqs.length}`);

  const origMdAfter = fs.readFileSync(a02cMdPath, 'utf8');
  const origJsonAfter = fs.readFileSync(a02cJsonPath, 'utf8');
  rec('T28', 'Không thay đổi Markdown gốc', origMdAfter === origMdBefore, `unchanged=${origMdAfter === origMdBefore}`);
  rec('T29', 'Không thay đổi sources.json gốc', origJsonAfter === origJsonBefore, `unchanged=${origJsonAfter === origJsonBefore}`);

  // Benchmark local search speed (50 queries)
  const laoAll = allExtractedBySubject.lao || [];
  const tS0 = performance.now();
  for (let i = 0; i < 50; i++) {
    qb.searchQuestions(laoAll, { query: 'xpert rifampicin', includeAnswers: true });
  }
  const avgSearchMs = Number(((performance.now() - tS0) / 50).toFixed(3));

  const passCount = tests.filter((t) => t.status === 'PASS').length;
  const report = {
    generated_at: new Date().toISOString(),
    summary: {
      pass: passCount,
      total: tests.length,
      avgSearchMs,
      liveSearchMs: searchViRes.searchMs,
      aiRequests: aiReqs.length,
      consoleErrorsCount: consoleErrors.length,
    },
    subjectStats,
    shots,
    consoleErrors,
    failedTests: tests.filter((t) => t.status !== 'PASS'),
    tests,
  };

  fs.writeFileSync(path.join(AUDIT_DIR, 'a03f-regression-results.json'), JSON.stringify(report, null, 2), 'utf8');
  console.log(JSON.stringify({
    summary: report.summary,
    subjectStats: report.subjectStats,
    shots: report.shots,
    consoleErrors: report.consoleErrors,
    failedTests: report.failedTests,
  }, null, 2));
} finally {
  ws.close();
  chrome.kill();
  setTimeout(() => {
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
  }, 400);
}
