import crypto from 'node:crypto';

/** LINE Messaging API 的最小用戶端（不需額外套件） */
export class LineClient {
  constructor({ channelSecret, accessToken }, fetchImpl = fetch) {
    this.secret = channelSecret;
    this.token = accessToken;
    this.fetch = fetchImpl;
  }

  verifySignature(rawBody, signature) {
    if (!this.secret || !signature) return false;
    const expected = crypto.createHmac('sha256', this.secret).update(rawBody).digest('base64');
    const a = Buffer.from(expected);
    const b = Buffer.from(String(signature));
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  async #post(path, body) {
    const res = await this.fetch(`https://api.line.me${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`LINE ${path} ${res.status} ${await res.text()}`);
    return res.json().catch(() => ({}));
  }

  /** 回覆：不計入每月訊息則數 */
  reply(replyToken, messages) {
    return this.#post('/v2/bot/message/reply', { replyToken, messages: [].concat(messages).slice(0, 5) });
  }

  /** 主動推播：會計入每月則數，只用在提醒與邀請 */
  push(to, messages) {
    return this.#post('/v2/bot/message/push', { to, messages: [].concat(messages).slice(0, 5) });
  }

  async content(messageId) {
    const res = await this.fetch(`https://api-data.line.me/v2/bot/message/${messageId}/content`, {
      headers: { Authorization: `Bearer ${this.token}` },
    });
    if (!res.ok) throw new Error(`LINE content ${res.status}`);
    return { buffer: Buffer.from(await res.arrayBuffer()), contentType: res.headers.get('content-type') || '' };
  }
}

// ---------- 訊息組裝 ----------

/** quick: [{ label, text }] 或 [{ label, data, display }]（postback） */
export function text(t, quick = []) {
  const msg = { type: 'text', text: String(t).slice(0, 4900) };
  if (quick.length) {
    msg.quickReply = {
      items: quick.slice(0, 13).map((q) => ({
        type: 'action',
        action: q.data
          ? { type: 'postback', label: q.label.slice(0, 20), data: q.data, displayText: q.display || q.label }
          : { type: 'message', label: q.label.slice(0, 20), text: q.text ?? q.label },
      })),
    };
  }
  return msg;
}

export function imageCarousel(altText, columns) {
  return {
    type: 'template',
    altText,
    template: {
      type: 'image_carousel',
      columns: columns.slice(0, 10).map((c) => ({
        imageUrl: c.imageUrl,
        action: { type: 'postback', label: c.label.slice(0, 12), data: c.data, displayText: c.display || c.label },
      })),
    },
  };
}
