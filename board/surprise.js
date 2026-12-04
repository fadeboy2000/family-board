/* 驚喜播放器：預告等 OK → 逐頁播放（文字＋真人錄音）→ 結尾特效 */
(function () {
  const { api, personColor, esc, tvApp, qs } = window.Board;
  const preview = !!window.PREVIEW_MODE; // 手機預覽：不回報狀態
  const id = qs.get('id');
  const tv = document.getElementById('tv');
  const scene = document.getElementById('scene');
  const voice = document.getElementById('voice');
  const THEMES = {
    birthday: ['#ffb36b', '#ff7aa8'],
    praise: ['#7cc4ff', '#ffd86b'],
    anniversary: ['#ff8fb1', '#ffd1e0'],
    custom: ['#9ef0c5', '#7cc4ff'],
  };

  // 依外框（等於實際螢幕）大小縮放 1920×1080 的畫面
  const frame = document.getElementById('frame');
  function fit() {
    const w = frame.clientWidth, h = frame.clientHeight;
    const k = Math.min(w / 1920, h / 1080);
    tv.style.transform = `translate(${(w - 1920 * k) / 2}px, ${(h - 1080 * k) / 2}px) scale(${k})`;
  }
  addEventListener('resize', fit);
  fit();

  let data = null;
  let idx = -1; // -1 = 預告
  let paused = false;
  let pageTimer = null;
  let pageTimers = [];
  let backArmed = 0;

  const post = (action) => (preview ? Promise.resolve() : api(`/api/surprise/${id}/${action}`, { method: 'POST' }).catch(() => {}));

  async function load() {
    data = preview ? await (await fetch('./data')).json() : await api(`/api/surprise/${id}`);
    const [a, b] = THEMES[data.template] || THEMES.custom;
    tv.style.setProperty('--sx', a);
    tv.style.setProperty('--sx2', b);
    const firstPhoto = data.pages.find((p) => p.kind === 'montage');
    if (firstPhoto) document.getElementById('bg').style.backgroundImage = `url("${firstPhoto.photos[0]}")`;
    showPreview();
  }

  // ---------- 預告：等人按 OK ----------
  function showPreview() {
    const p = data.pages.find((x) => x.kind === 'preview');
    const title = (p?.text || `有一份給${data.protagonist || '你'}的驚喜`).replace(/[，,]?\s*按\s*OK\s*開始[。！]?$/i, '');
    scene.innerHTML = `<div><div class="ring"><b>OK</b></div><h1>${esc(title)}</h1><div class="sub">${preview ? '點畫面開始播放' : '按遙控器 OK 開始播放'}</div>${speaker(p)}</div>`;
    if (p?.voice) playVoice(p.voice.url);
  }

  function begin() {
    if (idx !== -1) return;
    post('start');
    go(nextIndex(-1));
  }

  // 預告頁已經播過，不再出現在正片中
  function nextIndex(from) {
    for (let i = from + 1; i < data.pages.length; i++) if (data.pages[i].kind !== 'preview') return i;
    return data.pages.length;
  }
  function prevIndex(from) {
    for (let i = from - 1; i >= 0; i--) if (data.pages[i].kind !== 'preview') return i;
    return from;
  }

  // ---------- 逐頁 ----------
  function clearPage() {
    clearTimeout(pageTimer);
    pageTimers.forEach(clearTimeout);
    pageTimers = [];
    voice.pause();
    voice.onended = null;
    stopFx();
  }

  function go(i) {
    clearPage();
    idx = i;
    const total = data.pages.filter((p) => p.kind !== 'preview').length || 1;
    const done = data.pages.slice(0, i).filter((p) => p.kind !== 'preview').length;
    document.getElementById('prog').style.width = `${(Math.min(done + 1, total) / total) * 100}%`;
    if (i >= data.pages.length) return finish();
    const p = data.pages[i];
    const render = { title: pTitle, montage: pMontage, words: pWords, child: pChild, audio: pAudio, video: pVideo, ending: pEnding }[p.kind];
    (render || pWords)(p);
  }

  /** 每頁停留：錄音長度＋1.5 秒；沒錄音依字數估 */
  function holdFor(p, extra = 0) {
    const tail = data.rules.pageTailMs;
    if (p.voice?.durationMs) return p.voice.durationMs + tail + extra;
    return Math.max(4500, (p.text || '').length * 220) + extra;
  }

  function scheduleNext(ms) {
    clearTimeout(pageTimer);
    pageTimer = setTimeout(() => !paused && go(nextIndex(idx)), ms);
  }

  function speaker(p) {
    if (!p || !p.speaker) return '';
    const live = p.voice ? '' : ' off';
    return `<div class="spk"><span class="av" style="background:${personColor(p.speaker)}">${esc(p.speaker.slice(0, 1))}</span><span class="eq${live}"><i></i><i></i><i></i></span><span>${esc(p.speaker)}${p.voice ? '的聲音' : ''}</span></div>`;
  }

  function playVoice(url, onEnd) {
    voice.src = url;
    voice.onended = onEnd || null;
    voice.play().catch(() => {});
  }

  function lines(text) {
    return esc(text || '')
      .split(/\n|(?<=[。！？!?，,])/)
      .filter((s) => s.trim())
      .map((l) => `<span class="ln">${l}</span>`)
      .join('<br>');
  }

  /** 逐句亮起，總長配合錄音 */
  function lightUp(ms) {
    const ls = [...scene.querySelectorAll('.ln')];
    const step = ms / Math.max(1, ls.length);
    ls.forEach((l, j) => pageTimers.push(setTimeout(() => l.classList.add('lit'), j * step)));
  }

  function pTitle(p) {
    const d = new Intl.DateTimeFormat('zh-TW', { month: '2-digit', day: '2-digit', timeZone: 'Asia/Taipei' }).format(new Date()).replace('/', ' . ');
    scene.innerHTML = `<div><div class="k">${d}</div><h1 class="big">${esc(p.text)}</h1>${speaker(p)}</div>`;
    if (p.voice) playVoice(p.voice.url);
    scheduleNext(holdFor(p));
  }

  function pMontage(p) {
    const photos = p.photos.slice(0, 12);
    const spots = [[150, 160, -7], [560, 370, 5], [980, 150, -3], [1390, 380, 8]];
    scene.innerHTML = '';
    const per = 2600;
    photos.forEach((url, j) => {
      pageTimers.push(setTimeout(() => {
        const s = spots[j % 4];
        if (j % 4 === 0) scene.querySelectorAll('.pol').forEach((x) => x.remove());
        const d = document.createElement('div');
        d.className = 'pol';
        d.style.left = s[0] + 'px';
        d.style.top = s[1] + 'px';
        d.style.transform = `rotate(${s[2] * 3}deg) translate(${j % 2 ? 300 : -300}px,160px)`;
        d.innerHTML = `<img src="${esc(url)}" alt="">`;
        scene.appendChild(d);
        document.getElementById('bg').style.backgroundImage = `url("${url}")`;
        requestAnimationFrame(() => requestAnimationFrame(() => {
          d.classList.add('on');
          d.style.transform = `rotate(${s[2]}deg)`;
        }));
      }, j * per));
    });
    scheduleNext(photos.length * per + 1500);
  }

  function pWords(p) {
    scene.innerHTML = `<div class="words"><div class="q">${lines(p.text)}</div>${speaker(p)}</div>`;
    const ms = holdFor(p);
    lightUp(ms - data.rules.pageTailMs);
    if (p.voice) playVoice(p.voice.url);
    scheduleNext(ms);
  }

  /** 孩子那頁：先顯示文字幾秒，再播錄音 */
  function pChild(p) {
    const lead = data.rules.childTextLeadMs;
    scene.innerHTML = `<div class="words"><div class="q">${lines(p.text)}</div>${speaker(p)}</div>`;
    scene.querySelectorAll('.ln').forEach((l) => l.classList.add('lit'));
    if (p.voice) pageTimers.push(setTimeout(() => playVoice(p.voice.url), lead));
    scheduleNext(holdFor(p, p.voice ? lead : 0));
  }

  function pAudio(p) {
    scene.innerHTML = `<div><h1>${esc(p.speaker || '家人')}的錄音</h1><div class="wave">${'<i></i>'.repeat(24)}</div></div>`;
    scene.querySelectorAll('.wave i').forEach((b, j) => (b.style.animationDelay = `${(j * 0.07) % 1}s`));
    playVoice(p.url, () => scheduleNext(1500));
    scheduleNext(5 * 60e3); // 保險：最長 5 分鐘
  }

  function pVideo(p) {
    scene.innerHTML = `<video src="${esc(p.url)}" autoplay playsinline></video>`;
    const v = scene.querySelector('video');
    v.onended = () => scheduleNext(800);
    v.onerror = () => scheduleNext(500);
    scheduleNext(10 * 60e3);
  }

  function pEnding(p) {
    scene.innerHTML = `<div><div class="fin">${esc(p.text)}</div>${speaker(p)}</div>`;
    if (p.voice) playVoice(p.voice.url);
    startFx(data.template === 'birthday' ? 'fire' : 'confetti');
    scheduleNext(Math.max(9000, holdFor(p)));
  }

  function finish() {
    clearPage();
    post('finish');
    scene.innerHTML = `<div><h1>播完了</h1><div class="sub">${preview ? '這是預覽，正式播放時會出現在電視上' : '回到原本的畫面…'}</div></div>`;
    if (!preview) setTimeout(close, 3000);
  }

  function close() {
    if (tvApp && window.Android.close) window.Android.close();
    else location.href = window.Board.withToken('index.html');
  }

  // ---------- 特效 ----------
  const fx = document.getElementById('fx');
  const ctx = fx.getContext('2d');
  let parts = [];
  let raf = 0;
  function startFx(kind) {
    const style = getComputedStyle(tv);
    const cols = [style.getPropertyValue('--sx'), style.getPropertyValue('--sx2'), '#ffffff', '#ffe27a', '#9ef0c5'];
    let n = 0;
    const burst = () => {
      const x = 300 + Math.random() * 1320, y = 180 + Math.random() * 380;
      for (let i = 0; i < 70; i++) {
        const a = Math.random() * Math.PI * 2, sp = 3 + Math.random() * 8;
        parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, l: 80 + Math.random() * 30, c: cols[i % cols.length], s: 3 + Math.random() * 3, k: 'f' });
      }
    };
    const conf = () => {
      for (let i = 0; i < 8; i++) parts.push({ x: Math.random() * 1920, y: -20, vx: (Math.random() - 0.5) * 3, vy: 3 + Math.random() * 4, l: 400, c: cols[i % cols.length], s: 10 + Math.random() * 10, r: Math.random() * 6, k: 'c' });
    };
    const step = () => {
      n++;
      ctx.clearRect(0, 0, 1920, 1080);
      if (kind === 'fire' && n % 32 === 1) burst();
      if (n % 5 === 0) conf();
      parts = parts.filter((p) => p.l > 0 && p.y < 1120);
      for (const p of parts) {
        p.x += p.vx; p.y += p.vy; p.l--;
        if (p.k === 'f') {
          p.vy += 0.08; p.vx *= 0.985;
          ctx.globalAlpha = Math.max(0, p.l / 110);
          ctx.fillStyle = p.c;
          ctx.fillRect(p.x, p.y, p.s, p.s);
        } else {
          p.r += 0.1;
          ctx.globalAlpha = 1;
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
          ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
          ctx.restore();
        }
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(step);
    };
    step();
  }
  function stopFx() {
    cancelAnimationFrame(raf);
    parts = [];
    ctx.clearRect(0, 0, 1920, 1080);
  }

  // ---------- 操作 ----------
  function toast(t, ms = 2500) {
    const el = document.getElementById('toast');
    el.textContent = t;
    el.hidden = false;
    clearTimeout(el._t);
    el._t = setTimeout(() => (el.hidden = true), ms);
  }

  function togglePause() {
    if (idx === -1) return begin();
    paused = !paused;
    tv.classList.toggle('paused', paused);
    if (paused) {
      voice.pause();
      clearTimeout(pageTimer);
      toast('已暫停，按 OK 繼續', 60e3);
    } else {
      document.getElementById('toast').hidden = true;
      if (voice.src && !voice.ended && voice.currentTime > 0) voice.play().catch(() => {});
      scheduleNext(3000);
    }
  }

  /** 返回：第一次提示，3 秒內再按一次才跳過（避免孩子誤按） */
  function back() {
    if (Date.now() - backArmed < 3000) {
      clearPage();
      post('skip');
      close();
      return true;
    }
    backArmed = Date.now();
    toast('再按一次返回就跳過驚喜', 3000);
    return true;
  }
  window.onTvBack = back;

  document.addEventListener('keydown', (e) => {
    const k = e.key;
    if (k === 'Enter' || k === ' ') togglePause();
    else if (k === 'ArrowRight' && idx >= 0) go(nextIndex(idx));
    else if (k === 'ArrowLeft' && idx > 0) go(prevIndex(idx));
    else if (k === 'Escape' || k === 'Backspace') back();
    else return;
    e.preventDefault();
  });
  tv.addEventListener('click', () => (idx === -1 ? begin() : togglePause()));
  setTimeout(() => document.getElementById('keys').style.opacity = '0', 5000);

  load().catch((err) => {
    scene.innerHTML = `<div><h1>載入失敗</h1><div class="sub">${esc(err.message)}</div></div>`;
  });
})();
