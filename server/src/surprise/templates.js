/**
 * 驚喜的「主題」（台詞、預設氣氛）與「流程」（頁面順序、每頁預設效果）。
 * 快速驚喜也是一種流程；之後的節日儀式（過年、中秋…）就是多一個主題或流程。
 * {p} = 主角
 */
export const PAGE_LABEL = {
  preview: '預告',
  title: '標題',
  montage: '照片',
  timeline: '時光機照片',
  words: '你的話',
  child: '孩子的話',
  media: '錄音或影片',
  ending: '結尾',
  clue: '線索',
  reveal: '揭曉',
  suspense: '懸念',
  award: '獎項',
};

/** 會用到錄音、而且錄音存進聲音庫可重複使用的頁 */
export const REUSABLE_VOICE = new Set(['preview', 'title', 'ending']);

/** 有文字、可以選文字動畫的頁 */
export const TEXT_KINDS = new Set(['preview', 'title', 'words', 'child', 'ending', 'clue', 'suspense', 'award', 'reveal']);
/** 有照片、可以選照片呈現的頁 */
export const PHOTO_KINDS = new Set(['montage', 'timeline', 'reveal']);

// ---------- 效果選項（名稱給 LINE 按鈕；代碼給播放器） ----------

export const FX_OPTIONS = {
  text: {
    label: '文字動畫',
    options: { fade: '淡入', lines: '逐句亮起', type: '打字機', bounce: '逐字彈跳', zoom: '放大登場', hand: '手寫描繪', neon: '霓虹閃爍' },
  },
  photo: {
    label: '照片呈現',
    options: { kenburns: '慢速推移', polaroid: '拍立得散落', flip: '翻頁', grid: '格狀拼貼', rewind: '時光倒帶' },
  },
  deco: {
    label: '畫面點綴',
    options: { none: '無', confetti: '彩帶', balloon: '氣球', heart: '愛心', star: '星星', firework: '煙火', snow: '雪花' },
  },
  sound: {
    label: '音樂音效',
    options: {
      none: '無',
      birthday: '生日快樂歌',
      musicbox: '音樂盒',
      piano: '溫馨鋼琴',
      upbeat: '輕快節奏',
      drumroll: '鼓聲懸念',
      applause: '掌聲歡呼',
      chime: '叮咚',
    },
  },
};

/** 效果的中文名稱；自己的 MP3 顯示檔名 */
export function fxName(kind, value) {
  if (kind === 'sound' && value?.startsWith('mp3:')) return `🎵${value.slice(4).replace(/\.[^.]+$/, '')}`;
  return FX_OPTIONS[kind]?.options[value] || value || '';
}

// ---------- 主題 ----------

export const THEMES = [
  {
    key: 'birthday',
    name: '生日',
    preview: '有一份給{p}的驚喜，按 OK 開始',
    title: '今天是{p}的生日',
    ending: '{p}生日快樂！',
    award: '{p}壽星大獎',
    mood: { sound: 'birthday', deco: 'confetti' },
  },
  {
    key: 'praise',
    name: '表揚',
    preview: '有一份給{p}的驚喜，按 OK 開始',
    title: '{p}今天被表揚了',
    ending: '{p}你好棒！',
    award: '{p}最棒獎',
    mood: { sound: 'upbeat', deco: 'star' },
  },
  {
    key: 'anniversary',
    name: '紀念日',
    preview: '有一份紀念日的驚喜，按 OK 開始',
    title: '今天是我們的紀念日',
    ending: '紀念日快樂！',
    award: '最佳另一半獎',
    mood: { sound: 'piano', deco: 'heart' },
  },
  {
    key: 'cheer',
    name: '加油',
    preview: '有一份給{p}的打氣，按 OK 開始',
    title: '{p}，加油！',
    ending: '我們都挺你！',
    award: '{p}最努力獎',
    mood: { sound: 'upbeat', deco: 'star' },
  },
  {
    key: 'thanks',
    name: '謝謝',
    preview: '有一份給{p}的心意，按 OK 開始',
    title: '謝謝{p}',
    ending: '謝謝你，我們愛你',
    award: '{p}最貼心獎',
    mood: { sound: 'piano', deco: 'heart' },
  },
  {
    key: 'miss',
    name: '想你',
    preview: '有人想念{p}了，按 OK 開始',
    title: '{p}，我們想你了',
    ending: '早點回來喔！',
    award: '最被想念獎',
    mood: { sound: 'musicbox', deco: 'heart' },
  },
  {
    key: 'custom',
    name: '自訂',
    preview: '有一份給{p}的驚喜，按 OK 開始',
    title: '今天是特別的一天',
    ending: '愛你喔！',
    award: '{p}特別獎',
    mood: { sound: 'musicbox', deco: 'confetti' },
  },
];

export const theme = (key) => THEMES.find((t) => t.key === key) || THEMES.at(-1);

// ---------- 流程 ----------

/**
 * pages：頁面順序。script 取自主題（preview/title/ending/award），text 為固定預設文字。
 * fx：這個流程對各種頁的預設效果，'mood' 代表用主題的音樂或點綴。
 * members：'children' 選孩子、'family' 選家人，選到的人各加一頁（加在 memberAnchor 之前）。
 */
export const FLOWS = {
  quick: {
    name: '快速驚喜',
    icon: '⚡',
    desc: '主題、主角、時間、一句話，1 分鐘設定完',
    pages: [{ kind: 'preview' }, { kind: 'title' }, { kind: 'montage' }, { kind: 'words' }, { kind: 'ending' }],
    fx: {
      title: { text: 'zoom', sound: 'mood' },
      montage: { photo: 'kenburns', sound: 'mood' },
      words: { text: 'type', sound: 'mood' },
      ending: { text: 'bounce', deco: 'mood', sound: 'mood' },
    },
  },
  classic: {
    name: '經典驚喜',
    icon: '🎁',
    desc: '預告→標題→照片牆→你的話→孩子的話→影片→結尾',
    pages: [{ kind: 'preview' }, { kind: 'title' }, { kind: 'montage' }, { kind: 'words' }, { kind: 'media' }, { kind: 'ending' }],
    members: 'children',
    memberAnchor: 'media',
    fx: {
      title: { text: 'zoom', sound: 'mood' },
      montage: { photo: 'polaroid', sound: 'mood' },
      words: { text: 'lines', sound: 'mood' },
      child: { text: 'fade', sound: 'mood' },
      ending: { text: 'zoom', deco: 'mood', sound: 'mood' },
    },
  },
  timemachine: {
    name: '回憶時光機',
    icon: '⏳',
    desc: '往年同一天的照片依年份倒帶，再說一段話',
    pages: [{ kind: 'preview' }, { kind: 'title' }, { kind: 'timeline' }, { kind: 'words' }, { kind: 'ending' }],
    fx: {
      title: { text: 'hand', sound: 'piano' },
      timeline: { photo: 'rewind', sound: 'musicbox' },
      words: { text: 'hand', sound: 'piano' },
      ending: { text: 'fade', deco: 'mood', sound: 'mood' },
    },
  },
  treasure: {
    name: '尋寶線索',
    icon: '🔍',
    desc: '三個線索一步步猜，按 OK 看下一個，最後揭曉',
    pages: [
      { kind: 'preview' },
      { kind: 'title', text: '{p}，準備好尋寶了嗎？' },
      { kind: 'clue', text: '第一個線索：' },
      { kind: 'clue', text: '第二個線索：' },
      { kind: 'clue', text: '最後一個線索：' },
      { kind: 'reveal', text: '答案揭曉！' },
      { kind: 'ending' },
    ],
    fx: {
      title: { text: 'neon', sound: 'upbeat' },
      clue: { text: 'type', sound: 'chime' },
      reveal: { text: 'zoom', photo: 'flip', deco: 'confetti', sound: 'drumroll' },
      ending: { text: 'bounce', deco: 'mood', sound: 'mood' },
    },
  },
  relay: {
    name: '家人接力',
    icon: '🤝',
    desc: '每位家人輪流說一段話，最後大合照',
    pages: [{ kind: 'preview' }, { kind: 'title' }, { kind: 'montage', label: '大合照' }, { kind: 'ending' }],
    members: 'family',
    memberAnchor: 'montage',
    fx: {
      title: { text: 'zoom', sound: 'mood' },
      child: { text: 'lines', sound: 'mood' },
      montage: { photo: 'grid', deco: 'heart', sound: 'mood' },
      ending: { text: 'zoom', deco: 'mood', sound: 'mood' },
    },
  },
  award: {
    name: '頒獎典禮',
    icon: '🏆',
    desc: '鼓聲懸念→揭曉得獎者→頒獎詞→掌聲',
    pages: [
      { kind: 'preview' },
      { kind: 'suspense', text: '接下來要頒發的是……' },
      { kind: 'award' },
      { kind: 'words', label: '頒獎詞' },
      { kind: 'montage' },
      { kind: 'ending' },
    ],
    fx: {
      suspense: { text: 'type', sound: 'drumroll' },
      award: { text: 'zoom', deco: 'firework', sound: 'applause' },
      words: { text: 'lines', sound: 'piano' },
      montage: { photo: 'kenburns', sound: 'piano' },
      ending: { text: 'neon', deco: 'confetti', sound: 'applause' },
    },
  },
};

export const FULL_FLOWS = ['classic', 'timemachine', 'treasure', 'relay', 'award'];

const BASE_FX = {
  preview: { text: 'fade', deco: 'none', sound: 'none' },
  title: { text: 'zoom', deco: 'none', sound: 'none' },
  montage: { photo: 'polaroid', deco: 'none', sound: 'none' },
  timeline: { photo: 'rewind', deco: 'none', sound: 'none' },
  words: { text: 'lines', deco: 'none', sound: 'none' },
  child: { text: 'fade', deco: 'none', sound: 'none' },
  media: {},
  ending: { text: 'zoom', deco: 'confetti', sound: 'none' },
  clue: { text: 'type', deco: 'none', sound: 'chime' },
  reveal: { text: 'zoom', photo: 'flip', deco: 'confetti', sound: 'drumroll' },
  suspense: { text: 'type', deco: 'none', sound: 'drumroll' },
  award: { text: 'zoom', deco: 'firework', sound: 'applause' },
};

/** 某流程＋主題下，某種頁的預設效果 */
export function defaultFx(flowKey, themeKey, kind) {
  const f = FLOWS[flowKey] || FLOWS.classic;
  const mood = theme(themeKey).mood;
  const out = { ...(BASE_FX[kind] || {}), ...(f.fx[kind] || {}) };
  for (const k of Object.keys(out)) if (out[k] === 'mood') out[k] = mood[k] || 'none';
  return out;
}

/** 舊資料（還沒有 fx 欄位）也給一組效果，播放器不用分新舊 */
export function pageFx(page, flowKey, themeKey) {
  const base = defaultFx(flowKey || 'classic', themeKey, page.kind);
  let own = {};
  try {
    own = JSON.parse(page.fx || '{}');
  } catch {}
  return { ...base, ...own };
}

/** 頁面名稱；ownerName＝發起人，他自己的「你的話」不顯示成「Mina的話」 */
export function pageLabel(page, flowKey, ownerName) {
  const def = (FLOWS[flowKey]?.pages || []).find((p) => p.kind === page.kind && p.label);
  if (page.kind === 'child') return page.speaker ? `${page.speaker}的話` : PAGE_LABEL.child;
  if (page.kind === 'words' && page.speaker && page.speaker !== ownerName && !def) return `${page.speaker}的話`;
  return def?.label || PAGE_LABEL[page.kind] || page.kind;
}

export function fillScript(script, protagonist) {
  return (script || '').replaceAll('{p}', protagonist || '你');
}

/** 舊版的 templates 資料表仍保留（主題清單），新程式改用上面的 THEMES */
export function seedTemplates(db) {
  const ins = db.prepare('INSERT OR IGNORE INTO templates (key, name, pages, created_at) VALUES (?, ?, ?, ?)');
  for (const t of THEMES) ins.run(t.key, t.name, '[]', Date.now());
}
