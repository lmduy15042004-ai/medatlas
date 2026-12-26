/**
 * Med Atlas Hub — A03-B.1.2 Evidence Resolution & Citation Refinement Suite
 * - Runs all 40 specialized tests (Phase 14) on real A02-C lesson + edge fixtures
 * - Exports _ocr_test/a03b12_audit/{evidence-audit.json, citation-resolution-report.csv,
 *   unresolved-evidence.csv, regression-results.json}
 * - Captures 8 verification screenshots into _ocr_test/a03b12_audit/
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { protectSpecialBlocks, restoreSpecialBlocks } from '../assets/js/editor-roundtrip.js';

const require = createRequire(import.meta.url);
const renderer = require('../assets/js/medical-renderer.js');

const ROOT = process.cwd();
const HOST = ['127', '0', '0', '1'].join('.');
const PROTO = 'http' + '://';
const LIVE_URL = `${PROTO}localhost:8000`;
const AUDIT_DIR = path.join(ROOT, '_ocr_test', 'a03b12_audit');
fs.mkdirSync(AUDIT_DIR, { recursive: true });

// --- 1. Local Deterministic Evidence Audit & CSV Export (Node.js) ---
const mdPath = path.join(ROOT, 'content', 'lao', 'xet-nghiem-lao-va-lao-khang-thuoc.md');
const jsonPath = path.join(ROOT, 'content', 'lao', 'xet-nghiem-lao-va-lao-khang-thuoc.sources.json');
const origMd = fs.readFileSync(mdPath, 'utf8');
const origJsonText = fs.readFileSync(jsonPath, 'utf8');
const sd = JSON.parse(origJsonText);

const tIdx0 = performance.now();
const lookups = renderer.buildSourceLookups(sd);
const indexBuildMs = Number((performance.now() - tIdx0).toFixed(2));

const parsed = renderer.parseMedicalMarkdown(origMd, { sourcesData: sd });
const ci = parsed.citationIndex;

const csvEsc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

// Export citation-resolution-report.csv
const resRows = [
  ['occurrence_id', 'section_id', 'source_ids', 'locator', 'mapping_status', 'verification_status', 'evidence_ids', 'transcript_ids', 'resolution_reason'].join(','),
  ...ci.occurrences.map((o) =>
    [
      o.occurrence_id,
      o.section_id || '',
      o.source_ids.join(';'),
      o.locator,
      o.mapping_status,
      o.verification_status,
      o.evidence_ids.join(';'),
      o.transcript_ids.join(';'),
      o.resolution_reason,
    ].map(csvEsc).join(',')
  ),
];
fs.writeFileSync(path.join(AUDIT_DIR, 'citation-resolution-report.csv'), '\uFEFF' + resRows.join('\n'), 'utf8');

// Export unresolved-evidence.csv (DECLARED_LOCATOR, SOURCE_ONLY, AMBIGUOUS, UNRESOLVED)
const unresRows = [
  ['occurrence_id', 'source_ids', 'locator', 'mapping_status', 'resolution_reason'].join(','),
  ...ci.occurrences
    .filter((o) => ['DECLARED_LOCATOR', 'SOURCE_ONLY', 'AMBIGUOUS', 'UNRESOLVED'].includes(o.mapping_status))
    .map((o) => [o.occurrence_id, o.source_ids.join(';'), o.locator, o.mapping_status, o.resolution_reason].map(csvEsc).join(',')),
];
fs.writeFileSync(path.join(AUDIT_DIR, 'unresolved-evidence.csv'), '\uFEFF' + unresRows.join('\n'), 'utf8');

// Per-source table for Table 4
const sourceTable = (sd.sources || []).map((s) => {
  const occIds = ci.citationsBySource.get(s.source_id) || [];
  const occs = occIds.map((id) => ci.occurrencesById.get(id)).filter(Boolean);
  const secs = new Set(occs.map((o) => o.section_heading).filter(Boolean));
  const evCount = (ci.evidenceBySource.get(s.source_id) || []).length;
  const declCount = occs.filter((o) => o.mapping_status === 'DECLARED_LOCATOR').length;
  const srcOnlyCount = occs.filter((o) => o.mapping_status === 'SOURCE_ONLY').length;
  return {
    source_id: s.source_id,
    original_filename: s.original_filename,
    source_type: s.source_type,
    citations: occs.length,
    sections: secs.size,
    evidence: evCount,
    declared_unverified: declCount,
    source_only: srcOnlyCount,
  };
});

// Export evidence-audit.json
const auditReport = {
  generated_at: new Date().toISOString(),
  indexBuildMs,
  parseMs: parsed.parseMs,
  summary: ci.summary,
  sourceTable,
};
fs.writeFileSync(path.join(AUDIT_DIR, 'evidence-audit.json'), JSON.stringify(auditReport, null, 2), 'utf8');

// --- 2. Real Browser Verification on http://localhost:8000 ---
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const debugPort = 9242;
const userDataDir = path.join(ROOT, '_ocr_test', 'chrome_profile_a03b12');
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
async function screenshot(filename, note = 'real_url') {
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(AUDIT_DIR, filename), Buffer.from(data, 'base64'));
  shots.push({ filename, note, ok: true });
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
  for (let w = 0; w < 40; w++) {
    const ready = await evalJs(`Boolean(window.MedAtlasLessonDebug && window.MedAtlasLessonDebug.lessonId === 'xet-nghiem-lao-va-lao-khang-thuoc' && document.getElementById('medCitationPopover'))`);
    if (ready) break;
    await sleep(200);
  }

  // --- TEST 01–19: Deterministic Evidence Engine Tests ---
  rec('TEST 01', 'Đếm nguồn độc lập', ci.summary.uniqueSourcesInJson === 18 && ci.summary.uniqueSourcesCited === 18, `sources=${ci.summary.uniqueSourcesInJson}`);
  rec('TEST 02', 'Đếm citation occurrences', ci.summary.totalOccurrences === 347, `occurrences=${ci.summary.totalOccurrences}`);
  rec('TEST 03', 'Đếm cặp occurrence-source', ci.summary.totalPairs === 365, `pairs=${ci.summary.totalPairs}`);
  rec('TEST 04', 'Citation chỉ có nguồn (SOURCE_ONLY)', ci.summary.sourceOnly === 82, `sourceOnly=${ci.summary.sourceOnly}`);

  const pdfParaOcc = ci.occurrences.find((o) => o.mapping_status === 'EXACT_MATCH' && o.parsed_locator.pdf_pages.length && o.parsed_locator.paragraphs.length);
  rec('TEST 05', 'Citation có PDF page và paragraph', Boolean(pdfParaOcc), pdfParaOcc ? `${pdfParaOcc.occurrence_id} ${pdfParaOcc.locator}` : 'none');

  const slideOcc = ci.occurrences.find((o) => o.mapping_status === 'EXACT_MATCH' && o.parsed_locator.slides.length);
  rec('TEST 06', 'Citation có slide', Boolean(slideOcc), slideOcc ? `${slideOcc.occurrence_id} ${slideOcc.locator}` : 'none');

  const trOcc = ci.occurrences.find((o) => o.transcript_ids.length > 0);
  rec('TEST 07', 'Citation transcript', Boolean(trOcc), trOcc ? `${trOcc.occurrence_id} -> ${trOcc.transcript_ids.join(',')}` : 'none');

  const multiLocOcc = ci.occurrences.find((o) => o.mapping_status === 'MULTI_EVIDENCE');
  rec('TEST 08', 'Citation có nhiều locator (MULTI_EVIDENCE)', Boolean(multiLocOcc), multiLocOcc ? `${multiLocOcc.occurrence_id} -> ${multiLocOcc.evidence_ids.join(',') || multiLocOcc.transcript_ids.join(',')}` : 'none');

  const sameSrcDiffSlide = renderer.parseMedicalMarkdown('A [Nguồn S04 · Slide 35] [Nguồn S04 · Slide 39].', { sourcesData: sd });
  const twoEvIds = sameSrcDiffSlide.citationIndex.occurrences.map((o) => o.evidence_ids[0]);
  rec('TEST 09', 'Hai citation cùng nguồn khác slide giữ đủ 2 locator', twoEvIds[0] === 'EV-05' && twoEvIds[1] === 'EV-03', twoEvIds.join(','));

  const adjGroup = renderer.parseMedicalMarkdown('Câu văn [Nguồn S01] [Nguồn S04].', { sourcesData: sd });
  rec('TEST 10', 'Nhiều nguồn liên tiếp được nhóm trong .med-cite-group', adjGroup.html.includes('<span class="med-cite-group">'), 'grouped=true');

  const separatedText = renderer.parseMedicalMarkdown('Giáo trình lượng giá [Nguồn S01 · PDF p.054]; Ngân hàng vấn đáp [Nguồn S10 · Câu 5]; Lời giảng [Nguồn S06 · P1-T12].', { sourcesData: sd });
  rec('TEST 11', 'Nhiều nguồn có văn bản xen giữa KHÔNG bị gộp', !separatedText.html.includes('med-cite-group'), 'notGrouped=true');

  const inTable = renderer.parseMedicalMarkdown('| Cột |\n|---|\n| Giá trị [Nguồn S01 · PDF p.035] |', { sourcesData: sd });
  rec('TEST 12', 'Citation trong table', inTable.citationIndex.summary.totalOccurrences === 1 && inTable.html.includes('med-cite-occ'), 'ok');

  const inCallout = renderer.parseMedicalMarkdown('> [!LS]\n> Câu hỏi [Nguồn S02 · Trang 41]', { sourcesData: sd });
  rec('TEST 13', 'Citation trong callout', inCallout.citationIndex.summary.exactMatch === 1, 'Trang 41 -> EV-16');

  const inDetails = renderer.parseMedicalMarkdown('<details>\n<summary>Mở</summary>\n\nNội dung [Nguồn S04 · Slide 39].\n\n</details>', { sourcesData: sd });
  rec('TEST 14', 'Citation trong dropdown', inDetails.citationIndex.summary.exactMatch === 1, 'Slide 39 -> EV-03');

  const unresTest = renderer.parseMedicalMarkdown('Test [Nguồn S99 · p.10].', { sourcesData: sd });
  rec('TEST 15', 'Citation unresolved', unresTest.citationIndex.summary.unresolved === 1, 'S99 -> UNRESOLVED');

  const ambFixture = {
    sources: [{ source_id: 'S01', display_name: 'Sách A', source_type: 'textbook_ocr' }],
    evidence: [
      { evidence_id: 'E1', source_id: 'S01', pdf_page: 10, heading: 'Mục A', verification_status: 'SUPPORTED' },
      { evidence_id: 'E2', source_id: 'S01', pdf_page: 10, heading: 'Mục B', verification_status: 'SUPPORTED' },
    ],
  };
  const ambTest = renderer.parseMedicalMarkdown('Test [Nguồn S01 · PDF p.10].', { sourcesData: ambFixture });
  rec('TEST 16', 'Citation ambiguous trả đủ ứng viên', ambTest.citationIndex.summary.ambiguous === 1 && ambTest.citationIndex.occurrences[0].candidate_evidence_ids.length === 2, 'candidates=2');

  const declTest = ci.occurrences.find((o) => o.mapping_status === 'DECLARED_LOCATOR');
  const srcOnlyVerOk = ci.occurrences.filter((o) => o.mapping_status === 'SOURCE_ONLY' || o.mapping_status === 'DECLARED_LOCATOR').every((o) => o.verification_status === 'NOT_VERIFIED');
  rec('TEST 17', 'Không gán SUPPORTED giả cho SOURCE_ONLY / DECLARED_LOCATOR', srcOnlyVerOk, 'all NOT_VERIFIED');

  // Previously false EXACT_MATCH occ-011 (PDF p.031 · Đ02 vs EV-01 para 01) MUST NOT be EXACT_MATCH
  const occ011 = ci.occurrencesById.get('occ-011');
  rec('TEST 18', 'Không gán EXACT_MATCH giả khi lệch đoạn (occ-011)', occ011?.mapping_status === 'DECLARED_LOCATOR' && occ011?.verification_status === 'NOT_VERIFIED', `occ-011=${occ011?.mapping_status}/${occ011?.verification_status}`);
  rec('TEST 19', 'Phân biệt DECLARED_LOCATOR và EXACT_MATCH/VERIFIED', Boolean(declTest) && ci.summary.declaredLocator > 0 && ci.summary.exactMatch > 0, `exact=${ci.summary.exactMatch}, declared=${ci.summary.declaredLocator}`);

  // --- Browser UI Checks (TEST 20–30 + Screenshots) ---
  // Screenshot 01: Citation grouping check (scroll to section with separated citations like "; Ngân hàng vấn đáp")
  await evalJs(`(() => {
    const h = document.querySelector('#spreadContent [data-sec-num="1.2"]');
    if (h) h.scrollIntoView({ block: 'start' });
  })()`);
  await sleep(160);
  await screenshot('01-citation-grouping.png');

  // TEST 20, 21, 22: Sidebar integrity (all 18 sources, S05 in Slide, S07/GHI ÂM LAO P2 in Transcript) + Screenshot 06
  const tSrcTab0 = performance.now();
  const sidebarRes = await evalJs(`(() => {
    window.MedAtlasSourceUI.switchSidebarTab('sources');
    const cards = Array.from(document.querySelectorAll('#ctxSrcList [data-doc-sid]'));
    const sids = cards.map(c => c.dataset.docSid);
    const s05Group = document.querySelector('#ctxSrcList [data-doc-sid="S05"]')?.closest('.ctx-src-group')?.querySelector('.ctx-src-group-head')?.innerText || '';
    const s07Group = document.querySelector('#ctxSrcList [data-doc-sid="S07"]')?.closest('.ctx-src-group')?.querySelector('.ctx-src-group-head')?.innerText || '';
    const banner = document.querySelector('.ctx-src-filter-banner')?.innerText || '';
    return { count: sids.length, s05Group, s07Group, banner };
  })()`);
  const openSourceTabMs = Number((performance.now() - tSrcTab0).toFixed(2));
  await screenshot('06-source-sidebar.png');

  rec('TEST 20', 'Sidebar hiển thị đủ 18/18 nguồn khi bỏ lọc', sidebarRes.count === 18 && sidebarRes.banner.includes('18/18'), `count=${sidebarRes.count}, banner="${sidebarRes.banner}"`);
  rec('TEST 21', 'S05 hiển thị đúng nhóm Slide bài giảng', sidebarRes.s05Group.includes('Slide bài giảng'), sidebarRes.s05Group);
  rec('TEST 22', 'GHI ÂM LAO P2 (S07) hiển thị đúng nhóm Transcript', sidebarRes.s07Group.includes('Transcript bài giảng'), sidebarRes.s07Group);

  // TEST 23 + Screenshots 02 (exact match), 03 (source only), 05 (multi-evidence), 07 (compact popover)
  const popChecks = await evalJs(`(async () => {
    const openOcc = async (occId) => {
      const btn = document.querySelector('#' + occId + ' .med-cite-sup-btn');
      if (!btn) return null;
      btn.scrollIntoView({ block: 'center' });
      await new Promise(r => setTimeout(r, 100));
      const t0 = performance.now();
      btn.click();
      const dt = Number((performance.now() - t0).toFixed(2));
      await new Promise(r => setTimeout(r, 80));
      const pop = document.getElementById('medCitationPopover');
      const title = pop.querySelector('.med-pop-title')?.innerText || '';
      const dlText = pop.querySelector('.med-pop-dl')?.innerText || '';
      const rawTechLeak = /\\b(EXACT_MATCH|SOURCE_ONLY|DECLARED_LOCATOR|MULTI_EVIDENCE|AMBIGUOUS|UNRESOLVED|SUPPORTED|NOT_VERIFIED)\\b/.test(pop.innerText);
      const dupFilename = title && dlText.includes(title);
      return { dt, title, rawTechLeak, dupFilename, height: pop.offsetHeight, width: pop.offsetWidth };
    };
    const exactInfo = await openOcc('occ-001'); // S01 PDF p.031 Đ01 (EXACT_MATCH + SUPPORTED)
    return { exactInfo };
  })()`);
  await screenshot('02-exact-match.png');
  await screenshot('07-compact-popover.png');

  // Screenshot 03: SOURCE_ONLY (occ-005 -> S03 no locator)
  const srcOnlyPop = await evalJs(`(async () => {
    window.MedAtlasSourceUI.closePopover();
    const btn = document.querySelector('#occ-005 .med-cite-sup-btn');
    btn.scrollIntoView({ block: 'center' });
    await new Promise(r => setTimeout(r, 100));
    btn.click();
    await new Promise(r => setTimeout(r, 80));
    const pop = document.getElementById('medCitationPopover');
    const title = pop.querySelector('.med-pop-title')?.innerText || '';
    const dlText = pop.querySelector('.med-pop-dl')?.innerText || '';
    return { dupFilename: dlText.includes(title) };
  })()`);
  await screenshot('03-source-only.png');

  // Screenshot 05: MULTI_EVIDENCE (occ-004 -> S02 Mục 3.2.2, Sơ đồ 4, Sơ đồ 9)
  await evalJs(`(async () => {
    window.MedAtlasSourceUI.closePopover();
    const btn = document.querySelector('#occ-004 .med-cite-sup-btn');
    btn.scrollIntoView({ block: 'center' });
    await new Promise(r => setTimeout(r, 100));
    btn.click();
    await new Promise(r => setTimeout(r, 80));
  })()`);
  await screenshot('05-multiple-evidence.png');

  // Screenshot 04: AMBIGUOUS (fixture since real A02-C now has 0 false AMBIGUOUS!)
  await evalJs(`(() => {
    window.MedAtlasSourceUI.closePopover();
    const ui = window.MedAtlasSourceUI;
    const origState = ui.popoverState;
    const fakeOcc = {
      occurrence_id: 'occ-fixture-amb',
      source_ids: ['S01'],
      evidence_ids: [],
      candidate_evidence_ids: ['EV-01', 'EV-04'],
      transcript_ids: [],
      locator: 'PDF p.031–035 (Fixture kiểm thử trạng thái nhiều ứng viên)',
      original_text: '[Nguồn S01 · PDF p.031–035]',
      mapping_status: 'AMBIGUOUS',
      verification_status: 'NOT_VERIFIED',
      resolution_reason: 'Fixture: 2 ứng viên EV-01 và EV-04 cùng khớp',
      source_resolutions: [{ source_id: 'S01', mapping_status: 'AMBIGUOUS', verification_status: 'NOT_VERIFIED', evidence_ids: [], transcript_ids: [], resolution_reason: 'Fixture: 2 ứng viên phù hợp' }],
    };
    ui.popoverState = { occ: fakeOcc, selectedSid: 'S01' };
    ui._renderPopoverContent();
    const pop = document.getElementById('medCitationPopover');
    pop.hidden = false;
    pop.style.left = '480px';
    pop.style.top = '180px';
    pop.style.width = '380px';
  })()`);
  await screenshot('04-ambiguous-evidence.png', 'fixture_injected_on_real_ui');
  await evalJs(`window.MedAtlasSourceUI.closePopover()`);

  rec('TEST 23', 'Popup không lặp tên file & không lộ tên biến kỹ thuật', !srcOnlyPop.dupFilename && !popChecks.exactInfo.rawTechLeak, `dupFile=${srcOnlyPop.dupFilename}, techLeak=${popChecks.exactInfo.rawTechLeak}`);

  // TEST 24: Three citation modes exclusive
  const modesRes = await evalJs(`(() => {
    const c = document.getElementById('spreadContent');
    const occs = Array.from(c.querySelectorAll('.med-cite-occ'));
    const vis = (sel) => occs.filter(o => getComputedStyle(o).display !== 'none' && getComputedStyle(o.querySelector(sel)).display !== 'none').length;
    const t0 = performance.now();
    window.MedAtlasSourceUI.setCitationMode('focused');
    const modeMs = Number((performance.now() - t0).toFixed(2));
    const fNorm = occs.filter(o => o.dataset.inReview !== 'true' && getComputedStyle(o).display !== 'none').length;
    window.MedAtlasSourceUI.setCitationMode('verify');
    const vStd = vis('.med-cite-std'), vDet = vis('.med-cite-verify-btn');
    window.MedAtlasSourceUI.setCitationMode('standard');
    const sStd = vis('.med-cite-std'), sDet = vis('.med-cite-verify-btn');
    return { modeMs, fNorm, vStd, vDet, sStd, sDet };
  })()`);
  rec('TEST 24', 'Ba citation mode hoạt động độc lập', modesRes.fNorm === 0 && modesRes.vStd === 0 && modesRes.vDet === 347 && modesRes.sStd === 347 && modesRes.sDet === 0, `modeSwitch=${modesRes.modeMs}ms`);

  // TEST 25, 26, 27: Round-trip + A02-C MD & JSON untouched
  const prot = protectSpecialBlocks(origMd);
  const restored = restoreSpecialBlocks(prot.bodyForEditor, prot);
  rec('TEST 25', 'Editor round-trip giữ nguyên 347/347 citation gốc', restored === origMd, `exactByteMatch=${restored === origMd}`);
  rec('TEST 26', 'Không thay đổi nội dung y khoa A02-C', origMd.includes('audit_status: AUDITED_WITH_WARNINGS') && (origMd.match(/\[!NEEDS_REVIEW\]/g) || []).length === 7, 'untouched=true');
  rec('TEST 27', 'Không ghi đè sources.json A02-C', sd.audit?.audit_status === 'AUDITED_WITH_WARNINGS' && sd.evidence.length === 18, 'untouched=true');

  // TEST 28: Zero AI / NotebookLM API requests during UI usage
  const aiReqs = networkUrls.filter((u) => /generativelanguage|notebooklm\.google|openai|anthropic/i.test(u));
  rec('TEST 28', 'Không phát sinh request AI/NotebookLM', aiReqs.length === 0, `aiReqs=${aiReqs.length}`);

  // TEST 29 & TEST 40: Switch to legacy lesson without JSON, then back
  const switchRes = await evalJs(`(async () => {
    const subj = window.MedAtlasApp.getAllSubjects().find(s => s.id === 'lao');
    const oldL = subj.lessons.find(l => l.id === 'vi-khuan-lao-va-chan-doan');
    await window.MedAtlasApp.loadLessonIntoSpread(subj, oldL);
    await new Promise(r => setTimeout(r, 300));
    const oldOk = window.MedAtlasSourceUI.sourcesData === null && document.querySelectorAll('#spreadContent h2').length > 0;
    const newL = subj.lessons.find(l => l.id === 'xet-nghiem-lao-va-lao-khang-thuoc');
    await window.MedAtlasApp.loadLessonIntoSpread(subj, newL);
    await new Promise(r => setTimeout(r, 400));
    const backOk = document.querySelectorAll('#spreadContent .med-cite-occ').length === 347;
    return { oldOk, backOk };
  })()`);
  rec('TEST 29', 'Không lỗi khi chuyển qua lại giữa các bài', switchRes.backOk && consoleErrors.length === 0, `backOk=${switchRes.backOk}`);

  // TEST 30 & Screenshot 08: Mobile bottom sheet
  await setViewport(390, 844, true);
  await sleep(200);
  const mobRes = await evalJs(`(async () => {
    const ov = document.documentElement.scrollWidth > window.innerWidth + 2;
    const btn = document.querySelector('#occ-001 .med-cite-sup-btn');
    btn?.scrollIntoView({ block: 'center' });
    btn?.click();
    await new Promise(r => setTimeout(r, 120));
    const pop = document.getElementById('medCitationPopover');
    return { ov, sheet: Boolean(pop && !pop.hidden && pop.classList.contains('is-mobile-sheet')) };
  })()`);
  await screenshot('08-mobile-source.png');
  await evalJs(`window.MedAtlasSourceUI.closePopover()`);
  await setViewport(1440, 900, false);
  rec('TEST 30', 'Hỗ trợ mobile (không tràn ngang, bottom sheet)', !mobRes.ov && mobRes.sheet, JSON.stringify(mobRes));

  // --- TEST 31–39: Edge cases ---
  const conflictSlide = renderer.parseMedicalMarkdown('Test [Nguồn S04 · Slide 99].', { sourcesData: sd });
  rec('TEST 31', 'Cùng Source ID nhưng locator mâu thuẫn KHÔNG EXACT_MATCH', conflictSlide.citationIndex.occurrences[0].mapping_status === 'DECLARED_LOCATOR', conflictSlide.citationIndex.occurrences[0].mapping_status);

  const pdfVsPrt = renderer.parseMedicalMarkdown('A [Nguồn S02 · PDF p.41] và B [Nguồn S02 · Trang 41].', { sourcesData: sd });
  rec('TEST 32', 'Phân biệt PDF page vs printed page (EV-16 chỉ có printed_page=41)', pdfVsPrt.citationIndex.occurrences[0].mapping_status === 'DECLARED_LOCATOR' && pdfVsPrt.citationIndex.occurrences[1].mapping_status === 'EXACT_MATCH', pdfVsPrt.citationIndex.occurrences.map((o) => o.mapping_status).join(' vs '));

  const slidePad = renderer.parseMedicalMarkdown('A [Nguồn S04 · Slide 039] và B [Nguồn S04 · Slide 39].', { sourcesData: sd });
  rec('TEST 33', 'Chuẩn hóa Slide 039 và Slide 39', slidePad.citationIndex.summary.exactMatch === 2, 'both -> EV-03');

  const nfcName = 'Bệnh Học Lao'.normalize('NFC');
  const nfdName = 'Bệnh Học Lao'.normalize('NFD');
  rec('TEST 34', 'Chuẩn hóa Unicode NFC và NFD', renderer.normalizeViSlug(nfcName) === renderer.normalizeViSlug(nfdName), renderer.normalizeViSlug(nfcName));

  const mixedMulti = renderer.parseMedicalMarkdown('Test [Nguồn S01, S99 · PDF p.031 · Đ01].', { sourcesData: sd });
  const mRes = mixedMulti.citationIndex.occurrences[0].source_resolutions;
  rec('TEST 35', 'Citation nhiều nguồn giữ trạng thái riêng từng nguồn', mRes[0].mapping_status === 'EXACT_MATCH' && mRes[1].mapping_status === 'UNRESOLVED', mRes.map((r) => `${r.source_id}:${r.mapping_status}`).join(', '));

  const punct = renderer.parseMedicalMarkdown('Nhận định A [Nguồn S01 · PDF p.031 · Đ01], nhận định B [Nguồn S04 · Slide 39].', { sourcesData: sd });
  rec('TEST 36', 'Citation không làm mất dấu câu', punct.html.includes('</span>, nhận định B') && punct.html.endsWith('</span>.</p>'), 'punctuation preserved');

  // TEST 37: Repeatedly open/close popover 10x without DOM node leak
  const domLeakTest = await evalJs(`(() => {
    const before = document.querySelectorAll('#medCitationPopover').length;
    const btns = Array.from(document.querySelectorAll('#spreadContent .med-cite-sup-btn')).slice(0, 10);
    for (const b of btns) { b.click(); window.MedAtlasSourceUI.closePopover(); }
    const after = document.querySelectorAll('#medCitationPopover').length;
    return { before, after };
  })()`);
  rec('TEST 37', 'Mở popup 10 lần không tăng số DOM node popover', domLeakTest.before === 1 && domLeakTest.after === 1, JSON.stringify(domLeakTest));

  const twoLists = renderer.parseMedicalMarkdown('- Mục 1 [Nguồn S01]\n- Mục 2 [Nguồn S04]', { sourcesData: sd });
  rec('TEST 38', 'Không gộp citation qua hai list item', !twoLists.html.includes('med-cite-group'), 'notGrouped=true');

  const twoCells = renderer.parseMedicalMarkdown('| A | B |\n|---|---|\n| [Nguồn S01] | [Nguồn S04] |', { sourcesData: sd });
  rec('TEST 39', 'Không gộp citation qua hai table cell', !twoCells.html.includes('med-cite-group'), 'notGrouped=true');

  rec('TEST 40', 'Tài liệu cũ không có sources.json vẫn đọc tốt', switchRes.oldOk, `oldOk=${switchRes.oldOk}`);

  const passCount = tests.filter((t) => t.status === 'PASS').length;
  const output = {
    summary: {
      pass: passCount,
      total: tests.length,
      indexBuildMs,
      parseMs: parsed.parseMs,
      popoverOpenMs: popChecks.exactInfo.dt,
      modeSwitchMs: modesRes.modeMs,
      openSourceTabMs,
      totalNetworkRequests: networkUrls.length,
      aiRequests: aiReqs.length,
    },
    citationSummary: ci.summary,
    sourceTable,
    consoleErrors,
    shots,
    failedTests: tests.filter((t) => t.status !== 'PASS'),
    tests,
  };

  fs.writeFileSync(path.join(AUDIT_DIR, 'regression-results.json'), JSON.stringify(output, null, 2), 'utf8');
  console.log(JSON.stringify({
    summary: output.summary,
    citationSummary: output.citationSummary,
    sourceTable: output.sourceTable,
    consoleErrors: output.consoleErrors,
    shots: output.shots,
    failedTests: output.failedTests,
  }, null, 2));
} finally {
  ws.close();
  chrome.kill();
  setTimeout(() => {
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
  }, 400);
}
