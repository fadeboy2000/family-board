import { text, imageCarousel } from './client.js';
import { SurpriseFlow } from './surpriseFlow.js';
import { formatTime } from '../time.js';

const HELP = `家庭小幫手可以做這些事：
・直接傳文字、照片、貼圖 → 上看板
・#置頂 內容 → 釘在留言區最上方
・#看板 → 看目前看板上你的留言與排好的驚喜，可撤回或取消
・#驚喜 → 一步步準備驚喜時刻
・#不要這張 → 把最近在電視上播過的照片移出輪播
・#聲音庫 → 管理預告、標題、結尾的錄音
傳錯的留言，在 LINE 長按「收回」，看板也會同步撤下。`;

/** LINE 事件的處理邏輯（不碰 HTTP，方便測試） */
export class Bot {
  constructor(ctx, client) {
    this.ctx = ctx;
    this.client = client;
    this.family = new Map(ctx.config.line.family.map((f) => [f.userId, f.name]));
    this.flow = new SurpriseFlow({
      store: ctx.store,
      sessions: ctx.sessions,
      media: ctx.media,
      config: ctx.config,
      push: (to, msgs) => client.push(to, msgs),
      download: (id) => client.content(id),
      photos: () => ctx.photos,
      music: ctx.music,
    });
  }

  async handle(event) {
    const userId = event.source?.userId;
    const name = this.family.get(userId);

    if (event.type === 'unsend') {
      if (name) this.ctx.messages.removeByLineId(event.unsend.messageId);
      return;
    }
    if (event.type === 'follow') {
      return this.#reply(event, [
        text(name ? `${name}，歡迎！\n${HELP}` : `你好！請把下面這串 ID 交給家裡負責設定的人，加入後就能使用：\n${userId}`),
      ]);
    }
    if (!name) {
      // 陌生人：只回 ID，不上看板
      if (event.type === 'message' && event.message?.text?.trim() === '#我是誰') {
        return this.#reply(event, [text(userId)]);
      }
      return;
    }

    const user = { id: userId, name };
    let out = null;
    try {
      if (event.type === 'postback') out = await this.#postback(user, Object.fromEntries(new URLSearchParams(event.postback.data)));
      else if (event.type === 'message') out = await this.#message(user, event.message);
    } catch (err) {
      console.error('[line]', err);
      out = [text('抱歉，剛剛出了點問題，請再試一次。')];
    }
    if (out?.length) await this.#reply(event, out);
  }

  async #message(user, m) {
    const { messages, media } = this.ctx;
    switch (m.type) {
      case 'text':
        return this.#text(user, m);
      case 'image': {
        const handled = await this.flow.onImage(user, m.id);
        if (handled) return handled;
        const { buffer, contentType } = await this.client.content(m.id);
        const file = media.save(buffer, contentType || 'image/jpeg', 'msg');
        const id = messages.add({ lineMessageId: m.id, sender: user.name, kind: 'image', media: file });
        return [this.#posted(id)];
      }
      case 'sticker': {
        const url = `https://stickershop.line-scdn.net/stickershop/v1/sticker/${m.stickerId}/android/sticker.png`;
        const id = messages.add({ lineMessageId: m.id, sender: user.name, kind: 'sticker', media: url });
        return [this.#posted(id)];
      }
      case 'audio': {
        const handled = await this.flow.onAudio(user, { messageId: m.id, duration: m.duration });
        if (handled) return handled;
        const v = await this.flow.onVideo(user, m.id, 'audio');
        return v || [text('錄音是給驚喜用的：傳「#驚喜」開始，小幫手會告訴你每頁要錄什麼。')];
      }
      case 'video': {
        const handled = await this.flow.onVideo(user, m.id, 'video');
        return handled || [text('影片可以放進驚喜時刻：傳「#驚喜」開始。')];
      }
      default:
        return null;
    }
  }

  async #text(user, m) {
    const t = m.text.trim();
    const { messages } = this.ctx;

    if (t === '#驚喜') return this.flow.start(user);
    const inFlow = await this.flow.onText(user, t);
    if (inFlow) return inFlow;

    if (t === '?' || t === '？' || t === '說明' || t === '#說明') return [text(HELP)];
    if (t === '#我是誰') return [text(user.id)];
    if (t.startsWith('#置頂')) {
      const body = t.replace(/^#置頂\s*/, '');
      if (!body) return [text('請在 #置頂 後面加上內容，例如「#置頂 週六回外婆家」。')];
      const id = messages.add({ lineMessageId: m.id, sender: user.name, kind: 'text', text: body, pinned: true });
      return [text('已釘在看板最上方。', [{ label: '撤回', data: `a=retract&id=${id}`, display: '撤回' }])];
    }
    if (t === '#看板') return this.#board(user);
    if (t === '#不要這張') return this.#notThisPhoto();
    if (t === '#聲音庫') return this.#library();
    if (t === '#取消') return this.#board(user);
    if (t === '#預覽') return this.#preview(user);
    if (/^#(買|提醒)/.test(t)) return [text('購物清單和提醒會在第二版加入，敬請期待。')];
    if (t.startsWith('#')) return [text(`看不懂這個指令。\n${HELP}`)];

    const id = messages.add({ lineMessageId: m.id, sender: user.name, kind: 'text', text: t });
    return [this.#posted(id)];
  }

  async #postback(user, p) {
    const { messages, photos, store } = this.ctx;
    switch (p.a) {
      case 'retract':
        return [text(messages.remove(Number(p.id), user.name) ? '已從看板撤下。' : '這則已經不在看板上了。')];
      case 'unpin':
        messages.unpin(Number(p.id));
        return [text('已取消置頂。')];
      case 'exclude':
        return [text(photos?.exclude(p.id) ? '好，這張不會再出現在輪播。' : '找不到這張照片。')];
      case 'cancel': {
        const r = store.ritual(Number(p.id));
        const ok = store.cancel(Number(p.id), user.id);
        if (ok) this.ctx.hub?.broadcast('surprise_clear', { id: Number(p.id) });
        return [text(ok ? `已取消${r?.protagonist || ''}的驚喜。` : '這個驚喜已經播過或不存在。')];
      }
      default:
        return (await this.flow.onPostback(user, p)) || null;
    }
  }

  #posted(id) {
    return text('已上看板。', [{ label: '撤回', data: `a=retract&id=${id}`, display: '撤回' }]);
  }

  #board(user) {
    const { messages, store } = this.ctx;
    const mine = messages.listForSender(user.name, 6);
    const rituals = store.upcomingFor(user.id);
    if (!mine.length && !rituals.length) return [text('看板上目前沒有你的留言，也沒有排好的驚喜。')];
    const lines = [];
    const quick = [];
    mine.forEach((m, i) => {
      const label = m.kind === 'text' ? m.text : m.kind === 'image' ? '（照片）' : '（貼圖）';
      lines.push(`${i + 1}. ${m.pinned ? '📌 ' : ''}${label}`);
      quick.push({ label: `撤回 ${i + 1}`, data: `a=retract&id=${m.id}`, display: `撤回第 ${i + 1} 則` });
    });
    rituals.forEach((r) => {
      lines.push(`🎁 ${r.protagonist}的驚喜：${formatTime(r.scheduled_at)}`);
      quick.push({ label: `取消${r.protagonist}的驚喜`, data: `a=cancel&id=${r.id}`, display: '取消驚喜' });
    });
    return [text(`你的留言與驚喜：\n${lines.join('\n')}`, quick)];
  }

  #preview(user) {
    const r = this.ctx.store.upcomingFor(user.id)[0];
    if (!r) return [text('目前沒有排好的驚喜。')];
    if (!this.ctx.config.publicBaseUrl) return [text('還沒設定對外網址（PUBLIC_BASE_URL），無法產生預覽連結。')];
    return [text(`${r.protagonist}的驚喜預覽：\n${this.ctx.config.publicBaseUrl}/m/${r.preview_token}/`)];
  }

  #notThisPhoto() {
    const { photos, config, sign } = this.ctx;
    const list = photos?.recent(config.rules.recentPhotosForRemoval) || [];
    if (!list.length) return [text('電視最近還沒播過照片。')];
    if (!config.publicBaseUrl) return [text('還沒設定對外網址（PUBLIC_BASE_URL），無法顯示縮圖。')];
    return [
      text('最近在電視上播的照片，點要移出輪播的那張：'),
      imageCarousel(
        '最近播過的照片',
        list.map((p) => {
          const { exp, sig } = sign.sign(`p:${p.id}`, 3600e3);
          return {
            imageUrl: `${config.publicBaseUrl}/m/x/p/${encodeURIComponent(p.id)}/${exp}/${sig}`,
            label: '不要這張',
            data: `a=exclude&id=${p.id}`,
          };
        }),
      ),
    ];
  }

  #library() {
    const { config, sign } = this.ctx;
    if (!config.publicBaseUrl) return [text('還沒設定對外網址（PUBLIC_BASE_URL），無法開啟聲音庫頁。')];
    const { exp, sig } = sign.sign('lib');
    return [text(`聲音庫（24 小時內有效）：\n${config.publicBaseUrl}/m/x/lib/${exp}/${sig}`)];
  }

  #reply(event, messages) {
    if (!event.replyToken) return null;
    return this.client.reply(event.replyToken, messages).catch((err) => console.error('[line] reply', err.message));
  }
}
