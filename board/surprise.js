/*
 * 驚喜播放器：預告等 OK → 逐頁播放（文字動畫＋真人錄音＋照片呈現＋點綴＋音樂）→ 結束
 * 每頁的效果放在 page.fx：{ text, photo, deco, sound, soundUrl }
 */
(function () {
  const { api, personColor, esc, tvApp, qs } = window.Board;
  const Sound = window.SurpriseSound;
  const preview = !!window.PREVIEW_MODE; // 手機預覽：不回報狀態
  const id = qs.get('id');
  const tv = document.getElementById('tv');
  const scene = document.getElementById('scene');
  const voice = document.getElementById('voice');
  const bg = document.getElementById('bg');
  const THEMES = {
    birthday: ['#ffb36b', '#ff7aa8'],
    praise: ['#7cc4ff', '#ffd86b'],
    anniversary: ['#ff8fb1', '#ffd1e0'],
    cheer: ['#ffd86b', '#ff8a5c'],
    thanks: ['#9ef0c5', '#ffd1e0'],
    miss: ['#b9a6ff', '#7cc4ff'],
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
  const later = (fn, ms) => pageTimers.push(setTimeout(fn, ms));

  // 家人錄音播放時，背景音樂自動調小
  voice.addEventListener('play', () => Sound.duck(true));
  voice.addEventListener('pause', () => Sound.duck(false));
  voice.addEventListener('ended', () => Sound.duck(false));

  async function load() {
    data = preview ? await (await fetch('./data')).json() : await api(`/api/surprise/${id}`);
    const [a, b] = THEMES[data.template] || THEMES.custom;
    tv.style.setProperty('--sx', a);
    tv.style.setProperty('--sx2', b);
    const firstPhoto = data.pages.find((p) => p.photos?.length || p.items?.length);
    if (firstPhoto) setBg(firstPhoto.photos?.[0] || firstPhoto.items[0].url);
    showPreview();
  }

  const setBg = (url) => (bg.style.backgroundImage = `url("${url}")`);

  // ---------- 預告：等人按 OK ----------
  function showPreview() {
    const p = data.pages.find((x) => x.kind === 'preview');
    const title = (p?.text || `有一份給${data.protagonist || '你'}的驚喜`).replace(/[，,]?\s*按\s*OK\s*開始[。！]?$/i, '');
    scene.innerHTML = `<div><div class="ring"><b>OK</b></div>${textFx(title, p?.fx?.text || 'fade', 'h1')}<div class="sub">${preview ? '點畫面開始播放' : '按遙控器 OK 開始播放'}</div>${speaker(p)}</div>`;
    if (p?.voice) playVoice(p.voice.url);
    if (p?.fx?.deco && p.fx.deco !== 'none') startFx(p.fx.deco);
  }

  function begin() {
    if (idx !== -1) return;
    Sound.unlock();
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
    tv.classList.remove('dim');
  }

  function go(i) {
    clearPage();
    idx = i;
    const total = data.pages.filter((p) => p.kind !== 'preview').length || 1;
    const done = data.pages.slice(0, i).filter((p) => p.kind !== 'preview').length;
    document.getElementById('prog').style.width = `${(Math.min(done + 1, total) / total) * 100}%`;
    if (i >= data.pages.length) return finish();
    const p = data.pages[i];
    const fx = p.fx || {};
    Sound.set(p.kind === 'video' || p.kind === 'audio' ? 'none' : fx.sound, fx.soundUrl);
    const render = {
      title: pTitle,
      montage: pPhotos,
      timeline: pTimeline,
      words: pWords,
      child: pChild,
      audio: pAudio,
      video: pVideo,
      ending: pEnding,
      clue: pClue,
      reveal: pReveal,
      suspense: pSuspense,
      award: pAward,
    }[p.kind];
    (render || pWords)(p);
    // 有指定點綴的頁一進來就開始（結尾、揭曉、獎項各自決定時機）
    if (!['ending', 'reveal', 'award'].includes(p.kind) && fx.deco && fx.deco !== 'none') startFx(fx.deco);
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

  // ---------- 文字動畫 ----------

  /**
   * 把文字包成指定動畫：
   * fade 淡入、lines 逐句亮起、type 打字機、bounce 逐字彈跳、zoom 放大登場、hand 手寫描繪、neon 霓虹閃爍
   * ms：動畫大約要在多久內跑完（配合錄音長度）
   */
  function textFx(text, style, tag = 'div', cls = '', ms = 3000) {
    const t = text || '';
    const chars = [...t];
    const per = (base) => Math.max(35, Math.min(base, ms / Math.max(1, chars.length)));
    let inner;
    if (style === 'lines') {
      inner = esc(t)
        .split(/\n|(?<=[。！？!?，,])/)
        .filter((s) => s.trim())
        .map((l) => `<span class="ln">${l}</span>`)
        .join('<br>');
    } else if (style === 'type' || style === 'bounce' || style === 'hand') {
      const step = per(style === 'bounce' ? 70 : style === 'hand' ? 140 : 110);
      inner = chars.map((c, j) => (c === '\n' ? '<br>' : `<span class="ch" style="animation-delay:${Math.round(j * step)}ms">${esc(c)}</span>`)).join('');
      if (style === 'type') inner += `<span class="caret" style="animation-delay:${Math.round(chars.length * step)}ms"></span>`;
    } else {
      inner = esc(t).replace(/\n/g, '<br>');
    }
    return `<${tag} class="tx tx-${style || 'fade'} ${cls}">${inner}</${tag}>`;
  }

  /** 逐句亮起：總長配合錄音 */
  function lightUp(ms) {
    const ls = [...scene.querySelectorAll('.ln')];
    const step = ms / Math.max(1, ls.length);
    ls.forEach((l, j) => later(() => l.classList.add('lit'), j * step));
  }

  function textPage(p, html, ms) {
    scene.innerHTML = html;
    if ((p.fx?.text || 'lines') === 'lines') lightUp(ms - data.rules.pageTailMs);
  }

  function pTitle(p) {
    const d = new Intl.DateTimeFormat('zh-TW', { month: '2-digit', day: '2-digit', timeZone: 'Asia/Taipei' }).format(new Date()).replace('/', ' . ');
    const ms = holdFor(p);
    textPage(p, `<div><div class="k">${d}</div>${textFx(p.text, p.fx?.text || 'zoom', 'h1', 'big', ms * 0.6)}${speaker(p)}</div>`, ms);
    if (p.voice) playVoice(p.voice.url);
    scheduleNext(ms);
  }

  function pWords(p) {
    const ms = holdFor(p);
    textPage(p, `<div class="words">${textFx(p.text, p.fx?.text || 'lines', 'div', 'q', ms * 0.8)}${speaker(p)}</div>`, ms);
    if (p.voice) playVoice(p.voice.url);
    scheduleNext(ms);
  }

  /** 孩子（家人接力）那頁：先顯示文字幾秒，再播錄音 */
  function pChild(p) {
    const lead = data.rules.childTextLeadMs;
    const style = p.fx?.text || 'fade';
    scene.innerHTML = `<div class="words">${textFx(p.text, style, 'div', 'q', lead)}${speaker(p)}</div>`;
    if (style === 'lines') scene.querySelectorAll('.ln').forEach((l) => l.classList.add('lit'));
    if (p.voice) later(() => playVoice(p.voice.url), lead);
    scheduleNext(holdFor(p, p.voice ? lead : 0));
  }

  function pEnding(p) {
    scene.innerHTML = `<div>${textFx(p.text, p.fx?.text || 'zoom', 'div', 'fin', 2500)}${speaker(p)}</div>`;
    if (p.voice) playVoice(p.voice.url);
    startFx(p.fx?.deco && p.fx.deco !== 'none' ? p.fx.deco : 'confetti');
    scheduleNext(Math.max(9000, holdFor(p)));
  }

  /** 尋寶線索：停在這頁，按 OK 才看下一個 */
  function pClue(p) {
    scene.innerHTML = `<div class="clue"><div class="badge">🔍 線索 ${p.n || ''}</div>${textFx(p.text, p.fx?.text || 'type', 'div', 'q', 3500)}${speaker(p)}<div class="hint">${preview ? '點畫面看下一個線索' : '找到了嗎？按 OK 看下一個線索'}</div></div>`;
    if (p.voice) playVoice(p.voice.url);
    scheduleNext(3 * 60e3); // 保險：3 分鐘沒人按就自己往下
  }

  /** 懸念：燈光變暗、鼓聲 */
  function pSuspense(p) {
    tv.classList.add('dim');
    scene.innerHTML = `<div class="spot">${textFx(p.text, p.fx?.text || 'type', 'h1', '', 2500)}</div>`;
    scheduleNext(Math.max(4300, holdFor(p)));
  }

  /** 獎項：揭曉得獎者＋獎狀 */
  function pAward(p) {
    const d = new Intl.DateTimeFormat('zh-TW', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Taipei' }).format(new Date());
    scene.innerHTML = `<div class="cert">
      <div class="medal">🏆</div>
      <div class="lbl">得獎的是</div>
      ${textFx(data.protagonist || '', p.fx?.text || 'zoom', 'div', 'winner', 1500)}
      <div class="award-name">${esc(p.text || '')}</div>
      <div class="sign"><span>${esc(d)}</span><span>頒獎人：${esc(data.owner || '全家人')}</span></div>
    </div>`;
    if (p.voice) playVoice(p.voice.url);
    startFx(p.fx?.deco && p.fx.deco !== 'none' ? p.fx.deco : 'firework');
    scheduleNext(Math.max(9000, holdFor(p)));
  }

  /** 揭曉：先懸念，再跳出答案文字，接著照片、影片 */
  function pReveal(p) {
    scene.innerHTML = `<div class="spot"><div class="qmark">？</div></div>`;
    const drum = p.fx?.sound === 'drumroll' ? 3300 : 800;
    later(() => {
      scene.innerHTML = `<div>${textFx(p.text, p.fx?.text || 'zoom', 'h1', 'big', 1500)}${speaker(p)}</div>`;
      if (p.fx?.deco && p.fx.deco !== 'none') startFx(p.fx.deco);
      if (p.voice) playVoice(p.voice.url);
    }, drum);
    const afterText = drum + Math.max(3000, p.voice?.durationMs || 0);
    if (p.photos?.length) {
      later(() => {
        const ms = showPhotos(p.photos.map((url) => ({ url })), p.fx?.photo || 'flip');
        if (p.video) later(() => playVideoInside(p.video), ms);
        else scheduleNext(ms + 1000);
      }, afterText);
      scheduleNext(10 * 60e3);
    } else if (p.video) {
      later(() => playVideoInside(p.video), afterText);
      scheduleNext(10 * 60e3);
    } else {
      scheduleNext(afterText + 2500);
    }
  }

  function playVideoInside(url) {
    stopFx();
    Sound.set('none');
    scene.innerHTML = `<video src="${esc(url)}" autoplay playsinline></video>`;
    const v = scene.querySelector('video');
    v.onended = () => scheduleNext(800);
    v.onerror = () => scheduleNext(500);
  }

  // ---------- 照片呈現 ----------

  function pPhotos(p) {
    const ms = showPhotos(p.photos.slice(0, 16).map((url) => ({ url })), p.fx?.photo || 'polaroid');
    scheduleNext(ms + 1200);
  }

  /** 回憶時光機：先倒帶到最早那年，再一年一年往前播 */
  function pTimeline(p) {
    const items = p.items.slice(0, 20);
    const style = p.fx?.photo || 'rewind';
    let intro = 0;
    if (style === 'rewind') {
      const years = items.map((x) => Number(x.label)).filter(Boolean);
      const from = new Date().getFullYear();
      const to = years.length ? Math.min(...years) : from;
      intro = rewindIntro(from, to);
    }
    later(() => scheduleNext(showPhotos(items, style) + 1200), intro);
    scheduleNext(10 * 60e3);
  }

  /** ◀◀ 年份倒數，回傳花費毫秒 */
  function rewindIntro(from, to) {
    tv.classList.add('vhs');
    scene.innerHTML = `<div class="rw"><div class="rw-icon">◀◀</div><div class="rw-year">${from}</div></div>`;
    const el = scene.querySelector('.rw-year');
    const n = Math.max(1, from - to);
    const step = Math.min(260, 2200 / n);
    for (let k = 1; k <= n; k++) later(() => (el.textContent = String(from - k)), k * step);
    const ms = n * step + 700;
    later(() => tv.classList.remove('vhs'), ms);
    return ms;
  }

  /**
   * 依呈現方式播一組照片，回傳總長（毫秒）。items: [{ url, label? }]
   * kenburns 慢速推移、polaroid 拍立得散落、flip 翻頁、grid 格狀拼貼、rewind 時光倒帶
   */
  function showPhotos(items, style) {
    scene.innerHTML = `<div class="ph ph-${style}"></div>`;
    const box = scene.firstChild;
    if (style === 'grid') return gridPhotos(box, items);
    if (style === 'polaroid') return polaroidPhotos(box, items);
    const per = { kenburns: 4200, flip: 3300, rewind: 3400 }[style] || 3500;
    items.forEach((it, j) => {
      later(() => {
        setBg(it.url);
        const old = box.querySelector('.cur');
        if (old) {
          old.classList.remove('cur');
          old.classList.add('out');
          later(() => old.remove(), 1500);
        }
        const d = document.createElement('div');
        d.className = 'shot';
        if (style === 'kenburns') {
          const dx = (j % 2 ? -1 : 1) * 40, dy = (j % 3 ? -1 : 1) * 25;
          d.style.setProperty('--dx', `${dx}px`);
          d.style.setProperty('--dy', `${dy}px`);
        }
        d.innerHTML = `<img src="${esc(it.url)}" alt="">${it.label ? `<div class="yr">${esc(it.label)}</div>` : ''}`;
        box.appendChild(d);
        requestAnimationFrame(() => requestAnimationFrame(() => d.classList.add('cur')));
      }, j * per);
    });
    return items.length * per;
  }

  function polaroidPhotos(box, items) {
    const spots = [[150, 160, -7], [560, 370, 5], [980, 150, -3], [1390, 380, 8]];
    const per = 2600;
    items.forEach((it, j) => {
      later(() => {
        const s = spots[j % 4];
        if (j % 4 === 0) box.querySelectorAll('.pol').forEach((x) => x.remove());
        const d = document.createElement('div');
        d.className = 'pol';
        d.style.left = s[0] + 'px';
        d.style.top = s[1] + 'px';
        d.style.transform = `rotate(${s[2] * 3}deg) translate(${j % 2 ? 300 : -300}px,160px)`;
        d.innerHTML = `<img src="${esc(it.url)}" alt="">${it.label ? `<div class="cap">${esc(it.label)}</div>` : ''}`;
        box.appendChild(d);
        setBg(it.url);
        requestAnimationFrame(() => requestAnimationFrame(() => {
          d.classList.add('on');
          d.style.transform = `rotate(${s[2]}deg)`;
        }));
      }, j * per);
    });
    return items.length * per;
  }

  /** 格狀拼貼：一格一格拼起來，滿 12 格停一下再換下一組 */
  function gridPhotos(box, items) {
    const per = 450, hold = 3000, size = 12;
    let t = 0;
    for (let g = 0; g < items.length; g += size) {
      const group = items.slice(g, g + size);
      const start = t;
      later(() => {
        box.innerHTML = '';
        const cols = group.length <= 4 ? 2 : group.length <= 9 ? 3 : 4;
        box.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
        group.forEach((it, j) => {
          const d = document.createElement('div');
          d.className = 'tile';
          d.style.animationDelay = `${j * per}ms`;
          d.innerHTML = `<img src="${esc(it.url)}" alt="">`;
          box.appendChild(d);
        });
        setBg(group[0].url);
      }, start);
      t += group.length * per + hold;
    }
    return t;
  }

  // ---------- 錄音、影片 ----------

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

  function finish() {
    clearPage();
    Sound.stop();
    post('finish');
    scene.innerHTML = `<div><h1>播完了</h1><div class="sub">${preview ? '這是預覽，正式播放時會出現在電視上' : '回到原本的畫面…'}</div></div>`;
    if (!preview) setTimeout(close, 3000);
  }

  function close() {
    Sound.stop();
    if (tvApp && window.Android.close) window.Android.close();
    else location.href = window.Board.withToken('index.html');
  }

  // ---------- 畫面點綴 ----------
  const fxCanvas = document.getElementById('fx');
  const ctx = fxCanvas.getContext('2d');
  let parts = [];
  let raf = 0;

  function heartPath(c, s) {
    c.beginPath();
    c.moveTo(0, s * 0.3);
    c.bezierCurveTo(-s, -s * 0.4, -s * 0.5, -s * 1.1, 0, -s * 0.5);
    c.bezierCurveTo(s * 0.5, -s * 1.1, s, -s * 0.4, 0, s * 0.3);
    c.fill();
  }
  function starPath(c, s) {
    c.beginPath();
    for (let k = 0; k < 10; k++) {
      const r = k % 2 ? s * 0.45 : s;
      const a = (Math.PI / 5) * k - Math.PI / 2;
      c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    c.closePath();
    c.fill();
  }

  /** confetti 彩帶、firework 煙火、balloon 氣球、heart 愛心、star 星星、snow 雪花 */
  function startFx(kind) {
    stopFx();
    if (!kind || kind === 'none') return;
    const style = getComputedStyle(tv);
    const cols = [style.getPropertyValue('--sx').trim(), style.getPropertyValue('--sx2').trim(), '#ffffff', '#ffe27a', '#9ef0c5'];
    const pick = () => cols[(Math.random() * cols.length) | 0];
    let n = 0;
    const spawn = {
      confetti: () => n % 5 === 0 && [...Array(8)].forEach(() => parts.push({ k: 'c', x: Math.random() * 1920, y: -20, vx: (Math.random() - 0.5) * 3, vy: 3 + Math.random() * 4, l: 400, c: pick(), s: 10 + Math.random() * 10, r: Math.random() * 6 })),
      firework: () => {
        if (n % 32 !== 1) return;
        const x = 300 + Math.random() * 1320, y = 180 + Math.random() * 380;
        for (let i = 0; i < 70; i++) {
          const a = Math.random() * Math.PI * 2, sp = 3 + Math.random() * 8;
          parts.push({ k: 'f', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, l: 80 + Math.random() * 30, c: cols[i % cols.length], s: 3 + Math.random() * 3 });
        }
      },
      balloon: () => n % 28 === 0 && parts.push({ k: 'b', x: 100 + Math.random() * 1720, y: 1150, vx: 0, vy: -(1.6 + Math.random() * 1.4), l: 900, c: pick(), s: 42 + Math.random() * 26, w: Math.random() * 6 }),
      heart: () => n % 14 === 0 && parts.push({ k: 'h', x: Math.random() * 1920, y: 1120, vx: 0, vy: -(1.2 + Math.random() * 1.8), l: 900, c: pick(), s: 18 + Math.random() * 26, w: Math.random() * 6 }),
      star: () => n % 6 === 0 && parts.push({ k: 's', x: Math.random() * 1920, y: Math.random() * 1080, vx: 0, vy: 0, l: 120, m: 120, c: pick(), s: 8 + Math.random() * 16 }),
      snow: () => n % 3 === 0 && parts.push({ k: 'n', x: Math.random() * 1920, y: -10, vx: 0, vy: 1 + Math.random() * 2, l: 1200, c: '#ffffff', s: 2 + Math.random() * 5, w: Math.random() * 6 }),
    }[kind] || (() => {});
    const step = () => {
      n++;
      ctx.clearRect(0, 0, 1920, 1080);
      spawn();
      parts = parts.filter((p) => p.l > 0 && p.y < 1160 && p.y > -200);
      for (const p of parts) {
        p.l--;
        ctx.globalAlpha = 1;
        ctx.fillStyle = p.c;
        if (p.k === 'f') {
          p.x += p.vx; p.y += p.vy; p.vy += 0.08; p.vx *= 0.985;
          ctx.globalAlpha = Math.max(0, p.l / 110);
          ctx.fillRect(p.x, p.y, p.s, p.s);
        } else if (p.k === 'c') {
          p.x += p.vx; p.y += p.vy; p.r += 0.1;
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
          ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
          ctx.restore();
        } else if (p.k === 'b') {
          p.w += 0.02; p.y += p.vy; p.x += Math.sin(p.w) * 0.8;
          ctx.globalAlpha = 0.9;
          ctx.beginPath(); ctx.ellipse(p.x, p.y, p.s * 0.8, p.s, 0, 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = 0.5; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(p.x, p.y + p.s); ctx.quadraticCurveTo(p.x + 10, p.y + p.s * 1.8, p.x, p.y + p.s * 2.6); ctx.stroke();
        } else if (p.k === 'h') {
          p.w += 0.03; p.y += p.vy; p.x += Math.sin(p.w) * 1.2;
          ctx.globalAlpha = Math.min(1, p.l / 200) * 0.85;
          ctx.save(); ctx.translate(p.x, p.y); heartPath(ctx, p.s); ctx.restore();
        } else if (p.k === 's') {
          ctx.globalAlpha = Math.sin((p.l / p.m) * Math.PI);
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.l / 40); starPath(ctx, p.s); ctx.restore();
        } else if (p.k === 'n') {
          p.w += 0.02; p.y += p.vy; p.x += Math.sin(p.w) * 0.6;
          ctx.globalAlpha = 0.85;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.s, 0, Math.PI * 2); ctx.fill();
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
    // 線索頁：OK 是「看下一個」
    if (!paused && data.pages[idx]?.kind === 'clue') return go(nextIndex(idx));
    paused = !paused;
    tv.classList.toggle('paused', paused);
    if (paused) {
      voice.pause();
      Sound.pause();
      clearTimeout(pageTimer);
      toast('已暫停，按 OK 繼續', 60e3);
    } else {
      document.getElementById('toast').hidden = true;
      Sound.resume();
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
  setTimeout(() => (document.getElementById('keys').style.opacity = '0'), 5000);

  load().catch((err) => {
    scene.innerHTML = `<div><h1>載入失敗</h1><div class="sub">${esc(err.message)}</div></div>`;
  });
})();
