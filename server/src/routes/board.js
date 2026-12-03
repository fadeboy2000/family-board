import express from 'express';
import { toBoardMessage } from '../messages.js';

/** 電視與看板網頁用的 API（區網內，需 BOARD_TOKEN） */
export function boardRouter(ctx) {
  const { config, hub, messages, weather, photos, media } = ctx;
  const r = express.Router();
  const token = config.boardToken;
  const mediaUrl = (name) => (name ? `/media/file/${encodeURIComponent(name)}?token=${encodeURIComponent(token)}` : null);
  ctx.mediaUrl = mediaUrl;

  r.use((req, res, next) => {
    const given = req.query.token || req.get('x-board-token');
    if (!token || given === token) return next();
    res.status(401).json({ error: 'unauthorized' });
  });

  r.get('/api/state', async (req, res) => {
    const { pinned, recent } = messages.forBoard();
    res.json({
      now: Date.now(),
      weather: await weather.get(),
      pinned: pinned.map((m) => toBoardMessage(m, mediaUrl)),
      messages: recent.map((m) => toBoardMessage(m, mediaUrl)),
      surprise: ctx.surprises?.pendingForTv() ?? null,
    });
  });

  r.get('/api/events', (req, res) => hub.attach(req, res));

  r.get('/api/photos/next', async (req, res) => {
    const p = photos ? await photos.next({ mode: req.query.mode || 'dashboard' }) : null;
    if (!p) return res.json({ photo: null });
    res.json({ photo: { ...p, url: `/media/photo/${encodeURIComponent(p.id)}?token=${encodeURIComponent(token)}` } });
  });

  r.get('/media/photo/:id', async (req, res) => {
    try {
      const file = photos && (await photos.imageFile(req.params.id));
      if (!file) return res.sendStatus(404);
      res.set('Cache-Control', 'private, max-age=86400');
      res.sendFile(file);
    } catch (err) {
      console.warn('[photo]', err.message);
      res.sendStatus(502);
    }
  });

  r.get('/media/file/:name', (req, res) => {
    const p = media.resolve(req.params.name);
    if (!p) return res.sendStatus(404);
    res.set('Cache-Control', 'private, max-age=86400');
    res.sendFile(p);
  });

  return r;
}
