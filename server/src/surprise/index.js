import { SurpriseStore } from './store.js';
import { SurpriseEngine } from './engine.js';
import { surpriseRouter, mobileRouter } from './routes.js';
import { MusicLibrary } from './music.js';

export function setupSurprises(ctx) {
  const store = new SurpriseStore(ctx.db);
  const music = new MusicLibrary(ctx.config.dataDir);
  ctx.music = music;
  const engine = new SurpriseEngine({
    store,
    hub: ctx.hub,
    rules: ctx.config.rules,
    photos: ctx.photos,
    music,
    // LINE 模組載入後會補上 ctx.notify
    notify: (userId, text) => (ctx.notify ? ctx.notify(userId, text) : Promise.resolve()),
  });
  Object.defineProperty(engine, 'photos', { get: () => ctx.photos });
  ctx.store = store;
  ctx.engine = engine;
  ctx.surprises = engine;
  ctx.surpriseRouter = surpriseRouter(ctx);
  ctx.mobileRouter = mobileRouter(ctx);
  engine.start();
  return engine;
}
