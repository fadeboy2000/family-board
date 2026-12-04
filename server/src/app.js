import express from 'express';
import { boardRouter } from './routes/board.js';

/** 對外與區網都需要的部分：LINE webhook、手機預覽、聲音庫頁 */
function mountPublic(app, ctx) {
  app.get('/healthz', (req, res) => res.json({ ok: true }));

  // LINE webhook 需要原始 body 驗簽，必須在 json parser 之前
  if (ctx.lineWebhook) {
    app.post('/line/webhook', express.raw({ type: '*/*', limit: '2mb' }), ctx.lineWebhook);
  }

  if (ctx.publicRouter) app.use('/m/x', ctx.publicRouter);
  if (ctx.mobileRouter) app.use('/m', ctx.mobileRouter);
}

/**
 * 區網用（PORT，預設 8080）：電視與看板網頁，外加對外的那幾個路徑方便在家測試。
 * - /board/            看板與驚喜播放網頁（靜態檔）
 * - /api/*, /media/*   電視用 API（BOARD_TOKEN）
 * - /line/webhook      LINE（簽章驗證）
 * - /m/:token          手機預覽頁（一次性連結）
 */
export function createApp(ctx) {
  const app = express();
  app.disable('x-powered-by');
  mountPublic(app, ctx);

  app.use(express.json({ limit: '1mb' }));
  // 看板網頁每次都向 NAS 確認是否有新版（電視 WebView 否則會一直用舊的快取）
  app.use(
    '/board',
    express.static(ctx.config.boardDir, {
      extensions: ['html'],
      setHeaders: (res) => res.set('Cache-Control', 'no-cache'),
    }),
  );
  app.get('/', (req, res) => res.redirect('/board/'));

  app.use(boardRouter(ctx));
  if (ctx.surpriseRouter) app.use(ctx.surpriseRouter);

  return app;
}

/**
 * 對外專用（PUBLIC_PORT，預設 8081）：只回應 LINE webhook、手機預覽與聲音庫頁。
 * Tailscale Funnel 或 Cloudflare Tunnel 只接這個埠，看板 API 與照片永遠不對外。
 */
export function createPublicApp(ctx) {
  const app = express();
  app.disable('x-powered-by');
  mountPublic(app, ctx);
  app.use((req, res) => res.sendStatus(404));
  return app;
}
