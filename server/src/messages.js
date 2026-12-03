/** 留言板資料：新增、置頂、撤回，以及看板要顯示哪些 */
export class Messages {
  constructor(db, rules, hub) {
    this.db = db;
    this.rules = rules;
    this.hub = hub;
  }

  add({ lineMessageId = null, sender, kind, text = null, media = null, pinned = false, now = Date.now() }) {
    const r = this.db
      .prepare(
        'INSERT INTO messages (line_message_id, sender, kind, text, media, pinned, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(lineMessageId, sender, kind, text, media, pinned ? 1 : 0, now);
    this.#changed();
    return Number(r.lastInsertRowid);
  }

  get(id) {
    return this.db.prepare('SELECT * FROM messages WHERE id = ?').get(id);
  }

  /** LINE「收回」事件 */
  removeByLineId(lineMessageId) {
    const r = this.db
      .prepare('UPDATE messages SET removed = 1 WHERE line_message_id = ? AND removed = 0')
      .run(lineMessageId);
    if (r.changes) this.#changed();
    return r.changes > 0;
  }

  /** 「撤回」按鈕或 #看板 的刪除；只能刪自己傳的 */
  remove(id, sender) {
    const r = this.db
      .prepare('UPDATE messages SET removed = 1 WHERE id = ? AND sender = ? AND removed = 0')
      .run(id, sender);
    if (r.changes) this.#changed();
    return r.changes > 0;
  }

  unpin(id) {
    const r = this.db.prepare('UPDATE messages SET pinned = 0 WHERE id = ?').run(id);
    if (r.changes) this.#changed();
  }

  /** 看板：置頂全部＋最近 4 則（24 小時內） */
  forBoard(now = Date.now()) {
    const pinned = this.db
      .prepare('SELECT * FROM messages WHERE removed = 0 AND pinned = 1 ORDER BY created_at DESC')
      .all();
    const recent = this.db
      .prepare(
        'SELECT * FROM messages WHERE removed = 0 AND pinned = 0 AND created_at >= ? ORDER BY created_at DESC LIMIT ?',
      )
      .all(now - this.rules.messageHideAfterMs, this.rules.boardMessageCount);
    return { pinned, recent };
  }

  /** LINE「#看板」：目前所有看得到的與最近的舊留言 */
  listForSender(sender, limit = 10) {
    return this.db
      .prepare('SELECT * FROM messages WHERE removed = 0 AND sender = ? ORDER BY created_at DESC LIMIT ?')
      .all(sender, limit);
  }

  #changed() {
    this.hub?.broadcast('messages', {});
  }
}

export function toBoardMessage(m, mediaUrl) {
  return {
    id: m.id,
    sender: m.sender,
    kind: m.kind,
    text: m.text,
    media: m.kind === 'image' ? mediaUrl(m.media) : m.media,
    pinned: !!m.pinned,
    createdAt: m.created_at,
  };
}
