import { LocalSource } from './local.js';
import { SynologySource } from './synology.js';
import { PhotoService } from './service.js';
import { tzParts } from '../time.js';

export function setupPhotos(ctx) {
  const { config, db } = ctx;
  const p = config.photos;
  const source =
    p.source === 'synology'
      ? new SynologySource(p, config.dataDir)
      : new LocalSource(p.localDir);
  const photos = new PhotoService(db, source);
  ctx.photos = photos;

  // 啟動時同步一次，之後每天凌晨 3 點同步
  photos.sync().catch((err) => console.warn('[photos] 同步失敗：', err.message));
  let lastDay = null;
  const timer = setInterval(() => {
    const t = tzParts(Date.now());
    if (t.hh === 3 && lastDay !== t.d) {
      lastDay = t.d;
      photos.sync().catch((err) => console.warn('[photos] 同步失敗：', err.message));
    }
  }, 60e3);
  timer.unref?.();
  return photos;
}
