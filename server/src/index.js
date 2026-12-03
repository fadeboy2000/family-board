import { config } from './config.js';
import { openDb } from './db.js';
import { EventHub } from './events.js';
import { MediaStore } from './media.js';
import { Messages } from './messages.js';
import { Weather } from './weather.js';
import { createApp, createPublicApp } from './app.js';
import { signer } from './sign.js';

const db = openDb(config.dataDir);
const hub = new EventHub();
const media = new MediaStore(config.dataDir);
const messages = new Messages(db, config.rules, hub);
const weather = new Weather(config.weather);

const ctx = { config, db, hub, media, messages, weather, photos: null, sign: signer(config.boardToken) };

// 依序載入：相簿 → 驚喜 → LINE（LINE 需要驚喜的資料）
const { setupPhotos } = await import('./photos/index.js');
const { setupSurprises } = await import('./surprise/index.js');
const { setupLine } = await import('./line/index.js');
setupPhotos(ctx);
setupSurprises(ctx);
setupLine(ctx);

const app = createApp(ctx);
app.listen(config.port, () => {
  console.log(`[board] 區網看板 http://localhost:${config.port}/board/?token=${config.boardToken ? '<BOARD_TOKEN>' : ''}`);
  if (!config.boardToken) console.warn('[board] 未設定 BOARD_TOKEN，API 不需驗證（僅限開發）');
  if (!config.line.channelSecret) console.warn('[line] 未設定 LINE_CHANNEL_SECRET，LINE 功能停用');
});

createPublicApp(ctx).listen(config.publicPort, () => {
  console.log(`[public] 對外專用埠 ${config.publicPort}（只有 /line/webhook、/m/*、/healthz）`);
});
