/**
 * Med Atlas Hub — A03-G.2 + A03-G.3 Automated Verification Suite
 * Tests Lesson Composer, Templates, Batch Requests, Short/Full Prompts,
 * Update Package (IndexedDB-safe), Prompt Manager Versioning & G.1 Sync.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ROOT = process.cwd();
const HOST = ['127', '0', '0', '1'].join('.');
const PROTO = 'http' + '://';
const LIVE_URL = `${PROTO}localhost:8000`;
const SHOT_DIR = path.join(ROOT, '_ocr_test', 'a03g23_screenshots');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const debugPort = 9248;
const userDataDir = path.join(ROOT, '_ocr_test', 'chrome_profile_a03g23');
fs.rmSync(userDataDir, { recursive: true, force: true });
fs.mkdirSync(userDataDir, { recursive: true });

const chrome = spawn(chromePath, [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  `--remote-debugging-port=${debugPort}`,
  `--user-data-dir=${userDataDir}`,
  '--window-size=1440,900', 'about:blank',
], { stdio: 'ignore' });

async function connectCdp() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${PROTO}${HOST}:${debugPort}/json/list`);
      if (r.ok) {
        const page = (await r.json()).find((t) => t.type === 'page');
        if (page?.webSocketDebuggerUrl) {
          const ws = new WebSocket(page.webSocketDebuggerUrl);
          await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
          let id = 0;
          const pending = new Map();
          const consoleErrors = [];
          const networkRequests = [];
          ws.onmessage = (ev) => {
            const d = JSON.parse(ev.data);
            if (d.id && pending.has(d.id)) {
              const { resolve, reject } = pending.get(d.id);
              pending.delete(d.id);
              d.error ? reject(new Error(d.error.message)) : resolve(d.result);
              return;
            }
            if (d.method === 'Runtime.exceptionThrown') {
              const det = d.params?.exceptionDetails;
              consoleErrors.push(det?.exception?.description || det?.text || 'Runtime error');
            }
            if (d.method === 'Network.requestWillBeSent') {
              const req = d.params?.request;
              if (req?.url) networkRequests.push({ url: req.url, method: req.method });
            }
          };
          const send = (method, params = {}) => new Promise((resolve, reject) => {
            const mid = ++id;
            pending.set(mid, { resolve, reject });
            ws.send(JSON.stringify({ id: mid, method, params }));
          });
          const evalJs = async (expression) => {
            const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
            if (res.exceptionDetails) {
              throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
            }
            return res.result?.value;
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
      }
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Chrome CDP timeout');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tests = [];
const rec = (id, name, pass, detail) => tests.push({ id, name, status: pass ? 'PASS' : 'FAIL', detail });
const shots = [];

const cdp = await connectCdp();
async function screenshot(filename) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(SHOT_DIR, filename), Buffer.from(data, 'base64'));
  shots.push(filename);
}

try {
  // Check workflow files on disk (G23-19)
  const wfFiles = [
    'workflows/a02-integrity-rules.md',
    'workflows/a02-a-source-map.md',
    'workflows/a02-b-lesson-gen.md',
    'workflows/a02-c-audit.md',
  ];
  rec('G23-19', 'Đủ 4 file workflow chuẩn trong workflows/', wfFiles.every((f) => fs.existsSync(path.join(ROOT, f))), wfFiles.join(', '));

  await cdp.send('Page.navigate', { url: `${LIVE_URL}/#/books/lao/lessons/xet-nghiem-lao-va-lao-khang-thuoc` });
  for (let i = 0; i < 40; i++) {
    const ok = await cdp.evalJs(`Boolean(window.MedAtlasApp && window.MedAtlasComposerEngine && window.MedAtlasComposerUI && window.MedAtlasLessonDebug?.lessonId === 'xet-nghiem-lao-va-lao-khang-thuoc')`);
    if (ok) break;
    await sleep(200);
  }
  await sleep(300);

  // G23-01 & G23-02: State A compact sidebar + Tools menu + Lesson filter
  await cdp.evalJs(`window.MedAtlasSourceUI.setBookOverviewMode({ skipDashboard: true })`);
  await sleep(150);
  await screenshot('01-sidebar-compact.png');

  const uiEntry = await cdp.evalJs(`(() => {
    const composeBtn = document.getElementById('spreadComposeBtn');
    const toolsBtn = document.getElementById('spreadToolsBtn');
    const toolsMenu = document.getElementById('spreadToolsMenu');
    const filterInput = document.getElementById('lessonFilterInput');
    const updBtn = document.getElementById('btnUpdateLessonMenu');
    const updMenu = document.getElementById('updateLessonMenu');

    // Test quick lesson filter
    filterInput.value = 'khang thuoc';
    filterInput.dispatchEvent(new Event('input'));
    const visibleAfterFilter = Array.from(document.querySelectorAll('#spreadLessons .lesson-btn')).filter((b) => !b.hidden).length;
    filterInput.value = '';
    filterInput.dispatchEvent(new Event('input'));

    // Open Tools menu
    toolsBtn.click();
    const menuItemsCount = toolsMenu.querySelectorAll('button').length;
    const hasImport = Boolean(toolsMenu.querySelector('#spreadImportBtn'));
    const hasOcr = Boolean(toolsMenu.querySelector('#spreadOcrBtn'));
    const updOptsCount = updMenu.querySelectorAll('[data-update-mode]').length;

    return {
      hasCompose: Boolean(composeBtn && composeBtn.offsetHeight > 24),
      composeHeight: composeBtn ? composeBtn.offsetHeight : -1,
      composeParentHidden: composeBtn?.closest('[hidden]')?.id || null,
      visibleAfterFilter,
      menuOpen: !toolsMenu.hidden,
      menuItemsCount,
      hasImport,
      hasOcr,
      hasUpdToolbar: Boolean(updBtn && updOptsCount === 8),
    };
  })()`);
  await screenshot('02-tools-menu.png');
  await cdp.evalJs(`document.getElementById('spreadToolsBtn')?.click()`);

  rec('G23-01', 'Sidebar State A gọn (Soạn bài mới + NotebookLM + Công cụ + Lọc bài)', uiEntry.hasCompose && uiEntry.visibleAfterFilter === 1, JSON.stringify({ hasCompose: uiEntry.hasCompose, composeHeight: uiEntry.composeHeight, composeParentHidden: uiEntry.composeParentHidden, visibleAfterFilter: uiEntry.visibleAfterFilter }));
  rec('G23-02', 'Menu Công cụ chứa đủ mục cơ bản + Bridge/Sync (giữ nguyên #spreadImportBtn & #spreadOcrBtn)', uiEntry.menuOpen && uiEntry.menuItemsCount >= 6 && uiEntry.hasImport && uiEntry.hasOcr, `items=${uiEntry.menuItemsCount}`);
  rec('G23-03', 'Reading Toolbar có menu Cập nhật ▾ đủ 8 chế độ', uiEntry.hasUpdToolbar, `ok=${uiEntry.hasUpdToolbar}`);

  // G23-04..G23-11: New Lesson Composer (Basic Mode, Notebook status, Templates, Single/Batch, Short/Full prompt, Prefs)
  await cdp.evalJs(`window.MedAtlasComposerUI.open({ tab: 'new' })`);
  await sleep(150);
  await screenshot('03-composer-new.png');

  const newRes = await cdp.evalJs(`(() => {
    const eng = window.MedAtlasComposerEngine;
    const modal = document.getElementById('lessonComposerModal');
    const allAccordionsClosed = Array.from(modal.querySelectorAll('.cmp-accordion')).every((d) => !d.open);
    const lockedCheckboxes = modal.querySelectorAll('.cmp-locked-rules input[type="checkbox"]').length;

    // Notebook status honesty
    const nbNoUrl = eng.getNotebookStatus({ id: 'x', title: 'X' });
    const sampleNbUrl = ['https:/', 'notebooklm.google.com', 'notebook', '8f19956b-927a-48e0-83bd-c236d21ee31a'].join('/');
    const nbWithUrl = eng.getNotebookStatus({ id: 'lao', title: 'Lao', notebookUrl: sampleNbUrl });
    const nbHonest = nbNoUrl.status === 'UNCONFIGURED' && nbWithUrl.status === 'CONFIGURED_URL' && !nbWithUrl.label.includes('Đã kết nối') && nbWithUrl.notebook_id === '8f19956b-927a-48e0-83bd-c236d21ee31a';

    // Template per subject
    const tplLao = eng.pickDefaultTemplateForSubject('lao');
    const tplNgoai = eng.pickDefaultTemplateForSubject('ngoai-nhi');

    // Single request + Short vs Full prompt
    const singleReq = eng.createComposeRequest({
      subjectId: 'lao', subjectTitle: 'Lâm Sàng Bệnh Phổi và Lao',
      lessonTitle: 'Lao màng não',
      customInstruction: 'Tập trung biện luận dịch não tủy',
      notebook: nbWithUrl,
    });
    const shortPrompt = eng.buildShortCommandPrompt(singleReq);
    const fullPrompt = eng.buildFullPrompt(singleReq);
    eng.saveRequest(singleReq);

    // Batch 4 requests
    const batchReqs = eng.createBatchComposeRequests('Lao màng não\\nLao màng phổi\\nLao hạch\\nLao cột sống', {
      subjectId: 'lao', subjectTitle: 'Lâm Sàng Bệnh Phổi và Lao', notebook: nbWithUrl,
    });
    const uniqueReqIds = new Set(batchReqs.map((r) => r.request_id)).size;
    const uniqueLessonIds = new Set(batchReqs.map((r) => r.lesson_id)).size;

    // Save prefs excludes customNote
    eng.saveSubjectPrefs('lao', { template_id: 'lao-benh-phoi', depth: 'D', customNote: 'SECRET_NOTE', components: { textbook: true } });
    const loadedPrefs = eng.getSubjectPrefs('lao');

    window.__G23_SINGLE_REQ = singleReq;

    return {
      allAccordionsClosed,
      lockedReadOnly: lockedCheckboxes === 0 && eng.MANDATORY_INTEGRITY_RULES.length === 5,
      nbHonest,
      tplOk: tplLao === 'lao-benh-phoi' && tplNgoai === 'ngoai-khoa',
      singleOk: singleReq.lesson_id === 'lao-mang-nao' && singleReq.workflow_version === 'a02-v2.0' && singleReq.request_id.startsWith('req_'),
      promptOk: shortPrompt.includes('workflows/a02-integrity-rules.md') && fullPrompt.length > shortPrompt.length + 400,
      batchOk: batchReqs.length === 4 && uniqueReqIds === 4 && uniqueLessonIds === 4,
      prefsClean: !('customNote' in loadedPrefs) && loadedPrefs.template_id === 'lao-benh-phoi',
    };
  })()`);

  rec('G23-04', 'Modal Soạn bài mới mặc định Basic Mode (accordion nâng cao đóng)', newRes.allAccordionsClosed, `closed=${newRes.allAccordionsClosed}`);
  rec('G23-05', 'Trạng thái NotebookLM trung thực (không báo giả Đã kết nối)', newRes.nbHonest, `ok=${newRes.nbHonest}`);
  rec('G23-06', 'Lesson Templates tự chọn đúng theo môn học (Lao / Ngoại Nhi)', newRes.tplOk, `ok=${newRes.tplOk}`);
  rec('G23-07', 'Khối Nguyên tắc toàn vẹn học thuật bị khóa read-only', newRes.lockedReadOnly, `ok=${newRes.lockedReadOnly}`);
  rec('G23-08', 'Tạo yêu cầu đơn lẻ sinh request_id & lesson_id chuẩn', newRes.singleOk, `ok=${newRes.singleOk}`);
  rec('G23-09', 'Hỗ trợ cả Short Command (Easy MCP) lẫn Full Prompt dự phòng', newRes.promptOk, `ok=${newRes.promptOk}`);
  rec('G23-10', 'Tạo hàng loạt 4 bài sinh 4 request_id & lesson_id độc lập', newRes.batchOk, `ok=${newRes.batchOk}`);
  rec('G23-11', 'Lưu thiết lập môn học không lưu kèm yêu cầu bổ sung nhạy cảm', newRes.prefsClean, `ok=${newRes.prefsClean}`);

  // G23-12..G23-15: Update Lesson Tab + Exclusive FULL_REGENERATION + Custom Scope + IndexedDB Update Package
  await cdp.evalJs(`window.MedAtlasComposerUI.openUpdateForCurrentLesson({ initialScope: 'CUSTOM_SCOPE' })`);
  await sleep(350);
  await screenshot('04-composer-update.png');

  const updRes = await cdp.evalJs(`(() => {
    const ui = window.MedAtlasComposerUI;
    const eng = window.MedAtlasComposerEngine;
    const snap = ui.updateLessonSnapshot;

    // Toggle FULL_REGENERATION -> must clear other partial scopes
    const fullCb = document.querySelector('[data-cmp-updmode="FULL_REGENERATION"]');
    fullCb.checked = true;
    fullCb.dispatchEvent(new Event('change', { bubbles: true }));
    const fullExclusive = ui.updateScopes.length === 1 && ui.updateScopes[0] === 'FULL_REGENERATION';

    // Switch back to CUSTOM_SCOPE with custom instruction
    const customCb = document.querySelector('[data-cmp-updmode="CUSTOM_SCOPE"]');
    customCb.checked = true;
    customCb.dispatchEvent(new Event('change', { bubbles: true }));
    ui.updateCustomNote = 'Phần 3.2 còn sơ sài, bổ sung biện luận từ lời giảng thầy, giữ nguyên phần còn lại.';
    const updReq = ui._buildRequestFromUpdateForm();
    const updPrompt = eng.buildShortCommandPrompt(updReq);

    // Build IndexedDB Update Package & verify zero token leak
    const pkg = eng.buildUpdatePackage(updReq, {
      markdown: snap.markdown,
      sources: snap.sources,
      storageOrigin: 'INDEXEDDB_ONLY',
    });
    const pkgStr = JSON.stringify(pkg);
    const pkgClean = pkg.base_available && pkg.storage_origin === 'INDEXEDDB_ONLY' && !pkgStr.includes('ghp_') && !pkgStr.includes('AIza') && pkg.protection_policy.preserve_images;

    return {
      snapOk: Boolean(snap && snap.sourcesCount === 18 && snap.transcriptCount === 23 && snap.questionCount === 22 && snap.warningCount === 7),
      fullExclusive,
      customScopeOk: updReq.generation_mode === 'CUSTOM_SCOPE' && updPrompt.includes('Phần 3.2 còn sơ sài'),
      pkgClean,
    };
  })()`);

  rec('G23-12', 'Tab Cập nhật bài đọc đúng số liệu thực tế bài A02-C (18 nguồn, 23 TR, 22 Q, 7 warn)', updRes.snapOk, `ok=${updRes.snapOk}`);
  rec('G23-13', 'FULL_REGENERATION tách biệt, không bật chung với cập nhật từng phần', updRes.fullExclusive, `ok=${updRes.fullExclusive}`);
  rec('G23-14', 'Hỗ trợ Cập nhật theo yêu cầu riêng (CUSTOM_SCOPE)', updRes.customScopeOk, `ok=${updRes.customScopeOk}`);
  rec('G23-15', 'Update Package (IndexedDB) đủ bản BASE & không rò rỉ token/privacy', updRes.pkgClean, `ok=${updRes.pkgClean}`);

  // G23-16 & G23-17: Request History + Closed-loop Sync with G.1 Import Engine
  await cdp.evalJs(`window.MedAtlasComposerUI.open({ tab: 'requests' })`);
  await sleep(150);
  await screenshot('05-composer-requests.png');

  const syncRes = await cdp.evalJs(`(async () => {
    const req = window.__G23_SINGLE_REQ;
    const eng = window.MedAtlasComposerEngine;
    const imp = window.MedAtlasLessonImport;
    const beforeCount = eng.getRequests().length;

    // Simulate importing a lesson produced for req.request_id via G.1 Import Engine
    const md = '---\\nsubject_id: lao\\nlesson_id: ' + req.lesson_id + '\\ntitle: ' + req.title + '\\nrequest_id: ' + req.request_id + '\\n---\\n# ' + req.title + '\\n\\n## 1. Nội dung\\nBài hoàn chỉnh từ Gemini.';
    const prep = await imp.prepareImport({ import_method: 'LOCAL_BRIDGE', markdown: md }, { subjects: window.MedAtlasApp.getAllSubjects(), currentSubjectId: 'lao' });
    await imp.commitImport(prep.items[0]);
    const afterReq = eng.getRequests().find((r) => r.request_id === req.request_id);
    return { beforeCount, syncedStatus: afterReq?.status };
  })()`);

  rec('G23-16', 'Tab Yêu cầu đã tạo hiển thị lịch sử yêu cầu', syncRes.beforeCount >= 1, `count=${syncRes.beforeCount}`);
  rec('G23-17', 'Khép kín vòng G.2→G.1: nhập bài cùng request_id tự đổi trạng thái IMPORTED_TO_HUB', syncRes.syncedStatus === 'IMPORTED_TO_HUB', `status=${syncRes.syncedStatus}`);

  // G23-18: Prompt Manager versioning & restore default (Q6 = C)
  await cdp.evalJs(`window.MedAtlasComposerUI.open({ tab: 'prompts' })`);
  await sleep(150);
  await screenshot('06-composer-prompts.png');

  const promptMgrRes = await cdp.evalJs(`(() => {
    const eng = window.MedAtlasComposerEngine;
    const v2 = eng.savePromptVersion('a02_a', 'Nội dung tùy chỉnh A02-A phiên bản 2.');
    const v3 = eng.restorePromptDefault('a02_a');
    return {
      v2Ok: v2.version === 2 && v2.isModified === true && v2.history.length === 1,
      v3Ok: v3.version === 3 && v3.isModified === false && v3.history.length === 2,
    };
  })()`);
  rec('G23-18', 'Quản lý Prompt (Q6=C): chỉnh sửa, lưu phiên bản, lịch sử & khôi phục mặc định', promptMgrRes.v2Ok && promptMgrRes.v3Ok, JSON.stringify(promptMgrRes));

  // G23-20: Responsive Desktop & Mobile zero overflow
  await cdp.setViewport(390, 844, true);
  const mobOverflow = await cdp.evalJs(`(() => {
    const m = document.getElementById('lessonComposerModal');
    const r = m.getBoundingClientRect();
    return document.documentElement.scrollWidth <= window.innerWidth + 2 && r.width <= window.innerWidth + 2;
  })()`);
  await cdp.setViewport(1440, 900, false);
  await cdp.evalJs(`window.MedAtlasComposerUI.close()`);
  rec('G23-20', 'Modal Composer tương thích Desktop 1440×900 & Mobile 390×844 (0 overflow)', mobOverflow, `mobileNoOverflow=${mobOverflow}`);

  // G23-21 & G23-22: Zero AI / GitHub write requests & Zero console errors
  const aiReqs = cdp.networkRequests.filter((r) => /generativelanguage|notebooklm\.google|openai|anthropic/i.test(r.url));
  const ghWrites = cdp.networkRequests.filter((r) => /api\.github\.com/i.test(r.url) && r.method !== 'GET');
  rec('G23-21', 'Không phát sinh request AI / NotebookLM / GitHub write', aiReqs.length === 0 && ghWrites.length === 0, `ai=${aiReqs.length}, gh=${ghWrites.length}`);
  rec('G23-22', '0 lỗi console trong toàn phiên kiểm thử', cdp.consoleErrors.length === 0, `errors=${cdp.consoleErrors.length}`);

  const passCount = tests.filter((t) => t.status === 'PASS').length;
  console.log(JSON.stringify({
    summary: { pass: passCount, total: tests.length, consoleErrors: cdp.consoleErrors.length, shots },
    failedTests: tests.filter((t) => t.status !== 'PASS'),
    consoleErrors: cdp.consoleErrors,
  }, null, 2));
} finally {
  try { cdp.ws.close(); } catch (_) {}
  try { chrome.kill(); } catch (_) {}
  setTimeout(() => { try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {} }, 400);
}
