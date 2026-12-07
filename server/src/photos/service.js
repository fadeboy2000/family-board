import { monthDay, tzParts } from '../time.js';

/**
 * 相簿：把來源索引進 SQLite，決定下一張要放什麼。
 * 照片只取自設定的類別（NAS AI 分好的相簿），不從整個照片庫隨機挑。
 */
export class PhotoService {
  constructor(db, source) {
    this.db = db;
    this.source = source;
    this.syncing = null;
    this.turn = 0;
  }

  /** 同步索引；同時只跑一次 */
  sync() {
    if (!this.syncing) {
      this.syncing = this.#sync().finally(() => {
        this.syncing = null;
      });
    }
    return this.syncing;
  }

  async #sync() {
    const started = Date.now();
    console.log(`[photos] 開始建立相簿索引（${this.source.name}）…`);
    const upsert = this.db.prepare(`
      INSERT INTO photos (id, source, ref, cache_key, taken_at, month_day, place, people, album, seen_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET cache_key = excluded.cache_key, taken_at = excluded.taken_at,
        month_day = excluded.month_day, place = excluded.place, people = excluded.people,
        album = excluded.album, seen_at = excluded.seen_at`);
    // 已經索引過的照片不必再讀一次拍攝時間（重新啟動與每晚同步會快很多）
    this.source.known = new Map(
      this.db
        .prepare('SELECT ref, taken_at FROM photos WHERE source = ?')
        .all(this.source.name)
        .map((r) => [r.ref, r.taken_at]),
    );
    let n = 0;
    this.db.exec('BEGIN');
    try {
      for await (const p of this.source.list()) {
        const id = `${this.source.name}:${p.ref}`;
        upsert.run(
          id,
          this.source.name,
          p.ref,
          p.cacheKey ?? null,
          p.takenAt ?? null,
          p.takenAt ? monthDay(p.takenAt) : null,
          p.place ?? null,
          JSON.stringify(p.people || []),
          p.album ?? null,
          started,
        );
        n++;
        // 每 50 張：寫入資料庫並讓出時間，讓看板網頁在建索引時也能正常回應
        if (n % 50 === 0) {
          this.db.exec('COMMIT');
          await new Promise((r) => setImmediate(r));
          this.db.exec('BEGIN');
        }
        if (n % 500 === 0) console.log(`[photos] 已索引 ${n} 張…`);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {}
      throw err;
    } finally {
      this.source.known = null;
    }
    // 來源已經沒有的照片從索引移除（但保留 excluded 標記的紀錄）
    this.db.prepare('DELETE FROM photos WHERE source = ? AND seen_at < ? AND excluded = 0').run(this.source.name, started);
    console.log(`[photos] 索引完成 ${n} 張，${Math.round((Date.now() - started) / 1000)} 秒`);
    return n;
  }

  /** 下一張：有「那年今日」時一半機會播它，其餘從類別相簿挑；避開最近播過的 */
  async next({ now = Date.now() } = {}) {
    const today = monthDay(now);
    const thisYear = tzParts(now).y;
    const recentIds = this.db
      .prepare('SELECT DISTINCT photo_id FROM photo_history ORDER BY id DESC LIMIT 200')
      .all()
      .map((r) => r.photo_id);
    const notRecent = recentIds.length ? `AND id NOT IN (${recentIds.map(() => '?').join(',')})` : '';

    let row = null;
    let theme = '照片回憶';
    this.turn++;
    if (this.turn % 2 === 1) {
      row = this.db
        .prepare(
          `SELECT * FROM photos WHERE excluded = 0 AND month_day = ? AND taken_at < ? ${notRecent} ORDER BY RANDOM() LIMIT 1`,
        )
        .get(today, startOfYear(thisYear), ...recentIds);
      if (row) theme = '那年今日';
    }
    if (!row) {
      row = this.db
        .prepare(`SELECT * FROM photos WHERE excluded = 0 ${notRecent} ORDER BY RANDOM() LIMIT 1`)
        .get(...recentIds);
    }
    if (!row) row = this.db.prepare('SELECT * FROM photos WHERE excluded = 0 ORDER BY RANDOM() LIMIT 1').get();
    if (!row) return null;

    this.db.prepare('INSERT INTO photo_history (photo_id, shown_at) VALUES (?, ?)').run(row.id, now);
    this.db.prepare('DELETE FROM photo_history WHERE id < (SELECT MAX(id) - 1000 FROM photo_history)').run();
    const yearsAgo = row.taken_at ? thisYear - tzParts(row.taken_at).y : null;
    return {
      id: row.id,
      takenAt: row.taken_at,
      place: row.place,
      people: JSON.parse(row.people || '[]'),
      theme,
      yearsAgo: yearsAgo > 0 ? yearsAgo : null,
    };
  }

  /** 最近在電視上播過的 n 張（#不要這張 用） */
  recent(n = 5) {
    return this.db
      .prepare(
        `SELECT p.*, MAX(h.id) AS hid FROM photo_history h JOIN photos p ON p.id = h.photo_id
         WHERE p.excluded = 0 GROUP BY p.id ORDER BY hid DESC LIMIT ?`,
      )
      .all(n);
  }

  exclude(id) {
    return this.db.prepare('UPDATE photos SET excluded = 1 WHERE id = ?').run(id).changes > 0;
  }

  /** 某人（主角）的照片，驚喜的照片蒙太奇用 */
  byPerson(name, limit = 12) {
    return this.db
      .prepare(
        `SELECT p.* FROM photos p, json_each(p.people) j WHERE p.excluded = 0 AND j.value = ? ORDER BY RANDOM() LIMIT ?`,
      )
      .all(name, limit);
  }

  /**
   * 回憶時光機：往年同一天（MM-DD）拍的照片，每年最多 perYear 張，依年份由舊到新。
   * 回傳 [{ id, year }]
   */
  onThisDay(at, { perYear = 2, maxYears = 10 } = {}) {
    const md = monthDay(at);
    const thisYear = tzParts(at).y;
    const rows = this.db
      .prepare('SELECT id, taken_at FROM photos WHERE excluded = 0 AND month_day = ? AND taken_at < ? ORDER BY RANDOM()')
      .all(md, startOfYear(thisYear));
    const byYear = new Map();
    for (const r of rows) {
      const y = tzParts(r.taken_at).y;
      const list = byYear.get(y) || [];
      if (list.length < perYear) list.push({ id: r.id, year: y });
      byYear.set(y, list);
    }
    return [...byYear.keys()]
      .sort((a, b) => a - b)
      .slice(-maxYears)
      .flatMap((y) => byYear.get(y));
  }

  async imageFile(id) {
    const row = this.db.prepare('SELECT * FROM photos WHERE id = ?').get(id);
    if (!row) return null;
    return this.source.imageFile(row.ref, row.cache_key);
  }
}

function startOfYear(y) {
  return Date.UTC(y, 0, 1, -8, 0);
}
