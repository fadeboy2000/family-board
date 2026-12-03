import express from 'express';
import { LineClient } from './client.js';
import { Bot } from './bot.js';
import { Sessions } from './sessions.js';
import { text } from './client.js';
import { libraryPage } from './libraryPage.js';

export function setupLine(ctx) {
  const { config } = ctx;
  ctx.sessions = new Sessions(ctx.db);
  ctx.publicRouter = publicRouter(ctx);
  if (!config.line.channelSecret || !config.line.accessToken) return null;

  const client = new LineClient(config.line);
  const bot = new Bot(ctx, client);
  ctx.notify = (userId, msg) => client.push(userId, [text(msg)]);

  ctx.lineWebhook = async (req, res) => {
    const raw = req.body; // Buffer（express.raw）
    if (!client.verifySignature(raw, req.get('x-line-signature'))) return res.sendStatus(401);
    res.sendStatus(200); // 先回應 LINE，再慢慢處理
    let body;
    try {
      body = JSON.parse(raw.toString('utf8'));
    } catch {
      return;
    }
    for (const ev of body.events || []) {
      await bot.handle(ev).catch((err) => console.error('[line] event', err));
    }
  };
  return bot;
}

/** /m/x/*：LINE 圖片縮圖與手機聲音庫頁，網址帶簽章與期限 */
function publicRouter(ctx) {
  const r = express.Router();
  const { sign } = ctx;

  r.get('/p/:id/:exp/:sig', async (req, res) => {
    if (!sign.verify(`p:${req.params.id}`, req.params.exp, req.params.sig)) return res.sendStatus(403);
    const f = await ctx.photos?.imageFile(req.params.id).catch(() => null);
    f ? res.sendFile(f) : res.sendStatus(404);
  });

  const lib = (req, res, next) =>
    sign.verify('lib', req.params.exp, req.params.sig) ? next() : res.status(403).send('連結已過期，請在 LINE 重新傳「#聲音庫」。');

  r.get('/lib/:exp/:sig', lib, (req, res) => {
    res.type('html').send(libraryPage(ctx.store.library(), ctx.config.familyMembers, req.params.sig));
  });
  r.get('/lib/:exp/:sig/audio/:id', lib, (req, res) => {
    const c = ctx.store.clip(Number(req.params.id));
    const p = c && ctx.media.resolve(c.file);
    p ? res.sendFile(p) : res.sendStatus(404);
  });
  r.post('/lib/:exp/:sig/clip/:id', lib, express.urlencoded({ extended: false }), (req, res) => {
    const id = Number(req.params.id);
    if (req.body.action === 'delete') {
      const c = ctx.store.deleteClip(id);
      if (c) ctx.media.remove(c.file);
    } else {
      ctx.store.updateClip(id, { script: req.body.script?.trim() || null, speaker: req.body.speaker?.trim() || null });
    }
    res.redirect(303, `../../${req.params.sig}`);
  });
  return r;
}
