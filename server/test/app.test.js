import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createApp, createPublicApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

function ctx() {
  const config = loadConfig({ BOARD_TOKEN: 't' });
  const mobileRouter = express.Router();
  mobileRouter.get('/abc/', (req, res) => res.send('preview'));
  return {
    config,
    lineWebhook: (req, res) => res.sendStatus(200),
    mobileRouter,
    hub: { attach: (req, res) => res.end() },
    messages: { forBoard: () => ({ pinned: [], recent: [] }) },
    weather: { get: async () => null },
    media: { resolve: () => null },
    photos: null,
  };
}

async function hit(app, path, method = 'GET') {
  const server = app.listen(0);
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, { method });
    return res.status;
  } finally {
    server.close();
  }
}

test('對外專用埠只回應 webhook、手機頁、healthz；看板與 API 一律 404', async () => {
  const pub = createPublicApp(ctx());
  assert.equal(await hit(pub, '/healthz'), 200);
  assert.equal(await hit(pub, '/line/webhook', 'POST'), 200);
  assert.equal(await hit(pub, '/m/abc/'), 200);
  assert.equal(await hit(pub, '/api/state?token=t'), 404);
  assert.equal(await hit(pub, '/board/'), 404);
  assert.equal(await hit(pub, '/media/file/x.jpg?token=t'), 404);
});

test('區網埠：看板 API 需要密碼', async () => {
  const lan = createApp(ctx());
  assert.equal(await hit(lan, '/api/state'), 401);
  assert.equal(await hit(lan, '/api/state?token=t'), 200);
});
