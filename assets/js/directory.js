(() => {
  const $ = id => document.getElementById(id);
  const view = document.createElement('section');
  view.id = 'atlas';
  view.setAttribute('aria-labelledby','atlasTitle');
  view.innerHTML = `
    <div class="a-intro"><div><small>ĐHYK PHẠM NGỌC THẠCH &nbsp; / &nbsp; Y5</small>
      <h1 id="atlasTitle">Thư viện y khoa</h1></div>
      <button id="aLab">＋ Chú thích ảnh</button></div>
    <div class="a-tools"><input type="search" id="aQuery" aria-label="Lọc theo môn hoặc mã môn" placeholder="Tìm môn, mã môn…">
      <button id="aPinned" aria-pressed="false">Đã ghim</button>
      <button id="aSort" aria-pressed="false">A–Z</button>
    </div>
    <div class="a-head"><h2>Môn học</h2><span id="aCount" role="status" aria-atomic="true"></span></div>
    <div id="aGrid"></div>
    <button id="aReset" hidden>Xóa bộ lọc</button>
    <footer>Y6 &nbsp; / &nbsp; Chưa mở</footer>`;
  const toggle = document.createElement('button');
  toggle.id = 'aToggle';
  toggle.className = 'topbar-pill';
  const storage = {
    get(key, fallback) {
      try { return JSON.parse(localStorage.getItem('atlas.' + key)) ?? fallback; }
      catch { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem('atlas.' + key, JSON.stringify(value)); }
      catch { $('aCount').textContent = 'Chỉ lưu trong phiên này'; }
    }
  };
  const normalize = s => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/g,'d').replace(/[^a-z0-9]+/g,' ').trim();
  const synonyms = {LAO:'ho hap pulmonary tb', NTK:'neurology', NGTK:'neurosurgery', NNHI:'pediatric surgery', TMH:'ent', MAT:'nhan khoa ophthalmology', DL:'dermatology', TT:'tam ly psychiatry', HH:'hematology', LK:'geriatrics', PY:'forensic'};
  const saved = storage.get('stars',[]);
  const stars = new Set(Array.isArray(saved) ? saved : []);
  let origin;
  function render() {
    const app = window.MedAtlasApp;
    const terms = normalize($('aQuery').value).split(' ');
    const subjects = app.getAllSubjects();
    const matches = subjects.map((s,i) => {
      const title = normalize(s.title);
      const words = normalize([s.code,title,synonyms[s.code]].join(' ')).split(' ');
      const score = terms.reduce((sum,t) => sum + (t === s.code.toLowerCase() ? 6 :
        words.includes(t) ? 4 : words.some(w=>w.startsWith(t)) ? 2 : title.includes(t) ? 1 : -Infinity),0);
      return {s,i,score};
    }).filter(({s,score}) => Number.isFinite(score) && ($('aPinned').ariaPressed !== 'true' || stars.has(s.id)));
    matches.sort((a,b) => b.score-a.score || ($('aSort').ariaPressed === 'true' ?
      a.s.title.localeCompare(b.s.title,'vi') : Number(stars.has(b.s.id))-Number(stars.has(a.s.id)) || a.i-b.i));
    $('aCount').textContent = matches.length ? matches.length + ' / ' + subjects.length + ' môn' :
      $('aPinned').ariaPressed === 'true' && !stars.size ? 'Chọn ☆ để ghim môn' : 'Không tìm thấy môn phù hợp';
    $('aReset').hidden = !!matches.length;
    $('aGrid').replaceChildren(...matches.map(({s,i}) => {
      const card = document.createElement('div');
      card.className = 'a-card';
      card.innerHTML = '<button class="a-open"><small></small><strong></strong></button><button class="a-star"></button>';
      card.querySelector('small').textContent = String(i+1).padStart(2,'0')+'   /   '+s.code;
      card.querySelector('strong').textContent = s.title;
      const [open,pin] = card.querySelectorAll('button');
      open.onclick = () => {
        origin = open;
        app.openBook(s,String(i+1).padStart(2,'0'),app.SPINE_THEMES[i%app.SPINE_THEMES.length],open);
      };
      pin.id = 'pin-'+i;
      pin.ariaPressed = String(stars.has(s.id));
      pin.textContent = stars.has(s.id) ? '★' : '☆';
      pin.setAttribute('aria-label','Ghim '+s.title);
      pin.onclick = () => {
        if (!stars.delete(s.id)) stars.add(s.id);
        render();
        storage.set('stars',[...stars]);
        ($(pin.id) || $('aPinned')).focus();
      };
      return card;
    }));
  }
  function changeMode(grid) {
    const search = $("smartSearchInput");
    search.dataset.prompt ??= search.placeholder;
    search.placeholder = grid ? "Tìm kiến thức…" : search.dataset.prompt;
    $('roomRoot').classList.toggle('a-mode',grid);
    view.hidden = !grid;
    toggle.textContent = grid ? 'Kệ 3D' : 'Danh mục';
    toggle.setAttribute('aria-controls','atlas');
    toggle.setAttribute('aria-expanded',String(grid));
    if (grid) render();
  }
  function start() {
    if (!window.MedAtlasApp) return;
    $('btnToggleZoom').before(toggle);
    $('smartSearchWrap').before(view);
    toggle.onclick = () => {
      changeMode(view.hidden);
      storage.set('grid',!view.hidden);
      (view.hidden ? toggle : $('aQuery')).focus();
    };
    $('aQuery').oninput = render;
    $('aQuery').onkeydown = e => {
      if (e.key === 'Escape') e.stopPropagation();
      if (e.key === 'Enter' && !e.isComposing) view.querySelector('.a-open')?.click();
    };
    for (const btn of [$('aSort'),$('aPinned')]) btn.onclick = () => {
      btn.ariaPressed = String(btn.ariaPressed !== 'true');
      render();
    };
    $('aReset').onclick = () => {
      $('aQuery').value = '';
      $('aPinned').ariaPressed = 'false';
      render();
      $('aQuery').focus();
    };
    $('aLab').onclick = () => $('atlasLab').showModal();
    new MutationObserver(() => {
      if (!document.body.classList.contains('is-book-open') && origin) {
        origin.focus({preventScroll:true});
        origin = null;
      }
    }).observe(document.body,{attributes:true,attributeFilter:['class']});
    changeMode(storage.get('grid',true));
  }
  if (window.MedAtlasApp) start();
  else {
    let tries = 0;
    const timer = setInterval(() => {
      if (window.MedAtlasApp || ++tries >= 200) { clearInterval(timer); start(); }
    },100);
  }
})();
