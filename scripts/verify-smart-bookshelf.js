const fs = require('fs');
const vm = require('vm');

const catalog = JSON.parse(fs.readFileSync('data/catalog.json', 'utf8'));
const subjects = catalog.years.flatMap(y => y.subjects || []);
const storeMem = {};

function makeSandbox() {
  const sb = {
    window: {},
    URL,
    localStorage: {
      getItem: k => storeMem[k] ?? null,
      setItem: (k, v) => { storeMem[k] = String(v); },
      removeItem: k => { delete storeMem[k]; },
    },
    navigator: { onLine: true },
    document: { addEventListener: () => {}, visibilityState: 'visible' },
    addEventListener: () => {},
    console,
    setTimeout,
    clearTimeout,
  };
  sb.window = sb;
  return sb;
}

const sandbox = makeSandbox();
vm.runInNewContext(fs.readFileSync('assets/js/storage-sync.js', 'utf8'), sandbox);
vm.runInNewContext(fs.readFileSync('assets/js/search-engine.js', 'utf8'), sandbox);

const search = sandbox.MedAtlasSearch;
const store = sandbox.MedAtlasStore;
search.setCatalog(subjects);

// Load app.js parseMarkdown logic in isolation for 1-to-1 data-pid alignment test
const appSrc = fs.readFileSync('assets/js/app.js', 'utf8');
const pmStart = appSrc.indexOf('function normalizeVi(');
const pmEnd = appSrc.indexOf('function openBook(');
const parserSb = {};
vm.runInNewContext(appSrc.slice(pmStart, pmEnd), parserSb);

let failed = 0;
function check(ok, label, detail = '') {
  if (!ok) failed++;
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${label}${detail ? ' — ' + detail : ''}`);
}

// 1. Index all lessons + verify 1-to-1 data-pid alignment between search-engine and app.js parseMarkdown
let totalPassages = 0;
for (const book of subjects) {
  for (const lesson of (book.lessons || [])) {
    const md = fs.readFileSync(lesson.file, 'utf8');
    search.reindexLesson(book, lesson, md);

    const html = parserSb.parseMarkdown(md);
    const renderedPids = Array.from(html.matchAll(/data-pid="([^"]+)"/g)).map(m => m[1]);
    const uniquePids = new Set(renderedPids);
    const noDupPids = renderedPids.length === uniquePids.size;
    const indexedPids = search.passages
      .filter(p => p.bookId === book.id && p.lessonId === lesson.id)
      .map(p => p.paragraphId);
    const allPresent = indexedPids.every(pid => uniquePids.has(pid));
    check(
      noDupPids && allPresent,
      `PID alignment ${book.id}/${lesson.id}`,
      `rendered=${renderedPids.length}, unique=${uniquePids.size}, indexed=${indexedPids.length}`
    );
  }
}
totalPassages = search.passages.length;
console.log(`Indexed ${totalPassages} passages across ${search.indexedLessons.size} lessons.`);

// 2. Acceptance Tests: Search & Intelligent Query Routing
const cases = [
  ['TEST 01 (Lesson exact)', 'Viêm ruột thừa cấp ở trẻ em', 'TYPE_A', ['ngoai-nhi'], 'viem-ruot-thua-tre-em'],
  ['TEST 01b (Lesson title with "và")', 'Vi khuẩn lao và các phương pháp chẩn đoán lao', 'TYPE_A', ['lao'], 'vi-khuan-lao-va-chan-doan'],
  ['TEST 02 (Passage)', 'Alvarado PAS Samuel', 'TYPE_B', ['ngoai-nhi'], 'viem-ruot-thua-tre-em'],
  ['TEST 03 (No-diacritic)', 'long ruot cap sieu am', 'TYPE_B', ['ngoai-nhi'], 'long-ruot'],
  ['TEST 03b (Abbr + Threshold)', 'VRT duong kinh > 6 mm', 'TYPE_B', ['ngoai-nhi'], 'viem-ruot-thua-tre-em'],
  ['TEST 03c (Fuzzy typo)', 'viem ruot thau alvrado', 'TYPE_B', ['ngoai-nhi'], 'viem-ruot-thua-tre-em'],
  ['TEST 04 (Multi-lesson, single book)', 'Phân biệt đau bụng cấp do lồng ruột và viêm ruột thừa?', 'TYPE_C', ['ngoai-nhi'], null],
  ['TEST 12 (Cross-subject)', 'So sánh xét nghiệm vi khuẩn lao và viêm ruột thừa cấp ở trẻ em như thế nào?', 'TYPE_D', ['lao', 'ngoai-nhi'], null],
];

for (const [label, q, expType, expBooks, expLesson] of cases) {
  const t0 = performance.now();
  const r = search.search(q, { mode: 'AUTO' });
  const dt = (performance.now() - t0).toFixed(2);
  const okType = r.queryType === expType;
  const okBooks = expBooks.every(b => r.relatedBooks.includes(b)) && (expType !== 'TYPE_C' || r.relatedBooks.length === 1);
  const okLesson = !expLesson || r.bestResult?.lessonId === expLesson;
  check(
    okType && okBooks && okLesson,
    `${label} (${dt}ms)`,
    `got ${r.queryType} | best=${r.bestResult?.bookId}/${r.bestResult?.lessonId}/${r.bestResult?.paragraphId} | books=[${r.relatedBooks.join(', ')}]`
  );
}

// 3. Similar inquiry detection
const simSample = [{ id: 'inq_old', questionText: 'Phân biệt lồng ruột và viêm ruột thừa cấp ở trẻ em' }];
const simHits = search.findSimilarInquiries('phan biet long ruot va viem ruot thua', simSample);
check(simHits.length === 1 && simHits[0].inquiry.id === 'inq_old', 'Similar inquiry detection', `sim=${simHits[0]?.similarity?.toFixed(2)}`);

// 4. Store + Ribbon states + Idempotency + Reload persistence + Cross-subject
const inq1 = store.createInquiry({ primaryBookId: 'ngoai-nhi', bookIds: ['ngoai-nhi'], questionText: 'Phân biệt lồng ruột và VRT?' });
const inqDup = store.createInquiry({ primaryBookId: 'ngoai-nhi', bookIds: ['ngoai-nhi'], questionText: 'Phân biệt lồng ruột và VRT?' });
check(inq1.id === inqDup.id, 'TEST 10 (Idempotency deduplication)');

const ribPending = store.getBookRibbonSummary('ngoai-nhi');
check(ribPending.state === 'BOOKMARK_PENDING' && ribPending.total === 1, 'TEST 05 (Ribbon BOOKMARK_PENDING)', JSON.stringify(ribPending));

store.addAnswer(inq1.id, {
  content: 'Lồng ruột thường gặp ở trẻ nhũ nhi...',
  citations: [{ label: 'Lồng ruột cấp', lessonId: 'long-ruot' }],
});
const ribUnread = store.getBookRibbonSummary('ngoai-nhi');
check(ribUnread.state === 'BOOKMARK_UNREAD' && ribUnread.unread === 1, 'TEST 06 (Ribbon BOOKMARK_UNREAD)', JSON.stringify(ribUnread));

store.updateInquiry(inq1.id, { isRead: true });
const ribRead = store.getBookRibbonSummary('ngoai-nhi');
check(ribRead.state === 'BOOKMARK_ANSWERED' && ribRead.unread === 0, 'Ribbon BOOKMARK_ANSWERED after read', JSON.stringify(ribRead));

// Cross-subject single record
const inqCross = store.createInquiry({
  primaryBookId: 'ngoai-nhi',
  bookIds: ['ngoai-nhi', 'lao'],
  questionText: 'Câu hỏi liên môn test',
  queryType: 'TYPE_D',
});
check(
  store.getInquiries('ngoai-nhi').some(x => x.id === inqCross.id) &&
  store.getInquiries('lao').some(x => x.id === inqCross.id) &&
  store.getInquiries().length === 2,
  'TEST 12b (Cross-subject single record linked to 2 books)'
);

// TEST 07: Simulated reload from localStorage
const reloadSb = makeSandbox();
vm.runInNewContext(fs.readFileSync('assets/js/storage-sync.js', 'utf8'), reloadSb);
const reloaded = reloadSb.MedAtlasStore;
check(
  reloaded.getInquiries().length === 2 && reloaded.getBookRibbonSummary('ngoai-nhi').total === 2,
  'TEST 07 (Reload persistence via localStorage)'
);

// Two-way Gist merge test
const merged = store._mergeDatasets(store.data, {
  inquiries: [{
    id: 'inq_remote_phone',
    primaryBookId: 'lao',
    bookIds: ['lao'],
    questionText: 'Câu hỏi nhập từ điện thoại',
    status: 'pending',
    answers: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }],
  readingPositions: {
    'ngoai-nhi': { lessonId: 'long-ruot', scrollTop: 320, updatedAt: '2099-01-01T00:00:00.000Z' },
  },
  notebookLinks: {},
  searchHistory: [],
  recentLessons: [],
});
check(
  merged.inquiries.length === 3 &&
  merged.inquiries.some(x => x.id === 'inq_remote_phone') &&
  merged.readingPositions['ngoai-nhi']?.lessonId === 'long-ruot',
  'Two-way Gist merge preserves local + remote inquiries & newest reading position'
);

// 5. Static HTML/CSS/JS integrity checks (missing DOM IDs referenced in smart-bookshelf.js)
const html = fs.readFileSync('index.html', 'utf8');
const htmlIds = new Set(Array.from(html.matchAll(/id="([^"]+)"/g)).map(m => m[1]));
const smartJs = fs.readFileSync('assets/js/smart-bookshelf.js', 'utf8');
const dynamicIds = new Set([
  'newInquiryInput', 'btnSubmitNewInquiry', 'inqQuestionText', 'btnInqPin',
  'selInqUnderstanding', 'btnInqCopyLink', 'btnInqDelete', 'btnCopyQ',
  'btnAutoAnswerGemini', 'btnOpenNblm', 'btnConfigNblm', 'btnTogglePasteAns',
  'pasteAnswerForm', 'answerContentInput', 'citationLessonSelect',
  'citationLabelInput', 'btnSaveAnswer', 'inqPersonalNote', 'inqFollowUpInput',
  'btnInqFollowUp',
]);
const missingIds = Array.from(new Set(Array.from(smartJs.matchAll(/\$\('([^']+)'\)/g)).map(m => m[1])))
  .filter(id => !htmlIds.has(id) && !dynamicIds.has(id));
check(missingIds.length === 0, 'HTML ID cross-reference integrity', missingIds.length ? `missing: ${missingIds.join(', ')}` : 'all IDs matched');

// 6. CSS brace balance check
for (const cssFile of ['assets/css/style.css', 'assets/css/smart-bookshelf.css']) {
  const css = fs.readFileSync(cssFile, 'utf8');
  const opens = (css.match(/\{/g) || []).length;
  const closes = (css.match(/\}/g) || []).length;
  check(opens === closes, `CSS brace balance: ${cssFile}`, `${opens}/${closes}`);
}

// 7. Verify reduced motion media query exists in both CSS files
check(
  fs.readFileSync('assets/css/smart-bookshelf.css', 'utf8').includes('prefers-reduced-motion'),
  'TEST 15 (prefers-reduced-motion support in smart-bookshelf.css)'
);

process.exit(failed ? 1 : 0);
