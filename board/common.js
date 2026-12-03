/* 看板與驚喜播放共用：API、時鐘、TV App 橋接 */
(function () {
  const qs = new URLSearchParams(location.search);
  const token = qs.get('token') || localStorage.getItem('boardToken') || '';
  if (qs.get('token')) {
    try { localStorage.setItem('boardToken', token); } catch (e) {}
  }

  const withToken = (url) => url + (url.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(token);

  async function api(path, opts) {
    const res = await fetch(withToken(path), Object.assign({ headers: { 'Content-Type': 'application/json' } }, opts));
    if (!res.ok) throw new Error(path + ' ' + res.status);
    return res.json();
  }

  function tick() {
    const now = new Date();
    const t = new Intl.DateTimeFormat('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Taipei' }).format(now);
    document.querySelectorAll('[data-clock]').forEach((e) => (e.textContent = t));
    const d = document.getElementById('date');
    if (d) d.textContent = new Intl.DateTimeFormat('zh-TW', { month: 'long', day: 'numeric', weekday: 'long', timeZone: 'Asia/Taipei' }).format(now);
  }

  // 依名字給固定顏色與頭像字
  const palette = ['#6fa8ff', '#f08a6c', '#7fcf9a', '#ffc76b', '#c39bff', '#5fd0d0'];
  function personColor(name) {
    let h = 0;
    for (const ch of name || '') h = (h * 31 + ch.codePointAt(0)) >>> 0;
    return palette[h % palette.length];
  }

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  // TV App（Android WebView）注入 window.Android；返回鍵由 App 呼叫 window.onTvBack()
  const tvApp = typeof window.Android !== 'undefined';

  window.Board = { token, api, withToken, tick, personColor, esc, tvApp, qs };
})();
