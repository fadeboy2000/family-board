import { config } from './config.js';
import { openDb } from './db.js';
import { EventHub } from './events.js';
import { MediaStore } from './media.js';
import { Messages } from './messages.js';
import { Weather } from './weather.js';
import { createApp } from './app.js';

const db = openDb(config.dataDir);
const hub = new EventHub();
const media = new MediaStore(config.dataDir);
const messages = new Messages(db, config.rules, hub);
const weather = new Weather(config.weather);

const ctx = { config, db, hub, media, messages, weather, photos: null };

// 之後的模組（LINE、相簿、驚喜）在這裡掛上 ctx
const modules = await Promise.allSettled([
  import('./photos/index.js').then((m) => m.setupPhotos(ctx)),
  import('./surprise/index.js').then((m) => m.setupSurprises(ctx)),
  import('./line/index.js').then((m) => m.setupLine(ctx)),
]);
for (const m of modules) {
  if (m.status === 'rejected' && m.reason?.code !== 'ERR_MODULE_NOT_FOUND') console.error(m.reason);
}

const app = createApp(ctx);
app.listen(config.port, () => {
  console.log(`[board] http://localhost:${config.port}/board/?token=${config.boardToken ? '<BOARD_TOKEN>' : ''}`);
  if (!config.boardToken) console.warn('[board] 未設定 BOARD_TOKEN，API 不需驗證（僅限開發）');
  if (!config.line.channelSecret) console.warn('[line] 未設定 LINE_CHANNEL_SECRET，LINE 功能停用');
});
