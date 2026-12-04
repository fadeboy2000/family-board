/* 家庭看板：照片輪播、留言、天氣、遙控器操作 */
(function () {
  const { api, tick, personColor, esc, tvApp } = window.Board;
  // 在 App 的常駐看板裡，倒數由 App 原生處理（可蓋在其他 App 上）；
  // 瀏覽器或螢幕保護（Dream）裡，由網頁自己倒數並播放
  const handleSurpriseHere = !tvApp || (window.Android.isDream && window.Android.isDream());
  const tv = document.getElementById('tv');
  const stage = document.getElementById('stage');
  const PHOTO_MS = 10000;

  // 1920×1080 舞台縮放到實際螢幕
  // 依外框（等於實際螢幕）大小縮放 1920×1080 的畫面
  const frame = document.getElementById('frame');
  function fit() {
    const w = frame.clientWidth, h = frame.clientHeight;
    const k = Math.min(w / 1920, h / 1080);
    tv.style.transform = `translate(${(w - 1920 * k) / 2}px, ${(h - 1080 * k) / 2}px) scale(${k})`;
  }
  addEventListener('resize', fit);
  fit();
  tick();
  setInterval(tick, 15000);

  // 進入時提示 3 秒
  const keyhint = document.getElementById('keyhint');
  setTimeout(() => keyhint.classList.add('off'), 3000);

  // ---------- 照片 ----------
  const history = []; // 已播過的照片（左鍵回上一張）
  let pos = -1;
  let paused = false;
  let timer = null;
  let current = null;

  async function fetchNext() {
    try {
      const { photo } = await api('/api/photos/next?mode=' + (tv.classList.contains('album') ? 'album' : 'dashboard'));
      return photo;
    } catch (e) {
      return null;
    }
  }

  function preload(url) {
    return new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
  }

  async function show(photo) {
    if (!photo) return;
    const img = await preload(photo.url);
    if (!img) return;
    current = photo;
    stage.appendChild(img);
    requestAnimationFrame(() => img.classList.add('on'));
    const old = [...stage.querySelectorAll('img.on')].filter((x) => x !== img);
    setTimeout(() => old.forEach((x) => x.remove()), 1800);
    caption(photo);
  }

  function caption(p) {
    const cap = document.getElementById('cap');
    const tag = p.theme === '那年今日' && p.yearsAgo ? `那年今日・${p.yearsAgo} 年前` : p.theme || '照片回憶';
    document.getElementById('capTag').textContent = tag;
    const sub = [];
    if (p.takenAt) sub.push(new Intl.DateTimeFormat('zh-TW', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Taipei' }).format(new Date(p.takenAt)));
    if (p.place) sub.push(p.place);
    document.getElementById('capSub').textContent = sub.join('・');
    cap.hidden = false;
    if (paused) showInfo();
  }

  async function next() {
    if (pos < history.length - 1) {
      pos++;
      return show(history[pos]);
    }
    const p = await fetchNext();
    if (!p) return;
    history.push(p);
    if (history.length > 50) history.shift();
    pos = history.length - 1;
    show(p);
  }

  function prev() {
    if (pos > 0) {
      pos--;
      show(history[pos]);
    }
  }

  function restartTimer() {
    clearInterval(timer);
    if (!paused) timer = setInterval(next, PHOTO_MS);
  }

  function showInfo() {
    const box = document.getElementById('paused');
    if (!paused || !current) return (box.hidden = true);
    const lines = [];
    if (current.takenAt) lines.push(new Intl.DateTimeFormat('zh-TW', { dateStyle: 'full', timeZone: 'Asia/Taipei' }).format(new Date(current.takenAt)));
    if (current.place) lines.push('📍 ' + current.place);
    if (current.people && current.people.length) lines.push('👨‍👩‍👦 ' + current.people.join('、'));
    lines.push('<span style="color:#aeb5c2;font-size:24px">已暫停，按 OK 繼續</span>');
    document.getElementById('pinfo').innerHTML = lines.map((l) => `<div>${l.startsWith('<') ? l : esc(l)}</div>`).join('');
    box.hidden = false;
  }

  // ---------- 留言與天氣 ----------
  function msgEl(m) {
    const el = document.createElement('div');
    el.className = 'm';
    const t = new Intl.DateTimeFormat('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Taipei' }).format(new Date(m.createdAt));
    let body = '';
    if (m.kind === 'text') body = esc(m.text);
    else if (m.kind === 'image') body = `<img class="photo" src="${esc(m.media)}" alt="">`;
    else if (m.kind === 'sticker') body = `<img class="sticker" src="${esc(m.media)}" alt="">`;
    el.innerHTML = `<div class="av" style="background:${personColor(m.sender)}">${esc((m.sender || '?').slice(0, 1))}</div><div class="bub"><small>${esc(m.sender)}・${t}</small>${body}</div>`;
    return el;
  }

  async function refresh() {
    let s;
    try {
      s = await api('/api/state');
    } catch (e) {
      return;
    }
    const pins = document.getElementById('pins');
    pins.innerHTML = s.pinned.map((p) => `<div class="pin"><b>置頂</b><span>${esc(p.text || '')}</span></div>`).join('');
    const box = document.getElementById('msgs');
    box.innerHTML = '';
    s.messages.forEach((m) => box.appendChild(msgEl(m)));
    document.getElementById('empty').hidden = s.messages.length + s.pinned.length > 0;
    // 只顯示放得下的留言
    requestAnimationFrame(() => {
      const limit = box.parentElement.getBoundingClientRect().bottom;
      [...box.children].forEach((c) => (c.style.visibility = c.getBoundingClientRect().bottom > limit + 1 ? 'hidden' : ''));
    });
    const toast = document.getElementById('toast');
    toast.innerHTML = '';
    if (s.messages[0] && Date.now() - s.messages[0].createdAt < 3600e3) toast.appendChild(msgEl(s.messages[0]));

    const w = s.weather;
    document.getElementById('wx').hidden = !w;
    if (w) {
      document.getElementById('wxT').textContent = `${w.minT}–${w.maxT}°`;
      document.getElementById('wxD').innerHTML = `${esc(w.summary)}<br>降雨 ${w.pop}%`;
    }
    const hint = document.getElementById('wxHint');
    hint.hidden = !(w && w.hint);
    if (w && w.hint) hint.textContent = w.hint;

    if (s.surprise && handleSurpriseHere) startCountdown(s.surprise);
  }

  // ---------- 即時更新 ----------
  function connect() {
    const es = new EventSource(window.Board.withToken('/api/events'));
    es.addEventListener('messages', refresh);
    es.addEventListener('surprise', (e) => {
      if (handleSurpriseHere) startCountdown(JSON.parse(e.data));
    });
    es.addEventListener('surprise_clear', () => stopCountdown());
    es.onerror = () => {
      es.close();
      setTimeout(connect, 5000);
    };
  }

  // 網頁內倒數（瀏覽器與螢幕保護）
  let cd = null;
  function startCountdown(s) {
    if (cd) return;
    let n = s.countdown || 10;
    const box = document.getElementById('countdown');
    box.hidden = false;
    document.getElementById('cdN').textContent = n;
    cd = { id: s.id, timer: setInterval(() => {
      n--;
      document.getElementById('cdN').textContent = n;
      if (n <= 0) playSurprise();
    }, 1000) };
  }
  function stopCountdown() {
    if (!cd) return;
    clearInterval(cd.timer);
    cd = null;
    document.getElementById('countdown').hidden = true;
  }
  function playSurprise() {
    const id = cd.id;
    stopCountdown();
    location.href = window.Board.withToken(`surprise.html?id=${id}`);
  }

  // ---------- 遙控器 ----------
  document.addEventListener('keydown', (e) => {
    if (cd) {
      if (e.key === 'Enter') playSurprise();
      if (e.key === 'Escape' || e.key === 'Backspace') {
        api(`/api/surprise/${cd.id}/snooze`, { method: 'POST' });
        stopCountdown();
      }
      return e.preventDefault();
    }
    switch (e.key) {
      case 'ArrowRight': next(); restartTimer(); break;
      case 'ArrowLeft': prev(); restartTimer(); break;
      case 'ArrowUp':
      case 'ArrowDown': tv.classList.toggle('album'); break;
      case 'Enter':
        paused = !paused;
        tv.classList.toggle('pause', paused);
        showInfo();
        restartTimer();
        break;
      default: return;
    }
    e.preventDefault();
  });

  // App 的返回鍵：看板上返回＝離開（交給 App 關閉），回傳 false
  window.onTvBack = () => {
    if (cd) {
      api(`/api/surprise/${cd.id}/snooze`, { method: 'POST' });
      stopCountdown();
      return true;
    }
    if (paused) {
      paused = false;
      tv.classList.remove('pause');
      showInfo();
      restartTimer();
      return true;
    }
    return false;
  };

  refresh();
  setInterval(refresh, 5 * 60e3); // 留言 24 小時收起、天氣更新
  connect();
  next();
  restartTimer();
})();
