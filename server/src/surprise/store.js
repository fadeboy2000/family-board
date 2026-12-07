import crypto from 'node:crypto';
import { fillScript, REUSABLE_VOICE, seedTemplates, FLOWS, theme, defaultFx } from './templates.js';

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

  /**
   * 建立草稿：依流程排好每一頁、填好主題台詞與預設效果。
   * 快速驚喜除了「你的話」，其他頁直接用預設文字（標記 done），設定只問一句話。
   */
  createDraft({ templateKey, flow = 'classic', mode, ownerId, ownerName, protagonist }) {
    const f = FLOWS[flow] || FLOWS.classic;
    const th = theme(templateKey);
    const isQuick = flow === 'quick';
    const r = this.db
      .prepare(
        `INSERT INTO rituals (template_key, flow, mode, owner_id, owner_name, protagonist, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'draft', ?)`,
      )
      .run(th.key, flow, mode || (isQuick ? 'quick' : 'full'), ownerId, ownerName, protagonist, Date.now());
    const id = Number(r.lastInsertRowid);
    const ins = this.db.prepare('INSERT INTO ritual_pages (ritual_id, ord, kind, text, fx, status) VALUES (?, ?, ?, ?, ?, ?)');
    f.pages.forEach((p, i) => {
      const script = p.text ?? th[p.kind];
      const status = isQuick && p.kind !== 'words' ? 'done' : 'pending';
      ins.run(id, (i + 1) * 10, p.kind, script ? fillScript(script, protagonist) : null, JSON.stringify(defaultFx(flow, th.key, p.kind)), status);
    });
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

  /**
   * 在流程指定的位置之前加一頁（孩子的話、家人接力、另一半的話）：
   * 經典驚喜加在「錄音或影片」之前，家人接力加在「大合照」之前，其他流程加在結尾之前。
   */
  addPageBeforeMedia(ritualId, kind, speaker) {
    const r = this.ritual(ritualId);
    const anchorKind = FLOWS[r.flow]?.memberAnchor || 'media';
    const anchor =
      this.db.prepare('SELECT ord FROM ritual_pages WHERE ritual_id = ? AND kind = ? ORDER BY ord LIMIT 1').get(ritualId, anchorKind) ||
      this.db.prepare("SELECT ord FROM ritual_pages WHERE ritual_id = ? AND kind = 'ending' ORDER BY ord LIMIT 1").get(ritualId);
    const before = anchor ? anchor.ord : 1000;
    const last = this.db.prepare('SELECT MAX(ord) AS o FROM ritual_pages WHERE ritual_id = ? AND ord < ?').get(ritualId, before).o ?? 0;
    const ord = (last + before) / 2;
    const fx = JSON.stringify(defaultFx(r.flow, r.template_key, kind));
    const res = this.db
      .prepare('INSERT INTO ritual_pages (ritual_id, ord, kind, speaker, fx) VALUES (?, ?, ?, ?, ?)')
      .run(ritualId, ord, kind, speaker, fx);
    return Number(res.lastInsertRowid);
  }

  /** 孩子的話（經典驚喜）或家人接力的一頁 */
  addChildPage(ritualId, childName) {
    return this.addPageBeforeMedia(ritualId, 'child', childName);
  }

  /** 改某一頁的某種效果（文字動畫、照片呈現、畫面點綴、音樂音效） */
  setPageFx(pageId, kind, value) {
    const p = this.page(pageId);
    if (!p) return;
    let fx = {};
    try {
      fx = JSON.parse(p.fx || '{}');
    } catch {}
    fx[kind] = value;
    this.updatePage(pageId, { fx: JSON.stringify(fx) });
  }

  removePageMedia(pageId, index) {
    const p = this.page(pageId);
    const list = JSON.parse(p.media || '[]');
    const [gone] = list.splice(index, 1);
    this.updatePage(pageId, { media: JSON.stringify(list) });
    return gone;
  }

  /** 下一個還沒處理的頁；status = pending 或 later（稍後再錄），可排除已看過的頁 */
  nextOpenPage(ritualId, status = 'pending', excludeIds = []) {
    const ex = excludeIds.length ? `AND id NOT IN (${excludeIds.map(() => '?').join(',')})` : '';
    return this.db
      .prepare(`SELECT * FROM ritual_pages WHERE ritual_id = ? AND status = ? ${ex} ORDER BY ord LIMIT 1`)
      .get(ritualId, status, ...excludeIds);
  }

  updatePage(pageId, fields) {
    const allowed = ['text', 'speaker', 'recorder', 'voice_clip_id', 'media', 'status', 'fx'];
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

  /** 說好「稍後再錄」但還沒錄的頁（播放時只顯示文字）；刻意選「只顯示文字」的不算 */
  missingVoicePages(ritualId) {
    return this.pages(ritualId).filter((p) => p.status === 'later' && !p.voice_clip_id);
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
