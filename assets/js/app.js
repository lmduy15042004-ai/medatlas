const state = {
  catalog: { subjects: [] },
  viewMode: localStorage.getItem('med-atlas-view') || 'shelf',
  bookmarks: JSON.parse(localStorage.getItem('med-atlas-bookmarks') || '[]'),
  completed: JSON.parse(localStorage.getItem('med-atlas-completed') || '[]'),
  lastRead: JSON.parse(localStorage.getItem('med-atlas-last') || 'null'),
  readerFontSize: parseFloat(localStorage.getItem('med-atlas-font-size') || '17.5'),
  readerFont: localStorage.getItem('med-atlas-font') || 'sans',
  currentSubject: null,
  currentLesson: null,
  searchQuery: '',
};

const el = (id) => document.getElementById(id);

function applyReaderPrefs() {
  document.documentElement.style.setProperty('--reader-size', `${state.readerFontSize}px`);
  const family = state.readerFont === 'serif'
    ? "'Noto Serif', 'Lora', serif"
    : "'Be Vietnam Pro', system-ui, sans-serif";
  document.documentElement.style.setProperty('--reader-font', family);
  const toggle = el('btnFontToggle');
  if (toggle) toggle.textContent = state.readerFont === 'serif' ? 'Sans' : 'Serif';
}

function updateThemeIcon() {
  const theme = document.documentElement.getAttribute('data-theme');
  el('themeIcon').textContent = theme === 'dark' ? '☀' : '☾';
}

function initTheme() {
  updateThemeIcon();
  el('themeToggle').addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('med-atlas-theme', next);
    updateThemeIcon();
  });
}

function normalizeVi(str) {
  return (str || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
}

function getCompletedCount(subject) {
  return subject.lessons.filter(l => state.completed.includes(`${subject.id}:${l.id}`)).length;
}

function renderContinue() {
  const card = el('continueCard');
  if (!state.lastRead) { card.hidden = true; return; }
  const subj = state.catalog.subjects.find(s => s.id === state.lastRead.subjectId);
  const lesson = subj?.lessons.find(l => l.id === state.lastRead.lessonId);
  if (!subj || !lesson) { card.hidden = true; return; }
  el('continueTitle').textContent = `${subj.title} — ${lesson.title}`;
  card.hidden = false;
  el('continueBtn').onclick = () => openLesson(subj, lesson);
}

function renderLibrary() {
  const q = normalizeVi(state.searchQuery);
  const subjects = state.catalog.subjects.filter(s => {
    if (!q) return true;
    if (normalizeVi(s.title).includes(q) || normalizeVi(s.code).includes(q)) return true;
    return s.lessons.some(l => normalizeVi(l.title).includes(q));
  });

  const shelfWrap = el('bookshelfContainer');
  const listWrap = el('listContainer');
  shelfWrap.hidden = state.viewMode !== 'shelf';
  listWrap.hidden = state.viewMode !== 'list';
  el('btnShelfView').classList.toggle('is-active', state.viewMode === 'shelf');
  el('btnListView').classList.toggle('is-active', state.viewMode === 'list');

  if (!subjects.length) {
    shelfWrap.innerHTML = '<p class="subtitle">Không tìm thấy môn học hoặc bài phù hợp.</p>';
    listWrap.innerHTML = '<p class="subtitle">Không tìm thấy môn học hoặc bài phù hợp.</p>';
    return;
  }

  // Shelf view
  shelfWrap.innerHTML = `
    <div class="shelf-row">
      ${subjects.map(s => {
        const done = getCompletedCount(s);
        return `
          <button class="book-card" type="button" data-subject-id="${s.id}" aria-label="Mở môn ${s.title}">
            <div class="book-spine" style="background: linear-gradient(145deg, ${s.spineColor}, #1e1c1a);">
              <span class="spine-code">${s.code}</span>
              <span class="spine-title">${s.title}</span>
              <span class="spine-band"></span>
            </div>
            <div class="book-meta">
              <div class="book-title-below">${s.title}</div>
              <div class="book-progress">${done}/${s.lessons.length} bài hoàn thành</div>
            </div>
          </button>
        `;
      }).join('')}
      <div class="shelf-plank" aria-hidden="true"></div>
    </div>
  `;

  // List view
  listWrap.innerHTML = subjects.map(s => {
    const done = getCompletedCount(s);
    const nb = s.notebookUrl
      ? `<a class="btn-notebook" href="${s.notebookUrl}" target="_blank" rel="noopener noreferrer">NotebookLM ↗</a>`
      : '';
    return `
      <div class="list-row">
        <div>
          <div class="list-row-title">${s.title}</div>
          <div class="list-row-meta">${s.code} · ${s.lessons.length} bài học · Hoàn thành ${done}/${s.lessons.length}</div>
        </div>
        <div class="list-row-actions">
          ${nb}
          <button class="btn-secondary" type="button" data-subject-id="${s.id}">Mở môn</button>
        </div>
      </div>
    `;
  }).join('');

  document.querySelectorAll('[data-subject-id]').forEach(btn => {
    btn.addEventListener('click', () => {
      const subj = state.catalog.subjects.find(x => x.id === btn.dataset.subjectId);
      if (subj) openDrawer(subj);
    });
  });

  renderContinue();
  updateBookmarkCount();
}

function updateBookmarkCount() {
  el('bookmarkCount').textContent = state.bookmarks.length;
}

function renderBookmarks() {
  const wrap = el('bookmarksList');
  if (!state.bookmarks.length) {
    wrap.innerHTML = '<p class="subtitle">Bạn chưa lưu bài học nào.</p>';
    return;
  }
  const items = state.bookmarks.map(key => {
    const [sid, lid] = key.split(':');
    const subj = state.catalog.subjects.find(s => s.id === sid);
    const lesson = subj?.lessons.find(l => l.id === lid);
    if (!subj || !lesson) return '';
    return `
      <div class="list-row">
        <div>
          <div class="list-row-title">${lesson.title}</div>
          <div class="list-row-meta">${subj.title}</div>
        </div>
        <div class="list-row-actions">
          <button class="btn-primary" type="button" data-open="${sid}:${lid}">Đọc lại</button>
        </div>
      </div>
    `;
  }).join('');
  wrap.innerHTML = items || '<p class="subtitle">Bạn chưa lưu bài học nào.</p>';
  wrap.querySelectorAll('[data-open]').forEach(btn => {
    btn.addEventListener('click', () => {
      const [sid, lid] = btn.dataset.open.split(':');
      const subj = state.catalog.subjects.find(s => s.id === sid);
      const lesson = subj?.lessons.find(l => l.id === lid);
      if (subj && lesson) openLesson(subj, lesson);
    });
  });
}

function openDrawer(subject) {
  state.currentSubject = subject;
  el('drawerCategory').textContent = subject.category || 'Môn học';
  el('drawerTitle').textContent = subject.title;
  el('drawerDesc').textContent = subject.description || '';

  const nbBtn = el('drawerNotebookBtn');
  const nbEmpty = el('drawerNotebookEmpty');
  if (subject.notebookUrl) {
    nbBtn.href = subject.notebookUrl;
    nbBtn.hidden = false;
    nbEmpty.hidden = true;
  } else {
    nbBtn.hidden = true;
    nbEmpty.hidden = false;
  }

  const list = el('drawerLessons');
  if (!subject.lessons.length) {
    list.innerHTML = '<p class="subtitle">Chưa có bài soạn nào trong môn này. Hãy thêm file .md vào thư mục content/ và khai báo trong data/catalog.json.</p>';
  } else {
    list.innerHTML = subject.lessons.map(l => {
      const done = state.completed.includes(`${subject.id}:${l.id}`);
      return `
        <button class="lesson-item" type="button" data-lesson-id="${l.id}">
          <span>${l.title}</span>
          <span class="lesson-status ${done ? 'done' : ''}">${done ? 'Đã xong' : 'Chưa học'}</span>
        </button>
      `;
    }).join('');
    list.querySelectorAll('[data-lesson-id]').forEach(btn => {
      btn.addEventListener('click', () => {
        const lesson = subject.lessons.find(x => x.id === btn.dataset.lessonId);
        closeDrawer();
        openLesson(subject, lesson);
      });
    });
  }

  el('drawerBackdrop').hidden = false;
  el('subjectDrawer').hidden = false;
}

function closeDrawer() {
  el('drawerBackdrop').hidden = true;
  el('subjectDrawer').hidden = true;
}

function showView(name) {
  ['libraryView', 'bookmarksView', 'readerView'].forEach(id => {
    el(id).hidden = id !== `${name}View`;
  });
  document.querySelectorAll('.nav-link').forEach(btn => {
    btn.classList.toggle('is-active', btn.dataset.nav === name);
  });
  if (name === 'library') renderLibrary();
  if (name === 'bookmarks') renderBookmarks();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function inlineMd(text) {
  return text
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img alt="$1" src="$2" loading="lazy" />')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

function slugify(s) {
  return normalizeVi(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function parseMarkdown(md) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  let html = '';
  const toc = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Custom Callouts: > [!LECTURER] / > [!VIGNETTE] / > [!LS]
    const calloutMatch = line.match(/^>\s*\[!(LECTURER|VIGNETTE|LS)\]\s*(.*)$/i);
    if (calloutMatch) {
      const kind = calloutMatch[1].toLowerCase();
      const title = calloutMatch[2].trim() || kind.toUpperCase();
      const bodyLines = [];
      i++;
      while (i < lines.length && lines[i].startsWith('>')) {
        bodyLines.push(lines[i].replace(/^>\s?/, ''));
        i++;
      }
      const inner = bodyLines.map(l => l.trim() === '' ? '' : `<p>${inlineMd(l)}</p>`).join('');
      const cls = kind === 'lecturer' ? 'callout-lecturer' : kind === 'vignette' ? 'callout-vignette' : 'callout-ls';
      html += `<div class="callout ${cls}"><div class="callout-title">${inlineMd(title)}</div>${inner}</div>`;
      continue;
    }

    // Headings
    const hMatch = line.match(/^(#{1,3})\s+(.*)$/);
    if (hMatch) {
      const depth = hMatch[1].length;
      const text = hMatch[2].trim();
      const id = slugify(text);
      if (depth >= 2) toc.push({ depth, text, id });
      html += `<h${depth} id="${id}">${inlineMd(text)}</h${depth}>`;
      i++;
      continue;
    }

    // Tables
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:-]+\|/.test(lines[i + 1])) {
      const headers = line.split('|').map(c => c.trim()).filter(Boolean);
      i += 2;
      let rows = '';
      while (i < lines.length && lines[i].includes('|')) {
        const cols = lines[i].split('|').map(c => c.trim()).filter(Boolean);
        rows += `<tr>${cols.map(c => `<td>${inlineMd(c)}</td>`).join('')}</tr>`;
        i++;
      }
      html += `<table><thead><tr>${headers.map(h => `<th>${inlineMd(h)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`;
      continue;
    }

    // Lists
    if (/^\s*[-*]\s+/.test(line)) {
      let items = '';
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items += `<li>${inlineMd(lines[i].replace(/^\s*[-*]\s+/, ''))}</li>`;
        i++;
      }
      html += `<ul>${items}</ul>`;
      continue;
    }

    if (line.trim() === '') { i++; continue; }
    html += `<p>${inlineMd(line)}</p>`;
    i++;
  }

  return { html, toc };
}

async function openLesson(subject, lesson) {
  state.currentSubject = subject;
  state.currentLesson = lesson;
  state.lastRead = { subjectId: subject.id, lessonId: lesson.id };
  localStorage.setItem('med-atlas-last', JSON.stringify(state.lastRead));

  showView('reader');
  el('readerBreadcrumbs').innerHTML = `
    <button type="button" id="bcLib">Thư viện</button>
    <span>/</span>
    <button type="button" id="bcSubj">${subject.title}</button>
    <span>/</span>
    <span>${lesson.title}</span>
  `;
  el('bcLib').onclick = () => showView('library');
  el('bcSubj').onclick = () => openDrawer(subject);

  const nb = el('readerNotebookLink');
  if (subject.notebookUrl) {
    nb.href = subject.notebookUrl;
    nb.hidden = false;
  } else {
    nb.hidden = true;
  }

  const key = `${subject.id}:${lesson.id}`;
  el('btnBookmarkLesson').textContent = state.bookmarks.includes(key) ? 'Đã lưu' : 'Lưu bài';
  el('btnCompleteLesson').textContent = state.completed.includes(key) ? 'Đã hoàn thành ✓' : 'Đánh dấu hoàn thành';

  el('readerMeta').textContent = `${subject.title} · Cập nhật từ file ${lesson.file}`;
  el('readerContent').innerHTML = '<p class="subtitle">Đang tải nội dung bài học...</p>';

  try {
    const res = await fetch(lesson.file);
    if (!res.ok) throw new Error('Không tìm thấy file bài học');
    const md = await res.text();
    const { html, toc } = parseMarkdown(md);
    el('readerContent').innerHTML = html;
    el('tocNav').innerHTML = toc.map(t =>
      `<a class="toc-link depth-${t.depth}" href="#${t.id}">${t.text}</a>`
    ).join('');
  } catch (err) {
    el('readerContent').innerHTML = `<div class="callout callout-ls"><div class="callout-title">Không tải được file Markdown</div><p>${err.message}. Lưu ý: khi mở file trực tiếp bằng <code>file://</code> trình duyệt sẽ chặn fetch — hãy chạy qua GitHub Pages hoặc <code>python -m http.server</code>.</p></div>`;
    el('tocNav').innerHTML = '';
  }

  const idx = subject.lessons.findIndex(l => l.id === lesson.id);
  el('btnPrevLesson').disabled = idx <= 0;
  el('btnNextLesson').disabled = idx >= subject.lessons.length - 1;
  el('btnPrevLesson').onclick = () => idx > 0 && openLesson(subject, subject.lessons[idx - 1]);
  el('btnNextLesson').onclick = () => idx < subject.lessons.length - 1 && openLesson(subject, subject.lessons[idx + 1]);
}

async function init() {
  initTheme();
  applyReaderPrefs();

  const res = await fetch('data/catalog.json');
  state.catalog = await res.json();

  el('btnShelfView').onclick = () => {
    state.viewMode = 'shelf';
    localStorage.setItem('med-atlas-view', 'shelf');
    renderLibrary();
  };
  el('btnListView').onclick = () => {
    state.viewMode = 'list';
    localStorage.setItem('med-atlas-view', 'list');
    renderLibrary();
  };
  el('globalSearch').addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    showView('library');
  });
  el('brandHome').addEventListener('click', (e) => {
    e.preventDefault();
    showView('library');
  });
  document.querySelectorAll('.nav-link').forEach(btn => {
    btn.addEventListener('click', () => showView(btn.dataset.nav));
  });
  el('closeDrawer').onclick = closeDrawer;
  el('drawerBackdrop').onclick = closeDrawer;
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeDrawer();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      el('globalSearch').focus();
    }
  });

  el('btnFontDecrease').onclick = () => {
    state.readerFontSize = Math.max(15, state.readerFontSize - 1);
    localStorage.setItem('med-atlas-font-size', state.readerFontSize);
    applyReaderPrefs();
  };
  el('btnFontIncrease').onclick = () => {
    state.readerFontSize = Math.min(22, state.readerFontSize + 1);
    localStorage.setItem('med-atlas-font-size', state.readerFontSize);
    applyReaderPrefs();
  };
  el('btnFontToggle').onclick = () => {
    state.readerFont = state.readerFont === 'serif' ? 'sans' : 'serif';
    localStorage.setItem('med-atlas-font', state.readerFont);
    applyReaderPrefs();
  };
  el('btnBookmarkLesson').onclick = () => {
    if (!state.currentSubject || !state.currentLesson) return;
    const key = `${state.currentSubject.id}:${state.currentLesson.id}`;
    const i = state.bookmarks.indexOf(key);
    if (i >= 0) state.bookmarks.splice(i, 1); else state.bookmarks.push(key);
    localStorage.setItem('med-atlas-bookmarks', JSON.stringify(state.bookmarks));
    el('btnBookmarkLesson').textContent = state.bookmarks.includes(key) ? 'Đã lưu' : 'Lưu bài';
    updateBookmarkCount();
  };
  el('btnCompleteLesson').onclick = () => {
    if (!state.currentSubject || !state.currentLesson) return;
    const key = `${state.currentSubject.id}:${state.currentLesson.id}`;
    const i = state.completed.indexOf(key);
    if (i >= 0) state.completed.splice(i, 1); else state.completed.push(key);
    localStorage.setItem('med-atlas-completed', JSON.stringify(state.completed));
    el('btnCompleteLesson').textContent = state.completed.includes(key) ? 'Đã hoàn thành ✓' : 'Đánh dấu hoàn thành';
  };

  renderLibrary();
}

init();
