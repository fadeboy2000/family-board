import express from 'express';
import { boardRouter } from './routes/board.js';

/**
 * 組裝 HTTP 服務。ctx 內含各服務（測試時可換成假的）。
 * - /board/            看板與驚喜播放網頁（靜態檔）
 * - /api/*, /media/*   電視用 API（BOARD_TOKEN）
 * - /line/webhook      LINE（簽章驗證）
 * - /m/:token          手機預覽頁（一次性連結）
 */
export function createApp(ctx) {
  const app = express();
  app.disable('x-powered-by');

  app.get('/healthz', (req, res) => res.json({ ok: true }));

  // LINE webhook 需要原始 body 驗簽，必須在 json parser 之前
  if (ctx.lineWebhook) {
    app.post('/line/webhook', express.raw({ type: '*/*', limit: '2mb' }), ctx.lineWebhook);
  }

  if (ctx.publicRouter) app.use('/m/x', ctx.publicRouter);
  if (ctx.mobileRouter) app.use('/m', ctx.mobileRouter);

  app.use(express.json({ limit: '1mb' }));
  app.use('/board', express.static(ctx.config.boardDir, { extensions: ['html'] }));
  app.get('/', (req, res) => res.redirect('/board/'));

  app.use(boardRouter(ctx));
  if (ctx.surpriseRouter) app.use(ctx.surpriseRouter);

  return app;
}
