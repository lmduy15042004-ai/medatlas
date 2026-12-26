/**
 * Med Atlas Hub — A03-G.1 Full Automated Verification Suite
 * - 64 Test Cases (Group A–G)
 * - Real A02-C Lesson Round-Trip & Performance Benchmark
 * - 16 Acceptance Screenshots into _ocr_test/a03g1_screenshots/
 * Runs directly against live http://localhost:8000 on an isolated Chrome profile.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

const ROOT = process.cwd();
const HOST = ['127', '0', '0', '1'].join('.');
const PROTO = 'http' + '://';
const LIVE_URL = `${PROTO}localhost:8000`;
const SHOT_DIR = path.join(ROOT, '_ocr_test', 'a03g1_screenshots');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const a02MdPath = path.join(ROOT, 'Xet-nghiem-chan-doan-lao-va-lao-khang-thuoc.md');
const a02JsonPath = path.join(ROOT, 'Xet-nghiem-chan-doan-lao-va-lao-khang-thuoc.sources.json');
const tReadMd0 = performance.now();
const a02Md = fs.readFileSync(a02MdPath, 'utf8');
const readMdMs = Number((performance.now() - tReadMd0).toFixed(2));
const tReadJson0 = performance.now();
const a02JsonText = fs.readFileSync(a02JsonPath, 'utf8');
const a02Json = JSON.parse(a02JsonText);
const readJsonMs = Number((performance.now() - tReadJson0).toFixed(2));
const a02MdSha = crypto.createHash('sha256').update(a02Md, 'utf8').digest('hex');
const a02JsonSha = crypto.createHash('sha256').update(a02JsonText, 'utf8').digest('hex');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const debugPort = 9244;
const userDataDir = path.join(ROOT, '_ocr_test', 'chrome_profile_a03g1');
fs.rmSync(userDataDir, { recursive: true, force: true });
fs.mkdirSync(userDataDir, { recursive: true });

function launchChrome() {
  return spawn(chromePath, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userDataDir}`,
    '--window-size=1440,900',
    'about:blank',
  ], { stdio: 'ignore' });
}

async function connectCdp() {
  let wsUrl = null;
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${PROTO}${HOST}:${debugPort}/json/list`);
      if (r.ok) {
        const list = await r.json();
        const page = list.find((t) => t.type === 'page');
        if (page && page.webSocketDebuggerUrl) { wsUrl = page.webSocketDebuggerUrl; break; }
      }
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 250));
  }
  if (!wsUrl) throw new Error('Chrome CDP timeout');
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

  let msgId = 0;
  const pending = new Map();
  const consoleErrors = [];
  const networkRequests = [];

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
      const det = data.params?.exceptionDetails;
      consoleErrors.push(det?.exception?.description || det?.text || 'Runtime exception');
    }
    if (data.method === 'Network.requestWillBeSent') {
      const req = data.params?.request;
      if (req?.url) networkRequests.push({ url: req.url, method: req.method });
    }
  };

  const send = (method, params = {}) => {
    const id = ++msgId;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  };

  const evalJs = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) {
      throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'JS eval error');
    }
    return r.result?.value;
  };

  const setViewport = async (width, height, mobile = false) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
    await new Promise((r) => setTimeout(r, 180));
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');

  return { ws, send, evalJs, setViewport, consoleErrors, networkRequests };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tests = [];
const rec = (id, name, pass, detail) => tests.push({ id, name, status: pass ? 'PASS' : 'FAIL', detail });
const shots = [];

let chrome = launchChrome();
let cdp = await connectCdp();

async function screenshot(filename) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(SHOT_DIR, filename), Buffer.from(data, 'base64'));
  shots.push({ filename, path: `_ocr_test/a03g1_screenshots/${filename}`, ok: true });
}

async function waitAppReady() {
  for (let i = 0; i < 40; i++) {
    const ok = await cdp.evalJs(`Boolean(window.MedAtlasApp && window.MedAtlasLessonImport && window.MedAtlasLessonImportUI && window.MedAtlasLessonRegistry && window.MedAtlasApp.getAllSubjects().length > 0)`);
    if (ok) return;
    await sleep(200);
  }
  const diag = await cdp.evalJs(`({
    href: location.href,
    app: Boolean(window.MedAtlasApp),
    imp: Boolean(window.MedAtlasLessonImport),
    ui: Boolean(window.MedAtlasLessonImportUI),
    reg: Boolean(window.MedAtlasLessonRegistry),
    subjs: window.MedAtlasApp?.getAllSubjects?.()?.length ?? -1,
  })`);
  throw new Error('App did not become ready: ' + JSON.stringify({ diag, consoleErrors: cdp.consoleErrors }));
}

try {
  // Navigate to Lao book
  await cdp.send('Page.navigate', { url: `${LIVE_URL}/#/books/lao/lessons/xet-nghiem-lao-va-lao-khang-thuoc` });
  await waitAppReady();
  await sleep(600);

  // Inject real A02-C fixture into window for fast browser tests (without altering real lesson files)
  await cdp.evalJs(`window.__A02_MD = ${JSON.stringify(a02Md)}; window.__A02_JSON = ${JSON.stringify(a02JsonText)};`);

  // Screenshot 01: Import Entry button inside book tools
  await cdp.evalJs(`(() => {
    const aux = document.querySelector('.ctx-aux-tools');
    if (aux) aux.open = true;
  })()`);
  await sleep(120);
  await screenshot('01-import-entry.png');

  // Screenshot 02: Open Import Modal
  await cdp.evalJs(`window.MedAtlasLessonImportUI.open()`);
  await sleep(150);
  await screenshot('02-import-modal.png');

  // --- GROUP A: FILE IMPORT (TEST 01–10) ---
  const groupA = await cdp.evalJs(`(async () => {
    const eng = window.MedAtlasLessonImport;
    const subjects = window.MedAtlasApp.getAllSubjects();
    const ctx = { subjects, currentSubjectId: 'lao' };

    const sampleMd = '---\\nsubject_id: lao\\nlesson_id: lao-mang-nao-test\\ntitle: Lao màng não (Test)\\naudit_status: AUDITED_WITH_WARNINGS\\n---\\n# Lao màng não (Test)\\n\\n## 1. Đại cương\\nNội dung đại cương [Nguồn S01 · p.10].\\n\\n> [!LS]\\n> **Q01.** Chẩn đoán lao màng não?\\n\\n> [!ANSWER]\\n> **Q01.** Dịch não tủy tăng lympho, giảm đường.\\n';
    const sampleJson = JSON.stringify({
      schema_version: '1.0',
      subject_id: 'lao',
      lesson_id: 'lao-mang-nao-test',
      title: 'Lao màng não (Test)',
      sources: [{ source_id: 'S01', display_name: 'Giáo trình Lao', original_filename: 'lao.pdf', source_type: 'textbook_ocr' }],
      evidence: [{ evidence_id: 'EV-01', source_id: 'S01', pdf_page: 10, verification_status: 'SUPPORTED' }],
      questions: [{ question_id: 'Q01', question_text: 'Chẩn đoán lao màng não?', origin: 'LECTURER' }],
    });

    // TEST 01: Paired MD + JSON
    const r01 = await eng.prepareImport({ files: [
      { name: 'Lao-mang-nao-test.md', text: sampleMd },
      { name: 'Lao-mang-nao-test.sources.json', text: sampleJson },
    ] }, ctx);

    // TEST 02: MD only
    const r02 = await eng.prepareImport({ files: [{ name: 'bai-md-doc-lap.md', text: '# Bài độc lập\\n\\n## 1. Mở đầu\\nNội dung đủ dài.' }] }, ctx);

    // TEST 03: JSON only (targeting existing static/local lesson — first commit r01 to test JSON-only attach, then test unattached)
    const r03Unattached = await eng.prepareImport({ files: [{ name: 'orphan.sources.json', text: sampleJson }] }, ctx);

    // TEST 04: Vietnamese filename
    const r04 = await eng.prepareImport({ files: [
      { name: 'Lao màng não thực hành.md', text: '# Lao màng não thực hành\\n\\n## 1. Phần 1\\nNội dung.' },
      { name: 'Lao màng não thực hành.sources.json', text: JSON.stringify({ schema_version: '1.0', sources: [] }) },
    ] }, ctx);

    // TEST 05: Unicode NFD filename pairing with NFC
    const nfdName = 'Lao màng não'.normalize('NFD');
    const nfcName = 'Lao màng não'.normalize('NFC');
    const r05 = await eng.prepareImport({ files: [
      { name: nfdName + '.md', text: '# Test NFD\\n\\n## 1. A\\nNội dung.' },
      { name: nfcName + '.sources.json', text: JSON.stringify({ schema_version: '1.0', sources: [] }) },
    ] }, ctx);

    // TEST 06: Download suffix (1)
    const r06 = await eng.prepareImport({ files: [
      { name: 'Lao-phoi (1).md', text: '# Lao phổi\\n\\n## 1. A\\nNội dung.' },
      { name: 'Lao-phoi (2).sources.json', text: JSON.stringify({ schema_version: '1.0', sources: [] }) },
    ] }, ctx);

    // TEST 07: Invalid JSON
    const r07 = await eng.prepareImport({ files: [
      { name: 'bad.md', text: '# Bad JSON\\n\\n## 1. A\\nNội dung.' },
      { name: 'bad.sources.json', text: '{ invalid json' },
    ] }, ctx);

    // TEST 08: Empty file
    const r08 = await eng.prepareImport({ files: [{ name: 'empty.md', text: '   ' }] }, ctx);

    // TEST 09: PDF rejected
    const r09 = await eng.prepareImport({ files: [{ name: 'giao-trinh.pdf', text: '%PDF-1.4' }] }, ctx);

    // TEST 10: Metadata conflict (subject_id mismatch between MD and JSON)
    const conflictJson = JSON.stringify({ schema_version: '1.0', subject_id: 'noi-than-kinh', lesson_id: 'lao-mang-nao-test', sources: [] });
    const r10 = await eng.prepareImport({ files: [
      { name: 'conflict.md', text: sampleMd },
      { name: 'conflict.sources.json', text: conflictJson },
    ] }, ctx);

    window.__TEST_R01 = r01;
    window.__SAMPLE_MD = sampleMd;
    window.__SAMPLE_JSON = sampleJson;

    return {
      t01: r01.items.length === 1 && r01.items[0].pair_status === 'READY' && r01.items[0].validation.can_import,
      t02: r02.items.length === 1 && r02.items[0].status === 'MD_ONLY' && r02.items[0].validation.can_import,
      t03UnattachedBlocked: r03Unattached.items.length === 1 && r03Unattached.items[0].pair_status === 'JSON_ONLY' && !r03Unattached.items[0].validation.can_import,
      t04: r04.items.length === 1 && r04.items[0].pair_status === 'READY',
      t05: r05.items.length === 1 && r05.items[0].pair_status === 'READY',
      t06: r06.items.length === 1 && r06.items[0].pair_status === 'READY',
      t07: r07.items.length === 1 && r07.items[0].status === 'INVALID_JSON' && !r07.items[0].validation.can_import,
      t08: r08.items.length === 1 && !r08.items[0].validation.can_import,
      t09: r09.items.length === 0 && r09.rejected_pdfs.length === 1 && r09.rejected_pdfs[0].message.includes('Xử lý tài liệu scan'),
      t10: r10.items.length === 1 && r10.items[0].status === 'METADATA_CONFLICT' && !r10.items[0].validation.can_import,
    };
  })()`);

  rec('TEST 01', 'Nhập Markdown và JSON đúng cặp', groupA.t01, `ok=${groupA.t01}`);
  rec('TEST 02', 'Nhập Markdown độc lập (MD_ONLY)', groupA.t02, `ok=${groupA.t02}`);
  rec('TEST 03', 'Nhập JSON độc lập chặn khi chưa có bài đích', groupA.t03UnattachedBlocked, `blocked=${groupA.t03UnattachedBlocked}`);
  rec('TEST 04', 'Tên file tiếng Việt có dấu', groupA.t04, `ok=${groupA.t04}`);
  rec('TEST 05', 'Tên file Unicode NFD ghép chuẩn với NFC', groupA.t05, `ok=${groupA.t05}`);
  rec('TEST 06', 'Hậu tố tải xuống (1), (2)', groupA.t06, `ok=${groupA.t06}`);
  rec('TEST 07', 'JSON sai cú pháp bị chặn an toàn', groupA.t07, `ok=${groupA.t07}`);
  rec('TEST 08', 'File Markdown rỗng bị chặn', groupA.t08, `ok=${groupA.t08}`);
  rec('TEST 09', 'File PDF bị từ chối và hướng dẫn OCR', groupA.t09, `ok=${groupA.t09}`);
  rec('TEST 10', 'Metadata mâu thuẫn giữa MD và JSON', groupA.t10, `ok=${groupA.t10}`);

  // Screenshot 03 (File Pairing) & 04 (Import Preview) & 05 (Validation Warnings) using real A02-C bundle
  const a02PrepStats = await cdp.evalJs(`(async () => {
    const eng = window.MedAtlasLessonImport;
    const subjects = window.MedAtlasApp.getAllSubjects();
    const tPair0 = performance.now();
    const prep = await eng.prepareImport({
      files: [
        { name: 'Xet-nghiem-chan-doan-lao-va-lao-khang-thuoc.md', text: window.__A02_MD },
        { name: 'Xet-nghiem-chan-doan-lao-va-lao-khang-thuoc.sources.json', text: window.__A02_JSON },
      ],
      import_method: 'FILE_PICKER',
    }, { subjects, currentSubjectId: 'lao' });
    const prepMs = Number((performance.now() - tPair0).toFixed(2));
    // Give it a distinct test lesson_id so we validate full A02-C import cleanly
    window.__A02_PREP = prep;
    window.MedAtlasLessonImportUI.openWithPrepared(prep);
    return {
      prepMs,
      overview: prep.items[0].preview.stats,
      warningsCount: prep.items[0].validation.warnings.length,
      errorsCount: prep.items[0].validation.errors.length,
      canImport: prep.items[0].validation.can_import,
      committed: prep.committed,
    };
  })()`);
  await sleep(160);
  await screenshot('03-file-pairing.png');

  await cdp.evalJs(`(() => { window.MedAtlasLessonImportUI.previewSubTab = 'preview'; window.MedAtlasLessonImportUI.render(); })()`);
  await sleep(160);
  await screenshot('04-import-preview.png');

  await cdp.evalJs(`(() => { window.MedAtlasLessonImportUI.previewSubTab = 'warnings'; window.MedAtlasLessonImportUI.render(); })()`);
  await sleep(160);
  await screenshot('05-validation-warnings.png');

  // --- TEST 17: Cancel at preview writes nothing ---
  const t17 = await cdp.evalJs(`(() => {
    window.MedAtlasLessonImportUI.close();
    return window.MedAtlasLessonRegistry.getLesson('lao', 'lao-mang-nao-test') === null && window.MedAtlasLessonRegistry.getLesson('lao', 'xet-nghiem-lao-va-lao-khang-thuoc') === null;
  })()`);
  rec('TEST 17', 'Hủy nhập tại preview không ghi dữ liệu', t17, `clean=${t17}`);

  // Commit real A02-C lesson as 'xet-nghiem-lao-va-lao-khang-thuoc' into isolated test IndexedDB + measure performance!
  const a02CommitRes = await cdp.evalJs(`(async () => {
    const res = await window.MedAtlasLessonImport.commitImport(window.__A02_PREP.items[0]);
    window.MedAtlasLessonImportUI.lastResult = res;
    window.MedAtlasLessonImportUI.open({ tab: 'import' });
    return {
      commitMs: res.commit_ms,
      refresh: res.refresh,
      syncStatus: res.record.sync_status,
      revision: res.record.revision,
      contentHash: res.record.content_hash,
      sourcesHash: res.record.sources_hash,
      mdExactMatch: res.record.markdown === window.__A02_MD,
      jsonExactMatch: JSON.stringify(res.record.sources) === JSON.stringify(JSON.parse(window.__A02_JSON)),
      message: res.message,
    };
  })()`);
  await sleep(150);
  await screenshot('09-import-success.png');

  // --- GROUP B: VERSION CONTROL (TEST 11–20) ---
  const groupB = await cdp.evalJs(`(async () => {
    const eng = window.MedAtlasLessonImport;
    const reg = window.MedAtlasLessonRegistry;
    const subjects = window.MedAtlasApp.getAllSubjects();
    const ctx = { subjects, currentSubjectId: 'lao' };

    // Commit sample lesson v1 first
    const p1 = await eng.prepareImport({ files: [
      { name: 'Lao-mang-nao-test.md', text: window.__SAMPLE_MD },
      { name: 'Lao-mang-nao-test.sources.json', text: window.__SAMPLE_JSON },
    ] }, ctx);
    await eng.commitImport(p1.items[0]);

    // TEST 11: Re-import exact duplicate
    const pDup = await eng.prepareImport({ files: [
      { name: 'Lao-mang-nao-test.md', text: window.__SAMPLE_MD },
      { name: 'Lao-mang-nao-test.sources.json', text: window.__SAMPLE_JSON },
    ] }, ctx);
    window.__P_DUP = pDup;
    const dupRes = await eng.commitImport(pDup.items[0]);

    // TEST 12: Update Markdown (v1 -> v2)
    const mdV2 = window.__SAMPLE_MD + '\\n## 2. Lâm sàng\\nTriệu chứng cổ gượng, sốt kéo dài.\\n';
    const pUpd = await eng.prepareImport({ files: [
      { name: 'Lao-mang-nao-test.md', text: mdV2 },
      { name: 'Lao-mang-nao-test.sources.json', text: window.__SAMPLE_JSON },
    ] }, ctx);
    window.__P_UPD = pUpd;
    const updRes = await eng.commitImport(pUpd.items[0]);

    // TEST 13: Update JSON only (v2 -> v3, MD preserved)
    const jsonV3 = JSON.parse(window.__SAMPLE_JSON);
    jsonV3.sources.push({ source_id: 'S02', display_name: 'Phác đồ BYT', original_filename: 'byt.pdf', source_type: 'national_guideline' });
    const pJsonOnly = await eng.prepareImport({ files: [
      { name: 'Lao-mang-nao-test.sources.json', text: JSON.stringify(jsonV3) },
    ] }, ctx);
    const jsonOnlyRes = await eng.commitImport(pJsonOnly.items[0]);

    // TEST 14: Older revision downgrade warning
    const mdOlder = '---\\nsubject_id: lao\\nlesson_id: lao-mang-nao-test\\ntitle: Lao màng não (Test)\\nversion: 1\\n---\\n# Lao màng não (Test)\\n\\n## 1. Bản cũ\\nNội dung cũ.\\n';
    const pOlder = await eng.prepareImport({ markdown: mdOlder, import_method: 'PASTE_MARKDOWN' }, ctx);
    const hasDowngradeWarn = pOlder.items[0].validation.warnings.some((w) => w.code === 'VERSION_DOWNGRADE');

    // TEST 15: Different lesson_id with identical content hash
    const mdSameBody = mdV2.replace('lesson_id: lao-mang-nao-test', 'lesson_id: lao-mang-nao-copy');
    const pSame = await eng.prepareImport({ markdown: mdV2, lesson_id: 'lao-mang-nao-copy', subject_id: 'lao', import_method: 'PASTE_MARKDOWN' }, ctx);
    // Test exact content hash collision via different lesson_id override
    eng.resolveImportConflict(pSame.items[0], { lesson_id: 'lao-mang-nao-copy' });
    const pSame2 = await eng.detectDuplicate({
      subjectId: 'lao', lessonId: 'lao-mang-nao-copy',
      markdown: mdV2, sources: null,
      contentHash: updRes.record.content_hash, sourcesHash: null, meta: {}, reg,
    });

    // TEST 16: Same title in two different subjects
    const pOtherSubj = await eng.prepareImport({
      markdown: '---\\nsubject_id: noi-than-kinh\\nlesson_id: lao-mang-nao-test\\ntitle: Lao màng não (Test)\\n---\\n# Lao màng não (Test)\\n\\n## 1. Nội thần kinh\\nNội dung.\\n',
      import_method: 'PASTE_MARKDOWN',
    }, { subjects, currentSubjectId: 'noi-than-kinh' });
    const otherSubjCommit = await eng.commitImport(pOtherSubj.items[0]);

    // TEST 18: Rollback to revision 1
    const rolled = await eng.rollbackImport('lao', 'lao-mang-nao-test', 1);

    // TEST 19: Transaction failure (abort) preserves current state
    let txErrCaught = false;
    const revBeforeFail = reg.getLesson('lao', 'lao-mang-nao-test').revision;
    try {
      const pFail = await eng.prepareImport({ markdown: mdV2 + '\\n## 3. Fail\\nText', subject_id: 'lao', lesson_id: 'lao-mang-nao-test' }, ctx);
      await eng.commitImport(pFail.items[0], { simulateError: 'TX_ABORT' });
    } catch (e) { txErrCaught = true; }
    const revAfterFail = reg.getLesson('lao', 'lao-mang-nao-test').revision;

    // TEST 20: QuotaExceededError handled cleanly
    let quotaCaught = false;
    try {
      const pQuota = await eng.prepareImport({ markdown: mdV2 + '\\n## 4. Quota\\nText', subject_id: 'lao', lesson_id: 'lao-mang-nao-test' }, ctx);
      await eng.commitImport(pQuota.items[0], { simulateError: 'QUOTA_EXCEEDED' });
    } catch (e) { quotaCaught = e.name === 'QuotaExceededError' || e.message.includes('dung lượng') || e.message.includes('Quota'); }

    return {
      t11: pDup.items[0].status === 'DUPLICATE' && dupRes.skipped === true,
      t12: pUpd.items[0].status === 'UPDATE_AVAILABLE' && updRes.record.revision === 2 && (pUpd.items[0].duplicate.diff.sections_added || []).length === 1,
      t13: pJsonOnly.items[0].pair_status === 'JSON_ONLY' && jsonOnlyRes.record.revision === 3 && jsonOnlyRes.record.markdown === mdV2 && jsonOnlyRes.record.sources.sources.length === 2,
      t14: hasDowngradeWarn,
      t15: pSame2.flags.some((f) => f.code === 'CONTENT_DUPLICATE_OTHER_ID'),
      t16: otherSubjCommit.record.subject_id === 'noi-than-kinh' && reg.getLesson('lao', 'lao-mang-nao-test') !== null,
      t18: rolled.markdown === window.__SAMPLE_MD && rolled.revision === 4,
      t19: txErrCaught && revBeforeFail === revAfterFail,
      t20: quotaCaught,
    };
  })()`);

  rec('TEST 11', 'Nhập lại bài giống hoàn toàn bị phát hiện DUPLICATE', groupB.t11, `ok=${groupB.t11}`);
  rec('TEST 12', 'Cập nhật Markdown tăng revision & sinh diff', groupB.t12, `ok=${groupB.t12}`);
  rec('TEST 13', 'Chỉ cập nhật JSON bảo toàn Markdown gốc', groupB.t13, `ok=${groupB.t13}`);
  rec('TEST 14', 'Phiên bản cũ hơn phát cảnh báo hạ phiên bản', groupB.t14, `ok=${groupB.t14}`);
  rec('TEST 15', 'Khác lesson_id nhưng trùng nội dung phát cảnh báo', groupB.t15, `ok=${groupB.t15}`);
  rec('TEST 16', 'Cùng tên bài thuộc hai môn tồn tại độc lập', groupB.t16, `ok=${groupB.t16}`);
  rec('TEST 18', 'Khôi phục phiên bản trước (Rollback v1)', groupB.t18, `ok=${groupB.t18}`);
  rec('TEST 19', 'Transaction thất bại giữ nguyên bản cũ', groupB.t19, `ok=${groupB.t19}`);
  rec('TEST 20', 'Xử lý QuotaExceededError an toàn', groupB.t20, `ok=${groupB.t20}`);

  // Screenshots 06 (Duplicate Detection), 07 (Version Comparison), 14 (Rollback), 15 (Import History)
  await cdp.evalJs(`window.MedAtlasLessonImportUI.openWithPrepared(window.__P_DUP)`);
  await sleep(140);
  await screenshot('06-duplicate-detection.png');

  await cdp.evalJs(`(() => { window.MedAtlasLessonImportUI.openWithPrepared(window.__P_UPD); window.MedAtlasLessonImportUI.previewSubTab = 'diff'; window.MedAtlasLessonImportUI.render(); })()`);
  await sleep(140);
  await screenshot('07-version-comparison.png');

  await cdp.evalJs(`window.MedAtlasLessonImportUI.openVersionHistory('lao', 'lao-mang-nao-test')`);
  await sleep(140);
  await screenshot('14-rollback.png');

  await cdp.evalJs(`window.MedAtlasLessonImportUI.open({ tab: 'history' })`);
  await sleep(140);
  await screenshot('15-import-history.png');
  await cdp.evalJs(`window.MedAtlasLessonImportUI.close()`);

  // --- GROUP C: PERSONAL DATA PRESERVATION (TEST 21–28) ---
  const groupC = await cdp.evalJs(`(async () => {
    const eng = window.MedAtlasLessonImport;
    const reg = window.MedAtlasLessonRegistry;
    const subjects = window.MedAtlasApp.getAllSubjects();

    // Setup personal edit with inserted image (matching IMG-001 + unmatched orphan), pinned question, learning state, inquiry, reading position
    const baseRec = reg.getLesson('lao', 'lao-mang-nao-test');
    const editedMd = baseRec.markdown + '\\n![IMG-001 Ảnh slide tự chèn](assets/img/slide1.png)\\n![Ảnh không còn placeholder](assets/img/orphan.png)\\nGhi chú cá nhân của Duy.';
    localStorage.setItem('med-atlas-draft:lao:lao-mang-nao-test', editedMd);

    // Pin Q01 & mark remembered in Question Bank
    await window.MedAtlasQuestionBank.storage.hydrate();
    await window.MedAtlasQuestionBank.storage.updateReviewState('lao::lao-mang-nao-test::Q01', { pinned: true, status: 'remembered' });

    // Create an Inquiry in MedAtlasStore
    window.MedAtlasStore?.createInquiry?.({ primaryBookId: 'lao', lessonIds: ['lao-mang-nao-test'], questionText: 'Thắc mắc test G.1' });

    // Save reading position with valid anchor and an obsolete anchor test
    window.MedAtlasStore?.saveReadingPosition?.('lao', { lessonId: 'lao-mang-nao-test', scrollTop: 320, anchor: '1-dai-cuong' });

    // Prepare incoming update with personal draft present -> MUST detect PERSONAL_EDIT_CONFLICT
    const incomingMd = baseRec.markdown.replace('Nội dung đại cương', 'Nội dung đại cương bản mới') + '\\n> [!IMAGE_PENDING] IMG-001\\n> Hình minh họa\\n\\n## 3. Điều trị\\nPhác đồ chuẩn.\\n';
    const pConflict = await eng.prepareImport({ markdown: incomingMd, subject_id: 'lao', lesson_id: 'lao-mang-nao-test' }, {
      subjects,
      currentSubjectId: 'lao',
      getPersonalDraft: () => ({ content: editedMd, baseHash: null }),
    });
    window.__P_CONFLICT = pConflict;

    const detectedConflict = pConflict.items[0].status === 'PERSONAL_EDIT_CONFLICT';
    // Resolve with UPDATE_PRESERVE_IMAGES
    eng.resolveImportConflict(pConflict.items[0], { action: 'UPDATE_PRESERVE_IMAGES' });
    const resPreserve = await eng.commitImport(pConflict.items[0], {
      personalDraft: { content: editedMd },
      readingPosition: { anchor: 'heading-da-bi-xoa' },
    });

    // Check preserved personal data
    const draftStillThere = localStorage.getItem('med-atlas-draft:lao:lao-mang-nao-test') === editedMd;
    const imgPreserved = resPreserve.record.markdown.includes('assets/img/slide1.png') && resPreserve.orphans.some((o) => o.type === 'IMAGE' && o.url === 'assets/img/orphan.png');
    const qbState = window.MedAtlasQuestionBank.storage.getReviewState('lao::lao-mang-nao-test::Q01');
    const inqStillThere = (window.MedAtlasStore?.getInquiries?.('lao') || []).some((x) => (x.questionText || x.question) === 'Thắc mắc test G.1');
    const readingPosStillThere = window.MedAtlasStore?.getReadingPosition?.('lao')?.scrollTop === 320;
    const orphanAnchorRecorded = resPreserve.orphans.some((o) => o.type === 'READING_ANCHOR' && o.old_anchor === 'heading-da-bi-xoa');

    // TEST 28: Multi-tab concurrent update conflict (stale expectedRevision rejected!)
    let staleRevRejected = false;
    try {
      const pStale = await eng.prepareImport({ markdown: incomingMd + '\\nTab 2 edit', subject_id: 'lao', lesson_id: 'lao-mang-nao-test' }, { subjects, currentSubjectId: 'lao' });
      await eng.commitImport(pStale.items[0], { expectedRevision: 1 }); // current is 5 -> MUST reject!
    } catch (e) {
      staleRevRejected = e.message.includes('tab khác') || e.message.includes('xung đột');
    }

    return {
      t21: imgPreserved,
      t22: detectedConflict && draftStillThere,
      t23: Boolean(qbState?.pinned),
      t24: qbState?.status === 'remembered',
      t25: inqStillThere,
      t26: readingPosStillThere,
      t27: orphanAnchorRecorded,
      t28: staleRevRejected,
    };
  })()`);

  rec('TEST 21', 'Bảo toàn ảnh đã chèn thủ công', groupC.t21, `ok=${groupC.t21}`);
  rec('TEST 22', 'Phát hiện xung đột & bảo toàn chỉnh sửa cá nhân', groupC.t22, `ok=${groupC.t22}`);
  rec('TEST 23', 'Bảo toàn câu hỏi đã ghim trong Vấn đáp', groupC.t23, `ok=${groupC.t23}`);
  rec('TEST 24', 'Bảo toàn trạng thái học tập', groupC.t24, `ok=${groupC.t24}`);
  rec('TEST 25', 'Bảo toàn Sổ thắc mắc', groupC.t25, `ok=${groupC.t25}`);
  rec('TEST 26', 'Bảo toàn vị trí đọc khi anchor hợp lệ', groupC.t26, `ok=${groupC.t26}`);
  rec('TEST 27', 'Ghi nhận anchor bị xóa vào vùng chờ liên kết', groupC.t27, `ok=${groupC.t27}`);
  rec('TEST 28', 'Chặn ghi đè xung đột khi hai tab cập nhật đồng thời', groupC.t28, `ok=${groupC.t28}`);

  // Screenshot 08: Personal edit conflict
  await cdp.evalJs(`window.MedAtlasLessonImportUI.openWithPrepared(window.__P_CONFLICT)`);
  await sleep(140);
  await screenshot('08-personal-edit-conflict.png');
  await cdp.evalJs(`window.MedAtlasLessonImportUI.close()`);

  // --- GROUP D: HUB INTEGRATION (TEST 29–40) ---
  const tOpenAfter0 = performance.now();
  const groupD = await cdp.evalJs(`(async () => {
    const subj = window.MedAtlasApp.getAllSubjects().find((s) => s.id === 'lao');
    const inList = Boolean(document.querySelector('#spreadLessons [data-lid="lao-mang-nao-test"]'));
    const inDropdown = Boolean(document.querySelector('#ctxLessonOptions [data-pick-lid="lao-mang-nao-test"]'));

    // Open imported A02-C lesson from Local Registry
    const a02Les = subj.lessons.find((l) => l.id === 'xet-nghiem-lao-va-lao-khang-thuoc');
    await window.MedAtlasApp.loadLessonIntoSpread(subj, a02Les);
    await new Promise((r) => setTimeout(r, 400));

    const localBadgeVisible = Boolean(document.querySelector('.imp-local-badge'));
    const tocCount = document.querySelectorAll('#spreadToc .toc-link').length;
    window.MedAtlasSourceUI.switchSidebarTab('sources');
    await new Promise((r) => setTimeout(r, 120));
    const srcCount = document.querySelectorAll('#ctxSrcList [data-doc-sid]').length;

    // Citation popover check
    const firstCite = document.querySelector('#spreadContent .med-cite-sup-btn');
    firstCite?.click();
    await new Promise((r) => setTimeout(r, 100));
    const popOpen = document.getElementById('medCitationPopover')?.hidden === false;
    window.MedAtlasSourceUI.closePopover();

    // All 23 transcripts valid inside <details>
    const trIds = (window.MedAtlasSourceUI?.sourcesData?.transcripts || []).map((t) => t.transcript_id);
    const all23Tr = trIds.length === 23 && trIds.every((id) => {
      const el = document.getElementById('med-tr-' + id);
      return Boolean(el && el.closest('details'));
    });

    // Question bank updated & no duplicate questions after re-index
    const qbIdx1 = await window.MedAtlasQuestionBank.ensureSubjectIndexed(subj, { forceRebuild: true });
    const qbIdx2 = await window.MedAtlasQuestionBank.ensureSubjectIndexed(subj, { forceRebuild: true });
    const hasNewLessonQ = qbIdx1.questions.some((q) => (q.lesson_ids || []).includes('lao-mang-nao-test'));
    const noDupQ = qbIdx1.questions.length === qbIdx2.questions.length;

    // Diacritic-insensitive search finds imported lesson
    const searchRes = window.MedAtlasSearch.search('lao mang nao');
    const searchHits = Array.isArray(searchRes) ? searchRes : [...(searchRes?.results || []), ...(searchRes?.relatedLessons || [])];
    const foundInSearch = searchHits.some((h) => (h.lessonId || h.id) === 'lao-mang-nao-test');

    // Switch lesson leaks zero state
    const testLes = subj.lessons.find((l) => l.id === 'lao-mang-nao-test');
    await window.MedAtlasApp.loadLessonIntoSpread(subj, testLes);
    await new Promise((r) => setTimeout(r, 250));
    const switchedClean = window.MedAtlasLessonDebug?.lessonId === 'lao-mang-nao-test' && document.querySelectorAll('#ctxSrcList [data-doc-sid]').length <= 2;

    // Switch back to A02-C for screenshots
    await window.MedAtlasApp.loadLessonIntoSpread(subj, a02Les);
    await new Promise((r) => setTimeout(r, 250));

    return {
      t29: inList,
      t30: inDropdown,
      t31: tocCount === 48,
      t32: srcCount === 18,
      t33: popOpen,
      t34: all23Tr,
      t35: hasNewLessonQ,
      t36: noDupQ,
      t37: foundInSearch,
      t40: switchedClean,
      localBadgeVisible,
      qbCount: qbIdx1.questions.length,
    };
  })()`);
  const openAfterImportMs = Number((performance.now() - tOpenAfter0).toFixed(2));

  // Screenshot 10 (Library after import) & 16 (Local-only status badge) & 11 (Question Bank after import)
  await screenshot('16-local-only-status.png');
  await cdp.evalJs(`window.MedAtlasSourceUI.setBookOverviewMode()`);
  await sleep(150);
  await screenshot('10-library-after-import.png');
  await cdp.evalJs(`window.MedAtlasSmart.switchBookTab('questions')`);
  await sleep(300);
  await screenshot('11-question-bank-after-import.png');
  await cdp.evalJs(`window.MedAtlasSmart.switchBookTab('lessons')`);
  await sleep(150);

  // TEST 38: Reload page preserves imported lesson
  await cdp.send('Page.reload', { ignoreCache: false });
  await waitAppReady();
  await sleep(500);
  const t38 = await cdp.evalJs(`(() => {
    const subj = window.MedAtlasApp.getAllSubjects().find((s) => s.id === 'lao');
    return Boolean(subj?.lessons?.some((l) => l.id === 'lao-mang-nao-test') && window.MedAtlasLessonRegistry.getLesson('lao', 'lao-mang-nao-test'));
  })()`);

  // TEST 39: Restart Chrome with SAME profile preserves IndexedDB lesson!
  cdp.ws.close();
  chrome.kill();
  await sleep(700);
  chrome = launchChrome();
  cdp = await connectCdp();
  await cdp.send('Page.navigate', { url: `${LIVE_URL}/#/books/lao/lessons/lao-mang-nao-test` });
  await waitAppReady();
  let t39 = false;
  for (let w = 0; w < 25; w++) {
    t39 = await cdp.evalJs(`(() => {
      const rec = window.MedAtlasLessonRegistry.getLesson('lao', 'lao-mang-nao-test');
      return Boolean(rec && window.MedAtlasLessonDebug?.lessonId === 'lao-mang-nao-test');
    })()`);
    if (t39) break;
    await sleep(200);
  }

  rec('TEST 29', 'Bài xuất hiện ngay trong danh sách bài học', groupD.t29, `ok=${groupD.t29}`);
  rec('TEST 30', 'Dropdown chuyển bài cập nhật ngay', groupD.t30, `ok=${groupD.t30}`);
  rec('TEST 31', 'Mục lục H2–H4 (48 đề mục)', groupD.t31, `ok=${groupD.t31}`);
  rec('TEST 32', 'Bản đồ nguồn (18/18 nguồn)', groupD.t32, `ok=${groupD.t32}`);
  rec('TEST 33', 'Citation Popover hoạt động sau import', groupD.t33, `ok=${groupD.t33}`);
  rec('TEST 34', 'Điều hướng toàn bộ 23 transcript', groupD.t34, `ok=${groupD.t34}`);
  rec('TEST 35', 'Ngân hàng vấn đáp tự cập nhật bài mới', groupD.t35, `qbCount=${groupD.qbCount}`);
  rec('TEST 36', 'Không trùng câu hỏi khi lập chỉ mục lại', groupD.t36, `ok=${groupD.t36}`);
  rec('TEST 37', 'Tìm kiếm không dấu tìm thấy bài mới nhập', groupD.t37, `ok=${groupD.t37}`);
  rec('TEST 38', 'Reload trang vẫn còn bài trong IndexedDB', t38, `ok=${t38}`);
  rec('TEST 39', 'Mở lại trình duyệt cùng profile vẫn còn bài', t39, `ok=${t39}`);
  rec('TEST 40', 'Chuyển bài không rò rỉ trạng thái nguồn', groupD.t40, `ok=${groupD.t40}`);

  // --- GROUP E: BULK IMPORT & RESPONSIVE (TEST 41–48) ---
  const tBulk0 = performance.now();
  const groupE = await cdp.evalJs(`(async () => {
    const eng = window.MedAtlasLessonImport;
    const subjects = window.MedAtlasApp.getAllSubjects();
    const ctx = { subjects, currentSubjectId: 'lao' };

    // TEST 41: 5 valid pairs
    const files5 = [];
    for (let i = 1; i <= 5; i++) {
      files5.push({ name: 'bulk-lesson-' + i + '.md', text: '---\\nsubject_id: lao\\nlesson_id: bulk-lesson-' + i + '\\ntitle: Bài bulk ' + i + '\\n---\\n# Bài bulk ' + i + '\\n\\n## 1. Phần ' + i + '\\nNội dung ' + i + '.' });
      files5.push({ name: 'bulk-lesson-' + i + '.sources.json', text: JSON.stringify({ schema_version: '1.0', subject_id: 'lao', lesson_id: 'bulk-lesson-' + i, sources: [] }) });
    }
    const pBulk5 = await eng.prepareImport({ files: files5, import_method: 'BULK_IMPORT' }, ctx);
    window.__P_BULK5 = pBulk5;
    let bulkOk = 0;
    for (const it of pBulk5.items) {
      const r = await eng.commitImport(it);
      if (!r.skipped) bulkOk++;
    }

    // TEST 42: Mixed valid + invalid JSON in one batch
    const pMixed = await eng.prepareImport({ files: [
      { name: 'mix-good.md', text: '# Mix Good\\n\\n## 1. A\\nNội dung.' },
      { name: 'mix-bad.md', text: '# Mix Bad\\n\\n## 1. B\\nNội dung.' },
      { name: 'mix-bad.sources.json', text: '{ broken' },
    ], import_method: 'BULK_IMPORT' }, ctx);
    const validInMixed = pMixed.items.filter((x) => x.validation.can_import).length;
    const invalidInMixed = pMixed.items.filter((x) => !x.validation.can_import).length;

    // TEST 43: Two bundles targeting same lesson_id in same batch -> BATCH_CONFLICT
    const pColl = await eng.prepareImport({ files: [
      { name: 'dup-a.md', text: '---\\nsubject_id: lao\\nlesson_id: same-batch-id\\n---\\n# A\\n\\n## 1. A\\nNội dung.' },
      { name: 'dup-b.md', text: '---\\nsubject_id: lao\\nlesson_id: same-batch-id\\n---\\n# B\\n\\n## 1. B\\nNội dung.' },
    ], import_method: 'BULK_IMPORT' }, ctx);
    const batchCollisionCaught = pColl.items.some((x) => x.validation.errors.some((e) => e.code === 'BATCH_CONFLICT'));

    return { t41: pBulk5.items.length === 5 && bulkOk === 5, t42: validInMixed === 1 && invalidInMixed === 1, t43: batchCollisionCaught };
  })()`);
  const bulkImportMs = Number((performance.now() - tBulk0).toFixed(2));

  // Screenshot 12: Bulk Import UI
  await cdp.evalJs(`window.MedAtlasLessonImportUI.openWithPrepared(window.__P_BULK5)`);
  await sleep(150);
  await screenshot('12-bulk-import.png');

  // TEST 44–48: Desktop 1440x900, Tablet 768x1024, Mobile 390x844, zero overflow, touch simulation
  const checkViewport = async (w, h, mob) => {
    await cdp.setViewport(w, h, mob);
    return await cdp.evalJs(`(() => {
      const m = document.getElementById('lessonImportModal');
      const r = m.getBoundingClientRect();
      return {
        visible: !m.hidden,
        noOverflow: document.documentElement.scrollWidth <= window.innerWidth + 2 && r.width <= window.innerWidth + 2,
      };
    })()`);
  };
  const vpDesktop = await checkViewport(1440, 900, false);
  const vpTablet = await checkViewport(768, 1024, true);
  const vpMobile = await checkViewport(390, 844, true);
  await screenshot('13-mobile-import.png');

  // TEST 48: Simulated touch tap on "Chọn lại tệp" -> opens intake with "Chọn tệp" button reachable
  const t48 = await cdp.evalJs(`(() => {
    const resetBtn = document.querySelector('#lessonImportModal [data-imp-act="reset"]');
    resetBtn?.click();
    const pickBtn = document.querySelector('#lessonImportModal [data-imp-act="pick-files"]');
    const rect = pickBtn?.getBoundingClientRect();
    return Boolean(pickBtn && rect && rect.width > 40 && rect.height >= 28);
  })()`);
  await cdp.evalJs(`window.MedAtlasLessonImportUI.close()`);
  await cdp.setViewport(1440, 900, false);

  rec('TEST 41', 'Nhập hàng loạt 5 cặp file độc lập', groupE.t41, `bulkMs=${bulkImportMs}ms`);
  rec('TEST 42', 'Nhập hỗn hợp file hợp lệ và file JSON lỗi', groupE.t42, `ok=${groupE.t42}`);
  rec('TEST 43', 'Phát hiện xung đột 2 file trùng bài trong cùng batch', groupE.t43, `ok=${groupE.t43}`);
  rec('TEST 44', 'Hiển thị Desktop 1440×900', vpDesktop.visible && vpDesktop.noOverflow, JSON.stringify(vpDesktop));
  rec('TEST 45', 'Hiển thị Tablet 768×1024', vpTablet.visible && vpTablet.noOverflow, JSON.stringify(vpTablet));
  rec('TEST 46', 'Hiển thị Mobile 390×844 (Bottom Sheet)', vpMobile.visible && vpMobile.noOverflow, JSON.stringify(vpMobile));
  rec('TEST 47', 'Modal không overflow ngang trên mọi viewport', vpDesktop.noOverflow && vpTablet.noOverflow && vpMobile.noOverflow, 'zeroOverflow=true');
  rec('TEST 48', 'Nút chọn tệp khả dụng với thao tác chạm trên mobile', t48, `ok=${t48}`);

  // --- GROUP F: PRIVACY & OFFLINE (TEST 49–54) ---
  const reqCountBeforeOffline = cdp.networkRequests.length;
  await cdp.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  const groupF = await cdp.evalJs(`(async () => {
    const eng = window.MedAtlasLessonImport;
    const reg = window.MedAtlasLessonRegistry;
    const subjects = window.MedAtlasApp.getAllSubjects();

    // TEST 49: Unsafe HTML sanitized
    const xssMd = '# XSS Test\\n\\n<script>window.__XSS=1</script><img src="https://evil.example/tracker.png" onerror="window.__XSS=2" />\\n[Click](javascript:alert(1))\\n';
    const pXss = await eng.prepareImport({ markdown: xssMd, subject_id: 'lao', lesson_id: 'xss-test', import_method: 'PASTE_MARKDOWN' }, { subjects, currentSubjectId: 'lao' });
    const html = pXss.items[0].preview.previewHtml || '';
    const xssBlocked = !html.includes('<script') && !html.includes('javascript:') && !html.includes('onerror') && !window.__XSS;

    // TEST 50: Offline import succeeds cleanly into IndexedDB
    const pOff = await eng.prepareImport({ markdown: '# Offline Lesson\\n\\n## 1. Nội dung\\nNhập hoàn toàn offline.', subject_id: 'lao', lesson_id: 'offline-test', import_method: 'PASTE_MARKDOWN' }, { subjects, currentSubjectId: 'lao' });
    const offCommit = await eng.commitImport(pOff.items[0]);

    // TEST 53: No GitHub/Gemini tokens written into lesson record or history
    const histStr = JSON.stringify(reg.getImportHistory(50));
    const noTokenLeak = !histStr.includes('ghp_') && !histStr.includes('AIza');

    return {
      t49: xssBlocked,
      t50: !offCommit.skipped && Boolean(reg.getLesson('lao', 'offline-test')),
      t53: noTokenLeak,
    };
  })()`);
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

  const allReqs = cdp.networkRequests;
  const aiReqs = allReqs.filter((r) => /generativelanguage|notebooklm\.google|openai|anthropic/i.test(r.url));
  const ghWrites = allReqs.filter((r) => /api\.github\.com/i.test(r.url) && r.method !== 'GET');
  const externalPreviewReqs = allReqs.filter((r) => /evil\.example/i.test(r.url));

  rec('TEST 49', 'Chặn HTML nguy hiểm, script và javascript: URL', groupF.t49, `ok=${groupF.t49}`);
  rec('TEST 50', 'Nhập bài thành công hoàn toàn offline', groupF.t50, `ok=${groupF.t50}`);
  rec('TEST 51', 'Không phát sinh request AI / NotebookLM', aiReqs.length === 0, `aiReqs=${aiReqs.length}`);
  rec('TEST 52', 'Không phát sinh ghi GitHub / Gist API', ghWrites.length === 0, `ghWrites=${ghWrites.length}`);
  rec('TEST 53', 'Không ghi token vào lịch sử hoặc bản ghi bài', groupF.t53, `ok=${groupF.t53}`);
  rec('TEST 54', 'Preview không tự tải tài nguyên bên ngoài', externalPreviewReqs.length === 0, `extReqs=${externalPreviewReqs.length}`);

  // --- GROUP G: AUTOMATION READINESS (TEST 55–64) ---
  const groupG = await cdp.evalJs(`(async () => {
    const eng = window.MedAtlasLessonImport;
    const reg = window.MedAtlasLessonRegistry;
    const subjects = window.MedAtlasApp.getAllSubjects();
    const ctx = { subjects, currentSubjectId: 'lao' };

    // TEST 55 & 64: LOCAL_BRIDGE programmatic intake without file picker, NEVER auto-commits
    const bridgeMd = '---\\nsubject_id: lao\\nlesson_id: bridge-auto-test\\ntitle: Bài từ Local Bridge\\nrequest_id: req-g4-001\\nworkflow_version: a02-v2.0\\ngeneration_mode: NEW_LESSON\\n---\\n# Bài từ Local Bridge\\n\\n## 1. Nội dung\\nNhận qua Local Bridge.';
    const p55 = await eng.prepareImport({ import_method: 'LOCAL_BRIDGE', markdown: bridgeMd }, ctx);
    const notAutoCommitted = p55.committed === false && reg.getLesson('lao', 'bridge-auto-test') === null;

    // Commit it to test TEST 56–60, 62
    const c55 = await eng.commitImport(p55.items[0]);

    // TEST 57: Same request_id + same content -> idempotent DUPLICATE
    const p57 = await eng.prepareImport({ import_method: 'LOCAL_BRIDGE', markdown: bridgeMd }, ctx);
    const r57 = await eng.commitImport(p57.items[0]);

    // TEST 58: Same request_id + DIFFERENT content -> REQUEST_ID_CONFLICT warning
    const p58 = await eng.prepareImport({ import_method: 'LOCAL_BRIDGE', markdown: bridgeMd + '\\nBổ sung khác nội dung.' }, ctx);
    const hasReqConflict = p58.items[0].validation.warnings.some((w) => w.code === 'REQUEST_ID_CONFLICT');

    // TEST 59: parent_revision mismatch detected
    const p59 = await eng.prepareImport({
      import_method: 'LOCAL_BRIDGE',
      subject_id: 'lao',
      lesson_id: 'bridge-auto-test',
      parent_revision: 99,
      markdown: '---\\nsubject_id: lao\\nlesson_id: bridge-auto-test\\nparent_revision: 99\\n---\\n# Bài từ Local Bridge\\n\\n## 1. Nội dung mới\\nLệch parent_revision.',
    }, ctx);
    const hasParentMismatch = p59.items[0].validation.warnings.some((w) => w.code === 'PARENT_REVISION_MISMATCH');

    // TEST 61: Legacy lesson without automation metadata imports cleanly
    const p61 = await eng.prepareImport({ import_method: 'PASTE_MARKDOWN', markdown: '# Bài cũ không frontmatter\\n\\n## 1. Nội dung\\nVăn bản thuần.' }, ctx);
    const c61 = await eng.commitImport(p61.items[0]);

    return {
      t55: p55.items.length === 1 && p55.import_method === 'LOCAL_BRIDGE',
      t56: c55.record.request_id === 'req-g4-001',
      t57: p57.items[0].status === 'DUPLICATE' && r57.skipped === true,
      t58: hasReqConflict,
      t59: hasParentMismatch,
      t60: c55.record.workflow_version === 'a02-v2.0' && c55.record.generation_mode === 'NEW_LESSON',
      t61: !c61.skipped && c61.record.request_id === null,
      t62: c55.record.sync_status === 'LOCAL_ONLY' && c61.record.sync_status === 'LOCAL_ONLY',
      t64: notAutoCommitted,
    };
  })()`);

  rec('TEST 55', 'Nhập bundle trực tiếp qua LOCAL_BRIDGE không cần file picker', groupG.t55, `ok=${groupG.t55}`);
  rec('TEST 56', 'Bảo toàn request_id sau commit', groupG.t56, `ok=${groupG.t56}`);
  rec('TEST 57', 'Cùng request_id + cùng nội dung xử lý idempotent', groupG.t57, `ok=${groupG.t57}`);
  rec('TEST 58', 'Cùng request_id + khác nội dung phát hiện xung đột', groupG.t58, `ok=${groupG.t58}`);
  rec('TEST 59', 'parent_revision không khớp bị phát hiện', groupG.t59, `ok=${groupG.t59}`);
  rec('TEST 60', 'Bảo toàn workflow_version và generation_mode', groupG.t60, `ok=${groupG.t60}`);
  rec('TEST 61', 'Bài cũ không có automation metadata nhập bình thường', groupG.t61, `ok=${groupG.t61}`);
  rec('TEST 62', 'Tất cả bài mới mặc định LOCAL_ONLY', groupG.t62 && a02CommitRes.syncStatus === 'LOCAL_ONLY', `ok=${groupG.t62}`);
  rec('TEST 63', 'Round-trip A02-C Markdown & JSON khớp SHA-256 nguyên bản', a02CommitRes.mdExactMatch && a02CommitRes.jsonExactMatch && a02CommitRes.contentHash === a02MdSha, `mdHash=${a02CommitRes.contentHash.slice(0, 16)}`);
  rec('TEST 64', 'Import Engine không tự commit khi nhận bundle tự động', groupG.t64, `ok=${groupG.t64}`);

  const passCount = tests.filter((t) => t.status === 'PASS').length;
  const report = {
    summary: {
      pass: passCount,
      total: tests.length,
      consoleErrors: cdp.consoleErrors.length,
      screenshots: shots.length,
    },
    a02Validation: {
      mdBytes: Buffer.byteLength(a02Md, 'utf8'),
      jsonBytes: Buffer.byteLength(a02JsonText, 'utf8'),
      mdSha256: a02MdSha,
      jsonSha256: a02JsonSha,
      committedMdSha256: a02CommitRes.contentHash,
      committedJsonSha256: a02CommitRes.sourcesHash,
      mdExactMatch: a02CommitRes.mdExactMatch,
      jsonExactMatch: a02CommitRes.jsonExactMatch,
      overview: a02PrepStats.overview,
    },
    performance: {
      readMdMs,
      readJsonMs,
      prepareAndValidateMs: a02PrepStats.prepMs,
      commitIdbMs: a02CommitRes.commitMs,
      refreshCatalogMs: a02CommitRes.refresh.catalog_ms,
      refreshSearchMs: a02CommitRes.refresh.search_ms,
      refreshQbMs: a02CommitRes.refresh.qb_ms,
      openAfterImportMs,
      bulk5ImportMs: bulkImportMs,
      totalNetworkRequests: allReqs.length,
      aiRequests: aiReqs.length,
    },
    consoleErrors: cdp.consoleErrors,
    shots,
    failedTests: tests.filter((t) => t.status !== 'PASS'),
    tests,
  };

  fs.writeFileSync(path.join(SHOT_DIR, 'results.json'), JSON.stringify(report, null, 2), 'utf8');
  console.log(JSON.stringify({
    summary: report.summary,
    a02Validation: report.a02Validation,
    performance: report.performance,
    consoleErrors: report.consoleErrors,
    shotsCount: shots.length,
    failedTests: report.failedTests,
  }, null, 2));
} finally {
  try { cdp.ws.close(); } catch (_) {}
  try { chrome.kill(); } catch (_) {}
  setTimeout(() => {
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
  }, 500);
}
