import crypto from 'node:crypto';
import { fillScript, REUSABLE_VOICE, seedTemplates } from './templates.js';

/** 驚喜（儀式實例）與聲音庫的資料操作 */
export class SurpriseStore {
  constructor(db) {
    this.db = db;
    seedTemplates(db);
  }

  templates() {
    return this.db.prepare('SELECT * FROM templates ORDER BY id').all();
  }

  template(key) {
    const t = this.db.prepare('SELECT * FROM templates WHERE key = ?').get(key);
    return t && { ...t, pages: JSON.parse(t.pages) };
  }

  createDraft({ templateKey, ownerId, ownerName, protagonist }) {
    const t = this.template(templateKey);
    if (!t) throw new Error(`unknown template ${templateKey}`);
    const r = this.db
      .prepare(
        `INSERT INTO rituals (template_key, owner_id, owner_name, protagonist, status, created_at)
         VALUES (?, ?, ?, ?, 'draft', ?)`,
      )
      .run(templateKey, ownerId, ownerName, protagonist, Date.now());
    const id = Number(r.lastInsertRowid);
    const ins = this.db.prepare('INSERT INTO ritual_pages (ritual_id, ord, kind, text) VALUES (?, ?, ?, ?)');
    t.pages.forEach((p, i) => ins.run(id, (i + 1) * 10, p.kind, p.script ? fillScript(p.script, protagonist) : null));
    return id;
  }

  ritual(id) {
    return this.db.prepare('SELECT * FROM rituals WHERE id = ?').get(id);
  }

  pages(ritualId) {
    return this.db.prepare('SELECT * FROM ritual_pages WHERE ritual_id = ? ORDER BY ord').all(ritualId);
  }

  page(pageId) {
    return this.db.prepare('SELECT * FROM ritual_pages WHERE id = ?').get(pageId);
  }

  /** 在「錄音或影片」之前加一頁（孩子的話、另一半的話） */
  addPageBeforeMedia(ritualId, kind, speaker) {
    const media = this.db.prepare("SELECT ord FROM ritual_pages WHERE ritual_id = ? AND kind = 'media'").get(ritualId);
    const before = media ? media.ord : 1000;
    const last = this.db
      .prepare('SELECT MAX(ord) AS o FROM ritual_pages WHERE ritual_id = ? AND ord < ?')
      .get(ritualId, before).o;
    const ord = (last + before) / 2;
    const r = this.db
      .prepare('INSERT INTO ritual_pages (ritual_id, ord, kind, speaker) VALUES (?, ?, ?, ?)')
      .run(ritualId, ord, kind, speaker);
    return Number(r.lastInsertRowid);
  }

  /** 在「你的話」之後、「錄音或影片」之前加一頁孩子的話 */
  addChildPage(ritualId, childName) {
    return this.addPageBeforeMedia(ritualId, 'child', childName);
  }

  /** 下一個還沒處理的頁；status = pending 或 later（稍後再錄），可排除已看過的頁 */
  nextOpenPage(ritualId, status = 'pending', excludeIds = []) {
    const ex = excludeIds.length ? `AND id NOT IN (${excludeIds.map(() => '?').join(',')})` : '';
    return this.db
      .prepare(`SELECT * FROM ritual_pages WHERE ritual_id = ? AND status = ? ${ex} ORDER BY ord LIMIT 1`)
      .get(ritualId, status, ...excludeIds);
  }

  updatePage(pageId, fields) {
    const allowed = ['text', 'speaker', 'recorder', 'voice_clip_id', 'media', 'status'];
    const keys = Object.keys(fields).filter((k) => allowed.includes(k));
    if (!keys.length) return;
    this.db
      .prepare(`UPDATE ritual_pages SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
      .run(...keys.map((k) => fields[k]), pageId);
  }

  addPageMedia(pageId, item) {
    const p = this.page(pageId);
    const list = JSON.parse(p.media || '[]');
    list.push(item);
    this.updatePage(pageId, { media: JSON.stringify(list) });
    return list.length;
  }

  /** 還沒錄音的頁（播放時只顯示文字、不出聲） */
  missingVoicePages(ritualId) {
    return this.pages(ritualId).filter(
      (p) => ['preview', 'title', 'words', 'child', 'ending'].includes(p.kind) && !p.voice_clip_id && p.status !== 'skipped',
    );
  }

  schedule(ritualId, at) {
    const token = crypto.randomBytes(12).toString('base64url');
    this.db
      .prepare("UPDATE rituals SET status = 'scheduled', scheduled_at = ?, preview_token = COALESCE(preview_token, ?), reminded = 0 WHERE id = ?")
      .run(at, token, ritualId);
  }

  setWhen(ritualId, at) {
    this.db.prepare('UPDATE rituals SET scheduled_at = ? WHERE id = ?').run(at, ritualId);
  }

  setStatus(ritualId, status, extra = {}) {
    const sets = ['status = ?'];
    const vals = [status];
    for (const [k, v] of Object.entries(extra)) {
      if (!['due_at', 'snooze_until', 'reminded'].includes(k)) continue;
      sets.push(`${k} = ?`);
      vals.push(v);
    }
    this.db.prepare(`UPDATE rituals SET ${sets.join(', ')} WHERE id = ?`).run(...vals, ritualId);
  }

  cancel(ritualId, ownerId) {
    return (
      this.db
        .prepare("UPDATE rituals SET status = 'cancelled' WHERE id = ? AND owner_id = ? AND status IN ('draft','scheduled','due','waiting_tv')")
        .run(ritualId, ownerId).changes > 0
    );
  }

  upcomingFor(ownerId) {
    return this.db
      .prepare("SELECT * FROM rituals WHERE owner_id = ? AND status IN ('scheduled','due','waiting_tv') ORDER BY scheduled_at")
      .all(ownerId);
  }

  byPreviewToken(token) {
    return this.db.prepare('SELECT * FROM rituals WHERE preview_token = ?').get(token);
  }

  // ---------- 聲音庫 ----------

  addClip({ purpose, script, speaker, templateKey, protagonist, file, durationMs }) {
    const r = this.db
      .prepare(
        `INSERT INTO voice_clips (purpose, script, speaker, template_key, protagonist, file, duration_ms, reusable, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        purpose,
        script ?? null,
        speaker,
        templateKey ?? null,
        protagonist ?? null,
        file,
        durationMs ?? null,
        REUSABLE_VOICE.has(purpose) ? 1 : 0,
        Date.now(),
      );
    return Number(r.lastInsertRowid);
  }

  clip(id) {
    return this.db.prepare('SELECT * FROM voice_clips WHERE id = ?').get(id);
  }

  /** 符合這次用途的聲音庫錄音：同主題＋同主角優先 */
  matchingClips({ purpose, templateKey, protagonist, limit = 8 }) {
    return this.db
      .prepare(
        `SELECT * FROM voice_clips WHERE reusable = 1 AND purpose = ?
         ORDER BY (template_key = ?) + (protagonist = ?) DESC, created_at DESC LIMIT ?`,
      )
      .all(purpose, templateKey ?? '', protagonist ?? '', limit);
  }

  library() {
    return this.db.prepare('SELECT * FROM voice_clips WHERE reusable = 1 ORDER BY purpose, created_at DESC').all();
  }

  updateClip(id, { script, speaker }) {
    this.db
      .prepare('UPDATE voice_clips SET script = COALESCE(?, script), speaker = COALESCE(?, speaker) WHERE id = ?')
      .run(script ?? null, speaker ?? null, id);
  }

  deleteClip(id) {
    const c = this.clip(id);
    if (!c) return null;
    this.db.prepare('UPDATE ritual_pages SET voice_clip_id = NULL WHERE voice_clip_id = ?').run(id);
    this.db.prepare('DELETE FROM voice_clips WHERE id = ?').run(id);
    return c;
  }
}
