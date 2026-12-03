/**
 * 儀式模板：每個主題的頁面順序與建議台詞（{p} = 主角）。
 * 之後的節日活動（過年、中秋、紀念日…）都是在這裡多一個模板。
 */
export const PAGE_LABEL = {
  preview: '預告',
  title: '標題',
  montage: '照片',
  words: '你的話',
  child: '孩子的話',
  media: '錄音或影片',
  ending: '結尾',
};

/** 會用到錄音、而且錄音存進聲音庫可重複使用的頁 */
export const REUSABLE_VOICE = new Set(['preview', 'title', 'ending']);

const basePages = (s) => [
  { kind: 'preview', script: s.preview },
  { kind: 'title', script: s.title },
  { kind: 'montage' },
  { kind: 'words' },
  { kind: 'media' },
  { kind: 'ending', script: s.ending },
];

export const DEFAULT_TEMPLATES = [
  {
    key: 'birthday',
    name: '生日',
    pages: basePages({ preview: '有一份給{p}的驚喜，按 OK 開始', title: '今天是{p}的生日', ending: '{p}生日快樂！' }),
  },
  {
    key: 'praise',
    name: '表揚',
    pages: basePages({ preview: '有一份給{p}的驚喜，按 OK 開始', title: '{p}今天被表揚了', ending: '{p}你好棒！' }),
  },
  {
    key: 'anniversary',
    name: '紀念日',
    pages: basePages({ preview: '有一份紀念日的驚喜，按 OK 開始', title: '今天是我們的紀念日', ending: '紀念日快樂！' }),
  },
  {
    key: 'custom',
    name: '自訂',
    pages: basePages({ preview: '有一份給{p}的驚喜，按 OK 開始', title: '今天是特別的一天', ending: '愛你喔！' }),
  },
];

export function fillScript(script, protagonist) {
  return (script || '').replaceAll('{p}', protagonist || '你');
}

export function seedTemplates(db) {
  const ins = db.prepare('INSERT OR IGNORE INTO templates (key, name, pages, created_at) VALUES (?, ?, ?, ?)');
  for (const t of DEFAULT_TEMPLATES) ins.run(t.key, t.name, JSON.stringify(t.pages), Date.now());
}
