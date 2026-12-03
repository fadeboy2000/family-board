/** LINE 一問一答的對話狀態，存在 SQLite，重開機不會遺失 */
export class Sessions {
  constructor(db) {
    this.db = db;
  }

  get(userId) {
    const r = this.db.prepare('SELECT state, updated_at FROM sessions WHERE user_id = ?').get(userId);
    if (!r) return null;
    if (Date.now() - r.updated_at > 7 * 86400e3) {
      this.clear(userId);
      return null;
    }
    return JSON.parse(r.state);
  }

  set(userId, state) {
    this.db
      .prepare(
        'INSERT INTO sessions (user_id, state, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at',
      )
      .run(userId, JSON.stringify(state), Date.now());
  }

  clear(userId) {
    this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }
}
