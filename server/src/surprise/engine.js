import { PAGE_LABEL, pageFx, pageLabel } from './templates.js';
import { formatTime } from '../time.js';

/**
 * 驚喜的生命週期：
 * scheduled →(到點)→ due →(電視按 OK)→ playing → played
 *               due →(返回)→ snooze 10 分鐘後再 due
 *               due →(2 小時沒人按)→ waiting_tv →(下次開電視)→ due
 */
export class SurpriseEngine {
  constructor({ store, hub, rules, photos = null, notify = null, music = null }) {
    this.store = store;
    this.music = music;
    this.hub = hub;
    this.rules = rules;
    this.photos = photos;
    this.notify = notify; // async (userId, text) => void，LINE 推播
  }

  start(intervalMs = 15_000) {
    this.timer = setInterval(() => this.tick().catch((e) => console.error('[surprise]', e)), intervalMs);
    this.timer.unref?.();
  }

  stop() {
    clearInterval(this.timer);
  }

  async tick(now = Date.now()) {
    const db = this.store.db;
    // 播放前 1 小時提醒還缺哪幾頁
    const soon = db
      .prepare("SELECT * FROM rituals WHERE status = 'scheduled' AND reminded = 0 AND scheduled_at - ? <= ?")
      .all(this.rules.missingVoiceReminderMs, now);
    for (const r of soon) {
      const missing = this.store.missingVoicePages(r.id);
      this.store.setStatus(r.id, 'scheduled', { reminded: 1 });
      if (missing.length && this.notify) {
        const names = missing.map((p) => (p.kind === 'child' ? `${p.speaker}的話` : PAGE_LABEL[p.kind])).join('、');
        await this.notify(
          r.owner_id,
          `提醒：${formatTime(r.scheduled_at)} 的驚喜還缺 ${names} 的錄音。沒錄的頁會只顯示文字。傳「#驚喜」可以繼續錄。`,
        );
      }
    }

    // 到點
    const due = db.prepare("SELECT * FROM rituals WHERE status = 'scheduled' AND scheduled_at <= ?").all(now);
    for (const r of due) {
      this.store.setStatus(r.id, 'due', { due_at: now, snooze_until: null });
      this.#announce(r.id);
    }

    // 延後時間到了，再通知一次
    const woke = db.prepare("SELECT * FROM rituals WHERE status = 'due' AND snooze_until IS NOT NULL AND snooze_until <= ?").all(now);
    for (const r of woke) {
      this.store.setStatus(r.id, 'due', { snooze_until: null });
      this.#announce(r.id);
    }

    // 預告等了 2 小時沒人按 → 下次開電視再預告
    const stale = db
      .prepare("SELECT * FROM rituals WHERE status = 'due' AND snooze_until IS NULL AND due_at <= ?")
      .all(now - this.rules.previewWaitMs);
    for (const r of stale) {
      this.store.setStatus(r.id, 'waiting_tv');
      this.hub?.broadcast('surprise_clear', { id: r.id });
    }
  }

  #announce(id) {
    this.hub?.broadcast('surprise', { id, countdown: this.rules.countdownSeconds });
  }

  /** 電視端目前該處理的驚喜（only due，且不在延後中） */
  pendingForTv() {
    const r = this.store.db
      .prepare("SELECT * FROM rituals WHERE status = 'due' AND snooze_until IS NULL ORDER BY due_at LIMIT 1")
      .get();
    return r ? { id: r.id, countdown: this.rules.countdownSeconds } : null;
  }

  /** 電視開機或 App 回到前景時呼叫 */
  tvOn(now = Date.now()) {
    const r = this.store.db.prepare("SELECT * FROM rituals WHERE status = 'waiting_tv' ORDER BY scheduled_at LIMIT 1").get();
    if (!r) return null;
    this.store.setStatus(r.id, 'due', { due_at: now, snooze_until: null });
    this.#announce(r.id);
    return r.id;
  }

  snooze(id, now = Date.now()) {
    const r = this.store.ritual(id);
    if (!r || r.status !== 'due') return false;
    this.store.setStatus(id, 'due', { snooze_until: now + this.rules.snoozeMs });
    this.hub?.broadcast('surprise_clear', { id });
    return true;
  }

  begin(id) {
    const r = this.store.ritual(id);
    if (!r || !['due', 'waiting_tv', 'playing'].includes(r.status)) return false;
    this.store.setStatus(id, 'playing', { snooze_until: null });
    return true;
  }

  finish(id) {
    const r = this.store.ritual(id);
    if (!r) return false;
    this.store.setStatus(id, 'played');
    this.hub?.broadcast('surprise_clear', { id });
    if (this.notify) this.notify(r.owner_id, `${r.protagonist || ''}的驚喜已經在電視上播完了。`).catch(() => {});
    return true;
  }

  /** 播放器要的資料。urls 提供 { file(name), photo(id), music(name) } */
  playerData(id, urls) {
    const r = this.store.ritual(id);
    if (!r) return null;
    const pages = this.store.pages(id).filter((p) => p.status !== 'skipped' && p.status !== 'invited');
    const out = [];
    let clueNo = 0;
    const mediaUrl = (m) => (m.photoId ? urls.photo(m.photoId) : urls.file(m.file));
    for (const p of pages) {
      const clip = p.voice_clip_id ? this.store.clip(p.voice_clip_id) : null;
      const voice = clip ? { url: urls.file(clip.file), durationMs: clip.duration_ms, speaker: clip.speaker } : null;
      const media = JSON.parse(p.media || '[]');
      const fx = pageFx(p, r.flow, r.template_key);
      if (fx.sound?.startsWith('mp3:')) {
        const name = fx.sound.slice(4);
        if (this.music?.resolve(name) && urls.music) fx.soundUrl = urls.music(name);
        else fx.sound = 'none'; // 檔案被刪了就安靜播
      }
      const base = { kind: p.kind, fx, label: pageLabel(p, r.flow, r.owner_name) };

      if (p.kind === 'montage') {
        const photos = media.filter((m) => m.type !== 'video').map(mediaUrl);
        if (this.photos && r.protagonist) {
          for (const ph of this.photos.byPerson(r.protagonist, Math.max(0, 12 - photos.length))) photos.push(urls.photo(ph.id));
        }
        if (photos.length) out.push({ ...base, photos });
        continue;
      }
      if (p.kind === 'timeline') {
        const items = (this.photos?.onThisDay(r.scheduled_at || Date.now()) || []).map((x) => ({ url: urls.photo(x.id), label: String(x.year) }));
        for (const m of media) items.push({ url: mediaUrl(m), label: '最近' });
        if (items.length) out.push({ ...base, items });
        continue;
      }
      if (p.kind === 'media') {
        for (const m of media) out.push({ kind: m.type === 'video' ? 'video' : 'audio', url: urls.file(m.file), speaker: p.speaker, fx: {} });
        continue;
      }
      if (p.kind === 'reveal') {
        const photos = media.filter((m) => m.type !== 'video').map(mediaUrl);
        const video = media.find((m) => m.type === 'video');
        out.push({ ...base, text: p.text, photos, video: video ? urls.file(video.file) : null, voice });
        continue;
      }
      if (!p.text && !voice) continue;
      const page = { ...base, text: p.text, speaker: voice?.speaker || p.speaker, voice };
      if (p.kind === 'clue') page.n = ++clueNo;
      out.push(page);
    }
    return {
      id: r.id,
      protagonist: r.protagonist,
      owner: r.owner_name,
      template: r.template_key,
      flow: r.flow,
      mode: r.mode,
      rules: { childTextLeadMs: this.rules.childTextLeadMs, pageTailMs: this.rules.pageTailMs },
      pages: out,
    };
  }
}
