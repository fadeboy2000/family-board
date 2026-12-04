import { text } from './client.js';
import { PAGE_LABEL, REUSABLE_VOICE } from '../surprise/templates.js';
import { parseWhen, formatTime } from '../time.js';

const THEMES = { 生日: 'birthday', 表揚: 'praise', 紀念日: 'anniversary', 自訂: 'custom' };
const short = (s, n) => (s && s.length > n ? `${s.slice(0, n - 1)}…` : s || '');

/**
 * 驚喜時刻的 LINE 一問一答。
 * 每一步都把狀態存進 sessions；任何時候傳「#驚喜」都會回到目前這一步。
 * 方法回傳要回覆的訊息陣列（由 bot 送出），回傳 null 表示這則訊息不歸它管。
 */
export class SurpriseFlow {
  constructor({ store, sessions, media, config, push, download }) {
    this.store = store;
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
    const s = { flow: 'surprise', step: 'theme' };
    this.sessions.set(user.id, s);
    return this.#prompt(user, s, '來準備一份驚喜！');
  }

  async onText(user, input) {
    const s = this.active(user.id);
    if (!s) return null;
    const t = input.trim();
    if (t === '#取消') return this.#cancel(user, s);

    switch (s.step) {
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
        s.step = 'children';
        s.children = [];
        return this.#save(user, s, `好的，${formatTime(at)} 播放。`);
      }
      case 'children': {
        if (t === '好了' || t === '都不用') return this.#advance(user, s);
        if (this.config.children.includes(t) && !s.children.includes(t)) {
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
      case 'photos':
        if (t === '下一步') return this.#done(user, s, s.pageId);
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
        // 確認文字，接著處理聲音
        if (['preview', 'title', 'ending'].includes(page.kind)) s.step = 'voice_choose';
        else if (page.kind === 'child' && !page.recorder) s.step = 'child_who';
        else {
          s.recorder = page.kind === 'child' ? page.recorder : page.speaker || user.name;
          s.step = 'voice_audio';
        }
        return this.#save(user, s);
      case 'edittext':
        s.step = page.kind === 'words' ? 'words_text' : page.kind === 'child' ? 'child_text' : 'text_confirm';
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
    if (!s || s.step !== 'photos') return null;
    const { buffer, contentType } = await this.download(messageId);
    const file = this.media.save(buffer, contentType || 'image/jpeg', 'surprise');
    const n = this.store.addPageMedia(s.pageId, { file });
    return [text(`已加入第 ${n} 張照片。還有就繼續傳，好了按「下一步」。`, [{ label: '下一步', text: '下一步' }])];
  }

  async onVideo(user, messageId, kind = 'video') {
    const s = this.active(user.id);
    if (!s || s.step !== 'media') return null;
    const { buffer, contentType } = await this.download(messageId);
    const file = this.media.save(buffer, contentType || (kind === 'video' ? 'video/mp4' : 'audio/m4a'), 'surprise');
    this.store.addPageMedia(s.pageId, { file, type: kind });
    this.store.updatePage(s.pageId, { speaker: user.name });
    return this.#done(user, s, s.pageId, '收到，已加進驚喜。');
  }

  // ---------- 內部 ----------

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
    s.pageId = page.id;
    s.recorder = page.recorder || (page.kind === 'words' ? page.speaker : null);
    if (['preview', 'title', 'ending'].includes(page.kind)) s.step = 'text_confirm';
    else if (page.kind === 'montage') s.step = 'photos';
    else if (page.kind === 'media') s.step = 'media';
    else if (page.kind === 'words') s.step = page.text && s.editing !== page.id ? 'voice_audio' : 'words_text';
    else if (page.kind === 'child') {
      if (s.editing === page.id) s.step = 'child_text';
      else s.step = page.text ? 'voice_audio' : 'child_who';
    }
    return this.#save(user, s, lead);
  }

  /** 排程前的總覽：每頁的文字與錄音一目了然，點哪頁就改哪頁 */
  #review(user, s, lead = '') {
    s.step = 'review';
    s.inReview = false;
    s.editing = null;
    s.pageId = null;
    this.sessions.set(user.id, s);
    const r = this.store.ritual(s.ritualId);
    const pages = this.store.pages(r.id);
    const lines = [];
    const quick = [{ label: '確認，就這樣', data: 'f=confirm', display: '確認' }];
    if (r.scheduled_at) lines.push(`播放時間：${formatTime(r.scheduled_at)}`);
    quick.push({ label: '改播放時間', data: 'f=edittime' });
    let n = 0;
    for (const p of pages) {
      n++;
      const label = p.kind === 'child' ? `${p.speaker}的話` : p.kind === 'words' && p.speaker && p.speaker !== user.name ? `${p.speaker}的話` : PAGE_LABEL[p.kind];
      let desc;
      if (p.status === 'skipped') desc = '（拿掉了）';
      else if (p.status === 'invited') desc = '（等對方回覆）';
      else if (p.kind === 'montage') {
        const extra = JSON.parse(p.media || '[]').length;
        desc = `自動放入${r.protagonist}的照片${extra ? `＋你傳的 ${extra} 張` : ''}`;
      } else if (p.kind === 'media') {
        const m = JSON.parse(p.media || '[]').length;
        desc = m ? `${m} 段` : '（沒有）';
      } else {
        const clip = p.voice_clip_id ? this.store.clip(p.voice_clip_id) : null;
        const voice = clip ? `🎙${clip.speaker}` : p.status === 'later' ? '🎙稍後再錄' : '（只顯示文字）';
        desc = `「${short(p.text || '', 24)}」${voice}`;
      }
      lines.push(`${n}. ${label}：${desc}`);
      if (p.status !== 'invited' && quick.length < 13) quick.push({ label: `改第${n}頁 ${short(label, 8)}`, data: `f=editpage&id=${p.id}`, display: `改第${n}頁` });
    }
    return [text([lead, '請確認每一頁的內容：', ...lines].filter(Boolean).join('\n'), quick)];
  }

  #finish(user, s, lead = '') {
    const r = this.store.ritual(s.ritualId);
    const at = Math.max(r.scheduled_at || 0, Date.now() + 60e3);
    this.store.schedule(r.id, at);
    this.sessions.clear(user.id);
    const missing = this.store.missingVoicePages(r.id);
    const fresh = this.store.ritual(r.id);
    const lines = [`${lead}設定完成！${formatTime(at)} 在電視上播放。`.trim()];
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
  #prompt(user, s, lead = '') {
    const L = (t) => [lead, t].filter(Boolean).join('\n');
    const r = s.ritualId ? this.store.ritual(s.ritualId) : null;
    const page = s.pageId ? this.store.page(s.pageId) : null;
    const who = r?.protagonist || '';
    const members = this.config.familyMembers;
    const parents = this.config.line.family.map((f) => f.name);

    switch (s.step) {
      case 'theme':
        return [text(L('這是什麼樣的驚喜？'), Object.keys(THEMES).map((k) => ({ label: k })))];
      case 'protagonist':
        return [text(L('主角是誰？點名字，或直接打字。'), members.map((m) => ({ label: m })))];
      case 'when':
        return [text(L('什麼時候在電視上播放？\n例如「今晚 8 點」「2 小時後」「12/5 20:00」'))];
      case 'children': {
        const kids = this.config.children.filter((c) => c !== who && !s.children?.includes(c));
        return [
          text(L('哪些孩子要說一段話？點名字加入，好了按「好了」。'), [
            ...kids.map((c) => ({ label: c })),
            { label: s.children?.length ? '好了' : '都不用', text: s.children?.length ? '好了' : '都不用' },
          ]),
        ];
      }
      case 'text_confirm':
        return [
          text(L(`【${PAGE_LABEL[page.kind]}】畫面會顯示：\n「${page.text || ''}」\n可以直接用，或打字換成你要的文字。`), [
            { label: '用這段文字', data: 'f=textok' },
            { label: '拿掉這一頁', data: 'f=droppage' },
          ]),
        ];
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
      case 'photos':
        return [
          text(L(`【照片】會自動放入${who}的人物相簿照片。也可以現在傳照片進來，好了按「下一步」。`), [
            { label: '下一步', text: '下一步' },
          ]),
        ];
      case 'words_text': {
        const quick = [{ label: '略過', data: 'f=skip' }];
        if (s.flow === 'surprise' && this.config.line.family.length > 1) {
          const partner = this.config.line.family.find((f) => f.userId !== user.id);
          if (partner) quick.push({ label: `邀請${partner.name}也寫一頁`, data: 'f=invite' });
        }
        if (page.text) quick.unshift({ label: '文字不變', data: 'f=textok' });
        const now = page.text ? `\n目前：「${page.text}」，打字就會換掉。` : '';
        return [text(L(`【${page.speaker && page.speaker !== user.name ? `${page.speaker}的話` : '你的話'}】請打出想對${who || '主角'}說的話，這就是畫面上顯示的文字。${now}`), quick)];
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
