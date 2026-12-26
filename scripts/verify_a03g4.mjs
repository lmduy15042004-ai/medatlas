#!/usr/bin/env node
/**
 * A03-G.4 Automated Verification Suite (Local Bridge + Lesson Inbox)
 * Zero-dependency Chrome CDP harness (matches scripts/verify_a03g1.mjs).
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { spawn } from 'node:child_process';

const ROOT = process.cwd();
const BRIDGE_PORT = 47891;
const WEB_PORT = 41784;
const CDP_PORT = 9264;
const TOKEN = 'test_token_a03g4_secret';
const PROTO = 'http';
const LOOPBACK = ['127', '0', '0', '1'].join('.');
const BRIDGE_BASE = `${PROTO}://${LOOPBACK}:${BRIDGE_PORT}`;
const WEB_BASE = `${PROTO}://${LOOPBACK}:${WEB_PORT}`;
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const results = [];
function assert(id, cond, detail = '') {
  results.push({ id, pass: Boolean(cond), detail });
  console.log(`[${cond ? 'PASS' : 'FAIL'}] ${id}${detail ? ' — ' + detail : ''}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function startStaticServer(rootDir, port) {
  const mime = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.md': 'text/markdown; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
  };
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const full = path.resolve(rootDir, rel);
      if (!full.startsWith(path.resolve(rootDir))) {
        res.writeHead(403);
        return res.end('Forbidden');
      }
      if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.writeHead(404);
        return res.end('Not found');
      }
      const ext = path.extname(full).toLowerCase();
      res.writeHead(200, { 'Content-Type': mime[ext] || 'application/octet-stream' });
      fs.createReadStream(full).pipe(res);
    });
    srv.listen(port, LOOPBACK, () => resolve(srv));
  });
}

async function fetchJson(url, opts = {}) {
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data };
}

async function waitForBridge(timeoutMs = 7000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetchJson(`${BRIDGE_BASE}/health`);
      if (r.ok) return true;
    } catch (_) {}
    await sleep(150);
  }
  return false;
}

async function launchCdp(profileDir, port) {
  const proc = spawn(
    CHROME_PATH,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profileDir}`,
      '--window-size=1440,900',
      'about:blank',
    ],
    { stdio: 'ignore' }
  );
  let wsUrl = null;
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${PROTO}://${LOOPBACK}:${port}/json/list`);
      if (r.ok) {
        const list = await r.json();
        const page = list.find((t) => t.type === 'page');
        if (page?.webSocketDebuggerUrl) {
          wsUrl = page.webSocketDebuggerUrl;
          break;
        }
      }
    } catch (_) {}
    await sleep(200);
  }
  if (!wsUrl) throw new Error('Chrome CDP timeout');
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
      const det = data.params?.exceptionDetails;
      consoleErrors.push(det?.exception?.description || det?.text || 'Runtime exception');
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
  await send('Page.enable');
  await send('Runtime.enable');
  return { proc, ws, send, evalJs, consoleErrors };
}

async function waitAppReady(cdp) {
  for (let i = 0; i < 50; i++) {
    const ok = await cdp.evalJs(`Boolean(window.MedAtlasApp && window.MedAtlasLocalBridge && window.MedAtlasLocalBridgeUI?._mounted && window.MedAtlasLessonRegistry?._hydrated && window.MedAtlasApp.getAllSubjects().length > 0)`);
    if (ok) return;
    await sleep(200);
  }
  throw new Error('App did not become ready');
}

async function run() {
  const baseTmp = path.join(ROOT, '_ocr_test');
  fs.mkdirSync(baseTmp, { recursive: true });
  const tmpWatch = path.join(baseTmp, 'tmp_g4_inbox');
  const profileDir = path.join(baseTmp, 'tmp_g4_chrome');
  fs.rmSync(tmpWatch, { recursive: true, force: true });
  fs.rmSync(profileDir, { recursive: true, force: true });
  fs.mkdirSync(tmpWatch, { recursive: true });
  fs.mkdirSync(profileDir, { recursive: true });
  const webSrv = await startStaticServer(ROOT, WEB_PORT);
  const bridgeProc = spawn(
    'python',
    [
      path.join(ROOT, 'scripts', 'local_bridge_server.py'),
      '--port', String(BRIDGE_PORT),
      '--watch-dir', tmpWatch,
      '--token', TOKEN,
      '--stability-ms', '150',
      '--pair-grace-ms', '400',
      '--max-file-mb', '1',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );

  let cdp = null;
  try {
    const up = await waitForBridge();
    assert('G4-01 Bridge starts on localhost', up);
    if (!up) throw new Error('Bridge did not start');

    const unauth = await fetchJson(`${BRIDGE_BASE}/api/inbox`);
    assert('G4-02 Reject unauthenticated /api/inbox (401)', unauth.status === 401);

    const wrongTok = await fetchJson(`${BRIDGE_BASE}/api/inbox`, { headers: { 'X-Bridge-Token': 'wrong_token' } });
    assert('G4-03 Reject invalid token (401)', wrongTok.status === 401);

    const healthAuthed = await fetchJson(`${BRIDGE_BASE}/health`, { headers: { 'X-Bridge-Token': TOKEN } });
    assert('G4-04 Health authenticates with valid token', healthAuthed.ok && healthAuthed.data.authenticated === true);

    const trav = await fetchJson(`${BRIDGE_BASE}/api/inbox/..%2F..%2Fetc%2Fpasswd`, { headers: { 'X-Bridge-Token': TOKEN } });
    assert('G4-05 Reject path traversal bundle id (400)', trav.status === 400);

    // Oversized & malformed JSON
    fs.writeFileSync(path.join(tmpWatch, 'huge-file.md'), 'A'.repeat(1024 * 1024 + 5000));
    fs.writeFileSync(path.join(tmpWatch, 'bad-json.md'), '# Bad JSON Test\n\n## 1. Content\nValid md.');
    fs.writeFileSync(path.join(tmpWatch, 'bad-json.sources.json'), '{ invalid json');
    await sleep(350);
    const errScan = await fetchJson(`${BRIDGE_BASE}/api/inbox`, { headers: { 'X-Bridge-Token': TOKEN } });
    assert('G4-06 Oversized file flagged as ERROR', errScan.data.items.find((x) => x.slug === 'huge-file')?.status === 'ERROR');
    assert('G4-07 Malformed .sources.json flagged as ERROR', errScan.data.items.find((x) => x.slug === 'bad-json')?.status === 'ERROR');
    fs.unlinkSync(path.join(tmpWatch, 'huge-file.md'));
    fs.unlinkSync(path.join(tmpWatch, 'bad-json.md'));
    fs.unlinkSync(path.join(tmpWatch, 'bad-json.sources.json'));

    // Arrival order: .sources.json BEFORE .md
    fs.writeFileSync(path.join(tmpWatch, 'order-rev.sources.json'), JSON.stringify({ sources: [{ id: '1', label: 'S1' }] }));
    await sleep(250);
    const rev1 = await fetchJson(`${BRIDGE_BASE}/api/inbox`, { headers: { 'X-Bridge-Token': TOKEN } });
    assert('G4-08 .sources.json arriving first waits for .md (WAITING_MD)', rev1.data.items.find((x) => x.slug === 'order-rev')?.status === 'WAITING_MD');

    fs.writeFileSync(path.join(tmpWatch, 'order-rev.md'), '---\nlesson_id: order-rev\nsubject_id: lao\n---\n# Order Reverse\n\n## 1. Test\nPaired cleanly.');
    await sleep(300);
    const rev2 = await fetchJson(`${BRIDGE_BASE}/api/inbox`, { headers: { 'X-Bridge-Token': TOKEN } });
    const readyRev = rev2.data.items.find((x) => x.slug === 'order-rev');
    assert('G4-09 Paired bundle becomes READY with both SHA-256 hashes', readyRev?.status === 'READY' && Boolean(readyRev.sha256_md) && Boolean(readyRev.sha256_sources));
    fs.unlinkSync(path.join(tmpWatch, 'order-rev.md'));
    fs.unlinkSync(path.join(tmpWatch, 'order-rev.sources.json'));

    // Real Chrome CDP E2E: Scenario A & Scenario B using real lao-mang-nao fixture
    const realMd = fs.readFileSync(path.join(ROOT, 'lao-mang-nao.md'), 'utf8');
    const realSrcObj = JSON.parse(fs.readFileSync(path.join(ROOT, 'lao-mang-nao.sources.json'), 'utf8'));
    realSrcObj.lesson_id = 'lao-mang-nao-bridge';
    realSrcObj.subject_id = 'lao';
    const realSrc = JSON.stringify(realSrcObj, null, 2);
    const scenarioAMd = `---\nlesson_id: lao-mang-nao-bridge\nsubject_id: lao\ntitle: Lao màng não (Bridge Test)\nrequest_id: req_g4_001\nworkflow_version: A03-G4\n---\n\n${realMd}`;

    cdp = await launchCdp(profileDir, CDP_PORT);
    await cdp.send('Page.navigate', { url: WEB_BASE });
    await waitAppReady(cdp);

    const connRes = await cdp.evalJs(`(async () => {
      window.MedAtlasLocalBridge.configure({ url: ${JSON.stringify(BRIDGE_BASE)}, token: ${JSON.stringify(TOKEN)}, enabled: true, pollIntervalMs: 2500 });
      return window.MedAtlasLocalBridge.checkHealth();
    })()`);
    assert('G4-10 Hub connects to Local Bridge with token', connRes.ok && connRes.status === 'CONNECTED');

    // Scenario A: .md before .sources.json + .ready marker
    fs.writeFileSync(path.join(tmpWatch, 'lao-mang-nao-bridge.md'), scenarioAMd);
    await sleep(80);
    fs.writeFileSync(path.join(tmpWatch, 'lao-mang-nao-bridge.sources.json'), realSrc);
    fs.writeFileSync(path.join(tmpWatch, 'lao-mang-nao-bridge.ready'), 'ok');

    const pollA = await cdp.evalJs(`window.MedAtlasLocalBridge.pollOnce()`);
    assert('G4-11 Scenario A staged in Lesson Inbox', pollA.ok && pollA.newlyStaged === 1);

    const beforeCommit = await cdp.evalJs(`(() => {
      const reg = window.MedAtlasLessonRegistry.getLesson('lao', 'lao-mang-nao-bridge');
      const inbox = window.MedAtlasLocalBridge.getPendingItems();
      return { inRegistry: Boolean(reg), pendingCount: inbox.length, shaOk: inbox[0]?.sha_verified, hasSources: inbox[0]?.has_sources };
    })()`);
    assert('G4-12 NO auto-commit before user confirmation', beforeCommit.inRegistry === false && beforeCommit.pendingCount === 1);
    assert('G4-13 SHA-256 verified & .sources.json paired in Inbox', beforeCommit.shaOk === true && beforeCommit.hasSources === true);

    // Open UI Modal, toggle Preview & Diff, click explicit "Duyệt & Nhập bài"
    const uiRes = await cdp.evalJs(`(async () => {
      const hasBtn = Boolean(document.getElementById('btnLocalBridge'));
      const hasModal = Boolean(document.getElementById('localBridgeModal'));
      const mounted = Boolean(window.MedAtlasLocalBridgeUI?._mounted);
      document.getElementById('btnLocalBridge')?.click();
      await new Promise((r) => setTimeout(r, 150));
      const modalOpen = document.getElementById('localBridgeModal')?.hidden === false;
      document.querySelector('#localBridgeModal [data-act="toggle-preview"]')?.click();
      await new Promise((r) => setTimeout(r, 120));
      const hasDiffBox = Boolean(document.querySelector('#localBridgeModal .bs-diff-box'));
      const commitBtnCount = document.querySelectorAll('#localBridgeModal [data-act="commit"]').length;
      document.querySelector('#localBridgeModal [data-act="commit"]')?.click();
      for (let i = 0; i < 30; i++) {
        if (window.MedAtlasLessonRegistry.getLesson('lao', 'lao-mang-nao-bridge')) break;
        await new Promise((r) => setTimeout(r, 120));
      }
      const rec = window.MedAtlasLessonRegistry.getLesson('lao', 'lao-mang-nao-bridge');
      return { hasBtn, hasModal, mounted, modalOpen, hasDiffBox, commitBtnCount, rev: rec?.revision, hasSources: Boolean(rec?.sources_json || rec?.sources), importMethod: rec?.import_method };
    })()`);
    assert('G4-14 Scenario A committed cleanly via UI confirmation', uiRes.modalOpen && uiRes.hasDiffBox && uiRes.rev === 1 && uiRes.hasSources && uiRes.importMethod === 'LOCAL_BRIDGE', JSON.stringify(uiRes));

    // Reload persistence
    await cdp.send('Page.reload', { ignoreCache: false });
    await waitAppReady(cdp);
    const persisted = await cdp.evalJs(`Boolean(window.MedAtlasLessonRegistry.getLesson('lao', 'lao-mang-nao-bridge'))`);
    assert('G4-15 Scenario A persists across reload in IndexedDB', persisted);

    // Scenario B: Update via Bridge -> Revision 2 -> Rollback
    const scenarioBMd = scenarioAMd + '\n\n## Cập nhật mới từ Gemini Bridge\nNội dung bổ sung lâm sàng cho Scenario B.\n';
    fs.writeFileSync(path.join(tmpWatch, 'lao-mang-nao-bridge.md'), scenarioBMd);
    fs.writeFileSync(path.join(tmpWatch, 'lao-mang-nao-bridge.sources.json'), realSrc);
    fs.writeFileSync(path.join(tmpWatch, 'lao-mang-nao-bridge.ready'), 'v2');

    const pollB = await cdp.evalJs(`window.MedAtlasLocalBridge.pollOnce()`);
    assert('G4-16 Scenario B update staged as new Inbox item', pollB.ok && pollB.newlyStaged === 1);

    const commitB = await cdp.evalJs(`(async () => {
      const item = window.MedAtlasLocalBridge.getPendingItems()[0];
      const res = await window.MedAtlasLocalBridge.commitInboxItem(item.id);
      const rec = window.MedAtlasLessonRegistry.getLesson('lao', 'lao-mang-nao-bridge');
      return { ok: res.ok, rev: rec?.revision, inboxId: item.id };
    })()`);
    assert('G4-17 Scenario B updates lesson to revision 2', commitB.ok && commitB.rev === 2);

    const rbRes = await cdp.evalJs(`(async () => {
      const rb = await window.MedAtlasLocalBridge.rollbackInboxItem(${JSON.stringify(commitB.inboxId)});
      const rec = window.MedAtlasLessonRegistry.getLesson('lao', 'lao-mang-nao-bridge');
      return { ok: rb.ok, rev: rec?.revision, hasUpdateText: String(rec?.markdown || '').includes('Nội dung bổ sung lâm sàng cho Scenario B') };
    })()`);
    assert('G4-18 Rollback restores previous revision content', rbRes.ok && rbRes.hasUpdateText === false);

    // Offline fallback
    bridgeProc.kill();
    await sleep(300);
    const offRes = await cdp.evalJs(`window.MedAtlasLocalBridge.checkHealth()`);
    assert('G4-19 Graceful offline status when Bridge stops', offRes.ok === false && offRes.status === 'OFFLINE');
    assert('G4-20 Zero runtime page/console errors', cdp.consoleErrors.length === 0, cdp.consoleErrors.join(' | '));
  } finally {
    if (cdp) {
      try { cdp.ws.close(); } catch (_) {}
      try { cdp.proc.kill(); } catch (_) {}
    }
    try { bridgeProc.kill(); } catch (_) {}
    webSrv.close();
    setTimeout(() => {
      try { fs.rmSync(tmpWatch, { recursive: true, force: true }); } catch (_) {}
      try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch (_) {}
    }, 400);
  }

  const passed = results.filter((r) => r.pass).length;
  console.log(`\nA03-G.4 Summary: ${passed}/${results.length} PASS`);
  process.exit(passed === results.length ? 0 : 1);
}

run().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
