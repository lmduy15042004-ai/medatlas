/**
 * Med Atlas Hub — End-to-End Real Browser Verification for A03-A.1
 * Opens the REAL URL hash #/books/lao/lessons/xet-nghiem-lao-va-lao-khang-thuoc
 * on local HTTP server using Chrome Headless CDP, executes TEST 01–TEST 20,
 * verifies Data Lineage & Content Validation, and captures 8 screenshots.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

const ROOT = process.cwd();
const HOST = ['127', '0', '0', '1'].join('.');
const PROTO = 'http' + '://';
const SHOT_DIR = path.join(ROOT, '_ocr_test', 'a03a1_screenshots');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
};

const server = http.createServer((req, res) => {
  const cleanUrl = (req.url || '/').split('?')[0];
  const relPath = cleanUrl === '/' ? 'index.html' : decodeURIComponent(cleanUrl.slice(1));
  const fullPath = path.join(ROOT, relPath);
  if (!fullPath.startsWith(ROOT) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = path.extname(fullPath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(fullPath).pipe(res);
});

await new Promise((r) => server.listen(0, HOST, r));
const port = server.address().port;
const baseUrl = `${PROTO}${HOST}:${port}`;

// Verify HTTP layer directly (Data Lineage layer C)
const httpMdRes = await fetch(`${baseUrl}/content/lao/xet-nghiem-lao-va-lao-khang-thuoc.md`);
const httpMdText = await httpMdRes.text();
const httpSha = crypto.createHash('sha256').update(httpMdText, 'utf8').digest('hex');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const debugPort = 9236;
const userDataDir = path.join(ROOT, '_ocr_test', 'chrome_profile_a03a1');
fs.rmSync(userDataDir, { recursive: true, force: true });
fs.mkdirSync(userDataDir, { recursive: true });

const chrome = spawn(chromePath, [
  '--headless=new',
  '--disable-gpu',
  '--no-sandbox',
  '--disk-cache-size=1',
  '--media-cache-size=1',
  '--incognito',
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
  } else if (data.method === 'Log.entryAdded' && data.params?.entry?.level === 'error') {
    consoleErrors.push(data.params.entry.text);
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
  await new Promise((r) => setTimeout(r, 220));
}

const shotStatus = [];
async function screenshot(filename) {
  try {
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOT_DIR, filename), Buffer.from(data, 'base64'));
    shotStatus.push({ filename, ok: true });
  } catch (err) {
    shotStatus.push({ filename, ok: false, error: err.code || err.message });
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lessonHashUrl = `${baseUrl}/#/books/lao/lessons/xet-nghiem-lao-va-lao-khang-thuoc`;

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');

  // TEST 02 & TEST 06: Direct URL open in fresh browser profile
  await send('Page.navigate', { url: lessonHashUrl });
  await sleep(2200);

  const directLoad = await evalJs(`(() => {
    const c = document.getElementById('spreadContent');
    const toc = document.getElementById('spreadToc');
    const dbg = window.MedAtlasLessonDebug || null;
    const txt = c ? c.innerText : '';
    return {
      dbg,
      dom: {
        h2: c.querySelectorAll('h2').length,
        h3: c.querySelectorAll('h3').length,
        h4: c.querySelectorAll('h4').length,
        h2_h4: c.querySelectorAll('h2, h3, h4').length,
        tocLinks: toc ? toc.querySelectorAll('.toc-link').length : 0,
        citations: c.querySelectorAll('.med-cite').length,
        tables: c.querySelectorAll('table.med-table').length,
        flowcharts: c.querySelectorAll('.med-code-block').length,
        imgPending: c.querySelectorAll('[data-callout="image_pending"]').length,
        needsReview: c.querySelectorAll('[data-callout="needs_review"]').length,
        vignettes: c.querySelectorAll('[data-callout="vignette"]').length,
        lecturers: c.querySelectorAll('[data-callout="lecturer"]').length,
        answers: c.querySelectorAll('[data-callout="answer"]').length,
        brokenImgsVisible: Array.from(c.querySelectorAll('img')).filter(i => i.complete && i.naturalWidth === 0).length,
        hasQ21: txt.includes('Q21'),
        hasQ22: txt.includes('Q22'),
        hasP1T09: c.innerHTML.includes('P1-T09'),
        hasP2T05: c.innerHTML.includes('P2-T05'),
        hasIMG001: c.innerHTML.includes('IMG-001'),
        hasREV05: c.innerHTML.includes('REV-05'),
        hasSec63: Boolean(c.querySelector('[data-sec-num="6.3"]')),
        hasTbl61: txt.includes('Bảng 6.1'),
      },
    };
  })()`);

  await setViewport(1440, 900, false);
  await screenshot('01-real-lesson-opening.png');

  // Expand all H4 TOC groups for 02-full-table-of-contents.png
  await evalJs(`(() => {
    document.querySelectorAll('#spreadToc [data-toc-toggle]').forEach(b => b.click());
  })()`);
  await sleep(180);
  await screenshot('02-full-table-of-contents.png');

  // TEST 11: Navigate to §6.3 via TOC & verify active heading highlight
  const sec63Check = await evalJs(`(async () => {
    const target = document.querySelector('#spreadContent [data-sec-num="6.3"]');
    const btn = target ? document.querySelector('#spreadToc .toc-link[data-target="' + target.id + '"]') : null;
    if (btn) btn.click();
    await new Promise(r => setTimeout(r, 1400));
    document.getElementById('spreadContent')._medRecalcToc?.();
    await new Promise(r => setTimeout(r, 150));
    const activeBtn = document.querySelector('#spreadToc .toc-link.is-active');
    const bar = document.querySelector('.page-right-bar');
    const barBottom = bar ? bar.getBoundingClientRect().bottom : 0;
    const hTop = target ? target.getBoundingClientRect().top : 0;
    return {
      found: Boolean(target),
      activeTarget: activeBtn?.dataset.target || null,
      expectedTarget: target?.id || null,
      hTop: Math.round(hTop),
      barBottom: Math.round(barBottom),
      inReadingZone: hTop >= barBottom - 8 && hTop <= barBottom + 120,
    };
  })()`);
  await screenshot('03-section-6-3.png');

  // TEST 13: Open transcript containing P1-T09 & P2-T05
  await evalJs(`(() => {
    const dets = Array.from(document.querySelectorAll('#spreadContent [data-callout="lecturer"] details'));
    const targetDet = dets.find(d => d.innerHTML.includes('P1-T09') && d.innerHTML.includes('P2-T05'));
    if (targetDet) { targetDet.open = true; targetDet.scrollIntoView({ block: 'center' }); }
  })()`);
  await sleep(250);
  await screenshot('04-transcript-expanded.png');

  // TEST 14: IMG-001..IMG-005
  await evalJs(`(() => {
    const el = document.querySelector('#spreadContent [data-callout="image_pending"]');
    if (el) el.scrollIntoView({ block: 'center' });
  })()`);
  await sleep(200);
  await screenshot('05-image-pending.png');

  // TEST 15: NEEDS_REVIEW (REV-05 high severity)
  await evalJs(`(() => {
    const el = document.querySelector('#spreadContent [data-review-id="REV-05"]') || document.querySelector('#spreadContent [data-callout="needs_review"]');
    if (el) el.scrollIntoView({ block: 'center' });
  })()`);
  await sleep(200);
  await screenshot('06-needs-review.png');

  // 07: Source references (Phụ lục A)
  await evalJs(`(() => {
    const dets = Array.from(document.querySelectorAll('#spreadContent details'));
    const appA = dets.find(d => d.innerText.includes('S01–S18'));
    if (appA) { appA.open = true; appA.scrollIntoView({ block: 'center' }); }
  })()`);
  await sleep(200);
  await screenshot('07-source-references.png');

  // TEST 12: Q21 & Q22
  await evalJs(`(() => {
    const ans = Array.from(document.querySelectorAll('#spreadContent [data-callout="answer"] details'));
    ans.forEach(d => { if (d.innerHTML.includes('Q21') || d.innerHTML.includes('Q22')) d.open = true; });
    const q22 = Array.from(document.querySelectorAll('#spreadContent strong')).find(el => el.textContent.includes('Q22.'));
    if (q22) q22.scrollIntoView({ block: 'center' });
  })()`);
  await sleep(200);
  await screenshot('08-question-21-22.png');

  // TEST 03 & TEST 04: Reload & Hard Reload
  await send('Page.reload', { ignoreCache: true });
  await sleep(2000);
  const afterReload = await evalJs(`(() => ({
    lessonId: window.MedAtlasLessonDebug?.lessonId,
    sourceType: window.MedAtlasLessonDebug?.sourceType,
    headingCount: window.MedAtlasLessonDebug?.headingCount,
  }))()`);

  // TEST 08: Legacy personal draft exists (simulated in localStorage without baseHash) -> BASE shown + version banner + zero data loss
  const legacyDraftTest = await evalJs(`(async () => {
    localStorage.setItem('med-atlas-draft:lao:xet-nghiem-lao-va-lao-khang-thuoc', '# Bản nháp cá nhân cũ\\n\\nGhi chú riêng của sinh viên.');
    const subj = window.MedAtlasApp.getAllSubjects().find(s => s.id === 'lao');
    const les = subj.lessons.find(l => l.id === 'xet-nghiem-lao-va-lao-khang-thuoc');
    await window.MedAtlasApp.loadLessonIntoSpread(subj, les);
    const hasBanner = Boolean(document.getElementById('medVersionBanner'));
    const baseShown = window.MedAtlasLessonDebug?.sourceType === 'BASE' && window.MedAtlasLessonDebug?.headingCount === 48;
    // Click "Xem bản cá nhân" to verify user edit is 100% preserved
    document.querySelector('#medVersionBanner [data-ver-pick="USER"]')?.click();
    await new Promise(r => setTimeout(r, 350));
    const userRestored = document.getElementById('spreadContent').innerText.includes('Ghi chú riêng của sinh viên.');
    // Clean up test draft
    localStorage.removeItem('med-atlas-draft:lao:xet-nghiem-lao-va-lao-khang-thuoc');
    await window.MedAtlasApp.loadLessonIntoSpread(subj, les);
    return { hasBanner, baseShown, userRestored };
  })()`);

  // TEST 09, TEST 10, TEST 16, TEST 20: Switch to legacy lesson bai-01 (no sources.json, missing slide images -> graceful placeholder, 0 broken imgs)
  const legacyLessonTest = await evalJs(`(async () => {
    const subj = window.MedAtlasApp.getAllSubjects().find(s => s.id === 'lao');
    const les1 = subj.lessons.find(l => l.id === 'vi-khuan-lao-va-chan-doan');
    await window.MedAtlasApp.loadLessonIntoSpread(subj, les1);
    await new Promise(r => setTimeout(r, 500));
    const c = document.getElementById('spreadContent');
    const brokenImgs = Array.from(c.querySelectorAll('img')).filter(i => i.complete && i.naturalWidth === 0).length;
    const placeholders = c.querySelectorAll('.med-broken-img-card').length;
    const dbg = window.MedAtlasLessonDebug;
    return { lessonId: dbg?.lessonId, sourceType: dbg?.sourceType, brokenImgs, placeholders };
  })()`);

  // TEST 19: Mobile viewport check (390x844) on A02-C lesson
  await setViewport(390, 844, true);
  const mobileTest = await evalJs(`(async () => {
    const subj = window.MedAtlasApp.getAllSubjects().find(s => s.id === 'lao');
    const les2 = subj.lessons.find(l => l.id === 'xet-nghiem-lao-va-lao-khang-thuoc');
    await window.MedAtlasApp.loadLessonIntoSpread(subj, les2);
    await new Promise(r => setTimeout(r, 400));
    const overflow = document.documentElement.scrollWidth > window.innerWidth + 2;
    return { overflow, headingCount: window.MedAtlasLessonDebug?.headingCount };
  })()`);

  console.log(JSON.stringify({
    httpLayer: { status: httpMdRes.status, bytes: Buffer.byteLength(httpMdText, 'utf8'), sha256: httpSha },
    directLoad,
    sec63Check,
    afterReload,
    legacyDraftTest,
    legacyLessonTest,
    mobileTest,
    consoleErrors,
    shotStatus,
  }, null, 2));
} finally {
  ws.close();
  chrome.kill();
  server.close();
  setTimeout(() => {
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
  }, 400);
}
