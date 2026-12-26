const state = {
  catalog: { years: [], subjects: [] },
  bookmarks: JSON.parse(localStorage.getItem('med-atlas-bookmarks') || '[]'),
  completed: JSON.parse(localStorage.getItem('med-atlas-completed') || '[]'),
  readerFontSize: parseFloat(localStorage.getItem('med-atlas-font-size') || '16.5'),
  currentSubject: null,
  currentLesson: null,
  currentMd: '',
  currentSourcesData: null,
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
        <img class="cover-nn-photo" src="assets/img/cover-ngoai-nhi.jpg" alt="" loading="lazy" onload="this.closest('.cover-ngoai-nhi')?.classList.add('has-photo')" onerror="this.remove()" />
        <div class="cover-nn-header">
          <div class="cover-nn-uni">TRƯỜNG ĐẠI HỌC Y KHOA PHẠM NGỌC THẠCH</div>
          <div class="cover-nn-dept">KHOA Y - BỘ MÔN NGOẠI NHI</div>
        </div>

        <div class="cover-nn-editors">
          <div class="cover-nn-editors-line">PGS.TS.BS. TRƯƠNG QUANG ĐỊNH - TS.BS. PHẠM NGỌC THẠCH</div>
          <div class="cover-nn-editors-sub">(Đồng chủ biên)</div>
        </div>

        <div class="cover-nn-scene">
          <svg viewBox="0 0 360 220" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true">
            <defs>
              <radialGradient id="${uid}MaskGrad" cx="59%" cy="49%" r="48%">
                <stop offset="0%" stop-color="#ffffff" stop-opacity="1"/>
                <stop offset="62%" stop-color="#ffffff" stop-opacity="0.98"/>
                <stop offset="82%" stop-color="#ffffff" stop-opacity="0.58"/>
                <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
              </radialGradient>
              <mask id="${uid}SoftCircle">
                <rect width="360" height="220" fill="url(#${uid}MaskGrad)"/>
              </mask>
              <radialGradient id="${uid}WarmLight" cx="44%" cy="66%" r="42%">
                <stop offset="0%" stop-color="#fff4cc" stop-opacity="0.98"/>
                <stop offset="32%" stop-color="#ffb85c" stop-opacity="0.82"/>
                <stop offset="68%" stop-color="#df7728" stop-opacity="0.34"/>
                <stop offset="100%" stop-color="#2c53a8" stop-opacity="0"/>
              </radialGradient>
              <radialGradient id="${uid}FaceLight" cx="35%" cy="48%" r="65%">
                <stop offset="0%" stop-color="#ffbf6b"/>
                <stop offset="48%" stop-color="#e57d2b"/>
                <stop offset="85%" stop-color="#a84919"/>
                <stop offset="100%" stop-color="#6b2e13"/>
              </radialGradient>
              <linearGradient id="${uid}GownMid" x1="0.15" y1="0" x2="0.85" y2="1">
                <stop offset="0%" stop-color="#5d90e8"/>
                <stop offset="45%" stop-color="#3160c4"/>
                <stop offset="100%" stop-color="#19357d"/>
              </linearGradient>
              <linearGradient id="${uid}GownRight" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stop-color="#6b9ced"/>
                <stop offset="45%" stop-color="#3a6cd1"/>
                <stop offset="100%" stop-color="#1e4296"/>
              </linearGradient>
              <linearGradient id="${uid}CapTeal" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stop-color="#7ebbc0"/>
                <stop offset="52%" stop-color="#47838c"/>
                <stop offset="100%" stop-color="#244f59"/>
              </linearGradient>
              <linearGradient id="${uid}MaskCloth" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stop-color="#f7fbfe"/>
                <stop offset="65%" stop-color="#dce8f0"/>
                <stop offset="100%" stop-color="#b8cad6"/>
              </linearGradient>
              <linearGradient id="${uid}SkinLimb" x1="0" y1="0" x2="0.8" y2="1">
                <stop offset="0%" stop-color="#ffc166"/>
                <stop offset="50%" stop-color="#f08224"/>
                <stop offset="100%" stop-color="#c44f1a"/>
              </linearGradient>
              <linearGradient id="${uid}TopFade" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#66859b" stop-opacity="0.98"/>
                <stop offset="55%" stop-color="#66859b" stop-opacity="0.45"/>
                <stop offset="100%" stop-color="#66859b" stop-opacity="0"/>
              </linearGradient>
              <linearGradient id="${uid}BotFade" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#9bf4e9" stop-opacity="0"/>
                <stop offset="58%" stop-color="#9bf4e9" stop-opacity="0.65"/>
                <stop offset="100%" stop-color="#9bf4e9" stop-opacity="1"/>
              </linearGradient>
              <radialGradient id="${uid}BgGlow" cx="45%" cy="38%" r="55%">
                <stop offset="0%" stop-color="#6a95ab" stop-opacity="0.7"/>
                <stop offset="100%" stop-color="#1e354d" stop-opacity="0.2"/>
              </radialGradient>
              <filter id="${uid}FarBlur" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="4.2"/>
              </filter>
              <filter id="${uid}MidBlur" x="-15%" y="-15%" width="130%" height="130%">
                <feGaussianBlur stdDeviation="1.6"/>
              </filter>
              <filter id="${uid}SoftEdge" x="-10%" y="-10%" width="120%" height="120%">
                <feGaussianBlur stdDeviation="0.65"/>
              </filter>
            </defs>

            <!-- Soft out-of-focus background assistant on left side (matching photo composition) -->
            <g opacity="0.52" filter="url(#${uid}FarBlur)">
              <path d="M-8 66 C18 44 64 46 88 76 C98 96 92 128 74 148 L-8 158 Z" fill="#527890"/>
              <path d="M4 58 C28 42 66 44 86 72 C70 68 38 68 8 82 Z" fill="#7aa4b8"/>
              <path d="M36 94 C58 88 82 94 92 114 L82 146 C58 150 34 142 22 128 Z" fill="#d9edf4"/>
              <path d="M-10 144 C26 134 74 140 106 172 L110 220 H-10 Z" fill="#6ca0b8"/>
              <path d="M10 156 C42 150 76 158 96 190 L88 220 H6 Z" fill="#8bc2d6" opacity="0.65"/>
            </g>

            <!-- Feathered circular central OR scene -->
            <g mask="url(#${uid}SoftCircle)">
              <!-- Atmospheric OR background -->
              <rect x="68" y="4" width="292" height="212" fill="#2d4c69"/>
              <rect x="68" y="4" width="292" height="212" fill="url(#${uid}BgGlow)"/>

              <!-- Blurred background nurses / equipment -->
              <g filter="url(#${uid}MidBlur)" opacity="0.78">
                <ellipse cx="144" cy="48" rx="22" ry="26" fill="#6b5239" opacity="0.55"/>
                <circle cx="188" cy="44" r="20" fill="#78a6a4"/>
                <path d="M170 46 Q188 54 206 46 L202 64 Q188 68 174 64 Z" fill="#d4e6ee"/>
                <path d="M148 76 C168 64 206 64 226 78 L238 142 H138 Z" fill="#3a63ad"/>
              </g>

              <!-- Center surgeon in royal blue surgical gown (soft focus) -->
              <g filter="url(#${uid}SoftEdge)">
                <path d="M214 34 C192 50 178 78 168 114 L148 156 L194 172 L228 122 L276 138 L294 74 C272 46 244 30 214 34 Z" fill="url(#${uid}GownMid)"/>
                <!-- Realistic cloth fold highlights on central gown -->
                <path d="M208 62 C198 86 190 112 184 142" stroke="#78aaf5" stroke-width="4" stroke-linecap="round" opacity="0.38"/>
                <path d="M224 58 C218 88 214 114 210 136" stroke="#142b66" stroke-width="5" stroke-linecap="round" opacity="0.36"/>
                <path d="M242 66 C244 92 246 112 244 134" stroke="#75a6f2" stroke-width="3.5" stroke-linecap="round" opacity="0.32"/>

                <!-- Center surgeon head, glasses, cap & mask -->
                <ellipse cx="232" cy="44" rx="21" ry="24" fill="#d99f77"/>
                <path d="M210 34 C216 16 246 14 256 32 L254 44 C238 35 222 35 210 42 Z" fill="url(#${uid}CapTeal)"/>
                <path d="M216 44 H228 M234 44 H246" stroke="#1e2d3b" stroke-width="1.6" opacity="0.65"/>
                <path d="M214 49 Q230 53 246 49 L242 66 Q230 70 216 65 Z" fill="url(#${uid}MaskCloth)"/>
              </g>

              <!-- Sterile surgical drape & warm overhead OR spotlight -->
              <path d="M84 128 C144 118 228 122 316 142 L324 216 H82 Z" fill="#2753b2"/>
              <path d="M96 138 C148 130 210 132 268 148" stroke="#5b8ce8" stroke-width="3" opacity="0.35"/>
              <ellipse cx="158" cy="150" rx="92" ry="64" fill="url(#${uid}WarmLight)"/>

              <!-- Illuminated pediatric limb held gently in warm OR spotlight -->
              <g filter="url(#${uid}SoftEdge)">
                <path d="M114 112 C119 102 127 101 131 110 L144 132 C157 148 168 170 176 204 L140 206 C133 178 126 156 110 132 C105 123 108 116 114 112 Z" fill="url(#${uid}SkinLimb)"/>
                <path d="M120 112 C128 124 140 144 150 174" stroke="#ffe29e" stroke-width="3.2" stroke-linecap="round" opacity="0.62"/>
                <!-- Surgeon latex-gloved hands -->
                <path d="M138 148 C154 136 176 138 188 152 C196 164 190 184 172 190 C156 194 144 182 138 168 Z" fill="#fff3d6"/>
                <path d="M150 156 C164 150 176 154 182 166" stroke="#d8b989" stroke-width="1.6" opacity="0.5"/>
                <path d="M222 168 C242 158 268 158 286 170 L282 198 C260 200 238 196 220 184 Z" fill="#f7ead0"/>
                <!-- Metallic surgical forceps / scissors -->
                <path d="M192 174 L264 176 M208 179 L268 182" stroke="#eef4f8" stroke-width="2.4" stroke-linecap="round"/>
                <path d="M192 176 L264 178" stroke="#6f8496" stroke-width="1" opacity="0.6"/>
                <circle cx="274" cy="178" r="5.5" stroke="#d0dce6" stroke-width="2.2" fill="none"/>
              </g>

              <!-- Foreground right surgeon (crisp profile, teal cap with white straps, warm OR rim light, folded blue gown) -->
              <g filter="url(#${uid}SoftEdge)">
                <!-- Head / cheek / ear under warm OR light -->
                <path d="M284 44 C262 46 248 64 250 90 C252 112 268 126 290 130 C316 134 340 120 350 96 L348 56 C334 44 308 40 284 44 Z" fill="url(#${uid}FaceLight)"/>
                <!-- Warm highlight on ear & temple -->
                <ellipse cx="298" cy="84" rx="10" ry="15" fill="#ffb864" opacity="0.55"/>
                <path d="M260 72 C264 68 270 68 274 72" stroke="#5e2c14" stroke-width="1.8" stroke-linecap="round" opacity="0.65"/>

                <!-- Pleated white surgical mask -->
                <path d="M250 82 L282 78 L296 112 L264 120 C255 110 250 96 250 82 Z" fill="url(#${uid}MaskCloth)"/>
                <path d="M254 92 L286 88 M257 101 L290 98 M261 110 L292 107" stroke="#9eb3c4" stroke-width="1.2" opacity="0.55"/>

                <!-- Teal surgical cap & white tie-straps -->
                <path d="M244 64 C256 36 294 26 334 38 C348 44 356 60 356 80 L324 72 C302 64 274 62 244 64 Z" fill="url(#${uid}CapTeal)"/>
                <path d="M254 60 C278 46 312 44 344 54" stroke="#a7d7dc" stroke-width="2" opacity="0.45"/>
                <path d="M266 76 L320 56 M282 88 L338 66" stroke="#f2f7fa" stroke-width="2.4" stroke-linecap="round" opacity="0.9"/>

                <!-- Foreground royal-blue sterile gown with natural fabric folds -->
                <path d="M260 128 C292 114 336 114 360 132 V216 H242 C244 172 248 144 260 128 Z" fill="url(#${uid}GownRight)"/>
                <path d="M274 136 C268 164 266 188 266 212" stroke="#79aaf5" stroke-width="4.5" stroke-linecap="round" opacity="0.32"/>
                <path d="M298 134 C296 164 294 188 296 212" stroke="#132c6b" stroke-width="5" stroke-linecap="round" opacity="0.34"/>
                <path d="M326 140 C324 166 324 190 328 212" stroke="#6ea2f2" stroke-width="4" stroke-linecap="round" opacity="0.28"/>
              </g>
            </g>

            <!-- Seamless top & bottom atmospheric blend into cover gradients -->
            <rect width="360" height="36" fill="url(#${uid}TopFade)"/>
            <rect y="170" width="360" height="50" fill="url(#${uid}BotFade)"/>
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
                  <stop offset="0%" stop-color="#ffd52e"/>
                  <stop offset="55%" stop-color="#f79b1e"/>
                  <stop offset="100%" stop-color="#ea6b18"/>
                </linearGradient>
              </defs>
              <circle cx="18" cy="18" r="14" fill="url(#${uid}VnupSun)"/>
              <path d="M4 20 C11 14 21 13 31 15 C24 18 14 20 5 23 Z" fill="#7be2d5" opacity="0.96"/>
              <path d="M8 26 C15 22 23 21 31 22 C25 26 17 28 10 29 Z" fill="#7be2d5" opacity="0.92"/>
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

function parseMarkdown(md, isNested = false, options = {}) {
  if (window.MedAtlasRenderer && typeof window.MedAtlasRenderer.parseMedicalMarkdown === 'function') {
    return window.MedAtlasRenderer.parseMedicalMarkdown(md, {
      isNested,
      sourcesData: options.sourcesData ?? null,
    }).html;
  }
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

    if (/^\s*\d+\.\s+/.test(line)) {
      const attr = pidAttr();
      let items = '';
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items += `<li>${inlineMd(lines[i].replace(/^\s*\d+\.\s+/, ''))}</li>`;
        i++;
      }
      html += `<ol${attr}>${items}</ol>`;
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
  state.currentSubjectNum = num;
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
  if (options.lessonId || options.paragraphId || options.initialTab === 'inquiries') {
    window.MedAtlasSubjectDashboard?.exitReaderMode?.();
  } else {
    window.MedAtlasSubjectDashboard?.open?.(subject, { num });
  }
  if (!lessons.length) {
    window.MedAtlasSourceUI?.setBookOverviewMode?.();
    lessonsWrap.innerHTML = '<div class="notebook-empty">Chưa có bài soạn nào trong môn này.</div>';
    el('spreadLessonMeta').textContent = subject.title;
    el('spreadContent').innerHTML = `<p style="color:#5f584d;">Môn <strong>${subject.title}</strong> hiện chưa có bài học Markdown.</p>`;
    el('btnCompleteLesson').hidden = true;
  } else {
    renderSubjectLessonList(subject);
    const savedPos = window.MedAtlasStore?.getReadingPosition(subject.id);
    const requestedMissing = Boolean(options.lessonId && !lessons.find(l => l.id === options.lessonId));
    const targetLesson = (options.lessonId && lessons.find(l => l.id === options.lessonId))
      || (savedPos?.lessonId && lessons.find(l => l.id === savedPos.lessonId))
      || lessons[0];
    if (requestedMissing) {
      window.MedAtlasSubjectDashboard?.exitReaderMode?.();
      el('spreadLessonMeta').textContent = `${subject.title} · Không tìm thấy bài`;
      el('spreadContent').innerHTML = `<div class="med-sources-notice" role="status">Không tìm thấy bài học <code>${options.lessonId}</code> trên thiết bị này. Nếu đây là bài nhập cục bộ trên thiết bị khác, hãy nhập lại gói bài soạn trên thiết bị hiện tại.</div>`;
    } else if (options.lessonId || options.paragraphId || options.initialTab === 'inquiries') {
      loadLessonIntoSpread(subject, targetLesson, {
        paragraphId: options.paragraphId || null,
        headingPath: options.headingPath || '',
        restoreScroll: !options.lessonId && !options.paragraphId ? (savedPos?.scrollTop || 0) : 0,
      });
    }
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
  const headings = Array.from(el('spreadContent').querySelectorAll('h2, h3, h4'))
    .filter(h => !h.closest('.vignette-accordion') && !h.closest('details') && !h.closest('.med-code-wrap'));
  if (!headings.length) {
    wrap.hidden = true;
    nav.innerHTML = '';
    return;
  }
  wrap.hidden = false;
  let html = '';
  let h4Buf = [];
  let h4GroupIdx = 0;

  const flushH4 = () => {
    if (!h4Buf.length) return;
    const gid = `toc-h4-grp-${++h4GroupIdx}`;
    html += `<button class="toc-group-toggle" type="button" data-toc-toggle="${gid}" aria-expanded="false">▸ ${h4Buf.length} mục con</button>`;
    html += `<div class="toc-h4-group" id="${gid}" hidden>`;
    html += h4Buf.map(h => `<button class="toc-link is-sub is-h4" type="button" data-target="${h.id}">${h.textContent}</button>`).join('');
    html += `</div>`;
    h4Buf = [];
  };

  for (const h of headings) {
    if (h.tagName === 'H4') {
      h4Buf.push(h);
      continue;
    }
    flushH4();
    const cls = h.tagName === 'H3' ? 'toc-link is-sub' : 'toc-link';
    html += `<button class="${cls}" type="button" data-target="${h.id}">${h.textContent}</button>`;
  }
  flushH4();

  nav.innerHTML = html;
  nav.querySelectorAll('[data-toc-toggle]').forEach(btn => {
    btn.addEventListener('click', () => {
      const grp = el(btn.dataset.tocToggle);
      if (!grp) return;
      const opening = grp.hidden;
      grp.hidden = !opening;
      btn.setAttribute('aria-expanded', String(opening));
      btn.textContent = btn.textContent.replace(/^[▸▾]/, opening ? '▾' : '▸');
    });
  });
  nav.querySelectorAll('[data-target]').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = el(btn.dataset.target);
      const scroller = document.querySelector('.book-page-right');
      if (target && window.MedAtlasRenderer?.revealAndScrollTo) {
        window.MedAtlasRenderer.revealAndScrollTo(target, scroller);
      } else if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  });
}

function getDraftKey(subject, lesson) {
  return `med-atlas-draft:${subject.id}:${lesson.id}`;
}

function showAppToast(msg, duration = 2800) {
  const toast = el('smartToast');
  if (!toast) return;
  toast.textContent = msg;
  toast.classList.add('is-visible');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => toast.classList.remove('is-visible'), duration);
}

function downloadLessonMd(content) {
  if (!state.currentLesson) return;
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = (state.currentLesson.file || 'bai-soan.md').split('/').pop();
  a.click();
  URL.revokeObjectURL(a.href);
}

function setEditMode(isEditing) {
  if (isEditing) window.MedAtlasSourceUI?.closePopover?.();
  const editorHost = el('spreadEditor');
  const contentEl = el('spreadContent');
  const btn = el('btnEditLesson');
  const footer = document.querySelector('.page-right-footer');
  if (!editorHost || !contentEl) return;

  if (!isEditing) {
    window.MedAtlasWordEditor?.close();
    editorHost.hidden = true;
    contentEl.hidden = false;
    if (footer) footer.hidden = false;
    if (btn) btn.textContent = 'Sửa / Chèn ảnh';
    return;
  }

  if (!window.MedAtlasWordEditor) {
    showAppToast('Trình soạn thảo Word (TipTap) đang tải, vui lòng thử lại sau 1 giây...');
    return;
  }

  editorHost.hidden = false;
  contentEl.hidden = true;
  if (footer) footer.hidden = true;
  if (btn) btn.textContent = 'Đang sửa...';

  window.MedAtlasWordEditor.open({
    container: editorHost,
    markdown: state.currentMd,
    subject: state.currentSubject,
    lesson: state.currentLesson,
    onSave: (newMd) => {
      if (!state.currentSubject || !state.currentLesson) return;
      state.currentMd = newMd;
      try {
        localStorage.setItem(getDraftKey(state.currentSubject, state.currentLesson), state.currentMd);
      } catch (_) {}
      window.MedAtlasStore?.saveLessonDraft(
        state.currentSubject.id,
        state.currentLesson.id,
        state.currentMd,
        { baseHash: state.currentBaseHash || null }
      );
      const parsedAfterSave = window.MedAtlasRenderer?.parseMedicalMarkdown
        ? window.MedAtlasRenderer.parseMedicalMarkdown(state.currentMd, { sourcesData: state.currentSourcesData })
        : { html: parseMarkdown(state.currentMd), metadata: {}, headings: [], stats: {} };
      contentEl.innerHTML = parsedAfterSave.html;
      bindVignetteAccordions();
      if (window.MedAtlasSourceUI) {
        window.MedAtlasSourceUI.enterLessonMode({
          subject: state.currentSubject,
          lesson: state.currentLesson,
          parsed: parsedAfterSave,
          sourcesData: state.currentSourcesData,
        });
      } else {
        renderToc();
      }
      window.MedAtlasRenderer?.enhanceLessonDom(contentEl, {
        scrollContainer: document.querySelector('.book-page-right'),
        tocNav: el('spreadToc'),
        onEditImage: () => setEditMode(true),
        onCitationClick: (occId, sid, trigger) => window.MedAtlasSourceUI?.openCitationPopover(occId, sid, trigger),
      });
      window.MedAtlasSearch?.reindexLesson(state.currentSubject, state.currentLesson, state.currentMd);
      setEditMode(false);
      const hasGist = Boolean(window.MedAtlasStore?.getGistConfig?.().token);
      showAppToast(
        hasGist
          ? '✓ Đã lưu bài soạn & đang đồng bộ lên GitHub Gist'
          : '✓ Đã lưu bài soạn trên máy (kết nối Gist để đồng bộ đa thiết bị)'
      );
    },
    onCancel: () => setEditMode(false),
    onDownload: (md) => downloadLessonMd(md),
  });
}

async function loadLessonIntoSpread(subject, lesson, options = {}) {
  window.MedAtlasSubjectDashboard?.exitReaderMode?.();
  state.currentLesson = lesson;
  setEditMode(false);
  el('spreadLessons').querySelectorAll('.lesson-btn').forEach(b => {
    b.classList.toggle('is-active', b.dataset.lid === lesson.id);
  });

  const key = `${subject.id}:${lesson.id}`;
  const localRegRec = window.MedAtlasLessonRegistry?.getLesson?.(subject.id, lesson.id) || null;
  if (localRegRec) {
    el('spreadLessonMeta').innerHTML = `<span>${subject.title} · ${lesson.title}</span> <span class="imp-local-badge" title="Bài soạn đang được lưu cục bộ trong IndexedDB của trình duyệt này">Đã lưu trên thiết bị này · v${localRegRec.revision || 1}</span> <button type="button" class="imp-ver-inline-btn" data-open-ver-history="${subject.id}::${lesson.id}">Lịch sử phiên bản</button>`;
    const verBtn = el('spreadLessonMeta').querySelector('[data-open-ver-history]');
    if (verBtn) {
      verBtn.addEventListener('click', () => {
        window.MedAtlasLessonImportUI?.openVersionHistory?.(subject.id, lesson.id);
      });
    }
  } else {
    el('spreadLessonMeta').textContent = `${subject.title} · ${lesson.title}`;
  }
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
    // Phase 4 (A03-A.1) + A03-G.1: Check Local Lesson Registry first, otherwise fetch repository BASE (no-store)
    let baseMd = null;
    if (localRegRec && typeof localRegRec.markdown === 'string') {
      baseMd = localRegRec.markdown;
    } else if (lesson.file && !String(lesson.file).startsWith('local://')) {
      try {
        const res = await fetch(lesson.file + '?v=' + Date.now(), { cache: 'no-store' });
        if (res.ok) baseMd = await res.text();
      } catch (_) {}
    }

    const syncedDraft = window.MedAtlasStore?.getLessonDraft?.(subject.id, lesson.id);
    const localDraft = localStorage.getItem(getDraftKey(subject, lesson));
    const hasSynced = Boolean(syncedDraft && typeof syncedDraft.content === 'string');
    const hasLocal = localDraft !== null;
    const userContent = hasSynced ? syncedDraft.content : (hasLocal ? localDraft : null);
    const hashFn = window.MedAtlasRenderer?.computeContentHash || ((s) => String(s?.length || 0));
    const baseHash = baseMd !== null ? hashFn(baseMd) : null;
    const userHash = userContent !== null ? hashFn(userContent) : null;
    state.currentBaseMd = baseMd;
    state.currentBaseHash = baseHash;

    // Determine sourceType without destroying user edits
    let sourceType = 'BASE';
    let showVersionBanner = false;
    const preferBase = options.preferVersion === 'BASE';
    const preferUser = options.preferVersion === 'USER';

    if (baseMd === null && userContent === null) {
      throw new Error('Không tìm thấy file bài học.');
    } else if (baseMd === null) {
      state.currentMd = userContent;
      sourceType = hasSynced ? 'USER_EDIT' : 'DRAFT';
    } else if (userContent === null || userHash === baseHash) {
      state.currentMd = baseMd;
      sourceType = 'BASE';
    } else if (preferBase) {
      state.currentMd = baseMd;
      sourceType = 'BASE';
      showVersionBanner = true;
    } else if (preferUser) {
      state.currentMd = userContent;
      sourceType = hasSynced ? 'USER_EDIT' : 'DRAFT';
      showVersionBanner = true;
    } else if (syncedDraft?.baseHash && syncedDraft.baseHash === baseHash) {
      // User edited directly on top of the current BASE version
      state.currentMd = userContent;
      sourceType = 'USER_EDIT';
    } else {
      // BASE was updated (or legacy draft without baseHash exists): show updated BASE by default
      // AND keep user's personal edit intact with 1-click switch/compare banner (zero data loss)
      state.currentMd = baseMd;
      sourceType = 'BASE';
      showVersionBanner = true;
    }

    let sourcesResult = { data: null, path: null, status: 'missing', error: null };
    if (localRegRec && localRegRec.sources) {
      sourcesResult = { data: localRegRec.sources, path: `local://${subject.id}/${lesson.id}.sources.json`, status: 'ok', error: null };
    } else if (window.MedAtlasRenderer?.loadSourcesJsonForLesson && lesson.file && !String(lesson.file).startsWith('local://')) {
      sourcesResult = await window.MedAtlasRenderer.loadSourcesJsonForLesson(lesson.file, lesson.sourceMap || null);
    }
    state.currentSourcesData = sourcesResult?.data || null;

    const noticeHtml =
      sourcesResult?.status === 'invalid' && sourcesResult.error
        ? `<div class="med-sources-notice" role="status">${sourcesResult.error}</div>`
        : '';

    const versionBannerHtml = showVersionBanner
      ? `<div class="med-version-banner" id="medVersionBanner" role="status">
           <span>${
             sourceType === 'BASE'
               ? 'Đang hiển thị <strong>bản bài soạn chuẩn mới nhất</strong> (bản chỉnh sửa cá nhân trước đó vẫn được giữ nguyên).'
               : 'Đang hiển thị <strong>bản chỉnh sửa cá nhân</strong> (đã có bản bài soạn chuẩn mới hơn).'
           }</span>
           <div class="med-version-actions">
             <button type="button" class="${sourceType === 'BASE' ? 'is-primary' : ''}" data-ver-pick="BASE">Xem bản chuẩn mới</button>
             <button type="button" class="${sourceType !== 'BASE' ? 'is-primary' : ''}" data-ver-pick="USER">Xem bản cá nhân</button>
           </div>
         </div>`
      : '';

    // Auto-repair legacy TipTap HTML <table> or escaped \[Nguồn ...\] artifacts in saved user drafts (never mutates BASE)
    if (sourceType !== 'BASE' && state.currentMd && (/<table\b[^>]*>/i.test(state.currentMd) || /\\\[(Nguồn|!LS|!ANSWER)\b/i.test(state.currentMd))) {
      let repaired = state.currentMd;
      repaired = repaired.replace(/<table\b[^>]*>[\s\S]*?<\/table>/gi, (tbl) => {
        const dec = (s) => String(s || '').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;/gi, "'");
        const cellMd = (inner) => dec(String(inner || '').trim()
          .replace(/<\/p>\s*<p[^>]*>/gi, '<br>')
          .replace(/<\/?p[^>]*>/gi, '')
          .replace(/<br\s*\/?>/gi, '<br>')
          .replace(/<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, '**$1**')
          .replace(/<(?:em|i)\b[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, '*$1*')
          .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
          .replace(/<(?!br\s*\/?>)[^>]+>/gi, ''))
          .replace(/\n+/g, ' ').replace(/\|/g, '\\|').replace(/\s{2,}/g, ' ').trim();
        const rows = Array.from(tbl.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi))
          .map((rm) => Array.from(rm[1].matchAll(/<(?:th|td)\b[^>]*>([\s\S]*?)<\/(?:th|td)>/gi)).map((cm) => cellMd(cm[1])))
          .filter((r) => r.length > 0);
        if (!rows.length) return tbl;
        const cols = Math.max(...rows.map((r) => r.length));
        const pad = (r) => { const c = r.slice(); while (c.length < cols) c.push(''); return `| ${c.join(' | ')} |`; };
        return `\n${[pad(rows[0]), `| ${Array(cols).fill('---').join(' | ')} |`, ...rows.slice(1).map(pad)].join('\n')}\n`;
      });
      repaired = repaired
        .replace(/\\\[(Nguồn\b[^\]\n]*)\\\]/gi, '[$1]')
        .replace(/\\\[(Nguồn\b[^\]\n]*)\]/gi, '[$1]')
        .replace(/\[(Nguồn\b[^\]\n]*)\\\]/gi, '[$1]')
        .replace(/^(\s*>\s*)\\\[!(LS|ANSWER|LECTURER|VIGNETTE|IMAGE_PENDING|NEEDS_REVIEW)\\\]/gim, '$1[!$2]');
      state.currentMd = repaired;
    }

    const parsedObj = window.MedAtlasRenderer?.parseMedicalMarkdown
      ? window.MedAtlasRenderer.parseMedicalMarkdown(state.currentMd, { sourcesData: state.currentSourcesData })
      : { html: parseMarkdown(state.currentMd), metadata: {}, headings: [], stats: {} };

    el('spreadContent').innerHTML = noticeHtml + versionBannerHtml + parsedObj.html;

    const verBanner = el('medVersionBanner');
    if (verBanner) {
      verBanner.querySelectorAll('[data-ver-pick]').forEach((btn) => {
        btn.addEventListener('click', () => {
          loadLessonIntoSpread(subject, lesson, { ...options, preferVersion: btn.dataset.verPick });
        });
      });
    }

    bindVignetteAccordions();
    if (window.MedAtlasSourceUI) {
      window.MedAtlasSourceUI.enterLessonMode({
        subject,
        lesson,
        parsed: parsedObj,
        sourcesData: state.currentSourcesData,
      });
    } else {
      renderToc();
    }
    window.MedAtlasRenderer?.enhanceLessonDom(el('spreadContent'), {
      scrollContainer: document.querySelector('.book-page-right'),
      tocNav: el('spreadToc'),
      onEditImage: () => setEditMode(true),
      onCitationClick: (occId, sid, trigger) => window.MedAtlasSourceUI?.openCitationPopover(occId, sid, trigger),
    });

    // Phase 7: Development debug metadata (never logged to console, never renders PII)
    const contentEl = el('spreadContent');
    state.lessonDebugInfo = {
      lessonId: lesson.id,
      sourceType,
      markdownPath: lesson.file || null,
      sourceMapPath: sourcesResult?.path || lesson.sourceMap || null,
      schemaVersion: parsedObj.metadata?.schema_version || state.currentSourcesData?.schema_version || null,
      contentVersion: hashFn(state.currentMd),
      hasUserOverride: hasSynced,
      hasDraft: hasLocal,
      loadedFromCache: false,
      headingCount: (parsedObj.headings || []).filter((h) => h.depth >= 2 && h.depth <= 4).length,
      citationCount: parsedObj.citationIndex?.summary?.totalOccurrences ?? contentEl.querySelectorAll('.med-cite-occ').length,
      citationSummary: parsedObj.citationIndex?.summary || null,
      transcriptCount: (state.currentMd.match(/\*\*GHI ÂM LAO P[12]\s*·\s*P[12]-T\d{2}\*\*/g) || []).length,
      reviewCount: parsedObj.stats?.needsReview ?? contentEl.querySelectorAll('[data-callout="needs_review"]').length,
      imagePendingCount: parsedObj.stats?.imagePending ?? contentEl.querySelectorAll('[data-callout="image_pending"]').length,
    };
    window.MedAtlasLessonDebug = state.lessonDebugInfo;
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
  window.MedAtlasSourceUI?.closePopover?.();
  setEditMode(false);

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

function renderSubjectLessonList(subject) {
  const lessons = subject?.lessons || [];
  const lessonsWrap = el('spreadLessons');
  if (!lessonsWrap) return;
  if (!lessons.length) {
    lessonsWrap.innerHTML = '<div class="notebook-empty">Chưa có bài soạn nào trong môn này.</div>';
    return;
  }
  lessonsWrap.innerHTML = lessons.map(l => {
    const available = window.MedAtlasSubjectDashboard
      ? window.MedAtlasSubjectDashboard.isLessonAvailable(subject, l)
      : !l.locked;
    const done = state.completed.includes(`${subject.id}:${l.id}`);
    const isActive = state.currentLesson && state.currentLesson.id === l.id;
    const localTag = l.isLocalLesson || l.isLocalOverride
      ? '<span class="lesson-local-dot" title="Đã lưu trên thiết bị này">●</span>'
      : '';
    const statusTag = !available
      ? '<span class="lesson-lock-tag" title="Chưa có bài soạn — bấm để soạn bài">🔒</span>'
      : `${localTag}${done ? '<span class="lesson-done">✓</span>' : ''}`;
    return `
      <button class="lesson-btn${isActive ? ' is-active' : ''}${available ? '' : ' is-locked'}" type="button" data-lid="${l.id}" aria-disabled="${available ? 'false' : 'true'}">
        <span>${l.title}</span>
        <span style="display:inline-flex;align-items:center;gap:4px;">${statusTag}</span>
      </button>
    `;
  }).join('');
  lessonsWrap.querySelectorAll('[data-lid]').forEach(btn => {
    btn.addEventListener('click', () => {
      const lesson = lessons.find(x => x.id === btn.dataset.lid);
      if (!lesson) return;
      const available = window.MedAtlasSubjectDashboard
        ? window.MedAtlasSubjectDashboard.isLessonAvailable(subject, lesson)
        : !lesson.locked;
      if (!available) {
        window.MedAtlasComposerUI?.open?.({
          tab: 'new',
          triggerEl: btn,
          prefillTitle: lesson.title,
        });
        return;
      }
      loadLessonIntoSpread(subject, lesson);
    });
  });
}

function refreshCatalogFromRegistry(affectedSubjectId = null, affectedLessonId = null) {
  if (!state.staticCatalog) return;
  state.catalog = window.MedAtlasLessonRegistry
    ? window.MedAtlasLessonRegistry.mergeCatalog(state.staticCatalog)
    : state.staticCatalog;
  renderShelf();

  if (state.currentSubject) {
    const updatedSubj = getAllSubjects().find(s => s.id === state.currentSubject.id);
    if (updatedSubj) {
      state.currentSubject = updatedSubj;
      renderSubjectLessonList(updatedSubj);
      if (window.MedAtlasSubjectDashboard?.isActive) {
        window.MedAtlasSubjectDashboard.activeSubject = updatedSubj;
        window.MedAtlasSubjectDashboard.render(state.currentSubjectNum || '01');
      }
      if (window.MedAtlasSourceUI && typeof window.MedAtlasSourceUI._renderLessonPickerOptions === 'function') {
        window.MedAtlasSourceUI.subject = updatedSubj;
        window.MedAtlasSourceUI._renderLessonPickerOptions('');
      }
      if (
        affectedSubjectId === updatedSubj.id &&
        affectedLessonId &&
        state.currentLesson &&
        state.currentLesson.id === affectedLessonId
      ) {
        const updatedLesson = (updatedSubj.lessons || []).find(l => l.id === affectedLessonId);
        if (updatedLesson) {
          state.currentLesson = updatedLesson;
        }
      }
    }
  }
}

async function init() {
  applyTheme(localStorage.getItem('med-atlas-theme') || 'day');
  applyReaderFont();
  setOverviewMode(false);
  const res = await fetch('data/catalog.json?v=' + Date.now());
  state.staticCatalog = await res.json();
  if (window.MedAtlasLessonRegistry?.hydrate) {
    await window.MedAtlasLessonRegistry.hydrate();
    state.catalog = window.MedAtlasLessonRegistry.mergeCatalog(state.staticCatalog);
  } else {
    state.catalog = state.staticCatalog;
  }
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
      if (window.MedAtlasWordEditor?.isOpen?.()) return;
      if (el('lessonImportModal') && !el('lessonImportModal').hidden) return;
      if (el('lessonComposerModal') && !el('lessonComposerModal').hidden) return;
      if (el('ocrModal') && !el('ocrModal').hidden) return;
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
    el('spreadContent')?._medRecalcToc?.();
  };
  el('btnFontIncrease').onclick = () => {
    state.readerFontSize = Math.min(21, state.readerFontSize + 1);
    localStorage.setItem('med-atlas-font-size', state.readerFontSize);
    applyReaderFont();
    el('spreadContent')?._medRecalcToc?.();
  };
  el('btnEditLesson').onclick = () => {
    if (!state.currentSubject || !state.currentLesson) return;
    setEditMode(el('spreadEditor').hidden);
  };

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
    getLessonDebugInfo: () => state.lessonDebugInfo || null,
    openBook,
    loadLessonIntoSpread,
    closeBook,
    setOverviewMode,
    parseMarkdown,
    refreshCatalogFromRegistry,
    renderSubjectLessonList,
    SPINE_THEMES,
  };
  window.MedAtlasSmart?.init();
  window.MedAtlasLessonImportUI?.init?.();
  window.MedAtlasComposerUI?.init?.();
}

init();
