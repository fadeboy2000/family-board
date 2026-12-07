import express from 'express';
import fs from 'node:fs';
import path from 'node:path';

/** 電視端驚喜 API（BOARD_TOKEN，由 boardRouter 的驗證中介層保護之後掛上） */
export function surpriseRouter(ctx) {
  const { engine, config } = ctx;
  const r = express.Router();
  const token = config.boardToken;
  const urls = {
    file: (name) => `/media/file/${encodeURIComponent(name)}?token=${encodeURIComponent(token)}`,
    photo: (id) => `/media/photo/${encodeURIComponent(id)}?token=${encodeURIComponent(token)}`,
    music: (name) => `/media/music/${encodeURIComponent(name)}?token=${encodeURIComponent(token)}`,
  };

  // 自己的驚喜音樂（data/music）
  r.get('/media/music/:name', (req, res) => {
    const given = req.query.token || req.get('x-board-token');
    if (token && given !== token) return res.sendStatus(401);
    const p = ctx.music?.resolve(req.params.name);
    p ? res.sendFile(p) : res.sendStatus(404);
  });

  r.use('/api/surprise', (req, res, next) => {
    const given = req.query.token || req.get('x-board-token');
    if (!token || given === token) return next();
    res.status(401).json({ error: 'unauthorized' });
  });

  r.get('/api/surprise/pending', (req, res) => res.json({ surprise: engine.pendingForTv() }));
  r.post('/api/surprise/tv-on', (req, res) => res.json({ id: engine.tvOn() }));
  r.get('/api/surprise/:id', (req, res) => {
    const data = engine.playerData(Number(req.params.id), urls);
    data ? res.json(data) : res.sendStatus(404);
  });
  r.post('/api/surprise/:id/start', (req, res) => res.json({ ok: engine.begin(Number(req.params.id)) }));
  r.post('/api/surprise/:id/snooze', (req, res) => res.json({ ok: engine.snooze(Number(req.params.id)) }));
  r.post('/api/surprise/:id/finish', (req, res) => res.json({ ok: engine.finish(Number(req.params.id)) }));
  r.post('/api/surprise/:id/skip', (req, res) => res.json({ ok: engine.finish(Number(req.params.id)) }));
  return r;
}

/**
 * 手機預覽（經 Cloudflare Tunnel 對外）：/m/<預覽碼>/
 * 只能看到這一個驚喜用到的檔案。
 */
export function mobileRouter(ctx) {
  const { engine, store, media, photos, config } = ctx;
  const r = express.Router({ strict: true }); // 區分 /m/<碼> 與 /m/<碼>/

  const ritualFor = (req, res, next) => {
    const rit = store.byPreviewToken(req.params.t);
    if (!rit || rit.status === 'cancelled') return res.status(404).send('預覽連結已失效');
    req.ritual = rit;
    next();
  };

  r.get('/:t', (req, res) => res.redirect(`/m/${encodeURIComponent(req.params.t)}/`));
  r.get('/:t/', ritualFor, (req, res) => {
    const html = fs.readFileSync(path.join(config.boardDir, 'surprise.html'), 'utf8');
    res.type('html').send(html.replace('<head>', '<head><base href="./"><script>window.PREVIEW_MODE=true;</script>'));
  });
  r.get('/:t/data', ritualFor, (req, res) => {
    const base = `/m/${encodeURIComponent(req.params.t)}`;
    res.json(
      engine.playerData(req.ritual.id, {
        file: (name) => `${base}/file/${encodeURIComponent(name)}`,
        photo: (id) => `${base}/photo/${encodeURIComponent(id)}`,
        music: (name) => `${base}/music/${encodeURIComponent(name)}`,
      }),
    );
  });
  r.get('/:t/file/:name', ritualFor, (req, res) => {
    const used = JSON.stringify(engine.playerData(req.ritual.id, { file: (n) => n, photo: (i) => i }));
    if (!used.includes(`"${req.params.name}"`)) return res.sendStatus(404);
    const p = media.resolve(req.params.name);
    p ? res.sendFile(p) : res.sendStatus(404);
  });
  r.get('/:t/music/:name', ritualFor, (req, res) => {
    const used = JSON.stringify(engine.playerData(req.ritual.id, { file: (n) => n, photo: (i) => i, music: (n) => `music:${n}` }));
    if (!used.includes(`"music:${req.params.name}"`)) return res.sendStatus(404);
    const p = ctx.music?.resolve(req.params.name);
    p ? res.sendFile(p) : res.sendStatus(404);
  });
  r.get('/:t/photo/:id', ritualFor, async (req, res) => {
    const used = JSON.stringify(engine.playerData(req.ritual.id, { file: (n) => n, photo: (i) => i }));
    if (!used.includes(`"${req.params.id}"`) || !photos) return res.sendStatus(404);
    const f = await photos.imageFile(req.params.id).catch(() => null);
    f ? res.sendFile(f) : res.sendStatus(404);
  });
  r.get('/:t/:asset', ritualFor, (req, res) => {
    if (!/^[\w-]+\.(js|css)$/.test(req.params.asset)) return res.sendStatus(404);
    res.sendFile(path.join(config.boardDir, req.params.asset));
  });
  return r;
}
