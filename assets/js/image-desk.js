(() => {
  const dialog = document.createElement('dialog');
  dialog.id = 'atlasLab';
  dialog.setAttribute('aria-labelledby','labTitle');
  dialog.innerHTML = `
    <header><h2 id="labTitle">Chú thích ảnh</h2><button id="dismiss">Đóng</button></header>
    <p>Chỉ dùng ảnh học tập đã ẩn danh. Ảnh được xử lý trên thiết bị và xóa khỏi công cụ khi đóng.</p>
    <input type="file" hidden accept="image/png,image/jpeg,image/webp">
    <nav aria-label="Công cụ ảnh">
      <button id="pick">Chọn ảnh</button>
      <button id="pen" aria-pressed="true">Bút</button>
      <button id="pan" aria-pressed="false">Di chuyển</button>
      <button id="smaller" aria-label="Thu nhỏ">−</button>
      <button id="fit">Vừa khung</button>
      <button id="larger" aria-label="Phóng to">+</button>
      <button id="turn">Xoay 90°</button>
      <button id="undo">Hoàn tác</button>
      <button id="redo">Làm lại</button>
      <button id="save">Tải PNG</button>
    </nav>
    <div class="viewport" tabindex="0" aria-label="Khung ảnh"><canvas hidden aria-label="Ảnh và nét vẽ"></canvas></div>
    <p role="status" aria-atomic="true">Chọn PNG, JPEG hoặc WebP. Ctrl / ⌘ + Z để hoàn tác, thêm Shift để làm lại.</p>`;
  document.body.append(dialog);
  const find = selector => dialog.querySelector(selector);
  const button = id => find('#'+id);
  const canvas = find('canvas'), ctx = canvas.getContext('2d');
  const frame = find('.viewport'), input = find('input'), status = find('[role=status]');
  let photo, actions = [], future = [], angle = 0, zoom = 1, stroke, pointer, request = 0;
  let dirty = false, revision = 0;
  function controls() {
    for (const b of dialog.querySelectorAll('nav button:not(#pick)')) b.disabled = !photo;
    button('undo').disabled = !actions.length;
    button('redo').disabled = !future.length;
    button('smaller').disabled = !photo || zoom <= 1;
    button('larger').disabled = !photo || zoom >= 8;
  }
  function resize() {
    if (!photo) return;
    const scale = zoom*Math.min(frame.clientWidth/canvas.width,frame.clientHeight/canvas.height);
    canvas.style.width = canvas.width*scale+'px';
    canvas.style.height = canvas.height*scale+'px';
    controls();
  }
  new ResizeObserver(resize).observe(frame);
  function draw(points) {
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    for (let i=1;i<points.length;i++) ctx.lineTo(...points[i]);
    ctx.lineTo(...points.at(-1));
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2,Math.min(photo.width,photo.height)/180);
    ctx.strokeStyle = '#ff4133';
    ctx.stroke();
  }
  function paint() {
    angle = actions.filter(a=>a==='turn').length%4;
    canvas.width = angle%2 ? photo.height : photo.width;
    canvas.height = angle%2 ? photo.width : photo.height;
    ctx.translate(canvas.width/2,canvas.height/2);
    ctx.rotate(angle*Math.PI/2);
    ctx.translate(-photo.width/2,-photo.height/2);
    ctx.drawImage(photo,0,0);
    for (const a of actions) if (a!=='turn') draw(a);
    resize();
    status.textContent = canvas.width+' × '+canvas.height+' px · '+angle*90+'° · '+actions.filter(Array.isArray).length+' nét';
  }
  function change(action) {
    if (!photo || pointer != null) return;
    if (action==='undo' && actions.length) future.push(actions.pop());
    else if (action==='redo' && future.length) actions.push(future.pop());
    else if (action==='turn'||Array.isArray(action)) { actions.push(action); future=[]; }
    else return;
    revision++;
    dirty = true;
    paint();
  }
  function discard() { return !dirty || confirm('Bỏ thay đổi chưa tải xuống?'); }
  button('pick').onclick = () => input.click();
  input.onchange = async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    const token = ++request;
    try {
      if (!['image/png','image/jpeg','image/webp'].includes(file.type)) throw Error();
      const image = await createImageBitmap(file);
      if (image.width*image.height>16000000 || Math.max(image.width,image.height)>8192) {
        image.close();
        throw Error();
      }
      if (token!==request || !discard()) { image.close(); return; }
      photo?.close();
      photo = image;
      revision++;
      dirty = false;
      actions = []; future = []; zoom = 1;
      canvas.hidden = false;
      paint();
    } catch {
      if (token===request) status.textContent='Không đọc được ảnh. Chọn PNG, JPEG hoặc WebP tối đa 16 MP, mỗi chiều ≤ 8192 px.';
    }
  };
  function point(e) {
    const r = canvas.getBoundingClientRect();
    const p = new DOMPoint((e.clientX-r.left)*canvas.width/r.width,(e.clientY-r.top)*canvas.height/r.height);
    const {x,y} = p.matrixTransform(ctx.getTransform().inverse());
    return [x,y];
  }
  canvas.onpointerdown = e => {
    if (pointer!=null || e.button!==0 || button('pen').ariaPressed!=='true') return;
    canvas.setPointerCapture(e.pointerId);
    pointer=e.pointerId;
    stroke=[point(e)];
  };
  canvas.onpointermove = e => {
    if (pointer!==e.pointerId) return;
    stroke.push(point(e));
    draw(stroke.slice(-2));
  };
  canvas.onlostpointercapture = canvas.onpointercancel = canvas.onpointerup = e => {
    if (pointer!==e.pointerId) return;
    pointer=null;
    if (e.type==='pointerup') change(stroke);
    else paint();
    stroke=null;
  };
  for (const mode of ['pen','pan']) button(mode).onclick = () => {
    button('pen').ariaPressed=String(mode==='pen');
    button('pan').ariaPressed=String(mode==='pan');
    canvas.style.touchAction=mode==='pan'?'auto':'none';
    canvas.style.cursor=mode==='pan'?'auto':'crosshair';
  };
  for (const id of ['turn','undo','redo']) button(id).onclick = () => change(id);
  for (const id of ['larger','smaller','fit']) button(id).onclick = () => {
    const old=zoom;
    zoom = id==='fit'?1:zoom*(id==='larger'?2:.5);
    const x=(frame.scrollLeft+frame.clientWidth/2)/frame.scrollWidth;
    const y=(frame.scrollTop+frame.clientHeight/2)/frame.scrollHeight;
    resize();
    if (zoom!==old) frame.scrollTo(x*frame.scrollWidth-frame.clientWidth/2,y*frame.scrollHeight-frame.clientHeight/2);
  };
  button('save').onclick = () => {
    const version=revision;
    canvas.toBlob(blob => {
      if (version!==revision) return;
      if (!blob) { status.textContent='Không thể xuất PNG.'; return; }
      const a=document.createElement('a');
      a.href=URL.createObjectURL(blob);
      a.download='MedAtlas.png';
      a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      dirty=false;
    });
  };
  dialog.onkeydown=e=>{
    e.stopPropagation();
    if ((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z') {
      e.preventDefault();
      change(e.shiftKey?'redo':'undo');
    }
  };
  button('dismiss').onclick=()=>{ if (discard()) dialog.close(); };
  dialog.oncancel=e=>{ if (!discard()) e.preventDefault(); };
  dialog.onclose=()=>{
    request++; revision++;
    photo?.close(); photo=null; pointer=null; stroke=null; dirty=false;
    canvas.hidden=true; canvas.width=canvas.height=1;
    actions=[]; future=[]; status.textContent='Chọn PNG, JPEG hoặc WebP.';
    button('pen').click();
    controls();
  };
  controls();
})();
