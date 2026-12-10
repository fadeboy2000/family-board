import { text } from './client.js';
import {
  PAGE_LABEL,
  REUSABLE_VOICE,
  THEMES as THEME_LIST,
  FLOWS,
  FULL_FLOWS,
  FX_OPTIONS,
  TEXT_KINDS,
  PHOTO_KINDS,
  fxName,
  pageFx,
  pageLabel,
} from '../surprise/templates.js';
import { parseWhen, formatTime } from '../time.js';

const THEMES = Object.fromEntries(THEME_LIST.map((t) => [t.name, t.key]));
/** 頁面種類可以調的效果（影片、錄音頁沒有） */
const FX_KINDS_FOR = (kind) =>
  [TEXT_KINDS.has(kind) && 'text', PHOTO_KINDS.has(kind) && 'photo', kind !== 'media' && 'deco', kind !== 'media' && 'sound'].filter(Boolean);
/** 確認文字的頁：預告、標題、結尾（之後選聲音），懸念、獎項（不錄音） */
const TEXT_CONFIRM = new Set(['preview', 'title', 'ending', 'suspense', 'award']);
const short = (s, n) => (s && s.length > n ? `${s.slice(0, n - 1)}…` : s || '');

/**
 * 驚喜時刻的 LINE 一問一答。
 * 每一步都把狀態存進 sessions；任何時候傳「#驚喜」都會回到目前這一步。
 * 方法回傳要回覆的訊息陣列（由 bot 送出），回傳 null 表示這則訊息不歸它管。
 */
export class SurpriseFlow {
  constructor({ store, sessions, media, config, push, download, photos = () => null, music = null }) {
    this.store = store;
    this.photos = photos; // () => PhotoService（相簿可能還在建立索引）
    this.music = music;
    this.sessions = sessions;
    this.media = media;
    this.config = config;
    this.push = push; // async (userId, messages)
    this.download = download; // async (messageId) => { buffer, contentType }
  }

  active(userId) {
    const s = this.sessions.get(userId);
    return s && (s.flow === 'surprise' || s.flow === 'invite') ? s : null;
  }

  // ---------- 進入點 ----------

  start(user) {
    const s = this.active(user.id);
    if (s) return this.#prompt(user, s, '接著剛才的地方：');
    const upcoming = this.store.upcomingFor(user.id);
    if (upcoming.length) {
      const lines = upcoming.slice(0, 5).map((r) => {
        const later = this.store.pages(r.id).filter((p) => p.status === 'later').length;
        return `・${r.protagonist}的驚喜（${formatTime(r.scheduled_at)}）${later ? `，還有 ${later} 頁稍後再錄` : ''}`;
      });
      return [
        text(`已經排好的驚喜：\n${lines.join('\n')}\n要修改哪一個，還是準備新的？`, [
          ...upcoming.slice(0, 5).map((r) => ({ label: `修改${r.protagonist}的驚喜`, data: `f=edit&id=${r.id}` })),
          { label: '新的驚喜', data: 'f=fresh' },
        ]),
      ];
    }
    return this.#fresh(user);
  }

  #fresh(user) {
    const s = { flow: 'surprise', step: 'mode' };
    this.sessions.set(user.id, s);
    return this.#prompt(user, s, '來準備一份驚喜！');
  }

  async onText(user, input) {
    const s = this.active(user.id);
    if (!s) return null;
    const t = input.trim();
    if (t === '#取消') return this.#cancel(user, s);

    switch (s.step) {
      case 'mode': {
        if (/快速/.test(t)) return this.#pickMode(user, s, 'quick');
        if (/完整/.test(t)) return this.#pickMode(user, s, 'full');
        return this.#prompt(user, s, '請點下面的按鈕：');
      }
      case 'flow': {
        const key = FULL_FLOWS.find((k) => t.includes(FLOWS[k].name));
        if (!key) return this.#prompt(user, s, '請點下面的流程：');
        return this.#pickFlow(user, s, key);
      }
      case 'theme': {
        const key = THEMES[t];
        if (!key) return this.#prompt(user, s, '請點下面的主題：');
        s.templateKey = key;
        s.step = 'protagonist';
        return this.#save(user, s);
      }
      case 'protagonist': {
        s.ritualId = this.store.createDraft({
          templateKey: s.templateKey,
          flow: s.flowKey || 'classic',
          ownerId: user.id,
          ownerName: user.name,
          protagonist: t,
        });
        s.step = 'when';
        return this.#save(user, s);
      }
      case 'when': {
        const at = parseWhen(t);
        if (!at) {
          const past = /^(今天|今晚|今日)/.test(t) && parseWhen(t.replace(/^(今天|今日)/, '明天').replace(/^今晚/, '明晚'));
          return this.#prompt(user, s, past ? '這個時間今天已經過了，可以改說「明天…」或「2 小時後」。' : '看不太懂這個時間，');
        }
        this.store.setWhen(s.ritualId, at);
        if (s.inReview) return this.#review(user, s, `好的，改成 ${formatTime(at)} 播放。`);
        const lead = `好的，${formatTime(at)} 播放。`;
        const members = FLOWS[this.store.ritual(s.ritualId).flow]?.members;
        if (members) {
          s.step = members === 'family' ? 'members' : 'children';
          s.children = [];
          return this.#save(user, s, lead);
        }
        return this.#advance(user, s, lead);
      }
      case 'quick_words': {
        this.store.updatePage(s.pageId, { text: t, speaker: user.name });
        s.step = 'quick_rec';
        return this.#save(user, s);
      }
      case 'members':
      case 'children': {
        if (t === '好了' || t === '都不用') return this.#advance(user, s);
        const pool = s.step === 'members' ? this.config.familyMembers : this.config.children;
        if (pool.includes(t) && !s.children.includes(t)) {
          s.children.push(t);
          this.store.addChildPage(s.ritualId, t);
        }
        return this.#save(user, s, `已加入：${s.children.join('、') || '（還沒有）'}`);
      }
      case 'text_confirm': {
        // 預告、標題、結尾：打字就換掉畫面文字
        this.store.updatePage(s.pageId, { text: t });
        return this.#save(user, s, '已改好。');
      }
      case 'words_text': {
        const page = this.store.page(s.pageId);
        this.store.updatePage(s.pageId, { text: t, speaker: page.speaker || user.name });
        s.recorder = page.speaker || user.name;
        s.step = 'voice_audio';
        return this.#save(user, s);
      }
      case 'child_text': {
        this.store.updatePage(s.pageId, { text: t });
        s.step = 'voice_audio';
        return this.#save(user, s);
      }
      case 'voice_speaker': {
        if (t === '其他') return [text('請打出錄音的人的名字：')];
        s.recorder = t;
        s.step = 'voice_audio';
        return this.#save(user, s);
      }
      case 'clue_text': {
        this.store.updatePage(s.pageId, { text: t });
        return this.#done(user, s, s.pageId, '線索記下了。');
      }
      case 'photos':
      case 'timeline_photos':
      case 'reveal_media':
        if (t === '下一步') return this.#done(user, s, s.pageId);
        if (s.step === 'reveal_media') {
          this.store.updatePage(s.pageId, { text: t });
          return this.#save(user, s, '揭曉的文字改好了。');
        }
        return this.#prompt(user, s);
      default:
        return this.#prompt(user, s, '這一步請用下面的按鈕，或直接傳檔案：');
    }
  }

  async onPostback(user, p) {
    if (p.f === 'fresh') return this.#fresh(user);
    if (p.f === 'edit' || p.f === 'resume') {
      const r = this.store.ritual(Number(p.id));
      if (!r || r.owner_id !== user.id || !['draft', 'scheduled', 'due', 'waiting_tv'].includes(r.status)) {
        return [text('找不到這份驚喜，或它已經播過了。')];
      }
      const s = { flow: 'surprise', ritualId: r.id, templateKey: r.template_key };
      return this.#review(user, s);
    }
    if (p.f === 'invite') return this.#invite(user);

    const s = this.active(user.id);
    if (!s) return [text('這個按鈕已經過期了，傳「#驚喜」重新開始。')];
    const page = s.pageId ? this.store.page(s.pageId) : null;

    switch (p.f) {
      case 'cancel': {
        // 先確認，避免誤按把做了一半的驚喜刪掉
        const r = s.ritualId ? this.store.ritual(s.ritualId) : null;
        if (s.flow === 'invite') return this.#cancel(user, s);
        if (r && r.status !== 'draft') {
          return [
            text(`要取消整個「${r.protagonist}的驚喜」（${formatTime(r.scheduled_at)}）嗎？取消後電視就不會播。`, [
              { label: '確定取消這個驚喜', data: 'f=cancelyes' },
              { label: '只結束修改', data: 'f=cancelexit', display: '結束修改' },
              { label: '繼續修改', data: 'f=cancelno' },
            ]),
          ];
        }
        if (!r) return this.#cancel(user, s); // 還沒建立任何內容，直接取消
        return [
          text('確定要取消嗎？剛才設定的文字、錄音、照片都會刪掉。', [
            { label: '確定取消', data: 'f=cancelyes' },
            { label: '繼續設定', data: 'f=cancelno' },
          ]),
        ];
      }
      case 'cancelyes': {
        const r = s.ritualId ? this.store.ritual(s.ritualId) : null;
        this.sessions.clear(user.id);
        if (r) this.store.cancel(r.id, user.id);
        return [text(r && r.status !== 'draft' ? `已取消「${r.protagonist}的驚喜」，電視不會播。` : '好，已整個取消。想重新準備就傳「#驚喜」。')];
      }
      case 'cancelexit':
        this.sessions.clear(user.id);
        return [text('好，結束修改。剛才改好的地方都已經存好，驚喜會照時間播放。')];
      case 'cancelno':
        return s.step === 'review' ? this.#review(user, s, '好，繼續。') : this.#prompt(user, s, '好，繼續：');
      case 'mode':
        return this.#pickMode(user, s, p.v === 'quick' ? 'quick' : 'full');
      case 'flow':
        return FLOWS[p.v] ? this.#pickFlow(user, s, p.v) : this.#prompt(user, s);
      case 'rec':
        // 快速驚喜：一句話要不要錄
        if (p.v === 'yes') {
          s.recorder = user.name;
          s.step = 'voice_audio';
          return this.#save(user, s);
        }
        return this.#done(user, s, s.pageId);
      case 'fx':
        s.step = 'fx_page';
        return this.#save(user, s);
      case 'fxpage':
        s.fxPage = Number(p.id);
        s.step = 'fx_kind';
        return this.#save(user, s);
      case 'fxkind':
        s.fxKind = p.k;
        s.step = 'fx_value';
        return this.#save(user, s);
      case 'fxset': {
        const target = this.store.page(s.fxPage);
        if (!target || target.ritual_id !== s.ritualId) return this.#review(user, s);
        const all = p.all === '1' || s.fxAll;
        s.fxAll = false;
        const pages = all ? this.store.pages(s.ritualId).filter((x) => FX_KINDS_FOR(x.kind).includes(s.fxKind)) : [target];
        for (const x of pages) this.store.setPageFx(x.id, s.fxKind, p.v);
        const r = this.store.ritual(s.ritualId);
        const where = all ? '每一頁' : `「${pageLabel(target, r.flow, r.owner_name)}」`;
        return this.#review(user, s, `${where}的${FX_OPTIONS[s.fxKind].label}改成「${fxName(s.fxKind, p.v)}」。`);
      }
      case 'fxall':
        s.fxAll = true;
        return this.#save(user, s, '好，接下來選的音樂會套用到每一頁（影片、錄音頁除外）。');
      case 'fxback':
        s.fxAll = false;
        return this.#review(user, s);
      case 'clip': {
        // 畫面文字跟著錄音的台詞走，避免念的跟顯示的不一樣
        const clip = this.store.clip(Number(p.id));
        if (!clip) return this.#prompt(user, s, '找不到這段錄音。');
        const fields = { voice_clip_id: clip.id, status: 'done' };
        let lead = `好，用${clip.speaker}的錄音。`;
        if (clip.script && clip.script !== page.text) {
          fields.text = clip.script;
          lead += `\n畫面文字也改成錄音的台詞：「${clip.script}」`;
        }
        this.store.updatePage(s.pageId, fields);
        s.prevClip = null;
        return this.#advance(user, s, lead);
      }
      case 'textok':
        // 確認文字，接著處理聲音（懸念、獎項不錄音，配鼓聲與掌聲）
        if (['suspense', 'award'].includes(page.kind)) return this.#done(user, s, page.id);
        if (['preview', 'title', 'ending'].includes(page.kind)) s.step = 'voice_choose';
        else if (page.kind === 'child' && !page.recorder) s.step = 'child_who';
        else {
          s.recorder = page.kind === 'child' ? page.recorder : page.speaker || user.name;
          s.step = 'voice_audio';
        }
        return this.#save(user, s);
      case 'edittext':
        s.step = { words: 'words_text', child: 'child_text', clue: 'clue_text' }[page.kind] || 'text_confirm';
        return this.#save(user, s);
      case 'droppage':
        this.store.updatePage(s.pageId, { status: 'skipped', voice_clip_id: null });
        s.prevClip = null;
        return this.#advance(user, s, '這一頁拿掉了。');
      case 'keepclip':
        this.store.updatePage(s.pageId, { voice_clip_id: s.prevClip, status: 'done' });
        s.prevClip = null;
        return this.#advance(user, s, '好，保留原本的錄音。');
      case 'confirm':
        return this.#finish(user, s);
      case 'edittime':
        s.step = 'when';
        s.inReview = true;
        return this.#save(user, s);
      case 'editpage': {
        const target = this.store.page(Number(p.id));
        if (!target || target.ritual_id !== s.ritualId) return this.#review(user, s);
        s.prevClip = target.voice_clip_id || null;
        this.store.updatePage(target.id, { status: 'pending', voice_clip_id: null });
        s.editing = target.id;
        return this.#advance(user, s);
      }
      case 'new':
        s.step = 'voice_speaker';
        return this.#save(user, s);
      case 'skip':
        // 有文字的頁略過錄音＝只顯示文字；其他頁整頁略過
        this.store.updatePage(s.pageId, { status: page?.text ? 'done' : 'skipped' });
        s.prevClip = null;
        return this.#advance(user, s);
      case 'later':
        this.store.updatePage(s.pageId, { status: 'later' });
        return this.#advance(user, s, '好，這頁先放著，之後傳「#驚喜」可以回來錄。');
      case 'who': {
        // 孩子那頁：孩子本人或爸媽代念
        s.recorder = p.v;
        this.store.updatePage(s.pageId, { recorder: p.v });
        s.step = 'child_text';
        return this.#save(user, s);
      }
      case 'delmedia': {
        // 照片、影片傳錯了可以拿掉
        const gone = this.store.removePageMedia(s.pageId, Number(p.i));
        if (gone?.file) this.media.remove(gone.file);
        return this.#prompt(user, s, gone ? '拿掉了。' : '');
      }
      case 'use':
        this.store.updatePage(s.pageId, { voice_clip_id: s.lastClip, status: 'done' });
        s.lastClip = null;
        s.prevClip = null;
        return this.#done(user, s, s.pageId, '好，用這段。');
      case 'redo': {
        const c = this.store.deleteClip(s.lastClip);
        if (c) this.media.remove(c.file);
        s.lastClip = null;
        s.step = 'voice_audio';
        return this.#save(user, s);
      }
      default:
        return this.#prompt(user, s);
    }
  }

  async onAudio(user, { messageId, duration }) {
    const s = this.active(user.id);
    if (!s || s.step !== 'voice_audio') return null;
    const page = this.store.page(s.pageId);
    const r = this.store.ritual(s.ritualId);
    const { buffer, contentType } = await this.download(messageId);
    const file = this.media.save(buffer, contentType || 'audio/m4a', 'voice');
    s.lastClip = this.store.addClip({
      purpose: page.kind,
      script: page.text,
      speaker: s.recorder || user.name,
      templateKey: r.template_key,
      protagonist: r.protagonist,
      file,
      durationMs: duration,
    });
    s.step = 'voice_confirm';
    this.sessions.set(user.id, s);
    const sec = duration ? `（${Math.round(duration / 1000)} 秒）` : '';
    return [
      text(`收到 ${s.recorder || user.name} 的錄音${sec}。`, [
        { label: '用這段', data: 'f=use' },
        { label: '重錄', data: 'f=redo' },
      ]),
    ];
  }

  async onImage(user, messageId) {
    const s = this.active(user.id);
    if (!s || !['photos', 'timeline_photos', 'reveal_media'].includes(s.step)) return null;
    const { buffer, contentType } = await this.download(messageId);
    const file = this.media.save(buffer, contentType || 'image/jpeg', 'surprise');
    const n = this.store.addPageMedia(s.pageId, { file });
    return [
      text(`已加入第 ${n} 張照片。還有就繼續傳，好了按「下一步」。`, [
        { label: '下一步', text: '下一步' },
        { label: '拿掉剛剛那張', data: `f=delmedia&i=${n - 1}` },
      ]),
    ];
  }

  async onVideo(user, messageId, kind = 'video') {
    const s = this.active(user.id);
    if (!s || !(s.step === 'media' || (s.step === 'reveal_media' && kind === 'video'))) return null;
    const { buffer, contentType } = await this.download(messageId);
    const file = this.media.save(buffer, contentType || (kind === 'video' ? 'video/mp4' : 'audio/m4a'), 'surprise');
    this.store.addPageMedia(s.pageId, { file, type: kind });
    if (s.step === 'reveal_media') return this.#prompt(user, s, '影片收到了，揭曉時會播放。');
    this.store.updatePage(s.pageId, { speaker: user.name });
    return this.#done(user, s, s.pageId, '收到，已加進驚喜。');
  }

  // ---------- 內部 ----------

  #pickMode(user, s, mode) {
    if (mode === 'quick') {
      s.flowKey = 'quick';
      s.step = 'theme';
      return this.#save(user, s, '⚡ 快速驚喜：問 4 件事就好。');
    }
    s.step = 'flow';
    return this.#save(user, s);
  }

  #pickFlow(user, s, key) {
    s.flowKey = key;
    s.step = 'theme';
    return this.#save(user, s, `${FLOWS[key].icon} ${FLOWS[key].name}`);
  }

  #save(user, s, lead = '') {
    this.sessions.set(user.id, s);
    return this.#prompt(user, s, lead);
  }

  #done(user, s, pageId, lead = '') {
    this.store.updatePage(pageId, { status: 'done' });
    return this.#advance(user, s, lead);
  }

  /** 前往下一個還沒處理的頁；全部處理完就排程 */
  #advance(user, s, lead = '') {
    if (s.flow === 'invite') {
      this.sessions.clear(user.id);
      return [text(`${lead}謝謝！你的那頁已經加進驚喜了。`.trim())];
    }
    const page = this.store.nextOpenPage(s.ritualId, 'pending');
    if (!page) return this.#review(user, s, lead);
    const r = this.store.ritual(s.ritualId);
    s.pageId = page.id;
    s.recorder = page.recorder || (page.kind === 'words' ? page.speaker : null);
    if (TEXT_CONFIRM.has(page.kind)) s.step = 'text_confirm';
    else if (page.kind === 'montage') s.step = 'photos';
    else if (page.kind === 'timeline') s.step = 'timeline_photos';
    else if (page.kind === 'reveal') s.step = 'reveal_media';
    else if (page.kind === 'clue') s.step = 'clue_text';
    else if (page.kind === 'media') s.step = 'media';
    else if (page.kind === 'words') {
      if (r.flow === 'quick') s.step = page.text && s.editing !== page.id ? 'quick_rec' : 'quick_words';
      else s.step = page.text && s.editing !== page.id ? 'voice_audio' : 'words_text';
    } else if (page.kind === 'child') {
      // 家人接力裡自己那一頁：不用問誰錄
      if (page.speaker === user.name && !page.recorder) {
        this.store.updatePage(page.id, { recorder: user.name });
        s.recorder = user.name;
      }
      if (s.editing === page.id) s.step = 'child_text';
      else if (page.text) s.step = 'voice_audio';
      else s.step = s.recorder ? 'child_text' : 'child_who';
    }
    return this.#save(user, s, lead);
  }

  /** 排程前的總覽：每頁的文字、錄音與效果一目了然，點哪頁就改哪頁 */
  #review(user, s, lead = '') {
    s.step = 'review';
    s.inReview = false;
    s.editing = null;
    s.pageId = null;
    this.sessions.set(user.id, s);
    const r = this.store.ritual(s.ritualId);
    const pages = this.store.pages(r.id);
    const f = FLOWS[r.flow] || FLOWS.classic;
    const lines = [`${f.icon} ${f.name}`];
    const quick = [{ label: '確認，就這樣', data: 'f=confirm', display: '確認' }];
    if (r.scheduled_at) lines.push(`播放時間：${formatTime(r.scheduled_at)}`);
    quick.push({ label: '改播放時間', data: 'f=edittime' });
    quick.push({ label: '改特效或音樂', data: 'f=fx', display: '改特效或音樂' });
    let n = 0;
    for (const p of pages) {
      n++;
      const label = pageLabel(p, r.flow, r.owner_name);
      let desc;
      if (p.status === 'skipped') desc = '（拿掉了）';
      else if (p.status === 'invited') desc = '（等對方回覆）';
      else if (p.kind === 'montage' || p.kind === 'timeline' || p.kind === 'reveal') desc = this.#photoDesc(r, p);
      else if (p.kind === 'media') {
        const m = JSON.parse(p.media || '[]').length;
        desc = m ? `${m} 段` : '（沒有）';
      } else if (p.kind === 'clue' || p.kind === 'suspense' || p.kind === 'award') {
        desc = `「${short(p.text || '', 24)}」`;
      } else {
        const clip = p.voice_clip_id ? this.store.clip(p.voice_clip_id) : null;
        const voice = clip ? `🎙${clip.speaker}` : p.status === 'later' ? '🎙稍後再錄' : '（只顯示文字）';
        desc = `「${short(p.text || '', 24)}」${voice}`;
      }
      lines.push(`${n}. ${label}：${desc}`);
      if (p.status !== 'skipped' && p.status !== 'invited' && p.kind !== 'media') lines.push(`　${this.#fxDesc(r, p)}`);
      if (p.status !== 'invited' && quick.length < 13) quick.push({ label: `改第${n}頁 ${short(label, 8)}`, data: `f=editpage&id=${p.id}`, display: `改第${n}頁` });
    }
    return withCancel([text([lead, '請確認每一頁的內容：', ...lines].filter(Boolean).join('\n'), quick)]);
  }

  /** 照片類的頁：誠實說明會放哪些照片 */
  #photoDesc(r, p) {
    const media = JSON.parse(p.media || '[]');
    const mine = media.filter((m) => m.type !== 'video').length;
    const video = media.some((m) => m.type === 'video');
    if (p.kind === 'timeline') {
      const auto = this.photos()?.onThisDay(r.scheduled_at || Date.now()) || [];
      const years = [...new Set(auto.map((x) => x.year))];
      const parts = [];
      if (auto.length) parts.push(`往年同一天 ${auto.length} 張（${years[0]}–${years.at(-1)}）`);
      if (mine) parts.push(`你傳的 ${mine} 張`);
      return parts.join('＋') || '（沒有照片，這頁會略過）';
    }
    if (p.kind === 'reveal') {
      const parts = [`「${short(p.text || '', 16)}」`];
      if (mine) parts.push(`${mine} 張照片`);
      if (video) parts.push('影片');
      return parts.join('＋');
    }
    const auto = r.protagonist ? this.photos()?.byPerson(r.protagonist, 12).length || 0 : 0;
    const parts = [];
    if (auto) parts.push(`相簿裡${r.protagonist}的照片 ${auto} 張`);
    if (mine) parts.push(`你傳的 ${mine} 張`);
    return parts.join('＋') || '（沒有照片，這頁會略過）';
  }

  #fxDesc(r, p) {
    const fx = pageFx(p, r.flow, r.template_key);
    const icons = { text: '✨', photo: '🖼', deco: '🎉', sound: '🎵' };
    return FX_KINDS_FOR(p.kind)
      .filter((k) => fx[k] && !(k === 'deco' && fx[k] === 'none') && !(k === 'sound' && fx[k] === 'none'))
      .map((k) => `${icons[k]}${fxName(k, fx[k])}`)
      .join(' ');
  }

  #finish(user, s, lead = '') {
    const r = this.store.ritual(s.ritualId);
    const at = Math.max(r.scheduled_at || 0, Date.now() + 60e3);
    this.store.schedule(r.id, at);
    this.sessions.clear(user.id);
    const missing = this.store.missingVoicePages(r.id);
    const fresh = this.store.ritual(r.id);
    const f = FLOWS[r.flow] || FLOWS.classic;
    const lines = [`${lead}設定完成！${f.icon} ${f.name}，${formatTime(at)} 在電視上播放。`.trim()];
    if (missing.length) {
      const names = missing.map((p) => (p.kind === 'child' ? `${p.speaker}的話` : PAGE_LABEL[p.kind])).join('、');
      lines.push(`還沒錄音：${names}。沒錄的頁只顯示文字；播放前 1 小時會再提醒。`);
    }
    if (this.config.publicBaseUrl) lines.push(`手機預覽：${this.config.publicBaseUrl}/m/${fresh.preview_token}/`);
    return [text(lines.join('\n'), [{ label: '取消這個驚喜', data: `a=cancel&id=${r.id}`, display: '取消驚喜' }])];
  }

  #cancel(user, s) {
    this.sessions.clear(user.id);
    if (s.flow === 'invite') {
      this.store.updatePage(s.pageId, { status: 'skipped' });
      return [text('好，這次不寫。')];
    }
    if (s.flow === 'surprise' && s.ritualId) {
      const r = this.store.ritual(s.ritualId);
      if (r?.status === 'draft') this.store.cancel(r.id, user.id);
      else return [text('先停在這裡，已排好的驚喜不受影響。要取消它請傳「#看板」。')];
    }
    return [text('好，已取消。')];
  }

  async #invite(user) {
    const s = this.active(user.id);
    const partner = this.config.line.family.find((f) => f.userId !== user.id);
    if (!s || !partner) return [text('找不到可以邀請的家人。')];
    if (this.active(partner.userId)) return this.#prompt(user, s, `${partner.name}正在設定別的東西，晚點再邀請。`);
    const r = this.store.ritual(s.ritualId);
    const pageId = this.store.addPageBeforeMedia(r.id, 'words', partner.name);
    this.store.updatePage(pageId, { status: 'invited' }); // 由另一半自己填，不出現在發起者的流程
    this.sessions.set(partner.userId, { flow: 'invite', ritualId: r.id, pageId, step: 'words_text' });
    await this.push(partner.userId, [
      text(`${user.name}邀請你在「${r.protagonist}的驚喜」寫一頁。直接回覆你想對${r.protagonist}說的話就好，播放前${r.protagonist}看不到。`, [
        { label: '這次不寫', text: '#取消' },
      ]),
    ]);
    return this.#prompt(user, s, `已邀請${partner.name}。`);
  }

  /** 依目前這一步送出提示與按鈕 */
  /** 每一步都附上「✕ 取消」，不管走到哪都能整個取消 */
  #prompt(user, s, lead = '') {
    return withCancel(this.#ask(user, s, lead));
  }

  #ask(user, s, lead = '') {
    const L = (t) => [lead, t].filter(Boolean).join('\n');
    const r = s.ritualId ? this.store.ritual(s.ritualId) : null;
    const page = s.pageId ? this.store.page(s.pageId) : null;
    const who = r?.protagonist || '';
    const members = this.config.familyMembers;
    const parents = this.config.line.family.map((f) => f.name);

    switch (s.step) {
      case 'mode':
        return [
          text(L('要準備哪一種？\n⚡ 快速驚喜：主題、主角、時間、一句話，1 分鐘設定完，特效音樂自動配好。\n🎬 完整流程：選播放流程，每一頁的文字、錄音、照片、特效都可以調。'), [
            { label: '⚡ 快速驚喜', data: 'f=mode&v=quick', display: '快速驚喜' },
            { label: '🎬 完整流程', data: 'f=mode&v=full', display: '完整流程' },
          ]),
        ];
      case 'flow':
        return [
          text(
            L(['選一種播放流程：', ...FULL_FLOWS.map((k) => `${FLOWS[k].icon} ${FLOWS[k].name}：${FLOWS[k].desc}`)].join('\n')),
            FULL_FLOWS.map((k) => ({ label: `${FLOWS[k].icon} ${FLOWS[k].name}`, data: `f=flow&v=${k}`, display: FLOWS[k].name })),
          ),
        ];
      case 'theme':
        return [text(L('這是什麼樣的驚喜？'), Object.keys(THEMES).map((k) => ({ label: k })))];
      case 'protagonist':
        return [text(L('主角是誰？點名字，或直接打字。'), members.map((m) => ({ label: m })))];
      case 'when':
        return [text(L('什麼時候在電視上播放？\n例如「今晚 8 點」「2 小時後」「12/5 20:00」'))];
      case 'quick_words':
        return [text(L(`想對${who || '主角'}說的一句話？直接打字，這就是畫面上顯示的文字。`))];
      case 'quick_rec':
        return [
          text(L(`畫面會顯示：「${page.text}」\n要不要也錄成你的聲音？`), [
            { label: '要，我來錄', data: 'f=rec&v=yes' },
            { label: '不用，顯示文字就好', data: 'f=rec&v=no', display: '不用錄' },
          ]),
        ];
      case 'members': {
        const pool = this.config.familyMembers.filter((c) => c !== who && !s.children?.includes(c));
        return [
          text(L(`家人接力：誰要對${who}說一段話？依點的順序播放，好了按「好了」。\n已加入：${s.children?.join('→') || '（還沒有）'}`), [
            ...pool.slice(0, 12).map((c) => ({ label: c })),
            { label: s.children?.length ? '好了' : '都不用', text: s.children?.length ? '好了' : '都不用' },
          ]),
        ];
      }
      case 'children': {
        const kids = this.config.children.filter((c) => c !== who && !s.children?.includes(c));
        return [
          text(L('哪些孩子要說一段話？點名字加入，好了按「好了」。'), [
            ...kids.map((c) => ({ label: c })),
            { label: s.children?.length ? '好了' : '都不用', text: s.children?.length ? '好了' : '都不用' },
          ]),
        ];
      }
      case 'text_confirm': {
        const hint = page.kind === 'award' ? '\n（這是獎項名稱，會印在獎狀上）' : page.kind === 'suspense' ? '\n（配鼓聲，製造懸念）' : '';
        return [
          text(L(`【${pageLabel(page, r.flow, r.owner_name)}】畫面會顯示：\n「${page.text || ''}」${hint}\n可以直接用，或打字換成你要的文字。`), [
            { label: '用這段文字', data: 'f=textok' },
            { label: '拿掉這一頁', data: 'f=droppage' },
          ]),
        ];
      }
      case 'clue_text': {
        const n = this.store.pages(r.id).filter((x) => x.kind === 'clue' && x.ord <= page.ord).length;
        const quick = [];
        if (page.text && !/：$/.test(page.text)) quick.push({ label: '文字不變', data: 'f=skip' });
        quick.push({ label: '拿掉這個線索', data: 'f=droppage' });
        return [
          text(L(`【線索 ${n}】請打出第 ${n} 個線索，例如「去看看冰箱最上層」「它藏在會發出聲音的地方」。\n播放時會停在這頁，按 OK 才看下一個。${page.text && !/：$/.test(page.text) ? `\n目前：「${page.text}」` : ''}`), quick),
        ];
      }
      case 'reveal_media': {
        const m = JSON.parse(page.media || '[]');
        const quick = [{ label: '下一步', text: '下一步' }];
        if (m.length) quick.push({ label: '拿掉最後一個', data: `f=delmedia&i=${m.length - 1}` });
        return [
          text(L(`【揭曉】畫面會顯示：「${page.text}」，打字可以換掉。\n接著傳答案的照片或影片（例如禮物、要去的地方），目前 ${m.length} 個；好了按「下一步」。`), quick),
        ];
      }
      case 'timeline_photos': {
        const auto = this.photos()?.onThisDay(r.scheduled_at || Date.now()) || [];
        const md = new Intl.DateTimeFormat('zh-TW', { month: 'numeric', day: 'numeric', timeZone: 'Asia/Taipei' }).format(new Date(r.scheduled_at || Date.now()));
        const years = [...new Set(auto.map((x) => x.year))];
        const found = auto.length
          ? `相簿裡找到往年 ${md} 拍的照片 ${auto.length} 張（${years.join('、')}），會依年份倒帶播放。`
          : `相簿裡往年 ${md} 沒有照片。`;
        const mine = JSON.parse(page.media || '[]').length;
        return [
          text(L(`【時光機】${found}\n也可以傳照片加在最後${mine ? `（已傳 ${mine} 張）` : ''}；${auto.length || mine ? '好了按「下一步」。' : '不傳的話這頁會略過。'}`), [
            { label: '下一步', text: '下一步' },
          ]),
        ];
      }
      case 'fx_page': {
        const pages = this.store.pages(r.id).filter((x) => x.status !== 'skipped' && x.status !== 'invited' && x.kind !== 'media');
        return [
          text(L('要改哪一頁的特效或音樂？'), [
            ...pages.slice(0, 12).map((x, i) => ({ label: `${i + 1}. ${short(pageLabel(x, r.flow, r.owner_name), 14)}`, data: `f=fxpage&id=${x.id}`, display: pageLabel(x, r.flow, r.owner_name) })),
            { label: '回總覽', data: 'f=fxback' },
          ]),
        ];
      }
      case 'fx_kind': {
        const target = this.store.page(s.fxPage);
        const fx = pageFx(target, r.flow, r.template_key);
        const kinds = FX_KINDS_FOR(target.kind);
        return [
          text(
            L([`【${pageLabel(target, r.flow, r.owner_name)}】目前：`, ...kinds.map((k) => `${FX_OPTIONS[k].label}：${fxName(k, fx[k]) || '無'}`), '要改哪一項？'].join('\n')),
            [...kinds.map((k) => ({ label: FX_OPTIONS[k].label, data: `f=fxkind&k=${k}` })), { label: '回總覽', data: 'f=fxback' }],
          ),
        ];
      }
      case 'fx_value': {
        const target = this.store.page(s.fxPage);
        const k = s.fxKind;
        const opts = Object.entries(FX_OPTIONS[k].options).map(([v, name]) => ({ label: name, data: `f=fxset&v=${v}` }));
        let extra = '';
        if (k === 'sound') {
          const mine = this.music?.list() || [];
          for (const f of mine.slice(0, Math.max(0, 11 - opts.length))) opts.push({ label: short(`🎵${f.replace(/\.[^.]+$/, '')}`, 20), data: `f=fxset&v=${encodeURIComponent(`mp3:${f}`)}`, display: f });
          extra = mine.length
            ? '\n🎵 開頭的是 NAS「music」資料夾裡你自己的音樂。'
            : '\n想用自己的音樂：把 MP3 放進 NAS 的 docker/family-board/data/music 資料夾，就會出現在這裡。';
          if (!s.fxAll) opts.push({ label: '整份都用同一首', data: 'f=fxall', display: '整份都用同一首' });
        }
        if (k === 'text') extra = '\n淡入、逐句亮起適合長句；打字機、逐字彈跳、放大登場、霓虹閃爍適合短句；手寫描繪適合溫馨的話。';
        return [text(L(`【${pageLabel(target, r.flow, r.owner_name)}】${FX_OPTIONS[k].label}要換成？${extra}`), opts.slice(0, 13))];
      }
      case 'voice_choose': {
        const clips = this.store.matchingClips({ purpose: page.kind, templateKey: r.template_key, protagonist: who, limit: 7 });
        const quick = [];
        if (s.prevClip) quick.push({ label: '保留原本錄音', data: 'f=keepclip' });
        return [
          text(L(`【${PAGE_LABEL[page.kind]}】畫面文字：「${page.text}」\n新錄一段，或選聲音庫的錄音（選了之後畫面文字會改成那段錄音的台詞）。`), [
            ...quick,
            { label: '新錄一段', data: 'f=new' },
            ...clips.map((c) => ({ label: `${c.speaker}・${short(c.script, 12)}`, data: `f=clip&id=${c.id}`, display: `用${c.speaker}的錄音` })),
            { label: '不錄，只顯示文字', data: 'f=skip' },
            { label: '改文字', data: 'f=edittext' },
          ]),
        ];
      }
      case 'voice_speaker':
        return [text(L('這段是誰的聲音？'), [...members.map((m) => ({ label: m })), { label: '其他' }])];
      case 'voice_audio': {
        const recorder = s.recorder || user.name;
        const script = page.text ? `「${page.text}」` : '';
        const isChild = page.kind === 'child';
        const prompt = isChild && recorder !== user.name ? `請找${recorder}錄：${script}` : `請${recorder}念：${script}`;
        const quick = [];
        if (s.prevClip) quick.push({ label: '保留原本錄音', data: 'f=keepclip' });
        quick.push(isChild ? { label: '稍後再錄', data: 'f=later' } : { label: '不錄，只顯示文字', data: 'f=skip' });
        quick.push({ label: '改文字', data: 'f=edittext' });
        return [text(L(`${prompt}\n（畫面會顯示同樣的文字）\n錄好直接傳 LINE 語音訊息（轉傳別人錄好的也可以）。`), quick)];
      }
      case 'voice_confirm':
        return [text(L('要用剛剛這段嗎？'), [{ label: '用這段', data: 'f=use' }, { label: '重錄', data: 'f=redo' }])];
      case 'photos': {
        const auto = who ? this.photos()?.byPerson(who, 12).length || 0 : 0;
        const mine = JSON.parse(page.media || '[]').length;
        const label = pageLabel(page, r.flow, r.owner_name);
        const found = auto ? `會自動放入相簿裡標記為「${who}」的照片 ${auto} 張。也可以再傳照片加進來` : `相簿裡沒有標記「${who}」的人物照片，請傳照片進來${label === '大合照' ? '（例如全家福）' : ''}`;
        const quick = [{ label: '下一步', text: '下一步' }];
        if (mine) quick.push({ label: '拿掉最後一張', data: `f=delmedia&i=${mine - 1}` });
        return [text(L(`【${label}】${found}${mine ? `（已傳 ${mine} 張）` : ''}；${auto || mine ? '好了按「下一步」。' : '不傳的話這頁會略過。'}`), quick)];
      }
      case 'words_text': {
        const quick = [{ label: '略過', data: 'f=skip' }];
        if (s.flow === 'surprise' && this.config.line.family.length > 1) {
          const partner = this.config.line.family.find((f) => f.userId !== user.id);
          if (partner) quick.push({ label: `邀請${partner.name}也寫一頁`, data: 'f=invite' });
        }
        if (page.text) quick.unshift({ label: '文字不變', data: 'f=textok' });
        const now = page.text ? `\n目前：「${page.text}」，打字就會換掉。` : '';
        return [text(L(`【${pageLabel(page, r.flow, user.name)}】請打出想對${who || '主角'}說的話，這就是畫面上顯示的文字。${now}`), quick)];
      }
      case 'child_who':
        return [
          text(L(`【${page.speaker}的話】這頁要誰錄？`), [
            { label: `${page.speaker}本人`, data: `f=who&v=${encodeURIComponent(page.speaker)}` },
            ...parents.map((n) => ({ label: `${n}代念`, data: `f=who&v=${encodeURIComponent(n)}` })),
            { label: '稍後再錄', data: 'f=later' },
          ]),
        ];
      case 'child_text': {
        const quick = [];
        if (page.text) quick.push({ label: '文字不變', data: 'f=textok' });
        quick.push({ label: '稍後再錄', data: 'f=later' });
        const now = page.text ? `\n目前：「${page.text}」，打字就會換掉。` : '';
        return [text(L(`請先問${page.speaker}想對${who}說什麼，打成文字，這就是畫面上顯示的文字。${now}`), quick)];
      }
      case 'review':
        return this.#review(user, s, lead);
      case 'media':
        return [text(L('【錄音或影片】要加一段影片或錄音嗎？直接傳，或按「略過」。'), [{ label: '略過', data: 'f=skip' }])];
      default:
        return [text(L('傳「#驚喜」繼續。'))];
    }
  }
}

export { REUSABLE_VOICE };

/** 在最後一則訊息的按鈕最後加上「✕ 取消」（LINE 最多 13 個按鈕） */
function withCancel(messages) {
  const msg = messages.at(-1);
  if (!msg || msg.type !== 'text') return messages;
  const cancel = { type: 'action', action: { type: 'postback', label: '✕ 取消', data: 'f=cancel', displayText: '取消' } };
  const items = msg.quickReply?.items || [];
  msg.quickReply = { items: [...items.slice(0, 12), cancel] };
  return messages;
}
