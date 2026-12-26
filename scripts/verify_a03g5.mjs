#!/usr/bin/env node
/**
 * MedAtlas A03-G.5 E2E Verification Suite
 * Tests GitHub Cross-Device Sync Engine + Sync Center UI across TWO independent
 * Chrome browser profiles (Device A & Device B) against a local mock GitHub REST API.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const LOOPBACK = ['127', '0', '0', '1'].join('.');
const PROTO = 'http' + '://';
const WEB_PORT = 41794;
const MOCK_GH_PORT = 41795;
const CDP_PORT_A = 9244;
const CDP_PORT_B = 9245;
const VALID_TOKEN = 'ghp_medatlas_g5_test_token_12345';

const results = [];
function assert(id, name, cond, detail = '') {
  results.push({ id, name, pass: Boolean(cond), detail });
  console.log(`[${cond ? 'PASS' : 'FAIL'}] ${id} ${name}${detail ? ' — ' + detail : ''}`);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
};

function startStaticServer(rootDir, port) {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      let filePath = path.join(rootDir, urlPath === '/' ? 'index.html' : urlPath);
      if (!filePath.startsWith(rootDir)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    srv.on('error', reject);
    srv.listen(port, LOOPBACK, () => resolve(srv));
  });
}

function startMockGitHubServer(port) {
  const state = {
    offline: false,
    branches: { main: { sha: 'base_main_sha_0001' } },
    files: new Map(), // `${branch}:${filePath}` -> { sha, contentB64 }
  };

  function makeSha(b64) {
    return crypto.createHash('sha1').update(b64).digest('hex');
  }

  function sendJson(res, status, obj) {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Authorization, Accept, Content-Type, X-GitHub-Api-Version',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    });
    res.end(JSON.stringify(obj));
  }

  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': 'Authorization, Accept, Content-Type, X-GitHub-Api-Version',
          'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
        });
        res.end();
        return;
      }

      if (state.offline) {
        req.socket.destroy();
        return;
      }

      const auth = req.headers['authorization'] || '';
      if (auth !== `Bearer ${VALID_TOKEN}`) {
        return sendJson(res, 401, { message: 'Bad credentials' });
      }

      const u = new URL(req.url, `${PROTO}${LOOPBACK}:${port}`);
      const p = u.pathname;
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const rawBody = Buffer.concat(chunks).toString('utf8');
        let body = {};
        try { body = rawBody ? JSON.parse(rawBody) : {}; } catch (_) {}

        // GET /repos/:owner/:repo
        if (req.method === 'GET' && /^\/repos\/[^/]+\/[^/]+$/.test(p)) {
          return sendJson(res, 200, { full_name: 'test-owner/medatlas-sync-repo', default_branch: 'main' });
        }

        // GET /repos/:owner/:repo/git/ref/heads/:branch
        const refMatch = p.match(/^\/repos\/[^/]+\/[^/]+\/git\/ref\/heads\/(.+)$/);
        if (req.method === 'GET' && refMatch) {
          const br = decodeURIComponent(refMatch[1]);
          if (!state.branches[br]) return sendJson(res, 404, { message: 'Not Found' });
          return sendJson(res, 200, { ref: `refs/heads/${br}`, object: { sha: state.branches[br].sha } });
        }

        // POST /repos/:owner/:repo/git/refs
        if (req.method === 'POST' && /^\/repos\/[^/]+\/[^/]+\/git\/refs$/.test(p)) {
          const br = String(body.ref || '').replace(/^refs\/heads\//, '');
          if (!br) return sendJson(res, 422, { message: 'Missing ref' });
          state.branches[br] = { sha: body.sha || 'new_branch_sha' };
          return sendJson(res, 201, { ref: `refs/heads/${br}`, object: { sha: state.branches[br].sha } });
        }

        // GET/PUT /repos/:owner/:repo/contents/:path
        const contentMatch = p.match(/^\/repos\/[^/]+\/[^/]+\/contents\/(.+)$/);
        if (contentMatch) {
          const filePath = decodeURIComponent(contentMatch[1]);
          if (req.method === 'GET') {
            const br = u.searchParams.get('ref') || 'main';
            const rec = state.files.get(`${br}:${filePath}`);
            if (!rec) return sendJson(res, 404, { message: 'Not Found' });
            return sendJson(res, 200, { path: filePath, sha: rec.sha, content: rec.contentB64, encoding: 'base64' });
          }
          if (req.method === 'PUT') {
            const br = body.branch || 'main';
            if (!state.branches[br]) return sendJson(res, 404, { message: 'Branch not found' });
            const key = `${br}:${filePath}`;
            const cur = state.files.get(key);
            if (cur && body.sha && body.sha !== cur.sha) {
              return sendJson(res, 409, { message: 'SHA mismatch' });
            }
            const newSha = makeSha(body.content || '');
            state.files.set(key, { sha: newSha, contentB64: body.content || '' });
            return sendJson(res, cur ? 200 : 201, { content: { path: filePath, sha: newSha } });
          }
        }

        return sendJson(res, 404, { message: `Unhandled mock route: ${req.method} ${p}` });
      });
    });

    srv.on('error', reject);
    srv.listen(port, LOOPBACK, () => resolve({ server: srv, state }));
  });
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('Chrome/Edge not found.');
}

async function waitForJson(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return await r.json();
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timeout waiting for ${url}`);
}

async function connectCdp(port) {
  const targets = await waitForJson(`${PROTO}${LOOPBACK}:${port}/json`);
  const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
  if (!page) throw new Error(`No CDP page target on port ${port}`);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  let idSeq = 0;
  const pending = new Map();
  const pageErrors = [];
  const consoleErrors = [];

  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      pageErrors.push(msg.params?.exceptionDetails?.text || 'Exception');
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
      const txt = (msg.params.args || []).map((a) => a.value || a.description || '').join(' ');
      if (!/Failed to load resource|ERR_CONNECTION_REFUSED|ERR_EMPTY_RESPONSE|401|404/i.test(txt)) {
        consoleErrors.push(txt);
      }
    }
  });

  function send(method, params = {}) {
    const id = ++idSeq;
    ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
  }

  async function evalJs(expression) {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) {
      throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'Eval error');
    }
    return r.result?.value;
  }

  await send('Page.enable');
  await send('Runtime.enable');
  return { ws, send, evalJs, pageErrors, consoleErrors };
}

function launchChrome(chromePath, port, profileDir) {
  return spawn(chromePath, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profileDir}`,
    `${PROTO}${LOOPBACK}:${WEB_PORT}/`,
  ], { stdio: 'ignore' });
}

async function waitForAppReady(cdp) {
  for (let i = 0; i < 60; i++) {
    const ready = await cdp.evalJs(`Boolean(window.MedAtlasGitHubSync && window.MedAtlasGitHubSyncUI?._mounted && window.MedAtlasLessonRegistry?._hydrated)`);
    if (ready) return true;
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

async function run() {
  const baseTmp = path.join(ROOT, '_ocr_test');
  fs.mkdirSync(baseTmp, { recursive: true });
  const profileA = path.join(baseTmp, 'tmp_g5_device_a');
  const profileB = path.join(baseTmp, 'tmp_g5_device_b');
  fs.rmSync(profileA, { recursive: true, force: true });
  fs.rmSync(profileB, { recursive: true, force: true });
  fs.mkdirSync(profileA, { recursive: true });
  fs.mkdirSync(profileB, { recursive: true });

  const webSrv = await startStaticServer(ROOT, WEB_PORT);
  const mockGh = await startMockGitHubServer(MOCK_GH_PORT);
  const chromePath = findChrome();
  const procA = launchChrome(chromePath, CDP_PORT_A, profileA);
  const procB = launchChrome(chromePath, CDP_PORT_B, profileB);

  let cdpA = null;
  let cdpB = null;
  try {
    cdpA = await connectCdp(CDP_PORT_A);
    cdpB = await connectCdp(CDP_PORT_B);
    await waitForAppReady(cdpA);
    await waitForAppReady(cdpB);

    const apiBase = `${PROTO}${LOOPBACK}:${MOCK_GH_PORT}`;

    // G5-01: Sync Center UI mounts cleanly on both devices
    const uiA = await cdpA.evalJs(`Boolean(document.getElementById('btnGitHubSync') && document.getElementById('ghSyncModal'))`);
    const uiB = await cdpB.evalJs(`Boolean(document.getElementById('btnGitHubSync') && document.getElementById('ghSyncModal'))`);
    assert('G5-01', 'Sync Center UI mounts on Device A & Device B', uiA && uiB);

    // G5-02: Invalid PAT rejected (AUTH_ERROR)
    const badAuth = await cdpA.evalJs(`(async () => {
      window.MedAtlasGitHubSync.configure({
        apiBase: ${JSON.stringify(apiBase)},
        owner: 'test-owner',
        repo: 'medatlas-sync-repo',
        branch: 'medatlas-sync',
        token: 'ghp_wrong_token',
        deviceName: 'Device A',
        enabled: true,
        autoSyncOnChange: false,
      });
      return await window.MedAtlasGitHubSync.testConnection();
    })()`);
    assert('G5-02', 'Invalid GitHub PAT returns AUTH_ERROR', badAuth.ok === false && badAuth.status === 'AUTH_ERROR', JSON.stringify(badAuth));

    // G5-03: Valid config connects & auto-creates sync branch
    const goodAuth = await cdpA.evalJs(`(async () => {
      window.MedAtlasGitHubSync.configure({
        apiBase: ${JSON.stringify(apiBase)},
        owner: 'test-owner',
        repo: 'medatlas-sync-repo',
        branch: 'medatlas-sync',
        token: ${JSON.stringify(VALID_TOKEN)},
        deviceName: 'Device A',
        enabled: true,
        autoSyncOnChange: false,
      });
      const test = await window.MedAtlasGitHubSync.testConnection();
      const firstSync = await window.MedAtlasGitHubSync.syncNow();
      return { test, firstSync };
    })()`);
    assert('G5-03', 'Valid PAT connects & creates dedicated sync branch', goodAuth.test.ok && goodAuth.firstSync.ok && Boolean(mockGh.state.branches['medatlas-sync']));

    // G5-04: Device A creates custom subject + lesson with .sources.json -> queued in sync_queue
    const devACreate = await cdpA.evalJs(`(async () => {
      await window.MedAtlasLessonRegistry.saveCustomSubject({
        id: 'noi-tim-mach-sync',
        code: 'NTM',
        title: 'Nội Tim Mạch (Sync)',
        category: 'Y5 · HK2',
        description: 'Môn học kiểm thử đồng bộ đa thiết bị',
      });
      await window.MedAtlasLessonRegistry.commitLessonAtomic({
        lessonRecord: {
          subject_id: 'noi-tim-mach-sync',
          lesson_id: 'suy-tim-cap',
          title: 'Suy Tim Cấp',
          markdown: '# Suy Tim Cấp\\n\\n## Chẩn đoán\\n- Khó thở cấp, ran ẩm hai đáy phổi [1].\\n',
          sources: { schema_version: '1.0', citations: [{ id: '1', label: 'ESC 2023' }] },
          content_hash: 'hash_v1_suy_tim',
          revision: 1,
          import_method: 'FILE_PICKER',
          sync_status: 'PENDING_SYNC',
        },
        historyEntry: { action: 'IMPORT_NEW', status: 'SUCCESS' },
      });
      await new Promise((r) => setTimeout(r, 80));
      return {
        queueLen: window.MedAtlasGitHubSync.getQueue().length,
        status: window.MedAtlasGitHubSync.getStatus(),
      };
    })()`);
    assert('G5-04', 'Device A mutations queued in IndexedDB sync_queue', devACreate.queueLen >= 2, `queueLen=${devACreate.queueLen}`);

    // G5-05: Device A pushes to GitHub
    const devAPush = await cdpA.evalJs(`(async () => {
      const res = await window.MedAtlasGitHubSync.syncNow();
      const rec = window.MedAtlasLessonRegistry.getLesson('noi-tim-mach-sync', 'suy-tim-cap');
      return { res, syncStatus: rec?.sync_status, queueLen: window.MedAtlasGitHubSync.getQueue().length };
    })()`);
    assert('G5-05', 'Device A pushes subject, lesson & .sources.json to GitHub', devAPush.res.ok && devAPush.res.summary.pushed === 1 && devAPush.syncStatus === 'SYNCED' && devAPush.queueLen === 0);

    // G5-06: Device B pulls everything cleanly
    const devBPull = await cdpB.evalJs(`(async () => {
      window.MedAtlasGitHubSync.configure({
        apiBase: ${JSON.stringify(apiBase)},
        owner: 'test-owner',
        repo: 'medatlas-sync-repo',
        branch: 'medatlas-sync',
        token: ${JSON.stringify(VALID_TOKEN)},
        deviceName: 'Device B (iPad)',
        enabled: true,
        autoSyncOnChange: false,
      });
      const res = await window.MedAtlasGitHubSync.syncNow();
      const subj = window.MedAtlasLessonRegistry.getSubject('noi-tim-mach-sync');
      const les = window.MedAtlasLessonRegistry.getLesson('noi-tim-mach-sync', 'suy-tim-cap');
      return { res, hasSubj: Boolean(subj), hasLes: Boolean(les), hasSources: Boolean(les?.sources?.citations?.length), title: les?.title };
    })()`);
    assert('G5-06', 'Device B pulls custom subject, lesson & .sources.json', devBPull.res.ok && devBPull.hasSubj && devBPull.hasLes && devBPull.hasSources);

    // G5-07: Device B persists synced lesson across reload
    await cdpB.send('Page.reload', { ignoreCache: true });
    await waitForAppReady(cdpB);
    const devBReload = await cdpB.evalJs(`(() => {
      const les = window.MedAtlasLessonRegistry.getLesson('noi-tim-mach-sync', 'suy-tim-cap');
      const subj = window.MedAtlasLessonRegistry.getSubject('noi-tim-mach-sync');
      return { hasSubj: Boolean(subj), hasLes: Boolean(les), hash: les?.content_hash };
    })()`);
    assert('G5-07', 'Device B synced data persists across full reload', devBReload.hasSubj && devBReload.hasLes && devBReload.hash === 'hash_v1_suy_tim');

    // G5-08: Fast-forward update from Device B -> Device A
    const ffRes = await cdpB.evalJs(`(async () => {
      const cur = window.MedAtlasLessonRegistry.getLesson('noi-tim-mach-sync', 'suy-tim-cap');
      await window.MedAtlasLessonRegistry.commitLessonAtomic({
        lessonRecord: {
          ...cur,
          markdown: '# Suy Tim Cấp\\n\\n## Chẩn đoán\\n- Khó thở cấp, ran ẩm hai đáy phổi [1].\\n- Bổ sung: NT-proBNP > 300 pg/mL.\\n',
          content_hash: 'hash_v2_device_b',
          revision: 2,
          parent_revision: 1,
          import_method: 'FILE_PICKER',
          sync_status: 'PENDING_SYNC',
        },
      });
      return await window.MedAtlasGitHubSync.syncNow();
    })()`);
    const devAFf = await cdpA.evalJs(`(async () => {
      const res = await window.MedAtlasGitHubSync.syncNow();
      const les = window.MedAtlasLessonRegistry.getLesson('noi-tim-mach-sync', 'suy-tim-cap');
      const revs = window.MedAtlasLessonRegistry.getRevisions('noi-tim-mach-sync', 'suy-tim-cap');
      return { res, hasNtProBnp: les?.markdown?.includes('NT-proBNP'), revCount: revs.length };
    })()`);
    assert('G5-08', 'Fast-forward update B -> A preserves revision history', ffRes.ok && devAFf.res.ok && devAFf.hasNtProBnp && devAFf.revCount >= 2);

    // G5-09: 3-way Conflict Detection (A & B edit differently)
    await cdpB.evalJs(`(async () => {
      const cur = window.MedAtlasLessonRegistry.getLesson('noi-tim-mach-sync', 'suy-tim-cap');
      await window.MedAtlasLessonRegistry.commitLessonAtomic({
        lessonRecord: {
          ...cur,
          markdown: '# Suy Tim Cấp\\n\\n- Sửa từ Device B: dùng Furosemide tĩnh mạch sớm.\\n',
          content_hash: 'hash_v3_conflict_b',
          revision: (cur.revision || 2) + 1,
          import_method: 'FILE_PICKER',
          sync_status: 'PENDING_SYNC',
        },
      });
      await window.MedAtlasGitHubSync.syncNow();
    })()`);
    const conflictA = await cdpA.evalJs(`(async () => {
      const cur = window.MedAtlasLessonRegistry.getLesson('noi-tim-mach-sync', 'suy-tim-cap');
      await window.MedAtlasLessonRegistry.commitLessonAtomic({
        lessonRecord: {
          ...cur,
          markdown: '# Suy Tim Cấp\\n\\n- Sửa từ Device A: chú ý theo dõi SpO2 và khí máu.\\n',
          content_hash: 'hash_v3_conflict_a',
          revision: (cur.revision || 2) + 1,
          import_method: 'FILE_PICKER',
          sync_status: 'PENDING_SYNC',
        },
      });
      const res = await window.MedAtlasGitHubSync.syncNow();
      const les = window.MedAtlasLessonRegistry.getLesson('noi-tim-mach-sync', 'suy-tim-cap');
      const conflicts = window.MedAtlasGitHubSync.getConflicts();
      return {
        res,
        stillHasLocalText: les?.markdown?.includes('SpO2'),
        syncStatus: les?.sync_status,
        conflictCount: conflicts.length,
        conflictId: conflicts[0]?.id,
      };
    })()`);
    assert('G5-09', '3-way conflict detected without silent overwrite', conflictA.conflictCount === 1 && conflictA.stillHasLocalText && conflictA.syncStatus === 'CONFLICT');

    // G5-10 & G5-11: Open Sync Center UI Conflicts tab, verify Diff Viewer, click KEEP_REMOTE
    const uiConflict = await cdpA.evalJs(`(async () => {
      document.getElementById('btnGitHubSync')?.click();
      await new Promise((r) => setTimeout(r, 150));
      const modalOpen = document.getElementById('ghSyncModal')?.hidden === false;
      const hasDiff = Boolean(document.querySelector('#ghSyncModal .bs-diff-box'));
      const btnRemote = document.querySelector('#ghSyncModal [data-resolve="KEEP_REMOTE"]');
      btnRemote?.click();
      for (let i = 0; i < 30; i++) {
        if (window.MedAtlasGitHubSync.getConflicts().length === 0) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      const les = window.MedAtlasLessonRegistry.getLesson('noi-tim-mach-sync', 'suy-tim-cap');
      const revs = window.MedAtlasLessonRegistry.getRevisions('noi-tim-mach-sync', 'suy-tim-cap');
      const hasOldLocalInRevs = revs.some((r) => String(r.markdown || '').includes('SpO2'));
      return {
        modalOpen,
        hasDiff,
        hasRemoteText: les?.markdown?.includes('Furosemide'),
        remainingConflicts: window.MedAtlasGitHubSync.getConflicts().length,
        hasOldLocalInRevs,
      };
    })()`);
    assert('G5-10', 'Sync Center UI opens Conflicts tab with Diff Viewer', uiConflict.modalOpen && uiConflict.hasDiff);
    assert('G5-11', 'KEEP_REMOTE resolves conflict & preserves local revision for rollback', uiConflict.remainingConflicts === 0 && uiConflict.hasRemoteText && uiConflict.hasOldLocalInRevs);

    // G5-12: Conflict Resolution with KEEP_BOTH creates copy & preserves both
    await cdpB.evalJs(`(async () => {
      const cur = window.MedAtlasLessonRegistry.getLesson('noi-tim-mach-sync', 'suy-tim-cap');
      await window.MedAtlasLessonRegistry.commitLessonAtomic({
        lessonRecord: {
          ...cur,
          markdown: '# Suy Tim Cấp\\n\\n- Bản B cho KEEP_BOTH.\\n',
          content_hash: 'hash_v4_keepboth_b',
          revision: (cur.revision || 3) + 1,
          import_method: 'FILE_PICKER',
          sync_status: 'PENDING_SYNC',
        },
      });
      await window.MedAtlasGitHubSync.syncNow();
    })()`);
    const keepBothRes = await cdpA.evalJs(`(async () => {
      const cur = window.MedAtlasLessonRegistry.getLesson('noi-tim-mach-sync', 'suy-tim-cap');
      await window.MedAtlasLessonRegistry.commitLessonAtomic({
        lessonRecord: {
          ...cur,
          markdown: '# Suy Tim Cấp\\n\\n- Bản A cho KEEP_BOTH.\\n',
          content_hash: 'hash_v4_keepboth_a',
          revision: (cur.revision || 4) + 1,
          import_method: 'FILE_PICKER',
          sync_status: 'PENDING_SYNC',
        },
      });
      await window.MedAtlasGitHubSync.syncNow();
      const cfl = window.MedAtlasGitHubSync.getConflicts()[0];
      if (!cfl) return { ok: false };
      await window.MedAtlasGitHubSync.resolveConflict(cfl.id, 'KEEP_BOTH');
      const all = window.MedAtlasLessonRegistry.getLessonsBySubject('noi-tim-mach-sync');
      return {
        ok: true,
        count: all.length,
        hasCopy: all.some((l) => l.lesson_id.includes('-copy-')),
      };
    })()`);
    assert('G5-12', 'KEEP_BOTH preserves both versions as separate lessons', keepBothRes.ok && keepBothRes.count >= 2 && keepBothRes.hasCopy);

    // G5-13: Offline Queue Resilience across reload
    mockGh.state.offline = true;
    const offlineState = await cdpA.evalJs(`(async () => {
      await window.MedAtlasLessonRegistry.commitLessonAtomic({
        lessonRecord: {
          subject_id: 'noi-tim-mach-sync',
          lesson_id: 'rung-nhi-offline',
          title: 'Rung Nhĩ (Soạn Offline)',
          markdown: '# Rung Nhĩ\\n\\n- Kiểm soát tần số và kháng đông.\\n',
          content_hash: 'hash_offline_rung_nhi',
          revision: 1,
          import_method: 'FILE_PICKER',
          sync_status: 'PENDING_SYNC',
        },
      });
      await new Promise((r) => setTimeout(r, 80));
      const trySync = await window.MedAtlasGitHubSync.syncNow();
      return { trySyncOk: trySync.ok, queueLen: window.MedAtlasGitHubSync.getQueue().length };
    })()`);
    await cdpA.send('Page.reload', { ignoreCache: true });
    await waitForAppReady(cdpA);
    const offlineAfterReload = await cdpA.evalJs(`window.MedAtlasGitHubSync.getQueue().some((q) => q.lesson_id === 'rung-nhi-offline')`);
    assert('G5-13', 'Offline edit stays queued in IndexedDB across reload', offlineState.trySyncOk === false && offlineAfterReload === true);

    // G5-14: Reconnect flushes queue -> Device B receives offline lesson
    mockGh.state.offline = false;
    const reconnectA = await cdpA.evalJs(`(async () => {
      const res = await window.MedAtlasGitHubSync.syncNow();
      return { ok: res.ok, queueLen: window.MedAtlasGitHubSync.getQueue().length };
    })()`);
    const reconnectB = await cdpB.evalJs(`(async () => {
      const res = await window.MedAtlasGitHubSync.syncNow();
      const les = window.MedAtlasLessonRegistry.getLesson('noi-tim-mach-sync', 'rung-nhi-offline');
      return { ok: res.ok, hasOfflineLesson: Boolean(les) };
    })()`);
    assert('G5-14', 'Reconnect flushes queue and syncs offline lesson to Device B', reconnectA.ok && reconnectA.queueLen === 0 && reconnectB.ok && reconnectB.hasOfflineLesson);

    // G5-15 & G5-16: Soft Delete (Tombstone) propagates A -> B without hard destruction
    const delA = await cdpA.evalJs(`(async () => {
      await window.MedAtlasGitHubSync.softDeleteLesson('noi-tim-mach-sync', 'rung-nhi-offline');
      const res = await window.MedAtlasGitHubSync.syncNow();
      const merged = window.MedAtlasLessonRegistry.mergeCatalog({ years: [{ id: 'y5', locked: false, subjects: [] }] });
      const subj = merged.years[0].subjects.find((s) => s.id === 'noi-tim-mach-sync');
      const stillInCatalog = Boolean(subj?.lessons?.some((l) => l.id === 'rung-nhi-offline'));
      return { ok: res.ok, stillInCatalog, tombCount: window.MedAtlasLessonRegistry.getTombstones().length };
    })()`);
    assert('G5-15', 'Soft delete hides lesson from Device A catalog & pushes tombstone', delA.ok && delA.stillInCatalog === false && delA.tombCount >= 1);

    const delB = await cdpB.evalJs(`(async () => {
      const res = await window.MedAtlasGitHubSync.syncNow();
      const merged = window.MedAtlasLessonRegistry.mergeCatalog({ years: [{ id: 'y5', locked: false, subjects: [] }] });
      const subj = merged.years[0].subjects.find((s) => s.id === 'noi-tim-mach-sync');
      const stillInCatalog = Boolean(subj?.lessons?.some((l) => l.id === 'rung-nhi-offline'));
      return { ok: res.ok, stillInCatalog, tombCount: window.MedAtlasLessonRegistry.getTombstones().length };
    })()`);
    assert('G5-16', 'Device B applies remote tombstone & hides lesson cleanly', delB.ok && delB.stillInCatalog === false && delB.tombCount >= 1);

    // G5-17: Restore deleted lesson on Device A -> propagates back to Device B
    const restoreA = await cdpA.evalJs(`(async () => {
      await window.MedAtlasGitHubSync.restoreDeletedLesson('noi-tim-mach-sync', 'rung-nhi-offline');
      const res = await window.MedAtlasGitHubSync.syncNow();
      return { ok: res.ok };
    })()`);
    const restoreB = await cdpB.evalJs(`(async () => {
      const res = await window.MedAtlasGitHubSync.syncNow();
      const merged = window.MedAtlasLessonRegistry.mergeCatalog({ years: [{ id: 'y5', locked: false, subjects: [] }] });
      const subj = merged.years[0].subjects.find((s) => s.id === 'noi-tim-mach-sync');
      const backInCatalog = Boolean(subj?.lessons?.some((l) => l.id === 'rung-nhi-offline'));
      return { ok: res.ok, backInCatalog };
    })()`);
    assert('G5-17', 'Restored lesson syncs back to Device B catalog', restoreA.ok && restoreB.ok && restoreB.backInCatalog);

    // G5-18: History tab renders sync history
    const histUi = await cdpA.evalJs(`(async () => {
      window.MedAtlasGitHubSyncUI.open('history');
      await new Promise((r) => setTimeout(r, 100));
      const histCount = window.MedAtlasGitHubSync.getSyncHistory().length;
      const cards = document.querySelectorAll('#ghSyncModalBody .bs-card').length;
      return { histCount, cards };
    })()`);
    assert('G5-18', 'Sync History tab renders recent sync records', histUi.histCount >= 3 && histUi.cards >= 3);

    // G5-19 & G5-20: Zero runtime/console errors on both devices
    const errsA = [...cdpA.pageErrors, ...cdpA.consoleErrors];
    const errsB = [...cdpB.pageErrors, ...cdpB.consoleErrors];
    assert('G5-19', 'Zero runtime page/console errors on Device A', errsA.length === 0, errsA.join(' | '));
    assert('G5-20', 'Zero runtime page/console errors on Device B', errsB.length === 0, errsB.join(' | '));
  } finally {
    try { cdpA?.ws?.close(); } catch (_) {}
    try { cdpB?.ws?.close(); } catch (_) {}
    try { procA.kill(); } catch (_) {}
    try { procB.kill(); } catch (_) {}
    try { mockGh.server.close(); } catch (_) {}
    try { webSrv.close(); } catch (_) {}
    await new Promise((r) => setTimeout(r, 400));
    try { fs.rmSync(profileA, { recursive: true, force: true }); } catch (_) {}
    try { fs.rmSync(profileB, { recursive: true, force: true }); } catch (_) {}
  }

  const passed = results.filter((r) => r.pass).length;
  console.log(`\nA03-G.5 Summary: ${passed}/${results.length} PASS`);
  process.exit(passed === results.length ? 0 : 1);
}

run().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
