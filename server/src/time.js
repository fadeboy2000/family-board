/** 台灣時區相關的小工具（所有日期比對都固定用 Asia/Taipei，避免「那年今日」差一天） */
const TZ = 'Asia/Taipei';

const partsFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function tzParts(ms) {
  const o = {};
  for (const p of partsFmt.formatToParts(new Date(ms))) o[p.type] = p.value;
  return { y: +o.year, m: +o.month, d: +o.day, hh: +o.hour, mm: +o.minute };
}

export function monthDay(ms) {
  const { m, d } = tzParts(ms);
  return `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** 台灣時間的某年月日時分 → epoch ms（台灣沒有日光節約，固定 +8） */
export function taipeiToMs(y, m, d, hh = 0, mm = 0) {
  return Date.UTC(y, m - 1, d, hh - 8, mm);
}

export function formatTime(ms) {
  const { m, d, hh, mm } = tzParts(ms);
  return `${m}/${d} ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/**
 * 解析家人在 LINE 打的時間：
 * 「2 小時後」「30 分鐘後」「今晚 8 點」「今天 20:30」「明天早上 7 點半」「12/5 20:00」「20:00」
 * 回傳 epoch ms；看不懂回傳 null。
 */
export function parseWhen(input, now = Date.now()) {
  const s = String(input || '')
    .trim()
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/：/g, ':')
    .replace(/(\d{1,2}\/\d{1,2})\s+/, '$1日')
    .replace(/\s+/g, '');
  if (!s) return null;

  let m = s.match(/^(\d+(?:\.\d+)?)(個)?(小時|分鐘|分)後$/);
  if (m) {
    const n = parseFloat(m[1]);
    return now + (m[3] === '小時' ? n * 3600e3 : n * 60e3);
  }

  const today = tzParts(now);
  let y = today.y;
  let mon = today.m;
  let day = today.d;
  let dayGiven = false;
  let rest = s;

  m = rest.match(/^(\d{1,2})\/(\d{1,2})日?/);
  if (m) {
    mon = +m[1];
    day = +m[2];
    dayGiven = true;
    rest = rest.slice(m[0].length);
  } else if (/^(今天|今晚|今日)/.test(rest)) {
    rest = rest.replace(/^(今天|今日)/, '');
    dayGiven = true;
  } else if (/^明(天|晚|早)/.test(rest)) {
    const t = tzParts(now + 86400e3);
    y = t.y;
    mon = t.m;
    day = t.d;
    rest = rest.replace(/^明天/, '').replace(/^明(晚|早)/, (x, w) => (w === '晚' ? '晚上' : '早上'));
    dayGiven = true;
  }

  let pm = false;
  let am = false;
  if (/^今晚/.test(rest)) {
    pm = true;
    rest = rest.replace(/^今晚/, '');
  }
  m = rest.match(/^(早上|上午|中午|下午|晚上|傍晚)/);
  if (m) {
    if (['下午', '晚上', '傍晚'].includes(m[1])) pm = true;
    if (['早上', '上午'].includes(m[1])) am = true;
    if (m[1] === '中午') pm = true;
    rest = rest.slice(m[0].length);
  }

  let hh;
  let mm = 0;
  m = rest.match(/^(\d{1,2}):(\d{2})$/);
  if (m) {
    hh = +m[1];
    mm = +m[2];
  } else {
    m = rest.match(/^(\d{1,2})(點|時)(半|(\d{1,2})分?)?$/);
    if (!m) return null;
    hh = +m[1];
    if (m[3] === '半') mm = 30;
    else if (m[4]) mm = +m[4];
  }
  if (pm && hh < 12) hh += 12;
  if (am && hh === 12) hh = 0;
  if (hh > 23 || mm > 59 || mon < 1 || mon > 12 || day < 1 || day > 31) return null;

  let ms = taipeiToMs(y, mon, day, hh, mm);
  if (ms <= now) {
    if (!dayGiven) ms += 86400e3; // 只講時間且已過 → 明天
    else if (/^\d{1,2}\//.test(s)) ms = taipeiToMs(y + 1, mon, day, hh, mm); // 日期已過 → 明年
    else return null;
  }
  return ms;
}
