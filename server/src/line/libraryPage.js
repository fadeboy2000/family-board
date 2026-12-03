const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const PURPOSE = { preview: '預告', title: '標題', ending: '結尾' };

/** 手機上的聲音庫頁：試聽、改台詞與標註、刪除 */
export function libraryPage(clips, members, sig) {
  const base = `./${encodeURIComponent(sig)}`;
  const groups = Object.keys(PURPOSE).map((k) => ({ k, items: clips.filter((c) => c.purpose === k) }));
  const opts = (cur) =>
    [...new Set([...members, cur])].map((m) => `<option ${m === cur ? 'selected' : ''}>${esc(m)}</option>`).join('');
  const card = (c) => `
    <form class="clip" method="post" action="${base}/clip/${c.id}">
      <audio controls preload="none" src="${base}/audio/${c.id}"></audio>
      <label>台詞<input name="script" value="${esc(c.script)}"></label>
      <label>誰的聲音<select name="speaker">${opts(c.speaker)}</select></label>
      <div class="meta">${new Date(c.created_at).toLocaleDateString('zh-TW', { timeZone: 'Asia/Taipei' })}${c.protagonist ? `・給${esc(c.protagonist)}` : ''}</div>
      <div class="row"><button name="action" value="save">儲存</button>
      <button name="action" value="delete" class="del" onclick="return confirm('確定刪除這段錄音？')">刪除</button></div>
    </form>`;
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>聲音庫</title>
<style>
body{font-family:-apple-system,"PingFang TC","Noto Sans TC",sans-serif;margin:0;padding:16px;background:#f6f4ef;color:#222}
h1{font-size:22px;margin:4px 0 16px}h2{font-size:17px;margin:20px 0 8px;color:#555}
.clip{background:#fff;border-radius:12px;padding:12px;margin-bottom:12px;box-shadow:0 1px 2px #0001}
audio{width:100%}label{display:block;font-size:14px;margin-top:8px;color:#555}
input,select{display:block;width:100%;box-sizing:border-box;font-size:16px;padding:8px;margin-top:4px;border:1px solid #ccc;border-radius:8px}
.meta{font-size:13px;color:#888;margin-top:6px}.row{display:flex;gap:8px;margin-top:10px}
button{flex:1;font-size:16px;padding:10px;border:0;border-radius:8px;background:#2f6fde;color:#fff}.del{background:#e5e1da;color:#a33}
.empty{color:#999;font-size:14px}
</style></head><body><h1>聲音庫</h1>
${groups
  .map((g) => `<h2>${PURPOSE[g.k]}</h2>${g.items.length ? g.items.map(card).join('') : '<div class="empty">還沒有錄音</div>'}`)
  .join('')}
</body></html>`;
}
