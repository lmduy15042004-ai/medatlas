const state = {
  catalog: { years: [], subjects: [] },
  bookmarks: JSON.parse(localStorage.getItem('med-atlas-bookmarks') || '[]'),
  completed: JSON.parse(localStorage.getItem('med-atlas-completed') || '[]'),
  readerFontSize: parseFloat(localStorage.getItem('med-atlas-font-size') || '16.5'),
  currentSubject: null,
  currentLesson: null,
  currentMd: '',
  searchQuery: '',
};

const SPINE_THEMES = [
  { bg: 'linear-gradient(90deg, #1b2838, #283c52, #15202d)', darkCover: true },
  { bg: 'linear-gradient(90deg, #6e2b2b, #8a3a3a, #561f1f)', darkCover: true },
  { bg: 'linear-gradient(90deg, #e5dac5, #f2ead9, #d8cab0)', lightInk: true },
  { bg: 'linear-gradient(90deg, #2d4a3e, #3d6354, #20372e)', darkCover: true },
  { bg: 'linear-gradient(90deg, #c99d56, #dfb774, #b0833c)', lightInk: true },
  { bg: 'linear-gradient(90deg, #3e314a, #544363, #2d2336)', darkCover: true },
  { bg: 'linear-gradient(90deg, #8c4a2f, #a85e3f, #6e3720)', darkCover: true },
  { bg: 'linear-gradient(90deg, #dfd6c5, #efe8da, #d2c6b1)', lightInk: true },
  { bg: 'linear-gradient(90deg, #2a3d45, #3a535e, #1e2d33)', darkCover: true },
  { bg: 'linear-gradient(90deg, #4b3a2e, #634d3e, #372a21)', darkCover: true },
  { bg: 'linear-gradient(90deg, #594a36, #736148, #443828)', darkCover: true },
];

const el = (id) => document.getElementById(id);

function applyTheme(theme) {
  const mode = theme === 'night' ? 'night' : 'day';
  document.documentElement.setAttribute('data-theme', mode);
  localStorage.setItem('med-atlas-theme', mode);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', mode === 'night' ? '#0c0e13' : '#efe6d6');
  const btn = el('btnThemeToggle');
  if (btn) {
    btn.setAttribute('aria-pressed', String(mode === 'night'));
    btn.setAttribute('title', mode === 'night' ? 'Chuyển sang chế độ Ban ngày' : 'Chuyển sang chế độ Ban đêm');
  }
}

function normalizeVi(str) {
  return (str || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
}

function getAllSubjects() {
  if (state.catalog.years && state.catalog.years.length) {
    return state.catalog.years.flatMap(y => y.subjects || []);
  }
  return state.catalog.subjects || [];
}

function applyReaderFont() {
  document.documentElement.style.setProperty('--reader-size', `${state.readerFontSize}px`);
}

function updateBookmarkCount() {
  el('bookmarkCount').textContent = state.bookmarks.length;
}

function setOverviewMode(isOverview) {
  const root = el('roomRoot');
  root.classList.toggle('is-overview', isOverview);
  el('btnToggleZoom').textContent = isOverview ? 'Vào kệ sách Y5' : 'Toàn cảnh phòng';
}

let bookAnimToken = 0;
let bookAnimTimers = [];
let activeSourceBook = null;
let coverSvgSeq = 0;

function clearBookAnimTimers() {
  bookAnimTimers.forEach(id => clearTimeout(id));
  bookAnimTimers = [];
}

function getCoverFlipTransform(bookEl) {
  const scene = el('book3dScene');
  if (!bookEl || !scene || window.innerWidth <= 900) return null;

  const isRevealed = bookEl.classList.contains('is-hovered');
  const targetEl = (isRevealed && bookEl.querySelector('.shelf-book-cover')) || bookEl;
  const sRect = targetEl.getBoundingClientRect();
  const sceneRect = scene.getBoundingClientRect();
  const rigWidth = sceneRect.width / 2;
  const rigHeight = sceneRect.height;
  if (!rigWidth || !rigHeight || !sRect.height) return null;

  const sCenterX = sRect.left + sRect.width / 2;
  const sCenterY = sRect.top + sRect.height / 2;
  const rCenterX = sceneRect.left + sceneRect.width / 2;
  const rCenterY = sceneRect.top + sceneRect.height / 2;

  const scale = Math.max(0.24, Math.min(0.65, sRect.height / rigHeight));
  const dx = sCenterX - rCenterX;
  const dy = sCenterY - rCenterY;

  return { dx, dy, scale, isRevealed };
}

function renderBookSpine3d(subject, num, theme) {
  const spine = el('book3dSpine');
  const rig = el('book3dRig');
  if (rig) {
    rig.classList.toggle('is-lao', subject.id === 'lao');
    rig.classList.toggle('is-ngoai-nhi', subject.id === 'ngoai-nhi');
  }
  if (!spine) return;
  const isCustom = subject.id === 'lao' || subject.id === 'ngoai-nhi';
  const extraCls = subject.id === 'lao'
    ? ' is-lao'
    : (subject.id === 'ngoai-nhi' ? ' is-ngoai-nhi' : (theme?.lightInk ? ' is-light-ink' : ''));
  spine.className = 'book-3d-spine' + extraCls;
  spine.style.background = isCustom ? '' : (theme?.bg || SPINE_THEMES[0].bg);
  spine.style.color = isCustom ? '' : (theme?.lightInk ? '#261e16' : '#f6efe2');
  spine.innerHTML = `
    <span class="spine-num">${num}</span>
    <span class="spine-label">${subject.title}</span>
    <span class="spine-dot"></span>
  `;
}

function renderRightPagePreview(subject, num) {
  const preview = el('book3dRightPreview');
  if (!preview) return;
  const firstLesson = (subject.lessons || [])[0];
  preview.innerHTML = `
    <div class="preview-page-kicker">${num} · ${subject.category || 'Chuyên khoa'}</div>
    <div class="preview-page-title">${firstLesson ? firstLesson.title : subject.title}</div>
    <div class="preview-page-lines">
      <span></span><span></span><span></span><span></span>
    </div>
  `;
}

function renderBookCover(subject, num, theme) {
  if (subject.id === 'lao') {
    return `
      <div class="cover-lao">
        <div class="cover-lao-top">
          <svg class="cover-lao-crest" viewBox="0 0 64 64" fill="none" aria-hidden="true">
            <path d="M10 8H54V32C54 46 42 54 32 58C22 54 10 46 10 32V8Z" fill="#0c6e29" stroke="#e9df2c" stroke-width="2.2"/>
            <path d="M14 12H50V31C50 42.5 40.5 49.5 32 53C23.5 49.5 14 42.5 14 31V12Z" fill="none" stroke="rgba(233,223,44,0.55)" stroke-width="1"/>
            <text x="32" y="33" text-anchor="middle" fill="#f9ee19" font-family="Be Vietnam Pro, sans-serif" font-weight="800" font-size="16" letter-spacing="0.5">PNT</text>
            <path d="M22 40H42" stroke="#e9df2c" stroke-width="1.4" stroke-linecap="round"/>
            <circle cx="32" cy="46" r="2.2" fill="#e9df2c"/>
          </svg>
          <div class="cover-lao-school">
            <div class="cover-lao-uni">TRƯỜNG ĐẠI HỌC Y KHOA PHẠM NGỌC THẠCH</div>
            <div class="cover-lao-dept">KHOA Y – BỘ MÔN LAO VÀ BỆNH PHỔI</div>
          </div>
        </div>

        <div class="cover-lao-mid">
          <div class="cover-lao-pill">GIÁO TRÌNH GIẢNG DẠY ĐẠI HỌC VÀ SAU ĐẠI HỌC</div>
          <h2 class="cover-lao-title">BỆNH HỌC LAO</h2>
          <div class="cover-lao-editors">
            <span class="cover-lao-editors-label">Chủ biên:</span>
            <span class="cover-lao-editors-names">TS.BS. Nguyễn Hữu Lân</span>
            <span></span>
            <span class="cover-lao-editors-names">ThS.BSCKII. Nguyễn Đình Thắng</span>
          </div>
        </div>

        <div class="cover-lao-xray">
          <svg viewBox="0 0 360 220" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true">
            <defs>
              <radialGradient id="laoGlow" cx="50%" cy="55%" r="52%">
                <stop offset="0%" stop-color="#3ee874" stop-opacity="0.45"/>
                <stop offset="55%" stop-color="#157a35" stop-opacity="0.24"/>
                <stop offset="100%" stop-color="#030c05" stop-opacity="0"/>
              </radialGradient>
              <linearGradient id="tracheaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#ffd0c7"/>
                <stop offset="45%" stop-color="#ff5e54"/>
                <stop offset="100%" stop-color="#d92626"/>
              </linearGradient>
              <filter id="bronchiGlow" x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="3.2" result="blur"/>
                <feMerge>
                  <feMergeNode in="blur"/>
                  <feMergeNode in="SourceGraphic"/>
                </feMerge>
              </filter>
            </defs>

            <rect width="360" height="220" fill="url(#laoGlow)"/>

            <!-- Glowing green torso silhouette -->
            <path d="M150 0 C152 24 148 38 130 46 L84 62 C64 70 54 90 50 120 L38 220 H322 L310 120 C306 90 296 70 276 62 L230 46 C212 38 208 24 210 0 Z"
              fill="rgba(34, 175, 76, 0.24)" stroke="rgba(116, 255, 158, 0.58)" stroke-width="1.6"/>

            <!-- Clavicles & spinal column -->
            <path d="M180 12 V220" stroke="rgba(165, 255, 192, 0.28)" stroke-width="10" stroke-dasharray="6 5"/>
            <path d="M174 58 C148 52 118 54 92 68" stroke="rgba(190, 255, 208, 0.54)" stroke-width="3.2" stroke-linecap="round"/>
            <path d="M186 58 C212 52 242 54 268 68" stroke="rgba(190, 255, 208, 0.54)" stroke-width="3.2" stroke-linecap="round"/>

            <!-- Translucent lung fields -->
            <path d="M172 72 C142 74 114 96 106 140 C100 172 108 198 128 208 C148 214 166 202 172 184 Z"
              fill="rgba(175, 255, 198, 0.18)" stroke="rgba(185, 255, 206, 0.5)" stroke-width="1.4"/>
            <path d="M188 72 C218 74 246 96 254 140 C260 172 252 198 232 208 C212 214 194 202 188 184 Z"
              fill="rgba(175, 255, 198, 0.18)" stroke="rgba(185, 255, 206, 0.5)" stroke-width="1.4"/>

            <!-- Ribcage arcs -->
            <g stroke="rgba(198, 255, 214, 0.44)" stroke-width="2.1" stroke-linecap="round" fill="none">
              <path d="M114 88 C134 78 156 78 172 86"/>
              <path d="M246 88 C226 78 204 78 188 86"/>
              <path d="M106 112 C130 100 156 100 172 108"/>
              <path d="M254 112 C230 100 204 100 188 108"/>
              <path d="M102 138 C128 126 156 126 172 134"/>
              <path d="M258 138 C232 126 204 126 188 134"/>
              <path d="M104 164 C130 154 156 154 172 162"/>
              <path d="M256 164 C230 154 204 154 188 162"/>
              <path d="M110 190 C134 182 156 182 172 188"/>
              <path d="M250 190 C226 182 204 182 188 188"/>
            </g>

            <!-- Red glowing trachea & bronchial tree -->
            <g filter="url(#bronchiGlow)" stroke-linecap="round" stroke-linejoin="round">
              <path d="M180 18 V114" stroke="url(#tracheaGrad)" stroke-width="9.5"/>
              <path d="M180 112 L152 132 L130 156 M152 132 L144 172 M152 132 L122 126 M130 156 L116 180 M130 156 L138 188 M144 172 L154 196"
                stroke="#ff4d45" stroke-width="4.2" fill="none"/>
              <path d="M180 112 L208 132 L230 156 M208 132 L216 172 M208 132 L238 126 M230 156 L244 180 M230 156 L222 188 M216 172 L206 196"
                stroke="#ff4d45" stroke-width="4.2" fill="none"/>
              <path d="M180 24 V112 M180 112 L152 132 L130 156 M180 112 L208 132 L230 156"
                stroke="#ffd5ce" stroke-width="1.6" opacity="0.72" fill="none"/>
            </g>
          </svg>
        </div>

        <div class="cover-lao-footer">
          <svg class="cover-lao-pub-icon" viewBox="0 0 32 32" fill="none" aria-hidden="true">
            <path d="M5 4H27L24.5 23.5L16 28.5L7.5 23.5L5 4Z" stroke="#ffffff" stroke-width="2" fill="rgba(255,255,255,0.1)"/>
            <path d="M16 9V22M11.5 11.5H20.5C20.5 14.5 18.5 16 16 16C13.5 16 11.5 14.5 11.5 11.5Z" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M12.5 22H19.5" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round"/>
          </svg>
          <span class="cover-lao-pub-text">NHÀ XUẤT BẢN Y HỌC</span>
        </div>
      </div>
    `;
  }

  if (subject.id === 'ngoai-nhi') {
    const uid = `nn${++coverSvgSeq}`;
    return `
      <div class="cover-ngoai-nhi">
        <div class="cover-nn-header">
          <div class="cover-nn-uni">TRƯỜNG ĐẠI HỌC Y KHOA PHẠM NGỌC THẠCH</div>
          <div class="cover-nn-dept">KHOA Y - BỘ MÔN NGOẠI NHI</div>
        </div>

        <div class="cover-nn-editors">
          <div class="cover-nn-editors-line">PGS.TS.BS. TRƯƠNG QUANG ĐỊNH - TS.BS. PHẠM NGỌC THẠCH</div>
          <div class="cover-nn-editors-sub">(Đồng chủ biên)</div>
        </div>

        <div class="cover-nn-scene">
          <svg viewBox="0 0 360 210" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true">
            <defs>
              <radialGradient id="${uid}MaskGrad" cx="56%" cy="50%" r="48%">
                <stop offset="0%" stop-color="#ffffff" stop-opacity="1"/>
                <stop offset="68%" stop-color="#ffffff" stop-opacity="0.96"/>
                <stop offset="88%" stop-color="#ffffff" stop-opacity="0.45"/>
                <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
              </radialGradient>
              <mask id="${uid}SoftCircle">
                <rect width="360" height="210" fill="url(#${uid}MaskGrad)"/>
              </mask>
              <radialGradient id="${uid}WarmLight" cx="46%" cy="62%" r="44%">
                <stop offset="0%" stop-color="#ffe7b0" stop-opacity="0.95"/>
                <stop offset="45%" stop-color="#f39c38" stop-opacity="0.72"/>
                <stop offset="100%" stop-color="#2c53a8" stop-opacity="0"/>
              </radialGradient>
              <linearGradient id="${uid}GownBlue" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stop-color="#4e82e0"/>
                <stop offset="55%" stop-color="#2954b5"/>
                <stop offset="100%" stop-color="#193884"/>
              </linearGradient>
              <linearGradient id="${uid}GownRight" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stop-color="#5d8ee6"/>
                <stop offset="60%" stop-color="#305cc2"/>
                <stop offset="100%" stop-color="#1c3d8c"/>
              </linearGradient>
              <linearGradient id="${uid}SkinWarm" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#ffbb5e"/>
                <stop offset="60%" stop-color="#ee872c"/>
                <stop offset="100%" stop-color="#cf6021"/>
              </linearGradient>
              <linearGradient id="${uid}TopFade" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#54748e" stop-opacity="0.9"/>
                <stop offset="100%" stop-color="#54748e" stop-opacity="0"/>
              </linearGradient>
              <linearGradient id="${uid}BotFade" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#8de8db" stop-opacity="0"/>
                <stop offset="100%" stop-color="#8de8db" stop-opacity="0.96"/>
              </linearGradient>
              <filter id="${uid}Blur" x="-15%" y="-15%" width="130%" height="130%">
                <feGaussianBlur stdDeviation="2.6"/>
              </filter>
            </defs>

            <!-- Soft blurred background surgeon silhouette on left -->
            <g opacity="0.42" filter="url(#${uid}Blur)">
              <ellipse cx="48" cy="108" rx="48" ry="58" fill="#466f89"/>
              <path d="M12 104 C28 96 58 98 76 116 L70 156 C44 160 22 152 6 138 Z" fill="#cde5ee"/>
              <path d="M0 154 C30 144 68 150 96 178 L96 210 H0 Z" fill="#6398b2"/>
            </g>

            <!-- Soft feathered central surgical team vignette -->
            <g mask="url(#${uid}SoftCircle)">
              <rect x="64" y="8" width="290" height="194" fill="#2c4c6e"/>
              <ellipse cx="185" cy="95" rx="135" ry="90" fill="#3a6085" opacity="0.65"/>

              <g opacity="0.72">
                <circle cx="186" cy="48" r="20" fill="#5e9699"/>
                <rect x="172" y="48" width="28" height="16" rx="5" fill="#d9e8ef"/>
                <path d="M150 74 C166 64 202 64 218 76 L232 135 H140 Z" fill="#355ea8"/>
              </g>

              <path d="M214 34 C194 48 182 72 174 108 L152 148 L194 166 L228 118 L272 132 L288 76 C268 48 242 32 214 34 Z" fill="url(#${uid}GownBlue)"/>
              <circle cx="232" cy="42" r="22" fill="#d8a27c"/>
              <path d="M210 34 C216 18 244 16 256 32 L254 44 C238 36 222 36 210 42 Z" fill="#2d6d82"/>
              <path d="M214 48 L244 52 L240 66 L212 62 Z" fill="#eaf2f7"/>

              <path d="M90 132 C145 122 225 126 305 144 L318 205 H86 Z" fill="#2a58b8"/>
              <ellipse cx="164" cy="144" rx="88" ry="62" fill="url(#${uid}WarmLight)"/>

              <path d="M118 112 C122 104 129 102 133 110 L146 130 C158 144 168 164 176 196 L142 198 C134 172 128 154 114 132 C108 122 112 115 118 112 Z" fill="url(#${uid}SkinWarm)"/>
              <path d="M138 142 C152 134 172 136 184 148 C192 158 188 176 172 182 C158 186 146 176 140 164 Z" fill="#fff2d6"/>
              <path d="M226 164 C244 156 268 156 284 168 L278 192 C258 194 238 190 222 180 Z" fill="#f7e8ca"/>
              <path d="M196 172 L262 174 M210 176 L266 179" stroke="#d9e3ec" stroke-width="2.6" stroke-linecap="round"/>
              <circle cx="272" cy="176" r="5.5" stroke="#c5d2de" stroke-width="2.2" fill="none"/>

              <path d="M286 44 C264 46 250 64 252 88 C254 108 268 122 288 126 C312 130 336 116 346 94 L344 58 C332 46 308 42 286 44 Z" fill="#e88a32"/>
              <path d="M254 80 L282 76 L296 108 L266 116 C258 106 254 94 254 80 Z" fill="#e9f2f7"/>
              <path d="M248 64 C258 40 294 30 330 40 C344 46 352 60 352 78 L322 72 C302 64 276 62 248 64 Z" fill="#2c6f82"/>
              <path d="M262 72 L302 76 M282 88 L334 94" stroke="#f0f6fa" stroke-width="2" opacity="0.85"/>
              <path d="M262 126 C292 114 334 114 358 130 V206 H244 C246 166 250 142 262 126 Z" fill="url(#${uid}GownRight)"/>
            </g>

            <!-- Soft top & bottom atmospheric blend into cover gradients -->
            <rect width="360" height="30" fill="url(#${uid}TopFade)"/>
            <rect y="168" width="360" height="42" fill="url(#${uid}BotFade)"/>
          </svg>
        </div>

        <div class="cover-nn-title-block">
          <h2 class="cover-nn-title">NGOẠI NHI</h2>
          <div class="cover-nn-subtitle">GIÁO TRÌNH GIẢNG DẠY ĐẠI HỌC</div>
        </div>

        <div class="cover-nn-footer">
          <div class="cover-nn-vnup-row">
            <svg class="cover-nn-vnup-logo" viewBox="0 0 36 36" fill="none" aria-hidden="true">
              <defs>
                <linearGradient id="${uid}VnupSun" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stop-color="#ffd22e"/>
                  <stop offset="55%" stop-color="#f79b1e"/>
                  <stop offset="100%" stop-color="#ea6b18"/>
                </linearGradient>
              </defs>
              <circle cx="18" cy="18" r="14" fill="url(#${uid}VnupSun)"/>
              <path d="M5 17 C11 11 21 11 29 14 C23 16 14 17 6 21 Z" fill="#82e4d6" opacity="0.92"/>
              <path d="M7 23 C14 19 22 19 30 20 C24 24 16 26 9 27 Z" fill="#82e4d6" opacity="0.88"/>
              <path d="M12 29 C17 27 22 26 27 25 C23 30 17 31 12 29 Z" fill="#82e4d6" opacity="0.8"/>
            </svg>
            <span class="cover-nn-vnup-text">VNUP</span>
          </div>
          <div class="cover-nn-pub">NHÀ XUẤT BẢN ĐẠI HỌC QUỐC GIA HÀ NỘI</div>
        </div>
      </div>
    `;
  }

  const bg = theme?.bg || 'linear-gradient(135deg, #e7dfd0, #f5efe2, #dfd5c1)';
  const coverCls = theme?.darkCover ? 'cover-default is-dark-cover' : 'cover-default';
  return `
    <div class="${coverCls}" style="background:${bg};">
      <div class="cover-default-frame">
        <div class="cover-default-kicker">
          <span>${num} · ${subject.code || ''}</span>
          <span>${subject.category || 'Chuyên khoa'}</span>
        </div>
        <div class="cover-default-plate">
          <div class="cover-default-plate-code">${subject.code || num}</div>
          <div class="cover-default-plate-sub">Góc học y khoa · Y5</div>
        </div>
        <div>
          <h2 class="cover-default-title">${subject.title}</h2>
          <p class="cover-default-desc">${subject.description || ''}</p>
        </div>
        <div class="cover-default-foot">
          <span>ĐHYK Phạm Ngọc Thạch</span>
          <span>${(subject.lessons || []).length} bài</span>
        </div>
      </div>
    </div>
  `;
}

function renderShelf() {
  const row = el('booksRow');
  const q = normalizeVi(state.searchQuery);
  const subjects = getAllSubjects().filter(s => {
    if (!q) return true;
    if (normalizeVi(s.title).includes(q) || normalizeVi(s.code).includes(q)) return true;
    return (s.lessons || []).some(l => normalizeVi(l.title).includes(q));
  });

  if (!subjects.length) {
    row.innerHTML = '<div style="color:var(--ink-room-muted);padding:40px 0;">Không tìm thấy môn học hoặc bài phù hợp.</div>';
    return;
  }

  row.innerHTML = subjects.map((s, idx) => {
    const theme = SPINE_THEMES[idx % SPINE_THEMES.length];
    const num = String(idx + 1).padStart(2, '0');
    const spineCls = ['shelf-book-spine'];
    const isCustom = s.id === 'lao' || s.id === 'ngoai-nhi';
    if (s.id === 'lao') {
      spineCls.push('is-lao');
    } else if (s.id === 'ngoai-nhi') {
      spineCls.push('is-ngoai-nhi');
    } else if (theme.lightInk) {
      spineCls.push('is-light-ink');
    }
    const styleAttr = isCustom ? '' : ` style="background:${theme.bg};"`;
    return `
      <div class="shelf-book" role="button" tabindex="0" data-sid="${s.id}" aria-label="Xem bìa và mở môn ${s.title}">
        <div class="shelf-book-inner">
          <div class="${spineCls.join(' ')}"${styleAttr}>
            <span class="spine-num">${num}</span>
            <span class="spine-label">${s.title}</span>
            <span class="spine-dot"></span>
          </div>
          <div class="shelf-book-cover">
            ${renderBookCover(s, num, theme)}
          </div>
        </div>
      </div>
    `;
  }).join('');

  const bookEls = Array.from(row.querySelectorAll('.shelf-book'));
  const hoverFine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  const setHoveredBook = (targetEl, subj, idx) => {
    bookEls.forEach(b => b.classList.toggle('is-hovered', b === targetEl));
    if (subj) {
      el('hoverTitle').textContent = `${String(idx + 1).padStart(2, '0')} · ${subj.title}`;
      el('hoverDesc').textContent = `${(subj.lessons || []).length} bài soạn · ${subj.notebookUrl ? 'Đã liên kết NotebookLM' : 'Chưa liên kết NotebookLM'} — Nhấn bìa để mở sách`;
    }
  };

  if (subjects[0]) {
    el('hoverTitle').textContent = `01 · ${subjects[0].title}`;
    el('hoverDesc').textContent = 'Rê chuột vào gáy sách để xem bìa, nhấn bìa để mở sách';
  }

  bookEls.forEach((bookEl, idx) => {
    const subj = subjects[idx];
    const theme = SPINE_THEMES[idx % SPINE_THEMES.length];
    const num = String(idx + 1).padStart(2, '0');

    bookEl.addEventListener('mouseenter', () => {
      if (!row.classList.contains('is-book-focused')) {
        setHoveredBook(bookEl, subj, idx);
      }
    });
    bookEl.addEventListener('focus', () => {
      if (!row.classList.contains('is-book-focused')) {
        setHoveredBook(bookEl, subj, idx);
      }
    });
    bookEl.addEventListener('click', () => {
      if (!hoverFine && !bookEl.classList.contains('is-hovered')) {
        setHoveredBook(bookEl, subj, idx);
        return;
      }
      setOverviewMode(false);
      openBook(subj, num, theme, bookEl);
    });
    bookEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setHoveredBook(bookEl, subj, idx);
        setOverviewMode(false);
        openBook(subj, num, theme, bookEl);
      }
    });
  });

  row.onmouseleave = () => {
    if (!row.classList.contains('is-book-focused')) {
      bookEls.forEach(b => b.classList.remove('is-hovered'));
    }
  };

  updateBookmarkCount();
  window.MedAtlasSmart?.renderAllRibbons();
}

function inlineMd(text) {
  return text
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img alt="$1" src="$2" style="max-width:100%;border-radius:6px;margin:10px 0;" loading="lazy" />')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

function parseMarkdown(md, isNested = false) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  let html = '';
  let i = 0;
  let pid = 0;
  const pidAttr = () => (isNested ? '' : ` data-pid="p-${pid++}"`);

  while (i < lines.length) {
    const line = lines[i];

    const calloutMatch = line.match(/^>\s*\[!(LECTURER|VIGNETTE|LS|ANSWER)\]\s*(.*)$/i);
    if (calloutMatch) {
      const attr = pidAttr();
      const kind = calloutMatch[1].toLowerCase();
      const title = calloutMatch[2].trim() || kind.toUpperCase();
      const bodyLines = [];
      i++;
      while (i < lines.length && lines[i].startsWith('>')) {
        bodyLines.push(lines[i].replace(/^>\s?/, ''));
        i++;
      }
      if (kind === 'vignette') {
        const innerHtml = parseMarkdown(bodyLines.join('\n'), true);
        html += `
          <div class="vignette-accordion" data-accordion${attr}>
            <button class="vignette-trigger" type="button" aria-expanded="false">
              <span>${inlineMd(title)}</span>
              <span class="vignette-trigger-meta">
                <span class="vignette-state-label">Mở bệnh án</span>
                <svg class="vignette-chevron" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M5 7.5L10 12.5L15 7.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </span>
            </button>
            <div class="vignette-panel" aria-hidden="true">
              <div class="vignette-body">${innerHtml}</div>
            </div>
          </div>
        `;
      } else {
        const inner = bodyLines.map(l => l.trim() === '' ? '' : `<p>${inlineMd(l)}</p>`).join('');
        const clsMap = {
          ls: 'callout callout-ls',
          lecturer: 'callout callout-lecturer',
          answer: 'callout callout-answer',
        };
        html += `<div class="${clsMap[kind] || 'callout'}"${attr}><div class="callout-title">${inlineMd(title)}</div>${inner}</div>`;
      }
      continue;
    }

    const hMatch = line.match(/^(#{1,3})\s+(.*)$/);
    if (hMatch) {
      const attr = pidAttr();
      const depth = hMatch[1].length;
      const rawTitle = hMatch[2].trim();
      const slug = 'sec-' + normalizeVi(rawTitle).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + i;
      html += `<h${depth} id="${slug}"${attr}>${inlineMd(rawTitle)}</h${depth}>`;
      i++;
      continue;
    }

    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:-]+\|/.test(lines[i + 1])) {
      const attr = pidAttr();
      const headers = line.split('|').map(c => c.trim()).filter(Boolean);
      i += 2;
      let rows = '';
      while (i < lines.length && lines[i].includes('|')) {
        const cols = lines[i].split('|').map(c => c.trim()).filter(Boolean);
        rows += `<tr>${cols.map(c => `<td>${inlineMd(c)}</td>`).join('')}</tr>`;
        i++;
      }
      html += `<table${attr}><thead><tr>${headers.map(h => `<th>${inlineMd(h)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`;
      continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      const attr = pidAttr();
      let items = '';
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items += `<li>${inlineMd(lines[i].replace(/^\s*[-*]\s+/, ''))}</li>`;
        i++;
      }
      html += `<ul${attr}>${items}</ul>`;
      continue;
    }

    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      html += '<hr class="prose-hr" />';
      i++;
      continue;
    }

    if (line.trim() === '') { i++; continue; }
    const attr = pidAttr();
    html += `<p${attr}>${inlineMd(line)}</p>`;
    i++;
  }
  return html;
}

function openBook(subject, num = '01', theme = null, sourceBook = null, options = {}) {
  state.currentSubject = subject;
  state.currentLesson = null;

  el('spreadCode').textContent = num;
  el('spreadCategory').textContent = subject.category || 'Chuyên khoa';
  el('spreadSubjectTitle').textContent = subject.title;
  el('spreadSubjectDesc').textContent = subject.description || '';
  el('bookCoverFront').innerHTML = renderBookCover(subject, num, theme);
  renderBookSpine3d(subject, num, theme);
  renderRightPagePreview(subject, num);

  const nbBtn = el('spreadNotebookBtn');
  const nbEmpty = el('spreadNotebookEmpty');
  const nbLink = window.MedAtlasStore?.getNotebookLink(subject);
  const resolvedNbUrl = nbLink?.url || subject.notebookUrl;
  if (resolvedNbUrl) {
    nbBtn.href = resolvedNbUrl;
    nbBtn.hidden = false;
    nbEmpty.hidden = true;
  } else {
    nbBtn.hidden = true;
    nbEmpty.hidden = false;
  }

  window.MedAtlasSmart?.updateBookModeTabBadge(subject.id);

  const lessons = subject.lessons || [];
  const lessonsWrap = el('spreadLessons');
  if (!lessons.length) {
    lessonsWrap.innerHTML = '<div class="notebook-empty">Chưa có bài soạn nào trong môn này.</div>';
    el('spreadLessonMeta').textContent = subject.title;
    el('spreadContent').innerHTML = `<p style="color:#5f584d;">Môn <strong>${subject.title}</strong> hiện chưa có bài học Markdown.</p>`;
    el('btnCompleteLesson').hidden = true;
  } else {
    lessonsWrap.innerHTML = lessons.map(l => {
      const done = state.completed.includes(`${subject.id}:${l.id}`);
      return `
        <button class="lesson-btn" type="button" data-lid="${l.id}">
          <span>${l.title}</span>
          ${done ? '<span class="lesson-done">✓</span>' : ''}
        </button>
      `;
    }).join('');
    lessonsWrap.querySelectorAll('[data-lid]').forEach(btn => {
      btn.addEventListener('click', () => {
        const lesson = lessons.find(x => x.id === btn.dataset.lid);
        if (lesson) loadLessonIntoSpread(subject, lesson);
      });
    });
    const savedPos = window.MedAtlasStore?.getReadingPosition(subject.id);
    const targetLesson = (options.lessonId && lessons.find(l => l.id === options.lessonId))
      || (savedPos?.lessonId && lessons.find(l => l.id === savedPos.lessonId))
      || lessons[0];
    loadLessonIntoSpread(subject, targetLesson, {
      paragraphId: options.paragraphId || null,
      headingPath: options.headingPath || '',
      restoreScroll: !options.lessonId && !options.paragraphId ? (savedPos?.scrollTop || 0) : 0,
    });
  }

  // Switch tab (lessons vs inquiries)
  if (options.initialTab === 'inquiries') {
    window.MedAtlasSmart?.switchBookTab('inquiries', options.inquiryId || null);
  } else {
    window.MedAtlasSmart?.switchBookTab('lessons');
  }

  const row = el('booksRow');
  if (activeSourceBook) activeSourceBook.classList.remove('is-pulled');
  activeSourceBook = sourceBook || document.querySelector(`.shelf-book[data-sid="${subject.id}"]`);

  const backdrop = el('bookBackdrop');
  const stage = el('openBookStage');
  const rig = el('book3dRig');
  const box = el('book3dBox');
  const token = ++bookAnimToken;
  clearBookAnimTimers();

  backdrop.hidden = false;
  stage.hidden = false;
  document.body.classList.add('is-book-open');
  stage.classList.remove('is-pulling', 'is-opening', 'is-open', 'is-closing-flap', 'is-returning');
  backdrop.classList.remove('is-visible');
  rig.style.transition = '';
  box.style.transition = '';
  rig.style.transform = '';
  box.style.transform = '';

  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (prefersReduced) {
    if (row) row.classList.add('is-book-focused');
    backdrop.classList.add('is-visible');
    stage.classList.add('is-open');
    return;
  }

  const flip = getCoverFlipTransform(activeSourceBook);
  if (row) row.classList.add('is-book-focused');
  if (activeSourceBook) activeSourceBook.classList.add('is-pulled');

  if (flip) {
    rig.style.transition = 'none';
    box.style.transition = 'none';
    rig.style.transform = `translate3d(calc(-50% + ${flip.dx}px), ${flip.dy}px, 0) scale(${flip.scale})`;
    box.style.transform = flip.isRevealed ? 'rotateY(10deg) rotateX(0deg)' : 'rotateY(78deg) rotateX(0deg)';
    void rig.offsetWidth;
    rig.style.transition = '';
    box.style.transition = '';
    rig.style.transform = '';
    box.style.transform = '';
  }

  backdrop.classList.add('is-visible');
  stage.classList.add('is-pulling');

  bookAnimTimers.push(setTimeout(() => {
    if (token !== bookAnimToken) return;
    stage.classList.remove('is-pulling');
    stage.classList.add('is-opening');
  }, 380));

  bookAnimTimers.push(setTimeout(() => {
    if (token !== bookAnimToken) return;
    stage.classList.remove('is-opening');
    stage.classList.add('is-open');
  }, 860));
}

function bindVignetteAccordions() {
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el('spreadContent').querySelectorAll('[data-accordion]').forEach(acc => {
    const trigger = acc.querySelector('.vignette-trigger');
    const panel = acc.querySelector('.vignette-panel');
    const label = acc.querySelector('.vignette-state-label');
    if (!trigger || !panel) return;

    let onEnd = null;
    const clearEnd = () => {
      if (onEnd) {
        panel.removeEventListener('transitionend', onEnd);
        onEnd = null;
      }
    };

    trigger.addEventListener('click', () => {
      const opening = !acc.classList.contains('is-open');
      clearEnd();

      if (prefersReduced) {
        acc.classList.toggle('is-open', opening);
        trigger.setAttribute('aria-expanded', String(opening));
        panel.setAttribute('aria-hidden', String(!opening));
        panel.style.height = opening ? 'auto' : '0px';
        if (label) label.textContent = opening ? 'Thu gọn' : 'Mở bệnh án';
        return;
      }

      if (opening) {
        acc.classList.add('is-open');
        trigger.setAttribute('aria-expanded', 'true');
        panel.setAttribute('aria-hidden', 'false');
        if (label) label.textContent = 'Thu gọn';
        const startHeight = panel.getBoundingClientRect().height;
        panel.style.height = `${startHeight}px`;
        void panel.offsetHeight;
        panel.style.height = `${panel.scrollHeight}px`;
        onEnd = (e) => {
          if (e.propertyName === 'height' && acc.classList.contains('is-open')) {
            panel.style.height = 'auto';
            clearEnd();
          }
        };
        panel.addEventListener('transitionend', onEnd);
      } else {
        const startHeight = panel.getBoundingClientRect().height;
        panel.style.height = `${startHeight}px`;
        void panel.offsetHeight;
        acc.classList.remove('is-open');
        trigger.setAttribute('aria-expanded', 'false');
        panel.setAttribute('aria-hidden', 'true');
        if (label) label.textContent = 'Mở bệnh án';
        panel.style.height = '0px';
      }
    });
  });
}

function renderToc() {
  const wrap = el('spreadTocWrap');
  const nav = el('spreadToc');
  const headings = Array.from(el('spreadContent').querySelectorAll('h2, h3'))
    .filter(h => !h.closest('.vignette-accordion'));
  if (!headings.length) {
    wrap.hidden = true;
    nav.innerHTML = '';
    return;
  }
  wrap.hidden = false;
  nav.innerHTML = headings.map(h => {
    const cls = h.tagName === 'H3' ? 'toc-link is-sub' : 'toc-link';
    return `<button class="${cls}" type="button" data-target="${h.id}">${h.textContent}</button>`;
  }).join('');
  nav.querySelectorAll('[data-target]').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = el(btn.dataset.target);
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
}

function getDraftKey(subject, lesson) {
  return `med-atlas-draft:${subject.id}:${lesson.id}`;
}

function setEditMode(isEditing) {
  el('spreadEditor').hidden = !isEditing;
  el('spreadContent').hidden = isEditing;
  el('btnEditLesson').textContent = isEditing ? 'Đang sửa...' : 'Sửa / Chèn ảnh';
  if (isEditing) {
    el('editorTextarea').value = state.currentMd;
    el('editorTextarea').focus();
  }
}

async function loadLessonIntoSpread(subject, lesson, options = {}) {
  state.currentLesson = lesson;
  setEditMode(false);
  el('spreadLessons').querySelectorAll('.lesson-btn').forEach(b => {
    b.classList.toggle('is-active', b.dataset.lid === lesson.id);
  });

  const key = `${subject.id}:${lesson.id}`;
  el('spreadLessonMeta').textContent = `${subject.title} · ${lesson.title}`;
  el('btnBookmarkLesson').textContent = state.bookmarks.includes(key) ? 'Đã lưu ★' : 'Lưu bài';
  el('btnCompleteLesson').hidden = false;
  el('btnCompleteLesson').textContent = state.completed.includes(key) ? 'Đã hoàn thành ✓' : 'Đánh dấu hoàn thành';
  el('spreadContent').innerHTML = '<p style="color:#5f584d;">Đang mở trang sách...</p>';

  window.MedAtlasStore?.recordRecentLesson({
    bookId: subject.id,
    lessonId: lesson.id,
    title: lesson.title,
    subjectTitle: subject.title,
  });

  try {
    const draft = localStorage.getItem(getDraftKey(subject, lesson));
    if (draft !== null) {
      state.currentMd = draft;
    } else {
      const res = await fetch(lesson.file + '?v=' + Date.now());
      if (!res.ok) throw new Error('Không tìm thấy file bài học.');
      state.currentMd = await res.text();
    }
    el('spreadContent').innerHTML = parseMarkdown(state.currentMd);
    bindVignetteAccordions();
    renderToc();
    window.MedAtlasSmart?.focusPassageInSpread(options.paragraphId || null, {
      subject,
      lesson,
      headingPath: options.headingPath || '',
      fromInquiryId: options.fromInquiryId || null,
    });
    if (options.restoreScroll && !options.paragraphId) {
      const pageRight = document.querySelector('.book-page-right');
      if (pageRight) pageRight.scrollTop = options.restoreScroll;
    }
    window.MedAtlasSmart?.updateDeepLinkHash({
      bookId: subject.id,
      lessonId: lesson.id,
      paragraphId: options.paragraphId || null,
    });
  } catch (err) {
    state.currentMd = '';
    el('spreadContent').innerHTML = `<div class="callout callout-ls"><div class="callout-title">Không tải được bài soạn</div><p>${err.message}</p></div>`;
    renderToc();
  }
}

function closeBook() {
  const backdrop = el('bookBackdrop');
  const stage = el('openBookStage');
  if (stage.hidden) return;

  if (state.currentSubject && state.currentLesson) {
    const pageRight = document.querySelector('.book-page-right');
    window.MedAtlasStore?.saveReadingPosition(state.currentSubject.id, {
      lessonId: state.currentLesson.id,
      scrollTop: pageRight ? pageRight.scrollTop : 0,
    });
  }
  if (location.hash.startsWith('#/books/')) {
    history.replaceState(null, '', location.pathname + location.search);
  }

  const row = el('booksRow');
  const rig = el('book3dRig');
  const box = el('book3dBox');
  const token = ++bookAnimToken;
  clearBookAnimTimers();

  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.body.classList.remove('is-book-open');
  backdrop.classList.remove('is-visible');
  stage.classList.remove('is-pulling', 'is-opening', 'is-open');

  if (prefersReduced) {
    if (row) row.classList.remove('is-book-focused');
    if (activeSourceBook) activeSourceBook.classList.remove('is-pulled');
    bookAnimTimers.push(setTimeout(() => {
      if (token !== bookAnimToken) return;
      backdrop.hidden = true;
      stage.hidden = true;
    }, 180));
    return;
  }

  stage.classList.add('is-closing-flap');

  bookAnimTimers.push(setTimeout(() => {
    if (token !== bookAnimToken) return;
    stage.classList.remove('is-closing-flap');
    stage.classList.add('is-returning');
    if (row) row.classList.remove('is-book-focused');
    const flip = getCoverFlipTransform(activeSourceBook);
    if (flip) {
      rig.style.transition = 'transform 340ms var(--ease-in-out), opacity 180ms ease 180ms';
      box.style.transition = 'transform 340ms var(--ease-in-out)';
      rig.style.transform = `translate3d(calc(-50% + ${flip.dx}px), ${flip.dy}px, 0) scale(${flip.scale})`;
      box.style.transform = flip.isRevealed ? 'rotateY(10deg) rotateX(0deg)' : 'rotateY(78deg) rotateX(0deg)';
    }
  }, 340));

  bookAnimTimers.push(setTimeout(() => {
    if (token !== bookAnimToken) return;
    if (activeSourceBook) activeSourceBook.classList.remove('is-pulled');
    rig.style.transition = '';
    box.style.transition = '';
    rig.style.transform = '';
    box.style.transform = '';
    backdrop.hidden = true;
    stage.hidden = true;
    stage.classList.remove('is-returning');
  }, 700));
}

function renderBookmarksDrawer() {
  const wrap = el('bookmarksList');
  if (!state.bookmarks.length) {
    wrap.innerHTML = '<p style="color:rgba(244,239,230,0.65);font-size:0.9rem;">Bạn chưa lưu bài nào.</p>';
    return;
  }
  const all = getAllSubjects();
  wrap.innerHTML = state.bookmarks.map(key => {
    const [sid, lid] = key.split(':');
    const subj = all.find(s => s.id === sid);
    const lesson = (subj?.lessons || []).find(l => l.id === lid);
    if (!subj || !lesson) return '';
    return `<div class="bm-item" data-open="${sid}:${lid}"><strong>${lesson.title}</strong><div style="font-size:0.8rem;opacity:0.7;">${subj.title}</div></div>`;
  }).join('');
  wrap.querySelectorAll('[data-open]').forEach(item => {
    item.addEventListener('click', () => {
      const [sid, lid] = item.dataset.open.split(':');
      const idx = all.findIndex(s => s.id === sid);
      const subj = all[idx];
      const lesson = (subj?.lessons || []).find(l => l.id === lid);
      el('bmBackdrop').hidden = true;
      el('bmDrawer').hidden = true;
      if (subj && lesson) {
        setOverviewMode(false);
        const num = String(idx + 1).padStart(2, '0');
        const theme = SPINE_THEMES[idx % SPINE_THEMES.length];
        openBook(subj, num, theme);
        loadLessonIntoSpread(subj, lesson);
      }
    });
  });
}

async function init() {
  applyTheme(localStorage.getItem('med-atlas-theme') || 'day');
  applyReaderFont();
  setOverviewMode(false);
  const res = await fetch('data/catalog.json?v=' + Date.now());
  state.catalog = await res.json();
  renderShelf();

  const themeBtn = el('btnThemeToggle');
  if (themeBtn) {
    themeBtn.onclick = () => {
      const cur = document.documentElement.getAttribute('data-theme') || 'day';
      applyTheme(cur === 'night' ? 'day' : 'night');
    };
  }

  el('btnEnterShelf').onclick = () => setOverviewMode(false);
  el('btnToggleZoom').onclick = () => setOverviewMode(!el('roomRoot').classList.contains('is-overview'));
  el('btnHome').onclick = () => {
    closeBook();
    setOverviewMode(true);
  };
  el('y6Shelf').onclick = () => {
    el('hoverTitle').textContent = 'Y6 · Thư viện Y6 (Đang khóa)';
    el('hoverDesc').textContent = 'Kệ sách năm 6 đang được chuẩn bị — Coming soon…';
  };

  const legacySearch = el('globalSearch');
  if (legacySearch) {
    legacySearch.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      if (e.target.value.trim()) setOverviewMode(false);
      renderShelf();
    });
  }
  el('btnCloseBook').onclick = closeBook;
  el('bookBackdrop').onclick = closeBook;
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeBook();
      el('bmBackdrop').hidden = true;
      el('bmDrawer').hidden = true;
      if (el('globalInqBackdrop')) el('globalInqBackdrop').hidden = true;
      if (el('globalInqDrawer')) el('globalInqDrawer').hidden = true;
      if (el('smartSyncBackdrop')) el('smartSyncBackdrop').hidden = true;
      if (el('smartSyncModal')) el('smartSyncModal').hidden = true;
    }
  });

  el('btnFontDecrease').onclick = () => {
    state.readerFontSize = Math.max(14, state.readerFontSize - 1);
    localStorage.setItem('med-atlas-font-size', state.readerFontSize);
    applyReaderFont();
  };
  el('btnFontIncrease').onclick = () => {
    state.readerFontSize = Math.min(21, state.readerFontSize + 1);
    localStorage.setItem('med-atlas-font-size', state.readerFontSize);
    applyReaderFont();
  };
  el('btnEditLesson').onclick = () => {
    if (!state.currentSubject || !state.currentLesson) return;
    setEditMode(el('spreadEditor').hidden);
  };
  el('btnCancelEdit').onclick = () => setEditMode(false);
  el('btnSaveEdit').onclick = () => {
    if (!state.currentSubject || !state.currentLesson) return;
    state.currentMd = el('editorTextarea').value;
    localStorage.setItem(getDraftKey(state.currentSubject, state.currentLesson), state.currentMd);
    el('spreadContent').innerHTML = parseMarkdown(state.currentMd);
    bindVignetteAccordions();
    renderToc();
    window.MedAtlasSearch?.reindexLesson(state.currentSubject, state.currentLesson, state.currentMd);
    setEditMode(false);
  };
  el('btnDownloadMd').onclick = () => {
    if (!state.currentLesson) return;
    const blob = new Blob([el('editorTextarea').value], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (state.currentLesson.file || 'bai-soan.md').split('/').pop();
    a.click();
    URL.revokeObjectURL(a.href);
  };
  el('slideImageInput').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const ta = el('editorTextarea');
      const snippet = `\n![Slide - ${file.name}](${reader.result})\n`;
      const start = ta.selectionStart ?? ta.value.length;
      const end = ta.selectionEnd ?? ta.value.length;
      ta.value = ta.value.slice(0, start) + snippet + ta.value.slice(end);
      ta.focus();
      e.target.value = '';
    };
    reader.readAsDataURL(file);
  });

  el('btnBookmarkLesson').onclick = () => {
    if (!state.currentSubject || !state.currentLesson) return;
    const key = `${state.currentSubject.id}:${state.currentLesson.id}`;
    const i = state.bookmarks.indexOf(key);
    if (i >= 0) state.bookmarks.splice(i, 1); else state.bookmarks.push(key);
    localStorage.setItem('med-atlas-bookmarks', JSON.stringify(state.bookmarks));
    el('btnBookmarkLesson').textContent = state.bookmarks.includes(key) ? 'Đã lưu ★' : 'Lưu bài';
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
  el('btnBookmarks').onclick = () => {
    renderBookmarksDrawer();
    el('bmBackdrop').hidden = false;
    el('bmDrawer').hidden = false;
  };
  el('closeBmDrawer').onclick = () => { el('bmBackdrop').hidden = true; el('bmDrawer').hidden = true; };
  el('bmBackdrop').onclick = () => { el('bmBackdrop').hidden = true; el('bmDrawer').hidden = true; };
  window.MedAtlasApp = {
    getAllSubjects,
    getState: () => state,
    openBook,
    loadLessonIntoSpread,
    closeBook,
    setOverviewMode,
    parseMarkdown,
    SPINE_THEMES,
  };
  window.MedAtlasSmart?.init();
}

init();
