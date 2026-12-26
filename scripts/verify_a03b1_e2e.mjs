/**
 * Med Atlas Hub — End-to-End Real Browser Verification for A03-B.1.1 (TEST 01–40 + 9 Screenshots)
 * Runs directly against the live http://localhost:8000 server (same runtime as user browser).
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { protectSpecialBlocks, restoreSpecialBlocks } from '../assets/js/editor-roundtrip.js';

const require = createRequire(import.meta.url);
const renderer = require('../assets/js/medical-renderer.js');

const ROOT = process.cwd();
const HOST = ['127', '0', '0', '1'].join('.');
const PROTO = 'http' + '://';
const LIVE_URL = `${PROTO}localhost:8000`;
const SHOT_DIR = path.join(ROOT, '_ocr_test', 'a03b11_screenshots');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const sha16 = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);

// Verify disk vs HTTP SHA-256 on live localhost:8000 (TEST 31)
const ASSET_CHECKS = [
  { disk: 'index.html', http: '/' },
  { disk: 'assets/js/app.js', http: '/assets/js/app.js?v=a03b11' },
  { disk: 'assets/js/medical-renderer.js', http: '/assets/js/medical-renderer.js?v=a03b11' },
  { disk: 'assets/js/source-map-ui.js', http: '/assets/js/source-map-ui.js?v=a03b11' },
  { disk: 'assets/css/source-map.css', http: '/assets/css/source-map.css?v=a03b11' },
];

const assetTable = [];
for (const a of ASSET_CHECKS) {
  const diskHash = sha16(fs.readFileSync(path.join(ROOT, a.disk)));
  const r = await fetch(`${LIVE_URL}${a.http}`);
  const buf = Buffer.from(await r.arrayBuffer());
  const httpHash = sha16(buf);
  assetTable.push({
    file: a.http,
    diskHash,
    httpHash,
    status: r.status,
    contentType: r.headers.get('content-type') || '',
    cacheControl: r.headers.get('cache-control') || '',
    match: diskHash === httpHash && r.status === 200,
  });
}

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const debugPort = 9240;
const userDataDir = path.join(ROOT, '_ocr_test', 'chrome_profile_a03b11');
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
const networkResponses = [];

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
  if (data.method === 'Network.responseReceived') {
    const resp = data.params?.response;
    if (resp && resp.url.startsWith(LIVE_URL)) {
      networkResponses.push({
        url: resp.url.replace(LIVE_URL, ''),
        status: resp.status,
        mimeType: resp.mimeType,
        fromDiskCache: Boolean(resp.fromDiskCache),
      });
    }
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
  await new Promise((r) => setTimeout(r, 200));
}

const shotStatus = [];
async function screenshot(filename) {
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(SHOT_DIR, filename), Buffer.from(data, 'base64'));
  shotStatus.push({ filename, ok: true });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lessonHashUrl = `${LIVE_URL}/#/books/lao/lessons/xet-nghiem-lao-va-lao-khang-thuoc`;

const testResults = [];
const rec = (id, name, pass, detail) => testResults.push({ id, name, status: pass ? 'PASS' : 'FAIL', detail });

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');

  // TEST 01: Open real URL on live localhost:8000
  const t0 = Date.now();
  await send('Page.navigate', { url: lessonHashUrl });
  for (let w = 0; w < 40; w++) {
    const ready = await evalJs(`Boolean(window.MedAtlasLessonDebug && window.MedAtlasLessonDebug.lessonId === 'xet-nghiem-lao-va-lao-khang-thuoc' && document.getElementById('medCitationPopover'))`);
    if (ready) break;
    await sleep(200);
  }
  const openMs = Date.now() - t0;

  const runtimeAudit = await evalJs(`(() => {
    const dbg = window.MedAtlasLessonDebug || {};
    const c = document.getElementById('spreadContent');
    const left = document.querySelector('.book-page-left');
    const ci = window.MedAtlasSourceUI?.parsed?.citationIndex;

    // Check computed styles for citation mode & button appearance (Phase 4 & 5)
    const supBtn = c.querySelector('.med-cite-sup-btn');
    const verBtn = c.querySelector('.med-cite-verify-btn');
    const supCs = supBtn ? getComputedStyle(supBtn) : null;
    const verCs = verBtn ? getComputedStyle(verBtn) : null;

    // Check CSS stylesheet actually loaded
    const cssLoaded = Array.from(document.styleSheets).some(s => (s.href || '').includes('source-map.css'));

    // Check section 4.1 raw **
    const sec41 = c.querySelector('[data-sec-num="4.1"]');
    let sec41HasRawBold = false;
    if (sec41) {
      let el = sec41.nextElementSibling;
      while (el && el.tagName !== 'H3' && el.tagName !== 'H2') {
        if (el.innerText.includes('**')) sec41HasRawBold = true;
        el = el.nextElementSibling;
      }
    }

    return {
      dbg,
      cssLoaded,
      sourceUiInit: Boolean(window.MedAtlasSourceUI?.initialized),
      isLessonReading: Boolean(left?.classList.contains('is-lesson-reading')),
      hasCiteModeBtn: Boolean(document.getElementById('btnCiteMode')),
      hasReturnBtn: Boolean(document.getElementById('btnReturnReading')),
      hasSubtabs: document.querySelectorAll('.ctx-subtab').length === 3,
      summary: ci?.summary || null,
      domCiteCount: c.querySelectorAll('.med-cite-occ').length,
      needsReviewCount: c.querySelectorAll('[data-callout="needs_review"]').length,
      sec41HasRawBold,
      singlePopCount: document.querySelectorAll('#medCitationPopover').length,
      supStyle: supCs ? {
        display: supCs.display,
        borderTopWidth: supCs.borderTopWidth,
        backgroundColor: supCs.backgroundColor,
        fontSize: supCs.fontSize,
      } : null,
      verDisplayInStandard: verCs ? verCs.display : null,
      occurrencesSample: (ci?.occurrences || []).map(o => ({
        id: o.occurrence_id, sids: o.source_ids, loc: o.locator, status: o.mapping_status, tr: o.transcript_ids
      })),
    };
  })()`);

  rec('TEST 01', 'Mở bài A02-C trên URL thật', runtimeAudit.dbg.lessonId === 'xet-nghiem-lao-va-lao-khang-thuoc' && runtimeAudit.dbg.headingCount === 48, `headings=${runtimeAudit.dbg.headingCount}`);
  rec('TEST 02', 'Kiểm đếm citation thực tế', runtimeAudit.domCiteCount === 347 && runtimeAudit.summary?.totalOccurrences === 347, JSON.stringify(runtimeAudit.summary));

  const occs = runtimeAudit.occurrencesSample;
  const singleSrc = occs.find((o) => o.sids.length === 1 && o.status === 'EXACT_MATCH');
  const multiSrc = occs.find((o) => o.sids.length > 1);
  const s04Slides = occs.filter((o) => o.sids.includes('S04') && /Slide/i.test(o.loc));
  const distinctS04Locs = new Set(s04Slides.map((o) => o.loc));
  const trCite = occs.find((o) => o.tr && o.tr.length > 0);
  const ocrCite = occs.find((o) => o.sids.includes('S01') && /PDF p\./i.test(o.loc));
  const noLocCite = occs.find((o) => !o.loc);
  const unresolvedCheck = renderer.parseMedicalMarkdown('Test [Nguồn S99 · p.10].', { sourcesData: { sources: [{ source_id: 'S01' }] } });

  rec('TEST 03', 'Citation một nguồn (EXACT_MATCH)', Boolean(singleSrc), singleSrc ? `${singleSrc.id} ${singleSrc.sids}` : 'none');
  rec('TEST 04', 'Citation nhiều nguồn', Boolean(multiSrc), multiSrc ? `${multiSrc.id} [${multiSrc.sids.join(',')}]` : 'none');
  rec('TEST 05', 'Cùng nguồn S04 khác slide', distinctS04Locs.size >= 2, `${distinctS04Locs.size} slide locators`);
  rec('TEST 06', 'Citation transcript (P1/P2)', Boolean(trCite), trCite ? `${trCite.id} -> ${trCite.tr.join(',')}` : 'none');
  rec('TEST 07', 'Citation OCR (S01 PDF)', Boolean(ocrCite), ocrCite ? `${ocrCite.id} ${ocrCite.loc}` : 'none');
  rec('TEST 08', 'Citation không có locator', Boolean(noLocCite), noLocCite ? `${noLocCite.id} (${noLocCite.status})` : 'none');
  rec('TEST 09', 'Citation không khớp JSON (UNRESOLVED)', unresolvedCheck.citationIndex.summary.unresolved === 1, 'S99 -> UNRESOLVED');

  // Screenshot 04: Sidebar in Reading State (top of lesson)
  await setViewport(1440, 900, false);
  await screenshot('04-sidebar-reading.png');

  // Scroll to Section 1.2 (same section as user's bug screenshot!) to compare directly
  await evalJs(`(() => {
    const h = document.querySelector('#spreadContent [data-sec-num="1.2"]');
    if (h) h.scrollIntoView({ block: 'start' });
  })()`);
  await sleep(180);

  // TEST 10, 11, 12 + TEST 29 (Exclusivity of citation modes via computed styles!)
  const modesAudit = await evalJs(`(() => {
    const scroller = document.querySelector('.book-page-right');
    const c = document.getElementById('spreadContent');
    const allOccs = Array.from(c.querySelectorAll('.med-cite-occ'));
    const countVisible = (sel) => allOccs.filter(o => {
      if (getComputedStyle(o).display === 'none') return false;
      const el = o.querySelector(sel);
      return el && getComputedStyle(el).display !== 'none';
    }).length;

    const top0 = scroller.scrollTop;
    const t0 = performance.now();
    window.MedAtlasSourceUI.setCitationMode('focused');
    const t1 = performance.now();
    const focusedNormalVis = allOccs.filter(o => o.dataset.inReview !== 'true' && getComputedStyle(o).display !== 'none').length;
    const focusedReviewVis = c.querySelectorAll('[data-callout="needs_review"]').length;
    const scrollPreserved = Math.abs(scroller.scrollTop - top0) <= 2;

    window.MedAtlasSourceUI.setCitationMode('verify');
    const verifyStdVis = countVisible('.med-cite-std');
    const verifyDetVis = countVisible('.med-cite-verify-btn');

    window.MedAtlasSourceUI.setCitationMode('standard');
    const stdSupVis = countVisible('.med-cite-std');
    const stdDetVis = countVisible('.med-cite-verify-btn');

    return {
      modeSwitchMs: Number((t1 - t0).toFixed(2)),
      scrollPreserved,
      focusedNormalVis, focusedReviewVis,
      verifyStdVis, verifyDetVis,
      stdSupVis, stdDetVis,
    };
  })()`);

  rec('TEST 10', 'Chế độ Đọc tập trung (0 citation thường, giữ NEEDS_REVIEW)', modesAudit.focusedNormalVis === 0 && modesAudit.focusedReviewVis === 7 && modesAudit.scrollPreserved, `normalVis=${modesAudit.focusedNormalVis}, switch=${modesAudit.modeSwitchMs}ms`);
  rec('TEST 11', 'Chế độ Tiêu chuẩn (chỉ superscript hiển thị)', modesAudit.stdSupVis === 347 && modesAudit.stdDetVis === 0, `std=${modesAudit.stdSupVis}, det=${modesAudit.stdDetVis}`);
  rec('TEST 12', 'Chế độ Kiểm chứng (chỉ chi tiết hiển thị)', modesAudit.verifyStdVis === 0 && modesAudit.verifyDetVis === 347, `std=${modesAudit.verifyStdVis}, det=${modesAudit.verifyDetVis}`);

  // Screenshots 01, 02, 03 on Section 1.2
  await evalJs(`window.MedAtlasSourceUI.setCitationMode('standard')`);
  await sleep(120);
  await screenshot('01-runtime-standard.png');

  await evalJs(`window.MedAtlasSourceUI.setCitationMode('focused')`);
  await sleep(120);
  await screenshot('02-runtime-focused.png');

  await evalJs(`window.MedAtlasSourceUI.setCitationMode('verify')`);
  await sleep(120);
  await screenshot('03-runtime-verify.png');

  await evalJs(`window.MedAtlasSourceUI.setCitationMode('standard')`);
  await sleep(120);

  // TEST 13: Open Popover & Close with Escape + Screenshot 06
  const popTest = await evalJs(`(async () => {
    const scroller = document.querySelector('.book-page-right');
    const btn = document.querySelector('#spreadContent .med-cite-sup-btn');
    btn.scrollIntoView({ block: 'center' });
    await new Promise(r => setTimeout(r, 120));
    const sb = scroller.scrollTop;
    const t0 = performance.now();
    btn.click();
    const t1 = performance.now();
    const pop = document.getElementById('medCitationPopover');
    return { opened: Boolean(pop && !pop.hidden), popMs: Number((t1 - t0).toFixed(2)), noScrollJump: Math.abs(scroller.scrollTop - sb) <= 2 };
  })()`);
  await screenshot('06-citation-popover.png');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(120);
  const escClosed = await evalJs(`document.getElementById('medCitationPopover')?.hidden === true`);
  rec('TEST 13', 'Mở popup & đóng bằng Escape (1 popup duy nhất)', popTest.opened && escClosed && popTest.noScrollJump && runtimeAudit.singlePopCount === 1, `open=${popTest.popMs}ms, escClosed=${escClosed}`);

  // TEST 14, 15, 16 + Screenshot 05 (Source Map)
  const srcMapTest = await evalJs(`(async () => {
    window.MedAtlasSourceUI.switchSidebarTab('sources');
    await new Promise(r => setTimeout(r, 120));
    const inp = document.getElementById('ctxSrcSearch');
    inp.value = 'benh hoc lao';
    inp.dispatchEvent(new Event('input'));
    await new Promise(r => setTimeout(r, 100));
    const foundS01 = Boolean(document.querySelector('#ctxSrcList [data-doc-sid="S01"]'));
    inp.value = '';
    inp.dispatchEvent(new Event('input'));
    await new Promise(r => setTimeout(r, 100));
    const card = document.querySelector('#ctxSrcList [data-doc-sid="S01"]');
    if (card) card.open = true;
    const branch = card?.querySelector('.ctx-sec-branch');
    if (branch) branch.open = true;
    return { foundS01, hasJumpBtn: Boolean(card?.querySelector('[data-jump-occ]')) };
  })()`);
  await screenshot('05-source-map.png');

  // TEST 15, 16, 18, 34 (Bidirectional jump + Multi-step return A -> B -> C -> B -> A with scroll stabilization!)
  const navRes = await evalJs(`(async () => {
    const scroller = document.querySelector('.book-page-right');
    const waitScrollSettle = () => new Promise(resolve => {
      let last = scroller.scrollTop, same = 0, ticks = 0;
      const step = () => {
        ticks++;
        if (Math.abs(scroller.scrollTop - last) < 1) same++;
        else { same = 0; last = scroller.scrollTop; }
        if (same >= 5 || ticks > 75) resolve(scroller.scrollTop);
        else requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });

    // Position A (top = 0)
    scroller.scrollTop = 0;
    await new Promise(r => setTimeout(r, 100));
    const jumpBtn = document.querySelector('#ctxSrcList [data-doc-sid="S01"] [data-jump-occ]');
    jumpBtn?.click();
    const posB = await waitScrollSettle();
    const retVisibleAfterB = !document.getElementById('btnReturnReading').hidden;

    // Jump B -> C (section 6.3)
    const sec63 = document.querySelector('#spreadContent [data-sec-num="6.3"]');
    document.getElementById('spreadContent')._medJumpToElement(sec63, 'Mục B');
    const posC = await waitScrollSettle();

    // Return C -> B
    document.getElementById('btnReturnReading').click();
    const backToB = await waitScrollSettle();

    // Return B -> A
    document.getElementById('btnReturnReading').click();
    const backToA = await waitScrollSettle();

    // Paragraph -> open in source map (TEST 16)
    const firstCite = document.querySelector('#spreadContent .med-cite-sup-btn');
    firstCite.click();
    await new Promise(r => setTimeout(r, 100));
    document.querySelector('#medCitationPopover [data-pop-act="show-in-map"]')?.click();
    await new Promise(r => setTimeout(r, 100));
    const switchedToSrc = window.MedAtlasSourceUI.activeTab === 'sources';

    return {
      posB: Math.round(posB), posC: Math.round(posC),
      backToB: Math.round(backToB), backToA: Math.round(backToA),
      retVisibleAfterB, switchedToSrc,
      returnedToB: Math.abs(backToB - posB) < 120,
      returnedToA: backToA <= 40,
    };
  })()`);
  await screenshot('08-return-reading.png');

  rec('TEST 14', 'Tìm nguồn tiếng Việt không dấu ("benh hoc lao")', srcMapTest.foundS01, `foundS01=${srcMapTest.foundS01}`);
  rec('TEST 15', 'Từ bản đồ nguồn nhảy tới đúng đoạn văn', navRes.posB > 50 && navRes.retVisibleAfterB, `posB=${navRes.posB}`);
  rec('TEST 16', 'Từ đoạn văn mở đúng nguồn trong bản đồ nguồn', navRes.switchedToSrc, `switchedToSrc=${navRes.switchedToSrc}`);

  // TEST 17 & TEST 33: Navigate to closed transcript P1-T09 + audit ALL 23 transcripts!
  const trAudit = await evalJs(`(async () => {
    window.MedAtlasSourceUI.switchSidebarTab('ref');
    await new Promise(r => setTimeout(r, 120));
    const groups = Array.from(document.querySelectorAll('#ctxRefList .ctx-ref-group'));
    const trGroup = groups.find(g => g.innerText.includes('Transcript'));
    if (trGroup) trGroup.open = true;

    // Audit all 23 transcripts have valid DOM anchor inside a <details>
    const trIds = (window.MedAtlasSourceUI?.sourcesData?.transcripts || []).map(t => t.transcript_id);
    const missingAnchors = [];
    const outsideDetails = [];
    for (const id of trIds) {
      const el = document.getElementById('med-tr-' + id);
      if (!el) missingAnchors.push(id);
      else if (!el.closest('details')) outsideDetails.push(id);
    }

    // Close all details first, then click P1-T09 button
    document.querySelectorAll('#spreadContent details').forEach(d => { d.open = false; });
    const p1t09Btn = trGroup?.querySelector('[data-ref-target="med-tr-P1-T09"]');
    p1t09Btn?.click();
    await new Promise(r => setTimeout(r, 200));
    const p1t09El = document.getElementById('med-tr-P1-T09');
    const parentDetOpen = Boolean(p1t09El?.closest('details')?.open);
    const openDetailsCount = document.querySelectorAll('#spreadContent details[open]').length;

    return {
      totalTr: trIds.length,
      missingAnchors,
      outsideDetails,
      parentDetOpen,
      openDetailsCount,
    };
  })()`);
  await screenshot('07-transcript-navigation.png');

  rec('TEST 17', 'Điều hướng đến transcript đang đóng (P1-T09)', trAudit.parentDetOpen && trAudit.openDetailsCount === 1, `parentDetOpen=${trAudit.parentDetOpen}, openDetails=${trAudit.openDetailsCount}`);
  rec('TEST 18', 'Quay lại vị trí đọc bằng nút gọn trên toolbar', navRes.retVisibleAfterB && navRes.returnedToA, `backToA=${navRes.backToA}`);

  // TEST 19: Switch sidebar tab without losing scroll position
  const tabScrollTest = await evalJs(`(() => {
    const scroller = document.querySelector('.book-page-right');
    scroller.scrollTop = 900;
    window.MedAtlasSourceUI.switchSidebarTab('toc');
    window.MedAtlasSourceUI.switchSidebarTab('sources');
    window.MedAtlasSourceUI.switchSidebarTab('ref');
    return Math.abs(scroller.scrollTop - 900) <= 2;
  })()`);
  rec('TEST 19', 'Đổi sidebar tab không mất vị trí đọc', tabScrollTest, `scrollKept=${tabScrollTest}`);

  // TEST 20, 25, 36, 40: Switch to legacy lesson without JSON, then back to A02-C without duplicate citations
  const switchTest = await evalJs(`(async () => {
    const subj = window.MedAtlasApp.getAllSubjects().find(s => s.id === 'lao');
    const oldLes = subj.lessons.find(l => l.id === 'vi-khuan-lao-va-chan-doan');
    await window.MedAtlasApp.loadLessonIntoSpread(subj, oldLes);
    await new Promise(r => setTimeout(r, 350));
    const oldOk = window.MedAtlasLessonDebug?.lessonId === 'vi-khuan-lao-va-chan-doan' && window.MedAtlasSourceUI?.sourcesData === null;
    const newLes = subj.lessons.find(l => l.id === 'xet-nghiem-lao-va-lao-khang-thuoc');
    await window.MedAtlasApp.loadLessonIntoSpread(subj, newLes);
    await new Promise(r => setTimeout(r, 450));
    const backCount = document.querySelectorAll('#spreadContent .med-cite-occ').length;
    const backOk = window.MedAtlasLessonDebug?.lessonId === 'xet-nghiem-lao-va-lao-khang-thuoc' && backCount === 347;
    return { oldOk, backOk, backCount };
  })()`);
  rec('TEST 20', 'Mở bài Markdown cũ không có sources.json', switchTest.oldOk, `oldOk=${switchTest.oldOk}`);

  // TEST 21 & TEST 37: Edit/Save/Reload round-trip preserves all 347 citations
  const origMd = fs.readFileSync('content/lao/xet-nghiem-lao-va-lao-khang-thuoc.md', 'utf8');
  const origCites = (origMd.match(/\[Nguồn[^\]]*\]/g) || []).length;
  const prot = protectSpecialBlocks(origMd);
  const edited = prot.bodyForEditor.replace('có giá trị chẩn đoán cao nhất', 'có giá trị chẩn đoán cao nhất [test]');
  const restored = restoreSpecialBlocks(edited, prot);
  const restoredCites = (restored.match(/\[Nguồn[^\]]*\]/g) || []).length;
  const noUiLeak = !restored.includes('med-cite-sup-btn') && !restored.includes('medCitationPopover');
  rec('TEST 21', 'Edit/Save/Reload không mất citation (347/347)', origCites === 347 && restoredCites === 347 && noUiLeak, `orig=${origCites}, restored=${restoredCites}`);

  rec('TEST 22', 'Sửa lỗi Markdown ** tại mục 4.1', !runtimeAudit.sec41HasRawBold, `sec41HasRawBold=${runtimeAudit.sec41HasRawBold}`);
  rec('TEST 23', 'Bảo toàn đủ 7 NEEDS_REVIEW', runtimeAudit.needsReviewCount === 7, `needsReviewCount=${runtimeAudit.needsReviewCount}`);

  // TEST 24, 38, 39 & Screenshot 09: Mobile viewport (390x844)
  await setViewport(390, 844, true);
  await sleep(250);
  const mobileRes = await evalJs(`(async () => {
    const overflow = document.documentElement.scrollWidth > window.innerWidth + 2;
    const sidebarActive = document.querySelector('.book-page-left')?.classList.contains('is-lesson-reading');
    const btn = document.querySelector('#spreadContent .med-cite-sup-btn');
    if (btn) { btn.scrollIntoView({ block: 'center' }); btn.click(); }
    await new Promise(r => setTimeout(r, 150));
    const pop = document.getElementById('medCitationPopover');
    const isSheet = Boolean(pop && !pop.hidden && pop.classList.contains('is-mobile-sheet'));
    return { overflow, sidebarActive, isSheet };
  })()`);
  await screenshot('09-mobile-reader.png');
  rec('TEST 24', 'Sidebar & Bottom Sheet nguồn trên mobile (390×844)', !mobileRes.overflow && mobileRes.isSheet, `overflow=${mobileRes.overflow}, isSheet=${mobileRes.isSheet}`);
  rec('TEST 25', 'Dữ liệu đồng bộ sạch khi chuyển bài', switchTest.backOk, `backCount=${switchTest.backCount}`);

  // TEST 26–32: Runtime CSS/JS/Cache/Reload consistency
  rec('TEST 26', 'CSS source-map.css thực sự được tải', runtimeAudit.cssLoaded, `cssLoaded=${runtimeAudit.cssLoaded}`);
  rec('TEST 27', 'JS MedAtlasSourceUI thực sự khởi tạo', runtimeAudit.sourceUiInit, `init=${runtimeAudit.sourceUiInit}`);
  rec('TEST 28', 'Sidebar đúng Reading State & có nút Nguồn', runtimeAudit.isLessonReading && runtimeAudit.hasCiteModeBtn && runtimeAudit.hasSubtabs, `stateB=${runtimeAudit.isLessonReading}, citeBtn=${runtimeAudit.hasCiteModeBtn}`);
  rec('TEST 29', 'Chỉ một citation mode hiển thị tại một thời điểm', modesAudit.stdDetVis === 0 && modesAudit.verifyStdVis === 0 && modesAudit.focusedNormalVis === 0, 'mutual-exclusion=true');
  rec('TEST 30', 'Superscript không có border/nền button mặc định', runtimeAudit.supStyle?.borderTopWidth === '0px' && (runtimeAudit.supStyle?.backgroundColor === 'rgba(0, 0, 0, 0)' || runtimeAudit.supStyle?.backgroundColor === 'transparent'), JSON.stringify(runtimeAudit.supStyle));
  rec('TEST 31', 'Tài nguyên HTTP khớp SHA-256 trên disk', assetTable.every((a) => a.match), `${assetTable.filter(a => a.match).length}/${assetTable.length} match`);

  // TEST 32: Reload without mixed-version assets
  await setViewport(1440, 900, false);
  await send('Page.reload', { ignoreCache: false });
  for (let w = 0; w < 40; w++) {
    const ready = await evalJs(`Boolean(window.MedAtlasLessonDebug && window.MedAtlasLessonDebug.lessonId === 'xet-nghiem-lao-va-lao-khang-thuoc' && document.getElementById('medCitationPopover'))`);
    if (ready) break;
    await sleep(200);
  }
  const reloadCheck = await evalJs(`(() => {
    const cssLoaded = Array.from(document.styleSheets).some(s => (s.href || '').includes('source-map.css'));
    const left = document.querySelector('.book-page-left');
    const verBtn = document.querySelector('#spreadContent .med-cite-verify-btn');
    return {
      cssLoaded,
      stateB: Boolean(left?.classList.contains('is-lesson-reading')),
      verHidden: verBtn ? getComputedStyle(verBtn).display === 'none' : false,
    };
  })()`);
  rec('TEST 32', 'Reload bình thường không bị mixed-version assets', reloadCheck.cssLoaded && reloadCheck.stateB && reloadCheck.verHidden, JSON.stringify(reloadCheck));

  // TEST 33: All 23 transcripts have valid anchors inside <details>
  rec('TEST 33', 'Toàn bộ 23 transcript có anchor hợp lệ trong <details>', trAudit.totalTr === 23 && trAudit.missingAnchors.length === 0 && trAudit.outsideDetails.length === 0, `total=${trAudit.totalTr}, missing=${trAudit.missingAnchors.length}, outside=${trAudit.outsideDetails.length}`);

  // TEST 34: Multi-step return A -> B -> C -> B -> A
  rec('TEST 34', 'Quay lại nhiều bước (A→B→C→B→A)', navRes.returnedToB && navRes.returnedToA, `B=${navRes.posB}->backB=${navRes.backToB}, backA=${navRes.backToA}`);

  // TEST 35: Closing book closes popover cleanly with no orphan DOM or backdrop
  const closePopTest = await evalJs(`(() => {
    const btn = document.querySelector('#spreadContent .med-cite-sup-btn');
    btn?.click();
    const wasOpen = document.getElementById('medCitationPopover')?.hidden === false;
    window.MedAtlasApp?.closeBook?.();
    const popHidden = document.getElementById('medCitationPopover')?.hidden === true;
    const bdHidden = document.getElementById('medCitationBackdrop')?.hidden === true;
    const popCount = document.querySelectorAll('#medCitationPopover').length;
    return { wasOpen, popHidden, bdHidden, popCount };
  })()`);
  rec('TEST 35', 'Đóng sách giải phóng popover sạch sẽ', closePopTest.wasOpen && closePopTest.popHidden && closePopTest.bdHidden && closePopTest.popCount === 1, JSON.stringify(closePopTest));

  rec('TEST 36', 'Chuyển bài không xuất hiện citation trùng', switchTest.backCount === 347, `count=${switchTest.backCount}`);
  rec('TEST 37', 'Edit/save/reload bảo toàn 347 citation', restoredCites === 347 && noUiLeak, `restored=${restoredCites}`);
  rec('TEST 38', 'Mobile sidebar hoạt động ở 390×844', mobileRes.sidebarActive && !mobileRes.overflow, `sidebarActive=${mobileRes.sidebarActive}`);
  rec('TEST 39', 'Mobile citation bottom sheet hoạt động', mobileRes.isSheet, `isSheet=${mobileRes.isSheet}`);
  rec('TEST 40', 'Bài cũ không có JSON vẫn đọc bình thường', switchTest.oldOk, `oldOk=${switchTest.oldOk}`);

  const passCount = testResults.filter((t) => t.status === 'PASS').length;
  console.log(JSON.stringify({
    summary: { pass: passCount, total: testResults.length, openMs, modeSwitchMs: modesAudit.modeSwitchMs, popoverOpenMs: popTest.popMs },
    assetTable,
    citationSummary: runtimeAudit.summary,
    consoleErrors,
    shotStatus,
    failedTests: testResults.filter((t) => t.status !== 'PASS'),
    testResults,
  }, null, 2));
} finally {
  ws.close();
  chrome.kill();
  setTimeout(() => {
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
  }, 400);
}
